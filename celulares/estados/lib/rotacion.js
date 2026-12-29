'use strict';
/*
 * Motor de rotación.
 *
 * Arma el plan de flyers por línea (celular/cuenta), día y turno.
 * Cada turno pide N fotos. Para elegirlas se puntúa cada foto candidata:
 *   - cuánto hace (o falta) que salió: cuanto más lejos, mejor
 *   - si ya salió el mismo día: descartada (salvo que no quede otra)
 *   - si salió hace menos que la separación mínima: descartada (salvo que no quede otra)
 *   - si viene saliendo el mismo día de la semana en el mismo turno: penaliza
 *     (es lo que hace que "todos los días se publique lo mismo")
 *   - si su carpeta solo vale para pocos días/turnos: bonifica, porque tiene menos oportunidades
 *   - un poco de azar para que dos semanas no queden iguales
 * El plan ya armado (pasado y futuro) funciona como historial.
 */

const HORA = 3600000;

const pad = n => String(n).padStart(2, '0');
function fechaStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseFecha(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
function sumarDias(s, n) { const d = parseFecha(s); d.setDate(d.getDate() + n); return fechaStr(d); }
function diaSemana(s) { return parseFecha(s).getDay(); }
function minutos(h) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(h || '')); return m ? Math.min(23, +m[1]) * 60 + Math.min(59, +m[2]) : 0; }
function momento(fecha, hora) { const d = parseFecha(fecha); d.setHours(0, minutos(hora), 0, 0); return d.getTime(); }
const esFecha = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

function turnosOrdenados(config) { return [...(config.turnos || [])].sort((a, b) => minutos(a.hora) - minutos(b.hora)); }
function cantidad(config, dow, turnoId) {
  const v = parseInt(config.cantidades?.[dow]?.[turnoId], 10);
  return Number.isFinite(v) ? Math.max(0, Math.min(30, v)) : 0;
}

// Una línea que no sube estados (el celular de una billetera) o que esta oficina eligió no ver no lleva flyers.
const subeEstados = l => l.estados !== false && !l.oculta;

function obtenerSlot(db, linea, fecha, turno) { return db.plan?.[linea]?.[fecha]?.[turno] || null; }
function escribirSlot(db, linea, fecha, turno, slot) {
  if (!slot) {
    const d = db.plan?.[linea]?.[fecha];
    if (d) { delete d[turno]; if (!Object.keys(d).length) delete db.plan[linea][fecha]; }
    return;
  }
  db.plan[linea] ||= {};
  db.plan[linea][fecha] ||= {};
  db.plan[linea][fecha][turno] = slot;
}
// Un turno publicado, enviado al celular o bloqueado no se toca al regenerar.
function slotFijo(s) { return !!(s && (s.publicado || s.enviado || s.bloqueado)); }

// Las carpetas "obligatorias" (eventos: un sábado, el 25, el 31…) no entran al sorteo: sus flyers van sí o sí
// en cada turno de cada celular los días que les tocan (ver obligatorias()).
function enPool(db, f) { const c = db.carpetas[f.carpeta]; return !!(c && c.rot && !c.obligatoria && !f.pausada); }
function cumpleReglas(c, f, linea, dow, turno, fecha) {
  if (!c || !c.rot || f.pausada) return false;
  if (c.dias && c.dias.length && !c.dias.includes(dow)) return false;
  // Carpeta con fechas: sólo esos días. Sin fecha (cuentas por día de la semana) no se cuenta.
  if (c.fechas && c.fechas.length && !(fecha && c.fechas.includes(fecha))) return false;
  if (c.turnos && c.turnos.length && !c.turnos.includes(turno)) return false;
  if (c.lineas && c.lineas.length && !c.lineas.includes(linea)) return false;
  return true;
}
function elegible(db, f, linea, dow, turno, fecha) {
  const c = db.carpetas[f.carpeta];
  return !!c && !c.obligatoria && cumpleReglas(c, f, linea, dow, turno, fecha);
}
// Flyers que tienen que salir sí o sí en ese turno de esa línea (carpetas obligatorias que tocan ese día).
function obligatorias(db, linea, fecha, dow, turno) {
  return Object.values(db.fotos)
    .filter(f => { const c = db.carpetas[f.carpeta]; return !!c && !!c.obligatoria && cumpleReglas(c, f, linea, dow, turno, fecha); })
    .sort((a, b) => (a.subido || 0) - (b.subido || 0) || String(a.id).localeCompare(String(b.id)))
    .map(f => f.id);
}

