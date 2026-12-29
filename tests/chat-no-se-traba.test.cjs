'use strict';
// P4, 26/12: "encima se traba un huevo la aplicación cuando abrís el chat… el pip de las solicitudes puede sonar varios
// segundos". Causa: desde el 16/12, por cada chat de la lista se recorrían TODAS las marcas de leído de la PC (una por
// consulta, miles en una que trabaja hace meses), releídas del disco cada vez; y los chats cerrados se reescribían
// enteros cada 4 segundos. En una PC recién instalada no se nota: por eso acá se prueba con la memoria de una usada.
// No se mide tiempo (cambia de máquina en máquina): se cuenta cuántas veces se recorre, se lee y se escribe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.join(__dirname, '..');
const METRICAS = path.join(RAIZ, 'renderer', 'chat', 'metrics.js');
const leer = f => fs.readFileSync(path.join(RAIZ, f), 'utf8').replace(/\r\n/g, '\n');
const metricas = () => { delete require.cache[require.resolve(METRICAS)]; return require(METRICAS); };
const iso = min => new Date(Date.UTC(2026, 11, 26, 12) - min * 60000).toISOString();

function almacen(inicial = {}){
  const datos = new Map(Object.entries(inicial)), cuenta = { lee: 0, escribe: 0 };
  return { cuenta, datos, getItem: k => { cuenta.lee++; return datos.has(k) ? datos.get(k) : null; }, setItem: (k, v) => { cuenta.escribe++; datos.set(k, String(v)); } };
}
// 8.000 marcas de la clave vieja (una por consulta) y 400 chats en la lista.
function pcUsada(){
  const marcas = {}, chats = [];
  for(let i = 0; i < 8000; i++) marcas['JUG' + (i % 900) + '_' + (100000 + i)] = iso(9000 - i);
  for(let i = 0; i < 400; i++) chats.push({ usuario: 'jug' + i, accepted: true, solicitudId: 500000 + i, thread: [{ origen: 'USUARIO', mensaje: 'hola', fecha: iso(20000) }, { origen: 'USUARIO', mensaje: 'están?', fecha: iso(-5) }] });
  return { marcas, chats };
}

test('las marcas viejas de la PC se recorren una vez por lectura, no una vez por chat', () => {
  const M = metricas(), { marcas, chats } = pcUsada();
  let recorridas = 0;
  const vigiladas = new Proxy(marcas, { ownKeys(t){ recorridas++; return Reflect.ownKeys(t); } });
  const s = M.snapshot(chats, vigiladas);
  assert.equal(s.total, 400, 'lo leído con la clave vieja sigue valiendo: queda sólo el mensaje nuevo de cada uno');
  assert.ok(recorridas <= 2, 'se recorrieron ' + recorridas + ' veces para 400 chats');
  M.snapshot(chats, vigiladas); chats.forEach(c => M.readMark(c, vigiladas));
  assert.ok(recorridas <= 2, 'las vueltas siguientes no las recorren de nuevo: ' + recorridas);
});

test('lo guardado en la PC se interpreta sólo si cambió', () => {
  const M = metricas(), a = almacen({ marcas: JSON.stringify(pcUsada().marcas) });
  const real = JSON.parse; let veces = 0;
  JSON.parse = function(){ veces++; return real.apply(this, arguments); };
  try{
    for(let i = 0; i < 400; i++) M.leerGuardado('marcas', a);
    assert.equal(veces, 1);
    a.datos.set('marcas', '{"JUGADOR_ANA":"2026-12-26T12:00:00Z"}');         // otra ventana la cambió
    assert.deepEqual(Object.keys(M.leerGuardado('marcas', a)), ['JUGADOR_ANA']);
    assert.equal(veces, 2);
  } finally { JSON.parse = real; }
});

