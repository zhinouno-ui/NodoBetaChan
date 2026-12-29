'use strict';
// "Qué ve" en NODO: lo que reemplaza a pedir una captura (Juan, 26/12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const raiz = path.join(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(raiz, f), 'utf8').replace(/\r\n/g, '\n');
const codigo = leer('renderer/core/avisos-jugador.js');

function nodo() {
  const hijos = {}, at = {}, n = { innerHTML: '', textContent: '', value: '', firstChild: null, offsetParent: {}, classList: { c: new Set(), toggle(x, v) { v ? this.c.add(x) : this.c.delete(x); }, remove(x) { this.c.delete(x); }, add(x) { this.c.add(x); } },
    getAttribute: (k) => (k in at ? at[k] : null), setAttribute: (k, v) => { at[k] = v; }, hasAttribute: (k) => k in at, focus() {}, querySelectorAll: () => [], closest: () => n, querySelector: (s) => hijos[s] || (hijos[s] = nodo()) };
  return n;
}
function armar(respuesta, nexo = { avisos: true, operador: 'op1' }) {
  const pedidos = [], toasts = [], push = [], el = nodo(); el.setAttribute('data-chat', '');
  const window = { __nodoChatCurrentUser: 'jugador04', nodoNexo: () => nexo, nodoNexoPedir: async (f, d) => { pedidos.push([f, d]); return respuesta; }, nodoNexoNotificar: async (u, t) => { push.push([u, t]); } };
  const ctx = { window, toast: (t) => toasts.push(t), escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), setInterval() {}, document: { hidden: false, querySelectorAll: () => [el] } };
  vm.createContext(ctx); vm.runInContext(codigo, ctx);
  return { ctx, window, pedidos, toasts, push, el, elegir: (t) => { const b = { getAttribute: () => t, closest: () => el, classList: { toggle() {} } }; window.nodoAvisoElegir(b); }, linea: () => el.querySelector('.vj-linea').innerHTML };
}
const espera = () => new Promise((r) => setTimeout(r, 5));
const ahora = () => new Date().toISOString();

test('en el chat abierto dice qué ve el jugador, en un renglón y escapado', async () => {
  const h = armar({ ok: true, hace: 12, pantalla: { pantalla: 'carga', cuenta: 'alias.<b>', pedido: '5', tipo: 'CARGA', monto: '4000', desde: new Date(Date.now() - 240000).toISOString() },
    avisos: [{ id: 3, tipo: 'TEXTO', texto: 'Hola <i>', operador: 'op1', creado: ahora(), abierto: true }, { id: 2, tipo: 'RETIRO', texto: 'x', operador: 'op1', creado: ahora(), cerrado: ahora(), cerrado_por: 'JUGADOR', abierto: false }] });
  h.window.nodoVerJugadorVuelta(); await espera();
  assert.equal(h.pedidos[0][1].p_usuario, 'jugador04');
  assert.match(h.linea(), /Está en Cargar/); assert.match(h.linea(), /carga de \$4\.000 en revisión, pedida hace 4 min/); assert.match(h.linea(), /alias\.&lt;b>/); assert.match(h.linea(), /1 aviso sin ver/);
  h.window.nodoAvisosAbrir(h.el); const l = h.el.querySelector('.vj-lista').innerHTML;
  assert.match(l, /Todavía no lo vio/); assert.ok(!/Lo resolvió/.test(l), 'lo ya resuelto no ocupa lugar si hay uno fijo'); assert.match(l, /Hola &lt;i>/);
  h.window.nodoVerJugadorVuelta(); await espera(); assert.equal(h.pedidos.length, 1, 'no consulta de nuevo antes de 10 s');
});
const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
const hechos = (h) => ({ ok: true, pantalla: null, hace: null, avisos: [], hechos: { validado: true, abiertos: [], caida: null, ultima: null, ...h } });
async function abierto(r) { const h = armar(r); h.window.nodoVerJugadorVuelta(); await espera(); h.window.nodoAvisosAbrir(h.el); return { ...h, chips: h.el.querySelector('.vj-tipos').innerHTML, cuerpo: h.el.querySelector('.vj-cuerpo').innerHTML }; }

