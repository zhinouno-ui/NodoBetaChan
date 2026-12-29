'use strict';
// El archivo mensual de cargas (main/nexo-archivo.js) y las cuentas que salen de él (main/nexo-ventana-cuentas.js).
// Juan, 26/12: "la idea es que esos datos de carga las gestione nodo desde un archivo mensual local"; y de NEXO faltaban
// "el apartado por turnos" y "las medias de operaciones".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createNexoArchivo, renglon, CABEZA } = require('../main/nexo-archivo.js');
const N = require('../main/nexo-ventana-cuentas.js');

const T = s => Date.parse(s + '-03:00') / 1000;
const op = (id, cuando, usuario, mov = 'CARGA', monto = 5000, estado = 'OK', operador = 'op1') => [id, T(cuando), usuario, mov, monto, 'MP 1', operador, estado];

// Un servidor de mentira con las mismas reglas que nexo_operaciones_v1 / nexo_importadas_v1: páginas, "más" y días del agente.
function oficina(ops, o = {}) {
  const s = { ops: ops.slice(), importadas: (o.importadas || []).slice(), agente: o.agente || [], pedidos: [], caido: false, t: T(o.ahora || '2026-12-29T12:00:00') };
  const carpeta = o.carpeta || fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-arch-'));
  s.pedir = async (f, a) => {
    s.pedidos.push([f, a]); if (s.caido) return { ok: false, motivo: 'SIN_CONEXION' };
    const lim = Math.min(a.p_limite, o.pagina || 3000);
    if (f === 'nexo_importadas_v1') { const l = s.importadas.slice().sort((x, y) => y[1] - x[1]); const desde = a.p_id ? l.findIndex(x => x[0] === a.p_id) + 1 : 0, p = l.slice(desde, desde + lim); return { ok: true, filas: p, sigue: desde + lim < l.length ? { fecha: p[p.length - 1][1], id: p[p.length - 1][0] } : null }; }
    let l = s.ops.slice().sort((x, y) => x[0] - y[0]);
    if (a.p_despues !== undefined) { l = l.filter(x => x[0] > a.p_despues); return { ok: true, filas: l.slice(0, lim), mas: l.length > lim, agente: s.agente }; }
    if (a.p_antes !== undefined) l = l.filter(x => x[0] < a.p_antes);
    return { ok: true, filas: l.reverse().slice(0, lim), mas: l.length > lim, agente: s.agente };
  };
  s.abrir = () => createNexoArchivo({ carpeta, pedir: s.pedir, ahora: () => s.t * 1000, pausa: 0, esperar: async () => {} });
  s.a = s.abrir(); s.carpeta = carpeta;
  s.leer = (a = s.a) => { const c = N.crear(); for (const m of a.estado().meses) c.leer(m, a.mes(m)); return c; };
  return s;
}
const renglones = (s, m) => fs.readFileSync(path.join(s.carpeta, m + '.csv'), 'utf8').split('\r\n').slice(1).filter(Boolean);

test('un archivo por mes, con un renglón por movimiento, que se abre con Excel', async () => {
  const s = oficina([op(1, '2026-11-30T23:59:59', 'ana'), op(2, '2026-12-01T00:00:01', 'beto', 'RETIRO', 12000, 'PAGADA')]);
  await s.a.sincronizar(); await s.a.terminado();
  assert.deepEqual(s.a.estado().meses, ['2026-11', '2026-12'], 'el mes es el de la Argentina, no el del servidor');
  const t = fs.readFileSync(path.join(s.carpeta, '2026-12.csv'), 'utf8');
  assert.ok(t.startsWith('\ufeff'), 'con la marca para que Excel lea los acentos');
  assert.equal(t, CABEZA + '2;01/12/2026;00:00:01;beto;Retiro;12000;MP 1;op1;Hecha\r\n');
});

