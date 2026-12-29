'use strict';
const fs = require('node:fs');
const path = require('node:path');

// ── EL ARCHIVO DE CARGAS DE NEXO: UNO POR MES, EN ESTA PC ────────────────────────────────────
//
// Juan, 26/12: "la idea es que esos datos de carga las gestione nodo desde un archivo mensual local".
//
// nexo-datos/<oficina>/2026-12.csv tiene un renglón por carga o retiro y se abre con Excel. Cada movimiento se
// baja una sola vez: después sólo se pide lo nuevo, y un mes que ya pasó no se vuelve a pedir nunca. Siempre se
// agrega al final. Si algo cambia después de guardado (una carga que se anula), se agrega otro renglón con el
// mismo número y vale el último. Cuando el mes termina se ordena una vez y queda un renglón por movimiento.
//
// La primera vez en una PC baja todo para atrás, de lo más nuevo a lo más viejo, y se puede usar mientras tanto.
// Los días de antes de que la oficina usara NODO salen de lo que se importó del agente (número negativo).

const PAGINA = 3000;
const VENTANA = 3 * 3600 + 600;   // lo de las últimas 3 horas todavía puede cambiar: se vuelve a mirar
const ARGENTINA = 3 * 3600;
const CABEZA = '\ufeffnumero;fecha;hora;usuario;movimiento;monto;billetera;operador;estado\r\n';
const MOVIMIENTOS = { CARGA: 'Carga', RETIRO: 'Retiro', BONO: 'Bono', DEVOLUCION: 'Devolucion' };
const ESTADOS = { OK: 'Hecha', PAGADA: 'Hecha', ACREDITADA: 'Hecha', COMPLETADA: 'Hecha', APROBADA: 'Hecha', REVERTIDA: 'Anulada', ANULADA: 'Anulada', SIN_COMPROBAR: 'Sin comprobar' };