// Juan, 29/12: "este aviso de todavía no entró no está enganchado a nada". Salía igual para todos.
test('sin noticias de su Portal, el renglón sale de sus pedidos, sus mensajes y sus ingresos', async () => {
  const a = await abierto(hechos({ abiertos: [{ tipo: 'CARGA', monto: 4000, cuando: hace(4) }], ultima: { que: 'MENSAJE', monto: null, estado: null, cuando: hace(1) } }));
  assert.match(a.linea(), /Tiene una carga de \$4\.000 sin resolver<\/b>, pedida hace 4 min/); assert.match(a.linea(), /Lo último que hizo: <b>escribió en el chat<\/b>, hace 1 min/);
  const cuando = hace(180), igual = await abierto(hechos({ abiertos: [{ tipo: 'RETIRO', monto: 30000, cuando }], ultima: { que: 'RETIRO', monto: 30000, estado: 'PENDIENTE', cuando } }));
  assert.match(igual.linea(), /Tiene un retiro de \$30\.000 sin resolver<\/b>, pedido hace 3 h/); assert.ok(!/Lo último/.test(igual.linea()), 'no repite el mismo pedido');
  const pago = await abierto(hechos({ ultima: { que: 'RETIRO', monto: 20000, estado: 'PAGADA', cuando: hace(3 * 1440) } })); assert.match(pago.linea(), /pidió un retiro de \$20\.000<\/b>, el \d\d\/\d\d \d\d:\d\d \(pagado\)/);
  const nada = await abierto(hechos({})); assert.match(nada.linea(), /nunca pidió nada ni escribió/);
  assert.ok(!/Todavía no entró/.test(codigo), 'no se dice que no entró: eso no se sabe');
});
test('lo que muestra su pantalla vale hasta que hace algo después', async () => {
  const p = { pantalla: { pantalla: 'carga' }, hace: 7200 };
  assert.match((await abierto({ ...hechos({ ultima: { que: 'CARGA', monto: 1, estado: 'ACREDITADA', cuando: hace(300) } }), ...p })).linea(), /Estuvo en Cargar hace 2 h/);
  assert.match((await abierto({ ...hechos({ ultima: { que: 'CARGA', monto: 5000, estado: 'ACREDITADA', cuando: hace(10) } }), ...p })).linea(), /pidió una carga de \$5\.000<\/b>, hace 10 min \(acreditada\)/);
});
test('sin validar en el portal no se le ofrece mandar nada, y si lo validan aparece', async () => {
  const r = hechos({ validado: false }), h = armar(r); h.el.parentElement = { offsetParent: {} };
  h.window.nodoVerJugadorVuelta(); await espera(); h.window.nodoVerJugadorVuelta(); assert.ok(h.el.classList.c.has('hidden'));
  r.hechos = { ...r.hechos, validado: true }; h.window.nodoVerJugadorVuelta(); assert.ok(!h.el.classList.c.has('hidden'));
});
test('los mensajes que se ofrecen salen de lo que tiene sin resolver, y llevan el monto', async () => {
  const carga = await abierto(hechos({ abiertos: [{ tipo: 'CARGA', monto: 4000, cuando: hace(4) }] }));
  assert.match(carga.chips, /data-t="COMPROBANTE"/); assert.match(carga.chips, /data-t="NO_LLEGO"/); assert.ok(!/data-t="RETIRO"/.test(carga.chips));
  carga.elegir('COMPROBANTE'); assert.match(carga.el.querySelector('textarea').value, /tu transferencia de \$4\.000\. Que/);
  const retiro = await abierto(hechos({ abiertos: [{ tipo: 'RETIRO', monto: 30000, cuando: hace(4) }] }));
  assert.match(retiro.chips, /data-t="RETIRO"/); assert.ok(!/data-t="COMPROBANTE"/.test(retiro.chips)); retiro.elegir('RETIRO'); assert.match(retiro.el.querySelector('textarea').value, /Tu retiro de \$30\.000 ya está en marcha/);
  assert.match((await abierto(hechos({ caida: { monto: 2000, estado: 'RECHAZADA', cuando: hace(60) } }))).chips, /data-t="NO_LLEGO"/, 'la que se le rechazó hoy también');
  assert.match((await abierto(hechos({ ultima: { que: 'MENSAJE', cuando: hace(60) } }))).chips, /data-t="COMPROBANTE"/, 'si escribió hoy puede estar reclamando una que no pidió');
  const nada = await abierto(hechos({})); assert.ok(!/data-t=/.test(nada.chips), 'sin nada abierto queda sólo escribirle'); assert.ok(!/vj-escribir hidden/.test(nada.cuerpo));
});
// Juan, 29/12: "no entiendo si nos quedan a nosotros, se los enviamos a él… 'le dejamos la clave' y no hay algo para cambiarla".
test('dice a quién le llega, y la clave se cambia de verdad en vez de sólo avisarla', async () => {
  const a = await abierto(hechos({ abiertos: [{ tipo: 'CARGA', monto: 4000, cuando: hace(4) }] })), claves = []; a.window.cambiarClaveJugador = (u) => claves.push(u);
  assert.match(a.cuerpo, /Esto le aparece a <b>jugador04<\/b>, arriba de todo en su portal/); assert.match(a.cuerpo, />Mandárselo</); assert.ok(!/data-t="CLAVE"/.test(a.chips));
  assert.match(a.chips, /nodoAvisoClave\(this\)/); a.window.nodoAvisoClave(a.el); assert.deepEqual(claves, ['jugador04']);
});
// Juan, 29/12: "la idea era generar un texto el cual se ingrese manualmente y enviar en formato de plantillas múltiples".
test('al escribirle otra cosa ofrece los textos que escribió la oficina, con su usuario puesto', async () => {
  const r = { ...hechos({}), textos: [{ id: 1, titulo: 'Finde', texto: 'Hola {usuario}, <hoy> hay premios' }, { id: 2, titulo: '', texto: 'Cargá cuando quieras' }] }, a = await abierto(r); await espera();
  const h = a.el.querySelector('.vj-textos').innerHTML; assert.match(h, />Finde</); assert.match(h, />Cargá cuando quieras</); assert.match(h, /&lt;hoy>/);
  assert.equal(a.pedidos.filter((x) => x[0] === 'nexo_textos_v1').length, 1);
  a.el.setAttribute('data-i', '0'); a.window.nodoAvisoGuardado(a.el); assert.equal(a.el.querySelector('textarea').value, 'Hola jugador04, <hoy> hay premios');
  await a.window.nodoAvisoMandar(a.el); assert.equal(a.pedidos.find((x) => x[0] === 'nexo_aviso_mandar_v1')[1].p_texto, 'Hola jugador04, <hoy> hay premios');
});
test('sin chat abierto se esconde y no consulta; con la oficina apagada tampoco', async () => {
  const h = armar({ ok: true, avisos: [] }); h.window.__nodoChatCurrentUser = ''; h.window.nodoVerJugadorVuelta(); await espera();
  assert.equal(h.pedidos.length, 0); assert.ok(h.el.classList.c.has('hidden'));
  const a = armar({ ok: true }, null); a.window.nodoVerJugadorVuelta(); await espera(); assert.equal(a.pedidos.length, 0);
});
test('dejar un aviso queda a nombre del operador y también le llega por notificación', async () => {
  const h = armar({ ok: true, avisos: [] }); h.window.nodoVerJugadorVuelta(); await espera(); h.elegir('COMPROBANTE');
  h.el.disabled = false; await h.window.nodoAvisoMandar(h.el);
  const p = h.pedidos.find((x) => x[0] === 'nexo_aviso_mandar_v1')[1];
  assert.equal(p.p_operador, 'op1'); assert.equal(p.p_usuario, 'jugador04'); assert.equal(p.p_tipo, 'COMPROBANTE'); assert.match(p.p_texto, /comprobante/);
  assert.equal(h.push.length, 1); assert.equal(h.el.disabled, false);
});
test('si falla lo dice, suelta el botón y no pierde lo escrito; sin operador no manda', async () => {
  const h = armar(null); h.window.nodoVerJugadorVuelta(); await espera(); h.elegir('RETIRO');
  await h.window.nodoAvisoMandar(h.el); assert.match(h.toasts.at(-1), /Probá de nuevo/); assert.equal(h.el.disabled, false); assert.equal(h.push.length, 0);
  await h.window.nodoAvisoMandar(h.el); assert.equal(h.pedidos.filter((x) => /mandar/.test(x[0])).length, 2, 'el texto sigue para reintentar');
  const s = armar({ ok: true }, { avisos: true, operador: '' }); s.window.nodoVerJugadorVuelta(); s.elegir('RETIRO'); await s.window.nodoAvisoMandar(s.el); assert.ok(!s.pedidos.some((x) => /mandar/.test(x[0])));
});
test('va adentro de las pantallas, nunca flotando, y sólo donde está prendido', () => {
  const css = leer('renderer/styles/base.css'), bloque = css.slice(css.indexOf('/* Qué ve el jugador'));
  assert.ok(!/position:\s*fixed/.test(bloque)); assert.match(bloque, /body:not\(\.con-avisos\) \.solo-avisos\{display:none!important\}/);
  assert.equal(leer('renderer/panel.template.html').match(/class="ver-jugador solo-avisos hidden" data-chat/g).length, 2);
  assert.ok(!/oficina/i.test(codigo.slice(codigo.indexOf('const AVISOS_JUGADOR'), codigo.indexOf('];'))), 'al jugador se le habla de su cajero');
});