/*
 * Un día, una carpeta (Juan, 29/12: "una rotación entre carpetas de estados por día: una de explicación del panel, otra de
 * flyers comunes y otra de premios"). config.porDia = { activa, desde, orden: [carpetas] }: el día "desde" le toca a la
 * primera, al otro día a la segunda, y así. Sus flyers salen primero; los de las demás sólo completan. Una carpeta sin
 * flyers no cuenta (no deja a otra dos días seguidos); si por sus días o fechas no corresponde, le toca a la que sigue.
 * Sin esto activado, nada cambia.
 */
function ordenPorDia(db) {
  const r = db.config.porDia;
  if (!r || !r.activa || !Array.isArray(r.orden)) return [];
  const conFlyers = new Set(Object.values(db.fotos).filter(f => !f.pausada).map(f => f.carpeta));
  return r.orden.filter(n => { const c = db.carpetas[n]; return !!c && c.rot && !c.obligatoria && conFlyers.has(n); });
}
function carpetaDelDia(db, fecha, orden = ordenPorDia(db)) {
  if (!orden.length) return '';
  const r = db.config.porDia;
  const dia = Math.round((parseFecha(fecha) - parseFecha(esFecha(r.desde) ? r.desde : fecha)) / (24 * HORA)), dow = diaSemana(fecha);
  for (let k = 0; k < orden.length; k++) {
    const n = orden[(((dia + k) % orden.length) + orden.length) % orden.length], c = db.carpetas[n];
    if (!(c.dias?.length && !c.dias.includes(dow)) && !(c.fechas?.length && !c.fechas.includes(fecha))) return n;
  }
  return '';
}
// { fecha: carpeta } de los próximos días ('' = no hay una por día).
function carpetasPorDia(db, desde, dias) {
  const out = {}, orden = ordenPorDia(db);
  for (let i = 0; i < dias; i++) { const f = sumarDias(desde, i); out[f] = carpetaDelDia(db, f, orden); }
  return out;
}

function tiposDeSlot(config) {
  const out = [];
  for (let dow = 0; dow < 7; dow++) {
    for (const t of turnosOrdenados(config)) {
      const n = cantidad(config, dow, t.id);
      if (n > 0) out.push({ dow, turno: t.id, n });
    }
  }
  return out;
}

// Separación ideal entre apariciones de una misma foto, por línea.
function resumen(db) {
  const config = db.config;
  const tipos = tiposDeSlot(config);
  const pool = Object.values(db.fotos).filter(f => enPool(db, f));
  const demanda = tipos.reduce((a, s) => a + s.n, 0);
  const fija = config.separacionHoras > 0 ? config.separacionHoras : 0;
  const porLinea = {};
  for (const l of config.lineas) {
    const elegibles = pool.filter(f => tipos.some(s => elegible(db, f, l.id, s.dow, s.turno))).length;
    const auto = elegibles && demanda ? 168 * elegibles / demanda : 168;
    const ideal = Math.max(4, Math.min(Math.max(fija, auto), 24 * 21));
    const minimo = fija ? fija : Math.min(auto * 0.6, 72);
    porLinea[l.id] = { elegibles, demanda, auto, ideal, minimo };
  }
  return { pool: pool.length, demanda, porLinea };
}

function agregarEvento(m, id, s) {
  let a = m.get(id);
  if (!a) m.set(id, a = []);
  a.push({ linea: s.linea, fecha: s.fecha, turno: s.turno, dow: s.dow, t: s.t });
}

function crearContexto(db, ignorar) {
  const config = db.config;
  const turnos = turnosOrdenados(config);
  const horaDe = {};
  for (const t of turnos) horaDe[t.id] = t.hora;
  const eventos = new Map();
  for (const [linea, dias] of Object.entries(db.plan || {})) {
    for (const [fecha, slots] of Object.entries(dias || {})) {
      const dow = diaSemana(fecha);
      for (const [turno, slot] of Object.entries(slots || {})) {
        if (!(turno in horaDe) || (ignorar && ignorar(linea, fecha, turno))) continue;
        const t = momento(fecha, horaDe[turno]);
        for (const id of slot.fotos || []) agregarEvento(eventos, id, { linea, fecha, turno, dow, t });
      }
    }
  }
  const pool = Object.values(db.fotos).filter(f => enPool(db, f));
  const tipos = tiposDeSlot(config);
  const total = tipos.length * config.lineas.length || 1;
  const escasez = new Map();
  for (const f of pool) {
    let c = 0;
    for (const l of config.lineas) for (const s of tipos) if (elegible(db, f, l.id, s.dow, s.turno)) c++;
    escasez.set(f.id, 1 - c / total);
  }
  return { db, config, turnos, horaDe, eventos, pool, escasez, res: resumen(db), compartido: !!config.lineasComparten, orden: ordenPorDia(db) };
}