const local = (t) => new Date((Number(t) - ARGENTINA) * 1000).toISOString();
const diaDe = (t) => local(t).slice(0, 10);
const mesDe = (t) => local(t).slice(0, 7);
// Un nombre lo escribe el jugador: ni corta el renglón ni se convierte en fórmula al abrirlo con Excel.
function limpio(v) {
  const s = String(v == null ? '' : v).replace(/[;"\r\n\t]+/g, ' ').trim().slice(0, 80);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}
function renglon([id, t, usuario, movimiento, monto, billetera, operador, estado]) {
  const d = local(t);
  return [id, d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4), d.slice(11, 19), limpio(usuario), MOVIMIENTOS[movimiento] || limpio(movimiento),
    String(monto).replace('.', ','), limpio(billetera), limpio(operador), ESTADOS[estado] || 'No se hizo'].join(';') + '\r\n';
}

function createNexoArchivo({ carpeta, pedir, ahora = () => Date.now(), alAvanzar = () => {}, pausa = 120, esperar = (ms) => new Promise((l) => setTimeout(l, ms)) }) {
  const archivoEstado = path.join(carpeta, 'estado.json');
  const rutaMes = (m) => path.join(carpeta, m + '.csv');
  const NUEVO = () => ({ v: 1, ultimo: 0, antes: null, completo: false, agente: [], importadas: null, listo: false, ordenar: [], mes: '', recientes: [], bytes: {}, al: 0 });
  let e = null, agente = new Set(), recientes = new Map(), corriendo = null, bajando = null, parar = false;
  const sinGuardar = new Map();   // renglones que no entraron porque el archivo está abierto en otro programa

  function cargar() {
    if (e) return;
    try { e = Object.assign(NUEVO(), JSON.parse(fs.readFileSync(archivoEstado, 'utf8'))); if (e.v !== 1) e = null; } catch (_) { e = null; }
    // Si falta un mes o quedó más corto de lo que se guardó, alguien lo tocó: se rehace entero.
    if (e) for (const m of Object.keys(e.bytes)) { let n = -1; try { n = fs.statSync(rutaMes(m)).size; } catch (_) {} if (n < e.bytes[m]) { e = null; break; } }
    if (!e) { e = NUEVO(); vaciar(); }
    agente = new Set(e.agente); recientes = new Map(e.recientes.map(([id, t, f, vieja]) => [id, { t, f, vieja }]));
  }
  function vaciar() {
    let l = []; try { l = fs.readdirSync(carpeta); } catch (_) {}
    for (const f of l) if (/^\d{4}-\d{2}\.csv(\.tmp)?$/.test(f) || f === 'estado.json') try { fs.unlinkSync(path.join(carpeta, f)); } catch (_) {}
    sinGuardar.clear();
  }
  function guardarEstado() {
    // Con renglones sin guardar no se avanza en el disco: si NODO se cierra, la próxima vez se vuelven a pedir.
    if (sinGuardar.size) return;
    e.recientes = [...recientes].map(([id, x]) => [id, x.t, x.f, x.vieja ? 1 : 0]);
    try { fs.mkdirSync(carpeta, { recursive: true }); fs.writeFileSync(archivoEstado + '.tmp', JSON.stringify(e)); fs.renameSync(archivoEstado + '.tmp', archivoEstado); } catch (_) {}
  }
  function agregar(m, texto) {
    const debe = (sinGuardar.get(m) || '') + texto;
    try {
      fs.mkdirSync(carpeta, { recursive: true });
      const f = rutaMes(m);
      fs.appendFileSync(f, (fs.existsSync(f) ? '' : CABEZA) + debe, 'utf8');
      e.bytes[m] = fs.statSync(f).size;
      sinGuardar.delete(m);
    } catch (_) { sinGuardar.set(m, debe); }
  }

  // Guarda una página y devuelve qué meses cambiaron. "nuevas" = lo último, donde puede venir algo que ya se tenía.
  function guardarFilas(filas, nuevas) {
    const porMes = new Map(), s = Math.floor(ahora() / 1000);
    for (const f of filas) {
      const id = Number(f[0]), t = Number(f[1]);
      if (!Number.isFinite(id) || !(t > 0) || !String(f[2] || '').trim()) continue;
      if (id > 0 && agente.has(diaDe(t))) continue;   // ese día está completo en lo del agente
      if (nuevas) {
        const firma = f.slice(2).join('|'), x = recientes.get(id);
        if (x && x.f === firma) continue;
        // Una carga vieja que se anuló hoy viene junto con su devolución: se recuerda, pero no se vuelve a pedir desde ahí.
        const vieja = t <= s - VENTANA; recientes.set(id, { t: vieja ? s : t, f: firma, vieja });
      }
      const m = mesDe(t); porMes.set(m, (porMes.get(m) || '') + renglon(f));
    }
    for (const [m, x] of porMes) agregar(m, x);
    return [...porMes.keys()];
  }

  async function lonuevo() {
    cargar();
    for (const m of [...sinGuardar.keys()]) agregar(m, '');
    const cambiaron = new Set(), s = () => Math.floor(ahora() / 1000);
    if (!e.ultimo) {
      const r = await pedir('nexo_operaciones_v1', { p_limite: PAGINA });
      if (!r || r.ok !== true || !Array.isArray(r.filas)) return { ok: false, motivo: (r && r.motivo) || 'SERVIDOR' };
      e.agente = Array.isArray(r.agente) ? r.agente : []; agente = new Set(e.agente);
      const filas = r.filas.slice().reverse(), ids = filas.map((f) => Number(f[0]));
      for (const f of filas) if (Number(f[1]) > s() - VENTANA) recientes.set(Number(f[0]), { t: Number(f[1]), f: f.slice(2).join('|') });
      guardarFilas(filas).forEach((m) => cambiaron.add(m));
      e.ultimo = ids.length ? ids[ids.length - 1] : 0; e.antes = ids.length ? ids[0] : null; e.completo = r.mas !== true;
      if (!e.agente.length) e.importadas = 'listo';
      e.mes = mesDe(s());
    } else {
      for (const [id, x] of recientes) if (x.t < s() - VENTANA) recientes.delete(id);
      let desde = e.ultimo; for (const [id, x] of recientes) if (!x.vieja) desde = Math.min(desde, id - 1);
      for (;;) {
        const r = await pedir('nexo_operaciones_v1', { p_despues: desde, p_limite: PAGINA });
        if (!r || r.ok !== true || !Array.isArray(r.filas)) return { ok: false, motivo: (r && r.motivo) || 'SERVIDOR', cambiaron: [...cambiaron] };
        guardarFilas(r.filas, true).forEach((m) => cambiaron.add(m));
        for (const f of r.filas) { const id = Number(f[0]); if (id > e.ultimo) e.ultimo = id; if (id > desde) desde = id; }
        if (r.mas !== true) break;
        guardarEstado();
      }
      // Empezó otro mes: el que terminó se ordena una vez y no se toca más.
      const m = mesDe(s() - VENTANA); if (e.mes && m > e.mes) { e.ordenar.push(e.mes); e.mes = m; }
    }
    e.al = ahora(); guardarEstado();
    return { ok: true, cambiaron: [...cambiaron] };
  }

  // Todo lo viejo, una sola vez por PC. Si NODO se cierra en el medio, sigue por donde iba.
  async function loviejo() {
    let fallos = 0;
    while (!parar && !(e.completo && e.importadas === 'listo')) {
      const deNodo = !e.completo;
      const r = deNodo ? await pedir('nexo_operaciones_v1', { p_antes: e.antes, p_limite: PAGINA })
        : await pedir('nexo_importadas_v1', Object.assign({ p_limite: PAGINA }, e.importadas ? { p_fecha: e.importadas.fecha, p_id: e.importadas.id } : {}));
      if (parar) return;
      if (!r || r.ok !== true || !Array.isArray(r.filas)) { if (++fallos > 4) return; await esperar(2000 * fallos); continue; }
      fallos = 0;
      const cambiaron = guardarFilas(r.filas);
      if (deNodo) { if (r.filas.length) e.antes = Number(r.filas[r.filas.length - 1][0]); e.completo = r.mas !== true || !r.filas.length; }
      else e.importadas = r.sigue && r.filas.length ? r.sigue : 'listo';
      guardarEstado(); alAvanzar({ cambiaron, listo: false });
      await esperar(pausa);
    }
    if (parar) return;
    if (!e.listo) { e.listo = true; e.ordenar = Object.keys(e.bytes); guardarEstado(); alAvanzar({ cambiaron: [], listo: true }); }
    await ordenarPendientes();
  }

  async function ordenarPendientes() {
    for (const m of e.ordenar.slice()) {
      if (parar) return;
      if (ordenar(m)) { e.ordenar = e.ordenar.filter((x) => x !== m); guardarEstado(); }
      await esperar(pausa);
    }
  }
  function ordenar(m) {
    if (sinGuardar.has(m)) return false;
    try {
      const por = new Map();
      for (const l of fs.readFileSync(rutaMes(m), 'utf8').split('\r\n').slice(1)) { const c = l.split(';'); if (c.length === 9) por.set(c[0], [c[1].slice(6) + c[1].slice(3, 5) + c[1].slice(0, 2) + c[2], l]); }
      const l = [...por.entries()].sort((a, b) => (a[1][0] < b[1][0] ? -1 : a[1][0] > b[1][0] ? 1 : Number(a[0]) - Number(b[0]))).map((x) => x[1][1]);
      const f = rutaMes(m);
      fs.writeFileSync(f + '.tmp', CABEZA + l.join('\r\n') + (l.length ? '\r\n' : ''), 'utf8'); fs.renameSync(f + '.tmp', f);
      e.bytes[m] = fs.statSync(f).size; return true;
    } catch (_) { return false; }
  }

  // Una sola vez a la vez: si ya se está mirando, se espera a esa. Lo viejo sigue solo, atrás.
  function sincronizar() {
    if (corriendo) return corriendo;
    corriendo = lonuevo().catch(() => ({ ok: false, motivo: 'ARCHIVO' })).then((r) => {
      corriendo = null;
      if (r.ok && !parar && !bajando && (!e.listo || e.ordenar.length)) bajando = loviejo().catch(() => {}).then(() => { bajando = null; });
      return Object.assign(r, estado());
    });
    return corriendo;
  }
  function estado() {
    cargar();
    const meses = [...new Set([...Object.keys(e.bytes), ...sinGuardar.keys()])].sort();
    return { meses, listo: e.listo, al: e.al, agente: e.agente.length ? [e.agente[0], e.agente[e.agente.length - 1]] : null, abierto: sinGuardar.size > 0 };
  }
  function mes(m) {
    if (!/^\d{4}-\d{2}$/.test(String(m || ''))) return '';
    let s = ''; try { s = fs.readFileSync(rutaMes(m), 'utf8'); } catch (_) {}
    return sinGuardar.has(m) ? (s || CABEZA) + sinGuardar.get(m) : s;
  }
  // Por si el archivo quedó mal: se borra lo de esta oficina y se baja de nuevo.
  async function rehacer() { parar = true; if (corriendo) await corriendo; if (bajando) await bajando; parar = false; vaciar(); e = NUEVO(); agente = new Set(); recientes = new Map(); return sincronizar(); }
  return { sincronizar, estado, mes, rehacer, cerrar() { parar = true; }, terminado: () => bajando || Promise.resolve(), get carpeta() { return carpeta; } };
}

module.exports = { createNexoArchivo, renglon, limpio, CABEZA };
