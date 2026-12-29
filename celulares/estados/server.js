'use strict';
/*
 * Galería de Estados — servidor local, sin dependencias (solo Node.js 18+ o el Node de Electron).
 *
 *  - Guarda las fotos en data/fotos/<carpeta>/ (también se pueden copiar ahí desde el Explorador).
 *  - Arma la rotación de flyers por día y turno sin repetir de más (lib/rotacion.js).
 *  - Copia los flyers directo a la galería de cada celular por ADB, el mismo que usa Vysor (lib/adb.js).
 *  - Sin cuentas: la PC entra directo, los celulares por USB también (adb reverse) y los demás
 *    se vinculan una sola vez con el link de la oficina; cada uno se puede revocar.
 *  - Una PC puede hacer de "central" y compartir carpetas con las otras oficinas.
 *  - Adentro de NODO operativo (NC_MODO=nodo; Juan, 29/12) corre en la PC del operador y sin ADB: los celulares son
 *    los del enlace de siempre (:8000) y cada uno recibe los flyers en su navegador (public/en-el-celular.js).
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const rot = require('./lib/rotacion');
const adb = require('./lib/adb');
const zip = require('./lib/zip');

const VERSION = '1.0.0';
const RAIZ = __dirname;
const DATA = path.resolve(process.env.GALERIA_DATOS || path.join(RAIZ, 'data'));
const DIR_FOTOS = path.join(DATA, 'fotos');
const DIR_MINIS = path.join(DATA, 'miniaturas');
const DIR_TMP = path.join(DATA, 'tmp');
const ARCH_DB = path.join(DATA, 'db.json');
const ARCH_LOG = path.join(DATA, 'registro.log');
const ARCH_PID = path.join(DATA, 'server.pid');
const ARCH_PUERTO = path.join(DATA, 'puerto.txt');
const DIR_PUBLIC = path.join(RAIZ, 'public');
const SUPERVISADO = process.env.GALERIA_SUPERVISADO === '1';
// En NODO entra sólo la ventana que abrió NODO, con la llave que le dio (otra página de esta PC no puede).
const EN_NODO = process.env.NC_MODO === 'nodo';
const LLAVE = process.env.NC_LLAVE || '';
const NO_EN_NODO = /^\/(?:vincular|sw\.js|api\/(?:adb|cel|dispositivos|clave|oficinas|compartida|yo)(?:\/.*)?|api\/sistema\/reiniciar)$/;
const MAX_SUBIDA = 1024 * 1024 * 1024;
// En NODO los flyers llegan por el menú Compartir de Android: otros formatos, o más de 50 MB, no pasan. Se frena al subirlos
// y no al publicar, porque si no la rotación los reparte y falla en cada celular.
const COMPARTIBLE = /\.(jpe?g|jfif|png|webp|gif|mp4|m4v|webm)$/i, MAX_COMPARTIR = 48e6;
const PREFIJO_ESPEJO = 'Central - ';

const TIPOS = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.heic': 'image/heic', '.heif': 'image/heif',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.3gp': 'video/3gpp',
};
const TIPO_A_EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/3gpp': '.3gp',
};
const ESTATICOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/telefonos.js': ['telefonos.js', 'text/javascript; charset=utf-8'],
  '/en-el-celular.js': ['en-el-celular.js', 'text/javascript; charset=utf-8'],
  '/estilo.css': ['estilo.css', 'text/css; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/icono.svg': ['icono.svg', 'image/svg+xml'],
  '/icono-192.png': ['icono-192.png', 'image/png'],
  '/icono-512.png': ['icono-512.png', 'image/png'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
};
const PUBLICOS = new Set(['/icono.svg', '/icono-192.png', '/icono-512.png', '/manifest.webmanifest', '/sw.js', '/api/ping', '/vincular']);

for (const d of [DATA, DIR_FOTOS, DIR_MINIS, DIR_TMP]) fs.mkdirSync(d, { recursive: true });

// ---------------------------------------------------------------- registro
const p2 = n => String(n).padStart(2, '0');
function marca() { const d = new Date(); return `${rot.fechaStr(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; }
function log(...a) {
  const linea = `[${marca()}] ` + a.map(x => x instanceof Error ? (x.stack || x.message) : typeof x === 'string' ? x : JSON.stringify(x)).join(' ');
  console.log(linea);
  try {
    const st = fs.statSync(ARCH_LOG, { throwIfNoEntry: false });
    if (st && st.size > 2 * 1024 * 1024) fs.renameSync(ARCH_LOG, ARCH_LOG + '.1');
    fs.appendFileSync(ARCH_LOG, linea + '\n');
  } catch { /* sin registro en disco */ }
}

// ---------------------------------------------------------------- base de datos (JSON)
const token = (n = 16) => crypto.randomBytes(n).toString('hex');
function genClave() { return crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toLowerCase(); }
function nuevoId() { return crypto.randomBytes(6).toString('base64').replace(/[^A-Za-z0-9]/g, 'x'); }
const PARA_REVISAR = 'Para revisar';
// Una carpeta que crea la oficina entra en rotación de entrada (para eso se suben los flyers).
// 'Para revisar' (lo que mandan los celulares) y las de la central no.
const carpetaDeOficina = nombre => carpetaNueva({ rot: nombre !== PARA_REVISAR && !String(nombre).startsWith(PREFIJO_ESPEJO) });
function carpetaNueva(extra = {}) { return { rot: false, dias: [], fechas: [], obligatoria: false, turnos: [], lineas: [], compartida: false, espejo: false, creada: Date.now(), ...extra }; }

function dbPorDefecto() {
  const cant = {};
  for (let d = 0; d < 7; d++) cant[d] = { manana: 3, tarde: 3, noche: 3 };
  return {
    version: 1,
    clave: genClave(),
    config: {
      nombre: '',
      puerto: 8787,
      requerirClave: true,
      soloApp: true,
      turnos: [
        { id: 'manana', nombre: 'Mañana', hora: '09:00' },
        { id: 'tarde', nombre: 'Tarde', hora: '14:00' },
        { id: 'noche', nombre: 'Noche', hora: '20:00' },
      ],
      cantidades: cant,
      lineas: [{ id: 'l1', nombre: 'Celular 1', serial: '' }],
      separacionHoras: 0,
      lineasComparten: false,
      horizonteDias: 7,
      carpetaCelular: '/sdcard/Pictures/Estados',
      limpiarAntesDeEnviar: true,
      borrarAlPublicar: true,
      autoEnviar: false,
      autoEnviarMinutos: 15,
      adbRuta: '',
      adbAutoReverse: true,
      paqueteWhatsapp: 'com.whatsapp',
      urlPublica: '',
      oficinasClave: '',
      central: { url: '', clave: '', minutos: 10 },
    },
    carpetas: { General: carpetaNueva({ rot: true }) },
    fotos: {},
    plan: {},
    dispositivos: {},
    ultimaGeneracion: null,
    ultimaSync: null,
  };
}

function cargarDb() {
  const base = dbPorDefecto();
  let datos = null;
  for (const f of [ARCH_DB, ARCH_DB + '.bak']) {
    if (!fs.existsSync(f)) continue;
    try {
      datos = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (f !== ARCH_DB) log('db.json no se pudo leer; usé la copia de respaldo db.json.bak');
      break;
    } catch (e) { log('No pude leer', f, e.message); }
  }
  if (!datos) return base;
  datos.config = { ...base.config, ...(datos.config || {}) };
  datos.config.central = { ...base.config.central, ...(datos.config.central || {}) };
  datos.carpetas ||= base.carpetas;
  for (const [k, c] of Object.entries(datos.carpetas)) datos.carpetas[k] = carpetaNueva(c);
  datos.fotos ||= {};
  datos.plan ||= {};
  datos.dispositivos ||= {};
  datos.clave ||= base.clave;
  return datos;
}

const db = cargarDb();
let tGuardar = null;
function guardar() { clearTimeout(tGuardar); tGuardar = setTimeout(guardarYa, 400); }
function guardarYa() {
  clearTimeout(tGuardar);
  tGuardar = null;
  const tmp = ARCH_DB + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  try { if (fs.existsSync(ARCH_DB)) fs.copyFileSync(ARCH_DB, ARCH_DB + '.bak'); } catch { /* sin respaldo esta vez */ }
  try { fs.renameSync(tmp, ARCH_DB); } catch { fs.copyFileSync(tmp, ARCH_DB); fs.rmSync(tmp, { force: true }); }
}
guardarYa();

// ---------------------------------------------------------------- utilidades
class ErrorHttp extends Error { constructor(codigo, msg) { super(msg); this.codigo = codigo; } }
const fallo = msg => new ErrorHttp(400, msg);
const ext = n => path.extname(String(n)).toLowerCase();
const tipoDe = n => (TIPOS[ext(n)] || '').startsWith('video/') ? 'video' : 'imagen';
const dirCarpeta = c => path.join(DIR_FOTOS, c);
const rutaFoto = f => path.join(DIR_FOTOS, f.carpeta, f.archivo);
const esEspejo = nombre => !!db.carpetas[nombre]?.espejo;

function limpiarNombreCarpeta(s) {
  s = String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 60);
  if (!s || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) return '';
  return s;
}
function limpiarNombreArchivo(s) {
  const e = ext(s);
  let base = path.basename(String(s), path.extname(String(s))).normalize('NFC')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80);
  if (!base) base = 'foto';
  return base + e;
}
function nombreLibreSync(dir, nombre) {
  const e = path.extname(nombre);
  const base = e ? nombre.slice(0, -e.length) : nombre;
  let cand = nombre, n = 0;
  while (fs.existsSync(path.join(dir, cand))) cand = `${base} (${++n})${e}`;
  return cand;
}
function carpetaExistente(nombre) {
  if (db.carpetas[nombre]) return nombre;
  const low = String(nombre).toLowerCase();
  return Object.keys(db.carpetas).find(k => k.toLowerCase() === low) || null;
}
function asegurarCarpeta(nombre) {
  const limpio = limpiarNombreCarpeta(nombre);
  if (!limpio) throw fallo('Nombre de carpeta inválido');
  const real = carpetaExistente(limpio) || limpio;
  db.carpetas[real] ||= carpetaDeOficina(real);
  fs.mkdirSync(dirCarpeta(real), { recursive: true });
  return real;
}

