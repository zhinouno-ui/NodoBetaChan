// Cada mensaje sale con lo suyo: el texto y la foto son de la conversación donde se escribieron.
//
// Juan, 26/12: "acabo de mandar un comprobante que se quedó pegado de otro chat". El comprobante de un retiro se pegó
// una vez, se subió dos, y la segunda copia salió media hora después con un mensaje para otro jugador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Cuadro = require('../renderer/chat/cuadro-respuesta.js');
const ponerCuadro = require('./helpers/cuadro-chat.cjs');

const RAIZ = path.join(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const reposo = () => new Promise((r) => setImmediate(r));
function promesa() { let bien, mal; const p = new Promise((b, m) => { bien = b; mal = m; }); return { p, bien, mal }; }

function nodo() {
  const clases = new Set();
  return {
    value: '', innerHTML: '', textContent: '', style: {}, dataset: {}, scrollHeight: 100, scrollTop: 100, clientHeight: 100,
    classList: { add: (c) => clases.add(c), remove: (c) => clases.delete(c), contains: (c) => clases.has(c) },
    removeAttribute(n) { if (n === 'src') this.src = ''; }, appendChild() {}, insertBefore() {}, addEventListener() {}, focus() {}
  };
}
function documento() {
  const nodos = new Map(['chatInput', 'chatBody', 'chatTitulo', 'chatSubtitulo', 'chatFile', 'chatPreview', 'chatPreviewImg', 'chatPreviewTitulo', 'chatPreviewTexto'].map((id) => [id, nodo()]));
  return { nodos, getElementById: (id) => nodos.get(id) || null, createElement: nodo, head: nodo(), body: nodo(), querySelector: () => null, addEventListener() {} };
}
const foto = (dato) => ({ type: 'image/png', dato });
const DE = (quien, id) => ({ clave: 'DEMO|JUGADOR_' + quien.toUpperCase(), ids: [id], quien });
const ANA = DE('ana', 'CHAT_A'), BETO = DE('beto', 'CHAT_B');

// ── el cuadro solo ──────────────────────────────────────────────────────────────────────────
function cuadro(piezas = {}) {
  const doc = documento(), avisos = [], subidas = [];
  const c = Cuadro.crear({
    doc, achicar: async (f) => f.dato, avisar: (t) => avisos.push(t),
    subir: (b64) => { const s = promesa(); subidas.push({ b64, ...s }); return s.p; }, ...piezas
  });
  return { c, avisos, subidas, caja: doc.nodos.get('chatInput'), ver: (id) => doc.nodos.get(id) };
}

test('la foto que quedó sin mandar se suelta al pasar a otra conversación, y se avisa', async () => {
  const h = cuadro();
  h.c.abrir(ANA); h.c.adjuntar(foto('data:ana'));
  await reposo();
  assert.equal(h.ver('chatPreview').classList.contains('show'), true);
  assert.equal(h.ver('chatPreviewTitulo').textContent, 'Foto para ana');
  h.c.abrir(BETO);
  assert.equal(h.ver('chatPreview').classList.contains('show'), false);
  assert.deepEqual(h.avisos, ['La foto que pegaste para ana no se mandó.']);
  assert.equal(h.c.tomar().foto, null);
});

test('una subida que termina tarde no vuelve: ni después de mandar ni después de sacarla', async () => {
  const h = cuadro();
  h.c.abrir(ANA);
  h.c.adjuntar(foto('data:una')); await reposo();
  h.c.adjuntar(foto('data:dos')); await reposo();          // la segunda reemplaza a la primera
  const { foto: mandada } = h.c.tomar();
  h.subidas[1].bien('https://x/dos.jpg');
  assert.equal(await h.c.direccion(mandada), 'https://x/dos.jpg');
  h.subidas[0].bien('https://x/una.jpg'); await reposo();
  assert.equal(h.c.hayFoto(), false);
  h.c.adjuntar(foto('data:tres')); await reposo(); h.c.soltar();
  h.subidas[2].bien('https://x/tres.jpg'); await reposo();
  assert.equal(h.c.hayFoto(), false);
  assert.equal(h.c.tomar().foto, null);
});

test('la foto se puede mandar mientras todavía se prepara, y si no sube va adentro del mensaje', async () => {
  const lista = promesa(), h = cuadro({ achicar: () => lista.p, subir: async () => null });
  h.c.abrir(ANA); h.c.adjuntar(foto());
  assert.equal(h.ver('chatPreviewTexto').textContent, 'Preparándola…');
  const { foto: f } = h.c.tomar();                          // Enter pegado al Ctrl+V
  assert.ok(f, 'sale con la foto, no se manda el texto solo');
  lista.bien('data:chica');
  assert.equal(await h.c.direccion(f), 'data:chica');
});

test('una imagen que no se puede leer se suelta y se dice; lo que no es imagen no entra', async () => {
  const h = cuadro({ achicar: async () => { throw new Error('IMAGEN_ILEGIBLE'); } });
  h.c.abrir(ANA); h.c.adjuntar(foto()); await reposo(); await reposo();
  assert.equal(h.c.hayFoto(), false);
  assert.match(h.avisos[0], /No se pudo leer esa imagen/);
  h.c.adjuntar({ type: 'application/pdf' });
  assert.match(h.avisos[1], /no es una imagen/);
});

test('sin conversación abierta no se guarda ninguna foto para el que venga después', () => {
  const h = cuadro();
  assert.equal(h.c.adjuntar(foto('data:x')), null);
  h.c.abrir(BETO);
  assert.equal(h.c.hayFoto(), false);
});

test('el texto a medio escribir queda con su conversación', () => {
  const h = cuadro();
  h.c.abrir(ANA); h.caja.value = 'te paso el comprobante';
  h.c.abrir(BETO);
  assert.equal(h.caja.value, '');
  h.caja.value = 'hola beto';
  h.c.abrir(ANA);
  assert.equal(h.caja.value, 'te paso el comprobante');
  assert.equal(h.c.tomar().texto, 'te paso el comprobante');
  h.c.abrir(BETO); h.c.abrir(ANA);
  assert.equal(h.caja.value, '', 'lo mandado no vuelve como borrador');
});

test('vincular a un jugador le cambia el nombre, no la conversación', async () => {
  const h = cuadro();
  h.c.abrir(DE('ayuda-123', 'CHAT_A')); h.caja.value = 'ya te vinculo'; h.c.adjuntar(foto('data:x')); await reposo();
  h.c.abrir(ANA);
  assert.equal(h.caja.value, 'ya te vinculo');
  assert.equal(h.ver('chatPreviewTitulo').textContent, 'Foto para ana');
  assert.equal(h.avisos.length, 0);
});

test('lo que no salió vuelve a su conversación aunque haya otra abierta', () => {
  const h = cuadro();
  h.c.abrir(ANA); h.caja.value = 'para ana'; const { texto } = h.c.tomar();
  h.c.abrir(BETO); h.caja.value = 'para beto';
  h.c.devolver(ANA, texto);
  assert.equal(h.caja.value, 'para beto');
  h.c.abrir(ANA);
  assert.equal(h.caja.value, 'para ana');
});

// ── el envío de verdad ──────────────────────────────────────────────────────────────────────
function chat() {
  const doc = documento(), enviados = [], subidas = [], avisos = [], guardado = new Map();
  const sb = {
    document: doc, console, pcOperativa: 'DEMO', crypto: { randomUUID: () => 'r' + (enviados.length + Math.random()) }, setTimeout() {}, setInterval() {}, clearTimeout() {},
    localStorage: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: (k) => guardado.delete(k) },
    alert() {}, toast: (t) => avisos.push(t), fetch: async () => ({}), V154P: { solicitudes: [] }, solicitudes: [],
    escapeHtml: (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c])),
    NodoBetaChat: { observeRendered() {}, enviar: async (id, m) => { enviados.push({ a: id, texto: m.mensaje, foto: m.imagen_url || '' }); return { id: String(enviados.length), tipo_emisor: 'OPERADOR', mensaje: m.mensaje, imagen_url: m.imagen_url, created_at: m.fecha }; } }
  };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  const ticket = (usuario, id) => ({ id: 'BETA_' + id, _beta: true, _canalNuevo: true, _betaPc: 'DEMO', _chatId: id, usuario, accepted: true, thread: [], items: [] });
  const tickets = [ticket('ana', 'CHAT_A'), ticket('beto', 'CHAT_B')];
  const ahora = new Date().toISOString();
  sb._chatCanalNuevo = { tickets: () => [], paginaMensajes: () => ({ rows: [] }), crudas: () => tickets.map((t) => ({ sesion_id: t._chatId, chat_id: t._chatId, usuario: t.usuario, estado: 'ABIERTO', updated_at: ahora })) };
  ponerCuadro(sb, { avisar: (t) => avisos.push(t), subir: (b64) => { const s = promesa(); subidas.push({ b64, ...s }); return s.p; } });
  for (const f of ['renderer/chat/message-model.js', 'renderer/chat/chat-hilos.js']) new vm.Script(leer(f), { filename: f }).runInContext(sb);
  return {
    sb, enviados, subidas, avisos, caja: doc.nodos.get('chatInput'), hilo: doc.nodos.get('chatBody'),
    abrir: (i) => { sb.__nodoChatCurrentTicket = tickets[i]; sb.renderChatMensajes(); },
    escribir: (t) => { doc.nodos.get('chatInput').value = t; }, pegar: (dato) => sb.NodoCuadro.adjuntar(foto(dato))
  };
}

