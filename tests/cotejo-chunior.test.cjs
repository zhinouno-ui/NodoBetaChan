// Pasada por los historiales de Chunior (Juan, 18/11): todo lo anotado en Chunior tiene que estar en NODO.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const fuente = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'cotejo-chunior.js'), 'utf8');
const win = {};
vm.runInNewContext(fuente, { window: win, console, Date, Math, Number, String, JSON, setTimeout, setInterval });
const P = win.NodoPasadaChunior;
const ficha = P.TABLAS.find(t => t.ruta === 'movimientoficha');
const propina = P.TABLAS.find(t => t.ruta === 'propina');
const ms = (s) => P.fechaChunior(s);
const AHORA = ms('18-11-2026 20:00:00');

test('recorre los siete historiales de Chunior', () => {
  assert.equal(P.TABLAS.map(t => t.ruta).join(','),
    'movimientoficha,movimientointerno,propina,depositossinreclamar,gastoslocal,recargafichas,movimientofinanciera');
});

test('lee la fila de Movimientos de fichas tal como la muestra Chunior', () => {
  const m = P.interpretarFila({ id: '10183949', cells: [
    { c: 'action-checkbox', t: '' }, { c: 'field-id', t: '10183949' }, { c: 'field-creation nowrap', t: '18-11-2026 17:41:50' },
    { c: 'field-created_by nowrap', t: 'xprueba' }, { c: 'field-cuenta_destino nowrap', t: '1170 - SALVATIERRA MP' },
    { c: 'field-as_money', t: '$ 12,00' }, { c: 'field-notas', t: '12hec' }] });
  assert.equal(m.id, '10183949');
  assert.equal(m.ms, ms('18-11-2026 17:41:50'));
  assert.equal(m.monto, 12);
  assert.equal(m.creadoPor, 'xprueba');
  assert.equal(m.cuenta, '1170 - SALVATIERRA MP');
  assert.equal(m.notas, '12hec');
});

test('montos de Chunior: miles con punto, decimales con coma, y el signo del retiro', () => {
  assert.equal(P.montoChunior('$ 1.500,00'), 1500);
  assert.equal(P.montoChunior('$ -15,00'), -15);
  assert.equal(P.montoChunior('-$ 15,00'), -15);
  assert.equal(P.montoChunior('$ 172.552'), 172552);
});

const mov = (id, fecha, monto, notas, extra = {}) => ({ id, ms: ms(fecha), monto, notas, creadoPor: 'agusx', cuenta: '1170 - SALVATIERRA MP', ...extra });

test('ya está en NODO por su N°: nada; sin nada en NODO: se crea; con signo menos es un RETIRO', () => {
  const d = P.decidir(ficha, [mov('1', '18-11-2026 17:00:00', 500, 'pepe'), mov('2', '18-11-2026 17:10:00', -300, 'juan')],
    { '1': { id: 9 } }, [], AHORA);
  assert.equal(d[0].accion, 'ya');
  assert.equal(d[1].accion, 'crear');
  assert.equal(d[1].tipo, 'RETIRO');
});

test('una fila de NODO sin N° que es la misma (tipo, monto, horario y usuario) se enlaza', () => {
  const d = P.decidir(ficha, [mov('5', '18-11-2026 17:00:00', 500, 'Pepe')], {},
    [{ id: 3, tipo: 'CARGA', monto: 500, usuario: 'pepe', created_at: new Date(ms('18-11-2026 17:01:30')).toISOString() }], AHORA);
  assert.equal(d[0].accion, 'enlazar');
  assert.equal(d[0].fila.id, 3);
});

test('una carga de NODO no se enlaza con un retiro de Chunior ni con otro usuario', () => {
  const sueltas = [{ id: 3, tipo: 'CARGA', monto: 500, usuario: 'pepe', created_at: new Date(ms('18-11-2026 17:00:30')).toISOString() }];
  assert.equal(P.decidir(ficha, [mov('5', '18-11-2026 17:00:00', -500, 'pepe')], {}, sueltas, AHORA)[0].accion, 'crear');
  assert.equal(P.decidir(ficha, [mov('6', '18-11-2026 17:00:00', 500, 'otro')], {}, sueltas, AHORA)[0].accion, 'crear');
});

