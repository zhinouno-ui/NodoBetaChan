'use strict';
// Juan, 26/12: "tarda hasta 3 minutos en cargar y hasta 2 min en revisar todo antes de permitir aceptar una carga a la
// cola, la idea de la cola es poder aceptar varias rápidamente y que se vayan cargando en cola".
//
// Qué se rompía: leer las fichas del agente obliga a irse a otra pantalla (AdminOnline, BET300). Corría cada 60 s y
// después de cada carga, y la carga que entraba en ese rato la esperaba. Y entre una carga y la otra había una espera
// de reloj. Acá corren el motor de la cola, la cola de Agentes y el servicio del bono de verdad; Agentes es de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Motor = require('../renderer/portal/operation-execution.js');

const RAIZ = path.join(__dirname, '..');
const leer = f => fs.readFileSync(path.join(RAIZ, f), 'utf8').replace(/\r\n/g, '\n');
const espera = ms => new Promise(r => setTimeout(r, ms));
async function hasta(cond, ms = 3000){ const t = Date.now(); while(!cond()){ if(Date.now() - t > ms) throw new Error('no llegó'); await espera(3); } }

const MP = { ID_BILLETERA: 'b1', NOMBRE_VISIBLE: 'MP 1', SALDO: 1000 };
const PROMO = { ID_BILLETERA: 'b9', NOMBRE_VISIBLE: 'PROMO', SALDO: 1000 };
const carga = (id, usuario, extra = {}) => Object.assign({ id, usuario, tipo: 'CARGA', montoAprobado: 5000, bilId: 'b1', solicitud: { ID: id, USUARIO: usuario } }, extra);

// El motor de la cola con todo lo demás anotado: qué se le pidió a Agentes, qué se guardó y qué se avisó, en orden.
function armar(o = {}){
  const paso = [], avisos = [], hist = [];
  const T0 = Date.now(), anotar = (que, quien) => paso.push({ que, quien, en: Date.now() - T0 });
  let busy = false;
  const W = Object.assign({ ctrlElectron: { navigateAgent: async () => { anotar('ordenar'); } }, _drexCola: { activo: null, pendientes: 0, reales: 0 },
    _watchdog: { busy: 0 }, _nodoEsperaAgentes: 0 }, o.window || {});
  const deps = new Proxy({
    window: W, document: { getElementById: () => null, body: { classList: { add(){}, remove(){} }, dataset: {} } },
    setTimeout, alert(){}, esc: String, money: v => '$' + v, normalizar: s => String(s).trim().toLowerCase(), operador: { usuario: 'op' },
    billeteras: [MP, PROMO], portalBilleteraPreferida: () => MP, _historialData: [],
    toast: (m, t) => avisos.push({ m: String(m), t }),
    _drexGlobalLock: () => { if(busy || (o.tomado && o.tomado())) return false; busy = true; return true; },
    _drexGlobalUnlock: () => { busy = false; },
    actualizarSolicitudPortal: async (id, estado) => { anotar('pide ' + estado, id); await espera(o.demoraEstado || 1); anotar('quedó ' + estado, id); return { ok: true }; },
    ensureDrexSession: async () => true,
    callDrex: async (m, a) => {
      if(m === 'buscarUsuario'){ anotar('buscar', a); await espera(o.demoraBuscar || 4); if(o.noExiste) return { ok: true, exists: false }; return { ok: true, exists: true, user: a, balance: { raw: '10', value: 10 } }; }
      anotar(m, a); await espera(o.demoraCargar || 4); anotar('fin ' + m, a);
      return { ok: true, exito: true, previousBalance: { raw: '10', value: 10 }, newBalance: { raw: '1', value: 10 + a } };
    },
    registrarEnHistorial: async f => { hist.push(f); return { id: 'h' + hist.length }; },
    supabaseClient: { from: () => ({ update: () => ({ eq: async () => ({}) }) }) },
    verificarRetiro24h: async () => ({ bloqueado: false }), confirmarRetiroDuplicado: async () => true,
    cargarHistorial: async () => { anotar('historial'); await espera(o.demoraHistorial || 1); },
    cargarSolicitudesPortal: async () => {}, refreshAgent: async () => {}
  }, { get: (t, k) => (k in t ? t[k] : (['colaPendientesAdd', 'cerrarPortalJobModal', 'renderSolicitudesPortalEnInicio'].includes(k) ? undefined : () => {})), has: () => true });
  const motor = Motor.create(deps);
  const terminar = () => hasta(() => W.nodoCargasEnCola() === 0, o.tope || 4000);
  return { W, deps, motor, paso, avisos, hist, terminar, que: () => paso.map(p => p.que) };
}
const indice = (h, que, n = 0) => { let i = -1; do { i = h.paso.findIndex((p, k) => k > i && p.que === que); } while(n-- > 0 && i >= 0); return i; };

