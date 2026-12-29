'use strict';
/*
 * Los flyers, en el navegador del celular. Se usa sólo adentro de NODO operativo (ver telefonos.js).
 *
 * El "Teléfonos" de la encargada (:8000) no deja mandar archivos ni dar órdenes: está compilado sin eso. Pero el canal
 * de la pantalla (proxy-adb) llega a cualquier puerto del celular, también al de su navegador, el mismo que usan las
 * herramientas de Chrome para celulares. Por ahí NODO abre UNA pestaña propia con los flyers y el botón de compartir; de
 * ahí a "Mi estado" es el menú Compartir de Android. No instala nada, no toca las otras pestañas y al terminar cierra la
 * suya. La página la contesta NODO (Fetch.fulfillRequest): los flyers no pasan por internet.
 */
(function () {
  const ORIGEN = 'https://estados.nodo.invalid'; // ".invalid" no puede existir: nunca abre el sitio de otro
  const NAVEGADORES = ['chrome_devtools_remote', 'Terrace_devtools_remote']; // Chrome (y los que salen de él) y Samsung Internet
  const PANTALLA = 'tcp:8886', TECLA_PRENDER = 224, TECLA_NAVEGADOR = 64;
  const PACIENCIA = 90000;
  const espera = ms => new Promise(r => setTimeout(r, ms));

  function direccion(servidor, udid, remoto, camino) {
    const u = new URL(servidor);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.search = String(new URLSearchParams({ action: 'proxy-adb', remote: remoto, udid, ...(camino ? { path: camino } : {}) }));
    return u.toString();
  }

  // Teclas sueltas, por el canal de la pantalla: prenderla y abrir el navegador que el celular tenga por defecto.
  function teclas(servidor, udid, codigos) {
    return new Promise(resolve => {
      const ws = new WebSocket(direccion(servidor, udid, PANTALLA));
      let hecho = false;
      const fin = ok => { if (hecho) return; hecho = true; clearTimeout(reloj); resolve(ok); setTimeout(() => ws.close(), 400); };
      const reloj = setTimeout(() => fin(false), 6000);
      ws.onclose = () => fin(false);
      ws.onmessage = async () => { // el celular saluda primero
        ws.onmessage = null;
        for (const codigo of codigos) {
          for (const accion of [0, 1]) {
            const b = new DataView(new ArrayBuffer(14)); // [0][apretar/soltar][tecla][repetición][Ctrl, Alt…]
            b.setUint8(1, accion);
            b.setInt32(2, codigo);
            if (ws.readyState === 1) ws.send(b.buffer);
          }
          await espera(350);
        }
        fin(true);
      };
    });
  }

  function aBase64(datos) {
    return new Promise((ok, mal) => {
      const l = new FileReader();
      l.onload = () => ok(String(l.result).slice(String(l.result).indexOf(',') + 1));
      l.onerror = () => mal(l.error);
      l.readAsDataURL(new Blob([datos]));
    });
  }

  // La conversación con el navegador del celular (Chrome DevTools Protocol).
  class Navegador {
    constructor(url) {
      this.n = 0;
      this.pendientes = new Map();
      this.alLlegar = null;
      this.alCerrar = null;
      this.cerrado = false;
      this.ws = new WebSocket(url);
      this.abierto = new Promise(ok => { this.ws.onopen = ok; });
      this.ws.onmessage = e => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        const p = m.id && this.pendientes.get(m.id);
        if (!p) { if (m.method && this.alLlegar) this.alLlegar(m); return; }
        this.pendientes.delete(m.id);
        clearTimeout(p.reloj);
        if (m.error) p.mal(new Error(m.error.message || 'error')); else p.ok(m.result || {});
      };
      this.ws.onclose = e => {
        this.cerrado = true;
        for (const p of this.pendientes.values()) { clearTimeout(p.reloj); p.mal(new Error('se cortó ' + e.code)); }
        this.pendientes.clear();
        if (this.alCerrar) this.alCerrar();
      };
    }
    pedir(method, params = {}, sessionId, tope = 20000) {
      return new Promise((ok, mal) => {
        if (this.cerrado) return mal(new Error('se cortó'));
        const id = ++this.n;
        const reloj = setTimeout(() => { this.pendientes.delete(id); mal(new Error('no contestó ' + method)); }, tope);
        this.pendientes.set(id, { ok, mal, reloj });
        const texto = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) });
        this.abierto.then(() => { if (!this.cerrado) this.ws.send(texto); });
      });
    }
    cerrar() { try { this.ws.close(); } catch { /* ya estaba */ } }
  }

  // Una pestaña de NODO en uno de los navegadores del celular. Falla si ese navegador no está abierto.
  async function abrirPestana(cual, { servidor, udid, pagina, archivo }) {
    const n = new Navegador(direccion(servidor, udid, 'localabstract:' + cual, '/devtools/browser'));
    try {
      const version = await n.pedir('Browser.getVersion', {}, undefined, 6000);
      const { targetId } = await n.pedir('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await n.pedir('Target.attachToTarget', { targetId, flatten: true });
      const enLaPagina = (method, params, tope) => n.pedir(method, params, sessionId, tope);
      const p = {
        cual, version: String(version.product || ''), muerta: false, mensajes: [], alHablar: null, alMorir: null,
        evaluar: (expresion) => enLaPagina('Runtime.evaluate', { expression: expresion, userGesture: true, returnByValue: true }).then(r => r.result && r.result.value),
        cerrar: async () => { p.alMorir = null; await n.pedir('Target.closeTarget', { targetId }, undefined, 4000).catch(() => {}); n.cerrar(); },
      };
      const morir = () => { if (p.muerta) return; p.muerta = true; n.cerrar(); if (p.alMorir) p.alMorir(); };
      n.alCerrar = morir;
      const contestar = async ({ requestId, request }) => {
        const ruta = new URL(request.url).pathname;
        let r = null;
        try { r = ruta === '/' ? { tipo: 'text/html; charset=utf-8', datos: new TextEncoder().encode(pagina) } : await archivo(ruta); } catch { /* 404 */ }
        enLaPagina('Fetch.fulfillRequest', {
          requestId, responseCode: r ? 200 : 404,
          responseHeaders: [{ name: 'content-type', value: r ? r.tipo : 'text/plain' }, { name: 'cache-control', value: 'no-store' }],
          body: r ? await aBase64(r.datos) : '',
        }, 180000).catch(() => {});
      };
      n.alLlegar = m => {
        if (m.method === 'Target.detachedFromTarget' && m.params.sessionId === sessionId) return morir(); // cerraron la pestaña
        if (m.sessionId !== sessionId) return;
        if (m.method === 'Fetch.requestPaused') return void contestar(m.params);
        if (m.method !== 'Runtime.bindingCalled' || m.params.name !== 'nodoAviso') return;
        let dicho;
        try { dicho = JSON.parse(m.params.payload); } catch { return; }
        if (p.alHablar) p.alHablar(dicho); else p.mensajes.push(dicho);
      };
      await enLaPagina('Fetch.enable', { patterns: [{ urlPattern: ORIGEN + '/*' }] });
      await enLaPagina('Runtime.enable');
      await enLaPagina('Runtime.addBinding', { name: 'nodoAviso' });
      const ida = await enLaPagina('Page.navigate', { url: ORIGEN + '/' });
      if (ida.errorText) throw new Error(ida.errorText);
      await enLaPagina('Page.bringToFront').catch(() => {});
      // Las de NODO que hayan quedado de antes (se cerró la ventana a mitad de camino). Ninguna otra se toca.
      n.pedir('Target.getTargets').then(({ targetInfos = [] }) => {
        for (const t of targetInfos) if (t.targetId !== targetId && String(t.url).startsWith(ORIGEN)) n.pedir('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
      }).catch(() => {});
      return p;
    } catch (e) { n.cerrar(); throw e; }
  }

  /*
   * Muestra la página en el celular y devuelve la pestaña ya a la vista: { cual, evaluar, cerrar, alMorir }.
   *   alPaso('esperando')  no se pudo abrir solo: el operador tiene que abrir el navegador; sigue apenas lo haga
   *   sigue()              false = cancelaron
   *   anotar(texto)        qué fue pasando, para poder averiguar si algo falla
   */
  async function mostrar(op) {
    const anotar = op.anotar || (() => {});
    const orden = [...NAVEGADORES].sort((a, b) => (b === op.preferido) - (a === op.preferido));
    const abiertas = new Map();
    const dichos = new Set();
    const desde = Date.now();
    // El servidor de los celulares deja una conexión anotada por cada intento con los que se llaman "… (2)" (no reconoce
    // la que ya tiene, por el espacio). Con ésos se insiste más despacio.
    const calma = /\s/.test(op.udid) ? 2.5 : 1;
    let avisado = false, elegida = null, llamado = 0, llamadas = 0, abrio = false, vuelta = 0;
    // Prender el celular y abrir su navegador. Se repite si todavía no recibe órdenes (recién lo están preparando) y unas
    // veces más si no se ve nada: con el celular bloqueado no se abre, y así se abre solo cuando lo desbloquean.
    const llamar = async () => {
      llamado = Date.now();
      llamadas++;
      abrio = await teclas(op.servidor, op.udid, [TECLA_PRENDER, TECLA_NAVEGADOR]);
      anotar('teclas ' + (abrio ? 'ok' : 'no'));
    };
    // En Android una pestaña de un navegador que está atrás figura oculta: la buena es la que se ve.
    const aLaVista = async () => {
      for (const p of abiertas.values()) if (!p.muerta && await p.evaluar('document.visibilityState').catch(() => '') === 'visible') return p;
      return null;
    };
    await llamar();
    await espera(600);
    try {
      while (op.sigue() && Date.now() - desde < PACIENCIA) {
        const cual = orden[vuelta++ % orden.length]; // uno por vuelta
        const ya = abiertas.get(cual);
        if (!ya || ya.muerta) {
          abiertas.delete(cual);
          const p = await abrirPestana(cual, op).catch(e => {
            const que = `${cual}: ${e.message}`;
            if (!dichos.has(que)) { dichos.add(que); anotar(que); }
            return null;
          });
          if (p) { anotar(`${cual}: pestaña en ${p.version}`); abiertas.set(cual, p); }
        }
        elegida = await aLaVista();
        if (elegida) break;
        if (!avisado && Date.now() - desde > 7000) { avisado = true; op.alPaso('esperando'); }
        await espera((avisado ? 1200 : 450) * calma);
        if (Date.now() - llamado > (abrio ? 4000 : 3000) * calma && llamadas < (abrio ? 5 : 12)) await llamar();
      }
    } finally {
      for (const p of abiertas.values()) if (p !== elegida) p.cerrar();
    }
    if (!elegida) throw new Error(op.sigue() ? 'no se vio ningún navegador' : 'cancelado');
    anotar(`${elegida.cual}: a la vista`);
    setTimeout(() => { elegida.alHablar = op.alHablar; elegida.mensajes.splice(0).forEach(op.alHablar); }, 0);
    return elegida;
  }

  // ------------------------------------------------------------ las páginas que se ven en el celular
  const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const js = x => JSON.stringify(x).replace(/</g, '\\u003c');
  const hoja = (titulo, cuerpo, guion) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(titulo)}</title><style>
*{box-sizing:border-box}body{margin:0;background:#101311;color:#e7ebe8;font:17px/1.4 system-ui,sans-serif}
main{max-width:480px;margin:0 auto;padding:18px 16px 32px;display:grid;gap:16px}
h1{font-size:24px;margin:0}p{margin:0}.cel{color:#36c08f;font-weight:700}.suave{color:#a0aaa3;font-size:15px}
.fotos{display:flex;gap:8px;overflow-x:auto}.fotos img,.fotos video{height:210px;border-radius:12px;background:#212622;flex:none}
button{font:inherit;font-weight:700;border:0;border-radius:14px;padding:16px;width:100%;background:#25d366;color:#04281b}
button:disabled{background:#212622;color:#a0aaa3}button.otro{background:#212622;color:#e7ebe8}button.chico{background:none;color:#a0aaa3;font-weight:600;font-size:15px;padding:8px}
section{display:grid;gap:12px;border-top:1px solid #2c332e;padding-top:16px}[hidden]{display:none!important}
</style></head><body><main>${cuerpo}</main><script>
const $=id=>document.getElementById(id);const decir=m=>{try{nodoAviso(JSON.stringify(m))}catch(e){}};
${guion}</script></body></html>`;

  // fotos: [{ ruta, nombre, tipo, video }]
  function paginaPublicar({ celular, titulo, fotos }) {
    return hoja(titulo, `<div><p class="cel">${h(celular)}</p><h1>${h(titulo)}</h1></div><div class="fotos" id="fotos"></div>
<button id="compartir" disabled>Preparando…</button><p id="ayuda">Elegí <b>WhatsApp</b>, tocá <b>Mi estado</b> y enviá.</p>
<section id="fin" hidden><p><b>¿Ya salió en el estado?</b></p><button class="otro" id="si">Sí, ya está publicado</button></section>
<button class="chico" id="guardar">Guardar los flyers en este celular</button>`, `
const FOTOS=${js(fotos)};let archivos=[],tanda=0;const boton=$('compartir');
const tandas=()=>Math.ceil(archivos.length/10); // Android comparte hasta 10 por vez
function rotulo(){boton.textContent=tandas()>1?'Compartir en WhatsApp ('+(tanda+1)+' de '+tandas()+')':'Compartir en WhatsApp'}
async function compartir(){
  try{await navigator.share({files:archivos.slice(tanda*10,tanda*10+10)});tanda++;
    if(tanda<tandas()){rotulo();return}
    tanda=0;rotulo();$('fin').hidden=false;decir({que:'compartida'})}
  catch(e){if(e.name==='AbortError')decir({que:'cancelada'});else if(e.name!=='NotAllowedError'&&e.name!=='InvalidStateError'){$('ayuda').textContent='No se pudo compartir. Tocá "Guardar los flyers en este celular" y elegilos desde WhatsApp.';decir({que:'error',texto:e.name+': '+e.message})}}
}
function guardar(){
  archivos.forEach((a,i)=>setTimeout(()=>{const l=document.createElement('a');l.href=URL.createObjectURL(a);l.download=a.name;l.click()},i*700));
  $('ayuda').innerHTML='Quedan en Descargas. En WhatsApp: <b>Novedades</b>, <b>Mi estado</b> y elegilos de la galería.';$('fin').hidden=false;decir({que:'guardadas'});
}
boton.onclick=compartir;$('guardar').onclick=guardar;$('si').onclick=()=>{$('si').disabled=true;$('si').textContent='Listo';decir({que:'publicado'})};
(async()=>{
  for(const f of FOTOS){const b=await (await fetch(f.ruta)).blob();const a=new File([b],f.nombre,{type:f.tipo});archivos.push(a);
    const v=document.createElement(f.video?'video':'img');v.src=URL.createObjectURL(a);if(f.video){v.muted=true;v.playsInline=true}$('fotos').append(v)}
  if(navigator.canShare&&navigator.canShare({files:archivos.slice(0,10)})){boton.disabled=false;rotulo();decir({que:'lista'})}
  else{boton.hidden=true;$('ayuda').textContent='Este navegador no comparte fotos. Guardalas en el celular y elegilas desde WhatsApp.';decir({que:'no-comparte'})}
})().catch(e=>{boton.textContent='No llegaron los flyers';decir({que:'error',texto:String(e&&e.message||e)})});`);
  }

  // Al revés: el celular manda fotos a NODO, que quedan "Para revisar". Van en partes porque no hay otra vía de vuelta.
  function paginaMandar({ celular }) {
    return hoja('Mandar fotos a NODO', `<div><p class="cel">${h(celular)}</p><h1>Mandar fotos a NODO</h1></div>
<p>Elegí las fotos o los videos de este celular. En NODO quedan para aprobar.</p>
<input type="file" id="archivo" accept="image/*,video/*" multiple hidden><button id="elegir">Elegir fotos</button><p id="nota" class="suave"></p>`, `
const PARTE=300000;$('elegir').onclick=()=>$('archivo').click();
function texto(b){return new Promise((ok,mal)=>{const l=new FileReader();l.onload=()=>ok(l.result.slice(l.result.indexOf(',')+1));l.onerror=()=>mal(l.error);l.readAsDataURL(b)})}
$('archivo').onchange=async()=>{
  const fs=[...$('archivo').files];$('archivo').value='';if(!fs.length)return;$('elegir').disabled=true;let bien=0;
  for(const [i,f] of fs.entries()){
    $('nota').textContent='Mandando '+(i+1)+' de '+fs.length+'…';
    if(f.size>60e6){$('nota').textContent=f.name+' es muy pesado (más de 60 MB).';continue}
    const id=Date.now()+'-'+i,de=Math.max(1,Math.ceil(f.size/PARTE));
    for(let k=0;k<de;k++){decir({que:'foto',id,nombre:f.name,tipo:f.type,parte:k,de,datos:await texto(f.slice(k*PARTE,(k+1)*PARTE))});await new Promise(r=>setTimeout(r,0))}
    bien++;
  }
  $('elegir').disabled=false;$('elegir').textContent='Mandar más';$('nota').textContent=bien===1?'Mandaste 1. Ya se puede aprobar en NODO.':'Mandaste '+bien+'. Ya se pueden aprobar en NODO.';decir({que:'fin',cuantas:bien});
};
decir({que:'lista'});`);
  }

  window.enElCelular = { mostrar, paginaPublicar, paginaMandar };
})();
