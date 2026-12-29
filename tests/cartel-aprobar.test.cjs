'use strict';
// El cartel nuevo de Aprobar cargas y retiros (renderer/portal/cartel-aprobar.js, Juan 22/12).
//
// Retiro, en el orden real: la billetera viene preseleccionada, el operador copia la cuenta con el botón,
// transfiere, y recién ahí toca la billetera de la que salió la plata. Ese toque saca las fichas y anota todo.
// Las pruebas aprietan los botones tal como salen en pantalla (el onclick del HTML, en un contexto aparte),
// sin prompt(): todo lo que se escribe va por nodoPedirTexto.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const Cartel = require('../renderer/portal/cartel-aprobar.js');
const Cobro = require('../renderer/portal/cobro-cruce.js');
const VistaRetiro = require('../renderer/portal/withdrawals-view.js');
const EjecucionRetiro = require('../renderer/portal/withdrawals-execution.js');
const Rechazos = require('../renderer/portal/rejections.js');

const plata = v => '$ ' + Math.round(Math.abs(Number(v) || 0)).toLocaleString('es-AR');
const tick = async (n = 15) => { for(let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
const CBU = '0000003100000000000001';
const MP1 = { ID_BILLETERA: 'b1', NOMBRE_VISIBLE: 'MP 1', SALDO: 500000 };
const MP2 = { ID_BILLETERA: 'b2', NOMBRE_VISIBLE: 'MP 2', SALDO: 400000 };
const PROMO = { ID_BILLETERA: 'b9', NOMBRE_VISIBLE: 'PROMO bienvenida', SALDO: 900000 };

const RETIRO = (extra = {}) => Object.assign({ ID: 501, TIPO: 'RETIRO', USUARIO: 'jugador_prueba', MONTO_DECLARADO: 288000,
  DESTINO: 'Mercado Pago · alias.prueba.mp', CBU, TITULAR: 'Persona Prueba', ESTADO: 'PENDIENTE' }, extra);
const CARGA = (extra = {}) => Object.assign({ ID: 601, TIPO: 'CARGA', USUARIO: 'jugador_prueba', MONTO_DECLARADO: 5000,
  ID_BILLETERA: 'b1', BILLETERA_NOMBRE: 'MP 1', TITULAR: 'Persona Prueba',
  COMPROBANTE_URL: 'https://ejemplo.invalid/comprobante.jpg', ESTADO: 'PENDIENTE' }, extra);

function desHtml(s){
  return String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function botonesDe(html){
  return [...String(html).matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, texto]) => {
    const at = {};
    for(const [, k, v] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) at[k] = desHtml(v);
    const disabled = /\sdisabled(?=[\s>]|$)/.test(attrs);
    return { texto: desHtml(texto.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim(), onclick: at.onclick, at, disabled,
             el: { disabled, getAttribute: k => (k in at ? at[k] : null) } };
  });
}
function documento(){
  const hijos = [];
  const estilo = () => {
    const st = {};
    Object.defineProperty(st, 'cssText', { set(v){ const m = /display:\s*([^;]+)/.exec(v); if(m) st.display = m[1].trim(); }, get(){ return ''; } });
    return st;
  };
  return {
    activeElement: null,
    body: { appendChild(e){ hijos.push(e); return e; } },
    createElement(tag){
      const at = {};
      return { tagName: String(tag).toUpperCase(), id: '', innerHTML: '', style: estilo(), dataset: {},
        setAttribute(k, v){ at[k] = String(v); }, getAttribute(k){ return k in at ? at[k] : null; },
        addEventListener(){}, querySelector(){ return null; }, contains(){ return false; } };
    },
    getElementById(id){ return hijos.find(e => e.id === id) || null; }
  };
}

function armar(o = {}){
  const hecho = { ejecutar: [], partes: [], rechazos: [], anotar: [], rechazoCuenta: [], copiar: [], toasts: [], textos: [],
                  rpc: [], anterior: [], decidir: [], avisos: [], lecturas: 0 };
  const billeteras = o.billeteras || [MP1, MP2, PROMO];
  const almacen = new Map(Object.entries(o.almacen || {}));
  const textos = (o.textos || []).slice();
  const ctx = vm.createContext({});
  Object.assign(ctx, {
    PANEL_DATA_SECRET: 's',
    // El cartel de siempre (operation-modal.js), que el nuevo guarda para "Ver el cartel anterior".
    abrirModalPortalSolicitud: id => { hecho.anterior.push(['abrir', String(id)]); },
    v154pCrearJobSolicitud: id => { hecho.anterior.push(['crear', String(id)]); },
    cerrarPortalJobModal: () => { hecho.anterior.push(['cerrar']); },
    fichasRepintarAbiertos: () => {},
    revisarFichasRetiro: async () => { hecho.lecturas++; return (o.fichas === undefined ? { confiable: true, saldo: 300000, ts: Date.now() } : o.fichas); },
    nodoCobroCruce: async () => ({ ok: true, contract: 'nodo.cobro.v1', casos: o.casos || [], cuentas: [CBU] }),
    NodoCobroCruce: Cobro,
    nodoCobroAnotar: async (...a) => { hecho.anotar.push(a); return { ok: true, alerta: !a[3] }; },
    nodoCobroRechazarRetiro: async (...a) => { hecho.rechazoCuenta.push(a); return { ok: true, anotado: true }; },
    nodoRetiroPagarCon: async (...a) => { hecho.partes.push(a); return { ok: true }; },
    v154pRechazarConMotivo: async (...a) => { hecho.rechazos.push(a); return { ok: !o.rechazoFalla }; },
    v154pRechazarSolicitud: id => hecho.anterior.push(['rechazar', String(id)]),
    portalCopiarCbu: btn => hecho.copiar.push(btn.getAttribute('data-valor')),
    nodoPedirTexto: async op => { hecho.textos.push(op); const r = textos.shift(); return r === undefined ? null : r; },
    avisarJugadorEnChat: async (...a) => { hecho.avisos.push(a); return { ok: true }; },
    _retiroParcialSigueAbierto: s => !!(o.parcial && String(s.ID) === String(o.parcial.id)),
    _retiroParcialInfo: () => (o.parcial ? o.parcial.info : null),
    prompt: () => { throw new Error('prompt() no se usa en NODO'); }
  }, o.ctx || {});
  const doc = documento();
  const deps = {
    window: ctx, document: doc,
    V154P: { solicitudes: o.solicitudes || [RETIRO()] },
    billeteras,
    localStorage: { getItem: k => (almacen.has(k) ? almacen.get(k) : null), setItem: (k, v) => almacen.set(k, String(v)), removeItem: k => almacen.delete(k) },
    money: plata,
    toast: (m, t) => hecho.toasts.push({ m: String(m), t }),
    setTimeout: () => 0,
    pcOperativa: 'P1',
    supabaseClient: { rpc: async (fn, p) => { hecho.rpc.push({ fn, p }); return (o.rpc && o.rpc[fn]) ? { data: o.rpc[fn] } : { data: null }; } },
    cargarBilleteras: async () => {},
    cargarSolicitudesPortal: async () => {},
    cerrarExpedienteSolicitud: () => {},
    portalBilleteraPreferida: s => billeteras.find(b => b.ID_BILLETERA === (s.ID_BILLETERA || o.pref || 'b1')) || null,
    portalParseMonto: v => Number(String(v).replace(/[^\d]/g, '')) || 0,
    getBilleraLanding: () => billeteras.find(b => b.ID_BILLETERA === (o.landing || 'b1')) || null,
    verificarRetiro24h: async () => (o.r24 || { bloqueado: false }),
    confirmarRetiroDuplicado: async c => { hecho.decidir.push(c); return o.decide24 !== undefined ? o.decide24 : true; },
    ejecutarSolicitudPortalSimple: async c => { hecho.ejecutar.push(c); },
    _historialData: o.historial || []
  };
  const creado = Cartel.create(deps);
  Object.assign(ctx, creado.globals);
  const cartel = () => doc.getElementById('nodoCartel');
  const html = () => (cartel() ? cartel().innerHTML : '');
  const abierto = () => !!(cartel() && cartel().style.display !== 'none');
  const botones = () => botonesDe(html());
  const boton = re => botones().find(b => re.test(b.texto));
  async function apretar(b){
    assert.ok(b, 'está el botón');
    assert.ok(!b.disabled, 'el botón no está apagado: ' + b.texto);
    ctx.__el = b.el;
    await vm.runInContext('(function(){ return ' + b.onclick + '; }).call(__el)', ctx);
    await tick();
  }
  async function abrir(id){ await ctx.abrirModalPortalSolicitud(id); await tick(); }
  return { ctx, deps, doc, hecho, html, abierto, botones, boton, apretar, abrir, almacen };
}
const pagos = h => h.botones().filter(b => b.at['data-a'] === 'pagar');

// ── lo que no depende de la pantalla ─────────────────────────────────────────────────────────────

test('retiro: la preseleccionada que alcanza va primero, en verde, y paga de una', () => {
  const p = Cartel.planRetiro({ billeteras: [MP1, MP2, PROMO], prefId: 'b1', falta: 288000 });
  assert.equal(p.botones[0].bid, 'b1');
  assert.equal(p.botones[0].primera, true);
  assert.equal(p.botones[0].pre, true);
  assert.equal(p.botones[0].tono, 'verde');
  assert.equal(p.botones[0].ruta, 'simple');
  assert.equal(p.botones[0].paga, 288000);
  assert.equal(p.ningunaCubre, false);
  assert.ok(!p.botones.concat(p.mas).some(f => f.bid === 'b9'), 'las de promo no son billeteras de pago');
});

test('retiro: si la preseleccionada no alcanza va primero la que alcanza, y la otra paga una parte', () => {
  const p = Cartel.planRetiro({ billeteras: [Object.assign({}, MP1, { SALDO: 100000 }), Object.assign({}, MP2, { SALDO: 300000 })], prefId: 'b1', falta: 288000 });
  assert.deepEqual(p.botones.map(f => f.bid), ['b2', 'b1']);
  assert.equal(p.botones[0].tono, 'verde');
  assert.equal(p.botones[0].ruta, 'simple');
  const pre = p.botones[1];
  assert.equal(pre.pre, true);
  assert.equal(pre.tono, 'ambar');
  assert.equal(pre.paga, 100000);
  assert.equal(pre.queda, 188000);
  assert.equal(pre.ruta, 'partes', 'una parte va por el pago por partes');
});

test('retiro: si ninguna alcanza, son tres por saldo y cada una paga lo que tiene', () => {
  const bs = [Object.assign({}, MP1, { SALDO: 100000 }), Object.assign({}, MP2, { SALDO: 150000 }),
              { ID_BILLETERA: 'b3', NOMBRE_VISIBLE: 'MP 3', SALDO: 50000.7 }, { ID_BILLETERA: 'b4', NOMBRE_VISIBLE: 'MP 4', SALDO: 20000 }];
  const p = Cartel.planRetiro({ billeteras: bs, prefId: 'b1', falta: 288000 });
  assert.equal(p.ningunaCubre, true);
  assert.deepEqual(p.botones.map(f => f.bid), ['b1', 'b2', 'b3']);
  assert.ok(p.botones.every(f => f.tono === 'ambar' && f.ruta === 'partes'));
  assert.equal(p.botones[2].paga, 50000, 'el saldo entero, sin centavos');
  assert.deepEqual(p.mas.map(f => f.bid), ['b4']);
});

test('retiro: con un parcial en curso hasta la que alcanza va por partes; sin monto no hay botones', () => {
  const p = Cartel.planRetiro({ billeteras: [MP1], prefId: 'b1', falta: 188000, enParcial: true });
  assert.equal(p.botones[0].cubre, true);
  assert.equal(p.botones[0].ruta, 'partes');
  assert.deepEqual(Cartel.planRetiro({ billeteras: [MP1], prefId: 'b1', falta: 0 }).botones, []);
});

test('carga: la del pedido va primero; con alerta en ámbar; al lado la activa o donde cargó antes', () => {
  const lista = [MP1, MP2, PROMO];
  let p = Cartel.planCarga({ billeteras: lista, prefId: 'b1' });
  assert.equal(p.botones[0].bid, 'b1');
  assert.equal(p.botones[0].tono, 'verde');
  assert.deepEqual(p.otras.map(b => b.bid), ['b2']);
  p = Cartel.planCarga({ billeteras: lista, prefId: 'b1', alerta: 'dup' });
  assert.equal(p.botones[0].tono, 'ambar');
  p = Cartel.planCarga({ billeteras: lista, prefId: 'b1', landingId: 'b2', vieja: true });
  assert.equal(p.botones[1].bid, 'b2');
  assert.equal(p.botones[1].porque, 'activa');
  p = Cartel.planCarga({ billeteras: lista, prefId: 'b1', previa: { bid: 'b2', veces: 3 } });
  assert.equal(p.botones[1].porque, 'previa');
  assert.equal(p.botones[1].veces, 3);
  p = Cartel.planCarga({ billeteras: lista, prefId: 'b1', previa: { bid: 'b1', veces: 2 } });
  assert.equal(p.botones.length, 1, 'si cargó antes en la misma, no se repite');
});

test('dónde cargó antes, la cuenta de a cuatro y las barras de la cuenta', () => {
  const h = [
    { usuario: 'Jugador_Prueba', tipo: 'CARGA', estado: 'OK', billetera_id: 'b2', created_at: '2026-12-20T10:00:00Z' },
    { usuario: 'jugador_prueba', tipo: 'CARGA', estado: 'OK', billetera_id: 'b2', created_at: '2026-12-19T10:00:00Z' },
    { usuario: 'jugador_prueba', tipo: 'CARGA', estado: 'OK', billetera_id: 'b1', created_at: '2026-12-18T10:00:00Z' },
    { usuario: 'jugador_prueba', tipo: 'RETIRO', estado: 'OK', billetera_id: 'b1', created_at: '2026-12-21T10:00:00Z' }
  ];
  assert.deepEqual(Cartel.cargaPrevia(h, 'jugador_prueba'), { bid: 'b2', veces: 2 });
  assert.equal(Cartel.cargaPrevia([], 'jugador_prueba'), null);
  assert.equal(Cartel.cuentaLegible(CBU), '0000 0031 0000 0000 0000 01');
  assert.equal(Cartel.cuentaLegible('alias.prueba.mp'), 'alias.prueba.mp');
  const g = Cartel.barras([
    { usuario: 'antes', primera: '2026-09-01T00:00:00Z', ultima: '2026-10-01T00:00:00Z', veces: 4 },
    { usuario: 'a_la_vez', primera: '2026-10-15T00:00:00Z', ultima: '2026-12-20T00:00:00Z', veces: 2 },
    { usuario: 'jugador_prueba', primera: '2026-11-01T00:00:00Z', ultima: '2026-12-21T00:00:00Z', veces: 6, es_este: true }
  ], Date.parse('2026-12-22T00:00:00Z'));
  const color = n => g.filas.find(f => f.usuario === n).color;
  assert.equal(color('jugador_prueba'), '#fb923c', 'este, en naranja');
  assert.equal(color('a_la_vez'), '#f87171', 'siguió cobrando después de que empezó este: rojo');
  assert.equal(color('antes'), '#64748b', 'cobró antes y paró: gris');
});

// ── retiro en pantalla ───────────────────────────────────────────────────────────────────────────

test('R0: se copia la cuenta con el botón y el toque en la billetera manda el pago de siempre', async () => {
  const h = armar();
  await h.abrir(501);
  assert.ok(h.abierto(), 'se abre el cartel nuevo');
  assert.deepEqual(h.hecho.anterior.filter(x => x[0] === 'abrir'), [], 'no abre el de siempre');
  assert.ok(!/PROMO/.test(h.html()), 'la de promo no aparece');
  const ps = pagos(h);
  assert.equal(ps[0].at['data-b'], 'b1');
  assert.equal(ps[0].at['data-m'], '288000');
  assert.match(ps[0].texto, /MP 1 · \$ 288\.000/);
  assert.deepEqual(h.hecho.ejecutar, [], 'abrir no paga nada');

  await h.apretar(h.boton(/Copiar CBU/));
  assert.deepEqual(h.hecho.copiar, [CBU], 'copia la cuenta entera');
  assert.deepEqual(h.hecho.ejecutar, [], 'copiar no paga');

  await h.apretar(pagos(h)[0]);
  assert.equal(h.hecho.ejecutar.length, 1);
  const c = h.hecho.ejecutar[0];
  assert.equal(c.tipo, 'RETIRO');
  assert.equal(c.bilId, 'b1');
  assert.equal(c.montoAprobado, 288000);
  assert.equal(c.obs, '', 'nada interno en el mensaje al jugador');
  assert.equal(c.cobroRevisado, true, 'la cuenta ya se revisó en el cartel');
  assert.equal(c.r24Revisado, false);
  assert.equal(c.notaCobro, '');
  assert.ok(!h.abierto(), 'se cierra: queda en la cola');
});

test('R3: la preseleccionada que no alcanza paga lo que tiene por el pago por partes, con las fichas recién leídas', async () => {
  const h = armar({ billeteras: [Object.assign({}, MP1, { SALDO: 100000 }), Object.assign({}, MP2, { SALDO: 300000 })] });
  await h.abrir(501);
  const ps = pagos(h);
  assert.equal(ps[0].at['data-b'], 'b2', 'primero la que alcanza');
  const parte = ps.find(b => b.at['data-b'] === 'b1');
  assert.match(parte.texto, /MP 1 · \$ 100\.000/);
  assert.match(parte.texto, /quedan \$ 188\.000 pendientes/);
  await h.apretar(parte);
  assert.deepEqual(h.hecho.ejecutar, [], 'una parte no va por el pago de siempre');
  assert.equal(h.hecho.partes.length, 1);
  const [id, lista, op] = h.hecho.partes[0];
  assert.equal(id, '501');
  assert.deepEqual(lista, [{ bid: 'b1', monto: 100000 }]);
  assert.equal(op.saldo, 300000, 'las fichas que leyó el cartel');
  assert.equal(op.notaInterna, '');
  assert.equal(typeof op.alVolver, 'function');
});

test('R0 con el botón viejo en pantalla: si cambió el saldo, no paga otro monto', async () => {
  const h = armar();
  await h.abrir(501);
  const viejo = pagos(h)[0];
  h.deps.billeteras[0] = Object.assign({}, MP1, { SALDO: 100000 });
  await h.apretar(viejo);
  assert.deepEqual(h.hecho.ejecutar, []);
  assert.deepEqual(h.hecho.partes, []);
  assert.ok(h.hecho.toasts.some(t => /Cambió el saldo/.test(t.m)));
});

test('parcial en curso: la billetera paga lo que falta, por partes', async () => {
  const h = armar({ parcial: { id: 501, info: { total: 288000, pagado: 100000, restante: 188000, discrepa: false } } });
  await h.abrir(501);
  const p = pagos(h)[0];
  assert.match(p.texto, /lo que falta \$ 188\.000/);
  await h.apretar(p);
  assert.deepEqual(h.hecho.partes[0][1], [{ bid: 'b1', monto: 188000 }]);
  assert.deepEqual(h.hecho.ejecutar, []);
});

test('R6: si las fichas no alcanzan no hay billeteras; se rechaza con el motivo de siempre', async () => {
  const h = armar({ fichas: { confiable: true, saldo: 1000, ts: Date.now() } });
  await h.abrir(501);
  assert.deepEqual(pagos(h), [], 'no hay con qué pagar');
  await h.apretar(h.boton(/Rechazar · las fichas no alcanzan/));
  assert.deepEqual(h.hecho.rechazos, [['501', 'Las fichas de tu usuario no alcanzan para ese monto.']]);
  assert.ok(!h.abierto());
});

test('R6: el motivo va con las fichas que se leyeron, y "Le llega" es exactamente lo que recibe', async () => {
  const textos = Rechazos.create({ window: { nodoMinimoRetiro: () => 5000 } }).globals;
  const h = armar({ fichas: { confiable: true, saldo: 1000, ts: Date.now() }, ctx: { nodoMotivoFichas: textos.nodoMotivoFichas, nodoAvisoRechazo: textos.nodoAvisoRechazo } });
  await h.abrir(501);
  const motivo = 'Revisamos tu usuario jugador_prueba y tiene 1.000 fichas. El retiro mínimo es de $5.000. Si en el juego entraste con otro usuario, las fichas están en ese.';
  assert.ok(h.html().includes('No pudimos pagar tu retiro de $288.000.')); assert.ok(h.html().includes(motivo));
  await h.apretar(h.boton(/Rechazar · las fichas no alcanzan/));
  assert.deepEqual(h.hecho.rechazos, [['501', motivo]]);
});

test('si el rechazo no se pudo guardar, el cartel queda abierto', async () => {
  const h = armar({ fichas: { confiable: true, saldo: 1000, ts: Date.now() }, rechazoFalla: true });
  await h.abrir(501);
  await h.apretar(h.boton(/Rechazar · las fichas no alcanzan/));
  assert.ok(h.abierto());
});

const OTRO = { tipo: 'CUENTA', otro: 'otro_usuario', oficina: 'P2', cuenta: CBU, veces: 3, revisado: null };

test('la cuenta cobró con otro usuario: se ve antes de transferir, y la nota viaja con el pago', async () => {
  const h = armar({ casos: [OTRO], textos: ['Es el hermano, lo confirmó la encargada'],
    rpc: { nodo_cobro_cuenta_v1: { ok: true, contract: 'nodo.cobro.cuenta.v1', usuarios: [], notas: [] } } });
  await h.abrir(501);
  assert.match(h.html(), /Ya transferí igual con/);
  assert.ok(h.boton(/Rechazar el retiro · la cuenta es de otro usuario/));
  const linea = h.hecho.rpc.find(r => r.fn === 'nodo_cobro_cuenta_v1');
  assert.ok(linea, 'pide cuándo cobró cada uno a esta cuenta');
  assert.deepEqual(linea.p.p_cuentas, [CBU]);

  await h.apretar(h.boton(/Nota nueva/));
  assert.equal(h.hecho.textos.length, 1, 'la nota se escribe en NODO');
  assert.match(h.html(), /Es el hermano/);

  await h.apretar(pagos(h)[0]);
  assert.equal(h.hecho.anotar.length, 1, 'queda anotado en la cuenta');
  const [u, rojos, decision, nota] = h.hecho.anotar[0];
  assert.equal(u, 'jugador_prueba');
  assert.equal(rojos[0].otro, 'otro_usuario');
  assert.equal(decision, 'PAGADO');
  assert.equal(nota, 'Es el hermano, lo confirmó la encargada');
  const c = h.hecho.ejecutar[0];
  assert.equal(c.notaCobro, 'Pagado igual: Es el hermano, lo confirmó la encargada (cuenta/titular de otro_usuario)');
  assert.equal(c.obs, '', 'la nota no va al jugador');
});

test('pagar igual sin nota también se anota, como alerta', async () => {
  const h = armar({ casos: [OTRO] });
  await h.abrir(501);
  await h.apretar(h.boton(/Nota nueva/));   // cancela la capa: no cambia nada
  await h.apretar(pagos(h)[0]);
  assert.equal(h.hecho.anotar[0][3], '');
  assert.equal(h.hecho.ejecutar[0].notaCobro, '⚠ Pagado igual SIN MOTIVO (cuenta/titular de otro_usuario)');
});

test('rechazar por la cuenta lleva la nota y no paga', async () => {
  const h = armar({ casos: [OTRO], textos: ['No es la misma persona'] });
  await h.abrir(501);
  await h.apretar(h.boton(/Nota nueva/));
  await h.apretar(h.boton(/Rechazar el retiro · la cuenta es de otro usuario/));
  assert.equal(h.hecho.rechazoCuenta.length, 1);
  const [info, rojos, nota] = h.hecho.rechazoCuenta[0];
  assert.deepEqual(info, { id: '501', usuario: 'jugador_prueba', monto: 288000 });
  assert.equal(rojos[0].tipo, 'CUENTA');
  assert.equal(nota, 'No es la misma persona');
  assert.deepEqual(h.hecho.ejecutar, []);
  assert.ok(!h.abierto());
});

test('24 h: las billeteras aparecen después de decidir, y al pagar no se vuelve a preguntar', async () => {
  const r24 = { bloqueado: true, origen: 'MISMA_PERSONA', historial_id: 9,
                mensaje: 'Retiro cada 24 hs: ya cobraste hoy. Podés volver a pedir mañana a las 10:00.' };
  const h = armar({ r24 });
  await h.abrir(501);
  assert.deepEqual(pagos(h), []);
  assert.ok(h.boton(/Rechazar · ya cobró en 24 h/));
  await h.apretar(h.boton(/Ver y decidir/));
  assert.equal(h.hecho.decidir.length, 1);
  assert.ok(pagos(h).length > 0, 'decidido: ya se puede pagar');
  await h.apretar(pagos(h)[0]);
  assert.equal(h.hecho.ejecutar[0].r24Revisado, true);
});

test('24 h: el rechazo le dice al jugador cuándo puede volver a pedir, sin lo que es para el operador', async () => {
  const h = armar({ r24: { bloqueado: true, origen: 'BLACKLIST', historial_id: 9, mensaje: 'jugador_prueba está en la blacklist hasta…',
                           proximoRetiro: '2026-12-23T13:00:00Z' } });
  await h.abrir(501);
  await h.apretar(h.boton(/Rechazar · ya cobró en 24 h/));
  const motivo = h.hecho.rechazos[0][1];
  assert.match(motivo, /^Se puede retirar una vez cada 24 horas\. Podés volver a pedir /);
  assert.ok(!/blacklist/i.test(motivo));
});

test('el rechazo rápido usa el texto de siempre', async () => {
  const h = armar();
  await h.abrir(501);
  await h.apretar(h.boton(/^Rechazar ▾$/));
  await h.apretar(h.boton(/^Titular no coincide$/));
  assert.deepEqual(h.hecho.rechazos, [['501', 'El titular de la cuenta donde cobrás no coincide. Escribinos por el chat.']]);
});

test('el cartel anterior queda a un toque, y se vuelve al nuevo', async () => {
  const h = armar();
  await h.abrir(501);
  await h.apretar(h.boton(/Ver el cartel anterior/));
  assert.equal(h.almacen.get('nodo_cartel_aprobar'), 'anterior', 'queda elegido en esta PC');
  assert.ok(!h.abierto());
  assert.deepEqual(h.hecho.anterior.filter(x => x[0] === 'abrir'), [['abrir', '501']], 'abre el mismo pedido en el de siempre');
  await h.abrir(501);
  assert.equal(h.hecho.anterior.filter(x => x[0] === 'abrir').length, 2, 'Aprobar abre el de siempre');
  assert.equal(h.ctx.nodoCartelChatHtml(RETIRO(), 'jugador_prueba', {}), '', 'y el chat muestra su tarjeta de siempre');
  await h.ctx.nodoCartelVista('nuevo');
  await tick();
  assert.equal(h.almacen.has('nodo_cartel_aprobar'), false);
});

test('la tarjeta del chat no maneja Agentes: sin una lectura de fichas, se abre el cartel', async () => {
  const h = armar();
  h.ctx.nodoCartelChatHtml(RETIRO(), 'jugador_prueba', {});
  await tick();
  const tarjeta = h.ctx.nodoCartelChatHtml(RETIRO(), 'jugador_prueba', {});
  assert.equal(h.hecho.lecturas, 0, 'no lee las fichas desde el chat');
  assert.match(tarjeta, /Fichas sin leer/);
  assert.ok(!botonesDe(tarjeta).some(b => b.at['data-a'] === 'pagar'), 'sin fichas leídas no se paga desde el chat');
  await h.abrir(501);
  assert.equal(h.hecho.lecturas, 1, 'al abrir el cartel sí se leen');
});

test('la tarjeta del chat: con todo revisado, la billetera paga desde el chat', async () => {
  const h = armar({ ctx: { _retiroSaldoCheck: { jugador_prueba: { confiable: true, saldo: 300000, ts: Date.now() - 60000 } } } });
  h.ctx.nodoCartelChatHtml(RETIRO(), 'jugador_prueba', {});
  await tick();
  const tarjeta = h.ctx.nodoCartelChatHtml(RETIRO(), 'jugador_prueba', { toggle: 'window.nodoToggleSolBanner("x","y")' });
  assert.match(tarjeta, /nodo-cartel-chat/);
  assert.match(tarjeta, /Ya transferí con/);
  const bs = botonesDe(tarjeta);
  assert.ok(bs.some(b => /Copiar CBU/.test(b.texto)));
  assert.ok(bs.some(b => /Detalle/.test(b.texto)), 'el detalle de siempre sigue a mano');
  const p = bs.find(b => b.at['data-a'] === 'pagar');
  h.ctx.__el = p.el;
  await vm.runInContext('(function(){ return ' + p.onclick + '; }).call(__el)', h.ctx);
  await tick();
  assert.equal(h.hecho.ejecutar[0].bilId, 'b1');
});

// ── carga ──────────────────────────────────────────────────────────────────────────────────────

test('carga: un toque en la billetera donde entró acredita lo pedido', async () => {
  const h = armar({ solicitudes: [CARGA()] });
  await h.abrir(601);
  const b = h.botones().find(x => x.at['data-a'] === 'acreditar');
  assert.match(b.texto, /MP 1 · acreditar \$ 5\.000/);
  await h.apretar(b);
  const c = h.hecho.ejecutar[0];
  assert.equal(c.tipo, 'CARGA');
  assert.equal(c.bilId, 'b1');
  assert.equal(c.montoAprobado, 5000);
  assert.equal(c.obs, '');
  assert.equal(c.bonoAplicar, false);
});

test('carga: otro monto se escribe en NODO y queda anotado', async () => {
  const h = armar({ solicitudes: [CARGA()], textos: ['6000'] });
  await h.abrir(601);
  await h.apretar(h.botones().find(x => x.at['data-a'] === 'monto'));
  assert.equal(h.hecho.textos.length, 1);
  await h.apretar(h.botones().find(x => x.at['data-a'] === 'acreditar'));
  const c = h.hecho.ejecutar[0];
  assert.equal(c.montoAprobado, 6000);
  assert.equal(c.obs, 'Monto corregido: pidió $ 5.000 · entró $ 6.000');
});

test('carga repetida en el momento: Enter no acredita (el foco no queda en la billetera) y se rechaza de un toque', async () => {
  const h = armar({ solicitudes: [CARGA()], ctx: { _nodoMontoYaProcesado: () => ({ ts: Date.now() - 3 * 60000, hora: '10:12', cerca: true, veces: 1, monto: 5000, operador: 'opera2', billetera: 'MP 1' }) } });
  await h.abrir(601);
  const b = h.botones().find(x => x.at['data-a'] === 'acreditar');
  assert.match(b.texto, /acreditar igual/);
  assert.notEqual(b.at['data-k'], 'acreditar-primera');
  await h.apretar(h.boton(/Rechazar: repetido/));
  assert.deepEqual(h.hecho.rechazos, [['601', 'Comprobante repetido / ya usado.']]);
});

// Juan, 26/12: "explica que PUEDE ser una vieja pero sin imposibilitar".
test('carga igual de hace horas: es un dato, dice qué mirar y el botón queda como siempre', async () => {
  const hace8 = Date.now() - 8 * 3600000;
  const h = armar({ solicitudes: [CARGA()], ctx: { _nodoMontoYaProcesado: () => ({ ts: hace8, hora: '00:53', cerca: false, misma: false, veces: 1, monto: 5000, operador: 'opera2', billetera: 'MP 1' }) } });
  await h.abrir(601);
  const b = h.botones().find(x => x.at['data-a'] === 'acreditar');
  assert.match(b.texto, /MP 1 · acreditar \$ 5\.000/);
  assert.doesNotMatch(b.texto, /igual/);
  assert.equal(b.at['data-k'], 'acreditar-primera', 'el foco va al botón, como en cualquier carga');
  assert.equal(h.boton(/Rechazar: repetido/), undefined);
  assert.match(h.html(), /Se le acreditó otra de \$ 5\.000 (ayer )?a las \d\d:\d\d/);
  assert.match(h.html(), /hace 8 h, en MP 1\. Puede ser la misma transferencia: fijate la hora en la billetera\./);
  assert.doesNotMatch(h.html(), /a\. ?m\.|p\. ?m\./, 'la hora va en 24 h');
  await h.apretar(b);
  assert.equal(h.hecho.ejecutar.length, 1);
});

test('el que siempre transfiere el mismo monto: se dice cuántas van, sin frenar', async () => {
  const h = armar({ solicitudes: [CARGA()], ctx: { _nodoMontoYaProcesado: () => ({ ts: Date.now() - 2 * 3600000, hora: '10:00', cerca: false, veces: 4, monto: 5000, billetera: 'MP 1' }) } });
  await h.abrir(601);
  assert.match(h.html(), /Cargó \$ 5\.000 4 veces en 12 h/);
  assert.match(h.html(), /Fijate que la transferencia sea nueva/);
  assert.equal(h.boton(/Rechazar: repetido/), undefined);
});

test('si otro turno le rechazó una igual, se ve quién, cuándo y por qué', async () => {
  const hace8 = new Date(Date.now() - 8 * 3600000).toISOString();
  const abrir = async (rechazadas, dup) => {
    const h = armar({ solicitudes: [CARGA()], ctx: { nodoNexo: () => ({ nexo: true }), nodoNexoPedir: async fn => (fn === 'nexo_cartel_v1' ? { ok: true, rechazadas } : null), _nodoMontoYaProcesado: () => dup || null } });
    await h.abrir(601); await tick(); return h;
  };
  const r = { id: 590, en: hace8, monto: 5000, por: 'opera3', motivo: 'Todavía no vimos la transferencia.' };
  let h = await abrir([r]);
  assert.match(h.html(), /opera3 le rechazó una igual/);
  assert.match(h.html(), /hace 8 h\. Puede ser la misma transferencia/);
  assert.equal(h.boton(/Rechazar: repetido/), undefined, 'avisa, no imposibilita');
  h = await abrir([Object.assign({}, r, { monto: 7000 })]);
  assert.doesNotMatch(h.html(), /le rechazó una igual/, 'otro monto no dice nada');
  h = await abrir([Object.assign({}, r, { id: 601 })]);
  assert.doesNotMatch(h.html(), /le rechazó una igual/, 'no se cuenta a sí misma');
  // Después del rechazo se le acreditó una igual: manda lo último que pasó.
  h = await abrir([r], { ts: Date.now() - 3600000, cerca: false, veces: 1, monto: 5000, billetera: 'MP 1' });
  assert.match(h.html(), /Se le acreditó otra de/);
  assert.doesNotMatch(h.html(), /le rechazó una igual/);
});

// Juan, 26/12: "hasta 2 min en revisar todo antes de permitir aceptar una carga a la cola".
test('el cartel abre con lo que hay: no espera las billeteras, el bono ni el servidor para dejar acreditar', async () => {
  const nunca = () => new Promise(() => {});
  const h = armar({ solicitudes: [CARGA()], ctx: { nodoPromoSabida: () => null, nodoPromoDe: nunca, nodoNexo: () => ({ nexo: true }), nodoNexoPedir: nunca } });
  h.deps.cargarBilleteras = nunca; h.deps.supabaseClient.rpc = nunca;
  await h.abrir(601);
  const b = h.botones().find(x => x.at['data-a'] === 'acreditar');
  assert.ok(b && !b.disabled, 'el botón ya se puede apretar');
  assert.match(h.html(), /Viendo si le toca el bono de primer ingreso\. Podés acreditar igual\./);
  await h.apretar(b);
  const c = h.hecho.ejecutar[0];
  assert.equal(c.bonoAplicar, false);
  assert.equal(typeof c.promoPendiente.then, 'function', 'el bono se resuelve en la cola');
});

test('si ya se sabe que no le toca el bono, no se pregunta ni se dibuja nada', async () => {
  let pregunto = 0;
  const h = armar({ solicitudes: [CARGA()], ctx: { nodoPromoSabida: () => ({ estado: 'no', ya: true }), nodoPromoDe: async () => { pregunto++; return { estado: 'no' }; } } });
  await h.abrir(601);
  assert.equal(pregunto, 0);
  assert.doesNotMatch(h.html(), /[Bb]ono/);
  await h.apretar(h.botones().find(x => x.at['data-a'] === 'acreditar'));
  assert.equal(h.hecho.ejecutar[0].promoPendiente, null);
});

test('tarjeta del chat: si la foto dice otro monto, ese monto acredita de un toque', async () => {
  const h = armar({ solicitudes: [CARGA()] });
  const sol = CARGA();
  const o = { foto: 'https://ejemplo.invalid/comprobante.jpg', ocr: { monto: 6000 } };
  h.ctx.nodoCartelChatHtml(sol, 'jugador_prueba', o);
  await tick();
  const p = botonesDe(h.ctx.nodoCartelChatHtml(sol, 'jugador_prueba', o)).find(b => b.at['data-a'] === 'acreditar-con');
  assert.match(p.texto, /MP 1 · \$ 6\.000/);
  h.ctx.__el = p.el;
  await vm.runInContext('(function(){ return ' + p.onclick + '; }).call(__el)', h.ctx);
  await tick();
  assert.equal(h.hecho.ejecutar.length, 1, 'un solo toque');
  assert.equal(h.hecho.ejecutar[0].montoAprobado, 6000);
  assert.equal(h.hecho.ejecutar[0].obs, 'Monto corregido: pidió $ 5.000 · entró $ 6.000');
});

// ── lo que el cartel usa de los otros módulos ────────────────────────────────────────────────────

test('pago por partes sin ventana: el motor del Parcial recibe lo elegido y vuelve al cartel si no se pagó', async () => {
  const s = RETIRO();
  const withdrawalState = { current: null };
  let visto = null;
  const deps = { V154P: { solicitudes: [s] }, withdrawalState, toast: () => {}, billeteras: [MP1, MP2],
    document: { getElementById: () => null },
    window: { V154P: { solicitudes: [s] }, _rv2Aprobar: async () => { visto = withdrawalState.current; } } };
  const m = VistaRetiro.create(deps);
  let vuelta = 0;
  const r = await m.globals.nodoRetiroPagarCon(501, [{ bid: 'b1', monto: 100000 }], { notaInterna: 'Pagado igual: x', saldo: 300000, alVolver: () => { vuelta++; } });
  assert.deepEqual(r, { ok: true });
  assert.equal(visto.sinVentana, true);
  assert.equal(visto.modoParcial, true);
  assert.deepEqual(visto.sel, { b1: true });
  assert.deepEqual(visto.montos, { b1: 100000 });
  assert.equal(visto.saldoReal, 300000);
  assert.equal(visto.notaInterna, 'Pagado igual: x');
  assert.equal(withdrawalState.current, null, 'no queda nada colgado');
  // Si Agentes dijo que no, el motor "vuelve a mostrar la ventana": sin ventana, vuelve el cartel.
  withdrawalState.current = visto;
  m._rv2Render();
  assert.equal(vuelta, 1);
  assert.equal(withdrawalState.current, null);
});

test('pago por partes sin ventana: la nota va a las notas del historial y nunca al jugador', async () => {
  const hecho = { historial: [], chat: [] };
  const st = { id: 501, usuario: 'jugador_prueba', objetivo: 288000, totalReal: 288000, yaPagado: 0, declarado: 288000,
               saldoReal: 300000, sel: { b1: true }, montos: { b1: 100000 }, hechas: {}, modoParcial: true,
               sinVentana: true, notaInterna: 'Pagado igual: es el hermano' };
  const bil = { ID_BILLETERA: 'b1', NOMBRE_VISIBLE: 'MP 1', TITULAR: 'Titular Prueba', CHUNIOR_UID: 'u1', SALDO: 500000 };
  const deps = {
    withdrawalState: { current: st }, V154P: { solicitudes: [] }, pcOperativa: 'P1', money: plata,
    escapeHtml: v => String(v == null ? '' : v), toast: () => {}, alert: () => {}, confirm: () => true,
    // Un campo viejo de la ventana con texto: sin ventana no se lee.
    document: { getElementById: id => (id === 'rv2Obs' ? { value: 'texto viejo de otra vez' } : (id === 'rv2ConfCada' ? { checked: true } : null)) },
    setTimeout: f => f && 0, localStorage: { getItem: () => null, setItem: () => {} }, fetch: async () => ({ ok: false }), supabaseClient: null,
    _drexGlobalLock: () => true, _drexGlobalUnlock: () => {}, _wdLock: () => {}, _wdUnlock: () => {},
    _trazaInit: () => {}, _trazaPaso: () => {}, _trazaFin: () => {},
    _rv2TotalSel: () => 100000, _rv2BilsUsables: () => [bil],
    _rv2Render: () => {}, _rv2Modal: () => {}, _rv2PintarVeredicto: () => {}, _rv2ActualizarBotonAprobar: () => {},
    cerrarRetiroV2: () => {}, cerrarExpedienteSolicitud: () => {}, cerrarPortalJobModal: () => {},
    ensureDrexSession: async () => true,
    callDrex: async a => (a === 'buscarUsuario' ? { exists: true, balance: { raw: '300000', value: 300000 } }
      : (a === 'retirarSaldo' ? { ok: true, exito: true, newBalance: { value: 200000 }, resultado: 'Operación correcta' } : { ok: true })),
    registrarRetiroEnChunior: async () => ({ ok: true, movimientoId: '1' }),
    registrarEnHistorial: async f => { hecho.historial.push(f); return { id: 1 }; },
    ajustarSaldoBilletera: async () => {}, notificarUsuarioEnChat: async (...a) => { hecho.chat.push(a); },
    cargarHistorial: async () => {}, cargarSolicitudesPortal: async () => {}, sincronizarBilleterasChunior: async () => {}, renderBillerasInicio: () => {},
    window: { operador: { usuario: 'tester' }, actualizarSolicitudPortal: async () => ({ ok: true }),
      avisarJugadorEnChat: async (...a) => { hecho.chat.push(a); }, panelAPI: { rpc: async () => ({ data: { pagado: 100000 } }) }, V154P: { solicitudes: [] } }
  };
  const api = EjecucionRetiro.create(deps).globals;
  deps._rv2Finalizar = api._rv2Finalizar;
  await api._rv2Aprobar();
  assert.equal(st.obs, '', 'sin ventana no hay observación');
  assert.equal(st.fase === 'confirmar', false, 'el tilde viejo de "confirmar cada una" no cuenta');
  assert.ok(hecho.historial.length >= 1, 'se anotó en el historial');
  assert.ok(hecho.historial.some(f => /Pagado igual: es el hermano/.test(f.notas || '')), 'la nota va al historial');
  const alJugador = hecho.chat.map(a => String(a[1])).join('\n');
  assert.ok(alJugador.length > 0, 'al jugador se le avisa');
  assert.ok(!/hermano|texto viejo/.test(alJugador), 'nada interno en el mensaje al jugador');
});

test('rechazar con motivo: si la base no contesta no se le avisa al jugador', async () => {
  const avisos = [], toasts = [];
  const armarRechazo = respuesta => Rechazos.create({
    V154P: { solicitudes: [{ ID: 501, USUARIO: 'jugador_prueba', TIPO: 'CARGA', MONTO_DECLARADO: 3000 }] },
    actualizarSolicitudPortal: async () => respuesta,
    notificarUsuarioEnChat: async (...a) => { avisos.push(a); },
    toast: (m, t) => toasts.push({ m, t }), cargarSolicitudesPortal: async () => {},
    window: {}, document: { getElementById: () => null }
  }).globals;
  const r1 = await armarRechazo({ error: { message: 'sin conexión' } }).v154pRechazarConMotivo(501, 'Comprobante repetido / ya usado.');
  assert.deepEqual(r1, { ok: false });
  assert.deepEqual(avisos, []);
  assert.ok(toasts.some(t => /No se pudo rechazar/.test(t.m)));
  const r2 = await armarRechazo({ data: [{}] }).v154pRechazarConMotivo(501, 'Comprobante repetido / ya usado.');
  assert.deepEqual(r2, { ok: true });
  assert.deepEqual(avisos, [['jugador_prueba', '❌ No pudimos acreditar tu carga de $3.000.\nComprobante repetido / ya usado.']]);
});

test('rechazar por la cuenta: primero el rechazo; si falla no queda anotado ni se avisa', async () => {
  const llamadas = [], avisos = [];
  const armarCobro = respuesta => Cobro.create({
    supabaseClient: { rpc: async (fn, p) => { llamadas.push({ fn, p }); return { data: { ok: true } }; } },
    document: { getElementById: () => null }, window: { PANEL_DATA_SECRET: 's', NodoSalud: { begin: () => ({ record(){} }) } },
    operador: { usuario: 'opera' }, pc: () => 'P1', toast: () => {},
    actualizarSolicitudPortal: async () => respuesta,
    notificarUsuarioEnChat: async (...a) => { avisos.push(a); }
  }).globals;
  const info = { id: 501, usuario: 'jugador_prueba', monto: 288000 };
  const rojos = [{ tipo: 'CUENTA', otro: 'otro_usuario', cuenta: CBU }];
  const mal = await armarCobro({ error: { message: 'sin conexión' } }).nodoCobroRechazarRetiro(info, rojos, 'nota');
  assert.deepEqual(mal, { ok: false });
  assert.deepEqual(llamadas, []);
  assert.deepEqual(avisos, []);
  const bien = await armarCobro(undefined).nodoCobroRechazarRetiro(info, rojos, 'No es la misma persona');
  assert.equal(bien.ok, true);
  const d = llamadas.find(l => l.fn === 'nodo_cobro_decidir_v1');
  assert.equal(d.p.p_decision, 'RECHAZADO');
  assert.equal(d.p.p_motivo, 'No es la misma persona');
  assert.equal(avisos.length, 1);
  assert.ok(!/otro_usuario/.test(avisos[0][1]), 'al jugador no se le nombra el otro usuario');
});

// ── lo que suma NEXO (Juan, 23 a 25/12) ─────────────────────────────────────────────────────────
function conNexo(o = {}){
  const hechos = [], esperas = [];
  let cartelNexo = Object.assign({ ok: true, nombres: [], cuenta: null, grupo: null }, o.nexo);
  const ctx = {
    nodoNexo: () => ({ pc: 'P1', espera: o.espera !== false, operador: 'ana' }),
    nodoNexoPedir: async () => cartelNexo,
    nodoNexoHacer: async (...a) => { hechos.push(a); if(o.despues) cartelNexo = Object.assign({}, cartelNexo, o.despues); return Object.assign({ ok: true }, o.respuesta); },
    nodoEsperaAbrir: async id => { esperas.push(String(id)); return o.abre || { ok: true }; },
    nodoEsperaDe: s => s.ESPERA || null
  };
  return Object.assign(armar(Object.assign({}, o, { ctx })), { hechos, esperas });
}
const viejo = { FECHA_CREACION: new Date(Date.now() - 5 * 60000).toISOString() };
const cargoEnMp2 = [{ usuario: 'jugador_prueba', tipo: 'CARGA', estado: 'OK', billetera_id: 'b2', created_at: '2026-12-20T10:00:00Z' }];

test('carga: "No la veo" nombra la otra billetera y "No está" le pregunta al jugador en vez de rechazar', async () => {
  const h = conNexo({ solicitudes: [CARGA(viejo)], historial: cargoEnMp2 });
  await h.abrir(601);
  await h.apretar(h.boton(/^No la veo$/));
  assert.match(h.html(), /¿Te fijaste en MP 2\?/);
  await h.apretar(h.boton(/^No está$/));
  assert.deepEqual(h.esperas, ['601']);
  assert.equal(h.hecho.rechazos.length, 0);
  assert.equal(h.abierto(), false);
});
test('carga: "Estaba en MP 2" acredita ahí', async () => {
  const h = conNexo({ solicitudes: [CARGA(viejo)], historial: cargoEnMp2 });
  await h.abrir(601); await h.apretar(h.boton(/^No la veo$/)); await h.apretar(h.boton(/^Estaba en MP 2/));
  assert.equal(h.hecho.ejecutar[0].bilId, 'b2');
});
test('carga: después de preguntarle dos veces, "No llegó" sí rechaza', async () => {
  const h = conNexo({ solicitudes: [CARGA(Object.assign({ ESPERA: { esperando: false, veces: 2, respuesta: 'YA', respondio: Date.now() } }, viejo))] });
  await h.abrir(601);
  assert.match(h.html(), /Dice que la hizo a las/);
  await h.apretar(h.boton(/^Rechazar/)); await h.apretar(h.boton(/^No llegó$/));
  assert.equal(h.esperas.length, 0); assert.equal(h.hecho.rechazos.length, 1);
});
test('carga: con la espera apagada "No está" muestra los motivos de siempre', async () => {
  const h = conNexo({ espera: false, solicitudes: [CARGA(viejo)] });
  await h.abrir(601); await h.apretar(h.boton(/^No la veo$/)); await h.apretar(h.boton(/^No está$/));
  assert.equal(h.esperas.length, 0); assert.ok(h.boton(/^No llegó$/)); assert.equal(h.hecho.rechazos.length, 0);
});
test('carga: el nombre que figura se ve en amarillo y se agrega desde el cartel', async () => {
  const h = conNexo({ solicitudes: [CARGA()], nexo: { nombres: [{ id: 1, nombre: 'KIOSCO DEMO' }] }, textos: ['Almacen Demo'] });
  await h.abrir(601);
  assert.match(h.html(), /puede figurar como<\/span>KIOSCO DEMO/);
  await h.apretar(h.boton(/Figura distinto/));
  assert.equal(h.hechos[0][0], 'NOMBRE_ALTA'); assert.equal(h.hechos[0][2].nombre, 'Almacen Demo');
});
test('retiro: la pregunta del nombre aparece al copiar el CBU y no frena el pago', async () => {
  const h = conNexo({});
  await h.abrir(501);
  assert.ok(!/La billetera muestra/.test(h.html()));
  await h.apretar(h.boton(/Copiar CBU/)); await h.abrir(501);
  assert.match(h.html(), /¿La billetera muestra PERSONA PRUEBA\?/);
  assert.ok(pagos(h).some(b => !b.disabled), 'se puede pagar sin contestar');
  await h.apretar(h.boton(/^Sí, igual$/));
  assert.equal(h.hechos[0][0], 'CUENTA');
  assert.equal(h.hechos[0][2].resultado, 'IGUAL'); assert.equal(h.hechos[0][2].solicitud, '501');
});
test('retiro: si figura otro nombre se ve quién ya le pagó, y decide el operador', async () => {
  const h = conNexo({ textos: ['Otra Persona'], respuesta: { estado: 'EN_DUDA', pagos: [{ operador: 'beto', monto: 45000, en: '2026-12-18T22:10:00Z', billetera: 'MP 2', titular: 'Persona Prueba' }] },
    despues: { cuenta: { estado: 'EN_DUDA', por1: 'ana', nombre1: 'Otra Persona' } } });
  await h.abrir(501); await h.apretar(h.boton(/Copiar CBU/)); await h.abrir(501); await h.apretar(h.boton(/^Figura distinto$/));
  assert.match(h.html(), /beto le pagó/); assert.match(h.html(), /Vos decidís/);
  assert.ok(pagos(h).some(b => !b.disabled));
});
// Juan, 29/12: "unificar usuarios, hoy en día el botón es más decorativo". Una vez unidos, el cartel lo dice como un hecho.
test('los que ya se unieron no son un posible duplicado: el cartel dice con qué usuario sigue', async () => {
  const h = conNexo({ solicitudes: [CARGA(viejo), RETIRO()], nexo: { grupo: ['jugador_prueba', 'el.nuevo', 'un.tercero'], unido: { queda: 'el.nuevo', viejos: [], cerrado: false } } });
  await h.abrir(501); assert.match(h.html(), /Es un usuario viejo/); assert.match(h.html(), /ahora usa el\.nuevo/); assert.match(h.html(), /Posible duplicado<\/span> <span[^>]*>con un\.tercero</);
  assert.ok(pagos(h).some(b => !b.disabled), 'no frena el pago');
  await h.abrir(601); assert.match(h.html(), /Es un usuario viejo/);
  const q = conNexo({ nexo: { grupo: ['jugador_prueba', 'el.viejo'], unido: { queda: null, viejos: ['el.viejo'] } } });
  await q.abrir(501); assert.match(q.html(), /Es la misma persona que el\.viejo/); assert.ok(!/Posible duplicado/.test(q.html()));
});
test('sin NEXO el cartel queda como siempre', async () => {
  const h = armar({ solicitudes: [CARGA(viejo), RETIRO()] });
  await h.abrir(601); assert.ok(!h.boton(/No la veo|Figura distinto/));
  await h.abrir(501); await h.apretar(h.boton(/Copiar CBU/)); await h.abrir(501); assert.ok(!/La billetera muestra/.test(h.html()));
});
