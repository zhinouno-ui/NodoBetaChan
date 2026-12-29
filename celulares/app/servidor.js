'use strict';
/*
 * NODO Celulares — corre en la PC del encargado, donde están los celulares conectados por ADB.
 *
 *   Portero (0.0.0.0:puertoPublico)  → lo que ven los operadores, con clave. Lo atiende el túnel a internet.
 *   Panel   (127.0.0.1:puertoAdmin)  → solo desde esta PC: enlaces, nombres, marcas y reconexión.
 *   Pantallas (127.0.0.1:puertoPantallas) → ws-scrcpy, nunca expuesto: todo pasa por el portero.
 *   Túnel   (bin/cloudflared.exe, si está) → da la dirección https para entrar desde internet.
 */
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const adb = require('./adb');

const VERSION = '0.1.7';
const RAIZ = path.resolve(__dirname, '..');
const DATOS = path.resolve(process.env.NC_DATOS || path.join(process.env.LOCALAPPDATA || os.homedir(), 'NodoCelulares', 'datos'));
const PAGINA = path.join(__dirname, 'pagina');
const NODE = process.execPath;
const PANTALLAS_JS = path.join(RAIZ, 'pantallas', 'ws-scrcpy', 'dist', 'index.js');
const CLOUDFLARED = path.join(RAIZ, 'bin', 'cloudflared.exe');
fs.mkdirSync(DATOS, { recursive: true });

// ---------------------------------------------------------------- registro
const ARCH_LOG = path.join(DATOS, 'registro.log');
function log(...a) {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const linea = `[${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}] ${a.join(' ')}`;
  console.log(linea);
  try {
    if (fs.existsSync(ARCH_LOG) && fs.statSync(ARCH_LOG).size > 1024 * 1024) fs.renameSync(ARCH_LOG, ARCH_LOG + '.1');
    fs.appendFileSync(ARCH_LOG, linea + '\n');
  } catch { /* sin registro */ }
}

// ---------------------------------------------------------------- configuración
const ARCH_CONF = path.join(DATOS, 'config.json');
const nuevaClave = () => crypto.randomBytes(18).toString('base64url');
let conf = {};
try { conf = JSON.parse(fs.readFileSync(ARCH_CONF, 'utf8')); } catch { /* primera vez */ }
conf = {
  clave: nuevaClave(),
  puertoPublico: 8790, puertoAdmin: 8791, puertoPantallas: 8792, puertoEstados: 8787,
  tunel: true,
  nombres: {}, marcas: {}, inalambricos: [],
  perfiles: [], asignaciones: {},
  ...conf,
};
if (!Array.isArray(conf.perfiles)) conf.perfiles = [];
if (!conf.asignaciones || typeof conf.asignaciones !== 'object' || Array.isArray(conf.asignaciones)) conf.asignaciones = {};
function guardar() {
  const tmp = ARCH_CONF + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(conf, null, 2));
  fs.renameSync(tmp, ARCH_CONF);
}
guardar();

// ---------------------------------------------------------------- ADB
let rutaAdb = null;
function buscarAdb() {
  adb.olvidar();
  const a = adb.encontrar(conf.adbRuta);
  rutaAdb = a ? a.ruta : null;
  return a;
}
let ultimos = [];          // última lista de adb devices
let ultimaLectura = 0;
async function leerCelulares() {
  if (!rutaAdb && !buscarAdb()) { ultimos = []; return ultimos; }
  try {
    ultimos = await adb.dispositivos(rutaAdb);
    ultimaLectura = Date.now();
    let cambio = false;
    for (const d of ultimos) {
      if (d.estado === 'device' && (d.serial.includes(':') || d.serial.includes('._adb-tls-connect.')) && !conf.inalambricos.includes(d.serial)) { conf.inalambricos.push(d.serial); cambio = true; }
      if (d.estado === 'device' && d.modelo && !conf.nombres[d.serial]) { conf.nombres[d.serial] = d.modelo; cambio = true; }
    }
    if (cambio) guardar();
  } catch (e) { log('adb no respondió:', e.message); }
  return ultimos;
}

// Los conectados por Wi-Fi (ip:puerto) que se cayeron se vuelven a conectar solos.
async function reconectarCaidos() {
  if (!rutaAdb) return [];
  const conectados = new Set(ultimos.filter(d => d.estado === 'device').map(d => d.serial));
  const out = [];
  for (const s of conf.inalambricos) {
    if (conectados.has(s)) continue;
    const r = await adb.ejecutar(rutaAdb, ['connect', s], 15000);
    const ok = /connected to/i.test(r.salida) && !/failed|unable/i.test(r.salida);
    out.push({ serial: s, ok });
  }
  if (out.length) await leerCelulares();
  return out;
}

