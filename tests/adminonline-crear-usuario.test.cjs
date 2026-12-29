// Crear jugador en AdminOnline (Juan, 18/11: "queda ahí clavado"). La página tiene tres pasos: el panel
// "Crear jugador" (alias y una contraseña al azar ya puesta), "Creación de jugador · Verifique la
// información" con Aceptar, y "Usuario creado" con Cerrar. NODO no apretaba Aceptar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'agent-preload-adminonline.js'), 'utf8');
const f = src.slice(src.indexOf('async function crearUsuario'), src.indexOf('// ── Saldo del agente'));

test('aprieta Aceptar en "Verifique la información" y toma la contraseña que muestra', () => {
  assert.match(f, /verifique la informaci\[oó\]n/);
  assert.match(f, /findByText\(\/\^aceptar\$\/i, 'button', v\)/);
  assert.match(f, /claveVerificada = m\[1\]/);
  assert.ok(f.indexOf('clickElement(guardar)') < f.indexOf('clickElement(aceptar)'), 'primero Crear jugador, después Aceptar');
});

test('con la contraseña al azar de la página: se usa ésa si el operador dejó la clave vacía', () => {
  assert.match(f, /if \(passInput && !elegida\)/);
  // 23/11: NODO ya no rellena con 1a2b3c4d, así que la que escribió el operador se respeta aunque sea ésa.
  assert.doesNotMatch(f, /elegida === CLAVE_ESTANDAR/);
  assert.match(f, /if \(passInput && !propuesta\) await setFieldAndVerify\(passInput, clave, 5\)/);
  assert.match(f, /password: claveVerificada \|\| clave/);
});

test('mira todos los diálogos abiertos, no sólo el primero', () => {
  assert.match(f, /visibleElements\('\[role="dialog"\]'\)/);
});

test('"Balance actualizado exitosamente" no cuenta como jugador creado', () => {
  assert.match(f, /capt\.resultado\.tipo === 'ok' && !\/cread\|usuario\|jugador\/i\.test/);
});

test('"Usuario creado" se cierra con su propio Cerrar', () => {
  assert.match(f, /findByText\(\/\^cerrar\$\/i, 'button', creadoEn\)/);
});

test('la verificación por búsqueda sólo vale si se apretó Aceptar (no dar por creado un alias que ya existía)', () => {
  assert.match(f, /if \(!aceptado\) throw new Error\('sin paso de verificación'\)/);
});

test('las lecturas que navegan suben el contador (el watchdog no recarga a mitad) pero no son operaciones', () => {
  const ops = src.match(/const METODOS_OPERACION = new Set\(\[([^\]]*)\]\)/);
  assert.ok(ops, 'no se encontró METODOS_OPERACION');
  assert.doesNotMatch(ops[1], /leerWhatsappOficina|leerMovimientosCredito/, 'entrar ahí limpiaría un freno anterior');
  const l = src.match(/const LECTURAS_QUE_NAVEGAN = new Set\(\[([^\]]*)\]\)/);
  assert.ok(l, 'no se encontró LECTURAS_QUE_NAVEGAN');
  assert.match(l[1], /'leerMovimientosCredito'/);
  assert.match(l[1], /'leerWhatsappOficina'/);
  assert.match(src, /else if \(LECTURAS_QUE_NAVEGAN\.has\(method\)\) _opsEnCurso\+\+/);
});

test('el informe de movimientos corta si la fila más nueva figura en el futuro (hora desfasada)', () => {
  assert.match(src, /paginas === 1 && pagina\[0\]\.ms > now\(\) \+ 10 \* 60000/);
  assert.match(src, /motivo: 'HORA_DESFASADA'/);
});

