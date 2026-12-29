const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCelularesService, enlaceSeguro, PARTICION, coincidenConBilleteras, appDeBilletera } = require('../main/celulares');
const telefonos = require('../main/celulares-telefonos');

// Celulares de la oficina: los teléfonos viven en la PC del encargado. NODO abre dos clases de enlace: el de
// siempre (el "Teléfonos" de la encargada, puerto 8000; Juan, 26/12) y el de la oficina en NODO Celulares
// (?p=oficina&k=clave). Lo guarda por oficina, cada oficina en su propia sesión. Varias PCs en la red no se
// muestran: manda el enlace asignado en el servidor o el pegado, y si el asignado no contesta no se busca otro.

function fakeIpc() {
  const h = new Map();
  return { handle: (n, f) => h.set(n, f), invoke: (n, p, sender) => h.get(n)(sender ? { sender } : {}, p) };
}
// La página de NODO Celulares dentro de la ventana de la oficina (para abrir un celular desde NODO).
let paginaFalsa = null;
function fakeContents() {
  const on = {};
  return {
    on: (ev, f) => { on[ev] = f; }, once: (ev, f) => { on[ev] = f; }, _on: on,
    executeJavaScript: async (codigo, gesto) => (paginaFalsa ? paginaFalsa(codigo, gesto) : undefined),
    setWindowOpenHandler(f) { this._abrir = f; }
  };
}
function fakeBrowserWindow() {
  const creadas = [];
  class W {
    constructor(opts) { this.opts = opts; this.webContents = fakeContents(); this.cargas = []; this._on = {}; this.destruida = false; this.mostrada = false; creadas.push(this); }
    loadURL(u) { this.cargas.push(u); return Promise.resolve(); }
    removeMenu() { this.sinMenu = true; }
    isDestroyed() { return this.destruida; }
    destroy() { this.destruida = true; if (this._on.closed) this._on.closed(); }
    close() { this.destroy(); }
    isMinimized() { return false; }
    restore() {} show() { this.mostrada = true; } focus() {}
    on(ev, f) { this._on[ev] = f; } once(ev, f) { this._on[ev] = f; }
  }
  return { W, creadas };
}
const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nodo-celulares-'));

// NODO Celulares en 100.70.1.2:8790. Un enlace de oficina válido redirige a sí mismo y deja la marca de
// perfil; el general (?k=) deja la marca global; sin clave o con clave vieja contesta 401 "pedí el enlace".
const ENLACE_A = 'http://100.70.1.2:8790/?p=ofiA&k=CLAVE_A';
const ENLACE_B = 'http://100.70.1.2:8790/?p=ofiB&k=CLAVE_B';
const GENERAL = 'http://100.70.1.2:8790/?k=GENERAL';
const PORTERO_401 = '<p>Este enlace no sirve o cambió. Pedile el enlace nuevo al encargado.</p>';
const resp = (status, { texto = '', cookie = null, location = null } = {}) => ({
  ok: status >= 200 && status < 300, status, body: null, text: async () => texto,
  headers: { get: (n) => (n === 'location' ? location : null), getSetCookie: () => (cookie ? [cookie] : []) },
});
function servidorEncargado(estado, llamadas = []) {
  return async (url) => {
    llamadas.push(url);
    if (estado.caido) throw new Error('ECONNREFUSED');
    const u = new URL(url);
    if (u.origin === 'http://127.0.0.1:8790' && u.pathname === '/api/celulares') return resp(200, { texto: JSON.stringify({ oficina: 'PC', celulares: [] }) });
    if (!estado.nodos.includes(u.origin)) throw new Error('ECONNREFUSED');
    if (estado.validos.includes(url)) return resp(302, { cookie: 'ncp_mode=perfil; Path=/; HttpOnly', location: '/' });
    if (url === GENERAL) return resp(302, { cookie: 'nc_mode=global; Path=/; HttpOnly', location: '/' });
    return resp(401, { texto: PORTERO_401 });
  };
}
// `telefonos`: el "Teléfonos" de la encargada en cada dirección, con sus celulares. `ajenas`: PCs que contestan otra cosa.
const TEL = 'http://100.80.0.7:8000/';
const cel = (udid, nombre, mas = {}) => ({ udid, state: 'device', pid: 100, 'ro.product.manufacturer': '', 'ro.product.model': nombre, ...mas });
const DE_P4 = [
  cel('SMAT', 'DEMONTE1'), cel('SPR1', 'PRINCIPAL 1'), cel('adb-SPR4-UcDec4 (2)._adb-tls-connect._tcp', 'PRINCIPAL 4'),
  cel('adb-SALF-Scqsep (2)._adb-tls-connect._tcp', 'LUGONES MP/PP', { state: 'disconnected', pid: -1 }), cel('SMOTO', 'moto e13', { 'ro.product.manufacturer': 'motorola' }),
];
const BILLETERAS_P4 = ['DEMONTE MP', 'LUGONES MP', 'PROMOS', 'PAREDES UALA - Bille25', 'REFERIDOS', 'ERROR'];
function servicio(opciones = {}) {
  const ipc = fakeIpc(); const { W, creadas } = fakeBrowserWindow(); const caidas = [];
  const estado = { validos: [ENLACE_A, ENLACE_B], nodos: ['http://100.70.1.2:8790'], caido: false };
  const red = { instalado: true, disponible: false, puertas: [], otras: [], telefonos: {}, ajenas: [], admin: null };
  const llamadas = [];
  const fetch = async (url, o) => {
    if (String(url).endsWith('/rest/v1/rpc/panel_get_celulares')) {
      if (!red.admin) throw new Error('sin servidor');
      return { ok: true, status: 200, json: async () => red.admin };
    }
    const donde = new URL(url);
    if (red.telefonos[donde.origin] && donde.pathname === '/gw-reconnect-caidos') { llamadas.push(url); return resp(200, { texto: '{"ok":true,"antes":3,"conectados":4}' }); }
    if (red.telefonos[donde.origin]) { llamadas.push(url); return donde.pathname === '/' ? resp(200, { texto: '<title>WS scrcpy</title><script src="bundle.js"></script>' }) : resp(404); }
    if (red.ajenas.includes(donde.origin)) return resp(200, { texto: '<title>Otra página</title>' });
    return servidorEncargado(estado, llamadas)(url, o);
  };
  const descubrirTailscale = async () => ({ instalado: red.instalado, disponible: red.disponible, puertas: red.puertas, otras: red.otras });
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', PANEL_DATA_SECRET: 's' };
  const leerTelefonos = async (enlace) => { const l = red.telefonos[new URL(enlace).origin]; return Array.isArray(l) ? telefonos.ordenar(l) : null; };
  const copiados = [];
  const svc = createCelularesService({ BrowserWindow: W, ipcMain: ipc, env, fetch, userDataPath: opciones.carpeta || carpeta(), onServidorCaido: (pc) => caidas.push(pc), descubrirTailscale, esperaPagina: 300, leerTelefonos, copiarEnLaPc: (t) => copiados.push(t), estados: opciones.estados, areaUtil: opciones.areaUtil });
  return { ipc, creadas, caidas, estado, llamadas, svc, red, copiados };
}
const pcTs = (nombre, ip, puerto = 8790) => ({ nombre, ip, dns: nombre.toLowerCase() + '.tail.ts.net', puerto, enlace: `http://${ip}:${puerto}/` });

test('enlaceSeguro sólo deja http y https, sin usuario ni contraseña', () => {
  assert.equal(enlaceSeguro('https://abc.trycloudflare.com/?p=1&k=2'), 'https://abc.trycloudflare.com/?p=1&k=2');
  assert.equal(enlaceSeguro('http://100.70.1.2:8790/?p=1&k=2'), 'http://100.70.1.2:8790/?p=1&k=2');
  assert.equal(enlaceSeguro('file:///C:/x'), null);
  assert.equal(enlaceSeguro('javascript:alert(1)'), null);
  assert.equal(enlaceSeguro('https://user:pass@x.com/'), null);
});

