// El chat se comporta como un chat.
//
// Juan, 16/12: "el chat actual funciona, lo que no hace es comportarse como tal" — "cuando cae un mensaje detecta
// como 30 y a veces duplica los mismos". Medido en la base el mismo día:
//  - la conversación se identificaba por la solicitud cabecera, y en P4 la mitad de los jugadores con varias
//    consultas apuntaban a cabeceras distintas: con cada consulta nueva se perdía lo leído y avisaban todos los
//    mensajes viejos juntos;
//  - la misma hora llega escrita distinto según de dónde venga (Portal, base, copia local) y el mismo mensaje
//    salía dos veces;
//  - cerrar como "ya cargada" pedidos repetidos le mandó once veces el mismo aviso a un jugador en media hora.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.join(__dirname, '..');
const Metrics = require(path.join(RAIZ, 'renderer', 'chat', 'metrics.js'));
const Mensaje = require(path.join(RAIZ, 'renderer', 'chat', 'message-model.js'));

// ── una conversación es un jugador ──────────────────────────────────────────────────────────
test('la conversación es el jugador: no cambia cuando abre otra consulta', () => {
  const antes = { usuario: 'jugador_demo', masterId: 501, solicitudId: '501' };
  const despues = { usuario: 'jugador_demo', masterId: 733, solicitudId: '733' };
  assert.equal(Metrics.chatKey(antes), Metrics.chatKey(despues));
  assert.notEqual(Metrics.chatKey(antes), Metrics.chatKey({ usuario: 'otro_jugador' }));
});

test('lo leído con la clave vieja sigue valiendo, y no se mezcla con otro jugador', () => {
  const t = { usuario: 'demo', masterId: 733 };
  const marcas = {
    DEMO_501: '2026-12-15T10:00:00Z',            // vieja, otra cabecera del mismo jugador
    DEMO_X_900: '2026-12-15T23:00:00Z'           // vieja, de otro jugador que se llama demo_x
  };
  assert.equal(Metrics.readMark(t, marcas), Date.parse('2026-12-15T10:00:00Z'));
  assert.equal(Metrics.esClaveVieja('DEMO_X_900', t), false);
  assert.equal(Metrics.esClaveVieja('DEMO_501', t), true);
  marcas[Metrics.chatKey(t)] = '2026-12-15T12:00:00Z';
  assert.equal(Metrics.readMark(t, marcas), Date.parse('2026-12-15T12:00:00Z'), 'gana la más nueva');
});

test('con una consulta nueva, lo ya leído no vuelve a contar como sin leer', () => {
  const hilo = [
    { origen: 'USUARIO', mensaje: 'hola', fecha: '2026-12-15T10:00:00Z' },
    { origen: 'USUARIO', mensaje: 'sigo esperando', fecha: '2026-12-15T10:05:00Z' }
  ];
  const leido = { usuario: 'demo', masterId: 501, accepted: true, thread: hilo };
  const marcas = { [Metrics.chatKey(leido)]: '2026-12-15T10:05:00Z' };
  const conConsultaNueva = { usuario: 'demo', masterId: 733, accepted: true,
    thread: hilo.concat({ origen: 'USUARIO', mensaje: 'otra cosa', fecha: '2026-12-15T11:00:00Z' }) };
  assert.equal(Metrics.unreadForTicket(conConsultaNueva, marcas), 1, 'sólo el mensaje nuevo, no los 3');
});

// ── el mismo mensaje es uno solo ────────────────────────────────────────────────────────────
test('el mismo mensaje con la hora escrita distinto es uno solo', () => {
  const portal = { origen: 'USUARIO', mensaje: 'hola', fecha: '2026-12-15T15:41:02.123Z' };
  const base = { tipo_emisor: 'USUARIO', mensaje: 'hola', created_at: '2026-12-15 15:41:02.123+00' };
  const offset = { origen: 'USUARIO', mensaje: 'hola', fecha: '2026-12-15T12:41:02-03:00' };
  assert.equal(Mensaje.key(portal), Mensaje.key(base));
  assert.equal(Mensaje.key(portal), Mensaje.key(offset));
  assert.notEqual(Mensaje.key(portal), Mensaje.key({ ...portal, fecha: '2026-12-15T15:45:00Z' }), 'otro momento es otro mensaje');
});

