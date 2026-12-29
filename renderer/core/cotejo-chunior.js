/* ══════════════════════════════════════════════════════════════════════════════════════════
   PASADA POR CHUNIOR (Juan, 18/11): "cada cosa que te deja anotar Chunior debería estar en NODO".
   Chunior guarda siete historiales (Transacciones): Movimientos de fichas, Movimientos entre
   billeteras, Propinas, Depósitos sin reclamar, Gastos de oficina, Recargas administrativas y
   Transferencias a financieras. NODO los recorre, y cada movimiento tiene que tener su fila en el
   historial de NODO:
     · si ya la tiene (por su N° de Chunior) → nada;
     · si hay una fila de NODO sin N° que es la misma (mismo tipo, monto y horario; en fichas también
       el usuario) → se le pone el N° (se enlaza);
     · si no hay nada → se crea la fila, con quién lo anotó en Chunior, para que no se pierda nada que
       se haya hecho por fuera de NODO.
   Ante la duda no se toca nada: dos filas posibles, una fecha que no se puede leer, Chunior ocupado.
   Las fichas creadas así pasan después por el cotejo con Agentes (cotejo-cargas.js): si la carga no
   está en Agentes, ese cotejo avisa.
   ══════════════════════════════════════════════════════════════════════════════════════════ */
