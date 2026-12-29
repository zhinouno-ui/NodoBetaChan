'use strict';
// NEXO: la ventana de revisión (main/nexo-ventana.js) y "No la veo" (renderer/core/nexo-ventana.js). Juan, 23 a 25/12.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createNexoVentana, numeroWhatsapp, FUNCIONES } = require('../main/nexo-ventana.js');
const requestsView = require('../renderer/portal/requests-view');
const parciales = require('../renderer/domain/parciales');
const raiz = path.join(__dirname, '..');

function armar(respuestas = {}, enPanel, celulares) {
  const h = {}, pedidos = [], creadas = [], abiertos = [];
  class Ventana {
    constructor(o) { this.o = o; this.muerta = false; this.enviado = []; creadas.push(this); this.webContents = { send: (...a) => this.enviado.push(a), on() {}, setWindowOpenHandler() {} }; }
    setMenuBarVisibility() {} once() {} on() {} loadFile(f) { this.archivo = f; } isDestroyed() { return this.muerta; } destroy() { this.muerta = true; }
    isMinimized() { return false; } show() { this.vista = true; } focus() { this.foco = true; }
  }
  const panel = { current: new Ventana({}) }; creadas.length = 0; if (enPanel) panel.current.webContents.executeJavaScript = async (js) => enPanel(js);
  const reloj = { t: Date.parse('2026-12-25T15:00:00Z') };
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-'));
  const svc = createNexoVentana({
    BrowserWindow: Ventana, ipcMain: { handle: (k, f) => { h[k] = f; } }, dialog: {}, shell: { openExternal: async (u) => { abiertos.push(u); } }, rootDir: raiz, panel, userDataPath: carpeta, ahora: () => reloj.t,
    celulares, env: { SUPABASE_URL: 'https://base.invalid', SUPABASE_ANON_KEY: 'anon', PANEL_DATA_SECRET: 'la-clave' },
    fetch: async (url, o) => { const f = url.split('/').pop(); pedidos.push({ f, cuerpo: JSON.parse(o.body) }); return { ok: true, json: async () => respuestas[f] || { ok: true } }; }
  });
  const delPanel = (k, d) => h[k]({ sender: panel.current.webContents }, d);
  const deNexo = (k, d) => h[k]({ sender: svc.current && svc.current.webContents }, d);
  return { h, svc, pedidos, creadas, abiertos, panel, delPanel, deNexo, reloj, carpeta };
}

test('la página pide sin clave ni oficina: las pone el proceso principal, y no puede cambiarlas', async () => {
  const a = armar();
  a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  await a.deNexo('nexo-ventana:rpc', { funcion: 'nexo_hacer_v1', args: { p_accion: 'NOTA', p_usuario: 'x', p_dato: { texto: 'a' }, p_pc_codigo: 'P9', p_operador: 'otro', p_secret: 'z', inventado: 1 } });
  assert.deepEqual(a.pedidos[0].cuerpo, { p_secret: 'la-clave', p_pc_codigo: 'P1', p_operador: 'ana', p_accion: 'NOTA', p_usuario: 'x', p_dato: { texto: 'a' } });
  assert.ok(!JSON.stringify(await a.deNexo('nexo-ventana:quien')).includes('la-clave'), 'la clave nunca llega a la página');
});

test('sólo pasan las funciones de la lista, y cada canal sólo desde su ventana', async () => {
  const a = armar();
  a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  assert.equal((await a.deNexo('nexo-ventana:rpc', { funcion: 'admin_borrar_todo' })).ok, false);
  assert.equal((await a.deNexo('nexo-ventana:rpc', { funcion: 'constructor' })).ok, false);
  assert.deepEqual(await a.h['nexo-ventana:rpc']({ sender: {} }, { funcion: 'nexo_cola_v1' }), { ok: false });
  assert.deepEqual(await a.deNexo('nexo-ventana:abrir', { pc: 'P2' }), { ok: false });
  assert.equal(a.pedidos.length, 0);
});

test('una sola ventana, y si cambia la oficina se cierra', () => {
  const a = armar();
  a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  assert.equal(a.creadas.length, 1);
  assert.ok(!a.creadas[0].o.alwaysOnTop && !a.creadas[0].o.parent, 'no queda encima de NODO');
  a.delPanel('nexo-ventana:actualizar', { pc: 'P4' });
  assert.equal(a.creadas[0].muerta, true);
});

