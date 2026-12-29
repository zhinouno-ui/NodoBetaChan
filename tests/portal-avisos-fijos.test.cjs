'use strict';
// Avisos fijos del Portal (Juan, 26/12). El de "cambió la cuenta para transferir" se sacó el mismo día: usan dos cuentas
// que se turnan todo el tiempo y obligaba a cada jugador a tocar un cartel.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = fs.readFileSync(path.join(__dirname, '..', 'Portal'), 'utf8').replace(/\r\n/g, '\n');
const codigo = P.slice(P.indexOf('const _avisos={'), P.indexOf('// ── Cuándo cambió la clave'));

function armar(respuesta, extra = {}) {
  const mem = {}, llamadas = [], toasts = [], nodos = {};
  const nodo = () => ({ innerHTML: '', placeholder: '', classList: { c: new Set(), contains(x) { return this.c.has(x); }, toggle(x, v) { v ? this.c.add(x) : this.c.delete(x); }, add(x) { this.c.add(x); }, remove(x) { this.c.delete(x); } }, focus() {}, click() { this.tocado = true; }, remove() {}, appendChild() {}, querySelector: () => null, scrollIntoView() {} });
  ['widget', 'avisosBar', 'freeInput', 'composeFileInput'].forEach((k) => { nodos[k] = nodo(); });
  nodos.widget.classList.add('open');
  const ctx = { state: Object.assign({ usuario: 'ana', telefono: '1100000002', publicCode: 'rt-demo', pcCodigo: 'PX', screen: 'home', billetera: { id: 1, alias: 'cuenta.uno', titular: 'Demo Uno' } }, extra),
    PORTAL_VER: 'vX', $: (id) => nodos[id], tieneSolicitudPendiente: () => false, solicitudIdValido: () => null, _infoNavegador: () => 'Prueba', _sincronizarSolicitudActiva: async () => false,
    normalize: (x) => (Array.isArray(x) ? x[0] : x), _esRpcInexistente: (e) => e.code === 'PGRST202', esc: (s) => String(s).replace(/</g, '&lt;').replace(/"/g, '&quot;'), escMsg: (s) => String(s).replace(/</g, '&lt;'),
    haptic() {}, bumpUnread() { ctx.sinLeer = (ctx.sinLeer || 0) + 1; }, showOperatorBubble() {}, notificarLocal() {}, obtenerBilletera: async () => null, goChat() { ctx.state.screen = 'chat'; }, renderHome() {}, startEstadoPoll() {}, _fechaCorta: () => 'hoy',
    toast: (t) => toasts.push(t), _enviando: false,
    localStorage: { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } },
    document: { visibilityState: 'visible', querySelectorAll: () => [], createElement: nodo }, setInterval() {}, setTimeout: (f, ms) => { if (ms < 1000) return setTimeout(f, 0); }, Date, Number, String, JSON, Promise, Set, Math,
    rpc: async (n, p) => { llamadas.push(p); return typeof respuesta === 'function' ? respuesta(p) : respuesta; } };
  vm.createContext(ctx); vm.runInContext(codigo + '\nthis.A=_avisos;', ctx);
  return { ctx, nodos, llamadas, toasts, mem };
}
const con = (avisos) => ({ data: { ok: true, activa: true, avisos }, error: null });
const aviso = (id, tipo, mas) => Object.assign({ id, tipo, texto: 'Hola <b>', creado: '2026-12-26T12:00:00Z', abierto: true }, mas);

test('el aviso queda a la vista, escapado, y al cambiar de pantalla baja a un renglón sin irse', async () => {
  const h = armar(con([aviso(1, 'RETIRO')]));
  await h.ctx.avisosLeer(true);
  assert.match(h.nodos.avisosBar.innerHTML, /Sobre tu retiro/); assert.match(h.nodos.avisosBar.innerHTML, /Hola &lt;b/);
  h.ctx.avisosPantalla();
  assert.match(h.nodos.avisosBar.innerHTML, /Sobre tu retiro/); assert.ok(!/Hola/.test(h.nodos.avisosBar.innerHTML));
  assert.equal(h.nodos.avisosBar.classList.contains('hidden'), false);
});
test('le cuenta a NODO la pantalla y sólo marca visto con el portal abierto', async () => {
  const h = armar(con([aviso(1, 'TEXTO')]));
  h.nodos.widget.classList.remove('open');
  await h.ctx.avisosLeer(true); await h.ctx.avisosLeer(true);
  assert.equal(h.llamadas[1].p_ve.pantalla, 'casino'); assert.equal(h.llamadas[1].p_vistos, null); assert.equal(h.ctx.sinLeer, 1, 'avisa una sola vez');
  h.nodos.widget.classList.add('open'); await h.ctx.avisosLeer(true);
  assert.deepEqual([...h.llamadas[2].p_vistos], [1]);
});
test('la imagen cierra el pedido de comprobante; un texto suelto no', async () => {
  const h = armar(con([aviso(7, 'COMPROBANTE')]));
  await h.ctx.avisosLeer(true); await h.ctx.avisoHacer(7);
  assert.equal(h.nodos.composeFileInput.tocado, true);
  const n = h.llamadas.length;
  h.ctx.avisosTrasMensaje(false); await new Promise((r) => setTimeout(r, 5)); assert.equal(h.llamadas.length, n);
  h.ctx.avisosTrasMensaje(true); await new Promise((r) => setTimeout(r, 5)); assert.equal(h.llamadas.at(-1).p_hecho, 7);
});
test('una oficina apagada, o un servidor que no lo conoce, no se consulta más', async () => {
  for (const r of [{ data: { ok: true, activa: false } }, { data: null, error: { code: 'PGRST202' } }]) {
    const h = armar(r); await h.ctx.avisosLeer(true); await h.ctx.avisosLeer(true); assert.equal(h.llamadas.length, 1);
  }
});
test('un aviso viejo de cambio de cuenta no se le muestra ni le pide tocar nada, y no queda rastro del cartel', async () => {
  const h = armar(con([aviso(3, 'CUENTA')]));
  await h.ctx.avisosLeer(true);
  assert.equal(h.nodos.avisosBar.innerHTML, ''); assert.equal(h.ctx.sinLeer || 0, 0);
  for (const viejo of ['Cambió la cuenta para transferir', 'cuentaAntesDeEnviar', 'cuentaVigilar', 'cta-cambio', 'Ya la vi']) assert.ok(!P.includes(viejo), viejo);
});