test('estado: el botón aparece con la oficina resuelta, aunque falte el enlace, y nunca devuelve el enlace', async () => {
  const { ipc } = servicio();
  assert.deepEqual(await ipc.invoke('celulares:estado', { pcCodigo: 'P4' }), { ok: true, habilitado: true, configurado: false, actual: '', asignada: false });
  assert.equal((await ipc.invoke('celulares:estado', { pcCodigo: '' })).habilitado, false);
  assert.deepEqual(await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A }), { ok: true });
  const r = await ipc.invoke('celulares:estado', { pcCodigo: 'p4' });
  assert.deepEqual(r, { ok: true, habilitado: true, configurado: true, actual: '100.70.1.2:8790', asignada: false });
  assert.ok(!JSON.stringify(r).includes('CLAVE_A'), 'muestra a qué PC se conecta, nunca la clave');
});

test('sirven el enlace de siempre (:8000) y el de la oficina en NODO Celulares; el general y otras páginas no', async () => {
  const { ipc, red, svc } = servicio();
  const guardar = async (enlace) => (await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace })).motivo || 'ok';
  red.telefonos['http://100.80.0.7:8000'] = DE_P4;
  red.ajenas = ['http://100.80.0.9:3000'];
  assert.equal(await guardar('javascript:alert(1)'), 'enlace-invalido');
  assert.equal(await guardar(GENERAL), 'enlace-general', 'el general del encargado ve todos los celulares');
  assert.equal(await guardar('http://100.70.1.2:8790/'), 'enlace-sin-oficina');
  assert.equal(await guardar('http://100.70.1.2:8790/?p=ofiA&k=VIEJA'), 'enlace-vencido');
  assert.equal(await guardar('http://100.70.1.9:8790/?p=ofiA&k=CLAVE_A'), 'sin-respuesta');
  assert.equal(await guardar('http://100.80.0.9:3000/'), 'enlace-otra-cosa');
  assert.equal(svc.enlaceGuardado('P4'), null, 'lo que no sirve no se guarda');
  // El de siempre, como lo peguen: la dirección, el "Ver pantalla" de un celular o sin el puerto.
  for (const pegado of [TEL, 'http://100.80.0.7:8000', TEL + '#!action=stream&udid=SPR1&player=mse&ws=x&fitToScreen=true', 'http://100.80.0.7/']) {
    svc.olvidarEnlace('P4');
    assert.equal(await guardar(pegado), 'ok', pegado);
    assert.equal(svc.enlaceGuardado('P4'), TEL, pegado);
  }
  assert.equal(await guardar(ENLACE_A), 'ok');
});

test('si el servidor de siempre no llega a mandar la lista, alcanza con que la página sea la suya', async () => {
  const { ipc, red } = servicio();
  red.telefonos['http://100.80.0.7:8000'] = true; // contesta la página, pero no la lista
  assert.deepEqual(await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: TEL }), { ok: true });
});

test('el enlace pegado queda guardado y la próxima vez abre directo, también después de reiniciar NODO', async () => {
  const dir = carpeta();
  const a = servicio({ carpeta: dir });
  assert.equal((await a.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).motivo, 'sin-enlace');
  assert.deepEqual(await a.ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A }), { ok: true });
  assert.deepEqual(await a.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(a.creadas[0].cargas, [ENLACE_A]);
  const b = servicio({ carpeta: dir });
  assert.deepEqual(await b.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true }, 'no vuelve a pedir el enlace');
  assert.deepEqual(b.creadas[0].cargas, [ENLACE_A]);
});

test('el enlace queda guardado por oficina y sobrevive a reiniciar NODO', async () => {
  const dir = carpeta();
  const a = servicio({ carpeta: dir });
  await a.ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'p4', enlace: ENLACE_A });
  await a.ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'X', enlace: ENLACE_B });
  const b = servicio({ carpeta: dir });
  assert.equal(b.svc.enlaceGuardado('P4'), ENLACE_A);
  assert.equal(b.svc.enlaceGuardado('x'), ENLACE_B);
  assert.equal(b.svc.enlaceGuardado('OTRA'), null);
});

test('abrir: una ventana por oficina, cada una en su sesión, y los celulares sólo del mismo servidor', async () => {
  const { ipc, creadas } = servicio();
  const sinEnlace = await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' });
  assert.equal(sinEnlace.ok, false);
  assert.equal(sinEnlace.motivo, 'sin-enlace');
  assert.equal(creadas.length, 0, 'sin enlace no se abre nada: el panel lo pide');
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'X', enlace: ENLACE_B });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.equal(creadas.length, 1, 'apretar de nuevo trae la misma ventana al frente');
  const w = creadas[0];
  const particion = w.opts.webPreferences.partition;
  assert.ok(particion.startsWith(PARTICION + '-'));
  assert.equal(w.opts.webPreferences.nodeIntegration, false);
  assert.deepEqual(w.cargas, [ENLACE_A]);
  const celular = w.webContents._abrir({ url: 'http://100.70.1.2:8790/pantalla/#!action=stream&udid=abc' });
  assert.equal(celular.action, 'allow');
  assert.equal(celular.overrideBrowserWindowOptions.webPreferences.partition, particion);
  assert.equal(w.webContents._abrir({ url: 'https://otro.com/' }).action, 'deny');
  let frenada = false;
  w.webContents._on['will-navigate']({ preventDefault: () => { frenada = true; } }, 'https://otro.com/');
  assert.ok(frenada, 'no navega fuera del servidor del encargado');
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'X' }), { ok: true });
  assert.equal(creadas.length, 2);
  assert.ok(w.destruida, 'otra oficina: la ventana anterior se cierra');
  assert.notEqual(creadas[1].opts.webPreferences.partition, particion, 'cada oficina con su sesión: no se mezclan las claves');
});

test('si la PC del encargado deja de contestar, avisa una sola vez para pedir otro enlace', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { ipc, creadas, caidas, estado, svc } = servicio();
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' });
  const paso = async () => { t.mock.timers.tick(10000); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  await paso();
  assert.deepEqual(caidas, [], 'mientras contesta no molesta');
  estado.caido = true;
  await paso(); await paso();
  assert.deepEqual(caidas, [], 'uno o dos cortes no alcanzan');
  await paso();
  assert.deepEqual(caidas, ['P4']);
  assert.match(creadas[0].cargas.at(-1), /^data:text\/html/, 'la ventana muestra que no se pudo llegar');
  await paso(); await paso(); await paso();
  assert.deepEqual(caidas, ['P4'], 'no vuelve a avisar');
  assert.equal((await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).motivo, 'sin-respuesta');
  assert.equal(svc.enlaceGuardado('P4'), ENLACE_A, 'un corte no borra el enlace: vuelve cuando la PC vuelva');
});

test('el enlace de siempre se abre directo cada vez y no se borra nunca; uno de NODO Celulares con la clave cambiada, sí', async () => {
  const dir = carpeta();
  const { ipc, creadas, red, svc } = servicio({ carpeta: dir });
  red.telefonos['http://100.80.0.7:8000'] = DE_P4;
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: TEL });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(creadas[0].cargas, [TEL]);
  assert.match(creadas[0].opts.webPreferences.preload, /celulares-telefonos-preload\.js$/);
  assert.equal(creadas[0].opts.webPreferences.sandbox, true);
  assert.equal(creadas[0].opts.webPreferences.contextIsolation, true);
  const otra = servicio({ carpeta: dir }); // NODO reinició y la PC de los celulares está apagada
  assert.equal((await otra.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).motivo, 'sin-respuesta');
  assert.equal(otra.svc.enlaceGuardado('P4'), TEL, 'sigue guardado para cuando vuelva');
  otra.red.telefonos['http://100.80.0.7:8000'] = DE_P4;
  assert.deepEqual(await otra.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true }, 'volvió: abre sin pedir nada');
  svc.guardarEnlace('P4', 'http://100.70.1.2:8790/?p=ofiA&k=VIEJA');
  assert.equal((await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).motivo, 'enlace-vencido');
  assert.equal(svc.enlaceGuardado('P4'), null);
});

