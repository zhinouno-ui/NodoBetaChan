'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { createNexoArchivo } = require('./nexo-archivo.js');

// ── NEXO · EL APARTADO DE REVISIÓN, EN SU PROPIA VENTANA ─────────────────────────────────────
//
// Juan, 23/12: "no me gustaría que sea una ventana que se interponga". NEXO es otra ventana de NODO: nunca se
// abre sola, nunca queda encima y no toca las solicitudes ni el chat. Se prende por oficina en el servidor
// (nexo_oficinas, servidor/nexo-apartado.sql).
//
// Las cargas y los retiros los maneja NODO con un archivo por mes en esta PC (main/nexo-archivo.js): turnos, medias,
// meses y listas salen de ahí. Al servidor se le pide sólo lo que comparten los turnos.
//
// La página no tiene la clave ni la oficina: pide "nexo_ficha_v1" y acá se le agregan la clave, la oficina y el
// operador que mandó el panel. Sólo pasan las funciones de esta lista, con estos datos y ningún otro.
const FUNCIONES = Object.freeze({
  nexo_gente_v1: ['p_usuarios'],
  nexo_altas_v1: [],
  nexo_pidieron_v1: ['p_usuarios'],
  nexo_buscar_v1: ['p_texto'],
  nexo_hecho_v1: ['p_desde', 'p_hasta'],
  nexo_ficha_v1: ['p_usuario'],
  nexo_grupos_v1: [],
  nexo_confirmar_v1: ['OPERADOR'],
  nexo_hacer_v1: ['OPERADOR', 'p_accion', 'p_usuario', 'p_dato'],
  nexo_deshacer_v1: ['OPERADOR', 'p_id'],
  nexo_tandas_v1: ['p_tanda'],
  nexo_tanda_lista_v1: ['OPERADOR', 'p_cantidad', 'p_cuales', 'p_celular', 'p_usuarios', 'p_ultimas'],
  nexo_tel_marcar_v1: ['OPERADOR', 'p_tanda', 'p_telefono', 'p_wsp', 'p_suyo', 'p_borrados'],
  nexo_equipo_v1: [],
  // Los textos de la oficina, las notificaciones a varios y los usuarios unidos (servidor/nexo-textos-y-unir.sql).
  nexo_textos_v1: [],
  nexo_texto_guardar_v1: ['OPERADOR', 'p_id', 'p_titulo', 'p_texto', 'p_sacar'],
  nexo_avisar_v1: ['OPERADOR', 'p_textos', 'p_usuarios', 'p_a', 'p_prueba'],
  nexo_avisar_fin_v1: ['OPERADOR', 'p_aviso', 'p_si', 'p_no', 'p_termino'],
  nexo_avisos_v1: ['p_aviso'],
  nexo_unidos_v1: [],
  nexo_unir_v1: ['OPERADOR', 'p_queda', 'p_viejos'],
  nexo_separar_v1: ['OPERADOR', 'p_usuario', 'p_id'],
  // Lo que ya hacía Recuperación de usuarios y NEXO absorbe tal cual.
  panel_reconexion_marcar: ['OPERADOR', 'p_usuario', 'p_estado', 'p_canal', 'p_nota']
});

