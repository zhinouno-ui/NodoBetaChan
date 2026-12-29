// Cotejo de cargas Agentes ↔ NODO ↔ Chunior (Juan, 18/11). Se prueba el núcleo real del módulo y los
// lectores de los reportes de Drex y agentesbet.io con las filas que pasó Juan.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const fuente = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'cotejo-cargas.js'), 'utf8');
const win = {};
vm.runInNewContext(fuente, { window: win, console, Date, Math, Number, String, JSON, setTimeout, setInterval });
const { emparejar } = win.NodoCotejoCargas;

const ms = (s) => { const m = s.match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/); return new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]).getTime(); };
const mov = (fecha, alias, cantidad, tipo = 'Deposito de un jugador') => ({ fecha, ms: ms(fecha), tipo, estado: 'DONE', cantidad, alias });
const fila = (id, fecha, usuario, monto, extra = {}) => ({ id, created_at: new Date(ms(fecha)).toISOString(), usuario, monto, estado: 'OK', ...extra });

test('Agentes y NODO a menos de 3 minutos son la misma carga; con Chunior queda enlazada', () => {
  const r = emparejar([mov('18/11/2026 13:33:38', 'pruebaxx', 10000)],
    [fila(1, '18/11/2026 13:33:20', 'PruebaXX', 10000, { chunior_movimiento_id: '555' })]);
  assert.equal(r.pares[0].caso, 'enlazada');
  assert.equal(r.pares[0].fila.id, 1);
});

test('en NODO pero sin Chunior: hay que subirla', () => {
  const r = emparejar([mov('18/11/2026 13:33:38', 'pruebaxx', 10000)], [fila(1, '18/11/2026 13:34:10', 'pruebaxx', 10000)]);
  assert.equal(r.pares[0].caso, 'nodo_sin_chunior');
});

test('sólo en Agentes: sin NODO', () => {
  const r = emparejar([mov('18/11/2026 13:33:38', 'pruebaxx', 10000)], []);
  assert.equal(r.pares[0].caso, 'sin_nodo');
});

test('el signo menos es retiro; los movimientos con agentes y lo que no está DONE no se cotejan', () => {
  const r = emparejar([
    mov('18/11/2026 13:33:38', 'pruebaxx', -5000),                         // signo menos: retiro
    mov('18/11/2026 04:55:16', 'donplata', 180000, 'Pérdida de tokens'),
    mov('16/11/2026 08:43:51', 'xpc02', 520, 'Descargaste saldo a un Agente'),
    { ...mov('18/11/2026 13:00:00', 'pruebaxx', 10000), estado: 'PENDING' }
  ], []);
  assert.equal(r.pares.map(p => p.tipo + ' ' + p.mov.alias).join(','), 'RETIRO pruebaxx');
});

// Juan, 23/11: "hice 1 2 3, la página debe decir 1 2 3". Un movimiento y dos filas iguales: el movimiento se queda
// con la de horario más parecido; la otra queda sin su movimiento (después se busca por jugador). Antes las dos
// quedaban "en duda".
test('dos cargas iguales en NODO para un movimiento: se queda con la de horario más parecido, la otra queda sin pareja', () => {
  const r = emparejar([mov('18/11/2026 13:33:38', 'pruebaxx', 10000)],
    [fila(1, '18/11/2026 13:32:50', 'pruebaxx', 10000), fila(2, '18/11/2026 13:34:30', 'pruebaxx', 10000)]);
  assert.equal(r.pares[0].caso, 'nodo_sin_chunior');
  assert.equal(r.pares[0].fila.id, 1);
});

test('hice 1 2 3, la página dice 1 2 3: dos cargas iguales seguidas se emparejan de a una, en orden', () => {
  const r = emparejar([mov('23/11/2026 10:20:05', 'pepe', 5000), mov('23/11/2026 10:21:02', 'pepe', 5000)],
    [fila(1, '23/11/2026 10:20:06', 'pepe', 5000, { chunior_movimiento_id: '1' }), fila(2, '23/11/2026 10:21:03', 'pepe', 5000, { chunior_movimiento_id: '2' })]);
  const casos = Array.from(r.pares, p => p.caso + ':' + p.fila.id).sort();
  assert.deepEqual(casos, ['enlazada:1', 'enlazada:2']);
});