(function(){
  "use strict";

  var TABLAS = [
    { ruta: "movimientoficha",      nombre: "Movimientos de fichas",        grupo: ["CARGA", "RETIRO"], fichas: true },
    { ruta: "movimientointerno",    nombre: "Movimientos entre billeteras", grupo: ["MOV_BILLETERA", "CAMBIO_BILLETERA", "MOVER_RETIRO", "FALTANTE"], tipo: "MOV_BILLETERA" },
    { ruta: "propina",              nombre: "Propinas",                     grupo: ["PROPINA"], tipo: "PROPINA" },
    { ruta: "depositossinreclamar", nombre: "Depósitos sin reclamar",       grupo: ["DEPOSITO_SR", "CREAR_DEPO", "DEPO_SR"], tipo: "DEPOSITO_SR" },
    { ruta: "gastoslocal",          nombre: "Gastos de oficina",            grupo: ["GASTO"], tipo: "GASTO" },
    { ruta: "recargafichas",        nombre: "Recargas administrativas",     grupo: ["RECARGA_FICHAS"], tipo: "RECARGA_FICHAS" },
    { ruta: "movimientofinanciera", nombre: "Transferencias a financieras", grupo: ["FINANCIERA"], tipo: "FINANCIERA" }
  ];
  var VENTANA_MS   = 3 * 60000;          // la misma anotación hecha por NODO: a menos de 3 minutos
  var MAX_PAGINAS  = 10;
  // Lo anotado hace menos de esto se deja para después: NODO puede estar escribiendo su fila. Con 5 minutos,
  // Juan anotó tres pruebas, apretó Recargar y "no las encontró" (18/11): alcanza con un minuto y medio.
  var FRESCO_MS    = 90 * 1000;
  var CADA_CUANTO  = 30 * 60000;
  var PRIMERA_VEZ  = 24 * 3600000;       // la primera pasada mira el último día
  var CLAVE_ULTIMA = "nodoPasadaChuniorHasta";

  function _norm(t){ return String(t || "").trim().toLowerCase(); }
  // Chunior escribe "18-11-2026 17:41:50" (o con "/").
  function fechaChunior(t){
    var m = String(t || "").match(/(\d{2})[-\/](\d{2})[-\/](\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/);
    if(!m) return NaN;
    return new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)).getTime();
  }
  // "$ 1.500,00" · "$ -15,00" · "-$ 15,00" → número con signo.
  function montoChunior(t){
    var s = String(t || "");
    var neg = /-\s*\$?\s*\d|\$\s*-/.test(s);
    var x = s.replace(/[^\d.,]/g, "");
    if(!x) return NaN;
    if(x.indexOf(",") >= 0) x = x.replace(/\./g, "").replace(",", ".");
    else if(/\.\d{3}$/.test(x) || (x.match(/\./g) || []).length > 1) x = x.replace(/\./g, "");
    var n = parseFloat(x);
    return Number.isFinite(n) ? (neg ? -n : n) : NaN;
  }
  // Una fila leída de la lista → { id, ms, monto, creadoPor, cuenta, origen, notas }.
  function interpretarFila(f){
    var celdas = (f && f.cells) || [];
    var pick = function(re, reTexto){
      var c = celdas.filter(function(x){ return re.test(x.c) && x.t; })[0];
      if(c) return c.t;
      if(reTexto){ c = celdas.filter(function(x){ return reTexto.test(x.t); })[0]; if(c) return c.t; }
      return "";
    };
    var creacion = pick(/creation|fecha|creado_el|date/i, /\d{2}[-\/]\d{2}[-\/]\d{4}\s+\d{2}:\d{2}/);
    return {
      id: f && f.id ? String(f.id) : "",
      ms: fechaChunior(creacion),
      monto: montoChunior(pick(/as_money|monto|importe|amount/i, /\$\s*-?\s*[\d.]/)),
      creadoPor: pick(/created_by|creado_por|usuario_creador/i),
      cuenta: pick(/cuenta_destino|billetera_destino|destino/i) || pick(/cuenta|billetera|wallet/i),
      origen: pick(/cuenta_origen|billetera_origen|origen/i),
      notas: pick(/notas|nota|detalle|descripcion|concepto/i)
    };
  }
  function _uidDeCuenta(cuenta){ var m = String(cuenta || "").match(/^\s*(\d+)\s*-/); return m ? m[1] : ""; }

  // ── Decide qué hacer con cada movimiento de una tabla (sin red) ──────────────────────────
  // movs: interpretados · porId: { id → fila de NODO } · sueltas: filas de NODO del grupo sin N° de Chunior.
  // → [{ mov, accion: "ya"|"enlazar"|"crear"|"duda", fila?, tipo }]
  function decidir(tabla, movs, porId, sueltas, ahora){
    var usadas = {};
    ahora = Number(ahora) || Date.now();
    return (movs || []).map(function(m){
      var tipo = tabla.fichas ? (m.monto < 0 ? "RETIRO" : "CARGA") : tabla.tipo;
      if(!m.id || !Number.isFinite(m.ms) || !Number.isFinite(m.monto)) return { mov: m, accion: "duda", tipo: tipo };
      if(porId[m.id]) return { mov: m, accion: "ya", fila: porId[m.id], tipo: tipo };
      // Recién anotado: NODO puede estar escribiendo su fila en este momento. Se mira en la próxima pasada.
      if(ahora - m.ms < FRESCO_MS) return { mov: m, accion: "espera", tipo: tipo };
      var cand = (sueltas || []).filter(function(h){
        if(usadas[h.id]) return false;
        if(String(h.tipo || "").toUpperCase() !== tipo && !(tabla.fichas ? false : tabla.grupo.indexOf(String(h.tipo || "").toUpperCase()) >= 0)) return false;
        if(Math.round(Math.abs(Number(h.monto) || 0)) !== Math.round(Math.abs(m.monto))) return false;
        if(Math.abs(Date.parse(h.created_at) - m.ms) > VENTANA_MS) return false;
        if(tabla.fichas && _norm(h.usuario) !== _norm(m.notas)) return false;
        return true;
      });
      if(cand.length > 1) return { mov: m, accion: "duda", tipo: tipo };
      if(cand.length === 1){ usadas[cand[0].id] = true; return { mov: m, accion: "enlazar", fila: cand[0], tipo: tipo }; }
      return { mov: m, accion: "crear", tipo: tipo };
    });
  }

  // ── Lectura de Chunior (la ventana de Chunior de NODO) ───────────────────────────────────
  function _leerPaginaEnChunior(){
    var trs = document.querySelectorAll("#result_list tbody tr");
    var filas = [];
    for(var i = 0; i < trs.length; i++){
      var tr = trs[i];
      var a = tr.querySelector("th a[href], td a[href]");
      var id = null;
      if(a){ var mh = (a.getAttribute("href") || "").match(/\/(\d+)\/change/); if(mh) id = mh[1]; else { var tx = (a.textContent || "").trim(); if(/^\d+$/.test(tx)) id = tx; } }
      var celdas = [];
      var tds = tr.querySelectorAll("th, td");
      for(var j = 0; j < tds.length; j++) celdas.push({ c: tds[j].className || "", t: (tds[j].textContent || "").replace(/\s+/g, " ").trim() });
      filas.push({ id: id, cells: celdas });
    }
    var actual = document.querySelector(".paginator .this-page");
    var links = Array.prototype.slice.call(document.querySelectorAll(".paginator a")).map(function(x){ return { t: (x.textContent || "").trim(), h: x.getAttribute("href") }; });
    return { filas: filas, pagina: actual ? (actual.textContent || "").trim() : "1", links: links, lista: !!document.getElementById("result_list") || !!document.querySelector("#changelist"),
      ruta: location.pathname, cargada: document.readyState === "complete",
      // Django marca el modelo de la lista en el body ("model-gastoslocal change-list"): es la tabla que se está mostrando.
      modelos: ((document.body && document.body.className) || "").split(/\s+/).filter(function(c){ return c.indexOf("model-") === 0; }) };
  }
  // Sólo vale si la página que se lee ES la de esa tabla. P4, 1/12 00:37: la pasada pidió "Gastos de oficina" y leyó
  // la lista de fichas (la ventana de Chunior estaba en otra cosa). Tomó 80 cargas de la noche como gastos de oficina:
  // creó 80 filas GASTO ($1.090.475) y 80 alertas. Si la página no es la pedida, se vuelve a abrir; si no, no se lee.
  // Juan, 1/12: "por una razón te pedí que se cotejara estar en ese lugar y esperar a que se dibuje todo, tal cual el
  // preload de Agentes". Una lectura vale sólo si:
  //  - la dirección es la de esa tabla y, si Django marca el modelo en la página, es el de esa tabla;
  //  - es la página pedida (la 2 es la 2, no la 1 que quedó de antes);
  //  - la página terminó de cargar y la lista quedó quieta: dos lecturas seguidas iguales.
  function _esLaTabla(r, ruta){
    if(!(r && r.lista && String(r.ruta || "").indexOf("/transacciones/" + ruta + "/") >= 0)) return false;
    var m = r.modelos || [];
    return !m.length || m.indexOf("model-" + ruta) >= 0;
  }
  function _firmaLista(r){ return r ? r.pagina + "|" + r.filas.map(function(x){ return x.id || ""; }).join(",") : ""; }
  function _enCambioDeTurno(){ return typeof window.nodoFaltaCambioTurno === "function" && window.nodoFaltaCambioTurno() > 0; }
  async function _abrirYLeer(url, ruta, paginaEsperada){
    for(var intento = 0; intento < 2; intento++){
      // A las 06, 14 y 22 en punto Chunior cierra la sesión: abrir una lista en ese minuto la vuelve a cerrar.
      if(_enCambioDeTurno()) return null;
      await window.chunior.navigate(url);
      var t0 = Date.now(), previa = null;
      while(Date.now() - t0 < 12000){
        var r = await window.chunior.exec("(" + _leerPaginaEnChunior.toString() + ")()").catch(function(){ return null; });
        var enSuLugar = _esLaTabla(r, ruta) && r.cargada && (!paginaEsperada || r.pagina === paginaEsperada);
        if(enSuLugar && previa && _firmaLista(previa) === _firmaLista(r)) return r;
        previa = enSuLugar ? r : null;
        await new Promise(function(ok){ setTimeout(ok, 400); });
      }
    }
    return null;
  }
  // Las filas de una tabla desde `desdeMs`, página por página (la lista viene de la más nueva a la más vieja).
  // Juan, 23/11: "la idea es que no tenga que leer tanto como 7 listas". Con yaConocidos, en cuanto una página tiene
  // todos sus movimientos ya en NODO (o recién anotados), no se sigue: lo más viejo ya se revisó en vueltas anteriores.
  async function leerTabla(tabla, desdeMs, opts){
    opts = opts || {};
    var base = CHUNIOR_BASE + "/transacciones/" + tabla.ruta + "/";
    var url = base, todas = [], paginas = 0, completo = false, esperada = null;
    while(url && paginas < MAX_PAGINAS){
      var p = await _abrirYLeer(url, tabla.ruta, esperada);
      if(!p) return { ok: false, motivo: "la lista de " + tabla.nombre + " no cargó" };
      paginas++;
      var movs = p.filas.map(interpretarFila);
      if(movs.length && movs.every(function(m){ return !Number.isFinite(m.ms); })) return { ok: false, motivo: "no pude leer las fechas de " + tabla.nombre };
      movs.forEach(function(m){ if(m.ms >= desdeMs) todas.push(m); });
      if(!movs.length || movs[movs.length - 1].ms < desdeMs){ completo = true; break; }
      if(typeof opts.yaConocidos === "function" && await opts.yaConocidos(movs)){ completo = true; break; }
      var sig = p.links.filter(function(l){ return l.t === String((parseInt(p.pagina, 10) || 1) + 1); })[0];
      if(!sig){ completo = true; break; }
      url = base + sig.h;
      esperada = sig.t;
    }
    return { ok: true, movs: todas, completo: completo, paginas: paginas };
  }

  // ── NODO ─────────────────────────────────────────────────────────────────────────────────
  async function _filasPorId(tabla, ids){
    var porId = {};
    for(var i = 0; i < ids.length; i += 100){
      var r = await supabaseClient.from("historial_ops").select("id,tipo,chunior_movimiento_id")
        .in("chunior_movimiento_id", ids.slice(i, i + 100)).in("tipo", tabla.grupo);
      if(r.error) throw r.error;
      (r.data || []).forEach(function(h){ porId[String(h.chunior_movimiento_id)] = h; });
    }
    return porId;
  }
  // Los N° de Chunior que NODO ya tiene en una fila de OTRO tipo: es el mismo movimiento leído desde otra lista (o una
  // lista leída por error). No se crea otra fila por eso.
  async function _yaEnOtroTipo(tabla, ids){
    var hay = {};
    for(var i = 0; i < ids.length; i += 100){
      var r = await supabaseClient.from("historial_ops").select("chunior_movimiento_id,tipo")
        .in("chunior_movimiento_id", ids.slice(i, i + 100)).not("tipo", "in", "(" + tabla.grupo.concat(["ALERTA"]).join(",") + ")");
      if(r.error) throw r.error;
      (r.data || []).forEach(function(h){ hay[String(h.chunior_movimiento_id)] = h.tipo; });
    }
    return hay;
  }
  async function _sueltas(tabla, desdeMs){
    var r = await supabaseClient.from("historial_ops").select("id,created_at,usuario,monto,tipo,chunior_movimiento_id")
      .in("tipo", tabla.grupo).is("chunior_movimiento_id", null).eq("pc_codigo", _pc())
      .gte("created_at", new Date(desdeMs - VENTANA_MS).toISOString()).limit(500);
    if(r.error) throw r.error;
    return r.data || [];
  }
  function _pc(){ try{ return (typeof pcOperativa !== "undefined" ? pcOperativa : "") || window.pcOperativa || ""; }catch(_e){ return ""; } }
  function _operadorNodo(){ try{ return (typeof operador !== "undefined" && operador) ? String(operador.usuario || operador.nombre || "") : ""; }catch(_e){ return ""; } }

  // ── Alerta de error para el admin (Juan, 18/11) ──────────────────────────────────────────
  // Lo que NODO tuvo que agregar porque se anotó directo en Chunior es un error de proceso. Además del
  // cartel del operador, sale como error por el canal de errores que ya existe: una fila del historial con
  // estado ERROR y el detalle en `notas` con la etiqueta [ERR]{...} (el formato de _errNotas). El admin la
  // ve en los errores del tablero en vivo, y en NODO abre con "Por qué falló". No se toca el servidor.
  // Va con tipo ALERTA y no CARGA/RETIRO: nadie la confunde con una carga que falló y vuelve a cargar, la
  // pasada no la toma como "la misma fila" y el cotejo con Agentes no la mira. El texto no dice "no estaba
  // en NODO" ni "fuera de NODO": son las marcas del cartel del operador y saldría dos veces.
  function _corto(t, n){ t = String(t == null ? "" : t); return t.length > n ? t.slice(0, n) + "…" : t; }
  function _dosDig(n){ return (n < 10 ? "0" : "") + n; }
  function alertaDeError(tabla, d, ctx){
    ctx = ctx || {};
    var m = d.mov, f = new Date(m.ms);
    var cuando = Number.isFinite(m.ms) ? _dosDig(f.getDate()) + "/" + _dosDig(f.getMonth() + 1) + " " + _dosDig(f.getHours()) + ":" + _dosDig(f.getMinutes()) : "";
    var humano = "Revisión de Chunior · " + tabla.nombre + " N° " + m.id + ": " + (m.creadoPor || "alguien")
      + " lo anotó directo en Chunior" + (cuando ? " el " + cuando : "") + ", sin pasar por NODO. NODO lo agregó al historial"
      + (ctx.filaId ? " (fila " + ctx.filaId + ")" : "") + ".";
    var detalle = { m: "ANOTADO_SOLO_EN_CHUNIOR", tabla: tabla.nombre, n: String(m.id), tipo: d.tipo, por: m.creadoPor || null,
      chunior: cuando || null, monto: m.monto, usuario: _corto(ctx.usuario, 80) || null, cuenta: _corto(m.cuenta, 80) || null,
      desde: _corto(m.origen, 80) || null, fila: ctx.filaId || null, pc: ctx.pc || null, op: ctx.op || null };
    return {
      usuario: ctx.usuario || tabla.nombre.toUpperCase(), tipo: "ALERTA", monto: Math.abs(m.monto),
      billetera_id: null, billetera_nombre: ctx.billetera || m.cuenta || null,
      operador: m.creadoPor || "", origen: "CHUNIOR", estado: "ERROR",
      notas: humano + " [ERR]" + JSON.stringify(detalle),
      pc_codigo: ctx.pc || null
    };
  }

  async function _crear(tabla, d){
    var m = d.mov, uid = _uidDeCuenta(m.cuenta);
    var bil = uid && typeof billeteras !== "undefined" ? (billeteras || []).find(function(b){ return String(b.CHUNIOR_UID) === uid; }) : null;
    var fila = {
      usuario: tabla.fichas ? (m.notas || "(sin usuario)") : (m.notas || tabla.nombre.toUpperCase()),
      tipo: d.tipo, monto: Math.abs(m.monto),
      billetera_id: bil ? bil.ID_BILLETERA : null, billetera_nombre: bil ? bil.NOMBRE_VISIBLE : (m.cuenta || null),
      operador: m.creadoPor || "", origen: "CHUNIOR", estado: "OK",
      // Juan, 29/11 (OFI SAN): un gasto de oficina de $400.000 que anotó el encargado salía como alerta roja con
      // "Por qué falló", y el operador no entendía qué se le estaba mostrando. Los movimientos administrativos
      // (todo lo que no son fichas de un jugador) los hace el encargado y no son un error: quedan como fila
      // informativa, sin la marca del cartel del operador. Del 28 al 29/11 fueron 39 de las 45 alertas.
      notas: (tabla.fichas
          ? "Anotado directo en Chunior" + (m.creadoPor ? " por " + m.creadoPor : "") + ", no estaba en NODO · "
          : "Movimiento administrativo anotado en Chunior" + (m.creadoPor ? " por " + m.creadoPor : "") + " · ")
        + tabla.nombre + " N° " + m.id + (m.origen ? " · desde " + m.origen : "") + (m.cuenta ? " · a " + m.cuenta : ""),
      chunior_movimiento_id: m.id, pc_codigo: _pc(), created_at: new Date(m.ms).toISOString()
    };
    var r = await supabaseClient.from("historial_ops").insert(fila).select("id");
    if(r.error) throw r.error;
    if(!tabla.fichas) return true;   // administrativo: sin alerta de error (ver arriba)
    // La alerta no frena nada: la fila ya quedó. Si no sale, se ve en la consola y en el resumen.
    try{
      var a = await supabaseClient.from("historial_ops").insert(alertaDeError(tabla, d, {
        filaId: r.data && r.data[0] ? r.data[0].id : null, pc: _pc(), op: _operadorNodo(),
        usuario: fila.usuario, billetera: fila.billetera_nombre }));
      if(a.error) throw a.error;
      return true;
    }catch(e){ console.warn("[pasada-chunior] alerta para el admin", tabla.ruta, e && e.message); return false; }
  }

  // ── Una pasada ───────────────────────────────────────────────────────────────────────────
  var CORRIENDO = false;
  function _ocupado(){
    var c = window._drexCola;
    if(c && (c.activo || c.pendientes > 0)) return true;
    if(window._v154pPortalJobActivo) return true;
    try{ if(typeof _watchdog !== "undefined" && _watchdog && _watchdog.busy > 0) return true; }catch(_e){}
    return false;
  }
  function _toast(t, c){ try{ if(window.toast) window.toast(t, c); }catch(_e){} }
  function _desde(opts){
    if(opts && opts.dias) return Date.now() - opts.dias * 86400000;
    var ult = 0; try{ ult = Number(localStorage.getItem(CLAVE_ULTIMA)) || 0; }catch(_e){}
    return ult ? ult - 10 * 60000 : Date.now() - PRIMERA_VEZ;
  }
  async function pasada(opts){
    opts = opts || {};
    if(CORRIENDO) return { ok: false, motivo: "ya está corriendo" };
    if(!window.chunior || typeof supabaseClient === "undefined" || !_pc()) return { ok: false, motivo: "sin Chunior" };
    if(window.nodoArranqueHabilitado && !window.nodoArranqueHabilitado("historial")) return { ok: false, motivo: "NODO todavía está arrancando" };
    if(_ocupado()) return { ok: false, motivo: "hay una operación en curso" };
    if(_enCambioDeTurno()) return { ok: false, motivo: "cambio de turno" };
    CORRIENDO = true;
    var empezo = Date.now(), desde = _desde(opts), resumen = { tablas: {}, creadas: 0, enlazadas: 0, dudas: 0, fallas: [] }, todoOk = true;
    try{
      for(var i = 0; i < TABLAS.length; i++){
        var tabla = TABLAS[i];
        if(_ocupado()){ todoOk = false; break; }
        var lectura;
        var yaConocidos = (function(tab){ return async function(movs){
          var ids = movs.map(function(m){ return m.id; }).filter(Boolean);
          if(!ids.length) return false;
          var porIdPag = await _filasPorId(tab, ids);
          return movs.every(function(m){ return !m.id || porIdPag[m.id] || (Number.isFinite(m.ms) && Date.now() - m.ms < FRESCO_MS); });
        }; })(tabla);
        try{ lectura = await _chuSerializar(function(){ return leerTabla(tabla, desde, { yaConocidos: yaConocidos }); }); }
        catch(e){ lectura = { ok: false, motivo: (e && e.message) || "error" }; }
        if(!lectura || !lectura.ok){ todoOk = false; resumen.fallas.push(tabla.nombre + ": " + ((lectura && lectura.motivo) || "no se pudo leer")); continue; }
        var ids = lectura.movs.map(function(m){ return m.id; }).filter(Boolean);
        var porId = await _filasPorId(tabla, ids);
        var sueltas = await _sueltas(tabla, desde);
        var dec = decidir(tabla, lectura.movs, porId, sueltas);
        var aCrear = dec.filter(function(x){ return x.accion === "crear" && x.mov && x.mov.id; }).map(function(x){ return String(x.mov.id); });
        var otroTipo = aCrear.length ? await _yaEnOtroTipo(tabla, aCrear) : {};
        dec.forEach(function(x){ if(x.accion === "crear" && x.mov && otroTipo[String(x.mov.id)]){ x.accion = "duda"; resumen.deOtraLista = (resumen.deOtraLista || 0) + 1; } });
        var t = { leidas: lectura.movs.length, enNodo: 0, enlazadas: 0, creadas: 0, dudas: 0 };
        for(var j = 0; j < dec.length; j++){
          var d = dec[j];
          try{
            if(d.accion === "ya") t.enNodo++;
            else if(d.accion === "espera") { resumen.esperan = (resumen.esperan || 0) + 1; }
            else if(d.accion === "duda") t.dudas++;
            else if(d.accion === "enlazar"){
              var u = await supabaseClient.from("historial_ops").update({ chunior_movimiento_id: d.mov.id }).eq("id", d.fila.id);
              if(u.error) throw u.error;
              t.enlazadas++;
            }else if(d.accion === "crear" && opts.escribir !== false){
              if(!(await _crear(tabla, d))) resumen.alertasSinMandar = (resumen.alertasSinMandar || 0) + 1;
              t.creadas++;
            }
            else if(d.accion === "crear") t.creadas++;
          }catch(e){ t.dudas++; console.warn("[pasada-chunior]", tabla.ruta, d.accion, e && e.message); }
        }
        if(!lectura.completo) todoOk = false;
        resumen.tablas[tabla.nombre] = t;
        resumen.creadas += t.creadas; resumen.enlazadas += t.enlazadas; resumen.dudas += t.dudas;
      }
      // Sólo se avanza el "hasta acá" si se leyó todo; si no, la próxima vuelve a mirar desde el mismo lugar.
      if(todoOk && !opts.dias && opts.escribir !== false){ try{ localStorage.setItem(CLAVE_ULTIMA, String(empezo - FRESCO_MS)); }catch(_e){} }
      if(resumen.creadas && opts.escribir !== false){
        _toast("Chunior: " + resumen.creadas + " movimiento(s) anotados directo en Chunior no estaban en NODO. Ya quedaron en el historial.", "yellow");
        try{ if(typeof cargarHistorial === "function") await cargarHistorial(true); }catch(_e){}
      }
      // Con Recargar, lo recién anotado se vuelve a mirar solo en cuanto deja de ser "recién".
      if(resumen.esperan && opts.recargar && !opts.dias) setTimeout(function(){ try{ if(window._revisionesFondo) window._revisionesFondo({ soloChunior: true, forzar: true }); }catch(_e){} }, FRESCO_MS + 10000);
      return { ok: true, resumen: resumen, desde: desde };
    }finally{ CORRIENDO = false; }
  }

  window.NodoPasadaChunior = { pasada: pasada, decidir: decidir, interpretarFila: interpretarFila, alertaDeError: alertaDeError,
    fechaChunior: fechaChunior, montoChunior: montoChunior, TABLAS: TABLAS };

  try{
    if(typeof document !== "undefined" && window.ctrlElectron){
      // Sin reloj propio: la corre la fila de revisiones de fondo (cotejo-cargas.js), detrás del cotejo con
      // Agentes y después del watchdog, para que no se choquen (Juan, 18/11).
    }
  }catch(_e){}
})();
