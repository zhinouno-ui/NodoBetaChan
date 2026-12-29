// Drex cambió el diseño (25/12/2026): el saldo del agente pasó al menú de la inicial y sólo existe
// en la página mientras está abierto. Y la ventana de carga trae dos campos iguales, agente y
// jugador, que se distinguen por el rótulo. Acá se corre el código real del preload.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'agent-preload.js'), 'utf8').replace(/\r\n/g, '\n');
const tramo = (desde, hasta) => src.slice(src.indexOf(desde), src.indexOf(hasta));
const codigo = tramo('function parseMoney', 'function findActiveModal')
  + tramo('// ¿De quién es este saldo?', '// Mantengo readVisibleBalance')
  + tramo('function _leerBalancesEnModalDeposito', '// Abre el modal de depósito');

function pantalla({ campos = [], guardado, menu } = {}) {
  const inputs = campos.map(([rotulo, value], i) => ({
    value, i,
    closest: () => (rotulo === null ? null : { querySelector: () => ({ textContent: rotulo }) }),
    compareDocumentPosition(otro) { return otro.i > i ? 4 : 2; },
  }));
  const ctx = {
    document: { querySelectorAll: () => inputs }, Node: { DOCUMENT_POSITION_FOLLOWING: 4 },
    localStorage: { getItem: () => guardado === undefined ? null : JSON.stringify(guardado) },
    firstVisible: sel => (menu && /userMenuBalanceValue/.test(sel) ? { textContent: menu } : null),
    isVisible: () => true, findActiveModal: () => null, visibleElements: () => inputs,
  };
  vm.runInNewContext(codigo, ctx);
  return ctx;
}
const AG = 'Balance Agente:', JU = 'Balance Jugador:';

test('el saldo del agente sale de lo que guarda la página, sin abrir el menú', () => {
  const p = pantalla({ guardado: { session: 'x', balance: [{ amount: 15000050, currency: 'ARS' }] } });
  assert.equal(p.readAgentBalance().value, 150000.5);
  assert.doesNotMatch(JSON.stringify(p.readAgentBalance()), /session|"x"/);
});

test('con el menú abierto se lee lo que se ve', () => {
  assert.equal(pantalla({ menu: 'ARS 1,234.50' }).readAgentBalance().value, 1234.5);
});

test('sin dato no se inventa un saldo, ni se toma el del jugador', () => {
  assert.equal(pantalla().readAgentBalance().raw, '');
  assert.equal(pantalla({ guardado: { balance: [] } }).readAgentBalance().raw, '');
  assert.equal(pantalla({ campos: [[JU, 'ARS 500.00']] }).readAgentBalance().raw, '');
});

test('un jugador con más fichas que el agente no se confunde con el agente', () => {
  const p = pantalla({ campos: [[AG, 'ARS 1,000.00'], [JU, 'ARS 90,000.00']] });
  assert.equal(p._leerBalancesEnModalDeposito().pre.value, 90000);
  assert.equal(p.readUserBalance().value, 90000);
});

test('un jugador en cero se lee como cero, y sin pintar como sin dato', () => {
  assert.equal(pantalla({ campos: [[AG, 'ARS 1,000.00'], [JU, 'ARS 0.00']] })._leerBalancesEnModalDeposito().pre.value, 0);
  assert.equal(pantalla({ campos: [[AG, 'ARS 1,000.00'], [JU, '0']] })._leerBalancesEnModalDeposito().pre, null);
});

test('sin rótulos sigue valiendo lo de antes', () => {
  const p = pantalla({ campos: [[null, 'ARS 150,000.50'], [null, 'ARS 2,300.00']],
    guardado: { balance: [{ amount: 15000050, currency: 'ARS' }] } });
  assert.equal(p._leerBalancesEnModalDeposito().pre.value, 2300);
});
