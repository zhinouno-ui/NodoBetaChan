'use strict';
// El casino contestó con su página de error y la solicitud quedó trabada aunque se canceló (Juan, 26/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createAutomationService } = require('../main/automation');
const { createRequestRegistry } = require('../main/request-registry');
const { createAgentWindowService } = require('../main/agent-window');
const backends = { current: { url: 'https://agentes.test/buscar', appSel: 'input', spa: false, preload: 'p.js' } };
const tic = () => new Promise((r) => setImmediate(r));

function servicio(navigate) {
  const enviados = [], requests = createRequestRegistry();
  const win = { webContents: { send: (_c, p) => enviados.push(p) } };
  const s = createAutomationService({ backends, requests, env: {}, agents: { get: () => win, ready: async () => {}, navigate, marcarLogin() {} } });
  return { s, enviados, requests };
}
test('con la página de error no se manda nada y contesta enseguida', async () => {
  const h = servicio(async () => ({ blocked: true, segundos: 40 }));
  const r = await h.s.send('buscarUsuario', 'ana');
  assert.equal(r.pageError, true); assert.match(r.message, /40 segundos/); assert.equal(h.enviados.length, 0);
});
test('cancelar mientras busca suelta en el acto y frena la página', async () => {
  const h = servicio(async () => {});
  const p = h.s.send('buscarUsuario', 'ana'); await tic();
  await h.s.send('abortarOperacion'); const r = await p; await tic();
  assert.equal(r.cancelada, true); assert.deepEqual(h.enviados.map((x) => x.method), ['buscarUsuario', 'abortarOperacion']);
  h.requests.rejectAll(new Error('fin'));
});
test('cancelar mientras la página abre: la búsqueda no llega a mandarse, ni un freno tardío', async () => {
  let abrir; const h = servicio(() => new Promise((r) => { abrir = r; }));
  const p = h.s.send('buscarUsuario', 'ana'); await h.s.send('abortarOperacion');
  assert.equal((await p).cancelada, true); abrir(); await tic(); assert.equal(h.enviados.length, 0);
});
test('una carga ya mandada no se suelta al cancelar: se espera lo que diga el casino', async () => {
  const h = servicio(async () => {}); let lista = false;
  const p = h.s.send('cargarSaldo', 100).then((r) => { lista = true; return r; }); await tic();
  await h.s.send('abortarOperacion'); await tic(); assert.equal(lista, false);
  h.requests.settle({ requestId: h.enviados[0].requestId, ok: true, result: { exito: true } }); assert.equal((await p).exito, true);
  h.requests.rejectAll(new Error('fin'));
});
test('tras tres intentos bloqueados descansa: el siguiente no vuelve a recargar', async () => {
  let cargas = 0;
  class Win extends EventEmitter {
    constructor() { super(); const wc = new EventEmitter(); this.webContents = wc; Object.assign(wc, { isLoading: () => false, getURL: () => backends.current.url, insertCSS: async () => {}, setWindowOpenHandler() {}, executeJavaScript: async (c) => (/'ready'/.test(c) ? 'error' : true) }); }
    loadURL() { cargas++; setImmediate(() => this.webContents.emit('did-finish-load')); return Promise.resolve(); }
    isDestroyed() { return false; } destroy() {} show() {}
  }
  const a = createAgentWindowService({ BrowserWindow: Win, icon: '', partition: 'x', backends, headers: { configure() {} }, requests: createRequestRegistry() });
  const r = await a.navigate(); assert.equal(r.blocked, true); const n = cargas;
  const r2 = await a.navigate(); assert.equal(r2.blocked, true); assert.ok(r2.segundos <= 45); assert.equal(cargas, n);
});