function puntuar(ctx, f, s, otras, delDia) {
  const L = ctx.res.porLinea[s.linea] || { ideal: 72, minimo: 20 };
  const evs = ctx.eventos.get(f.id) || [];
  let gap = Infinity, mismoDia = false, patron = 0, cerca = 0, previo = null;
  for (const e of evs) {
    if (!ctx.compartido && e.linea !== s.linea) continue;
    const d = Math.abs(s.t - e.t) / HORA;
    if (d < gap) gap = d;
    if (e.fecha === s.fecha) mismoDia = true;
    if (e.dow === s.dow && e.turno === s.turno && d <= 24 * 22) patron++;
    if (d <= 24 * 7) cerca++;
    if (e.t < s.t && (!previo || e.t > previo.t)) previo = e;
  }
  let p = gap === Infinity ? 1.6 : Math.min(gap / L.ideal, 1.5);
  p -= Math.min(patron, 2) * 0.35;
  if (previo && previo.turno === s.turno) p -= 0.12;
  p -= cerca * 0.05;
  p += 0.35 * (ctx.escasez.get(f.id) || 0);
  const enOtraLinea = !!(otras && otras.has(f.id));
  if (enOtraLinea) p -= 0.8;
  p += Math.random() * 0.25;
  if (f.fija) p += 10;
  // La carpeta del día vuelve cada pocos días: a sus flyers les alcanza con no repetirse en el día.
  const ok = !!f.fija || (!mismoDia && gap >= (delDia ? Math.min(L.minimo, 20) : L.minimo) && !(ctx.compartido && enOtraLinea));
  return { p, ok, gap, mismoDia };
}

function elegir(ctx, s, n, excluir, otras) {
  if (n <= 0) return { ids: [], relajadas: 0 };
  const c = [], toca = carpetaDelDia(ctx.db, s.fecha, ctx.orden);
  for (const f of ctx.pool) {
    if (excluir.has(f.id) || !elegible(ctx.db, f, s.linea, s.dow, s.turno, s.fecha)) continue;
    const suya = !!toca && f.carpeta === toca;
    c.push({ id: f.id, suya, fija: !!toca && !!f.fija, ...puntuar(ctx, f, s, otras, suya) });
  }
  c.sort((a, b) => (b.ok - a.ok) || ((b.suya || b.fija) - (a.suya || a.fija)) || (b.p - a.p));
  if (toca) {
    // Si a la carpeta del día no le alcanzan los flyers, se reparten: cada turno arranca con los suyos y sigue con los de las otras.
    const libres = c.filter(x => x.suya && !x.fija && !x.mismoDia), piden = ctx.turnos.slice(ctx.turnos.findIndex(t => t.id === s.turno)).map(t => cantidad(ctx.config, s.dow, t.id)).filter(Boolean);
    if (libres.length < piden.reduce((a, x) => a + x, 0)) {
      const cupo = new Set(libres.filter(x => x.ok).slice(0, Math.ceil(libres.length / piden.length)));
      const lugar = x => (!x.ok ? 3 : x.fija || cupo.has(x) ? 0 : x.suya ? 2 : 1);
      c.sort((a, b) => lugar(a) - lugar(b)); // dentro de cada lugar sigue mandando el puntaje
    }
  }
  const el = c.slice(0, n);
  return { ids: el.map(x => x.id), relajadas: el.filter(x => !x.ok).length };
}

// Fotos que otras líneas ya tienen en el mismo día y turno.
function otrasLineas(db, linea, fecha, turno) {
  const out = new Set();
  for (const [l, dias] of Object.entries(db.plan || {})) {
    if (l === linea) continue;
    for (const id of dias?.[fecha]?.[turno]?.fotos || []) out.add(id);
  }
  return out;
}

const fmtHoras = h => h >= 48 ? `${(h / 24).toFixed(1).replace('.', ',')} días` : `${Math.round(h)} h`;

