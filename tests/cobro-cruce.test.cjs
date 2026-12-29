const test = require('node:test');
const assert = require('node:assert/strict');
const modulo = require('../renderer/portal/cobro-cruce');

// Cruce de cuentas de cobro antes de pagar un retiro (Juan, 17/12): se corre el módulo real con el servidor
// y la pantalla reemplazados por registros. Datos inventados.

function armar(respuestas, opciones = {}) {
  const llamadas = [], rechazos = [], avisos = [], toasts = [];
  const elementos = new Map();
  function elemento(id) {
    const e = { id, disabled: false, textContent: '', style: {}, onclick: null, attrs: {},
      getAttribute(k) { return e.attrs[k]; },
      remove() { for (const k of e.hijos || []) elementos.delete(k); elementos.delete(e.id); } };
    return e;
  }
  const document = {
    body: { appendChild(e) { elementos.set(e.id, e); } },
    createElement() {
      const e = elemento('');
      e.botones = [];
      Object.defineProperty(e, 'innerHTML', {
        set(html) {
          e._html = html;
          e.hijos = [...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
          e.hijos.forEach(id => elementos.set(id, elemento(id)));
          e.botones = [...html.matchAll(/data-caso="(\d+)" data-resp="(\w+)"/g)].map(m => {
            const b = elemento(''); b.attrs = { 'data-caso': m[1], 'data-resp': m[2] }; return b;
          });
        },
        get() { return e._html; }
      });
      e.querySelectorAll = () => e.botones;
      return e;
    },
    getElementById: id => elementos.get(id) || null
  };
  const window = {
    PANEL_DATA_SECRET: 's',
    NodoSalud: { begin: () => ({ record() {} }) }
  };
  const cola = respuestas.slice();
  const supabaseClient = { rpc: async (fn, params) => { llamadas.push({ fn, params }); const r = cola.shift(); return r || { data: null }; } };
  const { globals } = modulo.create({
    supabaseClient, document, window, operador: { usuario: 'opera' }, pc: () => 'PX',
    toast: (m, t) => toasts.push({ m, t }),
    actualizarSolicitudPortal: async (id, estado, extra) => { rechazos.push({ id, estado, extra }); },
    notificarUsuarioEnChat: async (u, t) => { avisos.push({ u, t }); },
    nodoPedirTexto: async () => (opciones.motivo === undefined ? 'lo habló con la encargada' : opciones.motivo)
  });
  const overlay = () => elementos.get('nodoCobroCruceOverlay');
  return { globals, llamadas, rechazos, avisos, toasts, elementos, overlay };
}
const cruce = (casos, extra = {}) => ({ data: Object.assign({ ok: true, contract: 'nodo.cobro.v1', cuenta_conocida: false, casos, persona_24h: null }, extra) });
const tick = () => new Promise(r => setImmediate(r));
const INFO = { usuario: 'jugador77', monto: 50000, destino: 'MERCADO PAGO · fulano.demo.mp', cbu: '', titular: 'Fulano Demo' };

test('la cuenta sale sin el nombre de la billetera, y el CBU va aparte', () => {
  assert.deepEqual(modulo.cuentasDelRetiro('MERCADO PAGO · fulano.demo.mp', ''), ['fulano.demo.mp']);
  assert.deepEqual(modulo.cuentasDelRetiro('fulano.demo.mp', '0000003100000000000001'), ['fulano.demo.mp', '0000003100000000000001']);
  assert.deepEqual(modulo.cuentasDelRetiro('ab', ''), []);
});

test('lo pagado igual y "es otra persona" no se vuelven a preguntar; un rechazo sí', () => {
  assert.equal(modulo.pendiente({ tipo: 'CUENTA', revisado: null }), true);
  assert.equal(modulo.pendiente({ tipo: 'CUENTA', revisado: { decision: 'PAGADO_CON_MOTIVO' } }), false);
  assert.equal(modulo.pendiente({ tipo: 'CUENTA', revisado: { decision: 'PAGADO_SIN_MOTIVO' } }), false);
  assert.equal(modulo.pendiente({ tipo: 'CUENTA', revisado: { decision: 'RECHAZADO' } }), true);
  assert.equal(modulo.pendiente({ tipo: 'TITULAR', revisado: { decision: 'OTRA_PERSONA' } }), false);
  // La cuenta manda: "otra persona" dicho por el nombre no apaga un cruce por cuenta.
  assert.equal(modulo.pendiente({ tipo: 'CUENTA', revisado: { decision: 'OTRA_PERSONA' } }), true);
});

test('sin nada que revisar no hay pausa', async () => {
  const t = armar([cruce([])]);
  const r = await t.globals.nodoCobroRevisar(10, INFO);
  assert.deepEqual(r, { seguir: true });
  assert.equal(t.overlay(), undefined);
  assert.equal(t.llamadas[0].fn, 'nodo_cobro_cruce_v1');
  assert.deepEqual(t.llamadas[0].params.p_cuentas, ['fulano.demo.mp']);
});

test('si el servidor no contesta, avisa y sigue (nunca traba)', async () => {
  const t = armar([{ error: { code: 'X' } }]);
  const r = await t.globals.nodoCobroRevisar(11, INFO);
  assert.equal(r.seguir, true);
  assert.match(t.toasts[0].m, /No pude revisar la cuenta de cobro/);
});

test('una consulta por retiro: el chequeo de 24 h reusa la respuesta', async () => {
  const t = armar([cruce([])]);
  await t.globals.nodoCobroCruce('jugador77', 'fulano.demo.mp', '', 'Fulano Demo');
  await t.globals.nodoCobroCruce('Jugador77', 'MERCADO PAGO · fulano.demo.mp', '', 'fulano  demo');
  assert.equal(t.llamadas.length, 1);
});

const ROJO = [{ tipo: 'CUENTA', otro: 'otrojugador', oficina: 'P9', veces: 3, ultima: '2026-12-10T12:00:00Z', titular: 'Fulano Demo', revisado: null }];

test('cuenta de otro usuario: rechazar avisa al jugador sin nombrar al otro usuario', async () => {
  const t = armar([cruce(ROJO), { data: { ok: true, decision: 'RECHAZADO', alerta: false, anotados: 1 } }]);
  const p = t.globals.nodoCobroRevisar(12, INFO);
  await tick();
  assert.ok(t.overlay(), 'muestra el cartel');
  assert.match(t.overlay()._html, /Esta cuenta ya cobró en otro usuario/);
  await t.elementos.get('nodoCobroRechazar').onclick();
  const r = await p;
  assert.equal(r.seguir, false);
  assert.equal(r.cerrar, true);
  assert.equal(t.llamadas[1].params.p_decision, 'RECHAZADO');
  assert.equal(t.rechazos[0].estado, 'RECHAZADA');
  assert.doesNotMatch(t.rechazos[0].extra.motivo, /otrojugador/);
  assert.doesNotMatch(t.avisos[0].t, /otrojugador/);
  assert.match(t.avisos[0].t, /un solo usuario/);
});

test('pagar igual sin motivo queda como alerta máxima y lo dice la nota del retiro', async () => {
  const t = armar([cruce(ROJO), { data: { ok: true, decision: 'PAGADO_SIN_MOTIVO', alerta: true, anotados: 1 } }], { motivo: '' });
  const p = t.globals.nodoCobroRevisar(13, INFO);
  await tick();
  await t.elementos.get('nodoCobroPagar').onclick();
  const r = await p;
  assert.equal(r.seguir, true);
  assert.equal(t.llamadas[1].params.p_decision, 'PAGADO');
  assert.equal(t.llamadas[1].params.p_motivo, '');
  assert.match(r.nota, /SIN MOTIVO/);
  assert.ok(t.toasts.some(x => /alerta máxima/.test(x.m)));
});

test('pagar igual: si el servidor no lo anota, se paga igual y queda en la nota (nunca bloqueo absoluto)', async () => {
  const t = armar([cruce(ROJO), { error: { code: 'X' } }]);
  const p = t.globals.nodoCobroRevisar(14, INFO);
  await tick();
  await t.elementos.get('nodoCobroPagar').onclick();
  const r = await p;
  assert.equal(r.seguir, true);
  assert.match(r.nota, /Pagado igual: lo habló con la encargada/);
  assert.ok(t.toasts.some(x => /queda escrito en la nota/.test(x.m)));
});

test('mismo titular: se responde "es otra persona" y recién ahí se puede seguir', async () => {
  const VIOLETA = [{ tipo: 'TITULAR', otro: 'tocayo', oficina: 'P9', veces: 1, ultima: '2026-12-01T12:00:00Z', titular: 'Demo Fulano', billetera: 'NARANJA X', revisado: null }];
  const t = armar([cruce(VIOLETA), { data: { ok: true, decision: 'OTRA_PERSONA', alerta: false, anotados: 1 } }]);
  let listo = false;
  const p = t.globals.nodoCobroRevisar(15, INFO).then(r => { listo = true; return r; });
  await tick();
  t.elementos.get('nodoCobroSeguir').onclick();
  await tick();
  assert.equal(listo, false, 'no sigue sin responder');
  const otra = t.overlay().botones.find(b => b.attrs['data-resp'] === 'OTRA');
  await otra.onclick();
  assert.equal(t.llamadas[1].params.p_decision, 'OTRA_PERSONA');
  assert.match(t.overlay()._html, /Seguir con el pago/);
  t.elementos.get('nodoCobroSeguir').onclick();
  assert.equal((await p).seguir, true);
});

test('mismo titular: "es la misma persona" pasa a rechazar o pagar igual', async () => {
  const VIOLETA = [{ tipo: 'TITULAR', otro: 'segunda', oficina: 'P9', veces: 2, ultima: '2026-12-01T12:00:00Z', titular: 'Demo Fulano', revisado: null }];
  const t = armar([cruce(VIOLETA), { data: { ok: true, decision: 'MISMA_PERSONA', alerta: false, anotados: 1 } }]);
  const p = t.globals.nodoCobroRevisar(16, INFO);
  await tick();
  await t.overlay().botones.find(b => b.attrs['data-resp'] === 'MISMA').onclick();
  assert.ok(t.elementos.get('nodoCobroRechazar'));
  assert.ok(t.elementos.get('nodoCobroPagar'));
  t.elementos.get('nodoCobroAhoraNo').onclick();
  await p;
});
