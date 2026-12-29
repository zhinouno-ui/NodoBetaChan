'use strict';
// Por qué no salió una carga o un retiro, y cuándo cambió la clave (Juan, 26/12). Corre el código real del Portal.
// Los motivos son como los que escriben de verdad, sin nombres, teléfonos ni cuentas de nadie.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = fs.readFileSync(path.join(__dirname, '..', 'Portal'), 'utf8').replace(/\r\n/g, '\n');
const entre = (a, b) => { const i = P.indexOf(a), j = P.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return P.slice(i, j); };
function fn(nombre) {
  const m = new RegExp('(?:async )?function ' + nombre + '\\(').exec(P); assert.ok(m, nombre);
  let n = 0;
  for (let i = P.indexOf('{', m.index); i < P.length; i++) { if (P[i] === '{') n++; else if (P[i] === '}' && !--n) return P.slice(m.index, i + 1); }
  throw Error(nombre);
}
const CASO = entre('// ── Por qué no salió', '// ── Motivo del rechazo anterior'), CLAVE = entre('// ── Cuándo cambió la clave', '// ── Cargar (pantalla) ───');

// ahora: la hora del teléfono. Las pruebas no dependen de la fecha en que se corren.
function armar({ ahora = '2026-12-26T15:00:00Z', mem = new Map(), roto = false, estado = {} } = {}) {
  const t = { ms: Date.parse(ahora) }, Real = Date;
  class Reloj extends Real { constructor(...a) { if (a.length) super(...a); else super(t.ms); } static now() { return t.ms; } }
  const nodos = {}, repintes = [];
  const ctx = { state: { usuario: 'pruebaxx', telefono: '1100000002', nivelAcceso: 'OK', screen: 'estado', ...estado }, Date: Reloj, Number, String, Object, Array, JSON, Math, Map, Set, Promise, console,
    $: (id) => nodos[id] || null, esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), escMsg: (s) => String(s ?? ''),
    _money: (v) => '$' + Number(v).toLocaleString('es-AR'), _minRetiro: () => 5000, GUIA_RECIENTE_MS: 86400000, CLAVE_EN_CURSO_MS: 30 * 60 * 1000, guiaTiene: (o, k) => Object.prototype.hasOwnProperty.call(o, k),
    tieneSolicitudPendiente: () => false, renderEstado() { repintes.push(1); }, avisosHistorial() { repintes.push('avisos'); }, _fechaCorta: () => 'hoy',
    localStorage: roto ? { getItem() { throw Error('bloqueado'); }, setItem() { throw Error('lleno'); }, removeItem() { throw Error('bloqueado'); } }
      : { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) } };
  vm.createContext(ctx); vm.runInContext(CASO + '\n' + CLAVE, ctx);
  for (const n of ['estadoNormalizado', 'guiaEstado', 'claveEnCurso', 'claveDelMensaje', 'datosAltaDelMensaje']) vm.runInContext(fn(n), ctx);
  return { ctx, mem, nodos, repintes, reloj: t, js: (s) => vm.runInContext(s, ctx) };
}
const FECHA = new Date(2026, 11, 26, 10, 12).toISOString();
const retiro = (motivo, mas) => ({ tipo: 'RETIRO', estado: 'RECHAZADA', monto: 20000, fecha: FECHA, solicitud_id: 1, motivo, ...mas });
const carga = (motivo, mas) => ({ ...retiro(motivo, mas), tipo: 'CARGA' });

