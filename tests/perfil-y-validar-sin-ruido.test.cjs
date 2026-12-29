const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Juan, 21/12. Dos pantallas que decían cosas que no eran:
//  · la ficha de un jugador mostraba "Titular X ×2" por UN pedido rechazado (contado otra vez al
//    reabrir NODO) y el bono como una "CARGA" más: se leían cargas previas al bono de primer ingreso;
//  · "Validar y vincular" ponía en ALTO "ya existe, no lo crees / ya tiene 2 usuarios / ya cobró el
//    bono" debajo de un COINCIDEN verde, y preguntaba por un 549 adelante que tiene una sola respuesta.

const raiz = path.join(__dirname, '..', 'renderer');
const leer = (p) => fs.readFileSync(path.join(raiz, p), 'utf8');
const PERF = leer('core/perfil-jugador.js');
const BLOQ = leer('core/jugadores-bloqueos.js');
const ALTA = leer('core/cotejo-alta.js');
const REQ = leer('portal/requests.js');

function funcion(src, nombre){
  const i = src.indexOf('function ' + nombre + '(');
  assert.notEqual(i, -1, 'no está: ' + nombre);
  let n = 0, j = src.indexOf('{', i);
  for(let k = j; k < src.length; k++){
    if(src[k] === '{') n++;
    else if(src[k] === '}' && --n === 0) return src.slice(i, k + 1);
  }
  throw new Error('sin cierre: ' + nombre);
}

test('un titular que sólo está en pedidos no se cuenta como cargas', () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(funcion(PERF, '_pjVecesTitular') + ';this.f=_pjVecesTitular;', ctx);
  assert.equal(ctx.f({ raw: 'Fulana', veces: 2 }, true), 'sólo en pedidos que no se acreditaron');
  assert.equal(ctx.f({ raw: 'Fulana', veces: 2 }, false), '×2', 'con operaciones sin traer no se afirma nada');
  assert.equal(ctx.f({ raw: 'Mengana', veces: 1, cargas: 1, retiros: 0 }, true), '×1 carga');
});

test('el bono no suma como carga del titular ni se pinta como CARGA', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(funcion(PERF, '_pjDatosDeOperaciones') + ';this.f=_pjDatosDeOperaciones;', ctx);
  const r = ctx.f([
    { tipo: 'CARGA', titular: 'Mengana', estado: 'OK', fecha: '2026-12-17T04:38:12Z' },
    { tipo: 'CARGA', titular: 'Mengana', origen: 'PROMO_BONO', estado: 'OK', fecha: '2026-12-17T04:38:13Z' }
  ]);
  assert.equal(r.titulares.mengana.cargas, 1);
  assert.match(PERF, /esBono\?'🎁 BONO'/);
});

test('un pedido del Portal se anota una sola vez aunque NODO se reabra', () => {
  const ctx = { window: { esDatoPropioBilletera: () => null }, _jugNormCbu: (v) => String(v || '').toLowerCase(), Date };
  vm.createContext(ctx);
  vm.runInContext(funcion(BLOQ, '_jugAplicarDato') + ';this.f=_jugAplicarDato;', ctx);
  const map = {};
  const dato = { titular: 'Fulana', telefono: '1100000001', solicitudId: '900001', fecha: '2026-12-16T21:48:00Z' };
  ctx.f(map, 'demo', dato);
  ctx.f(map, 'demo', dato);                   // segunda sesión de NODO, mismo pedido
  assert.equal(map.demo.titulares.fulana.veces, 1);
  ctx.f(map, 'demo', Object.assign({}, dato, { solicitudId: '900002' }));
  assert.equal(map.demo.titulares.fulana.veces, 2, 'otro pedido sí suma');
  assert.match(REQ, /solicitudId: sid/);
});

test('validar: el 549 se saca solo y lo de "crear" no se muestra al validar la cuenta del teléfono', () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(funcion(ALTA, '_altaNormTel') + ';this.f=_altaNormTel;', ctx);
  assert.equal(ctx.f('5492930000001'), '2930000001');
  assert.equal(ctx.f('+54 9 11 0000-0002'), '1100000002');
  assert.match(ALTA, /const t10=_altaNormTel\(telefono\); if\(t10\.length===10\) telefono=t10;/);
  assert.match(ALTA, /tel = t10\.length===10 \? t10 : telCrudo;/);
  const preval = funcion(ALTA, '_altaPrevalRender');
  assert.match(preval, /filter\(m=>!\/ya existe\/i\.test/);
  assert.match(preval, /if\(esSuya \|\| !vivas\.length\) return null;/);
  assert.match(preval, /\/bono\/i\.test\(t\) && esSuya/);
  assert.match(preval, /!=='DUPLICADO'/);
});