// ── la cola ────────────────────────────────────────────────────────────────────────────────────

test('se aceptan varias de una y se cargan solas, una atrás de la otra y sin espera en el medio', async () => {
  const h = armar();
  const t = Date.now();
  for(let i = 1; i <= 5; i++) await h.motor.ejecutarSolicitudPortalSimple(carga(i, 'jugador' + i));
  assert.ok(Date.now() - t < 60, 'aceptar no espera a nadie: ' + (Date.now() - t) + ' ms las cinco');
  assert.equal(h.W.nodoCargasEnCola(), 5, 'quedaron las cinco en la cola');
  await h.terminar();
  assert.deepEqual(h.paso.filter(p => p.que === 'buscar').map(p => p.quien), ['jugador1', 'jugador2', 'jugador3', 'jugador4', 'jugador5'], 'en el orden en que se aceptaron');
  // Agentes es uno solo: nunca se busca a otro antes de terminar de cargarle al anterior.
  const agentes = h.paso.filter(p => /^(buscar|cargarSaldo|fin cargarSaldo)$/.test(p.que)).map(p => p.que);
  assert.deepEqual(agentes, [].concat(...Array(5).fill(['buscar', 'cargarSaldo', 'fin cargarSaldo'])));
  // Entre que termina una y empieza la otra no hay reloj (antes: 2,5 s).
  for(let i = 0; i < 4; i++){
    const fin = h.paso[indice(h, 'fin cargarSaldo', i)].en, sigue = h.paso[indice(h, 'buscar', i + 1)].en;
    assert.ok(sigue - fin < 150, 'la ' + (i + 2) + 'ª arrancó ' + (sigue - fin) + ' ms después');
  }
  assert.equal(h.hist.length, 5);
});

test('aceptar dos veces la misma no la carga dos veces', async () => {
  const h = armar();
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana'));
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana'));
  assert.match(h.avisos.map(a => a.m).join('|'), /ya está en la cola/);
  await h.terminar();
  assert.equal(h.que().filter(q => q === 'cargarSaldo').length, 1);
});

test('la toma se guarda mientras se busca al jugador, y no se mueve plata hasta que quedó guardada', async () => {
  const h = armar({ demoraEstado: 60, demoraBuscar: 5 });
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana'));
  await h.terminar();
  assert.ok(indice(h, 'buscar') < indice(h, 'quedó EN_PROCESO'), 'se busca sin esperar a la base');
  assert.ok(indice(h, 'quedó EN_PROCESO') < indice(h, 'cargarSaldo'), 'la plata espera a que la toma esté guardada');
  assert.ok(indice(h, 'cargarSaldo') < indice(h, 'pide ACREDITADA'));
});

test('si Agentes dice que no existe, el error se escribe después de la toma (nunca queda "en proceso" encima)', async () => {
  const h = armar({ demoraEstado: 40, demoraBuscar: 3, noExiste: true });
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'nadie'));
  await h.terminar();
  assert.ok(indice(h, 'quedó EN_PROCESO') < indice(h, 'pide ERROR_OPERATIVO'));
  assert.equal(indice(h, 'cargarSaldo'), -1);
});