test('cada movimiento se baja una vez: después se pide sólo lo nuevo y lo de las últimas 3 horas', async () => {
  const s = oficina([op(1, '2026-12-01T10:00:00', 'ana'), op(2, '2026-12-28T10:00:00', 'ana'), op(3, '2026-12-29T11:00:00', 'beto')]);
  await s.a.sincronizar(); await s.a.terminado();
  s.pedidos.length = 0; s.ops.push(op(4, '2026-12-29T11:59:00', 'caro'));
  const r = await s.a.sincronizar();
  assert.deepEqual(r.cambiaron, ['2026-12']);
  assert.deepEqual(s.pedidos.map(p => p[1].p_despues), [2], 'desde la primera de las últimas 3 horas');
  assert.equal(renglones(s, '2026-12').length, 4, 'la que ya estaba no se escribe otra vez');
  s.pedidos.length = 0; const q = await s.a.sincronizar();
  assert.deepEqual(q.cambiaron, []); assert.equal(s.pedidos.length, 1);
});

test('si algo cambia después (una carga que se anula), se agrega un renglón y vale el último', async () => {
  const s = oficina([op(1, '2026-12-29T11:00:00', 'ana', 'CARGA', 5000)]);
  await s.a.sincronizar(); await s.a.terminado();
  s.ops[0] = op(1, '2026-12-29T11:00:00', 'ana', 'CARGA', 5000, 'REVERTIDA');
  await s.a.sincronizar();
  assert.equal(renglones(s, '2026-12').length, 2, 'se agrega, no se reescribe');
  const c = s.leer(), a = T('2026-12-29T06:00:00');
  assert.equal(c.resumen(a, a + 86400).cargas, 0); assert.equal(c.resumen(a, a + 86400).anuladas, 1);
});

test('la primera vez baja todo para atrás de a páginas, y si NODO se cierra en el medio sigue por donde iba', async () => {
  const ops = Array.from({ length: 95 }, (_, i) => op(i + 1, `2026-${i < 40 ? '10' : i < 80 ? '11' : '12'}-${String(1 + i % 28).padStart(2, '0')}T10:00:00`, 'j' + i));
  const s = oficina(ops, { pagina: 10 });
  let n = 0; const real = s.pedir; const cortado = createNexoArchivo({ carpeta: s.carpeta, pedir: async (f, a) => (++n > 4 ? { ok: false, motivo: 'SIN_CONEXION' } : real(f, a)), ahora: () => s.t * 1000, pausa: 0, esperar: async () => {} });
  await cortado.sincronizar(); await cortado.terminado();
  assert.equal(cortado.estado().listo, false);
  s.pedidos.length = 0; const b = s.abrir(); await b.sincronizar(); await b.terminado();
  assert.equal(b.estado().listo, true);
  const c = s.leer(b); assert.equal(c.jugadores(s.t).length, 95, 'están los 95');
  assert.equal(['2026-10', '2026-11', '2026-12'].reduce((x, m) => x + renglones(s, m).length, 0), 95, 'sin repetidos');
  assert.ok(!s.pedidos.some(p => p[1].p_antes > 60), 'no volvió a bajar lo que ya tenía');
});

test('los días de antes de NODO salen de lo del agente, sin contar dos veces', async () => {
  const s = oficina([op(1, '2026-12-01T10:00:00', 'ana'), op(2, '2026-12-05T10:00:00', 'ana')],
    { agente: ['2026-12-01'], importadas: [op(-1, '2026-12-01T10:00:00', 'ana'), op(-2, '2026-12-01T11:00:00', 'beto')] });
  await s.a.sincronizar(); await s.a.terminado();
  const c = s.leer(); assert.equal(c.jugadores(s.t).reduce((x, j) => x + j.cargas, 0), 3);
  assert.equal(c.ficha('ana', s.t).cargas, 2);
});

test('cuando el mes termina se ordena una vez y queda un renglón por movimiento', async () => {
  const s = oficina([op(1, '2026-12-31T22:00:00', 'ana')], { ahora: '2026-12-31T22:05:00' });
  await s.a.sincronizar(); await s.a.terminado();
  s.ops[0] = op(1, '2026-12-31T22:00:00', 'ana', 'CARGA', 5000, 'REVERTIDA'); await s.a.sincronizar();
  assert.equal(renglones(s, '2026-12').length, 2);
  s.t = T('2027-01-01T04:00:00'); s.ops.push(op(2, '2027-01-01T03:59:00', 'beto')); await s.a.sincronizar(); await s.a.terminado();
  assert.equal(renglones(s, '2026-12').length, 1); assert.match(renglones(s, '2026-12')[0], /Anulada$/);
  assert.equal(renglones(s, '2027-01').length, 1);
});