// Juan, 23/11: la cabecera de AdminOnline no se actualiza sola (decía 22.219.275 con el informe en 22.076.776) y NODO
// avisaba diferencias de fichas que no existían. 30/11, P4: NODO dijo 6.915.716 con la cabecera y Chunior en
// 24.763.487. Venía de calcular el saldo con "Balance agente" de la ventana de cada carga, y ese cálculo tapaba al
// informe. Ahora, como el preload de agentesbet.io: la última columna de la fila más nueva del informe.
test('el saldo del agente sale de la última columna de la fila más nueva del informe, no de la cabecera ni de la ventana de carga', () => {
  const f = src.slice(src.indexOf('let _saldoUltimo'), src.indexOf('function irABusquedaUsuarios'));
  assert.ok(f.indexOf('if (_saldoUltimo) return') < f.indexOf("fuente: 'header'"), 'la cabecera queda como último recurso');
  assert.match(src, /balance: td\.length > 5 \? td\[td\.length - 1\] : ''/, 'la última columna, como agentesbet.io');
  assert.match(f, /p\.reduce\(\(a, f\) => \(f\.ms > a\.ms \? f : a\), p\[0\]\)/, 'la fila más nueva por fecha');
  assert.match(src, /if \(paginas === 0 && !filtrado\) _saldoDelInforme\(\);/, 'el cotejo lo anota al leer la primera página');
  assert.doesNotMatch(src, /preAgente|'ultima-carga'|fuente: 'modal'/, 'ni la ventana de la carga ni su cálculo');
  // Sin ventana de operación abierta va al informe y vuelve a donde estaba.
  assert.match(f, /else if \(!findActiveModal\(\) && !cedio\(\)\) \{/);
  assert.match(f, /if \(await _irARuta\(TOKENS_REPORT_PATH, cedio\)\)/);
  // Cortada porque entró una operación (26/12): no contesta un saldo viejo, que contra Chunior daría una diferencia falsa.
  assert.ok(f.indexOf('if (cedio()) return CEDIDA;') < f.indexOf('if (_saldoUltimo) return'));
  assert.match(f, /if \(_rutaActual\(\) !== antes\) \{ try \{ if \(!\(await _irARuta\(antes\)\)\) await _irARuta\('\/agents\/control'\); \} catch \(_e\) \{\} \}/);
  assert.match(src, /LECTURAS_QUE_NAVEGAN = new Set\(\['leerWhatsappOficina', 'leerMovimientosCredito', 'obtenerSaldoAgente'\]\)/);
});

test('la fila más nueva del informe da el saldo aunque no esté primera, y la de Totales no cuenta', () => {
  const ini = src.indexOf('function _filasInforme()');
  const filasFn = src.slice(ini, src.indexOf('async function leerMovimientosCredito'));
  const saldoFn = src.slice(src.indexOf('let _saldoUltimo'), src.indexOf('async function obtenerSaldoAgente'));
  const filas = [
    ['Totales', '185.520 ARS', '', '1.150.505 ARS'],
    ['30/11/2026 08:00:10', 'Deposito de un jugador', 'DONE', '5.000 ARS', 'pepe', '24.763.487 ARS'],
    ['30/11/2026 08:03:55', 'Deposito de un jugador', 'DONE', '-2.000 ARS', 'ana', '24.765.487 ARS']
  ];
  const doc = { querySelectorAll: () => filas.map(td => ({ querySelectorAll: () => td.map(t => ({ textContent: t })) })) };
  const ctx = { document: doc, isVisible: () => true, normalizeText: (t) => String(t).trim(),
    parseMoney: (t) => Number(String(t).replace(/[^\d,-]/g, '').replace(/\./g, '').replace(',', '.')),
    _fechaInforme: (t) => { const m = String(t).match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]) : NaN; },
    Math, Number, String, Array, Date };
  require('node:vm').runInNewContext(filasFn + saldoFn + ';this.leer = function(){ _saldoDelInforme(); return _saldoUltimo; };', ctx);
  const s = ctx.leer();
  assert.equal(s.value, 24765487, 'la de las 08:03:55, la más nueva');
  assert.equal(s.fuente, 'informe');
});