test('una lectura de fondo en curso no frena la cola; una operación de verdad sí', async () => {
  const h = armar({ window: { _drexCola: { activo: { nombre: 'obtenerSaldoAgente', cede: true }, pendientes: 1, reales: 0 } } });
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana'));
  await hasta(() => h.que().includes('buscar'), 300);
  await h.terminar();
  const g = armar({ window: { _drexCola: { activo: { nombre: 'buscarUsuario', cede: false }, pendientes: 1, reales: 1 } } });
  await g.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana'));
  await espera(60);
  assert.equal(g.que().length, 0, 'espera a que termine la otra operación');
  Object.assign(g.W._drexCola, { activo: null, pendientes: 0, reales: 0 });
  await g.terminar();
  assert.equal(g.que().filter(q => q === 'cargarSaldo').length, 1);
});

test('con otra esperando no se frena a ordenar la pantalla; si la que sigue es del mismo jugador, sí', async () => {
  const h = armar({ demoraHistorial: 250 });
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana'));
  await h.motor.ejecutarSolicitudPortalSimple(carga(2, 'beto'));
  await h.terminar();
  assert.ok(h.paso[indice(h, 'buscar', 1)].en - h.paso[indice(h, 'fin cargarSaldo')].en < 150, 'la de beto no espera el historial');
  assert.ok(indice(h, 'ordenar') > indice(h, 'fin cargarSaldo', 1), 'la pantalla se ordena al final');
  const g = armar({ demoraHistorial: 60 });
  await g.motor.ejecutarSolicitudPortalSimple(carga(1, 'Ana'));
  await g.motor.ejecutarSolicitudPortalSimple(carga(2, 'ana'));
  await g.terminar();
  assert.ok(g.paso[indice(g, 'buscar', 1)].en - g.paso[indice(g, 'historial')].en >= 55, 'el saldo de respaldo de ana sale del historial: se espera');
});

// Quien espera es el pedido de turno de verdad (operaciones-manuales.js), con el mismo candado que la cola.
function pedirTurno(h){
  const src = leer('renderer/core/operaciones-manuales.js');
  const i = src.indexOf('window.nodoTomarAgentes = async function');
  new Function('window', '_drexGlobalLock', src.slice(i, src.indexOf('\n};', i) + 3))(h.W, h.deps._drexGlobalLock);
  return h.W.nodoTomarAgentes;
}
test('entre carga y carga pasa el que espera Agentes (mirar las fichas de un retiro), y la cola sigue sola', async () => {
  const h = armar({ demoraCargar: 40 });
  const tomar = pedirTurno(h);
  for(let i = 1; i <= 4; i++) await h.motor.ejecutarSolicitudPortalSimple(carga(i, 'j' + i));
  await espera(5);
  const pudo = await tomar('fichas de un retiro', 5000);
  const cargadas = h.que().filter(q => q === 'fin cargarSaldo').length;
  assert.equal(pudo, true);
  assert.ok(cargadas >= 1 && cargadas < 4, 'pasó en el medio, sin esperar a que se vacíe la cola: ' + cargadas);
  await espera(30);
  assert.equal(h.que().filter(q => q === 'buscar').length, cargadas, 'mientras mira las fichas nadie usa Agentes');
  h.deps._drexGlobalUnlock();
  await h.terminar();
  assert.equal(h.que().filter(q => q === 'fin cargarSaldo').length, 4);
});

test('un retiro que encuentra Agentes tomado espera su turno en vez de salirse de la cola', async () => {
  let libre = false;
  const h = armar({ tomado: () => !libre, window: { nodoTomarAgentes: async () => { libre = true; return h.deps._drexGlobalLock('portal'); } } });
  await h.motor.ejecutarSolicitudPortalSimple(Object.assign(carga(9, 'ana'), { tipo: 'RETIRO', montoAprobado: 5, r24Revisado: true, cobroRevisado: true }));
  await h.terminar();
  assert.equal(h.que().filter(q => q === 'retirarSaldo').length, 1);
  assert.doesNotMatch(h.avisos.map(a => a.m).join('|'), /Hay otra operación corriendo/);
});

// ── el bono no frena ───────────────────────────────────────────────────────────────────────────

const SI = (extra = {}) => Object.assign({ estado: 'si', pct: 50, max: 1000, billeteraId: 'b9', compartida: false }, extra);
const cargas = h => h.hist.filter(f => f.estado === 'OK').map(f => [f.origen, f.monto]);