function json(res, codigo, obj) {
  const b = Buffer.from(JSON.stringify(obj));
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
async function leerJson(req, limite = 2 * 1024 * 1024) {
  const partes = [];
  let tam = 0;
  for await (const ch of req) {
    tam += ch.length;
    if (tam > limite) throw new ErrorHttp(413, 'Pedido demasiado grande');
    partes.push(ch);
  }
  if (!tam) return {};
  try { return JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { throw fallo('JSON inválido'); }
}

function recibirArchivo(req, destino, limite) {
  return new Promise((resolve, reject) => {
    const sha = crypto.createHash('sha1');
    let crc = 0, tam = 0, terminado = false;
    const ws = fs.createWriteStream(destino);
    const fin = err => { if (terminado) return; terminado = true; ws.destroy(); reject(err); };
    req.on('data', ch => {
      tam += ch.length;
      if (tam > limite) { req.unpipe(ws); req.resume(); fin(new ErrorHttp(413, 'Archivo demasiado grande')); return; }
      sha.update(ch);
      crc = zip.crc32(ch, crc);
    });
    req.on('close', () => { if (!req.complete) fin(new Error('Subida cancelada')); });
    req.on('error', fin);
    ws.on('error', fin);
    ws.on('finish', () => { if (!terminado) { terminado = true; resolve({ tam, crc, sha1: sha.digest('hex') }); } });
    req.pipe(ws);
  });
}

function hashArchivo(ruta) {
  return new Promise((resolve, reject) => {
    const sha = crypto.createHash('sha1');
    let crc = 0;
    fs.createReadStream(ruta)
      .on('data', ch => { sha.update(ch); crc = zip.crc32(ch, crc); })
      .on('error', reject)
      .on('end', () => resolve({ crc, sha1: sha.digest('hex') }));
  });
}

async function servirArchivo(req, res, ruta, tipo, op = {}) {
  const st = await fsp.stat(ruta).catch(() => null);
  if (!st || !st.isFile()) return noEncontrado(res);
  const h = { 'Content-Type': tipo, 'Accept-Ranges': 'bytes', 'Cache-Control': op.cache || 'no-cache', 'Last-Modified': st.mtime.toUTCString() };
  if (op.descargar) h['Content-Disposition'] = zip.disposicion('attachment', op.nombre || path.basename(ruta));
  if (op.extra) Object.assign(h, op.extra);
  let ini = 0, fin = st.size - 1, codigo = 200;
  const m = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if (m && st.size > 0) {
    if (m[1] === '') { ini = Math.max(0, st.size - Number(m[2] || 0)); }
    else { ini = Number(m[1]); if (m[2] !== '') fin = Math.min(Number(m[2]), st.size - 1); }
    if (ini > fin) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    h['Content-Range'] = `bytes ${ini}-${fin}/${st.size}`;
    codigo = 206;
  }
  h['Content-Length'] = st.size ? fin - ini + 1 : 0;
  res.writeHead(codigo, h);
  if (req.method === 'HEAD' || !st.size) return res.end();
  fs.createReadStream(ruta, { start: ini, end: fin }).on('error', () => res.destroy()).pipe(res);
}
function noEncontrado(res) { json(res, 404, { error: 'No encontrado' }); }

// Local = la propia PC o un celular por adb reverse. Lo que llega por un proxy local
// (tailscale serve, cloudflared) trae estas cabeceras y NO cuenta como local.
function esLocal(req) {
  const a = req.socket.remoteAddress || '';
  if (!(a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1')) return false;
  const h = req.headers;
  return !(h['x-forwarded-for'] || h.forwarded || h['x-real-ip'] || h['cf-connecting-ip'] || h['tailscale-user-login']);
}
const esMovilUA = req => /Android|iPhone|iPad|Mobile/i.test(String(req.headers['user-agent'] || ''));
function cookies(req) {
  const out = {};
  for (const p of String(req.headers.cookie || '').split(';')) {
    const i = p.indexOf('=');
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* cookie rota */ } }
  }
  return out;
}
function direccionesRed() {
  const out = [];
  for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
    for (const a of lista || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || a.address.startsWith('169.254.')) continue;
      const [x, y] = a.address.split('.').map(Number);
      out.push({ ip: a.address, interfaz: nombre, tipo: x === 100 && y >= 64 && y <= 127 ? 'tailscale' : 'lan' });
    }
  }
  return out;
}
function iguales(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------- dispositivos vinculados
function dispositivoDe(req) {
  const t = cookies(req).ge_d;
  const d = t && db.dispositivos[t];
  if (!d) return null;
  if (Date.now() - (d.visto || 0) > 5 * 60000) { d.visto = Date.now(); guardar(); }
  return { token: t, ...d };
}
function nombreSugerido(ua) {
  ua = String(ua || '');
  const m = /Android [\d.]+; ([^;)]+)/.exec(ua);
  if (m && m[1].trim() !== 'K') return m[1].trim().slice(0, 30);
  if (/Android/i.test(ua)) return 'Celular Android';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone';
  if (/Windows/i.test(ua)) return 'PC Windows';
  return 'Dispositivo';
}
function cookieDispositivo(t) { return `ge_d=${t}; Max-Age=315360000; Path=/; SameSite=Lax; HttpOnly`; }

// ---------------------------------------------------------------- fotos y carpetas
function fotoPublica(f) {
  return { id: f.id, carpeta: f.carpeta, archivo: f.archivo, nombre: f.nombre, tam: f.tam, subido: f.subido, tipo: f.tipo, w: f.w || 0, h: f.h || 0, thumb: f.thumb || 0, pausada: !!f.pausada, fija: !!f.fija, por: f.por || '' };
}

function moverFotos(ids, destinoNombre, { forzar = false } = {}) {
  const destino = asegurarCarpeta(destinoNombre);
  if (!forzar && esEspejo(destino)) throw fallo('Esa carpeta viene de la central; no se le pueden agregar fotos desde acá.');
  for (const id of ids) {
    const f = db.fotos[id];
    if (!f || f.carpeta === destino) continue;
    if (!forzar && esEspejo(f.carpeta)) throw fallo('Las fotos de la central no se mueven desde acá.');
    const nombre = nombreLibreSync(dirCarpeta(destino), f.archivo);
    try { fs.renameSync(rutaFoto(f), path.join(dirCarpeta(destino), nombre)); }
    catch (e) { log('No pude mover', f.archivo, e.message); continue; }
    f.carpeta = destino;
    f.archivo = nombre;
  }
}

function quitarDelPlanFuturo(ids) {
  const borrar = new Set(ids);
  const hoy = rot.fechaStr(new Date());
  for (const dias of Object.values(db.plan)) {
    for (const [fecha, slots] of Object.entries(dias)) {
      if (fecha < hoy) continue;
      for (const slot of Object.values(slots)) if (!rot.slotFijo(slot)) slot.fotos = (slot.fotos || []).filter(id => !borrar.has(id));
    }
  }
}

function borrarFotos(ids) {
  let n = 0;
  for (const id of ids) {
    const f = db.fotos[id];
    if (!f) continue;
    try { fs.rmSync(rutaFoto(f), { force: true }); } catch (e) { log('No pude borrar', f.archivo, e.message); continue; }
    fs.rm(path.join(DIR_MINIS, id + '.jpg'), { force: true }, () => {});
    delete db.fotos[id];
    n++;
  }
  quitarDelPlanFuturo(ids);
  return n;
}

function renombrarCarpeta(viejo, nuevoRaw) {
  const nuevo = limpiarNombreCarpeta(nuevoRaw);
  if (!nuevo) throw fallo('Nombre de carpeta inválido');
  if (nuevo === viejo) return viejo;
  const choca = carpetaExistente(nuevo);
  if (choca && choca !== viejo) throw fallo('Ya existe una carpeta con ese nombre');
  const a = dirCarpeta(viejo), b = dirCarpeta(nuevo);
  if (fs.existsSync(a)) fs.renameSync(a, b); else fs.mkdirSync(b, { recursive: true });
  db.carpetas[nuevo] = db.carpetas[viejo];
  delete db.carpetas[viejo];
  for (const f of Object.values(db.fotos)) if (f.carpeta === viejo) f.carpeta = nuevo;
  if (db.config.porDia) db.config.porDia.orden = db.config.porDia.orden.map(n => (n === viejo ? nuevo : n));
  return nuevo;
}