test('lo que se guarda se lee igual, también si el almacenamiento falla o viene roto', () => {
  const M = metricas(), a = almacen({ roto: '{mal', lista: 'null' });
  assert.deepEqual(M.leerGuardado('roto', a), {});
  assert.deepEqual(M.leerGuardado('lista', a), {});
  assert.deepEqual(M.leerGuardado('x', { getItem(){ throw new Error('bloqueado'); } }), {});
  const m = M.leerGuardado('m', a); m.ANA_1 = iso(5); M.guardar('m', m, a);
  assert.equal(M.leerGuardado('m', a), m);
  assert.equal(M.readMark({ usuario: 'ana' }, m), Date.parse(iso(5)));
  m.ANA_2 = iso(1); M.guardar('m', m, a);
  assert.equal(M.readMark({ usuario: 'ana' }, m), Date.parse(iso(1)), 'al guardar se vuelven a mirar las viejas');
});

// El módulo entero de no leídos, como corre en NODO, con una pantalla de mentira.
function noLeidos(chats, a){
  const relojes = [], avisos = [];
  const nada = () => {}, lista = { contains: () => false, add: nada, remove: nada, toggle: nada };
  const el = () => ({ classList: lista, style: {}, dataset: {}, querySelector: () => null, querySelectorAll: () => [], appendChild: nada, insertBefore: nada, setAttribute: nada, addEventListener: nada, remove: nada, textContent: '', innerHTML: '' });
  const document = { body: el(), head: el(), documentElement: el(), readyState: 'complete', getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, addEventListener: nada };
  const window = { ticketsAgrupados: () => chats, addEventListener: nada, document, localStorage: a, NodoSalud: null };
  const ctx = vm.createContext({ window, document, localStorage: a, NodoChatMetrics: metricas(), console: { log: nada, warn: nada, error: nada }, setInterval: (f, ms) => { relojes.push({ f, ms }); return relojes.length; }, clearInterval: nada, setTimeout: () => 0, clearTimeout: nada, requestAnimationFrame: () => 0, MutationObserver: function(){ return { observe: nada, disconnect: nada }; }, toast: m => avisos.push(m), CSS: { escape: String } });
  ctx.globalThis = window; Object.assign(window, { window, NodoChatMetrics: ctx.NodoChatMetrics });
  vm.runInContext(leer('renderer/chat/chat-no-leidos.js'), ctx);
  return { window, avisos, vuelta: () => relojes.forEach(r => r.f()), relojes };
}

test('sin mensajes nuevos, el reloj del chat no reescribe nada y casi no lee', () => {
  const { marcas, chats } = pcUsada();
  const a = almacen({ nodo_chat_read_marks_v1: JSON.stringify(marcas) });
  const c = noLeidos(chats, a);
  assert.ok(c.relojes.length > 0, 'el módulo pone su reloj');
  c.vuelta(); c.vuelta();                                    // la primera anota lo avisado
  assert.equal(Object.keys(JSON.parse(a.datos.get('nodo_chat_notified_keys_v1'))).length, 800, 'corrió de verdad: anotó los dos mensajes de cada chat');
  Object.assign(a.cuenta, { lee: 0, escribe: 0 });
  for(let i = 0; i < 10; i++) c.vuelta();
  assert.equal(a.cuenta.escribe, 0, 'no hubo nada nuevo que guardar');
  // Lee la marca de cada chat de memoria: el disco se mira por chat, pero sin volver a interpretarlo.
  assert.ok(a.cuenta.lee <= 10 * (chats.length + 10), 'lecturas: ' + a.cuenta.lee);
});

test('marcar como leído un chat que ya lo estaba no vuelve a escribir todas las marcas', () => {
  const { marcas, chats } = pcUsada();
  const a = almacen({ nodo_chat_read_marks_v1: JSON.stringify(marcas) });
  const src = leer('renderer/chat/chat-no-leidos.js');
  const i = src.indexOf('function anotarLeido('), cuerpo = src.slice(i, src.indexOf('\n  }\n', i) + 4);
  const M = metricas();
  const anotar = new Function('chatKey', 'lastUserMsgTime', 'nowIso', 'NodoChatMetrics', cuerpo + '\nreturn anotarLeido;')(M.chatKey, t => t.thread[t.thread.length - 1].fecha, () => iso(0), M);
  const m = M.leerGuardado('nodo_chat_read_marks_v1', a);
  assert.equal(anotar(m, chats[0]), true, 'la primera vez sí');
  assert.ok(!Object.keys(m).some(k => M.esClaveVieja(k, chats[0])), 'y saca las viejas de ese jugador');
  assert.equal(anotar(m, chats[0]), false, 'ya estaba: no hay nada que guardar');
  assert.equal(m[M.chatKey(chats[0])], chats[0].thread[1].fecha);
});