test('aceptada antes de saber si le toca el bono: se averigua en la cola y se carga con el tope', async () => {
  const h = armar();
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana', { promoPendiente: espera(20).then(() => SI()) }));
  await h.terminar();
  assert.deepEqual(cargas(h), [['LANDING', 5000], ['PROMO_BONO', 1000]]);
});

test('si su cuenta ya lo cobró con otro usuario, o no se pudo saber, va sin bono y se avisa', async () => {
  const h = armar();
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana', { promoPendiente: Promise.resolve(SI({ compartida: true, otrosUsuarios: 'otra' })) }));
  await h.motor.ejecutarSolicitudPortalSimple(carga(2, 'beto', { promoPendiente: Promise.resolve({ estado: 'sin' }) }));
  await h.motor.ejecutarSolicitudPortalSimple(carga(3, 'caro', { promoPendiente: Object.assign(Promise.resolve(null), {}) }));
  await h.motor.ejecutarSolicitudPortalSimple(carga(4, 'dani', { promoPendiente: Promise.resolve({ estado: 'no' }) }));
  await h.terminar();
  assert.deepEqual(cargas(h), Array(4).fill(['LANDING', 5000]));
  const t = h.avisos.map(a => a.m);
  assert.ok(t.some(m => /ana se le cargó sin bono: su cuenta ya lo cobró con otro usuario/.test(m)));
  assert.ok(t.some(m => /beto le toca el bono: se cargó sin bono/.test(m)));
  assert.ok(t.some(m => /caro le toca el bono: se cargó sin bono/.test(m)));
  assert.ok(!t.some(m => /dani.*bono/.test(m)), 'si no le toca no se dice nada');
});

// ── el servicio del bono de verdad (operation-modal.js), con el servidor de mentira ───────────

function bono(o = {}){
  const src = leer('renderer/portal/operation-modal.js');
  const cuerpo = src.slice(src.indexOf("  const BONO_YA = 'nodo_bono_ya_v1'"), src.indexOf('  async function portalRenderPromo('));
  assert.ok(cuerpo.length > 500, 'está el servicio del bono');
  const guardado = new Map(Object.entries(o.guardado || {})), pedidos = [];
  const W = { localStorage: { getItem: k => (guardado.has(k) ? guardado.get(k) : null), setItem: (k, v) => guardado.set(k, v) }, pcOperativa: 'P4', PANEL_DATA_SECRET: 's' };
  const deps = { window: W, pcOperativa: 'P4', supabaseClient: { rpc: async (fn, p) => { pedidos.push(p.p_usuario); await espera(o.demora || 1); return o.responde(p.p_usuario, pedidos.length); } } };
  new Function('deps', 'console', cuerpo)(deps, { warn(){} });
  return { W, pedidos, guardado };
}
const TOCA = { data: { primer_ingreso: true, promo_activa: true, bono_pct: 50, bono_max: 1000, promo_billetera_id: 'b9' } };

test('dos cargas seguidas del mismo jugador, aceptadas una atrás de la otra: el bono sale una sola vez', async () => {
  let cobrado = false;
  const b = bono({ responde: () => (cobrado ? { data: { primer_ingreso: false } } : TOCA) });
  const h = armar({ window: { nodoPromoDe: b.W.nodoPromoDe, nodoBonoDado: u => { cobrado = true; b.W.nodoBonoDado(u); } } });
  const con = { bonoAplicar: true, bonoPct: 50, bonoMax: 1000, promoBilleteraId: 'b9' };
  await h.motor.ejecutarSolicitudPortalSimple(carga(1, 'ana', con));
  await h.motor.ejecutarSolicitudPortalSimple(carga(2, 'ana', con));
  await h.terminar();
  assert.deepEqual(cargas(h), [['LANDING', 5000], ['PROMO_BONO', 1000], ['LANDING', 5000]]);
  assert.match(h.avisos.map(a => a.m).join('|'), /ana ya recibió el bono de primer ingreso: esta carga va sin bono/);
});

