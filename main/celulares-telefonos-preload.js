'use strict';

// ── CÓMO SE VE Y SE MANEJA EN NODO EL "TELÉFONOS" DE LA ENCARGADA ─────────────────────────────────────
//
// Corre en las ventanas que NODO abre sobre ese servidor (ver celulares-telefonos.js). La página de ella no se
// toca: NODO pone lo suyo encima.
//   · La ventana de Celulares muestra la pantalla de NODO con los celulares y sus Estados (celulares/estados, que corre en
//     esta PC). Acá sólo se le da con qué abrir un celular y saber cuáles son de la oficina.
//   · Si los Estados no arrancaron, queda una lista de NODO sobre la página de la encargada; y si tampoco, su página.
//   · En cada celular: Ctrl no hace zoom, el teclado de la PC escribe en el celular, Ctrl+V pega lo copiado en
//     la PC, lo que se copia en el celular queda copiado en la PC y, si se corta, se vuelve a conectar solo.

const { ipcRenderer, contextBridge, webFrame } = require('electron');

const argumento = (nombre) => (process.argv.find((a) => a.startsWith(`--${nombre}=`)) || '').slice(nombre.length + 3);
const ESTADOS = argumento('nodo-estados');
const SIN_ESTADOS = argumento('nodo-sin-estados');

