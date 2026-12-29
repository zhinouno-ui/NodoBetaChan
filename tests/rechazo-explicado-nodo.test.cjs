'use strict';
// Lo que lee el jugador cuando algo no sale, y lo que lee el cajero cuando el jugador lo pide (Juan, 26/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Rechazos = require('../renderer/portal/rejections');
const M = require('../renderer/chat/message-model.js');
const { createNexoVentana } = require('../main/nexo-ventana.js');
const RAIZ = path.join(__dirname, '..'), leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8').replace(/\r\n/g, '\n');
function fn(src, nombre) {
  const m = new RegExp('(?:async )?function ' + nombre + '\\(').exec(src); assert.ok(m, nombre);
  let n = 0;
  for (let i = src.indexOf('{', m.index); i < src.length; i++) { if (src[i] === '{') n++; else if (src[i] === '}' && !--n) return src.slice(m.index, i + 1); }
  throw Error(nombre);
}
function armar({ min = 5000, fichas, escrito = '' } = {}) {
  const h = { avisos: [], guardado: [], toasts: [], modales: [], cerrados: 0, campos: { v154pRechObs: { value: escrito } } };
  const window = { nodoMinimoRetiro: () => min, _retiroSaldoCheck: fichas ? { jugador_demo: fichas } : {}, titularYaRechazado: () => false, marcarTitularRechazado() {}, billeteras: [{}], esDatoPropioBilletera: () => null, _normNombre: (v) => String(v || '').toLowerCase(),
    avisarJugadorEnChat: async (...a) => { h.avisos.push(a); } };
  h.api = Rechazos.create({ V154P: { solicitudes: [{ ID: 501, TIPO: 'RETIRO', USUARIO: 'jugador_demo', MONTO_DECLARADO: 20000 }, { ID: 502, TIPO: 'CARGA', USUARIO: 'jugador_demo', MONTO_DECLARADO: 3000 }] },
    actualizarSolicitudPortal: async (...a) => { h.guardado.push(a); return { data: [{}] }; }, notificarUsuarioEnChat: async (...a) => { h.avisos.push(a); }, registrarEnHistorial: async () => ({}),
    abrirModal: (titulo, html, hacer) => h.modales.push({ titulo, html, hacer }), cerrarModal: () => { h.cerrados++; }, alert() {}, cargarSolicitudesPortal: async () => {}, toast: (t) => h.toasts.push(t),
    escapeHtml: (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), document: { getElementById: (id) => h.campos[id] || null }, localStorage: { getItem: () => null, setItem() {} },
    window }).globals;
  return Object.assign(h, { window: Object.assign(window, h.api) });
}