test('al que ya cobró el bono no se le vuelve a preguntar; si se deshace la carga, sí', async () => {
  const b = bono({ responde: () => ({ data: { primer_ingreso: false } }) });
  assert.equal(b.W.nodoPromoSabida('Ana'), null, 'todavía no se sabe');
  assert.equal((await b.W.nodoPromoDe('Ana')).estado, 'no');
  assert.equal(b.W.nodoPromoSabida(' ana ').estado, 'no', 'ya se sabe, sin preguntar');
  await b.W.nodoPromoDe('ana');
  assert.equal(b.pedidos.length, 1);
  // Queda anotado en la PC: después de reiniciar tampoco se pregunta.
  const c = bono({ guardado: Object.fromEntries(b.guardado), responde: () => TOCA });
  assert.equal(c.W.nodoPromoSabida('ana').estado, 'no');
  c.W.nodoBonoOlvidar('ana');
  assert.equal(c.W.nodoPromoSabida('ana'), null);
  assert.equal((await c.W.nodoPromoDe('ana')).estado, 'si');
  assert.match(leer('renderer/core/historial-operaciones.js'), /window\.nodoBonoOlvidar\(usuario\)/, 'lo llama el Deshacer');
});

test('oficina sin promo: se pregunta una vez y no por cada jugador; si el servidor falla, no se da por sabido', async () => {
  const b = bono({ responde: () => ({ data: { primer_ingreso: true, promo_activa: false } }) });
  await b.W.nodoPromoDe('ana');
  assert.equal(b.W.nodoPromoSabida('beto').estado, 'no');
  assert.equal(b.pedidos.length, 1);
  const c = bono({ responde: () => ({ error: { message: 'tiempo agotado' } }) });
  assert.equal((await c.W.nodoPromoDe('ana')).estado, 'sin');
  assert.equal(c.W.nodoPromoSabida('ana'), null, 'la próxima vez se vuelve a preguntar');
});

test('al llegar cargas se pregunta en segundo plano, de a uno, sin repetir y sin insistir si no contesta', async () => {
  const b = bono({ responde: () => ({ data: { primer_ingreso: false } }), demora: 3 });
  const sol = (u, x = {}) => Object.assign({ TIPO: 'CARGA', USUARIO: u, ESTADO: 'PENDIENTE' }, x);
  b.W._estadoYaCerrado = e => e === 'ACREDITADA';
  b.W.nodoPromoAlLlegar([sol('ana'), sol('ANA'), sol('beto'), sol('caro', { TIPO: 'RETIRO' }), sol('dani', { ESTADO: 'ACREDITADA' })]);
  b.W.nodoPromoAlLlegar([sol('ana'), sol('beto')]);
  await espera(40);
  assert.deepEqual(b.pedidos, ['ana', 'beto']);
  const c = bono({ responde: () => ({ error: { message: 'x' } }) });
  c.W.nodoPromoAlLlegar([sol('a1'), sol('a2'), sol('a3')]);
  await espera(20);
  assert.equal(c.pedidos.length, 1);
});

// ── la cola de Agentes: las lecturas de fondo ceden ────────────────────────────────────────────

function colaAgentes(o = {}){
  const src = leer('renderer/core/agentes-cola-y-sesion.js');
  const a = src.slice(src.indexOf('window._drexCola = '), src.indexOf('// El puente del portal (V15.4)'));
  const n = src.slice(src.indexOf('const _DREX_NOMBRE = '), src.indexOf('// ── Cortacircuitos por sesión caída'));
  const c = src.slice(src.indexOf('const DREX_CEDIDA = '), src.indexOf('async function callDrex('));
  const soltadas = [], avisos = [], fallas = [];
  const window = { ctrlElectron: { drexAutomation: async m => { soltadas.push(m); if(o.alSoltar) o.alSoltar(); return { ok: true }; } }, _cnFalla: m => fallas.push(m), _drexCanceladas: [] };
  const ctx = vm.createContext({ window, _watchdog: { busy: 0 }, setTimeout, clearTimeout, Promise, Date, Object, Number, Math, Error, console: { warn(){} }, toast: m => avisos.push(m) });
  vm.runInContext(a + n + c + '\nthis.encolar = _drexEncolar;', ctx);
  return { W: window, ctx, encolar: ctx.encolar, soltadas, avisos, fallas };
}
const FONDO = { silencioso: true, cede: true };

