'use strict';
/* La página de NEXO (main/nexo-ventana.js). No sabe la clave ni la oficina: pide por window.nexo.
   Las cargas salen del archivo mensual de esta PC (nexo-ventana-cuentas.js); al servidor sólo lo que comparten los turnos.
   Regla de esta pantalla: ningún número suelto. Todos se tocan y muestran los renglones de donde salen.
   Todo lo que viene de afuera pasa por esc(). Los botones llevan data-a="accion:dato" y los atiende A. */
(function () {
  const N = window.NexoCuentas, DIA = 86400;
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ahora = () => Math.floor(Date.now() / 1000), seg = (v) => (typeof v === 'number' ? v : v ? Math.floor(Date.parse(v) / 1000) : 0);
  const loc = (t) => new Date((t - N.ARG) * 1000), dd = (n) => String(n).padStart(2, '0');
  const fecha = (v) => { const t = seg(v); if (!t) return ''; const d = loc(t), a = d.getUTCFullYear(); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + (a !== loc(ahora()).getUTCFullYear() ? '/' + String(a).slice(2) : ''); };
  const hora = (v) => { const d = loc(seg(v)); return dd(d.getUTCHours()) + ':' + dd(d.getUTCMinutes()); };
  const momento = (v) => (v ? fecha(v) + ', ' + hora(v) : '');
  const num = (n) => Math.round(Number(n) || 0).toLocaleString('es-AR');
  const plata = (n) => (n < 0 ? '−$' : '$') + Math.abs(Math.round(Number(n) || 0)).toLocaleString('es-AR');
  const corta = (n) => (Math.abs(n) >= 1e6 ? (n < 0 ? '−$' : '$') + (Math.abs(n) / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + ' M' : plata(n));
  const tel = (t) => { const d = String(t || ''); return d.length === 10 ? d.slice(0, d.startsWith('11') ? 2 : 3) + ' ' + d.slice(d.startsWith('11') ? 2 : 3, -4) + '-' + d.slice(-4) : d; };
  const cop = (t) => `<button class="cp" data-a="copia:${esc(t)}">copiar</button>`;
  const tabla = (c, f) => `<table class="mini"><thead><tr>${c.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${f.map((x) => `<tr>${x.map((y) => `<td>${y}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'], MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const nomMes = (m) => MESES[Number(m.slice(5)) - 1] + (m.slice(0, 4) !== String(loc(ahora()).getUTCFullYear()) ? ' ' + m.slice(0, 4) : '');
  const hoyOp = () => N.diaOp(ahora()), turnoAhora = () => N.turnoDe(ahora());
  const nomDia = (d) => { const f = N.fechaDe(d), t = hoyOp() - d; return (t === 0 ? 'Hoy' : t === 1 ? 'Ayer' : DIAS[f.getUTCDay()][0].toUpperCase() + DIAS[f.getUTCDay()].slice(1)) + ' ' + f.getUTCDate() + '/' + (f.getUTCMonth() + 1); };
  const HORAS = ['6 a 14 h', '14 a 22 h', '22 a 6 h'], DEL = ['de la mañana', 'de la tarde', 'de la noche'];

  const TABS = [['jugadores', 'Jugadores'], ['turnos', 'Turnos'], ['duplicados', 'Duplicados'], ['confirmar', 'Confirmar'], ['telefonos', 'Teléfonos'], ['notificar', 'Notificar'], ['meses', 'Meses'], ['equipo', 'Equipo']];
  const CAJAS = [['TODOS', 'Todos', 'Todos los que cargaron alguna vez'], null,
    ['ESCRIBIR', 'Para escribirles', 'Los que vuelven, los que cortaron su ritmo y los que hace hasta 90 días que no cargan'], ['VUELVEN', 'Vuelven', 'Ya se les escribió, no cargaron y se cumplió el plazo'], ['RITMO', 'Cortaron su ritmo', 'Cargaban seguido y se pasaron de su ritmo'], ['FRIO', '8 a 30 días', 'Cargaban de vez en cuando y hace 8 a 30 días que no cargan'],
    ['LARGO', '31 a 90 días', 'Hace 31 a 90 días que no cargan'], ['ANTES', 'Más de 90 días', 'Hace más de 90 días que no cargan'], ['NUNCA', 'Nunca cargaron', 'Se registraron o pidieron en los últimos 45 días y nunca cargaron'], null,
    ['JUGANDO', 'Jugando', 'Cargaron en los últimos días'], ['EN_RITMO', 'En su ritmo', 'Todavía no les toca cargar'], ['ESPERANDO', 'Esperando', 'Ya se les escribió y todavía no se cumplió el plazo'], ['SIN_TEL', 'Sin teléfono', 'No tienen teléfono guardado o no tiene WhatsApp'], ['NO_MAS', 'No se les escribe', 'No quieren mensajes, se descartaron o ya recibieron los 4'], null,
    ['TOP', 'Los 50 que más cargaron', 'En todo el archivo']];
  const CORTO = { VUELVEN: 'Vuelve', RITMO: 'Cortó su ritmo', FRIO: '8 a 30 días', LARGO: '31 a 90 días', ANTES: 'Más de 90 días', NUNCA: 'Nunca cargó', JUGANDO: 'Jugando', EN_RITMO: 'En su ritmo', ESPERANDO: 'Esperando', SIN_TEL: 'Sin teléfono', NO_MAS: 'No se le escribe' };
  const MOTIVOS = {
    SIN_CONEXION: 'No hay conexión. Probá de nuevo.', SERVIDOR: 'El servidor no contestó. Probá de nuevo.', ARCHIVO: 'No se pudo guardar el archivo en esta PC. Probá de nuevo.', FALTA_OPERADOR: 'Entrá a Chunior en NODO y volvé a probar.',
    NEXO_APAGADO: 'NEXO está apagado en esta oficina.', YA_CARGO: 'Acaba de cargar: no hace falta escribirle.', YA_NO_ESTA: 'Otro operador ya lo resolvió.', SIN_TELEFONO: 'No tiene teléfono guardado.',
    TIENE_QUE_SER_OTRO: 'Esto lo tiene que confirmar otro operador.', NO_QUEDAN: 'No quedan números de esos sin revisar.', FALTA_CELULAR: 'Escribí en qué celular los vas a guardar.',
    NO_SE_PUEDE: 'Ya no se puede deshacer.', FALTA_NOMBRE: 'Escribí el nombre.', FALTA_TEXTO: 'Escribí algo primero.', NUMERO: 'Ese número está mal escrito. No se anotó nada.',
    NAVEGADOR: 'No se pudo abrir WhatsApp. No se anotó nada.', AVISO: 'La notificación no le llegó. No se anotó nada.',
    TEXTO_REPETIDO: 'Ese texto ya está guardado.', MUCHOS_TEXTOS: 'Ya hay 40 textos guardados. Sacá alguno primero.', NADIE: 'No queda nadie para mandarle.',
    BLOQUEADO: 'Ese usuario está bloqueado: elegí otro para que quede.', NO_EXISTE: 'Ese usuario no existe en esta oficina.', SIN_DATOS: 'Faltan datos. Probá de nuevo.'
  };
  const AFUERA = { HOY: 'por haber recibido algo en las últimas 20 horas', SIN_AVISOS: 'por tener apagadas las notificaciones', NO_QUIERE: 'por no querer mensajes', NO_OPERA: 'por estar bloqueados o ser usuarios viejos', OTRA_OFICINA: 'por tener el mismo usuario en otra oficina' };

  // Un texto distinto cada vez: mandar siempre el mismo hace que WhatsApp marque la línea.
  const TEXTOS = {
    1: ['{Hola|Buenas} {u}, {¿todo bien?|¿cómo andás?} {Hace unos días que no te vemos por acá|Hace unos días que no pasás}.', '{Hola|Qué tal} {u}! {Te tenía pendiente|Me acordé de vos}. {¿Todo bien?|¿Cómo venís?}'],
    2: ['{Buenas|Hola} {u}! Paso a saludarte. {Si necesitás algo, avisame|Cualquier cosa que necesites, acá estoy}.', '{Hola|Buenas} {u}, {¿pudiste entrar bien?|¿tuviste algún problema para entrar?} {Avisame y lo vemos|Te doy una mano si hace falta}.'],
    3: ['{Hola|Buenas} {u}, {¿cómo andás?|¿todo bien?} {¿Te ayudo con algo del usuario?|¿Necesitás ayuda con el usuario?}', '{Qué tal|Hola} {u}, {¿seguís con ganas de jugar?|¿pasó algo?} {Contame y lo resolvemos|Contame}.'],
    4: ['{Qué tal|Hola} {u}, cuando quieras volver, acá estamos.', '{Hola|Buenas} {u}, {no te molesto más|es el último mensaje}. {Cuando quieras volver, escribime|Si querés volver, acá estoy}.'],
    PIDIO: ['{Hola|Buenas} {u}, {vi que|me figura que} {quedó una carga tuya sin terminar|quisiste cargar y no se completó}. {¿Te doy una mano?|¿Lo vemos juntos?}', '{Buenas|Hola} {u}! {¿Pudiste hacer la carga?|¿Te trabaste con la carga?} {Si querés te guío|Avisame y te ayudo}.'],
    ALTA: ['{Hola|Buenas} {u}, {¿pudiste entrar con tu usuario?|¿entraste bien?} {Si querés te explico cómo cargar|Cualquier duda para cargar, avisame}.', '{Qué tal|Hola} {u}! {Ya tenés tu usuario listo|Tu usuario ya está listo}. {¿Te ayudo con la primera carga?|Si te trabás en algo, escribime}.']
  };
  function armarTexto(lista, u) {
    let s = lista[Math.random() * lista.length | 0];
    s = s.replace(/\{([^{}]*\|[^{}]*)\}/g, (_m, g) => { const o = g.split('|'); return o[Math.random() * o.length | 0]; });
    return s.replace(/\{u\}/g, u);
  }

  // Cuidado de la línea: lo que la voltea es el volumen y la velocidad. Se cuenta por PC y por día.
  const FRENO = { aviso: 40, tope: 60, seguidos: 25 };
  function cuenta(sumar) {
    let c = null; const hoy = N.diaCal(ahora());
    try { c = JSON.parse(localStorage.getItem('nexo_envios') || 'null'); } catch (_) {}
    if (!c || c.dia !== hoy) c = { dia: hoy, n: 0, ult: 0 };
    if (sumar) { c.n = Math.max(0, c.n + sumar); if (sumar > 0) c.ult = Date.now(); try { localStorage.setItem('nexo_envios', JSON.stringify(c)); } catch (_) {} }
    return c;
  }

  const S = {
    q: { pc: '', operador: '', pedidos: 0 }, tab: 'jugadores', C: N.crear(), arch: { listo: true, al: 0, meses: [], abierto: false }, sinc: false, falla: '', leyendo: true,
    gente: new Map(), gv: 0, sabe: false, tomados: new Map(), nunca: [], mal: null,
    caja: 'ESCRIBIR', orden: 'plata', turnoF: '', busca: '', afuera: [], jug: '', n: 150, fichas: {}, textos: {}, modo: '', movF: '', movN: 40,
    T: { dia: hoyOp(), vista: 'dia', f: {}, log: null, q: '', n: 300 }, hecho: new Map(), hechoAl: '', hechoDesde: 0,
    grupos: null, decididos: [], dup: 0, dupVista: 'grupos', tl: 0, malSel: 0, conf: null, con: 0, otro: false,
    unidos: [], faltan: [], faSel: 0, unSel: 0, unBusca: '', union: null, mano: { a: '', b: '' }, bil: [], bilOp: null,
    tex: null, tit: {}, av: { a: 'ESCRIBIR', turno: '', textos: {}, edit: null, paso: '', prueba: null, si: 0, no: 0, total: 0, parar: false, lista: null, envios: [], recien: new Map(), mira: 0 },
    tandas: null, cant: 100, cuales: 0, cel: '', tanAviso: '', M: null, equipo: null, E: { dias: 7, ver: null }, ult: '', undo: null, ocupado: false
  };

  async function pedir(f, args) {
    let r = null;
    try { r = await window.nexo.pedir(f, args || {}); } catch (_) {}
    return r && typeof r === 'object' ? r : { ok: false, motivo: 'SIN_CONEXION' };
  }
  const motivo = (r) => (r.motivo === 'YA_LE_ESCRIBIERON' ? `${r.operador || 'Otro operador'} ya le escribió. Vuelve a aparecer si no carga.` : r.motivo === 'ES_VIEJO' ? `${r.usuario} ya es un usuario viejo de ${r.ahora}. Elegí a ${r.ahora}.` : MOTIVOS[r.motivo || r.error] || 'No se pudo hacer. Probá de nuevo.');
  const hizo = (t, undo) => { S.ult = t; S.undo = undo || null; };
  const suelto = () => new Promise((l) => setTimeout(l, 0));

  // ── el archivo de cargas ──
  async function leerMes(m) {
    let s = ''; try { s = await window.nexo.cargas('mes', m); } catch (_) {}
    if (!s) return;
    const r = S.C.leer(m, s);
    // Un renglón cortado puede pasar; varios es un archivo que alguien tocó: se baja de nuevo, una vez.
    if (r.malas > 2 && !S.rehecho) { S.rehecho = true; window.nexo.cargas('rehacer').then(terminoSinc); }
  }
  function terminoSinc(r) {
    S.sinc = false; S.falla = r && r.ok ? '' : motivo(r || {});
    if (r) for (const k of ['listo', 'al', 'meses', 'abierto', 'agente']) if (r[k] !== undefined) S.arch[k] = r[k];
    return r;
  }
  // Pide lo nuevo y vuelve a leer sólo los meses que cambiaron. Nada de preguntar cada tanto: al abrir, al volver y al tocar.
  async function ponerAlDia(ya) {
    if (S.sinc || (!ya && Date.now() - S.arch.al < 18e4)) return;
    S.sinc = true; cabeza(); aviso();
    let r = null; try { r = await window.nexo.cargas('sincronizar'); } catch (_) {}
    terminoSinc(r); if (r && Array.isArray(r.cambiaron)) for (const m of r.cambiaron) await leerMes(m);
    await Promise.all([leerGente(), leerHecho()]); pintar();
  }
  // Mientras baja lo viejo (una sola vez por PC) va llegando de a páginas: se junta y se relee cada 4 segundos.
  const porLeer = new Set(); let relee = null;
  function alAvanzar(x) {
    (x.cambiaron || []).forEach((m) => porLeer.add(m)); if (x.listo) S.arch.listo = true;
    if (!relee) relee = setTimeout(async () => { relee = null; const l = [...porLeer]; porLeer.clear(); for (const m of l) { await leerMes(m); await suelto(); } await leerGente(); pintar(); }, x.listo ? 200 : 4000);
  }
  async function arrancar() {
    let e = null; try { e = await window.nexo.cargas('estado'); } catch (_) {}
    if (e) Object.assign(S.arch, e);
    const l = (S.arch.meses || []).slice().reverse();
    for (let i = 0; i < l.length; i++) { await leerMes(l[i]); if (i === 2) pintar(); await suelto(); }
    S.leyendo = false; if (l.length) pintar();
    await ponerAlDia(true); leerAltas();
  }

  // ── lo que comparten los turnos ──
  async function leerGente(cuales) {
    const l = cuales || S.C.jugadores(ahora()).map((j) => j.clave).concat(S.nunca.map((j) => j.clave)).filter((u) => !S.gente.has(u));
    for (let i = 0; i < l.length; i += 6000) {
      const p = l.slice(i, i + 6000), r = await pedir('nexo_gente_v1', { p_usuarios: p });
      if (!r.ok) { S.falla = S.falla || motivo(r); return; }
      p.forEach((u, k) => S.gente.set(u, { tel: r.tel[k] || '' }));
      for (const k of r.push) S.gente.get(p[k]).push = true;
      for (const [k, n, ult, vuelve, op, cel, fuera, desde] of r.contactos) Object.assign(S.gente.get(p[k]), { n, ult: ult || 0, vuelve: vuelve || 0, op, cel, fuera, desde: desde || 0 });
      S.tomados = new Map(r.tomados); S.sabe = true; S.gv++;
    }
  }
  // Los renglones de lo hecho en NEXO. La primera vez, 35 días; después sólo lo nuevo (y los últimos 20 minutos, por lo que se deshizo).
  async function leerHecho() {
    const desde = S.hechoAl ? new Date(Date.parse(S.hechoAl) - 12e5).toISOString() : new Date(Date.now() - 35 * 864e5).toISOString();
    const primera = !S.hechoAl, r = await pedir('nexo_hecho_v1', { p_desde: desde }); if (!r.ok) return;
    if (primera) S.hechoDesde = seg(desde); S.hechoAl = r.ahora;
    const otros = new Set(); if (!primera && r.filas.some((f) => /^(UNIR|SEPARAR)$/.test(f[3]) && !S.hecho.has(f[0]))) await leerUnidos();
    for (const f of r.filas) { const x = S.hecho.get(f[0]); if (!primera && (!x || x.des !== !!f[7]) && f[4] && ['MENSAJE', 'SIN_WSP', 'NO_QUIERE', 'HABILITAR'].includes(f[3]) && S.gente.has(f[4])) otros.add(f[4]); guardarHecho(f); }
    if (otros.size) await leerGente([...otros]);
  }
  const guardarHecho = (f) => S.hecho.set(f[0], { id: f[0], t: f[1], op: f[2] || '', que: f[3], usuario: f[4] || '', d: f[5] || '', n: f[6], des: !!f[7] });
  async function hechoDe(dia) {   // un día de antes de los 35: se pide ese día
    const a = N.inicio(dia), k = 'd' + dia; if (!S.hechoDesde || a >= S.hechoDesde || S[k]) return; S[k] = 1;
    const r = await pedir('nexo_hecho_v1', { p_desde: new Date(a * 1000).toISOString(), p_hasta: new Date((a + DIA) * 1000).toISOString() }); if (r.ok) { r.filas.forEach(guardarHecho); pintar(); } else S[k] = 0;
  }
  async function leerAltas() {
    const r = await pedir('nexo_altas_v1'); if (!r.ok) { S.mal = S.mal || { error: motivo(r) }; return; }
    const altas = new Map(r.altas.map(([u, t, d]) => [u.toLowerCase(), { usuario: u, tel: t || '', alta: d }]));
    const ped = r.pidieron.filter((u) => !S.C.tiene(u)), det = ped.length ? await pedir('nexo_pidieron_v1', { p_usuarios: ped.slice(0, 600) }) : { ok: true, filas: [] };
    const l = new Map(), mal = [];
    for (const [k, x] of altas) if (!S.C.tiene(k)) l.set(k, { usuario: x.usuario, alta: x.alta, desde: x.alta });
    for (const x of det.ok ? det.filas : []) {
      const de = (x.de || []).find((d) => S.C.tiene(d[0]));
      if (de) { mal.push({ usuario: x.usuario, telefono: x.telefono, duplicado_de: de[0], clase: de[1], en: seg(x.en), tipo: x.tipo, monto: x.monto, estado: x.estado }); l.delete(x.usuario); continue; }
      l.set(x.usuario, Object.assign(l.get(x.usuario) || { usuario: x.usuario }, { pidio: x, desde: seg(x.en) }));
    }
    S.nunca = [...l.values()].map((x) => ({ usuario: x.usuario, clave: x.usuario.toLowerCase(), tramo: 'NUNCA', ultima: 0, mes: 0, total: 0, cargas: 0, turnos: [0, 0, 0], turno: x.pidio ? N.turnoDe(seg(x.pidio.en)) : -1, dias: Math.max(0, N.diaCal(ahora()) - N.diaCal(x.desde)), alta: x.alta, pidio: x.pidio }));
    const seguro = (x) => /TIPEO|INCOMPLETO/.test(x.clase); S.mal = det.ok ? mal.sort((a, b) => seguro(b) - seguro(a) || b.en - a.en) : { error: motivo(det) };
    await leerGente(); pintar();
  }
  async function leerFicha(otraVez) {
    const u = S.jug; if (!u || (S.fichas[u] && !otraVez)) return;
    const r = await pedir('nexo_ficha_v1', { p_usuario: u }), vj = r.ok ? S.C.viejos(u).slice(0, 4) : [];
    // Lo de sus usuarios viejos va en la misma ficha, diciendo de cuál es.
    for (const x of vj.length ? await Promise.all(vj.map((v) => pedir('nexo_ficha_v1', { p_usuario: v }))) : []) {
      if (!x.ok) continue; const de = (l) => (l || []).map((y) => Object.assign({ de: x.usuario }, y));
      r.cuentas = r.cuentas.concat(de(x.cuentas)); r.titulares = r.titulares.concat(de(x.titulares)); r.nombres = r.nombres.concat(de(x.nombres)); r.notas = r.notas.concat(de(x.notas).filter((y) => y.accion !== 'RECUPERACION'));
    }
    S.fichas[u] = r.ok ? r : { error: motivo(r) };
    // Lo que dice el servidor de este jugador es lo último: la lista se corrige sola.
    if (r.ok && S.gente.has(u)) {
      const g = S.gente.get(u), c = r.contacto || {}; Object.assign(g, { tel: r.telefono || '', push: r.push, cel: c.celular, fuera: c.fuera || null, desde: c.fuera ? ahora() : 0 });
      if (c.n > 0) Object.assign(g, { n: c.n, vuelve: seg(c.vuelve), op: c.operador, ult: Math.max(g.ult || 0, seg(r.ultima) + 1) }); if (r.tomado) S.tomados.set(u, r.tomado); else S.tomados.delete(u); S.gv++;
    }
    if (S.jug === u && S.tab === 'jugadores') pintar();
  }
  let turnoBusca = 0;
  async function buscarAfuera() {
    const t = ++turnoBusca, q = S.busca.trim(); S.afuera = []; if (q.length < 3) return;
    const r = await pedir('nexo_buscar_v1', { p_texto: q }); if (t !== turnoBusca || !r.ok) return;
    S.afuera = r.filas.filter(([u]) => !S.C.tiene(u)).map(([u, telefono, desde, estado, otro]) => ({ usuario: u, clave: u, tramo: 'NUNCA', ultima: 0, mes: 0, total: 0, cargas: 0, turnos: [0, 0, 0], turno: -1, dias: Math.max(0, N.diaCal(ahora()) - N.diaCal(desde)), alta: desde, tel: telefono, estado, ahora: otro }));
    S.afuera.forEach((x) => { if (!S.gente.has(x.clave)) S.gente.set(x.clave, { tel: x.tel }); }); pintar();
  }
  async function leerGrupos() { const r = await pedir('nexo_grupos_v1'); if (r.ok) { S.grupos = r.grupos.map(armarGrupo); S.decididos = r.decididos || []; } else S.grupos = S.grupos || { error: motivo(r) }; pintar(); }
  async function leerConfirmar() { const r = await pedir('nexo_confirmar_v1'); if (r.ok) { S.conf = [...r.nombres.map((x) => ({ ...x, t: 'nom' })), ...r.cuentas.map((x) => ({ ...x, t: 'cta' }))]; S.confTotal = r.total + r.nombres.length; } else S.conf = S.conf || { error: motivo(r) }; pintar(); }
  // Los usuarios viejos de cada persona: sus cargas suman en el que queda, en todas las pantallas. Devuelve si cambió algo.
  async function leerUnidos() {
    const r = await pedir('nexo_unidos_v1'); if (!r.ok) return false;
    S.unidos = r.unidos.map(([viejo, queda, en, quien, cerrado, nexo]) => ({ viejo, queda, en: en || 0, quien: quien || '', cerrado: !!cerrado, nexo: !!nexo }));
    S.faltan = (r.faltan || []).map(([a, b, en, quien]) => ({ us: [a, b], en, quien: quien || '' })); return S.C.unir(r.unidos);
  }
  async function leerTextos() { const r = await pedir('nexo_textos_v1'); if (r.ok) S.tex = r.textos; else S.tex = S.tex || { error: motivo(r) }; pintar(); }
  async function leerAvisos(id) {
    const r = await pedir('nexo_avisos_v1', id ? { p_aviso: id } : {}); if (!r.ok) { S.av.lista = S.av.lista || { error: motivo(r) }; return pintar(); }
    S.av.lista = r.avisos; S.av.envios = r.envios.map(([usuario, tx, t, si]) => ({ usuario, tx, t, si })); S.av.de = r.aviso || 0; for (const x of S.av.envios) if (x.si === 1 && x.t > (S.av.recien.get(x.usuario) || 0)) S.av.recien.set(x.usuario, x.t); pintar();
  }
  // Las billeteras como están en Chunior, para decir a nombre de quién está cada una.
  async function leerBilleteras() { let l = []; try { l = await window.nexo.billeteras(); } catch (_) {} if (Array.isArray(l) && l.length) { S.bil = l; if (S.tab === 'confirmar') pintar(); } }
  async function leerTandas(id) { const r = await pedir('nexo_tandas_v1', { p_tanda: id || null }); if (r.ok) { S.tandas = r; if (!S.cel && r.tandas[0]) S.cel = r.tandas[0].celular; } else S.tandas = S.tandas || { error: motivo(r) }; pintar(); }
  async function leerEquipo() { const r = await pedir('nexo_equipo_v1'); S.equipo = r.ok ? r : { error: motivo(r) }; pintar(); }

  // ── cada jugador en un casillero ──
  function armada() {
    const t = ahora(), k = [S.C.version, S.gv, S.nunca.length, Math.floor(t / 60)].join('|'); if (S.arm && S.arm.k === k) return S.arm;
    const c = {}; CAJAS.forEach((x) => { if (x) c[x[0]] = []; });
    const l = S.C.jugadores(t).concat(S.nunca.filter((x) => !S.C.tiene(x.clave))), por = new Map();
    for (const j of l) { j.s = N.situacion(j, S.gente.get(j.clave), t, S.sabe); por.set(j.clave, j); c.TODOS.push(j); c[j.s.caja].push(j); if (['VUELVEN', 'RITMO', 'FRIO', 'LARGO'].includes(j.s.caja)) c.ESCRIBIR.push(j); }
    c.TOP = l.slice().sort((a, b) => b.total - a.total).slice(0, 50);
    return (S.arm = { k, c, por });
  }
  const ORDEN = { plata: ['Los que más cargan', (a, b) => b.mes - a.mes || b.total - a.total || a.dias - b.dias], reciente: ['Los que dejaron hace menos', (a, b) => a.dias - b.dias || b.mes - a.mes], hace: ['Los que dejaron hace más', (a, b) => b.dias - a.dias || b.mes - a.mes], cargas: ['Los de más cargas', (a, b) => b.cargas - a.cargas] };
  function lista() {
    const A0 = armada(), q = S.busca.trim().toLowerCase(), d = /[a-z]/.test(q) ? '' : q.replace(/\D/g, ''); let l = A0.c[S.caja] || [];
    if (q) l = A0.c.TODOS.filter((j) => j.clave.includes(q) || (j.viejos || []).some((v) => v.includes(q)) || (d.length >= 4 && j.s.tel.includes(d.slice(-10)))).concat(S.afuera.filter((x) => !A0.por.has(x.clave)).map((x) => Object.assign(x, { s: N.situacion(x, S.gente.get(x.clave), ahora(), S.sabe) })));
    if (S.turnoF !== '') l = l.filter((j) => j.turno === Number(S.turnoF));
    if (S.caja === 'TOP' && !q) return l;
    return l.slice().sort(q ? (a, b) => (b.clave === q) - (a.clave === q) || b.clave.startsWith(q) - a.clave.startsWith(q) || ORDEN.plata[1](a, b) : ORDEN[S.orden][1]);
  }
  const elegido = (l) => (l || lista()).find((x) => x.clave === S.jug) || null;

  // Una cuenta puede venir como CBU y como alias a la vez: si comparten un dato, es la misma.
  function armarGrupo(g) {
    const us = g.usuarios.map((x) => x.usuario); const cs = [];
    for (const u of g.usos) {
      const c = u.cuentas || []; if (!c.length) continue;
      const tocan = cs.filter((x) => c.some((y) => x.has(y))); const una = tocan[0] || new Set();
      if (!tocan.length) cs.push(una);
      for (const y of c) una.add(y);
      for (const x of tocan.slice(1)) { x.forEach((y) => una.add(y)); cs.splice(cs.indexOf(x), 1); }
    }
    const cual = (u) => cs.findIndex((x) => (u.cuentas || []).some((y) => x.has(y)));
    const lineas = new Set(); const retiros = [];
    for (const u of g.usos) {
      const i = us.indexOf(u.usuario), k = cual(u); if (i < 0) continue;
      if (k >= 0) lineas.add(i + '-' + k);
      retiros.push({ i, k, dias: (Date.now() - new Date(u.en)) / 864e5, en: u.en, monto: u.monto, billetera: u.billetera });
    }
    const nombres = cs.map((x) => [...x].sort((a, b) => (/^\d+$/.test(a) ? 1 : 0) - (/^\d+$/.test(b) ? 1 : 0))[0]);
    const porque = [];
    nombres.forEach((n, k) => { const q = us.filter((_, i) => lineas.has(i + '-' + k)); if (q.length > 1) porque.push(`${q.length === us.length && us.length > 2 ? 'Los ' + us.length : q.join(' y ')} cobran en ${n}`); });
    const claves = {}; g.usos.forEach((u) => { if (u.clave) (claves[u.clave] = claves[u.clave] || new Set()).add(u.usuario); });
    Object.values(claves).forEach((q) => { if (q.size > 1) { const l = [...q], t = g.usuarios.find((x) => x.usuario === l[0]); porque.push(`${l.join(' y ')} cobran a nombre de ${(t && t.titular) || 'la misma persona'}`); } });
    return { us: g.usuarios, cs: nombres, lineas: [...lineas].map((x) => x.split('-').map(Number)), retiros, plata: g.plata, porque };
  }

  // ── piezas ──
  const pie = (b) => `<div class="act"><div class="bts">${b}</div><div class="ult" role="status">${S.ult ? `<span>${esc(S.ult)}</span>${S.undo ? '<button data-a="deshacer">Deshacer</button>' + (S.undo.wsp ? '<button data-a="notenia">No tenía WhatsApp</button>' : '') : ''}` : ''}</div></div>`;
  const vacio = (t) => `<div class="vac"><div>${t}</div></div>`;
  const espera = (x) => (x && x.error ? vacio(esc(x.error) + '<br><button class="bt" data-a="releer" style="margin-top:12px">Probar de nuevo</button>') : vacio('Buscando…'));
  const punt = (n) => [1, 2, 3, 4].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('');
  const cada = (c) => { const n = Math.round(c); return n <= 1 ? 'todos los días' : `cada ${n} días`; };
  const lleva = (j) => (j.dias === 1 ? '1 día' : `${num(j.dias)} días`);
  const toca = (a, x, on) => `<button class="nn${on ? ' on' : ''}" data-a="${esc(a)}">${x}</button>`;
  // ▲▼ contra lo normal. Menos de 3 % es lo mismo de siempre, y sobre 2 o 3 un porcentaje no dice nada.
  function contra(v, n, nombre, neutro) {
    if (!(n >= 5)) return '';
    const p = Math.round((v / n - 1) * 100), t = `title="${esc(nombre)}"`;
    return Math.abs(p) < 3 ? `<span class="igual" ${t}>= igual</span>` : `<span class="${neutro ? 'igual' : p > 0 ? 'sube' : 'baja'}" ${t}>${p > 0 ? '▲' : '▼'} ${num(Math.abs(p))} %</span>`;
  }
  const movim = (k, e) => `<span class="${k === 0 ? 'carga' : k === 1 ? 'retiro' : 'otro'}">${N.NOMBRE_MOV[k]}</span>${e ? ` <span class="otro">(${N.NOMBRE_EST[e].toLowerCase()})</span>` : ''}`;
  const QUE = {
    MENSAJE: (x) => (x.n ? `Le mandó el ${x.n}.º mensaje` : 'Le escribió'), SIN_WSP: () => 'Anotó que no tiene WhatsApp', NO_QUIERE: () => 'Anotó que no quiere mensajes', HABILITAR: () => 'Volvió a habilitarlo', SALTO: (x) => 'Lo saltó: ' + (x.d || 'sin motivo'),
    NOTA: (x) => 'Anotó: ' + x.d, REPORTE: (x) => 'Reportó: ' + x.d, TELEFONO: (x) => (x.d === 'SI' ? 'Miró el número: tiene WhatsApp' : 'Miró el número: no tiene WhatsApp'), TANDA: (x) => 'Armó la tanda ' + x.d, TEL_BORRADOS: (x) => `Borró ${x.d} números del celular`,
    CUENTA: (x) => ({ VALIDADA: 'Validó la cuenta de cobro', '1 DE 2': 'Miró la cuenta de cobro (falta otro)', EN_DUDA: 'Vio otro nombre en la cuenta', OTRO_NOMBRE: 'Confirmó que figura otro nombre' }[x.d] || 'Buscó el envío y no lo encontró'),
    GRUPO_MISMA: (x) => 'Marcó como la misma persona: ' + x.d, GRUPO_DISTINTAS: (x) => 'Marcó como personas distintas: ' + x.d, NOMBRE_ALTA: (x) => 'Anotó el nombre ' + x.d, NOMBRE_BORRAR: (x) => 'Pidió borrar el nombre ' + x.d, NOMBRE_CONFIRMAR: (x) => 'Borró el nombre ' + x.d, NOMBRE_DEJAR: (x) => 'Dejó el nombre ' + x.d, NOMBRE_RECUPERAR: (x) => 'Recuperó el nombre ' + x.d,
    UNIR: (x) => 'Unió con este usuario a ' + x.d, SEPARAR: (x) => 'Lo separó de ' + x.d, AVISO: (x) => 'Mandó una notificación a ' + x.d,
    TEXTO_ALTA: (x) => 'Escribió el texto ' + x.d, TEXTO_CAMBIO: (x) => 'Cambió el texto ' + x.d, TEXTO_SACAR: (x) => 'Sacó el texto ' + x.d, TEXTO_VOLVER: (x) => 'Volvió a poner el texto ' + x.d
  };
  const GRUPOS_QUE = { MENSAJE: ['MENSAJE'], AVISO: ['AVISO'], CUENTAS: ['CUENTA', 'UNIR', 'SEPARAR', 'GRUPO_MISMA', 'GRUPO_DISTINTAS', 'NOMBRE_CONFIRMAR', 'NOMBRE_DEJAR'], TELEFONO: ['TELEFONO'], SALTO: ['SALTO'] };
  const hechos = (a, z, que, op) => [...S.hecho.values()].filter((x) => !x.des && x.t >= a && x.t < z && (!que || (GRUPOS_QUE[que] || [que]).includes(x.que)) && (!op || x.op === op)).sort((x, y) => y.t - x.t);
  const jugLnk = (u) => (u ? `<button class="lnk" data-a="abrir:${esc(String(u).toLowerCase())}">${esc(u)}</button>` : '');

  function tira(j, f) {
    const h = f.tira, tope = Math.max(1, ...h); if (!h.some(Boolean)) return '';
    return `<div class="tira" role="img" aria-label="Cargas de los últimos 90 días">${h.map((x) => `<i style="height:${x ? Math.max(8, x / tope * 100) : 0}%"></i>`).join('')}${j.dias > 2 ? `<u style="width:${Math.min(100, Math.max(0, (j.dias - 0.3) / 90 * 100))}%"></u>` : ''}</div><div class="ejes"><span>${fecha(ahora() - 90 * DIA)}</span><b>${j.cada && j.corta && j.dias > j.cada && j.tramo !== 'EN_RITMO' ? 'Le tocaba cargar el ' + fecha(j.ultima + Math.max(1, Math.round(j.cada)) * DIA) : 'Última carga: ' + momento(j.ultima)}</b><span>hoy</span></div>`;
  }
  const ESTADO = { VALIDADA: 'validada', '1 DE 2': 'vista una vez, falta otra', EN_DUDA: 'en duda', OTRO_NOMBRE: 'figura otro nombre' };
  const texto = (j) => S.textos[j.clave] || (S.textos[j.clave] = armarTexto(j.tramo === 'NUNCA' && !j.s.mensajes ? (j.pidio ? TEXTOS.PIDIO : TEXTOS.ALTA) : TEXTOS[Math.min(4, j.s.mensajes + 1)], j.usuario));
  const corto = (j) => (j.tramo === 'NUNCA' ? (j.ahora ? `ahora es ${esc(j.ahora)}` : j.pidio ? `pidió hace <strong>${lleva(j)}</strong>` : `se registró hace <strong>${lleva(j)}</strong>`)
    : `${j.cada ? cada(j.cada) : j.dias > 90 ? num(j.cargas) + (j.cargas === 1 ? ' carga' : ' cargas') : 'a veces'} · ${j.dias < 1 ? 'cargó hoy' : `lleva <strong>${num(j.dias)}</strong> sin cargar`}`);
  function porQue(j) {
    const c = j.s.caja, n = j.s;
    if (j.ahora) return `Este usuario se cambió: ahora es ${esc(j.ahora)}.`;
    if (j.tramo === 'NUNCA') return j.pidio ? `Pidió ${j.pidio.tipo === 'RETIRO' ? 'un retiro' : 'una carga'}${Number(j.pidio.monto) ? ' de ' + plata(j.pidio.monto) : ''} hace <em>${lleva(j)}</em>, no se hizo y nunca cargó.` : `Se registró hace <em>${lleva(j)}</em> y nunca cargó.`;
    if (c === 'JUGANDO') return j.dias < 1 ? 'Cargó hoy. No hace falta escribirle.' : `Cargó hace ${lleva(j)}. No hace falta escribirle.`;
    if (c === 'EN_RITMO') return `Carga ${cada(j.cada)} y hace ${lleva(j)}. Todavía no le toca.`;
    const base = j.cada ? `Cargaba ${cada(j.cada)} y hace <em>${lleva(j)}</em> que no carga.` : j.dias > 90 ? `Hace <em>${lleva(j)}</em> que no carga.` : `Cargaba de vez en cuando y hace <em>${lleva(j)}</em> que no carga.`;
    return c === 'ESPERANDO' ? base + ` ${esc(n.operador || 'Otro operador')} ya le escribió.` : base;
  }

  const V = {
    // ── a quién escribirle, y todo lo que se sabe de cada uno ──
    jugadores() {
      if (!S.C.primero()) return S.falla ? espera({ error: S.falla }) : vacio('Bajando las cargas de la oficina…');
      const A0 = armada(), l = lista(), j = elegido(l) || (S.jug ? A0.por.get(S.jug) || S.afuera.find((x) => x.clave === S.jug) : null) || l[0] || null; if (j && S.jug !== j.clave) { S.jug = j.clave; leerFicha(); }
      if (j && !j.s) j.s = N.situacion(j, S.gente.get(j.clave), ahora(), S.sabe);
      const quieto = ['JUGANDO', 'EN_RITMO', 'ESPERANDO', 'SIN_TEL', 'NO_MAS'], conEstado = S.busca.trim() || ['TODOS', 'TOP', 'ESCRIBIR'].includes(S.caja);
      const cajas = `<div class="cajas">${CAJAS.map((x) => (!x ? '<span class="sep"></span>' : `<button class="${quieto.includes(x[0]) ? 'quieto' : ''}" data-a="caja:${x[0]}" aria-pressed="${!S.busca.trim() && S.caja === x[0]}" title="${x[2]}"><b>${x[0] === 'TOP' ? '50' : num(A0.c[x[0]].length)}</b>${x[0] === 'TOP' ? 'que más cargaron' : x[1]}</button>`)).join('')}</div>`;
      const fila = (x) => { const ot = S.tomados.get(x.clave); return `<button class="row" data-a="jug:${esc(x.clave)}" aria-current="${x === j}"><b>${esc(x.usuario)}</b><em>${S.caja === 'TOP' && !S.busca ? plata(x.total) + ' en total' : x.mes > 0 ? plata(x.mes) + ' por mes' : ''}</em><span>${S.busca.trim() && !x.clave.includes(S.busca.trim().toLowerCase()) && (x.viejos || []).length ? 'usuario viejo: ' + esc(x.viejos.join(', ')) : corto(x)}</span>${ot && ot !== S.q.operador ? '<span><strong>ocupado</strong></span>' : conEstado ? `<span class="est ${x.s.caja}">${CORTO[x.s.caja]}</span>` : `<span class="dots" title="Mensaje ${x.s.mensajes + 1} de 4">${quieto.includes(x.s.caja) ? '' : punt(x.s.mensajes + 1)}</span>`}</button>`; };
      const izq = `<div class="lis"><div class="lh"><input class="inp" id="busca" data-q="busca" aria-label="Buscar usuario o teléfono" placeholder="Buscar a cualquiera: usuario o teléfono" value="${esc(S.busca)}"><div class="dosf"><select class="sel" id="orden" data-q="orden" aria-label="Orden" ${S.caja === 'TOP' ? 'disabled' : ''}>${Object.entries(ORDEN).map(([k, v]) => `<option value="${k}" ${S.orden === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select><div class="chips" title="En qué turno suele cargar">${N.TURNOS.map((x, i) => `<button class="t${i}" data-a="turnof:${i}" aria-pressed="${S.turnoF === String(i)}">${x}</button>`).join('')}</div></div></div>
<div class="rows">${l.slice(0, S.n).map(fila).join('') || vacio(S.busca ? 'No hay nadie con eso.' : 'No queda nadie acá.')}${l.length > S.n ? `<button class="mas" data-a="mas:n">Ver ${num(Math.min(200, l.length - S.n))} más</button>` : ''}</div><div class="lf">${num(l.length)} ${l.length === 1 ? 'jugador' : 'jugadores'}${S.busca.trim() ? ' con eso' : S.turnoF !== '' ? ` que cargan más a la ${N.TURNOS[S.turnoF].toLowerCase()}` : ''}${l.length ? `. Cargaban ${corta(l.reduce((a, x) => a + x.mes, 0))} por mes` : ''}</div></div>`;
      return `<div class="jug">${cajas}<div class="cols">${izq}${j ? fichaDe(j) : `<div class="fic"><div class="in">${vacio('Elegí otro casillero.')}</div>${pie('')}</div>`}</div></div>`;
    },

    // ── cada turno contra lo normal; abajo, los renglones de donde sale cada número ──
    turnos() {
      if (!S.C.primero()) return S.falla ? espera({ error: S.falla }) : vacio('Bajando las cargas de la oficina…');
      const T = S.T, hoy = hoyOp(), t = ahora(), vista = `<div class="chips">${[['dia', 'Día'], ['semana', '7 días'], ['mes', 'Mes']].map(([k, v]) => `<button data-a="vista:${k}" aria-pressed="${T.vista === k}">${v}</button>`).join('')}</div>`;
      const paso = T.vista === 'dia' ? 1 : T.vista === 'semana' ? 7 : 'mes', mes = N.mesDeDia(T.dia);
      const titulo = T.vista === 'dia' ? nomDia(T.dia) : T.vista === 'semana' ? `${nomDia(T.dia - 6).split(' ')[1]} al ${nomDia(T.dia).split(' ')[1]}` : nomMes(mes)[0].toUpperCase() + nomMes(mes).slice(1);
      const barra = `<div class="sch"><button class="bt ch" data-a="pasar:-${paso}" aria-label="Anterior">◀</button><h3>${titulo}</h3><button class="bt ch" data-a="pasar:${paso}" aria-label="Siguiente" ${T.dia >= hoy ? 'disabled' : ''}>▶</button>${T.dia !== hoy ? '<button class="bt ch" data-a="hoy">Hoy</button>' : ''}<input class="inp" type="date" id="tdia" aria-label="Ir a un día" max="${N.fechaDe(hoy).toISOString().slice(0, 10)}" value="${N.fechaDe(T.dia).toISOString().slice(0, 10)}">${vista}<span class="fl"></span><span class="su">${T.vista === 'dia' ? `▲▼ contra lo normal: el promedio de los últimos 4 ${DIAS[N.fechaDe(T.dia).getUTCDay()].replace(/o$/, 'os')}` : 'El día va de 6 a 6'}</span></div>`;
      if (T.vista !== 'dia') return porDias(barra, T, hoy);
      const tres = [0, 1, 2].map((s) => S.C.turno(T.dia, s, t)), f = T.f; hechoDe(T.dia);
      const esta = (s, mas) => !T.log && String(f.turno) === String(s) && Object.keys(mas).every((k) => String(f[k]) === String(mas[k])) && ['mov', 'operador', 'nuevos', 'hora'].every((k) => (k in mas) || f[k] === undefined || f[k] === '');
      const ver = (s, mas) => 'ver:' + new URLSearchParams({ turno: s, ...mas }).toString();
      const tarjeta = (x) => {
        const s = x.turno, n = x.normal, falta = x.estado === 'FALTA', nn = `Lo normal${x.estado === 'AHORA' ? ' a esta hora' : ''}: `;
        const dato = (nombre, v, mas, valor, normal, fmt, neutro) => `<div>${nombre}<b>${mas ? toca(ver(s, mas), v, esta(s, mas)) : v}</b>${n && normal !== null ? (contra(valor, normal, nn + fmt(normal), neutro) || '<span class="igual">normal</span>') + ` <span class="igual">${fmt(normal)}</span>` : '&nbsp;'}</div>`;
        const quien = x.operadores.length ? x.operadores.slice(0, 4).map((o) => toca(ver(s, { operador: o.operador }), `${esc(o.operador)} ${num(o.cargas + o.retiros)}`, esta(s, { operador: o.operador }))).join(' &nbsp; ') : falta ? '' : x.cargas ? 'Sin dato de quién trabajó' : 'Sin movimientos';
        const d = x.diaNormal || { horas: [] }, tope = Math.max(1, ...Array.from({ length: 8 }, (_, h) => Math.max(x.horas[h] || 0, d.horas[h] || 0)));
        const barras = `<div class="hs">${Array.from({ length: 8 }, (_, h) => { const H = (6 + s * 8 + h) % 24, c = x.horas[h] || 0; return `<button data-a="${esc(ver(s, { mov: 0, hora: H }))}" title="${H} h: ${c} ${c === 1 ? 'carga' : 'cargas'}${d.horas[h] !== undefined ? `, lo normal ${num(d.horas[h])}` : ''}" aria-label="${H} h, ${c} cargas"><i style="height:${c / tope * 100}%"></i>${d.horas[h] ? `<u style="bottom:${d.horas[h] / tope * 100}%"></u>` : ''}</button>`; }).join('')}</div><div class="hx">${Array.from({ length: 8 }, (_, h) => `<span>${(6 + s * 8 + h) % 24}</span>`).join('')}</div>`;
        const H = hechos(N.inicio(T.dia, s), N.inicio(T.dia, s) + N.OCHO), hay = ['MENSAJE', 'AVISO', 'CUENTAS', 'TELEFONO', 'SALTO'].map((k) => [k, H.filter((y) => GRUPOS_QUE[k].includes(y.que)).length]).filter((y) => y[1]);
        const nom = { MENSAJE: ['mensaje', 'mensajes'], AVISO: ['envío a varios', 'envíos a varios'], CUENTAS: ['cuenta', 'cuentas'], TELEFONO: ['teléfono', 'teléfonos'], SALTO: ['salteado', 'salteados'] };
        return `<section class="tur" style="--col:var(--t${s})"><header><b>${N.TURNOS[s]}</b><span>${HORAS[s]}</span><em class="${x.estado === 'AHORA' ? 'ya' : ''}">${x.estado === 'AHORA' ? 'Trabajando ahora' : falta ? 'Todavía no empezó' : ''}</em></header><div class="qui">${quien || '&nbsp;'}</div>
${falta ? `<div class="met"><div>Cargas<b>–</b>${x.diaNormal ? `<span class="igual">lo normal: ${num(x.diaNormal.cargas)}</span>` : ''}</div><div>Cargado<b>–</b>${x.diaNormal ? `<span class="igual">${corta(x.diaNormal.plata)}</span>` : ''}</div></div>` : `<div class="met">${dato('Cargas', num(x.cargas), { mov: 0 }, x.cargas, n && n.cargas, num)}${dato('Cargado', corta(x.plata), { mov: 0 }, x.plata, n && n.plata, corta)}${dato('Media por carga', plata(x.media), { mov: 0 }, x.media, n && n.media, plata)}${dato('Jugadores', num(x.jugadores), { mov: 0 }, x.jugadores, n && n.jugadores, num)}
${dato('Nuevos', x.nuevos === null ? '–' : num(x.nuevos), x.nuevos ? { mov: 0, nuevos: 1 } : null, x.nuevos, n ? n.nuevos : null, (v) => num(v))}${dato('Retiros', num(x.retiros), { mov: 1 }, x.retiros, n && n.retiros, num, 1)}${dato('Retirado', corta(x.retirado), { mov: 1 }, x.retirado, n && n.retirado, corta, 1)}${dato('Quedó', corta(x.neto), {}, x.neto, null, corta)}</div>`}
${barras}<div class="enx">En NEXO: ${hay.length ? hay.map(([k, c]) => toca('log:' + new URLSearchParams({ turno: s, que: k }), `${num(c)} ${nom[k][c === 1 ? 0 : 1]}`, T.log && T.log.que === k && String(T.log.turno) === String(s))).join(', ') : falta ? '–' : 'nada anotado'}</div></section>`;
      };
      return `<div class="sc tr">${barra}<div class="tres">${tres.map(tarjeta).join('')}</div>${detalleDia(T)}</div>`;
    },

    duplicados() {
      const mt = mismoTel(), un = unidosDe(S.unBusca), fa = S.faltan;
      if (S.dupVista === 'faltan' && !S.union && fa.length) abrirUnion((fa[S.faSel = Math.max(0, Math.min(S.faSel, fa.length - 1))] || {}).us);
      const vistas = `<div class="chips">${[['grupos', 'Misma cuenta', Array.isArray(S.grupos) ? S.grupos.length : ''], ['tel', 'Mismo teléfono', S.sabe ? mt.length : ''], ['mal', 'Mal escrito', Array.isArray(S.mal) ? S.mal.length : ''],
        ...(fa.length || S.dupVista === 'faltan' ? [['faltan', 'Falta unirlos', fa.length]] : []), ['unidos', 'Unidos', unidosDe('').length], ['mano', 'Unir a mano', '']].map(([k, n, c]) => `<button data-a="dupvista:${k}" aria-pressed="${S.dupVista === k}">${n}${c === '' ? '' : `<b>${num(c)}</b>`}</button>`).join('')}</div>`;
      const marco = (filas, pieLista, ficha, arriba) => `<div class="cols"><div class="lis"><div class="lh">${vistas}${arriba || ''}</div><div class="rows">${filas}</div><div class="lf">${pieLista}</div></div>${S.union ? vistaUnir() : ficha}</div>`;
      const nada = (t) => `<div class="fic">${vacio(t)}${pie('')}</div>`, off = S.ocupado ? 'disabled' : '';
      const decide = (mas) => pie(`<button class="bt v" data-a="uabrir" ${off}>Es la misma persona</button><button class="bt" data-a="distintas" ${off}>Son personas distintas</button>${mas || ''}`);
      const QUEPASA = '<div class="caja">Si es la misma persona, elegís con qué usuario se queda y ves todo lo que cambia antes de hacerlo. Si son personas distintas, como una familia, no se vuelve a preguntar.</div>';
      if (S.dupVista === 'mano') {
        const sabe = (u) => armada().por.has(u.trim().toLowerCase()), q = (sabe(S.mano.a) ? S.mano.b : S.mano.a).trim().toLowerCase(), l = q.length < 2 || (sabe(S.mano.a) && sabe(S.mano.b)) ? [] : armada().c.TODOS.filter((x) => x.clave !== S.mano.a.trim().toLowerCase() && (x.clave.includes(q) || (x.viejos || []).some((v) => v.includes(q)))).sort((a, b) => b.clave.startsWith(q) - a.clave.startsWith(q) || b.ultima - a.ultima).slice(0, 40);
        return marco(l.map((x) => `<button class="row" data-a="manoelige:${esc(x.clave)}"><b>${esc(x.usuario)}</b><em>${x.mes > 0 ? plata(x.mes) + ' por mes' : ''}</em><span>${corto(x)}</span></button>`).join(''), l.length ? 'Tocá uno para elegirlo.' : 'Empezá a escribir y elegí de la lista.',
          `<div class="fic">${vacio('Escribí dos usuarios que sean de la misma persona.<br>Antes de unirlos se ve cuál queda y qué cambia.')}${pie(`<button class="bt v" data-a="manoseguir" ${off}>Seguir</button>`)}</div>`,
          `<input class="inp" id="manoa" data-q="manoa" maxlength="60" aria-label="Un usuario" placeholder="Un usuario" value="${esc(S.mano.a)}"><input class="inp" id="manob" data-q="manob" maxlength="60" aria-label="El otro usuario" placeholder="El otro usuario" value="${esc(S.mano.b)}">`);
      }
      if (S.dupVista === 'faltan') return marco(fa.map((x, i) => `<button class="row" data-a="falta:${i}" aria-current="${i === S.faSel}"><b>${esc(x.us.join(', '))}</b><em></em><span>${esc(x.quien || 'Alguien')} dijo que son la misma persona, ${fecha(x.en)}</span></button>`).join(''), 'Ya se dijo que son la misma persona, acá o en el cartel de NODO. Falta elegir con qué usuario se queda.', nada('No falta unir a nadie.'));
      if (S.dupVista === 'unidos') {
        const x = un[S.unSel = Math.max(0, Math.min(S.unSel, un.length - 1))], b = x && S.C.ficha(x.queda, ahora()), p = x && S.C.propias(x.viejo);
        return marco(un.slice(0, 300).map((z, i) => `<button class="row" data-a="unido:${i}" aria-current="${z === x}"><b>${esc(z.viejo)}</b><em>${z.en ? fecha(z.en) : ''}</em><span>ahora es ${esc(z.queda)}</span></button>`).join(''), 'Los usuarios viejos de cada persona. Sus cargas se suman en el que queda.',
          !x ? nada(S.unBusca ? 'No hay ninguno con eso.' : 'Todavía no se unió a nadie.') : `<div class="fic"><div class="in"><div class="fh"><div><h3>${esc(x.viejo)} es un usuario viejo de ${esc(x.queda)}</h3><p>${x.nexo ? `Los unió ${esc(x.quien)} el ${momento(x.en)}.` : `Lo marcó ${esc(x.quien || 'NODO')}${x.en ? ' el ' + momento(x.en) : ''}, al validar un teléfono en NODO.`}</p></div><span class="tag ${x.cerrado ? 'r' : 'g'}">${x.cerrado ? 'No entra al Portal' : 'Puede entrar al Portal'}</span></div>
<div class="dos"><div class="caja"><h4>El que queda</h4><div class="big">${esc(x.queda)}</div><p>${b && b.cargas ? `Entre todos sus usuarios: ${num(b.cargas)} cargas, ${plata(b.plata)}.` : 'Todavía no cargó.'} ${jugLnk(x.queda)}</p></div><div class="caja"><h4>Usuario viejo</h4><div class="big">${esc(x.viejo)}</div><p>${p.cargas ? `Con este cargó ${num(p.cargas)} ${p.cargas === 1 ? 'vez' : 'veces'}, ${plata(p.plata)}. La última, el ${fecha(p.ultima)}.` : 'Con este nunca cargó.'}</p></div></div>
<div class="caja"><h4>Cómo está hoy</h4><ul class="hech"><li>Las cargas de ${esc(x.viejo)} se suman en ${esc(x.queda)} en todas las pantallas de NEXO.</li><li>A ${esc(x.viejo)} no se le escribe ni se le mandan notificaciones.</li><li>${x.cerrado ? `${esc(x.viejo)} no entra al Portal: le sale “Necesitamos revisar tu cuenta. Escribinos por soporte”.` : `${esc(x.viejo)} puede entrar al Portal. Si pide algo, el cartel de NODO avisa que es la misma persona que ${esc(x.queda)}.`}</li></ul></div></div>
${pie(x.nexo ? `<button class="bt" data-a="separar:${esc(x.viejo)}" ${off}>Separarlos: son personas distintas</button>` : `<span class="dice">Para separarlos, validá a ${esc(x.viejo)} con su teléfono en NODO.</span><button class="bt" data-a="nodo:${esc(x.viejo)}">Ver en NODO</button>`)}</div>`,
          `<input class="inp" id="unBusca" data-q="unBusca" aria-label="Buscar un usuario unido" placeholder="Buscar un usuario" value="${esc(S.unBusca)}">`);
      }
      if (S.dupVista === 'mal') {
        if (!Array.isArray(S.mal)) return marco('', '', espera(S.mal));
        const m = S.mal[S.malSel = Math.max(0, Math.min(S.malSel, S.mal.length - 1))];
        if (!m) return marco('', '', nada('No queda ninguno para mirar.'));
        const d = N.diaCal(ahora()) - N.diaCal(m.en), bueno = S.C.ficha(m.duplicado_de, ahora());
        return marco(S.mal.map((x, i) => `<button class="row" data-a="mal:${i}" aria-current="${x === m}"><b>${esc(x.usuario)}</b><em>${x.clase === 'TIPEO' || x.clase === 'INCOMPLETO' ? 'casi seguro' : 'mirar bien'}</em><span>puede ser ${esc(x.duplicado_de)}</span></button>`).join(''), 'Pidieron con este usuario, nunca cargaron, y su teléfono es de otro que sí.',
          `<div class="fic"><div class="in"><div class="fh"><div><h3>¿${esc(m.usuario)} es ${esc(m.duplicado_de)}?</h3><p>Los dos tienen el teléfono ${esc(tel(m.telefono))}.</p></div></div>
<div class="dos"><div class="caja"><h4>Escribió</h4><div class="big">${esc(m.usuario)}</div><p>Pidió ${d < 1 ? 'hoy' : d === 1 ? 'ayer' : `hace ${num(d)} días`} (${momento(m.en)})${Number(m.monto) ? ', ' + plata(m.monto) : ''} y nunca cargó.</p></div><div class="caja"><h4>El que sí carga</h4><div class="big">${esc(m.duplicado_de)}</div><p>${bueno ? `${num(bueno.cargas)} cargas, ${plata(bueno.plata)} en total. ` : ''}${jugLnk(m.duplicado_de)}</p></div></div>
${QUEPASA}</div>${decide()}</div>`);
      }
      if (S.dupVista === 'tel') {
        const g = mt[S.tl = Math.max(0, Math.min(S.tl, mt.length - 1))];
        if (!g) return marco('', '', nada(S.sabe ? 'No hay dos que carguen con el mismo teléfono.' : 'Buscando…'));
        return marco(mt.map((x, i) => `<button class="row" data-a="tl:${i}" aria-current="${x === g}"><b>${esc(x.us.map((u) => u.usuario).join(', '))}</b><em>${corta(x.plata)}</em><span>${x.us.length} usuarios con el ${esc(tel(x.tel))}</span></button>`).join(''), 'Usuarios que cargan y tienen guardado el mismo teléfono. La plata es lo que cargan por mes.',
          `<div class="fic"><div class="in"><div class="fh"><div><h3>${g.us.length} usuarios con el mismo teléfono</h3><p>${esc(tel(g.tel))} ${cop(g.tel)}</p></div><span class="tag a">Posible duplicado</span></div><div class="caja">${tabla(['Usuario', 'Cargas', 'Cargó', 'Retiró', 'Media por carga', 'Última carga', 'Carga más a la'], g.us.map((u) => [jugLnk(u.usuario), num(u.cargas), plata(u.total), plata(u.retirado), plata(u.total / u.cargas), momento(u.ultima), N.TURNOS[u.turno].toLowerCase()]))}</div>
${QUEPASA}</div>${decide(mt.length > 1 ? `<button class="bt l" data-a="tl:${(S.tl + 1) % mt.length}">Después</button>` : '')}</div>`);
      }
      if (!Array.isArray(S.grupos)) return marco('', '', espera(S.grupos));
      const g = S.grupos[S.dup = Math.max(0, Math.min(S.dup, S.grupos.length - 1))];
      if (!g) return marco('', '', nada('No quedan grupos para mirar.'));
      const nom = (x) => `${x.us.length} usuarios, ${x.cs.length === 1 ? '1 cuenta' : x.cs.length + ' cuentas'}`, al = Math.max(g.us.length, g.cs.length, 1) * 50, yu = (i) => al / g.us.length * (i + 0.5), yc = (i) => al / g.cs.length * (i + 0.5);
      const cerca = (a) => g.retiros.some((b) => b.i !== a.i && Math.abs(b.dias - a.dias) < 1), mes = g.retiros.filter((r) => r.dias <= 30);
      return marco(S.grupos.map((x, i) => `<button class="row" data-a="dup:${i}" aria-current="${x === g}"><b>${esc(x.us.map((u) => u.usuario).join(', '))}</b><em>${plata(x.plata)}</em><span>${nom(x)}</span></button>`).join(''), 'La plata es lo que cobró el grupo en 30 días.',
        `<div class="fic"><div class="in"><div class="fh"><div><h3>${nom(g)}</h3><p>Sólo lo ven los operadores.</p></div><span class="tag a">Posible duplicado</span></div>
<div class="dos"><div class="caja"><h4>Quién cobra dónde</h4><div class="red" style="height:${al}px"><svg viewBox="0 0 100 ${al}" preserveAspectRatio="none" aria-hidden="true">${g.lineas.map(([a, b]) => `<path d="M38 ${yu(a)}C50 ${yu(a)} 50 ${yc(b)} 62 ${yc(b)}" fill="none" stroke="#fb923c" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join('')}</svg>${g.us.map((u, i) => `<div style="top:${yu(i) - 22}px"><b>${esc(u.usuario)}</b><small>${esc(u.titular || 'sin titular')}</small></div>`).join('')}${g.cs.map((c, i) => `<div class="c" style="top:${yc(i) - 22}px"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(c)}">${esc(c)}</b><small>cuenta de cobro</small></div>`).join('')}</div></div>
<div class="caja"><h4>Por qué aparecen juntos</h4><ul class="hech">${g.porque.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p>${g.us.map((u) => jugLnk(u.usuario)).join(' ')}</p></div></div>
<div class="caja"><h4>Retiros de 30 días. En rojo, dos usuarios con menos de 24 h entre uno y otro</h4>${g.us.map((u, i) => `<div class="lane"><span title="${esc(u.usuario)}">${esc(u.usuario)}</span><div>${mes.filter((r) => r.i === i).map((r) => `<i class="${cerca(r) ? 'x' : ''}" style="left:${99 - r.dias / 30 * 98}%"></i>`).join('')}</div></div>`).join('')}<div class="ejes"><span style="margin-left:120px">${fecha(ahora() - 30 * DIA)}</span><span>hoy</span></div></div>
${QUEPASA}<div class="caja"><h4>Los retiros del grupo, uno por uno</h4>${tabla(['Cuándo', 'Usuario', 'Monto', 'Cuenta', 'Billetera'], g.retiros.map((x) => [momento(x.en), esc(g.us[x.i].usuario), plata(x.monto), esc(g.cs[x.k] || ''), esc(x.billetera)]))}</div></div>${decide(`<button class="bt l" data-a="dup:${(S.dup + 1) % S.grupos.length}">Después</button>`)}</div>`);
    },

    confirmar() {
      if (!Array.isArray(S.conf)) return espera(S.conf);
      const c = S.conf[S.con = Math.max(0, Math.min(S.con, S.conf.length - 1))];
      if (!c) return `<div class="fic">${vacio('No queda nada para confirmar.')}${pie('')}</div>`;
      const vio = c.t === 'cta' ? (c.estado === 'EN_DUDA' ? `${c.por1} vio ${c.nombre1}${c.nombre2 ? ` y ${c.por2} vio ${c.nombre2}` : ''}` : c.por1 ? `La miró ${c.por1} el ${fecha(c.en1)}` : `Nadie la miró${c.pago ? `. Le pagó ${c.pago}` : ''}`) : '';
      const pas = { SIN: 'sin mirar', '1 DE 2': 'falta 1', EN_DUDA: 'en duda' };
      // Con qué nombre está la billetera en Chunior, a nombre de quién y en qué celular se abre.
      const igualA = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(), b = c.t === 'cta' && c.billetera ? S.bil.find((x) => igualA(x.nombre, c.billetera) || igualA(x.chunior, c.billetera)) : null, op = S.bilOp && S.bilOp.de === c.billetera ? S.bilOp : null;
      const donde = c.t !== 'cta' || !c.billetera ? '' : `<div class="caja"><div class="fila"><div style="flex:1"><h4>Dónde buscarlo</h4><b>${esc(c.billetera)}${b && b.titular ? `, a nombre de ${esc(b.titular)}` : ''}</b>${b && b.alias ? ` <span class="igual">alias ${esc(b.alias)}</span>` : ''}</div>${op && op.opciones ? '' : `<button class="bt ch v" data-a="bilabrir:" ${S.ocupado ? 'disabled' : ''}>Abrir su celular</button>`}</div>
${op && op.opciones ? `<p>¿En qué celular está? Se pregunta una sola vez.</p><div class="chips" style="margin-top:6px">${op.opciones.map((x) => `<button data-a="bilabrir:en|${esc(x.serial)}">${esc(x.nombre)}${x.conectado ? '' : '<b>desconectado</b>'}</button>`).join('')}</div>` : ''}${op && op.msj ? `<p>${esc(op.msj)} <button class="lnk" data-a="bilabrir:cambiar">Está en otro celular</button></p>` : ''}</div>`;
      return `<div class="cols"><div class="lis"><div class="lh"><span class="tit" style="margin:0">Lo empezó otro operador y falta tu mirada</span></div><div class="rows">${S.conf.map((x, i) => `<button class="row" data-a="con:${i}" aria-current="${x === c}"><b>${x.t === 'cta' ? esc(x.usuario) : 'Borrar un nombre'}</b><em>${x.t === 'cta' ? pas[x.estado] || '' : 'de ' + esc(x.usuario)}</em><span>${x.t === 'cta' ? `${plata(x.monto)}, ${fecha(x.en)}` : 'Lo pidió ' + esc(x.pidio)}</span></button>`).join('')}</div><div class="lf">Lo que hiciste vos no aparece acá: le toca a otro.</div></div>
<div class="fic"><div class="in">${c.t === 'cta' ? `<div class="fh"><div><h3>¿A nombre de quién salió este envío?</h3><p>Buscalo en la Actividad de la billetera.</p></div><span class="tag ${c.estado === 'EN_DUDA' ? 'a' : ''}">${pas[c.estado] || ''}</span></div>
<div class="caja tresc"><div><h4>Billetera</h4><div class="big">${esc(c.billetera || 'sin dato')}</div></div><div><h4>Día y hora</h4><div class="big">${momento(c.en)}</div></div><div><h4>Monto</h4><div class="big">${plata(c.monto)} ${cop(Math.round(c.monto))}</div></div></div><div class="caja"><h4>NODO tiene anotado</h4><div class="big">${esc(c.titular)}</div><p>Cuenta ${esc(c.cuenta)}, la usa ${jugLnk(c.usuario)}. ${esc(vio)}.</p></div>
${donde}<div class="caja">No pongas la cuenta en Transferir para ver el nombre: la billetera se bloquea.</div>${S.otro ? '<div class="caja"><label class="tit" for="otro">Escribilo como aparece en la billetera</label><input class="inp" id="otro" maxlength="100" style="margin-top:6px"></div>' : ''}`
        : `<div class="fh"><div><h3>${esc(c.pidio)} pidió borrar un nombre</h3><p>De ${jugLnk(c.usuario)}.${c.motivo ? ' Motivo: ' + esc(c.motivo) + '.' : ''}</p></div><span class="tag a">Falta otro operador</span></div><div class="caja"><h4>Puede figurar como</h4><div class="big" style="color:#fde68a">${esc(c.nombre)}</div></div>
<div class="caja"><h4>Lo agregó ${esc(c.alta_por)} el ${fecha(c.alta)}</h4>${c.monto ? `<b>Con la carga de ${plata(c.monto)}${c.movimiento ? ' del ' + momento(c.movimiento) : ''}${c.billetera ? ', en ' + esc(c.billetera) : ''}</b>` : ''}<p>${c.veces > 1 ? `Se anotó ${c.veces} veces.` : 'Se anotó una sola vez.'}</p></div>`}</div>
${pie(c.t === 'cta' ? (S.otro ? '<button class="bt v" data-a="cuenta:OTRO">Guardar el nombre</button><button class="bt l" data-a="otro">Volver</button>' : '<button class="bt p" data-a="cuenta:IGUAL">Figura igual</button><button class="bt" data-a="otro">Figura distinto</button><button class="bt l" data-a="cuenta:NO_ENCUENTRO">No lo encuentro</button>') : '<button class="bt v" data-a="nombre:NOMBRE_CONFIRMAR">Borrar el nombre</button><button class="bt" data-a="nombre:NOMBRE_DEJAR">Dejarlo</button>')}</div></div>`;
    },

    telefonos() {
      const t = S.tandas; if (!t || t.error) return espera(t);
      const a = t.tandas.find((x) => x.id === t.tanda), rev = t.filas.filter((f) => f.wsp).length;
      const dias = (u) => { const n = u ? N.diaCal(ahora()) - N.diaCal(seg(u)) : 0; return !u ? 'nunca cargó' : n < 1 ? 'hoy' : n === 1 ? 'ayer' : `hace ${num(n)} días`; };
      return `<div class="cols"><div class="lis" style="grid-template-rows:minmax(0,1fr)"><div class="form"><span class="tit">Tanda nueva: cuántos números</span><div class="chips">${[50, 100, 200, 500].map((n) => `<button data-a="cant:${n}" aria-pressed="${S.cant === n}">${n}</button>`).join('')}</div><span class="tit">Cuáles</span><div class="chips">${['Cargaron en 30 días', 'Dejaron de cargar', 'Nunca cargaron'].map((n, i) => `<button data-a="cuales:${i}" aria-pressed="${S.cuales === i}">${n}</button>`).join('')}</div><label class="tit" for="cel">En qué celular los guardás</label><input class="inp" id="cel" data-q="cel" maxlength="60" placeholder="Soporte 1" value="${esc(S.cel)}"><button class="bt v" data-a="armar" ${S.ocupado ? 'disabled' : ''}>Armar la tanda de ${S.cant}</button>
${t.borrar.map((b, i) => `<div class="caja"><h4>Para borrar de ${esc(b.celular)}</h4>${b.cantidad} números sin WhatsApp.<p class="fila"><button class="lnk" data-a="borrarver:${i}">Planilla</button><button class="lnk" data-a="borrados:${i}">Ya los borré</button></p></div>`).join('')}
${t.tandas.length ? `<div class="caja"><h4>Tandas</h4>${t.tandas.map((x) => `<button class="row" data-a="tanda:${x.id}" aria-current="${x.id === t.tanda}"><b>Tanda ${x.numero}</b><em>${x.revisados} de ${x.cantidad}</em><span>${esc(x.celular)}, ${esc(x.operador)}</span></button>`).join('')}</div>` : ''}</div></div>
${a ? `<div class="sc"><div class="sch"><h3>Tanda ${a.numero}</h3><span class="su" role="status">${esc(S.tanAviso || `${t.filas.length} números, ${a.celular}. Revisados ${rev}`)}</span><span class="fl"></span><button class="bt ch" data-a="contactos">Pasar al celular</button><button class="bt ch" data-a="planilla">Planilla para Excel</button></div>
<div class="sct"><table><thead><tr><th>Usuario</th><th>Teléfono</th><th>Última carga</th><th>Lo que viste en WhatsApp</th></tr></thead><tbody>${t.filas.map((f, i) => `<tr class="${f.wsp === 'NO' ? 'no' : ''}"><td>${jugLnk(f.usuario)}</td><td>${esc(tel(f.telefono))} ${cop(f.telefono)}</td><td>${dias(f.ultima)}</td><td><button class="tg" data-a="wsp:${i}SI" aria-pressed="${f.wsp === 'SI'}">Tiene</button><button class="tg n" data-a="wsp:${i}NO" aria-pressed="${f.wsp === 'NO'}">No tiene</button><button class="tg" data-a="wsp:${i}SUYO" aria-pressed="${!!f.suyo}">Es suyo</button></td></tr>`).join('')}</tbody></table></div></div>` : vacio(esc(S.tanAviso) || 'Armá la primera tanda para revisar qué números tienen WhatsApp.')}</div>`;
    },

    // ── una notificación a varios, con los textos que escribió la oficina ──
    notificar() {
      if (!S.C.primero()) return S.falla ? espera({ error: S.falla }) : vacio('Bajando las cargas de la oficina…');
      if (!Array.isArray(S.tex)) return espera(S.tex);
      const X = S.av, l = paraAvisar(), marc = S.tex.filter((t) => X.textos[t.id]), va = X.paso === 'mandando', P = X.paso === 'confirmar' ? X.prueba : null, E = X.edit, off = va ? 'disabled' : '', de = (armada().c[X.a] || []).filter(deTurno).length, hoy = conAvisos(X.a).filter((j) => deTurno(j) && yaHoy(j)).length, prend = l.length + hoy;
      const form = () => `<div class="tx ed"><div><label class="tit" for="avti">Título. Vacío dice “Hola” y su usuario</label><input class="inp" id="avti" data-q="avti" maxlength="60" value="${esc(E.titulo)}"><label class="tit" for="avtx" style="margin-top:8px;display:block">Texto. Donde va su usuario escribí {usuario}</label><textarea class="txt" id="avtx" data-q="avtx" maxlength="300">${esc(E.texto)}</textarea><div class="fila"><button class="bt v ch" data-a="avguardar" ${S.ocupado ? 'disabled' : ''}>Guardar el texto</button><button class="bt l ch" data-a="avedit:">Cancelar</button><span class="igual">${E.texto.length} letras. Las cortas se leen mejor: hasta 120.</span></div></div></div>`;
      const fila = (t) => (E && E.id === t.id ? form() : `<div class="tx"><button class="ck" role="checkbox" aria-checked="${!!X.textos[t.id]}" aria-label="Usar este texto" data-a="avt:${t.id}" ${off}>${X.textos[t.id] ? '✓' : ''}</button><div><b>${esc(t.titulo || 'Hola + su usuario')}</b><p>${esc(t.texto)}</p><small>${esc(t.por)}, ${fecha(t.en)}${t.ultima ? `. Se mandó por última vez el ${fecha(t.ultima)}` : ''}</small></div><div><button class="lnk" data-a="avedit:${t.id}" ${off}>Cambiar</button><button class="lnk" data-a="avsacar:${t.id}" ${off}>Sacar</button></div></div>`);
      const izq = `<div class="caja"><h4>1. A quiénes. El número es cuántos tienen prendidas las notificaciones</h4><div class="chips">${CAJAS.filter((x) => x && x[0] !== 'NO_MAS').map((x) => `<button data-a="ava:${x[0]}" aria-pressed="${X.a === x[0]}" title="${x[2]}" ${off}>${x[1]}<b>${num(conAvisos(x[0]).length)}</b></button>`).join('')}</div>
<div class="fila" style="margin-top:9px"><span class="igual">Sólo los que cargan más a la</span><div class="chips">${N.TURNOS.map((x, i) => `<button class="t${i}" data-a="avturno:${i}" aria-pressed="${X.turno === String(i)}" ${off}>${x}</button>`).join('')}</div></div>
<p>${de ? `Son ${num(de)} y ${num(prend)} ${prend === 1 ? 'tiene' : 'tienen'} prendidas las notificaciones. A los demás se les escribe por WhatsApp, desde Jugadores.${hoy ? ` A ${num(hoy)} ya ${hoy === 1 ? 'le' : 'les'} llegó una hoy: van una vez por día.` : ''}` : 'Acá no hay nadie ahora.'}</p></div>
<div class="caja"><div class="fila"><h4 style="margin:0;flex:1">2. Con qué textos. Si marcás varios, a cada uno le toca uno distinto del último que recibió</h4><button class="bt ch" data-a="avedit:nuevo" ${off}>Escribir uno nuevo</button></div>${E && !E.id ? form() : ''}${S.tex.map(fila).join('') || (E ? '' : '<p>Todavía no hay textos. Escribí el primero: queda guardado para toda la oficina.</p>')}</div>
<div class="caja"><h4>Lo que ya se mandó</h4>${!X.lista ? 'Buscando…' : X.lista.error ? esc(X.lista.error) : X.lista.length ? tabla(['Cuándo', 'Quién', 'A quiénes', 'Textos', 'Les llegó', ''], X.lista.map((a) => [momento(a.en), esc(a.operador), esc(a.a), num(a.textos.length), toca('avmira:' + a.id, num(a.llegaron), X.mira === a.id), a.terminado ? '' : Date.now() - Date.parse(a.en) < 6e5 ? 'saliendo' : 'se cortó'])) : 'Todavía nada.'}</div>`;
      const noti = (t, u) => `<div class="noti"><i>B300</i><div><b>${esc(con(t.titulo, u) || 'Hola ' + u)}</b><p>${esc(con(t.texto, u)) || '…'}</p></div></div>`, uno = (l[0] || { usuario: 'juan123' }).usuario;
      const der = va ? `<h3>Mandando</h3><div class="barra"><i style="width:${X.total ? (X.si + X.no) / X.total * 100 : 0}%"></i></div><p>Van ${num(X.si + X.no)} de ${num(X.total)}. Les llegó a ${num(X.si)}.</p><p class="nota">Podés seguir en otra pestaña de NEXO. No cierres esta ventana.</p>`
        : X.mira ? resultado(X.mira)
          : P ? `<h3>Le va a llegar a ${num(P.envios.length)}</h3>${Object.keys(P.fuera).length ? `<p>${esc(porque(P.fuera))}</p>` : ''}${tabla(['Jugador', 'Le toca'], P.envios.slice(0, 400).map(([u, t]) => { const x = P.textos.find((z) => z.id === t) || {}; return [jugLnk(nombreDe(u)), esc((x.titulo || x.texto || '').slice(0, 34))]; }))}`
            : `<h3>Así le llega</h3>${(E ? [E] : marc).slice(0, 4).map((t) => noti(t, uno)).join('') || '<p class="nota">Marcá o escribí un texto para verlo.</p>'}${l.length ? `<h3 style="margin-top:14px">Los ${num(l.length)} con notificaciones</h3>${tabla(['Jugador', ''], l.slice(0, 200).map((j) => [jugLnk(j.usuario), corto(j)]))}` : ''}`;
      const botones = va ? `<button class="bt" data-a="avparar" ${X.parar ? 'disabled' : ''}>${X.parar ? 'Parando…' : 'Parar'}</button><span class="dice">Van ${num(X.si + X.no)} de ${num(X.total)}</span>`
        : P ? `<button class="bt p" data-a="avsi">Sí, mandársela a ${num(P.envios.length)}</button><button class="bt l" data-a="avno">Volver</button>`
          : `<button class="bt p" data-a="avprobar" ${S.ocupado || !marc.length || !l.length ? 'disabled' : ''}>Mandar a ${num(l.length)}</button><span class="dice">${!marc.length ? 'Marcá con qué texto.' : 'Antes de salir se ve a quién le toca cada uno.'}</span>`;
      return `<div class="dosp"><div class="fic"><div class="in">${izq}</div>${pie(botones)}</div><div class="lado">${der}</div></div>`;
    },

    // ── mes contra mes, y cuántos de los nuevos se quedan ──
    meses() {
      if (!S.C.primero()) return S.falla ? espera({ error: S.falla }) : vacio('Bajando las cargas de la oficina…');
      const l = S.C.porMes(ahora()).slice().reverse(), V0 = S.C.vuelta(ahora()).slice().reverse(), M = S.M;
      const b = (x, que, v, titulo) => toca('mver:' + new URLSearchParams({ a: x.desde, z: x.hasta, t: titulo, ...(que ? { nuevos: x.desde + '-' + x.hasta } : {}) }), v, M && M.t === titulo);
      const cel = (x, k, fmt, abre) => `<td>${abre || fmt(x[k])}<br>${x.contra ? contra(x[k], x.contra[k], `${x.enCurso ? 'Los mismos días de' : 'En'} ${nomMes(N.mesMas(x.mes, -1))}: ${fmt(x.contra[k])}`, k === 'retirado') || '&nbsp;' : '&nbsp;'}</td>`;
      const fila = (x) => { const n = nomMes(x.mes), T1 = n[0].toUpperCase() + n.slice(1); return `<tr class="${x.enCurso ? 'hoy' : ''}"><td><button class="lnk" style="font-size:14px;margin-left:-4px" data-a="irmes:${x.mes}">${T1}</button><br><span class="igual">${x.enCurso ? 'hasta hoy' : x.entero ? '' : 'incompleto'}</span></td>${cel(x, 'jugadores', num, b(x, 0, num(x.jugadores), 'Cargaron en ' + n))}<td>${x.nuevos === null ? '<span class="igual">–</span>' : b(x, 1, num(x.nuevos), 'Nuevos de ' + n)}<br>&nbsp;</td>${cel(x, 'cargas', num)}${cel(x, 'plata', corta)}${cel(x, 'media', plata)}${cel(x, 'porJugador', corta)}${cel(x, 'retirado', corta)}${cel(x, 'neto', corta)}<td><button class="lnk" data-a="mesplanilla:${x.mes}">Planilla</button></td></tr>`; };
      const coh = V0.filter((x) => x.sigue.length), tono = (p) => `background:rgba(59,130,246,${Math.min(0.75, 0.08 + p * 1.2).toFixed(2)})`;
      const izq = `<div class="pag"><div class="caja"><h4>Mes a mes. ▲▼ contra el mes anterior; el mes en curso, contra los mismos días del anterior</h4><table class="mm"><thead><tr><th>Mes</th><th>Jugadores</th><th>Nuevos</th><th>Cargas</th><th>Cargado</th><th>Media por carga</th><th>Por jugador</th><th>Retirado</th><th>Quedó</th><th></th></tr></thead><tbody>${l.map(fila).join('')}</tbody></table></div>
${coh.length ? `<div class="caja"><h4>De los nuevos de cada mes, cuántos siguieron cargando</h4><table class="mm coh"><thead><tr><th>Empezaron en</th><th style="text-align:center">Nuevos</th>${[1, 2, 3, 4, 5, 6].map((k) => `<th style="text-align:center">${k === 1 ? 'Al mes' : `A los ${k}`}</th>`).join('')}</tr></thead><tbody>${coh.map((x) => { const a = N.inicio(N.primerDia(x.mes)), z = N.inicio(N.primerDia(N.mesMas(x.mes, 1))); return `<tr><td>${nomMes(x.mes)}</td><td>${num(x.nuevos)}</td>${[0, 1, 2, 3, 4, 5].map((k) => { const y = x.sigue[k]; if (!y) return '<td></td>'; const p = y.n / x.nuevos, t = `Nuevos de ${nomMes(x.mes)} que cargaron en ${nomMes(y.mes)}`; return `<td><button class="nn ${M && M.t === t ? 'on' : ''}" style="${tono(p)}" title="${num(y.n)} de ${num(x.nuevos)} en ${nomMes(y.mes)}" data-a="${esc('mver:' + new URLSearchParams({ a: N.inicio(N.primerDia(y.mes)), z: N.inicio(N.primerDia(N.mesMas(y.mes, 1))), nuevos: a + '-' + z, t }))}">${Math.round(p * 100)} %${y.enCurso ? '*' : ''}</button></td>`; }).join('')}</tr>`; }).join('')}</tbody></table><p class="igual">* El mes todavía no terminó.</p></div>` : ''}
<div class="caja"><h4>El archivo de cargas de esta PC</h4>${num(S.C.meses().length)} meses, desde el ${fecha(S.C.primero())}. Un archivo por mes: cada carga se baja una sola vez. Al día a las ${S.arch.al ? hora(Math.floor(S.arch.al / 1000)) : '–'}. ${S.arch.agente && S.arch.agente[0] ? `Hasta el ${S.arch.agente[1].split('-').reverse().slice(0, 2).map(Number).join('/')} sale de lo que se importó del agente: ahí no figura quién atendió.` : ''}<p class="fila"><button class="bt ch" data-a="aldia" ${S.sinc ? 'disabled' : ''}>Actualizar</button>${S.rehacer ? '<button class="bt ch" data-a="rehacer:si">Sí, bajar todo de nuevo</button><button class="bt l ch" data-a="rehacer:">No</button>' : '<button class="bt l ch" data-a="rehacer:preguntar">Bajar todo de nuevo</button>'}</p></div></div>`;
      let der = vacio('Tocá un número de jugadores o un porcentaje para ver quiénes son.');
      if (M) {
        const q = S.C.quienes(Number(M.a), Number(M.z), M.nuevos ? M.nuevos.split('-').map(Number) : null);
        der = `<h3>${esc(M.t)}</h3><p class="igual" style="margin:0 0 8px">${num(q.length)} jugadores, ${corta(q.reduce((a, x) => a + x.plata, 0))}</p>${tabla(['Jugador', 'Cargas', 'Cargó', 'Retiró'], q.slice(0, M.n || 100).map((x) => [jugLnk(x.usuario), num(x.cargas), plata(x.plata), x.retirado ? plata(x.retirado) : '']))}${q.length > (M.n || 100) ? `<button class="mas" data-a="mas:m">Ver ${num(Math.min(200, q.length - (M.n || 100)))} más</button>` : ''}`;
      }
      return `<div class="dosp">${izq}<div class="lado">${der}</div></div>`;
    },

    // ── quién hizo qué, y a cuántos hizo volver ──
    equipo() {
      const e = S.equipo, E = S.E, z = ahora() + 60, a = N.inicio(hoyOp() - E.dias + 1), H = hechos(a, z), ops = [...new Set(H.map((x) => x.op))].sort();
      const vol = S.C.volvieron(H.filter((x) => x.que === 'MENSAJE')), de = (op) => vol.filter((x) => !op || x.op === op), n = (k, op) => H.filter((x) => GRUPOS_QUE[k].includes(x.que) && (!op || x.op === op)).length;
      const fila = (op) => {
        const v = de(op), q = new Set(v.map((x) => x.usuario)).size, w = new Set(v.filter((x) => x.volvio).map((x) => x.usuario)).size, on = (que) => E.ver && E.ver.que === que && !E.ver.d && (E.ver.op || '') === (op || '');
        const b = (que, x, f = num) => (x ? toca('eq:' + new URLSearchParams({ op: op || '', que }), f(x), on(que)) : f(0));
        return `<tr><td><b>${op ? esc(op) : 'Entre todos'}</b></td><td>${b('MENSAJE', n('MENSAJE', op))}</td><td>${b('VOLVIO', w)}${q ? ` <span class="igual">${Math.round(w / q * 100)} %</span>` : ''}</td><td>${b('VOLVIO', v.reduce((s, x) => s + x.plata, 0), plata)}</td><td>${b('CUENTAS', n('CUENTAS', op))}</td><td>${b('TELEFONO', n('TELEFONO', op))}</td><td>${b('SALTO', n('SALTO', op))}</td></tr>`;
      };
      const saltos = {}; H.forEach((x) => { if (x.que === 'SALTO') saltos[x.d || 'Sin motivo'] = (saltos[x.d || 'Sin motivo'] || 0) + 1; });
      const vio = (d) => (!d.por2 ? `${d.por1 || ''} vio ${d.nombre1 || ''}` : String(d.nombre1).toLowerCase() === String(d.nombre2).toLowerCase() ? `${d.por1} y ${d.por2} vieron ${d.nombre2}` : `${d.por1} vio ${d.nombre1} y ${d.por2} vio ${d.nombre2}`);
      const que = { DUDA: (m) => (m.dato.estado === 'OTRO_NOMBRE' ? ['Cobra en una cuenta a nombre de otro: ' + m.cuenta, `${m.usuario}. NODO tiene anotado ${m.dato.titular || 'nada'}; ${vio(m.dato)}`]
          : ['Cuenta en duda: ' + m.cuenta, `${m.usuario}. NODO tiene anotado ${m.dato.titular || 'nada'}; ${vio(m.dato)}. Falta que la mire otro operador`]),
        SIN_MOTIVO: (m) => ['Pagó igual sin motivo', `${m.dato.por || ''}, ${momento(m.en)}, ${plata(m.dato.monto)} a ${m.usuario}${m.dato.otro ? `. En esa cuenta también cobra ${m.dato.otro}` : ''}`], REPORTE: (m) => ['Reporte de ' + (m.dato.por || ''), `${m.usuario}: ${m.dato.texto || ''}`],
        NOMBRE_BORRADO: (m) => ['Nombre borrado: ' + m.dato.nombre, `De ${m.usuario}. Lo pidió ${m.dato.por1 || ''} y lo confirmó ${m.dato.por2 || ''}`] };
      const izq = `<div class="pag"><div class="caja"><div class="fila" style="margin-bottom:6px"><h4 style="margin:0;flex:1">Qué hizo cada uno en NEXO</h4><div class="chips">${[7, 30].map((d) => `<button data-a="eqdias:${d}" aria-pressed="${E.dias === d}">${d} días</button>`).join('')}</div></div>${ops.length ? `<table class="mm"><thead><tr><th>Operador</th><th>Mensajes</th><th>Volvieron</th><th>Cargaron</th><th>Cuentas</th><th>Teléfonos</th><th>Salteados</th></tr></thead><tbody>${ops.map(fila).join('')}${ops.length > 1 ? fila('') : ''}</tbody></table><p class="igual">Volvieron: los que cargaron dentro de los 14 días de un mensaje. Cargaron: lo que cargaron en esos 14 días.</p>` : 'Todavía nadie trabajó en NEXO en estos días.'}</div>
${Object.keys(saltos).length ? `<div class="caja"><h4>Por qué se saltearon</h4>${tabla(['Motivo', ''], Object.entries(saltos).sort((x, y) => y[1] - x[1]).map(([k, v]) => [esc(k), toca('eq:' + new URLSearchParams({ op: '', que: 'SALTO', d: k }), num(v), E.ver && E.ver.d === k)]))}</div>` : ''}
<div class="caja"><h4>Para que lo mire el encargado</h4>${!e ? 'Buscando…' : e.error ? esc(e.error) : e.mirar.map((m) => { const x = (que[m.tipo] || (() => [m.tipo, '']))(m); return `<div class="mira"><span><b>${esc(x[0])}</b><small>${esc(x[1])}</small></span>${m.tipo === 'NOMBRE_BORRADO' ? `<button class="bt ch" data-a="recuperar:${m.id}">Recuperar</button>` : ''}<button class="bt ch" data-a="revisado:${esc(m.clave || 'A:' + m.id)}">Ya lo vi</button><button class="bt ch" data-a="abrir:${esc(String(m.usuario || '').toLowerCase())}">Ver al jugador</button></div>`; }).join('') || 'Nada por ahora.'}</div></div>`;
      let der = vacio('Tocá un número para ver cada cosa: cuándo, quién y a qué jugador.');
      if (E.ver) {
        const x = E.ver, l = x.que === 'VOLVIO' ? de(x.op).filter((y) => y.volvio) : x.que === 'MENSAJE' ? de(x.op).slice().reverse() : H.filter((y) => GRUPOS_QUE[x.que].includes(y.que) && (!x.op || y.op === x.op) && (!x.d || (y.d || 'Sin motivo') === x.d));
        der = `<h3>${{ MENSAJE: 'Mensajes', VOLVIO: 'Volvieron a cargar', CUENTAS: 'Cuentas miradas', TELEFONO: 'Teléfonos mirados', SALTO: 'Salteados' }[x.que]}${x.op ? ' de ' + esc(x.op) : ''}${x.d ? ': ' + esc(x.d) : ''}</h3><p class="igual" style="margin:0 0 8px">${num(l.length)} en ${E.dias} días</p><ul class="log">${l.slice(0, 400).map((y) => `<li class="solo"><time>${momento(y.t)}</time> <b>${esc(y.op)}</b> ${jugLnk(y.usuario)}<br>${esc((QUE[y.que] || (() => y.que))(y))}${y.volvio ? `. <span class="sube">Cargó el ${momento(y.volvio)}: ${plata(y.plata)}</span>` : ''}</li>`).join('')}</ul>`;
      }
      return `<div class="dosp">${izq}<div class="lado">${der}</div></div>`;
    }
  };

  function porDias(barra, T, hoy) {
    const mes = N.mesDeDia(T.dia), a = T.vista === 'semana' ? T.dia - 6 : N.primerDia(mes), z = T.vista === 'semana' ? T.dia : Math.min(hoy, N.primerDia(N.mesMas(mes, 1)) - 1);
    const l = S.C.porDia(a, z), tope = Math.max(1, ...l.map((x) => x.cargas)), con = l.filter((x) => x.cargas || x.retiros), prom = (k) => (con.length ? con.reduce((s, x) => s + x[k], 0) / con.length : 0);
    const abre = (d, f, v) => (v === '0' ? '0' : toca(`abredia:${d}?` + new URLSearchParams(f), v)), tot = (k) => l.reduce((s, x) => s + x[k], 0), suma = (s, k) => l.reduce((x, y) => x + y.turnos[s][k], 0);
    const fila = (x) => `<tr class="${x.dia === hoy ? 'hoy' : ''}"><td><button class="lnk" style="font-size:14px" data-a="abredia:${x.dia}?">${nomDia(x.dia)}</button></td>${[0, 1, 2].map((s) => `<td>${abre(x.dia, { turno: s, mov: 0 }, num(x.turnos[s].cargas))}</td>`).join('')}<td>${abre(x.dia, { mov: 0 }, num(x.cargas))}<span class="bar" style="width:${Math.round(x.cargas / tope * 90)}px"></span></td><td>${corta(x.plata)}</td><td>${x.cargas ? plata(x.plata / x.cargas) : '–'}</td><td>${num(x.jugadores)}</td><td>${abre(x.dia, { mov: 1 }, num(x.retiros))}</td><td>${corta(x.retirado)}</td><td>${corta(x.plata - x.retirado)}</td></tr>`;
    const punto = (s) => `<span class="t${s}b" style="display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px"></span>`;
    return `<div class="sc">${barra}<div class="pag"><div class="caja"><table class="mm"><thead><tr><th>Día</th>${N.TURNOS.map((x, s) => `<th>${punto(s)}${x}</th>`).join('')}<th style="padding-right:106px">Cargas</th><th>Cargado</th><th>Media por carga</th><th>Jugadores</th><th>Retiros</th><th>Retirado</th><th>Quedó</th></tr></thead><tbody>${l.slice().reverse().map(fila).join('')}</tbody>
<tfoot><tr><td><b>Total</b></td>${[0, 1, 2].map((s) => `<td><b>${num(suma(s, 'cargas'))}</b></td>`).join('')}<td><b>${num(tot('cargas'))}</b><span class="bar" style="width:90px;visibility:hidden"></span></td><td><b>${corta(tot('plata'))}</b></td><td><b>${tot('cargas') ? plata(tot('plata') / tot('cargas')) : '–'}</b></td><td></td><td><b>${num(tot('retiros'))}</b></td><td><b>${corta(tot('retirado'))}</b></td><td><b>${corta(tot('plata') - tot('retirado'))}</b></td></tr>
<tr><td>Promedio por día</td>${[0, 1, 2].map((s) => `<td>${num(con.length ? suma(s, 'cargas') / con.length : 0)}</td>`).join('')}<td>${num(prom('cargas'))}<span class="bar" style="width:90px;visibility:hidden"></span></td><td>${corta(prom('plata'))}</td><td></td><td>${num(prom('jugadores'))}</td><td>${num(prom('retiros'))}</td><td>${corta(prom('retirado'))}</td><td>${corta(prom('plata') - prom('retirado'))}</td></tr></tfoot></table></div></div></div>`;
  }

  // Los renglones de un día. T.f dice cuáles: turno, movimiento, operador, nuevos, hora.
  const filasDia = (T, n) => S.C.filas(N.inicio(T.dia), N.inicio(T.dia + 1), Object.assign({}, T.f, { usuario: T.q, todo: !Object.keys(T.f).length })).slice(0, n || Infinity);
  function detalleDia(T) {
    const f = T.f, dia = nomDia(T.dia), en = f.turno !== undefined && f.turno !== '' ? ` ${DEL[f.turno]}` : '';
    const quitar = Object.keys(f).length || T.log || T.q ? '<button class="lnk" data-a="todoeldia">Ver todo el día</button>' : '', busca = `<input class="inp" id="tq" data-q="tq" style="width:170px;height:30px" aria-label="Buscar usuario en este día" placeholder="Buscar usuario" value="${esc(T.q)}">`;
    if (T.log) {
      const a = N.inicio(T.dia, T.log.turno), l = hechos(a, a + N.OCHO, T.log.que).filter((x) => !T.q || x.usuario.includes(T.q.toLowerCase()));
      return `<div class="qf"><b>Lo que se hizo en NEXO${` a la ${N.TURNOS[T.log.turno].toLowerCase()}`}: ${num(l.length)}</b>${quitar}<span class="fl"></span>${busca}</div><div class="sct"><table><thead><tr><th>Hora</th><th>Operador</th><th>Qué hizo</th><th>Jugador</th></tr></thead><tbody>${l.map((x) => `<tr><td>${hora(x.t)}</td><td>${esc(x.op)}</td><td>${esc((QUE[x.que] || (() => x.que))(x))}</td><td>${jugLnk(x.usuario)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    const l = filasDia(T), s = (k) => l.filter((x) => x.mov === k && !x.estado).reduce((x, y) => x + y.monto, 0), c = l.filter((x) => x.mov === 0 && !x.estado).length, r = l.filter((x) => x.mov === 1 && !x.estado).length;
    const titulo = f.nuevos ? `Primera carga de los nuevos${en}` : f.mov === '0' ? `Cargas${en}` : f.mov === '1' ? `Retiros${en}` : `Movimientos${en}`;
    return `<div class="qf"><b>${titulo}${f.hora ? `, a las ${f.hora} h` : ''}${f.operador ? ` de ${esc(f.operador)}` : ''}</b><span>${dia}: ${c ? `${num(c)} ${c === 1 ? 'carga' : 'cargas'}, ${plata(s(0))}` : ''}${c && r ? ' · ' : ''}${r ? `${num(r)} ${r === 1 ? 'retiro' : 'retiros'}, ${plata(s(1))}` : ''}${!c && !r ? 'nada' : ''}</span>${quitar}<span class="fl"></span>${busca}<button class="bt ch" data-a="planilladia" ${l.length ? '' : 'disabled'}>Planilla</button></div>
<div class="sct">${l.length ? `<table><thead><tr><th>Hora</th><th>Usuario</th><th>Movimiento</th><th class="num">Monto</th><th>Billetera</th><th>Operador</th></tr></thead><tbody>${l.slice(0, T.n).map((x) => `<tr class="${x.estado ? 'no' : ''}"><td>${hora(x.t)}</td><td>${jugLnk(x.usuario)}</td><td>${movim(x.mov, x.estado)}</td><td class="num">${plata(x.monto)}</td><td>${esc(x.billetera)}</td><td>${esc(x.operador)}</td></tr>`).join('')}</tbody></table>${l.length > T.n ? `<button class="mas" data-a="mas:t">Ver ${num(Math.min(500, l.length - T.n))} más de ${num(l.length)}</button>` : ''}` : vacio('No hay movimientos.')}</div>`;
  }

  function fichaDe(j) {
    const ajenos = (l) => (l || []).filter((u) => S.C.queda(u) !== j.clave), propios = Array.isArray(S.tex) ? S.tex : [];
    const f = S.C.ficha(j.usuario, ahora()), r = S.fichas[j.clave] || null, s = j.s, n = s.mensajes + 1, env = cuenta().n, puede = ['RITMO', 'FRIO', 'LARGO', 'ANTES', 'NUNCA', 'VUELVEN'].includes(s.caja) && !j.ahora, ot = S.tomados.get(j.clave), otro = ot && ot !== S.q.operador;
    const k = (a, nombre, v, abajo) => `<button data-a="movf:${a}">${nombre}<b>${v}</b><small title="${esc(abajo)}">${esc(abajo) || '&nbsp;'}</small></button>`;
    const kpis = f && f.cargas ? `<div class="kpis">${k('0', 'Carga por mes', plata(j.mes), j.dias > 30 ? 'cuando jugaba' : 'últimos 30 días')}${k('0', 'Media por carga', plata(f.media), `la mitad, hasta ${plata(f.mediana)}`)}${k('0', 'Cargas', num(f.cargas), 'desde el ' + fecha(j.primera))}${k('0', 'Cargó en total', corta(f.plata), `la más alta, ${plata(f.mejor)}`)}${k('1', 'Retiró', corta(f.retirado), `${num(f.retiros)} ${f.retiros === 1 ? 'retiro' : 'retiros'}`)}${k('', 'Quedó', corta(f.neto), 'cargó menos retiró')}</div>` : '';
    const tot = f ? f.turnos[0] + f.turnos[1] + f.turnos[2] : 0, H = f ? Math.max(1, ...f.horas) : 1, orden = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5];
    const cuando = tot ? `<div class="caja"><h4>A qué hora carga</h4><div class="h24" role="img" aria-label="Cargas por hora">${orden.map((h, i) => `<i class="t${Math.floor(i / 8)}b" style="height:${f.horas[h] / H * 100}%" title="${h} h: ${f.horas[h]}"></i>`).join('')}</div><div class="ley">${f.turnos.map((x, i) => `<span><i class="t${i}b"></i>${N.TURNOS[i]} <b>${Math.round(x / tot * 100)} %</b> (${num(x)})</span>`).join('')}</div></div>` : '';
    const cuentas = !r ? '<div class="caja">Buscando sus cuentas y sus notas…</div>' : r.error ? `<div class="avi">${esc(r.error)} <button class="lnk" data-a="releerficha">Probar de nuevo</button></div>` : `<div class="caja"><h4>Dónde cobra</h4>${r.cuentas.length ? r.cuentas.map((c) => `<div class="cta"><b>${esc(c.cuenta)}</b><small>${esc(c.titular || 'sin titular')} · ${num(c.veces)} ${c.veces === 1 ? 'retiro' : 'retiros'}, ${plata(c.monto)} · ${ESTADO[c.estado] || 'sin validar'}${c.de ? ' · con ' + esc(c.de) : ''}</small>${ajenos(c.otros).length ? `<small class="ojo">También cobra acá: ${ajenos(c.otros).map(jugLnk).join(' ')}</small>` : ''}</div>`).join('') : 'Todavía no cobró.'}
${r.titulares.length ? `<h4 style="margin-top:10px">Carga a nombre de</h4>${r.titulares.map((x) => `<div>${esc(x.titular)} <span class="igual">${num(x.veces)} ${x.veces === 1 ? 'vez' : 'veces'}, la última el ${fecha(x.ultima)}</span></div>`).join('')}` : ''}${r.nombres.length ? `<h4 style="margin-top:10px">Puede figurar como</h4>${r.nombres.map((x) => `<span class="fig">${esc(x.nombre)}${x.borrar_por ? '<small>falta que otro confirme borrarlo</small>' : `<button class="lnk" data-a="nomborrar:${x.id}">Borrar</button>`}</span>`).join('')}` : ''}</div>`;
    const notas = r && !r.error ? `<div class="caja"><h4>Mensajes y notas de todos los turnos</h4><ul class="log">${r.notas.concat((r.avisos || []).map((x) => ({ ...x, accion: 'AVISADO' }))).sort((a, b) => (a.en < b.en ? 1 : -1)).map((x) => `<li><time>${momento(x.en)}</time><span><b>${esc(x.operador || 'NODO')}</b> ${x.de ? `<span class="otro">(con ${esc(x.de)})</span> ` : ''}${esc(x.accion === 'AVISADO' ? 'le mandó una notificación: ' + (x.texto || '') : x.accion === 'RECUPERACION' ? 'lo contactó' + (x.texto ? ': ' + x.texto : '') : x.accion === 'MENSAJE' ? `le mandó el ${x.n || ''}.º mensaje` : (QUE[x.accion] || (() => ''))({ d: x.texto || '', n: x.n }).replace(/^./, (y) => y.toLowerCase()))}${x.accion === 'NOTA' ? ` <button class="lnk" data-a="reporte:${x.id}">No es cierto</button>` : ''}</span></li>`).join('') || '<li class="solo">Nadie le escribió todavía.</li>'}</ul><div class="fila" style="margin-top:8px"><input class="inp" id="nota" maxlength="400" aria-label="Agregar una nota" placeholder="Agregar una nota"><button class="bt ch" data-a="nota">Guardar</button></div></div>` : '';
    const mensaje = puede ? `<div class="caja"><h4>${n < 4 ? `Mensaje ${n} de 4. Si no carga, vuelve a aparecer el ${fecha(ahora() + [3, 7, 15][n - 1] * DIA)} para otro turno. Si carga, sale solo.` : 'Es el último mensaje. Si no carga, no aparece más.'}</h4><textarea class="txt" id="texto" data-q="texto" aria-label="Mensaje" maxlength="600">${esc(texto(j))}</textarea>${propios.length ? `<div class="fila tx1"><span class="igual">De la oficina:</span>${propios.slice(0, 8).map((x) => `<button class="tg" data-a="usartexto:${x.id}" title="${esc(x.texto)}">${esc(x.titulo || x.texto.slice(0, 28))}</button>`).join('')}</div>` : ''}<div class="fila"><button class="lnk" data-a="otrotexto">Otro texto</button><button class="lnk" data-a="guardartexto" title="Queda para toda la oficina, acá y en Notificar">Guardar este texto</button><span class="${env >= FRENO.aviso ? 'baja' : 'igual'}">Hoy desde esta PC: ${env} mensajes${env >= FRENO.aviso ? '. Aflojá para que WhatsApp no corte la línea' : ''}</span></div></div>` : '';
    const ms = f ? f.movimientos.filter((x) => S.movF === '' || (x.mov === Number(S.movF) && !x.estado)) : [];
    const movs = f && f.movimientos.length ? `<div class="caja" id="movs"><div class="fila" style="margin-bottom:4px"><h4 style="margin:0;flex:1">Sus movimientos, uno por uno</h4><div class="chips">${[['', 'Todo'], ['0', 'Cargas'], ['1', 'Retiros']].map(([a, b]) => `<button data-a="movf:${a}" aria-pressed="${S.movF === a}">${b}</button>`).join('')}</div></div>${tabla(['Cuándo', 'Movimiento', 'Monto', 'Billetera', 'Operador'], ms.slice(0, S.movN).map((x) => [momento(x.t), movim(x.mov, x.estado) + (x.de ? ` <span class="otro">con ${esc(x.usuario)}</span>` : ''), plata(x.monto), esc(x.billetera), esc(x.operador)]))}${ms.length > S.movN ? `<button class="mas" data-a="mas:v">Ver ${num(Math.min(200, ms.length - S.movN))} más de ${num(ms.length)}</button>` : ''}</div>` : '';
    const wsp = s.push ? `<button class="bt" data-a="notificar" ${S.ocupado ? 'disabled' : ''}>Mandarle notificación</button>` : '';
    const acciones = S.modo === 'saltar' ? ['Ahora no', 'Ya está hablando con nosotros', 'Es duplicado'].map((x) => `<button class="bt" data-a="salto:${x}">${x}</button>`).join('') + '<button class="bt l" data-a="modo:">Volver</button>'
      : S.modo === 'tope' ? `<button class="bt" data-a="escribir:igual">Ya van ${env} hoy desde esta PC. Escribirle igual</button><button class="bt l" data-a="modo:">Mejor mañana</button>`
        : puede ? `<button class="bt p" data-a="escribir" ${S.ocupado ? 'disabled' : ''}>Escribirle por WhatsApp</button>${wsp}<button class="bt" data-a="nomas:SIN_WSP">No tiene WhatsApp</button><button class="bt" data-a="nomas:NO_QUIERE">No quiere mensajes</button><button class="bt l" data-a="modo:saltar">Saltar</button>`
          : s.caja === 'NO_MAS' && s.fuera ? `<span class="dice">${s.fuera === 'NO_QUIERE' ? 'No quiere que le escriban.' : 'Alguien lo descartó: mirá las notas.'}</span><button class="bt" data-a="habilitar" ${S.ocupado ? 'disabled' : ''}>Volver a escribirle</button>`
            : s.caja === 'NO_MAS' ? '<span class="dice">Ya recibió los 4 mensajes. Si carga, empieza de nuevo.</span>'
              : s.caja === 'SIN_TEL' ? `<span class="dice">${s.fuera === 'SIN_WSP' ? 'Ese número no tiene WhatsApp. Si cambia el teléfono, vuelve a la lista.' : 'No tiene teléfono guardado.'}</span>${wsp}${s.fuera === 'SIN_WSP' ? '<button class="bt" data-a="habilitar">Sí tiene WhatsApp</button>' : ''}`
                : s.caja === 'ESPERANDO' ? `<span class="dice">${esc(s.operador || 'Otro operador')} ya le escribió. Si no carga, vuelve a la lista el ${fecha(s.vuelve)}.</span>` : `<span class="dice">${j.ahora ? 'Buscá al usuario nuevo.' : 'Está cargando: no hace falta escribirle.'}</span>`;
    return `<div class="fic"><div class="in"><div class="fh"><div><h3>${esc(j.usuario)} ${cop(j.usuario)}</h3><p>${s.tel ? esc(tel(s.tel)) + ' ' + cop(s.tel) : 'Sin teléfono guardado'}${s.celular ? ' · del celular ' + esc(s.celular) : ''}${r && r.vinculo && r.vinculo.estado === 'PENDIENTE' ? ' · usuario sin validar' : ''} · <button class="lnk" data-a="nodo:${esc(j.usuario)}">Ver en NODO</button> · <button class="lnk" data-a="unircon:${esc(j.clave)}">Unir con otro usuario</button></p></div>${otro ? `<span class="tag a">Lo tiene ${esc(ot)}</span>` : ''}${(j.viejos || []).length ? `<button class="tag g" style="border:0" data-a="verunidos:${esc(j.clave)}" title="Sus cargas están sumadas acá">Usuario viejo: ${esc(j.viejos.slice(0, 2).join(', '))}${j.viejos.length > 2 ? ` y ${j.viejos.length - 2} más` : ''}</button>` : ''}${r && ajenos(r.grupo).length ? `<button class="tag a" style="border:0" data-a="unircon:${esc(j.clave)}|${esc(ajenos(r.grupo)[0])}">Posible duplicado de ${esc(ajenos(r.grupo)[0])}</button>` : ''}<span class="est ${s.caja}" style="font-size:13px;padding:3px 10px">${CORTO[s.caja]}</span></div>
<div class="caja why"><h4>${puede ? 'Por qué aparece' : 'Cómo está'}</h4><b>${porQue(j)}</b>${f && f.cargas ? tira(j, f) : ''}</div>${kpis}${mensaje}<div class="dos">${cuando}${cuentas}</div>${notas}${movs}</div>${pie(acciones)}</div>`;
  }
  const mismoTel = () => { const k = S.C.version + '|' + S.gv + '|' + S.decididos.length; if (!S.mt || S.mt.k !== k) S.mt = { k, l: S.sabe ? N.mismoTelefono(S.C.jugadores(ahora()), (j) => (S.gente.get(j.clave) || {}).tel, S.decididos) : [] }; return S.mt.l; };

  // ── unir usuarios de una persona ──
  const y = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1]);
  const datosDe = (u) => armada().por.get(u) || { usuario: u, clave: u, ultima: 0, total: 0, mes: 0, cargas: 0, viejos: [] };
  const unidosDe = (q) => { const b = q.trim().toLowerCase(); return S.unidos.filter((x) => (b ? x.viejo.includes(b) || x.queda.includes(b) : x.nexo || S.C.propias(x.viejo).cargas > 0)); };
  const grupoActual = () => (S.dupVista === 'tel' ? (mismoTel()[S.tl] || { us: [] }).us.map((x) => x.clave) : S.dupVista === 'mal' ? [S.mal[S.malSel]].filter(Boolean).flatMap((m) => [m.duplicado_de, m.usuario]) : S.dupVista === 'faltan' ? (S.faltan[S.faSel] || { us: [] }).us : (((S.grupos || [])[S.dup] || { us: [] }).us || []).map((x) => x.usuario));
  // Cada uno por el que hoy es: si ya es viejo de otro, vale el otro. Se propone el que usa ahora y cerrar los que ya no usa.
  function abrirUnion(us) {
    const l = [...new Set((us || []).map((u) => S.C.queda(u)))].map(datosDe); if (l.length < 2) { S.union = null; return; }
    S.union = { us: l.map((x) => x.clave), queda: N.cualQueda(l).clave, cerrar: {}, fuera: {} }; for (const x of l) S.union.cerrar[x.clave] = N.yaNoLoUsa(x, ahora());
  }
  function vistaUnir() {
    const U = S.union, l = U.us.map(datosDe), van = l.filter((x) => !U.fuera[x.clave]), q = van.find((x) => x.clave === U.queda) || van[0], vj = van.filter((x) => x !== q), t = ahora(), falta = S.dupVista === 'faltan';
    const nn = (z) => esc(y(z.map((x) => x.usuario))), cerr = vj.filter((x) => U.cerrar[x.clave]), abre = vj.filter((x) => !U.cerrar[x.clave]), s = (z, a, b) => (z.length === 1 ? a : b), suma = (k) => van.reduce((a, x) => a + (x[k] || 0), 0), telDe = (x) => (S.gente.get(x.clave) || {}).tel || '';
    const hace = (x) => { const d = N.diaCal(t) - N.diaCal(x.ultima); return d < 1 ? 'hoy' : d === 1 ? 'ayer' : `hace ${num(d)} días`; }, activo = abre.filter((x) => x.ultima && !N.yaNoLoUsa(x, t)), conCargas = vj.filter((x) => x.cargas), conTel = vj.find(telDe);
    const fila = (x) => { const fu = !!U.fuera[x.clave], es = x === q, k = esc(x.clave); return [`${jugLnk(x.usuario)}${(x.viejos || []).length ? `<br><span class="igual">con ${esc(y(x.viejos))}</span>` : ''}`, x.ultima ? `${fecha(x.ultima)}<br><span class="igual">${hace(x)}</span>` : 'nunca cargó', num(x.cargas), plata(x.total), plata(x.mes),
      fu ? '<span class="otro">no se toca</span>' : es ? '<b class="sube">Queda este</b>' : `<button class="tg" data-a="uqueda:${k}">Que quede este</button>`,
      fu || es ? '' : `<button class="tg n" data-a="ucerrar:${k}" aria-pressed="${!!U.cerrar[x.clave]}">No entra más</button><button class="tg" data-a="udejar:${k}" aria-pressed="${!U.cerrar[x.clave]}">Sigue entrando</button>`,
      ...(l.length > 2 ? [`<button class="lnk" data-a="ufuera:${k}">${fu ? 'Sí es de la persona' : 'No es de la persona'}</button>`] : [])]; };
    return `<div class="fic"><div class="in"><div class="fh"><div><h3>¿Con qué usuario se queda?</h3><p>Los otros pasan a ser sus usuarios viejos.</p></div><span class="tag">Es la misma persona</span></div>
<div class="caja">${tabla(['Usuario', 'Última carga', 'Cargas', 'Cargó', 'Por mes', 'Cuál queda', 'Al Portal', ...(l.length > 2 ? [''] : [])], l.map(fila))}</div>
${vj.length ? `<div class="caja"><h4>Qué pasa al unirlos</h4><ul class="hech"><li>${conCargas.length ? `Queda ${nn([q])}. En NEXO se le suman las cargas de ${nn(conCargas)}: entre todos, ${num(suma('cargas'))} cargas y ${plata(suma('total'))}.` : `Queda ${nn([q])}, con sus ${num(q.cargas)} cargas. ${nn(vj)} nunca ${s(vj, 'cargó', 'cargaron')}.`}</li>
<li>A ${nn(vj)} no se ${s(vj, 'le', 'les')} escribe más: ${s(vj, 'sale', 'salen')} de Jugadores, de Recuperación y de las notificaciones. Lo que ya se ${s(vj, 'le', 'les')} escribió cuenta para ${nn([q])}.</li>
<li>Las 24 horas entre un retiro y otro se cuentan entre ${van.length === 2 ? 'los dos' : 'los ' + van.length}. Si ${nn(vj)} ${s(vj, 'pide', 'piden')} algo, el cartel de NODO avisa que es la misma persona.</li>
${cerr.length ? `<li>${nn(cerr)} no ${s(cerr, 'entra', 'entran')} más al Portal: ${s(cerr, 'le', 'les')} sale “Necesitamos revisar tu cuenta. Escribinos por soporte”. No dice cuál es el otro usuario.</li>` : ''}
${abre.length ? `<li>${nn(abre)} ${s(abre, 'puede', 'pueden')} seguir entrando al Portal.${activo.length ? ` ${activo.length === 1 ? `${nn(activo)} cargó ${hace(activo[0])}: si lo cerrás, te va a escribir por el chat.` : `Los usa seguido: si los cerrás, te va a escribir por el chat.`}` : ''}</li>` : ''}
<li class="d">Las fichas no se mueven: si ${nn(vj)} ${s(vj, 'tiene', 'tienen')} fichas en Agentes, siguen ahí.</li><li class="d">A la persona no le llega ningún mensaje. Se puede separar cuando quieras, en Unidos.</li>
${!telDe(q) && conTel ? `<li>${nn([q])} no tiene teléfono guardado y ${nn([conTel])} sí: ${esc(tel(telDe(conTel)))}. Cargáselo en NODO.</li>` : ''}</ul></div>` : ''}</div>
${pie(`<button class="bt v" data-a="unir" ${S.ocupado || !vj.length ? 'disabled' : ''}>Unirlos: queda ${nn([q])}</button>${falta ? `<button class="bt" data-a="distintas" ${S.ocupado ? 'disabled' : ''}>Son personas distintas</button>${S.faltan.length > 1 ? `<button class="bt l" data-a="falta:${(S.faSel + 1) % S.faltan.length}">Después</button>` : ''}` : '<button class="bt l" data-a="uvolver">Volver</button>'}`)}</div>`;
  }

  // ── notificar a varios ──
  const con = (t, u) => String(t || '').replace(/\{usuario\}/gi, u), nombreDe = (u) => (armada().por.get(u) || { usuario: u }).usuario;
  const porque = (f) => `Quedan afuera ${y(Object.entries(f).map(([k, n]) => `${num(n)} ${AFUERA[k] || ''}`))}.`;
  const conAvisos = (k) => (armada().c[k] || []).filter((j) => j.s.push && !['NO_QUIERE', 'DESCARTADO'].includes(j.s.fuera)), deTurno = (j) => S.av.turno === '' || j.turno === Number(S.av.turno), yaHoy = (j) => ahora() - (S.av.recien.get(j.clave) || 0) < 72000, paraAvisar = () => conAvisos(S.av.a).filter((j) => deTurno(j) && !yaHoy(j));
  const aQuien = () => CAJAS.find((x) => x && x[0] === S.av.a)[1] + (S.av.turno === '' ? '' : ', ' + N.TURNOS[S.av.turno].toLowerCase());
  const avLimpia = () => { if (S.av.paso !== 'mandando') { S.av.paso = ''; S.av.prueba = null; S.av.mira = 0; } };
  // Cuántos cargaron dentro de las 48 horas de recibirla, y con cuál de los textos.
  function resultado(id) {
    const a = Array.isArray(S.av.lista) && S.av.lista.find((x) => x.id === id); if (!a || S.av.de !== id) return '<h3>Buscando…</h3>';
    const env = S.C.volvieron(S.av.envios.filter((x) => x.si === 1), 2).reverse(), pasaron = Date.now() - Date.parse(a.en) > 1728e5, de = (q) => { const v = q.filter((x) => x.volvio); return [num(q.length), `${num(v.length)}${q.length ? ` <span class="igual">${Math.round(v.length / q.length * 100)} %</span>` : ''}`, plata(v.reduce((s, x) => s + x.plata, 0))]; };
    return `<h3>${esc(a.a || 'A varios')}</h3><p class="nota" style="margin:0 0 8px">${momento(a.en)}, ${esc(a.operador)}. ${a.no ? `A ${num(a.no)} no les llegó: la apagaron.` : ''}</p>${tabla(['Texto', 'Llegó', 'Cargaron', 'Plata'], a.textos.map((t) => [esc((t.titulo || t.texto).slice(0, 40)), ...de(env.filter((x) => x.tx === t.id))]).concat(a.textos.length > 1 ? [['<b>Entre todos</b>', ...de(env)]] : []))}
<p class="nota">Cargaron: los que cargaron dentro de las 48 horas de recibirla.${pasaron ? '' : ' Todavía no pasaron.'}</p><ul class="log">${env.slice(0, 400).map((x) => `<li class="solo"><time>${hora(x.t)}</time> ${jugLnk(nombreDe(x.usuario))} ${x.volvio ? `<span class="sube">Cargó ${plata(x.plata)}</span>` : ''}</li>`).join('')}</ul>`;
  }
  // Sale de a 20 y se va anotando a quién le llegó: si se corta o se para, los que faltaban quedan libres para otro día.
  async function mandarVarios() {
    const X = S.av, P = X.prueba; if (X.paso !== 'confirmar' || !P) return;
    Object.assign(X, { paso: 'mandando', parar: false, si: 0, no: 0, total: P.envios.length }); pintar();
    const r = await pedir('nexo_avisar_v1', { p_textos: P.t, p_usuarios: P.envios.map((x) => x[0]), p_a: aQuien(), p_prueba: false });
    if (!r.ok) { X.paso = ''; X.prueba = null; hizo(motivo(r) + (r.fuera ? ' ' + porque(r.fuera) : '')); return pintar(); }
    X.total = r.envios.length; const tx = new Map(r.textos.map((t) => [t.id, t])); let si = [], no = [], secas = 0, corte = '';
    const anotar = async (fin) => { const a = si, b = no; si = []; no = []; const z = await pedir('nexo_avisar_fin_v1', { p_aviso: r.aviso, p_si: a, p_no: b, p_termino: fin }); if (!z.ok) { si = a.concat(si); no = b.concat(no); } return z.ok; };
    for (let i = 0; i < r.envios.length && !X.parar; i += 20) {
      const l = r.envios.slice(i, i + 20); let s = null;
      try { s = await window.nexo.notificarVarios(l.map(([u, t]) => ({ usuario: nombreDe(u), titulo: tx.get(t).titulo, texto: tx.get(t).texto }))); } catch (_) {}
      if (!s || !s.ok) { corte = 'NODO no pudo seguir mandando.'; break; }
      l.forEach(([u], k) => (s.llego[k] ? si : no).push(u)); const n = s.llego.filter(Boolean).length; X.si += n; X.no += l.length - n;
      // Tres tandas seguidas sin que le llegue a nadie: no es que la apagaron, es que el servicio no anda.
      secas = n ? 0 : secas + 1; if (secas >= 3) { corte = 'El servicio de notificaciones no contesta.'; break; }
      if (si.length + no.length >= 60) await anotar(false);
      if (S.tab === 'notificar') pintar();
    }
    let anotado = await anotar(true); for (let k = 0; k < 2 && !anotado; k++) { await new Promise((z) => setTimeout(z, 1500)); anotado = await anotar(true); }
    Object.assign(X, { paso: '', prueba: null, mira: r.aviso }); await leerAvisos(r.aviso); leerTextos(); leerHecho().then(cabeza);
    hizo(`${corte ? corte + ' ' : X.parar ? 'Se paró. ' : ''}Les llegó a ${num(X.si)}${X.no ? ` y a ${num(X.no)} no` : ''}.`); pintar();
  }

  function cabeza() {
    const n = { duplicados: (Array.isArray(S.grupos) ? S.grupos.length : 0) + mismoTel().length + S.faltan.length, confirmar: Array.isArray(S.conf) ? S.confTotal : 0 }, p = S.q.pedidos, s = turnoAhora(), hay = S.C.primero() > 0;
    const x = hay ? S.C.turno(hoyOp(), s, ahora()) : null, h = hechos(N.inicio(hoyOp(), s), ahora() + 60).length;
    $('#cabeza').innerHTML = `<div class="marca"><img src="../icons/nexo.png" alt="" width="32" height="32"><div><b>Nexo</b><small>${esc(S.q.pc)}</small></div></div><div role="tablist" style="display:flex;gap:2px">${TABS.map((t) => `<button class="tab" role="tab" data-a="tab:${t[0]}" aria-selected="${S.tab === t[0]}">${t[1]}${n[t[0]] ? `<b>${num(n[t[0]])}</b>` : ''}</button>`).join('')}</div>${x ? `<button class="yaq" data-a="ahora" title="${x.normal ? `Lo normal a esta hora: ${num(x.normal.cargas)} cargas` : ''}"><span><b>${N.TURNOS[s]}: ${num(x.cargas)} cargas</b> ${contra(x.cargas, x.normal && x.normal.cargas, x.normal ? 'Lo normal a esta hora: ' + num(x.normal.cargas) : '')}</span><span>${h ? `En NEXO se hicieron ${num(h)}` : 'En NEXO, nada todavía'}</span></button>` : '<span style="margin-left:auto"></span>'}<button class="irn ${p ? 'on' : ''}" data-a="nodo">${p ? `NODO: ${p === 1 ? '1 pedido' : p + ' pedidos'}` : 'Ir a NODO'}</button>`;
  }
  function aviso() {
    const x = $('#aviso'), p = S.C.primero(); let t = '', mal = false;
    if (S.falla && p) { t = `${esc(S.falla)} Se ve lo último que se guardó en esta PC. <button class="lnk" data-a="aldia">Probar de nuevo</button>`; mal = true; }
    else if (S.arch.abierto) { t = 'El archivo del mes está abierto en otro programa. Cerralo así NODO puede guardar las cargas nuevas.'; mal = true; }
    else if (p && !S.arch.listo) t = `<i></i>Preparando el archivo de cargas de esta PC, por única vez. Ya está desde el ${fecha(p)}: las medias y las listas se completan solas, podés usarlo igual.`;
    else if (p && S.leyendo) t = '<i></i>Abriendo los meses guardados en esta PC…';
    x.hidden = !t; x.className = 'aviso' + (mal ? ' mal' : ''); if (x.dataset.t !== t) { x.innerHTML = t; x.dataset.t = t; }
  }
  let ultimaVista = '';
  function pintar() {
    // Se vuelve a dibujar entero: se conservan lo que se estaba escribiendo, el foco y el lugar en las listas.
    const foco = document.activeElement && document.activeElement.id; let sel = null; if (foco) try { sel = [document.activeElement.selectionStart, document.activeElement.selectionEnd]; } catch (_) {}
    const campos = {}; document.querySelectorAll('#cuerpo input[id]:not([data-q]):not([type=date])').forEach((x) => { campos[x.id] = x.value; });
    const vista = S.tab + S.dupVista + S.T.vista + S.caja, misma = vista === ultimaVista, item = [S.tab, S.jug, S.dup, S.tl, S.con, S.malSel, S.faSel, S.unSel, !!S.union, S.T.dia].join('|');
    const LUGARES = ['.rows', '.sct', '.form', '.in', '.pag', '.lado'], lugares = misma ? LUGARES.map((q) => [q, ($(q) || {}).scrollTop || 0]) : [];
    const mismoItem = item === pintar.item; pintar.item = item; ultimaVista = vista;
    aviso(); cabeza();
    $('#cuerpo').innerHTML = V[S.tab]();
    for (const [q, y] of lugares) if ($(q) && (!['.in', '.sct'].includes(q) || mismoItem)) $(q).scrollTop = y;
    if (misma && mismoItem) for (const id in campos) { const x = document.getElementById(id); if (x) x.value = campos[id]; }
    const x = foco && document.getElementById(foco); if (x) { x.focus({ preventScroll: true }); try { if (sel && sel[0] !== null) x.setSelectionRange(sel[0], sel[1]); } catch (_) {} }
  }

  // ── hacer ──
  async function solo(f) { if (S.ocupado) return; S.ocupado = true; pintar(); try { await f(); } finally { S.ocupado = false; pintar(); } }
  const hacer = (accion, usuario, dato) => pedir('nexo_hacer_v1', { p_accion: accion, p_usuario: usuario || null, p_dato: dato || {} });
  const actual = () => { const l = lista(); return elegido(l) || armada().por.get(S.jug) || null; };
  // Se anota acá lo que ya se anotó en el servidor: el jugador cambia solo de casillero y se pasa al siguiente.
  function seguir(j, cambio) {
    const l = lista(), i = l.indexOf(j); Object.assign(S.gente.get(j.clave) || S.gente.set(j.clave, {}).get(j.clave), cambio); S.gv++;
    delete S.textos[j.clave]; delete S.tit[j.clave]; delete S.fichas[j.clave]; S.modo = '';
    const sig = l.slice(i + 1).concat(l.slice(0, Math.max(0, i))).find((x) => x !== j); S.jug = sig ? sig.clave : ''; S.movF = ''; S.movN = 40; leerFicha();
  }
  async function noSePudo(r, j) {
    hizo(motivo(r)); if (!j) return;
    if (r.motivo === 'YA_CARGO') { S.arch.al = 0; await ponerAlDia(true); } else if (['YA_NO_ESTA', 'YA_LE_ESCRIBIERON'].includes(r.motivo)) { await leerGente([j.clave]); delete S.fichas[j.clave]; leerFicha(); }
  }
  // Primero se anota (el servidor revisa si ya cargó o si otro le escribió) y recién ahí sale el mensaje. Si no sale, se borra lo anotado.
  const mandar = (canal) => solo(async () => {
    const j = actual(); if (!j) return; const t = texto(j).trim(); if (!t) return hizo('Escribí el mensaje primero.');
    const r = await hacer('MENSAJE', j.clave, { texto: t, canal, vista: j.ultima || null }); if (!r.ok) return noSePudo(r, j);
    let s = null; try { s = canal === 'PUSH' ? await window.nexo.notificar(j.usuario, t, S.tit[j.clave] || '') : await window.nexo.whatsapp(j.s.tel, t); } catch (_) {}
    if (!s || !s.ok) { const d = await pedir('nexo_deshacer_v1', { p_id: r.id }); return hizo(d.ok ? (canal === 'PUSH' ? MOTIVOS.AVISO : motivo(s || { motivo: 'NAVEGADOR' })) : 'No se pudo abrir y quedó anotado. Deshacelo.', d.ok ? null : { id: r.id, u: j.clave }); }
    if (canal !== 'PUSH') cuenta(1);
    seguir(j, { n: r.n, ult: ahora(), vuelve: seg(r.vuelve), op: S.q.operador }); hizo(`Anotado: ${r.n}.º mensaje a ${j.usuario}.`, { id: r.id, u: j.clave, wsp: canal !== 'PUSH' }); leerHecho().then(cabeza);
  });
  async function deshacer() {
    const u = S.undo; S.undo = null; if (!u) return false;
    const r = u.tex ? await pedir('nexo_texto_guardar_v1', Object.assign({ p_id: u.tex }, u.como)) : await pedir(u.sep ? 'nexo_separar_v1' : 'nexo_deshacer_v1', { p_id: u.id }); if (!r.ok) { hizo(motivo(r)); return false; }
    if (u.tex) S.tex = r.textos; if (u.sep) { await leerUnidos(); await leerGente(u.sep); }
    if (u.wsp) cuenta(-1);
    hizo('Deshecho.'); const x = S.hecho.get('a' + u.id); if (x) x.des = true; if (u.u) await leerGente([u.u]); return true;
  }
  const csv = (f) => '\ufeff' + f.map((x) => x.map((v) => { const s = String(v == null ? '' : v); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'; }).join(';')).join('\r\n');
  async function guardar(nombre, contenido, listo) { const r = await window.nexo.guardar(nombre, contenido); S.tanAviso = r && r.ok ? listo : r && r.cancelado ? '' : 'No se pudo guardar el archivo.'; pintar(); }
  const val = (id) => { const x = document.getElementById(id); return x ? x.value.trim() : ''; };
  const deTexto = (v) => Object.fromEntries(new URLSearchParams(v));
  const decidir = (v, usuarios, listo) => solo(async () => { const r = await hacer('GRUPO_' + v, null, { usuarios }); if (!r.ok) return hizo(motivo(r)); listo(); for (let i = 0; i < usuarios.length; i++) for (let k = i + 1; k < usuarios.length; k++) S.decididos.push([usuarios[i].toLowerCase(), usuarios[k].toLowerCase()]); hizo(v === 'MISMA' ? `Los ${usuarios.length} quedan como una sola persona.` : 'Quedan como personas distintas. No se vuelve a preguntar.', { id: r.id }); });

  const abrirTab = { jugadores: () => { ponerAlDia(); if (!S.nunca.length && S.C.primero()) leerAltas(); }, turnos: () => ponerAlDia(), duplicados: () => { leerGrupos(); leerUnidos().then(pintar); if (S.dupVista === 'mal' && !Array.isArray(S.mal)) leerAltas(); }, confirmar: () => { leerConfirmar(); leerBilleteras(); }, telefonos: () => leerTandas(S.tandas && S.tandas.tanda), notificar: () => { leerTextos(); leerAvisos(S.av.mira); ponerAlDia(); }, meses: () => ponerAlDia(), equipo: () => { leerEquipo(); leerHecho().then(pintar); } };
  const A = {
    tab(v) { if (!V[v]) return; S.tab = v; S.modo = ''; S.otro = false; S.union = null; S.bilOp = null; S.tanAviso = ''; S.rehacer = false; hizo(''); pintar(); abrirTab[v](); return 1; },
    nodo(v) { window.nexo.irANodo(v || ''); return 1; },
    ahora() { S.T = { dia: hoyOp(), vista: 'dia', f: { turno: String(turnoAhora()) }, log: null, q: '', n: 300 }; return A.tab('turnos'); },
    abrir(v) { v = S.C.queda(v); S.busca = ''; S.afuera = []; S.jug = v; S.movF = ''; S.movN = 40; S.modo = ''; S.turnoF = ''; const j = armada().por.get(v); if (j) { S.caja = j.s.caja; } else { S.busca = v; buscarAfuera(); } S.tab = 'jugadores'; hizo(''); leerFicha(); setTimeout(() => { const x = $('.row[aria-current=true]'); if (x) x.scrollIntoView({ block: 'center' }); }, 0); },
    releer() { S.falla = ''; S.conf = Array.isArray(S.conf) ? S.conf : null; if (!S.C.primero()) ponerAlDia(true); else abrirTab[S.tab](); },
    aldia() { ponerAlDia(true); return 1; },
    releerficha() { delete S.fichas[S.jug]; leerFicha(); },
    async copia(v, b) { try { await navigator.clipboard.writeText(v); b.textContent = 'copiado'; setTimeout(() => { if (b.isConnected) b.textContent = 'copiar'; }, 1500); } catch (_) { b.textContent = 'no se pudo'; } return 1; },
    caja(v) { S.caja = v; S.busca = ''; S.afuera = []; S.modo = ''; S.n = 150; S.movF = ''; const l = lista(); S.jug = l[0] ? l[0].clave : ''; leerFicha(); },
    turnof(v) { S.turnoF = S.turnoF === v ? '' : v; S.n = 150; const l = lista(); if (!elegido(l)) { S.jug = l[0] ? l[0].clave : ''; leerFicha(); } },
    jug(v) { S.jug = v; S.modo = ''; S.movF = ''; S.movN = 40; leerFicha(); },
    mas(v) { if (v === 'n') S.n += 200; else if (v === 't') S.T.n += 500; else if (v === 'v') S.movN += 200; else if (S.M) S.M.n = (S.M.n || 100) + 200; },
    modo(v) { S.modo = v; },
    movf(v, b) { S.movF = v; S.movN = 40; if (!b.closest('#movs')) setTimeout(() => { const x = $('#movs'); if (x) x.scrollIntoView({ block: 'start' }); }, 0); },
    usartexto(id) { const j = actual(), x = (S.tex || []).find((t) => String(t.id) === id); if (j && x) { S.textos[j.clave] = x.texto.replace(/\{usuario\}/gi, j.usuario); S.tit[j.clave] = x.titulo; } },
    guardartexto() { solo(async () => { const j = actual(); if (!j) return; const t = texto(j).trim().split(j.usuario).join('{usuario}'), r = await pedir('nexo_texto_guardar_v1', { p_titulo: '', p_texto: t }); if (!r.ok) return hizo(motivo(r)); S.tex = r.textos; hizo('Guardado para toda la oficina. También sirve en Notificar.', { tex: r.id, como: { p_sacar: true } }); }); },
    otrotexto() { const j = actual(); if (!j) return; delete S.tit[j.clave]; const a = S.textos[j.clave]; for (let i = 0; i < 5; i++) { delete S.textos[j.clave]; if (texto(j) !== a) break; } },
    escribir(v) {
      const c = cuenta(), falta = Math.ceil(FRENO.seguidos - (Date.now() - c.ult) / 1000);
      if (falta > 0) return hizo(`Esperá ${falta} segundos entre un mensaje y otro, así WhatsApp no corta la línea.`, S.undo);
      if (c.n >= FRENO.tope && v !== 'igual') { S.modo = 'tope'; return; }
      mandar('WHATSAPP');
    },
    notificar() { mandar('PUSH'); },
    nomas(v) { solo(async () => { const j = actual(); if (!j) return; const r = await hacer(v, j.clave); if (!r.ok) return noSePudo(r, j); seguir(j, { fuera: v, desde: ahora() }); hizo(v === 'SIN_WSP' ? `${j.usuario} pasa a "Sin teléfono" hasta que cambie el número.` : `A ${j.usuario} no se le escribe más.`, { id: r.id, u: j.clave }); leerHecho().then(cabeza); }); },
    habilitar() { solo(async () => { const j = actual(); if (!j) return; const r = await hacer('HABILITAR', j.clave); if (!r.ok) return hizo(motivo(r)); await leerGente([j.clave]); delete S.fichas[j.clave]; await leerFicha(); hizo(`A ${j.usuario} se le puede volver a escribir.`, { id: r.id, u: j.clave }); }); },
    salto(v) { solo(async () => { const j = actual(); if (!j) return; const r = await hacer('SALTO', j.clave, { motivo: v }); if (!r.ok) { S.modo = ''; return hizo(motivo(r)); } seguir(j, {}); hizo(`Saltaste a ${j.usuario}. Sigue en la lista.`); leerHecho().then(cabeza); }); },
    nota() { solo(async () => { const u = S.jug, r = await hacer('NOTA', u, { texto: val('nota') }); if (!r.ok) return hizo(motivo(r)); const n = document.getElementById('nota'); if (n) n.value = ''; hizo('Nota guardada.', { id: r.id, u }); await leerFicha(true); }); },
    reporte(id) { solo(async () => { const u = S.jug, n = (S.fichas[u].notas || []).find((x) => String(x.id) === id); if (!n) return; const r = await hacer('REPORTE', u, { texto: `La nota de ${n.operador} no es cierta: «${n.texto}»`, sobre: n.id }); if (!r.ok) return hizo(motivo(r)); hizo('Avisado al encargado.', { id: r.id, u }); await leerFicha(true); }); },
    nomborrar(id) { solo(async () => { const u = S.jug, r = await hacer('NOMBRE_BORRAR', u, { id: Number(id) }); if (!r.ok) return hizo(motivo(r)); hizo('Pedido. Lo tiene que confirmar otro operador.', { id: r.id, u }); await leerFicha(true); }); },
    deshacer() { solo(async () => { const u = S.undo && S.undo.u, t = S.tab; if (!(await deshacer())) return; if (t === 'jugadores') { if (u) { S.jug = u; delete S.fichas[u]; const j = armada().por.get(u); if (j && !lista().includes(j)) S.caja = j.s.caja; } await leerFicha(); } else { S.decididos = []; abrirTab[t](); } }); },
    notenia() { solo(async () => { const u = S.undo && S.undo.u; if (!u || !(await deshacer())) return; const r = await hacer('SIN_WSP', u); if (!r.ok) return hizo(motivo(r)); await leerGente([u]); hizo(`${u} pasa a "Sin teléfono" hasta que cambie el número.`, { id: r.id, u }); }); },
    vista(v) { S.T.vista = v; S.T.log = null; }, hoy() { S.T.dia = hoyOp(); S.T.n = 300; }, todoeldia() { S.T.f = {}; S.T.log = null; S.T.q = ''; S.T.n = 300; },
    pasar(v) { const T = S.T; if (/mes/.test(v)) { const m = N.mesMas(N.mesDeDia(T.dia), v[0] === '-' ? -1 : 1); T.dia = Math.min(hoyOp(), N.primerDia(N.mesMas(m, 1)) - 1); } else T.dia = Math.min(hoyOp(), T.dia + Number(v)); T.n = 300; },
    ver(v) { S.T.f = deTexto(v); S.T.log = null; S.T.n = 300; }, log(v) { S.T.log = deTexto(v); },
    abredia(v) { const [d, f] = v.split('?'); S.T = { dia: Number(d), vista: 'dia', f: deTexto(f || ''), log: null, q: '', n: 300 }; },
    irmes(v) { S.T = { dia: Math.min(hoyOp(), N.primerDia(N.mesMas(v, 1)) - 1), vista: 'mes', f: {}, log: null, q: '', n: 300 }; return A.tab('turnos'); },
    planilladia() { const T = S.T, l = filasDia(T).slice().reverse(); guardar(`${S.q.pc} ${N.fechaDe(T.dia).toISOString().slice(0, 10)}.csv`, csv([['Día', 'Hora', 'Usuario', 'Movimiento', 'Monto', 'Billetera', 'Operador', 'Estado'], ...l.map((x) => [fecha(x.t), hora(x.t), x.usuario, N.NOMBRE_MOV[x.mov], String(x.monto).replace('.', ','), x.billetera, x.operador, N.NOMBRE_EST[x.estado] || 'Hecha'])]), ''); return 1; },
    mver(v) { S.M = deTexto(v); }, mesplanilla(v) { window.nexo.cargas('planilla', v); return 1; },
    rehacer(v) { if (v === 'preguntar') { S.rehacer = true; return; } S.rehacer = false; if (v !== 'si') return; S.C = N.crear(); S.C.unir(S.unidos.map((x) => [x.viejo, x.queda])); S.sinc = true; S.falla = ''; S.arch.listo = false; window.nexo.cargas('rehacer').then(async (r) => { terminoSinc(r); for (const m of (r && r.meses) || []) await leerMes(m); await leerGente(); pintar(); }); },
    eqdias(v) { S.E = { dias: Number(v), ver: null }; }, eq(v) { S.E.ver = deTexto(v); },
    dupvista(v) { S.dupVista = v; S.union = null; hizo(''); if (v === 'mal' && !Array.isArray(S.mal)) { S.mal = null; leerAltas(); } },
    dup(v) { S.dup = Number(v); S.union = null; }, tl(v) { S.tl = Number(v); S.union = null; }, mal(v) { S.malSel = Number(v); S.union = null; }, falta(v) { S.faSel = Number(v); S.union = null; }, unido(v) { S.unSel = Number(v); },
    distintas() {
      if (S.dupVista !== 'mal') { const us = grupoActual(); if (us.length > 1) decidir('DISTINTAS', us, () => { if (S.dupVista === 'grupos') S.grupos.splice(S.dup, 1); else if (S.dupVista === 'faltan') S.faltan.splice(S.faSel, 1); }); return; }
      solo(async () => { const m = S.mal[S.malSel]; if (!m) return; const r = await pedir('panel_reconexion_marcar', { p_usuario: m.usuario, p_estado: 'DESCARTADO', p_canal: null, p_nota: 'NEXO: personas distintas' }); if (!r.ok) return hizo(motivo(r)); S.mal.splice(S.malSel, 1); hizo('Quedan como personas distintas.'); });
    },
    // Unir: primero se ve qué pasa y se elige cuál queda; recién con el segundo botón se hace.
    uabrir() { const us = grupoActual(); if (us.length > 1) abrirUnion(us); hizo(''); }, uvolver() { S.union = null; },
    uqueda(v) { S.union.queda = v; }, ucerrar(v) { S.union.cerrar[v] = true; }, udejar(v) { S.union.cerrar[v] = false; }, ufuera(v) { const U = S.union; U.fuera[v] = !U.fuera[v]; if (U.fuera[U.queda]) U.queda = (N.cualQueda(U.us.filter((u) => !U.fuera[u]).map(datosDe)) || {}).clave; },
    unir() { solo(async () => {
      const U = S.union, van = U ? U.us.filter((u) => !U.fuera[u]) : [], vj = van.filter((u) => u !== U.queda); if (!vj.length) return;
      const r = await pedir('nexo_unir_v1', { p_queda: U.queda, p_viejos: vj.map((u) => ({ u, cerrar: !!U.cerrar[u] })) }); if (!r.ok) return hizo(motivo(r));
      const todos = van.slice(); S.union = null; S.mano = { a: '', b: '' }; if (Array.isArray(S.mal)) S.mal = S.mal.filter((m) => !vj.includes(m.usuario)); if (Array.isArray(S.grupos) && van.length === U.us.length) S.grupos = S.grupos.filter((g) => !g.us.every((x) => todos.includes(S.C.queda(x.usuario))));
      todos.forEach((u) => { delete S.fichas[u]; delete S.textos[u]; }); await leerUnidos(); await leerGente([r.queda]); leerGrupos(); leerHecho().then(cabeza);
      hizo(`Unidos: queda ${r.queda}. ${y(r.viejos)} ${r.viejos.length > 1 ? 'son sus usuarios viejos' : 'es su usuario viejo'}${r.cerrados.length ? ` y ${r.cerrados.length < r.viejos.length ? y(r.cerrados) + ' ' : ''}no ${r.cerrados.length > 1 ? 'entran' : 'entra'} más al Portal` : ''}.`, { id: r.id, sep: todos });
    }); },
    separar(v) { solo(async () => { const r = await pedir('nexo_separar_v1', { p_usuario: v }); if (!r.ok) return hizo(motivo(r)); delete S.fichas[v]; delete S.fichas[r.queda]; await leerUnidos(); await leerGente([v, r.queda]); leerHecho().then(cabeza); hizo(`${v} y ${r.queda} quedaron separados, como personas distintas. ${v} vuelve a estar como antes.`); }); },
    unircon(v) { const [a, b] = v.split('|'); S.tab = 'duplicados'; S.dupVista = 'mano'; S.union = null; S.mano = { a, b: b || '' }; hizo(''); if (b) return A.manoseguir(); setTimeout(() => { const x = document.getElementById('manob'); if (x) x.focus(); }, 0); },
    verunidos(v) { S.tab = 'duplicados'; S.dupVista = 'unidos'; S.union = null; S.unBusca = v; S.unSel = 0; hizo(''); },
    manoelige(v) { S.mano[S.mano.a && v !== S.mano.a ? 'b' : 'a'] = v; }, manosacar(v) { S.mano[v] = ''; },
    manoseguir() { solo(async () => {
      const l = [S.mano.a, S.mano.b].map((u) => u.trim().toLowerCase()).filter(Boolean); if (l.length < 2) return hizo('Escribí los dos usuarios.');
      for (const u of l) if (!armada().por.has(u) && !S.C.tiene(u)) { const r = await pedir('nexo_buscar_v1', { p_texto: u }); if (!r.ok) return hizo(motivo(r)); if (!r.filas.some((f) => f[0] === u)) return hizo(`${u} no existe en esta oficina. Fijate cómo está escrito.`); }
      if (S.C.queda(l[0]) === S.C.queda(l[1])) return hizo('Esos dos ya están unidos.'); abrirUnion(l); hizo('');
    }); },
    // ── notificar a varios ──
    ava(v) { S.av.a = v; avLimpia(); }, avturno(v) { S.av.turno = S.av.turno === v ? '' : v; avLimpia(); }, avt(v) { if (S.av.textos[v]) delete S.av.textos[v]; else S.av.textos[v] = true; avLimpia(); },
    avedit(v) { const x = (S.tex || []).find((t) => String(t.id) === v); S.av.edit = v === 'nuevo' ? { id: 0, titulo: '', texto: '' } : x ? { id: x.id, titulo: x.titulo, texto: x.texto } : null; avLimpia(); if (S.av.edit) setTimeout(() => { const e = document.getElementById('avtx'); if (e) e.focus(); }, 0); },
    avguardar() { solo(async () => {
      const E = S.av.edit; if (!E) return; const antes = E.id && S.tex.find((t) => t.id === E.id), r = await pedir('nexo_texto_guardar_v1', { ...(E.id ? { p_id: E.id } : {}), p_titulo: E.titulo, p_texto: E.texto }); if (!r.ok) return hizo(motivo(r));
      S.tex = r.textos; S.av.edit = null; S.av.textos[r.id] = true; hizo(E.id ? 'Texto cambiado.' : 'Texto guardado para toda la oficina.', { tex: r.id, como: antes ? { p_titulo: antes.titulo, p_texto: antes.texto } : { p_sacar: true } });
    }); },
    avsacar(v) { solo(async () => { const r = await pedir('nexo_texto_guardar_v1', { p_id: Number(v), p_sacar: true }); if (!r.ok) return hizo(motivo(r)); S.tex = r.textos; delete S.av.textos[v]; avLimpia(); hizo('Texto sacado.', { tex: Number(v), como: { p_sacar: false } }); }); },
    avprobar() { solo(async () => {
      const X = S.av, l = paraAvisar(), t = S.tex.filter((x) => X.textos[x.id]).map((x) => x.id); if (!t.length || !l.length) return hizo(!t.length ? 'Marcá por lo menos un texto.' : MOTIVOS.NADIE);
      const r = await pedir('nexo_avisar_v1', { p_textos: t, p_usuarios: l.map((j) => j.clave), p_a: aQuien(), p_prueba: true }); X.mira = 0;
      if (!r.ok) return hizo(motivo(r) + (r.fuera ? ' ' + porque(r.fuera) : '')); X.prueba = Object.assign(r, { t }); X.paso = 'confirmar'; hizo('');
    }); },
    avno() { avLimpia(); }, avsi() { mandarVarios(); return 1; }, avparar() { S.av.parar = true; }, avmira(v) { avLimpia(); S.av.mira = Number(v); if (S.av.de !== S.av.mira) leerAvisos(S.av.mira); },
    // La billetera de un envío, en su celular: si no se sabe en cuál está, se pregunta una vez y queda.
    bilabrir(v) { const c = S.conf[S.con]; if (!c) return; solo(async () => {
      S.bilOp = null; const [que, serial] = v.split('|'); let r = null; try { r = await window.nexo.abrirBilletera(c.billetera, serial || '', que === 'cambiar'); } catch (_) {}
      if (r && r.motivo === 'elegir' && (r.opciones || []).length) { S.bilOp = { de: c.billetera, opciones: r.opciones }; return; }
      S.bilOp = { de: c.billetera, msj: r && r.ok ? (r.aMano ? `Se abrió la pantalla de ${r.celular}. Abrí ${r.app || 'la billetera'} ahí y buscá el envío en la Actividad.` : `Se abrió ${r.app || 'la billetera'} en ${r.celular}. Buscá el envío en la Actividad.`)
        : r && r.motivo === 'celular-desconectado' ? `${r.celular} no está conectado a la PC de los celulares.` : r && ['sin-pagina', 'sin-respuesta', 'asignada-sin-respuesta', 'ventana', 'app'].includes(r.motivo) ? 'No se pudo llegar al celular. Probá de nuevo.' : 'En esta PC no están conectados los celulares de la oficina. Se conectan con el botón Celulares de NODO.' };
    }); },
    con(v) { S.con = Number(v); S.otro = false; S.bilOp = null; }, otro() { S.otro = !S.otro; if (S.otro) setTimeout(() => { const x = document.getElementById('otro'); if (x) x.focus(); }, 0); },
    cuenta(v) { solo(async () => {
      const c = S.conf[S.con]; if (!c) return; const nombre = v === 'OTRO' ? val('otro') : ''; if (v === 'OTRO' && nombre.length < 3) return hizo(MOTIVOS.FALTA_NOMBRE);
      const r = await hacer('CUENTA', c.usuario, { cuenta: c.cuenta, titular: c.titular, nombre, resultado: v, via: 'NEXO' }); if (!r.ok) return hizo(motivo(r));
      S.conf.splice(S.con, 1); S.confTotal--; S.otro = false;
      hizo(v === 'NO_ENCUENTRO' ? 'Queda para otro operador.' : r.estado === 'VALIDADA' ? 'Cuenta validada.' : r.estado === 'EN_DUDA' ? 'Queda en duda. Lo resuelve otro operador.' : r.estado === 'OTRO_NOMBRE' ? 'Confirmado: figura otro nombre. Lo ve el encargado.' : 'Listo. Falta que la mire otro operador.', { id: r.id }); leerHecho().then(cabeza);
    }); },
    nombre(v) { solo(async () => { const c = S.conf[S.con]; if (!c) return; const r = await hacer(v, c.usuario, { id: c.id }); if (!r.ok) return hizo(motivo(r)); S.conf.splice(S.con, 1); S.confTotal--; hizo(v === 'NOMBRE_CONFIRMAR' ? 'Nombre borrado. El encargado lo puede recuperar.' : 'El nombre se queda.', { id: r.id }); }); },
    cant(v) { S.cant = Number(v); }, cuales(v) { S.cuales = Number(v); },
    // Quién cargó y cuándo lo sabe esta PC; el servidor pone los teléfonos y saca los que ya se revisaron.
    armar() { solo(async () => { const l = S.cuales < 2 ? S.C.jugadores(ahora()).filter((j) => (j.dias <= 30) === (S.cuales === 0)).sort((a, b) => b.ultima - a.ultima).slice(0, 6000) : [];
      const r = await pedir('nexo_tanda_lista_v1', { p_cantidad: S.cant, p_cuales: S.cuales, p_celular: S.cel.trim(), p_usuarios: l.map((j) => j.usuario), p_ultimas: l.map((j) => j.ultima) }); if (!r.ok) { S.tanAviso = motivo(r); return; } S.tanAviso = ''; await leerTandas(r.tanda); }); },
    tanda(v) { S.tanAviso = ''; leerTandas(Number(v)); },
    wsp(v) {
      const i = parseInt(v, 10), k = v.replace(/^\d+/, ''), f = S.tandas.filas[i], t = S.tandas.tanda, antes = { wsp: f.wsp, suyo: f.suyo };
      if (k === 'SUYO') { f.suyo = !f.suyo; if (f.suyo) f.wsp = 'SI'; } else { f.wsp = f.wsp === k ? null : k; f.suyo = f.wsp === 'SI' && f.suyo; }
      S.tanAviso = ''; const a = S.tandas.tandas.find((x) => x.id === t); if (a) a.revisados = S.tandas.filas.filter((x) => x.wsp).length;
      const g = S.gente.get(String(f.usuario).toLowerCase()); if (g) { g.fuera = f.wsp === 'NO' ? 'SIN_WSP' : g.fuera === 'SIN_WSP' ? null : g.fuera; S.gv++; }
      pedir('nexo_tel_marcar_v1', { p_tanda: t, p_telefono: f.telefono, p_wsp: f.wsp, p_suyo: f.suyo }).then((r) => { if (!r.ok) { Object.assign(f, antes); S.tanAviso = motivo(r); pintar(); } });
    },
    planilla() { const t = S.tandas, a = t.tandas.find((x) => x.id === t.tanda); guardar(`Tanda ${a.numero}.csv`, csv([['Usuario', 'Teléfono', 'Última carga', 'WhatsApp'], ...t.filas.map((f) => [f.usuario, f.telefono, f.ultima ? fecha(f.ultima) : '', f.wsp === 'SI' ? 'Tiene' : f.wsp === 'NO' ? 'No tiene' : ''])]), `Planilla guardada con ${t.filas.length} filas`); },
    contactos() { const t = S.tandas, a = t.tandas.find((x) => x.id === t.tanda), l = t.filas.filter((f) => f.wsp !== 'NO'); guardar(`Tanda ${a.numero}.vcf`, l.map((f) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${String(f.usuario).replace(/[\\;,\r\n]/g, ' ')}\r\nTEL;TYPE=CELL:+549${f.telefono}\r\nEND:VCARD\r\n`).join(''), `Listo: ${l.length} contactos. Pasá el archivo a ${a.celular} y abrilo ahí`); },
    borrarver(i) { const b = S.tandas.borrar[Number(i)]; guardar('Para borrar.csv', csv([['Teléfono'], ...b.telefonos.map((x) => [x])]), `Planilla con ${b.cantidad} números para borrar`); },
    borrados(i) { solo(async () => { const r = await pedir('nexo_tel_marcar_v1', { p_tanda: null, p_telefono: null, p_wsp: null, p_borrados: S.tandas.borrar[Number(i)].celular }); S.tanAviso = r.ok ? `Anotado: ${r.cantidad} borrados.` : motivo(r); await leerTandas(S.tandas.tanda); }); },
    revisado(clave) { solo(async () => { const r = await hacer('REVISADO', null, { clave, ...(clave.startsWith('A:') ? { id: Number(clave.slice(2)) } : {}) }); if (r.ok) await leerEquipo(); }); },
    recuperar(id) { solo(async () => { const r = await hacer('NOMBRE_RECUPERAR', null, { id: Number(id) }); if (r.ok) await leerEquipo(); }); }
  };

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
    const a = b.dataset.a, i = a.indexOf(':'), k = i < 0 ? a : a.slice(0, i); if (!Object.hasOwn(A, k)) return;
    const r = A[k](i < 0 ? '' : a.slice(i + 1), b); if (r !== 1 && !(r && r.then)) pintar();
  });
  let demora = null;
  document.addEventListener('input', (e) => {
    const x = e.target, q = x.dataset.q;
    if (x.id === 'tdia' && /^20\d\d-/.test(x.value)) { S.T.dia = Math.min(hoyOp(), Math.floor(Date.parse(x.value + 'T00:00:00Z') / 864e5)); S.T.n = 300; pintar(); return; }
    if (q === 'texto') { S.textos[S.jug] = x.value; return; }
    if (q === 'orden') { S.orden = x.value; pintar(); return; }
    if (q === 'manoa' || q === 'manob') { S.mano[q.slice(-1)] = x.value; clearTimeout(demora); demora = setTimeout(pintar, 200); return; }
    if (q === 'avti' || q === 'avtx') { if (S.av.edit) S.av.edit[q === 'avti' ? 'titulo' : 'texto'] = x.value; clearTimeout(demora); demora = setTimeout(pintar, 300); return; }
    if (q === 'unBusca') { S.unBusca = x.value; S.unSel = 0; clearTimeout(demora); demora = setTimeout(pintar, 200); return; }
    if (q === 'tq') { S.T.q = x.value; clearTimeout(demora); demora = setTimeout(pintar, 200); return; }
    if (!q) return; S[q] = x.value;
    if (q === 'busca') { clearTimeout(demora); demora = setTimeout(() => { S.n = 150; const l = lista(); if (S.busca.trim() && l[0]) { S.jug = l[0].clave; leerFicha(); } pintar(); buscarAfuera(); }, 250); }
  });
  document.addEventListener('keydown', (e) => {
    const en = e.target.tagName, escribe = en === 'INPUT' || en === 'TEXTAREA' || en === 'SELECT';
    if (e.key === 'Enter') { const k = { nota: 'nota', manoa: 'manoseguir', manob: 'manoseguir' }[e.target.id]; if (k) { e.preventDefault(); A[k](''); pintar(); } return; }
    // Con las flechas se recorre la lista, también desde el buscador.
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || (escribe && e.target.id !== 'busca') || S.tab !== 'jugadores') return;
    const l = lista(), i = l.findIndex((x) => x.clave === S.jug), n = Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); if (!l[n]) return;
    e.preventDefault(); if (n >= S.n) S.n += 200; A.jug(l[n].clave); pintar(); const x = $('.row[aria-current=true]'); if (x) x.scrollIntoView({ block: 'nearest' });
  });
  // Nada de preguntar cada tanto: se actualiza al volver a esta ventana si pasaron más de 3 minutos.
  window.addEventListener('focus', () => { if (S.arch.al && !S.ocupado && !S.leyendo) ponerAlDia(); });

  (async function () {
    window.nexo.alCambiar((d) => { S.q = d; cabeza(); });
    window.nexo.alAvanzar(alAvanzar);
    S.q = (await window.nexo.quien()) || S.q; pintar();
    leerGrupos(); leerConfirmar(); leerTextos(); leerUnidos().then((c) => { if (c) pintar(); }); arrancar();
  })();
  window.nexoPrueba = S;
})();