let escaneando = false;
async function reescanear() {
  if (escaneando) return { ocupado: true };
  escaneando = true;
  try {
    for (const e of await fsp.readdir(DIR_FOTOS, { withFileTypes: true })) {
      if (e.isFile() && TIPOS[ext(e.name)]) {
        const g = asegurarCarpeta('General');
        fs.renameSync(path.join(DIR_FOTOS, e.name), path.join(dirCarpeta(g), nombreLibreSync(dirCarpeta(g), e.name)));
      }
    }
    const porRuta = new Map(Object.values(db.fotos).map(f => [`${f.carpeta}/${f.archivo}`.toLowerCase(), f]));
    const vistos = new Set();
    const nuevos = [];
    const dirs = new Set();
    for (const d of await fsp.readdir(DIR_FOTOS, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const carpeta = d.name;
      dirs.add(carpeta.toLowerCase());
      const existente = carpetaExistente(carpeta);
      if (!existente) db.carpetas[carpeta] = carpetaDeOficina(carpeta);
      else if (existente !== carpeta) { db.carpetas[carpeta] = db.carpetas[existente]; delete db.carpetas[existente]; }
      for (const a of await fsp.readdir(dirCarpeta(carpeta), { withFileTypes: true })) {
        if (!a.isFile() || !TIPOS[ext(a.name)]) continue;
        const f = porRuta.get(`${carpeta}/${a.name}`.toLowerCase());
        if (f) { vistos.add(f.id); f.carpeta = carpeta; f.archivo = a.name; continue; }
        nuevos.push({ carpeta, archivo: a.name });
      }
    }
    const perdidosPorSha = new Map(Object.values(db.fotos).filter(f => !vistos.has(f.id) && f.sha1).map(f => [f.sha1, f]));
    const agregar = [];
    let movidas = 0;
    for (const n of nuevos) {
      const ruta = path.join(DIR_FOTOS, n.carpeta, n.archivo);
      let st, h;
      try { st = await fsp.stat(ruta); h = await hashArchivo(ruta); } catch (e) { log('No pude leer', ruta, e.message); continue; }
      const previo = perdidosPorSha.get(h.sha1);
      if (previo) { previo.carpeta = n.carpeta; previo.archivo = n.archivo; vistos.add(previo.id); perdidosPorSha.delete(h.sha1); movidas++; continue; }
      const id = nuevoId();
      agregar.push({ id, carpeta: n.carpeta, archivo: n.archivo, nombre: n.archivo, tam: st.size, crc: h.crc, sha1: h.sha1, subido: Math.round(st.mtimeMs) || Date.now(), tipo: tipoDe(n.archivo), w: 0, h: 0, thumb: 0, pausada: false, fija: false });
    }
    const quitar = Object.values(db.fotos).filter(f => !vistos.has(f.id)).map(f => f.id);
    for (const id of quitar) { fs.rm(path.join(DIR_MINIS, id + '.jpg'), { force: true }, () => {}); delete db.fotos[id]; }
    if (quitar.length) quitarDelPlanFuturo(quitar);
    for (const f of agregar) db.fotos[f.id] = f;
    for (const nombre of Object.keys(db.carpetas)) {
      if (!dirs.has(nombre.toLowerCase()) && !Object.values(db.fotos).some(f => f.carpeta === nombre)) delete db.carpetas[nombre];
    }
    if (!Object.keys(db.carpetas).length) asegurarCarpeta('General');
    guardar();
    const r = { agregadas: agregar.length, quitadas: quitar.length, movidas };
    if (agregar.length || quitar.length || movidas) log('Reescaneo:', r);
    return r;
  } finally { escaneando = false; }
}

// ---------------------------------------------------------------- plan
let tCompletar = null;
function programarCompletar() { clearTimeout(tCompletar); tCompletar = setTimeout(() => completarPlan('cambios'), 1500); }
// Fotos en rotación la última vez que se armó: si aparecen nuevas, se mezclan en los turnos que faltan.
let poolAnterior = null;
let tocabanAntes = null, estabanEn = null; // con una carpeta por día: si cambia a cuál le toca, o un flyer pasa a otra, se rearman los turnos que faltan
function idsEnPool() { return new Set(Object.values(db.fotos).filter(f => rot.enPool(db, f)).map(f => f.id)); }
function completarPlan(motivo, tambienAhora) {
  clearTimeout(tCompletar);
  tCompletar = null;
  try {
    const pool = idsEnPool();
    const hayNuevas = !!poolAnterior && [...pool].some(id => !poolAnterior.has(id));
    poolAnterior = pool;
    const tocan = rot.carpetasPorDia(db, rot.fechaStr(new Date()), db.config.horizonteDias || 7);
    const estan = db.config.porDia?.activa ? new Map([...pool].map(id => [id, db.fotos[id].carpeta])) : null;
    const otroOrden = (!!tocabanAntes && Object.entries(tocan).some(([f, c]) => f in tocabanAntes && tocabanAntes[f] !== c))
      || (!!estabanEn && !!estan && [...estan].some(([id, c]) => estabanEn.has(id) && estabanEn.get(id) !== c));
    tocabanAntes = tocan; estabanEn = estan;
    const r = rot.generar(db, { modo: hayNuevas || otroOrden || tambienAhora ? 'mezclar' : 'completar', dias: db.config.horizonteDias, tambienAhora });
    if (r.cambios) {
      db.ultimaGeneracion = { cuando: Date.now(), modo: r.modo, motivo, avisos: r.avisos, relajadas: r.relajadas, cortos: r.cortos, slots: r.slots };
      guardar();
    }
    return r;
  } catch (e) { log('No pude completar el plan', e); return null; }
}
function podarPlan() {
  const limite = rot.sumarDias(rot.fechaStr(new Date()), -120);
  for (const dias of Object.values(db.plan)) for (const fecha of Object.keys(dias)) if (fecha < limite) delete dias[fecha];
}

function lineaPorId(id) {
  const l = db.config.lineas.find(x => x.id === id);
  if (!l) throw fallo('Línea inexistente');
  return l;
}

// ---------------------------------------------------------------- configuración
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20);
const num = (v, a, b, d) => { const x = Number(v); return Number.isFinite(x) ? Math.max(a, Math.min(b, x)) : d; };

function aplicarConfig(n) {
  const c = db.config;
  if (Array.isArray(n.turnos)) {
    const usados = new Set();
    const turnos = [];
    const cant = {};
    for (let d = 0; d < 7; d++) cant[d] = {};
    for (const t of n.turnos.slice(0, 12)) {
      const nombre = String(t.nombre || '').trim().slice(0, 30);
      if (!nombre) continue;
      const hm = /^(\d{1,2}):(\d{2})$/.exec(String(t.hora || ''));
      const hora = hm ? `${p2(Math.min(23, +hm[1]))}:${p2(Math.min(59, +hm[2]))}` : '09:00';
      let id = /^[a-z0-9-]{1,24}$/.test(t.id || '') ? t.id : (slug(nombre) || 'turno');
      const base = id;
      let k = 2;
      while (usados.has(id)) id = `${base}-${k++}`;
      usados.add(id);
      turnos.push({ id, nombre, hora });
      for (let d = 0; d < 7; d++) {
        const v = Array.isArray(t.cant) ? t.cant[d] : c.cantidades?.[d]?.[id];
        cant[d][id] = Math.round(num(v, 0, 30, 0));
      }
    }
    if (!turnos.length) throw fallo('Tiene que haber al menos un turno');
    c.turnos = turnos;
    c.cantidades = cant;
    for (const carp of Object.values(db.carpetas)) carp.turnos = (carp.turnos || []).filter(id => usados.has(id));
  }
  if (Array.isArray(n.lineas)) {
    const ls = [];
    for (const l of n.lineas.slice(0, 20)) {
      const nombre = String(l.nombre || '').trim().slice(0, 40);
      if (!nombre) continue;
      const id = /^[a-z0-9]{1,12}$/.test(l.id || '') && !ls.some(x => x.id === l.id) ? l.id : 'l' + crypto.randomBytes(3).toString('hex');
      const previa = c.lineas.find(x => x.id === id);
      ls.push({
        id, nombre, serial: typeof l.serial === 'string' ? l.serial.trim().slice(0, 64) : (previa?.serial || ''),
        ...(previa?.estados === false ? { estados: false } : {}), ...(previa?.oculta ? { oculta: true } : {}),
      });
    }
    if (!ls.length) throw fallo('Tiene que haber al menos una línea');
    const ids = new Set(ls.map(l => l.id));
    for (const id of Object.keys(db.plan)) if (!ids.has(id)) delete db.plan[id];
    for (const carp of Object.values(db.carpetas)) carp.lineas = (carp.lineas || []).filter(id => ids.has(id));
    c.lineas = ls;
  }
  if ('separacionHoras' in n) c.separacionHoras = num(n.separacionHoras, 0, 720, 0);
  if ('horizonteDias' in n) c.horizonteDias = Math.round(num(n.horizonteDias, 1, 31, 7));
  if ('autoEnviarMinutos' in n) c.autoEnviarMinutos = Math.round(num(n.autoEnviarMinutos, 0, 240, 15));
  for (const k of ['lineasComparten', 'limpiarAntesDeEnviar', 'borrarAlPublicar', 'autoEnviar', 'adbAutoReverse', 'requerirClave', 'soloApp']) if (k in n) c[k] = !!n[k];
  if ('carpetaCelular' in n) {
    const v = String(n.carpetaCelular || '').trim().replace(/\/+$/, '');
    if (!/^\/[A-Za-z0-9_/.-]+$/.test(v) || v.includes('..')) throw fallo('Carpeta del celular inválida (ejemplo: /sdcard/Pictures/Estados)');
    c.carpetaCelular = v;
  }
  if ('paqueteWhatsapp' in n) {
    const v = String(n.paqueteWhatsapp || '').trim();
    if (!/^[A-Za-z0-9_.]{3,100}$/.test(v)) throw fallo('Paquete de WhatsApp inválido (com.whatsapp o com.whatsapp.w4b)');
    c.paqueteWhatsapp = v;
  }
  if ('adbRuta' in n) { c.adbRuta = String(n.adbRuta || '').trim(); adb.olvidar(); }
  if ('puerto' in n) c.puerto = Math.round(num(n.puerto, 1024, 65535, 8787));
  if ('nombre' in n) c.nombre = String(n.nombre || '').trim().slice(0, 40);
  if ('urlPublica' in n) {
    const v = String(n.urlPublica || '').trim().replace(/\/+$/, '');
    if (v && !/^https?:\/\/[^\s/]+$/i.test(v)) throw fallo('La dirección pública tiene que ser del tipo https://nombre-pc.tu-red.ts.net');
    c.urlPublica = v;
  }
  if (n.central && typeof n.central === 'object') {
    const url = String(n.central.url || '').trim().replace(/\/+$/, '');
    if (url && !/^https?:\/\/[^\s/]+(\/.*)?$/i.test(url)) throw fallo('La dirección de la central tiene que empezar con http:// o https://');
    c.central = { url, clave: String(n.central.clave || '').trim().slice(0, 100), minutos: Math.round(num(n.central.minutos, 2, 1440, 10)) };
  }
}

// ---------------------------------------------------------------- celulares (ADB)
function rutaAdb() {
  const a = adb.encontrar(db.config.adbRuta);
  if (!a) throw fallo('No encontré adb. Si usás Vysor, abrilo al menos una vez; si no, instalá "platform-tools" o poné la ruta de adb.exe en Ajustes.');
  return a.ruta;
}

async function enviarSlot(lineaId, fecha, turnoId, serialForzado) {
  const linea = lineaPorId(lineaId);
  const serial = serialForzado || linea.serial;
  if (!serial) throw fallo(`"${linea.nombre}" no tiene un celular asignado. Asignalo en la pestaña Celulares.`);
  rot.datosSlot(db, lineaId, fecha, turnoId);
  const slot = rot.obtenerSlot(db, lineaId, fecha, turnoId);
  const fotos = (slot?.fotos || []).map(id => db.fotos[id]).filter(Boolean);
  if (!fotos.length) throw fallo('Ese turno no tiene fotos');
  const turnoSeguro = turnoId.replace(/[^a-z0-9]/gi, '');
  const archivos = fotos.map((f, i) => ({ local: rutaFoto(f), nombre: `est_${fecha.replace(/-/g, '')}_${turnoSeguro}_${i + 1}${ext(f.archivo)}` }));
  const r = await adb.enviar(rutaAdb(), serial, archivos, db.config.carpetaCelular, db.config.limpiarAntesDeEnviar);
  slot.enviado = Date.now();
  delete slot.errorEnvio;
  guardar();
  log(`Enviado al celular ${serial}: ${linea.nombre} ${fecha} ${turnoId} (${r.enviados} fotos, ${r.borrados} viejas borradas)`);
  return r;
}