if (/^https?:$/.test(location.protocol)) {
  if (ESTADOS && location.origin === ESTADOS) {
    contextBridge.exposeInMainWorld('nodoCelulares', {
      servidor: argumento('nodo-servidor'),
      lista: (celulares) => ipcRenderer.invoke('celulares:telefonos-lista', { celulares }),
      elegir: (seriales) => ipcRenderer.invoke('celulares:telefonos-elegir', { seriales }),
      billeteras: () => ipcRenderer.invoke('celulares:telefonos-billeteras'),
      billetera: (nombre, serial) => ipcRenderer.invoke('celulares:telefonos-billetera', { nombre: String(nombre || ''), serial: String(serial || '') }),
      ver: (serial) => ipcRenderer.invoke('celulares:telefonos-ver', { serial: String(serial || '') }),
      cerrar: (serial) => ipcRenderer.invoke('celulares:telefonos-cerrar', { serial: String(serial || '') }),
      reconectar: () => ipcRenderer.invoke('celulares:telefonos-reconectar'),
    });
  } else if (/[#!&?]action=stream(?:&|$)/.test(location.hash)) {
    contextBridge.exposeInMainWorld('nodoCelular', {
      copiar: (texto) => ipcRenderer.invoke('celulares:telefonos-copiar', { texto: String(texto || '') }),
    });
    webFrame.executeJavaScript(`(${enLaPantalla.toString()})()`).catch(() => {});
  } else {
    enLaLista();
  }
}

// ── La pantalla de un celular ─────────────────────────────────────────────────────────────────────────
// Corre adentro de la página (no en el preload) y antes que su código: tiene que ver el canal que abre la página
// para hablar con el celular y los toques del mouse.
function enLaPantalla() {
  if (window.nodoPantalla) return;
  window.nodoPantalla = true;
  const datos = new URLSearchParams(location.hash.replace(/^#!?/, ''));
  const udid = datos.get('udid') || '';
  const WS = window.WebSocket;
  let canal = null, abiertoDesde = 0, saliendo = false, ultimoPegado = '', escribiendo = 0;

  window.addEventListener('pagehide', () => { saliendo = true; });
  window.WebSocket = class extends WS {
    constructor(...a) {
      super(...a);
      if (/[?&]action=proxy-adb(?:&|$)/.test(String(a[0]))) tomar(this);
    }
  };
  function tomar(ws) {
    canal = ws;
    ws.addEventListener('open', () => { abiertoDesde = Date.now(); });
    ws.addEventListener('message', (e) => { destapar(); recibir(e.data); });
    ws.addEventListener('close', () => { if (!saliendo && canal === ws) perdido(); });
  }

  // ── Carteles ──
  const estilo = 'position:fixed;left:50%;transform:translateX(-50%);z-index:2147483647;border-radius:10px;font:600 14px system-ui,sans-serif;max-width:92vw;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.45);';
  function poner(id, etiqueta, css, texto) {
    let e = document.getElementById(id);
    if (!e) { e = document.createElement(etiqueta); e.id = id; e.style.cssText = css; (document.body || document.documentElement).appendChild(e); }
    e.textContent = texto;
    return e;
  }
  function aviso(texto, dura = 1800) {
    const e = poner('nodo-aviso', 'div', estilo + 'bottom:22px;background:#1f7a4d;color:#fff;padding:8px 14px;pointer-events:none', texto);
    clearTimeout(e.reloj);
    e.reloj = setTimeout(() => e.remove(), dura);
  }
  function tapar(texto) {
    poner('nodo-tapa', 'div', 'position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;background:rgba(10,14,12,.9);color:#e6f4ec;font:600 16px/1.5 system-ui,sans-serif', texto);
  }
  function destapar() { const e = document.getElementById('nodo-tapa'); if (e) e.remove(); }
  document.addEventListener('DOMContentLoaded', () => { if (!abiertoDesde) tapar('Conectando con el celular…'); });

  // ── De la PC al celular ──
  function enviar(tamano, llenar) {
    if (!canal || canal.readyState !== 1) return false;
    const v = new DataView(new ArrayBuffer(tamano));
    llenar(v);
    canal.send(v.buffer);
    return true;
  }
  function conTexto(cabeza, texto) {
    const bytes = new TextEncoder().encode(texto);
    return enviar(cabeza.length + 4 + bytes.length, (v) => {
      cabeza.forEach((b, i) => v.setUint8(i, b));
      v.setUint32(cabeza.length, bytes.length);
      new Uint8Array(v.buffer).set(bytes, cabeza.length + 4);
    });
  }
  const escribir = (texto) => conTexto([1], texto);
  function pegar(texto) {
    if (!canal || canal.readyState !== 1) { aviso('Todavía no hay conexión con el celular'); return; }
    ultimoPegado = texto;
    clearTimeout(escribiendo);
    // Los R92X no aceptan pegar: se escribe letra por letra, igual que en la página de la encargada.
    if (/R92X/i.test(udid)) {
      const letras = [...texto];
      const seguir = () => {
        if (!letras.length) { aviso('Listo'); return; }
        escribir(letras.shift());
        escribiendo = setTimeout(seguir, 120);
      };
      aviso('Escribiendo en el celular…', 120 * letras.length + 1000);
      seguir();
      return;
    }
    conTexto([9, 1], texto);
    aviso('Pegado en el celular');
  }

  const enUnaCaja = (e) => !!(e.target && e.target.matches && e.target.matches('textarea,select,input:not([type=checkbox]):not([type=radio]):not([type=button])'));
  // Códigos de Android (KeyEvent). Lo que tiene letra va como texto: así salen bien la ñ, los acentos y los signos.
  const TECLAS = { Enter: 66, Backspace: 67, Delete: 112, Tab: 61, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Home: 122, End: 123, PageUp: 92, PageDown: 93, Escape: 111 };
  const CON_CTRL = { a: 29, c: 31, x: 52, z: 54 };
  function tecla(e) {
    if (enUnaCaja(e)) {
      // Se escribe en una caja de la página: que la página no mande además esas teclas al celular.
      if (e.target.parentNode) e.target.parentNode.addEventListener(e.type, (x) => x.stopPropagation(), { once: true });
      return;
    }
    e.stopImmediatePropagation(); // la página usa Ctrl para el zoom de dos dedos
    const altGr = e.getModifierState('AltGraph');
    const ctrl = e.ctrlKey && !altGr;
    if (ctrl && e.code === 'KeyV') return; // el navegador avisa con "paste", más abajo
    const codigo = ctrl ? CON_CTRL[e.key.toLowerCase()] : TECLAS[e.key];
    if (codigo) {
      e.preventDefault();
      enviar(14, (v) => {
        v.setUint8(1, e.type === 'keyup' ? 1 : 0);
        v.setInt32(2, codigo);
        v.setInt32(6, e.repeat ? 1 : 0);
        v.setInt32(10, (e.shiftKey ? 1 : 0) | (ctrl ? 0x1000 : 0));
      });
    } else if (!ctrl && (!e.altKey || altGr) && e.key.length === 1) {
      e.preventDefault();
      if (e.type === 'keydown') escribir(e.key);
    }
  }
  window.addEventListener('keydown', tecla, true);
  window.addEventListener('keyup', tecla, true);
  window.addEventListener('paste', (e) => {
    if (enUnaCaja(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const texto = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
    if (texto) pegar(texto); else aviso('No hay ningún texto copiado en la PC');
  }, true);
  // Ctrl apretado con el mouse: para la página son dos dedos. Se le saca el Ctrl y queda un toque común.
  for (const tipo of ['mousedown', 'mousemove', 'mouseup', 'wheel']) {
    window.addEventListener(tipo, (e) => { if (e.ctrlKey) Object.defineProperty(e, 'ctrlKey', { value: false }); }, true);
  }

  // ── Del celular a la PC ──
  const MARCA = 'scrcpy_message';
  function recibir(d) {
    if (!(d instanceof ArrayBuffer) || d.byteLength < MARCA.length + 5) return;
    const b = new Uint8Array(d);
    for (let i = 0; i < MARCA.length; i++) if (b[i] !== MARCA.charCodeAt(i)) return;
    const v = new DataView(d, MARCA.length);
    if (v.getUint8(0) !== 0) return; // 0 = el celular copió algo
    const largo = v.getInt32(1);
    if (largo <= 0 || MARCA.length + 5 + largo > d.byteLength) return;
    const texto = new TextDecoder().decode(new Uint8Array(d, MARCA.length + 5, largo));
    if (texto === ultimoPegado) return; // es el eco de lo que se pegó desde acá
    // Con la ventana en uso se copia solo. Si no, se ofrece: alguien puede estar usando el celular en la mano y no
    // hay que pisarle al operador el alias que tiene copiado.
    if (document.hasFocus()) { aLaPc(texto); return; }
    const boton = poner('nodo-copiar', 'button', estilo + 'top:10px;background:#1f7a4d;color:#fff;border:0;padding:8px 12px;cursor:pointer', 'Copiar en la PC: ' + texto);
    boton.onclick = () => { boton.remove(); aLaPc(texto); };
    clearTimeout(boton.reloj);
    boton.reloj = setTimeout(() => boton.remove(), 15000);
  }
  function aLaPc(texto) {
    Promise.resolve(window.nodoCelular.copiar(texto)).then((r) => aviso(r && r.ok ? 'Copiado en la PC' : 'No se pudo copiar en la PC'), () => aviso('No se pudo copiar en la PC'));
  }

  // ── Si se corta ──
  // Se mira la lista del servidor hasta que el celular esté listo y recién ahí se recarga. Si el programa que
  // muestra la pantalla está parado en el celular, se pide que arranque.
  const real = (s) => { const m = /^adb-(.+?)-[A-Za-z0-9]{6}(?:\s*\(\d+\))?(?:\._adb-tls-connect\._tcp\.?)?$/.exec(String(s)); return m ? m[1] : String(s); };
  function perdido() {
    let veces = 0;
    try {
      if (!abiertoDesde || Date.now() - abiertoDesde < 15000) veces = Number(sessionStorage.getItem('nodoCortes')) || 0;
      sessionStorage.setItem('nodoCortes', String(veces + 1));
    } catch (_) {}
    tapar('Se cortó la conexión con el celular. Se vuelve a conectar solo…');
    setTimeout(mirar, Math.min(1000 * 2 ** veces, 15000));
  }
  function mirar() {
    const lista = new URL(location.href);
    lista.hash = '';
    lista.search = '?action=goog-device-list';
    lista.protocol = lista.protocol === 'https:' ? 'wss:' : 'ws:';
    let pedido = 0;
    const ws = new WS(lista.toString());
    ws.onclose = () => {
      if (saliendo) return;
      tapar('La PC de los celulares no contesta. Se vuelve a conectar solo…');
      setTimeout(mirar, 5000);
    };
    ws.onmessage = (e) => {
      let m = null;
      try { m = JSON.parse(e.data); } catch (_) {}
      const todos = m && m.type === 'devicelist' ? m.data.list : m && m.type === 'device' ? [m.data.device] : null;
      if (!todos) return;
      const este = todos.filter((c) => c && real(c.udid) === real(udid));
      const listo = este.find((c) => c.state === 'device');
      if (!listo) {
        if (este.length || m.type === 'devicelist') tapar('El celular no está conectado a la PC del encargado. Se abre solo cuando vuelva.');
        return;
      }
      if (!(Number(listo.pid) > 0)) {
        tapar('Preparando el celular…');
        if (Date.now() - pedido > 15000) {
          pedido = Date.now();
          ws.send(JSON.stringify({ id: 1, type: 'start_server', data: { udid: listo.udid, pid: -1 } }));
        }
        return;
      }
      if (listo.udid !== udid) { // por Wi-Fi puede volver con otro nombre interno
        datos.set('udid', listo.udid);
        const suCanal = new URL(datos.get('ws'));
        suCanal.searchParams.set('udid', listo.udid);
        datos.set('ws', suCanal.toString());
        location.hash = '#!' + datos;
      }
      saliendo = true;
      location.reload();
    };
  }

  // ── Botones de la página, en castellano ──
  const TITULOS = { Power: 'Prender o apagar la pantalla', 'Volume up': 'Subir el volumen', 'Volume down': 'Bajar el volumen', Back: 'Atrás', Home: 'Inicio', Overview: 'Aplicaciones abiertas', 'Take screenshot': 'Sacar una captura', 'Fullscreen Mode': 'Pantalla completa', More: 'Más opciones' };
  window.addEventListener('load', () => {
    let vueltas = 0;
    const traducir = setInterval(() => {
      for (const e of document.querySelectorAll('[title]')) {
        if (TITULOS[e.title]) e.title = TITULOS[e.title];
        else if (e.title === 'Capture keyboard') e.style.display = 'none'; // el teclado ya escribe siempre
      }
      if (++vueltas > 20) clearInterval(traducir);
    }, 500);
  });
}

// ── La lista de celulares de la oficina ───────────────────────────────────────────────────────────────
function enLaLista() {
  const base = new URL(location.href);
  base.hash = '';
  base.search = '';
  const crudos = new Map();
  let vista = null, caida = false, eligiendo = false, filtro = '', espera = 0;

  const h = (etiqueta, props, ...hijos) => {
    const e = Object.assign(document.createElement(etiqueta), props || {});
    e.append(...hijos.filter(Boolean));
    return e;
  };
  const CSS = `
    :host { position: fixed; inset: 0; z-index: 2147483647; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .todo { height: 100%; overflow: auto; background: #121513; color: #e7ece9; font: 15px/1.45 system-ui, "Segoe UI", sans-serif; }
    main { max-width: 1100px; margin: 0 auto; padding: 18px 16px 32px; }
    .fila { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; }
    h1 { font-size: 24px; margin: 0; }
    .suave { color: #9aa59f; font-size: 13px; }
    .pastilla { border-radius: 999px; padding: 3px 10px; font-size: 13px; font-weight: 600; white-space: nowrap; }
    .ok { background: rgba(52,211,153,.12); color: #34d399; }
    .mal { background: rgba(248,113,113,.12); color: #f87171; }
    .aviso { margin: 14px 0 0; padding: 10px 14px; border-radius: 10px; background: rgba(251,191,36,.12); color: #fbbf24; font-weight: 600; }
    input[type=search] { width: 100%; max-width: 340px; margin: 14px 0; padding: 10px 12px; border-radius: 10px; border: 1px solid #2a312d; background: #1b201d; color: #e7ece9; font: inherit; }
    .grilla { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
    .cel { background: #1b201d; border: 1px solid #2a312d; border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; min-width: 0; }
    .cel.apagado { opacity: .65; }
    .cel .pastilla { align-self: flex-start; }
    .nombre { font-weight: 700; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    label.cel { flex-direction: row; align-items: center; justify-content: flex-start; cursor: pointer; }
    label.cel input { width: 18px; height: 18px; flex: none; accent-color: #1f9d6b; }
    button { font: inherit; border-radius: 10px; border: 1px solid #2a312d; background: #232a26; color: #e7ece9; padding: 9px 14px; cursor: pointer; }
    button:hover { border-color: #3c4741; }
    button:disabled { opacity: .45; cursor: default; }
    button.primario { background: #1f9d6b; border-color: #1f9d6b; color: #fff; font-weight: 700; }
    button.enlace { background: none; border: 0; padding: 0; color: #60a5fa; text-decoration: underline; font-size: 13px; }
    .derecha { margin-left: auto; }
    .pie { margin-top: 20px; }`;

  const oficina = h('span', { className: 'suave' });
  const cuentaOk = h('span', { className: 'pastilla ok', hidden: true });
  const cuentaMal = h('span', { className: 'pastilla mal', hidden: true });
  const reconectar = h('button', { type: 'button', className: 'derecha', textContent: 'Reconectar', title: 'Vuelve a conectar los celulares que se cayeron', onclick: volverAConectar });
  const cartel = h('div', { className: 'aviso', textContent: 'Conectando con los celulares…' });
  const buscar = h('input', { type: 'search', placeholder: 'Buscar celular…', autocomplete: 'off', oninput: () => { filtro = buscar.value; pintar(); } });
  const grilla = h('div', { className: 'grilla' });
  const pie = h('div', { className: 'pie fila' });
  const capa = h('div', { id: 'nodo-celulares' });
  capa.attachShadow({ mode: 'open' }).append(
    h('style', { textContent: CSS }),
    h('div', { className: 'todo' }, h('main', null,
      h('div', { className: 'fila' }, h('h1', { textContent: 'Celulares' }), oficina, cuentaOk, cuentaMal, reconectar),
      cartel, buscar, grilla, pie)));
  const colocar = () => document.documentElement.appendChild(capa);
  if (document.documentElement) colocar(); else document.addEventListener('DOMContentLoaded', colocar, { once: true });

  // Si la lista no llega, se saca lo de NODO y queda la página de la encargada.
  const rendirse = setTimeout(() => { if (!vista) capa.remove(); }, 10000);

  function decir(texto) { cartel.textContent = texto || ''; cartel.hidden = !texto; }
  const sinTildes = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function pintar() {
    if (!vista) return;
    const todos = vista.celulares, suyos = todos.filter((c) => c.visible);
    const bien = suyos.filter((c) => c.conectado).length, mal = suyos.length - bien;
    oficina.textContent = vista.oficina;
    cuentaOk.textContent = bien + (bien === 1 ? ' conectado' : ' conectados');
    cuentaMal.textContent = mal + ' sin conexión';
    cuentaOk.hidden = caida || !bien;
    cuentaMal.hidden = caida || !mal;
    reconectar.hidden = eligiendo;
    if (caida) decir('La PC de los celulares no contesta. Se vuelve a conectar solo…');
    else decir(eligiendo ? `Marcá los celulares de ${vista.oficina || 'esta oficina'}. Los demás no se van a ver en esta PC.` : todos.length ? '' : 'Esa PC no tiene ningún celular conectado. Probá con Reconectar.');
    const van = (eligiendo ? todos : suyos).filter((c) => sinTildes(c.nombre).includes(sinTildes(filtro.trim())));
    buscar.hidden = !filtro && (eligiendo ? todos : suyos).length < 7;
    grilla.replaceChildren(...van.map(eligiendo ? tarjetaElegir : tarjeta));
    pie.replaceChildren(...(eligiendo ? pieElegir() : pieLista(suyos.length, todos.length)));
  }
  function tarjeta(c) {
    const nombre = h('div', { className: 'nombre', textContent: c.nombre, title: c.nombre });
    if (!c.conectado) return h('div', { className: 'cel apagado' }, nombre, h('span', { className: 'pastilla mal', textContent: 'Sin conexión' }));
    const ver = h('button', { type: 'button', className: 'primario', textContent: 'Ver pantalla', disabled: caida });
    ver.onclick = async () => {
      ver.disabled = true;
      const r = await ipcRenderer.invoke('celulares:telefonos-ver', { serial: c.serial }).catch(() => null);
      ver.disabled = false;
      if (!r || !r.ok) decir('No se pudo abrir ' + c.nombre + '. Probá de nuevo.');
    };
    return h('div', { className: 'cel' }, nombre, ver);
  }
  const marcados = new Set();
  function tarjetaElegir(c) {
    const caja = h('input', { type: 'checkbox', checked: marcados.has(c.serial) });
    caja.onchange = () => { if (caja.checked) marcados.add(c.serial); else marcados.delete(c.serial); };
    return h('label', { className: 'cel' }, caja, h('div', { className: 'nombre', textContent: c.nombre, title: c.nombre }));
  }
  function pieLista(suyos, todos) {
    const elegir = h('button', { type: 'button', className: 'enlace', textContent: 'Elegir cuáles se ven' });
    elegir.onclick = () => {
      eligiendo = true; filtro = buscar.value = '';
      marcados.clear();
      vista.celulares.forEach((c) => { if (c.visible) marcados.add(c.serial); });
      pintar();
    };
    return [
      todos ? h('span', { className: 'suave', textContent: suyos < todos ? `Se ven ${suyos} de los ${todos} celulares de esa PC.` : '¿Hay celulares de otra oficina?' }) : null,
      todos ? elegir : null,
      h('span', { className: 'suave', textContent: SIN_ESTADOS === 'ocupado' ? 'Los Estados de WhatsApp están abiertos en otro NODO de esta PC. Usá ése, o cerralo y volvé a tocar Celulares.'
        : 'Los Estados de WhatsApp no se pudieron abrir en esta PC. Cerrá esta ventana y volvé a tocar Celulares.', style: 'flex-basis:100%' }),
    ].filter(Boolean);
  }
  function pieElegir() {
    const guardar = async (seriales) => {
      const r = await ipcRenderer.invoke('celulares:telefonos-elegir', { seriales }).catch(() => null);
      if (!r || !r.ok) { decir('No se pudo guardar. Probá de nuevo.'); return; }
      eligiendo = false; filtro = buscar.value = '';
      await actualizar();
    };
    return [
      h('button', { type: 'button', className: 'primario', textContent: 'Guardar', onclick: () => { if (marcados.size) guardar([...marcados]); else decir('Marcá por lo menos uno.'); } }),
      h('button', { type: 'button', textContent: 'Mostrar todos', onclick: () => guardar(null) }),
      h('button', { type: 'button', textContent: 'Cancelar', onclick: () => { eligiendo = false; filtro = buscar.value = ''; pintar(); } }),
      h('button', { type: 'button', className: 'enlace derecha', textContent: 'Abrir la página del encargado', onclick: () => capa.remove() }),
    ];
  }

  async function volverAConectar() {
    reconectar.disabled = true;
    reconectar.textContent = 'Reconectando…';
    let r = null;
    try { const x = await fetch(new URL('gw-reconnect-caidos', base)); if (x.ok) r = await x.json(); } catch (_) {}
    reconectar.disabled = false;
    reconectar.textContent = 'Reconectar';
    decir(r && r.ok !== false ? 'Listo. Si falta alguno, fijate que esté prendido y con Wi-Fi.' : 'No se pudo reconectar. Avisale al encargado.');
    setTimeout(pintar, 6000);
  }

  // NODO (main) ordena la lista, le pone los nombres y sabe cuáles eligió esta oficina.
  async function actualizar() {
    const r = await ipcRenderer.invoke('celulares:telefonos-lista', { celulares: [...crudos.values()] }).catch(() => null);
    if (!r || !r.ok) return;
    clearTimeout(rendirse);
    vista = r;
    pintar();
  }
  function conectar() {
    const u = new URL(base);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.search = '?action=goog-device-list';
    const ws = new WebSocket(u.toString());
    ws.onmessage = (e) => {
      let m = null;
      try { m = JSON.parse(e.data); } catch (_) {}
      const lista = m && m.type === 'devicelist' ? m.data.list : m && m.type === 'device' ? [m.data.device] : null;
      if (!lista) return;
      if (m.type === 'devicelist') crudos.clear();
      for (const d of lista) {
        if (d && d.udid) crudos.set(d.udid, { udid: d.udid, state: d.state, pid: d.pid, 'ro.product.manufacturer': d['ro.product.manufacturer'], 'ro.product.model': d['ro.product.model'] });
      }
      caida = false;
      clearTimeout(espera);
      espera = setTimeout(actualizar, vista ? 200 : 0);
    };
    ws.onclose = () => { caida = true; pintar(); setTimeout(conectar, 4000); };
  }
  conectar();
}