test('dos filas posibles en NODO: duda, no se toca', () => {
  const s = (id) => ({ id, tipo: 'PROPINA', monto: 1000, usuario: 'x', created_at: new Date(ms('18-11-2026 17:00:30')).toISOString() });
  const d = P.decidir(propina, [mov('7', '18-11-2026 17:00:00', 1000, '')], {}, [s(1), s(2)], AHORA);
  assert.equal(d[0].accion, 'duda');
});

test('lo recién anotado (menos de un minuto y medio) se deja para la próxima: NODO puede estar escribiendo su fila', () => {
  const d = P.decidir(ficha, [mov('8', '18-11-2026 19:59:00', 500, 'pepe')], {}, [], AHORA);
  assert.equal(d[0].accion, 'espera');
});

test('sin fecha o sin monto legible no se crea nada', () => {
  const d = P.decidir(ficha, [{ id: '9', ms: NaN, monto: 5, notas: 'a' }, { id: '10', ms: ms('18-11-2026 17:00:00'), monto: NaN, notas: 'a' }], {}, [], AHORA);
  assert.equal(d.map(x => x.accion).join(','), 'duda,duda');
});

test('la fila nueva dice quién la anotó en Chunior, y se busca por N° sólo dentro de su tipo', () => {
  assert.match(fuente, /"Anotado directo en Chunior" \+ \(m\.creadoPor \? " por " \+ m\.creadoPor : ""\) \+ ", no estaba en NODO · "/);
  assert.match(fuente, /origen: "CHUNIOR"/);
  assert.match(fuente, /\.in\("chunior_movimiento_id", ids\.slice\(i, i \+ 100\)\)\.in\("tipo", tabla\.grupo\)/);
  const cargas = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'cotejo-cargas.js'), 'utf8');
  assert.match(cargas, /window\.NodoPasadaChunior\.pasada\(\{ recargar:/, 'Recargar también hace la pasada por Chunior');
  const manifest = fs.readFileSync(path.join(ROOT, 'renderer', 'manifest.json'), 'utf8');
  assert.match(manifest, /"core\/cotejo-chunior\.js"/);
});