test('sin enlace, por Tailscale: abre sola la PC cuyos celulares llevan el nombre de las billeteras de la oficina', async () => {
  const { ipc, creadas, red, svc } = servicio();
  red.disponible = true;
  red.puertas = [pcTs('DESKTOP-OTRA', '100.80.0.8'), pcTs('DESKTOP-JTI', '100.80.0.7')];
  red.telefonos['http://100.80.0.8:8000'] = [cel('Z1', 'PRINCIPAL 1'), cel('Z2', 'PRINCIPAL 4'), cel('Z3', 'SOPORTE PAREDES')];
  red.telefonos['http://100.80.0.7:8000'] = DE_P4;
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4', billeteras: BILLETERAS_P4 }), { ok: true });
  assert.deepEqual(creadas[0].cargas, [TEL]);
  assert.equal(svc.enlaceGuardado('P4'), TEL, 'queda guardado: la próxima abre directo');
});

test('sin enlace, por Tailscale: si no es seguro pregunta una vez con los nombres, y con varias PCs iguales pide el enlace', async () => {
  const { ipc, creadas, red, svc } = servicio();
  red.disponible = true;
  red.puertas = [pcTs('DESKTOP-JTI', '100.80.0.7')];
  red.otras = [pcTs('apagada', '100.80.0.9')];
  red.telefonos['http://100.80.0.7:8000'] = DE_P4;
  const r = await ipc.invoke('celulares:abrir', { pcCodigo: 'P1', billeteras: ['OTRA PERSONA MP'] });
  assert.equal(r.motivo, 'confirmar', 'no entra sola a los celulares de otra oficina');
  assert.deepEqual(r.celulares, ['DEMONTE1', 'motorola moto e13', 'PRINCIPAL 1', 'PRINCIPAL 4', 'LUGONES MP/PP']);
  assert.ok(!/DESKTOP|100\.80\./.test(JSON.stringify(r)), 'al operador no le llegan nombres ni direcciones de PCs');
  assert.equal(creadas.length, 0);
  assert.equal(svc.enlaceGuardado('P1'), null);
  assert.deepEqual(await ipc.invoke('celulares:usar-encontrados', { pcCodigo: 'X' }), { ok: false }, 'sólo lo que se le propuso a esa oficina');
  assert.deepEqual(await ipc.invoke('celulares:usar-encontrados', { pcCodigo: 'P1' }), { ok: true });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P1' }), { ok: true });
  assert.deepEqual(creadas[0].cargas, [TEL]);
  red.telefonos['http://100.80.0.9:8000'] = [cel('Z1', 'PRINCIPAL 1')];
  const varias = await ipc.invoke('celulares:abrir', { pcCodigo: 'P2', billeteras: ['OTRA PERSONA MP'] });
  assert.equal(varias.motivo, 'sin-enlace');
  assert.deepEqual(varias.tailscale, { instalado: true, disponible: true, estado: '', pcs: 2, conNodo: 0, conCelulares: 2 });
  assert.equal(creadas.length, 1);
});

test('las billeteras reconocen a sus celulares; las líneas y los nombres que hay en todas las oficinas no cuentan', () => {
  const de = (...nombres) => coincidenConBilleteras(nombres.map(nombre => ({ nombre })), BILLETERAS_P4);
  assert.equal(de('DEMONTE1', 'LUGONES MP/PP', 'PRINCIPAL 1', 'SOPORTE 1 Y 2 QUIROGA', 'moto e13'), 2);
  assert.equal(de('SOPORTE PAREDES', 'PRINCIPAL 4', 'REFERIDOS', 'PROMOS', 'ERROR'), 0);
  assert.equal(coincidenConBilleteras([{ nombre: 'DEMONTE1' }], undefined), 0);
  // En Chunior a veces el MP va pegado al nombre: es la misma billetera y se abre con Mercado Pago.
  assert.equal(coincidenConBilleteras([{ nombre: 'DEMONTE1' }], ['DEMONTEMP']), 1);
  assert.equal(appDeBilletera('DEMONTEMP'), 'mercadopago');
});

test('sin celulares en la red dice por qué pide el enlace', async () => {
  const { ipc, red } = servicio();
  red.instalado = false;
  const r = await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' });
  assert.equal(r.motivo, 'sin-enlace');
  assert.equal(r.tailscale.instalado, false);
  const panel = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'core', 'celulares.js'), 'utf8');
  assert.match(panel, /con NODO Celulares, pero esta oficina todavía no tiene su enlace/);
  assert.match(panel, /NODO no encontró celulares en ninguna PC de la red/);
  assert.doesNotMatch(panel, /sistema viejo/, 'el enlace de siempre no se rechaza más');
  assert.match(panel, /Sirve el de siempre \(el que termina en :8000\)/);
});

test('Tailscale: separa las PCs etiquetadas de las otras, busca NODO Celulares (8790) y avisa si no está instalado', async () => {
  const { pcsDesdeEstado, descubrir } = require('../main/celulares-tailscale');
  const estado = { BackendState: 'Running', Self: { HostName: 'p4' }, Peer: {
    a: { HostName: 'DESKTOP-ABC123E', Online: true, Tags: ['tag:nova-pc'], TailscaleIPs: ['100.80.0.7', 'fd7a::1'], DNSName: 'desktop-abc123e.tail.ts.net.' },
    b: { HostName: 'pc-sin-tag', Online: true, TailscaleIPs: ['100.80.0.9'] },
    c: { HostName: 'apagada', Online: false, Tags: ['tag:nova-pc'], TailscaleIPs: ['100.80.0.5'] } } };
  const r = pcsDesdeEstado(estado, { env: {} });
  assert.deepEqual(r.puertas.map(p => p.enlace), ['http://100.80.0.7:8790/']);
  assert.deepEqual(r.otras.map(p => p.enlace), ['http://100.80.0.9:8790/']);
  const ok = await descubrir({ env: {}, exists: () => false, ejecutar: (_b, _a, _o, cb) => cb(null, JSON.stringify(estado)) });
  assert.equal(ok.instalado, true); assert.equal(ok.disponible, true);
  const no = await descubrir({ env: {}, exists: () => false, ejecutar: (_b, _a, _o, cb) => cb(Object.assign(new Error('x'), { code: 'ENOENT' }), '') });
  assert.equal(no.instalado, false); assert.equal(no.disponible, false);
  const parado = await descubrir({ env: {}, exists: () => false, ejecutar: (_b, _a, _o, cb) => cb(new Error('Tailscale is stopped'), 'Tailscale is stopped.') });
  assert.equal(parado.instalado, true); assert.equal(parado.disponible, false);
});

test('desconectar: olvida el enlace, cierra la ventana y no se vuelve a conectar solo hasta pegar otro', async () => {
  const dir = carpeta();
  const { ipc, creadas, svc } = servicio({ carpeta: dir });
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(await ipc.invoke('celulares:olvidar', { pcCodigo: 'p4' }), { ok: true });
  assert.ok(creadas[0].destruida, 'la ventana de esa oficina se cierra');
  assert.equal(svc.enlaceGuardado('P4'), null);
  const r = await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, 'sin-enlace');
  assert.equal(r.desconectado, true, 'el panel sabe que fue a propósito');
  assert.equal(creadas.length, 1);
  const otra = servicio({ carpeta: dir });
  assert.equal((await otra.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).desconectado, true, 'también después de reiniciar NODO');
  assert.deepEqual(await otra.ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_B }), { ok: true });
  assert.deepEqual(await otra.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true }, 'pegar otro lo vuelve a conectar');
  assert.deepEqual(otra.creadas[0].cargas, [ENLACE_B]);
});