test('sin fichas: qué usuario, cuántas tiene, el mínimo de ESA oficina y qué revisar', () => {
  assert.equal(armar().api.nodoMotivoFichas('jugador_demo', 0, 20000), 'Revisamos tu usuario jugador_demo y tiene 0 fichas. El retiro mínimo es de $5.000. Si en el juego entraste con otro usuario, las fichas están en ese.');
  assert.match(armar({ min: 2000 }).api.nodoMotivoFichas('jugador_demo', 1, 20000), /tiene 1 ficha\. El retiro mínimo es de \$2\.000\./);
  assert.match(armar().api.nodoMotivoFichas('jugador_demo', 8350.9, 20000), /tiene 8\.350 fichas: menos de lo que pediste\. Podés pedir desde \$5\.000 hasta esa cantidad\.$/);
  assert.ok(!/mínimo/.test(armar({ min: 0 }).api.nodoMotivoFichas('jugador_demo', 0, 20000)), 'si no se sabe el mínimo, no se inventa');
  for (const nada of [null, undefined, '', NaN, -1, 'x', 20000, 25000]) assert.equal(armar().api.nodoMotivoFichas('jugador_demo', nada, 20000), '', String(nada) + ': no se leyó o alcanzaba');
});
test('el rechazo automático por fichas usa ese texto, y ya no le llega nada escrito para adentro', () => {
  const src = leer('renderer/core/chunior-recuperacion-y-transferencias.js');
  assert.match(src, /motivo: _motivo /); assert.match(src, /nodoAvisoRechazo\('RETIRO', monto, _motivo\)/);
  assert.ok(!/motivo: 'Sin fichas para retirar/.test(src)); assert.match(src, /2 lecturas:/, 'cómo se leyó sigue en el historial');
});
test('el aviso dice qué pidió y por qué no salió, y el Portal lo reconoce', async () => {
  const h = armar(); await h.api.v154pRechazarConMotivo(501, 'La cuenta de cobro (alias o CBU) no es válida. Revisala y volvé a pedir el retiro.');
  assert.equal(h.avisos[0][1], '❌ No pudimos pagar tu retiro de $20.000.\nLa cuenta de cobro (alias o CBU) no es válida. Revisala y volvé a pedir el retiro.');
  await h.api.v154pRechazarConMotivo(502, 'Comprobante repetido / ya usado.'); assert.match(h.avisos[1][1], /^❌ No pudimos acreditar tu carga de \$3\.000\.\n/);
  // El Portal corre su propio lector sobre lo que escribe NODO: si uno cambia, esto falla.
  const P = leer('Portal'), ctx = { state: { usuario: 'jugador_demo' }, _minRetiro: () => 5000, _money: (v) => '$' + Number(v).toLocaleString('es-AR'), esc: String, guiaTiene: (o, k) => Object.prototype.hasOwnProperty.call(o, k), GUIA_RECIENTE_MS: 864e5 };
  vm.createContext(ctx); vm.runInContext(P.slice(P.indexOf('// ── Por qué no salió'), P.indexOf('// ── Motivo del rechazo anterior')) + fn(P, 'estadoNormalizado') + fn(P, 'guiaEstado'), ctx);
  const caso = (motivo) => ctx.casoDe({ tipo: 'RETIRO', estado: 'RECHAZADA', monto: 20000, fecha: new Date().toISOString(), motivo });
  for (const n of [0, 1, 499, 8350, 19999]) for (const min of [0, 2000, 5000]) { const k = caso(armar({ min }).api.nodoMotivoFichas('jugador_demo', n, 20000)); assert.equal(k.c, 'FICHAS'); assert.equal(k.fichas, n); }
  const f = new Date(Date.now() + 3 * 36e5), p = (n) => String(n).padStart(2, '0');
  const misma = caso('Retiro cada 24 hs: ayer a las 18:00 ya se pagó un retiro a esta cuenta de cobro. Se puede retirar una vez cada 24 horas por persona, aunque sea desde otro usuario. Podés volver a pedir el ' + p(f.getDate()) + '/' + p(f.getMonth() + 1) + ' a las ' + p(f.getHours()) + ':' + p(f.getMinutes()) + '.');
  assert.equal(misma.c, 'H24'); assert.ok(Math.abs(misma.desde - f.getTime()) < 60000); assert.ok(!/Tu cajero escribió/.test(ctx.casoTexto(misma)));
});
test('el rechazo automático por el titular también queda en el historial del jugador', async () => {
  const h = armar(); await h.api._portalAutoRechazar([{ ID: 9, TIPO: 'RETIRO', ESTADO: 'PENDIENTE', USUARIO: 'jugador_demo', TITULAR: '12345', MONTO_DECLARADO: 7000 }]);
  assert.equal(h.guardado[0][2].motivo_rechazo, 'SOLO_NUMEROS'); assert.match(h.guardado[0][2].motivo, /NOMBRE Y APELLIDO/); assert.match(h.avisos[0][1], /^❌ No pudimos pagar tu retiro de \$7\.000\.\nEl titular tiene que ser/);
});
test('rechazar sin motivo: se le recuerda una vez, y si insiste se rechaza', async () => {
  const h = armar(); h.api.v154pRechazarSolicitud(501);
  await h.modales[0].hacer(); assert.equal(h.guardado.length, 0); assert.equal(h.cerrados, 0, 'el cartel sigue abierto'); assert.match(h.toasts[0], /Tocá un motivo/);
  await h.modales[0].hacer(); assert.equal(h.guardado.length, 1); assert.match(h.guardado[0][2].motivo, /No pudimos procesar tu solicitud/);
  const con = armar({ escrito: 'alias mal escrito' }); con.api.v154pRechazarSolicitud(501); await con.modales[0].hacer(); assert.equal(con.guardado[0][2].motivo, 'alias mal escrito', 'con motivo, un solo toque');
});
test('en el cartel de rechazo, "las fichas no alcanzan" ya trae el número si se leyó hace poco', () => {
  const con = armar({ fichas: { confiable: true, saldo: 300, ts: Date.now() } }); con.api.v154pRechazarSolicitud(501); assert.match(con.modales[0].html, /data-t="Revisamos tu usuario jugador_demo y tiene 300 fichas\./); assert.match(con.modales[0].html, />Las fichas no alcanzan</);
  for (const f of [null, { confiable: false, saldo: 0, ts: Date.now() }, { confiable: true, saldo: 0, ts: Date.now() - 20 * 60000 }, { confiable: true, saldo: 90000, ts: Date.now() }]) { const h = armar({ fichas: f }); h.api.v154pRechazarSolicitud(501); assert.match(h.modales[0].html, /data-t="Las fichas de tu usuario no alcanzan para ese monto\."/); }
});
test('NODO clasifica "sin fichas" como lo que es, el texto nuevo y los viejos', () => {
  const { api } = armar();
  for (const motivo of ['Sin fichas para retirar (saldo ARS 0.00, confirmado x2)', 'Las fichas de tu usuario no alcanzan para ese monto.', 'Revisamos tu usuario jugador_demo y tiene 0 fichas.']) assert.equal(api.clasificarRechazo({ ESTADO: 'RECHAZADA', METADATA: { motivo } }).badge, 'Sin fichas', motivo);
  assert.equal(api.clasificarRechazo({ ESTADO: 'RECHAZADA', METADATA: { etapa: 'AUTO_RECHAZO_SIN_SALDO', motivo: 'Revisamos tu usuario x y tiene 0 fichas.' } }).esAuto, true);
  assert.equal(api.clasificarRechazo({ ESTADO: 'RECHAZADA', METADATA: { motivo: 'No nos llegó tu transferencia.' } }).codigo, 'SIN_TRANSFERENCIA');
});
test('el mínimo de la oficina lo dice el servidor; vacío es el de siempre, y sin respuesta no se sabe', async () => {
  const estado = async (json, ok = true) => createNexoVentana({ ipcMain: { handle() {} }, env: { SUPABASE_URL: 'https://x.test', SUPABASE_ANON_KEY: 'k' }, rootDir: RAIZ, userDataPath: RAIZ, fetch: async () => ({ ok, json: async () => json }) }).estado('P1', 'c');
  assert.equal((await estado({ ok: true, nexo: true, min_retiro: 2000 })).minRetiro, 2000); assert.equal((await estado({ ok: true, nexo: true, min_retiro: null })).minRetiro, 5000);
  assert.equal((await estado({ ok: true, nexo: true })).minRetiro, 0, 'un servidor que todavía no lo manda'); assert.equal((await estado({ message: 'x' }, false)).minRetiro, 0);
});

// ── La ficha del pedido en el chat ───────────────────────────────────────────
const PEDIDO = ['Pido hablar con mi cajero.', 'Tema: un retiro sin cobrar.', 'Resumen del asistente:', '· Qué pasó: retiro de $20.000 del 26/12 10:12, no salió: tenía 0 fichas y el mínimo es $5.000 · pedido 662151',
  '· Pide: en el juego entra con el usuario otrojugador7: ver si las fichas están ahí', '· Antes: sin cargas acreditadas en 7 días · último retiro pagado, $12.000 el 24/12 08:00', '· Ya le expliqué: el mínimo y cómo ver con qué usuario entró al juego'].join('\n');
function chat({ usuario = 'jugador_demo', respuesta, solicitudes = [], electron = true } = {}) {
  const src = leer('renderer/chat/chat-hilos.js'), h = { lecturas: [], abiertos: [], toasts: [], claves: [], perfiles: [], pintadas: 0 };
  const window = { NodoChatMessage: M, ctrlElectron: electron ? {} : null, V154P: { solicitudes }, _retiroSaldoCheck: {}, revisarFichasRetiro: async (o) => { h.lecturas.push(o); if (respuesta && respuesta.confiable) window._retiroSaldoCheck[o.usuario.toLowerCase()] = respuesta; return respuesta; },
    abrirExpedienteSolicitud: (...a) => h.abiertos.push(a), abrirPerfilJugador: (u) => h.perfiles.push(u), cambiarClaveJugador: (u) => h.claves.push(u) };
  const ctx = { window, NodoChatMessage: M, S: (v) => String(v ?? ''), U: (v) => String(v ?? '').trim().toUpperCase(), E: (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), hora: () => '11:42', toast: (t) => h.toasts.push(t), renderChatConversationStep5: () => { h.pintadas++; }, Date, Map, Set, Math, Number, String };
  vm.createContext(ctx);
  vm.runInContext(src.slice(src.indexOf('  const fichasPedidas=new Map();'), src.indexOf('  // Envía un mensaje del operador al thread del portal')), ctx);
  return Object.assign(h, { window, ficha: (texto, conBotones = true) => ctx.fichaResumenAsistente({ origen: 'USUARIO', mensaje: texto }, conBotones ? { usuario } : null), btn: (d) => ({ dataset: d }) });
}
test('la ficha del pedido dice qué pasó, qué pide, qué hubo antes y qué ya se le explicó', () => {
  const html = chat().ficha(PEDIDO), orden = ['Un retiro sin cobrar', 'Qué pasó', 'tenía 0 fichas', 'Qué pide', 'otrojugador7', 'Antes', 'Ya se le explicó', 'Leer las fichas de otrojugador7', 'Ver el pedido'].map((t) => html.indexOf(t));
  assert.ok(orden.every((n, i) => n >= 0 && (!i || n > orden[i - 1])), orden.join()); assert.ok(!/Eligió|Resumen del asistente|Pido hablar/.test(html));
  assert.ok(!/<button/.test(chat().ficha(PEDIDO, false)), 'los pedidos anteriores van sin botones');
  assert.ok(!/<b>alert/.test(chat().ficha(PEDIDO.replace('otrojugador7', '<b>alert</b>'))), 'lo que escribe el jugador va escapado');
});
test('leer las fichas del otro usuario muestra el resultado ahí mismo y no ensucia la bandeja', async () => {
  const h = chat({ respuesta: { confiable: true, saldo: 12000.4, ts: Date.now() } });
  await h.window.nodoResumenFichas(h.btn({ usuario: 'otrojugador7' }));
  assert.equal(h.lecturas[0].forzar, true); assert.match(h.ficha(PEDIDO), /<b>otrojugador7<\/b> tiene <b>12\.000 fichas<\/b> · leído a las 11:42/); assert.deepEqual({ ...h.window._retiroSaldoCheck }, {}, 'sin un retiro abierto no queda como "alcanza"');
  const con = chat({ respuesta: { confiable: true, saldo: 10, ts: Date.now() }, solicitudes: [{ USUARIO: 'OtroJugador7', TIPO: 'RETIRO', ESTADO: 'PENDIENTE', MONTO_DECLARADO: 9000 }] });
  await con.window.nodoResumenFichas(con.btn({ usuario: 'otrojugador7' })); assert.equal(con.lecturas[0].monto, 9000); assert.ok(con.window._retiroSaldoCheck.otrojugador7, 'con uno abierto sí le sirve a la bandeja');
  const mal = chat({ respuesta: { error: 'Se cayó la sesión de Agentes' } }); await mal.window.nodoResumenFichas(mal.btn({ usuario: 'otrojugador7' })); assert.match(mal.toasts[0], /sesión/); assert.ok(!/tiene <b>/.test(mal.ficha(PEDIDO)), 'una lectura que falló no muestra ningún número');
  assert.ok(!/Leer las fichas/.test(chat({ electron: false }).ficha(PEDIDO)));
});
test('clave: se cambia desde la ficha; "Ver el pedido" abre el pedido o, si ya no está cargado, al jugador', () => {
  const h = chat({ solicitudes: [{ ID: 662151 }] }), clave = 'Pido hablar con mi cajero.\nTema: el acceso a mi cuenta.\nResumen del asistente:\n· Pide: entrar a su cuenta\n· Clave: la cambió por acá el 23/12 18:30';
  assert.match(h.ficha(clave), /Su clave/); assert.match(h.ficha(clave), /Cambiarle la clave/); assert.ok(!/Leer las fichas/.test(h.ficha(clave)));
  assert.ok(!/Cambiarle/.test(chat({ usuario: 'nuevo-1100000002' }).ficha(clave)), 'el nombre provisorio de un chat no es un usuario');
  h.window.nodoResumenClave(h.btn({ usuario: 'jugador_demo' })); assert.deepEqual(h.claves, ['jugador_demo']);
  h.window.nodoResumenPedido(h.btn({ pedido: '662151', usuario: 'jugador_demo' })); assert.deepEqual(h.abiertos, [['662151', true]]);
  h.window.nodoResumenPedido(h.btn({ pedido: '1', usuario: 'jugador_demo' })); assert.deepEqual(h.perfiles, ['jugador_demo']);
});
test('en la lista de chats se ve de qué se trata, y los pedidos de Portales viejos se siguen leyendo', () => {
  assert.equal(M.preview({ origen: 'USUARIO', mensaje: PEDIDO }), '🙋 Un retiro sin cobrar · en el juego entra con el usuario otrojugador7: ver si las fichas están ahí');
  const viejo = 'Pido hablar con mi cajero.\nTema: una consulta.\nResumen del asistente:\n· Eligió: un retiro\n· Última carga: $2.000 · 23/11 10:27 · no aprobada · pedido 520466';
  assert.match(chat().ficha(viejo), /Eligió: un retiro/); assert.match(chat().ficha(viejo), /Última carga/); assert.equal(M.preview({ origen: 'USUARIO', mensaje: 'hola' }), 'hola');
});