// NODO guarda 10 dígitos (área + número). WhatsApp necesita el número internacional entero.
function numeroWhatsapp(tel) {
  let d = String(tel || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54')) { d = d.slice(2); if (d.startsWith('9')) d = d.slice(1); return d.length === 10 ? '549' + d : ''; }
  if (d.length === 10) return '549' + d;
  if (d.length === 11 && d.startsWith('9')) return '54' + d;
  return '';
}

function createNexoVentana({ BrowserWindow, ipcMain, dialog, shell, rootDir, icon, env = process.env, fetch = globalThis.fetch,
  userDataPath, panel, celulares = null, ahora = () => Date.now() }) {
  let win = null;
  let datos = { pc: '', operador: '', clave: '', pedidos: 0 };

  const viva = () => win && !win.isDestroyed();
  const limpiaPc = (v) => { const p = String(v || '').trim().toUpperCase(); return /^[A-Z0-9_-]{1,16}$/.test(p) ? p : ''; };

  async function pedir(funcion, args) {
    const url = String(env.SUPABASE_URL || '').replace(/\/$/, '');
    const anon = env.SUPABASE_ANON_KEY || env.SUPABASE_KEY || '';
    if (!url || !anon) return { ok: false, motivo: 'SIN_CONEXION' };
    const control = new AbortController();
    const tope = setTimeout(() => control.abort(), 12000);
    try {
      const r = await fetch(`${url}/rest/v1/rpc/${funcion}`, {
        method: 'POST', signal: control.signal,
        headers: { apikey: anon, Authorization: 'Bearer ' + anon, 'Content-Type': 'application/json' },
        body: JSON.stringify(args)
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) return { ok: false, motivo: /NEXO_APAGADO/.test((d && d.message) || '') ? 'NEXO_APAGADO' : 'SERVIDOR' };
      return d && typeof d === 'object' ? d : { ok: false, motivo: 'SERVIDOR' };
    } catch (_) {
      return { ok: false, motivo: 'SIN_CONEXION' };
    } finally { clearTimeout(tope); }
  }

  const clave = () => datos.clave || env.PANEL_DATA_SECRET || '';

  async function estado(pcCodigo, claveDelPanel) {
    const pc = limpiaPc(pcCodigo);
    if (!pc) return { ok: false, nexo: false, espera: false, avisos: false, minRetiro: 0 };
    const r = await pedir('nexo_estado_v1', { p_secret: String(claveDelPanel || '') || clave(), p_pc_codigo: pc });
    // El mínimo de retiro de la oficina: vacío = el de siempre ($5.000, el mismo que usa el Portal). 0 = no se sabe.
    return { ok: r.ok === true, nexo: r.nexo === true, espera: r.espera === true, avisos: r.avisos === true,
      minRetiro: r.ok === true && 'min_retiro' in r ? Number(r.min_retiro) || 5000 : 0 };
  }

  async function rpc(funcion, args = {}) {
    if (!Object.hasOwn(FUNCIONES, funcion)) return { ok: false, motivo: 'NO_PERMITIDA' };
    if (!datos.pc) return { ok: false, motivo: 'SIN_OFICINA' };
    const cuerpo = { p_secret: clave(), p_pc_codigo: datos.pc };
    for (const k of FUNCIONES[funcion]) {
      if (k === 'OPERADOR') {
        if (!datos.operador) return { ok: false, motivo: 'FALTA_OPERADOR' };
        cuerpo.p_operador = datos.operador;
      } else if (args && args[k] !== undefined) cuerpo[k] = args[k];
    }
    return pedir(funcion, cuerpo);
  }

  // ── el archivo de cargas de esta PC, uno por oficina ──
  const archivos = new Map();
  function archivo(pc = datos.pc) {
    if (!pc) return null;
    if (!archivos.has(pc)) archivos.set(pc, createNexoArchivo({
      carpeta: path.join(userDataPath, 'nexo-datos', pc), ahora,
      pedir: (f, args) => pedir(f, Object.assign({ p_secret: clave(), p_pc_codigo: pc }, args)),
      alAvanzar: (x) => { if (viva() && datos.pc === pc) win.webContents.send('nexo-ventana:avance', x); }
    }));
    return archivos.get(pc);
  }
  // A los 3 minutos de entrar NODO lo pone al día solo, una vez: así NEXO abre con todo aunque nadie lo haya usado.
  const puestos = new Set();
  function ponerAlDia(pc) {
    if (!pc || puestos.has(pc)) return;
    puestos.add(pc);
    const t = setTimeout(() => { if (datos.pc === pc && !viva()) archivo(pc).sincronizar().catch(() => {}); }, 180000);
    if (t && t.unref) t.unref();
  }
  function cargas({ que, mes } = {}) {
    const a = archivo(); if (!a) return { ok: false, motivo: 'SIN_OFICINA' };
    if (que === 'sincronizar') return a.sincronizar();
    if (que === 'rehacer') return a.rehacer();
    if (que === 'mes') return a.mes(mes);
    if (que === 'planilla') return planilla(a, mes);
    return Object.assign({ ok: true }, a.estado());
  }
  // Una copia para Excel: el archivo original no se toca, así nunca queda trabado ni se desacomoda.
  async function planilla(a, mes) {
    if (!a.estado().meses.includes(mes)) return { ok: false };
    return guardar({ nombre: `Cargas ${datos.pc} ${mes}.csv`, contenido: a.mes(mes) });
  }

  const publico = () => ({ pc: datos.pc, operador: datos.operador, pedidos: datos.pedidos });
  function avisar() { if (viva()) win.webContents.send('nexo-ventana:datos', publico()); }

  // El panel cuenta qué oficina y operador hay y cuántos pedidos esperan. Si cambia la oficina, NEXO se cierra:
  // lo que muestra es de la anterior.
  function actualizar(d = {}) {
    const pc = d.pc === undefined ? datos.pc : limpiaPc(d.pc);
    if (viva() && pc !== datos.pc) cerrar();
    datos = {
      pc,
      operador: d.operador === undefined ? datos.operador : String(d.operador || '').trim().slice(0, 80),
      clave: d.clave ? String(d.clave) : datos.clave,
      pedidos: d.pedidos === undefined ? datos.pedidos : Math.max(0, Math.min(999, Number(d.pedidos) || 0))
    };
    avisar(); ponerAlDia(pc);
    return { ok: true };
  }

  function cerrar() {
    const w = win; win = null;
    try { if (w && !w.isDestroyed()) w.destroy(); } catch (_) {}
  }

  function abrir(d) {
    actualizar(d);
    if (!datos.pc) return { ok: false, motivo: 'SIN_OFICINA' };
    if (viva()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return { ok: true }; }
    win = new BrowserWindow({
      width: 1366, height: 768, minWidth: 1080, minHeight: 600, title: 'NEXO · ' + datos.pc, icon,
      backgroundColor: '#0f172a', show: false, autoHideMenuBar: true,
      webPreferences: { preload: path.join(rootDir, 'main', 'nexo-ventana-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false }
    });
    const w = win;
    // Su propio botón en la barra de tareas, con el logo de NEXO: así se pasa de uno a otro sin buscar.
    try { w.setAppDetails({ appId: 'nodo.nexo' }); } catch (_) {}
    w.setMenuBarVisibility(false);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.once('ready-to-show', () => { if (!w.isDestroyed()) { w.maximize(); w.show(); } });
    w.on('closed', () => { if (win === w) win = null; });
    w.loadFile(path.join(rootDir, 'main', 'nexo-ventana.html'));
    return { ok: true };
  }

  function irANodo(usuario) {
    const w = panel.current;
    if (!w || w.isDestroyed()) return { ok: false };
    if (w.isMinimized()) w.restore();
    w.show(); w.focus();
    if (usuario) w.webContents.send('nexo-ventana:ir', { usuario: String(usuario).slice(0, 100) });
    return { ok: true };
  }

  async function whatsapp({ telefono, texto } = {}) {
    const n = numeroWhatsapp(telefono);
    if (!n) return { ok: false, motivo: 'NUMERO' };
    const u = new URL('https://web.whatsapp.com/send');
    u.searchParams.set('phone', n);
    u.searchParams.set('text', String(texto || '').slice(0, 1000));
    // Los espacios van como %20: WhatsApp muestra el "+" tal cual.
    try { await shell.openExternal(u.toString().replace(/\+/g, '%20')); return { ok: true }; } catch (_) { return { ok: false, motivo: 'NAVEGADOR' }; }
  }

  // La notificación la manda el panel, que ya tiene la conexión con el servicio de avisos. Una o varias, de a 20 como mucho:
  // así NEXO sabe a quién le llegó, muestra por dónde va y se puede parar.
  const enElPanel = async (funcion, dato) => {
    const w = panel.current; if (!w || w.isDestroyed()) return null;
    try { return await w.webContents.executeJavaScript(`(typeof window.${funcion}==='function')?window.${funcion}(${dato === undefined ? '' : JSON.stringify(dato)}):null`); } catch (_) { return null; }
  };
  const paraAvisar = ({ usuario, texto, titulo } = {}) => ({ usuario: String(usuario || '').trim().slice(0, 100), texto: String(texto || '').trim().slice(0, 500), titulo: String(titulo || '').trim().slice(0, 80) });
  async function notificar(d) {
    const x = paraAvisar(d); if (!x.usuario || !x.texto) return { ok: false };
    const r = await enElPanel('nodoNexoNotificarVarios', [x]);
    return { ok: Array.isArray(r) && r[0] === true };
  }
  async function notificarVarios(lista) {
    const l = (Array.isArray(lista) ? lista : []).slice(0, 20).map(paraAvisar);
    if (!l.length || l.some((x) => !x.usuario || !x.texto)) return { ok: false };
    const r = await enElPanel('nodoNexoNotificarVarios', l);
    return Array.isArray(r) ? { ok: true, llego: l.map((_, i) => r[i] === true) } : { ok: false };
  }

  // ── las billeteras de la oficina: con qué nombre están en Chunior, a nombre de quién, y en qué celular se abren ──
  const billeteras = async () => { const l = await enElPanel('nodoBilleterasDeLaOficina'); return Array.isArray(l) ? l : []; };
  async function abrirBilletera({ nombre, serial, elegir } = {}) {
    const n = String(nombre || '').trim().slice(0, 80);
    if (!datos.pc || !n || !celulares) return { ok: false, motivo: 'sin-celulares' };
    try { return await celulares.abrirEn(datos.pc, { tipo: 'billetera', nombre: n }, { serial: serial ? String(serial) : '', elegir: elegir === true, billeteras: await billeteras() }); }
    catch (_) { return { ok: false, motivo: 'ventana' }; }
  }

  async function guardar({ nombre, contenido } = {}) {
    const limpio = String(nombre || 'nexo.csv').replace(/[^\w .-]/g, '').slice(0, 80);
    if (!/\.(csv|vcf)$/i.test(limpio) || String(contenido || '').length > 2e7) return { ok: false };
    const ext = limpio.slice(-3).toLowerCase();
    const r = await dialog.showSaveDialog(win, { defaultPath: limpio, filters: [{ name: ext === 'csv' ? 'Planilla' : 'Contactos', extensions: [ext] }] });
    if (r.canceled || !r.filePath) return { ok: false, cancelado: true };
    try { fs.writeFileSync(r.filePath, String(contenido), 'utf8'); return { ok: true }; } catch (_) { return { ok: false }; }
  }

  // Lo del panel y lo de la página de NEXO, cada uno sólo desde su ventana.
  const delPanel = (f) => (e, ...a) => (panel.current && !panel.current.isDestroyed() && e.sender === panel.current.webContents ? f(...a) : { ok: false });
  const deNexo = (f) => (e, ...a) => (viva() && e.sender === win.webContents ? f(...a) : { ok: false });
  ipcMain.handle('nexo-ventana:estado', delPanel((d = {}) => estado(d.pc, d.clave)));
  ipcMain.handle('nexo-ventana:abrir', delPanel(abrir));
  ipcMain.handle('nexo-ventana:actualizar', delPanel(actualizar));
  ipcMain.handle('nexo-ventana:quien', deNexo(publico));
  ipcMain.handle('nexo-ventana:rpc', deNexo((d = {}) => rpc(String(d.funcion || ''), d.args)));
  ipcMain.handle('nexo-ventana:cargas', deNexo(cargas));
  ipcMain.handle('nexo-ventana:nodo', deNexo((d = {}) => irANodo(d.usuario)));
  ipcMain.handle('nexo-ventana:whatsapp', deNexo(whatsapp));
  ipcMain.handle('nexo-ventana:notificar', deNexo(notificar));
  ipcMain.handle('nexo-ventana:notificar-varios', deNexo(notificarVarios));
  ipcMain.handle('nexo-ventana:billeteras', deNexo(billeteras));
  ipcMain.handle('nexo-ventana:billetera-abrir', deNexo(abrirBilletera));
  ipcMain.handle('nexo-ventana:guardar', deNexo(guardar));

  return { abrir, cerrar, actualizar, estado, rpc, archivo, get current() { return win; } };
}

module.exports = { createNexoVentana, numeroWhatsapp, FUNCIONES };