test('el servidor manda: apagada no abre; el enlace asignado es el único que se usa, aunque no conteste', async () => {
  const { ipc, creadas, red, estado } = servicio();
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  red.admin = { ok: true, habilitado: false, configurado: true, apagado: true };
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: false, motivo: 'apagado-admin', tailscale: null, desconectado: undefined });
  assert.equal(creadas.length, 0, 'apagada desde el servidor: no se abre aunque la PC tenga enlace');
  red.admin = { ok: true, habilitado: true, enlace: ENLACE_B, configurado: true, apagado: false };
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(creadas[0].cargas, [ENLACE_B], 'el enlace del servidor gana');
  assert.equal((await ipc.invoke('celulares:estado', { pcCodigo: 'P4' })).asignada, true, 'el panel sabe que la asignó la encargada');
  assert.deepEqual(await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A }), { ok: false, motivo: 'asignada' }, 'el operador no la cambia');
  red.admin = { ok: true, habilitado: true, enlace: 'http://100.80.0.9:3000/', configurado: true, apagado: false };
  red.ajenas = ['http://100.80.0.9:3000'];
  assert.equal((await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).motivo, 'asignada-no-sirve', 'asignaron una página sin celulares');
  red.admin = { ok: true, habilitado: true, enlace: ENLACE_B, configurado: true, apagado: false };
  estado.caido = true;
  assert.equal((await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).motivo, 'asignada-sin-respuesta');
  assert.ok(creadas.every(v => v.cargas.every(u => u === ENLACE_B)), 'nunca abrió otra cosa');
  estado.caido = false;
  red.admin = null;
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true }, 'sin servidor sigue con el de la PC');
  assert.equal(creadas.at(-1).cargas.at(-1), ENLACE_A);
  red.admin = { ok: true, habilitado: true, enlace: TEL, configurado: true, apagado: false };
  red.telefonos['http://100.80.0.7:8000'] = DE_P4;
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true }, 'también se puede asignar el de siempre');
  assert.equal(creadas.at(-1).cargas.at(-1), TEL);
});

test('la encargada puede asignar con el nombre de la máquina de Tailscale; NODO usa su IP y el 8790', async () => {
  const { ipc, creadas, red } = servicio();
  red.disponible = true;
  red.puertas = [pcTs('DESKTOP-ABC123E', '100.70.1.2'), pcTs('desktop-hub', '100.80.0.8')];
  red.admin = { ok: true, habilitado: true, enlace: 'http://desktop-abc123e/?p=ofiA&k=CLAVE_A', configurado: true, apagado: false };
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(creadas[0].cargas, [ENLACE_A]);
  red.admin = { ok: true, habilitado: true, enlace: 'http://desktop-apagada/?p=ofiA&k=CLAVE_A', configurado: true, apagado: false };
  assert.equal((await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' })).motivo, 'asignada-sin-respuesta', 'una máquina que no está en línea no se reemplaza por otra');
});

test('NODO Celulares en la misma PC (127.0.0.1:8790, como en P1) se abre sin clave', async () => {
  const { ipc, creadas, red } = servicio();
  red.admin = { ok: true, habilitado: true, enlace: 'http://127.0.0.1:8790/', configurado: true, apagado: false };
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P1' }), { ok: true });
  assert.deepEqual(creadas[0].cargas, ['http://127.0.0.1:8790/']);
});

// ── El "Teléfonos" de la encargada (26/12) ─────────────────────────────────────────────────────────
async function abrirTelefonos(opciones) {
  const t = servicio(opciones);
  t.red.telefonos['http://100.80.0.7:8000'] = DE_P4;
  await t.ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: TEL });
  assert.deepEqual(await t.ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  t.lista = t.creadas[0];
  t.pedir = (que, datos, ventana = t.lista) => t.ipc.invoke('celulares:telefonos-' + que, datos, ventana.webContents);
  return t;
}

test('lista: un renglón por celular, conectados primero, con el nombre que le puso la encargada', () => {
  const l = telefonos.ordenar([...DE_P4, cel('SPR4', 'PRINCIPAL 4', { state: 'disconnected', pid: -1 }), { udid: '' }, null]);
  assert.deepEqual(l.map(c => [c.serial, c.nombre, c.conectado]), [
    ['SMAT', 'DEMONTE1', true], ['SMOTO', 'motorola moto e13', true], ['SPR1', 'PRINCIPAL 1', true], ['SPR4', 'PRINCIPAL 4', true], ['SALF', 'LUGONES MP/PP', false]]);
  assert.equal(l[3].udid, 'adb-SPR4-UcDec4 (2)._adb-tls-connect._tcp', 'dos veces el mismo celular: queda el que está conectado');
  assert.deepEqual(telefonos.ordenar('nada'), []);
});

test('el serial es el mismo por cable o por Wi-Fi, y el preload usa la misma regla', () => {
  assert.equal(telefonos.serialReal('adb-R8XX600ZABC-UcDec4 (2)._adb-tls-connect._tcp'), 'R8XX600ZABC');
  assert.equal(telefonos.serialReal('adb-R8XX600ZABC-UcDec4._adb-tls-connect._tcp'), 'R8XX600ZABC');
  assert.equal(telefonos.serialReal('R8XX600ZABC'), 'R8XX600ZABC');
  assert.equal(telefonos.serialReal('100.80.0.50:5555'), '100.80.0.50:5555');
  const regla = (archivo) => /\/\^adb-.*?\$\//.exec(fs.readFileSync(path.join(__dirname, '..', 'main', archivo), 'utf8'))[0];
  assert.equal(regla('celulares-telefonos-preload.js'), regla('celulares-telefonos.js'));
});

test('enlace de la pantalla de un celular: el mismo que arma la página de la encargada', () => {
  const url = telefonos.urlPantalla(TEL, 'SPR1');
  assert.ok(url.startsWith(TEL + '#!action=stream&udid=SPR1&player=mse&ws='));
  assert.ok(url.endsWith('&fitToScreen=true'));
  assert.equal(new URLSearchParams(url.split('#!')[1]).get('ws'), 'ws://100.80.0.7:8000/?action=proxy-adb&remote=tcp%3A8886&udid=SPR1');
  assert.equal(telefonos.udidDeEnlace(url), 'SPR1');
  assert.equal(telefonos.udidDeEnlace(TEL + '#!action=shell&udid=SPR1'), '', 'sólo pantallas');
});

test('leer la lista: cliente WebSocket propio contra un servidor de verdad (partida en varios envíos)', async (t) => {
  const crypto = require('node:crypto');
  const servidor = require('node:http').createServer((_q, r) => { r.statusCode = 404; r.end(); });
  let pedida = '';
  servidor.on('upgrade', (q, s) => {
    s.on('error', () => {});
    pedida = q.url;
    const clave = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + clave + '\r\n\r\n');
    const texto = Buffer.from(JSON.stringify({ id: -1, type: 'devicelist', data: { id: 'x', name: 'PC', list: [...DE_P4, cel('LARGO', 'ñandú '.repeat(40))] } }));
    const cuadro = (fin, tipo, cuerpo) => {
      const cabeza = cuerpo.length < 126 ? Buffer.from([(fin ? 0x80 : 0) | tipo, cuerpo.length]) : Buffer.from([(fin ? 0x80 : 0) | tipo, 126, cuerpo.length >> 8, cuerpo.length & 255]);
      return Buffer.concat([cabeza, cuerpo]);
    };
    const todo = Buffer.concat([cuadro(true, 9, Buffer.from('ping')), cuadro(false, 1, texto.subarray(0, 100)), cuadro(true, 0, texto.subarray(100))]);
    s.write(todo.subarray(0, 57));
    setTimeout(() => s.write(todo.subarray(57)), 30);
  });
  await new Promise(r => servidor.listen(0, '127.0.0.1', r));
  t.after(() => { servidor.close(); servidor.closeAllConnections(); });
  const url = `http://127.0.0.1:${servidor.address().port}/`;
  const l = await telefonos.leerLista(url + '#!action=stream&udid=x', { espera: 3000 });
  assert.equal(pedida, '/?action=goog-device-list');
  assert.equal(l.length, 6);
  assert.equal(l.find(c => c.serial === 'SPR4').nombre, 'PRINCIPAL 4');
  assert.ok(l.find(c => c.serial === 'LARGO').nombre.length <= 60);
  servidor.removeAllListeners('upgrade');
  servidor.on('upgrade', (_q, s) => s.end('HTTP/1.1 400 Bad Request\r\n\r\n'));
  assert.equal(await telefonos.leerLista(url, { espera: 1000 }), null, 'no es un Teléfonos');
  const colgadas = [];
  servidor.removeAllListeners('upgrade');
  servidor.on('upgrade', (_q, s) => { s.on('error', () => {}); colgadas.push(s); });
  const antes = Date.now();
  assert.equal(await telefonos.leerLista(url, { espera: 200 }), null, 'no contesta: no se queda esperando');
  assert.ok(Date.now() - antes < 1500);
  colgadas.forEach(s => s.destroy());
  assert.equal(await telefonos.leerLista('nada'), null);
});