test('si alguien toca o borra el archivo, se arma de nuevo; con el servidor caído no se rompe nada', async () => {
  const s = oficina([op(1, '2026-12-01T10:00:00', 'ana'), op(2, '2026-12-02T10:00:00', 'beto')]);
  await s.a.sincronizar(); await s.a.terminado();
  fs.writeFileSync(path.join(s.carpeta, '2026-12.csv'), 'x');
  const b = s.abrir(); s.caido = true;
  const r = await b.sincronizar(); assert.equal(r.ok, false); assert.equal(r.motivo, 'SIN_CONEXION');
  s.caido = false; await b.sincronizar(); await b.terminado();
  assert.equal(renglones(s, '2026-12').length, 2);
});

test('un nombre raro no corta el renglón ni se vuelve fórmula al abrirlo', () => {
  assert.equal(renglon([1, T('2026-12-01T10:00:00'), '=HYPERLINK("x");a\nb', 'CARGA', 10.5, '', '', 'OK']).split(';').length, 9);
  const c = N.crear(); c.leer('2026-12', CABEZA + renglon([1, T('2026-12-01T10:00:00'), '=uno', 'CARGA', 10.5, '', '', 'OK']));
  const f = c.filas(0, Infinity)[0]; assert.equal(f.usuario, '=uno'); assert.equal(f.monto, 10.5);
});

// ── turnos, medias, meses ──
const arma = l => { const c = N.crear(), por = new Map(); for (const f of l) { const m = new Date((f[1] - 10800) * 1000).toISOString().slice(0, 7); por.set(m, (por.get(m) || CABEZA) + renglon(f)); } for (const [m, t] of por) c.leer(m, t); return c; };

test('los turnos van de 6 a 14, de 14 a 22 y de 22 a 6: la madrugada es de la noche anterior', () => {
  const dia = N.diaOp(T('2026-12-28T12:00:00'));
  for (const [h, t] of [['06:00:00', 0], ['13:59:59', 0], ['14:00:00', 1], ['21:59:59', 1], ['22:00:00', 2]]) { const x = T('2026-12-28T' + h); assert.equal(N.turnoDe(x), t, h); assert.equal(N.diaOp(x), dia); }
  const madrugada = T('2026-12-29T05:59:59'); assert.equal(N.turnoDe(madrugada), 2); assert.equal(N.diaOp(madrugada), dia);
});

test('cada turno dice cuántas cargas, la media, quién las hizo y cuánto quedó', () => {
  const c = arma([op(1, '2026-12-28T07:00:00', 'ana', 'CARGA', 1000), op(2, '2026-12-28T08:00:00', 'beto', 'CARGA', 5000, 'OK', 'op2'), op(3, '2026-12-28T09:00:00', 'ana', 'RETIRO', 2000, 'PAGADA'),
    op(4, '2026-12-28T09:30:00', 'ana', 'CARGA', 9000, 'ERROR'), op(5, '2026-12-28T10:00:00', 'ana', 'BONO', 500), op(6, '2026-12-28T15:00:00', 'ana', 'CARGA', 7000)]);
  const t = c.turno(N.diaOp(T('2026-12-28T07:00:00')), 0, T('2026-12-29T12:00:00'));
  assert.deepEqual([t.cargas, t.plata, t.media, t.jugadores, t.retiros, t.retirado, t.neto, t.bonos], [2, 6000, 3000, 2, 1, 2000, 4000, 500], 'ni la que falló, ni el bono, ni la de la tarde');
  assert.deepEqual(t.operadores.map(o => [o.operador, o.cargas, o.retiros]), [['op1', 1, 1], ['op2', 1, 0]]);
  assert.equal(t.estado, 'TERMINADO');
});