// ── avisos ──────────────────────────────────────────────────────────────────────────────────
const AVISOS = fs.readFileSync(path.join(RAIZ, 'renderer', 'chat', 'chat-no-leidos.js'), 'utf8');
function trozo(src, desde, hasta) {
  const i = src.indexOf(desde), j = src.indexOf(hasta, i);
  assert.ok(i !== -1 && j !== -1, 'no está: ' + desde);
  let n = 0;
  for (let k = src.indexOf('{', j); k < src.length; k++) {
    if (src[k] === '{') n++;
    else if (src[k] === '}' && !--n) return src.slice(i, k + 1);
  }
  throw new Error('sin cierre');
}
function armarAvisos(tickets) {
  const avisos = [], guardado = {};
  const ctx = {
    console, Date, String, Number, Math, JSON, Object, Array, isNaN, NodoChatMetrics: Metrics,
    localStorage: { getItem: (k) => (k in guardado ? guardado[k] : null), setItem: (k, v) => { guardado[k] = String(v); } },
    document: { body: { classList: { contains: () => false } } },
    toast: (txt) => avisos.push(txt), window: { ticketsAgrupados: () => tickets }
  };
  vm.createContext(ctx);
  vm.runInContext(trozo(AVISOS, 'function S(v)', 'function notifyNewMessages('), ctx);
  return { correr: () => ctx.notifyNewMessages(), avisos };
}
const hace = (min) => new Date(Date.now() - min * 60000).toISOString();

test('una consulta nueva del jugador avisa por lo nuevo, no por todo lo viejo', () => {
  const viejos = [];
  for (let i = 0; i < 30; i++) viejos.push({ origen: 'USUARIO', mensaje: 'mensaje ' + i, fecha: hace(60 - i) });
  const t = { usuario: 'demo', masterId: 501, accepted: true, thread: viejos.slice() };
  const a = armarAvisos([t]);
  a.correr();
  const yaAvisados = a.avisos.length;
  // Abre otra consulta desde el Portal: cambia la cabecera y llega un mensaje.
  t.masterId = 733; t.solicitudId = '733';
  t.thread.push({ origen: 'USUARIO', mensaje: 'otra consulta', fecha: hace(0) });
  a.correr();
  assert.equal(a.avisos.length - yaAvisados, 1, 'un aviso, no 31');
});

test('la copia del mismo mensaje que llega por otro lado no vuelve a avisar', () => {
  const t = { usuario: 'demo', accepted: true, thread: [{ origen: 'USUARIO', mensaje: 'alguien?', fecha: '2026-12-16T13:00:00.200Z' }] };
  const a = armarAvisos([t]);
  a.correr();
  assert.equal(a.avisos.length, 1);
  // La misma, desde la tabla del chat: otra forma de escribir la hora y medio segundo de diferencia.
  t.thread = [{ origen: 'USUARIO', mensaje: 'alguien?', fecha: '2026-12-16 13:00:00.700+00' }];
  a.correr();
  assert.equal(a.avisos.length, 1);
});

// ── el mismo aviso no se repite ─────────────────────────────────────────────────────────────
const AUTO = fs.readFileSync(path.join(RAIZ, 'renderer', 'core', 'automatizaciones.js'), 'utf8');
function armarAviso(respuestas) {
  const enviados = [];
  const ctx = {
    Date, Map, String, console: { warn: () => {} },
    window: { nodoIniciarChat: async (u, t) => { enviados.push([u, t]); return respuestas.length ? respuestas.shift() : { ok: true }; } },
    notificarUsuarioEnChat: async () => ({ ok: false })
  };
  vm.createContext(ctx);
  const i = AUTO.indexOf('// El mismo aviso al mismo jugador'), j = AUTO.indexOf('window.avisarJugadorEnChat = avisarJugadorEnChat;');
  assert.ok(i !== -1 && j > i);
  vm.runInContext(AUTO.slice(i, j), ctx);
  return { avisar: (u, t) => ctx.avisarJugadorEnChat(u, t), enviados };
}

test('el mismo aviso al mismo jugador sale una vez', async () => {
  const a = armarAviso([]);
  const texto = '✅ Tu carga de $4.830 ya está acreditada.';
  for (let i = 0; i < 11; i++) await a.avisar('Demo', texto);
  assert.equal(a.enviados.length, 1);
  await a.avisar('otro', texto);
  await a.avisar('Demo', '✅ Tu carga de $5.000 ya está acreditada.');
  assert.equal(a.enviados.length, 3, 'otro jugador u otro texto sí salen');
});