test('Teléfonos: cada celular en su ventana, una sola por celular, con su nombre y sin menú; la lista puede cerrarse', async () => {
  const { creadas, lista, pedir, ipc } = await abrirTelefonos();
  const r = await pedir('lista', { celulares: DE_P4 });
  assert.equal(r.oficina, 'P4');
  assert.deepEqual(r.celulares[0], { serial: 'SMAT', udid: 'SMAT', nombre: 'DEMONTE1', conectado: true, visible: true });
  assert.deepEqual(await pedir('ver', { serial: 'SPR4' }), { ok: true, nueva: true });
  assert.deepEqual(await pedir('ver', { serial: 'SPR4' }), { ok: true, nueva: false });
  assert.deepEqual(await pedir('ver', { serial: 'NO-ESTA' }), { ok: false });
  assert.equal(creadas.length, 2, 'tocar dos veces trae la misma ventana');
  const v = creadas[1];
  assert.equal(v.opts.title, 'PRINCIPAL 4 · P4');
  assert.ok(v.sinMenu, 'los atajos del menú (Ctrl+W, zoom) no se comen teclas del celular');
  assert.match(v.cargas[0], /udid=adb-SPR4-UcDec4/);
  assert.equal(v.opts.webPreferences.partition, lista.opts.webPreferences.partition);
  assert.equal(v.webContents._abrir({ url: TEL }).action, 'deny');
  // "Ver pantalla" de la página de la encargada (por si la lista de NODO no se pudo armar): mismo resultado.
  assert.equal(lista.webContents._abrir({ url: telefonos.urlPantalla(TEL, 'SMAT') }).action, 'deny');
  assert.equal(creadas.length, 3);
  assert.equal(creadas[2].opts.title, 'DEMONTE1 · P4');
  lista.destroy();
  assert.ok(!v.destruida, 'cerrar la lista no cierra los celulares abiertos');
  await ipc.invoke('celulares:olvidar', { pcCodigo: 'P4' });
  assert.ok(v.destruida && creadas[2].destruida, 'desconectar sí');
});

test('Teléfonos: la oficina elige qué celulares ve, queda guardado y se puede volver a ver todos', async () => {
  const dir = carpeta();
  const a = await abrirTelefonos({ carpeta: dir });
  const visibles = async (t) => (await t.pedir('lista', { celulares: DE_P4 })).celulares.filter(c => c.visible).map(c => c.serial);
  assert.equal((await visibles(a)).length, 5, 'de entrada se ven todos');
  assert.deepEqual(await a.pedir('elegir', { seriales: ['SMAT', 'SALF', 'INVENTADO', 7] }), { ok: true });
  const b = await abrirTelefonos({ carpeta: dir });
  assert.deepEqual(await visibles(b), ['SMAT', 'SALF'], 'también después de reiniciar NODO');
  const r = await b.ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'REFERIDOS' } });
  assert.deepEqual(r.opciones.map(o => o.nombre), ['DEMONTE1', 'LUGONES MP/PP'], 'para pagar sólo ofrece los de la oficina');
  assert.deepEqual(await b.pedir('elegir', { seriales: null }), { ok: true });
  assert.equal((await visibles(b)).length, 5);
});

// ── Los Estados en la ventana de Celulares (29/12) ─────────────────────────────────────────────────
// Juan lo pidió el 4/12, el 21/12 y el 29/12: con el enlace de siempre también. Van en un programa aparte
// (celulares-estados.js, con sus tests en celulares-estados.test.cjs); acá, qué hace la ventana con él.
function estadosFalsos() {
  const f = { puerto: 51000, iniciadas: [], anda: true, actual: null, caer: null };
  f.iniciar = async (pc) => {
    f.iniciadas.push(pc);
    if (!f.anda) return null;
    if (!f.actual || f.actual.pc !== pc) f.actual = { pc, origen: `http://127.0.0.1:${++f.puerto}` };
    return { origen: f.actual.origen, url: f.actual.origen + '/?llave=x' };
  };
  f.alCaer = (hacer) => { f.caer = async () => { f.actual = null; await hacer(); }; };
  f.detener = (origen) => { if (f.actual && f.actual.origen === origen) f.actual = null; };
  return f;
}

test('Estados: con el enlace de siempre la ventana es la de los celulares con sus Estados', async () => {
  const estados = estadosFalsos();
  const { ipc, creadas, lista, pedir, llamadas } = await abrirTelefonos({ estados, areaUtil: () => ({ x: 0, y: 0, width: 1366, height: 728 }) });
  assert.deepEqual(lista.cargas, ['http://127.0.0.1:51001/?llave=x']);
  assert.deepEqual([lista.opts.x, lista.opts.width, lista.opts.height], [0, 976, 728], 'en 1366 × 768 queda lugar para un celular al lado');
  const { additionalArguments, sandbox, contextIsolation, partition } = lista.opts.webPreferences;
  assert.deepEqual(additionalArguments, ['--nodo-estados=http://127.0.0.1:51001', '--nodo-servidor=' + TEL]);
  assert.ok(sandbox && contextIsolation && partition.startsWith(PARTICION), 'aislada y con la sesión de su oficina');
  assert.equal(lista.webContents._abrir({ url: TEL }).action, 'deny');
  let frenada = false;
  lista.webContents._on['will-navigate']({ preventDefault: () => { frenada = true; } }, TEL);
  assert.ok(frenada, 'esa ventana no sale de la pantalla de NODO');
  assert.equal((await pedir('lista', { celulares: DE_P4 })).celulares.find(c => c.serial === 'SPR4').udid, 'adb-SPR4-UcDec4 (2)._adb-tls-connect._tcp', 'los Estados necesitan el nombre interno para llegar al celular');
  assert.deepEqual(await pedir('reconectar'), { ok: true });
  assert.equal(llamadas.at(-1), TEL + 'gw-reconnect-caidos');
  await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' });
  assert.equal(creadas.length, 1, 'tocar de nuevo trae la misma');
  assert.equal(lista.cargas.length, 1, 'y no la recarga');
  lista.destroy();
  assert.equal(estados.actual, null, 'al cerrarla se apaga el programa');
});

test('Estados: la pantalla que abrió Publicar se cierra al terminar y deja el lugar para el celular siguiente', async () => {
  const { creadas, pedir } = await abrirTelefonos({ estados: estadosFalsos(), areaUtil: () => ({ x: 0, y: 0, width: 1366, height: 728 }) });
  await pedir('lista', { celulares: DE_P4 });
  await pedir('ver', { serial: 'SPR1' });
  await pedir('ver', { serial: 'SPR4' });
  assert.deepEqual(creadas.slice(1).map(v => v.opts.x), [976, 586], 'uno al lado del otro desde la derecha');
  assert.deepEqual(await pedir('cerrar', { serial: 'SPR1' }), { ok: true });
  assert.ok(creadas[1].destruida && !creadas[2].destruida);
  await pedir('ver', { serial: 'SMAT' });
  assert.equal(creadas[3].opts.x, 976, 'ocupa el lugar que quedó libre, no el que sigue');
  assert.deepEqual(await pedir('cerrar', { serial: 'NO-ESTA' }), { ok: true });
});

test('Estados: si no arrancan quedan los celulares con la lista de NODO; al volver a tocar, si arrancan, se cambia', async () => {
  const estados = Object.assign(estadosFalsos(), { anda: false });
  const { ipc, creadas, lista } = await abrirTelefonos({ estados });
  assert.deepEqual(lista.cargas, [TEL], 'los celulares se abren igual');
  assert.equal(lista.opts.webPreferences.additionalArguments, undefined);
  lista.destroy();
  estados.motivo = 'ocupado';
  await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' });
  assert.deepEqual(creadas[1].opts.webPreferences.additionalArguments, ['--nodo-sin-estados=ocupado'], 'los tiene otro NODO de esta PC: se lo dice');
  estados.anda = true;
  await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' });
  assert.ok(creadas[1].destruida);
  assert.equal(creadas.length, 3);
  assert.match(creadas[2].cargas[0], /^http:\/\/127\.0\.0\.1:/);
  assert.ok(estados.actual, 'cerrar la vieja no apaga los Estados de la nueva');
});

