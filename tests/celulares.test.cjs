const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCelularesService, enlaceSeguro, PARTICION } = require('../main/celulares');

// Celulares de la oficina (4/12): el botón aparece sólo con la oficina prendida, el enlace (con la clave
// de la PC del encargado) nunca sale del main, y la ventana no navega fuera de ese servidor.

function fakeIpc() {
  const h = new Map();
  return { handle: (n, f) => h.set(n, f), invoke: (n, p) => h.get(n)({}, p) };
}
function fakeContents() {
  const on = {};
  return {
    on: (ev, f) => { on[ev] = f; }, once: (ev, f) => { on[ev] = f; }, _on: on,
    setWindowOpenHandler(f) { this._abrir = f; }
  };
}
function fakeBrowserWindow() {
  const creadas = [];
  class W {
    constructor(opts) { this.opts = opts; this.webContents = fakeContents(); this.cargas = []; this._on = {}; this.destruida = false; creadas.push(this); }
    loadURL(u) { this.cargas.push(u); return Promise.resolve(); }
    isDestroyed() { return this.destruida; }
    destroy() { this.destruida = true; if (this._on.closed) this._on.closed(); }
    isMinimized() { return false; }
    restore() {} show() {} focus() {}
    on(ev, f) { this._on[ev] = f; } once(ev, f) { this._on[ev] = f; }
  }
  return { W, creadas };
}
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', PANEL_DATA_SECRET: 's' };
function fakeFetch(respuesta, llamadas = []) {
  return async (url, opts) => { llamadas.push({ url, body: JSON.parse(opts.body) }); return { ok: true, json: async () => respuesta }; };
}

test('enlaceSeguro sólo deja http y https', () => {
  assert.equal(enlaceSeguro('http://100.64.0.5:8790/?k=abc'), 'http://100.64.0.5:8790/?k=abc');
  assert.equal(enlaceSeguro('https://algo.trycloudflare.com/?k=abc'), 'https://algo.trycloudflare.com/?k=abc');
  assert.equal(enlaceSeguro('javascript:alert(1)'), null);
  assert.equal(enlaceSeguro('file:///C:/x'), null);
  assert.equal(enlaceSeguro(''), null);
});

test('estado: con la oficina prendida avisa que se muestra, pero no pasa el enlace', async () => {
  const ipc = fakeIpc(); const llamadas = [];
  const { W } = fakeBrowserWindow();
  createCelularesService({ BrowserWindow: W, ipcMain: ipc, env: ENV, fetch: fakeFetch({ ok: true, habilitado: true, enlace: 'http://10.0.0.2:8790/?k=CLAVE' }, llamadas) });
  const r = await ipc.invoke('celulares:estado', { pcCodigo: 'P4' });
  assert.deepEqual(r, { ok: true, habilitado: true });
  assert.ok(!JSON.stringify(r).includes('CLAVE'));
  assert.match(llamadas[0].url, /\/rest\/v1\/rpc\/panel_get_celulares$/);
  assert.deepEqual(llamadas[0].body, { p_secret: 's', p_pc_codigo: 'P4' });
});

test('apagada, sin enlace, con enlace raro o sin secret: el botón no aparece', async () => {
  for (const [env, resp] of [
    [ENV, { ok: true, habilitado: false }],
    [ENV, { ok: true, habilitado: true, enlace: '' }],
    [ENV, { ok: true, habilitado: true, enlace: 'javascript:alert(1)' }],
    [{ ...ENV, PANEL_DATA_SECRET: '' }, { ok: true, habilitado: true, enlace: 'http://10.0.0.2:8790/' }],
    [ENV, { code: 'P0001', message: 'no-auth' }]
  ]) {
    const ipc = fakeIpc(); const { W } = fakeBrowserWindow();
    createCelularesService({ BrowserWindow: W, ipcMain: ipc, env, fetch: fakeFetch(resp) });
    const r = await ipc.invoke('celulares:estado', { pcCodigo: 'P4' });
    assert.equal(r.habilitado, false, JSON.stringify(resp));
  }
});

test('abrir: una sola ventana, partición propia, y cada celular en su ventana del mismo servidor', async () => {
  const ipc = fakeIpc(); const { W, creadas } = fakeBrowserWindow();
  createCelularesService({ BrowserWindow: W, ipcMain: ipc, env: ENV, fetch: fakeFetch({ ok: true, habilitado: true, enlace: 'http://10.0.0.2:8790/?k=CLAVE' }) });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: true });
  assert.equal(creadas.length, 1, 'apretar de nuevo trae la misma ventana al frente');
  const w = creadas[0];
  assert.equal(w.opts.webPreferences.partition, PARTICION);
  assert.equal(w.opts.webPreferences.nodeIntegration, false);
  assert.deepEqual(w.cargas, ['http://10.0.0.2:8790/?k=CLAVE']);
  const celular = w.webContents._abrir({ url: 'http://10.0.0.2:8790/pantalla/#!action=stream&udid=abc' });
  assert.equal(celular.action, 'allow');
  assert.equal(celular.overrideBrowserWindowOptions.webPreferences.partition, PARTICION);
  assert.equal(w.webContents._abrir({ url: 'https://otro.com/' }).action, 'deny');
  let frenada = false;
  w.webContents._on['will-navigate']({ preventDefault: () => { frenada = true; } }, 'https://otro.com/');
  assert.ok(frenada, 'no navega fuera del servidor del encargado');
});

test('abrir con la oficina apagada no crea ventana', async () => {
  const ipc = fakeIpc(); const { W, creadas } = fakeBrowserWindow();
  createCelularesService({ BrowserWindow: W, ipcMain: ipc, env: ENV, fetch: fakeFetch({ ok: true, habilitado: false }) });
  assert.deepEqual(await ipc.invoke('celulares:abrir', { pcCodigo: 'P4' }), { ok: false, motivo: 'apagado' });
  assert.equal(creadas.length, 0);
});

test('el panel tiene el botón oculto y lo revisa al resolver la oficina', () => {
  const raiz = path.join(__dirname, '..', 'renderer');
  const tpl = fs.readFileSync(path.join(raiz, 'panel.template.html'), 'utf8');
  assert.match(tpl, /id="navCelulares"[^>]*class="nav-btn hidden"[^>]*onclick="nodoAbrirCelulares\(this\)"/);
  const sesion = fs.readFileSync(path.join(raiz, 'core', 'chunior-sesion-y-billeteras.js'), 'utf8');
  assert.match(sesion, /nodoCelularesRevisar\(pcCodigoNuevo\)/);
  const manifest = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest.json'), 'utf8'));
  assert.ok(manifest.blocks.some((b) => b.sources.includes('core/celulares.js')));
});
