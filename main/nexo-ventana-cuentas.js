/* Las cuentas de NEXO: todo sale del archivo de cargas de esta PC (main/nexo-archivo.js), nada del servidor.
   Lo usan la página (window.NexoCuentas) y los tests. Las horas van en segundos; el día de trabajo va de 6 a 6. */
(function (raiz, hacer) {
  if (typeof module === 'object' && module.exports) module.exports = hacer(); else raiz.NexoCuentas = hacer();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ARG = 10800, DIA = 86400, SEIS = 21600, OCHO = 28800;
  const CARGA = 0, RETIRO = 1, BONO = 2, DEVOLUCION = 3;
  const MOV = { Carga: CARGA, Retiro: RETIRO, Bono: BONO, Devolucion: DEVOLUCION }, NOMBRE_MOV = ['Carga', 'Retiro', 'Bono', 'Devolución'];
  const EST = { Hecha: 0, Anulada: 1, 'No se hizo': 2, 'Sin comprobar': 3 }, NOMBRE_EST = ['', 'Anulada', 'No se hizo', 'Sin comprobar'];
  const TURNOS = ['Mañana', 'Tarde', 'Noche'];

  const diaCal = (t) => Math.floor((t - ARG) / DIA);                 // día de almanaque
  const diaOp = (t) => Math.floor((t - ARG - SEIS) / DIA);           // día de trabajo: la madrugada es de la noche anterior
  const turnoDe = (t) => Math.floor((t - ARG - SEIS - diaOp(t) * DIA) / OCHO);
  const inicio = (dia, turno) => dia * DIA + ARG + SEIS + (turno || 0) * OCHO;
  const fechaDe = (dia) => new Date(dia * DIA * 1000);               // para mostrar un día sin que lo corra la zona horaria
  const mesDeDia = (dia) => fechaDe(dia).toISOString().slice(0, 7);
  const primerDia = (mes) => Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 1) / 1000 / DIA;
  const mesMas = (mes, k) => { const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  function mediana(l) {
    if (!l.length) return null;
    const s = l.slice().sort((a, b) => a - b), m = (s.length - 1) / 2;
    return (s[Math.floor(m)] + s[Math.ceil(m)]) / 2;
  }

  function crear() {
    const nombres = [], claves = new Map(), billeteras = [''], bi = new Map([['', 0]]), operadores = [''], oi = new Map([['', 0]]);
    const meses = new Map();
    let orden = [], version = 0, guardado = {}, unidos = new Map(), viejosDe = new Map(), dest = null;
    const limpio = (v) => String(v || '').trim().toLowerCase();
    // El número de un jugador por su nombre. Si es el usuario viejo de alguien, el del que queda.
    const cual = (v) => { const k = limpio(v); return claves.get(unidos.get(k) || k); };
    // El mismo usuario escrito con mayúsculas o sin ellas es uno solo; se muestra como vino la última vez.
    function indice(lista, mapa, v) { const k = v.toLowerCase(); let i = mapa.get(k); if (i === undefined) { i = lista.length; lista.push(v); mapa.set(k, i); } else if (lista[i] !== v) lista[i] = v; return i; }
    const texto = (v) => (v.charCodeAt(0) === 39 ? v.slice(1) : v);

    // Un mes entero. Si un número aparece dos veces vale el último renglón. Devuelve cuántos no se pudieron leer.
    function leer(mes, archivo) {
      const s = String(archivo || ''), cap = Math.ceil(s.length / 36) + 1;
      let id = new Float64Array(cap), t = new Uint32Array(cap), u = new Uint32Array(cap), m = new Float64Array(cap), b = new Uint16Array(cap), o = new Uint16Array(cap), k = new Uint8Array(cap), e = new Uint8Array(cap);
      const ya = new Map(), fechas = new Map();
      let n = 0, malas = 0, p = s.indexOf('\n') + 1, antes = 0, enOrden = true;
      for (let f; p > 0 && (f = s.indexOf('\n', p)) >= 0; p = f + 1) {
        const c = s.slice(p, s.charCodeAt(f - 1) === 13 ? f - 1 : f).split(';');
        const mov = MOV[c[4]], est = EST[c[8]], num = Number(c[0]), monto = Number(String(c[5]).replace(',', '.'));
        let base = fechas.get(c[1]);
        if (base === undefined && c.length === 9) { const d = c[1].split('/'); base = Date.UTC(Number(d[2]), Number(d[1]) - 1, Number(d[0])) / 1000 + ARG; fechas.set(c[1], base); }
        const h = c.length === 9 ? c[2] : '', seg = Number(h.slice(0, 2)) * 3600 + Number(h.slice(3, 5)) * 60 + Number(h.slice(6, 8)), cuando = base + seg;
        if (c.length !== 9 || mov === undefined || est === undefined || !num || !Number.isFinite(monto) || !(cuando > 0) || !c[3]) { malas++; continue; }
        let i = ya.get(num); if (i === undefined) { i = n++; ya.set(num, i); }
        if (cuando < antes) enOrden = false; antes = cuando;
        id[i] = num; t[i] = cuando; u[i] = indice(nombres, claves, texto(c[3])); m[i] = monto; b[i] = indice(billeteras, bi, texto(c[6])); o[i] = indice(operadores, oi, texto(c[7])); k[i] = mov; e[i] = est;
      }
      let M;
      if (enOrden && ya.size === n) M = { n, id: id.slice(0, n), t: t.slice(0, n), w: u.slice(0, n), m: m.slice(0, n), b: b.slice(0, n), o: o.slice(0, n), k: k.slice(0, n), e: e.slice(0, n) };
      if (!M || !creciente(M)) {
        const l = Array.from({ length: n }, (_, i) => i).sort((x, y) => t[x] - t[y] || id[x] - id[y]);
        M = { n, id: Float64Array.from(l, (i) => id[i]), t: Uint32Array.from(l, (i) => t[i]), w: Uint32Array.from(l, (i) => u[i]), m: Float64Array.from(l, (i) => m[i]), b: Uint16Array.from(l, (i) => b[i]), o: Uint16Array.from(l, (i) => o[i]), k: Uint8Array.from(l, (i) => k[i]), e: Uint8Array.from(l, (i) => e[i]) };
      }
      destinos(); aplicar(M);
      meses.set(mes, M); orden = [...meses.keys()].sort(); version++; guardado = {};
      return { filas: n, malas };
    }
    // ── usuarios unidos: lo de los viejos suma en el que queda. Cada renglón conserva con qué usuario se hizo (w); u es de quién es ──
    function destinos() {
      dest = null; if (!unidos.size) return;
      for (const [v, q] of unidos) if (claves.has(v) && !claves.has(q)) indice(nombres, claves, q);
      dest = Uint32Array.from(nombres, (_, i) => i);
      for (const [v, q] of unidos) if (claves.has(v)) dest[claves.get(v)] = claves.get(q);
    }
    function aplicar(M) {
      M.u = M.w; if (!dest) return;
      for (let i = 0; i < M.n; i++) if (dest[M.w[i]] !== M.w[i]) { M.u = M.w.map((x) => dest[x]); return; }
    }
    // pares = [[viejo, queda], …]. Si uno es viejo de otro que también es viejo, va al último. Devuelve si cambió algo.
    function unir(pares) {
      const m = new Map(), fin = new Map();
      for (const [v, q] of pares || []) { const a = limpio(v), b = limpio(q); if (a && b && a !== b) m.set(a, b); }
      for (const a of m.keys()) { const paso = new Set([a]); let b = m.get(a); while (m.has(b) && !paso.has(b)) { paso.add(b); b = m.get(b); } if (!paso.has(b)) fin.set(a, b); }
      if (fin.size === unidos.size && [...fin].every(([a, b]) => unidos.get(a) === b)) return false;
      unidos = fin; viejosDe = new Map(); for (const [a, b] of fin) viejosDe.set(b, (viejosDe.get(b) || []).concat(a));
      destinos(); meses.forEach(aplicar); version++; guardado = {};
      return true;
    }
    function creciente(M) { for (let i = 1; i < M.n; i++) if (M.t[i] < M.t[i - 1]) return false; return true; }
    const una = (clave, f) => (guardado[clave] !== undefined ? guardado[clave] : (guardado[clave] = f()));

    function recorrer(desde, hasta, f) {
      for (const x of orden) {
        const M = meses.get(x); if (!M.n || M.t[M.n - 1] < desde || M.t[0] >= hasta) continue;
        let a = 0, z = M.n;
        if (M.t[0] < desde) { while (a < z) { const c = (a + z) >> 1; if (M.t[c] < desde) a = c + 1; else z = c; } }
        for (; a < M.n && M.t[a] < hasta; a++) f(M, a);
      }
    }
    const fila = (M, i) => ({ id: M.id[i], t: M.t[i], usuario: nombres[M.w[i]], de: M.u[i] === M.w[i] ? '' : nombres[M.u[i]], mov: M.k[i], monto: M.m[i], billetera: billeteras[M.b[i]], operador: operadores[M.o[i]], estado: M.e[i] });
    // Lo que cuenta: hecho y con monto. Lo anulado, lo que no se hizo y las devoluciones se ven en la lista pero no suman.
    const vale = (M, i, mov) => M.k[i] === mov && M.e[i] === 0 && M.m[i] > 0;
    const primero = () => { for (const x of orden) { const M = meses.get(x); if (M.n) return M.t[0]; } return 0; };
    const ultimo = () => { for (let i = orden.length - 1; i >= 0; i--) { const M = meses.get(orden[i]); if (M.n) return M.t[M.n - 1]; } return 0; };

    // La primera carga de cada uno en todo el archivo: de ahí sale quién es nuevo.
    const primeras = () => una('primeras', () => { const p = new Uint32Array(nombres.length); recorrer(0, Infinity, (M, i) => { if (vale(M, i, CARGA) && !p[M.u[i]]) p[M.u[i]] = M.t[i]; }); return p; });
    // Con menos de 45 días antes, cualquiera parecería nuevo: ahí no se dice.
    const sabeNuevos = (desde) => primero() > 0 && desde - primero() > 45 * DIA;

    // ── cada jugador: cuánto, cuándo y cada cuánto carga ──
    function jugadores(ahora) {
      const hoy = diaCal(ahora);
      return una('jugadores' + hoy, () => {
        const N = nombres.length, n = new Uint32Array(N), total = new Float64Array(N), ult = new Uint32Array(N), prim = new Uint32Array(N), mejor = new Float64Array(N), sacado = new Float64Array(N), retiros = new Uint32Array(N), tur = new Uint32Array(N * 3), D = new Array(N), S = new Array(N);
        recorrer(0, ahora + DIA, (M, i) => {
          const u = M.u[i], t = M.t[i], m = M.m[i];
          if (vale(M, i, RETIRO)) { sacado[u] += m; retiros[u]++; return; }
          if (!vale(M, i, CARGA)) return;
          const d = diaCal(t); if (!n[u]) { prim[u] = t; D[u] = []; S[u] = []; }
          n[u]++; total[u] += m; ult[u] = t; if (m > mejor[u]) mejor[u] = m; tur[u * 3 + turnoDe(t)]++;
          const x = D[u].length - 1; if (x >= 0 && D[u][x] === d) S[u][x] += m; else { D[u].push(d); S[u].push(m); }
        });
        const l = [];
        for (let u = 0; u < N; u++) {
          if (!n[u]) continue;
          const d = D[u], s = S[u], ud = d[d.length - 1], huecos = []; let mes = 0;
          for (let i = d.length - 1; i >= 0 && d[i] > ud - 90; i--) { if (d[i] > ud - 30) mes += s[i]; if (i > 0) huecos.push(d[i] - d[i - 1]); }
          const cada = mediana(huecos), dias = hoy - ud, habitual = huecos.length >= 2 && cada <= 10, limite = habitual ? Math.max(cada * 1.5, cada + 1) : 0;
          const tramo = dias < 3 ? 'JUGANDO' : dias > 90 ? 'ANTES' : dias > 30 ? 'LARGO' : habitual ? (dias <= limite ? 'EN_RITMO' : 'RITMO') : dias >= 8 ? 'FRIO' : 'JUGANDO';
          const q = [tur[u * 3], tur[u * 3 + 1], tur[u * 3 + 2]], fuerte = q.indexOf(Math.max(q[0], q[1], q[2]));
          l.push({ usuario: nombres[u], clave: nombres[u].toLowerCase(), viejos: viejosDe.get(nombres[u].toLowerCase()) || [], ultima: ult[u], primera: prim[u], cargas: n[u], total: total[u], mejor: mejor[u], mes, cada: huecos.length >= 2 ? Math.round(cada * 10) / 10 : null,
            dias, tramo, turnos: q, turno: fuerte, retiros: retiros[u], retirado: sacado[u], corta: habitual ? ud + Math.floor(limite) + 1 : null });
        }
        return l;
      });
    }

    // Lo que se cargó con un usuario en particular, aunque hoy sea el viejo de otro.
    function propias(usuario) {
      const T = una('propias', () => { const L = nombres.length, x = { n: new Uint32Array(L), plata: new Float64Array(L), ult: new Uint32Array(L) }; recorrer(0, Infinity, (M, i) => { if (vale(M, i, CARGA)) { const w = M.w[i]; x.n[w]++; x.plata[w] += M.m[i]; x.ult[w] = M.t[i]; } }); return x; });
      const w = claves.get(limpio(usuario)); return w === undefined || !T.n[w] ? { cargas: 0, plata: 0, ultima: 0 } : { cargas: T.n[w], plata: T.plata[w], ultima: T.ult[w] };
    }

    // ── un rato cualquiera: un turno, un día, un mes ──
    function resumen(desde, hasta) {
      const r = { desde, hasta, cargas: 0, plata: 0, retiros: 0, retirado: 0, bonos: 0, anuladas: 0, nuevos: 0, horas: [], operadores: [] };
      const js = new Set(), ops = new Map(), montos = [], prim = primeras();
      recorrer(desde, hasta, (M, i) => {
        const m = M.m[i], op = M.o[i];
        if (M.k[i] <= RETIRO && M.e[i] === 1) r.anuladas++;
        if (vale(M, i, BONO)) { r.bonos += m; return; }
        const c = vale(M, i, CARGA); if (!c && !vale(M, i, RETIRO)) return;
        if (op) { let x = ops.get(op); if (!x) ops.set(op, x = { operador: operadores[op], cargas: 0, plata: 0, retiros: 0 }); if (c) { x.cargas++; x.plata += m; } else x.retiros++; }
        if (!c) { r.retiros++; r.retirado += m; return; }
        r.cargas++; r.plata += m; montos.push(m);
        const h = Math.floor((M.t[i] - desde) / 3600); r.horas[h] = (r.horas[h] || 0) + 1;
        if (!js.has(M.u[i])) { js.add(M.u[i]); if (prim[M.u[i]] >= desde) r.nuevos++; }
      });
      r.jugadores = js.size; r.media = r.cargas ? r.plata / r.cargas : 0; r.mediana = mediana(montos) || 0; r.neto = r.plata - r.retirado;
      r.operadores = [...ops.values()].sort((a, b) => b.cargas + b.retiros - a.cargas - a.retiros);
      if (!sabeNuevos(desde)) r.nuevos = null;
      return r;
    }
    const DATOS = ['cargas', 'plata', 'retiros', 'retirado', 'jugadores', 'media', 'neto', 'nuevos'];
    // "Lo normal": el mismo rato del mismo día de la semana, promedio de las últimas 4 semanas. Medido en P2, P4 y P7
    // (24/12): se equivoca entre 10 y 15 %; el promedio de los últimos 20 turnos, entre 12 y 24 %.
    function normal(desde, hasta) {
      const l = [], p = primero(); if (!p) return null;
      for (let k = 1; k <= 4; k++) { const d = desde - k * 7 * DIA; if (d < p) break; const r = resumen(d, hasta - k * 7 * DIA); if (r.cargas + r.retiros) l.push(r); }
      if (l.length < 2) return null;
      const r = { semanas: l.length, horas: [] };
      for (const k of DATOS) { const v = l.map((x) => x[k]).filter((x) => x !== null); r[k] = v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; }
      r.media = r.cargas ? r.plata / r.cargas : 0;
      for (const x of l) x.horas.forEach((v, i) => { r.horas[i] = (r.horas[i] || 0) + v / l.length; });
      return r;
    }
    // Un turno de un día. Si todavía no terminó se compara sólo hasta la hora que es.
    function turno(dia, s, ahora) {
      const a = inicio(dia, s), z = a + OCHO, corte = Math.min(z, Math.max(a, ahora)), r = resumen(a, z);
      return Object.assign(r, { dia, turno: s, estado: ahora < a ? 'FALTA' : ahora < z ? 'AHORA' : 'TERMINADO', normal: ahora <= a ? null : normal(a, corte), diaNormal: normal(a, z) });
    }
    // Día por día, para la semana, el mes o lo que se elija.
    function porDia(desde, hasta) {
      const l = []; for (let d = desde; d <= hasta; d++) l.push({ dia: d, turnos: [0, 1, 2].map(() => ({ cargas: 0, plata: 0, retiros: 0, retirado: 0 })), js: new Set() });
      recorrer(inicio(desde), inicio(hasta + 1), (M, i) => {
        const c = vale(M, i, CARGA); if (!c && !vale(M, i, RETIRO)) return;
        const x = l[diaOp(M.t[i]) - desde], q = x.turnos[turnoDe(M.t[i])];
        if (c) { q.cargas++; q.plata += M.m[i]; x.js.add(M.u[i]); } else { q.retiros++; q.retirado += M.m[i]; }
      });
      return l.map((x) => { const s = (k) => x.turnos.reduce((a, q) => a + q[k], 0); return { dia: x.dia, turnos: x.turnos, cargas: s('cargas'), plata: s('plata'), retiros: s('retiros'), retirado: s('retirado'), jugadores: x.js.size }; });
    }

    // Los renglones detrás de un número. f = { usuario, mov, turno, operador, nuevos, hora, todo }
    function filas(desde, hasta, f = {}) {
      const l = [], q = String(f.usuario || '').trim().toLowerCase(), prim = f.nuevos ? primeras() : null, op = String(f.operador || '').toLowerCase();
      recorrer(desde, hasta, (M, i) => {
        if (f.mov !== undefined && f.mov !== null && f.mov !== '' && M.k[i] !== Number(f.mov)) return;
        if (f.turno !== undefined && f.turno !== null && f.turno !== '' && turnoDe(M.t[i]) !== Number(f.turno)) return;
        if (!f.todo && !(M.e[i] === 0 && M.m[i] > 0 && M.k[i] <= RETIRO)) return;
        if (op && operadores[M.o[i]].toLowerCase() !== op) return;
        if (q && !nombres[M.w[i]].toLowerCase().includes(q) && !(M.u[i] !== M.w[i] && nombres[M.u[i]].toLowerCase().includes(q))) return;
        if (prim && !(M.k[i] === CARGA && prim[M.u[i]] >= desde)) return;
        if (f.hora !== undefined && f.hora !== null && f.hora !== '' && Math.floor((((M.t[i] - ARG) % DIA) + DIA) % DIA / 3600) !== Number(f.hora)) return;
        l.push(fila(M, i));
      });
      return l.reverse();
    }

    // ── meses ──
    function porMes(ahora, cuantos = 12) {
      const este = mesDeDia(diaOp(ahora)), prim = primeras();
      return una('meses' + este + diaCal(ahora), () => {
        const l = []; for (let k = cuantos - 1; k >= 0; k--) { const m = mesMas(este, -k), a = inicio(primerDia(m)), z = inicio(primerDia(mesMas(m, 1))); if (z > primero() && primero()) l.push({ mes: m, desde: a, hasta: z }); }
        for (const x of l) {
          const r = resumen(x.desde, x.hasta); Object.assign(x, { jugadores: r.jugadores, cargas: r.cargas, plata: r.plata, media: r.media, mediana: r.mediana, retiros: r.retiros, retirado: r.retirado, neto: r.neto, porJugador: r.jugadores ? r.plata / r.jugadores : 0 });
          // El primer mes del archivo puede haber empezado por la mitad y ahí todos parecen nuevos.
          x.entero = primero() <= x.desde + DIA; x.nuevos = null;
          if (sabeNuevos(x.desde)) { x.nuevos = 0; for (let u = 0; u < prim.length; u++) if (prim[u] >= x.desde && prim[u] < x.hasta) x.nuevos++; }
        }
        // El mes en curso contra los mismos días del anterior; los demás, contra el mes anterior entero.
        l.forEach((x, i) => {
          if (!i || !l[i - 1].entero) return; const a = l[i - 1];
          if (x.mes !== este) { x.contra = a; return; }
          const h = Math.min(a.hasta, a.desde + (ahora - x.desde)), r = resumen(a.desde, h); x.contra = Object.assign(r, { parcial: true, porJugador: r.jugadores ? r.plata / r.jugadores : 0 }); x.enCurso = true;
        });
        return l;
      });
    }
    // De los que cargaron por primera vez en un mes, cuántos siguieron cargando en los meses siguientes.
    function vuelta(ahora) {
      return una('vuelta' + diaCal(ahora), () => {
        const l = porMes(ahora), prim = primeras(), activos = new Map();
        for (const x of l) { const v = new Uint8Array(nombres.length); recorrer(x.desde, x.hasta, (M, i) => { if (vale(M, i, CARGA)) v[M.u[i]] = 1; }); activos.set(x.mes, v); }
        return l.filter((x) => x.nuevos !== null && x.nuevos > 0).map((x) => {
          const quienes = []; for (let u = 0; u < prim.length; u++) if (prim[u] >= x.desde && prim[u] < x.hasta) quienes.push(u);
          const sigue = []; for (let k = 1; k <= 6; k++) { const v = activos.get(mesMas(x.mes, k)); if (!v) break; sigue.push({ mes: mesMas(x.mes, k), n: quienes.filter((u) => v[u]).length, enCurso: k > 0 && !!(l.find((y) => y.mes === mesMas(x.mes, k)) || {}).enCurso }); }
          return { mes: x.mes, nuevos: quienes.length, sigue };
        });
      });
    }
    // Los jugadores detrás de un número de la pantalla de meses: activos, nuevos, o nuevos de un mes que cargaron en otro.
    function quienes(desde, hasta, nuevosDe) {
      const x = new Map(), prim = primeras();
      recorrer(desde, hasta, (M, i) => {
        const c = vale(M, i, CARGA); if (!c && !vale(M, i, RETIRO)) return;
        const u = M.u[i]; if (nuevosDe && !(prim[u] >= nuevosDe[0] && prim[u] < nuevosDe[1])) return;
        let q = x.get(u); if (!q) x.set(u, q = { usuario: nombres[u], cargas: 0, plata: 0, retiros: 0, retirado: 0, ultima: 0 });
        if (c) { q.cargas++; q.plata += M.m[i]; q.ultima = M.t[i]; } else { q.retiros++; q.retirado += M.m[i]; }
      });
      return [...x.values()].filter((q) => q.cargas).sort((a, b) => b.plata - a.plata);
    }

    // ── la ficha de uno ──
    function ficha(usuario, ahora) {
      const u = cual(usuario); if (u === undefined) return null;
      const movs = [], montos = [], horas = new Array(24).fill(0), bil = new Map(), hoy = diaCal(ahora), tira = new Array(90).fill(0);
      const r = { usuario: nombres[u], cargas: 0, plata: 0, retiros: 0, retirado: 0, bonos: 0, cargas30: 0, plata30: 0, turnos: [0, 0, 0], mejor: 0, mejorDia: 0 };
      recorrer(0, ahora + DIA, (M, i) => {
        if (M.u[i] !== u) return; movs.push(fila(M, i)); const m = M.m[i], t = M.t[i];
        if (vale(M, i, BONO)) r.bonos += m; else if (vale(M, i, RETIRO)) { r.retiros++; r.retirado += m; } else if (vale(M, i, CARGA)) {
          r.cargas++; r.plata += m; montos.push(m); r.turnos[turnoDe(t)]++; horas[Math.floor((((t - ARG) % DIA) + DIA) % DIA / 3600)]++;
          if (m > r.mejor) { r.mejor = m; r.mejorDia = t; }
          const d = hoy - diaCal(t); if (d < 30) { r.cargas30++; r.plata30 += m; } if (d >= 0 && d < 90) tira[89 - d] += m;
          const b = billeteras[M.b[i]]; if (b) bil.set(b, (bil.get(b) || 0) + 1);
        }
      });
      r.media = r.cargas ? r.plata / r.cargas : 0; r.mediana = mediana(montos) || 0; r.neto = r.plata - r.retirado; r.horas = horas; r.tira = tira;
      r.billeteras = [...bil].sort((a, b) => b[1] - a[1]).map((x) => x[0]); r.movimientos = movs.reverse();
      return r;
    }

    // ── a los que se les escribió, ¿volvieron? Cuenta si cargó dentro de los 14 días, y se le anota al último mensaje ──
    function volvieron(mensajes, dias = 14) {
      const por = new Map(); let desde = Infinity;
      const l = mensajes.slice().sort((a, b) => a.t - b.t).map((x) => Object.assign({}, x, { volvio: null, plata: 0 }));
      for (const x of l) { const u = cual(x.usuario); if (u === undefined) continue; if (!por.has(u)) por.set(u, []); por.get(u).push(x); if (x.t < desde) desde = x.t; }
      if (por.size) recorrer(desde, Infinity, (M, i) => {
        const q = por.get(M.u[i]); if (!q || !vale(M, i, CARGA)) return; let x = null;
        for (const y of q) if (y.t < M.t[i]) x = y; if (!x || M.t[i] - x.t > dias * DIA) return;
        if (!x.volvio) x.volvio = M.t[i]; x.plata += M.m[i];
      });
      return l;
    }

    return { leer, unir, queda: (v) => unidos.get(limpio(v)) || limpio(v), viejos: (v) => viejosDe.get(limpio(v)) || [], propias, jugadores, resumen, normal, turno, porDia, filas, porMes, vuelta, quienes, ficha, volvieron, primero, ultimo, sabeNuevos,
      tiene: (usuario) => { const u = cual(usuario); return u !== undefined && primeras()[u] > 0; }, meses: () => orden.slice(), get version() { return version; } };
  }

  // En qué casillero va cada jugador. Cada uno está en uno solo: la suma de todos da el total.
  // c = lo que comparten los turnos: { tel, push, n, ult, vuelve, op, cel, fuera, desde }. Los mensajes cuentan si son de después de su última carga.
  function situacion(j, c, ahora, sabe = true) {
    const x = c || {}, cuenta = x.ult > (j.ultima || 0), mensajes = cuenta ? x.n || 0 : 0;
    const fuera = x.fuera === 'DESCARTADO' ? (x.desde > (j.ultima || 0) ? 'DESCARTADO' : null) : x.fuera || null, espera = cuenta && x.vuelve > ahora;
    const caja = j.tramo === 'JUGANDO' || j.tramo === 'EN_RITMO' ? j.tramo
      : fuera === 'NO_QUIERE' || fuera === 'DESCARTADO' || mensajes >= 4 ? 'NO_MAS'
        : sabe && (fuera === 'SIN_WSP' || !x.tel) ? 'SIN_TEL' : espera ? 'ESPERANDO' : mensajes > 0 ? 'VUELVEN' : j.tramo;
    return { caja, mensajes, espera, fuera, vuelve: cuenta ? x.vuelve : null, operador: cuenta ? x.op : null, tel: x.tel || '', push: !!x.push, celular: x.cel || '' };
  }

  // Usuarios que cargan y tienen el mismo teléfono. Lo que ya se decidió no vuelve a salir.
  function mismoTelefono(lista, telDe, decididos) {
    const por = new Map(), ya = new Set((decididos || []).map(([a, b]) => (a < b ? a + '|' + b : b + '|' + a)));
    for (const j of lista) { const t = telDe(j); if (!t) continue; if (!por.has(t)) por.set(t, []); por.get(t).push(j); }
    const r = [];
    for (const [tel, l] of por) {
      if (l.length < 2 || l.length > 15) continue; let falta = false;
      for (let i = 0; i < l.length && !falta; i++) for (let k = i + 1; k < l.length; k++) { const a = l[i].clave, b = l[k].clave; if (!ya.has(a < b ? a + '|' + b : b + '|' + a)) { falta = true; break; } }
      if (falta) r.push({ tel, us: l.slice().sort((a, b) => b.total - a.total), plata: l.reduce((a, x) => a + x.mes, 0) });
    }
    return r.sort((a, b) => b.plata - a.plata || b.us[0].ultima - a.us[0].ultima);
  }

  // De los usuarios de una misma persona, cuál queda: el que usa ahora. Si más de uno cargó en la misma semana, el que más carga.
  function cualQueda(us) {
    const ult = Math.max(0, ...us.map((x) => x.ultima || 0));
    return us.filter((x) => (x.ultima || 0) >= ult - 7 * DIA).sort((a, b) => (b.mes || 0) - (a.mes || 0) || (b.total || 0) - (a.total || 0) || (b.ultima || 0) - (a.ultima || 0))[0] || us[0] || null;
  }
  // A un usuario viejo se le propone cerrar el Portal sólo si ya no lo usa: nunca cargó o hace más de 30 días.
  const yaNoLoUsa = (x, ahora) => !x.ultima || diaCal(ahora) - diaCal(x.ultima) > 30;

  return { crear, situacion, mismoTelefono, cualQueda, yaNoLoUsa, mediana, diaCal, diaOp, turnoDe, inicio, fechaDe, mesDeDia, primerDia, mesMas, TURNOS, NOMBRE_MOV, NOMBRE_EST, CARGA, RETIRO, BONO, DEVOLUCION, DIA, OCHO, ARG };
});