test('si el aviso no salió, el reintento lo vuelve a mandar', async () => {
  const a = armarAviso([{ ok: false, error: 'sin conexión' }]);
  const r1 = await a.avisar('demo', 'hola');
  assert.notEqual(r1 && r1.ok, true);
  const r2 = await a.avisar('demo', 'hola');
  assert.equal(r2.ok, true);
  assert.equal(r2.repetido, undefined, 'salió de verdad, no se lo dio por mandado');
});

// ── una fila por jugador ────────────────────────────────────────────────────────────────────
// 17/12: con el cambio del servidor igual quedaba el mismo jugador dos veces: la conversación vieja
// tenía un "???" sin contestar y el servidor, a propósito, no la cierra. En NODO van juntas en una fila.
function chat(extra) {
  return Object.assign({ usuario: 'demo', _beta: true, _betaPc: 'P4', cerrado: false, accepted: true, items: [], thread: [] }, extra);
}

test('dos conversaciones abiertas del mismo jugador son una fila, y se le escribe a la más nueva', () => {
  const vieja = chat({ id: 'BETA_10', _chatId: 'CHAT_A', _sesionId: 10, fecha: '2026-12-17T09:47:49Z', mensaje: '???', _unreadServidor: 1 });
  const nueva = chat({ id: 'BETA_11', _chatId: 'CHAT_B', _sesionId: 11, fecha: '2026-12-17T09:49:41Z', mensaje: '❌ Tu solicitud fue rechazada.', _unreadServidor: 0 });
  const filas = Mensaje.unaPorJugador([vieja, nueva]);
  assert.equal(filas.length, 1);
  assert.equal(filas[0]._chatId, 'CHAT_B');
  assert.deepEqual([...filas[0]._chatIds], ['CHAT_B', 'CHAT_A']);
  assert.equal(filas[0]._unreadServidor, 1, 'el "???" sigue contando como sin leer');
  assert.equal(filas[0].mensaje, '❌ Tu solicitud fue rechazada.', 'el adelanto es lo último que pasó');
  // En cualquier orden da lo mismo.
  assert.equal(Mensaje.unaPorJugador([nueva, vieja])[0]._chatId, 'CHAT_B');
});

test('no se juntan jugadores distintos, oficinas distintas, cerradas ni consultas del camino viejo', () => {
  const a = chat({ _chatId: 'A', _sesionId: 1 });
  const filas = Mensaje.unaPorJugador([
    a, chat({ _chatId: 'B', _sesionId: 2, usuario: 'otro' }), chat({ _chatId: 'C', _sesionId: 3, _betaPc: 'P2' }),
    chat({ _chatId: 'D', _sesionId: 4, cerrado: true }), { usuario: 'demo', items: [{ ID: 9 }] }
  ]);
  assert.equal(filas.length, 5);
});

test('las conversaciones del canal nuevo también se cierran solas cuando ya se contestaron', () => {
  const src = fs.readFileSync(path.join(RAIZ, 'renderer', 'chat', 'chat-hilos.js'), 'utf8');
  const f = src.slice(src.indexOf('async function autoCloseTicketsViejos('), src.indexOf('window.autoCloseViejos ='));
  assert.match(f, /window\._chatCanalNuevo\?\.tickets\?\.\(false\)/);
  assert.match(f, /if\(!ult \|\| U\(ult\.origen\|\|""\) === "USUARIO"\) continue;/, 'sin contestar no se toca');
  assert.match(f, /panel_v14_cerrar_chat_json',\{ p_session_id:null, p_chat_id:String\(t\._chatId\), p_motivo:'' \}/);
});

test('el hilo junta los mensajes de todas las conversaciones del jugador y el visto va sólo a la principal', () => {
  const src = fs.readFileSync(path.join(RAIZ, 'renderer', 'chat', 'chat-hilos.js'), 'utf8');
  assert.match(src, /fresh\.thread=idsBeta\.flatMap\(id=>\{/);
  assert.match(src, /observeRendered\(fresh,bodies,msgs\.filter\(m=>!m\._chat\|\|m\._chat===S\(fresh\._chatId\)\)\)/);
});