test('entra una carga con las fichas leyéndose: se corta la lectura y la carga no espera', async () => {
  let cortar; const h = colaAgentes({ alSoltar: () => cortar({ ok: false, ocupado: true, motivo: 'CEDIDA' }) });
  const lectura = h.encolar('obtenerSaldoAgente', () => new Promise(r => { cortar = r; }), FONDO);
  await espera(5);
  const t = Date.now();
  const r = await h.encolar('buscarUsuario', async () => 'encontrado');
  assert.equal(r, 'encontrado');
  assert.ok(Date.now() - t < 100);
  assert.equal((await lectura).motivo, 'CEDIDA');
  assert.deepEqual(h.soltadas, ['soltarLectura']);
  assert.equal(h.avisos.length, 0, 'no se le dice al operador que quedó en cola: no espera');
  assert.equal(h.fallas.length, 0, 'ceder no es una falla');
  assert.equal(h.W._drexCola.pendientes, 0); assert.equal(h.W._drexCola.reales, 0);
});

test('con una operación en curso (también entre buscar y cargar) la lectura de fondo no toca Agentes', async () => {
  const h = colaAgentes(); let toco = 0;
  const leerFichas = () => h.encolar('obtenerSaldoAgente', async () => { toco++; return { ok: true }; }, FONDO);
  h.W._drexGlobalBusy = true;                                  // la carga está entre "buscar" y "cargar"
  assert.equal((await leerFichas()).motivo, 'CEDIDA');
  h.W._drexGlobalBusy = false; h.ctx._watchdog.busy = 1;
  assert.equal((await leerFichas()).motivo, 'CEDIDA');
  h.ctx._watchdog.busy = 0;
  const op = h.encolar('cargarSaldo', () => espera(10)), l = leerFichas(), otra = h.encolar('buscarUsuario', async () => 1);
  assert.equal((await l).motivo, 'CEDIDA', 'atrás hay otra operación: tampoco');
  await op; await otra;
  assert.equal(toco, 0);
  assert.equal((await leerFichas()).ok, true, 'sin nadie operando, sí');
  assert.equal(toco, 1);
});

test('Agentes en calma: sólo sin nada en curso, sin cargas esperando y pasado un rato de la última operación', async () => {
  const h = colaAgentes();
  assert.equal(h.W.nodoAgentesEnCalma(25000), true);
  await h.encolar('cargarSaldo', async () => 1);
  assert.equal(h.W.nodoAgentesEnCalma(25000), false, 'recién terminó una');
  h.W._agentesUsadoEn = Date.now() - 26000;
  assert.equal(h.W.nodoAgentesEnCalma(25000), true);
  h.W.nodoCargasEnCola = () => 2;
  assert.equal(h.W.nodoAgentesEnCalma(25000), false, 'hay cargas esperando');
  h.W.nodoCargasEnCola = () => 0;
  await h.encolar('estadoPagina', async () => 1);
  assert.equal(h.W.nodoAgentesEnCalma(25000), true, 'mirar si hay sesión no es operar');
});

// ── el corte, en la ventana de Agentes ─────────────────────────────────────────────────────────

const { createAutomationService } = require('../main/automation');
const { createRequestRegistry } = require('../main/request-registry');
const tic = () => new Promise(r => setImmediate(r));
function ventana(navigate){
  const enviados = [], requests = createRequestRegistry();
  const win = { webContents: { send: (_c, p) => enviados.push(p) } };
  const backends = { current: { url: 'https://agentes.test/buscar', appSel: 'input', spa: false, preload: 'p.js' } };
  return { s: createAutomationService({ backends, requests, env: {}, agents: { get: () => win, ready: async () => {}, navigate: navigate || (async () => {}), marcarLogin(){} } }), enviados, requests };
}

test('soltar la lectura: si la ventana todavía estaba abriendo la página, la lectura ni se manda', async () => {
  let abrir; const h = ventana(() => new Promise(r => { abrir = r; }));
  const p = h.s.send('obtenerSaldoAgente');
  await h.s.send('soltarLectura');
  abrir(); const r = await p;
  assert.equal(r.motivo, 'CEDIDA');
  assert.equal(h.enviados.filter(e => e.method === 'obtenerSaldoAgente').length, 0);
});

