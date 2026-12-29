'use strict';
// Cambiar la clave desde NODO la cambia en Agentes Y se la manda al jugador (Juan, 29/12: "le enviamos la clave y no hay
// algo para cambiarla"). Antes el jugador sólo se enteraba si la había pedido él.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const leer = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const src = leer('renderer/core/automatizaciones.js');
const corte = (desde, hasta) => { const a = src.indexOf(desde), b = src.indexOf(hasta, a); assert.ok(a >= 0 && b > a, desde); return src.slice(a, b); };

function armar({ existe = true, cambio = { ok: true }, chat = { ok: true } } = {}) {
  const h = { toasts: [], chat: [], agente: [], fichas: [], modal: null, historial: [] };
  const window = { ctrlElectron: { navigateAgent: async () => { throw new Error('la ventana estaba ocupada'); } } };
  const ctx = { window, console, alert() {}, escapeHtml: String, toast: (t, c) => h.toasts.push([t, c]), ensureDrexSession: async () => true, cerrarModal() {}, pjDatosIngreso: (u) => h.fichas.push(u),
    callDrex: async (f, x) => { h.agente.push([f, x]); return f === 'buscarUsuario' ? { exists: existe } : cambio; }, registrarEnHistorial: async (x) => { h.historial.push(x); },
    _avisarClaveAlJugador: async (u, t) => { h.chat.push([u, t]); return chat; }, abrirModal: (t, c, f) => { h.modal = { t, c, f }; }, document: { getElementById: () => ({ value: ' claveNueva9 ' }) } };
  vm.createContext(ctx);
  vm.runInContext(corte('function _textoClaveNueva', '// Diecinueve lugares') + corte('async function resetClaveRapido', 'async function retirarSaldoRapido'), ctx);
  return { ...h, window, ctx, pedir: async (u) => { window.cambiarClaveJugador(u); await h.modal.f(); return h; } };
}
test('la cambia en Agentes, se la manda por el chat y deja los datos para copiar', async () => {
  const a = armar(), h = await a.pedir('jugador04');
  assert.deepEqual(h.agente, [['buscarUsuario', 'jugador04'], ['cambiarClave', 'claveNueva9']]);
  assert.equal(h.chat.length, 1); assert.equal(h.chat[0][0], 'jugador04'); assert.match(h.chat[0][1], /Nueva clave: claveNueva9\n/); assert.ok(!/\*/.test(h.chat[0][1]));
  assert.match(h.toasts.at(-1)[0], /Ya se la mandamos a jugador04/); assert.deepEqual(h.fichas, ['jugador04']);
  assert.match(h.modal.c, /se la mandamos a <b>jugador04<\/b>/, 'se avisa antes que le va a llegar');
});
test('le manda la clave que quedó de verdad en el sistema de juego', async () => {
  const h = await armar({ cambio: { ok: true, password: 'otraQueQuedo1' } }).pedir('jugador04'); assert.match(h.chat[0][1], /Nueva clave: otraQueQuedo1/);
});
test('si Agentes no la cambió, al jugador no se le dice nada', async () => {
  for (const x of [{ existe: false }, { cambio: { ok: false, message: 'no confirmó' } }]) { const h = await armar(x).pedir('jugador04'); assert.equal(h.chat.length, 0); assert.equal(h.fichas.length, 0); assert.equal(h.historial.length, 0); }
});
test('si el chat falla lo dice, y quedan los datos para pasárselos por otro lado', async () => {
  const h = await armar({ chat: null }).pedir('jugador04'); assert.match(h.toasts.at(-1)[0], /No se la pudimos mandar por el chat/); assert.equal(h.toasts.at(-1)[1], 'orange'); assert.deepEqual(h.fichas, ['jugador04']);
});
test('todos los botones de clave pasan por el mismo camino', () => {
  const acc = leer('renderer/core/chat-acciones.js'), perfil = leer('renderer/core/perfil-jugador.js');
  assert.match(acc, /chatAccionResetClave\(\)\{[\s\S]{0,160}window\.cambiarClaveJugador\(usuario\)/); assert.match(perfil, /_cambiarClaveYAvisar\(u, window\.CLAVE_ESTANDAR\)/);
  assert.match(src, /_avisarClaveAlJugador\(usuario, _textoClaveNueva\(claveFinal\)\)/, 'el pedido del jugador usa el mismo texto');
});
