'use strict';
// "Tu cajero todavía no ve la transferencia" en el Portal (Juan, 24/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = fs.readFileSync(path.join(__dirname, '..', 'Portal'), 'utf8').replace(/\r\n/g, '\n');
const codigo = P.slice(P.indexOf('let _esperaCarga={'), P.indexOf('// Retiros parciales (punto 3)'));

function armar(respuestas, estado = {}) {
  const nodos = {}, llamadas = [], toasts = [], avisos = [];
  const el = () => { const o = { dataset: {}, attrs: {}, innerHTML: '', botones: [{}, {}], setAttribute(k, v) { o.attrs[k] = v; }, querySelectorAll: () => o.botones, remove() { delete nodos[o.id]; } }; return o; };
  const ctx = { state: Object.assign({ pendingTipo: 'CARGA', solicitudStartedAt: Date.now() - 120000, publicCode: 'rt-demo', usuario: 'ana', billetera: { alias: 'alias.demo', titular: 'Titular <Demo>' } }, estado),
    solicitudIdValido: () => 77, normalize: (x) => x, _esRpcInexistente: (e) => e.code === 'PGRST202', _money: (n) => '$' + n, esc: (s) => String(s).replace(/</g, '&lt;'), haptic() {}, toast: (t) => toasts.push(t),
    notificarLocal: (...a) => avisos.push(a), $: (id) => nodos[id], document: { createElement: el, body: { appendChild: (n) => { nodos[n.id] = n; } } },
    rpc: async (n, p) => { llamadas.push(p); return respuestas.shift() || { data: { ok: true, activa: true, esperando: false } }; }, Date, Number, String };
  vm.createContext(ctx); vm.runInContext(codigo, ctx);
  return { ctx, nodos, llamadas, toasts, avisos };
}
const pregunta = { data: { ok: true, activa: true, esperando: true, respuesta: null } };

test('le pregunta con los datos de la cuenta, avisa una vez y manda "Ya la hice"', async () => {
  const h = armar([pregunta, { data: { ok: true, activa: true, esperando: false, respuesta: 'YA' } }]);
  await h.ctx.revisarEsperaCarga();
  assert.match(h.nodos.esperaCarga.innerHTML, /todavía no ve la transferencia/);
  assert.match(h.nodos.esperaCarga.innerHTML, /alias\.demo/); assert.match(h.nodos.esperaCarga.innerHTML, /&lt;Demo/);
  assert.equal(h.avisos.length, 1);
  await h.ctx.revisarEsperaCarga(); assert.equal(h.llamadas.length, 1, 'no pregunta de nuevo antes de 15 s');
  await h.ctx.responderEsperaCarga('YA');
  assert.equal(h.llamadas[1].p_respuesta, 'YA'); assert.equal(h.nodos.esperaCarga, undefined);
});
test('"Todavía no la hice" deja el cartel para avisar cuando la haga', async () => {
  const h = armar([pregunta, { data: { ok: true, activa: true, esperando: true, respuesta: 'NO' } }]);
  await h.ctx.revisarEsperaCarga(); await h.ctx.responderEsperaCarga('NO');
  assert.match(h.nodos.esperaCarga.innerHTML, /Hacela y avisanos/); assert.ok(!/Todavía no la hice/.test(h.nodos.esperaCarga.innerHTML));
});
test('no molesta antes de tiempo, en un retiro, ni donde está apagado', async () => {
  const a = armar([], { solicitudStartedAt: Date.now() - 60000 }); await a.ctx.revisarEsperaCarga(); assert.equal(a.llamadas.length, 0);
  const b = armar([], { pendingTipo: 'RETIRO' }); await b.ctx.revisarEsperaCarga(); assert.equal(b.llamadas.length, 0);
  for (const r of [{ data: { ok: true, activa: false } }, { error: { code: 'PGRST202' } }]) {
    const c = armar([r]); await c.ctx.revisarEsperaCarga(); assert.equal(c.nodos.esperaCarga, undefined);
    assert.equal(vm.runInContext('_esperaCarga.apagada', c.ctx), true);
  }
});
test('si no hay conexión el cartel queda y se puede reintentar', async () => {
  const h = armar([pregunta, { error: { message: 'x' } }]);
  await h.ctx.revisarEsperaCarga(); await h.ctx.responderEsperaCarga('YA');
  assert.ok(h.nodos.esperaCarga); assert.equal(h.nodos.esperaCarga.botones[0].disabled, false); assert.match(h.toasts[0], /cajero/);
});