// 23/11, P4: NODO cargó a julju31 una vez ($3.000 + bono $900) y en Agentes quedó dos veces, con un segundo de
// diferencia. El cotejo no dijo nada (lo tomaba como duda). Ahora: lo de más en Agentes, al lado de su gemela, es duplicado.
test('julju31: la carga y el bono duplicados en Agentes se detectan; lo que hizo NODO queda enlazado', () => {
  const bono = (fecha, alias, cantidad) => ({ ...mov(fecha, alias, cantidad), tipo: 'Bono jugador' });
  const r = emparejar([
    mov('23/11/2026 10:10:01', 'julju31', 3000), bono('23/11/2026 10:10:01', 'julju31', 900),
    mov('23/11/2026 10:10:00', 'julju31', 3000), bono('23/11/2026 10:10:00', 'julju31', 900)
  ], [
    fila(563440, '23/11/2026 10:10:01', 'Julju31', 3000, { origen: 'LANDING', chunior_movimiento_id: '10221312' }),
    fila(563441, '23/11/2026 10:10:02', 'Julju31', 900, { tipo: 'CARGA', origen: 'PROMO_BONO', chunior_movimiento_id: '10221313' })
  ]);
  const casos = Array.from(r.pares, p => p.tipo + ':' + p.caso).sort();
  assert.deepEqual(casos, ['BONO:duplicada', 'BONO:enlazada', 'CARGA:duplicada', 'CARGA:enlazada']);
  const dup = Array.from(r.pares).find(p => p.tipo === 'CARGA' && p.caso === 'duplicada');
  assert.equal(dup.gemela.fecha, '23/11/2026 10:10:00', 'la gemela es la que quedó con la fila de NODO');
});

// P4, 23/11 (12:38-12:39): una carga de $5.000 se hizo, se revirtió desde el historial y se volvió a hacer. En
// Agentes: carga, retiro, carga. En NODO: la carga REVERTIDA, la reversión (retiro) y la carga nueva. El cotejo
// dejaba afuera la revertida, la carga nueva se quedaba con el movimiento de la revertida (el más viejo dentro de
// los 3 minutos) y el movimiento de la carga nueva salía como "duplicada en Agentes". Juan: "este cartel no debería
// de aparecer".
test('carga revertida y vuelta a hacer: cada movimiento con su fila, sin "duplicada"', () => {
  const r = emparejar([
    mov('23/11/2026 12:38:11', 'jugadora52', 5000),
    mov('23/11/2026 12:38:32', 'jugadora52', -5000),
    mov('23/11/2026 12:39:50', 'jugadora52', 5000)
  ], [
    fila(563730, '23/11/2026 12:38:12', 'jugadora52', 5000, { estado: 'REVERTIDA', origen: 'LANDING', chunior_movimiento_id: '10221784' }),
    fila(563733, '23/11/2026 12:38:35', 'jugadora52', 5000, { tipo: 'RETIRO', origen: 'MANUAL', notas: 'Reversión de CARGA', chunior_movimiento_id: '10221788' }),
    fila(563736, '23/11/2026 12:39:51', 'jugadora52', 5000, { origen: 'LANDING', chunior_movimiento_id: '10221795' })
  ]);
  const pares = Array.from(r.pares, p => p.mov.fecha.slice(11) + ' ' + p.caso + ' ' + (p.fila && p.fila.id)).sort();
  assert.deepEqual(pares, ['12:38:11 enlazada 563730', '12:38:32 enlazada 563733', '12:39:50 enlazada 563736']);
});

test('el primero que no es de NODO no le saca la fila al que sí: la fila va con el movimiento de su horario', () => {
  const r = emparejar([mov('23/11/2026 12:00:00', 'pepe', 5000), mov('23/11/2026 12:02:29', 'pepe', 5000)],
    [fila(1, '23/11/2026 12:02:30', 'pepe', 5000, { chunior_movimiento_id: '1' })]);
  const enlazada = Array.from(r.pares).find(p => p.caso === 'enlazada');
  assert.equal(enlazada.mov.fecha, '23/11/2026 12:02:29', 'la fila de las 12:02:30 es del movimiento de las 12:02:29');
  const otra = Array.from(r.pares).find(p => p.caso !== 'enlazada');
  assert.equal(otra.mov.fecha, '23/11/2026 12:00:00');
  assert.equal(otra.caso, 'duplicada', 'dos en Agentes y una en NODO: hay una de más');
});