// Juan, 26/12: "la idea es que esos datos de carga las gestione nodo desde un archivo mensual local".
test('las cargas salen del archivo mensual de esta PC, uno por oficina; la página no toca el disco ni elige la carpeta', async () => {
  const t = Date.parse('2026-12-24T10:00:00-03:00') / 1000;
  const a = armar({ nexo_operaciones_v1: { ok: true, filas: [[7, t, 'ana', 'CARGA', 5000, 'MP 1', 'op1', 'OK']], mas: false, agente: [] } });
  a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  const r = await a.deNexo('nexo-ventana:cargas', { que: 'sincronizar' });
  assert.equal(r.ok, true); assert.deepEqual(r.meses, ['2026-12']);
  assert.ok(fs.existsSync(path.join(a.carpeta, 'nexo-datos', 'P1', '2026-12.csv')));
  assert.match(await a.deNexo('nexo-ventana:cargas', { que: 'mes', mes: '2026-12' }), /;ana;Carga;5000;MP 1;op1;Hecha/);
  assert.equal(await a.deNexo('nexo-ventana:cargas', { que: 'mes', mes: '../../estado' }), '');
  assert.ok(a.pedidos.every((p) => p.cuerpo.p_pc_codigo === 'P1' && p.cuerpo.p_secret === 'la-clave'));
  assert.deepEqual(await a.h['nexo-ventana:cargas']({ sender: {} }, { que: 'mes', mes: '2026-12' }), { ok: false }, 'sólo desde su ventana');
});

test('WhatsApp: el número sale completo y uno mal escrito no abre nada', async () => {
  assert.equal(numeroWhatsapp('1155550101'), '5491155550101');
  assert.equal(numeroWhatsapp('+54 9 11 5555-0101'), '5491155550101');
  assert.equal(numeroWhatsapp('5550101'), '');
  const a = armar(); a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  assert.equal((await a.h['nexo-ventana:whatsapp']({ sender: a.svc.current.webContents }, { telefono: '12', texto: 'hola' })).motivo, 'NUMERO');
  await a.h['nexo-ventana:whatsapp']({ sender: a.svc.current.webContents }, { telefono: '1155550101', texto: 'hola & chau' });
  assert.deepEqual(a.abiertos, ['https://web.whatsapp.com/send?phone=5491155550101&text=hola%20%26%20chau']);
});

// Sin usuario, el servicio de notificaciones se la manda a TODOS los que las tienen prendidas: eso no puede salir nunca de acá.
test('las notificaciones salen de a 20 como mucho y nunca sin usuario', async () => {
  const pedidas = [], a = armar({}, (js) => { const l = JSON.parse(js.match(/nodoNexoNotificarVarios\((\[.*\])\)/)[1]); pedidas.push(l); return l.map((x) => x.usuario !== 'b'); });
  a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  const r = await a.deNexo('nexo-ventana:notificar-varios', [{ usuario: 'a', texto: 'hola' }, { usuario: 'b', texto: 'hola' }]);
  assert.deepEqual(r, { ok: true, llego: [true, false] });
  assert.equal((await a.deNexo('nexo-ventana:notificar-varios', [{ usuario: 'a', texto: 'hola' }, { usuario: ' ', texto: 'hola' }])).ok, false);
  assert.equal((await a.deNexo('nexo-ventana:notificar-varios', [{ usuario: 'a', texto: '' }])).ok, false);
  await a.deNexo('nexo-ventana:notificar-varios', Array.from({ length: 50 }, (_, i) => ({ usuario: 'u' + i, texto: 'x' })));
  assert.deepEqual(pedidas.map((l) => l.length), [2, 20]);
  assert.deepEqual(await a.h['nexo-ventana:notificar-varios']({ sender: {} }, [{ usuario: 'a', texto: 'x' }]), { ok: false }, 'sólo desde su ventana');
});

test('la billetera se abre en los celulares de la oficina de la ventana, con las de Chunior', async () => {
  const pedidos = [], a = armar({}, (js) => (/nodoBilleterasDeLaOficina/.test(js) ? [{ nombre: 'Billetera 1' }] : null), { abrirEn: async (...x) => { pedidos.push(x); return { ok: true, celular: 'Moto' }; } });
  assert.equal((await a.deNexo('nexo-ventana:billetera-abrir', { nombre: 'Billetera 1' })).ok, false, 'sin ventana, nada');
  a.delPanel('nexo-ventana:abrir', { pc: 'P1', operador: 'ana' });
  assert.equal((await a.deNexo('nexo-ventana:billetera-abrir', { nombre: 'Billetera 1', pc: 'P9' })).celular, 'Moto');
  assert.deepEqual(pedidos, [['P1', { tipo: 'billetera', nombre: 'Billetera 1' }, { serial: '', elegir: false, billeteras: [{ nombre: 'Billetera 1' }] }]]);
});

