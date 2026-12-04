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

const VERSION = '0.1.5';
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
  ...conf,
};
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
      if (d.estado === 'device' && d.serial.includes(':') && !conf.inalambricos.includes(d.serial)) { conf.inalambricos.push(d.serial); cambio = true; }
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
  const series = new Set([...vistos.keys(), ...conf.inalambricos, ...Object.keys(conf.marcas)]);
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
function reenviarEstados(req, res) {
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
const REENVIO = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'cf-ray'];
function desdeEstaPC(req) {
  const ip = String(req.socket.remoteAddress || '');
  if (!(ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1')) return false;
  if (REENVIO.some(h => h in req.headers)) return false;
  if (!LOCAL.test(String(req.headers.host || ''))) return false;
  const origen = req.headers.origin;
  if (origen === undefined) return true;
  try { return LOCAL.test(new URL(origen).host); } catch { return false; }
}
const autorizado = (req, url) => desdeEstaPC(req) || igualSeguro(cookies(req).nc, conf.clave) || igualSeguro(url.searchParams.get('k'), conf.clave);
const esHttps = req => String(req.headers['x-forwarded-proto'] || '').includes('https');

function direccionesRed() {
  const out = [];
  for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
    for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) out.push({ interfaz: nombre, ip: i.address });
  }
  return out;
}
function enlaces() {
  const out = [];
  if (enlaceInternet) out.push({ tipo: 'internet', url: `${enlaceInternet}/?k=${conf.clave}` });
  for (const d of direccionesRed()) out.push({ tipo: 'red', interfaz: d.interfaz, url: `http://${d.ip}:${conf.puertoPublico}/?k=${conf.clave}` });
  return out;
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
      if (!igualSeguro(url.searchParams.get('k'), conf.clave)) return sinPermiso(res);
      url.searchParams.delete('k');
      const cookie = `nc=${encodeURIComponent(conf.clave)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${esHttps(req) ? '; Secure' : ''}`;
      res.writeHead(302, { 'Set-Cookie': cookie, Location: url.pathname + (url.search || '') + (url.hash || '') });
      return res.end();
    }
    if (!autorizado(req, url)) return sinPermiso(res);
    if (url.pathname === '/' || url.pathname === '/index.html') return estatico(res, 'index.html');
    if (url.pathname.startsWith('/pagina/')) return estatico(res, url.pathname.slice('/pagina/'.length));
    if (url.pathname === '/api/celulares') return json(res, 200, { oficina: os.hostname(), version: VERSION, celulares: listaPublica(), leido: ultimaLectura });
    if (url.pathname.startsWith('/pantalla/')) return reenviar(req, res);
    if (url.pathname === '/estados') { res.writeHead(302, { Location: '/estados/' }); return res.end(); }
    if (url.pathname.startsWith('/estados/')) return reenviarEstados(req, res);
    // Abrir WhatsApp en el celular (la pantalla la abre la página, en el mismo clic).
    if (req.method === 'POST' && url.pathname === '/api/whatsapp') {
      const b = await leerJson(req);
      const c = listaPublica().find(x => x.serial === String(b.serial || ''));
      if (!c || !c.conectado) return json(res, 409, { error: 'Ese celular no está conectado a la PC' });
      try { return json(res, 200, { ok: true, paquete: await adb.abrirWhatsapp(rutaAdb, c.serial) }); }
      catch (e) { log('whatsapp', c.serial, e.message); return json(res, 409, { error: e.message === 'Este celular no tiene WhatsApp' ? e.message : 'No se pudo abrir WhatsApp' }); }
    }
    res.writeHead(404); res.end('No existe');
  } catch (e) { log('portero:', e.message); if (!res.headersSent) json(res, 500, { error: 'Algo falló' }); }
});
portero.on('upgrade', (req, socket, cabeza) => {
  const url = new URL(req.url, 'http://x');
  if (!autorizado(req, url) || !url.pathname.startsWith('/pantalla/')) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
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
      return json(res, 200, {
        version: VERSION, oficina: os.hostname(), adb: rutaAdb, enlaces: enlaces(),
        tunel: { activo: !!enlaceInternet, disponible: fs.existsSync(CLOUDFLARED) && conf.tunel },
        pantallas: { activo: !!hijos.pantallas?.proc },
        celulares: listaPublica(),
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/celular') {
      const b = await leerJson(req);
      const serial = String(b.serial || '').trim();
      if (!serial) return json(res, 400, { error: 'Falta el celular' });
      if (typeof b.nombre === 'string') { const n = b.nombre.trim().slice(0, 40); if (n) conf.nombres[serial] = n; else delete conf.nombres[serial]; }
      if (typeof b.marca === 'string') { if (['principal', 'billetera', 'principal+billetera'].includes(b.marca)) conf.marcas[serial] = b.marca; else delete conf.marcas[serial]; }
      if (b.olvidar) { conf.inalambricos = conf.inalambricos.filter(s => s !== serial); delete conf.nombres[serial]; delete conf.marcas[serial]; }
      guardar();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/reconectar') { await leerCelulares(); return json(res, 200, { resultados: await reconectarCaidos() }); }
    if (req.method === 'POST' && url.pathname === '/api/conectar') {
      const b = await leerJson(req);
      const dir = String(b.direccion || '').trim();
      if (!/^\d{1,3}(\.\d{1,3}){3}:\d{2,5}$/.test(dir)) return json(res, 400, { error: 'Escribí la dirección como aparece en el celular, por ejemplo 192.168.1.20:5555' });
      const r = await adb.ejecutar(rutaAdb, ['connect', dir], 15000);
      const ok = /connected to/i.test(r.salida) && !/failed|unable/i.test(r.salida);
      if (ok && !conf.inalambricos.includes(dir)) { conf.inalambricos.push(dir); guardar(); }
      await leerCelulares();
      return json(res, ok ? 200 : 400, ok ? { ok: true } : { error: 'No se pudo conectar: ' + (r.salida.trim() || r.error) });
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
  await escuchar(portero, conf.puertoPublico, '0.0.0.0', 'portero');
  const a = buscarAdb();
  if (a) {
    log('ADB:', a.ruta, `(${a.origen})`);
    await adb.ejecutar(a.ruta, ['start-server'], 20000);
  } else log('No encontré adb.exe: instalá Vysor o las platform-tools de Android');
  await leerCelulares();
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