// Juan, 18/11: lo que la pasada tiene que agregar a NODO es un error y le tiene que llegar al admin por el
// canal de errores de siempre (historial con estado ERROR y [ERR]{...} en notas), sin tocar el servidor.
test('lo anotado sólo en Chunior sale como alerta de error para el admin, con el detalle completo', () => {
  const d = { mov: mov('10184376', '18-11-2026 17:41:00', -1500, 'pepe', { creadoPor: 'xprueba', origen: '882 - PROMOS' }), accion: 'crear', tipo: 'RETIRO' };
  const a = P.alertaDeError(ficha, d, { filaId: 777, pc: 'P1', op: 'Chunior', usuario: 'pepe', billetera: 'SALVATIERRA MP' });
  assert.equal(a.estado, 'ERROR');
  assert.equal(a.tipo, 'ALERTA', 'nunca CARGA/RETIRO: un operador la tomaría por una carga que falló');
  assert.equal(a.billetera_id, null, 'no mueve el saldo de ninguna billetera');
  assert.equal(a.monto, 1500);
  assert.equal(a.pc_codigo, 'P1');
  assert.equal(a.operador, 'xprueba');
  assert.equal(a.chunior_movimiento_id, undefined, 'la pasada y el cotejo no la toman por un movimiento');
  assert.match(a.notas, /^Revisión de Chunior · Movimientos de fichas N° 10184376: xprueba lo anotó directo en Chunior el 18\/11 17:41, sin pasar por NODO\. NODO lo agregó al historial \(fila 777\)\. \[ERR\]\{/);
  const det = JSON.parse(a.notas.slice(a.notas.indexOf('[ERR]') + 5));
  assert.deepEqual(det, { m: 'ANOTADO_SOLO_EN_CHUNIOR', tabla: 'Movimientos de fichas', n: '10184376', tipo: 'RETIRO', por: 'xprueba',
    chunior: '18/11 17:41', monto: -1500, usuario: 'pepe', cuenta: '1170 - SALVATIERRA MP', desde: '882 - PROMOS', fila: 777, pc: 'P1', op: 'Chunior' });
  // Las marcas del cartel del operador: si la alerta las tuviera, el cartel la mostraría dos veces.
  assert.doesNotMatch(a.notas, /no estaba en NODO|fuera de NODO|sin carga en Agentes/);
  assert.ok(a.notas.length < 1800);
});

// OFI SAN, 29/11: un gasto de oficina del encargado salía como alerta roja con "Por qué falló" y el operador no
// entendía qué le mostraban. Sólo las fichas de un jugador anotadas directo en Chunior son un error de proceso.
test('lo administrativo (gastos, entre billeteras, recargas) queda como fila informativa, sin alerta ni cartel', () => {
  const crear = fuente.slice(fuente.indexOf('async function _crear('), fuente.indexOf('// ── Una pasada'));
  assert.ok(crear.indexOf('if(!tabla.fichas) return true;') > crear.indexOf('.insert(fila)'), 'la fila queda');
  assert.ok(crear.indexOf('if(!tabla.fichas) return true;') < crear.indexOf('.insert(alertaDeError('), 'y la alerta no sale');
  assert.match(crear, /: "Movimiento administrativo anotado en Chunior" \+ \(m\.creadoPor \? " por " \+ m\.creadoPor : ""\) \+ " · "\)/);
  const admin = crear.slice(crear.indexOf('"Movimiento administrativo'), crear.indexOf('"Movimiento administrativo') + 200);
  assert.doesNotMatch(admin, /no estaba en NODO/, 'sin la marca del cartel del operador');
});

// P4, 1/12 00:37: la pasada pidió "Gastos de oficina" y leyó la lista de fichas. Tomó 80 cargas de la noche como gastos:
// 80 filas GASTO ($1.090.475) con el mismo N° de Chunior que cargas que NODO ya tenía, y 80 alertas.
// Juan, 1/12: "estar en ese lugar y esperar a que se dibuje todo, tal cual el preload de Agentes".
function ventanaChunior(paginas){
  // paginas: lo que muestra la ventana en cada lectura sucesiva (la última se repite).
  let i = 0;
  return { navigate: async () => {}, exec: async () => paginas[Math.min(i++, paginas.length - 1)] };
}
function abrirYLeer(){
  const ini = fuente.indexOf('function _esLaTabla');
  const fin = fuente.indexOf('// Las filas de una tabla desde');
  const ctx = { window: {}, setTimeout: (fn) => fn(), Date, Promise, String, _leerPaginaEnChunior: () => null };
  require('node:vm').runInNewContext(fuente.slice(ini, fin) + ';this.abrir = _abrirYLeer;', ctx);
  return ctx;
}
const pag = (ruta, ids, extra = {}) => ({ lista: true, ruta: '/transacciones/' + ruta + '/', cargada: true, pagina: '1', links: [],
  modelos: ['model-' + ruta], filas: ids.map(id => ({ id, cells: [] })), ...extra });

test('la pasada no lee una lista de otra tabla: pidió gastos y la ventana mostraba fichas', async () => {
  const ctx = abrirYLeer();
  ctx.window.chunior = ventanaChunior([pag('movimientoficha', ['10275713', '10275730'])]);
  ctx.Date = { now: (() => { let t = 0; return () => (t += 1000); })() };
  assert.equal(await ctx.abrir('x', 'gastoslocal'), null, 'no se lee: queda para la próxima pasada');
});