test('el puente de la página pasa un solo objeto por canal, como lo espera el proceso principal', () => {
  const s = fs.readFileSync(path.join(raiz, 'main/nexo-ventana-preload.js'), 'utf8');
  assert.match(s, /nexo-ventana:whatsapp', \{ telefono, texto \}/);
  assert.match(s, /nexo-ventana:rpc', \{ funcion, args \}/);
});

test('la página sólo pide funciones permitidas y cada botón tiene quien lo atienda', () => {
  const s = fs.readFileSync(path.join(raiz, 'main/nexo-ventana-pagina.js'), 'utf8');
  for (const [, f] of s.matchAll(/pedir\('([a-z_0-9]+)'/g)) assert.ok(FUNCIONES[f], f);
  const acciones = s.slice(s.indexOf('const A = {'));
  for (const [, a] of s.replace("data-a=\"accion:dato\"", "").matchAll(/data-a="([a-z]+)/g)) assert.match(acciones, new RegExp('[\\s,]' + a + '\\('), a);
  assert.ok(!/\b(prompt|alert|confirm)\(/.test(s));
});

// ── "No la veo" ──
function nucleo() {
  const w = {}; w.window = w;
  vm.runInNewContext(fs.readFileSync(path.join(raiz, 'renderer/core/nexo-ventana.js'), 'utf8'), Object.assign(w, { document: { getElementById: () => null }, Date, JSON, Math }));
  return w;
}
const enMin = (n) => new Date(Date.now() + n * 60000).toISOString();
const carga = (id, espera, estado = 'EN_REVISION') => ({ ID: id, TIPO: 'CARGA', ESTADO: estado, USUARIO: 'u' + id, MONTO_DECLARADO: 5000, METADATA: espera ? { espera } : {} });

function lista(solicitudes, extra) {
  const nodos = { tablaSolicitudesInicio: { innerHTML: '' }, statPendientes: {} };
  const w = Object.assign({ NodoDomain: { parciales }, _colaCargaEstado: {}, _retiroParcialInfo: () => ({}), nodoEsperaDe: nucleo().nodoEsperaDe }, extra);
  const api = requestsView.create({ V154P: { solicitudes }, document: { getElementById: (i) => nodos[i] || null }, esc: String, estadoCerrado: () => false, fecha: () => '', money: (v) => '$' + v, renderHistorialUnificado() {}, window: w });
  api.renderSolicitudesPortalEnInicio();
  return { html: nodos.tablaSolicitudesInicio.innerHTML, n: nodos.statPendientes.textContent, api, w };
}

test('mientras espera al jugador el pedido sale de la lista y del número, con una línea para verlo', () => {
  const l = [carga(1, null, 'PENDIENTE'), carga(2, { n: 1, vence: enMin(4) })];
  const r = lista(l);
  assert.match(r.html, /v154pCard1"/); assert.ok(!/v154pCard2"/.test(r.html)); assert.equal(r.n, '1');
  assert.match(r.html, /1 esperando al jugador/);
  assert.match(lista(l, { _verEsperando: true }).html, /v154pCard2"/);
  lista([]);   // sin espera no queda ningún reloj
});

test('vuelve a la lista si dice que ya la hizo o si pasaron los 5 minutos, aunque esté tomada', () => {
  const r = lista([carga(1, null, 'PENDIENTE'), carga(2, { n: 1, vence: enMin(4), respuesta: 'YA', respondio: enMin(0) }), carga(3, { n: 1, vence: enMin(-1) })]);
  assert.equal(r.n, '3');
  assert.ok(r.html.indexOf('v154pCard2"') < r.html.indexOf('v154pCard1"'), 'las que vuelven van primero');
  assert.match(r.html, /Dice que la hizo a las/); assert.match(r.html, /No contestó si la hizo/);
});

test('sin NEXO en la oficina no se le pregunta a nadie', async () => {
  const w = nucleo();
  assert.equal(w.nodoNexo(), null);
  assert.equal((await w.nodoEsperaAbrir(5)).ok, false);
});