test('Estados: si el programa se corta se levanta solo; si no se sostiene, queda la lista y no se reintenta para siempre', async () => {
  const estados = estadosFalsos();
  const { creadas, svc } = await abrirTelefonos({ estados });
  for (let i = 1; i <= 3; i++) {
    await estados.caer();
    assert.equal(creadas.length, i + 1);
    assert.ok(creadas[i - 1].destruida && !creadas[i].destruida, 'siempre hay una sola ventana');
    assert.equal(creadas[i].cargas[0], estados.actual.origen + '/?llave=x', 'y su programa sigue prendido');
  }
  await estados.caer();
  assert.deepEqual(creadas.at(-1).cargas, [TEL]);
  assert.equal(estados.iniciadas.length, 4);
  assert.equal(svc.ventana, creadas.at(-1));
});

test('Estados: el enlace de NODO Celulares ya trae los suyos; cambiar de uno a otro apaga los de esta PC', async () => {
  const estados = estadosFalsos();
  const { ipc, creadas } = await abrirTelefonos({ estados });
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(creadas.at(-1).cargas, [ENLACE_A]);
  assert.ok(creadas[0].destruida);
  assert.equal(estados.actual, null);
  assert.equal(estados.iniciadas.length, 1);
});

test('Teléfonos: sólo sus ventanas pueden pedirle cosas a NODO, y cada una lo suyo', async () => {
  const { ipc, creadas, copiados, pedir } = await abrirTelefonos();
  await pedir('lista', { celulares: DE_P4 });
  await pedir('ver', { serial: 'SMAT' });
  assert.deepEqual(await pedir('copiar', { texto: 'alias.falso' }), { ok: false }, 'la lista no escribe en el portapapeles');
  assert.deepEqual(await pedir('copiar', { texto: 'juan.perez.mp' }, creadas[1]), { ok: true });
  assert.deepEqual(copiados, ['juan.perez.mp']);
  assert.deepEqual(await pedir('elegir', { seriales: ['SMAT'] }, creadas[1]), { ok: false });
  assert.deepEqual(await ipc.invoke('celulares:telefonos-ver', { serial: 'SMAT' }), { ok: false }, 'sin ventana de celulares: no');
  assert.deepEqual(await ipc.invoke('celulares:telefonos-lista', { celulares: DE_P4 }, {}), { ok: false });
});

test('Teléfonos: si la PC se apaga, la ventana avisa y vuelve a probar sola; no pide otro enlace', async (t) => {
  const { creadas, caidas } = await abrirTelefonos();
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const v = creadas[0];
  v.webContents._on['did-fail-load']({}, -102, 'ERR_CONNECTION_REFUSED', TEL, true);
  assert.match(decodeURIComponent(v.cargas.at(-1)), /Se vuelve a conectar solo/);
  t.mock.timers.tick(5000);
  assert.equal(v.cargas.at(-1), TEL);
  t.mock.timers.tick(60000);
  assert.deepEqual(caidas, []);
});

test('Teléfonos: billetera de un retiro y línea caída abren la pantalla de su celular; la app la abre el operador', async () => {
  const { ipc, creadas } = await abrirTelefonos();
  const abrirEn = (objetivo, mas) => ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo, ...mas });
  assert.deepEqual(await abrirEn({ tipo: 'billetera', nombre: 'DEMONTE MP' }), { ok: true, celular: 'DEMONTE1', app: 'Mercado Pago', aMano: true });
  assert.equal(creadas.at(-1).opts.title, 'DEMONTE1 · P4');
  assert.deepEqual(await abrirEn({ tipo: 'linea', nombre: 'Principal 4' }), { ok: true, celular: 'PRINCIPAL 4', app: 'WhatsApp', aMano: true });
  assert.deepEqual(await abrirEn({ tipo: 'billetera', nombre: 'LUGONES MP' }), { ok: false, motivo: 'celular-desconectado', celular: 'LUGONES MP/PP' });
  assert.equal((await abrirEn({ tipo: 'billetera', nombre: 'PALA UALA' })).motivo, 'elegir', 'si no se sabe cuál es, pregunta');
  assert.equal((await abrirEn({ tipo: 'billetera', nombre: 'PALA UALA' }, { serial: 'SPR4' })).celular, 'PRINCIPAL 4');
  assert.equal((await abrirEn({ tipo: 'billetera', nombre: 'PALA UALA' })).celular, 'PRINCIPAL 4', 'una sola vez, aunque el celular vuelva por Wi-Fi con otro nombre interno');
});

// ── Abrir la billetera o la línea en su celular (21/12) ─────────────────────────────────────────────
const CELULARES_P4 = [
  { serial: 'S-MAT', nombre: 'DEMONTE1', marca: 'billetera', conectado: true },
  { serial: 'S-ALF', nombre: 'LUGONES', marca: 'billetera', conectado: true },
  { serial: 'S-PR4', nombre: 'PRINCIPAL 4', marca: 'principal', conectado: true },
  { serial: 'S-OFF', nombre: 'PAREDES', marca: 'billetera', conectado: false },
];
function paginaNodoCelulares({ celulares = CELULARES_P4, vieja = false, appFalla = '' } = {}) {
  const abiertos = [];
  paginaFalsa = async (codigo, gesto) => {
    if (codigo.startsWith('typeof verPantalla')) return true;
    if (codigo === "pedir('/api/celulares')") return { oficina: 'P4', celulares };
    const m = /\}\)\("([^"]+)", "([^"]+)"\)$/.exec(codigo);
    if (m) {
      abiertos.push({ serial: m[1], app: m[2], gesto });
      if (vieja) return { ok: true, viejo: true };
      if (appFalla) return { ok: false, error: appFalla };
      const nombres = { whatsapp: 'WhatsApp', mercadopago: 'Mercado Pago', uala: 'Ualá', billetera: 'Mercado Pago' };
      return { ok: true, app: m[2], nombre: nombres[m[2]] };
    }
    throw new Error('código inesperado: ' + codigo.slice(0, 60));
  };
  return abiertos;
}

test('abrir billetera: el celular con el mismo nombre, Mercado Pago o Ualá según la billetera, y la ventana de la oficina queda escondida', async () => {
  const { ipc, creadas } = servicio();
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  const abiertos = paginaNodoCelulares();
  const r = await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'DEMONTE MP' } });
  assert.deepEqual(r, { ok: true, celular: 'DEMONTE1', app: 'Mercado Pago', sinApp: undefined });
  assert.deepEqual(abiertos, [{ serial: 'S-MAT', app: 'mercadopago', gesto: true }]);
  assert.equal(creadas.length, 1);
  assert.equal(creadas[0].mostrada, false, 'la lista de celulares no se muestra: sólo la pantalla del celular');
  assert.deepEqual(creadas[0].cargas, [ENLACE_A]);
  await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'LUGONES UALA' } });
  assert.deepEqual(abiertos.at(-1), { serial: 'S-ALF', app: 'uala', gesto: true });
  assert.equal(creadas.length, 1, 'usa la misma ventana de la oficina');
  paginaFalsa = null;
});

test('abrir billetera: si el nombre no coincide no adivina; el operador elige una vez y queda recordado; clic derecho vuelve a preguntar', async () => {
  const dir = carpeta();
  const { ipc } = servicio({ carpeta: dir });
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  const abiertos = paginaNodoCelulares();
  const r = await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'REFERIDOS' } });
  assert.equal(r.motivo, 'elegir');
  assert.deepEqual(r.opciones.map(o => o.nombre), ['DEMONTE1', 'LUGONES', 'PAREDES'], 'sólo los celulares de billetera de esta oficina');
  assert.equal(abiertos.length, 0, 'no abre ninguno hasta que elige');
  const r2 = await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'REFERIDOS' }, serial: 'S-ALF' });
  assert.equal(r2.ok, true);
  assert.deepEqual(abiertos.at(-1), { serial: 'S-ALF', app: 'billetera', gesto: true }, 'sin marca de app: la billetera que tenga');
  const otra = servicio({ carpeta: dir });
  await otra.ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  const r3 = await otra.ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'referidos' } });
  assert.equal(r3.celular, 'LUGONES', 'recordado también después de reiniciar NODO');
  const r4 = await otra.ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'DEMONTE MP' }, elegir: true });
  assert.equal(r4.motivo, 'elegir', 'clic derecho: elegir otro celular aunque coincida el nombre');
  paginaFalsa = null;
});