test('espera a que la lista quede quieta antes de leerla', async () => {
  const ctx = abrirYLeer();
  ctx.window.chunior = ventanaChunior([
    pag('gastoslocal', ['1'], { cargada: false }),        // todavía cargando
    pag('gastoslocal', ['1', '2']),                         // dibujándose
    pag('gastoslocal', ['1', '2', '3']),
    pag('gastoslocal', ['1', '2', '3'])                     // quieta
  ]);
  const r = await ctx.abrir('x', 'gastoslocal');
  assert.deepEqual(r.filas.map(f => f.id), ['1', '2', '3']);
});

test('la página 2 tiene que ser la 2, y el modelo de la página tiene que ser el de la tabla', async () => {
  let ctx = abrirYLeer();
  ctx.window.chunior = ventanaChunior([pag('gastoslocal', ['1'], { pagina: '1' })]);
  ctx.Date = { now: (() => { let t = 0; return () => (t += 1000); })() };
  assert.equal(await ctx.abrir('x', 'gastoslocal', '2'), null, 'quedó la 1');
  ctx = abrirYLeer();
  ctx.window.chunior = ventanaChunior([pag('gastoslocal', ['1'], { modelos: ['model-movimientoficha'] })]);
  ctx.Date = { now: (() => { let t = 0; return () => (t += 1000); })() };
  assert.equal(await ctx.abrir('x', 'gastoslocal'), null, 'la dirección dice gastos pero la página es de fichas');
});

test('la lectura de la página trae dirección, si terminó de cargar y el modelo que marca Django', () => {
  assert.match(fuente, /ruta: location\.pathname, cargada: document\.readyState === "complete",/);
  assert.match(fuente, /var p = await _abrirYLeer\(url, tabla\.ruta, esperada\);/);
  assert.match(fuente, /esperada = sig\.t;/);
});

test('un N° de Chunior que NODO ya tiene en otro tipo no se vuelve a crear', () => {
  assert.match(fuente, /\.not\("tipo", "in", "\(" \+ tabla\.grupo\.concat\(\["ALERTA"\]\)\.join\(","\) \+ "\)"\)/);
  assert.match(fuente, /if\(x\.accion === "crear" && x\.mov && otroTipo\[String\(x\.mov\.id\)\]\)\{ x\.accion = "duda";/);
  const pasada = fuente.slice(fuente.indexOf('async function pasada'));
  assert.ok(pasada.indexOf('_yaEnOtroTipo(tabla, aCrear)') < pasada.indexOf('await _crear(tabla, d)'), 'se mira antes de crear');
});

test('la alerta sale después de crear la fila, y si no sale no frena la pasada', () => {
  const crear = fuente.slice(fuente.indexOf('async function _crear('), fuente.indexOf('// ── Una pasada'));
  assert.ok(crear.indexOf('.insert(fila)') < crear.indexOf('.insert(alertaDeError('));
  assert.match(crear, /catch\(e\)\{ console\.warn\("\[pasada-chunior\] alerta para el admin"/);
  assert.match(fuente, /if\(!\(await _crear\(tabla, d\)\)\) resumen\.alertasSinMandar/);
  const manuales = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'operaciones-manuales.js'), 'utf8');
  assert.match(manuales, /ANOTADO_SOLO_EN_CHUNIOR: \{t:'Anotado sólo en Chunior', plata:false/, '"Por qué falló" la explica en castellano');
});

test('Juan anotó tres pruebas, apretó Recargar y no aparecieron: ahora espera poco y se vuelve a mirar sola', () => {
  assert.ok(fuente.includes('var FRESCO_MS    = 90 * 1000;'));
  assert.match(fuente, /resumen\.esperan && opts\.recargar[\s\S]{0,80}setTimeout/);
  assert.equal(P.decidir(ficha, [mov('8', '18-11-2026 19:57:00', 500, 'pepe')], {}, [], AHORA)[0].accion, 'crear', 'a los 3 minutos ya se crea');
});