test('pepe 1, 2 y 3 en Agentes y NODO sin la del medio: la 1 y la 3 quedan con la suya, sin cruzarse', () => {
  const r = emparejar([mov('23/11/2026 10:00:00', 'pepe', 5000), mov('23/11/2026 10:01:00', 'pepe', 5000), mov('23/11/2026 10:02:00', 'pepe', 5000)],
    [fila(1, '23/11/2026 10:00:01', 'pepe', 5000, { chunior_movimiento_id: '1' }), fila(3, '23/11/2026 10:02:01', 'pepe', 5000, { chunior_movimiento_id: '3' })]);
  const de = (hora) => Array.from(r.pares).find(p => p.mov.fecha.endsWith(hora));
  assert.equal(de('10:00:00').fila.id, 1);
  assert.equal(de('10:02:00').fila.id, 3);
  assert.notEqual(de('10:01:00').caso, 'enlazada');
});

// P6, 29/11: en Agentes el jugador figura "peña77" y en NODO "pena77". Comparando sólo en minúsculas el
// movimiento salía "fuera de NODO" y se anotaba otra vez en Chunior (unas 35 veces en P4, P6 y P7 en 10 días).
test('el mismo jugador con tilde, ñ o mayúsculas en Agentes es la misma carga de NODO, no "fuera de NODO"', () => {
  const r = emparejar([
    mov('29/11/2026 00:37:14', 'peña77', 10000),
    mov('29/11/2026 02:43:00', 'ángela12', 5000),
    mov('29/11/2026 00:17:00', 'MuÑeco3', 2000),
    mov('28/11/2026 21:45:00', 'JoséLuis.5', 4000)
  ], [
    fila(1, '29/11/2026 00:37:15', 'pena77', 10000, { chunior_movimiento_id: '10262560' }),
    fila(2, '29/11/2026 02:43:02', 'angela12', 5000, { chunior_movimiento_id: '10263677' }),
    fila(3, '29/11/2026 00:17:01', 'muneco3', 2000, { chunior_movimiento_id: '10262365' }),
    fila(4, '28/11/2026 21:45:01', 'joseluis5', 4000, { chunior_movimiento_id: '10261136' })
  ]);
  assert.deepEqual(Array.from(r.pares, p => p.caso + ':' + (p.fila && p.fila.id)).sort(), ['enlazada:1', 'enlazada:2', 'enlazada:3', 'enlazada:4']);
});

test('dos jugadores distintos no se mezclan por normalizar', () => {
  const r = emparejar([mov('29/11/2026 10:00:00', 'pepe1', 5000)], [fila(1, '29/11/2026 10:00:01', 'pepe2', 5000)]);
  assert.equal(r.pares[0].caso, 'sin_nodo');
});