function listaPublica() {
  const vistos = new Map(ultimos.map(d => [d.serial, d]));
  const series = new Set([...vistos.keys(), ...conf.inalambricos, ...Object.keys(conf.marcas), ...Object.keys(conf.asignaciones)]);
  return [...series].map(serial => {
    const d = vistos.get(serial);
    return {
      serial,
      nombre: conf.nombres[serial] || d?.modelo || serial,
      modelo: d?.modelo || '',
      marca: conf.marcas[serial] || '',
      conectado: d?.estado === 'device',
      estado: d ? d.estado : 'desconectado',
      // Cómo llega a esta PC: "ip:puerto" o el nombre mDNS de la depuración inalámbrica = Wi-Fi; si no, cable.
      via: /^[\d.]+:\d+$/.test(serial) || serial.includes('._adb-tls-connect.') ? 'wifi' : 'cable',
    };
  }).sort((a, b) => (b.conectado - a.conectado) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
}

function idPerfilNuevo() { return crypto.randomBytes(9).toString('base64url'); }
function perfilPorId(id) { return conf.perfiles.find(p => p.id === id) || null; }
function cookiePerfil(id) { return `ncp_${id}`; }
function serialesPerfil(id) {
  return new Set(Object.entries(conf.asignaciones).filter(([, asignado]) => asignado === id).map(([serial]) => serial));
}
function asegurarPerfiles() {
  let cambio = false;
  const validos = [];
  for (const p of conf.perfiles) {
    const raw = p && typeof p === 'object' ? p : {};
    const id = String(raw.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    if (!id || validos.some(x => x.id === id)) { cambio = true; continue; }
    const token = /^[A-Za-z0-9_-]{20,100}$/.test(String(raw.token || '')) ? String(raw.token) : nuevaClave();
    validos.push({ id, nombre: String(raw.nombre || 'Oficina').trim().slice(0, 40) || 'Oficina', token });
    if (token !== raw.token || validos[validos.length - 1].nombre !== raw.nombre) cambio = true;
  }
  if (!validos.length) {
    const id = 'general';
    validos.push({ id, nombre: 'General', token: nuevaClave() });
    const series = new Set([
      ...ultimos.map(d => d.serial), ...conf.inalambricos,
      ...Object.keys(conf.nombres), ...Object.keys(conf.marcas),
    ]);
    for (const serial of series) if (serial) conf.asignaciones[serial] = id;
    cambio = true;
    log(`Se creó el perfil General con ${series.size} celulares existentes`);
  }
  if (validos.length !== conf.perfiles.length) cambio = true;
  conf.perfiles = validos;
  for (const [serial, id] of Object.entries(conf.asignaciones)) {
    if (!serial || !perfilPorId(id)) { delete conf.asignaciones[serial]; cambio = true; }
  }
  if (cambio) guardar();
}

// ---------------------------------------------------------------- procesos hijos (pantallas y túnel)
const hijos = {};
function vigilar(nombre, crear) {
  const estado = hijos[nombre] = { nombre, proc: null, reinicios: 0, desde: 0, detenido: false };
  const lanzar = () => {
    if (estado.detenido) return;
    const proc = crear();
    if (!proc) return;
    estado.proc = proc;
    estado.desde = Date.now();
    proc.on('exit', code => {
      estado.proc = null;
      if (estado.detenido) return;
      const espera = Math.min(30000, 2000 * 2 ** Math.min(estado.reinicios, 4));
      estado.reinicios++;
      log(`${nombre} se cerró (código ${code}); lo vuelvo a levantar en ${espera / 1000} s`);
      setTimeout(lanzar, espera);
    });
    // Si anduvo más de 2 minutos, el próximo reinicio vuelve a ser rápido.
    setTimeout(() => { if (estado.proc === proc) estado.reinicios = 0; }, 120000);
  };
  lanzar();
  return estado;
}

function iniciarPantallas() {
  if (!fs.existsSync(PANTALLAS_JS)) { log('Falta la parte de pantallas:', PANTALLAS_JS); return; }
  const yaml = path.join(DATOS, 'pantallas.yaml');
  fs.writeFileSync(yaml, `runGoogTracker: true\nrunApplTracker: false\nserver:\n  - secure: false\n    port: ${conf.puertoPantallas}\n`);
  vigilar('pantallas', () => {
    const env = { ...process.env, WS_SCRCPY_CONFIG: yaml, WS_SCRCPY_HOST: '127.0.0.1', WS_SCRCPY_PATHNAME: '/pantalla/' };
    if (rutaAdb) env.PATH = path.dirname(rutaAdb) + path.delimiter + (env.PATH || '');
    const p = spawn(NODE, [PANTALLAS_JS], { cwd: path.dirname(PANTALLAS_JS), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', d => { const s = String(d).trim(); if (/error|fail/i.test(s)) log('pantallas:', s.slice(0, 300)); });
    p.stderr.on('data', d => log('pantallas:', String(d).trim().slice(0, 300)));
    return p;
  });
}

// ---------------------------------------------------------------- estados (galería de flyers por turno)
// La misma galería que corría sola (8787), ahora adentro: el operador la abre desde NODO en /estados/.
const ESTADOS_JS = path.join(RAIZ, 'estados', 'server.js');
function iniciarEstados() {
  if (!fs.existsSync(ESTADOS_JS)) { log('Falta la parte de estados:', ESTADOS_JS); return; }
  vigilar('estados', () => {
    const env = { ...process.env, PORT: String(conf.puertoEstados), GALERIA_DATOS: path.join(DATOS, 'estados'), NC_ADB: rutaAdb || '', HOST: '127.0.0.1' };
    const p = spawn(NODE, [ESTADOS_JS], { cwd: path.dirname(ESTADOS_JS), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.resume();
    p.stderr.on('data', d => log('estados:', String(d).trim().slice(0, 300)));
    return p;
  });
}
// Lo que entra por el portero ya pasó la clave: a la galería le llega como de esta PC (sin cabeceras de reenvío).
const SIN_REENVIO = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'cf-ray', 'cf-ipcountry', 'cf-visitor', 'tailscale-user-login', 'origin'];
function reenviarEstadosAnterior(req, res) {
  const headers = { ...req.headers, host: `127.0.0.1:${conf.puertoEstados}` };
  for (const h of SIN_REENVIO) delete headers[h];
  const destino = req.url.replace(/^\/estados/, '') || '/';
  const p = http.request({ host: '127.0.0.1', port: conf.puertoEstados, method: req.method, path: destino, headers }, r => {
    const h = { ...r.headers };
    if (typeof h.location === 'string' && h.location.startsWith('/')) h.location = '/estados' + h.location;
    res.writeHead(r.statusCode || 502, h);
    r.pipe(res);
  });
  p.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Los estados se están iniciando. Probá de nuevo en unos segundos.'); });
  req.pipe(p);
}

function reenviarEstados(req, res, perfilId = '') {
  if (!perfilId) return reenviarEstadosAnterior(req, res);
  const headers = { ...req.headers, host: `127.0.0.1:${conf.puertoEstados}` };
  for (const h of SIN_REENVIO) delete headers[h];
  headers['accept-encoding'] = 'identity';
  const destino = req.url.replace(/^\/estados/, '') || '/';
  const ruta = new URL(destino, 'http://local').pathname;
  // Ajustes y la pestaña Celulares de la galería son del encargado (Juan, 16/12: "el operador no tiene por
  // qué subir celulares"). Desde una oficina no se ven (encargado:false) y tampoco se pueden pedir a mano.
  if (perfilId && (['/api/config', '/api/adb/reverse', '/api/sistema/reescanear', '/api/sistema/reiniciar', '/api/sistema/registro', '/api/clave/nueva', '/api/oficinas/clave', '/api/compartida/sincronizar', '/api/adb/asignar', '/api/adb/vaciar', '/api/adb/abrir'].includes(ruta) || /^\/api\/dispositivos(?:\/|$)/.test(ruta))) return bloquearEstados(res, 'Eso lo maneja el encargado desde NODO Celulares.');
  const filtrarRespuesta = !!perfilId && req.method === 'GET' && (ruta === '/api/estado' || ruta === '/api/adb');
  const enviar = cuerpo => {
    const opts = { host: '127.0.0.1', port: conf.puertoEstados, method: req.method, path: destino, headers };
    if (cuerpo) { opts.headers['content-length'] = cuerpo.length; delete opts.headers['transfer-encoding']; }
    const p = http.request(opts, r => {
      if (filtrarRespuesta) return responderPerfilEstados(res, r, perfilId, ruta);
      const h = { ...r.headers };
      if (typeof h.location === 'string' && h.location.startsWith('/')) h.location = '/estados' + h.location;
      res.writeHead(r.statusCode || 502, h);
      r.pipe(res);
    });
    p.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Los estados se están iniciando. Probá de nuevo en unos segundos.'); });
    if (cuerpo) p.end(cuerpo); else req.pipe(p);
  };
  if (perfilId && /^\/api\//.test(ruta) && (req.method === 'GET' || req.method === 'HEAD')) {
    if (!validarAccionEstados(req, res, new URL(destino, 'http://local'), perfilId, {})) return;
    return enviar();
  }
  const jsonBody = String(req.headers['content-type'] || '').includes('application/json');
  const rutasConCelularEnJson = new Set([
    '/api/adb/asignar', '/api/adb/enviar', '/api/adb/vaciar', '/api/adb/abrir', '/api/adb/whatsapp',
    '/api/cel/borrar', '/api/cel/carpeta', '/api/cel/compartir',
    '/api/plan/generar', '/api/plan/cambiar', '/api/plan/rehacer', '/api/plan/poner', '/api/plan/marcar',
  ]);
  const sensible = !!perfilId && jsonBody && rutasConCelularEnJson.has(ruta);
  if (!sensible) {
    if (perfilId && !jsonBody && (rutasConCelularEnJson.has(ruta) || /^\/api\/plan\//.test(ruta))) return bloquearEstados(res, 'No se pudo leer la operación solicitada.');
    if (perfilId && ruta === '/api/plan/marcar') return bloquearEstados(res);
    if (perfilId && /^\/api\/(?:adb|cel)(?:\/|$)/.test(ruta)) {
      if (/^\/api\/cel\/(?:subir)$/.test(ruta) && validarAccionEstados(req, res, new URL(destino, 'http://local'), perfilId, {})) return enviar();
      return bloquearEstados(res);
    }
    return enviar();
  }
  const partes = [];
  let tam = 0;
  let grande = false;
  req.on('data', parte => {
    tam += parte.length;
    if (tam > 64 * 1024) { grande = true; partes.length = 0; return; }
    if (grande) return;
    partes.push(parte);
  });
  req.on('end', () => {
    if (grande) return bloquearEstados(res, 'La operación es demasiado grande.');
    const cuerpo = Buffer.concat(partes);
    let body = {};
    try { if (String(req.headers['content-type'] || '').includes('application/json') && cuerpo.length) body = JSON.parse(cuerpo.toString('utf8')); }
    catch { return bloquearEstados(res, 'No se pudo leer la operación solicitada.'); }
    if (!validarAccionEstados(req, res, new URL(destino, 'http://local'), perfilId, body)) return;
    enviar(ruta === '/api/plan/generar' ? Buffer.from(JSON.stringify(body)) : cuerpo);
  });
}

let enlaceInternet = '';
function iniciarTunel() {
  if (!conf.tunel) return;
  if (!fs.existsSync(CLOUDFLARED)) { log('Sin túnel a internet: falta bin/cloudflared.exe'); return; }
  vigilar('tunel', () => {
    enlaceInternet = '';
    const p = spawn(CLOUDFLARED, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${conf.puertoPublico}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const leer = d => {
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(String(d));
      if (m && m[0] !== enlaceInternet) { enlaceInternet = m[0]; log('Dirección de internet:', enlaceInternet); }
    };
    p.stdout.on('data', leer);
    p.stderr.on('data', leer);
    p.on('exit', () => { enlaceInternet = ''; });
    return p;
  });
}

// ---------------------------------------------------------------- utilidades HTTP
const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function json(res, codigo, obj, extra = {}) {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(obj));
}
function estatico(res, archivo) {
  const real = path.resolve(PAGINA, archivo);
  if (!real.startsWith(PAGINA + path.sep) || !fs.existsSync(real)) { res.writeHead(404); return res.end('No existe'); }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(real)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(real).pipe(res);
}
async function leerJson(req) {
  const partes = [];
  let tam = 0;
  for await (const ch of req) { tam += ch.length; if (tam > 64 * 1024) throw new Error('Pedido demasiado grande'); partes.push(ch); }
  return tam ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {};
}
function cookies(req) {
  const out = {};
  for (const par of String(req.headers.cookie || '').split(';')) {
    const i = par.indexOf('=');
    if (i > 0) out[par.slice(0, i).trim()] = decodeURIComponent(par.slice(i + 1).trim());
  }
  return out;
}
function igualSeguro(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// Desde esta misma PC no hace falta la clave (el panel del encargado ya está abierto acá). Lo que entra por el
// túnel también llega desde 127.0.0.1, pero con cabeceras de reenvío: eso sí pide clave. Y una página de afuera
// abierta en el navegador de esta PC manda su propio Origin: también pide clave.
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const REENVIO = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'cf-ray', 'tailscale-user-login'];
function desdeEstaPC(req) {
  const ip = String(req.socket.remoteAddress || '');
  if (!(ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1')) return false;
  if (REENVIO.some(h => h in req.headers)) return false;
  if (!LOCAL.test(String(req.headers.host || ''))) return false;
  const origen = req.headers.origin;
  if (origen === undefined) return true;
  try { return LOCAL.test(new URL(origen).host); } catch { return false; }
}
function identidadAutorizada(req, url) {
  const cs = cookies(req);
  if (url.searchParams.has('k')) {
    const idEnlace = url.searchParams.get('p');
    if (idEnlace) {
      const perfilEnlace = perfilPorId(idEnlace);
      return perfilEnlace && igualSeguro(url.searchParams.get('k'), perfilEnlace.token)
        ? { perfilId: perfilEnlace.id, perfil: perfilEnlace, token: perfilEnlace.token }
        : null;
    }
    return igualSeguro(url.searchParams.get('k'), conf.clave) ? { global: true } : null;
  }
  const perfilActivoPresente = Object.prototype.hasOwnProperty.call(cs, 'ncp_active');
  const modoPerfilPresente = Object.prototype.hasOwnProperty.call(cs, 'ncp_mode');
  if (modoPerfilPresente && cs.ncp_mode !== 'perfil') return null;
  const modoGlobalPresente = Object.prototype.hasOwnProperty.call(cs, 'nc_mode');
  if (modoGlobalPresente && cs.nc_mode !== 'global') return null;
  const cookiesPerfil = Object.keys(cs).filter(nombre => nombre.startsWith('ncp_') && nombre !== 'ncp_active' && nombre !== 'ncp_mode');
  if (modoGlobalPresente && (perfilActivoPresente || modoPerfilPresente || cookiesPerfil.length)) return null;
  if (perfilActivoPresente) {
    const perfil = perfilPorId(cs.ncp_active);
    if (!perfil || (url.searchParams.has('p') && url.searchParams.get('p') !== perfil.id)) return null;
    return igualSeguro(cs[cookiePerfil(perfil.id)], perfil.token) ? { perfilId: perfil.id, perfil } : null;
  }
  if (cookiesPerfil.length) {
    // Sin selector activo solo se acepta una única cookie de oficina válida. No elegir otra oficina
    // ni caer a la sesión global si quedaron cookies mezcladas o vencidas.
    if (cookiesPerfil.length !== 1) return null;
    const nombreCookie = cookiesPerfil[0];
    const perfil = conf.perfiles.find(p => cookiePerfil(p.id) === nombreCookie);
    if (!perfil || (url.searchParams.has('p') && url.searchParams.get('p') !== perfil.id)) return null;
    return igualSeguro(cs[nombreCookie], perfil.token) ? { perfilId: perfil.id, perfil } : null;
  }
  if (url.searchParams.has('p')) return null;
  if (modoPerfilPresente) return null;
  if (desdeEstaPC(req)) return { global: true };
  if (cs.nc_mode === 'global' && igualSeguro(cs.nc, conf.clave)) return { global: true };
  return null;
}
function pertenecePerfil(serial, perfilId) {
  return !perfilId || serialesPerfil(perfilId).has(String(serial || ''));
}
function puedeAbrirPantalla(url, perfilId) {
  if (!perfilId) return true;
  const action = String(url.searchParams.get('action') || '').toLowerCase();
  if (['goog-device-list', 'appl-device-list', 'list-hosts'].includes(action)) return false;
  const selectores = ['udid', 'serial', 'device'].map(k => url.searchParams.get(k)).filter(Boolean);
  if (['proxy-adb', 'proxy-ws', 'stream', 'stream-qvh', 'stream-mjpeg', 'shell', 'devtools', 'multiplex', 'list-files'].includes(action) && !selectores.length) return false;
  return selectores.every(s => pertenecePerfil(s, perfilId));
}
// El ID de línea identifica un slot persistente de la galería. Se conserva el mapa por perfil para
// que dos oficinas no puedan operar sobre un ID que solo apareció en la respuesta de la otra.
const lineasEstados = new Map();
function responderPerfilEstados(res, r, perfilId, ruta) {
  const partes = [];
  r.on('data', c => partes.push(c));
  r.on('end', () => {
    const bytes = Buffer.concat(partes);
    let texto = bytes.toString('utf8');
    try {
      const datos = JSON.parse(texto);
      const permitidos = serialesPerfil(perfilId);
      if (ruta === '/api/estado' && datos?.config && Array.isArray(datos.config.lineas)) {
        const lineas = datos.config.lineas.filter(l => l.serial && permitidos.has(String(l.serial)) && l.id != null);
        const mapa = new Map(lineas.map(l => [String(l.id), String(l.serial)]));
        lineasEstados.set(perfilId, mapa);
        const ids = new Set(mapa.keys());
        datos.config.lineas = lineas;
        if (datos.plan && typeof datos.plan === 'object') {
          for (const id of Object.keys(datos.plan)) if (!ids.has(id)) delete datos.plan[id];
        }
        if (datos.resumen?.porLinea && typeof datos.resumen.porLinea === 'object') {
          for (const id of Object.keys(datos.resumen.porLinea)) if (!ids.has(id)) delete datos.resumen.porLinea[id];
        }
        if (Array.isArray(datos.carpetas)) {
          for (const carpeta of datos.carpetas) if (Array.isArray(carpeta.lineas)) carpeta.lineas = carpeta.lineas.filter(id => ids.has(String(id)));
        }
        delete datos.clave; delete datos.red; delete datos.datos; delete datos.sync;
        datos.encargado = false;
      } else if (ruta === '/api/adb' && Array.isArray(datos.dispositivos)) {
        datos.dispositivos = datos.dispositivos.filter(d => permitidos.has(d.serial));
      }
      texto = JSON.stringify(datos);
    } catch { /* conserva la respuesta si no era JSON */ }
    const headers = { ...r.headers };
    for (const h of ['content-length', 'content-encoding', 'etag']) delete headers[h];
    headers['content-length'] = Buffer.byteLength(texto);
    res.writeHead(r.statusCode || 502, headers);
    res.end(texto);
  });
}
function bloquearEstados(res, mensaje = 'Esa acción solo está disponible para celulares asignados a esta oficina.') {
  json(res, 403, { error: mensaje });
}
function validarAccionEstados(req, res, url, perfilId, body) {
  if (!perfilId) return true;
  const ruta = url.pathname.replace(/^\/estados/, '') || '/';
  const permitido = serial => !!serial && pertenecePerfil(serial, perfilId);
  const lineas = lineasEstados.get(perfilId) || new Map();
  const idsVigentes = new Set([...lineas].filter(([, serial]) => permitido(serial)).map(([id]) => id));
  const lineaPermitida = id => !!id && idsVigentes.has(String(id));
  if (ruta === '/api/config') return bloquearEstados(res, 'La configuración general la cambia el encargado desde su PC.'), false;
  if (ruta === '/api/adb/reverse' || ruta === '/api/sistema/reescanear' || ruta === '/api/sistema/reiniciar') return bloquearEstados(res), false;
  if (ruta === '/api/adb' && req.method === 'GET') return true;
  if (ruta === '/api/estado' && req.method === 'GET') return true;
  if (ruta === '/api/adb/asignar') {
    return bloquearEstados(res, 'La asignación de celulares a líneas se hace desde la PC del encargado.'), false;
  }
  if (ruta === '/api/plan/generar') {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return bloquearEstados(res, 'No se pudo leer la operación solicitada.'), false;
    if (!idsVigentes.size) return bloquearEstados(res, 'Esta oficina todavía no tiene líneas de Estados asignadas.'), false;
    const solicitadas = Array.isArray(body?.lineas) ? [...new Set(body.lineas.map(String))] : [];
    if (solicitadas.some(id => !lineaPermitida(id))) return bloquearEstados(res), false;
    body.lineas = solicitadas.length ? solicitadas : [...idsVigentes];
    return true;
  }
  if (['/api/adb/enviar', '/api/plan/cambiar', '/api/plan/rehacer', '/api/plan/poner', '/api/plan/marcar'].includes(ruta)) {
    const linea = String(body?.linea || '');
    if (!lineaPermitida(linea)) return bloquearEstados(res), false;
    if (ruta === '/api/adb/enviar') {
      const serial = String(body?.serial || lineas.get(linea) || '').trim();
      if (!permitido(serial) || serial !== lineas.get(linea)) return bloquearEstados(res), false;
    }
    return true;
  }
  if (/^\/api\/(?:adb\/(?:vaciar|abrir|whatsapp)|cel\/(?:info|archivos|bajar|subir|borrar|carpeta|compartir))$/.test(ruta)) {
    const serial = String(body?.serial || url.searchParams.get('serial') || '').trim();
    if (!permitido(serial)) return bloquearEstados(res), false;
    return true;
  }
  const lineaUrl = url.searchParams.get('linea');
  if (lineaUrl && !lineaPermitida(lineaUrl)) return bloquearEstados(res), false;
  const serialesUrl = ['serial', 'udid', 'device'].map(k => url.searchParams.get(k)).filter(Boolean);
  if (!serialesUrl.every(permitido)) return bloquearEstados(res), false;
  if (/^\/api\/(?:adb|cel)(?:\/|$)/.test(ruta)) return bloquearEstados(res), false;
  return true;
}
const esHttps = req => String(req.headers['x-forwarded-proto'] || '').includes('https');

function direccionesRed() {
  const out = [];
  for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
    for (const i of lista || []) {
      if (i.family !== 'IPv4' || i.internal) continue;
      const [a, b] = i.address.split('.').map(Number);
      const tailscale = a === 100 && b >= 64 && b <= 127;
      out.push({ interfaz: nombre, ip: i.address, tipo: tailscale ? 'tailscale' : 'red' });
    }
  }
  return out;
}
function enlaces(clave = conf.clave, idPerfil = '') {
  const out = [];
  const credenciales = idPerfil ? `p=${encodeURIComponent(idPerfil)}&k=${encodeURIComponent(clave)}` : `k=${encodeURIComponent(clave)}`;
  if (enlaceInternet) out.push({ tipo: 'internet', url: `${enlaceInternet}/?${credenciales}` });
  for (const d of direccionesRed()) out.push({ tipo: d.tipo, interfaz: d.interfaz, url: `http://${d.ip}:${conf.puertoPublico}/?${credenciales}` });
  return out;
}
function perfilesParaPanel() {
  return conf.perfiles.map(p => ({
    id: p.id,
    nombre: p.nombre,
    cantidad: serialesPerfil(p.id).size,
    enlaces: enlaces(p.token, p.id),
  }));
}
function direccionAdbValida(dir) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(String(dir || ''));
  if (!m) return false;
  const octetos = m[1].split('.').map(Number), puerto = Number(m[2]);
  return octetos.every(n => n >= 0 && n <= 255) && puerto >= 1 && puerto <= 65535;
}

// Reenvía un pedido HTTP a las pantallas (ws-scrcpy), tal cual.
function reenviar(req, res) {
  const headers = { ...req.headers, host: `127.0.0.1:${conf.puertoPantallas}` };
  const p = http.request({ host: '127.0.0.1', port: conf.puertoPantallas, method: req.method, path: req.url, headers }, r => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  p.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); } res.end('Las pantallas se están iniciando. Probá de nuevo en unos segundos.'); });
  req.pipe(p);
}

// Reenvía una conexión WebSocket a las pantallas.
function reenviarWs(req, socket, cabeza) {
  const destino = net.connect(conf.puertoPantallas, '127.0.0.1', () => {
    const lineas = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      lineas.push(`${k}: ${/^host$/i.test(k) ? `127.0.0.1:${conf.puertoPantallas}` : req.rawHeaders[i + 1]}`);
    }
    destino.write(lineas.join('\r\n') + '\r\n\r\n');
    if (cabeza && cabeza.length) destino.write(cabeza);
    destino.pipe(socket);
    socket.pipe(destino);
  });
  const cerrar = () => { socket.destroy(); destino.destroy(); };
  destino.on('error', cerrar);
  socket.on('error', cerrar);
}

// ---------------------------------------------------------------- portero (lo que ven los operadores)
const portero = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.searchParams.has('k')) {
      const identidad = identidadAutorizada(req, url);
      if (!identidad) return sinPermiso(res);
      url.searchParams.delete('k');
      url.searchParams.delete('p');
      const prefijoCookie = `; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${esHttps(req) ? '; Secure' : ''}`;
      const limpiarCookiesPerfil = Object.keys(cookies(req))
        .filter(nombre => nombre.startsWith('ncp_') && nombre !== 'ncp_active' && nombre !== 'ncp_mode' && nombre !== cookiePerfil(identidad.perfilId || '') && /^[A-Za-z0-9_-]+$/.test(nombre))
        .map(nombre => `${nombre}=${prefijoCookie}`);
      const cookiesSesion = identidad.perfilId
        ? [
          `${cookiePerfil(identidad.perfilId)}=${encodeURIComponent(identidad.token || identidad.perfil.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${esHttps(req) ? '; Secure' : ''}`,
          `ncp_active=${encodeURIComponent(identidad.perfilId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${esHttps(req) ? '; Secure' : ''}`,
          `ncp_mode=perfil; Path=/; HttpOnly; SameSite=Lax; Max-Age=315360000${esHttps(req) ? '; Secure' : ''}`,
          `nc=${prefijoCookie}`,
          `nc_mode=${prefijoCookie}`,
          ...limpiarCookiesPerfil,
        ]
        : [
          `nc=${encodeURIComponent(conf.clave)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${esHttps(req) ? '; Secure' : ''}`,
          `nc_mode=global; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${esHttps(req) ? '; Secure' : ''}`,
          `ncp_active=${prefijoCookie}`,
          ...Object.keys(cookies(req)).filter(nombre => nombre.startsWith('ncp_') && nombre !== 'ncp_active' && /^[A-Za-z0-9_-]+$/.test(nombre)).map(nombre => `${nombre}=${prefijoCookie}`),
        ];
      res.writeHead(302, { 'Set-Cookie': cookiesSesion, Location: url.pathname + (url.search || '') + (url.hash || '') });
      return res.end();
    }
    const identidad = identidadAutorizada(req, url);
    if (!identidad) return sinPermiso(res);
    if (url.pathname === '/' || url.pathname === '/index.html') return estatico(res, 'index.html');
    if (url.pathname.startsWith('/pagina/')) return estatico(res, url.pathname.slice('/pagina/'.length));
    if (url.pathname === '/api/celulares') {
      const celulares = listaPublica().filter(c => pertenecePerfil(c.serial, identidad.perfilId));
      // El operador ve el nombre de su oficina (el perfil), no el de la PC del encargado.
      return json(res, 200, { oficina: identidad.perfil?.nombre || os.hostname(), version: VERSION, celulares, leido: ultimaLectura });
    }
    if (url.pathname.startsWith('/pantalla/')) {
      if (!puedeAbrirPantalla(url, identidad.perfilId)) return json(res, 403, { error: 'Ese celular no está asignado a esta oficina.' });
      return reenviar(req, res);
    }
    if (url.pathname === '/estados') { res.writeHead(302, { Location: '/estados/' }); return res.end(); }
    if (url.pathname.startsWith('/estados/')) return reenviarEstados(req, res, identidad.perfilId);
    // Abrir una app en el celular: WhatsApp o una billetera (la pantalla la abre la página, en el mismo clic).
    // /api/whatsapp queda por los NODO que todavía lo llaman así.
    if (req.method === 'POST' && (url.pathname === '/api/app' || url.pathname === '/api/whatsapp')) {
      const b = await leerJson(req);
      const app = url.pathname === '/api/whatsapp' ? 'whatsapp' : String(b.app || '');
      if (app !== 'billetera' && !Object.prototype.hasOwnProperty.call(adb.APPS, app)) return json(res, 400, { error: 'Esa aplicación no se puede abrir desde acá' });
      const c = listaPublica().find(x => x.serial === String(b.serial || ''));
      if (!c || !c.conectado || !pertenecePerfil(c.serial, identidad.perfilId)) return json(res, 409, { error: 'Ese celular no está asignado o no está conectado a esta PC' });
      try {
        const r = await adb.abrirApp(rutaAdb, c.serial, app);
        return json(res, 200, { ok: true, paquete: r.paquete, app: r.app, nombre: r.nombre });
      } catch (e) {
        log('abrir app', app, c.serial, e.message);
        return json(res, 409, { error: /^Este celular no tiene/.test(e.message) ? e.message : 'No se pudo abrir la aplicación en el celular' });
      }
    }
    res.writeHead(404); res.end('No existe');
  } catch (e) { log('portero:', e.message); if (!res.headersSent) json(res, 500, { error: 'Algo falló' }); }
});
portero.on('upgrade', (req, socket, cabeza) => {
  const url = new URL(req.url, 'http://x');
  const identidad = identidadAutorizada(req, url);
  if (!identidad || !url.pathname.startsWith('/pantalla/')) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
  if (!puedeAbrirPantalla(url, identidad.perfilId)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  reenviarWs(req, socket, cabeza);
});
function sinPermiso(res) {
  res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font-family:system-ui;background:#111;color:#ddd;display:grid;place-items:center;height:100vh;margin:0"><p>Este enlace no sirve o cambió. Pedile el enlace nuevo al encargado.</p></body>');
}

// ---------------------------------------------------------------- panel del encargado (solo esta PC)
const panel = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/encargado')) return estatico(res, 'encargado.html');
    if (req.method === 'GET' && url.pathname.startsWith('/pagina/')) return estatico(res, url.pathname.slice('/pagina/'.length));
    if (req.method === 'GET' && url.pathname === '/api/estado') {
      const celulares = listaPublica().map(c => ({ ...c, perfilId: conf.asignaciones[c.serial] || '' }));
      return json(res, 200, {
        version: VERSION, oficina: os.hostname(), adb: rutaAdb, enlaces: enlaces(), perfiles: perfilesParaPanel(), asignaciones: { ...conf.asignaciones },
        tunel: { activo: !!enlaceInternet, disponible: fs.existsSync(CLOUDFLARED) && conf.tunel },
        pantallas: { activo: !!hijos.pantallas?.proc },
        celulares,
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/perfil') {
      const b = await leerJson(req);
      const nombre = String(b.nombre || '').trim().slice(0, 40);
      if (!nombre) return json(res, 400, { error: 'Escribí el nombre de la oficina.' });
      if (conf.perfiles.length >= 30) return json(res, 400, { error: 'Ya hay 30 perfiles. Eliminá uno para agregar otra oficina.' });
      const primerPerfil = conf.perfiles.length === 0;
      const id = idPerfilNuevo();
      conf.perfiles.push({ id, nombre, token: nuevaClave() });
      if (primerPerfil) for (const c of listaPublica()) conf.asignaciones[c.serial] = id;
      guardar();
      log(`Perfil creado: ${nombre}`);
      return json(res, 200, { ok: true, id });
    }
    if (req.method === 'POST' && url.pathname === '/api/perfil/renovar') {
      const b = await leerJson(req);
      const perfil = perfilPorId(String(b.id || ''));
      if (!perfil) return json(res, 404, { error: 'No se encontró esa oficina.' });
      perfil.token = nuevaClave(); guardar();
      log(`Enlace renovado para ${perfil.nombre}`);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/perfil/eliminar') {
      const b = await leerJson(req);
      if (conf.perfiles.length <= 1) return json(res, 400, { error: 'Dejá al menos un perfil de oficina.' });
      const id = String(b.id || '');
      const perfil = perfilPorId(id);
      if (!perfil) return json(res, 404, { error: 'No se encontró esa oficina.' });
      conf.perfiles = conf.perfiles.filter(p => p.id !== id);
      for (const [serial, asignado] of Object.entries(conf.asignaciones)) if (asignado === id) {
        delete conf.asignaciones[serial];
        if (!conf.nombres[serial]) conf.nombres[serial] = serial;
      }
      guardar();
      log(`Perfil eliminado: ${perfil.nombre}; sus celulares quedaron sin asignar`);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/asignacion') {
      const b = await leerJson(req);
      const serial = String(b.serial || '').trim();
      if (!serial || serial.length > 128 || /[\r\n\0]/.test(serial)) return json(res, 400, { error: 'No se reconoció ese celular.' });
      if (!listaPublica().some(c => c.serial === serial)) return json(res, 404, { error: 'Ese celular ya no aparece en la lista.' });
      const id = String(b.perfilId || '');
      if (id && !perfilPorId(id)) return json(res, 400, { error: 'Elegí una oficina válida.' });
      if (id) conf.asignaciones[serial] = id; else delete conf.asignaciones[serial];
      guardar();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/celular') {
      const b = await leerJson(req);
      const serial = String(b.serial || '').trim();
      if (!serial) return json(res, 400, { error: 'Falta el celular' });
      if (typeof b.nombre === 'string') { const n = b.nombre.trim().slice(0, 40); if (n) conf.nombres[serial] = n; else delete conf.nombres[serial]; }
      if (typeof b.marca === 'string') { if (['principal', 'billetera', 'principal+billetera'].includes(b.marca)) conf.marcas[serial] = b.marca; else delete conf.marcas[serial]; }
      if (b.olvidar) { conf.inalambricos = conf.inalambricos.filter(s => s !== serial); delete conf.nombres[serial]; delete conf.marcas[serial]; delete conf.asignaciones[serial]; }
      guardar();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/reconectar') { await leerCelulares(); return json(res, 200, { resultados: await reconectarCaidos() }); }
    if (req.method === 'POST' && url.pathname === '/api/conectar') {
      const b = await leerJson(req);
      const dir = String(b.direccion || '').trim();
      if (!rutaAdb) return json(res, 503, { error: 'No encontré ADB en esta PC.' });
      if (!direccionAdbValida(dir)) return json(res, 400, { error: 'Escribí una dirección válida, por ejemplo 192.168.1.20:5555.' });
      const r = await adb.ejecutar(rutaAdb, ['connect', dir], 15000);
      const ok = /connected to/i.test(r.salida) && !/failed|unable/i.test(r.salida);
      if (ok && !conf.inalambricos.includes(dir)) { conf.inalambricos.push(dir); guardar(); }
      await leerCelulares();
      return json(res, ok ? 200 : 400, ok ? { ok: true } : { error: 'No se pudo conectar: ' + (r.salida.trim() || r.error) });
    }
    if (req.method === 'POST' && url.pathname === '/api/emparejar') {
      const b = await leerJson(req);
      const dir = String(b.direccion || '').trim();
      const codigo = String(b.codigo || '').trim();
      const puertoDepuracion = String(b.puertoDepuracion || '').trim();
      if (!rutaAdb) return json(res, 503, { error: 'No encontré ADB en esta PC.' });
      if (!direccionAdbValida(dir)) return json(res, 400, { error: 'Escribí la dirección y el puerto que muestra “Emparejar dispositivo con código”.' });
      if (!/^\d{6}$/.test(codigo)) return json(res, 400, { error: 'El código de emparejamiento debe tener seis números.' });
      if (puertoDepuracion && !/^\d{1,5}$/.test(puertoDepuracion)) return json(res, 400, { error: 'El puerto de depuración debe ser un número.' });
      const puerto = Number(puertoDepuracion);
      if (puertoDepuracion && (puerto < 1 || puerto > 65535)) return json(res, 400, { error: 'El puerto debe estar entre 1 y 65535.' });
      const host = dir.slice(0, dir.lastIndexOf(':'));
      const antes = new Set(ultimos.map(d => d.serial));
      const par = await adb.ejecutar(rutaAdb, ['pair', dir, codigo], 30000);
      const salidaEmparejar = `${par.salida}\n${par.error}`;
      const emparejado = par.ok && /(successfully paired|paired to|pairing successful|paired successfully)/i.test(salidaEmparejar) && !/failed|unable/i.test(salidaEmparejar);
      if (!emparejado) return json(res, 400, { error: 'No se pudo emparejar. Revisá la dirección, el puerto y el código que muestra el celular.' });
      let conectado = false;
      let direccionConexion = '';
      if (puertoDepuracion) {
        direccionConexion = `${host}:${puerto}`;
        const con = await adb.ejecutar(rutaAdb, ['connect', direccionConexion], 15000);
        conectado = con.ok && /connected to/i.test(con.salida) && !/failed|unable/i.test(con.salida);
        if (conectado && !conf.inalambricos.includes(direccionConexion)) conf.inalambricos.push(direccionConexion);
      }
      await leerCelulares();
      if (conectado) guardar();
      const nuevo = ultimos.some(d => d.estado === 'device' && !antes.has(d.serial));
      const encontrado = nuevo || ultimos.some(d => d.estado === 'device' && d.serial.startsWith(host + ':'));
      const mensaje = conectado ? 'Celular emparejado y conectado por Wi-Fi.'
        : encontrado ? 'Celular emparejado y detectado.'
          : 'Emparejado. Si todavía no aparece conectado, ingresá el puerto de Depuración inalámbrica y tocá Conectar depuración inalámbrica.';
      return json(res, 200, { ok: true, emparejado: true, conectado, encontrado, mensaje });
    }
    if (req.method === 'POST' && url.pathname === '/api/clave/nueva') {
      conf.clave = nuevaClave(); guardar();
      log('Clave cambiada: los enlaces viejos dejan de servir');
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/apagar') {
      json(res, 200, { ok: true });
      log('Apagado pedido desde esta PC');
      setTimeout(() => { detenerTodo(); process.exit(0); }, 300);
      return;
    }
    // El panel también puede ver las pantallas, sin clave porque es esta misma PC.
    if (url.pathname.startsWith('/pantalla/')) return reenviar(req, res);
    res.writeHead(404); res.end('No existe');
  } catch (e) { log('panel:', e.message); if (!res.headersSent) json(res, 500, { error: e.message }); }
});
panel.on('upgrade', (req, socket, cabeza) => {
  if (!new URL(req.url, 'http://x').pathname.startsWith('/pantalla/')) { socket.destroy(); return; }
  reenviarWs(req, socket, cabeza);
});

// ---------------------------------------------------------------- arranque
function escuchar(servidor, puerto, host, nombre) {
  return new Promise((ok, mal) => {
    servidor.once('error', e => mal(new Error(e.code === 'EADDRINUSE' ? `El puerto ${puerto} (${nombre}) está ocupado. ¿Ya está abierto NODO Celulares?` : e.message)));
    servidor.listen(puerto, host, ok);
  });
}

async function arrancar() {
  log(`NODO Celulares ${VERSION} — datos en ${DATOS}`);
  await escuchar(panel, conf.puertoAdmin, '127.0.0.1', 'panel');
  // NC_HOST sólo para pruebas en esta PC (127.0.0.1); de verdad escucha en todas las redes, Tailscale incluida.
  await escuchar(portero, conf.puertoPublico, process.env.NC_HOST || '0.0.0.0', 'portero');
  const a = buscarAdb();
  if (a) {
    log('ADB:', a.ruta, `(${a.origen})`);
    await adb.ejecutar(a.ruta, ['start-server'], 20000);
  } else log('No encontré adb.exe: instalá Vysor o las platform-tools de Android');
  await leerCelulares();
  asegurarPerfiles();
  iniciarPantallas();
  iniciarEstados();
  iniciarTunel();
  setInterval(() => leerCelulares().catch(() => {}), 3000);   // un celular que vuelve se ve en segundos
  setInterval(() => reconectarCaidos().catch(() => {}), 30000);
  log(`Panel del encargado: http://127.0.0.1:${conf.puertoAdmin}/`);
}

function detenerTodo() {
  for (const h of Object.values(hijos)) { h.detenido = true; try { h.proc?.kill(); } catch { /* ya cerrado */ } }
}
process.on('SIGINT', () => { detenerTodo(); process.exit(0); });
process.on('SIGTERM', () => { detenerTodo(); process.exit(0); });
process.on('exit', detenerTodo);
process.on('uncaughtException', e => log('Error inesperado:', e.stack || e.message));

arrancar().catch(e => { log(e.message); detenerTodo(); process.exit(2); });