test('el caso del 26/12: el comprobante de un jugador no sale con el mensaje para otro', async () => {
  const h = chat();
  h.abrir(0); h.escribir('te transferí 👇');
  h.pegar('data:ana'); h.pegar('data:ana');                 // un solo Ctrl+V llegaba dos veces
  await reposo();
  const envio = h.sb.enviarChat();
  h.subidas.at(-1).bien('https://x/comprobante.jpg');
  await envio;
  for (const s of h.subidas) s.bien('https://x/copia-tardia.jpg');
  await reposo();
  h.abrir(1); h.escribir('buenas, con qué motivo?');
  await h.sb.enviarChat();
  assert.deepEqual(h.enviados, [
    { a: 'CHAT_A', texto: 'te transferí 👇', foto: 'https://x/comprobante.jpg' },
    { a: 'CHAT_B', texto: 'buenas, con qué motivo?', foto: '' }
  ]);
});

test('mandar y pasar a otro chat mientras la foto sube: la foto va a quien era y el cuadro queda libre', async () => {
  const h = chat();
  h.abrir(0); h.escribir('acá va'); h.pegar('data:ana'); await reposo();
  const envio = h.sb.enviarChat();
  assert.equal(h.caja.value, '', 'el cuadro se vacía con el Enter');
  assert.match(h.hilo.innerHTML, /acá va/); assert.match(h.hilo.innerHTML, /mandando la foto/);
  h.abrir(1);
  assert.doesNotMatch(h.hilo.innerHTML, /acá va/);
  h.escribir('hola beto'); await h.sb.enviarChat();
  assert.deepEqual(h.enviados, [{ a: 'CHAT_B', texto: 'hola beto', foto: '' }], 'a otro jugador no se lo hace esperar');
  h.subidas[0].bien('https://x/ana.jpg'); await envio;
  assert.deepEqual(h.enviados[1], { a: 'CHAT_A', texto: 'acá va', foto: 'https://x/ana.jpg' });
});