test('una alerta anulada no cuenta para tomar un retiro como corrección de una duplicada', () => {
  assert.match(fuente, /\.eq\("tipo", "ALERTA"\)\.neq\("estado", "REVERTIDA"\)\s+\.ilike\("notas", "%" \+ MARCA_DUPLICADA/);
});

test('NODO la marcó con error pero en Agentes se hizo: se avisa, no se toma como hecha afuera', () => {
  const r = emparejar([mov('21/11/2026 23:59:19', 'agustinc33', -7000)],
    [fila(9, '21/11/2026 23:58:25', 'agustinc33', 7000, { tipo: 'RETIRO', estado: 'ERROR', origen: 'MANUAL' })]);
  assert.equal(r.pares[0].caso, 'con_error');
  assert.equal(r.pares[0].fila.id, 9);
});

test('la fila que ya lleva la fecha del movimiento en las notas es esa, aunque el horario no cierre', () => {
  const r = emparejar([mov('18/11/2026 13:33:38', 'pruebaxx', 10000)],
    [fila(9, '18/11/2026 14:10:00', 'pruebaxx', 10000, { notas: 'Hecha fuera de NODO · Agentes 18/11/2026 13:33:38', chunior_movimiento_id: '7' })]);
  assert.equal(r.pares[0].caso, 'enlazada');
  assert.equal(r.pares[0].fila.id, 9);
});

test('reloj corrido: una fila igual suelta a menos de una hora no se toca ni se anota dos veces', () => {
  const r = emparejar([mov('18/11/2026 13:33:38', 'pruebaxx', 10000)],
    [fila(1, '18/11/2026 13:45:00', 'pruebaxx', 10000, { chunior_movimiento_id: '5' })],
    { desdeLeidoMs: ms('18/11/2026 08:00:00'), ahora: ms('18/11/2026 15:00:00') });
  assert.equal(r.pares[0].caso, 'ambiguo', 'no es "sin NODO": se anotaría de nuevo en Chunior');
  assert.equal(r.sobrantes.length, 0, 'ni "sin carga en Agentes"');
});

test('anotada en NODO/Chunior y sin carga en Agentes: se avisa, pero sólo si la lectura cubre su horario y ya pasó la gracia', () => {
  const filas = [
    fila(1, '18/11/2026 12:00:00', 'pruebaxx', 7000, { chunior_movimiento_id: '9' }),
    fila(2, '18/11/2026 14:55:00', 'pruebaxx', 3000),                         // muy nueva: todavía no
    fila(3, '18/11/2026 06:00:00', 'pruebaxx', 2000),                         // antes de lo leído
    fila(4, '18/11/2026 12:30:00', 'pruebaxx', 1000, { origen: 'COTEJO' })    // la puso el cotejo
  ];
  const r = emparejar([], filas, { desdeLeidoMs: ms('18/11/2026 08:00:00'), ahora: ms('18/11/2026 15:00:00'),
    esNuestra: h => h.origen !== 'COTEJO' });
  assert.deepEqual(r.sobrantes.map(h => h.id), [1]);
});

test('sin saber hasta dónde se leyó Agentes, no se acusa a nadie', () => {
  const r = emparejar([], [fila(1, '18/11/2026 12:00:00', 'pruebaxx', 7000)], { ahora: ms('18/11/2026 15:00:00') });
  assert.equal(r.sobrantes.length, 0);
});

// ── Lectores de los reportes ─────────────────────────────────────────────────────────────
test('Drex: el monto viene en formato inglés con el signo adelante', () => {
  const src = fs.readFileSync(path.join(ROOT, 'agent-preload.js'), 'latin1');
  const f = src.match(/function _montoMovDrex\(t\) \{[\s\S]*?\r?\n\}/)[0];
  const monto = new Function(f + '\nreturn _montoMovDrex;')();
  assert.equal(monto('-ARS 5,000.00'), -5000);
  assert.equal(monto('ARS 10,000.00'), 10000);
  assert.equal(monto('ARS 180,520.00'), 180520);
  assert.equal(monto('ARS 520.00'), 520);
  assert.equal(monto('ARS 17,929.36'), 17929.36);
  const fe = src.match(/function _fechaMovDrex\(t\) \{[\s\S]*?\r?\n\}/)[0];
  const fecha = new Function(fe + '\nreturn _fechaMovDrex;')();
  assert.equal(fecha('18/11/2026 13:33:38'), ms('18/11/2026 13:33:38'));
});

test('Drex: se aprieta la pestaña "Movimientos de crédito" y main abre la pantalla', () => {
  const src = fs.readFileSync(path.join(ROOT, 'agent-preload.js'), 'latin1');
  const api = src.slice(src.indexOf('const api = {'), src.indexOf('const api = {') + 400);
  assert.match(api, /leerMovimientosCredito,/);
  assert.match(src, /movimientos de cr\/i/);
  const backends = fs.readFileSync(path.join(ROOT, 'main', 'agent-backends.js'), 'utf8');
  assert.match(backends, /movimientosUrl:'https:\/\/bo\.casinodrex\.com\/agents\/activity'/);
  const automation = fs.readFileSync(path.join(ROOT, 'main', 'automation.js'), 'utf8');
  assert.match(automation, /method === 'leerMovimientosCredito'\) preNav = backends\.current\.movimientosUrl/);
});

test('agentesbet.io: lee el reporte por el menú, saltea la fila de Totales y el monto argentino', () => {
  const src = fs.readFileSync(path.join(ROOT, 'agent-preload-bet300.js'), 'utf8');
  const api = src.slice(src.indexOf('const api = {'), src.indexOf('const api = {') + 600);
  assert.match(api, /leerMovimientosCredito,/);
  assert.match(src, /findMenuItem\(\/reporte de carga\|carga y descarga\/i\)/);
  assert.match(src, /td\.length < 5\) return null;\s+\/\/ la fila de "Totales" tiene 4/);
  const pm = src.match(/function parseMoney\(v\) \{[\s\S]*?\n\}/)[0];
  const parseMoney = new Function(pm + '\nreturn parseMoney;')();
  assert.equal(parseMoney('-5.000 ARS'), 5000, 'el signo lo pone _filasReporte');
  assert.equal(parseMoney('10.000 ARS'), 10000);
});