// ---------------------------------------------------------------- carpetas compartidas entre oficinas
function pedirCentral(ruta, destino) {
  const c = db.config.central;
  const u = new URL(c.url.replace(/\/+$/, '') + ruta);
  const mod = u.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.get(u, { headers: { 'X-Galeria-Oficina': c.clave }, timeout: 30000 }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(res.statusCode === 401 || res.statusCode === 403 ? 'La central rechazó la clave de oficina' : `La central respondió ${res.statusCode}`));
      }
      if (destino) {
        const ws = fs.createWriteStream(destino);
        res.pipe(ws);
        ws.on('finish', () => resolve(true));
        ws.on('error', reject);
        res.on('error', reject);
        return;
      }
      let t = '';
      res.setEncoding('utf8');
      res.on('data', ch => { t += ch; });
      res.on('end', () => { try { resolve(JSON.parse(t)); } catch { reject(new Error('Respuesta inválida de la central')); } });
    });
    req.on('timeout', () => req.destroy(new Error('La central no responde')));
    req.on('error', reject);
  });
}

let sincronizando = false;
async function sincronizarCentral() {
  const c = db.config.central;
  if (!c.url || !c.clave) return { desactivado: true };
  if (sincronizando) return { ocupado: true };
  sincronizando = true;
  try {
    const idx = await pedirCentral('/api/compartida/indice');
    const nombreLocal = n => limpiarNombreCarpeta(PREFIJO_ESPEJO + n);
    const remotas = new Set((idx.carpetas || []).map(x => x.nombre));
    for (const n of remotas) {
      const local = asegurarCarpeta(nombreLocal(n));
      Object.assign(db.carpetas[local], { espejo: true, origen: n });
    }
    const locales = new Map();
    for (const f of Object.values(db.fotos)) if (f.origen) locales.set(f.origen, f);
    const vigentes = new Set((idx.fotos || []).map(f => f.id));
    const quitar = [...locales.values()].filter(f => !vigentes.has(f.origen)).map(f => f.id);
    const borradas = quitar.length ? borrarFotos(quitar) : 0;
    let bajadas = 0, errores = 0;
    for (const rf of idx.fotos || []) {
      if (!/^[A-Za-z0-9]+$/.test(rf.id) || !remotas.has(rf.carpeta)) continue;
      const carpeta = asegurarCarpeta(nombreLocal(rf.carpeta));
      const ya = locales.get(rf.id);
      if (ya) { if (ya.carpeta !== carpeta) moverFotos([ya.id], carpeta, { forzar: true }); continue; }
      const id = nuevoId();
      const tmp = path.join(DIR_TMP, id + '.sync');
      try {
        await pedirCentral('/api/compartida/f/' + rf.id, tmp);
        const h = await hashArchivo(tmp);
        if (rf.sha1 && h.sha1 !== rf.sha1) throw new Error('el archivo llegó dañado');
        const ext0 = TIPOS[ext(rf.archivo)] ? '' : '.jpg';
        const archivo = nombreLibreSync(dirCarpeta(carpeta), limpiarNombreArchivo(rf.archivo + ext0));
        fs.renameSync(tmp, path.join(dirCarpeta(carpeta), archivo));
        const st = fs.statSync(path.join(dirCarpeta(carpeta), archivo));
        const f = { id, carpeta, archivo, nombre: rf.nombre || rf.archivo, tam: st.size, crc: h.crc, sha1: h.sha1, subido: Date.now(), tipo: tipoDe(archivo), w: rf.w || 0, h: rf.h || 0, thumb: 0, pausada: false, fija: false, origen: rf.id };
        if (rf.thumb) {
          const tmini = path.join(DIR_TMP, id + '.mini');
          try { await pedirCentral('/api/compartida/t/' + rf.id, tmini); fs.renameSync(tmini, path.join(DIR_MINIS, id + '.jpg')); f.thumb = Date.now(); }
          catch { fs.rmSync(tmini, { force: true }); }
        }
        db.fotos[id] = f;
        bajadas++;
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        errores++;
        log('Central: no pude bajar', rf.archivo, e.message);
      }
    }
    for (const [nombre, carp] of Object.entries(db.carpetas)) {
      if (carp.espejo && !remotas.has(carp.origen) && !Object.values(db.fotos).some(f => f.carpeta === nombre)) {
        try { fs.rmdirSync(dirCarpeta(nombre)); } catch { /* quedó algo */ }
        delete db.carpetas[nombre];
      }
    }
    db.ultimaSync = { cuando: Date.now(), bajadas, borradas, errores, total: (idx.fotos || []).length, carpetas: remotas.size, oficina: idx.nombre || '' };
    guardar();
    if (bajadas || borradas) { log(`Central: ${bajadas} fotos nuevas, ${borradas} quitadas`); programarCompletar(); }
    return db.ultimaSync;
  } catch (e) {
    db.ultimaSync = { cuando: Date.now(), error: e.message };
    guardar();
    throw fallo('No pude sincronizar con la central: ' + e.message);
  } finally { sincronizando = false; }
}

// ---------------------------------------------------------------- tareas periódicas
let serialesConocidos = new Set();
let enTick = false;
let ultimoDia = null;
let ultimaSyncIntento = 0;
async function tick() {
  if (enTick) return;
  enTick = true;
  try {
    const hoy = rot.fechaStr(new Date());
    if (hoy !== ultimoDia) { ultimoDia = hoy; podarPlan(); completarPlan('nuevo día'); }
    const c = db.config;
    if (c.central.url && c.central.clave && Date.now() - ultimaSyncIntento > c.central.minutos * 60000) {
      ultimaSyncIntento = Date.now();
      sincronizarCentral().catch(e => log(e.message));
    }
    if (EN_NODO || (!c.adbAutoReverse && !c.autoEnviar)) return;
    const a = adb.encontrar(c.adbRuta);
    if (!a) return;
    const online = new Set((await adb.dispositivos(a.ruta)).filter(d => d.estado === 'device').map(d => d.serial));
    if (c.adbAutoReverse) {
      for (const s of online) {
        if (serialesConocidos.has(s)) continue;
        const r = await adb.reverse(a.ruta, s, PUERTO);
        log(r.ok ? `Celular ${s} conectado: en su navegador abrí http://localhost:${PUERTO}` : `No pude hacer adb reverse en ${s}: ${r.error}`);
      }
    }
    serialesConocidos = online;
    if (c.autoEnviar) await autoEnviar(online);
  } catch (e) {
    log('Tarea programada:', e.message);
  } finally { enTick = false; }
}

async function autoEnviar(online) {
  const ahora = Date.now();
  const hoy = rot.fechaStr(new Date());
  const turnos = rot.turnosOrdenados(db.config);
  for (const linea of db.config.lineas) {
    if (!linea.serial || !online.has(linea.serial)) continue;
    let objetivo = null;
    for (const t of turnos) if (ahora >= rot.momento(hoy, t.hora) - db.config.autoEnviarMinutos * 60000) objetivo = t;
    if (!objetivo) continue;
    const slot = rot.obtenerSlot(db, linea.id, hoy, objetivo.id);
    if (!slot || !slot.fotos?.length || slot.enviado || slot.publicado) continue;
    if (slot.intentoEnvio && ahora - slot.intentoEnvio < 5 * 60000) continue;
    slot.intentoEnvio = ahora;
    try { await enviarSlot(linea.id, hoy, objetivo.id); }
    catch (e) { slot.errorEnvio = e.message; guardar(); log(`Envío automático falló (${linea.nombre}, ${objetivo.nombre}):`, e.message); }
  }
}

// ---------------------------------------------------------------- rutas
// Por defecto: GET para cualquiera vinculado; todo lo que modifica, solo administradores
// (la PC de la oficina o un dispositivo marcado como administrador).
const rutas = [];
const ruta = (metodo, patron, fn, op = {}) => rutas.push({ metodo, patron, fn, admin: op.admin ?? metodo !== 'GET' });

function estadoPublico(req) {
  const ahora = new Date();
  const config = JSON.parse(JSON.stringify(db.config));
  const out = {
    version: VERSION,
    ahora: ahora.getTime(),
    tz: ahora.getTimezoneOffset(),
    hoy: rot.fechaStr(ahora),
    pc: esLocal(req) && !req.usb,
    usb: !!req.usb,
    admin: !!req.admin,
    yo: req.dispositivo ? { id: req.dispositivo.id, nombre: req.dispositivo.nombre, admin: !!req.dispositivo.admin } : null,
    supervisado: SUPERVISADO,
    enNodo: EN_NODO,
    puerto: PUERTO,
    config,
    carpetas: Object.entries(db.carpetas).map(([nombre, c]) => ({ nombre, ...c })),
    fotos: Object.values(db.fotos).map(fotoPublica),
    plan: db.plan,
    generacion: db.ultimaGeneracion,
    resumen: rot.resumen(db),
    ...(db.config.porDia?.activa ? { tocan: rot.carpetasPorDia(db, rot.fechaStr(ahora), 35) } : {}),
  };
  if (req.admin) {
    Object.assign(out, { clave: db.clave, red: direccionesRed(), datos: DATA, sync: db.ultimaSync });
  } else {
    delete config.oficinasClave;
    delete config.central;
    delete config.adbRuta;
  }
  return out;
}

ruta('GET', '/api/ping', (req, res) => json(res, 200, { ok: true, app: 'galeria-estados', version: VERSION }));
ruta('GET', '/api/estado', (req, res) => {
  if (tCompletar) completarPlan('cambios'); // lo recién subido ya sale repartido, sin esperar al próximo refresco
  json(res, 200, estadoPublico(req));
});

