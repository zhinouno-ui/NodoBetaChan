/* Cartel nuevo de Aprobar cargas y retiros (Juan, 22/12/2026: "arma todo en nodo").
 *
 * El diseño es el del artefacto "Carteles de aprobar carga y retiro" (estados R0–R7, K1–K8, M1–M8, T3, T6).
 * El cartel de siempre (operation-modal.js) sigue a un toque: "Ver el cartel anterior" (y en el anterior,
 * "Probar el nuevo"). La elección queda en esta PC (localStorage nodo_cartel_aprobar = 'anterior').
 *
 * RETIRO, en el orden real (Juan, 22/12):
 *   1. La billetera viene preseleccionada.
 *   2. El operador copia la cuenta con el botón. Nunca se copia sola: así se asegura de haberla copiado.
 *   3. Transfiere. Si MP 1 rechaza el envío, transfiere con otra.
 *   4. Toca la billetera de la que salió la plata. Ese toque saca las fichas en Agentes y anota todo.
 *   Las fichas van al final porque la billetera puede rechazar el envío. El riesgo de que el jugador se las
 *   juegue mientras tanto se acepta a propósito: sacarlas antes trae más problemas (docs/FLUJOS.md).
 *   Cada billetera es el botón. La que no cubre todo dice cuánto queda pendiente: eso es el parcial, sin otra
 *   ventana. "Repartir entre varias" va aparte. La cuenta es el ancla: con quién más cobró, cuándo y las
 *   notas se ven antes de transferir.
 * CARGA: la plata ya entró. Un toque en la billetera donde entró.
 *
 * Lo que mueve plata sigue por los caminos de siempre: la cola de Aprobar (ejecutarSolicitudPortalSimple)
 * para un retiro entero de una billetera y para las cargas, y el motor del Parcial sin su ventana
 * (nodoRetiroPagarCon, withdrawals-view.js) para una parte, lo que falta de un parcial o varias billeteras.
 */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalCartelAprobar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(['V154P', 'actualizarSolicitudPortal', 'billeteras', 'cargarBilleteras',
    'cargarSolicitudesPortal', 'cerrarExpedienteSolicitud', 'confirmarRetiroDuplicado', 'document',
    'ejecutarSolicitudPortalSimple', 'getBilleraLanding', 'localStorage', 'money', 'pcOperativa',
    'portalBilleteraPreferida', 'portalParseMonto', 'setTimeout', 'supabaseClient', 'toast', 'verificarRetiro24h',
    'window', '_historialData']);

  const VISTA = 'nodo_cartel_aprobar';          // 'anterior' = el cartel de siempre en esta PC
  const FICHAS_VIVA_MS = 3 * 60 * 1000;         // igual que revisarFichasRetiro: una lectura vale 3 minutos
  const CHAT_RECARGA_MS = 90 * 1000;            // la tarjeta del chat vuelve a mirar cada tanto
  const EXCL = /error|promo|referid/i;          // igual que el Parcial: no son billeteras de pago
  const C = {
    panel: '#121a27', caja: '#0d1320', borde: '#243049', texto: '#e6edf3', suave: '#a3b1c6', tenue: '#7d8aa0',
    verde: '#22c55e', naranja: '#fb923c', rojo: '#f87171', ambar: '#fbbf24', azul: '#93c5fd', violeta: '#c4b5fd'
  };
  // Los mismos motivos rápidos del cartel de rechazo (rejections.js). Lo segundo es lo que lee el jugador.
  const MOTIVOS = Object.freeze({
    RETIRO: [
      ['Fichas no alcanzan', 'Las fichas de tu usuario no alcanzan para ese monto.'],
      ['Titular no coincide', 'El titular de la cuenta donde cobrás no coincide. Escribinos por el chat.'],
      ['Cuenta no válida', 'La cuenta de cobro (alias o CBU) no es válida. Revisala y volvé a pedir el retiro.'],
      ['No se pudo ahora', 'No pudimos procesar el retiro ahora. Escribinos por el chat y lo resolvemos.']
    ],
    CARGA: [
      ['No llegó', 'No nos llegó tu transferencia. Revisá el comprobante y volvé a intentar.'],
      ['No coincide', 'El comprobante no coincide con el monto o la cuenta.'],
      ['Repetido', 'Comprobante repetido / ya usado.'],
      ['Titular distinto', 'Los datos del titular no coinciden. Escribinos por el chat.']
    ]
  });

  // ── Lo que no depende de la pantalla (se prueba solo) ─────────────────────────────────────────
  function saldoDe(b){ return Math.max(0, Number(b && b.SALDO) || 0); }
  function idDe(b){ return String((b && b.ID_BILLETERA) || ''); }
  function nombreDe(b){ return String((b && (b.NOMBRE_VISIBLE || b.ID_BILLETERA)) || 'Billetera'); }
  function deMayorSaldo(a, b){ return saldoDe(b) - saldoDe(a); }

  // Las billeteras de un retiro, armadas como botones. falta = lo que hay que pagar (todo, o lo que queda de un
  // parcial). Cada botón paga lo que falta si le alcanza, o todo su saldo entero (y el resto queda pendiente).
  // → { falta, botones, mas, ningunaCubre, sinSaldo }. Cada fila: { bid, nombre, saldo, cubre, paga, queda, pre,
  //   primera, tono:'verde'|'neutro'|'ambar', ruta:'simple'|'partes' }.
  function planRetiro(o){
    o = o || {};
    const falta = Math.max(0, Math.round(Number(o.falta) || 0));
    const todas = (o.billeteras || []).filter(function(b){ return b && !EXCL.test(String(b.NOMBRE_VISIBLE || '')); });
    const usables = todas.filter(function(b){ return saldoDe(b) >= 1; }).sort(deMayorSaldo);
    const cubre = function(b){ return falta > 0 && saldoDe(b) + 0.5 >= falta; };
    if(!(falta > 0)) return { falta: 0, botones: [], mas: [], ningunaCubre: true, sinSaldo: todas.length - usables.length };
    const pref = usables.find(function(b){ return idDe(b) === String(o.prefId || ''); }) || null;
    // Va primero (en verde) la preseleccionada si le alcanza; si no, la de más saldo que alcance; si ninguna
    // alcanza, la preseleccionada (o la de más saldo) y su botón paga una parte.
    const primera = (pref && cubre(pref)) ? pref : (usables.find(cubre) || pref || usables[0] || null);
    const vis = [];
    const add = function(b){ if(b && vis.indexOf(b) < 0 && vis.length < 4) vis.push(b); };
    add(primera);
    add(pref);
    if(primera && cubre(primera)){
      usables.filter(function(b){ return cubre(b) && vis.indexOf(b) < 0; }).slice(0, 2).forEach(add);
      add(usables.find(function(b){ return !cubre(b) && vis.indexOf(b) < 0; }));
    }else{
      usables.filter(function(b){ return vis.indexOf(b) < 0; }).slice(0, Math.max(0, 3 - vis.length)).forEach(add);
    }
    const fila = function(b){
      const c = cubre(b), paga = c ? falta : Math.floor(saldoDe(b));
      return { bid: idDe(b), nombre: nombreDe(b), saldo: saldoDe(b), cubre: c, paga: paga, queda: Math.max(0, falta - paga),
               pre: !!pref && b === pref, primera: b === primera,
               tono: c ? (b === primera ? 'verde' : 'neutro') : 'ambar',
               ruta: (c && !o.enParcial) ? 'simple' : 'partes' };
    };
    return {
      falta: falta,
      botones: vis.map(fila),
      mas: usables.filter(function(b){ return vis.indexOf(b) < 0; }).map(fila),
      ningunaCubre: !(primera && cubre(primera)),
      sinSaldo: todas.length - usables.length
    };
  }

  // Las billeteras de una carga. La preseleccionada es la del pedido (la que vio el jugador). Al lado: la activa
  // si vio una anterior, o donde cargó las veces anteriores. alerta (repetida, otro monto) la pone en ámbar.
  function planCarga(o){
    o = o || {};
    const lista = (o.billeteras || []).filter(Boolean);
    const pagables = lista.filter(function(b){ return !EXCL.test(String(b.NOMBRE_VISIBLE || '')); });
    const por = function(id){ return id ? (lista.find(function(b){ return idDe(b) === String(id); }) || null) : null; };
    const pre = por(o.prefId) || pagables[0] || null;
    let segunda = null, porque = '';
    if(o.vieja){ segunda = por(o.landingId); porque = 'activa'; }
    if(!segunda && o.previa && o.previa.bid){ segunda = por(o.previa.bid); porque = 'previa'; }
    if(segunda && pre && idDe(segunda) === idDe(pre)) segunda = null;
    const botones = [];
    if(pre) botones.push({ bid: idDe(pre), nombre: nombreDe(pre), tono: o.alerta ? 'ambar' : 'verde', pre: true, vieja: !!o.vieja });
    if(segunda) botones.push({ bid: idDe(segunda), nombre: nombreDe(segunda), tono: 'neutro', pre: false, porque: porque,
                               veces: (o.previa && o.previa.veces) || 0 });
    const otras = pagables.filter(function(b){ return !botones.some(function(x){ return x.bid === idDe(b); }); })
      .map(function(b){ return { bid: idDe(b), nombre: nombreDe(b), tono: 'neutro', pre: false }; });
    return { botones: botones, otras: otras };
  }

  // Dónde cargó este usuario las últimas veces (historial de la oficina): la billetera de la última carga y
  // cuántas seguidas fueron a esa. → { bid, veces } o null.
  function cargaPrevia(hist, usuario){
    const u = String(usuario || '').trim().toLowerCase();
    if(!u) return null;
    const filas = (Array.isArray(hist) ? hist : []).filter(function(h){
      return h && String(h.usuario || '').trim().toLowerCase() === u && String(h.tipo || '').toUpperCase() === 'CARGA'
        && String(h.estado || '').toUpperCase() === 'OK' && h.billetera_id;
    }).sort(function(a, b){ return (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0); }).slice(0, 5);
    if(!filas.length) return null;
    const bid = String(filas[0].billetera_id);
    let veces = 0;
    for(const f of filas){ if(String(f.billetera_id) === bid) veces++; else break; }
    return { bid: bid, veces: veces };
  }

  // Las barras de "esta cuenta, por usuario": de su primer cobro a esta cuenta a su último. Si el otro usuario
  // siguió cobrando después de que empezó este, operaron a la vez (rojo); si no, uno después del otro (gris).
  function barras(usuarios, ahora){
    const us = (Array.isArray(usuarios) ? usuarios : []).map(function(u){
      return { usuario: String(u.usuario || ''), oficina: String(u.oficina || ''), veces: Number(u.veces) || 0,
               p: Date.parse(u.primera) || 0, u: Date.parse(u.ultima) || 0, este: !!u.es_este };
    }).filter(function(u){ return u.p > 0; });
    if(!us.length) return null;
    const fin = Math.max(Number(ahora) || Date.now(), Math.max.apply(null, us.map(function(u){ return u.u; })));
    let ini = Math.min.apply(null, us.map(function(u){ return u.p; }));
    if(fin - ini < 30 * 86400000) ini = fin - 30 * 86400000;
    const pct = function(t){ return Math.max(0, Math.min(100, (t - ini) / (fin - ini) * 100)); };
    const este = us.find(function(u){ return u.este; }) || null;
    const nombresMes = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const meses = [];
    const d = new Date(ini); d.setDate(1); d.setHours(0, 0, 0, 0);
    while(d.getTime() <= fin && meses.length < 14){
      if(d.getTime() >= ini) meses.push({ txt: nombresMes[d.getMonth()], pct: pct(d.getTime()) });
      d.setMonth(d.getMonth() + 1);
    }
    const salto = Math.ceil(meses.length / 5) || 1;
    return {
      meses: meses.filter(function(_m, i){ return i % salto === 0; }),
      filas: us.map(function(u){
        const desde = pct(u.p), hasta = Math.max(pct(u.u), desde + 2);
        const aLaVez = !u.este && este && u.u >= este.p;
        return { usuario: u.usuario, oficina: u.oficina, veces: u.veces, ultima: u.u, este: u.este,
                 desde: desde, ancho: Math.min(100, hasta) - desde, color: u.este ? C.naranja : (aLaVez ? C.rojo : '#64748b') };
      })
    };
  }

  // Un CBU/CVU de 22 dígitos se lee de a cuatro; un alias va como está.
  function cuentaLegible(t){
    const s = String(t == null ? '' : t).trim();
    return /^\d{22}$/.test(s) ? s.replace(/(\d{4})(?=\d)/g, '$1 ') : s;
  }

  function create(deps){
    const W = deps.window || globalThis;
    const D = deps.document || W.document;
    // Lo de siempre, para "Ver el cartel anterior" (lo instaló operation-modal.js antes de este módulo).
    const anterior = {
      abrir: W.abrirModalPortalSolicitud, crear: W.v154pCrearJobSolicitud,
      cerrar: W.cerrarPortalJobModal, repintar: W.fichasRepintarAbiertos
    };
    const estados = new Map();     // id → estado (lo comparten el cartel y la tarjeta del chat)
    const lecturas = new Map();    // id → lecturas de fichas vistas, para "a las 09:21 tenía…"
    let actual = null;             // el estado del cartel abierto
    let chatTimer = null;

    // ── utilidades ──────────────────────────────────────────────────────────────────────────
    const esc = function(v){
      return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    };
    const plata = function(v){
      if(typeof deps.money === 'function') return deps.money(v);
      return '$ ' + Math.round(Math.abs(Number(v) || 0)).toLocaleString('es-AR');
    };
    const entero = function(v){ return Math.floor(Math.max(0, Number(v) || 0) + 1e-9).toLocaleString('es-AR'); };
    const toast = function(m, t){
      try{ if(typeof deps.toast === 'function') deps.toast(m, t || 'blue'); else if(typeof W.toast === 'function') W.toast(m, t || 'blue'); }
      catch(_e){}
    };
    const TZ = 'America/Argentina/Buenos_Aires';
    const hora = function(v){
      try{ const t = v instanceof Date ? v : new Date(v); if(isNaN(t)) return '';
        return t.toLocaleTimeString('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }); }
      catch(_e){ return ''; }
    };
    const dia = function(v){
      try{ const t = new Date(v); if(isNaN(t)) return '';
        return t.toLocaleDateString('es-AR', { timeZone: TZ, day: '2-digit', month: '2-digit' }); }
      catch(_e){ return ''; }
    };
    const esHoy = function(v){ return !!v && dia(v) === dia(Date.now()); };
    const diaHora = function(v){ return v ? (esHoy(v) ? 'hoy ' + hora(v) : dia(v) + ' ' + hora(v)) : ''; };
    const hace = function(ts){
      const s = Math.max(0, Math.round((Date.now() - Number(ts || 0)) / 1000));
      if(s < 60) return 'hace ' + s + ' s';
      if(s < 3600) return 'hace ' + Math.round(s / 60) + ' min';
      return hora(ts);
    };
    const haceRato = function(ts){
      const min = Math.max(0, Math.round((Date.now() - Number(ts || 0)) / 60000));
      return min < 1 ? 'recién' : (min < 60 ? 'hace ' + min + ' min' : 'hace ' + Math.round(min / 60) + ' h');
    };
    const aLas = function(ts){ return (esHoy(ts) ? '' : 'ayer ') + 'a las ' + hora(ts); };
    const parseMonto = function(v){
      if(typeof deps.portalParseMonto === 'function') return deps.portalParseMonto(v);
      const n = Number(String(v == null ? '' : v).replace(/[$\s.]/g, '').replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    };
    const metaDe = function(s){
      let m = s && (s.METADATA !== undefined ? s.METADATA : s.metadata);
      if(typeof m === 'string'){ try{ m = JSON.parse(m); }catch(_e){ m = {}; } }
      return (m && typeof m === 'object') ? m : {};
    };
    // supabaseClient es un const del script principal: no está en window (docs/BOTONES.md, regla 10).
    const cliente = function(){
      if(deps.supabaseClient) return deps.supabaseClient;
      if(W.supabaseClient) return W.supabaseClient;
      try{ if(typeof supabaseClient !== 'undefined') return supabaseClient; }catch(_e){} // eslint-disable-line no-undef
      return null;
    };
    const oficina = function(){ return String(deps.pcOperativa || W.pcOperativa || ''); };
    const rpc = async function(nombre, params){
      const c = cliente();
      if(!c || typeof c.rpc !== 'function') return { error: { code: 'SIN_CLIENTE' } };
      try{ return await c.rpc(nombre, params); }
      catch(e){ return { error: { code: 'RED', message: String((e && e.message) || e) } }; }
    };
    const leerJson = function(d){
      if(typeof d === 'string'){ try{ return JSON.parse(d); }catch(_e){ return null; } }
      return d && typeof d === 'object' ? d : null;
    };
    const billeteras = function(){ return Array.isArray(deps.billeteras) ? deps.billeteras : []; };
    const billetera = function(bid){ return billeteras().find(function(b){ return idDe(b) === String(bid); }) || null; };
    const hayCelulares = function(){
      return !!(W.ctrlElectron && W.ctrlElectron.celularesAbrirEn && typeof W.nodoCelularAbrirEn === 'function');
    };
    const vista = function(){
      try{ return (deps.localStorage || W.localStorage).getItem(VISTA) === 'anterior' ? 'anterior' : 'nuevo'; }
      catch(_e){ return 'nuevo'; }
    };
    const guardarVista = function(v){
      try{ const ls = deps.localStorage || W.localStorage;
        if(v === 'anterior') ls.setItem(VISTA, 'anterior'); else ls.removeItem(VISTA); }catch(_e){}
    };
    const solicitud = function(id){
      const S = (deps.V154P && Array.isArray(deps.V154P.solicitudes)) ? deps.V154P.solicitudes : [];
      return S.find(function(x){ return String(x.ID || x.SOLICITUD_ID || x.ID_SOLICITUD || '') === String(id); }) || null;
    };
    const preferida = function(s){
      if(typeof deps.portalBilleteraPreferida === 'function') return deps.portalBilleteraPreferida(s);
      const id = s && (s.ID_BILLETERA || s.BILLETERA_ID);
      return (id && billetera(id)) || (typeof deps.getBilleraLanding === 'function' ? deps.getBilleraLanding() : null) || billeteras()[0] || null;
    };
    const chatAbiertoDe = function(usuario){
      return String(W.__nodoChatCurrentUser || '').trim().toLowerCase() === String(usuario || '').trim().toLowerCase() && !!usuario;
    };
    const cobroApi = function(){
      const m = W.NodoCobroCruce;
      if(m && typeof m.pendiente === 'function') return m;
      // Igual que pendiente() de cobro-cruce.js, por si este NODO no lo exporta.
      return { pendiente: function(caso){
        const r = caso && caso.revisado;
        if(!r || !r.decision) return true;
        if(r.decision === 'PAGADO_CON_MOTIVO' || r.decision === 'PAGADO_SIN_MOTIVO') return false;
        if(r.decision === 'OTRA_PERSONA') return caso.tipo === 'CUENTA';
        return true;
      } };
    };

    // ── estado de una solicitud ────────────────────────────────────────────────────────────────
    function estadoDe(s){
      const id = String(s.ID || s.SOLICITUD_ID || s.ID_SOLICITUD || '');
      let E = estados.get(id);
      if(!E){
        E = { id: id, s: s, tipo: String(s.TIPO || s.TIPO_SOLICITUD || '').toUpperCase() === 'RETIRO' ? 'RETIRO' : 'CARGA',
              usuario: String(s.USUARIO || '').trim(),
              fichas: { estado: 'sin' }, cobro: { estado: 'sin', resp: {}, reabiertos: {}, abiertos: [], revisados: [], rojos: [], faltan: 0 },
              r24: { estado: 'sin' }, promo: { estado: 'sin' }, bonoOn: null, foto: null, ocr: null, ocrPedido: false, dup: null,
              monto: null, nx: null, nxDespues: false, nxPagos: null, noVeo: false, nota: '', modo: 'botones', sel: {}, montos: {}, verMas: false, verRechazo: false, verOtras: false,
              verNotas: false, trabajando: '', copiado: 0, linea: null, cargadoEn: 0, pedidoComprobante: 0, ctxChat: null };
        estados.set(id, E);
      }
      E.s = s;
      return E;
    }
    function datos(E){
      const s = E.s || {};
      const monto = Math.abs(Number(s.MONTO_REAL || s.MONTO_DECLARADO || 0)) || 0;
      const destino = String(s.DESTINO || s.BILLETERA_NOMBRE || '').trim();
      const cbuCruce = String(s.CBU || s.CVU || s.CBU_ALIAS || s.RETIRO_ALIAS_CBU || s.ALIAS_CBU || '').trim();
      const partes = destino.split('·').map(function(x){ return x.trim(); }).filter(Boolean);
      let pp = null, enParcial = false;
      if(E.tipo === 'RETIRO'){
        try{ enParcial = typeof W._retiroParcialSigueAbierto === 'function' && !!W._retiroParcialSigueAbierto(s); }catch(_e){ enParcial = false; }
        if(enParcial){ try{ pp = W._retiroParcialInfo(s); }catch(_e){ pp = null; } if(!pp) enParcial = false; }
      }
      const fecha = s.FECHA_CREACION || s.FECHA || s.created_at || null;
      return {
        meta: metaDe(s), monto: monto, destino: destino,
        titular: String(s.TITULAR || s.NOMBRE_COMPLETO || '').trim(),
        cbuCtx: String(s.CBU || s.CVU || s.CBU_ALIAS || '').trim(),   // lo mismo que manda Aprobar de siempre
        cbuCruce: cbuCruce,
        cuenta: cbuCruce || (partes.length > 1 ? partes[partes.length - 1] : (partes[0] || '')),   // lo que se copia
        pp: pp, enParcial: enParcial,
        falta: (enParcial && pp) ? Math.max(0, Math.round(pp.restante)) : monto,
        fecha: fecha, cuando: fecha ? diaHora(fecha) : ''
      };
    }
    function montoCarga(E){ return E.monto != null ? E.monto : datos(E).monto; }
    function ocrUtil(E){ return (E.ocr && !E.ocr.error && !E.ocr.leyendo && Number(E.ocr.monto) > 0) ? E.ocr : null; }
    function ocrDistinto(E){
      const o = ocrUtil(E), d = datos(E);
      return !!(o && d.monto > 0 && Math.abs(Number(o.monto) - d.monto) > 10);
    }

    // ── lo que se carga al abrir ──────────────────────────────────────────────────────────────
    function cargar(E, opts){
      E.cargadoEn = Date.now();
      // Desde la tarjeta del chat las fichas sólo se toman de la última lectura: leerlas maneja Agentes, y el
      // operador puede estar usándolo. Se leen al abrir el cartel.
      if(E.tipo === 'RETIRO'){ cargarFichas(E, false, !!(opts && opts.desdeChat)); cargarCobro(E); cargar24(E); }
      else { cargarPromo(E); cargarFoto(E, opts); cargarDup(E); }
      if(E.tipo === 'RETIRO' || !E.nxEn || Date.now() - E.nxEn > 5 * 60 * 1000) cargarNexo(E);
    }
    // Lo que sabe NEXO (servidor/nexo-apartado.sql): con qué otro nombre figura, si la cuenta ya se validó y si es
    // de un grupo de posibles duplicados. Si la oficina no lo tiene o no contesta, el cartel queda como siempre.
    const hayNexo = function(){ try{ return typeof W.nodoNexo === 'function' ? W.nodoNexo() : null; }catch(_e){ return null; } };
    const esperaDe = function(E){ try{ return typeof W.nodoEsperaDe === 'function' ? W.nodoEsperaDe(E.s) : null; }catch(_e){ return null; } };
    async function cargarNexo(E){
      if(!hayNexo() || typeof W.nodoNexoPedir !== 'function') return;
      const r = await W.nodoNexoPedir('nexo_cartel_v1', { p_usuario: E.usuario, p_cuenta: E.tipo === 'RETIRO' ? (datos(E).cuenta || null) : null });
      if(r && r.ok){ E.nx = r; E.nxEn = Date.now(); pintarSi(E); }
    }
    // Entró una carga: lo que el cartel le pregunta al servidor se pide en segundo plano, de a una, y al abrirlo ya
    // está todo dibujado (Juan, 26/12: "hasta 2 min en revisar todo antes de permitir aceptar").
    let preparando = false;
    async function preparar(){
      if(preparando || !hayNexo() || typeof W.nodoNexoPedir !== 'function') return;
      preparando = true;
      try{
        const S = (deps.V154P && Array.isArray(deps.V154P.solicitudes)) ? deps.V154P.solicitudes : [];
        const vivas = new Set(S.map(function(s){ return String(s.ID || s.SOLICITUD_ID || s.ID_SOLICITUD || ''); }));
        estados.forEach(function(E, id){ if(E !== actual && !E.trabajando && !vivas.has(id)){ estados.delete(id); lecturas.delete(id); } });
        const faltan = S.filter(function(s){
          return String(s.TIPO || s.TIPO_SOLICITUD || '').toUpperCase() === 'CARGA' && String(s.USUARIO || '').trim() && !(W._estadoYaCerrado && W._estadoYaCerrado(s.ESTADO));
        }).map(estadoDe).filter(function(E){ return !E.nxEn; }).slice(0, 40);
        for(const E of faltan){ await cargarNexo(E); if(!E.nxEn) break; }      // el servidor no contesta: se prueba en la próxima vuelta
      }catch(_e){}
      finally{ preparando = false; }
    }
    // Ya se sabe que es una sola persona: los unieron en NEXO o NODO lo marcó al validar el teléfono (Juan, 29/12).
    const unidoDe = function(E){ const u = E.nx && E.nx.unido; return u && typeof u === 'object' ? { queda: String(u.queda || ''), viejos: Array.isArray(u.viejos) ? u.viejos : [] } : { queda: '', viejos: [] }; };
    const nombrar = function(l){ return l.slice(0, 3).join(', ') + (l.length > 3 ? ' y ' + (l.length - 3) + ' más' : ''); };
    function lineaPersona(E){
      const u = unidoDe(E);
      if(u.queda) return control('ojo', 'Es un usuario viejo', 'la misma persona ahora usa ' + u.queda);
      return u.viejos.length ? control('dato', 'Es la misma persona que ' + nombrar(u.viejos), u.viejos.length === 1 ? 'su usuario viejo' : 'sus usuarios viejos') : '';
    }
    function lineaGrupo(E){
      const g = E.nx && Array.isArray(E.nx.grupo) ? E.nx.grupo : [], u = unidoDe(E);
      const otros = g.filter(function(x){ return x !== E.usuario.toLowerCase() && x !== u.queda && u.viejos.indexOf(x) < 0; });
      if(!otros.length || E.cobro.rojos.length) return '';
      return control('ojo', 'Posible duplicado', 'con ' + nombrar(otros));
    }
    // Validar a nombre de quién está la cuenta: dos veces, al copiar el CBU. Nunca frena el pago.
    function cajaValidar(E, d){
      if(!E.nx || !d.cuenta || !d.titular) return '';
      const k = E.nx.cuenta, est = k ? k.estado : '';
      if(est === 'VALIDADA') return control('ok', 'Cuenta validada', 'la vieron ' + [k.por1, k.por2].filter(Boolean).join(' y '));
      if(est === 'EN_DUDA' || est === 'OTRO_NOMBRE'){
        const pagos = (E.nxPagos || []).map(function(p){
          return '<div style="margin-top:4px;color:' + C.suave + '">' + esc((p.operador || 'Un operador') + ' le pagó ' + plata(p.monto) + ' a esta cuenta ' + diaHora(p.en) + (p.billetera ? ', desde ' + p.billetera : '') + (p.titular ? ', anotada como ' + p.titular : '')) + '</div>';
        }).join('');
        return caja('rojo', '<b style="color:#fca5a5">Esta cuenta figura con otro nombre</b><div style="margin-top:3px">' + esc((k.por1 || '') + ' vio ' + (k.nombre1 || '')) + (k.por2 ? ' · ' + esc(k.por2 + ' vio ' + (k.nombre2 || '')) : '') + '</div>'
          + pagos + '<div style="margin-top:4px;color:' + C.tenue + '">' + (est === 'EN_DUDA' ? 'La revisa otro operador en NEXO. ' : 'Lo ve la encargada. ') + 'Vos decidís si lo pagás.</div>');
      }
      const copiado = E.copiado && Date.now() - E.copiado < 10 * 60 * 1000;
      if(!copiado || E.nxDespues || (est === '1 DE 2' && String(k.solicitud1 || '') === E.id)) return est === '1 DE 2' && String(k.solicitud1 || '') === E.id ? control('ok', 'Nombre anotado', 'validación 1 de 2') : '';
      const b = function(a, t, fuerte){ return '<button' + at(E, a, { k: a, dis: !!E.trabajando }) + ' style="flex:1;min-height:36px;border-radius:9px;border:1px solid ' + (fuerte ? '#6d4fd6;background:#6d4fd6' : '#56688c;background:transparent') + ';color:#fff;font-size:12.5px;font-weight:800;cursor:pointer;white-space:nowrap;padding:0 8px">' + t + '</button>'; };
      return caja('violeta', '<b style="font-size:13.5px">¿La billetera muestra ' + esc(d.titular.toUpperCase()) + '?</b><div style="display:flex;gap:6px;margin-top:7px">' + b('nx-igual', 'Sí, igual', true) + b('nx-distinto', 'Figura distinto') + b('nx-despues', 'Después') + '</div>'
        + '<div style="color:' + C.tenue + ';font-size:11.5px;margin-top:5px">' + (est === '1 DE 2' ? 'Validación 2 de 2. La primera la hizo ' + esc(k.por1 || '') + ' el ' + esc(dia(k.en1)) : 'Validación 1 de 2') + '</div>');
    }
    async function validarCuenta(E, igual){
      const d = datos(E); let nombre = '';
      if(!igual){
        if(typeof W.nodoPedirTexto !== 'function') return;
        const t = await W.nodoPedirTexto({ titulo: 'Qué nombre muestra la billetera', texto: 'Escribilo como aparece. NODO tiene anotado ' + d.titular + '.', valor: '', confirmar: 'Guardar', requerido: true, faltaTexto: 'Escribí el nombre.' });
        if(t === null || !String(t).trim()) return;
        nombre = String(t).trim();
      }
      if(E.trabajando) return;
      E.trabajando = 'nexo'; pintarSi(E);
      const r = await W.nodoNexoHacer('CUENTA', E.usuario, { cuenta: d.cuenta, titular: d.titular, nombre: nombre, resultado: igual ? 'IGUAL' : 'OTRO', via: 'RETIRO', solicitud: E.id });
      E.trabajando = '';
      if(!r || (!r.ok && r.motivo !== 'YA_LA_MIRASTE')){ toast('No se pudo guardar. Podés pagar igual.', 'yellow'); pintarSi(E); return; }
      E.nxPagos = r.pagos || null;
      await cargarNexo(E);
      pintarSi(E);
    }
    // CARGA: los nombres con los que figura en la billetera, en amarillo.
    function filaFigura(E){
      if(!E.nx) return '';
      const n = Array.isArray(E.nx.nombres) ? E.nx.nombres : [];
      return n.slice(0, 3).map(function(x){
        return '<div style="align-self:flex-start;max-width:100%;color:#fde68a;background:rgba(251,191,36,.11);border:1px solid rgba(251,191,36,.4);border-radius:9px;padding:3px 9px;font-weight:800;font-size:13.5px;line-height:1.25"><span style="display:block;font-weight:600;font-size:11px;color:#d9c48b">puede figurar como</span>' + esc(x.nombre) + '</div>';
      }).join('') + '<button' + at(E, 'figura', { k: 'figura', title: 'El nombre que aparece en la billetera, para la próxima' }) + ' style="' + B_LINK + ';color:' + C.azul + ';text-align:left">+ Figura distinto</button>';
    }
    async function agregarFigura(E){
      if(typeof W.nodoPedirTexto !== 'function') return;
      const t = await W.nodoPedirTexto({ titulo: 'Con qué nombre figura en la billetera', texto: 'Escribilo como aparece. La próxima carga de ' + E.usuario + ' lo muestra en amarillo.', valor: '', confirmar: 'Guardar', requerido: true, faltaTexto: 'Escribí el nombre.' });
      if(t === null || !String(t).trim()) return;
      const d = datos(E), p = planCargaDe(E).botones[0];
      const r = await W.nodoNexoHacer('NOMBRE_ALTA', E.usuario, { nombre: String(t).trim(), monto: montoCarga(E) || null, billetera: p ? p.nombre : '', movimiento: d.fecha || null });
      if(!r || !r.ok){ toast('No se pudo guardar el nombre. Probá de nuevo.', 'red'); return; }
      toast('Guardado.', 'green');
      cargarNexo(E);
    }
    function cajaRespuesta(E){
      const e = esperaDe(E); if(!e) return '';
      if(e.esperando) return caja('azul', '<b style="color:' + C.azul + '">Se le preguntó al jugador si ya la hizo</b><div style="margin-top:3px;color:' + C.suave + '">Tiene hasta las ' + esc(hora(e.vence)) + '. Si ya la ves, acreditala.</div>');
      if(e.respuesta === 'YA') return caja('violeta', '<b style="font-size:13.5px">Dice que la hizo a las ' + esc(hora(e.respondio)) + '</b>' + (e.nombre ? '<div style="margin-top:3px">Salió a nombre de ' + esc(e.nombre) + '</div>' : ''));
      return caja('ambar', '<b style="color:' + C.ambar + '">' + (e.respuesta === 'NO' ? 'Dijo que todavía no la hizo' : 'No contestó si la hizo') + '</b>');
    }
    // "No la veo" antes de decir que no llegó: primero la otra billetera donde suele cargar, después se le pregunta.
    function puedeEsperar(E){ const n = hayNexo(), e = esperaDe(E); return !!(n && n.espera && (!e || (!e.esperando && e.veces < 2))); }
    function otraDonde(E){ const p = planCargaDe(E).botones; return p.find(function(b){ return !b.pre && b.porque === 'previa'; }) || p.find(function(b){ return !b.pre; }) || null; }
    function cajaNoVeo(E, monto){
      if(!E.noVeo) return '';
      const o = otraDonde(E), b = 'min-height:38px;border-radius:9px;font-size:13px;font-weight:800;cursor:pointer;padding:0 12px;color:#fff;';
      return caja('ambar', '<b style="font-size:13.5px">' + (o ? '¿Te fijaste en ' + esc(o.nombre) + '?' + (o.porque === 'previa' ? ' ' + (o.veces > 1 ? 'Cargó ahí las últimas ' + o.veces + ' veces.' : 'Cargó ahí la última vez.') : ' Es la activa ahora.') : '¿Miraste bien la billetera?') + '</b>'
        + '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">' + (o ? '<button' + at(E, 'acreditar', { b: o.bid, k: 'estaba', dis: !!E.trabajando || !(monto > 0) }) + ' style="' + b + 'border:0;background:#15803d">Estaba en ' + esc(o.nombre) + ' · acreditar</button>' : '')
        + '<button' + at(E, 'no-esta', { k: 'no-esta', dis: !!E.trabajando }) + ' style="' + b + 'border:1px solid #56688c;background:transparent">No está</button><button' + at(E, 'no-la-veo', { k: 'no-veo-volver' }) + ' style="' + B_LINK + ';color:' + C.tenue + '">Volver</button></div>'
        + (puedeEsperar(E) ? '<div style="color:' + C.tenue + ';font-size:12px;margin-top:6px">Si no está, sale de tu lista y se le pregunta al jugador. Vuelve si dice que ya la hizo, o en 5 minutos.</div>' : ''));
    }
    async function noEsta(E){
      if(E.trabajando) return;
      if(!puedeEsperar(E)){ E.noVeo = false; E.verRechazo = true; pintarSi(E); return; }
      E.trabajando = 'espera'; pintarSi(E);
      const r = await W.nodoEsperaAbrir(E.id, E.usuario);
      E.trabajando = ''; E.noVeo = false;
      if(!r.ok){
        if(r.motivo === 'YA_NO_ESTA'){ toast('Ese pedido ya lo resolvieron.', 'blue'); if(actual === E) cerrarCartel(); }
        else { E.verRechazo = true; toast(r.motivo === 'YA_DOS_VECES' ? 'Ya se le preguntó dos veces. Decidí vos.' : 'No se le pudo preguntar. Decidí vos o probá de nuevo.', 'yellow'); pintarSi(E); }
      }else{
        toast('Se le preguntó a ' + E.usuario + '. Vuelve a la lista si dice que ya la hizo, o en 5 minutos.', 'blue');
        if(actual === E) cerrarCartel();
      }
      try{ if(typeof deps.cargarSolicitudesPortal === 'function') await deps.cargarSolicitudesPortal(true); }catch(_e){}
    }
    function botonNoVeo(E, d){
      if(!hayNexo() || E.noVeo) return '';
      const e = esperaDe(E); if(e && e.esperando) return '';
      const desde = Date.parse(d.fecha) || 0, falta = desde ? desde + 120000 - Date.now() : 0;
      if(falta > 0 && !E.timerVeo) E.timerVeo = (deps.setTimeout || setTimeout)(function(){ E.timerVeo = null; pintarSi(E); }, falta + 200);
      const listo = desde && falta <= 0;
      return '<button' + at(E, 'no-la-veo', { k: 'no-la-veo' }) + ' style="border-radius:9px;min-height:32px;padding:0 12px;font-size:12.5px;font-weight:800;cursor:pointer;' + (listo ? 'border:0;background:' + C.ambar + ';color:#241900' : 'border:1px solid #56688c;background:transparent;color:' + C.texto) + '">No la veo</button>';
    }
    function fichasCache(usuario){
      try{
        const c = W._retiroSaldoCheck && W._retiroSaldoCheck[String(usuario || '').toLowerCase()];
        return (c && c.confiable && typeof c.saldo === 'number') ? c : null;
      }catch(_e){ return null; }
    }
    function alcanzan(saldo, falta){ return Math.floor(Number(saldo) + 1e-9) + 0.001 >= Number(falta || 0); }
    function anotarLectura(E, r){
      const l = lecturas.get(E.id) || [];
      if(!l.length || l[l.length - 1].ts !== r.ts) l.push({ saldo: Number(r.saldo), ts: Number(r.ts) || Date.now() });
      lecturas.set(E.id, l.slice(-6));
    }
    const MOTIVO_FICHAS = { sesion: 'Se cayó la sesión de Agentes', no_existe: 'No está en Agentes', ocupado: 'Agentes está ocupado' };
    async function cargarFichas(E, forzar, soloLeidas){
      const falta = datos(E).falta;
      const cache = fichasCache(E.usuario);
      if(cache && !forzar){
        E.fichas = { estado: alcanzan(cache.saldo, falta) ? 'ok' : 'falta', saldo: cache.saldo, ts: cache.ts };
        anotarLectura(E, cache);
        if(soloLeidas || Date.now() - cache.ts < FICHAS_VIVA_MS){ pintarSi(E); return; }
      }
      if(soloLeidas){ pintarSi(E); return; }
      if(typeof W.revisarFichasRetiro !== 'function'){
        if(!cache) E.fichas = { estado: 'error', motivo: 'Las fichas se leen desde NODO de escritorio' };
        pintarSi(E); return;
      }
      if(cache && !forzar) E.fichas.leyendo = true; else E.fichas = { estado: 'leyendo' };
      pintarSi(E);
      let r = null;
      try{ r = await W.revisarFichasRetiro({ usuario: E.usuario, solicitudId: E.id, monto: falta, forzar: !!forzar }); }catch(_e){ r = null; }
      if(r && r.confiable === true && typeof r.saldo === 'number'){
        E.fichas = { estado: alcanzan(r.saldo, datos(E).falta) ? 'ok' : 'falta', saldo: r.saldo, ts: r.ts || Date.now() };
        anotarLectura(E, E.fichas);
      }else{
        const motivo = (r && (MOTIVO_FICHAS[r.motivo] || (r.ocupado ? MOTIVO_FICHAS.ocupado : ''))) || 'No pude leerlas';
        if(cache && !forzar) E.fichas = Object.assign({}, E.fichas, { leyendo: false, fallo: motivo });
        else E.fichas = { estado: 'error', motivo: motivo };
      }
      pintarSi(E);
    }
    function calcularCobro(E){
      const k = E.cobro, d = k.data;
      k.abiertos = []; k.revisados = []; k.rojos = []; k.faltan = 0;
      if(!d) return;
      const casos = Array.isArray(d.casos) ? d.casos : [];
      const pend = cobroApi().pendiente;
      casos.forEach(function(c, i){ (pend(c) || k.reabiertos[i] ? k.abiertos : k.revisados).push(i); });
      const cuentas = Array.isArray(d.cuentas) ? d.cuentas : [];
      k.rojos = k.abiertos.filter(function(i){ return casos[i].tipo === 'CUENTA' || k.resp[i] === 'MISMA'; })
        .map(function(i){ const c = casos[i]; return { tipo: c.tipo, otro: c.otro, cuenta: c.cuenta || cuentas[0] || null, oficina: c.oficina || '' }; });
      k.faltan = k.abiertos.filter(function(i){ return casos[i].tipo !== 'CUENTA' && !k.resp[i]; }).length;
    }
    async function cargarCobro(E){
      if(typeof W.nodoCobroCruce !== 'function'){ E.cobro.estado = 'apagado'; pintarSi(E); return; }
      const d = datos(E);
      E.cobro.estado = 'leyendo';
      pintarSi(E);
      let r = null;
      try{ r = await W.nodoCobroCruce(E.usuario, d.destino, d.cbuCruce, d.titular); }catch(_e){ r = null; }
      E.cobro.data = r || null;
      E.cobro.estado = r ? 'listo' : 'sin';
      calcularCobro(E);
      if(E.cobro.rojos.length) cargarLinea(E);
      pintarSi(E);
    }
    // Cuándo cobró cada usuario a esta cuenta y lo que se anotó (servidor/cobro-cuenta-linea.sql).
    async function cargarLinea(E){
      const d = E.cobro.data;
      if(!d || E.linea) return;
      E.linea = { cargando: true };
      const res = await rpc('nodo_cobro_cuenta_v1', { p_secret: W.PANEL_DATA_SECRET || '', p_pc_codigo: oficina(),
        p_usuario: E.usuario, p_cuentas: Array.isArray(d.cuentas) ? d.cuentas : [] });
      const x = leerJson(res && res.data);
      if((res && res.error) || !x || x.ok !== true){
        try{ console.warn('[cartel] linea de la cuenta', res && res.error); }catch(_e){}
        E.linea = { error: true };
      }else E.linea = x;
      pintarSi(E);
    }
    async function cargar24(E){
      if(typeof deps.verificarRetiro24h !== 'function'){ E.r24 = { estado: 'apagado' }; pintarSi(E); return; }
      const d = datos(E), antes = E.r24;
      E.r24 = Object.assign({}, antes, { estado: 'leyendo' });
      pintarSi(E);
      let c = null;
      try{ c = await deps.verificarRetiro24h(E.usuario, { destino: d.destino, cbu: d.cbuCtx, titular: d.titular }); }catch(_e){ c = null; }
      const mismo = !!(c && c.bloqueado && antes.check && antes.check.historial_id === c.historial_id);
      E.r24 = { estado: c ? (c.bloqueado ? 'bloqueado' : 'libre') : 'sin', check: c || null, decidido: mismo && !!antes.decidido };
      pintarSi(E);
    }
    // El bono nunca frena (Juan, 26/12). Casi siempre ya se sabe: se preguntó cuando entró la carga (nodoPromoDe, en
    // operation-modal.js). Si todavía no, se puede acreditar igual y lo resuelve la cola antes de cargar.
    function ponerPromo(E, x){
      if(x && x.estado === 'si'){
        E.promo = { estado: 'si', pct: x.pct, max: x.max, billeteraId: x.billeteraId, compartida: x.compartida, otros: x.otros, otrosUsuarios: x.otrosUsuarios };
        if(E.bonoOn == null) E.bonoOn = !E.promo.compartida;
      }else E.promo = { estado: (x && x.estado) || 'sin' };
    }
    function cargarPromo(E){
      const sabida = typeof W.nodoPromoSabida === 'function' ? W.nodoPromoSabida(E.usuario) : null;
      E.promoLugar = !sabida;       // la fila guarda su lugar: si no, las billeteras se corren cuando llega la respuesta
      if(sabida){ ponerPromo(E, sabida); return; }
      E.promo = { estado: 'leyendo' };
      E.promoP = Promise.resolve(typeof W.nodoPromoDe === 'function' ? W.nodoPromoDe(E.usuario) : null).catch(function(){ return null; })
        .then(function(x){ ponerPromo(E, x); pintarSi(E); return x || { estado: 'sin' }; });
    }
    function cargarFoto(E, opts){
      const s = E.s || {}, meta = metaDe(s);
      if(opts && (opts.foto || opts.ocr)) E.ctxChat = { foto: opts.foto || null, ocr: opts.ocr || null };
      let url = s.COMPROBANTE_URL || s.comprobante_url || s.IMAGEN_URL || s.imagen_url || meta.comprobante_url || meta.imagen_url || null;
      let origen = url ? 'pedido' : '', fecha = null;
      E.chatAbierto = chatAbiertoDe(E.usuario);
      if(!url && E.ctxChat && E.ctxChat.foto){ url = E.ctxChat.foto; origen = 'chat'; }
      // Sólo con el chat de ESTE jugador abierto: la foto es de la conversación que está en pantalla.
      if(!url && E.chatAbierto && typeof W._nodoFotoDelPedidoEnElChat === 'function'){
        try{ const f = W._nodoFotoDelPedidoEnElChat(E.id); if(f && f.imagen_url){ url = f.imagen_url; origen = 'chat'; fecha = f.fecha || null; } }catch(_e){}
      }
      E.foto = url ? { url: String(url), origen: origen, fecha: fecha } : null;
      if(!url) return;
      const ya = (E.ctxChat && E.ctxChat.ocr) || (typeof W._nodoOcrDe === 'function' ? W._nodoOcrDe(url) : null);
      if(ya){ E.ocr = ya; return; }
      if(typeof W._nodoLeerComprobante === 'function' && !E.ocrPedido){
        E.ocrPedido = true;
        E.ocr = { leyendo: true };
        Promise.resolve(W._nodoLeerComprobante(url)).then(function(r){ E.ocr = r || null; pintarSi(E); },
                                                          function(){ E.ocr = null; pintarSi(E); });
      }
    }
    function cargarDup(E){
      E.dup = null;
      try{
        const d = datos(E);
        if(d.monto > 0 && typeof W._nodoMontoYaProcesado === 'function') E.dup = W._nodoMontoYaProcesado(E.usuario, d.monto, 'CARGA', { id: E.id, fecha: d.fecha }) || null;
      }catch(_e){ E.dup = null; }
    }

    // ── piezas (las del artefacto) ────────────────────────────────────────────────────────────
    const FUENTE = 'font-family:"Segoe UI",system-ui,-apple-system,sans-serif';
    const ELIPSIS = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    const B_AZUL = 'min-height:30px;padding:0 10px;border-radius:8px;border:1px solid rgba(147,197,253,.5);background:rgba(147,197,253,.12);color:' + C.azul + ';font-size:12.5px;font-weight:900;white-space:nowrap;cursor:pointer';
    const B_LINK = 'border:0;background:transparent;padding:2px 0;font-size:12.5px;font-weight:800;cursor:pointer';
    const TONOS = {
      verde:  ['#15803d', '#fff', 'rgba(255,255,255,.75)', '0'],
      neutro: ['transparent', '#e6edf3', '#8b98ab', '1px solid #3b4654'],
      ambar:  ['rgba(251,191,36,.10)', '#fde68a', '#a3b1c6', '1px solid rgba(251,191,36,.45)'],
      rojo:   ['rgba(248,113,113,.10)', '#fecaca', '#c9a3a3', '1px solid rgba(248,113,113,.55)'],
      gris:   ['transparent', '#6b7686', '#56606e', '1px solid #2b3446']
    };
    // Los atributos de un botón: los datos van en data-* y el handler los lee de this (docs/BOTONES.md, regla 2).
    function at(E, a, o){
      o = o || {};
      return ' type="button" onclick="nodoCartelTocar(this)" data-id="' + esc(E.id) + '" data-a="' + esc(a) + '"'
        + (o.b != null ? ' data-b="' + esc(o.b) + '"' : '') + (o.m != null ? ' data-m="' + esc(o.m) + '"' : '')
        + (o.k ? ' data-k="' + esc(o.k) + '"' : '') + (o.v != null ? ' data-valor="' + esc(o.v) + '"' : '')
        + (o.dis ? ' disabled' : '') + (o.title ? ' title="' + esc(o.title) + '"' : '');
    }
    function lbl(t, extra){
      return '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;color:' + C.tenue + ';font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.06em"><span>' + t + '</span>'
        + (extra ? '<span style="text-transform:none;letter-spacing:0;font-size:12px">' + extra + '</span>' : '') + '</div>';
    }
    function pill(tipo){
      return tipo === 'RETIRO'
        ? '<span style="background:rgba(251,146,60,.15);color:' + C.naranja + ';border:1px solid rgba(251,146,60,.45);border-radius:999px;padding:2px 10px;font-size:11.5px;font-weight:900;white-space:nowrap">⬇ RETIRO</span>'
        : '<span style="background:rgba(34,197,94,.15);color:' + C.verde + ';border:1px solid rgba(34,197,94,.45);border-radius:999px;padding:2px 10px;font-size:11.5px;font-weight:900;white-space:nowrap">⬆ CARGA</span>';
    }
    // e: ok | mal | ojo | espera | dato. txt en negrita; det al lado, tenue. boton (opcional) a la derecha.
    function control(e, txt, det, boton){
      const t = { ok: [C.verde, '✓'], mal: [C.rojo, '✕'], ojo: [C.ambar, '!'], espera: [C.azul, '…'], dato: [C.azul, 'i'] }[e] || [C.tenue, '·'];
      return '<div style="display:flex;gap:8px;align-items:center;font-size:13px;padding:2px 0;min-width:0"><b style="color:' + t[0] + ';width:14px;flex:0 0 14px;text-align:center">' + t[1] + '</b>'
        + '<span style="flex:1;min-width:0"><span style="color:' + (e === 'ok' ? C.texto : t[0]) + ';font-weight:800">' + esc(txt) + '</span>'
        + (det ? ' <span style="color:' + C.tenue + '">' + esc(det) + '</span>' : '') + '</span>' + (boton || '') + '</div>';
    }
    function sep(){ return '<div style="height:1px;background:' + C.borde + ';flex:0 0 1px"></div>'; }
    function chicoTenue(t){ return '<div style="color:' + C.tenue + ';font-size:12px;padding-left:4px">' + t + '</div>'; }
    function leLlega(txt){
      return '<div style="font-size:12px;color:' + C.tenue + ';border-top:1px solid ' + C.borde + ';padding-top:7px;line-height:1.35">Le llega: <span style="color:' + C.suave + '">«' + esc(txt) + '»</span></div>';
    }
    function caja(tono, html){
      const t = { rojo: ['rgba(248,113,113,.07)', 'rgba(248,113,113,.45)'], ambar: ['rgba(251,191,36,.08)', 'rgba(251,191,36,.45)'],
                  violeta: ['rgba(196,181,253,.07)', 'rgba(196,181,253,.45)'], azul: ['rgba(147,197,253,.07)', 'rgba(147,197,253,.4)'] }[tono];
      return '<div style="background:' + t[0] + ';border:1px solid ' + t[1] + ';border-radius:10px;padding:9px 10px;font-size:12.5px;color:' + C.texto + ';line-height:1.35">' + html + '</div>';
    }
    function botonGrande(E, a, txt, fondo, o){
      o = o || {};
      return '<button' + at(E, a, o) + ' style="flex:1;min-height:46px;border:0;border-radius:11px;background:' + fondo + ';color:#fff;font-size:14.5px;font-weight:900;cursor:pointer;' + ELIPSIS + (o.dis ? ';opacity:.5' : '') + '">' + esc(txt) + '</button>';
    }
    function botonBorde(E, a, txt, o){
      return '<button' + at(E, a, o) + ' style="min-height:46px;padding:0 14px;border:1px solid #3b4654;border-radius:11px;background:transparent;color:' + C.texto + ';font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap">' + esc(txt) + '</button>';
    }
    // El botón de una billetera: el nombre y lo que paga (o acredita), y abajo su saldo y el porqué.
    function botonBilletera(E, a, f, titulo, sub, tono, o){
      o = o || {};
      const t = TONOS[o.dis ? 'gris' : tono] || TONOS.neutro;
      const grande = tono === 'verde' && !o.chico;
      return '<button' + at(E, a, { b: f.bid, m: f.paga != null ? f.paga : null, k: (o.k || a + '-' + f.bid), dis: o.dis, title: o.title })
        + ' style="display:flex;align-items:center;gap:10px;width:100%;min-height:' + (grande ? 54 : (o.chico ? 38 : 46)) + 'px;padding:0 12px;border-radius:11px;border:' + t[3] + ';background:' + t[0] + ';color:' + t[1] + ';text-align:left;cursor:' + (o.dis ? 'default' : 'pointer') + ';' + FUENTE + '">'
        + '<span style="flex:1;min-width:0"><span style="display:block;font-size:' + (grande ? 15.5 : 14) + 'px;font-weight:900;' + ELIPSIS + '">' + esc(titulo) + '</span>'
        + (sub ? '<span style="display:block;font-size:12px;font-weight:700;color:' + t[2] + ';' + ELIPSIS + '">' + esc(sub) + '</span>' : '') + '</span>'
        + (o.enter ? '<span style="padding:0 6px;border:1px solid rgba(255,255,255,.45);border-radius:5px;font-size:11px">⏎</span>' : '') + '</button>';
    }
    function chips(E, motivos, a){
      return '<div style="display:flex;gap:5px;flex-wrap:wrap">' + motivos.map(function(mo, i){
        return '<button' + at(E, a, { m: i, k: a + i }) + ' style="padding:6px 10px;border-radius:999px;border:1px solid #3b4654;background:transparent;color:' + C.texto + ';font-size:12px;font-weight:800;cursor:pointer">' + esc(mo[0]) + '</button>';
      }).join('') + '<button' + at(E, 'rechazo-otro', { k: 'rechazo-otro' }) + ' style="padding:6px 10px;border-radius:999px;border:1px dashed #3b4654;background:transparent;color:' + C.tenue + ';font-size:12px;font-weight:800;cursor:pointer">Otro motivo…</button></div>';
    }
    function zonaRechazo(E){
      if(!E.verRechazo) return '';
      return '<div style="border-top:1px solid ' + C.borde + ';padding-top:7px;display:flex;flex-direction:column;gap:5px">'
        + lbl('Rechazar porque', '<span style="color:' + C.tenue + '">un toque y se le avisa</span>') + chips(E, MOTIVOS[E.tipo], 'rechazar') + '</div>';
    }

    // ── la cabecera ──────────────────────────────────────────────────────────────────────────
    function cabecera(E, d){
      const esR = E.tipo === 'RETIRO';
      const etiqueta = esR ? (d.enParcial ? 'Falta' : 'Pidió') : 'Dice que mandó';
      const monto = esR ? d.falta : montoCarga(E);
      const color = esR ? (d.enParcial ? C.ambar : C.naranja) : C.verde;
      const lapiz = esR ? '' : '<button' + at(E, 'monto', { k: 'monto', title: 'Otro monto' }) + ' style="' + B_LINK + ';color:' + C.azul + ';font-size:15px">✎</button>';
      return '<div style="display:flex;align-items:flex-start;gap:12px">'
        + '<div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:center;min-width:0">' + pill(E.tipo)
        + '<span style="color:' + C.tenue + ';font-size:12px;' + ELIPSIS + '">#' + esc(E.id) + (d.cuando ? ' · ' + esc(d.cuando) : '') + '</span></div>'
        + '<div title="' + esc(E.usuario) + '" style="font-size:26px;font-weight:900;color:#fff;margin-top:3px;' + ELIPSIS + '">' + esc(E.usuario) + '</div></div>'
        + '<div style="text-align:right;flex:0 0 auto"><div style="color:' + C.tenue + ';font-size:11px;font-weight:800;text-transform:uppercase">' + etiqueta + '</div>'
        + '<div style="display:flex;align-items:center;gap:4px;justify-content:flex-end"><span style="font-size:28px;font-weight:900;color:' + color + ';line-height:1.05;white-space:nowrap">' + esc(plata(monto)) + '</span>' + lapiz + '</div></div>'
        + '<button' + at(E, 'cerrar', { k: 'cerrar', title: 'Cerrar (Esc)' }) + ' style="width:34px;height:34px;flex:0 0 34px;border:0;border-radius:9px;background:#273244;color:#fff;font-size:15px;cursor:pointer">✕</button></div>';
    }

    // ── RETIRO ───────────────────────────────────────────────────────────────────────────────
    function casosDe(E){ return (E.cobro.data && Array.isArray(E.cobro.data.casos)) ? E.cobro.data.casos : []; }
    function quien(c){ return esc(c.otro) + (c.oficina ? ' (' + esc(c.oficina) + ')' : ''); }
    function historiaCuenta(E){
      const k = E.cobro, d = k.data, casos = casosDe(E);
      if(k.estado === 'leyendo') return ['Revisando con quién más cobró esta cuenta…', C.tenue];
      if(k.estado === 'sin') return ['No pude revisar la cuenta ahora. Podés seguir.', C.ambar];
      if(!d) return ['', C.suave];
      const enCuenta = k.abiertos.filter(function(i){ return casos[i].tipo === 'CUENTA'; });
      if(enCuenta.length){
        const extra = enCuenta.length > 1 ? ' y ' + (enCuenta.length - 1) + ' más' : '';
        return ['También cobró para <b>' + quien(casos[enCuenta[0]]) + '</b>' + extra, '#fca5a5'];
      }
      const otrosEnCuenta = casos.some(function(c){ return c.tipo === 'CUENTA'; });
      if(d.cuenta_conocida){
        const n = Number(d.cuenta_veces) || 0;
        return ['Cobró ' + n + (n === 1 ? ' vez' : ' veces') + ' a esta cuenta' + (otrosEnCuenta ? '' : ', siempre para ' + esc(E.usuario))
          + (d.cuenta_ultima ? ' · última ' + esc(diaHora(d.cuenta_ultima)) : ''), C.suave];
      }
      return ['🆕 Primera vez que cobra a esta cuenta: fijate en la app a nombre de quién está.', C.azul];
    }
    function cajaCuenta(E, d){
      const h = historiaCuenta(E), rojo = E.cobro.rojos.some(function(c){ return c.tipo === 'CUENTA'; });
      const copiado = E.copiado && Date.now() - E.copiado < 10 * 60 * 1000;
      const cel = hayCelulares() ? '<button' + at(E, 'celular', { k: 'celular', title: 'Abrir la billetera preseleccionada en su celular, con la cuenta copiada' }) + ' style="' + B_AZUL + '">📱</button>' : '';
      return '<div style="background:' + C.caja + ';border:1px solid ' + (rojo ? 'rgba(248,113,113,.6)' : 'rgba(251,146,60,.45)') + ';border-radius:11px;padding:8px 11px">'
        + '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><span title="' + esc(d.titular) + '" style="color:#fff;font-size:15px;font-weight:900;' + ELIPSIS + '">' + esc(d.titular || 'Sin titular') + '</span>'
        + '<span style="display:flex;gap:6px;flex:0 0 auto">' + cel
        + (d.cuenta ? '<button' + at(E, 'copiar', { k: 'copiar', v: d.cuenta, title: 'Copiar la cuenta para transferir' }) + ' style="' + B_AZUL + (copiado ? ';border-color:rgba(34,197,94,.55);background:rgba(34,197,94,.12);color:#86efac' : '') + '"><span class="pcopy-ico">' + (copiado ? '✅' : '📋') + '</span> ' + (copiado ? 'Copiada' : 'Copiar CBU') + '</button>' : '')
        + '</span></div>'
        + '<div title="' + esc(d.cuenta) + '" style="font-family:Consolas,ui-monospace,monospace;color:#fff;font-size:17px;font-weight:800;margin-top:1px;' + ELIPSIS + '">' + esc(cuentaLegible(d.cuenta) || 'Sin cuenta') + '</div>'
        + (h[0] ? '<div style="color:' + h[1] + ';font-size:12px;font-weight:700;margin-top:2px;line-height:1.35">' + h[0] + '</div>' : '')
        + '</div>';
    }
    function cuandoLeido(f){ return f.ts ? (Date.now() - f.ts < 3600000 ? 'leído ' + hace(f.ts) : 'leído ' + diaHora(f.ts)) : ''; }
    function lineaFichas(E, d){
      const f = E.fichas;
      const releer = '<button' + at(E, 'fichas', { k: 'fichas', dis: f.estado === 'leyendo' || f.leyendo }) + ' style="' + B_AZUL + ';min-height:34px">🔄 Revisar fichas</button>';
      if(f.estado === 'leyendo') return control('espera', 'Leyendo las fichas…', '', '');
      if(f.estado === 'ok') return control('ok', 'Fichas ' + entero(f.saldo), (d.enParcial ? 'alcanzan para lo que falta' : 'alcanzan') + ' · ' + cuandoLeido(f) + (f.leyendo ? ' · releyendo…' : (f.fallo ? ' · ' + f.fallo.toLowerCase() : '')), releer);
      if(f.estado === 'falta') return control('mal', 'Fichas ' + entero(f.saldo), 'no alcanzan · ' + cuandoLeido(f), releer);
      if(f.estado === 'error') return control('ojo', 'No pude leer las fichas', f.motivo + ' · revisalas antes de transferir', releer);
      return control('espera', 'Fichas sin leer', '', releer);
    }
    function lineaCuenta(E){
      const k = E.cobro, casos = casosDe(E);
      if(k.estado === 'apagado') return '';
      if(k.estado === 'leyendo') return control('espera', 'Revisando la cuenta…');
      if(k.estado === 'sin') return control('ojo', 'No pude revisar la cuenta', 'podés seguir');
      if(k.rojos.some(function(c){ return c.tipo === 'CUENTA'; })) return control('mal', 'La cuenta cobró con otro usuario', 'leelo abajo antes de transferir');
      if(k.rojos.length) return control('mal', 'Es la misma persona que ' + k.rojos.map(function(c){ return c.otro; }).slice(0, 2).join(', '), 'cada persona, un solo usuario');
      if(k.faltan){
        const t = k.abiertos.some(function(i){ return casos[i].tipo === 'TITULAR' && !k.resp[i]; }) ? 'El mismo titular cobró en otro usuario' : 'Hay un nombre parecido en otro usuario';
        return control('ojo', t, 'respondé abajo');
      }
      return control('ok', 'Cuenta sólo suya');
    }
    function linea24(E){
      const r = E.r24, c = r.check;
      if(r.estado === 'apagado') return '';
      if(r.estado === 'leyendo') return control('espera', 'Revisando las 24 h…');
      if(r.estado === 'sin') return control('ojo', 'No pude revisar las 24 h', 'se revisa de nuevo al pagar');
      if(r.estado === 'bloqueado' && c){
        const det = plata(c.monto) + (c.fecha ? ' ' + diaHora(c.fecha) : '') + (c.billetera_nombre ? ' · ' + c.billetera_nombre : '')
          + (c.otroUsuario ? ' · en ' + c.otroUsuario + (c.oficinaOtro ? ' (' + c.oficinaOtro + ')' : '') : '');
        return control(r.decidido ? 'ojo' : 'mal', 'Ya cobró en las últimas 24 h', det + (r.decidido ? ' · decidiste pagar igual' : ''));
      }
      return control('ok', '24 h libres', (E.cobro.rojos.length ? 'ni la cuenta ni la persona cobraron' : ''));
    }
    function cajaParcial(E, d){
      const pp = d.pp; if(!pp) return '';
      const pct = pp.total > 0 ? Math.max(0, Math.min(100, Math.round(pp.pagado / pp.total * 100))) : 0;
      const rp = d.meta.retiro_parcial || d.meta.retiro_progreso || {};
      const pagos = (Array.isArray(rp.pagos) ? rp.pagos : []).slice(-3);
      return '<div style="background:rgba(251,191,36,.08);border:1px solid rgba(251,191,36,.4);border-radius:10px;padding:8px 10px">'
        + '<div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:800"><span style="color:' + C.ambar + '">◐ Pagado ' + esc(plata(pp.pagado)) + ' de ' + esc(plata(pp.total)) + '</span><span style="color:' + C.tenue + '">' + pct + ' %</span></div>'
        + '<div style="height:6px;border-radius:4px;background:#2a2f3a;margin:6px 0"><div style="width:' + pct + '%;height:6px;border-radius:4px;background:' + C.ambar + '"></div></div>'
        + pagos.map(function(p){
            return '<div style="color:' + C.tenue + ';font-size:12px;' + ELIPSIS + '">' + esc([diaHora(p.fecha), p.desde, plata(p.monto), p.operador ? 'lo pagó ' + p.operador : ''].filter(Boolean).join(' · ')) + '</div>';
          }).join('')
        + (pp.discrepa ? '<div style="color:#fca5a5;font-size:12px;font-weight:800;margin-top:4px">Lo pagado no coincide entre el historial y el pedido: abrilo por partes para revisarlo.</div>' : '')
        + '</div>';
    }
    // Cuenta con otro usuario (R5 / R7): las barras de la cuenta por usuario y las notas, antes de transferir.
    function cajaOtroUsuario(E){
      const k = E.cobro;
      if(!k.rojos.length) return '';
      const L = E.linea, ahora = Date.now();
      let tiempo = '';
      const g = (L && !L.error && !L.cargando) ? barras(L.usuarios, ahora) : null;
      if(g && g.filas.length){
        tiempo = '<div style="display:flex;flex-direction:column;gap:5px">' + lbl('Esta cuenta, por usuario')
          + '<div style="display:flex;gap:8px;align-items:center"><span style="width:92px;flex:0 0 92px"></span><div style="flex:1;position:relative;height:13px">'
          + g.meses.map(function(m){ return '<span style="position:absolute;left:' + m.pct.toFixed(1) + '%;top:0;border-left:1px solid #2b3446;padding-left:3px;color:' + C.tenue + ';font-size:10.5px;font-weight:700">' + m.txt + '</span>'; }).join('')
          + '</div><span style="width:86px;flex:0 0 86px"></span></div>'
          + g.filas.map(function(f){
              return '<div style="display:flex;gap:8px;align-items:center"><span title="' + esc(f.usuario + (f.oficina ? ' (' + f.oficina + ')' : '')) + '" style="width:92px;flex:0 0 92px;color:#fff;font-size:12.5px;font-weight:900;' + ELIPSIS + '">' + esc(f.usuario) + '</span>'
                + '<div style="flex:1;position:relative;height:12px;background:#1a2231;border-radius:6px"><div style="position:absolute;left:' + f.desde.toFixed(1) + '%;width:' + Math.max(2, f.ancho).toFixed(1) + '%;top:0;bottom:0;border-radius:6px;background:' + f.color + '"></div></div>'
                + '<span style="width:86px;flex:0 0 86px;color:' + C.tenue + ';font-size:11.5px;text-align:right;' + ELIPSIS + '">×' + f.veces + ' · ' + (esHoy(f.ultima) ? 'hoy' : 'últ. ' + esc(dia(f.ultima))) + '</span></div>';
            }).join('') + '</div>';
      }else{
        // Sin la línea del servidor: la lista de con quién más (la que ya trae el cruce).
        const casos = casosDe(E);
        tiempo = lbl(L && L.cargando ? 'Esta cuenta, por usuario · cargando…' : 'También cobró para')
          + k.abiertos.filter(function(i){ return casos[i].tipo === 'CUENTA' || k.resp[i] === 'MISMA'; }).slice(0, 6).map(function(i){
              const c = casos[i];
              return '<div style="font-size:12.5px;color:#fff;font-weight:800;margin-top:4px;' + ELIPSIS + '">' + quien(c)
                + ' <span style="color:' + C.tenue + ';font-weight:600">' + (c.tipo === 'CUENTA' ? 'a esta cuenta' : 'mismo titular') + ' · ×' + (Number(c.veces) || 0) + (c.ultima ? ' · últ. ' + esc(dia(c.ultima)) : '') + '</span></div>';
            }).join('');
      }
      return '<div style="background:rgba(248,113,113,.07);border:1px solid rgba(248,113,113,.45);border-radius:10px;padding:9px 10px">' + tiempo + cajaNotas(E) + '</div>';
    }
    const DECISION = { PAGADO_CON_MOTIVO: 'Se pagó igual', PAGADO_SIN_MOTIVO: '⚠ Se pagó igual sin motivo', RECHAZADO: 'Se rechazó',
                       MISMA_PERSONA: 'Anotado: es la misma persona', OTRA_PERSONA: 'Anotado: es otra persona' };
    function cajaNotas(E){
      const L = E.linea;
      const notas = (L && Array.isArray(L.notas)) ? L.notas : [];
      const vis = E.verNotas ? notas : notas.slice(0, 2);
      const cuenta = '<div style="display:flex;justify-content:space-between;color:' + C.tenue + ';font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.06em"><span>📝 Notas de esta cuenta · ' + notas.length + '</span>'
        + (notas.length > 2 ? '<button' + at(E, 'notas', { k: 'notas' }) + ' style="' + B_LINK + ';color:' + C.azul + ';font-size:11px;text-transform:none;letter-spacing:0">' + (E.verNotas ? 'ver menos ▴' : 'ver ' + (notas.length - 2) + ' más ▾') + '</button>' : '') + '</div>';
      const filas = vis.map(function(n){
        const txt = String(n.motivo || '').trim() || DECISION[n.decision] || 'Anotado';
        const quien = [n.operador, n.creado ? diaHora(n.creado) : '', 'en ' + (n.usuario || '') + (n.oficina ? ' (' + n.oficina + ')' : '')].filter(Boolean).join(' · ');
        return '<div style="margin-top:5px;background:rgba(255,255,255,.04);border-radius:7px;padding:6px 8px;font-size:12.5px;color:' + C.texto + ';line-height:1.35">'
          + (n.alerta ? '⚠ ' : '') + esc(txt) + (n.motivo && DECISION[n.decision] ? ' <span style="color:' + C.tenue + '">· ' + esc(DECISION[n.decision].replace('Anotado: ', '').toLowerCase()) + '</span>' : '')
          + '<div style="color:' + C.tenue + ';font-size:11px;margin-top:2px;' + ELIPSIS + '">' + esc(quien) + '</div></div>';
      }).join('');
      const nota = E.nota
        ? '<button' + at(E, 'nota', { k: 'nota', title: 'Cambiar la nota' }) + ' style="flex:1;min-height:34px;border:1px solid rgba(147,197,253,.45);border-radius:8px;background:rgba(147,197,253,.06);color:' + C.texto + ';font-size:12.5px;text-align:left;padding:4px 9px;cursor:pointer;' + FUENTE + '">📝 ' + esc(E.nota) + ' <span style="color:' + C.azul + '">✎</span></button>'
        : '<button' + at(E, 'nota', { k: 'nota' }) + ' style="flex:1;min-height:34px;border:1px solid #3b4654;border-radius:8px;background:transparent;color:' + C.tenue + ';font-size:12.5px;text-align:left;padding:0 9px;cursor:pointer;' + FUENTE + '">Nota nueva (se guarda con el botón que toques)…</button>';
      return '<div style="border-top:1px solid rgba(255,255,255,.08);margin-top:8px;padding-top:7px">' + cuenta + filas
        + '<div style="display:flex;gap:6px;margin-top:6px">' + nota + '</div></div>';
    }
    // Mismo titular o nombre parecido en otro usuario, sin responder: se pregunta antes de transferir.
    function cajaPreguntas(E){
      const k = E.cobro, casos = casosDe(E);
      if(!k.faltan) return '';
      const titular = String(datos(E).titular || '');
      const sinResp = k.abiertos.filter(function(i){ return casos[i].tipo !== 'CUENTA' && !k.resp[i]; });
      const porTit = sinResp.filter(function(i){ return casos[i].tipo === 'TITULAR'; });
      const parecidos = sinResp.filter(function(i){ return casos[i].tipo !== 'TITULAR'; }).slice(0, 3);
      const botones = function(idx){
        return '<div style="display:flex;gap:6px;margin-top:7px">'
          + '<button' + at(E, 'misma', { b: idx.join(','), k: 'misma-' + idx[0], dis: !!E.trabajando }) + ' style="flex:1;min-height:34px;border-radius:9px;border:1px solid #3b4654;background:transparent;color:#fff;font-size:12.5px;font-weight:800;cursor:pointer">Es la misma persona</button>'
          + '<button' + at(E, 'otra', { b: idx.join(','), k: 'otra-' + idx[0], dis: !!E.trabajando }) + ' style="flex:1;min-height:34px;border-radius:9px;border:1px solid #3b4654;background:transparent;color:#fff;font-size:12.5px;font-weight:800;cursor:pointer">Es otra persona</button></div>';
      };
      let html = '';
      if(porTit.length){
        html += caja('violeta', '<b style="color:' + C.violeta + '">El mismo titular cobró en otro usuario</b>' + (titular ? ' · ' + esc(titular) : '')
          + '<div style="margin-top:3px;color:' + C.suave + '">' + porTit.slice(0, 6).map(function(i){ const c = casos[i]; return quien(c) + ' · ' + esc(c.billetera || 'otra cuenta') + ' ×' + (Number(c.veces) || 0); }).join(' · ') + '</div>'
          + botones(porTit));
      }
      parecidos.forEach(function(i){
        const c = casos[i];
        html += caja('ambar', '<b style="color:' + C.ambar + '">Nombre parecido en ' + quien(c) + '</b>'
          + '<div style="margin-top:3px;color:' + C.suave + '">Este retiro: «' + esc(titular) + '» · aquel: «' + esc(c.titular || '') + '»</div>' + botones([i]));
      });
      return html;
    }
    function lineasRevisadas(E){
      const k = E.cobro, casos = casosDe(E);
      if(!k.revisados.length) return '';
      const txt = { PAGADO_CON_MOTIVO: 'se pagó igual con', PAGADO_SIN_MOTIVO: 'se pagó igual sin motivo con', OTRA_PERSONA: 'es otra persona que' };
      return k.revisados.slice(0, 3).map(function(i){
        const c = casos[i], v = c.revisado || {};
        return '<div style="display:flex;gap:6px;align-items:baseline;font-size:12px;color:' + C.tenue + '"><span style="flex:1;min-width:0;' + ELIPSIS + '">Ya revisado: ' + esc(txt[v.decision] || 'revisado con') + ' ' + esc(c.otro)
          + (v.motivo ? ' «' + esc(v.motivo) + '»' : '') + ' · ' + esc(v.operador || 'un operador') + (v.creado ? ', ' + esc(diaHora(v.creado)) : '') + '</span>'
          + '<button' + at(E, 'reabrir', { b: i, k: 'reabrir-' + i }) + ' style="' + B_LINK + ';color:' + C.azul + ';font-size:11.5px">Cambiar</button></div>';
      }).join('');
    }
    function cajaFichasNo(E, d){
      const f = E.fichas;
      const prev = (lecturas.get(E.id) || []).filter(function(l){ return l.ts < f.ts && Math.abs(l.saldo - f.saldo) > 0.5; }).pop();
      return '<div style="background:rgba(248,113,113,.07);border:1px solid rgba(248,113,113,.45);border-radius:10px;padding:8px 10px">' + lineaFichas(E, d)
        + (prev ? '<div style="color:' + C.tenue + ';font-size:12px;margin-top:3px;padding-left:22px">A las ' + esc(hora(prev.ts)) + ' tenía ' + esc(entero(prev.saldo)) + '.</div>' : '')
        + '</div>';
    }
    function caja24(E){
      const c = E.r24.check;
      if(!(E.r24.estado === 'bloqueado' && c && !E.r24.decidido)) return '';
      return '<div style="background:rgba(248,113,113,.07);border:1px solid rgba(248,113,113,.45);border-radius:10px;padding:8px 10px">' + linea24(E)
        + (c.otroUsuario ? '<div style="color:' + C.tenue + ';font-size:12px;margin-top:3px;padding-left:22px">Se puede cobrar una vez cada 24 h por persona, aunque sea desde otro usuario.</div>' : '')
        + '</div>';
    }
    // Por qué todavía no se puede tocar una billetera (o '' si se puede).
    function frenoRetiro(E, d){
      if(E.r24.estado === 'leyendo') return 'Revisando las 24 h…';
      if(E.r24.estado === 'bloqueado' && !E.r24.decidido) return 'Primero decidí lo de las 24 h.';
      if(E.cobro.estado === 'leyendo') return 'Revisando la cuenta…';
      if(E.cobro.faltan) return 'Respondé arriba si es la misma persona.';
      if(E.fichas.estado === 'leyendo') return 'Leyendo las fichas antes de que transfieras…';
      if(E.fichas.estado === 'falta') return 'Las fichas no alcanzan.';
      if(d.pp && d.pp.discrepa) return 'Lo pagado no coincide: abrilo por partes.';
      return '';
    }
    function mensajeRetiro(E, d, paga){
      const h = hora(new Date());
      if(!d.enParcial && paga + 0.5 >= d.falta) return '✅ Tu retiro de ' + plata(paga) + ' fue transferido a las ' + h + ' hs.';
      if(paga + 0.5 >= d.falta) return '✅ Completamos tu retiro. Te transferimos ' + plata(paga) + ' a las ' + h + ' hs. ¡Listo!';
      return '💸 Te transferimos ' + plata(paga) + ' de tu retiro a las ' + h + ' hs · restan ' + plata(d.falta - paga) + '. El resto en cuanto se libere otra billetera.';
    }
    function planDe(E, d){
      const pref = preferida(E.s);
      return planRetiro({ billeteras: billeteras(), prefId: pref ? idDe(pref) : '', falta: d.falta, enParcial: d.enParcial });
    }
    function subRetiro(f, plan, d){
      const partes = [];
      if(f.pre) partes.push('preseleccionada');
      if(f.cubre){ if(d.enParcial) partes.push('completa el retiro'); }
      else partes.push((plan.ningunaCubre ? '' : 'no alcanza: ') + 'quedan ' + plata(f.queda) + ' pendientes');
      return 'saldo ' + plata(f.saldo) + (partes.length ? ' · ' + partes.join(' · ') : '');
    }
    function tituloRetiro(E, f, d){
      if(E.trabajando === f.bid) return 'Buscando a ' + E.usuario + ' en Agentes…';
      return f.nombre + ' · ' + (f.cubre && d.enParcial ? 'lo que falta ' : '') + plata(f.paga);
    }
    function accionesRetiro(E, d){
      const rojos = E.cobro.rojos.length > 0;
      // Las fichas no alcanzan (R6): no hay billeteras, se rechaza o se vuelven a revisar.
      if(E.fichas.estado === 'falta'){
        const sug = (typeof W._retiroMontoSugerido === 'function') ? W._retiroMontoSugerido(d.falta, E.fichas.saldo) : null;
        return sep() + chicoTenue('Las billeteras aparecen si, al revisar, las fichas alcanzan.')
          + (sug && !d.enParcial && typeof W._retiroAjustarASaldo === 'function'
              ? '<button' + at(E, 'ajustar', { k: 'ajustar' }) + ' style="' + B_LINK + ';color:' + C.azul + ';text-align:left">Ajustar el retiro a sus fichas · ' + esc(plata(sug.monto)) + ' ▸</button>' : '')
          + leLlega(avisoRechazo(E, motivoDe(E, 0)))
          + '<div style="display:flex;gap:8px">' + botonGrande(E, 'rechazar', 'Rechazar · las fichas no alcanzan', '#b42318', { m: 0, k: 'rechazar-fichas', dis: !!E.trabajando })
          + botonBorde(E, 'ver-rechazo', 'Otro motivo ▾', { k: 'ver-rechazo' }) + '</div>' + zonaRechazo(E);
      }
      // Ya cobró en las últimas 24 h: se decide antes de transferir.
      if(E.r24.estado === 'bloqueado' && !E.r24.decidido){
        return sep() + chicoTenue('Las billeteras aparecen cuando decidas lo de las 24 h.')
          + leLlega(avisoRechazo(E, mensaje24(E)))
          + '<div style="display:flex;gap:8px">' + botonGrande(E, 'rechazar-24', 'Rechazar · ya cobró en 24 h', '#b42318', { k: 'rechazar-24', dis: !!E.trabajando })
          + botonBorde(E, 'decidir-24', 'Ver y decidir', { k: 'decidir-24' }) + '</div>';
      }
      if(d.pp && d.pp.discrepa){
        return sep() + '<div style="display:flex;gap:8px">' + botonGrande(E, 'por-partes', 'Abrir los pagos por partes', '#7c3aed', { k: 'por-partes' })
          + botonBorde(E, 'ver-rechazo', 'Rechazar ▾', { k: 'ver-rechazo' }) + '</div>' + zonaRechazo(E);
      }
      if(!(d.falta > 0)){
        return sep() + chicoTenue('Este retiro no tiene monto. Ponéselo en el cartel anterior, o rechazalo.')
          + '<div style="display:flex;gap:8px;justify-content:flex-end">' + botonBorde(E, 'vista-anterior', 'Abrir en el cartel anterior', { k: 'sin-monto' })
          + botonBorde(E, 'ver-rechazo', 'Rechazar ▾', { k: 'ver-rechazo' }) + '</div>' + zonaRechazo(E);
      }
      if(E.modo === 'repartir') return sep() + repartir(E, d);
      const plan = planDe(E, d);
      const freno = frenoRetiro(E, d);
      if(!plan.botones.length){
        return sep() + chicoTenue('No hay billeteras con saldo para pagar este retiro.')
          + '<div style="display:flex;gap:8px;justify-content:flex-end">' + botonBorde(E, 'ver-rechazo', 'Rechazar ▾', { k: 'ver-rechazo' }) + '</div>' + zonaRechazo(E);
      }
      const tono = function(f){ return rojos ? 'rojo' : f.tono; };
      const filas = plan.botones.map(function(f){
        return botonBilletera(E, 'pagar', f, tituloRetiro(E, f, d), subRetiro(f, plan, d) + (rojos && f.primera ? ' · pagaste igual: la nota queda en la cuenta' : ''),
          tono(f), { dis: !!freno || (!!E.trabajando && E.trabajando !== f.bid), k: 'pagar-' + f.bid });
      }).join('');
      const mas = plan.mas.length
        ? (E.verMas ? plan.mas.map(function(f){ return botonBilletera(E, 'pagar', f, tituloRetiro(E, f, d), subRetiro(f, plan, d), tono(f), { dis: !!freno || !!E.trabajando, chico: true }); }).join('')
            + '<button' + at(E, 'mas', { k: 'mas' }) + ' style="' + B_LINK + ';color:' + C.azul + ';text-align:left">Menos billeteras ▴</button>'
          : '<button' + at(E, 'mas', { k: 'mas' }) + ' style="' + B_LINK + ';color:' + C.azul + ';text-align:left">Más billeteras ▾ (' + plan.mas.length + ')</button>')
        : '';
      const ninguna = plan.ningunaCubre ? chicoTenue('Ninguna cubre todo' + (plan.sinSaldo ? ' · ' + (plan.sinSaldo === 1 ? 'otra está' : 'las otras ' + plan.sinSaldo + ' están') + ' sin saldo' : '')) : '';
      const primera = plan.botones.find(function(f){ return f.primera; }) || plan.botones[0];
      const llega = (primera && (!primera.cubre || d.enParcial)) ? leLlega(mensajeRetiro(E, d, primera.paga)) : '';
      const pie = '<div style="display:flex;justify-content:space-between;align-items:center;padding:2px 2px 0">'
        + '<button' + at(E, 'repartir', { k: 'repartir', dis: !!freno }) + ' style="' + B_LINK + ';color:' + C.azul + '">+ Repartir entre varias</button>'
        + '<button' + at(E, 'ver-rechazo', { k: 'ver-rechazo' }) + ' style="' + B_LINK + ';color:' + C.tenue + '">Rechazar ▾</button></div>';
      const rechazoCuenta = rojos
        ? '<button' + at(E, 'rechazar-cuenta', { k: 'rechazar-cuenta', dis: !!E.trabajando }) + ' style="min-height:42px;border:0;border-radius:10px;background:#b42318;color:#fff;font-size:13.5px;font-weight:900;cursor:pointer">Rechazar el retiro · la cuenta es de otro usuario</button>'
        : '';
      return sep() + '<div style="display:flex;flex-direction:column;gap:6px">' + lbl(rojos ? 'Ya transferí igual con' : 'Ya transferí con') + filas
        + (freno ? chicoTenue(freno) : '') + ninguna + mas
        + (rojos ? chicoTenue('Leelo antes de transferir. Sin nota también se anota: queda como alerta máxima para la encargada.') + rechazoCuenta : '')
        + pie + zonaRechazo(E) + llega + '</div>';
    }
    function avisoRechazo(E, motivo){ return typeof W.nodoAvisoRechazo === 'function' ? W.nodoAvisoRechazo(E.tipo, datos(E).monto, motivo) : '❌ ' + motivo; }
    // "No alcanzan" a secas no le dice qué hacer: si las fichas se leyeron recién, el motivo va con el número.
    function motivoDe(E, i){
      const mo = MOTIVOS[E.tipo][i], f = E.fichas || {};
      if(!mo) return '';
      const con = E.tipo === 'RETIRO' && i === 0 && f.estado === 'falta' && Date.now() - Number(f.ts || 0) < 10 * 60 * 1000 && typeof W.nodoMotivoFichas === 'function'
        ? W.nodoMotivoFichas(E.usuario, f.saldo, datos(E).falta) : '';
      return con || mo[1];
    }
    function mensaje24(E){
      const c = E.r24.check || {};
      // El de la misma persona ya está escrito para el jugador; los otros orígenes son para el operador.
      if(c.origen === 'MISMA_PERSONA' && c.mensaje) return c.mensaje;
      const p = c.proximoRetiro ? new Date(c.proximoRetiro) : null;
      return 'Se puede retirar una vez cada 24 horas.' + (p && !isNaN(p) ? ' Podés volver a pedir ' + (esHoy(p) ? 'hoy' : 'el ' + dia(p)) + ' a las ' + hora(p) + '.' : '');
    }
    // Repartir entre varias (R2): casillas y un monto por billetera. Los montos se cambian en una capa aparte.
    function totalRepartir(E){ return Object.keys(E.sel).reduce(function(a, bid){ return a + (E.sel[bid] ? (Number(E.montos[bid]) || 0) : 0); }, 0); }
    function repartir(E, d){
      const plan = planDe(E, d);
      const filas = plan.botones.concat(plan.mas).sort(function(a, b){ return b.saldo - a.saldo; });
      const total = totalRepartir(E), n = Object.keys(E.sel).filter(function(k){ return E.sel[k]; }).length;
      const freno = frenoRetiro(E, d);
      const rows = filas.map(function(f){
        const sel = !!E.sel[f.bid];
        return '<div style="display:flex;align-items:center;gap:8px;padding:5px 9px;border-radius:9px;border:1px solid ' + (sel ? 'rgba(34,197,94,.55)' : C.borde) + ';background:' + (sel ? 'rgba(34,197,94,.08)' : 'transparent') + '">'
          + '<button' + at(E, 'tildar', { b: f.bid, k: 'tildar-' + f.bid }) + ' style="flex:1;min-width:0;display:flex;align-items:center;gap:8px;border:0;background:transparent;padding:3px 0;cursor:pointer;text-align:left;' + FUENTE + '">'
          + '<span style="width:16px;height:16px;flex:0 0 16px;border-radius:5px;border:2px solid ' + (sel ? C.verde : '#4b5563') + ';background:' + (sel ? C.verde : 'transparent') + ';color:#08130c;font-size:11px;font-weight:900;display:flex;align-items:center;justify-content:center">' + (sel ? '✓' : '') + '</span>'
          + '<span style="flex:1;min-width:0;color:#fff;font-size:13.5px;font-weight:800;' + ELIPSIS + '">' + esc(f.nombre) + (f.pre ? ' <span style="color:' + C.ambar + ';font-size:11px">★ preseleccionada</span>' : '') + '</span>'
          + '<span style="color:' + C.tenue + ';font-size:12px;white-space:nowrap">saldo ' + esc(plata(f.saldo)) + '</span></button>'
          + (sel ? '<button' + at(E, 'monto-parte', { b: f.bid, k: 'monto-parte-' + f.bid, title: 'Cambiar cuánto sale de esta' }) + ' style="min-width:92px;text-align:right;border:0;background:transparent;color:' + C.verde + ';font-size:15px;font-weight:900;border-bottom:1px dashed rgba(34,197,94,.5);cursor:pointer">' + esc(entero(E.montos[f.bid] || 0)) + '</button>' : '<span style="min-width:92px"></span>')
          + '</div>';
      }).join('');
      const dif = d.falta - total;
      const resumen = !total ? ['Tocá las billeteras de las que salió la plata', '', C.tenue]
        : (Math.abs(dif) <= 0.5 ? ['✓ Cubre todo · ' + n + (n === 1 ? ' transferencia' : ' transferencias'), plata(total), C.verde]
          : (dif > 0 ? ['Quedan ' + plata(dif) + ' pendientes', plata(total), C.ambar] : ['Te pasaste ' + plata(-dif), plata(total), C.rojo]));
      const rojos = E.cobro.rojos.length > 0;
      const txt = E.trabajando === 'repartir' ? 'Buscando a ' + E.usuario + ' en Agentes…'
        : (n <= 1 ? 'Ya transferí ' + plata(total) : 'Ya transferí de las ' + (n === 2 ? 'dos' : n) + ' · ' + plata(total));
      return '<div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:800">'
        + '<button' + at(E, 'volver', { k: 'volver' }) + ' style="' + B_LINK + ';color:' + C.azul + '">← Volver a un toque</button><span style="color:' + C.tenue + '">Repartir entre varias</span></div>'
        + '<div style="display:flex;flex-direction:column;gap:5px">' + lbl('Pagar con', 'falta <b style="color:#fff">' + esc(plata(d.falta)) + '</b>') + rows
        + '<div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:800;color:' + resumen[2] + ';padding:2px 2px 0"><span>' + esc(resumen[0]) + '</span><span>' + esc(resumen[1]) + '</span></div></div>'
        + (freno ? chicoTenue(freno) : '')
        + (total ? leLlega(mensajeRetiro(E, d, Math.min(total, d.falta))) : '')
        + '<div style="display:flex;gap:8px">' + botonGrande(E, 'pagar-varias', txt, rojos ? '#b42318' : '#15803d', { k: 'pagar-varias', dis: !total || !!freno || !!E.trabajando || dif < -0.5 })
        + botonBorde(E, 'ver-rechazo', 'Rechazar ▾', { k: 'ver-rechazo' }) + '</div>' + zonaRechazo(E);
    }
    function cuerpoRetiro(E, d){
      const fichasNo = E.fichas.estado === 'falta';
      const info = (d.enParcial ? cajaParcial(E, d) : '')
        + cajaCuenta(E, d) + cajaValidar(E, d)
        + (fichasNo ? cajaFichasNo(E, d) : '')
        + '<div>' + (fichasNo ? '' : lineaFichas(E, d)) + lineaCuenta(E) + (caja24(E) ? '' : linea24(E)) + lineaPersona(E) + lineaGrupo(E) + '</div>'
        + caja24(E) + cajaPreguntas(E) + cajaOtroUsuario(E) + lineasRevisadas(E);
      return { info: info, acciones: accionesRetiro(E, d) };
    }

    // ── CARGA ────────────────────────────────────────────────────────────────────────────────
    function bonoDe(E, monto){
      const p = E.promo;
      if(!(p && p.estado === 'si' && E.bonoOn)) return 0;
      const sinTope = Math.round(Number(monto || 0) * p.pct / 100);
      return p.max > 0 ? Math.min(sinTope, p.max) : sinTope;
    }
    // Repetida es la de hace un rato o la de este mismo pedido (chat-solicitud-preview.js dice `cerca`). Otra igual de
    // hace horas es un dato: se cuenta y se dice qué mirar, sin frenar ni cambiar el botón (Juan, 26/12: "explica que
    // PUEDE ser una vieja pero sin imposibilitar").
    function repetida(E){ return !!(E.dup && (E.dup.cerca || E.dup.misma)); }
    function alertaCarga(E){ return repetida(E) ? 'dup' : (ocrDistinto(E) ? 'ocr' : ''); }
    function repetidaTxt(E, monto){
      const a = E.dup;
      return a.misma ? 'Este mismo pedido ya se acreditó ' + (a.ts ? aLas(a.ts) : 'a las ' + (a.hora || ''))
        : 'Ya se le acreditó ' + plata(a.monto || monto) + ' ' + (a.ts ? haceRato(a.ts) + ' (' + hora(a.ts) + ')' : 'a las ' + (a.hora || ''));
    }
    // Lo último que pasó con otra del mismo monto: que se la rechazaran (nexo_cartel_v1, 24 h) o que se le acreditara.
    function lineaParecida(E, monto){
      const a = E.dup && !repetida(E) ? E.dup : null;
      const r = (E.nx && Array.isArray(E.nx.rechazadas) ? E.nx.rechazadas : []).find(function(x){
        return String(x.id) !== E.id && Math.abs(Number(x.monto) - monto) < 0.5; }) || null;
      const tr = r ? Date.parse(r.en) || 0 : 0;
      if(r && !repetida(E) && !(a && a.ts > tr)){
        const corto = (MOTIVOS.CARGA.find(function(m){ return m[1] === String(r.motivo || '').trim(); }) || [])[0];
        return control('dato', (r.por || 'Otro operador') + ' le rechazó una igual ' + aLas(tr) + (corto ? ': ' + corto : ''),
          haceRato(tr) + '. Puede ser la misma transferencia: fijate la hora en la billetera.');
      }
      if(!a) return '';
      if(a.veces > 2) return control('dato', 'Cargó ' + plata(monto) + ' ' + a.veces + ' veces en 12 h', 'la última ' + aLas(a.ts) + ', ' + haceRato(a.ts) + '. Fijate que la transferencia sea nueva.');
      return control('dato', 'Se le acreditó otra de ' + plata(monto) + ' ' + aLas(a.ts), haceRato(a.ts) + (a.billetera ? ', en ' + a.billetera : '') + '. Puede ser la misma transferencia: fijate la hora en la billetera.');
    }
    function planCargaDe(E){
      const s = E.s, pref = preferida(s), activa = typeof deps.getBilleraLanding === 'function' ? deps.getBilleraLanding() : null;
      let vieja = null;
      try{ vieja = typeof W._billeteraVieja === 'function' ? W._billeteraVieja(s) : null; }catch(_e){ vieja = null; }
      return planCarga({ billeteras: billeteras(), prefId: pref ? idDe(pref) : '', landingId: activa ? idDe(activa) : '', vieja: !!vieja,
                         previa: cargaPrevia(deps._historialData || W._historialData, E.usuario), alerta: alertaCarga(E) });
    }
    function tituloCarga(E, b, monto){
      if(E.trabajando === b.bid) return 'Mandando la carga…';
      const bono = bonoDe(E, monto);
      return b.nombre + ' · acreditar ' + (alertaCarga(E) === 'dup' && b.pre ? 'igual ' : '') + plata(monto) + (bono ? ' + 🎁 ' + entero(bono) : '');
    }
    function subCarga(E, b, monto){
      if(b.pre){
        const partes = ['preseleccionada'];
        if(b.vieja) partes.push('ya no es la activa');
        if(alertaCarga(E) === 'ocr') partes.push('fijate cuánto entró');
        else if(bonoDe(E, monto)) partes.push('recibe ' + entero(monto + bonoDe(E, monto)) + ' fichas');
        else if(!E.foto && !b.vieja) partes.push('si ya lo ves entrado');
        return partes.join(' · ');
      }
      if(b.porque === 'activa') return 'la activa ahora';
      if(b.porque === 'previa') return b.veces > 1 ? 'donde cargó las ' + b.veces + ' veces anteriores' : 'donde cargó la vez anterior';
      return '';
    }
    function fotoHtml(E){
      if(!E.foto && hayNexo()) return '';   // no se pide más el comprobante (Juan, 24/12)
      if(!E.foto) return '<div style="width:86px;height:112px;flex:0 0 86px;border-radius:9px;border:1.5px dashed #3b4654;color:' + C.tenue + ';font-size:11px;display:flex;align-items:center;justify-content:center;text-align:center;padding:6px;box-sizing:border-box">Llega por el chat</div>';
      return '<button' + at(E, 'foto', { k: 'foto', title: 'Tocá para verlo grande' }) + ' style="width:86px;height:112px;flex:0 0 86px;border-radius:9px;border:1px solid #3b4654;padding:0;overflow:hidden;background:#f8fafc;cursor:zoom-in">'
        + '<img src="' + esc(E.foto.url) + '" alt="Comprobante" style="width:100%;height:100%;object-fit:cover;display:block"></button>';
    }
    function controlesCarga(E, d){
      const o = ocrUtil(E), monto = d.monto;
      let html = lineaPersona(E);
      let vieja = null;
      try{ vieja = typeof W._billeteraVieja === 'function' ? W._billeteraVieja(E.s) : null; }catch(_e){ vieja = null; }
      if(vieja) html += control('ojo', 'Vio la billetera anterior', 'transfirió a ' + vieja.vieja + ' · la activa ahora es ' + vieja.actual);
      if(E.foto) html += control('ok', 'Comprobante', E.foto.origen === 'chat' ? ('llegó al chat' + (E.foto.fecha ? ' ' + hora(E.foto.fecha) : '')) : 'vino con el pedido');
      else if(hayNexo()) html += '';
      else if(E.chatAbierto) html += control('ojo', 'Sin comprobante en el chat', d.fecha ? 'pidió ' + hace(Date.parse(d.fecha)) : '');
      else html += control('ojo', 'Sin comprobante a la vista', 'si lo mandó, está en su chat');
      if(E.ocr && E.ocr.leyendo) html += control('espera', 'Leyendo la foto…');
      else if(o && ocrDistinto(E)) html += control('ojo', 'La foto dice ' + plata(o.monto), 'pidió ' + plata(monto) + ' · leído solo');
      else if(o && o.esProgramada) html += control('mal', 'La foto es de una transferencia programada', 'puede no haberse debitado');
      else if(o) html += control('ok', 'Monto igual al pedido');
      const parecida = lineaParecida(E, monto);
      if(parecida) html += parecida;
      else if(!E.dup && monto > 0) html += control('ok', 'No hay otra de ' + plata(monto) + ' en 12 h');
      return html;
    }
    function filaBono(E, monto){
      const p = E.promo;
      const lugar = function(t){ return '<div style="min-height:36px;display:flex;align-items:center;color:' + C.tenue + ';font-size:12px;padding-left:4px">' + t + '</div>'; };
      if(p.estado === 'leyendo') return lugar('Viendo si le toca el bono de primer ingreso. Podés acreditar igual.');
      if(p.estado !== 'si') return E.promoLugar ? lugar(p.estado === 'sin' ? 'No se pudo ver si le toca el bono.' : '') : '';
      const on = !!E.bonoOn;
      const bono = Math.round(Number(monto || 0) * p.pct / 100), real = p.max > 0 ? Math.min(bono, p.max) : bono;
      const txt = on ? ('🎁 Bono de primer ingreso ' + p.pct + ' % · + ' + plata(real) + (p.max > 0 && bono > p.max ? ' (tope)' : ''))
                     : ('🎁 Bono de primer ingreso: no');
      const sub = p.compartida ? '<div style="color:' + C.tenue + ';font-size:12px;font-weight:600;margin-top:1px;' + ELIPSIS + '">Esta cuenta ya lo cobró con ' + p.otros + ' usuario' + (p.otros === 1 ? '' : 's') + ' más' + (p.otrosUsuarios ? ': <b style="color:#fff">' + esc(p.otrosUsuarios) + '</b>' : '') + (on ? '' : ' · tocá si corresponde darlo') + '</div>' : '';
      return '<button' + at(E, 'bono', { k: 'bono' }) + ' style="display:flex;gap:9px;align-items:center;width:100%;text-align:left;border:1px solid ' + (on ? 'rgba(196,181,253,.5)' : C.borde) + ';background:' + (on ? 'rgba(196,181,253,.08)' : 'transparent') + ';border-radius:9px;padding:7px 10px;font-size:13px;font-weight:800;color:' + (on ? C.violeta : C.tenue) + ';cursor:pointer;' + FUENTE + '">'
        + '<span style="width:16px;height:16px;flex:0 0 16px;border-radius:5px;border:2px solid ' + (on ? C.violeta : '#4b5563') + ';background:' + (on ? C.violeta : 'transparent') + ';color:#1e1b4b;font-size:11px;display:flex;align-items:center;justify-content:center">' + (on ? '✓' : '') + '</span>'
        + '<span style="flex:1;min-width:0">' + esc(txt) + sub + '</span></button>';
    }
    function cuerpoCarga(E, d){
      const monto = montoCarga(E);
      const o = ocrUtil(E);
      let info = cajaRespuesta(E) + cajaNoVeo(E, monto);
      if(repetida(E)){
        info += caja('ambar', '<div style="font-size:13px"><b style="color:' + C.ambar + '">! ' + esc(repetidaTxt(E, d.monto)) + '</b>'
          + (E.dup.billetera ? ' · ' + esc(E.dup.billetera) : '') + (E.dup.operador ? ' · ' + esc(E.dup.operador) : '') + '</div>'
          + '<div style="color:' + C.suave + ';margin-top:4px">' + (E.dup.misma ? 'Fijate en el historial antes de cargarla otra vez.' : 'Si es la misma transferencia, es repetida. Si son dos, se acredita.') + '</div>');
      }
      info += '<div style="display:flex;gap:12px"><div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px">'
        + '<div style="color:' + C.tenue + ';font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.06em">Transfirió</div>'
        + '<div title="' + esc(d.titular) + '" style="color:#fff;font-size:17px;font-weight:900;' + ELIPSIS + '">' + esc(d.titular || 'Sin titular') + '</div>'
        + filaFigura(E) + controlesCarga(E, d) + '</div>' + fotoHtml(E) + '</div>';
      if(!E.foto && E.chatAbierto && !hayNexo()){
        info += '<button' + at(E, 'pedir-comprobante', { k: 'pedir-comprobante', dis: !!E.pedidoComprobante }) + ' style="min-height:38px;border:1px solid rgba(147,197,253,.45);border-radius:9px;background:rgba(147,197,253,.08);color:' + C.azul + ';font-size:13px;font-weight:800;cursor:pointer">'
          + (E.pedidoComprobante ? '💬 Se lo pediste a las ' + esc(hora(E.pedidoComprobante)) : '💬 Pedirle el comprobante por el chat') + '</button>';
      }
      if(o && ocrDistinto(E)){
        const chip = function(valor, txt, k){
          const sel = Math.abs(monto - valor) <= 0.5;
          return '<button' + at(E, 'elegir-monto', { m: Math.round(valor), k: k }) + ' style="padding:6px 10px;border-radius:999px;border:1px solid ' + (sel ? 'rgba(251,191,36,.6)' : '#3b4654') + ';background:' + (sel ? 'rgba(251,191,36,.12)' : 'transparent') + ';color:' + (sel ? '#fde68a' : C.texto) + ';font-size:13px;font-weight:900;cursor:pointer">' + esc(plata(valor) + ' ' + txt) + '</button>';
        };
        info += '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:13px"><span style="color:' + C.tenue + ';font-weight:800">Acreditar</span>'
          + chip(d.monto, 'pidió', 'monto-pidio') + chip(Number(o.monto), 'la foto', 'monto-foto')
          + '<button' + at(E, 'monto', { k: 'monto-otro' }) + ' style="' + B_LINK + ';color:' + C.azul + '">✎ otro</button></div>';
      }
      return { info: info, acciones: accionesCarga(E, d, monto) };
    }
    function accionesCarga(E, d, monto){
      const plan = planCargaDe(E);
      const freno = monto > 0 ? '' : 'Falta el monto: tocá ✎ arriba.';
      const alerta = alertaCarga(E);
      const cel = hayCelulares() && plan.botones[0]
        ? '<button' + at(E, 'celular', { k: 'celular-carga' }) + ' style="' + B_LINK + ';color:' + C.azul + ';font-size:12px;text-transform:none;letter-spacing:0">📱 Ver ' + esc(plan.botones[0].nombre) + ' en el celular</button>' : '';
      const filas = plan.botones.map(function(b, i){
        return botonBilletera(E, 'acreditar', { bid: b.bid }, tituloCarga(E, b, monto), subCarga(E, b, monto), b.tono,
          { dis: !!freno || (!!E.trabajando && E.trabajando !== b.bid), k: (i === 0 && !alerta) ? 'acreditar-primera' : 'acreditar-' + b.bid, enter: i === 0 && !freno && !alerta });
      }).join('');
      const otras = E.verOtras ? plan.otras.map(function(b){
        return botonBilletera(E, 'acreditar', { bid: b.bid }, tituloCarga(E, b, monto), '', 'neutro', { dis: !!freno || !!E.trabajando, chico: true });
      }).join('') : '';
      const derecha = alerta === 'dup'
        ? '<button' + at(E, 'rechazar', { m: 2, k: 'rechazar-repetido', dis: !!E.trabajando }) + ' style="' + B_LINK + ';color:#fca5a5">Rechazar: repetido</button>'
        : (alerta === 'ocr' ? '<button' + at(E, 'rechazar', { m: 1, k: 'rechazar-nocoincide', dis: !!E.trabajando }) + ' style="' + B_LINK + ';color:#fca5a5">Rechazar: no coincide</button>' : '');
      const pie = '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:2px 2px 0;flex-wrap:wrap">'
        + '<button' + at(E, 'otras', { k: 'otras' }) + ' style="' + B_LINK + ';color:' + C.azul + '">' + (E.verOtras ? 'Menos billeteras ▴' : 'Otra billetera ▾') + '</button>'
        + '<span style="display:flex;gap:14px;align-items:center">'
        + '<button' + at(E, 'ya-cargada', { k: 'ya-cargada' }) + ' style="' + B_LINK + ';color:' + C.tenue + '">✅ Ya se la cargué</button>'
        + derecha + botonNoVeo(E, d) + '<button' + at(E, 'ver-rechazo', { k: 'ver-rechazo' }) + ' style="' + B_LINK + ';color:' + C.tenue + '">' + (derecha ? 'Otro motivo ▾' : 'Rechazar ▾') + '</button></span></div>';
      return sep() + filaBono(E, monto) + '<div style="display:flex;flex-direction:column;gap:6px">' + lbl('Entró en · un toque', cel) + filas + (freno ? chicoTenue(freno) : '') + otras + pie + zonaRechazo(E) + '</div>';
    }

    // ── el cartel ────────────────────────────────────────────────────────────────────────────
    function htmlCartel(E){
      const d = datos(E);
      const cuerpo = E.tipo === 'RETIRO' ? cuerpoRetiro(E, d) : cuerpoCarga(E, d);
      return '<div style="display:flex;flex-direction:column;max-height:calc(100vh - 100px);box-sizing:border-box;background:' + C.panel + ';border:1px solid #2b3446;border-radius:16px;box-shadow:0 18px 55px rgba(0,0,0,.45);color:' + C.texto + ';' + FUENTE + '">'
        + '<div style="flex:0 0 auto;padding:14px 16px 0">' + cabecera(E, d) + '</div>'
        + '<div data-scroll="1" style="flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:10px 16px 2px;display:flex;flex-direction:column;gap:10px">' + cuerpo.info + '</div>'
        + '<div style="flex:0 0 auto;padding:8px 16px 12px;display:flex;flex-direction:column;gap:8px">' + cuerpo.acciones
        + '<div style="display:flex;justify-content:flex-end"><button' + at(E, 'vista-anterior', { k: 'vista-anterior' }) + ' style="' + B_LINK + ';color:#56606e;font-size:11.5px;font-weight:700">Ver el cartel anterior</button></div></div>'
        + '</div>';
    }
    function asegurarCartel(){
      let el = D.getElementById('nodoCartel');
      if(el) return el;
      el = D.createElement('div');
      el.id = 'nodoCartel';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Aprobar');
      el.style.cssText = 'display:none;position:fixed;top:82px;left:50%;transform:translateX(-50%);z-index:99999;width:min(460px,calc(100vw - 26px))';
      // Esc cierra sólo con el foco adentro: el Esc de la capa de texto (nodoPedirTexto) es de ella.
      if(typeof el.addEventListener === 'function'){
        el.addEventListener('keydown', function(ev){
          if(ev.key === 'Escape'){ ev.stopPropagation(); cerrarPorOperador(); }
          // El Enter con el que se abrió, todavía apretado, no puede acreditar: el botón ya no espera a nada.
          if((ev.key === 'Enter' || ev.key === ' ') && ev.repeat) ev.preventDefault();
        });
        // Con el botón del mouse apretado no se redibuja: rehacer los botones en ese instante perdía el clic.
        el.addEventListener('pointerdown', function(){ apretando = true; });
        if(typeof D.addEventListener === 'function') ['pointerup', 'pointercancel'].forEach(function(n){ D.addEventListener(n, function(){
          if(!apretando) return;
          apretando = false;
          if(debePintar) (deps.setTimeout || setTimeout)(function(){ if(debePintar && !apretando) pintar(); }, 0);
        }, true); });
      }
      D.body.appendChild(el);
      return el;
    }
    let apretando = false, debePintar = false;
    function visible(){ const el = D.getElementById('nodoCartel'); return !!(el && el.style.display !== 'none'); }
    function pintar(){
      const E = actual;
      const el = asegurarCartel();
      if(!E){ el.style.display = 'none'; return; }
      if(apretando){ debePintar = true; return; }
      debePintar = false;
      const html = htmlCartel(E);
      if(el.style.display === 'block' && el._nodoHtml === html && !E.redibujar){ if(E.focoPendiente) foco(E); return; }
      E.redibujar = false;
      const act = D.activeElement;
      const k = (act && typeof el.contains === 'function' && el.contains(act) && act.getAttribute) ? act.getAttribute('data-k') : null;
      const sc = typeof el.querySelector === 'function' ? el.querySelector('[data-scroll]') : null;
      const top = sc ? sc.scrollTop : 0;
      el.innerHTML = html;
      el._nodoHtml = html;
      el.style.display = 'block';
      const sc2 = typeof el.querySelector === 'function' ? el.querySelector('[data-scroll]') : null;
      if(sc2) sc2.scrollTop = top;
      if(k){ const n = el.querySelector('[data-k="' + k + '"]'); if(n && !n.disabled){ try{ n.focus(); }catch(_e){} } }
      else if(E.focoPendiente) foco(E);
    }
    function pintarSi(E){
      if(actual === E && visible()) pintar();
      if(E.chatVisto) refrescarChat(E);
    }
    function refrescarChat(E){
      if(chatTimer) return;
      chatTimer = (deps.setTimeout || setTimeout)(function(){
        chatTimer = null;
        try{ if(chatAbiertoDe(E.usuario) && typeof W.actualizarPreviewSolicitudChat === 'function') W.actualizarPreviewSolicitudChat(E.usuario); }catch(_e){}
      }, 150);
    }
    function foco(E){
      const el = D.getElementById('nodoCartel');
      if(!el || typeof el.querySelector !== 'function') return;
      // Retiro: el foco va a Copiar CBU, nunca a una billetera (un Enter no puede pagar antes de transferir).
      const quiero = el.querySelector(E.tipo === 'RETIRO' ? '[data-k="copiar"]' : '[data-k="acreditar-primera"]');
      E.focoPendiente = !!(quiero && quiero.disabled);
      const n = (quiero && !quiero.disabled) ? quiero : el.querySelector('[data-k="cerrar"]');
      if(n && !n.disabled){ try{ n.focus(); }catch(_e){} }
    }
    function cerrarCartel(){
      const el = D.getElementById('nodoCartel');
      if(el){ el.style.display = 'none'; el.innerHTML = ''; el._nodoHtml = ''; }
      actual = null; apretando = false; debePintar = false;
    }
    // El operador cerró (✕ o Esc). Si el Parcial todavía está buscando al jugador, así se frena: no se paga.
    function cerrarPorOperador(){
      const E = actual;
      try{
        const st = W._retiroV2;
        if(E && E.trabajando && st && st.sinVentana && String(st.id) === String(E.id)) W._retiroV2 = null;
      }catch(_e){}
      cerrarCartel();
    }
    function cerrarExpediente(){
      try{ if(typeof deps.cerrarExpedienteSolicitud === 'function') deps.cerrarExpedienteSolicitud(); else if(typeof W.cerrarExpedienteSolicitud === 'function') W.cerrarExpedienteSolicitud(); }catch(_e){}
    }
    async function abrirNuevo(id, opts){
      opts = opts || {};
      const s = solicitud(id);
      if(!s){ toast('No encuentro esa solicitud en pantalla. Actualizá la lista.', 'red'); return; }
      // Se dibuja con lo que hay y las billeteras se refrescan atrás: antes el cartel no aparecía hasta que contestaba el
      // servidor (26/12). Al pagar se vuelve a mirar el saldo (pagarBoton).
      const bajar = typeof deps.cargarBilleteras === 'function' ? Promise.resolve().then(function(){ return deps.cargarBilleteras(false); }).catch(function(){}) : null;
      if(bajar && !billeteras().length) await bajar;
      try{ if(typeof anterior.cerrar === 'function') anterior.cerrar(); }catch(_e){}
      const E = estadoDe(s);
      E.trabajando = '';
      E.modo = 'botones';
      E.verRechazo = opts.modo === 'rechazar';
      E.verOtras = opts.modo === 'otras';
      E.verMas = false;
      E.noVeo = false;
      actual = E;
      cargar(E, opts);
      if(opts.modo === 'repartir') iniciarRepartir(E);
      apretando = false;
      pintar();
      foco(E);
      if(bajar) bajar.then(function(){ pintarSi(E); });
    }
    function iniciarRepartir(E){
      E.modo = 'repartir'; E.sel = {}; E.montos = {};
      const d = datos(E), f = planDe(E, d).botones.find(function(x){ return x.primera; });
      if(f){ E.sel[f.bid] = true; E.montos[f.bid] = f.paga; }
    }
    // Lo que pasa cuando el Parcial vuelve atrás sin mover plata (Agentes dijo que no): vuelve este cartel,
    // con las fichas leídas de nuevo.
    function volverDeParcial(E){
      try{ const st = W._retiroV2; if(st && st.sinVentana) W._retiroV2 = null; }catch(_e){}
      E.trabajando = '';
      abrirNuevo(E.id).then(function(){ cargarFichas(E, true); });
    }

    // ── lo que hacen los botones ─────────────────────────────────────────────────────────────
    async function pagar(E, pagos, ruta){
      if(E.trabajando) return;
      const d = datos(E);
      const freno = frenoRetiro(E, d);
      if(freno){ toast(freno, 'yellow'); return; }
      const total = pagos.reduce(function(a, p){ return a + p.monto; }, 0);
      if(!(total > 0)){ toast('El total a pagar es 0.', 'yellow'); return; }
      E.trabajando = ruta === 'simple' || pagos.length === 1 ? pagos[0].bid : 'repartir';
      pintarSi(E);
      // La cuenta cobró con otro usuario y se pagó igual: queda anotado con la nota (sin nota: alerta máxima).
      let notaCobro = '';
      const rojos = E.cobro.rojos;
      if(rojos.length){
        let r = null;
        try{ r = await W.nodoCobroAnotar(E.usuario, rojos, 'PAGADO', E.nota || '', { solicitudId: E.id, monto: total }); }catch(_e){ r = null; }
        if(!r) toast('No se pudo anotar en el servidor: queda escrito en la nota del retiro.', 'yellow');
        else if(r.alerta) toast('Se paga igual sin motivo: queda como alerta máxima para la encargada.', 'yellow');
        const otros = rojos.map(function(c){ return c.otro; }).filter(Boolean).slice(0, 3).join(', ');
        notaCobro = (String(E.nota || '').trim() ? 'Pagado igual: ' + String(E.nota).trim().slice(0, 160) : '⚠ Pagado igual SIN MOTIVO')
          + (otros ? ' (cuenta/titular de ' + otros + ')' : '');
      }
      if(ruta === 'simple'){
        const p = pagos[0];
        const ctx = { id: Number(E.id) || E.id, solicitud: E.s, usuario: E.usuario, tipo: 'RETIRO', montoAprobado: p.monto, bilId: p.bid,
          titular: d.titular, destino: d.destino, cbu: d.cbuCtx, obs: '',
          bonoAplicar: false, bonoPct: 0, bonoMax: 0, promoBilleteraId: '',
          // Lo que ya se revisó en este cartel no se vuelve a preguntar al pagar.
          cobroRevisado: E.cobro.estado === 'listo' && !E.cobro.faltan, notaCobro: notaCobro, r24Revisado: !!E.r24.decidido };
        cerrarExpediente();
        try{ await deps.ejecutarSolicitudPortalSimple(ctx); }
        catch(e){ try{ console.warn('[cartel] pagar', e); }catch(_e){} toast('No se pudo mandar el pago. Probá de nuevo.', 'red'); }
        finally{ E.trabajando = ''; if(actual === E) cerrarCartel(); }
        return;
      }
      if(typeof W.nodoRetiroPagarCon !== 'function'){
        E.trabajando = ''; pintarSi(E);
        toast('Este NODO no tiene el pago por partes. Usá el cartel anterior.', 'red');
        return;
      }
      const f = E.fichas;
      const saldo = (f.ts && Date.now() - f.ts < FICHAS_VIVA_MS && typeof f.saldo === 'number') ? f.saldo : null;
      try{
        await W.nodoRetiroPagarCon(E.id, pagos, { notaInterna: notaCobro, saldo: saldo, alVolver: function(){ volverDeParcial(E); } });
      }catch(e){
        try{ console.warn('[cartel] pagar por partes', e); }catch(_e){}
        toast('No se pudo pagar. Probá de nuevo.', 'red');
      }finally{
        E.trabajando = '';
        if(actual === E && visible()) pintar();
      }
    }
    function pagarBoton(E, bid, mostrado){
      const d = datos(E), plan = planDe(E, d);
      const f = plan.botones.concat(plan.mas).find(function(x){ return x.bid === String(bid); });
      if(!f){ toast('Esa billetera ya no tiene saldo para este pago.', 'yellow'); pintarSi(E); return; }
      if(Math.abs(f.paga - Number(mostrado || 0)) > 0.5){
        toast('Cambió el saldo de la billetera: fijate el monto de nuevo.', 'yellow'); pintarSi(E); return;
      }
      return pagar(E, [{ bid: f.bid, monto: f.paga }], f.ruta);
    }
    function pagarVarias(E){
      const pagos = Object.keys(E.sel).filter(function(bid){ return E.sel[bid] && Number(E.montos[bid]) > 0; })
        .map(function(bid){ return { bid: bid, monto: Math.round(Number(E.montos[bid])) }; });
      if(!pagos.length){ toast('Tocá al menos una billetera.', 'yellow'); return; }
      for(const p of pagos){
        const b = billetera(p.bid);
        if(!b || p.monto > saldoDe(b) + 0.5){ toast(nombreDe(b) + ' no tiene ' + plata(p.monto) + '.', 'yellow'); return; }
      }
      const d = datos(E), total = pagos.reduce(function(a, p){ return a + p.monto; }, 0);
      // Una sola billetera que paga todo, sin parcial en curso: es el pago de siempre.
      const ruta = (pagos.length === 1 && !d.enParcial && Math.abs(total - d.falta) <= 0.5) ? 'simple' : 'partes';
      return pagar(E, pagos, ruta);
    }
    function tildar(E, bid){
      bid = String(bid);
      if(E.sel[bid]){ delete E.sel[bid]; delete E.montos[bid]; pintarSi(E); return; }
      const b = billetera(bid); if(!b) return;
      const d = datos(E);
      const resto = Math.max(0, d.falta - totalRepartir(E));
      E.sel[bid] = true;
      E.montos[bid] = Math.min(Math.floor(saldoDe(b)), resto);
      pintarSi(E);
    }
    async function montoParte(E, bid){
      const b = billetera(bid); if(!b || typeof W.nodoPedirTexto !== 'function') return;
      const t = await W.nodoPedirTexto({ titulo: 'Cuánto salió de ' + nombreDe(b), texto: 'Saldo ' + plata(saldoDe(b)) + '.',
        valor: String(Math.round(Number(E.montos[bid]) || 0)), confirmar: 'Listo', requerido: true, faltaTexto: 'Escribí el monto.' });
      if(t === null) return;
      const n = Math.round(parseMonto(t));
      if(!(n >= 0)){ toast('Ese monto no se entiende.', 'yellow'); return; }
      if(n > saldoDe(b) + 0.5){ toast(nombreDe(b) + ' tiene ' + plata(saldoDe(b)) + '.', 'yellow'); return; }
      if(n > 0){ E.sel[bid] = true; E.montos[bid] = n; } else { delete E.sel[bid]; delete E.montos[bid]; }
      pintarSi(E);
    }
    async function acreditar(E, bid){
      if(E.trabajando) return;
      const d = datos(E), monto = montoCarga(E);
      if(!(monto > 0)){ toast('Falta el monto: tocá ✎ para ponerlo.', 'yellow'); return; }
      const promo = (E.promo.estado === 'si' && E.bonoOn) ? E.promo : null;
      const ctx = { id: Number(E.id) || E.id, solicitud: E.s, usuario: E.usuario, tipo: 'CARGA', montoAprobado: monto, bilId: String(bid),
        titular: d.titular, destino: d.destino, cbu: d.cbuCtx,
        obs: Math.abs(monto - d.monto) > 0.5 ? ('Monto corregido: pidió ' + plata(d.monto) + ' · entró ' + plata(monto)) : '',
        bonoAplicar: !!promo, bonoPct: promo ? promo.pct : 0, bonoMax: promo ? promo.max : 0, promoBilleteraId: promo ? promo.billeteraId : '',
        promoPendiente: E.promo.estado === 'leyendo' ? E.promoP : null };
      E.trabajando = String(bid);
      pintarSi(E);
      cerrarExpediente();
      try{ await deps.ejecutarSolicitudPortalSimple(ctx); }
      catch(e){ try{ console.warn('[cartel] acreditar', e); }catch(_e){} toast('No se pudo mandar la carga. Probá de nuevo.', 'red'); }
      finally{ E.trabajando = ''; if(actual === E) cerrarCartel(); }
    }
    async function rechazar(E, motivo){
      if(E.trabajando) return;
      if(typeof W.v154pRechazarConMotivo !== 'function'){
        cerrarCartel();
        if(typeof W.v154pRechazarSolicitud === 'function') W.v154pRechazarSolicitud(E.id);
        return;
      }
      E.trabajando = 'rechazar';
      pintarSi(E);
      let r = null;
      try{ r = await W.v154pRechazarConMotivo(E.id, motivo); }catch(_e){ r = null; }
      E.trabajando = '';
      if(r && r.ok){ if(actual === E) cerrarCartel(); }
      else pintarSi(E);
    }
    async function rechazarCuenta(E){
      if(E.trabajando) return;
      if(typeof W.nodoCobroRechazarRetiro !== 'function'){ toast('Este NODO no puede rechazar por la cuenta. Usá el cartel anterior.', 'red'); return; }
      E.trabajando = 'rechazar';
      pintarSi(E);
      let r = null;
      try{ r = await W.nodoCobroRechazarRetiro({ id: E.id, usuario: E.usuario, monto: datos(E).falta }, E.cobro.rojos, E.nota || ''); }catch(_e){ r = null; }
      E.trabajando = '';
      if(r && r.ok){
        toast(r.anotado === false ? 'Retiro rechazado. La nota no se pudo guardar en la cuenta.' : 'Retiro rechazado. No se descontaron fichas.', 'yellow');
        if(actual === E) cerrarCartel();
        try{ if(typeof deps.cargarSolicitudesPortal === 'function') await deps.cargarSolicitudesPortal(true); }catch(_e){}
      }else{ toast('No se pudo rechazar. Probá de nuevo.', 'red'); pintarSi(E); }
    }
    async function responder(E, idxs, r){
      if(E.trabajando || !idxs.length || typeof W.nodoCobroAnotar !== 'function') return;
      const casos = casosDe(E);
      E.trabajando = 'cobro';
      pintarSi(E);
      let ok = null;
      try{ ok = await W.nodoCobroAnotar(E.usuario, idxs.map(function(i){ return casos[i]; }), r === 'MISMA' ? 'MISMA_PERSONA' : 'OTRA_PERSONA', null, { solicitudId: E.id, monto: datos(E).falta }); }
      catch(_e){ ok = null; }
      E.trabajando = '';
      if(!ok){ toast('No se pudo anotar. Probá de nuevo.', 'red'); pintarSi(E); return; }
      idxs.forEach(function(i){ E.cobro.resp[i] = r; });
      calcularCobro(E);
      if(E.cobro.rojos.length) cargarLinea(E);
      pintarSi(E);
    }
    async function decidir24(E){
      const c = E.r24.check;
      if(!c || typeof deps.confirmarRetiroDuplicado !== 'function') return;
      let ok = false;
      try{ ok = await deps.confirmarRetiroDuplicado(c); }catch(_e){ ok = false; }
      if(ok) E.r24.decidido = true;
      pintarSi(E);
    }
    async function escribirNota(E){
      if(typeof W.nodoPedirTexto !== 'function') return;
      const t = await W.nodoPedirTexto({ titulo: 'Nota de esta cuenta', texto: 'Se guarda con el botón que toques: al pagar igual o al rechazar. Queda para el que la vea después.',
        valor: E.nota || '', confirmar: 'Listo' });
      if(t === null) return;
      E.nota = String(t).trim().slice(0, 300);
      pintarSi(E);
    }
    async function otroMonto(E){
      if(typeof W.nodoPedirTexto !== 'function') return;
      const t = await W.nodoPedirTexto({ titulo: 'Cuánto entró', texto: 'El monto que vas a acreditar. El jugador pidió ' + plata(datos(E).monto) + '.',
        valor: String(Math.round(montoCarga(E) || 0)), confirmar: 'Usar este monto', requerido: true, faltaTexto: 'Escribí el monto.' });
      if(t === null) return;
      const n = Math.round(parseMonto(t));
      if(!(n > 0)){ toast('Ese monto no se entiende. Probá de nuevo.', 'yellow'); return; }
      E.monto = n;
      pintarSi(E);
    }
    async function pedirComprobante(E){
      if(E.pedidoComprobante || typeof W.avisarJugadorEnChat !== 'function') return;
      E.pedidoComprobante = Date.now();
      pintarSi(E);
      let r = null;
      try{ r = await W.avisarJugadorEnChat(E.usuario, 'Para acreditar tu carga de ' + plata(montoCarga(E)) + ' necesitamos el comprobante de la transferencia. Mandalo por acá 📎', { crearSiNoHay: true }); }
      catch(_e){ r = null; }
      if(r && r.ok) toast('Le pediste el comprobante por el chat.', 'green');
      else{ E.pedidoComprobante = 0; toast('No se pudo mandar el mensaje. Probá de nuevo.', 'red'); }
      pintarSi(E);
    }
    function abrirCelular(E){
      if(!hayCelulares()) return;
      const d = datos(E);
      let nombre = '';
      if(E.tipo === 'RETIRO'){ const p = planDe(E, d); const f = p.botones.find(function(x){ return x.primera; }) || p.botones[0]; nombre = f ? f.nombre : ''; }
      else { const p = planCargaDe(E); nombre = p.botones[0] ? p.botones[0].nombre : ''; }
      try{ W.nodoCelularAbrirEn({ tipo: 'billetera', nombre: nombre }, { copiar: E.tipo === 'RETIRO' ? d.cuenta : '', para: E.tipo === 'RETIRO' ? 'retiro' : 'carga' }); }
      catch(e){ try{ console.warn('[cartel] celular', e); }catch(_e){} toast('No se pudo abrir el celular.', 'red'); }
    }

    const globals = {};
    globals.nodoCartelTocar = function(btn){
      if(!btn || typeof btn.getAttribute !== 'function') return;
      const a = btn.getAttribute('data-a');
      const E = estados.get(String(btn.getAttribute('data-id') || (actual && actual.id) || ''));
      if(!a || !E) return;
      const b = btn.getAttribute('data-b') || '';
      const m = Number(btn.getAttribute('data-m'));
      // El segundo clic de un doble clic en "Aprobar" cae sobre el cartel recién abierto: no puede mover plata.
      const ev = W.event;
      if(ev && ev.type === 'click' && ev.detail > 1 && /^(acreditar|pagar|rechazar)/.test(a)) return;
      switch(a){
        case 'cerrar': return cerrarPorOperador();
        case 'abrir': return abrirNuevo(E.id, { modo: btn.getAttribute('data-b') || '' });
        case 'vista-anterior': return globals.nodoCartelVista('anterior');
        case 'copiar':
          try{
            if(typeof W.portalCopiarCbu === 'function') W.portalCopiarCbu(btn);
            else if(typeof W.nodoCopiar === 'function') W.nodoCopiar(btn.getAttribute('data-valor') || '', { etiqueta: 'la cuenta' });
          }catch(_e){}
          E.copiado = Date.now();
          E.redibujar = true;      // el botón quedó diciendo "Copiado"
          (deps.setTimeout || setTimeout)(function(){ E.redibujar = true; pintarSi(E); }, 1300);
          return;
        case 'celular': return abrirCelular(E);
        case 'fichas': return cargarFichas(E, true);
        case 'pagar': return pagarBoton(E, b, m);
        case 'pagar-varias': return pagarVarias(E);
        case 'repartir': iniciarRepartir(E); return pintarSi(E);
        case 'volver': E.modo = 'botones'; return pintarSi(E);
        case 'tildar': return tildar(E, b);
        case 'monto-parte': return montoParte(E, b);
        case 'mas': E.verMas = !E.verMas; return pintarSi(E);
        case 'otras': E.verOtras = !E.verOtras; return pintarSi(E);
        case 'notas': E.verNotas = !E.verNotas; return pintarSi(E);
        case 'ver-rechazo': E.verRechazo = !E.verRechazo; return pintarSi(E);
        case 'nx-igual': return validarCuenta(E, true);
        case 'nx-distinto': return validarCuenta(E, false);
        case 'nx-despues': E.nxDespues = true; return pintarSi(E);
        case 'figura': return agregarFigura(E);
        case 'no-la-veo': E.noVeo = !E.noVeo; return pintarSi(E);
        case 'no-esta': return noEsta(E);
        // "No llegó" también le pregunta primero; recién la segunda vez rechaza.
        case 'rechazar': { if(E.tipo === 'CARGA' && m === 0 && puedeEsperar(E)) return noEsta(E); const mo = motivoDe(E, m); if(mo) return rechazar(E, mo); return; }
        case 'rechazar-24': return rechazar(E, mensaje24(E));
        case 'rechazo-otro':
          cerrarCartel();
          if(typeof W.v154pRechazarSolicitud === 'function') W.v154pRechazarSolicitud(E.id);
          return;
        case 'rechazar-cuenta': return rechazarCuenta(E);
        case 'decidir-24': return decidir24(E);
        case 'misma': case 'otra': return responder(E, b.split(',').map(Number).filter(function(x){ return x >= 0; }), a === 'misma' ? 'MISMA' : 'OTRA');
        case 'reabrir': E.cobro.reabiertos[Number(b)] = true; calcularCobro(E); if(E.cobro.rojos.length) cargarLinea(E); return pintarSi(E);
        case 'nota': return escribirNota(E);
        case 'ajustar': cerrarCartel(); if(typeof W._retiroAjustarASaldo === 'function') W._retiroAjustarASaldo(E.id); return;
        case 'por-partes': cerrarCartel(); if(typeof W.abrirModalRetiroV2 === 'function') W.abrirModalRetiroV2(E.id, { modoParcial: true }); return;
        case 'acreditar': return acreditar(E, b);
        case 'acreditar-con': if(m > 0){ E.monto = m; } return acreditar(E, b);
        case 'bono': if(E.promo.estado === 'si'){ E.bonoOn = !E.bonoOn; } return pintarSi(E);
        case 'monto': return otroMonto(E);
        case 'elegir-monto': if(m > 0){ E.monto = m; } return pintarSi(E);
        case 'pedir-comprobante': return pedirComprobante(E);
        case 'ya-cargada': cerrarCartel(); if(typeof W.v154pYaCargada === 'function') W.v154pYaCargada(E.id); return;
        case 'foto':
          if(E.foto && typeof W.nodoVerImagenCompleta === 'function') W.nodoVerImagenCompleta(E.foto.url, 'Comprobante de ' + E.usuario);
          return;
        default: return;
      }
    };
    // Cambia de cartel y abre el mismo pedido en el otro.
    globals.nodoCartelVista = function(v){
      const nuevo = v !== 'anterior';
      let id = actual ? actual.id : '';
      try{
        const viejo = D.getElementById('portalJobModal');
        if(!id && viejo && viejo.style.display !== 'none') id = viejo.dataset ? viejo.dataset.solicitudId : '';
      }catch(_e){}
      guardarVista(nuevo ? 'nuevo' : 'anterior');
      cerrarCartel();
      try{ if(typeof anterior.cerrar === 'function') anterior.cerrar(); }catch(_e){}
      toast(nuevo ? 'Cartel nuevo de Aprobar. Para volver: "Ver el cartel anterior", abajo.' : 'Cartel anterior. Para volver al nuevo: "Probar el nuevo", arriba.', 'blue');
      if(id) return nuevo ? abrirNuevo(id) : anterior.abrir(id);
    };
    globals.abrirModalPortalSolicitud = function(id, opts){
      if(vista() === 'anterior' && typeof anterior.abrir === 'function') return anterior.abrir(id);
      return abrirNuevo(id, opts);
    };
    // "Aprobar" de las listas. El cartel nuevo ya sabe de parciales: no hace falta mandarlo al Parcial.
    globals.v154pCrearJobSolicitud = function(id){
      if(vista() === 'anterior' && typeof anterior.crear === 'function') return anterior.crear(id);
      return abrirNuevo(id);
    };
    globals.cerrarPortalJobModal = function(){
      try{ if(typeof anterior.cerrar === 'function') anterior.cerrar(); }catch(_e){}
      cerrarCartel();
    };
    // Una lectura de fichas que llegó por otro lado (la de cuando entró el retiro, un reintento) se dibuja acá.
    globals.fichasRepintarAbiertos = function(usuario){
      try{ if(typeof anterior.repintar === 'function') anterior.repintar(usuario); }catch(_e){}
      const u = String(usuario || '').toLowerCase();
      estados.forEach(function(E){
        if(E.tipo !== 'RETIRO' || E.usuario.toLowerCase() !== u) return;
        const c = fichasCache(E.usuario);
        if(!c) return;
        E.fichas = { estado: alcanzan(c.saldo, datos(E).falta) ? 'ok' : 'falta', saldo: c.saldo, ts: c.ts };
        anotarLectura(E, c);
        pintarSi(E);
      });
    };

    // ── La tarjeta del chat (M1–M8, T3, T6): las opciones a la vista, sin abrir nada ────────────────
    function htmlChat(E, o){
      const d = datos(E), esR = E.tipo === 'RETIRO';
      const borde = esR ? (d.enParcial ? 'rgba(251,191,36,.5)' : 'rgba(251,146,60,.45)')
        : (alertaCarga(E) || (!E.foto && !hayNexo()) ? 'rgba(251,191,36,.5)' : (E.promo.estado === 'si' && E.bonoOn ? 'rgba(196,181,253,.5)' : 'rgba(34,197,94,.45)'));
      const cab = '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><span style="display:flex;gap:6px;align-items:baseline;min-width:0">' + pill(E.tipo)
        + '<b style="font-size:15px;color:#fff;white-space:nowrap">' + esc(plata(esR ? d.monto : montoCarga(E))) + '</b></span>'
        + '<span style="color:' + C.tenue + ';font-size:12px;white-space:nowrap">#' + esc(E.id) + (d.cuando ? ' · ' + esc(d.cuando) : '') + '</span></div>';
      const abrir = function(txt, modo){ return '<button' + at(E, 'abrir', { b: modo || '', k: 'chat-abrir-' + (modo || '') }) + ' style="' + B_LINK + ';color:' + C.azul + ';font-size:12px">' + txt + '</button>'; };
      const detalle = (o && o.toggle) ? '<button type="button" onclick="' + o.toggle + '" style="' + B_LINK + ';color:' + C.tenue + ';font-size:12px">▼ Detalle</button>' : '';
      let cuerpo = '';
      if(esR){
        const ult = String(d.cuenta || '').replace(/\s+/g, '');
        cuerpo += '<div style="font-size:13px;color:' + C.suave + ';' + ELIPSIS + '"><b style="color:#fff">' + esc(d.titular || 'Sin titular') + '</b> · <span style="font-family:Consolas,ui-monospace,monospace;color:#fff">' + esc(ult.length > 8 ? '…' + ult.slice(-8) : ult) + '</span></div>';
        if(d.enParcial && d.pp){
          const pct = d.pp.total > 0 ? Math.round(d.pp.pagado / d.pp.total * 100) : 0;
          cuerpo += '<div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:800"><span style="color:' + C.ambar + '">◐ Pagado ' + esc(plata(d.pp.pagado)) + '</span><span style="color:' + C.tenue + '">falta ' + esc(plata(d.falta)) + '</span></div>'
            + '<div style="height:5px;border-radius:3px;background:#2a2f3a"><div style="width:' + pct + '%;height:5px;border-radius:3px;background:' + C.ambar + '"></div></div>';
        }
        const f = E.fichas, k = E.cobro, r = E.r24;
        const ok = function(e, t){ return '<span style="display:inline-flex;gap:4px;align-items:baseline;font-size:12.5px;font-weight:800;color:' + (e === 'ok' ? C.texto : (e === 'mal' ? C.rojo : (e === 'ojo' ? C.ambar : C.azul))) + '"><b style="color:' + (e === 'ok' ? C.verde : 'inherit') + '">' + ({ ok: '✓', mal: '✕', ojo: '!', espera: '…' }[e]) + '</b>' + esc(t) + '</span>'; };
        const eF = f.estado === 'ok' ? 'ok' : (f.estado === 'falta' ? 'mal' : ((f.estado === 'error' || f.estado === 'sin') ? 'ojo' : 'espera'));
        const eC = k.estado === 'leyendo' ? 'espera' : (k.rojos.length ? 'mal' : (k.faltan || k.estado === 'sin' ? 'ojo' : 'ok'));
        const eR = r.estado === 'leyendo' ? 'espera' : (r.estado === 'bloqueado' && !r.decidido ? 'mal' : (r.estado === 'sin' ? 'ojo' : 'ok'));
        cuerpo += '<div style="display:flex;gap:12px;flex-wrap:wrap">' + ok(eF, f.estado === 'ok' || f.estado === 'falta' ? 'Fichas ' + entero(f.saldo) : (f.estado === 'sin' ? 'Fichas sin leer' : 'Fichas'))
          + (k.estado === 'apagado' ? '' : ok(eC, k.rojos.length ? 'Cuenta de otro usuario' : 'Cuenta sólo suya')) + (r.estado === 'apagado' ? '' : ok(eR, '24 h')) + '</div>';
        const limpio = eF === 'ok' && (eC === 'ok' || k.estado === 'apagado') && (eR === 'ok' || r.estado === 'apagado') && !(d.pp && d.pp.discrepa);
        cuerpo += d.cuenta ? '<button' + at(E, 'copiar', { k: 'chat-copiar', v: d.cuenta }) + ' style="' + B_AZUL + ';min-height:34px"><span class="pcopy-ico">' + (E.copiado ? '✅' : '📋') + '</span> ' + (E.copiado ? 'Copiada' : 'Copiar CBU') + '</button>' : '';
        if(limpio){
          const plan = planDe(E, d);
          cuerpo += lbl('Ya transferí con') + plan.botones.slice(0, 2).map(function(fl){
            return botonBilletera(E, 'pagar', fl, tituloRetiro(E, fl, d), subRetiro(fl, plan, d), fl.tono, { dis: !!E.trabajando && E.trabajando !== fl.bid, k: 'chat-pagar-' + fl.bid, chico: fl.tono !== 'verde' });
          }).join('');
        }else{
          const porque = eF === 'mal' ? 'las fichas no alcanzan' : (eC === 'mal' ? 'la cuenta cobró con otro usuario' : (eR === 'mal' ? 'ya cobró en las últimas 24 h'
            : (k.faltan ? 'hay que responder sobre la cuenta' : ((eF === 'espera' || eC === 'espera' || eR === 'espera') ? 'revisando…' : (f.estado === 'sin' ? 'ahí se leen las fichas' : 'revisalo en el cartel')))));
          cuerpo += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span style="color:' + C.tenue + ';font-size:12px">Para pagar, abrilo: ' + esc(porque) + '</span>' + abrir('Abrir ↗') + '</div>';
        }
        cuerpo += '<div style="display:flex;gap:14px;align-items:center;font-size:12px">' + abrir('+ Repartir entre varias', 'repartir')
          + '<button' + at(E, 'abrir', { b: 'rechazar', k: 'chat-rechazar' }) + ' style="' + B_LINK + ';color:' + C.tenue + ';font-size:12px">Rechazar ▾</button>'
          + '<span style="margin-left:auto;display:flex;gap:12px">' + detalle + (limpio ? abrir('Abrir ↗') : '') + '</span></div>';
      }else{
        const monto = montoCarga(E), plan = planCargaDe(E), b0 = plan.botones[0];
        const o2 = ocrUtil(E), alerta = alertaCarga(E);
        cuerpo += '<div style="font-size:13px;color:' + C.suave + ';' + ELIPSIS + '">Transfirió <b style="color:#fff">' + esc(d.titular || 'sin titular') + '</b>' + (d.destino ? ' · vio <b style="color:#fff">' + esc(d.destino) + '</b>' : '') + '</div>';
        let vieja = null;
        try{ vieja = typeof W._billeteraVieja === 'function' ? W._billeteraVieja(E.s) : null; }catch(_e){ vieja = null; }
        if(alerta === 'dup') cuerpo += control('ojo', repetidaTxt(E, monto), E.dup.operador ? '(' + E.dup.operador + ')' : '');
        else if(alerta === 'ocr') cuerpo += control('ojo', 'La foto dice ' + plata(o2.monto));
        else if(vieja) cuerpo += control('ojo', 'Vio la anterior: ' + vieja.vieja, 'la activa es ' + vieja.actual);
        else if(!E.foto && !hayNexo()) cuerpo += control('ojo', 'Todavía no mandó el comprobante');
        else if(E.promo.estado === 'si') cuerpo += '<div style="font-size:13px;color:' + (E.bonoOn ? C.violeta : C.tenue) + ';font-weight:800">' + (E.bonoOn ? '🎁 Bono de primer ingreso + ' + esc(plata(bonoDe(E, monto))) + ' ☑' : '🎁 Sin bono' + (E.promo.compartida ? ': esta cuenta ya lo cobró en ' + esc(E.promo.otrosUsuarios || 'otro usuario') : '')) + '</div>';
        else if(E.foto) cuerpo += control('ok', 'Comprobante enganchado' + (o2 && !ocrDistinto(E) ? ' · monto igual' : ''));
        if(alerta !== 'dup') cuerpo += lineaParecida(E, monto);
        const freno = !(monto > 0);
        if(b0){
          if(alerta === 'ocr'){
            cuerpo += '<div style="display:flex;gap:6px"><div style="flex:1;min-width:0">' + botonBilletera(E, 'acreditar', { bid: b0.bid }, b0.nombre + ' · ' + plata(monto), '', 'ambar', { dis: freno || !!E.trabajando, k: 'chat-acreditar', chico: true }) + '</div>'
              + '<button' + at(E, 'acreditar-con', { b: b0.bid, m: Math.round(Number(o2.monto)), k: 'chat-monto-foto', dis: !!E.trabajando }) + ' style="flex:1;min-width:0;white-space:nowrap;min-height:38px;border-radius:9px;border:1px solid #3b4654;background:transparent;color:#fff;font-size:12.5px;font-weight:800;cursor:pointer">' + esc(b0.nombre + ' · ' + plata(o2.monto)) + '</button></div>';
          }else if(!E.foto && E.chatAbierto && alerta !== 'dup' && !hayNexo()){
            cuerpo += '<div style="display:flex;gap:6px"><button' + at(E, 'pedir-comprobante', { k: 'chat-pedir', dis: !!E.pedidoComprobante }) + ' style="flex:0 0 auto;padding:0 12px;white-space:nowrap;min-height:38px;border:0;border-radius:9px;background:#1e3a8a;color:#fff;font-size:12.5px;font-weight:800;cursor:pointer">' + (E.pedidoComprobante ? '💬 Pedido ' + esc(hora(E.pedidoComprobante)) : '💬 Pedírselo') + '</button>'
              + '<div style="flex:1;min-width:0">' + botonBilletera(E, 'acreditar', { bid: b0.bid }, b0.nombre + ' · acreditar igual', '', 'neutro', { dis: freno || !!E.trabajando, k: 'chat-acreditar', chico: true }) + '</div></div>';
          }else{
            cuerpo += botonBilletera(E, 'acreditar', { bid: b0.bid }, tituloCarga(E, b0, monto), '', alerta === 'dup' ? 'ambar' : 'verde', { dis: freno || !!E.trabajando, k: 'chat-acreditar', chico: true, enter: false });
          }
        }
        cuerpo += '<div style="display:flex;gap:14px;align-items:center;font-size:12px;flex-wrap:wrap">' + abrir('Otra billetera', 'otras')
          + '<button' + at(E, 'ya-cargada', { k: 'chat-ya' }) + ' style="' + B_LINK + ';color:' + C.tenue + ';font-size:12px">Ya se la cargué</button>'
          + (alerta === 'dup' ? '<button' + at(E, 'rechazar', { m: 2, k: 'chat-repetido', dis: !!E.trabajando }) + ' style="' + B_LINK + ';color:#fca5a5;font-size:12px">Rechazar: repetido</button>' : '')
          + '<button' + at(E, 'abrir', { b: 'rechazar', k: 'chat-rechazar' }) + ' style="' + B_LINK + ';color:' + C.tenue + ';font-size:12px">Rechazar ▾</button>'
          + '<span style="margin-left:auto;display:flex;gap:12px">' + detalle + abrir('Abrir ↗') + '</span></div>';
      }
      return '<div class="nodo-sol-pill nodo-cartel-chat" style="background:' + C.panel + ';border:1px solid ' + borde + ';border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:7px;color:' + C.texto + ';' + FUENTE + '">' + cab + cuerpo + '</div>';
    }
    // La usa chat-solicitud-preview.js en lugar de su tarjeta plegada. '' = queda la de siempre.
    globals.nodoCartelChatHtml = function(sol, usuario, o){
      if(vista() === 'anterior' || !sol) return '';
      const id = String(sol.ID || sol.SOLICITUD_ID || sol.ID_SOLICITUD || '');
      if(!id || !solicitud(id)) return '';
      const E = estadoDe(solicitud(id));
      E.chatVisto = true;
      if(o && (o.foto || o.ocr)){
        const antes = E.ctxChat ? (E.ctxChat.foto || '') + '|' + (E.ctxChat.ocr ? 1 : 0) : '';
        const ahora = (o.foto || '') + '|' + (o.ocr ? 1 : 0);
        if(antes !== ahora && E.tipo === 'CARGA'){ cargarFoto(E, o); }
      }
      if(!E.cargadoEn || Date.now() - E.cargadoEn > CHAT_RECARGA_MS) cargar(E, Object.assign({}, o, { desdeChat: true }));
      try{ return htmlChat(E, o); }catch(e){ try{ console.warn('[cartel] tarjeta del chat', e); }catch(_e){} return ''; }
    };

    globals.nodoCartelPreparar = preparar;

    return { globals: globals, cartelPlanRetiro: planRetiro, cartelPlanCarga: planCarga };
  }

  return Object.freeze({ create: create, dependencies: dependencies, planRetiro: planRetiro, planCarga: planCarga,
                         cargaPrevia: cargaPrevia, barras: barras, cuentaLegible: cuentaLegible, MOTIVOS: MOTIVOS });
});