test('soltar la lectura le llega a la página, y la lectura que se pida después no queda cortada', async () => {
  const h = ventana();
  const p = h.s.send('obtenerSaldoAgente'); await tic();
  const s = h.s.send('soltarLectura'); await tic();
  assert.deepEqual(h.enviados.map(e => e.method), ['obtenerSaldoAgente', 'soltarLectura']);
  h.requests.settle({ requestId: h.enviados[1].requestId, ok: true, result: { ok: true } }); await s;
  h.requests.settle({ requestId: h.enviados[0].requestId, ok: true, result: { ok: false, motivo: 'CEDIDA' } });
  assert.equal((await p).motivo, 'CEDIDA');
  const q = h.s.send('leerMovimientosCredito', { alias: 'ana' }); await tic();
  assert.equal(h.enviados.filter(e => e.method === 'leerMovimientosCredito').length, 1, 'la que pide el operador sale igual');
  h.requests.rejectAll(new Error('fin')); await q.catch(() => {});
});

test('en los tres backoffices el corte es por turno: vale para la lectura en curso, no para la siguiente', () => {
  for(const f of ['agent-preload.js', 'agent-preload-bet300.js', 'agent-preload-adminonline.js']){
    const src = leer(f);
    assert.match(src, /let _lecturas = 0, _soltadas = 0;/, f);
    assert.match(src, /(?:const|var) turno = \+\+_lecturas/, f);
    assert.match(src, /soltarLectura: \(\) => \{ _soltadas = _lecturas; return \{ ok: true \}; \}/, f);
    assert.doesNotMatch(src, /_soltarEn/, f);
  }
  assert.match(leer('app-preload.js'), /'soltarLectura'/);
});

test('Drex: la lectura cortada contesta enseguida y la que se pide después lee entera', async () => {
  const src = leer('agent-preload.js'), i = src.indexOf('async function leerMovimientosCredito(');
  const cuerpo = src.slice(i, src.indexOf('\n}\n', i) + 2);
  let t = 0, alEsperar = () => {};
  const d = new Function('window', 'document', 'now', 'delay', 'pageNeedsLogin', '_loginEnCurso', '_filasMovDrex', '_sinMovimientosDrex', '_saldoCreditoDrex', '_saldoUltimoMovDrex', 'pageIsBlocked', '_loQueMuestraDrex', 'clickElement',
    "const CEDIDA = { ok: false, ocupado: true, motivo: 'CEDIDA' }; let _lecturas = 0, _soltadas = 0;\n" + cuerpo + '\nreturn { leer: leerMovimientosCredito, soltar: () => { _soltadas = _lecturas; } };')(
    { location: { href: '/agents/activity' } }, { querySelectorAll: s => (/table/.test(s) ? [] : [{ textContent: 'Movimientos de crédito', getAttribute: () => 'true' }]) },
    () => t, async ms => { t += ms; alEsperar(); }, () => false, false, () => [], () => true, () => ({ raw: 'ARS 1.00', value: 1 }), () => null, () => false, () => '', () => {});
  let vueltas = 0; alEsperar = () => { if(++vueltas === 3) d.soltar(); };
  assert.equal((await d.leer({})).motivo, 'CEDIDA');
  assert.ok(t < 1000, 'cortó apenas se lo pidieron: ' + t + ' ms');
  assert.equal((await d.leer({})).motivo, 'SIN_CARGAS', 'la siguiente no arrastra el corte');
});

test('las fichas del agente no se leen mientras hay cargas en la cola ni enseguida de una', () => {
  const src = leer('renderer/core/modal-y-watchdog.js');
  assert.match(src, /AGENTES_CALMA_MS\s*=\s*25000/);
  assert.match(src, /nodoAgentesEnCalma\(AGENTES_CALMA_MS\)/);
  const f = src.slice(src.indexOf('async function refrescarSaldoAgente('), src.indexOf('async function refrescarSaldoAgente(') + 1600);
  assert.doesNotMatch(f, /_drexGlobalLock\(/, 'leer las fichas no toma el candado de las cargas');
});
