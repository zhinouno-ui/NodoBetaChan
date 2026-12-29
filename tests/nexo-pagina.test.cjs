'use strict';
// La página de NEXO entera (main/nexo-ventana-pagina.js) tocada como la toca un operador, con un servidor de mentira.
// Juan, 29/12: textos escritos a mano que rotan, "es la misma persona" que de verdad los une, y la billetera en su celular.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const N = require('../main/nexo-ventana-cuentas.js');
const { CABEZA, renglon } = require('../main/nexo-archivo.js');
const codigo = fs.readFileSync(path.join(__dirname, '../main/nexo-ventana-pagina.js'), 'utf8');

const DIA = 86400, YA = Math.floor(Date.now() / 1000), hace = (d) => YA - d * DIA;
const espera = () => new Promise((r) => setImmediate(r));

// ops: [usuario, días atrás, monto]. gente: { usuario: { tel, push } }.
async function pagina({ ops = [], gente = {}, rpc = {}, nexo = {} } = {}) {
  const nodos = {}, oye = {}, pedidos = [], mandados = [], por = new Map();
  ops.map(([u, d, m], i) => [i + 1, hace(d), u, 'CARGA', m, 'Billetera 1', 'Ana', 'OK']).sort((a, b) => a[1] - b[1]).forEach((f) => { const k = new Date((f[1] - 10800) * 1000).toISOString().slice(0, 7); por.set(k, (por.get(k) || CABEZA) + renglon(f)); });
  const estado = { listo: true, al: Date.now(), meses: [...por.keys()].sort(), abierto: false };
  const document = { activeElement: null, querySelectorAll: () => [], getElementById: () => null, addEventListener: (k, f) => { oye[k] = f; },
    querySelector: (s) => (/^#(cabeza|aviso|cuerpo)$/.test(s) ? nodos[s] || (nodos[s] = { innerHTML: '', dataset: {}, scrollTop: 0 }) : null) };
  const servidor = { nexo_gente_v1: ({ p_usuarios: l }) => ({ ok: true, tel: l.map((u) => (gente[u] || {}).tel || ''), push: l.map((u, i) => ((gente[u] || {}).push ? i : -1)).filter((i) => i >= 0), contactos: [], tomados: [] }),
    nexo_unidos_v1: { ok: true, unidos: [], faltan: [] }, nexo_textos_v1: { ok: true, textos: [] }, nexo_avisos_v1: { ok: true, aviso: null, avisos: [], envios: [] }, ...rpc };
  const window = { NexoCuentas: N, addEventListener() {}, nexo: { alCambiar() {}, alAvanzar() {}, irANodo() {}, quien: async () => ({ pc: 'P1', operador: 'ana', pedidos: 0 }), billeteras: async () => [],
    pedir: async (f, a) => { pedidos.push([f, JSON.parse(JSON.stringify(a))]); const r = servidor[f]; return typeof r === 'function' ? r(a) : r || { ok: false }; },
    cargas: async (que, m) => (que === 'mes' ? por.get(m) || '' : { ok: true, cambiaron: [], ...estado }),
    notificarVarios: async (l) => { mandados.push(l); return { ok: true, llego: l.map(() => true) }; }, ...nexo } };
  // Las demoras de la página, sin esperar.
  vm.runInNewContext(codigo, { window, document, localStorage: { getItem: () => null, setItem() {} }, setTimeout: (f) => setImmediate(f), clearTimeout: clearImmediate, console });
  const quieto = async (n = 40) => { for (let i = 0; i < n; i++) await espera(); };
  await quieto();
  const S = window.nexoPrueba, html = () => nodos['#cuerpo'].innerHTML, todo = () => nodos['#cabeza'].innerHTML + html();
  const toca = async (a, n) => {
    const b = (todo().match(/<button[^>]*>/g) || []).find((x) => x.includes(`data-a="${a}"`)); assert.ok(b, 'no está el botón ' + a); assert.ok(!/ disabled/.test(b), 'está apagado ' + a);
    const t = { dataset: { a }, disabled: false, closest: (s) => (s === '[data-a]' ? t : null) }; oye.click({ target: t }); await quieto(n);
  };
  const escribe = async (q, value) => { oye.input({ target: { id: q, value, dataset: { q } } }); await quieto(6); };
  return { S, html, toca, escribe, quieto, pedidos, mandados, pedido: (f) => pedidos.filter((x) => x[0] === f).map((x) => x[1]) };
}

const DOS = [['nuevo', 2, 5000], ['nuevo', 5, 5000], ['nuevo', 9, 5000], ['viejo', 70, 3000], ['viejo', 80, 3000], ['otro', 1, 1000]];
const elegirDos = async (p, a, b) => { await p.toca('tab:duplicados'); await p.toca('dupvista:mano'); await p.escribe('manoa', a); await p.escribe('manob', b); await p.toca('manoseguir'); };

test('es la misma persona: propone el que usa ahora, dice qué cambia y, unidos, sus cargas son de uno solo', async () => {
  let unidos = [];
  const p = await pagina({ ops: DOS, rpc: { nexo_unidos_v1: () => ({ ok: true, unidos, faltan: [] }), nexo_unir_v1: ({ p_queda, p_viejos }) => { unidos = p_viejos.map((x) => [x.u, p_queda, YA, 'ana', x.cerrar ? 1 : 0, 1]); return { ok: true, id: 9, queda: p_queda, viejos: p_viejos.map((x) => x.u), cerrados: p_viejos.filter((x) => x.cerrar).map((x) => x.u), bloqueados: [] }; } } });
  assert.equal(p.S.C.jugadores(YA).length, 3);
  await elegirDos(p, 'viejo', 'nuevo');
  assert.match(p.html(), /¿Con qué usuario se queda\?/); assert.match(p.html(), /Unirlos: queda nuevo/, 'el que cargó hace poco');
  assert.match(p.html(), /entre todos, 5 cargas y \$21\.000/); assert.match(p.html(), /viejo no entra más al Portal/); assert.match(p.html(), /No dice cuál es el otro usuario/);
  assert.equal(p.pedido('nexo_unir_v1').length, 0, 'todavía no hizo nada');
  await p.toca('udejar:viejo'); assert.match(p.html(), /viejo puede seguir entrando al Portal/);
  await p.toca('unir');
  assert.deepEqual(p.pedido('nexo_unir_v1'), [{ p_queda: 'nuevo', p_viejos: [{ u: 'viejo', cerrar: false }] }]);
  const l = p.S.C.jugadores(YA); assert.deepEqual(l.map((j) => j.clave).sort(), ['nuevo', 'otro']);
  assert.equal(l.find((j) => j.clave === 'nuevo').total, 21000); assert.deepEqual(p.S.C.viejos('nuevo'), ['viejo']);
});

test('si se cambia cuál queda, se une al revés; y sin elegir dos usuarios que existan no se une nada', async () => {
  const p = await pagina({ ops: DOS, rpc: { nexo_unir_v1: { ok: false, motivo: 'BLOQUEADO', usuario: 'viejo' } } });
  await elegirDos(p, 'nuevo', 'nuevo'); assert.ok(!/¿Con qué usuario se queda/.test(p.html()));
  await elegirDos(p, 'viejo', 'nuevo'); await p.toca('uqueda:viejo'); await p.toca('unir');
  assert.equal(p.pedido('nexo_unir_v1')[0].p_queda, 'viejo'); assert.equal(p.pedido('nexo_unir_v1')[0].p_viejos[0].u, 'nuevo');
  assert.equal(p.S.C.jugadores(YA).length, 3, 'si el servidor no pudo, acá tampoco cambia');
  assert.match(p.html(), /bloquead/i);
});

// ── notificar a varios ──
const TEXTOS = [{ id: 1, titulo: 'Finde', texto: 'Hola {usuario}, hoy hay premios', por: 'Ana', en: new Date().toISOString() }, { id: 2, titulo: '', texto: 'Cargá cuando quieras', por: 'Beto', en: new Date().toISOString() }];
const gentes = (n) => Array.from({ length: n }, (_, i) => 'Jug' + String(i).padStart(3, '0'));
function envio(n, llega) {
  const us = gentes(n), env = us.map((u, i) => [u.toLowerCase(), 1 + (i % 2)]), fin = [], lista = [];
  const rpc = { nexo_textos_v1: { ok: true, textos: TEXTOS }, nexo_avisos_v1: () => ({ ok: true, aviso: lista.length ? 7 : null, avisos: lista, envios: fin.flatMap((f) => (f.p_si || []).map((u) => [u, 1, YA, 1])) }),
    nexo_avisar_v1: ({ p_prueba }) => { if (!p_prueba) lista.push({ id: 7, en: new Date().toISOString(), operador: 'ana', a: 'Todos', textos: TEXTOS, elegidos: n, llegaron: 0, no: 0, terminado: null }); return { ok: true, aviso: p_prueba ? undefined : 7, envios: env, fuera: { HOY: 2 }, textos: TEXTOS }; },
    nexo_avisar_fin_v1: (a) => { fin.push(a); return { ok: true }; } };
  const tandas = []; const nexo = { notificarVarios: async (l) => { tandas.push(l); return llega(l, tandas.length); } };
  return { ops: us.map((u, i) => [u, 1 + (i % 5), 1000]), gente: Object.fromEntries(us.map((u) => [u.toLowerCase(), { push: true }])), rpc, nexo, fin, tandas };
}
const hastaConfirmar = async (p) => { await p.toca('tab:notificar'); await p.toca('ava:TODOS'); await p.toca('avt:1'); await p.toca('avt:2'); await p.toca('avprobar'); };

test('una notificación a varios: primero se ve a quién le toca cada texto, y sólo sale al confirmar', async () => {
  const x = envio(45, (l) => ({ ok: true, llego: l.map((d) => d.usuario !== 'Jug003') })), p = await pagina(x);
  await hastaConfirmar(p);
  assert.match(p.html(), /Le va a llegar a 45/); assert.match(p.html(), /Quedan afuera 2 por haber recibido algo/); assert.equal(x.tandas.length, 0);
  await p.toca('avsi', 120);
  assert.deepEqual(x.tandas.map((l) => l.length), [20, 20, 5]);
  assert.deepEqual({ ...x.tandas[0][0] }, { usuario: 'Jug000', titulo: 'Finde', texto: 'Hola {usuario}, hoy hay premios' }, 'con el usuario como está escrito');
  assert.equal(x.tandas[0][1].texto, 'Cargá cuando quieras', 'a cada uno el texto que le tocó');
  assert.equal(x.fin.flatMap((f) => f.p_si).length, 44); assert.deepEqual([...x.fin.flatMap((f) => f.p_no)], ['jug003']); assert.equal(x.fin.at(-1).p_termino, true);
  assert.match(p.S.ult, /Les llegó a 44 y a 1 no/);
  assert.match(p.html(), /A 44 ya les llegó una hoy/); assert.match(p.html(), /Mandar a 1</, 'los que ya la recibieron no se ofrecen de nuevo');
});

test('si el servicio de notificaciones no contesta se para solo, y lo que no salió queda libre', async () => {
  const x = envio(200, (l) => ({ ok: true, llego: l.map(() => false) })), p = await pagina(x);
  await hastaConfirmar(p); await p.toca('avsi', 200);
  assert.equal(x.tandas.length, 3); assert.equal(x.fin.at(-1).p_termino, true); assert.equal(x.fin.flatMap((f) => f.p_no).length, 60);
  assert.match(p.S.ult, /no contesta/);
});

test('se puede parar mientras sale', async () => {
  let p = null; const x = envio(200, async (l, n) => { if (n === 2) await p.toca('avparar', 2); return { ok: true, llego: l.map(() => true) }; });
  p = await pagina(x); await hastaConfirmar(p); await p.toca('avsi', 200);
  assert.equal(x.tandas.length, 2); assert.equal(x.fin.at(-1).p_termino, true); assert.match(p.S.ult, /Se paró\. Les llegó a 40/);
});

test('los textos se escriben, se guardan y quedan marcados para mandar', async () => {
  const p = await pagina({ ops: DOS, rpc: { nexo_texto_guardar_v1: ({ p_titulo, p_texto }) => ({ ok: true, id: 3, textos: [{ id: 3, titulo: p_titulo, texto: p_texto, por: 'ana', en: new Date().toISOString() }] }) } });
  await p.toca('tab:notificar'); assert.match(p.html(), /Todavía no hay textos/);
  await p.toca('avedit:nuevo'); await p.escribe('avti', 'Hoy'); await p.escribe('avtx', 'Hola {usuario}'); await p.toca('avguardar');
  assert.deepEqual(p.pedido('nexo_texto_guardar_v1').map((a) => [a.p_titulo, a.p_texto]), [['Hoy', 'Hola {usuario}']]);
  assert.match(p.html(), /aria-checked="true"[^>]*data-a="avt:3"/);
});

// "faltaría identificar las billeteras con sus cuentas de chunior para saber cuál corresponde abrir"
test('en Confirmar, la billetera dice a nombre de quién está y se abre su celular; si no se sabe, se pregunta', async () => {
  const abiertas = [];
  const p = await pagina({ ops: DOS, rpc: { nexo_confirmar_v1: { ok: true, total: 1, nombres: [], cuentas: [{ usuario: 'nuevo', billetera: 'BILLETERA 2 MP', cuenta: 'a.b.mp', titular: 'Ana B', monto: 5000, en: new Date().toISOString(), estado: 'SIN' }] } },
    nexo: { billeteras: async () => [{ nombre: 'Billetera 2', chunior: 'Billetera 2 mp', titular: 'Pedro Ejemplo', alias: 'pedro.mp' }],
      abrirBilletera: async (...a) => { abiertas.push(a); return a[1] ? { ok: true, celular: 'Moto', app: 'Mercado Pago', aMano: true } : { ok: false, motivo: 'elegir', opciones: [{ serial: 's1', nombre: 'Moto', conectado: true }] }; } } });
  await p.toca('tab:confirmar'); assert.match(p.html(), /a nombre de Pedro Ejemplo/); assert.match(p.html(), /alias pedro\.mp/);
  await p.toca('bilabrir:'); assert.match(p.html(), /¿En qué celular está\?/);
  await p.toca('bilabrir:en|s1'); assert.match(p.html(), /Se abrió la pantalla de Moto\. Abrí Mercado Pago ahí/);
  assert.deepEqual(abiertas.map((a) => [a[0], a[1], a[2]]), [['BILLETERA 2 MP', '', false], ['BILLETERA 2 MP', 's1', false]]);
});