test('los chats cerrados se guardan cuando cambian, no en cada redibujo de la lista', () => {
  const src = leer('renderer/chat/chat-hilos.js');
  const cuerpo = src.slice(src.indexOf("  const CHATS_CERRADOS_KEY="), src.indexOf('  function ticketsAgrupadosFinal('));
  const a = almacen(), M = metricas();
  const f = new Function('NodoChatMetrics', 'localStorage', 'window', 'pcOperativa', 'toDate', 'U', 'idSol', cuerpo + '\nreturn { guardar: _chatsCerradosGuardar, todos: _chatsCerradosAll };')(
    M, a, {}, 'P4', v => new Date(v || 0), s => String(s || '').trim().toUpperCase(), s => s.ID);
  const cerrado = (i, x = {}) => Object.assign({ id: i, usuario: 'jug' + i, cerrado: true, fecha: new Date(Date.now() - i * 60000).toISOString(), mensaje: 'chau', thread: [{ origen: 'USUARIO', mensaje: 'chau', fecha: iso(1) }], items: [{ ID: i }] }, x);
  const lista = Array.from({ length: 340 }, (_, i) => cerrado(i));
  f.guardar(lista);
  assert.equal(a.cuenta.escribe, 1);
  for(let i = 0; i < 20; i++) f.guardar(lista);
  assert.equal(a.cuenta.escribe, 1, 'veinte redibujos sin cambios: ni una escritura');
  assert.equal(Object.keys(f.todos()).length, 300, 'con tope');
  lista[0] = cerrado(0, { mensaje: 'volví', thread: [{ origen: 'USUARIO', mensaje: 'volví', fecha: iso(0) }] });
  f.guardar(lista);
  assert.equal(a.cuenta.escribe, 2, 'si uno cambió, sí');
  assert.equal(f.todos().JUG0.mensaje, 'volví');
});

test('el corte de los avisos lo lleva el reloj del audio: una pantalla trabada no los alarga', () => {
  const src = leer('renderer/core/avisos-y-watchdog.js');
  const i = src.indexOf('const _NODO_TONOS = {'), fin = src.indexOf('\n};', i) + 3;
  assert.ok(i > 0 && fin > i);
  const tonos = vm.runInNewContext('(function(){' + src.slice(i, fin) + '\nreturn _NODO_TONOS; })()', { setTimeout: () => { throw new Error('el corte no puede depender de un reloj de la pantalla'); } });
  const param = () => ({ value: 0, setValueAtTime(){}, linearRampToValueAtTime(){}, exponentialRampToValueAtTime(){}, setTargetAtTime(){} });
  for(const [nombre, tocar] of Object.entries(tonos)){
    if(typeof tocar !== 'function') continue;
    const osc = [];
    const audio = { currentTime: 7, destination: {}, createGain: () => ({ gain: param(), connect(){} }), createBiquadFilter: () => ({ frequency: param(), Q: param(), connect(){} }),
      createOscillator: () => { const o = { frequency: param(), detune: param(), connect(){}, start(t){ o.desde = t; }, stop(t){ o.hasta = t; } }; osc.push(o); return o; } };
    for(const tipo of ['chat', 'solicitud']) tocar(audio, 0.5, tipo);
    assert.ok(osc.length > 0, nombre);
    for(const o of osc) assert.ok(o.hasta > 7 && o.hasta < 9, nombre + ': termina solo a los ' + (o.hasta - 7).toFixed(2) + ' s');
  }
});
