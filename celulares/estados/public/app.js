'use strict';
/* Flyers y Estados — interfaz única para la PC (administra) y los celulares (PWA del operador). */
(function () {
  // ------------------------------------------------------------ utilidades
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = encodeURIComponent;
  // Servida adentro de NODO Celulares, todo va bajo /estados/ (el portero con clave la reenvía).
  const BASE = /^\/estados(\/|$)/.test(location.pathname) ? '/estados' : '';
  // Adentro de NODO operativo, con los celulares del enlace de siempre (telefonos.js): la primera pestaña son ellos con
  // los flyers del turno, y no hay nada de ADB ni de vincular dispositivos.
  const EN_NODO = !!(window.nodoCelulares && window.vistaTelefonos);
  const INICIO = EN_NODO ? 'telefonos' : 'hoy';
  let V = null;
  if (EN_NODO) document.documentElement.dataset.theme = 'dark'; // como el resto de NODO
  const pad = n => String(n).padStart(2, '0');
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const DIAS_C = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const ORDEN = [1, 2, 3, 4, 5, 6, 0];
  const MOVIL = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const PUEDE_COMPARTIR = (() => {
    try { return !!(window.isSecureContext && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] })); }
    catch { return false; }
  })();

  const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICO = {
    hoy: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    semana: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    galeria: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>'),
    celulares: svg('<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>'),
    ajustes: svg('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'),
    compartir: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
    descargar: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
    subir: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>'),
    check: svg('<path d="M20 6 9 17l-5-5"/>'),
    enviar: svg('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>'),
    mas: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
    x: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
    izq: svg('<path d="m15 18-6-6 6-6"/>'),
    der: svg('<path d="m9 18 6-6-6-6"/>'),
    carpeta: svg('<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>'),
    rotar: svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
    basura: svg('<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
    pin: svg('<path d="M12 17v5M9 10.8V4h6v6.8l3 3.2v2H6v-2Z"/>'),
    pausa: svg('<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>'),
    play: svg('<path d="m6 3 14 9-14 9Z"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    candado: svg('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
    copiar: svg('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
    video: svg('<path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/>'),
    alerta: svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>'),
    chat: svg('<path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5Z"/>'),
    editar: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  };

  function leer(k, d) { try { const v = localStorage.getItem('ge_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }
  function guardarL(k, v) { try { localStorage.setItem('ge_' + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }

  // ------------------------------------------------------------ fechas (hora del servidor)
  const fUTC = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const fStr = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const sumar = (s, n) => fStr(new Date(fUTC(s).getTime() + n * 864e5));
  const dow = s => fUTC(s).getUTCDay();
  const lunesDe = s => { const d = dow(s); return sumar(s, d === 0 ? -6 : 1 - d); };
  const minutos = h => { const [a, b] = String(h || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); };
  const ahoraSrv = () => new Date(Date.now() + S.desfase - S.e.tz * 60000);
  const hoy = () => fStr(ahoraSrv());
  const minAhora = () => { const d = ahoraSrv(); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const etiqueta = s => `${DIAS_C[dow(s)]} ${fUTC(s).getUTCDate()}`;
  const rangoTxt = (a, b) => `${fUTC(a).getUTCDate()} ${MESES_C[fUTC(a).getUTCMonth()]} – ${fUTC(b).getUTCDate()} ${MESES_C[fUTC(b).getUTCMonth()]}`;
  const hhmm = ms => { const x = new Date(ms - S.e.tz * 60000); return `${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`; };
  const fechaChip = f => { const [, m, d] = String(f).split('-').map(Number); return d + ' ' + MESES_C[(m || 1) - 1]; };
  const fechaCorta = ms => { const x = new Date(ms - S.e.tz * 60000); return `${x.getUTCDate()} ${MESES_C[x.getUTCMonth()]} ${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`; };
  const fmtH = h => h >= 48 ? `${(h / 24).toFixed(1).replace('.', ',')} días` : `${Math.round(h)} h`;
  const fmtTam = b => b > 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
  function haceTxt(ms) {
    if (!ms) return 'nunca';
    const m = Math.round((Date.now() + S.desfase - ms) / 60000);
    if (m < 2) return 'recién';
    if (m < 60) return `hace ${m} min`;
    if (m < 1440) return `hace ${Math.round(m / 60)} h`;
    return `hace ${Math.round(m / 1440)} días`;
  }

  // ------------------------------------------------------------ estado
  const S = {
    e: null, desfase: 0, fotos: new Map(), carpetas: new Map(), lineas: [],
    vista: INICIO, linea: leer('linea', null), carpeta: null,
    seleccionando: false, sel: new Set(), semana: 0,
    adb: null, dispositivos: null, borrador: null, registro: null,
    listos: new Map(), instalarEvt: null, sinConexion: false, menuOps: [], picker: null, visor: null,
  };

  const cfg = () => S.e.config;
  const turnos = () => [...cfg().turnos].sort((a, b) => minutos(a.hora) - minutos(b.hora));
  const lineaAct = () => cfg().lineas.find(l => l.id === S.linea) || cfg().lineas[0];
  const slotDe = (l, f, t) => S.e.plan?.[l]?.[f]?.[t] || null;
  const cant = (f, t) => +(cfg().cantidades?.[dow(f)]?.[t] || 0);
  const nombreTurno = id => cfg().turnos.find(t => t.id === id)?.nombre || id;
  const nombreAlbum = () => (cfg().carpetaCelular || '').split('/').pop() || 'Estados';
  function turnoActual() {
    const ts = turnos(), m = minAhora();
    let act = null;
    for (const t of ts) if (minutos(t.hora) <= m && cant(hoy(), t.id) > 0) act = t;
    if (act) return { id: act.id, proximo: false };
    const prox = ts.find(t => cant(hoy(), t.id) > 0) || ts[0];
    return { id: prox?.id, proximo: true };
  }
  function elegibleCli(f, linea, d, turno, fecha) {
    const c = S.carpetas.get(f.carpeta);
    if (!c || !c.rot || f.pausada) return false;
    if (c.dias?.length && !c.dias.includes(d)) return false;
    if (c.fechas?.length && !(fecha && c.fechas.includes(fecha))) return false;
    if (c.turnos?.length && !c.turnos.includes(turno)) return false;
    if (c.lineas?.length && !c.lineas.includes(linea)) return false;
    return true;
  }
  function resumenReglas(c) {
    const p = [];
    if (c.dias?.length) p.push(ORDEN.filter(d => c.dias.includes(d)).map(d => DIAS_C[d]).join(', '));
    if (c.fechas?.length) p.push(c.fechas.map(fechaChip).join(', '));
    if (c.turnos?.length) p.push(c.turnos.map(nombreTurno).join(', '));
    if (c.lineas?.length) p.push(c.lineas.map(id => cfg().lineas.find(l => l.id === id)?.nombre || id).join(', '));
    const txt = p.length ? p.join(' · ') : 'todos los días y turnos';
    return c.obligatoria ? txt + ' · sí o sí' : txt;
  }

  // ------------------------------------------------------------ servidor
  async function api(ruta, datos) {
    const op = { method: datos === undefined ? 'GET' : 'POST', headers: {} };
    if (datos !== undefined) { op.headers['Content-Type'] = 'application/json'; op.body = JSON.stringify(datos); }
    let r;
    try { r = await fetch(ruta, op); } catch { throw new Error(EN_NODO ? 'Los Estados se cortaron. Cerrá esta ventana y volvé a tocar Celulares' : 'Sin conexión con la PC de la oficina'); }
    let j = null;
    try { j = await r.json(); } catch { /* sin JSON */ }
    if (r.status === 401) { setTimeout(() => location.reload(), 800); throw new Error((j && j.error) || 'Sin acceso'); }
    if (!r.ok) throw new Error((j && j.error) || `Error ${r.status}`);
    return j;
  }

  async function cargar(silencioso) {
    try {
      const t0 = Date.now();
      const e = await api(BASE + '/api/estado');
      S.desfase = e.ahora - Math.round((t0 + Date.now()) / 2);
      S.e = e;
      S.lineas = e.config.lineas; // todas; a los turnos van sólo las que suben estados
      if (EN_NODO) e.config.lineas = S.lineas.filter(l => l.estados !== false && !l.oculta);
      S.sinConexion = false;
      S.fotos = new Map(e.fotos.map(f => [f.id, f]));
      S.carpetas = new Map(e.carpetas.map(c => [c.nombre, c]));
      if (!e.config.lineas.some(l => l.id === S.linea)) S.linea = e.config.lineas[0]?.id;
      if (S.carpeta && !S.carpetas.has(S.carpeta)) S.carpeta = null;
      for (const id of [...S.sel]) if (!S.fotos.has(id)) S.sel.delete(id);
      pintarMarco();
      pintarAviso();
      if (!silencioso || puedeRepintar()) render();
    } catch (err) {
      S.sinConexion = true;
      if (!S.e) {
        $('#vista').innerHTML = `<div class="instalar"><div><img src="${BASE}/icono-192.png" alt=""><h1>Sin conexión</h1><p class="sub">${esc(err.message)}. ${EN_NODO ? '' : 'Revisá que la PC de la oficina esté prendida y el celular conectado.'}</p><button class="btn primario" data-acc="reintentar">Reintentar</button></div></div>`;
      } else {
        pintarAviso();
        if (!silencioso) toast(err.message, 'error');
      }
    }
  }
  const puedeRepintar = () => $('#modal').hidden && !S.visor && S.vista !== 'ajustes' && !document.activeElement?.matches?.('input, select, textarea');

  // ------------------------------------------------------------ marco
  const SECCIONES = [
    EN_NODO ? { id: 'telefonos', t: 'Celulares', ico: 'celulares' } : { id: 'hoy', t: 'Hoy', ico: 'hoy' },
    { id: 'semana', t: 'Semana', ico: 'semana' },
    { id: 'galeria', t: 'Galería', ico: 'galeria' },
    ...(EN_NODO ? [] : [{ id: 'celulares', t: 'Celulares', ico: 'celulares', admin: true, encargado: true }]),
    { id: 'ajustes', t: 'Ajustes', ico: 'ajustes', admin: true, encargado: true },
  ];
  // Celulares y Ajustes son de la PC del encargado. Una oficina que entra por NODO (perfil) recibe
  // encargado:false: aprueba, arma y copia, pero no asigna celulares ni toca ajustes.
  const esEncargado = () => !!S.e?.admin && S.e.encargado !== false;
  const puedeVer = s => (!s.admin || S.e.admin) && (!s.encargado || esEncargado());
  function pintarMarco() {
    if (!S.e) return;
    const secs = SECCIONES.filter(puedeVer), porAprobar = EN_NODO ? fotosDe(REVISAR).length : 0;
    const rotulo = s => `${ICO[s.ico]}<span>${s.t}${s.id === 'galeria' && porAprobar ? ` <b class="cuenta" title="Para aprobar">${porAprobar}</b>` : ''}</span>`;
    $('#tabs').innerHTML = secs.map(s => `<button class="tab" data-vista="${s.id}" data-acc="ir" data-a="${s.id}">${rotulo(s)}</button>`).join('');
    $('#tabbar').innerHTML = secs.map(s => `<button data-vista="${s.id}" data-acc="ir" data-a="${s.id}">${rotulo(s)}</button>`).join('');
    const ls = cfg().lineas;
    $('#selLinea').innerHTML = ls.map(l => `<option value="${esc(l.id)}" ${l.id === S.linea ? 'selected' : ''}>${esc(l.nombre)}</option>`).join('');
    $('#nombreApp').textContent = V ? V.titulo() : cfg().nombre || 'Flyers y Estados';
    if (V) $('#cuentaCel').innerHTML = V.cuenta();
    marcarTabs();
  }
  function marcarTabs() {
    $('#selLineaCaja').hidden = cfg().lineas.length < 2 || (EN_NODO && S.vista !== 'semana');
    $('#cuentaCel').hidden = S.vista !== 'telefonos';
    $$('[data-vista]').forEach(b => b.classList.toggle('activo', b.dataset.vista === S.vista));
  }
  function pintarAviso() {
    const el = $('#aviso');
    let txt = '';
    if (S.sinConexion) txt = EN_NODO ? 'Los Estados se cortaron. Cerrá esta ventana y volvé a tocar Celulares.' : 'Sin conexión con la PC de la oficina. Lo que ves puede estar desactualizado.';
    else if (S.e && MOVIL && cfg().soloApp && !STANDALONE && !window.isSecureContext && !S.e.admin) txt = 'Estás entrando por WiFi sin HTTPS: funciona desde el navegador, pero para instalarla como app conectá el celular por USB a la PC (o pedí la dirección HTTPS de la oficina).';
    el.textContent = txt;
    el.hidden = !txt;
  }

  function leerRuta() {
    const h = decodeURIComponent(location.hash.slice(1));
    const [v, ...resto] = h.split('/');
    const q = new URLSearchParams(location.search).get('v');
    const valida = x => SECCIONES.some(s => s.id === x);
    S.vista = valida(v) ? v : valida(q) ? q : (S.vista || INICIO);
    S.carpeta = S.vista === 'galeria' && resto.length ? resto.join('/') : null;
  }
  function ir(v, carpeta) {
    const h = '#' + v + (carpeta ? '/' + enc(carpeta) : '');
    if (location.hash !== h) location.hash = h;
    else { leerRuta(); render(); }
  }
  window.addEventListener('hashchange', () => {
    leerRuta();
    S.seleccionando = false;
    S.sel.clear();
    if (S.vista === 'celulares' && esEncargado()) cargarCelulares();
    if (S.vista === 'ajustes') S.borrador = null;
    render();
    window.scrollTo(0, 0);
  });

  function render() {
    if (!S.e) return;
    const sec = SECCIONES.find(s => s.id === S.vista);
    if (sec && !puedeVer(sec)) S.vista = INICIO;
    marcarTabs();
    if (debeInstalar()) { $('#vista').innerHTML = vistaInstalar(); return; }
    const fn = { telefonos: V && V.vista, hoy: vistaHoy, semana: vistaSemana, galeria: vistaGaleria, celulares: vistaCelulares, ajustes: vistaAjustes }[S.vista] || vistaHoy;
    $('#vista').innerHTML = fn();
    despues();
    if (V && S.vista === 'telefonos') V.despues();
  }
  const debeInstalar = () => cfg().soloApp && MOVIL && !STANDALONE && window.isSecureContext && !S.e.admin;

  function despues() {
    const faltan = $$('#vista .mini[data-id]').map(el => S.fotos.get(el.dataset.id)).filter(f => f && !f.thumb);
    encolarMinis(faltan);
    const qr = $('#qrOficina');
    if (qr) pintarQR(qr, qr.dataset.texto);
    precargarCompartir();
  }

  // ------------------------------------------------------------ piezas
  const btn = (acc, t, ico, cls = '', extra = '') => `<button type="button" class="btn ${cls}" data-acc="${acc}" ${extra}>${ico ? ICO[ico] : ''}${t ? `<span>${t}</span>` : ''}</button>`;
  const tog = (acc, tipo, valor, t, on) => `<button type="button" class="tog ${on ? 'on' : ''}" data-acc="${acc}" data-tipo="${tipo}" data-valor="${esc(valor)}" aria-pressed="${on}">${esc(t)}</button>`;
  function urlMini(f) {
    if (f.thumb) return `${BASE}/t/${f.id}?v=${f.thumb}`;
    if (f.tipo === 'video' || /\.(heic|heif)$/i.test(f.archivo)) return '';
    return `${BASE}/f/${f.id}`;
  }
  function mini(f, o = {}) {
    const attrs = `${o.acc ? `data-acc="${o.acc}"` : ''} ${o.i != null ? `data-i="${o.i}"` : ''} ${f ? `data-id="${f.id}"` : ''}`;
    if (!f) return `<div class="mini faltante" ${attrs}>Eliminada</div>`;
    const u = urlMini(f);
    const marcas = [];
    if (o.marcas) {
      if (f.pausada) marcas.push(`<i title="Pausada: no entra en la rotación">${ICO.pausa}</i>`);
      if (f.fija) marcas.push(`<i title="Fija: sale en todos sus turnos">${ICO.pin}</i>`);
    }
    return `<button type="button" class="mini ${o.contener ? 'contener' : ''} ${o.sel ? 'sel' : ''}" ${attrs} aria-label="${esc(f.nombre)}">`
      + (u ? `<img loading="lazy" decoding="async" src="${u}" alt="">` : `<span class="ico-centro">${f.tipo === 'video' ? ICO.video : ICO.galeria}</span>`)
      + (f.tipo === 'video' ? `<span class="marca-video">${ICO.play}</span>` : '')
      + (marcas.length ? `<span class="marcas">${marcas.join('')}</span>` : '')
      + (o.check ? `<span class="check">${ICO.check}</span>` : '')
      + (o.num ? `<span class="num">${o.num}</span>` : '')
      + `</button>`;
  }
  const intentWa = () => `intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=${cfg().paqueteWhatsapp || 'com.whatsapp'};end`;

  // ------------------------------------------------------------ vista: Hoy
  function vistaHoy() {
    const h0 = hoy(), d = fUTC(h0), act = turnoActual(), l = lineaAct();
    let h = `<div class="cabecera"><div><h1>${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}</h1><p class="sub">${esc(l?.nombre || '')}${act.proximo ? ' · todavía no empezó el primer turno' : ''}</p></div>`
      + (S.e.admin ? `<div class="fila">${btn('ir', 'Ver la semana', 'semana', '', 'data-a="semana"')}</div>` : '') + `</div>`;
    if (!S.e.resumen.pool) h += vacioPool();
    const pend = S.e.admin ? fotosDe(REVISAR).length : 0;
    if (pend) h += `<div class="estado-galeria">${ICO.celulares}<div><b>${pend} foto${pend === 1 ? '' : 's'}</b> mandada${pend === 1 ? '' : 's'} desde los celulares espera${pend === 1 ? "" : "n"} aprobación.</div>${btn('abrir-carpeta', 'Revisar', 'check', 'chico primario', `data-c="${REVISAR}"`)}</div>`;
    if (esEncargado() && !l?.serial && S.e.pc) h += `<div class="estado-galeria">${ICO.celulares}<div>Asigná un celular a <b>${esc(l?.nombre || 'esta línea')}</b> en <a href="#celulares">Celulares</a> para copiar los flyers directo a su galería.</div></div>`;
    const tarjetas = turnos().map(t => tarjetaTurno(h0, t, t.id === act.id)).filter(Boolean);
    h += tarjetas.join('') || `<div class="vacio">Hoy no hay turnos con flyers configurados.</div>`;
    const man = sumar(h0, 1);
    const filas = turnos().map(t => filaTurno(man, t, false)).filter(Boolean);
    if (filas.length) h += `<section class="seccion"><h2>Mañana · ${DIAS[dow(man)]}</h2><div class="tarjeta">${filas.join('')}</div></section>`;
    return h;
  }
  function vacioPool() {
    return `<div class="tarjeta"><h2>Todavía no hay flyers en rotación</h2><p class="sub">${S.e.admin
      ? 'Andá a <a href="#galeria">Galería</a>, subí los flyers a una carpeta y activá <b>Usar en rotación</b>. El sistema arma solo los turnos de toda la semana.'
      : 'La oficina todavía no cargó flyers para rotar.'}</p></div>`;
  }
  function tarjetaTurno(fecha, t, actual) {
    const s = slotDe(S.linea, fecha, t.id), n = cant(fecha, t.id), ids = s?.fotos || [], l = lineaAct();
    if (!n && !ids.length) return '';
    const chips = [];
    if (actual) chips.push(`<span class="chip acento">Ahora</span>`);
    if (s?.publicado) chips.push(`<span class="chip ok">${ICO.check} Publicado ${hhmm(s.publicado)}</span>`);
    if (s?.bloqueado) chips.push(`<span class="chip">${ICO.candado} Bloqueado</span>`);
    let galeria = '';
    if (s?.enviado) galeria = `<div class="estado-galeria">${ICO.check}<div>Ya están en la galería del celular, álbum <b>${esc(nombreAlbum())}</b> (copiadas a las ${hhmm(s.enviado)}).</div></div>`;
    else if (s?.errorEnvio) galeria = `<div class="estado-galeria error">${ICO.alerta}<div>No se pudieron copiar al celular: ${esc(s.errorEnvio)}</div></div>`;
    const acc = [];
    if (ids.length) {
      if (PUEDE_COMPARTIR && MOVIL) acc.push(btn('compartir', 'Compartir a WhatsApp', 'compartir', 'primario grande'));
      if (MOVIL && s?.enviado && /Android/i.test(navigator.userAgent)) acc.push(`<a class="btn ${PUEDE_COMPARTIR ? '' : 'primario grande'}" href="${intentWa()}">${ICO.chat}<span>Abrir WhatsApp</span></a>`);
      if (S.e.admin && l?.serial) {
        acc.push(btn('enviar-cel', s?.enviado ? 'Copiar de nuevo' : 'Copiar al celular', 'enviar', s?.enviado ? '' : 'primario'));
        acc.push(btn('abrir-wa', 'Abrir WhatsApp en el celular', 'chat'));
      }
      acc.push(btn('descargar-slot', MOVIL ? 'Descargar' : 'Descargar ZIP', 'descargar'));
      acc.push(btn('publicado', s?.publicado ? 'Desmarcar publicado' : 'Marcar publicado', 'check', s?.publicado ? 'fantasma' : ''));
    }
    const vacio = `<div class="vacio">${n ? 'Todavía sin fotos asignadas.' : 'Sin flyers en este turno.'}${S.e.admin && n && S.e.resumen.pool ? ' ' + btn('completar', 'Armar ahora', 'rotar', 'chico') : ''}</div>`;
    return `<section class="tarjeta turno ${actual ? 'actual' : ''}" data-fecha="${fecha}" data-turno="${esc(t.id)}">`
      + `<header><div class="titulo-turno"><h2>${esc(t.nombre)}</h2><span class="hora">${esc(t.hora)}</span></div><div class="estado-slot">${chips.join('')}</div></header>`
      + (ids.length ? `<div class="grilla-turno">${ids.map((id, i) => mini(S.fotos.get(id), { acc: 'ver-slot', i, contener: true, num: i + 1 })).join('')}</div>` : vacio)
      + galeria
      + (acc.length ? `<div class="acciones">${acc.join('')}</div>` : '')
      + `</section>`;
  }

  // ------------------------------------------------------------ vista: Semana
  function vistaSemana() {
    const base = sumar(lunesDe(hoy()), S.semana * 7), fin = sumar(base, 6), admin = S.e.admin;
    const r = S.e.resumen.porLinea[S.linea];
    let h = `<div class="cabecera"><div><h1>Semana</h1><p class="sub">${rangoTxt(base, fin)} · ${esc(lineaAct()?.nombre || '')}</p></div><div class="fila">`
      + `<button class="btn icono" data-acc="semana" data-d="-1" aria-label="Semana anterior">${ICO.izq}</button>`
      + (S.semana ? btn('semana', 'Esta semana', '', '', 'data-d="0"') : '')
      + `<button class="btn icono" data-acc="semana" data-d="1" aria-label="Semana siguiente">${ICO.der}</button>`
      + (admin && fin >= hoy() ? btn('regenerar', 'Regenerar', 'rotar', 'primario') : '') + `</div></div>`;
    if (r) {
      h += `<div class="resumen"><div class="dato"><b>${r.elegibles}</b><span>fotos en rotación</span></div><div class="dato"><b>${r.demanda}</b><span>publicaciones por semana</span></div>`
        + `<div class="dato"><b>${r.elegibles ? fmtH(r.auto) : '—'}</b><span>cada foto vuelve cada</span></div><div class="dato"><b>${fmtH(r.minimo)}</b><span>separación mínima</span></div></div>`;
    }
    const avisos = S.e.generacion?.avisos || [];
    if (admin && avisos.length) h += `<div class="avisos">${avisos.map(a => `<p>${esc(a)}</p>`).join('')}</div>`;
    h += `<div class="semana">`;
    for (let i = 0; i < 7; i++) {
      const f = sumar(base, i);
      const filas = turnos().map(t => filaTurno(f, t, admin)).filter(Boolean).join('');
      h += `<article class="tarjeta dia ${f === hoy() ? 'hoy' : ''} ${f < hoy() ? 'pasado' : ''}"><header><h3>${DIAS[dow(f)]} ${fUTC(f).getUTCDate()} ${f === hoy() ? '<span class="chip acento">Hoy</span>' : ''}${S.e.tocan?.[f] ? ` <span class="chip">${esc(S.e.tocan[f])}</span>` : ''}</h3></header>${filas || '<p class="chico">Sin turnos.</p>'}</article>`;
    }
    return h + `</div>`;
  }
  function filaTurno(f, t, admin) {
    const s = slotDe(S.linea, f, t.id), n = cant(f, t.id), ids = s?.fotos || [];
    if (!n && !ids.length) return '';
    const estado = s?.publicado ? `<span class="chip ok" title="Publicado">${ICO.check}</span>`
      : s?.enviado ? `<span class="chip acento" title="${EN_NODO ? 'Mandado' : 'Copiado'} al celular">${ICO.enviar}</span>`
        : s?.bloqueado ? `<span class="chip" title="Bloqueado">${ICO.candado}</span>` : '';
    const futuro = f >= hoy();
    return `<div class="fila-turno" data-fecha="${f}" data-turno="${esc(t.id)}">`
      + `<div class="etq">${esc(t.nombre)}<small>${esc(t.hora)} · ${ids.length}/${n}</small></div>`
      + `<div class="tira">${ids.map((id, i) => mini(S.fotos.get(id), { acc: 'slot-foto', i })).join('')}${admin && futuro ? `<button type="button" class="mas-foto" data-acc="agregar-foto" aria-label="Agregar foto">${ICO.plus}</button>` : ''}</div>`
      + `<div class="fila">${estado}${admin ? `<button type="button" class="btn icono fantasma" data-acc="slot-menu" aria-label="Opciones del turno">${ICO.mas}</button>` : ''}</div></div>`;
  }

  // ------------------------------------------------------------ vista: Galería
  const REVISAR = 'Para revisar';
  const fotosDe = c => [...S.fotos.values()].filter(f => f.carpeta === c).sort((a, b) => b.subido - a.subido);
  function vistaGaleria() { return S.carpeta && S.carpetas.has(S.carpeta) ? vistaCarpeta(S.carpeta) : vistaCarpetas(); }
  // Un día, una carpeta (Juan, 29/12): "una de explicación del panel, otra de flyers comunes y otra de premios".
  const DE_CADA_DIA = ['Explicación del panel', 'Flyers comunes', 'Premios'];
  const cuandoDia = f => f === hoy() ? 'hoy' : f === sumar(hoy(), 1) ? 'mañana' : `${DIAS[dow(f)].toLowerCase()} ${fUTC(f).getUTCDate()}`;
  const ordenPorDia = () => (cfg().porDia?.orden || []).filter(n => S.carpetas.has(n));
  const enRotacion = () => [...S.carpetas.values()].filter(c => c.rot && !c.obligatoria && c.nombre !== REVISAR).map(c => c.nombre);
  function panelPorDia() {
    const activa = !!cfg().porDia?.activa, orden = ordenPorDia(), hay = n => [...S.carpetas.keys()].some(x => x.toLowerCase() === n.toLowerCase());
    let h = `<section class="tarjeta reglas por-dia"><label class="switch"><input type="checkbox" data-cambio="por-dia" ${activa ? 'checked' : ''}><span class="riel"></span><span>Una carpeta distinta cada día</span></label>`;
    if (!activa) return h + `<p class="chico">Ahora salen mezcladas todas las carpetas en rotación. Si lo activás, cada día le toca a una y sus flyers van primero.</p></section>`;
    const dias = Object.keys(S.e.tocan || {}).filter(f => f >= hoy()).sort();
    h += `<ol class="dias-carpeta">${orden.map((n, i) => {
      const f = dias.find(x => S.e.tocan[x] === n), tiene = fotosDe(n).filter(x => !x.pausada).length;
      return `<li><button type="button" class="nombre" data-acc="abrir-carpeta" data-c="${esc(n)}">${esc(n)}</button>${tiene ? `<span class="chip ${f === hoy() ? 'acento' : ''}">${f ? cuandoDia(f) : 'no le toca'}</span><span class="chico">${tiene} flyer${tiene === 1 ? '' : 's'}</span>` : '<span class="chip alerta">sin flyers: se saltea</span>'}<span class="espacio"></span>`
        + (tiene && f !== hoy() ? btn('por-dia-hoy', 'Que le toque hoy', '', 'chico', `data-c="${esc(n)}"`) : '') + (i ? btn('por-dia-subir', 'Antes', '', 'chico fantasma', `data-c="${esc(n)}"`) : '') + btn('por-dia-sacar', 'Sacar', '', 'chico fantasma', `data-c="${esc(n)}"`) + `</li>`;
    }).join('')}</ol>`;
    const otras = enRotacion().filter(n => !orden.includes(n)), faltan = DE_CADA_DIA.filter(n => !hay(n));
    if (otras.length || faltan.length) h += `<div class="fila">${otras.map(n => btn('por-dia-sumar', 'Sumar ' + esc(n), 'plus', 'chico', `data-c="${esc(n)}"`)).join('')}${faltan.length ? btn('por-dia-crear', 'Crear ' + esc(faltan.length === 1 ? faltan[0] : faltan.slice(0, -1).join(', ') + ' y ' + faltan.at(-1)), 'plus', 'chico') : ''}</div>`;
    return h + `<p class="chico">Si a la del día no le alcanzan los flyers, el turno se completa con los de las otras. Lo que ya se mandó, se publicó o elegiste a mano no cambia.</p></section>`;
  }
  function vistaCarpetas() {
    // 'Para revisar' (lo que mandaron los celulares) va primero mientras tenga algo.
    const revisar = c => c.nombre === REVISAR && fotosDe(c.nombre).length ? 1 : 0;
    const cs = [...S.carpetas.values()].sort((a, b) => (revisar(b) - revisar(a)) || (a.espejo - b.espejo) || (b.rot - a.rot) || a.nombre.localeCompare(b.nombre, 'es'));
    return `<div class="cabecera"><div><h1>Galería</h1><p class="sub">${S.fotos.size} archivos en ${cs.length} carpetas</p></div><div class="fila">`
      + (S.e.admin ? btn('nueva-carpeta', 'Nueva carpeta', 'plus') : '')
      + (S.e.admin && !MOVIL ? btn('subir-carpeta', 'Subir una carpeta', 'carpeta') : '')
      + `</div></div>${EN_NODO && S.e.admin ? panelPorDia() : ''}<div class="carpetas">${cs.map(tarjetaCarpeta).join('')}</div>`;
  }
  function tarjetaCarpeta(c) {
    const fs = fotosDe(c.nombre), muestra = fs.filter(f => urlMini(f)).slice(0, 4);
    const usar = muestra.length >= 4 ? muestra : muestra.slice(0, 1);
    const portada = usar.length
      ? `<div class="portada ${usar.length === 1 ? 'una' : ''}">${usar.map(f => `<img loading="lazy" src="${urlMini(f)}" alt="">`).join('')}</div>`
      : `<div class="portada una"><span class="ico-centro">${ICO.carpeta}</span></div>`;
    const chips = [];
    if (c.rot) chips.push(`<span class="chip acento">${ICO.rotar} En rotación</span>`);
    if (c.nombre === REVISAR && fotosDe(c.nombre).length) chips.push(`<span class="chip acento">Para aprobar</span>`);
    if (c.compartida) chips.push(`<span class="chip">Compartida</span>`);
    if (c.espejo) chips.push(`<span class="chip">De la central</span>`);
    return `<button type="button" class="carpeta" data-acc="abrir-carpeta" data-c="${esc(c.nombre)}">${portada}<div class="pie"><b>${esc(c.nombre)}</b>`
      + `<span class="chico">${fs.length} archivo${fs.length === 1 ? '' : 's'}${c.rot ? ' · ' + esc(resumenReglas(c)) : ''}</span>`
      + (chips.length ? `<div class="fila">${chips.join('')}</div>` : '') + `</div></button>`;
  }
  // Lo que mandaron los celulares: una por una, a su categoría (o descartada).
  const SUGERIDAS = ['Juegos y premios', 'Bonos'];
  function destinosAprobar() {
    const hay = [...S.carpetas.values()].filter(c => c.nombre !== REVISAR && !c.espejo).map(c => c.nombre);
    return [...hay.sort((a, b) => a.localeCompare(b, 'es')), ...SUGERIDAS.filter(n => !hay.some(x => x.toLowerCase() === n.toLowerCase()))];
  }
  function vistaAprobar(fs) {
    const ds = destinosAprobar();
    let h = `<div class="cabecera"><div><div class="miga"><button type="button" data-acc="ir" data-a="galeria">Galería</button>${ICO.der}</div><h1>Para aprobar</h1>`
      + `<p class="sub">${fs.length} foto${fs.length === 1 ? '' : 's'} mandada${fs.length === 1 ? '' : 's'} desde los celulares. Tocá la categoría de cada una: queda aprobada y entra en los estados.</p></div></div>`;
    h += `<div class="aprobar-lista">` + fs.map(f => `<article class="tarjeta aprobar" data-id="${f.id}">${mini(f, { acc: 'foto', contener: true })}`
      + `<div class="cuerpo"><b>${esc(f.nombre)}</b><span class="chico">${esc(f.por || 'Celular')} · ${haceTxt(f.subido)}</span>`
      + `<div class="botones-aprobar">${ds.map(d => btn('aprobar', esc(d), 'check', 'chico', `data-c="${esc(d)}"`)).join('')}${btn('aprobar-otra', 'Otra…', 'plus', 'chico fantasma')}${btn('descartar', 'Descartar', 'basura', 'chico peligro')}</div></div></article>`).join('') + `</div>`;
    return h;
  }
  function vistaCarpeta(nombre) {
    const c = S.carpetas.get(nombre), fs = fotosDe(nombre), admin = S.e.admin, sel = S.seleccionando;
    if (nombre === REVISAR && admin && fs.length && !sel) return vistaAprobar(fs);
    let h = `<div class="cabecera"><div><div class="miga"><button type="button" data-acc="ir" data-a="galeria">Galería</button>${ICO.der}</div><h1>${esc(nombre)}</h1>`
      + `<p class="sub">${fs.length} archivos${c.espejo ? ' · viene de la central (solo lectura)' : ''}</p></div><div class="fila">`
      + (!c.espejo ? btn('subir', 'Subir fotos', 'subir', 'primario') : '')
      + (fs.length ? btn('seleccionar', sel ? 'Listo' : 'Seleccionar', 'check') : '')
      + (admin ? `<button type="button" class="btn icono" data-acc="carpeta-menu" aria-label="Más opciones de la carpeta">${ICO.mas}</button>` : '')
      + `</div></div>`;
    if (admin) h += panelReglas(c);
    h += fs.length
      ? `<div class="grilla" id="grillaFotos">${fs.map(f => mini(f, { acc: 'foto', marcas: true, check: sel, sel: S.sel.has(f.id) })).join('')}</div>`
      : `<div class="vacio" id="grillaFotos">Carpeta vacía.${!c.espejo ? (MOVIL ? ' Tocá "Subir fotos".' : ' Tocá "Subir fotos" o arrastrá archivos acá.') : ''}</div>`;
    if (sel) h += `<div id="barraSel">${barraSeleccion()}</div>`;
    return h;
  }
  function panelReglas(c) {
    const ls = cfg().lineas;
    let h = `<section class="tarjeta reglas"><label class="switch"><input type="checkbox" data-cambio="carpeta-rot" ${c.rot ? 'checked' : ''}><span class="riel"></span><span>Usar en rotación</span></label>`;
    if (c.rot) {
      h += `<p class="chico">Estas fotos entran al sorteo de los turnos. Si no marcás nada, valen para todos los días y turnos.</p>`
        + `<div class="regla"><span>Solo estos días</span><div class="toggle-grupo">${ORDEN.map(d => tog('regla', 'dias', d, DIAS_C[d], c.dias.includes(d))).join('')}</div></div>`
        + `<div class="regla"><span>Solo estos turnos</span><div class="toggle-grupo">${turnos().map(t => tog('regla', 'turnos', t.id, t.nombre, c.turnos.includes(t.id))).join('')}</div></div>`
        + `<div class="regla"><span>Solo estas fechas</span><div class="toggle-grupo">${(c.fechas || []).map(f => tog('fecha-quitar', 'fechas', f, fechaChip(f) + ' ✕', true)).join('')}<input type="date" id="nuevaFecha" aria-label="Fecha" min="${hoy()}">${btn('fecha-agregar', 'Agregar fecha', 'plus', 'chico')}</div></div>`
        + `<label class="switch"><input type="checkbox" data-cambio="carpeta-obligatoria" ${c.obligatoria ? 'checked' : ''}><span class="riel"></span><span>Sí o sí esos días: en todos los celulares y en cada turno</span></label>`
        + (c.obligatoria ? `<p class="chico">Los días marcados (${esc(resumenReglas(c).replace(' · sí o sí', ''))}) estos flyers salen en cada turno de cada celular y reemplazan la selección del sorteo. Los demás días no salen.</p>` : '')
        + (ls.length > 1 ? `<div class="regla"><span>Solo estas líneas</span><div class="toggle-grupo">${ls.map(l => tog('regla', 'lineas', l.id, l.nombre, c.lineas.includes(l.id))).join('')}</div></div>` : '');
    } else {
      h += `<p class="chico">Activalo para que estas fotos se usen en los estados. Desactivarlo no borra nada: la carpeta queda en la biblioteca.</p>`;
    }
    if (!c.espejo && cfg().oficinasClave) h += `<label class="switch"><input type="checkbox" data-cambio="carpeta-compartida" ${c.compartida ? 'checked' : ''}><span class="riel"></span><span>Compartir con las otras oficinas</span></label>`;
    return h + `</section>`;
  }
  function barraSeleccion() {
    const n = S.sel.size, admin = S.e.admin, c = S.carpetas.get(S.carpeta), ids = [...S.sel];
    const pausadas = n && ids.every(id => S.fotos.get(id)?.pausada), fijas = n && ids.every(id => S.fotos.get(id)?.fija);
    let h = `<div class="barra-sel"><b>${n} seleccionada${n === 1 ? '' : 's'}</b><span class="espacio"></span>${btn('sel-todo', 'Todas', '', 'chico fantasma')}`;
    if (n) {
      h += btn('sel-descargar', 'Descargar', 'descargar', 'chico');
      if (admin) {
        if (!c?.espejo) h += btn('sel-mover', 'Mover', 'carpeta', 'chico');
        h += btn('sel-pausar', pausadas ? 'Reanudar' : 'Pausar', pausadas ? 'play' : 'pausa', 'chico');
        h += btn('sel-fijar', fijas ? 'Quitar fija' : 'Fijar', 'pin', 'chico');
        if (!c?.espejo) h += btn('sel-borrar', 'Borrar', 'basura', 'chico peligro');
      }
    }
    return h + `<button type="button" class="btn icono chico fantasma" data-acc="seleccionar" aria-label="Cerrar selección">${ICO.x}</button></div>`;
  }

  // ------------------------------------------------------------ vista: Celulares
  async function cargarCelulares() {
    if (!S.e?.admin) return;
    try {
      const [a, d] = await Promise.all([api(BASE + '/api/adb'), api(BASE + '/api/dispositivos')]);
      S.adb = a;
      S.dispositivos = d.dispositivos;
    } catch (e) { S.adb = { ruta: null, dispositivos: [], error: e.message }; }
    if (S.vista === 'celulares' && puedeRepintar()) render();
  }
  function vistaCelulares() {
    const a = S.adb;
    let h = `<div class="cabecera"><div><h1>Celulares</h1><p class="sub">Copiá los flyers directo a la galería de cada celular y manejá quién tiene acceso.</p></div><div class="fila">${btn('adb-refrescar', 'Actualizar', 'rotar')}</div></div>`;
    h += `<section class="seccion"><h2>Conectados por USB o ADB</h2>`;
    if (!a) h += `<p class="chico">Buscando celulares…</p>`;
    else if (!a.ruta) h += `<div class="tarjeta"><p>No encontré <b>adb</b> en esta PC. Si usan Vysor, abrilo una vez. Si no, instalá las <i>platform-tools</i> de Android o indicá la ruta de adb.exe en Ajustes.</p></div>`;
    else {
      if (a.error) h += `<div class="avisos"><p>${esc(a.error)}</p></div>`;
      if (!a.dispositivos.length) h += `<div class="tarjeta"><p>No hay celulares conectados. Conectalos por USB con la depuración USB activada (o abrilos en Vysor). Abajo está la guía paso a paso.</p></div>`;
      h += `<div class="lista">${a.dispositivos.map(itemAdb).join('')}</div><p class="chico">adb de ${esc(a.origen || '')}: <span class="mono">${esc(a.ruta)}</span></p>`;
    }
    h += `</section>` + seccionVincular() + seccionDispositivos() + guiaCelulares();
    return h;
  }
  function itemAdb(d) {
    const ls = cfg().lineas, asignada = ls.find(l => l.serial === d.serial), ok = d.estado === 'device';
    const estado = ok ? '<span class="chip ok">Conectado</span>'
      : d.estado === 'unauthorized' ? '<span class="chip alerta">Aceptá el aviso de depuración en el celular</span>'
        : `<span class="chip">${esc(d.estado)}</span>`;
    return `<div class="item" data-serial="${esc(d.serial)}"><span>${ICO.celulares}</span><div class="cuerpo"><b>${esc(d.modelo || d.producto || 'Celular')}</b><span class="chico mono">${esc(d.serial)}</span></div>${estado}`
      + `<label class="campo" style="min-width:160px"><span>Línea</span><select data-cambio="asignar-linea"><option value="">Sin asignar</option>${ls.map(l => `<option value="${esc(l.id)}" ${asignada?.id === l.id ? 'selected' : ''}>${esc(l.nombre)}</option>`).join('')}</select></label>`
      + (ok ? `<div class="fila">${btn('adb-abrir', 'Abrir la app en el celular', 'hoy', 'chico')}${asignada ? btn('adb-enviar-actual', 'Copiar turno actual', 'enviar', 'chico primario') : ''}${btn('adb-wa', 'Abrir WhatsApp', 'chat', 'chico')}${btn('adb-vaciar', 'Vaciar álbum', 'basura', 'chico peligro')}</div>` : '')
      + `</div>`;
  }
  function linksOficina() {
    const c = S.e.clave, p = S.e.puerto, out = [];
    if (cfg().urlPublica) out.push({ tipo: 'HTTPS', url: `${cfg().urlPublica}/vincular?c=${c}` });
    for (const r of S.e.red || []) out.push({ tipo: r.tipo === 'tailscale' ? 'Tailscale' : 'WiFi', url: `http://${r.ip}:${p}/vincular?c=${c}` });
    return out;
  }
  function seccionVincular() {
    const ls = linksOficina(), principal = ls[0];
    return `<section class="seccion"><h2>Link de la oficina</h2><div class="tarjeta">`
      + `<p class="chico">Para los celulares que no están conectados a esta PC. Se abre una sola vez y ese celular queda vinculado (después lo podés revocar). Por WiFi común se usa desde el navegador; para instalarla como app hace falta la dirección HTTPS (guía, paso 5).</p>`
      + (principal ? `<div class="qr" id="qrOficina" data-texto="${esc(principal.url)}"></div>` : '<p>Esta PC no tiene red.</p>')
      + ls.map(l => `<div class="fila"><span class="chip">${l.tipo}</span><span class="mono" style="flex:1 1 200px">${esc(l.url)}</span>${btn('copiar', 'Copiar', 'copiar', 'chico', `data-texto="${esc(l.url)}"`)}</div>`).join('')
      + `<div class="fila">${btn('nueva-clave', 'Cambiar link', 'rotar', 'chico')}<span class="chico">El link viejo deja de servir para vincular; los ya vinculados siguen entrando.</span></div></div></section>`;
  }
  function seccionDispositivos() {
    const ds = S.dispositivos;
    let h = `<section class="seccion"><h2>Dispositivos vinculados</h2>`;
    if (!ds) return h + `<p class="chico">Cargando…</p></section>`;
    if (!ds.length) return h + `<p class="chico">Ninguno todavía. Los celulares conectados por USB no necesitan vincularse.</p></section>`;
    h += `<div class="lista">${ds.map(d => `<div class="item" data-disp="${esc(d.id)}"><div class="cuerpo"><b>${esc(d.nombre)}</b><span class="chico">Visto ${haceTxt(d.visto)}${d.admin ? ' · administrador' : ''}</span></div><div class="fila">${btn('disp-renombrar', 'Renombrar', 'editar', 'chico')}${btn('disp-admin', d.admin ? 'Quitar admin' : 'Hacer admin', '', 'chico')}${btn('disp-revocar', 'Revocar', 'basura', 'chico peligro')}</div></div>`).join('')}</div>`;
    return h + `<div>${btn('disp-revocar-todos', 'Revocar todos y cambiar el link', 'basura', 'chico peligro')}</div></section>`;
  }
  function guiaCelulares() {
    const p = S.e.puerto;
    return `<section class="seccion"><h2>Guía para preparar una oficina</h2>
<details class="guia"><summary>1. Activar la depuración USB en cada celular (una sola vez)</summary><div><ol class="pasos">
<li>Ajustes → <b>Acerca del teléfono</b> → tocá 7 veces <b>Número de compilación</b> hasta que diga que sos desarrollador.</li>
<li>Ajustes → <b>Opciones de desarrollador</b> → activá <b>Depuración por USB</b>. En Xiaomi activá también <b>Depuración USB (ajustes de seguridad)</b>.</li>
<li>Conectalo por USB a esta PC. En el celular aparece <b>¿Permitir depuración USB?</b>: marcá <b>Permitir siempre desde esta computadora</b> y aceptá.</li>
<li>Si ya lo usan con Vysor, este paso ya está hecho: la app usa la misma conexión que Vysor.</li></ol></div></details>
<details class="guia"><summary>2. Asignar cada celular a su línea</summary><div><p>Arriba, en <b>Conectados por USB o ADB</b>, elegí a qué línea corresponde cada celular. Desde ese momento los flyers de esa línea se copian a su galería, en el álbum <b>${esc(nombreAlbum())}</b>. Cada vez que se copia un turno se borra el anterior, así el celular no se llena.</p></div></details>
<details class="guia"><summary>3. Instalar la app en el celular</summary><div><ol class="pasos">
<li>Tocá <b>Abrir la app en el celular</b>: se abre el navegador del celular (lo ves en Vysor).</li>
<li>Tocá <b>Instalar</b>, o en el menú ⋮ elegí <b>Instalar aplicación</b>. Queda el ícono <b>Estados</b> en la pantalla de inicio.</li>
<li>Funciona mientras el celular esté conectado a esta PC (por cable o por depuración inalámbrica): no necesita WiFi ni cuenta.</li></ol></div></details>
<details class="guia"><summary>4. Publicar el estado</summary><div><ol class="pasos">
<li><b>Con la galería:</b> en Ajustes activá <b>Copiar solos antes de cada turno</b>. En WhatsApp: Novedades → Estado → cámara → galería → álbum <b>${esc(nombreAlbum())}</b> → elegí las fotos → enviar.</li>
<li><b>Desde la app:</b> en <b>Hoy</b> tocá <b>Compartir a WhatsApp</b> y elegí <b>Mi estado</b>.</li>
<li>Después tocá <b>Marcar publicado</b>: queda registrado para la rotación.</li></ol></div></details>
<details class="guia"><summary>5. Celulares sin cable (opcional)</summary><div><ol class="pasos">
<li><b>Depuración inalámbrica (Android 11 o más nuevo):</b> Opciones de desarrollador → Depuración inalámbrica → Vincular con código. En esta PC: <span class="mono">adb pair IP:PUERTO CÓDIGO</span> y después <span class="mono">adb connect IP:PUERTO</span>. Hay que repetirlo si el celular se reinicia.</li>
<li><b>Por WiFi con el link de la oficina:</b> sirve para ver y subir fotos desde el navegador. Para instalarla como app desde afuera hace falta HTTPS: instalá Tailscale en esta PC y en el celular, corré <span class="mono">tailscale serve --bg ${p}</span> y pegá la dirección https que te da en Ajustes → Dirección pública.</li></ol></div></details>
</section>`;
  }

  // ------------------------------------------------------------ vista: Ajustes
  function nuevoBorrador() {
    const c = cfg();
    return {
      nombre: c.nombre || '',
      turnos: turnos().map(t => ({ id: t.id, nombre: t.nombre, hora: t.hora, cant: [0, 1, 2, 3, 4, 5, 6].map(d => +(c.cantidades?.[d]?.[t.id] || 0)) })),
      separacionHoras: c.separacionHoras, lineasComparten: c.lineasComparten, horizonteDias: c.horizonteDias,
      ...(EN_NODO ? {} : { // en NODO las líneas son los celulares: no se escriben a mano
      lineas: c.lineas.map(l => ({ id: l.id, nombre: l.nombre })),
      carpetaCelular: c.carpetaCelular, limpiarAntesDeEnviar: c.limpiarAntesDeEnviar, borrarAlPublicar: c.borrarAlPublicar, autoEnviar: c.autoEnviar, autoEnviarMinutos: c.autoEnviarMinutos,
      adbAutoReverse: c.adbAutoReverse, adbRuta: c.adbRuta || '', paqueteWhatsapp: c.paqueteWhatsapp || 'com.whatsapp',
      requerirClave: c.requerirClave, soloApp: c.soloApp, puerto: c.puerto, urlPublica: c.urlPublica || '',
      central: { url: c.central?.url || '', clave: c.central?.clave || '', minutos: c.central?.minutos || 10 },
      }),
    };
  }
  const campo = (etq, input, ayuda = '') => `<label class="campo"><span>${etq}</span>${input}${ayuda ? `<small>${ayuda}</small>` : ''}</label>`;
  const inTxt = (ruta, v, extra = '') => `<input type="text" data-b="${ruta}" value="${esc(v)}" ${extra}>`;
  const inNum = (ruta, v, min, max) => `<input type="number" data-b="${ruta}" value="${esc(v)}" min="${min}" max="${max}">`;
  const inSw = (ruta, v, t) => `<label class="switch"><input type="checkbox" data-b="${ruta}" ${v ? 'checked' : ''}><span class="riel"></span><span>${t}</span></label>`;
  function vistaAjustes() {
    if (!S.borrador) S.borrador = nuevoBorrador();
    const b = S.borrador, r = S.e.resumen.porLinea[S.linea];
    const total = b.turnos.reduce((a, t) => a + t.cant.reduce((x, y) => x + (+y || 0), 0), 0);
    let h = `<div class="cabecera"><div><h1>Ajustes</h1><p class="sub">${EN_NODO ? 'Cuándo cambian los flyers y cuántos lleva cada turno.' : 'Se guarda en esta PC y vale para todos los dispositivos de la oficina.'}</p></div></div>`;
    if (!EN_NODO) h += `<section class="seccion"><h2>Oficina</h2><div class="tarjeta form-grilla">${campo('Nombre que se muestra', inTxt('nombre', b.nombre, 'placeholder="Flyers y Estados" maxlength="40"'))}</div></section>`;
    h += `<section class="seccion"><h2>Turnos</h2><div class="tarjeta"><div class="filas-edit">`
      + b.turnos.map((t, i) => `<div class="fila-edit"><input type="text" data-b="turnos.${i}.nombre" value="${esc(t.nombre)}" aria-label="Nombre del turno" placeholder="Nombre"><input type="time" data-b="turnos.${i}.hora" value="${esc(t.hora)}" aria-label="Hora de inicio"><button type="button" class="btn icono fantasma" data-acc="b-quitar" data-lista="turnos" data-i="${i}" aria-label="Quitar turno">${ICO.x}</button></div>`).join('')
      + `</div><div>${btn('b-agregar-turno', 'Agregar turno', 'plus', 'chico')}</div><p class="chico">La hora es cuando arranca el turno: a esa hora cambian los flyers.</p></div></section>`;
    h += `<section class="seccion"><h2>Flyers por turno</h2><div class="tarjeta"><div class="tabla-scroll"><table class="tabla"><thead><tr><th>Turno</th>${ORDEN.map(d => `<th>${DIAS_C[d]}</th>`).join('')}</tr></thead><tbody>`
      + b.turnos.map((t, i) => `<tr><td>${esc(t.nombre || 'Turno')}</td>${ORDEN.map(d => `<td><input type="number" min="0" max="30" data-b="turnos.${i}.cant.${d}" value="${t.cant[d]}" aria-label="${esc(t.nombre)} ${DIAS[d]}"></td>`).join('')}</tr>`).join('')
      + `</tbody></table></div><div class="fila">${btn('b-copiar-lunes', 'Copiar el lunes a todos los días', 'copiar', 'chico')}<span class="chico">Total: <b>${total}</b> flyers por semana en cada línea.</span></div></div></section>`;
    if (EN_NODO) h += `<section class="seccion"><h2>Celulares que suben estados</h2><div class="tarjeta"><div class="elegir-cel">${S.lineas.filter(l => !l.oculta && l.serial).map(l => `<label class="switch"><input type="checkbox" data-cambio="sube-estados" value="${esc(l.id)}" ${l.estados !== false ? 'checked' : ''}><span class="riel"></span><span>${esc(l.nombre)}</span></label>`).join('') || '<p class="chico">Aparecen cuando se conectan los celulares.</p>'}</div>${inSw('lineasComparten', b.lineasComparten, 'Los celulares comparten contactos (que no salga el mismo flyer en dos celulares a la vez)')}</div></section>`;
    else h += `<section class="seccion"><h2>Líneas</h2><div class="tarjeta"><p class="chico">Una línea es un celular o cuenta que publica estados. Cada una tiene su propia rotación.</p><div class="filas-edit">`
      + b.lineas.map((l, i) => `<div class="fila-edit dos"><input type="text" data-b="lineas.${i}.nombre" value="${esc(l.nombre)}" aria-label="Nombre de la línea"><button type="button" class="btn icono fantasma" data-acc="b-quitar" data-lista="lineas" data-i="${i}" aria-label="Quitar línea">${ICO.x}</button></div>`).join('')
      + `</div><div>${btn('b-agregar-linea', 'Agregar línea', 'plus', 'chico')}</div>${inSw('lineasComparten', b.lineasComparten, 'Las líneas comparten contactos (que no salga la misma foto en dos líneas cerca)')}</div></section>`;
    h += `<section class="seccion"><h2>Rotación</h2><div class="tarjeta form-grilla">`
      + campo('Separación mínima entre repeticiones (horas)', inNum('separacionHoras', b.separacionHoras, 0, 720), `0 = automática${r ? ` (hoy: ${fmtH(r.minimo)}; cada foto vuelve cada ~${fmtH(r.auto)})` : ''}`)
      + campo('Días que se arman por adelantado', inNum('horizonteDias', b.horizonteDias, 1, 31))
      + `</div></section>`;
    if (EN_NODO) return h + `<p class="chico">Los flyers quedan guardados en esta PC.</p><div id="barraGuardar">${barraGuardar()}</div>`;
    h += `<section class="seccion"><h2>Celulares (ADB)</h2><div class="tarjeta"><div class="form-grilla">`
      + campo('Carpeta en el celular', inTxt('carpetaCelular', b.carpetaCelular), 'Aparece como un álbum en la galería')
      + campo('WhatsApp a abrir', `<select data-b="paqueteWhatsapp"><option value="com.whatsapp" ${b.paqueteWhatsapp === 'com.whatsapp' ? 'selected' : ''}>WhatsApp</option><option value="com.whatsapp.w4b" ${b.paqueteWhatsapp === 'com.whatsapp.w4b' ? 'selected' : ''}>WhatsApp Business</option></select>`)
      + campo('Minutos antes del turno', inNum('autoEnviarMinutos', b.autoEnviarMinutos, 0, 240), 'Para la copia automática')
      + campo('Ruta de adb.exe (opcional)', inTxt('adbRuta', b.adbRuta, 'placeholder="Automática (usa el de Vysor)"'))
      + `</div>${inSw('autoEnviar', b.autoEnviar, 'Copiar solos los flyers al celular antes de cada turno')}${inSw('limpiarAntesDeEnviar', b.limpiarAntesDeEnviar, 'Borrar del celular los flyers del turno anterior al copiar')}${inSw('borrarAlPublicar', b.borrarAlPublicar, 'Al marcar un turno como publicado, borrar sus flyers del celular')}${inSw('adbAutoReverse', b.adbAutoReverse, 'Conectar la app de los celulares por USB automáticamente')}</div></section>`;
    h += `<section class="seccion"><h2>Acceso</h2><div class="tarjeta">${inSw('requerirClave', b.requerirClave, 'Los dispositivos por WiFi tienen que vincularse con el link de la oficina')}${inSw('soloApp', b.soloApp, 'En los celulares, usar solo como app instalada (no desde el navegador)')}`
      + `<div class="form-grilla">${campo('Dirección pública HTTPS (opcional)', inTxt('urlPublica', b.urlPublica, 'placeholder="https://pc-oficina.tu-red.ts.net"'), 'La de Tailscale o Cloudflare, para instalar la app desde afuera')}${campo('Puerto', inNum('puerto', b.puerto, 1024, 65535), 'Cambiarlo requiere reiniciar')}</div></div></section>`;
    h += seccionOficinas();
    h += `<section class="seccion"><h2>Sistema</h2><div class="tarjeta"><p class="chico">Versión ${esc(S.e.version)} · datos en <span class="mono">${esc(S.e.datos || '')}</span></p><div class="fila">${btn('reescanear', 'Releer la carpeta de fotos', 'rotar', 'chico')}${S.e.supervisado ? btn('reiniciar', 'Reiniciar servidor', 'rotar', 'chico') : ''}${btn('ver-registro', 'Ver registro', '', 'chico')}</div>${S.registro ? `<div class="registro mono">${esc(S.registro.join('\n'))}</div>` : ''}</div></section>`;
    h += `<div id="barraGuardar">${barraGuardar()}</div>`;
    return h;
  }
  function seccionOficinas() {
    const b = S.borrador, sync = S.e.sync, clave = cfg().oficinasClave;
    let h = `<section class="seccion"><h2>Otras oficinas</h2><div class="tarjeta"><h3>Esta PC como central</h3>`;
    h += clave
      ? `<p class="chico">Las otras oficinas reciben las carpetas que marques como <b>Compartir con las otras oficinas</b> (en Galería). Pasales la dirección de esta PC y esta clave:</p><div class="fila"><span class="mono" style="flex:1">${esc(clave)}</span>${btn('copiar', 'Copiar', 'copiar', 'chico', `data-texto="${esc(clave)}"`)}${btn('oficinas-clave', 'Cambiar clave', 'rotar', 'chico')}</div>`
      : `<p class="chico">Activalo para que esta PC comparta carpetas de flyers con las otras oficinas.</p><div>${btn('oficinas-clave', 'Activar como central', 'plus', 'chico')}</div>`;
    h += `<h3>Recibir carpetas de la central</h3><div class="form-grilla">${campo('Dirección de la central', inTxt('central.url', b.central.url, 'placeholder="http://100.x.x.x:8787"'))}${campo('Clave de oficina', inTxt('central.clave', b.central.clave, 'autocomplete="off"'))}${campo('Revisar cada (minutos)', inNum('central.minutos', b.central.minutos, 2, 1440))}</div>`;
    if (sync) h += `<p class="chico">${sync.error ? `<span style="color:var(--peligro)">Último intento ${haceTxt(sync.cuando)}: ${esc(sync.error)}</span>` : `Sincronizado ${haceTxt(sync.cuando)}: ${sync.total} fotos en ${sync.carpetas} carpetas${sync.bajadas ? `, ${sync.bajadas} nuevas` : ''}.`}</p>`;
    if (cfg().central?.url) h += `<div>${btn('sync-ahora', 'Sincronizar ahora', 'rotar', 'chico')}</div>`;
    return h + `<p class="chico">Las carpetas recibidas aparecen como <b>Central - …</b>; cada oficina decide si las usa en su rotación.</p></div></section>`;
  }
  function barraGuardar() {
    if (!S.borrador || JSON.stringify(S.borrador) === JSON.stringify(nuevoBorrador())) return '';
    return `<div class="guardar-barra"><span>Hay cambios sin guardar</span><div class="fila">${btn('b-descartar', 'Descartar', '', 'fantasma')}${btn('b-guardar', 'Guardar', 'check', 'primario')}</div></div>`;
  }
  function ponerRuta(obj, ruta, v) {
    const p = ruta.split('.');
    let o = obj;
    for (let i = 0; i < p.length - 1; i++) o = o[/^\d+$/.test(p[i]) ? +p[i] : p[i]];
    const k = p[p.length - 1];
    o[/^\d+$/.test(k) ? +k : k] = v;
  }

  // ------------------------------------------------------------ pantalla de instalación
  function vistaInstalar() {
    return `<div class="instalar"><div><img src="${BASE}/icono-192.png" alt=""><h1>Instalá la app</h1><p class="sub">En los celulares de la oficina esto se usa como aplicación, no desde el navegador.</p>`
      + (S.instalarEvt ? btn('instalar', 'Instalar', 'descargar', 'primario grande')
        : `<ol class="pasos"><li>Tocá el menú <b>⋮</b> del navegador.</li><li>Elegí <b>Instalar aplicación</b> o <b>Agregar a la pantalla principal</b>.</li><li>Abrila desde el ícono <b>Estados</b>.</li></ol>`)
      + `</div></div>`;
  }

  // ------------------------------------------------------------ modal, menú, toasts
  let resolverModal = null;
  function abrirModal(html, clase = '') {
    const m = $('#modal');
    m.innerHTML = `<div class="fondo" data-acc="cerrar-modal"></div><div class="hoja ${clase}" role="dialog" aria-modal="true">${html}</div>`;
    m.hidden = false;
    const foco = m.querySelector('[autofocus]');
    if (foco) setTimeout(() => { foco.focus(); if (foco.select) foco.select(); }, 30);
  }
  function cerrarModal(valor) {
    const m = $('#modal');
    m.hidden = true;
    m.innerHTML = '';
    if (resolverModal) { const r = resolverModal; resolverModal = null; r(valor); }
  }
  function menu(titulo, ops) {
    S.menuOps = ops;
    abrirModal(`<h2>${esc(titulo)}</h2><div class="opciones">${ops.map((o, i) => `<button type="button" class="opcion ${o.peligro ? 'peligro' : ''}" data-acc="menu-op" data-i="${i}">${o.ico ? ICO[o.ico] : ''}<span>${esc(o.t)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span></button>`).join('')}</div><button type="button" class="btn" data-acc="cerrar-modal">Cancelar</button>`);
  }
  function confirmar(html, ok = 'Aceptar', peligro = false) {
    return new Promise(res => {
      abrirModal(`<p>${html}</p><div class="fila" style="justify-content:flex-end"><button type="button" class="btn" data-acc="cerrar-modal">Cancelar</button><button type="button" class="btn ${peligro ? 'peligro' : 'primario'}" data-acc="modal-ok" autofocus>${esc(ok)}</button></div>`);
      resolverModal = res;
    });
  }
  function pedirTexto(titulo, valor = '', ok = 'Aceptar') {
    return new Promise(res => {
      abrirModal(`<form data-form="texto" class="seccion"><h2>${esc(titulo)}</h2><input type="text" name="v" value="${esc(valor)}" autofocus required maxlength="60"><div class="fila" style="justify-content:flex-end"><button type="button" class="btn" data-acc="cerrar-modal">Cancelar</button><button class="btn primario">${esc(ok)}</button></div></form>`);
      resolverModal = res;
    });
  }
  function toast(msg, tipo = '', accion = null) {
    const t = document.createElement('div');
    t.className = 'toast ' + tipo;
    // El mismo aviso no se apila: si ya está en pantalla, se reemplaza.
    t.dataset.msg = msg;
    for (const x of [...$('#toasts').children]) if (x.dataset.msg === msg) x.remove();
    t.innerHTML = `<span>${esc(msg)}</span>${accion ? `<button type="button">${esc(accion.t)}</button>` : ''}`;
    if (accion) t.querySelector('button').onclick = () => { t.remove(); Promise.resolve(accion.fn()).catch(e => toast(e.message, 'error')); };
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), accion ? 8000 : tipo === 'error' ? 6500 : 3500);
  }
  async function copiarTexto(txt) {
    try { await navigator.clipboard.writeText(txt); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('Copiado');
  }
  let qrLib = null;
  function pintarQR(el, texto) {
    if (!texto) return;
    qrLib ||= new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
      s.onload = () => res(window.qrcode);
      s.onerror = rej;
      document.head.appendChild(s);
    });
    qrLib.then(qrcode => {
      const q = qrcode(0, 'M');
      q.addData(texto);
      q.make();
      el.innerHTML = q.createImgTag(5, 8, 'QR del link de la oficina');
    }).catch(() => { el.remove(); });
  }

  // ------------------------------------------------------------ visor
  function abrirVisor(ids, i) {
    ids = ids.filter(id => S.fotos.has(id));
    if (!ids.length) return;
    S.visor = { ids, i: Math.max(0, Math.min(i, ids.length - 1)) };
    pintarVisor();
  }
  function pintarVisor() {
    let v = $('.visor');
    if (!v) { v = document.createElement('div'); v.className = 'visor'; document.body.appendChild(v); document.body.style.overflow = 'hidden'; }
    const { ids, i } = S.visor, f = S.fotos.get(ids[i]);
    if (!f) return cerrarVisor();
    v.innerHTML = `<div class="arriba"><span class="titulo">${esc(f.nombre)} · ${esc(f.carpeta)}${ids.length > 1 ? ` · ${i + 1}/${ids.length}` : ''}</span><button type="button" class="btn icono" data-acc="visor-cerrar" aria-label="Cerrar">${ICO.x}</button></div>`
      + `<div class="lienzo">${f.tipo === 'video' ? `<video src="${BASE}/f/${f.id}" controls playsinline autoplay muted></video>` : `<img src="${BASE}/f/${f.id}" alt="${esc(f.nombre)}">`}`
      + (ids.length > 1 ? `<button type="button" class="btn icono nav izq" data-acc="visor-mover" data-d="-1" aria-label="Anterior">${ICO.izq}</button><button type="button" class="btn icono nav der" data-acc="visor-mover" data-d="1" aria-label="Siguiente">${ICO.der}</button>` : '')
      + `</div><div class="abajo"><span class="chico" style="color:#bbb">${fmtTam(f.tam)} · subida ${fechaCorta(f.subido)}</span>`
      + (PUEDE_COMPARTIR && MOVIL ? btn('visor-compartir', 'Compartir', 'compartir') : '')
      + `<a class="btn" href="${BASE}/f/${f.id}?dl=1" download="${esc(f.archivo)}">${ICO.descargar}<span>Descargar</span></a></div>`;
  }
  function cerrarVisor() { $('.visor')?.remove(); S.visor = null; document.body.style.overflow = ''; }
  function moverVisor(d) { if (!S.visor) return; const n = S.visor.ids.length; S.visor.i = (S.visor.i + d + n) % n; pintarVisor(); }
  let toqueX = null;
  document.addEventListener('touchstart', e => { if (e.target.closest('.visor .lienzo')) toqueX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (toqueX == null) return;
    const dx = e.changedTouches[0].clientX - toqueX;
    toqueX = null;
    if (Math.abs(dx) > 50) moverVisor(dx < 0 ? 1 : -1);
  }, { passive: true });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (S.visor) cerrarVisor(); else if (!$('#modal').hidden) cerrarModal(); }
    if (S.visor && e.key === 'ArrowRight') moverVisor(1);
    if (S.visor && e.key === 'ArrowLeft') moverVisor(-1);
  });

  // ------------------------------------------------------------ subidas y miniaturas
  const COLA = { items: [], activos: 0, hechos: 0, total: 0, bytes: 0, cargado: 0, errores: 0, dup: 0, enCurso: new Map() };
  function encolar(files, carpetaFn) {
    let n = 0;
    for (const f of files) {
      if (!/^(image|video)\//.test(f.type) && !/\.(jpe?g|png|webp|gif|heic|heif|mp4|m4v|mov|webm|3gp)$/i.test(f.name)) continue;
      COLA.items.push({ f, carpeta: carpetaFn(f) });
      COLA.total++;
      COLA.bytes += f.size;
      n++;
    }
    if (!n) return toast('No había fotos ni videos para subir', 'error');
    pintarSubidas();
    bombear();
  }
  function bombear() {
    while (COLA.activos < 3 && COLA.items.length) {
      const it = COLA.items.shift();
      COLA.activos++;
      subirUno(it).finally(() => {
        COLA.activos--;
        COLA.hechos++;
        COLA.enCurso.delete(it);
        COLA.cargado += it.f.size;
        pintarSubidas();
        if (!COLA.items.length && !COLA.activos) terminarSubidas();
        else bombear();
      });
    }
  }
  function subirUno(it) {
    return new Promise(res => {
      const x = new XMLHttpRequest();
      x.open('PUT', `${BASE}/api/subir?carpeta=${enc(it.carpeta)}&nombre=${enc(it.f.name)}`);
      if (it.f.type) x.setRequestHeader('Content-Type', it.f.type);
      x.upload.onprogress = e => { COLA.enCurso.set(it, e.loaded); pintarSubidas(); };
      x.onload = async () => {
        let j = null;
        try { j = JSON.parse(x.responseText); } catch { /* nada */ }
        if (x.status === 200 && j) {
          if (j.duplicada) COLA.dup++;
          else { S.fotos.set(j.foto.id, j.foto); try { await subirMiniatura(j.foto.id, it.f, j.foto.tipo); } catch { /* se genera después */ } }
        } else { COLA.errores++; COLA.ultimoError = `${it.f.name}: ${(j && j.error) || 'error ' + x.status}`; }
        res();
      };
      x.onerror = () => { COLA.errores++; COLA.ultimoError = 'Se cortó la conexión'; res(); };
      x.send(it.f);
    });
  }
  function pintarSubidas() {
    const el = $('#subidas');
    if (!COLA.total) { el.hidden = true; return; }
    let cargado = COLA.cargado;
    for (const v of COLA.enCurso.values()) cargado += v;
    const pct = COLA.bytes ? Math.min(100, Math.round(cargado / COLA.bytes * 100)) : 100;
    el.hidden = false;
    el.innerHTML = `<div class="fila"><b>Subiendo ${Math.min(COLA.hechos + 1, COLA.total)} de ${COLA.total}</b><span class="espacio"></span><span class="chico">${pct}%</span></div><div class="progreso"><i style="width:${pct}%"></i></div>${COLA.errores ? `<span class="chico" style="color:var(--peligro)">${COLA.errores} con error</span>` : ''}`;
  }
  async function terminarSubidas() {
    const ok = COLA.total - COLA.errores - COLA.dup;
    const partes = [`${ok} subida${ok === 1 ? '' : 's'}`];
    if (COLA.dup) partes.push(`${COLA.dup} ya estaba${COLA.dup === 1 ? '' : 'n'} (no se duplicaron)`);
    if (COLA.errores) partes.push(`${COLA.errores} con error: ${COLA.ultimoError}`);
    toast(partes.join(' · '), COLA.errores ? 'error' : '');
    Object.assign(COLA, { items: [], activos: 0, hechos: 0, total: 0, bytes: 0, cargado: 0, errores: 0, dup: 0, enCurso: new Map(), ultimoError: '' });
    $('#subidas').hidden = true;
    await cargar();
  }
  $('#inputArchivos').addEventListener('change', e => {
    const destino = S.destinoSubida || S.carpeta || 'General';
    encolar([...e.target.files], () => destino);
    e.target.value = '';
  });
  $('#inputCarpeta').addEventListener('change', e => {
    encolar([...e.target.files], f => (f.webkitRelativePath || '').split('/')[0] || 'General');
    e.target.value = '';
  });
  document.addEventListener('dragover', e => {
    if (S.vista !== 'galeria' || !S.carpeta || S.carpetas.get(S.carpeta)?.espejo || !e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    $('#grillaFotos')?.classList.add('zona-soltar');
  });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('#grillaFotos')?.classList.remove('zona-soltar'); });
  document.addEventListener('drop', e => {
    if (S.vista !== 'galeria' || !S.carpeta || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    $('#grillaFotos')?.classList.remove('zona-soltar');
    const destino = S.carpeta;
    encolar([...e.dataTransfer.files], () => destino);
  });

  async function hacerMiniatura(blob, tipo) {
    const MAX = 480;
    let fuente, w, h, liberar = () => {};
    if (tipo === 'video') {
      const url = URL.createObjectURL(blob);
      liberar = () => URL.revokeObjectURL(url);
      fuente = await new Promise((res, rej) => {
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto';
        v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 3); };
        v.onseeked = () => res(v);
        v.onerror = () => rej(new Error('video'));
        setTimeout(() => rej(new Error('tiempo')), 15000);
        v.src = url;
      });
      w = fuente.videoWidth; h = fuente.videoHeight;
    } else {
      fuente = await createImageBitmap(blob);
      w = fuente.width; h = fuente.height;
      liberar = () => fuente.close && fuente.close();
    }
    try {
      const k = Math.min(1, MAX / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      c.getContext('2d').drawImage(fuente, 0, 0, c.width, c.height);
      const out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
      if (!out) throw new Error('canvas');
      return { blob: out, w, h };
    } finally { liberar(); }
  }
  async function subirMiniatura(id, blob, tipo) {
    const m = await hacerMiniatura(blob, tipo);
    const r = await fetch(`${BASE}/api/miniatura/${id}?w=${m.w}&h=${m.h}`, { method: 'PUT', body: m.blob, headers: { 'Content-Type': 'image/jpeg' } });
    if (r.ok) { const j = await r.json(); const f = S.fotos.get(id); if (f) f.thumb = j.thumb; }
  }
  const colaMinis = [], intentadas = new Set();
  let minisActivas = 0;
  function encolarMinis(fotos) {
    for (const f of fotos) {
      if (intentadas.has(f.id) || f.tam > 40e6 || /\.(heic|heif)$/i.test(f.archivo)) continue;
      intentadas.add(f.id);
      colaMinis.push(f);
    }
    bombearMinis();
  }
  function bombearMinis() {
    while (minisActivas < 2 && colaMinis.length) {
      const f = colaMinis.shift();
      minisActivas++;
      fetch(BASE + '/f/' + f.id).then(r => r.ok ? r.blob() : Promise.reject(new Error('no'))).then(b => subirMiniatura(f.id, b, f.tipo)).catch(() => {}).finally(() => { minisActivas--; bombearMinis(); });
    }
  }

  // ------------------------------------------------------------ compartir y descargar
  const claveComp = (fecha, turno, s) => `${S.linea}|${fecha}|${turno}|${(s.fotos || []).join(',')}`;
  async function archivosDe(ids) {
    const out = [];
    for (const [i, id] of ids.entries()) {
      const f = S.fotos.get(id);
      if (!f) continue;
      const r = await fetch(BASE + '/f/' + id);
      if (!r.ok) throw new Error('No pude leer ' + f.nombre);
      const b = await r.blob();
      out.push(new File([b], `${i + 1}-${f.archivo}`, { type: b.type || 'image/jpeg' }));
    }
    return out;
  }
  function precargarCompartir() {
    if (!(PUEDE_COMPARTIR && MOVIL) || S.vista !== 'hoy') return;
    const act = turnoActual(), s = slotDe(S.linea, hoy(), act.id);
    if (!s?.fotos?.length) return;
    const k = claveComp(hoy(), act.id, s);
    if (S.listos.has(k)) return;
    S.listos.set(k, null);
    archivosDe(s.fotos).then(fs => S.listos.set(k, fs)).catch(() => S.listos.delete(k));
  }
  async function compartirArchivos(files, alTerminar) {
    try {
      await navigator.share({ files });
      if (alTerminar) alTerminar();
    } catch (e) {
      if (e.name === 'AbortError') return;
      if (e.name === 'NotAllowedError') return toast('Las fotos ya están listas: tocá Compartir de nuevo.');
      throw e;
    }
  }
  async function descargarUnaPorUna(ids) {
    for (const id of ids) {
      const f = S.fotos.get(id);
      if (!f) continue;
      const a = document.createElement('a');
      a.href = `${BASE}/f/${id}?dl=1`;
      a.download = f.archivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      await espera(500);
    }
  }
  function descargarZip(query) {
    const a = document.createElement('a');
    a.href = BASE + '/api/zip?' + query;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ------------------------------------------------------------ acciones
  const datosSlot = el => { const c = el.closest('[data-turno]'); return { linea: c.dataset.linea || S.linea, fecha: c.dataset.fecha, turno: c.dataset.turno }; };
  const serialDeLinea = () => lineaAct()?.serial;
  async function marcarPublicado(fecha, turno, valor) {
    await api(BASE + '/api/plan/marcar', { linea: S.linea, fecha, turno, publicado: valor });
    await cargar();
    toast(valor ? 'Marcado como publicado' : 'Desmarcado');
  }
  async function editarCarpeta(cambios) {
    const r = await api(BASE + '/api/carpetas/editar', { nombre: S.carpeta, ...cambios });
    if (r.nombre !== S.carpeta) { S.carpeta = r.nombre; history.replaceState(null, '', '#galeria/' + enc(r.nombre)); }
    await cargar();
  }
  async function porDia(cambios, msg) {
    await api(BASE + '/api/nodo/por-dia', cambios);
    await cargar();
    if (msg) toast(msg);
  }
  async function aprobarFoto(id, op) {
    const r = await api(BASE + '/api/aprobar', { id, ...op });
    await cargar();
    toast(op.descartar ? 'Descartada' : `Aprobada en ${r.carpeta}${r.nueva ? ' (carpeta nueva, ya en los estados)' : ''}`);
    if (!fotosDe(REVISAR).length) ir('galeria'); // no queda nada para aprobar: vuelve a las carpetas
  }
  async function editarFotos(ids, cambios, msg) {
    await api(BASE + '/api/fotos/editar', { ids, ...cambios });
    await cargar();
    if (msg) toast(msg);
  }

  const ACC = {
    ir: el => ir(el.dataset.a),
    reintentar: () => cargar(),
    'cerrar-modal': () => cerrarModal(),
    'modal-ok': () => cerrarModal(true),
    'menu-op': el => { const o = S.menuOps[+el.dataset.i]; cerrarModal(); if (o?.fn) return o.fn(); },
    instalar: async () => {
      const e = S.instalarEvt;
      if (!e) return;
      e.prompt();
      const r = await e.userChoice;
      S.instalarEvt = null;
      if (r.outcome === 'accepted') toast('Listo. Abrila desde el ícono en la pantalla de inicio.');
      render();
    },

    // Hoy
    completar: async () => { const r = await api(BASE + '/api/plan/generar', { modo: 'completar' }); await cargar(); toast(r.asignadas ? `Listo: ${r.asignadas} fotos asignadas` : (r.avisos[0] || 'No había nada para completar')); },
    'ver-slot': el => { const s = datosSlot(el); abrirVisor(slotDe(s.linea, s.fecha, s.turno)?.fotos || [], +el.dataset.i); },
    compartir: async el => {
      const s = datosSlot(el), slot = slotDe(s.linea, s.fecha, s.turno);
      if (!slot?.fotos?.length) return;
      const k = claveComp(s.fecha, s.turno, slot);
      let files = S.listos.get(k);
      if (!files) { toast('Preparando las fotos…'); files = await archivosDe(slot.fotos); S.listos.set(k, files); }
      await compartirArchivos(files, () => { if (!slot.publicado) toast('¿Ya lo publicaste?', '', { t: 'Marcar publicado', fn: () => marcarPublicado(s.fecha, s.turno, true) }); });
    },
    'enviar-cel': async el => {
      const s = datosSlot(el);
      toast('Copiando al celular…');
      const r = await api(BASE + '/api/adb/enviar', s);
      await cargar();
      toast(`Listo: ${r.enviados} fotos en el álbum ${nombreAlbum()}${r.borrados ? ` (se borraron ${r.borrados} del turno anterior)` : ''}`);
    },
    'abrir-wa': async () => { await api(BASE + '/api/adb/whatsapp', { serial: serialDeLinea() }); toast('WhatsApp abierto en el celular'); },
    'descargar-slot': el => {
      const s = datosSlot(el), ids = slotDe(s.linea, s.fecha, s.turno)?.fotos || [];
      if (MOVIL) return descargarUnaPorUna(ids);
      descargarZip(`linea=${enc(s.linea)}&fecha=${s.fecha}&turno=${enc(s.turno)}`);
    },
    publicado: el => { const s = datosSlot(el); return marcarPublicado(s.fecha, s.turno, !slotDe(s.linea, s.fecha, s.turno)?.publicado); },

    // Semana
    semana: el => { const d = +el.dataset.d; S.semana = d === 0 ? 0 : S.semana + d; render(); },
    regenerar: async () => {
      const base = sumar(lunesDe(hoy()), S.semana * 7), fin = sumar(base, 6), desde = base < hoy() ? hoy() : base;
      const dias = Math.round((fUTC(fin) - fUTC(desde)) / 864e5) + 1;
      const ok = await confirmar(`Se rearman los turnos del <b>${rangoTxt(desde, fin)}</b> que no estén publicados, ${EN_NODO ? 'mandados' : 'copiados'} al celular ni bloqueados, en ${EN_NODO ? 'todos los celulares' : 'todas las líneas'}. La biblioteca no se toca.`, 'Regenerar');
      if (!ok) return;
      const r = await api(BASE + '/api/plan/generar', { modo: 'regenerar', desde, dias });
      await cargar();
      toast(`Listo: ${r.cambios} turnos rearmados`);
    },
    'slot-foto': el => {
      const s = datosSlot(el), slot = slotDe(s.linea, s.fecha, s.turno), i = +el.dataset.i, id = slot?.fotos?.[i];
      const f = S.fotos.get(id), fijo = slot && (slot.publicado || slot.enviado || slot.bloqueado), editable = S.e.admin && (s.fecha >= hoy() || (V && V.editable(s.fecha, s.turno))) && !fijo;
      const ops = [{ t: 'Ver en grande', ico: 'galeria', fn: () => abrirVisor(slot.fotos, i) }];
      if (editable) {
        ops.push({ t: 'Cambiar por otra', sub: 'Elige la mejor alternativa disponible', ico: 'rotar', fn: async () => { await api(BASE + '/api/plan/cambiar', { ...s, idx: i }); await cargar(); toast('Foto cambiada'); } });
        ops.push({ t: 'Quitar de este turno', ico: 'x', peligro: true, fn: async () => { await api(BASE + '/api/plan/poner', { ...s, fotos: slot.fotos.filter((_, j) => j !== i) }); await cargar(); } });
      }
      menu(f ? f.nombre : 'Foto', ops);
    },
    'agregar-foto': el => { const s = datosSlot(el); S.picker = { ...s, ya: [...(slotDe(s.linea, s.fecha, s.turno)?.fotos || [])], carpeta: '__elegibles' }; pintarPicker(); },
    'picker-foto': async el => {
      const p = S.picker;
      p.ya.push(el.dataset.id);
      await api(BASE + '/api/plan/poner', { linea: p.linea, fecha: p.fecha, turno: p.turno, fotos: p.ya });
      cerrarModal();
      await cargar();
      toast('Foto agregada al turno');
    },
    'slot-menu': el => {
      const s = datosSlot(el), slot = slotDe(s.linea, s.fecha, s.turno), fijo = slot && (slot.publicado || slot.enviado || slot.bloqueado), futuro = s.fecha >= hoy();
      const ops = [];
      if (futuro && !fijo) ops.push({ t: 'Rearmar este turno', sub: 'Elige otras fotos', ico: 'rotar', fn: async () => { await api(BASE + '/api/plan/rehacer', s); await cargar(); toast('Turno rearmado'); } });
      if (futuro) ops.push({ t: 'Agregar una foto a mano', ico: 'plus', fn: () => { S.picker = { ...s, ya: [...(slot?.fotos || [])], carpeta: '__elegibles' }; pintarPicker(); } });
      if (slot?.fotos?.length) {
        if (serialDeLinea() && !EN_NODO) ops.push({ t: 'Copiar al celular', ico: 'enviar', fn: async () => { const r = await api(BASE + '/api/adb/enviar', s); await cargar(); toast(`Listo: ${r.enviados} fotos copiadas`); } });
        ops.push({ t: 'Descargar ZIP', ico: 'descargar', fn: () => descargarZip(`linea=${enc(s.linea)}&fecha=${s.fecha}&turno=${enc(s.turno)}`) });
        ops.push({ t: slot.publicado ? 'Desmarcar publicado' : 'Marcar publicado', ico: 'check', fn: () => marcarPublicado(s.fecha, s.turno, !slot.publicado) });
        ops.push({ t: slot.bloqueado ? 'Desbloquear' : 'Bloquear selección', sub: 'Bloqueado no cambia al regenerar', ico: 'candado', fn: async () => { await api(BASE + '/api/plan/marcar', { ...s, bloqueado: !slot.bloqueado }); await cargar(); } });
        if (slot.enviado || slot.publicado) ops.push({ t: 'Liberar', sub: `Quita publicado/${EN_NODO ? 'mandado' : 'copiado'} para poder rearmarlo`, ico: 'rotar', fn: async () => { await api(BASE + '/api/plan/marcar', { ...s, liberar: true }); await cargar(); } });
      }
      menu(`${nombreTurno(s.turno)} · ${etiqueta(s.fecha)}`, ops);
    },

    // Galería
    'abrir-carpeta': el => ir('galeria', el.dataset.c),
    aprobar: el => aprobarFoto(el.closest('[data-id]').dataset.id, { carpeta: el.dataset.c }),
    'aprobar-otra': async el => {
      const id = el.closest('[data-id]').dataset.id;
      const n = await pedirTexto('¿En qué carpeta va? (si no existe se crea y entra en los estados)', '', 'Aprobar');
      if (n) return aprobarFoto(id, { carpeta: n });
    },
    descartar: async el => {
      const id = el.closest('[data-id]').dataset.id;
      if (!await confirmar('¿Descartar esta foto? Se borra y no sale en los estados.', 'Descartar', true)) return;
      return aprobarFoto(id, { descartar: true });
    },
    'nueva-carpeta': async () => {
      const n = await pedirTexto('Nombre de la carpeta', '', 'Crear');
      if (!n) return;
      const r = await api(BASE + '/api/carpetas/crear', { nombre: n });
      await cargar();
      ir('galeria', r.nombre);
    },
    'por-dia-hoy': el => porDia({ hoy: el.dataset.c }, `Listo: hoy le toca a ${el.dataset.c}`),
    'por-dia-sumar': el => porDia({ orden: [...ordenPorDia(), el.dataset.c] }),
    'por-dia-sacar': el => porDia({ orden: ordenPorDia().filter(n => n !== el.dataset.c) }),
    'por-dia-subir': el => { const l = ordenPorDia(), i = l.indexOf(el.dataset.c); if (i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]]; return porDia({ orden: l }); },
    'por-dia-crear': () => porDia({ crear: true }, 'Carpetas creadas. Entrá a cada una y subile sus flyers'),
    subir: () => { S.destinoSubida = S.carpeta; $('#inputArchivos').click(); },
    'subir-carpeta': () => $('#inputCarpeta').click(),
    seleccionar: () => { S.seleccionando = !S.seleccionando; S.sel.clear(); render(); },
    foto: el => {
      const id = el.dataset.id;
      if (!S.seleccionando) return abrirVisor(fotosDe(S.carpeta).map(f => f.id), fotosDe(S.carpeta).findIndex(f => f.id === id));
      if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
      el.classList.toggle('sel', S.sel.has(id));
      $('#barraSel').innerHTML = barraSeleccion();
    },
    'sel-todo': () => {
      const ids = fotosDe(S.carpeta).map(f => f.id);
      if (S.sel.size === ids.length) S.sel.clear(); else ids.forEach(id => S.sel.add(id));
      render();
    },
    'sel-descargar': () => {
      const ids = [...S.sel];
      if (MOVIL || ids.length === 1) return descargarUnaPorUna(ids);
      descargarZip('ids=' + ids.join(','));
    },
    'sel-mover': () => {
      const ops = [...S.carpetas.values()].filter(c => c.nombre !== S.carpeta && !c.espejo).map(c => ({ t: c.nombre, ico: 'carpeta', fn: () => editarFotos([...S.sel], { carpeta: c.nombre }, `Movidas a ${c.nombre}`).then(() => { S.sel.clear(); render(); }) }));
      ops.push({ t: 'Carpeta nueva…', ico: 'plus', fn: async () => { const n = await pedirTexto('Nombre de la carpeta nueva', '', 'Mover'); if (n) { await editarFotos([...S.sel], { carpeta: n }, `Movidas a ${n}`); S.sel.clear(); render(); } } });
      menu(`Mover ${S.sel.size} foto${S.sel.size === 1 ? '' : 's'} a…`, ops);
    },
    'sel-pausar': () => { const ids = [...S.sel], v = !ids.every(id => S.fotos.get(id)?.pausada); return editarFotos(ids, { pausada: v }, v ? 'Pausadas: no entran en la rotación (siguen en la biblioteca)' : 'Vuelven a la rotación'); },
    'sel-fijar': () => { const ids = [...S.sel], v = !ids.every(id => S.fotos.get(id)?.fija); return editarFotos(ids, { fija: v }, v ? 'Fijas: salen en todos los turnos que les correspondan' : 'Ya no son fijas'); },
    'sel-borrar': async () => {
      const ids = [...S.sel];
      if (!await confirmar(`¿Borrar <b>${ids.length}</b> foto${ids.length === 1 ? '' : 's'} de la biblioteca? Si solo querés que no salgan en los estados, usá <b>Pausar</b>.`, 'Borrar', true)) return;
      const r = await api(BASE + '/api/fotos/borrar', { ids });
      S.sel.clear();
      await cargar();
      toast(`${r.borradas} borradas`);
    },
    'fecha-agregar': () => {
      const c = S.carpetas.get(S.carpeta), v = document.getElementById('nuevaFecha')?.value || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Elegí una fecha');
      return editarCarpeta({ fechas: [...(c.fechas || []), v] });
    },
    'fecha-quitar': el => {
      const c = S.carpetas.get(S.carpeta);
      return editarCarpeta({ fechas: (c.fechas || []).filter(x => x !== el.dataset.valor) });
    },
    regla: el => {
      const c = S.carpetas.get(S.carpeta), tipo = el.dataset.tipo;
      const valor = tipo === 'dias' ? +el.dataset.valor : el.dataset.valor;
      const lista = new Set(c[tipo] || []);
      if (lista.has(valor)) lista.delete(valor); else lista.add(valor);
      return editarCarpeta({ [tipo]: [...lista] });
    },
    'carpeta-menu': () => {
      const c = S.carpetas.get(S.carpeta), n = fotosDe(S.carpeta).length;
      const ops = [];
      if (n) ops.push({ t: 'Descargar la carpeta (ZIP)', ico: 'descargar', fn: () => descargarZip('carpeta=' + enc(S.carpeta)) });
      if (!c.espejo) {
        ops.push({ t: 'Renombrar', ico: 'editar', fn: async () => { const v = await pedirTexto('Nuevo nombre', S.carpeta, 'Renombrar'); if (v && v !== S.carpeta) await editarCarpeta({ nuevoNombre: v }); } });
        ops.push({ t: 'Borrar la carpeta', ico: 'basura', peligro: true, fn: () => borrarCarpeta(n) });
      }
      menu(S.carpeta, ops);
    },

    // Celulares
    'adb-refrescar': async () => { S.adb = null; render(); await cargarCelulares(); },
    'adb-abrir': async el => { await api(BASE + '/api/adb/abrir', { serial: el.closest('[data-serial]').dataset.serial }); toast('Abierto en el navegador del celular. Ahí tocá Instalar.'); },
    'adb-enviar-actual': async el => {
      const serial = el.closest('[data-serial]').dataset.serial, l = cfg().lineas.find(x => x.serial === serial), act = turnoActual();
      const r = await api(BASE + '/api/adb/enviar', { linea: l.id, fecha: hoy(), turno: act.id });
      await cargar();
      toast(`Listo: ${r.enviados} fotos de ${nombreTurno(act.id)} en el álbum ${nombreAlbum()}`);
    },
    'adb-wa': async el => { await api(BASE + '/api/adb/whatsapp', { serial: el.closest('[data-serial]').dataset.serial }); toast('WhatsApp abierto en el celular'); },
    'adb-vaciar': async el => {
      if (!await confirmar(`Se borran del celular los flyers que copió esta app (álbum <b>${esc(nombreAlbum())}</b>). Nada más.`, 'Vaciar', true)) return;
      const r = await api(BASE + '/api/adb/vaciar', { serial: el.closest('[data-serial]').dataset.serial });
      toast(`${r.borrados} archivos borrados del celular`);
    },
    copiar: el => copiarTexto(el.dataset.texto),
    'nueva-clave': async () => {
      if (!await confirmar('El link actual deja de servir para vincular celulares nuevos. Los que ya están vinculados siguen entrando.', 'Cambiar link')) return;
      await api(BASE + '/api/clave/nueva', {});
      await cargar();
      toast('Link nuevo listo');
    },
    'disp-renombrar': async el => {
      const id = el.closest('[data-disp]').dataset.disp, d = S.dispositivos.find(x => x.id === id);
      const n = await pedirTexto('Nombre del dispositivo', d?.nombre || '', 'Guardar');
      if (!n) return;
      await api(BASE + '/api/dispositivos/editar', { id, nombre: n });
      await cargarCelulares();
    },
    'disp-admin': async el => {
      const id = el.closest('[data-disp]').dataset.disp, d = S.dispositivos.find(x => x.id === id);
      if (!d.admin && !await confirmar(`<b>${esc(d.nombre)}</b> va a poder cambiar ajustes, borrar fotos y manejar los celulares.`, 'Hacer administrador')) return;
      await api(BASE + '/api/dispositivos/editar', { id, admin: !d.admin });
      await cargarCelulares();
    },
    'disp-revocar': async el => {
      const id = el.closest('[data-disp]').dataset.disp, d = S.dispositivos.find(x => x.id === id);
      if (!await confirmar(`<b>${esc(d.nombre)}</b> deja de tener acceso. Para volver a entrar necesita el link de la oficina.`, 'Revocar', true)) return;
      await api(BASE + '/api/dispositivos/editar', { id, revocar: true });
      await cargarCelulares();
    },
    'disp-revocar-todos': async () => {
      if (!await confirmar('Todos los dispositivos vinculados pierden el acceso y el link de la oficina cambia. Los celulares por USB siguen funcionando.', 'Revocar todos', true)) return;
      await api(BASE + '/api/dispositivos/revocar-todos', {});
      await cargar();
      await cargarCelulares();
    },

    // Ajustes
    'b-agregar-turno': () => { S.borrador.turnos.push({ id: '', nombre: 'Nuevo turno', hora: '12:00', cant: [3, 3, 3, 3, 3, 3, 3] }); render(); },
    'b-agregar-linea': () => { S.borrador.lineas.push({ id: '', nombre: `Celular ${S.borrador.lineas.length + 1}` }); render(); },
    'b-quitar': el => {
      const lista = S.borrador[el.dataset.lista];
      if (lista.length < 2) return toast(el.dataset.lista === 'turnos' ? 'Tiene que quedar al menos un turno' : 'Tiene que quedar al menos una línea', 'error');
      lista.splice(+el.dataset.i, 1);
      render();
    },
    'b-copiar-lunes': () => { for (const t of S.borrador.turnos) t.cant = t.cant.map(() => t.cant[1]); render(); },
    'b-descartar': () => { S.borrador = null; render(); },
    'b-guardar': async () => {
      const b = S.borrador;
      const lineasAntes = cfg().lineas.map(l => l.id), quitadas = b.lineas ? lineasAntes.filter(id => !b.lineas.some(l => l.id === id)) : [];
      if (quitadas.length && !await confirmar('Quitaste una línea: se borra su plan de turnos. ¿Seguimos?', 'Guardar', true)) return;
      const r = await api(BASE + '/api/config', b);
      S.borrador = null;
      await cargar();
      toast(r.reiniciar ? 'Guardado. El puerto nuevo se usa después de reiniciar el servidor.' : 'Guardado');
    },
    'oficinas-clave': async () => {
      if (cfg().oficinasClave && !await confirmar('Las oficinas que usan la clave actual van a tener que cargar la nueva.', 'Cambiar clave')) return;
      await api(BASE + '/api/oficinas/clave', {});
      await cargar();
      toast('Clave de oficinas lista. En Galería marcá qué carpetas compartir.');
    },
    'sync-ahora': async () => {
      toast('Sincronizando con la central…');
      const r = await api(BASE + '/api/compartida/sincronizar', {});
      await cargar();
      toast(r.desactivado ? 'Falta la dirección o la clave de la central' : `Listo: ${r.total ?? 0} fotos, ${r.bajadas ?? 0} nuevas`);
    },
    reescanear: async () => { const r = await api(BASE + '/api/sistema/reescanear', {}); await cargar(); toast(`Listo: ${r.agregadas || 0} nuevas, ${r.quitadas || 0} quitadas`); },
    reiniciar: async () => {
      if (!await confirmar('El servidor se reinicia (tarda unos segundos).', 'Reiniciar')) return;
      await api(BASE + '/api/sistema/reiniciar', {});
      toast('Reiniciando…');
      for (let i = 0; i < 20; i++) { await espera(1500); try { await api(BASE + '/api/ping'); break; } catch { /* sigue */ } }
      S.borrador = null;
      await cargar();
      toast('Servidor reiniciado');
    },
    'ver-registro': async () => { const r = await api(BASE + '/api/sistema/registro'); S.registro = r.lineas.slice(-120); render(); },

    // Visor
    'visor-cerrar': () => cerrarVisor(),
    'visor-mover': el => moverVisor(+el.dataset.d),
    'visor-compartir': async () => {
      const id = S.visor.ids[S.visor.i];
      toast('Preparando…');
      await compartirArchivos(await archivosDe([id]));
    },
  };

  async function borrarCarpeta(n) {
    if (!n) {
      if (!await confirmar(`¿Borrar la carpeta <b>${esc(S.carpeta)}</b>? Está vacía.`, 'Borrar', true)) return;
      await api(BASE + '/api/carpetas/borrar', { nombre: S.carpeta });
      await cargar();
      return ir('galeria');
    }
    const otras = [...S.carpetas.values()].filter(c => c.nombre !== S.carpeta && !c.espejo);
    menu(`La carpeta tiene ${n} archivo${n === 1 ? '' : 's'}`, [
      ...otras.map(c => ({ t: `Mover las fotos a "${c.nombre}" y borrar la carpeta`, ico: 'carpeta', fn: async () => { await api(BASE + '/api/carpetas/borrar', { nombre: S.carpeta, moverA: c.nombre }); await cargar(); ir('galeria'); } })),
      { t: 'Borrar la carpeta y sus fotos', sub: 'No se puede deshacer', ico: 'basura', peligro: true, fn: async () => {
        if (!await confirmar(`Se borran <b>${n}</b> archivos de la biblioteca. No se puede deshacer.`, 'Borrar todo', true)) return;
        await api(BASE + '/api/carpetas/borrar', { nombre: S.carpeta, borrarFotos: true });
        await cargar();
        ir('galeria');
      } },
    ]);
  }

  function pintarPicker() {
    const p = S.picker, d = dow(p.fecha);
    const opciones = [['__elegibles', 'Las que sirven para este turno'], ...[...S.carpetas.keys()].map(n => [n, n])];
    const lista = (p.carpeta === '__elegibles' ? [...S.fotos.values()].filter(f => elegibleCli(f, p.linea, d, p.turno, p.fecha)) : fotosDe(p.carpeta)).filter(f => !p.ya.includes(f.id));
    abrirModal(`<h2>Agregar foto · ${esc(nombreTurno(p.turno))} ${etiqueta(p.fecha)}</h2><select data-cambio="picker-carpeta" aria-label="Carpeta">${opciones.map(([v, t]) => `<option value="${esc(v)}" ${v === p.carpeta ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
      + `<div class="grilla">${lista.map(f => mini(f, { acc: 'picker-foto' })).join('') || '<p class="chico">No hay fotos para elegir.</p>'}</div><button type="button" class="btn" data-acc="cerrar-modal">Cerrar</button>`, 'ancha');
    encolarMinis(lista.filter(f => !f.thumb));
  }

  const CAMBIOS = {
    'carpeta-rot': el => editarCarpeta({ rot: el.checked }).then(() => { if (el.checked) toast('Listo: estas fotos ya entran en la rotación'); }),
    'carpeta-compartida': el => editarCarpeta({ compartida: el.checked }),
    'carpeta-obligatoria': el => editarCarpeta({ obligatoria: el.checked }).then(() => { if (el.checked) toast('Listo: esos días salen sí o sí en todos los celulares'); }),
    'por-dia': el => porDia({ activa: el.checked, ...(el.checked && !ordenPorDia().length ? { orden: enRotacion() } : {}) }),
    'sube-estados': async el => { await api(BASE + '/api/nodo/sube-estados', { linea: el.value, sube: el.checked }); await cargar(true); },
    'asignar-linea': async el => {
      const serial = el.closest('[data-serial]').dataset.serial;
      await api(BASE + '/api/adb/asignar', { serial, linea: el.value });
      await cargar();
      toast(el.value ? 'Celular asignado' : 'Celular sin línea');
    },
    'picker-carpeta': el => { S.picker.carpeta = el.value; pintarPicker(); },
  };

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-acc]');
    if (!el) return;
    const h = ACC[el.dataset.acc];
    if (!h) return;
    ev.preventDefault();
    if (el.disabled) return;
    const quitar = () => { el.disabled = false; };
    if (el.tagName === 'BUTTON' && !el.closest('.mini, .tog')) el.disabled = true;
    Promise.resolve().then(() => h(el, ev)).catch(err => toast(err.message, 'error')).finally(quitar);
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (el.id === 'selLinea') { S.linea = el.value; guardarL('linea', S.linea); S.listos.clear(); render(); return; }
    if (el.dataset.cambio && CAMBIOS[el.dataset.cambio]) { Promise.resolve(CAMBIOS[el.dataset.cambio](el)).catch(err => { toast(err.message, 'error'); cargar(); }); return; }
    if (el.dataset.b && S.borrador && /^turnos\.\d+\.nombre$/.test(el.dataset.b)) render();
  });
  document.addEventListener('input', ev => {
    const el = ev.target;
    if (!el.dataset.b || !S.borrador) return;
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? 0 : Number(el.value)) : el.value;
    ponerRuta(S.borrador, el.dataset.b, v);
    const bg = $('#barraGuardar');
    if (bg) bg.innerHTML = barraGuardar();
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest('[data-form="texto"]');
    if (!f) return;
    ev.preventDefault();
    cerrarModal(f.elements.v.value.trim() || null);
  });

  // ------------------------------------------------------------ arranque
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.instalarEvt = e; if (S.e && debeInstalar()) render(); });
  window.addEventListener('appinstalled', () => toast('App instalada'));
  if (!BASE && !EN_NODO && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
  // Adentro de NODO Celulares (/estados/): botón para volver a la lista de celulares.
  if (BASE) { const v = document.createElement('a'); v.href = '/'; v.className = 'btn chico volver-cel'; v.textContent = '← Celulares'; document.querySelector('.barra')?.prepend(v); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.e) cargar(true); });
  setInterval(() => { if (!document.hidden && S.e) cargar(true); }, 45000);

  if (EN_NODO) {
    $('#selLineaCaja span').textContent = 'Celular';
    V = window.vistaTelefonos({
      S, api, esc, btn, tog, mini, ICO, REVISAR, fotosDe, turnos, turnoActual, nombreTurno, slotDe, cant, hoy, sumar, minutos, minAhora, hhmm, toast, menu, ir, cargar, render,
      marco: pintarMarco, puedeRepintar, abrirModal, cerrarModal, copiarTexto, subirMiniatura,
      elegirLinea: id => { S.linea = id; guardarL('linea', id); $('#selLinea').value = id; },
    });
    Object.assign(ACC, V.acciones);
  }
  leerRuta();
  cargar().then(async () => {
    if (S.vista === 'celulares' && esEncargado()) cargarCelulares();
    const q = new URLSearchParams(location.search);
    if (q.has('v') || q.has('nuevo')) history.replaceState(null, '', location.pathname + location.hash);
    if (q.get('nuevo') === '1' && S.e?.yo) {
      const n = await pedirTexto('¿Cómo se llama este celular?', S.e.yo.nombre, 'Guardar');
      if (n) { await api(BASE + '/api/yo/nombre', { nombre: n }).catch(() => {}); toast('Listo, celular vinculado'); }
    }
  });
})();