// ── Reconocer el motivo ──────────────────────────────────────────────────────
test('cada motivo cae en su caso, y uno que no se conoce no se adivina', () => {
  const { ctx } = armar();
  const R = { FICHAS: ['Sin fichas para retirar (saldo ARS 0.00, confirmado x2)', 'Revisamos tu usuario pruebaxx y tiene 0 fichas. Pediste $20.000.', 'Las fichas de tu usuario no alcanzan para ese monto.', 'No tiene las fichas: pidió $ 300.000 y tiene $ 17.', 'saldo insuficiente para el retiro, minimo 5000', 'no tenés fichas en el usuario'],
    H24: ['Se puede retirar una vez cada 24 horas. Podés volver a pedir hoy a las 18:40.', 'aun no pasaron las 24hs de su ultimo retiro', 'es un retiro cada 24hs puede realizar uno recien a las 00.04', 'Podes retirar luego de las 17:46.', 'cobro hace 11h 3min (P4), a la misma cuenta de cobro: 👤 Titular: Alguien'],
    CUENTA: ['La cuenta de cobro (alias o CBU) no es válida. Revisala y volvé a pedir el retiro.', 'alias invalido, coloque cbu', 'el cbu no existe'],
    TITULAR: ['El titular de la cuenta donde cobrás no coincide. Escribinos por el chat.', 'REINCIDENTE', 'solo_numeros'],
    HECHO: ['RETIRO HECHO!!', 'ya se lo retiramos!', 'Listo!!! Recuerde que para retirar nuevamente tendrá que esperar 24hs'],
    SIN_MOTIVO: ['', null, 'No pudimos procesar tu solicitud. Escribinos por el chat y lo resolvemos.', 'Rechazada desde panel', 'Rechazada por el operador'],
    OTRO: ['debe duplicar el bono para poder retirar', 'puede retirar 5.000', 'Esa cuenta de cobro ya está registrada en otro usuario. Cada persona puede tener un solo usuario.', 'no tenes saldo y el alias no existe'] };
  const C = { SIN_VER: ['No nos llegó tu transferencia. Revisá el comprobante y volvé a intentar.', 'no figura la transferencia'], REPETIDO: ['Comprobante repetido / ya usado.'], DISTINTO: ['El comprobante no coincide con el monto o la cuenta.'],
    TITULAR: ['Los datos del titular no coinciden. Escribinos por el chat.', 'reincidente'], HECHO: ['✅ Listo, saldo cargado🍀', 'Fue cargado recien', 'tus fichas estan cargadas'], SIN_MOTIVO: [''], OTRO: ['ya se le cargo al otro usuario', 'el usuario no existe', 'pasame el comprobante por el chat'] };
  for (const [casos, hacer] of [[R, retiro], [C, carga]]) for (const [c, textos] of Object.entries(casos)) for (const x of textos) assert.equal(ctx.casoDe(hacer(x)).c, c, x);
  assert.equal(ctx.casoDe({ tipo: 'RETIRO', estado: 'PAGADA' }), null, 'sólo los rechazos'); assert.equal(ctx.casoDe({ tipo: 'CLAVE', estado: 'RECHAZADA' }), null); assert.equal(ctx.casoDe(null), null);
});
test('lee las fichas con cualquier forma de escribir el número', () => {
  const { ctx } = armar();
  for (const [t, n] of [['Sin fichas para retirar (saldo ARS 0.00, confirmado x2)', 0], ['Sin fichas para retirar (saldo ARS 1,234.56, confirmado x2)', 1234], ['Sin fichas para retirar (saldo ARS 1.234,56, confirmado x2)', 1234], ['Sin fichas para retirar (saldo 9.30, confirmado x2)', 9],
    ['Revisamos tu usuario pruebaxx y tiene 8.350 fichas.', 8350], ['Revisamos tu usuario pruebaxx y tiene 1 ficha.', 1], ['No tiene las fichas: pidió $ 300.000 y tiene $ 17.', 17]]) assert.equal(ctx.casoDe(retiro(t)).fichas, n, t);
});
test('sin fichas: qué usuario, cuántas tenía, el mínimo y qué revisar; nada escrito para adentro', () => {
  const { ctx } = armar(), k = ctx.casoDe(retiro('Sin fichas para retirar (saldo ARS 0.00, confirmado x2)'));
  assert.equal(ctx.casoTexto(k), 'Revisamos tu usuario <b>pruebaxx</b> y tenía <b>0 fichas</b>. El retiro mínimo es de <b>$5.000</b>.<br>Si en el juego entraste con otro usuario, las fichas están en ese.');
  assert.equal(ctx.casoTitulo(k), 'No pudimos pagar tu retiro de $20.000'); assert.equal(ctx.casoCorto(k), 'Tu usuario tenía 0 fichas. El mínimo es $5.000.');
  assert.match(ctx.casoTexto(ctx.casoDe(retiro('Revisamos tu usuario pruebaxx y tiene 8.350 fichas.'))), /tenía <b>8\.350 fichas<\/b>: menos de lo que pediste/);
});
test('lo que escribió el cajero a mano se suma a la explicación; lo de NODO no se repite', () => {
  const { ctx } = armar();
  assert.match(ctx.casoTexto(ctx.casoDe(retiro('alias invalido, coloque cbu'))), /no se pudo usar.*<br>Tu cajero escribió: “alias invalido, coloque cbu”\.$/);
  assert.ok(!/escribió/.test(ctx.casoTexto(ctx.casoDe(retiro('La cuenta de cobro (alias o CBU) no es válida. Revisala y volvé a pedir el retiro.')))));
  assert.equal(ctx.casoTexto(ctx.casoDe(retiro('traé <b>algo</b>'))), 'Tu cajero escribió: “traé &lt;b&gt;algo&lt;/b&gt;”', 'lo ajeno, escapado');
});
test('nunca muestra el usuario ni el titular de otra persona', () => {
  const { ctx } = armar();
  for (const x of ['Retiro 24 hs: ya se hizo un retiro desde el usuario otrojugador hoy a las 08:06, a nombre del mismo titular. Podés volver a pedir mañana a las 08:06.',
    '⚠️ Retiro en las últimas 24hs otrojugador ya realizó un retiro: 📅 Retiro anterior: 25/12 · 18:39 🕐 Habilitado nuevamente: 26/12 · 18:39',
    'otrojugador ya retiró hace 20h 27min · puede volver a las 26/12 · 13:44', 'cobro hace 11h 3min (P4), a la misma cuenta de cobro: 👤 Titular: Alguien Mas', 'esta persona ya retiró desde otro usuario (otrojugador) hoy']) {
    const k = ctx.casoDe(retiro(x)), todo = ctx.casoTexto(k) + ctx.casoCorto(k) + ctx.casoTitulo(k) + ctx.casoTarjetaHtml(retiro(x));
    assert.equal(k.c, 'H24', x); assert.ok(!/otrojugador|Alguien/.test(todo), todo);
  }
});
test('24 horas: la hora se entiende el día del rechazo y no se corre al leerla después', () => {
  const h = armar({ ahora: new Date(2026, 11, 26, 11, 0).toISOString() }), k = () => h.ctx.casoDe(retiro('Se puede retirar una vez cada 24 horas. Podés volver a pedir mañana a las 08:06.'));
  assert.match(h.ctx.casoTexto(k()), /desde <b>mañana a las 08:06<\/b>/);
  h.reloj.ms = new Date(2026, 11, 27, 7, 0).getTime(); assert.match(h.ctx.casoTexto(k()), /desde <b>hoy a las 08:06<\/b>/, 'al otro día "mañana" es hoy');
  h.reloj.ms = new Date(2026, 11, 27, 9, 0).getTime(); assert.match(h.ctx.casoTexto(k()), /Ya pasaron: podés pedirlo de nuevo/); assert.equal(h.ctx.casoYaPuede(k()), true);
  const fin = h.ctx.casoDe(retiro('🕐 Habilitado nuevamente: 01/01 · 09:15 (retiro cada 24hs, una vez)', { fecha: new Date(2026, 11, 31, 10, 0).toISOString() }));
  assert.equal(new Date(fin.desde).getFullYear(), 2027, 'pedido el 31/12, habilitado el 1/1');
  assert.equal(h.ctx.casoDe(retiro('uno cada 24hs, te falta. minimo 5.000')).desde, null, '5.000 no es una hora');
});
test('Estado: lo último rechazado reemplaza a "no tenés solicitudes", y los botones ayudan de verdad', () => {
  const h = armar({ ahora: new Date(2026, 11, 26, 11, 0).toISOString() });
  const card = { dataset: {}, clases: [], classList: { contains: (c) => card.clases.includes(c) }, set outerHTML(v) { card.html = v; } };
  h.nodos.screenEstado = { querySelector: () => card };
  h.ctx.casoEnEstado([retiro('Sin fichas para retirar (saldo ARS 0.00, confirmado x2)')]);
  assert.match(card.html, /No pudimos pagar tu retiro de \$20\.000/); assert.match(card.html, /casoAyuda\(\)">Ver qué puedo hacer/); assert.match(card.html, /goCarga\(\)">💳 Cargar/);
  assert.ok(!/confirmado x2|ARS/.test(card.html));
  // Con algo aprobado después, o en curso, no aparece.
  card.html = ''; h.ctx.casoEnEstado([{ tipo: 'CARGA', estado: 'ACREDITADA', fecha: FECHA }, retiro('x')]); assert.equal(card.html, '');
  card.clases = ['ok']; h.ctx.casoEnEstado([retiro('x')]); assert.equal(card.html, ''); card.clases = [];
  for (const propio of ['dni', 'cancelada']) { card.dataset.caso = propio; h.ctx.casoEnEstado([]); assert.equal(h.repintes.length, 0, propio + ': se queda'); }
  card.dataset.caso = '1|FICHAS|20000|false'; h.ctx.casoEnEstado([]); assert.equal(h.repintes.length, 1, 'el rechazo dejó de ser lo último');
  h.reloj.ms += 25 * 3600000; card.dataset = {}; card.html = ''; h.ctx.casoEnEstado([retiro('x')]); assert.equal(card.html, '', 'uno de ayer ya no es noticia');
});