test('el botón Recargar del historial coteja después de dibujar', () => {
  const tpl = fs.readFileSync(path.join(ROOT, 'renderer', 'panel.template.html'), 'utf8');
  assert.match(tpl, /onclick="nodoHistorialRecargar\(this\)"/);
  const manifest = fs.readFileSync(path.join(ROOT, 'renderer', 'manifest.json'), 'utf8');
  assert.match(manifest, /"core\/cotejo-cargas\.js"/);
  const boton = fuente.slice(fuente.indexOf('window.nodoHistorialRecargar'));
  assert.ok(boton.indexOf('await cargarHistorial()') >= 0 && boton.indexOf('await cargarHistorial()') < boton.indexOf('revisionesFondo({ forzar: true'),
    'primero se dibuja el historial, después se coteja');
  // Agentes + Chunior no avisa: su nota no puede llevar la marca de "fuera de NODO".
  assert.doesNotMatch(fuente, /notas: "[^"]*fuera de NODO[^"]*ya anotada/);
});

// ── Retiros (Juan, 18/11: "fijate también los retiros") ────────────────────────────────────
test('un retiro en Agentes (monto con signo menos) se ata con un RETIRO de NODO, nunca con una carga', () => {
  const r = emparejar([mov('18/11/2026 17:39:11', 'pruebaxx', -15), mov('18/11/2026 17:37:01', 'pruebaxx', 15)], [
    fila(1, '18/11/2026 17:37:05', 'pruebaxx', 15, { tipo: 'CARGA', chunior_movimiento_id: '10183925' }),
    fila(2, '18/11/2026 17:39:20', 'pruebaxx', 15, { tipo: 'RETIRO' })
  ]);
  const carga = r.pares.find(p => p.tipo === 'CARGA'), retiro = r.pares.find(p => p.tipo === 'RETIRO');
  assert.equal(carga.fila.id, 1);
  assert.equal(carga.caso, 'enlazada');
  assert.equal(retiro.fila.id, 2);
  assert.equal(retiro.caso, 'nodo_sin_chunior');
});

test('un retiro solo en Agentes queda como retiro sin NODO, y la carga igual de NODO no lo tapa', () => {
  const r = emparejar([mov('18/11/2026 17:39:11', 'pruebaxx', -15)],
    [fila(1, '18/11/2026 17:39:00', 'pruebaxx', 15, { tipo: 'CARGA', chunior_movimiento_id: '1' })]);
  assert.equal(r.pares[0].tipo, 'RETIRO');
  assert.equal(r.pares[0].caso, 'sin_nodo');
});

test('el módulo lee y avisa cargas y retiros, y a Chunior le pasa el signo', () => {
  assert.match(fuente, /\.in\("tipo", \["CARGA", "RETIRO"\]\)/);
  assert.match(fuente, /registrarRetiroEnChunior\(uid, monto, usuario\)/);
  assert.match(fuente, /verificarMovimientoEnChunior\(usuario, monto, tMs, VENTANA_CHUNIOR_MS, _yaLigadosChunior\(filas\), _signo\(tipo\)\)/);
  const chu = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'chunior-verificacion-y-registro.js'), 'utf8');
  const neg = new Function('return ' + chu.match(/const _neg = (function\(r\)\{[^\n]*\});/)[1])();
  assert.equal(neg({ montoTxt: '$ 12,00' }), false);
  assert.equal(neg({ montoTxt: '$ -15,00' }), true);
  assert.equal(neg({ montoTxt: '-$ 15,00' }), true);
  assert.equal(neg({ montoTxt: '$ 1.500,00' }), false);
  assert.match(chu, /if\(signo > 0 && _neg\(r\)\) continue;/);
});