function avisos(db, ctx, st) {
  const out = [];
  if (!ctx.pool.length) {
    out.push('No hay fotos en rotación. En Galería abrí una carpeta y activá "Usar en rotación".');
    return out;
  }
  for (const l of db.config.lineas.filter(subeEstados)) {
    const r = ctx.res.porLinea[l.id];
    if (!r) continue;
    const pre = db.config.lineas.length > 1 ? `${l.nombre}: ` : '';
    if (!r.elegibles) out.push(`${pre}ninguna foto en rotación sirve para sus turnos (revisá días, turnos y líneas de las carpetas).`);
    else if (r.auto < 36) out.push(`${pre}con ${r.elegibles} fotos para ${r.demanda} publicaciones por semana, cada foto vuelve cada ~${fmtHoras(r.auto)}. Sumá fotos para más variedad.`);
  }
  if (st.cortos) out.push(`${st.cortos} turno(s) quedaron con menos fotos de las pedidas: no alcanzan las fotos que sirven para ese día y turno.`);
  if (st.relajadas) out.push(`${st.relajadas} foto(s) se repitieron antes de la separación mínima porque no había otras disponibles.`);
  return out;
}

/*
 * generar: llena el plan desde hoy (nunca toca turnos que ya pasaron).
 *   modo 'completar': respeta lo ya armado; solo llena huecos, recorta sobrantes
 *                     y reemplaza fotos borradas o que dejaron de servir.
 *   modo 'regenerar': rearma todo lo que no esté publicado, enviado o bloqueado.
 *   modo 'mezclar':   como regenerar pero respeta los turnos tocados a mano; se usa solo cuando
 *                     entran fotos nuevas a la rotación, para que aparezcan ya y no dentro de una semana.
 * El turno en curso (empezó y no terminó) se llena si está vacío o le falta un obligatorio; si ya tiene
 * fotos no se toca, porque el operador puede estar usándolas (salvo tambienAhora: el operador eligió qué va hoy).
 */
function generar(db, op = {}) {
  const config = db.config;
  const ahora = op.ahora || Date.now();
  const hoy = fechaStr(new Date(ahora));
  const modo = ['regenerar', 'mezclar'].includes(op.modo) ? op.modo : 'completar';
  const desde = esFecha(op.desde) && op.desde > hoy ? op.desde : hoy;
  const dias = Math.max(1, Math.min(62, parseInt(op.dias, 10) || config.horizonteDias || 7));
  const lineas = config.lineas.filter(subeEstados).map(l => l.id).filter(id => !op.lineas || !op.lineas.length || op.lineas.includes(id));
  const turnos = turnosOrdenados(config);

  const objetivo = [];
  for (let i = 0; i < dias; i++) {
    const fecha = sumarDias(desde, i);
    const dow = diaSemana(fecha);
    for (let k = 0; k < turnos.length; k++) {
      const t = turnos[k];
      const n = cantidad(config, dow, t.id);
      const tms = momento(fecha, t.hora);
      const fin = k + 1 < turnos.length ? momento(fecha, turnos[k + 1].hora) : momento(sumarDias(fecha, 1), '00:00');
      if (fin <= ahora) continue; // ya terminó
      const enCurso = tms <= ahora;
      for (const linea of lineas) {
        const slot = obtenerSlot(db, linea, fecha, t.id);
        const oblig = n > 0 ? obligatorias(db, linea, fecha, dow, t.id) : [];
        // Un turno ya copiado al celular (sin publicar ni bloquear) al que le falta un flyer obligatorio se
        // rehace: el del evento reemplaza la selección anterior y el turno se vuelve a copiar.
        const reabrir = !!(slot && slot.enviado && !slot.publicado && !slot.bloqueado
          && oblig.some(id => !(slot.fotos || []).includes(id)));
        if (slotFijo(slot) && !reabrir) continue;
        const antes = slot?.fotos || [];
        const quieto = enCurso && !op.tambienAhora;
        if (quieto && antes.length && oblig.every(id => antes.includes(id))) continue;
        let conservar = oblig.slice(), meta = Math.max(n, oblig.length), manual = false;
        if (slot && (modo === 'completar' || quieto || (modo === 'mezclar' && slot.manual))) {
          manual = !!slot.manual;
          const validas = antes.filter(id => db.fotos[id] && !oblig.includes(id) && (manual || elegible(db, db.fotos[id], linea, dow, t.id, fecha)));
          meta = manual ? Math.max(n, validas.length + oblig.length) : Math.max(n, oblig.length);
          conservar = oblig.concat(validas.slice(0, Math.max(0, meta - oblig.length)));
          if (!reabrir && conservar.length === meta && conservar.length === antes.length && conservar.every(id => antes.includes(id))) continue;
        }
        if (!antes.length && meta === 0) continue;
        objetivo.push({ linea, fecha, turno: t.id, dow, t: tms, n: meta, conservar, manual, antes });
      }
    }
  }

  // Se vacían primero para que lo viejo no cuente como historial.
  for (const s of objetivo) escribirSlot(db, s.linea, s.fecha, s.turno, s.conservar.length ? { fotos: s.conservar.slice(), manual: s.manual } : null);

  const ctx = crearContexto(db);
  objetivo.sort((a, b) => a.t - b.t || lineas.indexOf(a.linea) - lineas.indexOf(b.linea));
  const st = { slots: objetivo.length, asignadas: 0, relajadas: 0, cortos: 0, cambios: 0 };
  for (const s of objetivo) {
    const r = elegir(ctx, s, s.n - s.conservar.length, new Set(s.conservar), otrasLineas(db, s.linea, s.fecha, s.turno));
    const fotos = s.conservar.concat(r.ids);
    for (const id of r.ids) agregarEvento(ctx.eventos, id, s);
    st.asignadas += r.ids.length;
    st.relajadas += r.relajadas;
    if (fotos.length < s.n) st.cortos++;
    if (fotos.join() !== s.antes.join()) st.cambios++;
    escribirSlot(db, s.linea, s.fecha, s.turno, fotos.length ? { fotos, manual: s.manual, gen: ahora } : null);
  }
  return { modo, desde, dias, ...st, avisos: avisos(db, ctx, st), resumen: ctx.res };
}