test('dos Enter seguidos mandan un mensaje; lo que se escribe después de una foto sale después', async () => {
  const h = chat();
  h.abrir(0); h.escribir('uno'); h.pegar('data:ana'); await reposo();
  const primero = h.sb.enviarChat(), repetido = h.sb.enviarChat();
  h.escribir('dos'); const segundo = h.sb.enviarChat();
  await reposo(); assert.equal(h.enviados.length, 0);
  h.subidas[0].bien('https://x/ana.jpg');
  await Promise.all([primero, repetido, segundo]);
  assert.deepEqual(h.enviados.map((e) => [e.texto, e.foto]), [['uno', 'https://x/ana.jpg'], ['dos', '']]);
  assert.doesNotMatch(h.hilo.innerHTML, /mandando la foto/);
});

test('si la foto no se puede leer, el mensaje no sale a medias y el texto vuelve', async () => {
  const h = chat();
  h.abrir(0); h.escribir('mirá'); 
  h.sb.NodoCuadro.adjuntar({ type: 'image/png', dato: '' });   // ilegible
  const r = await h.sb.enviarChat();
  assert.equal(r.ok, false);
  assert.equal(h.enviados.length, 0);
  assert.equal(h.caja.value, 'mirá');
  assert.match(h.avisos.at(-1), /El mensaje no salió/);
});