test('el cartel: la casilla Lo vi va a la izquierda (a la derecha se cortaba) y avisa también lo anotado directo en Chunior', () => {
  const cartel = fuente.slice(fuente.indexOf('async function pintarAvisos'));
  assert.ok(cartel.indexOf('Lo vi</label>') < cartel.indexOf('<b>'), 'la casilla antes que el texto');
  assert.match(cartel, /overflow-wrap:anywhere/);
  assert.match(fuente, /MARCA_CHUNIOR      = "no estaba en NODO"/);
  assert.match(fuente, /"\*,notas\.ilike\.\*" \+ MARCA_CHUNIOR \+ "\*/, 'la consulta de avisos trae lo de Chunior');
  assert.match(fuente, /\+ MARCA_DUPLICADA \+ "\*/, 'y las duplicadas');
});

// 19/11 · Juan: "los carteles de aviso estaban todos rotos". La regla del panel para todos los input
// (width:100%, padding:11px, márgenes) estiraba la casilla y "Lo vi" quedaba encima del título ("LDepósitos").
// Medido con el CSS real en Chrome: antes "Lo vi" terminaba 27px adentro del título; ahora termina 12px antes.
// (La casilla "Lo vi" la prueba tests/cotejo-avisos-casilla.test.cjs, de la 2.1.9.)

// 18/11: "que no haya dos revisiones separadas esperando a que no haya ninguna solicitud".
test('cotejo con Agentes y pasada por Chunior van en UNA fila, detrás del watchdog y nunca encimados', () => {
  const chu = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'cotejo-chunior.js'), 'utf8');
  const wd = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'modal-y-watchdog.js'), 'utf8');
  // Un solo reloj, el de la fila; ni el cotejo ni la pasada tienen el suyo.
  assert.doesNotMatch(fuente, /setInterval\(function\(\)\{ revisar\(/);
  assert.doesNotMatch(chu, /setInterval\(function\(\)\{ pasada\(/);
  assert.match(fuente, /setInterval\(function\(\)\{ revisionesFondo\(\)/);
  // Uno detrás del otro dentro de la fila.
  const f = fuente.slice(fuente.indexOf('async function revisionesFondo'));
  assert.ok(f.indexOf('await revisar(') < f.indexOf('await window.NodoPasadaChunior.pasada('));
  assert.match(f, /if\(FONDO\.corriendo\) return/);
  assert.match(f, /_operadorTrabajando\(\)\) return/, 'no arranca en medio de lo que hace el operador');
  // El watchdog no lee mientras corre la fila, y al terminar le pasa la posta.
  assert.match(wd, /if\(window\._revisionFondoCorriendo\)\{ _watchdogTrigger\(15000\); return; \}/);
  assert.match(wd, /_revisarFichasRetirosTrasWatchdog\(\); \}catch\(_e\)\{\}\s+\/\/[^\n]*\n\s+try\{ if\(window\._revisionesFondo\)/);
});

// 21/11, P4: con tope de 400 filas de la más vieja a la más nueva, las cargas de la última hora quedaban afuera;
// NODO creaba una fila COTEJO repetida por cada una y marcaba la de verdad "sin carga en Agentes" (142 de golpe).
test('P4: lee NODO de la más nueva, no crea filas repetidas y no marca de a montones', () => {
  assert.match(fuente, /\.order\("created_at", \{ ascending: false \}\)\.limit\(TOPE_FILAS_NODO\)/);
  assert.match(fuente, /if\(filas\.length >= TOPE_FILAS_NODO\) throw/);
  assert.match(fuente, /await _chuniorYaEnNodo\(v\.movimientoId\)\)\{ resumen\.dudas\+\+; return; \}/, 'si el N° de Chunior ya es de una fila de NODO, no se crea otra');
  // "Sin carga en Agentes" se confirma de a una buscando al jugador con el filtro del informe, como mucho 3 por vuelta.
  assert.match(fuente, /\.slice\(0, TOPE_SIN_AGENTES\)/);
  assert.match(fuente, /if\(conf === true\)\{ confirmadas\.push\(cand\);/);
  assert.match(fuente, /if\(conf && conf\.mov\)\{/, 'si la búsqueda por jugador la encuentra, queda enganchada');
  assert.match(fuente, /\{ alias: h\.usuario, filtrarAlias: true, desdeMs: _ms\(h\) - DUDA_MS, maxPaginas: 3 \}/);
  assert.match(fuente, /if\(!r \|\| !r\.ok \|\| r\.filtradoPorAlias !== true\) return null;/, 'sin filtro por alias no se afirma nada');
});

test('AdminOnline: busca a un jugador con Filtros → Buscar por alias → Aplicar, y después limpia el filtro', () => {
  const pre = fs.readFileSync(path.join(ROOT, 'agent-preload-adminonline.js'), 'utf8');
  assert.match(pre, /async function _aplicarFiltroAlias\(alias, cortar = \(\) => false\)/);
  assert.match(pre, /buscar por alias/i);
  assert.match(pre, /findByText\(\/\^aplicar\$\/i, 'button'\)/);
  assert.match(pre, /findByText\(\/\^limpiar filtros\$\/i, 'button'\)/);
  assert.match(pre, /filtradoPorAlias: filtrado/);
});

// Juan, 23/11: "si ya sabés que estaban en la página 5, no te sirve revisar antes de las 12 ni después de esa página";
// "90 segundos de revisión es una bestialidad para una pc en la cual una propia página ocupa 11 minutos".
test('cada vuelta lee sólo hasta el ancla (el último movimiento revisado), con tope de páginas', () => {
  assert.match(fuente, /var desde = ancla \? ancla\.ms - ANCLA_MARGEN_MS : \(hasta \? hasta - MARGEN_MS : empezo - PRIMERA_VEZ_MS\);/);
  assert.match(fuente, /var TOPE_PAGINAS\s+= 4;/);
  assert.match(fuente, /await _leerAgentes\(desde, TOPE_PAGINAS\)/);
  assert.match(fuente, /_guardarAncla\(nuevo\)/);
  assert.match(fuente, /var cubreDesde = lectura\.completo \? desde : /, 'sin llegar al ancla se juzga sólo lo leído');
  assert.match(fuente, /_guardarPendientes\(/, 'lo que quedó en el medio se busca por jugador');
});
test('cada carga que encuentra su movimiento queda enganchada con la hora de Agentes, como el N° de Chunior', () => {
  assert.match(fuente, /if\(pe\.caso !== "enlazada" && pe\.caso !== "nodo_sin_chunior"\) continue;/);
  assert.match(fuente, /await _anotarNotas\(pe\.fila, _etiqueta\(pe\.mov\)\)/);
});

test('con muchos avisos se muestran 5 y cuántos más hay', () => {
  assert.match(fuente, /var resto = lista\.length > 5 \? lista\.length - 5 : 0;/);
});

test('la marca vieja de la 2.1.9 ("sin carga en Agentes") no se muestra ni se vuelve a juzgar', () => {
  assert.match(fuente, /var MARCA_SIN_AGENTES  = "no aparece en Agentes";/);
  assert.match(fuente, /indexOf\(MARCA_SIN_AGENTES_VIEJA\) < 0/);
  const avisos = fuente.slice(fuente.indexOf('async function _leerAvisos'), fuente.indexOf('async function _hermanasConVista'));
  assert.doesNotMatch(avisos, /MARCA_SIN_AGENTES_VIEJA/, 'el cartel sólo trae la marca confirmada');
});

// De la 2.1.10 (encargada, 21/11): los bonos no se cotejan y la gracia es de 15 minutos.
test('los bonos (PROMO_BONO) no se cotejan y la gracia es de 15 minutos', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'renderer', 'core', 'cotejo-cargas.js'), 'utf8');
  assert.match(src, /var GRACIA_SIN_AGENTES = 15 \* 60000;/);
  assert.match(src, /return o !== "COTEJO" && o !== "PROMO_BONO";/);
});

// Juan, 23/11: "que estos 'lo vi' se enlacen también al movimiento, así por lo menos no se repiten".
test('"Lo vi" va por movimiento: las copias y lo ya visto no vuelven a salir en el cartel', () => {
  const { avisosParaMostrar, mismoMovimiento } = win.NodoCotejoCargas;
  const t = (hhmmss) => new Date('2026-11-22T' + hhmmss + '-03:00').toISOString();
  const marca = 'no aparece en Agentes (buscado por alias): anotado en Chunior';
  const a = { id: 1, created_at: t('19:26:09'), usuario: 'Rafaeelwas', monto: 20000, tipo: 'CARGA', notas: marca };
  const copia = { id: 2, created_at: t('19:27:40'), usuario: 'rafaeelwas', monto: 20000, tipo: 'CARGA', notas: marca };
  const otra = { id: 3, created_at: t('19:40:00'), usuario: 'rafaeelwas', monto: 20000, tipo: 'CARGA', notas: marca };
  const vista = { id: 4, created_at: t('19:30:06'), usuario: '(sin usuario)', monto: 0, tipo: 'CARGA', chunior_movimiento_id: '10217140',
    notas: 'Anotado directo en Chunior por lautaroo, no estaba en NODO · reconocida por tomassan' };
  const alerta = { id: 5, created_at: t('23:59:00'), usuario: '(sin usuario)', monto: 0, tipo: 'ALERTA',
    notas: 'Revisión de Chunior [ERR]{"m":"ANOTADO_SOLO_EN_CHUNIOR","n":"10217140"}' };
  assert.equal(mismoMovimiento(a, copia), true, 'mismo jugador, monto y tipo a menos de 3 minutos');
  assert.equal(mismoMovimiento(a, otra), false, 'a 14 minutos es otra carga');
  assert.equal(mismoMovimiento(vista, alerta), true, 'la alerta para el admin lleva el N° de Chunior en su detalle');
  const salen = avisosParaMostrar([a, copia, otra, vista, alerta]);
  assert.deepEqual(Array.from(salen, h => h.id), [1, 3], 'una por movimiento; la alerta del movimiento ya visto no sale');
});

// Drex, 26/12: el saldo del agente sale de "Mi crédito" o del movimiento más nuevo; sin movimientos muestra un cartel.
test('Drex: saldo en fichas desde "Mi crédito", desde el último movimiento, y agente sin movimientos', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'agent-preload.js'), 'utf8').replace(/\r\n/g, '\n');
  const sacar = (n) => src.match(new RegExp('function ' + n + '\\([\\s\\S]*?\\n\\}'))[0];
  const tabla = (ths, celda, texto) => ({ querySelectorAll: (s) => (/columnheader/.test(s) ? ths : ths.concat(texto || [])).map((t) => ({ textContent: t })), querySelector: () => (celda ? { textContent: celda } : null) });
  const mov = ['Fecha', 'Tipo', 'Estado', 'Cantidad', 'Alias', 'Balance'], doc = { t: [] };
  const f = new Function('document', 'isVisible', 'normalizeText', ['parseMoney', '_saldoCreditoDrex', '_saldoUltimoMovDrex', '_sinMovimientosDrex'].map(sacar).join('\n') + '\nreturn { _saldoCreditoDrex, _saldoUltimoMovDrex, _sinMovimientosDrex };')(
    { querySelectorAll: () => doc.t }, () => true, (s) => String(s).replace(/\s+/g, ' ').trim());
  assert.equal(f._saldoCreditoDrex([tabla(mov, 'ARS 5.00'), tabla(['Cantidad'], 'ARS\u00a016,917.36')]).value, 16917.36);
  assert.equal(f._saldoCreditoDrex([tabla(mov, 'ARS 5.00')]), null, 'nunca toma la tabla de movimientos');
  assert.equal(f._saldoUltimoMovDrex([{ ms: 1, balance: 'ARS 10.00' }, { ms: 9, balance: 'ARS 1,250.50' }, { ms: 10, balance: '' }]).value, 1250.5);
  doc.t = [tabla(['Cantidad'], 'ARS 1'), tabla(mov, null, 'No se encontraron resultados  ')]; assert.equal(f._sinMovimientosDrex(), true);
  for (const otro of ['', 'Loading...', 'Error: no se encontraron resultados del servidor', 'Sin datos']) { doc.t = [tabla(mov, null, otro)]; assert.equal(f._sinMovimientosDrex(), false, 'sin el cartel exacto no se afirma: ' + otro); }
  doc.t = [tabla(mov, '26/12/2026 10:00:00', 'No se encontraron resultados')]; assert.equal(f._sinMovimientosDrex(), false);
});
test('Drex: sin filas hay tres respuestas distintas, y sólo el cartel conocido dice "no hay cargas"', async () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'agent-preload.js'), 'utf8').replace(/\r\n/g, '\n');
  const cuerpo = src.slice(src.indexOf('async function leerMovimientosCredito('), src.indexOf('\n}\n', src.indexOf('async function leerMovimientosCredito(')) + 2);
  const leer = (vacia, bloqueada, ve) => { let t = 0; return new Function('window', 'document', 'now', 'delay', 'pageNeedsLogin', '_loginEnCurso', '_filasMovDrex', '_sinMovimientosDrex', '_saldoCreditoDrex', '_saldoUltimoMovDrex', 'pageIsBlocked', '_loQueMuestraDrex', 'clickElement', 'let _lecturas = 0, _soltadas = 0;\n' + cuerpo + '\nreturn leerMovimientosCredito({});')(
    { location: { href: '/agents/activity' } }, { querySelectorAll: (s) => (/table/.test(s) ? [] : [{ textContent: 'Movimientos de crédito', getAttribute: () => 'true' }]) }, () => t, async (ms) => { t += ms; }, () => false, false, () => [], () => vacia, () => ({ raw: 'ARS 1.00', value: 1 }), () => null, () => bloqueada, () => ve, () => {}); };
  const sin = await leer(true); assert.equal(sin.ok, true); assert.equal(sin.motivo, 'SIN_CARGAS'); assert.equal(sin.completo, false); assert.equal(sin.balance.value, 1);
  const raro = await leer(false, false, 'Mantenimiento'); assert.equal(raro.ok, false); assert.equal(raro.motivo, 'DESCONOCIDO'); assert.match(raro.message, /Mantenimiento/);
  const blo = await leer(false, true); assert.equal(blo.motivo, 'BLOQUEADA'); assert.equal(blo.pageError, true);
});