test('"lo normal" es el promedio del mismo día y turno de las últimas 4 semanas; el turno en curso se compara hasta la hora que es', () => {
  const l = []; let id = 0;
  for (const d of ['01', '08', '15', '22']) for (let i = 0; i < 4; i++) l.push(op(++id, `2026-12-${d}T${String(7 + i * 2).padStart(2, '0')}:00:00`, 'j' + i, 'CARGA', 1000));
  l.push(op(++id, '2026-12-29T07:30:00', 'ana', 'CARGA', 3000));
  const c = arma(l), dia = N.diaOp(T('2026-12-29T07:00:00')), t = c.turno(dia, 0, T('2026-12-29T09:30:00'));
  assert.equal(t.estado, 'AHORA'); assert.equal(t.cargas, 1);
  assert.equal(t.normal.cargas, 2, 'a las 9:30 lo normal son 2 (las de las 7 y las 9)'); assert.equal(t.diaNormal.cargas, 4, 'y 4 en el turno entero');
  assert.equal(c.turno(dia, 1, T('2026-12-29T09:30:00')).estado, 'FALTA');
});

test('mes a mes: el que está en curso se compara con los mismos días del anterior', () => {
  const l = []; let id = 0;
  for (let d = 1; d <= 30; d++) l.push(op(++id, `2026-11-${String(d).padStart(2, '0')}T10:00:00`, 'j' + d % 5, 'CARGA', 1000));
  for (let d = 1; d <= 10; d++) l.push(op(++id, `2026-12-${String(d).padStart(2, '0')}T10:00:00`, 'j' + d % 5, 'CARGA', 2000));
  const m = arma(l).porMes(T('2026-12-10T12:00:00'));
  const dic = m[m.length - 1];
  assert.equal(dic.enCurso, true); assert.equal(dic.cargas, 10); assert.equal(dic.contra.cargas, 10, 'contra los primeros 10 días de noviembre, no contra 30'); assert.equal(dic.contra.media, 1000);
});

test('cada jugador está en un solo casillero, según su propio ritmo', () => {
  const l = []; let id = 0; const dia = d => new Date(Date.UTC(2026, 11, 29) - d * 864e5).toISOString().slice(0, 10);
  const cargas = (u, dias) => dias.forEach(d => l.push(op(++id, dia(d) + 'T10:00:00', u)));
  cargas('diario', [10, 9, 8, 7, 6, 5]); cargas('semanal', [40, 33, 26, 19, 12, 5]); cargas('hoy', [3, 2, 0]); cargas('viejo', [120, 121]); cargas('largo', [45]);
  const c = arma(l.sort((a, b) => a[1] - b[1])), ahora = T('2026-12-29T12:00:00'), por = Object.fromEntries(c.jugadores(ahora).map(j => [j.usuario, j]));
  assert.deepEqual(Object.fromEntries(Object.entries(por).map(([k, j]) => [k, j.tramo])), { diario: 'RITMO', semanal: 'EN_RITMO', hoy: 'JUGANDO', viejo: 'ANTES', largo: 'LARGO' });
  const s = (j, x) => N.situacion(por[j], Object.assign({ tel: '1155550101' }, x), ahora).caja;
  assert.equal(s('diario'), 'RITMO');
  assert.equal(s('diario', { n: 1, ult: ahora - 3600, vuelve: ahora + 86400 }), 'ESPERANDO', 'ya se le escribió');
  assert.equal(s('diario', { n: 1, ult: ahora - 9 * 86400 + 86400 * 5, vuelve: ahora - 1 }), 'VUELVEN', 'se cumplió el plazo y no cargó');
  assert.equal(s('diario', { n: 4, ult: ahora - 3600 }), 'NO_MAS', 'cuatro mensajes como mucho');
  assert.equal(s('diario', { n: 3, ult: ahora - 30 * 86400 }), 'RITMO', 'los mensajes de antes de su última carga no cuentan');
  assert.equal(s('diario', { tel: '' }), 'SIN_TEL'); assert.equal(s('diario', { fuera: 'NO_QUIERE' }), 'NO_MAS'); assert.equal(s('hoy', { fuera: 'NO_QUIERE' }), 'JUGANDO', 'al que está jugando no hace falta escribirle');
});

test('mismo teléfono: aparece una vez, y lo ya decidido no vuelve', () => {
  const j = (u, tel, mes) => ({ clave: u, usuario: u, tel, mes, total: mes, ultima: 1 }), l = [j('ana', '1', 10), j('beto', '1', 20), j('caro', '2', 5)];
  assert.deepEqual(N.mismoTelefono(l, x => x.tel, []).map(g => g.us.map(u => u.usuario)), [['beto', 'ana']]);
  assert.deepEqual(N.mismoTelefono(l, x => x.tel, [['beto', 'ana']]), []);
});