test('abrir línea: WhatsApp en el celular de la línea; desconectado, sin app o con NODO Celulares viejo lo dice', async () => {
  const { ipc } = servicio();
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  let abiertos = paginaNodoCelulares();
  assert.deepEqual(await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'linea', nombre: 'Principal 4' } }), { ok: true, celular: 'PRINCIPAL 4', app: 'WhatsApp', sinApp: undefined });
  assert.deepEqual(abiertos, [{ serial: 'S-PR4', app: 'whatsapp', gesto: true }]);
  assert.equal((await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'linea', nombre: 'SOPORTE 9' } })).motivo, 'elegir');
  assert.deepEqual(await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'PAREDES UALA Bille25' } }), { ok: false, motivo: 'celular-desconectado', celular: 'PAREDES' });
  abiertos = paginaNodoCelulares({ appFalla: 'Este celular no tiene Mercado Pago' });
  const sinApp = await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'DEMONTE MP' } });
  assert.equal(sinApp.motivo, 'app'); assert.equal(sinApp.error, 'Este celular no tiene Mercado Pago');
  abiertos = paginaNodoCelulares({ vieja: true });
  assert.equal((await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'DEMONTE MP' } })).sinApp, true);
  paginaFalsa = null;
});

test('abrir en el celular sin enlace de la oficina: devuelve lo mismo que 📱 para que el panel lo resuelva', async () => {
  const { ipc, creadas } = servicio();
  paginaNodoCelulares();
  const r = await ipc.invoke('celulares:abrir-en', { pcCodigo: 'P4', objetivo: { tipo: 'billetera', nombre: 'DEMONTE MP' } });
  assert.equal(r.ok, false); assert.equal(r.motivo, 'sin-enlace');
  assert.equal(creadas.length, 0);
  paginaFalsa = null;
});

test('NODO Celulares: sólo abre apps de la lista; el comando no lleva nada que mande el operador', () => {
  const adb = require('../celulares/app/adb.js');
  assert.deepEqual(Object.keys(adb.APPS), ['whatsapp', 'mercadopago', 'uala', 'brubank', 'naranjax', 'prex', 'lemon', 'personalpay', 'cuentadni']);
  assert.equal(adb.comandoAbrir('rm -rf /'), '');
  assert.equal(adb.comandoAbrir('constructor'), '');
  assert.match(adb.comandoAbrir('whatsapp'), /^for p in com\.whatsapp com\.whatsapp\.w4b; do/);
  assert.match(adb.comandoAbrir('billetera'), /com\.mercadopago\.wallet ar\.com\.bancar\.uala;/);
  const srv = fs.readFileSync(path.join(__dirname, '..', 'celulares', 'app', 'servidor.js'), 'utf8');
  assert.match(srv, /url\.pathname === '\/api\/app' \|\| url\.pathname === '\/api\/whatsapp'/);
  assert.match(srv, /hasOwnProperty\.call\(adb\.APPS, app\)/);
  assert.match(srv, /pertenecePerfil\(c\.serial, identidad\.perfilId\)/);
});

test('NODO Celulares: el comando abre la primera app instalada (probado en un shell con Android de mentira)', { skip: require('node:child_process').spawnSync('bash', ['-c', 'exit 0']).status !== 0 }, () => {
  const { spawnSync } = require('node:child_process');
  const adb = require('../celulares/app/adb.js');
  const android = (paquetes) => 'pm(){ printf "' + paquetes.map(p => 'package:' + p).join('\\n') + '\\n"; }; '
    + 'cmd(){ for x in ' + paquetes.join(' ') + '; do [ "$6" = "$x" ] && { echo x; echo "$6/.Main"; return 0; }; done; echo "No activity found"; }; am(){ return 0; }; ';
  const correr = (paquetes, clave) => { const r = spawnSync('bash', ['-c', android(paquetes) + adb.comandoAbrir(clave)], { encoding: 'utf8' }); return { salida: r.stdout.trim(), status: r.status }; };
  if (spawnSync('bash', ['-c', 'exit 0']).status !== 0) return;
  assert.deepEqual(correr(['com.android.chrome', 'com.mercadopago.wallet', 'ar.com.bancar.uala'], 'billetera'), { salida: 'com.mercadopago.wallet', status: 0 });
  assert.deepEqual(correr(['com.brubank'], 'billetera'), { salida: 'com.brubank', status: 0 });
  assert.deepEqual(correr(['ar.com.bancar.uala'], 'uala'), { salida: 'ar.com.bancar.uala', status: 0 });
  assert.deepEqual(correr(['com.whatsapp.w4b'], 'whatsapp'), { salida: 'com.whatsapp.w4b', status: 0 });
  assert.equal(correr(['com.android.chrome'], 'mercadopago').status, 1, 'sin la app: no abre nada');
});

test('página de la oficina en NODO Celulares: cada celular con sus botones y cada botón abre lo suyo', async () => {
  const vm = require('node:vm');
  const elementos = {}; const oyentes = {}; const abiertas = []; const pedidos = [];
  const el = (id) => (elementos[id] = elementos[id] || { id, innerHTML: '', textContent: '', hidden: false, value: '', addEventListener() {} });
  ['listas', 'oficina', 'cuentaOk', 'cuentaMal', 'buscar'].forEach(el);
  const ctx = {
    console, setInterval: () => 0, setTimeout: () => 0, location: { protocol: 'http:', host: '100.70.1.2:8790', origin: 'http://100.70.1.2:8790' },
    URLSearchParams, encodeURIComponent, isSecureContext: false,
    document: { body: { dataset: { modo: 'operador' }, appendChild() {} }, getElementById: (id) => elementos[id] || null, addEventListener: (ev, f) => { oyentes[ev] = f; }, createElement: () => ({ remove() {} }), activeElement: null },
    fetch: async (url, o) => {
      pedidos.push({ url, cuerpo: o && o.body ? JSON.parse(o.body) : undefined });
      if (url === '/api/celulares') return { ok: true, json: async () => ({ oficina: 'P4', celulares: [
        { serial: 'S-MAT', nombre: 'DEMONTE1', modelo: 'moto', marca: 'billetera', conectado: true },
        { serial: 'S-PR4', nombre: 'PRINCIPAL 4', modelo: 'sam', marca: 'principal', conectado: true },
        { serial: 'S-SIN', nombre: 'SIN MARCA', modelo: 'x', marca: '', conectado: true },
      ] }) };
      if (url === '/api/app') return { ok: true, json: async () => ({ ok: true, app: 'mercadopago', nombre: 'Mercado Pago' }) };
      return { ok: false, json: async () => ({}) };
    },
  };
  ctx.window = ctx; ctx.window.open = (url, nombre) => { abiertas.push({ url, nombre }); return { focus() {} }; };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'celulares', 'app', 'pagina', 'celulares.js'), 'utf8'), ctx);
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  const html = elementos.listas.innerHTML;
  const botonesDe = (serial) => [...html.matchAll(new RegExp('data-app="(\\w+)" data-serial="' + serial + '"', 'g'))].map(m => m[1]);
  assert.deepEqual(botonesDe('S-MAT'), ['billetera'], 'celular de billetera: botón Billetera');
  assert.deepEqual(botonesDe('S-PR4'), ['whatsapp'], 'línea: botón WhatsApp');
  assert.deepEqual(botonesDe('S-SIN'), ['whatsapp', 'billetera'], 'sin marca: los dos');
  assert.match(html, /data-ver="S-MAT"/);
  const boton = { dataset: { app: 'billetera', serial: 'S-MAT' }, disabled: false, closest() { return this; } };
  await oyentes.click({ target: boton });
  await new Promise(r => setImmediate(r));
  assert.match(abiertas.at(-1).url, /^http:\/\/100\.70\.1\.2:8790\/pantalla\/#!.*udid=S-MAT/, 'abre la pantalla de ese celular');
  assert.deepEqual(pedidos.find(p => p.url === '/api/app').cuerpo, { serial: 'S-MAT', app: 'billetera' }, 'y le pide la billetera');
  const r = await ctx.abrirEnCelular('S-PR4', 'whatsapp');
  assert.equal(r.ok, true, 'la función que usa NODO devuelve si se abrió');
  const ver = { dataset: { ver: 'S-PR4' }, closest() { return this; } };
  await oyentes.click({ target: ver });
  assert.match(abiertas.at(-1).url, /udid=S-PR4/, 'Ver pantalla abre la pantalla');
});

