// Comprobante en el chat, sin pedido.
//
// Juan, 16/12: "forzar una carga únicamente sirve cuando el usuario subió una solicitud; si no la subió, el
// apartado de carga no extrae el usuario y deja un negativo, por alguna razón se toma como si fuera un retiro e
// intenta retirar; tampoco deja cambiarlo por un retiro". La tarjeta del chat armaba un pedido de mentira con el
// número de la consulta de soporte, y "Aprobar" abría esa consulta como si fuera una carga.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.join(__dirname, '..');
const FUENTE = fs.readFileSync(path.join(RAIZ, 'renderer', 'chat', 'chat-solicitud-preview.js'), 'utf8');

function armar() {
  const nodos = {};
  const nodo = (id, extra) => (nodos[id] = nodos[id] || Object.assign({ id, value: '', innerHTML: '', textContent: '', attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, focus() {} }, extra || {}));
  nodo('manualUsuario'); nodo('manualMonto');
  nodo('manualBilletera', { innerHTML: '<option value="7">PALA UALA</option><option value="9">DEMONTE MP</option>', value: '9', options: [1, 2] });
  const reg = { modal: null, ejecutado: null, cerrado: 0, toasts: [] };
  const ventana = {};
  const ctx = {
    window: ventana, console, setTimeout: (fn) => fn(), Number, String, Math, JSON, Date, Map, Set, Array, Object, RegExp,
    localStorage: { getItem: () => null },
    document: {
      getElementById: (id) => nodos[id] || null,
      addEventListener: () => {}
    },
    abrirModal: (titulo, cuerpo, guardar, texto) => {
      reg.modal = { titulo, cuerpo, guardar, texto };
      // Lo que abrirModal deja en pantalla: los campos y el botón de guardar.
      for (const m of cuerpo.matchAll(/id="(opChat[A-Za-z]+)"(?:[^>]*?value="([^"]*)")?/g)) nodo(m[1]).value = m[2] || '';
      nodo('modalSaveBtn').textContent = texto;
    },
    cerrarModal: () => { reg.cerrado++; },
    ejecutarOperacionManual: async () => { reg.ejecutado = { usuario: nodos.manualUsuario.value, monto: nodos.manualMonto.value, billetera: nodos.manualBilletera.value }; },
    toast: (t) => reg.toasts.push(t)
  };
  vm.createContext(ctx);
  vm.runInContext(FUENTE, ctx);
  const boton = { attrs: { 'data-u': 'jugador_demo', 'data-m': '4830' }, getAttribute(k) { return this.attrs[k]; } };
  return { ventana, nodos, reg, boton };
}

test('la tarjeta sin pedido no aprueba ni rechaza nada: abre la operación con el jugador del chat', () => {
  assert.match(FUENTE, /_desdeChat: true,\s*\n\s*ID: 'CHAT',/);
  assert.match(FUENTE, /\$\{desdeChat \? botonOperar :/);
  assert.match(FUENTE, /onclick="window\.nodoOperarDesdeChat\(this\)"'\s*\n\s*\+ ' data-u="' \+ esc\(usuarioActual\)/);
});

test('cargar: el jugador del chat y el monto en positivo van a la operación manual', async () => {
  const t = armar();
  t.ventana.nodoOperarDesdeChat(t.boton);
  assert.equal(t.nodos.opChatUsuario.value, 'jugador_demo');
  assert.equal(t.nodos.opChatMonto.value, '4830');
  assert.equal(t.nodos.modalSaveBtn.textContent, 'Cargar');
  await t.reg.modal.guardar();
  assert.deepEqual({ ...t.reg.ejecutado }, { usuario: 'jugador_demo', monto: '4830', billetera: '9' });
  assert.equal(t.reg.cerrado, 1);
});

test('retirar: el mismo cartel, con el selector en Retiro', async () => {
  const t = armar();
  t.ventana.nodoOperarDesdeChat(t.boton);
  t.ventana.nodoOpChatTipo('RETIRO');
  assert.equal(t.nodos.modalSaveBtn.textContent, 'Retirar');
  t.nodos.opChatMonto.value = '5.000';
  await t.reg.modal.guardar();
  assert.equal(t.reg.ejecutado.monto, '-5000', 'retiro de 5.000, no de 5');
  t.ventana.nodoOpChatTipo('CARGA');
  assert.equal(t.nodos.modalSaveBtn.textContent, 'Cargar');
});

test('sin usuario o sin monto no opera y lo dice ahí mismo', async () => {
  const t = armar();
  t.ventana.nodoOperarDesdeChat(t.boton);
  t.nodos.opChatUsuario.value = '';
  await t.reg.modal.guardar();
  assert.equal(t.reg.ejecutado, null);
  assert.match(t.nodos.opChatRes.innerHTML, /Falta el usuario/);
  t.nodos.opChatUsuario.value = 'jugador_demo';
  t.nodos.opChatMonto.value = '-3000';
  await t.reg.modal.guardar();
  assert.equal(t.reg.ejecutado.monto, '3000', 'el signo no decide: decide el selector');
  t.nodos.opChatMonto.value = '';
  t.reg.ejecutado = null;
  await t.reg.modal.guardar();
  assert.equal(t.reg.ejecutado, null);
  assert.match(t.nodos.opChatRes.innerHTML, /monto/);
});

test('la operación manual no deja Agentes tomado cuando falta el usuario', () => {
  const src = fs.readFileSync(path.join(RAIZ, 'renderer', 'core', 'operaciones-manuales.js'), 'utf8');
  const f = src.slice(src.indexOf('async function ejecutarOperacionManual('), src.indexOf('const _safetyTimer'));
  assert.ok(f.indexOf('if(!usuario)') !== -1 && f.indexOf('if(!usuario)') < f.indexOf("_drexGlobalLock('manual')"));
  assert.ok(f.indexOf('if(!window.ctrlElectron)') < f.indexOf("_drexGlobalLock('manual')"));
});

// ── una conversación abierta por jugador (servidor) ─────────────────────────────────────────
test('servidor: al abrirse una conversación se cierran las anteriores del jugador, sin entregar nada de ellas', () => {
  const sql = fs.readFileSync(path.join(RAIZ, 'servidor', 'chat-una-abierta-por-jugador.sql'), 'utf8');
  const atras = fs.readFileSync(path.join(RAIZ, 'servidor', 'chat-una-abierta-por-jugador-vuelta-atras.sql'), 'utf8');
  const fn = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.landing_chat_abrir_v3'), sql.indexOf('$function$;'));
  assert.match(fn, /with cerradas as \(\s*update public\.chat_sesiones cs\s*set estado = 'CERRADO'/);
  assert.match(fn, /and cs\.id <> v_id/);
  // La que tiene un mensaje del jugador sin contestar de los últimos 3 días queda abierta.
  assert.match(fn, /< now\(\) - interval '3 days'/);
  assert.match(fn, /<> 'USUARIO'\)/);
  // Nunca se devuelve el token de otra conversación por el nombre de usuario.
  assert.equal((fn.match(/chat_public_token into/g) || []).length, 1, 'sólo la rama por solicitud, como antes');
  assert.match(sql, /insert into public\.chat_sesiones_cerradas_por_otra/);
  assert.match(atras, /set estado = 'ABIERTO'\s*\n\s*from public\.chat_sesiones_cerradas_por_otra/);
});