function datosSlot(db, linea, fecha, turno) {
  if (!db.config.lineas.some(l => l.id === linea)) throw new Error('Línea inexistente');
  if (!esFecha(fecha)) throw new Error('Fecha inválida');
  const t = db.config.turnos.find(x => x.id === turno);
  if (!t) throw new Error('Turno inexistente');
  return { linea, fecha, turno, dow: diaSemana(fecha), t: momento(fecha, t.hora) };
}

// Cambia una sola foto de un turno por la mejor alternativa disponible.
function cambiarUna(db, { linea, fecha, turno, idx }) {
  const s = datosSlot(db, linea, fecha, turno);
  const slot = obtenerSlot(db, linea, fecha, turno);
  idx = parseInt(idx, 10);
  if (!slot || !slot.fotos || !(idx >= 0 && idx < slot.fotos.length)) throw new Error('Ese turno no tiene esa foto');
  const actual = slot.fotos[idx];
  if (obligatorias(db, linea, fecha, s.dow, turno).includes(actual)) throw new Error('Ese flyer es obligatorio ese día: sale sí o sí');
  const ctx = crearContexto(db, (l, f, tu) => l === linea && f === fecha && tu === turno);
  slot.fotos.forEach((id, i) => { if (i !== idx) agregarEvento(ctx.eventos, id, s); });
  const otras = otrasLineas(db, linea, fecha, turno);
  const rech = new Set(slot.rechazadas || []);
  let r = elegir(ctx, s, 1, new Set([...slot.fotos, ...rech]), otras);
  if (!r.ids.length && rech.size) { slot.rechazadas = []; r = elegir(ctx, s, 1, new Set(slot.fotos), otras); }
  if (!r.ids.length) throw new Error('No hay otra foto que sirva para este turno');
  slot.fotos[idx] = r.ids[0];
  slot.rechazadas = [...(slot.rechazadas || []), actual].slice(-30);
  return { foto: r.ids[0] };
}

// Rearma un turno entero intentando que no se repita ninguna de las fotos que tenía.
function rehacerSlot(db, { linea, fecha, turno }) {
  const s = datosSlot(db, linea, fecha, turno);
  const n = cantidad(db.config, s.dow, turno);
  const antes = obtenerSlot(db, linea, fecha, turno)?.fotos || [];
  const ctx = crearContexto(db, (l, f, tu) => l === linea && f === fecha && tu === turno);
  const otras = otrasLineas(db, linea, fecha, turno);
  const oblig = n > 0 ? obligatorias(db, linea, fecha, s.dow, turno) : [];
  const resto = Math.max(0, n - oblig.length);
  const r = elegir(ctx, s, resto, new Set([...antes, ...oblig]), otras);
  if (r.ids.length < resto) r.ids.push(...elegir(ctx, s, resto - r.ids.length, new Set([...r.ids, ...oblig]), otras).ids);
  const fotos = oblig.concat(r.ids);
  escribirSlot(db, linea, fecha, turno, fotos.length ? { fotos, gen: Date.now() } : null);
  return { fotos };
}

module.exports = {
  HORA, fechaStr, parseFecha, sumarDias, diaSemana, minutos, momento, esFecha,
  turnosOrdenados, cantidad, subeEstados, obtenerSlot, escribirSlot, slotFijo, enPool, elegible, obligatorias,
  resumen, generar, cambiarUna, rehacerSlot, datosSlot, fmtHoras, ordenPorDia, carpetaDelDia, carpetasPorDia,
};