test('panel: los botones del retiro, la carga y la línea caída hacen lo suyo (código real del panel y de main)', async () => {
  const vm = require('node:vm');
  const raiz = path.join(__dirname, '..', 'renderer');
  const { ipc } = servicio();
  await ipc.invoke('celulares:guardar-enlace', { pcCodigo: 'P4', enlace: ENLACE_A });
  const abiertos = paginaNodoCelulares();
  const toasts = []; let portapapeles = ''; const elegidos = [];
  const select = { value: 'B1', selectedOptions: [{ textContent: 'DEMONTE mp — $ 65.494' }] };
  const ctx = {
    console: { log() {}, warn() {} }, setTimeout,
    document: { getElementById: (id) => (id === 'portalJobBilletera' ? select : null) },
    navigator: { clipboard: { writeText: async (t) => { portapapeles = t; } } },
    toast: (m) => toasts.push(m),
    pcOperativa: 'P4',
    billeteras: [{ ID_BILLETERA: 'B1', NOMBRE_VISIBLE: 'DEMONTE mp' }, { ID_BILLETERA: 'B2', NOMBRE_VISIBLE: 'REFERIDOS' }],
    ctrlElectron: {
      celularesAbrir: (pc) => ipc.invoke('celulares:abrir', { pcCodigo: pc }),
      celularesEstado: (pc) => ipc.invoke('celulares:estado', { pcCodigo: pc }),
      celularesGuardarEnlace: (pc, e) => ipc.invoke('celulares:guardar-enlace', { pcCodigo: pc, enlace: e }),
      celularesOlvidar: (pc) => ipc.invoke('celulares:olvidar', { pcCodigo: pc }),
      celularesAbrirEn: (pc, objetivo, extra) => ipc.invoke('celulares:abrir-en', { pcCodigo: pc, objetivo, serial: extra && extra.serial, elegir: !!(extra && extra.elegir) }),
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(raiz, 'core', 'celulares.js'), 'utf8'), ctx);
  vm.runInContext('_celularesElegirCelular = async function(titulo, opciones){ elegidosPorOperador.push({ titulo: titulo, opciones: opciones.map(function(o){ return o.nombre; }) }); return "S-ALF"; }', Object.assign(ctx, { elegidosPorOperador: elegidos }));
  // El botón como lo arma la ventana Aprobar: se aprieta con su onclick, con this = el botón.
  const modal = fs.readFileSync(path.join(raiz, 'portal', 'operation-modal.js'), 'utf8');
  const onclickDe = (para) => { const m = new RegExp('data-para="' + para + '"[^>]*onclick="([^"]+)"').exec(modal); assert.ok(m, 'falta el botón de ' + para); return m[1]; };
  const apretar = (onclick, boton) => vm.runInContext('(function(){ return ' + onclick + '; })', ctx).call(boton);
  await apretar(onclickDe('retiro'), { dataset: { para: 'retiro', valor: 'juan.perez.mp' } });
  assert.equal(portapapeles, 'juan.perez.mp', 'copió el alias');
  assert.deepEqual(abiertos.at(-1), { serial: 'S-MAT', app: 'mercadopago', gesto: true }, 'abrió Mercado Pago en el celular de DEMONTE');
  assert.match(toasts.at(-1), /^Alias\/CBU copiado\. Se abrió Mercado Pago en DEMONTE1\. Tocá donde va el alias o CBU y apretá Ctrl\+V\.$/);
  select.value = 'B2';
  await apretar(onclickDe('carga'), { dataset: { para: 'carga' } });
  assert.deepEqual(JSON.parse(JSON.stringify(elegidos.at(-1))), { titulo: '¿En qué celular está REFERIDOS?', opciones: ['DEMONTE1', 'LUGONES', 'PAREDES'] });
  assert.match(toasts.at(-1), /^Se abrió Mercado Pago en LUGONES\. Fijate en la actividad si entró la plata\.$/);
  assert.equal(portapapeles, 'juan.perez.mp', 'en una carga no copia nada');
  const lineas = fs.readFileSync(path.join(raiz, 'core', 'configuracion-y-estado.js'), 'utf8');
  const m = /data-linea="[^>]*?onclick="([^"]+)"/.exec(lineas);
  assert.ok(m, 'falta el botón de la línea');
  await apretar(m[1], { dataset: { linea: 'PRINCIPAL 4' } });
  assert.deepEqual(abiertos.at(-1), { serial: 'S-PR4', app: 'whatsapp', gesto: true });
  assert.equal(toasts.at(-1), 'Se abrió WhatsApp en PRINCIPAL 4.');
  paginaFalsa = null;
});

test('el panel tiene el botón para cambiar o desconectar el enlace, visible y con clic derecho', () => {
  const raiz = path.join(__dirname, '..', 'renderer');
  const tpl = fs.readFileSync(path.join(raiz, 'panel.template.html'), 'utf8');
  assert.doesNotMatch(tpl, /navCelularesCambiar/, 'un solo botón: cambiar el enlace es con clic derecho');
  assert.match(fs.readFileSync(path.join(raiz, 'styles', 'base.css'), 'utf8'), /#navCelulares::before\{content:"\\1F4F1"\}/, 'con la barra angosta se ve el ícono');
  assert.match(tpl, /id="navCelulares"[^>]*oncontextmenu="event.preventDefault\(\);nodoCambiarCelulares\(\)"/);
  const cel = fs.readFileSync(path.join(raiz, 'core', 'celulares.js'), 'utf8');
  assert.match(cel, /window\.nodoCambiarCelulares = async function/);
  assert.match(cel, /celularesOlvidar\(pc\)/);
  assert.match(cel, /apagados desde el admin/);
  assert.match(cel, /la asignó la encargada/);
  assert.doesNotMatch(cel, /_celularesElegirPc|Tocá la de esta oficina/, 'el operador no elige entre PCs de otras oficinas');
  const pre = fs.readFileSync(path.join(__dirname, '..', 'app-preload.js'), 'utf8');
  assert.match(pre, /celularesOlvidar: \(pcCodigo\) => ipcRenderer\.invoke\('celulares:olvidar'/);
});

test('el panel tiene el botón oculto, lo revisa al resolver la oficina y pide el enlace sin prompt()', () => {
  const raiz = path.join(__dirname, '..', 'renderer');
  const tpl = fs.readFileSync(path.join(raiz, 'panel.template.html'), 'utf8');
  assert.match(tpl, /id="navCelulares"[^>]*class="nav-btn hidden"[^>]*onclick="nodoAbrirCelulares\(this\)"/);
  const sesion = fs.readFileSync(path.join(raiz, 'core', 'chunior-sesion-y-billeteras.js'), 'utf8');
  assert.match(sesion, /nodoCelularesRevisar\(pcCodigoNuevo\)/);
  const manifest = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest.json'), 'utf8'));
  assert.ok(manifest.blocks.some((b) => b.sources.includes('core/celulares.js')));
  const cel = fs.readFileSync(path.join(raiz, 'core', 'celulares.js'), 'utf8');
  assert.match(cel, /nodoPedirTexto\(/);
  assert.doesNotMatch(cel, /\bprompt\(/);
});