// ── La clave ─────────────────────────────────────────────────────────────────
const NUEVA = 'Listo, tu clave ya está cambiada.<br>Nueva clave: *abc123*<br>Entrá con esa.', ALTA = 'Listo, creamos tu cuenta.<br>Usuario: nuevo.jugador<br>Clave: abc123<br>¡Suerte!';
test('el mensaje con la clave nueva anota cuándo fue, con la hora del mensaje, y nunca la clave', () => {
  const h = armar();
  h.ctx.claveCambioAnotar(NUEVA, '2026-12-23T18:30:00Z');
  assert.deepEqual([...h.mem.keys()], ['bet300_clave_cambio_pruebaxx']);
  assert.ok(![...h.mem.values()].some((v) => /abc123/.test(v)), 'la clave no se guarda');
  assert.deepEqual({ ...h.ctx.claveCambioLeer() }, { at: Date.parse('2026-12-23T18:30:00Z'), de: 'CAMBIO' });
  assert.equal(h.ctx.claveFrase(h.ctx.claveCambioLeer()), 'Cambiaste tu clave hace 3 días');
  assert.match(h.ctx.claveFilaHtml(), /Cambiaste tu clave hace 3 días/); assert.match(h.ctx.claveFilaHtml(), /¿No te la acordás\? Cambiala\./);
});
test('ningún otro mensaje cuenta como cambio: pedirla, rechazarla o hablar de la clave no anota nada', () => {
  const h = armar();
  for (const t of ['Quiero cambiar mi clave', '✅ Tu clave fue actualizada correctamente.', '❌ No pudimos cambiar tu clave.', 'Clave: abc123', 'tu clave es la de siempre', '', null, undefined]) h.ctx.claveCambioAnotar(t, '2026-12-23T18:30:00Z');
  assert.equal(h.mem.size, 0); assert.equal(h.ctx.claveCambioLeer(), null);
});
test('volver a dibujar mensajes viejos no pisa el último cambio, en cualquier orden', () => {
  const h = armar(), fechas = ['2026-12-20T10:00:00Z', '2026-12-25T10:00:00Z', '2026-12-01T10:00:00Z'];
  for (let vuelta = 0; vuelta < 3; vuelta++) for (const f of fechas) h.ctx.claveCambioAnotar(NUEVA, f);
  assert.equal(h.ctx.claveCambioLeer().at, Date.parse('2026-12-25T10:00:00Z'));
});
test('sin fecha segura no anota: ni la hora del teléfono ni un mensaje sin hora', () => {
  const h = armar();
  for (const f of [undefined, null, '', 'ayer', 'NaN', '1970-01-01T00:00:00Z', 0]) h.ctx.claveCambioAnotar(NUEVA, f);
  assert.equal(h.mem.size, 0);
});
test('la hora del servidor vale igual escrita de cualquiera de sus formas', () => {
  const { ctx } = armar(), bien = Date.UTC(2026, 11, 26, 12, 40, 5);
  for (const f of ['2026-12-26T12:40:05Z', '2026-12-26T12:40:05+00:00', '2026-12-26 12:40:05+00', '2026-12-26 12:40:05', '2026-12-26T12:40:05', '2026-12-26T09:40:05-03:00', '2026-12-26 09:40:05-03']) assert.equal(ctx._tiempoServidor(f), bien, f);
  assert.equal(ctx._tiempoServidor('2026-12-26 12:40:05.123456+00'), bien + 123);
});
test('cada usuario tiene lo suyo en el mismo teléfono, sin importar mayúsculas', () => {
  const h = armar(); h.ctx.claveCambioAnotar(NUEVA, '2026-12-23T18:30:00Z');
  h.ctx.state.usuario = 'otro'; assert.equal(h.ctx.claveCambioLeer(), null); assert.match(h.ctx.claveFilaHtml(), /¿No te acordás tu clave\?/);
  h.ctx.state.usuario = ' PruebaXX '; assert.ok(h.ctx.claveCambioLeer());
  h.ctx.state.usuario = ''; assert.equal(h.ctx.claveCambioLeer(), null); assert.equal(h.ctx.claveFilaHtml(), '');
});
test('cuenta nueva: dice "te dimos" y queda a nombre del usuario que trae el mensaje, no del apodo', () => {
  for (const msj of [ALTA, '✅ ¡Listo! Ya creamos tu cuenta.<br><br>👤 Usuario: nuevo.jugador<br>🔑 Nueva clave: abc123<br><br>Con ese usuario y esa clave entrás al casino.']) {
    const h = armar({ estado: { usuario: 'nuevo-1100000002' } });
    h.ctx.claveCambioAnotar(msj, '2026-12-26T14:00:00Z');
    assert.deepEqual([...h.mem.keys()], ['bet300_clave_cambio_nuevo.jugador']); assert.equal(h.ctx.claveCambioLeer(), null, 'el apodo no');
    h.ctx.state.usuario = 'nuevo.jugador';
    assert.equal(h.ctx.claveFrase(h.ctx.claveCambioLeer()), 'Te dimos tu clave hoy');
    h.ctx.claveCambioAnotar(NUEVA, '2026-12-26T14:30:00Z'); assert.equal(h.ctx.claveFrase(h.ctx.claveCambioLeer()), 'Cambiaste tu clave hoy', 'después eligió la suya');
  }
  const raro = armar(); raro.ctx.claveCambioAnotar('Ya creamos tu cuenta. Nueva clave: abc123', '2026-12-26T14:00:00Z'); assert.equal(raro.mem.size, 0, 'sin saber de quién es, no se anota');
});
test('almacenamiento roto, lleno o bloqueado: no se rompe nada y no afirma nada', () => {
  const malo = armar({ roto: true });
  malo.ctx.claveCambioAnotar(NUEVA, '2026-12-23T18:30:00Z'); assert.equal(malo.ctx.claveCambioLeer(), null); assert.match(malo.ctx.claveFilaHtml(), /¿No te acordás tu clave\?/);
  for (const v of ['', '{', 'null', '[]', '5', '"hola"', '{"at":"hoy"}', '{"at":null}', '{"at":1}', '{"at":9e15}', '{"de":"CAMBIO"}']) {
    const h = armar({ mem: new Map([['bet300_clave_cambio_pruebaxx', v]]) });
    assert.equal(h.ctx.claveCambioLeer(), null, v); assert.match(h.ctx.claveFilaHtml(), /¿No te acordás tu clave\?/);
    h.ctx.claveCambioAnotar(NUEVA, '2026-12-23T18:30:00Z'); assert.ok(h.ctx.claveCambioLeer(), v + ': el próximo cambio lo arregla');
  }
});
test('hoy, ayer, días, semanas, meses: se cuenta por día de calendario', () => {
  const h = armar({ ahora: new Date(2026, 11, 26, 0, 10).toISOString() }), hace = (d) => h.ctx.claveHace(d.getTime());
  assert.equal(hace(new Date(2026, 11, 26, 0, 5)), 'hoy'); assert.equal(hace(new Date(2026, 11, 25, 23, 58)), 'ayer', 'hace 12 minutos, pero fue ayer');
  for (const [d, t] of [[new Date(2026, 11, 24, 1, 0), 'hace 2 días'], [new Date(2026, 11, 13, 9, 0), 'hace 13 días'], [new Date(2026, 11, 12, 9, 0), 'hace 2 semanas'], [new Date(2026, 10, 1, 9, 0), 'hace 7 semanas'], [new Date(2026, 9, 1, 9, 0), 'hace 2 meses'], [new Date(2025, 11, 1, 9, 0), 'hace más de un año']]) assert.equal(hace(d), t);
  assert.match(h.ctx.claveFecha(new Date(2025, 11, 1, 9, 5).getTime()), /^01\/12\/2025 09:05$/); assert.equal(h.ctx.claveFecha(new Date(2026, 11, 1, 9, 5).getTime()), '01/12 09:05');
});
test('reloj del teléfono corrido: con la hora del servidor cuenta bien; sin ella no dice "hace"', () => {
  // El teléfono atrasa 5 horas: el cambio "todavía no pasó".
  const h = armar({ ahora: '2026-12-26T10:00:00Z' }); h.ctx.claveCambioAnotar(NUEVA, '2026-12-26T14:58:00Z');
  assert.equal(h.ctx.claveHace(h.ctx.claveCambioLeer().at), ''); assert.match(h.ctx.claveFrase(h.ctx.claveCambioLeer()), /^Cambiaste tu clave el 26\/12 \d\d:58$/);
  h.js('_relojDesfase=5*3600000'); assert.equal(h.ctx.claveHace(h.ctx.claveCambioLeer().at), 'hoy');
  // Adelanta dos años: sin la hora del servidor diría "hace más de un año" de un cambio de recién; con ella, hoy.
  const adelantado = armar({ ahora: '2028-12-26T15:00:00Z' }); adelantado.js('_relojDesfase=' + (Date.parse('2026-12-26T15:00:00Z') - Date.parse('2028-12-26T15:00:00Z')));
  adelantado.ctx.claveCambioAnotar(NUEVA, '2026-12-26T14:58:00Z'); assert.equal(adelantado.ctx.claveFrase(adelantado.ctx.claveCambioLeer()), 'Cambiaste tu clave hoy');
});
test('mientras se la cambian no le ofrece cambiarla otra vez; sin validar no aparece', () => {
  const h = armar({ mem: new Map([['bet300_clave_en_curso', JSON.stringify({ u: 'pruebaxx', at: Date.parse('2026-12-26T14:55:00Z') })]]) });
  assert.match(h.ctx.claveFilaHtml(), /Tu cajero está cambiando tu clave/); assert.ok(!/<button/.test(h.ctx.claveFilaHtml()));
  assert.equal(armar({ estado: { nivelAcceso: 'SOPORTE' } }).ctx.claveFilaHtml(), ''); assert.equal(armar({ estado: { telefono: '' } }).ctx.claveFilaHtml(), '');
});