ruta('PUT', '/api/subir', async (req, res, url) => {
  // Lo que sube un celular (por USB o vinculado) queda en 'Para revisar' y fuera de la rotación: el operador
  // lo mira en NODO y lo pasa a su carpeta (juegos/premios, bonos…). Lo que sube la PC va directo.
  const desdeCelular = !!(req.usb || (req.dispositivo && !req.dispositivo.admin));
  const carpeta = desdeCelular ? PARA_REVISAR : (limpiarNombreCarpeta(url.searchParams.get('carpeta')) || 'General');
  let original = String(url.searchParams.get('nombre') || '').slice(0, 200) || 'foto';
  let e = ext(original);
  if (!TIPOS[e]) {
    const porTipo = TIPO_A_EXT[String(req.headers['content-type'] || '').split(';')[0].trim()];
    if (!porTipo) { req.resume(); throw fallo(`Tipo de archivo no permitido (${e || 'sin extensión'})`); }
    original += porTipo;
    e = porTipo;
  }
  if (EN_NODO) {
    const peso = Number(req.headers['content-length']) || 0;
    const no = !COMPARTIBLE.test(original) ? `el celular no comparte archivos ${e}. Subilo en JPG o MP4` : peso > MAX_COMPARTIR ? `pesa ${Math.round(peso / 1e6)} MB y el celular acepta hasta ${MAX_COMPARTIR / 1e6}` : '';
    if (no) { req.resume(); throw fallo(no); }
  }
  const existente = carpetaExistente(carpeta);
  if (existente && esEspejo(existente)) { req.resume(); throw fallo('Esa carpeta viene de la central; subí las fotos en la central.'); }
  if (!existente && !req.admin && !desdeCelular) { req.resume(); throw fallo('Esa carpeta no existe'); }
  const real = asegurarCarpeta(carpeta);
  const id = nuevoId();
  const tmp = path.join(DIR_TMP, id + '.part');
  let datos;
  try { datos = await recibirArchivo(req, tmp, MAX_SUBIDA); }
  catch (err) { fs.rm(tmp, { force: true }, () => {}); throw err; }
  if (!datos.tam) { fs.rmSync(tmp, { force: true }); throw fallo('Archivo vacío'); }
  const dup = Object.values(db.fotos).find(f => f.sha1 === datos.sha1 && fs.existsSync(rutaFoto(f)));
  if (dup) { fs.rmSync(tmp, { force: true }); return json(res, 200, { duplicada: true, foto: fotoPublica(dup) }); }
  const archivo = nombreLibreSync(dirCarpeta(real), limpiarNombreArchivo(original));
  fs.renameSync(tmp, path.join(dirCarpeta(real), archivo));
  const f = { id, carpeta: real, archivo, nombre: original, tam: datos.tam, crc: datos.crc, sha1: datos.sha1, subido: Date.now(), tipo: tipoDe(archivo), w: 0, h: 0, thumb: 0, pausada: false, fija: false, por: (EN_NODO && String(url.searchParams.get('por') || '').trim().slice(0, 40)) || req.dispositivo?.nombre || (req.usb ? 'Celular USB' : esLocal(req) ? 'PC' : '') };
  db.fotos[id] = f;
  guardar();
  if (db.carpetas[real]?.rot) programarCompletar();
  json(res, 200, { foto: fotoPublica(f) });
}, { admin: false });

ruta('PUT', /^\/api\/miniatura\/([A-Za-z0-9]+)$/, async (req, res, url, m) => {
  const f = db.fotos[m[1]];
  if (!f) { req.resume(); throw new ErrorHttp(404, 'La foto no existe'); }
  const tmp = path.join(DIR_TMP, f.id + '.mini');
  try { await recibirArchivo(req, tmp, 4 * 1024 * 1024); }
  catch (e) { fs.rm(tmp, { force: true }, () => {}); throw e; }
  fs.renameSync(tmp, path.join(DIR_MINIS, f.id + '.jpg'));
  f.thumb = Date.now();
  const w = Number(url.searchParams.get('w')), h = Number(url.searchParams.get('h'));
  if (w > 0 && h > 0) { f.w = Math.round(w); f.h = Math.round(h); }
  guardar();
  json(res, 200, { ok: true, thumb: f.thumb });
}, { admin: false });

ruta('GET', /^\/f\/([A-Za-z0-9]+)$/, async (req, res, url, m) => {
  const f = db.fotos[m[1]];
  if (!f) return noEncontrado(res);
  await servirArchivo(req, res, rutaFoto(f), TIPOS[ext(f.archivo)] || 'application/octet-stream', { descargar: url.searchParams.has('dl'), nombre: f.archivo, cache: 'private, max-age=86400' });
});
ruta('GET', /^\/t\/([A-Za-z0-9]+)$/, async (req, res, url, m) => {
  await servirArchivo(req, res, path.join(DIR_MINIS, m[1] + '.jpg'), 'image/jpeg', { cache: 'private, max-age=31536000, immutable' });
});

ruta('POST', '/api/fotos/editar', async (req, res) => {
  const b = await leerJson(req);
  const ids = (Array.isArray(b.ids) ? b.ids : []).filter(id => db.fotos[id]);
  if (!ids.length) throw fallo('No hay fotos seleccionadas');
  if (b.carpeta) moverFotos(ids, b.carpeta);
  for (const id of ids) {
    const f = db.fotos[id];
    if ('pausada' in b) f.pausada = !!b.pausada;
    if ('fija' in b) f.fija = !!b.fija;
  }
  guardar();
  programarCompletar();
  json(res, 200, { ok: true });
});

ruta('POST', '/api/fotos/borrar', async (req, res) => {
  const b = await leerJson(req);
  const ids = (Array.isArray(b.ids) ? b.ids : []).filter(id => db.fotos[id]);
  if (ids.some(id => esEspejo(db.fotos[id].carpeta))) throw fallo('Las fotos de la central se borran en la central.');
  const n = borrarFotos(ids);
  guardar();
  programarCompletar();
  json(res, 200, { borradas: n });
});

// Aprobar lo que mandaron los celulares: una foto por vez a su categoría, o descartarla.
// Una categoría nueva entra en rotación de entrada (se aprueba para que salga en los estados).
ruta('POST', '/api/aprobar', async (req, res) => {
  const b = await leerJson(req);
  const f = db.fotos[b.id];
  if (!f) throw fallo('Esa foto ya no está');
  if (f.carpeta !== PARA_REVISAR) throw fallo('Esa foto ya fue revisada');
  if (b.descartar) { borrarFotos([f.id]); guardar(); return json(res, 200, { ok: true }); }
  const nombre = limpiarNombreCarpeta(b.carpeta);
  if (!nombre || nombre === PARA_REVISAR) throw fallo('Elegí la carpeta');
  const nueva = !carpetaExistente(nombre);
  if (nueva && nombre.startsWith(PREFIJO_ESPEJO)) throw fallo('Ese nombre está reservado para las carpetas de la central');
  moverFotos([f.id], nombre);
  if (nueva) db.carpetas[carpetaExistente(nombre)].rot = true;
  guardar();
  programarCompletar();
  json(res, 200, { ok: true, carpeta: f.carpeta, nueva });
}, { admin: true });

// Cuántas fotos esperan aprobación (para el aviso en la página de Celulares de NODO).
ruta('GET', '/api/pendientes', (req, res) => {
  json(res, 200, { revisar: Object.values(db.fotos).filter(f => f.carpeta === PARA_REVISAR).length });
}, { admin: true });

ruta('POST', '/api/carpetas/crear', async (req, res) => {
  const b = await leerJson(req);
  const nombre = limpiarNombreCarpeta(b.nombre);
  if (!nombre) throw fallo('Nombre de carpeta inválido');
  if (nombre.startsWith(PREFIJO_ESPEJO)) throw fallo(`"${PREFIJO_ESPEJO.trim()}" está reservado para las carpetas de la central`);
  if (carpetaExistente(nombre)) throw fallo('Ya existe una carpeta con ese nombre');
  asegurarCarpeta(nombre);
  guardar();
  json(res, 200, { nombre });
});

