'use strict';
// Juan, 26/12, sobre "Ya se le acreditó a las 12:53 a. m." en una carga pedida 8 horas después: "explica que PUEDE ser
// una vieja pero sin imposibilitar… pero en el segundo caso engancha justo". Una carga igual de hace un rato es una
// señal (con 2 minutos o menos se rechaza el 44 %); la de hace horas no se distingue de cualquier otra, y en P4 una de
// cada tres tiene otra igual en las 12 horas anteriores. Datos en renderer/chat/chat-solicitud-preview.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.join(__dirname, '..');
const FUENTE = fs.readFileSync(path.join(RAIZ, 'renderer', 'chat', 'chat-solicitud-preview.js'), 'utf8');
const MIN = 60000, HORA = 60 * MIN;
const iso = hace => new Date(Date.now() - hace).toISOString();
const fila = (hace, extra = {}) => Object.assign({ id: 'h1', usuario: 'Jugador', tipo: 'CARGA', monto: 5000, estado: 'OK', created_at: iso(hace), billetera_nombre: 'MP 1', operador: 'op1', solicitud_id: '900' }, extra);

function chat(o = {}){
  const caja = { innerHTML: '', classList: { oculto: false, add(){ this.oculto = true; }, remove(){ this.oculto = false; } } };
  const window = { _historialData: o.historial || [], solicitudes: [], V154P: { solicitudes: o.solicitudes || [] }, addEventListener(){} };
  const document = { getElementById: id => (id === 'chatSolicitudBanner' ? caja : null), addEventListener(){}, querySelector: () => null, querySelectorAll: () => [] };
  const ctx = vm.createContext({ window, document, localStorage: { getItem: () => null, setItem(){} }, console: { log(){}, warn(){}, error(){} }, setTimeout, clearTimeout, setInterval: () => 0, fetch: async () => { throw new Error('sin red'); }, Intl, Date, URL });
  ctx.globalThis = window; window.window = window; window.document = document;
  vm.runInContext(FUENTE, ctx);
  return { window, caja, ver: (pedido, monto = 5000, tipo = 'CARGA') => window._nodoMontoYaProcesado('jugador', monto, tipo, pedido) };
}

test('otra igual de hace un rato es una alarma; la de hace horas es un dato', () => {
  assert.equal(chat({ historial: [fila(3 * MIN)] }).ver({ id: '1', fecha: iso(0) }).cerca, true);
  assert.equal(chat({ historial: [fila(9 * MIN)] }).ver({ id: '1', fecha: iso(0) }).cerca, true);
  const vieja = chat({ historial: [fila(8 * HORA)] }).ver({ id: '1', fecha: iso(0) });
  assert.equal(vieja.cerca, false);
  assert.equal(vieja.hace, 'hace 8 h');
  assert.equal(vieja.billetera, 'MP 1');
  assert.equal(chat({ historial: [fila(13 * HORA)] }).ver({ id: '1', fecha: iso(0) }), null, 'más de 12 h no se mira');
});

test('la distancia se mide contra la hora del pedido, no contra cuándo lo mira el operador', () => {
  // Se acreditó a los 2 minutos de que entró este pedido y el operador lo abre 40 minutos después: sigue siendo repetida.
  assert.equal(chat({ historial: [fila(38 * MIN)] }).ver({ id: '1', fecha: iso(40 * MIN) }).cerca, true);
  // Entró 30 minutos después de la otra: no.
  assert.equal(chat({ historial: [fila(60 * MIN)] }).ver({ id: '1', fecha: iso(30 * MIN) }).cerca, false);
});

test('la hora va en 24 horas: 00:53, nunca "12:53 a. m."', () => {
  const alas = new Date(Date.UTC(2026, 11, 26, 3, 53));       // 00:53 en la Argentina
  const real = Date.now; Date.now = () => alas.getTime() + 8 * HORA;
  let r; try{ r = chat({ historial: [fila(0, { created_at: alas.toISOString() })] }).ver({ id: '1', fecha: new Date(Date.now()).toISOString() }); } finally { Date.now = real; }
  assert.equal(r.hora, '00:53');
});

test('sólo cuenta lo que el jugador transfirió y se acreditó', () => {
  const pedido = { id: '1', fecha: iso(0) };
  const nada = x => assert.equal(chat({ historial: [fila(2 * MIN, x)] }).ver(pedido), null, JSON.stringify(x));
  nada({ estado: 'ERROR' }); nada({ estado: 'REVERTIDA' }); nada({ estado: 'RECHAZADA' });
  nada({ origen: 'PROMO_BONO' });             // su propio bono salía como "ya se le acreditó"
  nada({ reversion_de: 'h0' });               // la devolución de un retiro
  nada({ monto: 5001 }); nada({ usuario: 'otro' }); nada({ tipo: 'RETIRO' });
  assert.equal(chat({ historial: [fila(2 * MIN, { estado: 'SIN_COMPROBAR' })] }).ver(pedido).cerca, true);
});

test('si es este mismo pedido, siempre es una alarma aunque haya pasado tiempo', () => {
  const r = chat({ historial: [fila(5 * HORA, { solicitud_id: '1' })] }).ver({ id: '1', fecha: iso(4 * HORA) });
  assert.equal(r.misma, true); assert.equal(r.cerca, true);
});

test('muestra la última y cuántas van', () => {
  const r = chat({ historial: [fila(9 * HORA, { id: 'a' }), fila(2 * HORA, { id: 'b', billetera_nombre: 'MP 2' }), fila(6 * HORA, { id: 'c' })] }).ver({ id: '1', fecha: iso(0) });
  assert.equal(r.opId, 'b'); assert.equal(r.billetera, 'MP 2'); assert.equal(r.veces, 3); assert.equal(r.cerca, false);
});

test('en la tarjeta del chat, la de hace horas no pinta de rojo ni dice "ya se le acreditó"', async () => {
  const sol = { ID: '1', TIPO: 'CARGA', USUARIO: 'jugador', ESTADO: 'PENDIENTE', MONTO_DECLARADO: 5000, TITULAR: 'Persona', FECHA_CREACION: iso(0), BILLETERA_NOMBRE: 'MP 1' };
  const pintar = async hist => { const c = chat({ historial: hist, solicitudes: [sol] }); c.window.actualizarPreviewSolicitudChat('jugador'); await new Promise(r => setImmediate(r)); const plegada = c.caja.innerHTML; c.window.nodoToggleSolBanner('chatSolicitudBanner', 'jugador'); await new Promise(r => setImmediate(r)); return plegada + c.caja.innerHTML; };
  const vieja = await pintar([fila(8 * HORA)]);
  assert.ok(vieja.length > 100, 'la tarjeta se dibuja');
  assert.doesNotMatch(vieja, /Ya se le acreditó/);
  assert.match(vieja, /Se le acreditó otra de \$5\.000 a las \d\d:\d\d \(hace 8 h\)\. Puede ser la misma transferencia/);
  assert.doesNotMatch(vieja, /[ap]\. ?m\./, 'todas las horas de la tarjeta en 24 h');
  assert.match(await pintar([fila(2 * MIN)]), /Ya se le acreditó/);
});
