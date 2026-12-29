'use strict';
// Crear un usuario ya verifica y coteja: no hay otra pantalla para revisar antes. Juan, 29/12: "antes de crear, está de más… sería
// eso lo mejor antes que hacerlo 3 veces". Lo que sólo sabía "Prevalidar" (bono cobrado, cuenta de cobro compartida) va en el cartel de crear.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const raiz = path.join(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(raiz, f), 'utf8').replace(/\r\n/g, '\n');
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const trozo = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); return s.slice(i, s.indexOf(b, i)); };

test('la revisión de antes de crear quedó en un solo lugar: el cartel de crear', () => {
  const crm = leer('renderer/extensions/jugadores-crm.js'), nexo = leer('main/nexo-ventana-pagina.js');
  assert.ok(!/Prevalidar</.test(crm) && !/crmAbrirPrevalidar|crmRxPrevalidar/.test(crm));
  assert.ok(!/Antes de crear/.test(nexo) && !/panel_prevalidar_usuario/.test(leer('main/nexo-ventana.js')));
  assert.match(leer('renderer/core/alta-usuarios.js'), /id="nuevoJugCotejo"[^]*id="nuevoJugAntecedentes"/);
});

function crear(contesta) {
  const box = { innerHTML: '' }, pedidos = [];
  const ctx = { window: { nodoPrevalidarConsultar: async (...a) => { pedidos.push(a); return contesta(a); } }, document: { getElementById: (i) => (i === 'nuevoJugAntecedentes' ? box : null) }, escapeHtml, pcOperativa: 'P1' };
  vm.createContext(ctx);
  vm.runInContext(trozo(leer('renderer/core/cotejo-alta.js'), 'async function _altaAntecedentes(', 'async function _altaPrevalRender(') + trozo(leer('renderer/core/alta-usuarios.js'), 'async function _altaNuevoAntecedentes(', '// Los chips de la tarjeta'), ctx);
  return { box, pedidos, mirar: (t) => ctx._altaNuevoAntecedentes(t) };
}

test('al crear avisa si con ese teléfono ya se cobró el bono y quién más cobra en su cuenta', async () => {
  const c = crear(() => ({ data: { ok: true, bonos: 1, cuentas: [], cbus: [{ cbu: 'x', cuentas: 2, usuarios: 'uno · dos' }, { cbu: 'y', cuentas: 3, usuarios: 'uno · dos · <tres>' }] }, error: null }));
  await c.mirar('11 5555-01'); assert.equal(c.pedidos.length, 0, 'con el número a medias no pregunta');
  await c.mirar('11 5555-0101'); assert.match(c.box.innerHTML, /ya se cobró el bono de primer ingreso/); assert.match(c.box.innerHTML, /la usan 3 usuarios: uno, dos, &lt;tres/);
  assert.deepEqual(c.pedidos[0], ['1155550101', null, 'P1']);
  await c.mirar('1155550101'); assert.equal(c.pedidos.length, 1, 'el mismo número no se pregunta dos veces');
  await c.mirar('11'); assert.equal(c.box.innerHTML, '', 'al borrar el número se va el aviso');
});

test('sin nada que contar no ocupa lugar, y si no se pudo ver lo dice en vez de callarse', async () => {
  const nada = crear(() => ({ data: { ok: true, bonos: 0, cuentas: [], cbus: [] }, error: null })); await nada.mirar('1155550101'); assert.equal(nada.box.innerHTML, '');
  const mal = crear(() => ({ data: null, error: { message: 'timeout' } })); await mal.mirar('1155550101'); assert.match(mal.box.innerHTML, /No se pudo ver si/); assert.ok(!/timeout/.test(mal.box.innerHTML));
});

test('si mientras contesta se escribe otro número, vale el último', async () => {
  let suelta; const c = crear((a) => (a[0] === '1155550101' ? new Promise((r) => { suelta = () => r({ data: { ok: true, bonos: 1 }, error: null }); }) : { data: { ok: true, bonos: 0 }, error: null }));
  const viejo = c.mirar('1155550101'); await c.mirar('1155550102'); suelta(); await viejo; assert.equal(c.box.innerHTML, '');
});

test('en Jugadores se ve qué comparte con otros, sin nombrarlo a él mismo', async () => {
  const salida = {}, ctx = { window: { nodoAntecedentes: async () => ({ bonos: 2, cuentas: [{ usuario: 'Ana1' }, { usuario: 'beto2' }], cbus: [{ cbu: 'c.x', usuarios: 'ana1' }, { cbu: 'c.y', usuarios: 'ana1 · caro3' }] }) }, escapeHtml,
    abrirModal: (t) => { salida.t = t; }, document: { getElementById: () => salida }, _rxTelefonoDe: async () => '1155550101' };
  vm.createContext(ctx); vm.runInContext(trozo(leer('renderer/extensions/jugadores-crm.js'), '  window.crmAntecedentes = ', '  function _rxPintarFrios('), ctx);
  await ctx.window.crmAntecedentes('ana1');
  assert.match(salida.innerHTML, />beto2</); assert.match(salida.innerHTML, />caro3</); assert.ok(!/>ana1</i.test(salida.innerHTML)); assert.ok(!/c\.x/.test(salida.innerHTML)); assert.match(salida.innerHTML, /se cobró 2 veces/);
});