ruta('POST', '/api/carpetas/editar', async (req, res) => {
  const b = await leerJson(req);
  let nombre = b.nombre;
  const c = db.carpetas[nombre];
  if (!c) throw fallo('No existe la carpeta');
  if ('rot' in b) c.rot = !!b.rot;
  if ('compartida' in b) { if (c.espejo) throw fallo('Esta carpeta ya viene de la central'); c.compartida = !!b.compartida; }
  if (Array.isArray(b.dias)) c.dias = [...new Set(b.dias.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (Array.isArray(b.turnos)) c.turnos = b.turnos.filter(t => db.config.turnos.some(x => x.id === t));
  if (Array.isArray(b.lineas)) c.lineas = b.lineas.filter(l => db.config.lineas.some(x => x.id === l));
  // Fechas puntuales (eventos: el 25, el 31…) y si salen sí o sí en cada turno de cada celular esos días.
  if (Array.isArray(b.fechas)) c.fechas = [...new Set(b.fechas.map(String).filter(f => rot.esFecha(f)))].sort().slice(-60);
  if ('obligatoria' in b) c.obligatoria = !!b.obligatoria;
  if (b.nuevoNombre) {
    if (c.espejo) throw fallo('Las carpetas de la central no se renombran desde acá');
    if (limpiarNombreCarpeta(b.nuevoNombre).startsWith(PREFIJO_ESPEJO)) throw fallo('Ese prefijo está reservado para la central');
    nombre = renombrarCarpeta(nombre, b.nuevoNombre);
  }
  guardar();
  programarCompletar();
  json(res, 200, { nombre });
});

ruta('POST', '/api/carpetas/borrar', async (req, res) => {
  const b = await leerJson(req);
  const nombre = b.nombre;
  if (!db.carpetas[nombre]) throw fallo('No existe la carpeta');
  if (esEspejo(nombre)) throw fallo('Esta carpeta viene de la central: deja de aparecer cuando la central la deja de compartir.');
  const ids = Object.values(db.fotos).filter(f => f.carpeta === nombre).map(f => f.id);
  if (ids.length) {
    if (b.moverA) { if (carpetaExistente(limpiarNombreCarpeta(b.moverA)) === nombre) throw fallo('Elegí otra carpeta'); moverFotos(ids, b.moverA); }
    else if (b.borrarFotos) borrarFotos(ids);
    else throw fallo('La carpeta tiene fotos');
  }
  try { fs.rmdirSync(dirCarpeta(nombre)); } catch { /* quedó con otros archivos */ }
  delete db.carpetas[nombre];
  if (!Object.keys(db.carpetas).length) asegurarCarpeta('General');
  guardar();
  programarCompletar();
  json(res, 200, { ok: true });
});

ruta('GET', '/api/zip', async (req, res, url) => {
  const sp = url.searchParams;
  let fotos = [], nombre = 'fotos', numerar = false;
  if (sp.get('carpeta')) {
    nombre = sp.get('carpeta');
    fotos = Object.values(db.fotos).filter(f => f.carpeta === nombre).sort((a, b) => a.subido - b.subido);
  } else if (sp.get('linea')) {
    const s = rot.datosSlot(db, sp.get('linea'), sp.get('fecha'), sp.get('turno'));
    fotos = (rot.obtenerSlot(db, s.linea, s.fecha, s.turno)?.fotos || []).map(id => db.fotos[id]).filter(Boolean);
    const t = db.config.turnos.find(x => x.id === s.turno);
    nombre = `Estados ${s.fecha} ${t.nombre}`;
    numerar = true;
  } else if (sp.get('ids')) {
    fotos = sp.get('ids').split(',').map(id => db.fotos[id]).filter(Boolean);
    nombre = `Fotos ${rot.fechaStr(new Date())}`;
  }
  if (!fotos.length) throw fallo('No hay fotos para descargar');
  const entradas = [];
  const usados = new Set();
  for (const [i, f] of fotos.entries()) {
    const r = rutaFoto(f);
    const st = await fsp.stat(r).catch(() => null);
    if (!st) continue;
    if (f.crc == null || f.tam !== st.size) { const h = await hashArchivo(r); f.crc = h.crc; f.sha1 = h.sha1; f.tam = st.size; guardar(); }
    let n = numerar ? `${i + 1} - ${f.archivo}` : f.archivo;
    const e = ext(n), base = n.slice(0, n.length - e.length);
    for (let k = 1; usados.has(n.toLowerCase()); k++) n = `${base} (${k})${e}`;
    usados.add(n.toLowerCase());
    entradas.push({ nombre: n, ruta: r, tam: st.size, crc: f.crc, fecha: st.mtime });
  }
  await zip.enviarZip(res, entradas, nombre + '.zip');
});

ruta('POST', '/api/plan/generar', async (req, res) => {
  const b = await leerJson(req);
  const r = rot.generar(db, { modo: b.modo, desde: b.desde, dias: b.dias, lineas: b.lineas });
  db.ultimaGeneracion = { cuando: Date.now(), modo: r.modo, motivo: 'manual', avisos: r.avisos, relajadas: r.relajadas, cortos: r.cortos, slots: r.slots };
  guardar();
  json(res, 200, r);
});
ruta('POST', '/api/plan/cambiar', async (req, res) => {
  const b = await leerJson(req);
  if (rot.slotFijo(rot.obtenerSlot(db, b.linea, b.fecha, b.turno))) throw fallo('Ese turno está publicado, enviado o bloqueado. Liberalo primero.');
  const r = rot.cambiarUna(db, b);
  guardar();
  json(res, 200, r);
});
ruta('POST', '/api/plan/rehacer', async (req, res) => {
  const b = await leerJson(req);
  if (rot.slotFijo(rot.obtenerSlot(db, b.linea, b.fecha, b.turno))) throw fallo('Ese turno está publicado, enviado o bloqueado. Liberalo primero.');
  const r = rot.rehacerSlot(db, b);
  guardar();
  json(res, 200, r);
});
ruta('POST', '/api/plan/poner', async (req, res) => {
  const b = await leerJson(req);
  const s = rot.datosSlot(db, b.linea, b.fecha, b.turno);
  const fotos = [...new Set((Array.isArray(b.fotos) ? b.fotos : []).filter(id => db.fotos[id]))].slice(0, 30);
  const prev = rot.obtenerSlot(db, s.linea, s.fecha, s.turno) || {};
  rot.escribirSlot(db, s.linea, s.fecha, s.turno, fotos.length ? { ...prev, fotos, manual: true } : null);
  guardar();
  json(res, 200, { ok: true });
});
// Los mismos flyers en ese turno de todos los celulares (menos los que ya se mandaron o publicaron).
ruta('POST', '/api/plan/copiar', async (req, res) => {
  if (!EN_NODO) return noEncontrado(res); // en NODO Celulares las líneas son de varias oficinas
  const b = await leerJson(req);
  const s = rot.datosSlot(db, b.linea, b.fecha, b.turno);
  const fotos = (rot.obtenerSlot(db, s.linea, s.fecha, s.turno)?.fotos || []).filter(id => db.fotos[id]);
  if (!fotos.length) throw fallo('Ese turno no tiene flyers');
  let copiados = 0, salteados = 0;
  for (const l of db.config.lineas) {
    if (l.id === s.linea || !rot.subeEstados(l)) continue;
    const slot = rot.obtenerSlot(db, l.id, s.fecha, s.turno);
    if (rot.slotFijo(slot)) { salteados++; continue; }
    rot.escribirSlot(db, l.id, s.fecha, s.turno, { ...(slot || {}), fotos: fotos.slice(), manual: true });
    copiados++;
  }
  guardar();
  json(res, 200, { copiados, salteados });
});

// En NODO cada celular del enlace de siempre es una línea, con el nombre que ya le puso la encargada: no se cargan a
// mano. Un celular que falta un rato no se saca: conserva sus turnos para cuando vuelva.
const idDeCelular = serial => 'c' + crypto.createHash('sha1').update(serial).digest('hex').slice(0, 10);
const ES_LINEA = /^(PRINCIPAL|SOP)/i; // los demás (DEMONTE1, LUGONES MP) son de billeteras: no suben estados salvo que lo pidan
function vaciarTurnosDe(linea) {
  const hoy = rot.fechaStr(new Date());
  for (const [fecha, slots] of Object.entries(db.plan[linea] || {})) {
    if (fecha < hoy) continue;
    for (const [turno, slot] of Object.entries(slots)) if (!rot.slotFijo(slot)) rot.escribirSlot(db, linea, fecha, turno, null);
  }
}
ruta('POST', '/api/nodo/celulares', async (req, res) => {
  if (!EN_NODO) return noEncontrado(res);
  const b = await leerJson(req);
  const lista = (Array.isArray(b.celulares) ? b.celulares : []).slice(0, 80)
    .map(c => ({ serial: String(c?.serial || '').trim().slice(0, 64), nombre: String(c?.nombre || '').trim().slice(0, 40), oculta: c?.visible === false }))
    .filter(c => c.serial && c.nombre);
  if (!lista.length) throw fallo('Faltan los celulares');
  const hayLineas = lista.some(c => ES_LINEA.test(c.nombre));
  const ls = db.config.lineas.filter(l => l.serial); // la de fábrica ("Celular 1") no es ningún celular
  let cambio = ls.length !== db.config.lineas.length;
  for (const c of lista) {
    const id = idDeCelular(c.serial);
    const l = ls.find(x => x.id === id);
    if (!l) ls.push({ id, nombre: c.nombre, serial: c.serial, estados: !hayLineas || ES_LINEA.test(c.nombre), oculta: c.oculta });
    else if (l.nombre === c.nombre && !!l.oculta === c.oculta) continue;
    else Object.assign(l, { nombre: c.nombre, oculta: c.oculta });
    if (c.oculta) vaciarTurnosDe(id);
    cambio = true;
  }
  if (cambio) { db.config.lineas = ls; guardar(); completarPlan('celulares'); }
  json(res, 200, { cambio });
});
// Un día, una carpeta: cuáles y en qué orden. Al activarlo empieza hoy por la primera. Lo ya publicado, mandado o puesto a mano queda.
const DE_CADA_DIA = ['Explicación del panel', 'Flyers comunes', 'Premios'];
ruta('POST', '/api/nodo/por-dia', async (req, res) => {
  if (!EN_NODO) return noEncontrado(res);
  const b = await leerJson(req), antes = db.config.porDia || { activa: false, desde: '', orden: [] }, hoy = rot.fechaStr(new Date()), tocaba = rot.carpetaDelDia(db, hoy);
  let orden = Array.isArray(b.orden) ? b.orden.map(String) : antes.orden;
  if (b.crear) for (const n of DE_CADA_DIA) { const c = db.carpetas[asegurarCarpeta(n)]; c.rot = true; if (!orden.some(x => x.toLowerCase() === n.toLowerCase())) orden = orden.concat(carpetaExistente(n)); }
  orden = [...new Set(orden)].filter(n => db.carpetas[n] && n !== PARA_REVISAR).slice(0, 12);
  for (const n of orden) db.carpetas[n].rot = true;
  const activa = 'activa' in b ? !!b.activa : antes.activa;
  db.config.porDia = { activa, orden, desde: activa && !antes.activa ? hoy : antes.desde || hoy };
  // "Que hoy le toque a ésta": se corre desde cuándo se cuenta, el orden no cambia.
  const van = rot.ordenPorDia(db);
  if (van.includes(b.hoy)) db.config.porDia.desde = rot.sumarDias(hoy, -van.indexOf(b.hoy));
  guardar();
  // Si con esto cambia la de hoy, el turno que está en curso también se rearma (menos lo mandado, publicado o puesto a mano).
  const toca = rot.carpetaDelDia(db, hoy), r = completarPlan('una carpeta por día', !!toca && toca !== tocaba);
  json(res, 200, { ok: true, cambios: r ? r.cambios : 0 });
});
ruta('POST', '/api/nodo/sube-estados', async (req, res) => {
  if (!EN_NODO) return noEncontrado(res);
  const b = await leerJson(req);
  const l = lineaPorId(b.linea);
  l.estados = !!b.sube;
  if (!l.estados) vaciarTurnosDe(l.id);
  guardar();
  completarPlan('celulares');
  json(res, 200, { ok: true });
});

// Al marcar un turno como publicado, sus flyers se borran del celular (si está activado en Ajustes).
async function borrarPublicados(lineaId, fecha, turnoId) {
  if (EN_NODO) return; // en NODO los flyers no quedan en el celular
  const linea = db.config.lineas.find(l => l.id === lineaId);
  if (!linea || !linea.serial) return;
  const prefijo = `est_${fecha.replace(/-/g, '')}_${turnoId.replace(/[^a-z0-9]/gi, '')}_`;
  try {
    const n = await adb.vaciar(rutaAdb(), linea.serial, db.config.carpetaCelular, prefijo);
    if (n) log(`Publicado: borrados del celular ${n} flyer(s) de ${linea.nombre} ${fecha} ${turnoId}`);
  } catch (e) { log('No pude borrar del celular lo publicado:', e.message); }
}

ruta('POST', '/api/plan/marcar', async (req, res) => {
  const b = await leerJson(req);
  const s = rot.datosSlot(db, b.linea, b.fecha, b.turno);
  const slot = rot.obtenerSlot(db, s.linea, s.fecha, s.turno);
  if (!slot) throw fallo('Ese turno está vacío');
  if ('publicado' in b) { slot.publicado = b.publicado ? Date.now() : 0; slot.publicadoPor = b.publicado ? (req.dispositivo?.nombre || (req.usb ? 'Celular USB' : 'PC')) : ''; }
  if (b.publicado && db.config.borrarAlPublicar) borrarPublicados(s.linea, s.fecha, s.turno);
  if (req.admin) {
    if ('bloqueado' in b) slot.bloqueado = !!b.bloqueado;
    if ('enviado' in b) slot.enviado = b.enviado ? Date.now() : 0; // NODO los mostró en el celular
    if (b.liberar) { slot.publicado = 0; slot.enviado = 0; slot.bloqueado = false; delete slot.errorEnvio; }
  }
  guardar();
  json(res, 200, { ok: true });
}, { admin: false });

ruta('POST', '/api/config', async (req, res) => {
  const b = await leerJson(req);
  const puertoAntes = db.config.puerto;
  aplicarConfig(b);
  guardar();
  completarPlan('ajustes');
  json(res, 200, { ok: true, reiniciar: db.config.puerto !== puertoAntes });
});
ruta('POST', '/api/clave/nueva', async (req, res) => {
  db.clave = genClave();
  guardar();
  json(res, 200, { clave: db.clave });
});
ruta('POST', '/api/oficinas/clave', async (req, res) => {
  db.config.oficinasClave = token(12);
  guardar();
  json(res, 200, { clave: db.config.oficinasClave });
});

// Dispositivos vinculados
ruta('GET', '/api/dispositivos', (req, res) => {
  json(res, 200, { dispositivos: Object.values(db.dispositivos).map(d => ({ id: d.id, nombre: d.nombre, admin: !!d.admin, creado: d.creado, visto: d.visto })).sort((a, b) => (b.visto || 0) - (a.visto || 0)) });
}, { admin: true });
ruta('POST', '/api/dispositivos/editar', async (req, res) => {
  const b = await leerJson(req);
  const par = Object.entries(db.dispositivos).find(([, d]) => d.id === b.id);
  if (!par) throw fallo('No existe ese dispositivo');
  const [t, d] = par;
  if (b.revocar) { delete db.dispositivos[t]; log(`Dispositivo revocado: ${d.nombre}`); }
  else {
    if (typeof b.nombre === 'string' && b.nombre.trim()) d.nombre = b.nombre.trim().slice(0, 40);
    if ('admin' in b) d.admin = !!b.admin;
  }
  guardar();
  json(res, 200, { ok: true });
});
ruta('POST', '/api/dispositivos/revocar-todos', async (req, res) => {
  const n = Object.keys(db.dispositivos).length;
  db.dispositivos = {};
  db.clave = genClave();
  guardar();
  log(`Se revocaron ${n} dispositivos y se cambió el link de la oficina`);
  json(res, 200, { revocados: n, clave: db.clave });
});
ruta('POST', '/api/yo/nombre', async (req, res) => {
  const b = await leerJson(req);
  if (!req.dispositivo) throw fallo('Este dispositivo no está vinculado');
  const d = db.dispositivos[req.dispositivo.token];
  d.nombre = String(b.nombre || '').trim().slice(0, 40) || d.nombre;
  guardar();
  json(res, 200, { ok: true });
}, { admin: false });

// Carpetas compartidas: lo que esta PC ofrece a las otras oficinas
function fotosCompartidas() {
  const carpetas = Object.entries(db.carpetas).filter(([, c]) => c.compartida && !c.espejo).map(([n]) => n);
  const set = new Set(carpetas);
  return { carpetas, fotos: Object.values(db.fotos).filter(f => set.has(f.carpeta) && !f.origen) };
}
ruta('GET', '/api/compartida/indice', (req, res) => {
  const { carpetas, fotos } = fotosCompartidas();
  json(res, 200, {
    nombre: db.config.nombre || os.hostname(),
    carpetas: carpetas.map(nombre => ({ nombre })),
    fotos: fotos.map(f => ({ id: f.id, carpeta: f.carpeta, archivo: f.archivo, nombre: f.nombre, tam: f.tam, sha1: f.sha1, w: f.w || 0, h: f.h || 0, thumb: !!f.thumb })),
  });
}, { admin: false });
ruta('GET', /^\/api\/compartida\/(f|t)\/([A-Za-z0-9]+)$/, async (req, res, url, m) => {
  const f = db.fotos[m[2]];
  if (!f || !db.carpetas[f.carpeta]?.compartida || f.origen) return noEncontrado(res);
  if (m[1] === 't') return servirArchivo(req, res, path.join(DIR_MINIS, f.id + '.jpg'), 'image/jpeg');
  await servirArchivo(req, res, rutaFoto(f), TIPOS[ext(f.archivo)] || 'application/octet-stream');
}, { admin: false });
ruta('POST', '/api/compartida/sincronizar', async (req, res) => {
  ultimaSyncIntento = Date.now();
  json(res, 200, await sincronizarCentral());
});

// Celulares por ADB
ruta('GET', '/api/adb', async (req, res) => {
  const a = adb.encontrar(db.config.adbRuta);
  if (!a) return json(res, 200, { ruta: null, dispositivos: [], error: 'No encontré adb.exe' });
  try { json(res, 200, { ruta: a.ruta, origen: a.origen, dispositivos: await adb.dispositivos(a.ruta) }); }
  catch (e) { json(res, 200, { ruta: a.ruta, origen: a.origen, dispositivos: [], error: e.message }); }
}, { admin: true });
ruta('POST', '/api/adb/asignar', async (req, res) => {
  const b = await leerJson(req);
  const serial = String(b.serial || '').trim();
  if (!serial) throw fallo('Falta el celular');
  for (const l of db.config.lineas) if (l.serial === serial) l.serial = '';
  if (b.linea) lineaPorId(b.linea).serial = serial;
  guardar();
  json(res, 200, { ok: true });
});
ruta('POST', '/api/adb/enviar', async (req, res) => {
  const b = await leerJson(req);
  json(res, 200, await enviarSlot(b.linea, b.fecha, b.turno, b.serial));
});
ruta('POST', '/api/adb/vaciar', async (req, res) => {
  const b = await leerJson(req);
  if (!b.serial) throw fallo('Falta el celular');
  const n = await adb.vaciar(rutaAdb(), b.serial, db.config.carpetaCelular);
  log(`Carpeta de estados vaciada en ${b.serial}: ${n} archivos`);
  json(res, 200, { borrados: n });
});
ruta('POST', '/api/adb/abrir', async (req, res) => {
  const b = await leerJson(req);
  if (!b.serial) throw fallo('Falta el celular');
  const r = rutaAdb();
  const rv = await adb.reverse(r, b.serial, PUERTO);
  if (!rv.ok) throw fallo('No pude conectar el celular (adb reverse): ' + rv.error);
  serialesConocidos.add(b.serial);
  const ab = await adb.abrirUrl(r, b.serial, `http://localhost:${PUERTO}/?v=hoy`);
  if (!ab.ok) throw fallo('Conectado, pero no pude abrir el navegador: ' + ab.error);
  json(res, 200, { ok: true });
});
ruta('POST', '/api/adb/whatsapp', async (req, res) => {
  const b = await leerJson(req);
  if (!b.serial) throw fallo('Falta el celular');
  // am start con la actividad de inicio (≈0,2 s); monkey tardaba ≈2,5 s.
  const p = db.config.paqueteWhatsapp;
  const r = await adb.ejecutar(rutaAdb(), ['-s', b.serial, 'shell', `a=$(cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${p} | tail -n 1); case "$a" in */*) am start -n "$a" >/dev/null && echo abierto;; esac`], 20000);
  if (!r.ok || !/abierto/.test(r.salida)) throw fallo(`No pude abrir WhatsApp (${db.config.paqueteWhatsapp}). Si usan WhatsApp Business, cambiá el paquete a com.whatsapp.w4b en Ajustes.`);
  json(res, 200, { ok: true });
});
ruta('POST', '/api/adb/reverse', async (req, res) => {
  const r = rutaAdb();
  const lista = (await adb.dispositivos(r)).filter(d => d.estado === 'device');
  const out = [];
  for (const d of lista) { const x = await adb.reverse(r, d.serial, PUERTO); out.push({ serial: d.serial, ok: x.ok, error: x.error }); }
  serialesConocidos = new Set(lista.map(d => d.serial));
  json(res, 200, { resultados: out });
});

// Gestor de archivos del celular (todo dentro de /sdcard; ver adb.rutaSegura)
async function serialConectado(serial) {
  serial = String(serial || '').trim();
  if (!serial) throw fallo('Falta el celular');
  const d = (await adb.dispositivos(rutaAdb())).find(x => x.serial === serial);
  if (!d || d.estado !== 'device') throw fallo('Ese celular no está conectado a esta PC');
  return serial;
}
ruta('GET', '/api/cel/info', async (req, res, url) => {
  const serial = await serialConectado(url.searchParams.get('serial'));
  json(res, 200, await adb.info(rutaAdb(), serial));
}, { admin: true });
ruta('GET', '/api/cel/archivos', async (req, res, url) => {
  const serial = await serialConectado(url.searchParams.get('serial'));
  json(res, 200, await adb.listar(rutaAdb(), serial, url.searchParams.get('dir') || '/sdcard'));
}, { admin: true });
ruta('GET', '/api/cel/bajar', async (req, res, url) => {
  const serial = await serialConectado(url.searchParams.get('serial'));
  const remoto = adb.rutaSegura(url.searchParams.get('ruta'));
  const tmp = path.join(DIR_TMP, 'cel-' + nuevoId());
  try {
    await adb.bajar(rutaAdb(), serial, remoto, tmp);
    const nombre = remoto.split('/').pop();
    await servirArchivo(req, res, tmp, TIPOS[ext(nombre)] || 'application/octet-stream', { descargar: url.searchParams.has('dl'), nombre, cache: 'no-store' });
  } finally { fs.rm(tmp, { force: true }, () => {}); }
}, { admin: true });
ruta('PUT', '/api/cel/subir', async (req, res, url) => {
  const serial = await serialConectado(url.searchParams.get('serial'));
  const nombre = limpiarNombreArchivo(String(url.searchParams.get('nombre') || '').slice(0, 200));
  if (!nombre) { req.resume(); throw fallo('Falta el nombre del archivo'); }
  const tmp = path.join(DIR_TMP, 'cel-' + nuevoId());
  try {
    await recibirArchivo(req, tmp, MAX_SUBIDA);
    json(res, 200, { ruta: await adb.subirA(rutaAdb(), serial, url.searchParams.get('dir') || '/sdcard/Pictures', tmp, nombre) });
  } finally { fs.rm(tmp, { force: true }, () => {}); }
});
ruta('POST', '/api/cel/borrar', async (req, res) => {
  const b = await leerJson(req);
  const serial = await serialConectado(b.serial);
  const rutas = (Array.isArray(b.rutas) ? b.rutas : []).slice(0, 200);
  if (!rutas.length) throw fallo('No hay archivos seleccionados');
  json(res, 200, { borrados: await adb.borrar(rutaAdb(), serial, rutas) });
});
ruta('POST', '/api/cel/carpeta', async (req, res) => {
  const b = await leerJson(req);
  const serial = await serialConectado(b.serial);
  json(res, 200, { ruta: await adb.crearCarpeta(rutaAdb(), serial, b.dir || '/sdcard', b.nombre) });
});
ruta('POST', '/api/cel/compartir', async (req, res) => {
  const b = await leerJson(req);
  const serial = await serialConectado(b.serial);
  json(res, 200, await adb.compartir(rutaAdb(), serial, b.ruta));
});

ruta('POST', '/api/sistema/reescanear', async (req, res) => {
  const r = await reescanear();
  completarPlan('reescaneo');
  json(res, 200, r);
});
ruta('POST', '/api/sistema/reiniciar', async (req, res) => {
  if (!SUPERVISADO) throw fallo('El servidor no está corriendo con iniciar.bat; cerralo y abrilo a mano.');
  json(res, 200, { ok: true });
  log('Reinicio pedido desde el panel');
  setTimeout(() => { guardarYa(); process.exit(0); }, 300);
});
ruta('GET', '/api/sistema/registro', async (req, res) => {
  let txt = '';
  try { txt = await fsp.readFile(ARCH_LOG, 'utf8'); } catch { /* vacío */ }
  json(res, 200, { lineas: txt.split(/\r?\n/).filter(Boolean).slice(-300) });
}, { admin: true });

// ---------------------------------------------------------------- acceso
function paginaAcceso(res, errada) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flyers y Estados</title>
<style>:root{color-scheme:light dark}body{font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box;background:#f4f5f2;color:#1b1f1c}@media(prefers-color-scheme:dark){body{background:#111412;color:#e8ece9}}
main{max-width:360px;width:100%;display:grid;gap:12px}h1{margin:0;font-size:24px}p{margin:0;opacity:.85;line-height:1.45}.e{color:#c2410c;opacity:1}</style></head>
<body><main><h1>Flyers y Estados</h1>${errada ? '<p class="e">Ese link ya no es válido. Pedile a la oficina el link nuevo.</p>' : ''}
<p>Este dispositivo todavía no está vinculado.</p><p>Abrí el link de la oficina que te pasaron (o escaneá el QR que aparece en la PC, pestaña <b>Celulares</b>). Se hace una sola vez.</p></main></body></html>`;
  res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

function vincular(req, res, url) {
  const c = String(url.searchParams.get('c') || '').trim().toLowerCase();
  const ya = dispositivoDe(req);
  if (ya) { res.writeHead(302, { Location: '/?v=hoy' }); return res.end(); }
  if (!iguales(c, db.clave)) return paginaAcceso(res, !!c);
  const t = token();
  const nombre = nombreSugerido(req.headers['user-agent']);
  db.dispositivos[t] = { id: nuevoId(), nombre, admin: false, creado: Date.now(), visto: Date.now() };
  guardar();
  log(`Dispositivo vinculado: ${nombre} (${req.socket.remoteAddress})`);
  res.writeHead(302, { 'Set-Cookie': cookieDispositivo(t), Location: '/?v=hoy&nuevo=1' });
  res.end();
}

async function manejar(req, res) {
  const url = new URL(req.url, 'http://local');
  const p = url.pathname;
  const local = esLocal(req);
  if (EN_NODO) {
    if (!iguales(cookies(req).nodo_llave, LLAVE)) {
      if (!iguales(url.searchParams.get('llave'), LLAVE)) { req.resume(); return json(res, 403, { error: 'Los Estados se abren desde NODO.' }); }
      res.writeHead(302, { 'Set-Cookie': `nodo_llave=${LLAVE}; Path=/; HttpOnly; SameSite=Strict`, Location: '/' });
      return res.end();
    }
    if (NO_EN_NODO.test(p)) { req.resume(); return noEncontrado(res); }
  }
  req.usb = local && esMovilUA(req); // celular conectado por adb reverse: operador, sin vincular
  req.dispositivo = dispositivoDe(req);
  req.admin = (local && !req.usb) || !!req.dispositivo?.admin;

  if (p === '/vincular') return vincular(req, res, url);
  if (p.startsWith('/api/compartida/') && req.method === 'GET') {
    // Otras oficinas: entran con la clave de oficinas, no con un dispositivo.
    if (!(iguales(req.headers['x-galeria-oficina'], db.config.oficinasClave) || req.admin)) { req.resume(); return json(res, 401, { error: 'Clave de oficina incorrecta' }); }
  } else if (!PUBLICOS.has(p) && !local && !req.dispositivo && db.config.requerirClave) {
    if (p.startsWith('/api/') || p.startsWith('/f/') || p.startsWith('/t/')) { req.resume(); return json(res, 401, { error: 'Este dispositivo no está vinculado' }); }
    return paginaAcceso(res, false);
  }

  const est = ESTATICOS[p];
  if (est && (req.method === 'GET' || req.method === 'HEAD')) {
    return servirArchivo(req, res, path.join(DIR_PUBLIC, est[0]), est[1], { cache: 'no-cache', extra: p === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : null });
  }
  for (const r of rutas) {
    if (r.metodo !== req.method && !(r.metodo === 'GET' && req.method === 'HEAD')) continue;
    const m = typeof r.patron === 'string' ? (p === r.patron ? [] : null) : r.patron.exec(p);
    if (!m) continue;
    if (r.admin && !req.admin) { req.resume(); return json(res, 403, { error: 'Esto se hace desde la PC de la oficina (o desde un dispositivo administrador).' }); }
    return r.fn(req, res, url, m);
  }
  req.resume();
  noEncontrado(res);
}

// ---------------------------------------------------------------- arranque
const PUERTO = EN_NODO ? 0 : Number(process.env.PORT) || db.config.puerto || 8787; // en NODO, cualquiera libre

const server = http.createServer(async (req, res) => {
  try { await manejar(req, res); }
  catch (e) {
    const sistema = e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError || e instanceof SyntaxError;
    const codigo = e.codigo || (sistema ? 500 : 400);
    if (codigo >= 500) log('ERROR', req.method, req.url, e);
    if (!res.headersSent) json(res, codigo, { error: e.message || 'Error' });
    else res.destroy();
  }
});
server.requestTimeout = 0; // subidas grandes por WiFi lenta
server.headersTimeout = 60000;

function pingLocal(puerto) {
  return new Promise(resolve => {
    const r = http.get({ host: '127.0.0.1', port: puerto, path: '/api/ping', timeout: 1500 }, res => {
      let t = '';
      res.on('data', c => { t += c; });
      res.on('end', () => { try { resolve(JSON.parse(t).app === 'galeria-estados'); } catch { resolve(false); } });
    });
    r.on('error', () => resolve(false));
    r.on('timeout', () => { r.destroy(); resolve(false); });
  });
}

server.on('error', async e => {
  if (e.code === 'EADDRINUSE') {
    if (await pingLocal(PUERTO)) { log(`Ya hay una Galería corriendo en el puerto ${PUERTO}.`); process.exit(3); }
    log(`El puerto ${PUERTO} está ocupado por otro programa. Cerralo o cambiá "puerto" en data/db.json.`);
    process.exit(4);
  }
  log('Error del servidor', e);
  process.exit(1);
});

// HOST=127.0.0.1 cuando la galería va detrás de otro portero (NODO Celulares): sólo esta PC llega directo.
server.listen(PUERTO, EN_NODO ? '127.0.0.1' : process.env.HOST || undefined, () => {
  const puerto = server.address().port;
  try { fs.writeFileSync(ARCH_PID, String(process.pid)); fs.writeFileSync(ARCH_PUERTO, String(puerto)); } catch { /* sin pid */ }
  if (process.parentPort) process.parentPort.postMessage({ tipo: 'listo', puerto });
  log(`Galería de Estados ${VERSION} lista en http://localhost:${puerto}  (datos: ${DATA})`);
  if (!EN_NODO) for (const d of direccionesRed()) log(`  link de la oficina (${d.interfaz}): http://${d.ip}:${PUERTO}/vincular?c=${db.clave}`);
  reescanear().catch(e => log('Reescaneo falló', e)).finally(() => { ultimoDia = rot.fechaStr(new Date()); podarPlan(); completarPlan('inicio'); });
  setTimeout(tick, 4000);
  setInterval(tick, 30000);
});

function salir() { try { if (tGuardar) guardarYa(); } catch { /* nada */ } process.exit(0); }
if (process.parentPort) process.parentPort.on('message', e => { if (e.data?.tipo === 'salir') salir(); }); // se cerró la ventana de NODO
process.on('SIGINT', salir);
process.on('SIGTERM', salir);
process.on('exit', () => { try { if (tGuardar) guardarYa(); fs.rmSync(ARCH_PID, { force: true }); } catch { /* nada */ } });
process.on('unhandledRejection', e => log('Promesa sin manejar', e));
process.on('uncaughtException', e => { log('Error fatal', e); try { guardarYa(); } catch { /* nada */ } process.exit(1); });
