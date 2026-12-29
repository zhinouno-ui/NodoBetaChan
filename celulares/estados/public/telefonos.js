'use strict';
/*
 * Los celulares y sus Estados de WhatsApp en una sola pantalla. Se usa sólo adentro de NODO operativo.
 *
 * Juan (4/12, 21/12 y 29/12): los Estados tienen que estar en la ventana de Celulares y los maneja el operador (elegir,
 * copiar, cambiar, agregar, aprobar lo que manda un celular). Un renglón por celular con los flyers del turno y un solo
 * botón principal: Publicar. "Mandado" no es "publicado": publicado lo dice el operador (o quien toca "Sí" en el celular),
 * porque desde acá no se puede ver si WhatsApp lo subió.
 *
 * window.nodoCelulares lo pone el preload de NODO: { servidor, lista, elegir, billeteras, billetera, ver, cerrar, reconectar }.
 */
window.vistaTelefonos = function (E) {
  const N = window.nodoCelulares;
  const { S, api, esc, btn, tog, mini, ICO } = E;
  const T = { oficina: '', celulares: [], billeteras: [], conectado: false, llego: false, turno: null, filtro: '', reconectando: false };
  const EN_CURSO = new Map(); // línea → lo que se está mandando a ese celular
  const ABIERTAS = new Set(); // pantallas que abrió Publicar: se cierran al terminar (las que abre el operador, no)
  const sinTildes = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // ------------------------------------------------------------ los celulares, en vivo
  const crudos = new Map();
  let tLista = 0, ultimosMandados = '';
  function conectar() {
    const u = new URL(N.servidor);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.search = '?action=goog-device-list';
    const ws = new WebSocket(u);
    ws.onmessage = e => {
      let m = null;
      try { m = JSON.parse(e.data); } catch { /* no es la lista */ }
      const lista = m && m.type === 'devicelist' ? m.data.list : m && m.type === 'device' ? [m.data.device] : null;
      if (!lista) return;
      if (m.type === 'devicelist') crudos.clear();
      for (const d of lista) {
        if (d && d.udid) crudos.set(d.udid, { udid: d.udid, state: d.state, pid: d.pid, 'ro.product.manufacturer': d['ro.product.manufacturer'], 'ro.product.model': d['ro.product.model'] });
      }
      clearTimeout(tLista);
      tLista = setTimeout(() => actualizar().catch(() => {}), T.llego ? 200 : 0);
    };
    ws.onclose = () => {
      if (T.conectado || !T.llego) { T.conectado = false; T.llego = true; repintar(); }
      setTimeout(conectar, 4000);
    };
  }
  // NODO (main) les pone nombre y orden, y sabe cuáles eligió esta oficina. Cada uno es una línea de Estados.
  async function actualizar() {
    const r = await N.lista([...crudos.values()]);
    if (!r || !r.ok) return;
    const antes = JSON.stringify([T.conectado, T.oficina, T.celulares, T.billeteras]);
    Object.assign(T, { oficina: r.oficina, celulares: r.celulares, conectado: true, llego: true });
    const b = N.billeteras ? await N.billeteras().catch(() => null) : null;
    if (b && b.ok) T.billeteras = b.billeteras;
    const lineas = r.celulares.map(({ serial, nombre, visible }) => ({ serial, nombre, visible }));
    const firma = JSON.stringify(lineas.slice().sort((a, b) => a.serial.localeCompare(b.serial)));
    if (lineas.length && firma !== ultimosMandados) {
      const { cambio } = await api('/api/nodo/celulares', { celulares: lineas });
      ultimosMandados = firma;
      if (cambio) return E.cargar(true);
    }
    if (antes !== JSON.stringify([T.conectado, T.oficina, T.celulares, T.billeteras])) repintar();
  }
  function repintar() { if (!S.e) return; E.marco(); if (S.vista === 'telefonos' && E.puedeRepintar()) E.render(); }

  // ------------------------------------------------------------ la pantalla
  const lineaDe = c => S.lineas.find(l => l.serial === c.serial) || null;
  const deLinea = id => { const l = S.lineas.find(x => x.id === id); return { l, c: T.celulares.find(x => x.serial === l?.serial) || null }; };
  // Los de la oficina. Si la PC de los celulares no contesta, los que ya se conocían.
  const suyos = () => T.celulares.length ? T.celulares.filter(c => c.visible)
    : S.lineas.filter(l => l.serial && !l.oculta).map(l => ({ serial: l.serial, nombre: l.nombre, conectado: false, visible: true }));
  const andando = c => T.conectado && c.conectado;
  // El turno que se ve y de qué día es. Hasta que arranca el primero de hoy sigue en curso el último de ayer: a las 2 de
  // la mañana, "Noche" es la que empezó anoche y no la que viene.
  function deAnoche() {
    if (!E.turnoActual().proximo) return null;
    const fecha = E.sumar(E.hoy(), -1), t = E.turnos().filter(x => E.cant(fecha, x.id) > 0).at(-1);
    return t && S.lineas.some(l => E.slotDe(l.id, fecha, t.id)?.fotos?.length) ? { t, fecha } : null;
  }
  const enCurso = () => deAnoche()?.t.id || E.turnoActual().id;
  function visto() {
    const ts = E.turnos(), ayer = deAnoche(), t = ts.find(x => x.id === T.turno) || ts.find(x => x.id === enCurso()) || ts[0];
    return ayer && ayer.t.id === t.id ? ayer : { t, fecha: E.hoy() };
  }
  const desdeCuando = ({ t, fecha }) => fecha < E.hoy() ? `Desde ayer a las ${t.hora}` : E.minutos(t.hora) > E.minAhora() ? `Empieza a las ${t.hora}` : `Desde las ${t.hora}`;

  // ------------------------------------------------------------ en qué celular está cada billetera de Chunior
  // Juan, 29/12: "faltaría identificar las billeteras con sus cuentas de Chunior para saber cuál corresponde abrir". NODO las
  // reconoce por el nombre; la que no, se elige una vez y queda.
  const suBilletera = c => T.billeteras.filter(b => b.serial === c.serial);
  const deQuien = b => esc(b.nombre) + (b.titular ? ` · ${esc(b.titular)}` : '');
  function billeteras() {
    if (!T.conectado || !T.billeteras.length) return '';
    const con = T.billeteras.filter(b => b.serial).sort((a, b) => b.portal - a.portal), sin = T.billeteras.filter(b => !b.serial), nombre = b => T.celulares.find(c => c.serial === b.serial)?.nombre || '';
    return `<section class="billeteras"><h2>Billeteras</h2>` + con.map(b => `<button type="button" class="bil" data-acc="tel-billetera" data-valor="${esc(b.nombre)}" title="${esc([b.alias && 'Alias ' + b.alias, b.portal && 'Es la que ven los jugadores ahora'].filter(Boolean).join('. '))}">`
        + `<b>${esc(b.nombre)}</b>${b.portal ? '<span class="chip acento">recibe ahora</span>' : ''}<small>${esc(b.titular || 'sin titular en Chunior')}</small><em>${esc(nombre(b))}</em></button>`).join('')
      + btn('tel-billeteras', sin.length ? (con.length ? `${sin.length === 1 ? 'Falta 1' : 'Faltan ' + sin.length}: elegir su celular` : 'Elegir en qué celular está cada una') : 'Cambiar de celular', '', 'chico fantasma') + `</section>`;
  }
  function dondeEstan() {
    const cs = suyos();
    E.abrirModal(`<h2>En qué celular está cada billetera</h2><p class="sub">Son las de Chunior. NODO las reconoce por el nombre; si alguna está en otro celular, elegilo acá.</p><div class="bil-tabla">${T.billeteras.map((b, i) => {
      const por = !b.elegida && cs.find(c => c.serial === b.serial);
      return `<label><span><b>${esc(b.nombre)}</b><small>${[b.titular, b.alias].filter(Boolean).map(esc).join(' · ') || 'sin titular en Chunior'}</small></span><select data-i="${i}"><option value="">${por ? esc(por.nombre) + ', por el nombre' : b.elegida ? 'Que la reconozca NODO' : 'Sin elegir'}</option>`
        + cs.filter(c => c !== por).map(c => `<option value="${esc(c.serial)}" ${b.elegida && b.serial === c.serial ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('') + `</select></label>`;
    }).join('')}</div><div class="fila" style="justify-content:flex-end">${btn('cerrar-modal', 'Cancelar')}${btn('tel-billeteras-ok', 'Guardar', '', 'primario')}</div>`);
  }

  function vista() {
    const v = visto(), { fecha, t } = v, cs = suyos();
    const conEstados = cs.filter(c => lineaDe(c)?.estados !== false), otros = cs.filter(c => lineaDe(c)?.estados === false);
    const turnos = conEstados.map(c => E.slotDe(lineaDe(c)?.id, fecha, t.id)).filter(s => s?.fotos?.length);
    const publicados = turnos.filter(s => s.publicado).length;
    const pend = E.fotosDe(E.REVISAR).length;
    const toca = S.e.tocan?.[fecha]; // la carpeta que le toca a ese día, si se eligió una por día
    let h = billeteras() + `<div class="cabecera"><div><h1>Estados · ${esc(t.nombre)}</h1><p class="sub">${esc(desdeCuando(v))}${turnos.length ? ` · ${publicados} de ${turnos.length} publicados` : ''}${toca ? ` · hoy toca <a href="#galeria">${esc(toca)}</a>` : ''}</p></div>`
      + `<div class="fila">${S.fotos.size ? btn('tel-subir', 'Subir flyers', 'subir', 'chico') : ''}<div class="toggle-grupo">${E.turnos().map(x => tog('tel-turno', 'turno', x.id, x.nombre, x.id === t.id)).join('')}</div>`
      + (cs.length > 9 ? `<input type="search" id="buscarCel" class="buscar-cel" placeholder="Buscar celular…" autocomplete="off" value="${esc(T.filtro)}">` : '') + `</div></div>`;
    if (!T.llego) h += `<p class="cargando">Buscando los celulares…</p>`;
    else if (!T.conectado) h += `<div class="avisos"><p>La PC de los celulares no contesta. Se vuelve a conectar solo; mientras tanto podés dejar listos los flyers.</p></div>`;
    else if (!cs.length) h += `<div class="avisos"><p>Esa PC no tiene ningún celular conectado. Probá con Reconectar.</p></div>`;
    if (!S.fotos.size) h += `<div class="tarjeta primera"><h2>Subí los flyers</h2><p class="sub">NODO los reparte entre los celulares y los turnos de toda la semana, sin repetir de más. Quedan guardados en esta PC.</p><div>${btn('tel-subir', 'Subir flyers', 'subir', 'primario grande')}</div></div>`;
    else if (!S.e.resumen.pool) h += `<div class="avisos"><p>Los flyers que hay están fuera de los Estados. En <a href="#galeria">Galería</a> entrá a la carpeta y activá “Usar en rotación”.</p></div>`;
    if (pend) h += `<div class="estado-galeria">${ICO.celulares}<div><b>${pend} foto${pend === 1 ? '' : 's'}</b> mandada${pend === 1 ? '' : 's'} desde los celulares espera${pend === 1 ? '' : 'n'} aprobación.</div>${btn('abrir-carpeta', 'Revisar', 'check', 'chico primario', `data-c="${E.REVISAR}"`)}</div>`;
    h += `<div class="celulares-estados">${conEstados.map(c => tarjeta(c, fecha, t)).join('')}</div>`;
    if (otros.length) h += `<section class="seccion"><h2>Otros celulares</h2><div class="celulares-otros">${otros.map(renglon).join('')}</div></section>`;
    if (T.conectado) {
      const todos = T.celulares.length;
      h += `<div class="fila pie-cel">${cs.some(c => !c.conectado) || !todos ? btn('tel-reconectar', T.reconectando ? 'Reconectando…' : 'Reconectar', 'rotar', 'chico', T.reconectando ? 'disabled' : '') : ''}`
        + (todos ? `<span class="chico">${cs.length < todos ? `Se ven ${cs.length} de los ${todos} celulares de esa PC.` : '¿Hay celulares de otra oficina?'}</span>${btn('tel-elegir', 'Elegir cuáles se ven', '', 'chico fantasma')}` : '') + `</div>`;
    }
    return h;
  }
  const verPantalla = c => andando(c)
    ? `<button type="button" class="enlace" data-acc="tel-ver" data-serial="${esc(c.serial)}">Ver pantalla</button>` : `<span class="chip peligro">Sin conexión</span>`;
  const masOpciones = l => `<button type="button" class="btn icono chico fantasma" data-acc="tel-menu" aria-label="Más opciones">${ICO.mas}</button>`;
  function renglon(c) {
    const l = lineaDe(c);
    return `<div class="item" data-linea="${esc(l?.id || '')}" data-serial="${esc(c.serial)}"><span class="cuerpo"><b>${esc(c.nombre)}</b>${suBilletera(c).map(b => `<small>${deQuien(b)}</small>`).join('')}</span>${verPantalla(c)}${l ? masOpciones(l) : ''}</div>`;
  }
  function tarjeta(c, fecha, t) {
    const l = lineaDe(c), s = l && E.slotDe(l.id, fecha, t.id), ids = s?.fotos || [];
    const { texto, boton, otro, clase = '' } = estado(c, l, s, ids, fecha, t.id);
    const bs = suBilletera(c), nombre = `<h3 title="${esc(c.nombre)}">${esc(c.nombre)}</h3>`;
    return `<article class="tarjeta cel ${andando(c) ? '' : 'apagado'} ${s?.publicado ? 'publicado' : ''}" data-linea="${esc(l?.id || '')}" data-serial="${esc(c.serial)}" data-fecha="${fecha}" data-turno="${esc(t.id)}" data-nombre="${esc(sinTildes(c.nombre))}">`
      + `<header>${bs.length ? `<div class="quien">${nombre}${bs.map(b => `<small>${deQuien(b)}</small>`).join('')}</div>` : nombre}${verPantalla(c)}${l ? masOpciones(l) : ''}</header>`
      + `<div class="tira ${ids.length > 3 ? 'muchas' : ''}">${ids.map((id, i) => mini(S.fotos.get(id), { acc: 'slot-foto', i, contener: true })).join('')}`
      + (l && S.fotos.size && !(s?.enviado || s?.publicado) ? `<button type="button" class="mas-foto" data-acc="agregar-foto" aria-label="Agregar un flyer" title="Agregar un flyer">${ICO.plus}</button>` : '')
      + `</div><footer><p class="${clase}">${texto}</p>${boton || ''}</footer>${otro ? `<div class="fila otro">${otro}</div>` : ''}</article>`;
  }
  // Qué dice y qué botón lleva cada celular. Un solo botón principal: el paso que sigue.
  function estado(c, l, s, ids, fecha, turno) {
    const va = l && EN_CURSO.get(l.id), p = va && (!va.turno || (va.turno === turno && va.fecha === fecha)) ? va : null;
    const publicar = (t, cls = 'primario') => btn('tel-publicar', t, '', cls, andando(c) ? '' : 'disabled');
    const yaEsta = btn('tel-publicado', 'Ya está publicado', 'check', 'primario');
    const cancelar = btn('tel-cancelar', 'Cancelar', '', 'fantasma chico');
    if (p?.fase === 'abriendo') return { texto: 'Abriendo los flyers en el celular…', boton: cancelar };
    if (p?.fase === 'esperando') return { texto: '<b>Desbloqueá el celular y abrí Chrome</b> (si pide algo, aceptá). Sigo solo.', boton: cancelar, clase: 'atento' };
    const detalle = btn('tel-detalle', 'Copiar el detalle', '', 'chico fantasma');
    if (p?.fase === 'error' && !p.turno) return { texto: 'No se pudieron traer las fotos de este celular.', boton: btn('tel-cancelar', 'Cerrar'), otro: detalle, clase: 'mal' };
    if (p?.fase === 'error') return { texto: 'No se pudo mostrar en este celular.', boton: publicar('Probar de nuevo'), otro: btn('tel-publicado', 'Lo publiqué a mano', '', 'chico fantasma') + detalle, clase: 'mal' };
    if (p?.fase === 'fotos') return { texto: p.texto, boton: cancelar };
    if (p?.fase === 'lista') return { texto: 'En el celular: <b>WhatsApp</b>, <b>Mi estado</b> y enviar.', boton: yaEsta, otro: btn('tel-publicar', 'Mandar de nuevo', '', 'chico fantasma'), clase: 'atento' };
    if (p?.fase === 'compartida') return { texto: '<b>¿Ya salió en el estado?</b>', boton: yaEsta, otro: btn('tel-publicar', 'No, mandar de nuevo', '', 'chico fantasma'), clase: 'atento' };
    if (s?.publicado) return { texto: `${ICO.check} Publicado ${E.hhmm(s.publicado)}`, clase: 'bien' };
    if (!ids.length) return { texto: S.fotos.size ? 'Sin flyers en este turno.' : 'Todavía sin flyers.' };
    if (s?.enviado) return { texto: `Mandado al celular ${E.hhmm(s.enviado)}.`, boton: yaEsta, otro: publicar('Mandar de nuevo', 'chico fantasma'), clase: 'atento' };
    return { texto: `${ids.length} flyer${ids.length === 1 ? '' : 's'}`, boton: publicar('Publicar') };
  }
  function pintarTarjeta(id) {
    const vieja = document.querySelector(`.cel[data-linea="${id}"]`), { c } = deLinea(id);
    if (S.vista !== 'telefonos' || !vieja || !c) return;
    const caja = document.createElement('div');
    const { fecha, t } = visto();
    caja.innerHTML = tarjeta(c, fecha, t);
    vieja.replaceWith(caja.firstChild);
    filtrar();
  }
  function filtrar() {
    const f = sinTildes(T.filtro.trim());
    for (const e of document.querySelectorAll('.celulares-estados .cel')) e.hidden = !!f && !e.dataset.nombre.includes(f);
  }

  // ------------------------------------------------------------ publicar: los flyers al navegador del celular
  const recordado = serial => { try { return localStorage.getItem('navegador.' + serial) || ''; } catch { return ''; } };
  const recordar = (serial, cual) => { try { localStorage.setItem('navegador.' + serial, cual); } catch { /* da igual */ } };
  const poner = (id, p, cambios) => { if (EN_CURSO.get(id) !== p) return; Object.assign(p, cambios); pintarTarjeta(id); };
  function terminar(id) {
    const p = EN_CURSO.get(id);
    if (!p) return;
    p.cancelada = true;
    EN_CURSO.delete(id);
    if (p.pestana) p.pestana.cerrar();
  }
  function listo(id) {
    terminar(id);
    const { l } = deLinea(id);
    if (l && ABIERTAS.delete(l.serial)) N.cerrar(l.serial);
  }
  async function enElCelular(id, { fase, pagina, archivo, alHablar, datos = {} }) {
    const { l, c } = deLinea(id);
    if (!l || !c || !andando(c)) throw new Error('Ese celular no está conectado');
    terminar(id);
    const p = { fase, desde: Date.now(), pasos: [], cancelada: false, pestana: null, nombre: c.nombre, ...datos };
    EN_CURSO.set(id, p);
    pintarTarjeta(id);
    N.ver(c.serial).then(r => { if (r && r.nueva) ABIERTAS.add(c.serial); }).catch(() => {}); // su pantalla, al lado
    try {
      p.pestana = await window.enElCelular.mostrar({
        servidor: N.servidor, udid: c.udid, preferido: recordado(c.serial), pagina: pagina(c), archivo,
        alHablar: m => { if (EN_CURSO.get(id) === p) Promise.resolve(alHablar(m, p)).catch(e => E.toast(e.message, 'error')); },
        alPaso: f => poner(id, p, { fase: f }), sigue: () => !p.cancelada,
        anotar: t => p.pasos.push(`${((Date.now() - p.desde) / 1000).toFixed(1)} ${t}`),
      });
      if (p.cancelada) return void p.pestana.cerrar();
      recordar(c.serial, p.pestana.cual);
      // La cerraron en el celular o se cortó: lo ya mandado queda anotado en el turno.
      p.pestana.alMorir = () => { if (EN_CURSO.get(id) === p) { EN_CURSO.delete(id); pintarTarjeta(id); } };
    } catch (e) {
      if (p.cancelada) return;
      p.pasos.push('final: ' + e.message);
      poner(id, p, { fase: 'error' });
    }
  }
  // Lo que el menú Compartir de Android acepta: estos formatos y hasta 50 MB juntos.
  const FORMATOS = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.jfif': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm' };
  const mb = n => Math.round(n / 1e6) + ' MB';
  async function publicar(id, fecha, turno) {
    const ids = (E.slotDe(id, fecha, turno)?.fotos || []).filter(x => S.fotos.has(x));
    if (!ids.length) throw new Error('Ese turno no tiene flyers');
    const peso = ids.reduce((a, x) => a + S.fotos.get(x).tam, 0);
    if (peso > 48e6) throw new Error(`Los flyers de este turno pesan ${mb(peso)} juntos y el celular acepta 48. Cambiá el video más pesado (${esc(S.fotos.get(ids.slice().sort((a, b) => S.fotos.get(b).tam - S.fotos.get(a).tam)[0]).nombre)})`);
    const fotos = ids.map((x, i) => {
      const f = S.fotos.get(x), ext = (/\.[a-z0-9]+$/i.exec(f.archivo) || [''])[0].toLowerCase(), tipo = FORMATOS[ext];
      if (!tipo) throw new Error(`${f.nombre} no se puede mandar: el celular no comparte archivos ${ext || 'sin tipo'}. Subilo en JPG o MP4`);
      return { id: x, ruta: '/f/' + (i + 1), nombre: `estado-${i + 1}${ext}`, tipo, video: f.tipo === 'video' };
    });
    await enElCelular(id, {
      fase: 'abriendo', datos: { fecha, turno },
      pagina: c => window.enElCelular.paginaPublicar({ celular: c.nombre, titulo: 'Estados · ' + E.nombreTurno(turno), fotos: fotos.map(({ id: _, ...f }) => f) }),
      archivo: async ruta => {
        const f = fotos.find(x => x.ruta === ruta);
        return f ? { tipo: f.tipo, datos: await (await fetch('/f/' + f.id)).arrayBuffer() } : null;
      },
      alHablar: async (m, p) => {
        if (m.que === 'lista' || m.que === 'no-comparte') {
          poner(id, p, { fase: 'lista' });
          await marcar(id, fecha, turno, { enviado: true });
          if (m.que === 'lista') p.pestana.evaluar('compartir()').catch(() => {}); // el menú Compartir, ya abierto
        } else if (m.que === 'compartida' || m.que === 'guardadas') poner(id, p, { fase: 'compartida' });
        else if (m.que === 'publicado') await publicado(id, fecha, turno);
        else if (m.que === 'error') p.pasos.push('página: ' + m.texto);
      },
    });
  }
  async function marcar(id, fecha, turno, que) {
    await api('/api/plan/marcar', { linea: id, fecha, turno, ...que });
    await E.cargar(true);
    pintarTarjeta(id);
  }
  async function publicado(id, fecha, turno) {
    await marcar(id, fecha, turno, { publicado: true });
    listo(id);
    pintarTarjeta(id);
  }

  // Fotos que manda el celular: llegan en partes y quedan en "Para revisar".
  function traerFotos(id) {
    const partes = new Map();
    let cola = Promise.resolve(), llegaron = 0;
    const guardar = async (f, celular) => {
      const blob = new Blob(f.datos, { type: f.tipo });
      const r = await fetch(`/api/subir?${new URLSearchParams({ carpeta: E.REVISAR, nombre: f.nombre, por: celular })}`, { method: 'PUT', body: blob, headers: { 'Content-Type': f.tipo || 'application/octet-stream' } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${f.nombre}: ${j.error || 'no se pudo guardar'}`);
      if (!j.duplicada) { llegaron++; await E.subirMiniatura(j.foto.id, blob, j.foto.tipo).catch(() => {}); }
    };
    return enElCelular(id, {
      fase: 'abriendo', pagina: c => window.enElCelular.paginaMandar({ celular: c.nombre }), archivo: async () => null,
      alHablar: async (m, p) => {
        if (m.que === 'lista') return poner(id, p, { fase: 'fotos', texto: 'En el celular tocá <b>Elegir fotos</b>.' });
        if (m.que === 'foto') {
          const f = partes.get(m.id) || { nombre: String(m.nombre || 'foto').slice(0, 120), tipo: String(m.tipo || ''), datos: [] };
          partes.set(m.id, f);
          f.datos[m.parte] = Uint8Array.from(atob(m.datos), x => x.charCodeAt(0));
          if (m.parte === 0) poner(id, p, { texto: `Recibiendo ${esc(f.nombre)}…` });
          if (f.datos.filter(Boolean).length === m.de) { partes.delete(m.id); cola = cola.then(() => guardar(f, p.nombre)).catch(e => E.toast(e.message, 'error')); }
        }
        if (m.que === 'fin') {
          await cola;
          listo(id);
          await E.cargar(true);
          pintarTarjeta(id);
          E.toast(llegaron ? `Llegaron ${llegaron} de ${p.nombre}: aprobalas para que salgan` : 'No llegó nada nuevo: ya estaban', '', llegaron ? { t: 'Revisar', fn: () => E.ir('galeria', E.REVISAR) } : null);
          llegaron = 0;
        }
      },
    });
  }

  // ------------------------------------------------------------ elegir los de la oficina
  function elegir() {
    E.abrirModal(`<h2>Celulares de ${esc(T.oficina || 'esta oficina')}</h2><p class="sub">Marcá los de esta oficina. Los demás no se van a ver en esta PC.</p>`
      + `<div class="elegir-cel">${T.celulares.map(c => `<label><input type="checkbox" value="${esc(c.serial)}" ${c.visible ? 'checked' : ''}> ${esc(c.nombre)}</label>`).join('')}</div>`
      + `<div class="fila" style="justify-content:flex-end">${btn('cerrar-modal', 'Cancelar')}${btn('tel-elegir-ok', 'Guardar', '', 'primario')}</div>`);
  }

  const de = el => { const x = el.closest('[data-linea]').dataset, v = visto(); return [x.linea, x.fecha || v.fecha, x.turno || v.t.id]; };
  const acciones = {
    'tel-turno': el => { const id = el.dataset.valor; T.turno = id === enCurso() ? null : id; E.render(); },
    'tel-subir': () => {
      const a = carpeta => { S.destinoSubida = carpeta; document.getElementById('inputArchivos').click(); };
      const cs = [...S.carpetas.values()].filter(c => c.nombre !== E.REVISAR && !c.espejo);
      if (cs.length < 2) return a(cs[0]?.nombre || 'General');
      E.menu('¿En qué carpeta van?', cs.map(c => ({ t: c.nombre, sub: c.rot ? '' : 'Esta carpeta no sale en los Estados', ico: 'galeria', fn: () => a(c.nombre) })));
    },
    'tel-ver': async el => { ABIERTAS.delete(el.dataset.serial); const r = await N.ver(el.dataset.serial); if (!r || !r.ok) throw new Error('No se pudo abrir la pantalla. Probá de nuevo.'); },
    'tel-billetera': async el => {
      const b = T.billeteras.find(x => x.nombre === el.dataset.valor), c = b && T.celulares.find(x => x.serial === b.serial);
      if (!c) return dondeEstan();
      if (!andando(c)) throw new Error(`${c.nombre} no está conectado`);
      ABIERTAS.delete(c.serial);
      const r = await N.ver(c.serial);
      if (!r || !r.ok) throw new Error('No se pudo abrir la pantalla. Probá de nuevo.');
      E.toast(`${b.app ? `Abrí ${b.app} en ` : 'Se abrió '}${c.nombre}${b.titular ? `. La cuenta es de ${b.titular}` : ''}`);
    },
    'tel-billeteras': dondeEstan,
    'tel-billeteras-ok': async () => {
      for (const s of document.querySelectorAll('.bil-tabla select')) {
        const b = T.billeteras[Number(s.dataset.i)]; if (!b || s.value === (b.elegida ? b.serial : '')) continue;
        const r = await N.billetera(b.nombre, s.value);
        if (!r || !r.ok) throw new Error('No se pudo guardar. Probá de nuevo.');
      }
      E.cerrarModal();
      const r = await N.billeteras(); if (r && r.ok) T.billeteras = r.billeteras;
      E.render();
    },
    'tel-publicar': el => publicar(...de(el)),
    'tel-publicado': el => publicado(...de(el)),
    'tel-cancelar': el => { const [id] = de(el); terminar(id); pintarTarjeta(id); },
    'tel-detalle': el => { const p = EN_CURSO.get(de(el)[0]); return E.copiarTexto(['Estados en el celular · ' + p.nombre, ...p.pasos].join('\n')); },
    'tel-reconectar': async () => {
      T.reconectando = true; E.render();
      const r = await N.reconectar().catch(() => null);
      T.reconectando = false; E.render();
      E.toast(r && r.ok ? 'Listo. Si falta alguno, fijate que esté prendido y con Wi-Fi.' : 'No se pudo reconectar. Avisale al encargado.', r && r.ok ? '' : 'error');
    },
    'tel-elegir': elegir,
    'tel-elegir-ok': async () => {
      const cajas = [...document.querySelectorAll('.elegir-cel input')], van = cajas.filter(x => x.checked).map(x => x.value);
      if (!van.length) throw new Error('Marcá por lo menos uno');
      const r = await N.elegir(van.length === cajas.length ? null : van);
      if (!r || !r.ok) throw new Error('No se pudo guardar. Probá de nuevo.');
      E.cerrarModal();
      await actualizar();
    },
    'tel-menu': el => {
      const [id, fecha, turno] = de(el), { l, c } = deLinea(id), s = E.slotDe(id, fecha, turno), ops = [];
      const plan = (ruta, listo) => async () => { const r = await api(ruta, { linea: id, fecha, turno }); await E.cargar(); E.toast(typeof listo === 'function' ? listo(r) : listo); };
      const suelta = que => async () => { terminar(id); await marcar(id, fecha, turno, que); };
      if (l.estados !== false) {
        if (s?.fotos?.length && !s.enviado && !s.publicado) ops.push({ t: 'Cambiar todos los flyers', sub: 'Elige otros para este turno', ico: 'rotar', fn: plan('/api/plan/rehacer', 'Cambiados') });
        if (s?.fotos?.length) ops.push({ t: 'Poner estos mismos en todos los celulares', sub: 'En este turno, salvo los que ya se mandaron', ico: 'copiar', fn: plan('/api/plan/copiar', r => `Listo en ${r.copiados} celular${r.copiados === 1 ? '' : 'es'}${r.salteados ? ` (${r.salteados} ya estaba${r.salteados === 1 ? '' : 'n'} mandado${r.salteados === 1 ? '' : 's'})` : ''}`) });
        if (s?.publicado) ops.push({ t: 'No se publicó: volver atrás', ico: 'x', fn: suelta({ liberar: true }) });
        else if (s?.enviado) ops.push({ t: 'Volver a elegir los flyers', sub: 'Todavía no se publicó', ico: 'x', fn: suelta({ liberar: true }) });
        else if (s?.fotos?.length) ops.push({ t: 'Marcar como publicado', sub: 'Lo subiste a mano', ico: 'check', fn: () => publicado(id, fecha, turno) });
        ops.push({ t: 'Ver la semana de este celular', ico: 'semana', fn: () => { E.elegirLinea(id); E.ir('semana'); } });
        if (c && andando(c)) ops.push({ t: 'Traer fotos de este celular', sub: 'Quedan para aprobar en Galería', ico: 'subir', fn: () => traerFotos(id) });
      }
      const sube = l.estados === false;
      ops.push({ t: sube ? 'Que también suba estados' : 'Este celular no sube estados', ico: sube ? 'plus' : 'pausa', fn: async () => { terminar(id); await api('/api/nodo/sube-estados', { linea: id, sube }); await E.cargar(); } });
      E.menu(l.nombre, ops);
    },
  };
  // Al cerrar la ventana no quedan pestañas de NODO abiertas en los celulares.
  window.addEventListener('pagehide', () => { for (const id of [...EN_CURSO.keys()]) terminar(id); });
  document.addEventListener('input', e => { if (e.target.id === 'buscarCel') { T.filtro = e.target.value; filtrar(); } });
  conectar();

  return {
    acciones, vista, despues: filtrar,
    editable: (fecha, turno) => { const a = deAnoche(); return !!a && a.fecha === fecha && a.t.id === turno; },
    titulo: () => T.oficina ? 'Celulares · ' + T.oficina : 'Celulares',
    cuenta: () => {
      const cs = suyos(), bien = cs.filter(andando).length;
      return !T.llego ? '' : !T.conectado ? '<span class="chip peligro">Sin conexión</span>'
        : `<span class="chip ok">${bien} conectado${bien === 1 ? '' : 's'}</span>${cs.length > bien ? `<span class="chip peligro">${cs.length - bien} sin conexión</span>` : ''}`;
    },
  };
};