// ── pegar ───────────────────────────────────────────────────────────────────────────────────
function pegado({ tapado = false } = {}) {
  const src = leer('renderer/core/chat.js');
  const desde = src.indexOf('function leerImagenChat('), corte = src.slice(desde);
  const oyentes = {}, teclas = {}, pegadas = [];
  const cuadroEl = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 80 }), contains: (n) => n === 'cuadro' };
  const sb = {
    File: class { constructor(p, n, o) { this.type = o.type; } }, navigator: { clipboard: { read: async () => [{ types: ['image/png'], getType: async () => 'bytes' }] } },
    NodoCuadroRespuesta: Cuadro, enviarChat() {},
    document: {
      querySelector: () => cuadroEl, elementFromPoint: () => (tapado ? { closest: () => null } : 'cuadro'),
      addEventListener: (n, f) => { oyentes[n] = f; }, getElementById: () => ({ addEventListener: (n, f) => { teclas[n] = f; } })
    }
  };
  sb.window = sb; sb.NodoCuadro = { adjuntar: (f) => pegadas.push(f), abierta: () => ANA, soltar() {} };
  vm.createContext(sb); vm.runInContext(corte, sb);
  return { sb, oyentes, teclas, pegadas };
}
const evento = (items, texto = '') => ({ preventDefault() { this.frenado = true; }, clipboardData: { items, getData: () => texto } });

test('un Ctrl+V es una sola foto: la tecla no lee el portapapeles por su cuenta', async () => {
  const h = pegado();
  const e = evento([{ type: 'image/png', getAsFile: () => foto('a') }]);
  await h.teclas.keydown({ key: 'v', ctrlKey: true, preventDefault() {} });
  await h.oyentes.paste(e);
  assert.equal(h.pegadas.length, 1); assert.equal(e.frenado, true);
});

test('con un cartel encima la imagen es del cartel, y un texto se pega como texto', async () => {
  const tapado = pegado({ tapado: true });
  await tapado.oyentes.paste(evento([{ type: 'image/png', getAsFile: () => foto('garrafa') }]));
  assert.equal(tapado.pegadas.length, 0, 'el comprobante de un gasto no queda en el chat de atrás');
  const libre = pegado();
  await libre.oyentes.paste(evento([{ type: 'text/plain' }], 'hola'));
  assert.equal(libre.pegadas.length, 0);
  await libre.oyentes.paste(evento([]));                      // Windows no entregó la imagen: se lee aparte
  assert.equal(libre.pegadas.length, 1);
});

test('nadie más guarda la foto del chat en variables de la página', () => {
  const hilos = leer('renderer/chat/chat-hilos.js'), core = leer('renderer/core/chat.js');
  for (const s of [hilos, core]) assert.doesNotMatch(s, /window\.chatImagenUrl|_chatImgUploadPromise|window\.chatImagenBase64/);
  assert.match(leer('renderer/manifest.json'), /"chat\/cuadro-respuesta\.js"/);
});
