/* Portal: data. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["V154P","localStorage","window"]);
  function create(deps){
const api = {};
  function esc(v){
    return String(v ?? "").replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  }

  function money(v){
    try{return Number(v||0).toLocaleString("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:0});}
    catch(e){return "$"+String(v||0);}
  }

  function fecha(v){
    if(!v) return "";
    try{
      return new Date(v).toLocaleString("es-AR",{
        timeZone:"America/Argentina/Buenos_Aires",
        day:"2-digit",
        month:"2-digit",
        hour:"2-digit",
        minute:"2-digit"
      }).replace(","," ·");
    }catch(e){return String(v||"");}
  }

  function normArr(data){
    if(Array.isArray(data)) return data;
    if(Array.isArray(data?.data)) return data.data;
    if(Array.isArray(data?.data?.data)) return data.data.data;
    if(Array.isArray(data?.mensaje)) return data.mensaje;
    if(Array.isArray(data?.mensajes)) return data.mensajes;
    if(Array.isArray(data?.chats)) return data.chats;
    if(Array.isArray(data?.solicitudes)) return data.solicitudes;
    if(Array.isArray(data?.items)) return data.items;
    if(Array.isArray(data?.rows)) return data.rows;
    if(data && typeof data === "object" && Object.keys(data).every(k => /^\d+$/.test(k))) return Object.values(data);
    return [];
  }

  async function getCanal(){
    // MULTI-OFICINA: la oficina la MANDA pcOperativa (resuelto del login de Chunior).
    // El ctx viene del .env y trae default "P1" fijo, así que NO debe pisar a la oficina dinámica.
    try{
      let pc = String(deps.window.pcOperativa || deps.window.landingPcCodigo || "").toUpperCase();
      if(!pc){
        const ctx = await deps.window.panelAPI?.getContext?.();
        pc = String(ctx?.landing_pc || ctx?.LANDING_PC_CODIGO || deps.localStorage.getItem("panel_v154_landing_pc") || "").toUpperCase();
      }
      if(pc){ deps.V154P.pcActual = pc; return pc; }
    }catch(e){}
    const pc = String(deps.window.pcOperativa || deps.window.landingPcCodigo || deps.localStorage.getItem("panel_v154_landing_pc") || "P1").toUpperCase();
    deps.V154P.pcActual = pc;
    return pc;
  }

  async function rpc(fn, params){
    const health = deps.window.NodoSalud?.begin('PORTAL');
    try{
      if(deps.window.panelAPI?.rpc){
        const res = await deps.window.panelAPI.rpc(fn, params || {});
        health?.reply(res?.error);
        if(!res?.error) health?.record('DATA', 'OK', 'PORTAL_RPC_OK');
        return res;
      }
    }catch(e){
      health?.reply(e);
      return {data:null,error:{message:e.message || String(e),code:e.code}};
    }
    health?.reply({message:"panelAPI.rpc no disponible"});
    return {data:null,error:{message:"panelAPI.rpc no disponible"}};
  }

  function estadoCerrado(e){
    e = String(e || "").toUpperCase();
    return ["ACREDITADA","PAGADA","APROBADA","RECHAZADA","CANCELADA","CERRADA","FINALIZADA"].includes(e);
  }

  function mapSolicitudPortal(s){
    const meta = s.metadata || {};
    const id = s.id || s.ID || s.solicitud_id || "";
    const compUrl = meta.comprobante_url || meta.imagen_url || s.comprobante_url || s.imagen_url || s.COMPROBANTE_URL || s.IMAGEN_URL || "";
    return {
      ID: id,
      SOLICITUD_ID: id,
      COMPROBANTE_URL: compUrl,
      IMAGEN_URL: compUrl,
      FECHA_CREACION: s.created_at || s.FECHA_CREACION || s.fecha,
      FECHA: s.created_at || s.FECHA || s.fecha,
      TIPO_SOLICITUD: String(s.tipo || s.TIPO || "").toUpperCase(),
      TIPO: String(s.tipo || s.TIPO || "").toUpperCase(),
      USUARIO: s.usuario || s.USUARIO || "",
      USUARIO_JUGADOR: s.usuario || s.USUARIO || "",
      NOMBRE_COMPLETO: meta.titular || s.titular || s.nombre_completo || "",
      // El portal V16 manda el teléfono DENTRO de p_metadata, no como columna: la columna llega
      // vacía en todas las solicitudes del portal (verificado contra la base). Sin este fallback
      // el panel perdía el teléfono de cada carga/retiro — y con él el cotejo del alta, la ficha
      // del CRM y lo que se le manda a Nexo.
      TELEFONO: s.telefono || meta.telefono || "",
      // IP pública desde la que se mandó la solicitud. NODO no la guarda en ningún lado propio:
      // se lee de la solicitud que ya está en memoria y se reenvía a Nexo, que es la base donde
      // esto se acumula. Acá es de paso, a propósito.
      IP: meta.ip || "",
      PC: s.pc_codigo || s.PC || "",
      MONTO_DECLARADO: Number(s.monto || s.MONTO || 0),   // lo que tecleó el cliente, no se pisa
      // MONTO_REAL = lo que realmente se va a pagar. Si el operador corrigió un cero de más
      // (_retiroAjustarASaldo), ese monto manda: de acá lo toman la tarjeta, el modal y el historial.
      MONTO_REAL: Number(meta.monto_corregido != null ? meta.monto_corregido : (s.monto || s.MONTO || 0)),
      ESTADO: s.estado || s.ESTADO || "",
      BILLETERA_NOMBRE: meta.billetera_nombre || meta.billetera || meta.destino || "",
      ID_BILLETERA: meta.billetera_id || "",
      CHAT_ID: s.chat_id || meta.chat_id || "",
      OPERADOR: s.tomada_por_operador_nombre || s.operador_usuario || s.operador || meta.operador || "",
      // Mismo caso que TELEFONO: el portal manda la clave DENTRO de p_metadata, y
      // landing_solicitudes no tiene columna password_nuevo. Leyendo sólo la columna, la clave
      // que eligió la persona se perdía siempre y el cambio caía al default "12345a".
      PASSWORD_NUEVO: s.password_nuevo || meta.password_nuevo || "",
      ORIGEN: s.origen || "PORTAL_V16",
      TITULAR: meta.titular || "",
      DESTINO: meta.destino || "",
      SALDO_PRE: meta.saldo_pre ?? meta.saldoPre ?? null,
      SALDO_POST: meta.saldo_post ?? meta.saldoPost ?? null,
      HISTORIAL_ID: meta.historial_id || meta.historialId || null,
      MENSAJE_INICIAL: s.mensaje_inicial || "",
      // Datos de la cuenta EXACTA a la que el cliente dice haber transferido. Ya venían en el
      // metadata del portal y nadie los leía: sirven para cotejar el depósito contra el banco
      // y para responder "¿a qué alias mandaste?" sin abrir la solicitud.
      BILLETERA_ALIAS: meta.billetera_alias || "",
      BILLETERA_CBU: meta.billetera_cbu || "",
      BILLETERA_TITULAR: meta.billetera_titular || "",
      NAVEGADOR: meta.navegador || "",      // dispositivo/navegador del cliente (soporte)
      metadata: s.metadata || {},
      METADATA: s.metadata || {}
    };
  }

    return { globals: api, esc, money, fecha, normArr, getCanal, rpc, estadoCerrado, mapSolicitudPortal };
  }
  return Object.freeze({ create, dependencies });
});
/* Portal: withdrawal-alerts. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalWithdrawalAlerts = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["esc","estadoCerrado","money","pcOperativa","renderSolicitudesPortalEnInicio","supabaseClient","window"]);
  function create(deps){
const api = {};
  // ══════════════════════════════════════════════════════════════════════════
  // ALERTAS DE RETIRO · SOLO INFORMAN, NO BLOQUEAN
  // Dos datos que el operador no tenía forma de ver al aprobar un retiro:
  //   1. RETIRA LA CARGA Y EL BONO — cobró bono de primer ingreso y ahora saca lo que cargó
  //      más el bono, sin ganar nada encima: no lo jugó. Si saca más que carga + bono, jugó
  //      y ganó, y avisar es ruido (Juan, 4/11). Para la plataforma el bono son fichas comunes
  //      y en el 67% de los casos el retiro lo paga OTRO turno, que no sabe del bono.
  //   2. CBU REPETIDO — ese CBU ya lo usaron otras cuentas (multicuenta). El CBU es el
  //      único dato que no se puede falsear: la plata tiene que caer en una cuenta real.
  // NINGUNA deshabilita botones ni corta el flujo. El operador ve el aviso y decide.
  // Fuente: RPC panel_retiro_alertas — una sola llamada para toda la lista pendiente.
  // ══════════════════════════════════════════════════════════════════════════
  deps.window._retiroAlertas   = deps.window._retiroAlertas || {};   // { [solicitudId]: fila }
  deps.window._retiroAlertasAt = deps.window._retiroAlertasAt || 0;
  const _ALERTA_BONO_HS   = 7*24;  // el aviso de bono vive 7 días; después es ruido
  const _ALERTA_CBU_ROJO  = 3;     // 2 cuentas suele ser familia; 3 ya no

  async function cargarAlertasRetiro(force){
    try{
      if(typeof deps.supabaseClient === 'undefined' || !deps.supabaseClient) return;
      // Cada 5 min, no cada minuto. Con varias PCs por oficina el minuto daba ~30
      // consultas/minuto sobre landing_solicitudes (97k filas + lateral join) y la RPC
      // empezó a dar statement timeout. Un retiro pendiente no cambia de estado en 60 s,
      // así que refrescar tan seguido no aportaba nada. Al abrir el modal se pide con
      // force:true, que es el momento donde el dato tiene que estar fresco de verdad.
      if(!force && (Date.now() - deps.window._retiroAlertasAt) < 5*60*1000) return;
      const ids = ((deps.window.V154P && deps.window.V154P.solicitudes) || [])
        .filter(function(s){
          if(String(s.TIPO||s.TIPO_SOLICITUD||'').toUpperCase() !== 'RETIRO') return false;
          if(typeof deps.estadoCerrado === 'function' && deps.estadoCerrado(s.ESTADO)) return false;
          return true;
        })
        .map(function(s){ return Number(s.ID || s.SOLICITUD_ID || 0); })
        .filter(function(n){ return n > 0; })
        .slice(0, 60);
      deps.window._retiroAlertasAt = Date.now();
      if(!ids.length){ deps.window._retiroAlertas = {}; return; }
      const { data, error } = await deps.supabaseClient.rpc('panel_retiro_alertas', {
        p_secret: deps.window.PANEL_DATA_SECRET,
        p_pc_codigo: (typeof deps.pcOperativa !== 'undefined' ? deps.pcOperativa : '') || deps.window.pcOperativa || '',
        p_solicitud_ids: ids
      });
      if(error){ console.warn('[alertas retiro]', error.message || error); return; }
      const m = {};
      (data||[]).forEach(function(r){ m[String(r.solicitud_id)] = r; });
      deps.window._retiroAlertas = m;
      try{ deps.renderSolicitudesPortalEnInicio(); }catch(_e){}
    }catch(e){ console.warn('[alertas retiro]', e); }
  }
  api.cargarAlertasRetiro = cargarAlertasRetiro;

  // HTML de las alertas de UNA solicitud. Devuelve '' si no hay nada que avisar.
  // opts.monto     → monto de este retiro, para calcular cuánto se lleva de más
  // opts.expandido → versión detallada (modal) en vez de la compacta (tarjeta)
  api._alertaRetiroHtml = function(solicitudId, opts){
    try{
      const a = (deps.window._retiroAlertas||{})[String(solicitudId)];
      if(!a) return '';
      opts = opts || {};
      const exp = !!opts.expandido;
      const chips = [];

      // ── 1 · Retira la carga y el bono ─────────────────────────────────
      // cargado_real y retirado_previo cuentan desde la carga que recibió el bono.
      // Si lo que se lleva por encima de lo que cargó es justo el bono, no jugó: sacó lo mismo
      // que puso más el bono. Si es más, ganó jugando; menos, perdió jugando o no toca el bono.
      // En la semana al 4/11 fue 1 de 41 retiros de jugadores con bono; "parte del bono" daba
      // también a quien cargó 218.000 y retiró 220.000, que jugó todo.
      const bono = Number(a.bono_monto||0);
      const hs   = Number(a.bono_horas||0);
      const cargado  = Number(a.cargado_real||0);
      const retirado = Number(a.retirado_previo||0);
      const pedido   = Math.abs(Number(opts.monto||0));
      const deMas    = (retirado + pedido) - cargado;
      if(bono > 0 && hs <= _ALERTA_BONO_HS && pedido > 0 && Math.abs(deMas - bono) < 1){
        const cuando = hs < 24 ? (hs.toFixed(1)+' h') : (Math.round(hs/24)+' d');
        let txt = '🎁 <b>RETIRA LA CARGA Y EL BONO</b>'
                + ' · cargó '+deps.esc(deps.money(cargado))+' + bono '+deps.esc(deps.money(bono));
        if(exp){
          txt += '<div style="margin-top:4px;font-weight:600">Bono de hace '+cuando
               + (retirado > 0 ? (' · ya retiró '+deps.esc(deps.money(retirado))) : '')
               + ' · pide '+deps.esc(deps.money(pedido))+'</div>';
        }
        chips.push({ txt: txt, color: '#fbbf24', bg: 'rgba(251,191,36,.12)', bd: 'rgba(251,191,36,.4)' });
      }

      // ── 2 · CBU repetido ──────────────────────────────────────────────
      // opts.sinCbu: el cruce nuevo de cuentas de cobro ya contestó y se muestra él (renderer/portal/cobro-cruce.js).
      const cuentas = Number(a.cbu_cuentas||0);
      if(cuentas >= 2 && !opts.sinCbu){
        const rojo  = cuentas >= _ALERTA_CBU_ROJO;
        const otras = cuentas - 1;
        let txt = '🔗 <b>CBU COMPARTIDO</b> · '+otras+' cuenta'+(otras===1?'':'s')+' más cobra'+(otras===1?'':'n')+' a este CBU';
        if(a.cbu_titular) txt += ' · <b>'+deps.esc(String(a.cbu_titular))+'</b>';
        if(exp){
          txt += '<div style="margin-top:4px;font-weight:600;word-break:break-all">'+deps.esc(String(a.cbu_usuarios||''))+'</div>'
               + '<div style="margin-top:3px;opacity:.8;font-weight:600">CBU '+deps.esc(String(a.cbu||''))+'</div>'
               + (rojo ? '<div style="margin-top:3px;opacity:.8;font-weight:600">3 o más cuentas al mismo CBU no se explica por familia.</div>'
                       : '<div style="margin-top:3px;opacity:.8;font-weight:600">2 cuentas puede ser familia o pareja — revisá antes de decidir.</div>');
        }
        chips.push(rojo
          ? { txt: txt, color: '#fca5a5', bg: 'rgba(239,68,68,.14)', bd: 'rgba(239,68,68,.45)' }
          : { txt: txt, color: '#fde68a', bg: 'rgba(234,179,8,.10)', bd: 'rgba(234,179,8,.35)' });
      }

      if(!chips.length) return '';
      const est = exp ? 'display:block;margin:6px 0;padding:9px 11px;font-size:12px'
                      : 'display:block;margin-top:3px;padding:5px 8px;font-size:11px';
      return chips.map(function(c){
        return '<span style="'+est+';border-radius:9px;background:'+c.bg+';border:1px solid '+c.bd+';color:'+c.color+';font-weight:800;line-height:1.4">'+c.txt+'</span>';
      }).join('');
    }catch(_e){ return ''; }
  };

    return { globals: api, cargarAlertasRetiro };
  }
  return Object.freeze({ create, dependencies });
});
/* Validación ciega de cuenta de retiro para solicitudes marcadas por el servidor. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports){ module.exports = api; return; }
  const deps = {
    get document(){ return root.document; },
    get window(){ return root; }
  };
  try{ Object.assign(root, api.create(deps).globals); }catch(_e){}
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const OVERLAY_ID = 'nodoCuentaCobroOverlay';
  const RPC_SLOW_MS = 3000;

  function parsed(value){
    if(typeof value === 'string'){ try{ return JSON.parse(value); }catch(_e){ return {}; } }
    return value && typeof value === 'object' ? value : {};
  }
  function localTime(value){
    const date = value instanceof Date ? value : new Date(value || Date.now());
    try{
      return date.toLocaleTimeString('es-AR', {
        timeZone:'America/Argentina/Buenos_Aires',
        hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false
      });
    }catch(_e){
      return [date.getHours(),date.getMinutes(),date.getSeconds()]
        .map(function(n){ return String(n).padStart(2,'0'); }).join(':');
    }
  }
  function centralDni(value){
    const digits = String(value || '').replace(/\D/g,'');
    if(digits.length === 8) return digits;
    if(digits.length === 11) return digits.slice(2,10);
    return digits;
  }

  function create(deps){
    const globals = {};
    const root = deps.window || globalThis;
    const now = typeof deps.now === 'function' ? deps.now : function(){ return Date.now(); };
    const esc = function(value){
      return String(value == null ? '' : value).replace(/[&<>"']/g,function(c){
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
      });
    };
    const health = function(){ try{ return root.NodoSalud?.begin('RETIROS'); }catch(_e){ return null; } };
    const record = function(h,stage,state,code,durationMs){ try{ h?.record(stage,state,code,durationMs); }catch(_e){} };

    // En NODO, `supabaseClient` y `operador` son `const`/`let` del script principal: se ven por su nombre
    // desde cualquier script, pero NO son window.supabaseClient ni window.operador. Este módulo sólo los
    // buscaba en window, no los encontraba, no consultaba nunca al servidor y mostraba "No se pudo comprobar
    // la cuenta de cobro… ¿Continuar igual?", que deja pagar sin validar (Juan, 8/11, primer retiro real).
    // Las pruebas pasaban porque le daban la conexión a mano.
    const globalPorNombre = function(nombre){
      try{
        if(nombre === 'supabaseClient' && typeof supabaseClient !== 'undefined') return supabaseClient; // eslint-disable-line no-undef
        if(nombre === 'operador' && typeof operador !== 'undefined') return operador; // eslint-disable-line no-undef
      }catch(_e){}
      return null;
    };

    const operator = function(){
      const o = deps.operador || root.operador || globalPorNombre('operador') || {};
      return String(o.usuario || o.nombre || 'panel').slice(0,100);
    };

    const getSecret = function(){
      return deps.secret || root.PANEL_DATA_SECRET || (root.session && root.session.secret) || '';
    };

    const rpc = async function(name, params){
      const client = deps.supabaseClient || root.supabaseClient || deps.window?.supabaseClient || globalPorNombre('supabaseClient');
      if(client && typeof client.rpc === 'function'){
        try{ return await client.rpc(name, params); }
        catch(err){ return { error: { code: err?.code || 'NETWORK', message: String(err?.message || err) } }; }
      }
      if(root.panelAPI && typeof root.panelAPI.rpc === 'function'){
        try{ return await root.panelAPI.rpc(name, params); }
        catch(err){ return { error: { code: err?.code || 'NETWORK', message: String(err?.message || err) } }; }
      }
      return { error: { code: 'CLIENT_UNAVAILABLE', message: 'No RPC client available' } };
    };

    const toast = function(message, type){
      try{
        if(typeof deps.toast === 'function') deps.toast(message, type || 'red');
        else if(typeof root.toast === 'function') root.toast(message, type || 'red');
      }catch(_e){}
    };

    function closeOverlay(){
      try{
        const overlay = deps.document?.getElementById(OVERLAY_ID);
        if(overlay) overlay.remove();
      }catch(_e){}
    }

    function openOverlay(html){
      closeOverlay();
      const overlay = deps.document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(5,8,12,.78);display:flex;align-items:center;justify-content:center;padding:18px';
      overlay.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="nodoCuentaTitulo" style="width:min(500px,100%);box-sizing:border-box;background:#111821;border:1px solid #2b3442;border-radius:14px;padding:18px;color:#e6edf3;box-shadow:0 20px 60px rgba(0,0,0,.5);font:14px/1.5 system-ui">' + html + '</section>';
      deps.document.body.appendChild(overlay);
      return overlay;
    }

    // Avisos sobre el DNI y la edad (los arma el servidor). NADA de esto traba al jugador: es información
    // para que el operador revise antes de validar. Los textos no acusan: un DNI raro o una edad que no
    // coincide pueden ser de alguien legítimo (Juan, 8/11: "que no se pueda dar un falso positivo que
    // genere problemas entre usuarios y operadores"). El control de identidad de verdad es el CUIT de abajo.
    const DNI_AVISOS = {
      NUMERO_REPETIDO:  { rojo:true,  t:function(){ return 'El DNI tiene todos los números iguales. Existe, pero es raro: confirmá con el CUIT.'; } },
      NUMERO_ESCALERA:  { rojo:true,  t:function(){ return 'El DNI es una escalera de números (1234…). Existe, pero es raro: confirmá con el CUIT.'; } },
      NUMERO_RESERVADO: { rojo:false, t:function(){ return 'Ese número no es de un DNI argentino: es el que se les da a extranjeros sin DNI. Por el número no se sabe la edad.'; } },
      NUMERO_BEBE:      { rojo:true,  t:function(){ return 'Ese número es de los que se les dan a bebés desde 2023: puede estar mal escrito.'; } },
      EXTRANJERO:       { rojo:false, t:function(){ return 'DNI de extranjero: por el número no se sabe la edad.'; } },
      EDAD_COINCIDE:    { rojo:false, t:function(d){ return 'Dijo que tiene ' + d.declarada + ' años; por el número del DNI tendría entre ' + d.min + ' y ' + d.max + '.'; } },
      EDAD_NO_COINCIDE: { rojo:true,  t:function(d){ return 'Dijo que tiene ' + d.declarada + ' años, y un DNI con ese número suele ser de alguien de entre ' + d.min + ' y ' + d.max + '. Puede pasar si sacó el DNI de grande.'; } },
      EDAD_CAMBIO:      { rojo:true,  t:function(d){ return 'Antes dijo que tenía ' + d.previa + ' años (y no lo dejamos retirar). Ahora dice ' + d.declarada + '.'; } },
      YA_RECHAZADO:     { rojo:true,  t:function(){ return 'Este DNI ya se rechazó antes para este jugador porque no coincidía con el titular.'; } }
    };
    function dniAvisos(data){
      const lista = Array.isArray(data && data.alertas) ? data.alertas
        : String((data && data.alerta_edad) || '').split(',').filter(Boolean);
      const codigos = lista.filter(function(c){ return DNI_AVISOS[c]; });
      if(!codigos.length) return '';
      const d = { declarada: Number(data.edad_declarada) || 0, previa: Number(data.edad_previa) || 0,
                  min: Number(data.edad_min) || 0, max: Number(data.edad_max) || 0 };
      const rojo = codigos.some(function(c){ return DNI_AVISOS[c].rojo; });
      const t = rojo ? { c:'#ff7b72', bg:'rgba(248,81,73,.12)', titulo:'🚨 Revisá antes de validar' }
                     : { c:'#e3b341', bg:'rgba(227,179,65,.11)', titulo:'⚠️ Revisá la edad' };
      return '<div style="border:1px solid ' + t.c + ';background:' + t.bg + ';border-radius:9px;padding:10px;margin:0 0 12px">'
        + '<div style="font-weight:800;color:' + t.c + ';margin-bottom:4px">' + t.titulo + '</div>'
        + codigos.map(function(c){ return '<div style="margin-bottom:3px">• ' + esc(DNI_AVISOS[c].t(d)) + '</div>'; }).join('')
        + '<div style="margin-top:4px">Si hace falta, pedile una foto del DNI por el chat.</div>'
        + '<label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-weight:700;cursor:pointer">'
        + '<input id="nodoCuentaEdadOk" type="checkbox" style="width:16px;height:16px"> Lo revisé: es mayor de 18 años</label>'
        + '</div>';
    }

    function validationOverlay(dest, tit, info, data){
      return '<h2 id="nodoCuentaTitulo" style="font-size:17px;margin:0 0 6px">Verificación de cuenta · una sola vez</h2>'
        + dniAvisos(data)
        + '<p>En la pantalla de transferencia de Mercado Pago / banco, fijate el DNI del titular de la cuenta y escribilo abajo. El DNI que declaró el jugador no se muestra.</p>'
        + '<div style="background:#161b22;border:1px solid #30363d;border-radius:9px;padding:10px;margin:12px 0">'
        + '<div>Solicitud <b>#' + esc(info.id || '') + '</b> · Jugador <b>' + esc(info.usuario || '') + '</b></div>'
        + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">Cuenta: <b style="font-family:monospace;user-select:all">' + esc(dest || 'sin dato') + '</b>'
        + (dest ? '<button id="nodoCuentaCopiar" type="button" title="Copiar la cuenta para pegarla en Mercado Pago" style="border:1px solid #3b4654;border-radius:6px;padding:2px 8px;background:#0d1117;color:#7cc4ff;font-size:12px;font-weight:700;cursor:pointer">📋 Copiar</button>' : '')
        + '</div>'
        + '<div>Titular declarado: <b>' + esc(tit || 'sin dato') + '</b></div>'
        + '</div>'
        // Juan, 8/11: "poné DNI, no usamos el CUIT ni el CUIL".
        + '<label for="nodoCuentaDni" style="display:block;margin-bottom:4px">DNI del titular según Mercado Pago</label>'
        + '<input id="nodoCuentaDni" inputmode="numeric" autocomplete="off" placeholder="DNI del titular, sin puntos" style="width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #3b4654;background:#0b0f14;color:#fff;font-size:15px">'
        + '<div id="nodoCuentaMsg" role="status" aria-live="polite" style="min-height:22px;margin:8px 0;font-size:13px"></div>'
        + '<div style="display:flex;gap:8px;margin-top:8px">'
        + '<button id="nodoCuentaValidar" type="button" style="flex:1;border:0;border-radius:8px;padding:10px;background:#16803c;color:#fff;font-weight:800;cursor:pointer">Validar y seguir</button>'
        + '<button id="nodoCuentaCancelar" type="button" style="border:1px solid #3b4654;border-radius:8px;padding:10px;background:transparent;color:#e6edf3;cursor:pointer">Ahora no</button>'
        + '</div>'
        + '<div style="margin-top:12px;text-align:center">'
        + '<button id="nodoCuentaRechazar" type="button" style="background:transparent;border:0;color:#ffaaaa;font-size:12px;cursor:pointer;text-decoration:underline">Rechazar: el titular en Mercado Pago es otra persona</button>'
        + '</div>';
    }

    // Cuenta nueva con el DNI apagado (18/11): no hay DNI que comparar. El cajero abre la cuenta en Mercado
    // Pago o el banco, mira a nombre de quién está y confirma. Antes el servidor la daba por "sin declarar",
    // NODO pagaba sin preguntar y el Portal le decía al jugador "verificando" para siempre.
    function overlaySinDni(dest, tit, info){
      return '<h2 id="nodoCuentaTitulo" style="font-size:17px;margin:0 0 6px">Cuenta de cobro nueva · una sola vez</h2>'
        + '<p>Es la primera vez que este jugador cobra en esta cuenta. Buscala en Mercado Pago o en el banco (como para transferirle) '
        + 'y fijate <b>a nombre de quién está</b>. Si es del jugador, confirmalo y el retiro sigue. No hace falta pedirle el DNI.</p>'
        + '<div style="background:#161b22;border:1px solid #30363d;border-radius:9px;padding:10px;margin:12px 0">'
        + '<div>Solicitud <b>#' + esc(info.id || '') + '</b> · Jugador <b>' + esc(info.usuario || '') + '</b></div>'
        + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">Cuenta: <b style="font-family:monospace;user-select:all">' + esc(dest || 'sin dato') + '</b>'
        + (dest ? '<button id="nodoCuentaCopiar" type="button" title="Copiar la cuenta para pegarla en Mercado Pago" style="border:1px solid #3b4654;border-radius:6px;padding:2px 8px;background:#0d1117;color:#7cc4ff;font-size:12px;font-weight:700;cursor:pointer">Copiar</button>' : '')
        + '</div>'
        + '<div>A nombre de (lo que escribió el jugador): <b>' + esc(tit || 'sin dato') + '</b></div>'
        + '</div>'
        + '<div id="nodoCuentaMsg" role="status" aria-live="polite" style="min-height:22px;margin:8px 0;font-size:13px"></div>'
        + '<div style="display:flex;gap:8px;margin-top:8px">'
        + '<button id="nodoCuentaValidar" type="button" style="flex:1;border:0;border-radius:8px;padding:10px;background:#16803c;color:#fff;font-weight:800;cursor:pointer">Está a nombre del jugador · seguir</button>'
        + '<button id="nodoCuentaCancelar" type="button" style="border:1px solid #3b4654;border-radius:8px;padding:10px;background:transparent;color:#e6edf3;cursor:pointer">Ahora no</button>'
        + '</div>'
        + '<div style="margin-top:12px;text-align:center">'
        + '<button id="nodoCuentaRechazar" type="button" style="background:transparent;border:0;color:#ffaaaa;font-size:12px;cursor:pointer;text-decoration:underline">Rechazar: la cuenta es de otra persona</button>'
        + '</div>';
    }

    async function ejecutarRechazo(solicitudId, usuario, motivo, etapa, mensajeChat){
      const actualizar = deps.actualizarSolicitudPortal || deps.window?.actualizarSolicitudPortal || root.actualizarSolicitudPortal;
      if(typeof actualizar === 'function'){
        try{
          await actualizar(solicitudId, 'RECHAZADA', { motivo_rechazo: motivo, etapa: etapa });
        }catch(_e){}
      }
      const avisar = deps.avisarJugadorEnChat || deps.window?.avisarJugadorEnChat || root.avisarJugadorEnChat;
      if(typeof avisar === 'function' && usuario){
        try{
          await avisar(usuario, mensajeChat);
        }catch(_e){}
      }
    }

    globals.nodoRetiroCuentaValidada = async function(solicitudId, info){
      info = Object.assign({}, info || {}, { id: solicitudId });
      if(!solicitudId) return { seguir: true, estado: 'SIN_DECLARAR' };

      const h = health();
      const started = now();
      const secret = getSecret();
      const res = await rpc('panel_retiro_instrumento', { p_secret: secret, p_solicitud_id: Number(solicitudId) });
      const durationMs = Math.max(0, now() - started);

      // Acá sólo llegan retiros que el Portal marcó para validar el DNI (los tres llamadores lo miran antes).
      // Si no se puede comprobar la cuenta, no se paga. Antes un error ofrecía "¿Continuar igual?" y la falta
      // de la función dejaba seguir: las dos cosas permitían pagar sin validar (9/11).
      const data = (res && res.data) || {};
      if((res && res.error) || data.ok === false){
        record(h, 'DATA', 'ERROR', 'CUENTA_COBRO_NO_LEIDA', durationMs);
        toast('No se pudo comprobar la cuenta de cobro. No se movió saldo. Probá de nuevo en un momento.', 'red');
        return { seguir: false, estado: 'ERROR' };
      }
      const estado = data.estado || 'SIN_DECLARAR';
      if(estado === 'VALIDADO' || estado === 'SIN_DECLARAR'){
        record(h, 'EFFECT', 'OK', 'RETIRO_ESTADO_' + estado, durationMs);
        return { seguir: true, estado: estado };
      }

      const destino = data.destino || info.destino || '';
      const titular = data.titular || info.titular || '';
      const sinDni = estado === 'PENDIENTE_SIN_DNI';

      return await new Promise(function(resolve){
        openOverlay(sinDni ? overlaySinDni(destino, titular, info) : validationOverlay(destino, titular, info, data));
        record(h, 'RENDER', 'OK', 'RETIRO_VALIDACION_MODAL_VISIBLE', 0);

        const $ = function(id){ return deps.document.getElementById(id); };
        let busy = false, finished = false;

        const done = function(result){
          if(finished) return;
          finished = true;
          closeOverlay();
          resolve(result);
        };

        const message = function(text, color){
          const el = $('nodoCuentaMsg');
          if(el){ el.textContent = text; el.style.color = color || '#e6edf3'; }
        };

        const input = $('nodoCuentaDni');
        try{ input?.focus(); }catch(_e){}
        // Sólo el DNI: hasta 8 números. Si pegan un CUIT/CUIL completo (11 números), queda el DNI del medio;
        // cortarlo a los primeros 8 daba un número equivocado y le gastaba un intento al jugador.
        const soloDni = function(v){
          const d = String(v == null ? '' : v).replace(/\D/g, '');
          return d.length === 11 ? d.slice(2, 10) : d.slice(0, 8);
        };
        if(input) input.oninput = function(){ const v = soloDni(input.value); if(v !== input.value) input.value = v; };

        const btnCancelar = $('nodoCuentaCancelar');
        if(btnCancelar){
          btnCancelar.onclick = function(){
            if(!busy) done({ seguir: false, estado: 'PENDIENTE' });
          };
        }

        const btnValidar = $('nodoCuentaValidar');
        // Con aviso de edad, no se valida sin tildar que se confirmó que es mayor. El botón se ve atenuado
        // pero NO se deshabilita: un botón deshabilitado no recibe el clic, así que el aviso de "tildá la
        // casilla" nunca aparecía y el operador apretaba sin que pasara nada (Juan, 8/11: "no permite").
        const edadOk = $('nodoCuentaEdadOk');
        const pintarValidar = function(){
          if(!btnValidar || !btnValidar.style) return;
          const falta = !!(edadOk && !edadOk.checked);
          btnValidar.style.opacity = falta ? '.45' : '';
        };
        if(edadOk && btnValidar){
          pintarValidar();
          edadOk.onchange = function(){ pintarValidar(); message('', ''); };
        }
        // Copiar la cuenta para pegarla en Mercado Pago y ver el CUIT del titular. La ventana tapa todo y
        // no se podía volver a la tarjeta a copiarla (Juan, 8/11).
        const btnCopiar = $('nodoCuentaCopiar');
        if(btnCopiar){
          btnCopiar.onclick = async function(){
            let ok = false;
            try{
              if(typeof root.nodoCopiar === 'function') ok = await root.nodoCopiar(destino, { etiqueta: 'Cuenta copiada' });
              else if(root.navigator && root.navigator.clipboard){ await root.navigator.clipboard.writeText(String(destino || '')); ok = true; }
            }catch(_e){ ok = false; }
            message(ok ? 'Cuenta copiada: pegala en Mercado Pago para ver el CUIT del titular.' : 'No se pudo copiar. Seleccioná la cuenta con el mouse y copiala.', ok ? '#7ee787' : '#fbbf24');
          };
        }
        if(btnValidar){
          btnValidar.onclick = async function(){
            if(busy) return;
            if(sinDni){
              busy = true;
              this.disabled = true;
              message('Guardando la confirmación…', '#aab4c0');
              const cRes = await rpc('panel_retiro_instrumento_confirmar_titular', {
                p_secret: secret, p_solicitud_id: Number(solicitudId), p_operador: operator()
              });
              busy = false;
              this.disabled = false;
              const cData = (cRes && cRes.data) || {};
              if(!(cRes && cRes.error) && cData.ok === true && cData.estado === 'VALIDADO'){
                toast('Cuenta de cobro confirmada. El retiro puede continuar.', 'green');
                done({ seguir: true, estado: 'VALIDADO' });
                return;
              }
              message(cData.motivo === 'RECHAZADO'
                ? 'Esta cuenta ya estaba rechazada. No se movió saldo.'
                : 'No se pudo guardar la confirmación en el servidor. No se movió saldo: probá de nuevo.', '#ff8b8b');
              return;
            }
            if(edadOk && !edadOk.checked){
              message('Primero tildá "Lo revisé: es mayor de 18 años" (arriba, en el recuadro).', '#fbbf24');
              try{ edadOk.focus(); }catch(_e){}
              return;
            }
            const cleanDni = soloDni(input ? input.value : '');
            if(cleanDni.length < 7){
              message('Escribí el DNI del titular (7 u 8 números, sin puntos).', '#fbbf24');
              return;
            }
            busy = true;
            this.disabled = true;
            message('Comprobando con el servidor…', '#aab4c0');

            const vRes = await rpc('panel_retiro_instrumento_validar', {
              p_secret: secret,
              p_solicitud_id: Number(solicitudId),
              p_dni_banco: cleanDni,
              p_operador: operator()
            });

            busy = false;
            this.disabled = false;

            if(vRes && vRes.error){
              message('Error al validar con el servidor. Podés reintentar.', '#ff8b8b');
              return;
            }

            const vData = (vRes && vRes.data) || {};
            if(vData.ok === true && vData.estado === 'VALIDADO'){
              toast('Cuenta de cobro validada. El retiro puede continuar.', 'green');
              done({ seguir: true, estado: 'VALIDADO' });
              return;
            }

            if(vData.motivo === 'CUIT_INVALIDO'){
              // Salida siempre disponible: con los 8 números del DNI no hay dígito verificador que pueda trabar.
              message('Ese número no es válido. Revisá el DNI del titular. No se gastó ningún intento.', '#fbbf24');
              try{ input?.select(); }catch(_e){}
              return;
            }

            if(vData.motivo === 'NO_COINCIDE'){
              message('No coincide con el titular (' + (vData.intentos_restantes || 1) + ' intento restante).', '#ff8b8b');
              try{ input?.select(); }catch(_e){}
              return;
            }

            if(vData.motivo === 'RECHAZADO'){
              toast('DNI no coincide. Solicitud rechazada sin descontar fichas.', 'yellow');
              await ejecutarRechazo(
                solicitudId,
                info.usuario,
                'DNI_NO_COINCIDE',
                'RETIRO_DNI_NO_COINCIDE',
                'Tu retiro fue rechazado porque el DNI no coincide con el titular de la cuenta. No se descontó nada de tu saldo. Corregí tus datos de cobro desde el Portal.'
              );
              done({ seguir: false, estado: 'RECHAZADO', cerrar: true });
              return;
            }

            message('Respuesta no reconocida del servidor.', '#ff8b8b');
          };
        }

        const btnRechazar = $('nodoCuentaRechazar');
        if(btnRechazar){
          btnRechazar.onclick = async function(){
            if(busy) return;
            busy = true;
            this.disabled = true;

            const rRes = await rpc('panel_retiro_instrumento_rechazar', {
              p_secret: secret,
              p_solicitud_id: Number(solicitudId),
              p_operador: operator()
            });

            busy = false;
            this.disabled = false;

            await ejecutarRechazo(
              solicitudId,
              info.usuario,
              'TITULAR_DISTINTO',
              'RETIRO_DNI_NO_COINCIDE',
              'Tu retiro fue rechazado porque el titular de la cuenta en el banco no coincide. No se descontó nada de tu saldo.'
            );
            toast('Solicitud rechazada. No se descontaron fichas.', 'yellow');
            done({ seguir: false, estado: 'RECHAZADO', cerrar: true });
          };
        }
      });
    };

    globals.nodoHoraExacta = localTime;
    return { globals: globals, centralDni: centralDni, horaExacta: localTime };
  }

  return Object.freeze({ create: create, localTime: localTime, horaExacta: localTime, centralDni: centralDni });
});
/* Cruce de cuentas de cobro antes de pagar un retiro (Juan, 17/12/2026).
 *
 * "La cuenta manda, el nombre ayuda": el servidor (nodo_cobro_cruce_v1, servidor/cobro-cruce.sql) contesta con
 * índices si la cuenta de este retiro ya cobró en otro usuario, si el mismo titular cobró en otro usuario a otra
 * cuenta, o si hay un titular casi igual. Si hay algo sin revisar, el retiro se pausa con un cartel claro:
 *   rojo     la cuenta ya cobró en otro usuario       → Rechazar el retiro / Pagar igual con motivo
 *   violeta  mismo titular, otro usuario, otra cuenta → ¿Es la misma persona? sí / no
 *   naranja  nombre parecido en otro usuario          → ¿Es la misma persona? sí / no
 * Lo que se responde queda guardado y no se vuelve a preguntar. Reglas de Juan: un usuario por persona, sin
 * excepciones; nunca bloqueo absoluto (se puede pagar igual: con motivo, o sin motivo como alerta máxima);
 * si el servidor no contesta, se avisa y se sigue.
 */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports){ module.exports = api; return; }
  root.NodoCobroCruce = api;   // el cartel nuevo de Aprobar usa pendiente()
  const deps = {
    get document(){ return root.document; },
    get window(){ return root; }
  };
  try{ Object.assign(root, api.create(deps).globals); }catch(_e){}
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const OVERLAY_ID = 'nodoCobroCruceOverlay';
  const TOPE_MS = 4000;
  const CACHE_MS = 60000;

  // Igual que _bl24Destino del panel y _nodo_cuenta_norm del servidor.
  function normCuenta(t){
    const s = String(t == null ? '' : t).replace(/[^A-Za-z0-9.]/g, '').toLowerCase();
    return s.length > 5 ? s : '';
  }
  // destino puede venir "BILLETERA · alias": la billetera no es una cuenta.
  function cuentasDelRetiro(destino, cbu){
    const out = [];
    const partes = String(destino == null ? '' : destino).split('·').map(function(x){ return x.trim(); }).filter(Boolean);
    const alias = partes.length > 1 ? partes[partes.length - 1] : (partes[0] || '');
    [alias, cbu].forEach(function(x){ const n = normCuenta(x); if(n && out.indexOf(n) < 0) out.push(n); });
    return out;
  }
  function palabras(t){
    return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  }
  // Pendiente = hay que preguntarle al operador. Lo pagado con o sin motivo y "es otra persona" ya se revisó;
  // "es la misma persona" o un rechazo anterior se vuelven a mostrar (el jugador volvió a pedir).
  function pendiente(caso){
    const r = caso && caso.revisado;
    if(!r || !r.decision) return true;
    if(r.decision === 'PAGADO_CON_MOTIVO' || r.decision === 'PAGADO_SIN_MOTIVO') return false;
    if(r.decision === 'OTRA_PERSONA') return caso.tipo === 'CUENTA';
    return true;
  }
  // Lo que lee el jugador si se rechaza. Nunca nombra a otro usuario (Juan: no revelar cuentas ajenas).
  function mensajeRechazo(porCuenta){
    return (porCuenta
      ? 'Esa cuenta de cobro ya está registrada en otro usuario.'
      : 'Tus datos de cobro coinciden con los de otro usuario.')
      + ' Cada persona puede tener un solo usuario. Si pensás que es un error, escribinos por el chat.';
  }

  function create(deps){
    const globals = {};
    const root = deps.window || globalThis;
    const now = typeof deps.now === 'function' ? deps.now : function(){ return Date.now(); };
    const esc = function(value){
      return String(value == null ? '' : value).replace(/[&<>"']/g, function(c){
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
      });
    };
    const health = function(){ try{ return root.NodoSalud?.begin('RETIROS'); }catch(_e){ return null; } };
    const record = function(h, stage, state, code, ms){ try{ h?.record(stage, state, code, ms); }catch(_e){} };
    // supabaseClient y operador son const/let del script principal: no están en window (docs/BOTONES.md, regla 10).
    const porNombre = function(nombre){
      try{
        if(nombre === 'supabaseClient' && typeof supabaseClient !== 'undefined') return supabaseClient; // eslint-disable-line no-undef
        if(nombre === 'operador' && typeof operador !== 'undefined') return operador; // eslint-disable-line no-undef
      }catch(_e){}
      return null;
    };
    const operator = function(){
      const o = deps.operador || root.operador || porNombre('operador') || {};
      return String(o.usuario || o.nombre || 'panel').slice(0, 100);
    };
    const oficina = function(){
      try{ if(typeof deps.pc === 'function') return String(deps.pc() || ''); }catch(_e){}
      try{ if(typeof pcOperativa !== 'undefined' && pcOperativa) return String(pcOperativa); }catch(_e){} // eslint-disable-line no-undef
      return String(root.pcOperativa || '');
    };
    const secret = function(){ return deps.secret || root.PANEL_DATA_SECRET || ''; };
    const rpc = async function(name, params){
      const client = deps.supabaseClient || root.supabaseClient || porNombre('supabaseClient');
      if(!client || typeof client.rpc !== 'function') return { error: { code: 'CLIENT_UNAVAILABLE' } };
      try{ return await client.rpc(name, params); }
      catch(err){ return { error: { code: err?.code || 'NETWORK', message: String(err?.message || err) } }; }
    };
    const toast = function(m, t){
      try{
        if(typeof deps.toast === 'function') deps.toast(m, t || 'red');
        else if(typeof root.toast === 'function') root.toast(m, t || 'red');
      }catch(_e){}
    };
    const parse = function(d){
      if(typeof d === 'string'){ try{ return JSON.parse(d); }catch(_e){ return null; } }
      return d && typeof d === 'object' ? d : null;
    };
    const fecha = function(v){
      try{ return new Date(v).toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit' }); }
      catch(_e){ return ''; }
    };

    // ── Consulta (una por retiro: el chequeo de 24 h y el detalle reusan la misma respuesta) ──────
    const cache = new Map();
    async function cruce(usuario, destino, cbu, titular){
      const u = String(usuario == null ? '' : usuario).trim();
      if(!u) return null;
      const cuentas = cuentasDelRetiro(destino, cbu);
      const tit = String(titular == null ? '' : titular).trim().slice(0, 120);
      const key = [u.toLowerCase(), cuentas.join(','), palabras(tit).join(' ')].join('|');
      const hit = cache.get(key);
      if(hit && now() - hit.t < CACHE_MS) return hit.p;
      const h = health();
      const t0 = now();
      let tope;
      const limite = new Promise(function(ok){ tope = setTimeout(function(){ ok({ error: { code: 'TIMEOUT' } }); }, TOPE_MS); });
      const p = Promise.race([
        rpc('nodo_cobro_cruce_v1', { p_secret: secret(), p_pc_codigo: oficina(), p_usuario: u, p_cuentas: cuentas, p_titular: tit || null }),
        limite
      ]).then(function(res){
        clearTimeout(tope);
        const d = parse(res && res.data);
        const ms = Math.max(0, now() - t0);
        if((res && res.error) || !d || d.ok !== true || d.contract !== 'nodo.cobro.v1'){
          cache.delete(key);
          record(h, 'DATA', 'DEGRADED', 'COBRO_CRUCE_SIN_RESPUESTA', ms);
          try{ console.warn('[cobro-cruce]', res && res.error); }catch(_e){}
          return null;
        }
        record(h, 'DATA', 'OK', 'COBRO_CRUCE_OK', ms);
        d.cuentas = cuentas;
        return d;
      });
      cache.set(key, { t: now(), p: p });
      return p;
    }
    async function anotar(usuario, casos, decision, motivo, extra){
      const x = extra || {};
      const res = await rpc('nodo_cobro_decidir_v1', {
        p_secret: secret(), p_pc_codigo: oficina(), p_usuario: String(usuario || ''),
        p_casos: (casos || []).map(function(c){ return { tipo: c.tipo, otro: c.otro, cuenta: c.cuenta || null }; }),
        p_decision: decision, p_motivo: motivo == null ? null : String(motivo),
        p_operador: operator(), p_solicitud_id: x.solicitudId ? Number(x.solicitudId) : null,
        p_monto: x.monto != null && isFinite(Number(x.monto)) ? Number(x.monto) : null
      });
      const d = parse(res && res.data);
      if((res && res.error) || !d || d.ok !== true){
        try{ console.warn('[cobro-cruce] anotar', res && res.error, d); }catch(_e){}
        return null;
      }
      cache.clear();   // la próxima consulta ya trae lo decidido
      return d;
    }

    // ── El cartel ─────────────────────────────────────────────────────────────────────────────
    const COLOR = {
      CUENTA:   { c:'#ff7b72', bg:'rgba(248,81,73,.12)',  t:'🔴 Esta cuenta ya cobró en otro usuario',
                  sub:'Cada persona puede tener un solo usuario.' },
      TITULAR:  { c:'#c084fc', bg:'rgba(168,85,247,.12)', t:'🟣 El mismo titular cobró en otro usuario, a otra cuenta',
                  sub:'Fijate si es la misma persona (puede ser alguien con el mismo nombre).' },
      PARECIDO: { c:'#fbbf24', bg:'rgba(245,158,11,.12)', t:'🟠 Nombre parecido en otro usuario · revisá',
                  sub:'Puede ser el mismo nombre mal escrito, o dos personas distintas.' }
    };
    const LINEA = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%';

    function resaltar(propio, ajeno){
      const mias = palabras(propio);
      return String(ajeno || '').split(/\s+/).filter(Boolean).map(function(w){
        const n = palabras(w).join('');
        return mias.indexOf(n) >= 0 ? esc(w) : '<mark style="background:rgba(245,158,11,.35);color:#fff;border-radius:3px;padding:0 2px">' + esc(w) + '</mark>';
      }).join(' ');
    }

    function filaCaso(caso, i, titularPropio, respuesta){
      const base = '<div style="' + LINEA + '"><b>' + esc(caso.otro) + '</b>'
        + (caso.oficina ? ' · ' + esc(caso.oficina) : '')
        + ' · ' + esc(caso.veces) + (Number(caso.veces) === 1 ? ' cobro' : ' cobros')
        + (caso.ultima ? ' · último ' + esc(fecha(caso.ultima)) : '') + '</div>';
      let det = '';
      if(caso.tipo === 'CUENTA'){
        det = caso.titular ? '<div style="' + LINEA + ';color:#c9d1d9">a nombre de «' + esc(caso.titular) + '»</div>' : '';
      }else if(caso.tipo === 'TITULAR'){
        det = '<div style="' + LINEA + ';color:#c9d1d9">cobró en ' + esc(caso.billetera || 'otra billetera')
          + (caso.cuenta ? ' · cuenta ' + esc(caso.cuenta) : '') + '</div>';
      }else{
        det = '<div style="' + LINEA + ';color:#c9d1d9">este retiro: «' + esc(titularPropio) + '»</div>'
          + '<div style="' + LINEA + ';color:#c9d1d9">aquel usuario: «' + resaltar(titularPropio, caso.titular) + '»</div>';
      }
      let botones = '';
      if(caso.tipo !== 'CUENTA'){
        if(respuesta === 'MISMA') botones = '<div style="margin-top:4px;color:#ff7b72;font-weight:700">Anotado: es la misma persona (tiene otro usuario)</div>';
        else if(respuesta === 'OTRA') botones = '<div style="margin-top:4px;color:#7ee787;font-weight:700">Anotado: es otra persona</div>';
        else botones = '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">'
          + '<button type="button" data-caso="' + i + '" data-resp="MISMA" style="border:1px solid #ff7b72;border-radius:7px;padding:4px 10px;background:transparent;color:#ffb3ad;font-weight:700;cursor:pointer">Es la misma persona</button>'
          + '<button type="button" data-caso="' + i + '" data-resp="OTRA" style="border:1px solid #3b4654;border-radius:7px;padding:4px 10px;background:transparent;color:#e6edf3;font-weight:700;cursor:pointer">Es otra persona</button>'
          + '</div>';
      }
      const antes = caso.revisado && caso.revisado.decision === 'RECHAZADO'
        ? '<div style="' + LINEA + ';color:#8b949e;font-size:12px">Antes se rechazó (' + esc(fecha(caso.revisado.creado)) + (caso.revisado.operador ? ', ' + esc(caso.revisado.operador) : '') + ')</div>' : '';
      return '<div style="padding:7px 0;border-top:1px solid rgba(255,255,255,.08)">' + base + det + antes + botones + '</div>';
    }

    function bloque(tipo, filas){
      if(!filas.length) return '';
      const k = COLOR[tipo];
      return '<div style="border:1px solid ' + k.c + ';background:' + k.bg + ';border-radius:9px;padding:9px 11px;margin:0 0 10px">'
        + '<div style="font-weight:800;color:' + k.c + '">' + k.t + '</div>'
        + '<div style="font-size:12px;color:#c9d1d9;margin-bottom:2px">' + k.sub + '</div>'
        + filas.join('') + '</div>';
    }

    function revisadosHtml(casos){
      const r = casos.filter(function(c){ return !pendiente(c); });
      if(!r.length) return '';
      const txt = { PAGADO_CON_MOTIVO:'se pagó igual', PAGADO_SIN_MOTIVO:'se pagó igual sin motivo', OTRA_PERSONA:'es otra persona' };
      return '<details style="margin:0 0 10px;color:#8b949e;font-size:12px"><summary style="cursor:pointer">Ya revisados (' + r.length + ')</summary>'
        + r.map(function(c){
            const v = c.revisado;
            return '<div style="' + LINEA + '">' + esc(c.otro) + ' — ' + esc(txt[v.decision] || v.decision)
              + (v.motivo ? ' «' + esc(v.motivo) + '»' : '') + (v.operador ? ' · ' + esc(v.operador) : '') + ' · ' + esc(fecha(v.creado)) + '</div>';
          }).join('') + '</details>';
    }

    function closeOverlay(){
      try{ const o = deps.document?.getElementById(OVERLAY_ID); if(o) o.remove(); }catch(_e){}
    }

    // → true si quedó rechazada. Si la base no contesta, al jugador no se le avisa nada: antes se le decía
    // "rechazada" igual y el pedido seguía abierto.
    async function rechazar(info, porCuenta){
      const motivo = mensajeRechazo(porCuenta);
      const actualizar = deps.actualizarSolicitudPortal || root.actualizarSolicitudPortal;
      if(typeof actualizar !== 'function') return false;
      let r = null;
      try{ r = await actualizar(info.id, 'RECHAZADA', { etapa: 'RETIRO_CUENTA_DE_OTRO_USUARIO', motivo: motivo, motivo_rechazo: motivo }); }
      catch(e){ r = { error: e }; }
      if(r && r.error){ try{ console.warn('[cobro-cruce] rechazo', r.error); }catch(_e){} return false; }
      const avisar = deps.notificarUsuarioEnChat || root.notificarUsuarioEnChat || root.avisarJugadorEnChat;
      if(typeof avisar === 'function' && info.usuario){
        try{ await avisar(info.usuario, typeof root.nodoAvisoRechazo === 'function' ? root.nodoAvisoRechazo('RETIRO', info.monto, motivo) : '❌ ' + motivo); }catch(_e){}
      }
      return true;
    }

    // → { seguir, cerrar?, nota? }  nota: lo que se suma a las notas del retiro si se pagó igual.
    globals.nodoCobroRevisar = async function(solicitudId, info){
      info = Object.assign({}, info || {}, { id: solicitudId });
      const h = health();
      const data = await cruce(info.usuario, info.destino, info.cbu, info.titular);
      if(!data){
        toast('No pude revisar la cuenta de cobro ahora. Podés seguir.', 'yellow');
        return { seguir: true, sinRevisar: true };
      }
      const casos = Array.isArray(data.casos) ? data.casos : [];
      const abiertos = casos.filter(pendiente);
      if(!abiertos.length){ record(h, 'EFFECT', 'OK', 'COBRO_CRUCE_LIMPIO', 0); return { seguir: true }; }
      record(h, 'RENDER', 'OK', 'COBRO_CRUCE_PAUSA', 0);
      const respuestas = {};
      const titularPropio = String(info.titular || '');
      const cuentaTxt = (cuentasDelRetiro(info.destino, info.cbu)[0]) || String(info.destino || '');

      return await new Promise(function(resolve){
        let busy = false, finished = false;
        const done = function(r){ if(finished) return; finished = true; closeOverlay(); resolve(r); };
        const $ = function(id){ return deps.document.getElementById(id); };
        const rojos = function(){
          return abiertos.filter(function(c, i){ return c.tipo === 'CUENTA' || respuestas[i] === 'MISMA'; });
        };
        const sinResponder = function(){
          return abiertos.filter(function(c, i){ return c.tipo !== 'CUENTA' && !respuestas[i]; }).length;
        };
        const msg = function(t, color){ const el = $('nodoCobroMsg'); if(el){ el.textContent = t; el.style.color = color || '#e6edf3'; } };

        function pintar(){
          closeOverlay();
          const filas = { CUENTA: [], TITULAR: [], PARECIDO: [] };
          abiertos.forEach(function(c, i){ (filas[c.tipo] || filas.PARECIDO).push(filaCaso(c, i, titularPropio, respuestas[i])); });
          const hayRojo = rojos().length > 0, faltan = sinResponder();
          let pie;
          if(hayRojo){
            pie = '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">'
              + '<button id="nodoCobroRechazar" type="button" style="flex:1;border:0;border-radius:8px;padding:10px;background:#b62324;color:#fff;font-weight:800;cursor:pointer">Rechazar el retiro</button>'
              + '<button id="nodoCobroPagar" type="button" style="flex:1;border:1px solid #3b4654;border-radius:8px;padding:10px;background:transparent;color:#e6edf3;font-weight:700;cursor:pointer">Pagar igual · escribir el motivo</button>'
              + '</div>'
              + '<div style="font-size:12px;color:#8b949e;margin-top:6px">Al jugador no se le dice qué otro usuario es. Si se paga igual sin motivo, queda como alerta máxima para la encargada.</div>';
          }else{
            pie = '<button id="nodoCobroSeguir" type="button" style="width:100%;border:0;border-radius:8px;padding:10px;margin-top:6px;background:#16803c;color:#fff;font-weight:800;cursor:pointer;opacity:' + (faltan ? '.45' : '1') + '">'
              + (faltan ? 'Aprobar · primero respondé arriba' : 'Seguir con el pago') + '</button>';
          }
          const o = deps.document.createElement('div');
          o.id = OVERLAY_ID;
          o.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(5,8,12,.78);display:flex;align-items:center;justify-content:center;padding:18px';
          o.innerHTML = '<section role="dialog" aria-modal="true" style="width:min(520px,100%);max-height:calc(100vh - 36px);overflow:auto;box-sizing:border-box;background:#111821;border:1px solid #2b3442;border-radius:14px;padding:16px 18px;color:#e6edf3;box-shadow:0 20px 60px rgba(0,0,0,.5);font:14px/1.45 system-ui">'
            + '<h2 style="font-size:17px;margin:0 0 8px">Revisá la cuenta de cobro antes de pagar</h2>'
            + '<div style="background:#161b22;border:1px solid #30363d;border-radius:9px;padding:9px 11px;margin:0 0 10px">'
            +   '<div style="' + LINEA + '">Solicitud <b>#' + esc(info.id || '') + '</b> · Jugador <b>' + esc(info.usuario || '') + '</b>'
            +     (info.monto != null && info.monto !== '' ? ' · $' + esc(Number(info.monto).toLocaleString('es-AR')) : '') + '</div>'
            +   '<div style="' + LINEA + '">Cuenta: <b style="font-family:monospace;user-select:all">' + esc(cuentaTxt || 'sin dato') + '</b></div>'
            +   '<div style="' + LINEA + '">A nombre de: <b>' + esc(titularPropio || 'sin dato') + '</b></div>'
            + '</div>'
            + bloque('CUENTA', filas.CUENTA) + bloque('TITULAR', filas.TITULAR) + bloque('PARECIDO', filas.PARECIDO)
            + revisadosHtml(casos)
            + '<div id="nodoCobroMsg" role="status" aria-live="polite" style="min-height:18px;font-size:13px"></div>'
            + pie
            + '<div style="margin-top:10px;text-align:center"><button id="nodoCobroAhoraNo" type="button" style="background:transparent;border:0;color:#8b949e;font-size:12px;cursor:pointer;text-decoration:underline">Ahora no</button></div>'
            + '</section>';
          deps.document.body.appendChild(o);
          enganchar(o);
        }

        function enganchar(o){
          Array.prototype.forEach.call(o.querySelectorAll('button[data-caso]'), function(b){
            b.onclick = async function(){
              if(busy) return;
              const i = Number(b.getAttribute('data-caso')), resp = b.getAttribute('data-resp');
              const caso = abiertos[i];
              if(!caso) return;
              busy = true; b.disabled = true;
              msg('Anotando…', '#aab4c0');
              const r = await anotar(info.usuario, [caso], resp === 'MISMA' ? 'MISMA_PERSONA' : 'OTRA_PERSONA', null,
                                     { solicitudId: info.id, monto: info.monto });
              busy = false; b.disabled = false;
              if(!r){ msg('No se pudo anotar. Probá de nuevo.', '#ff8b8b'); return; }
              respuestas[i] = resp;
              pintar();
            };
          });
          const ahoraNo = $('nodoCobroAhoraNo');
          if(ahoraNo) ahoraNo.onclick = function(){ if(!busy) done({ seguir: false, estado: 'PENDIENTE' }); };
          const seguir = $('nodoCobroSeguir');
          if(seguir) seguir.onclick = function(){
            if(busy) return;
            if(sinResponder()){ msg('Respondé en cada nombre si es la misma persona o no.', '#fbbf24'); return; }
            record(h, 'EFFECT', 'OK', 'COBRO_CRUCE_OTRA_PERSONA', 0);
            done({ seguir: true, estado: 'REVISADO' });
          };
          const rech = $('nodoCobroRechazar');
          if(rech) rech.onclick = async function(){
            if(busy) return;
            busy = true; rech.disabled = true;
            msg('Rechazando…', '#aab4c0');
            const casosRojos = rojos();
            await anotar(info.usuario, casosRojos, 'RECHAZADO', null, { solicitudId: info.id, monto: info.monto });
            const _rechazado = await rechazar(info, casosRojos.some(function(c){ return c.tipo === 'CUENTA'; }));
            busy = false;
            if(!_rechazado){ msg('No se pudo rechazar. Probá de nuevo.', '#f87171'); toast('No se pudo rechazar. Probá de nuevo.', 'red'); return; }
            record(h, 'EFFECT', 'OK', 'COBRO_CRUCE_RECHAZADO', 0);
            toast('Retiro rechazado. No se descontaron fichas.', 'yellow');
            done({ seguir: false, estado: 'RECHAZADO', cerrar: true });
          };
          const pagar = $('nodoCobroPagar');
          if(pagar) pagar.onclick = async function(){
            if(busy) return;
            const pedir = deps.nodoPedirTexto || root.nodoPedirTexto;
            let motivo = '';
            if(typeof pedir === 'function'){
              motivo = await pedir({
                titulo: 'Pagar igual a ' + String(info.usuario || ''),
                texto: '¿Por qué se paga igual? Queda anotado. Si lo dejás vacío, queda como alerta máxima para la encargada.',
                confirmar: 'Pagar igual'
              });
              if(motivo === null) return;   // canceló: sigue el cartel
            }
            busy = true; pagar.disabled = true;
            msg('Anotando…', '#aab4c0');
            const r = await anotar(info.usuario, rojos(), 'PAGADO', motivo, { solicitudId: info.id, monto: info.monto });
            busy = false; pagar.disabled = false;
            const sinMotivo = !String(motivo || '').trim();
            // Nunca bloqueo absoluto: si el servidor no lo anota, se paga igual y queda en la nota del retiro.
            if(!r) toast('No se pudo anotar en el servidor: queda escrito en la nota del retiro.', 'yellow');
            else if(r.alerta) toast('Se paga igual sin motivo: queda como alerta máxima para la encargada.', 'yellow');
            record(h, 'EFFECT', sinMotivo || !r ? 'DEGRADED' : 'OK', sinMotivo ? 'COBRO_CRUCE_PAGADO_SIN_MOTIVO' : 'COBRO_CRUCE_PAGADO_CON_MOTIVO', 0);
            const otros = rojos().map(function(c){ return c.otro; }).filter(Boolean).slice(0, 3).join(', ');
            done({ seguir: true, estado: 'PAGADO_IGUAL',
                   nota: (sinMotivo ? '⚠ Pagado igual SIN MOTIVO' : 'Pagado igual: ' + String(motivo).slice(0, 160))
                         + (otros ? ' (cuenta/titular de ' + otros + ')' : '') });
          };
        }

        pintar();
      });
    };

    // ── Cuenta de cobro dentro de la ventana Aprobar (Juan, 17/12) ──────────────────────────────────
    // Va donde estaba el aviso viejo de "CBU compartido", con el mismo aspecto, y lo reemplaza cuando el
    // servidor contesta. Frena (Aprobar se habilita al responder) sólo lo que hay que decidir: la cuenta ya
    // cobró en otro usuario, el mismo titular u otro parecido en otro usuario. Lo demás es una línea que
    // informa (cuenta conocida, cuenta nueva, ya revisado). Reglas de Juan: un usuario por persona sin
    // excepciones; nunca bloqueo absoluto (Rechazar o Pagar igual con motivo; sin motivo es alerta máxima);
    // si el servidor no contesta, se sigue.
    const bloques = new Map();
    const BTN = 'border-radius:7px;padding:5px 10px;font-size:12px;font-weight:800;cursor:pointer;';
    const B_OK = BTN + 'border:0;background:#238636;color:#fff';
    const B_NO = BTN + 'border:1px solid #3b4654;background:transparent;color:#e6edf3';
    const B_ROJO = BTN + 'border:0;background:#b62324;color:#fff';
    const B_LINK = 'border:0;background:transparent;color:#8b949e;font-size:11.5px;text-decoration:underline;cursor:pointer;padding:0 0 0 4px';
    const fechaHora = function(v){
      try{
        const d = new Date(v);
        return d.toLocaleDateString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit' })
          + ' a las ' + d.toLocaleTimeString('es-AR', { timeZone:'America/Argentina/Buenos_Aires', hour:'2-digit', minute:'2-digit', hour12:false });
      }catch(_e){ return ''; }
    };
    // Mismo aspecto que los avisos de withdrawal-alerts.js.
    const CAJA = {
      rojo:    'background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.45);color:#fca5a5',
      violeta: 'background:rgba(168,85,247,.14);border:1px solid rgba(168,85,247,.45);color:#d8b4fe',
      naranja: 'background:rgba(234,179,8,.10);border:1px solid rgba(234,179,8,.35);color:#fde68a'
    };
    const caja = function(color, html){
      return '<div style="display:block;margin:6px 0;padding:9px 11px;font-size:12px;border-radius:9px;' + CAJA[color] + ';font-weight:800;line-height:1.4">' + html + '</div>';
    };
    const linea = function(color, html){ return '<div style="margin:5px 0;font-size:12px;font-weight:700;color:' + color + ';line-height:1.4">' + html + '</div>'; };
    const sub = function(html){ return '<div style="margin-top:4px;font-weight:600;word-break:break-word">' + html + '</div>'; };
    const nota = function(html){ return '<div style="margin-top:3px;opacity:.8;font-weight:600">' + html + '</div>'; };
    const quien = function(c){ return esc(c.otro) + (c.oficina ? ' (' + esc(c.oficina) + ')' : ''); };
    const veces = function(n){ n = Number(n) || 0; return n + (n === 1 ? ' vez' : ' veces'); };
    const lista = function(idx, casos, extra){
      const vis = idx.slice(0, 8).map(function(i){ return quien(casos[i]) + (extra ? extra(casos[i]) : ''); }).join(' · ');
      return vis + (idx.length > 8 ? ' · y ' + (idx.length - 8) + ' más' : '');
    };
    const anotado = function(r){
      return '<div style="margin-top:5px;color:' + (r === 'MISMA' ? '#ff7b72' : '#7ee787') + '">Anotado: ' + (r === 'MISMA' ? 'es la misma persona' : 'es otra persona') + '</div>';
    };
    const pregunta = function(attrs){
      return '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">'
        + '<button type="button" data-cobro="resp" ' + attrs + ' data-r="MISMA" style="' + B_NO + '">Es la misma persona</button>'
        + '<button type="button" data-cobro="resp" ' + attrs + ' data-r="OTRA" style="' + B_NO + '">Es otra persona</button></div>';
    };

    function estadoPublico(st){
      return { cargando: st.cargando, listo: st.listo, nota: st.nota || '', sinRevisar: !!st.sinRevisar, conDatos: !!st.data, cerrar: !!st.cerrar };
    }

    function calcular(st){
      const d = st.data;
      if(st.cargando){ st.listo = false; return; }
      if(!d){ st.listo = true; st.nota = ''; return; }
      const casos = Array.isArray(d.casos) ? d.casos : [];
      st.abiertos = [];
      st.revisados = [];
      casos.forEach(function(c, i){ (pendiente(c) || st.reabiertos[i] ? st.abiertos : st.revisados).push(i); });
      const cuentas = Array.isArray(d.cuentas) ? d.cuentas : [];
      st.rojos = st.abiertos.filter(function(i){ return casos[i].tipo === 'CUENTA' || st.resp[i] === 'MISMA'; })
        .map(function(i){ const c = casos[i]; return { tipo: c.tipo, otro: c.otro, cuenta: c.cuenta || cuentas[0] || null }; });
      st.faltan = st.abiertos.filter(function(i){ return casos[i].tipo !== 'CUENTA' && !st.resp[i]; }).length;
      st.listo = st.faltan === 0 && (!st.rojos.length || st.pagarIgual != null);
      st.nota = '';
      if(st.pagarIgual != null && st.rojos.length){
        const otros = st.rojos.map(function(c){ return c.otro; }).filter(Boolean).slice(0, 3).join(', ');
        st.nota = (String(st.pagarIgual).trim() ? 'Pagado igual: ' + String(st.pagarIgual).slice(0, 160) : '⚠ Pagado igual SIN MOTIVO')
          + (otros ? ' (cuenta/titular de ' + otros + ')' : '');
      }
    }

    function htmlBloque(st){
      if(st.cargando) return linea('#8b949e', '🏦 Revisando la cuenta de cobro…');
      if(!st.data) return st.sinRevisar ? linea('#fde68a', '🏦 No pude revisar la cuenta de cobro ahora. Podés seguir.') : '';
      const d = st.data;
      const casos = Array.isArray(d.casos) ? d.casos : [];
      const cuenta = (Array.isArray(d.cuentas) ? d.cuentas : [])[0] || '';
      const titular = String(st.info.titular || '');
      const de = function(tipo){ return st.abiertos.filter(function(i){ return casos[i].tipo === tipo; }); };
      let html = '';

      const enCuenta = de('CUENTA');
      if(enCuenta.length){
        const n = enCuenta.length;
        html += caja('rojo', '🔗 <b>CUENTA DE OTRO USUARIO</b> · ' + n + ' usuario' + (n === 1 ? '' : 's') + ' más cobr' + (n === 1 ? 'ó' : 'aron') + ' a esta cuenta'
          + sub(lista(enCuenta, casos, function(c){ return ' ×' + (Number(c.veces) || 0) + (c.titular ? ' «' + esc(c.titular) + '»' : ''); }))
          + (cuenta ? nota('Cuenta ' + esc(cuenta)) : '')
          + nota('Cada persona puede tener un solo usuario.'));
      }else if(cuenta && d.cuenta_conocida){
        html += linea('#7ee787', '✓ Cobró ' + veces(d.cuenta_veces) + ' a esta cuenta' + (d.cuenta_ultima ? ' · último ' + esc(fechaHora(d.cuenta_ultima)) : '') + ' · nadie más cobró a esta cuenta');
      }else if(cuenta){
        html += linea('#79c0ff', '🆕 Primera vez que cobra a esta cuenta: fijate en la app a nombre de quién está.');
      }

      const enTitular = de('TITULAR');
      if(enTitular.length){
        const r = st.resp[enTitular[0]];
        html += caja('violeta', '👤 <b>MISMO TITULAR EN OTRO USUARIO</b>' + (titular ? ' · ' + esc(titular) : '')
          + sub(lista(enTitular, casos, function(c){ return ' · ' + esc(c.billetera || 'otra cuenta') + (c.cuenta ? ' ' + esc(c.cuenta) : '') + ' ×' + (Number(c.veces) || 0); }))
          + (r ? anotado(r) : pregunta('data-tipo="TITULAR"')));
      }

      de('PARECIDO').slice(0, 3).forEach(function(i){
        const c = casos[i], r = st.resp[i];
        html += caja('naranja', '≈ <b>NOMBRE PARECIDO</b> en ' + quien(c)
          + sub('Este retiro: «' + resaltar(c.titular, titular) + '» · aquel: «' + resaltar(titular, c.titular) + '»')
          + (r ? anotado(r) : pregunta('data-i="' + i + '"')));
      });

      if(st.revisados.length){
        const txt = { PAGADO_CON_MOTIVO:'se pagó igual con', PAGADO_SIN_MOTIVO:'se pagó igual sin motivo con', OTRA_PERSONA:'es otra persona que' };
        st.revisados.slice(0, 3).forEach(function(i){
          const c = casos[i], v = c.revisado || {};
          html += linea('#8b949e', 'Ya revisado: ' + esc(txt[v.decision] || 'revisado con') + ' ' + esc(c.otro)
            + (v.motivo ? ' «' + esc(v.motivo) + '»' : '') + ' · ' + esc(v.operador || 'un operador') + ', ' + esc(fechaHora(v.creado))
            + '<button type="button" data-cobro="reabrir" data-i="' + i + '" style="' + B_LINK + '">Cambiar</button>');
        });
      }

      if(st.rojos.length && !st.faltan){
        if(st.pagarIgual != null){
          html += linea('#fde68a', String(st.pagarIgual).trim() ? 'Se paga igual: «' + esc(st.pagarIgual) + '»' : '⚠ Se paga igual SIN MOTIVO: queda como alerta máxima.');
        }else{
          html += '<div style="display:flex;gap:6px;margin:6px 0 2px;flex-wrap:wrap">'
            + '<button type="button" data-cobro="rechazar" style="flex:1;' + B_ROJO + '">Rechazar el retiro</button>'
            + '<button type="button" data-cobro="pagar" style="flex:1;' + B_NO + '">Pagar igual · escribir el motivo</button></div>'
            + '<div style="font-size:11.5px;color:#8b949e;margin-bottom:4px">Al jugador no se le dice qué otro usuario es. Sin motivo queda como alerta máxima.</div>';
        }
      }
      if(html) html += '<div data-cobro="msg" role="status" style="font-size:12px"></div>';
      return html;
    }

    function pintarBloque(st){
      if(!st.el || !st.el.isConnected || bloques.get(String(st.info.id)) !== st) return;
      calcular(st);
      st.el.innerHTML = htmlBloque(st);
      enganchar(st);
      try{ st.alCambiar && st.alCambiar(estadoPublico(st)); }catch(_e){}
    }

    function enganchar(st){
      const el = st.el;
      const casos = (st.data && Array.isArray(st.data.casos)) ? st.data.casos : [];
      const msg = function(t, color){ const m = el.querySelector('[data-cobro="msg"]'); if(m){ m.textContent = t; m.style.color = color || '#e6edf3'; } };
      const extra = { solicitudId: st.info.id, monto: st.info.monto };
      Array.prototype.forEach.call(el.querySelectorAll('[data-cobro]'), function(b){
        const que = b.getAttribute('data-cobro');
        if(que === 'reabrir') b.onclick = function(){ st.reabiertos[Number(b.getAttribute('data-i'))] = true; pintarBloque(st); };
        else if(que === 'resp') b.onclick = async function(){
          if(st.busy) return;
          const r = b.getAttribute('data-r');
          const idx = b.hasAttribute('data-i') ? [Number(b.getAttribute('data-i'))]
            : st.abiertos.filter(function(i){ return casos[i].tipo === b.getAttribute('data-tipo'); });
          if(!idx.length) return;
          st.busy = true; msg('Anotando…', '#aab4c0');
          const ok = await anotar(st.info.usuario, idx.map(function(i){ return casos[i]; }), r === 'MISMA' ? 'MISMA_PERSONA' : 'OTRA_PERSONA', null, extra);
          st.busy = false;
          if(!ok){ msg('No se pudo anotar. Probá de nuevo.', '#ff8b8b'); return; }
          idx.forEach(function(i){ st.resp[i] = r; });
          pintarBloque(st);
        };
        else if(que === 'rechazar') b.onclick = async function(){
          if(st.busy) return;
          st.busy = true; b.disabled = true; msg('Rechazando…', '#aab4c0');
          const porCuenta = st.rojos.some(function(c){ return c.tipo === 'CUENTA'; });
          await anotar(st.info.usuario, st.rojos, 'RECHAZADO', null, extra);
          const _rechazado = await rechazar(st.info, porCuenta);
          st.busy = false;
          if(!_rechazado){ b.disabled = false; msg('No se pudo rechazar. Probá de nuevo.', '#f87171'); toast('No se pudo rechazar. Probá de nuevo.', 'red'); return; }
          toast('Retiro rechazado. No se descontaron fichas.', 'yellow');
          st.cerrar = true;
          try{ st.alCambiar && st.alCambiar(estadoPublico(st)); }catch(_e){}
        };
        else if(que === 'pagar') b.onclick = async function(){
          if(st.busy) return;
          const pedir = deps.nodoPedirTexto || root.nodoPedirTexto;
          let motivo = '';
          if(typeof pedir === 'function'){
            motivo = await pedir({
              titulo: 'Pagar igual a ' + String(st.info.usuario || ''),
              texto: '¿Por qué se paga igual? Queda anotado. Si lo dejás vacío, queda como alerta máxima para la encargada.',
              confirmar: 'Pagar igual'
            });
            if(motivo === null) return;
          }
          st.busy = true; b.disabled = true; msg('Anotando…', '#aab4c0');
          const r = await anotar(st.info.usuario, st.rojos, 'PAGADO', motivo, extra);
          st.busy = false;
          if(!r) toast('No se pudo anotar en el servidor: queda escrito en la nota del retiro.', 'yellow');
          else if(r.alerta) toast('Se paga igual sin motivo: queda como alerta máxima para la encargada.', 'yellow');
          st.pagarIgual = String(motivo || '');
          pintarBloque(st);
        };
      });
    }

    // el: el contenedor arriba de todo en la ventana Aprobar. info: { id, usuario, destino, cbu, titular, monto }.
    // alCambiar(estado) avisa cuándo Aprobar puede habilitarse ({ listo, nota, cerrar }).
    globals.nodoCobroBloque = function(el, info, alCambiar){
      info = Object.assign({}, info || {});
      const id = String(info.id || '');
      const st = { el: el, info: info, alCambiar: alCambiar, cargando: true, data: null, resp: {}, reabiertos: {},
                   pagarIgual: null, abiertos: [], revisados: [], rojos: [], faltan: 0 };
      bloques.set(id, st);
      pintarBloque(st);
      st.promesa = Promise.resolve(cruce(info.usuario, info.destino, info.cbu, info.titular)).catch(function(){ return null; })
        .then(function(d){
          st.cargando = false;
          st.data = d || null;
          st.sinRevisar = !d;
          pintarBloque(st);
          return estadoPublico(st);
        });
      return st.promesa;
    };
    // Lo que tiene que esperar Aprobar: null si no hay bloque para esa solicitud.
    globals.nodoCobroEsperar = async function(id){
      const st = bloques.get(String(id || ''));
      if(!st) return null;
      if(st.cargando) await st.promesa;
      calcular(st);
      return estadoPublico(st);
    };
    // Para Aprobar desde la lista: ¿hay algo que responder? (si hay, se abre la ventana Aprobar).
    globals.nodoCobroHayQueRevisar = function(data){
      return !!(data && data.ok === true && Array.isArray(data.casos) && data.casos.some(pendiente));
    };

    // Rechazar porque la cuenta cobró con otro usuario, desde el cartel nuevo de Aprobar: la decisión y la nota
    // quedan en la cuenta, y al jugador le llega el motivo sin nombrar al otro usuario. → { ok }
    globals.nodoCobroRechazarRetiro = async function(info, rojos, nota){
      info = info || {};
      if(!info.id || !info.usuario) return { ok: false };
      const casos = Array.isArray(rojos) ? rojos : [];
      const porCuenta = casos.some(function(c){ return c && c.tipo === 'CUENTA'; });
      const motivo = String(nota == null ? '' : nota).trim();
      // Primero el rechazo: si no se pudo, no queda anotado como rechazado.
      if(!await rechazar(info, porCuenta)) return { ok: false };
      const anotado = await anotar(info.usuario, casos, 'RECHAZADO', motivo || null, { solicitudId: info.id, monto: info.monto });
      record(health(), 'EFFECT', 'OK', 'COBRO_CRUCE_RECHAZADO', 0);
      return { ok: true, anotado: !!anotado };
    };
    globals.nodoCobroCruce = cruce;
    globals.nodoCobroAnotar = anotar;
    return { globals: globals };
  }

  return Object.freeze({ create: create, normCuenta: normCuenta, cuentasDelRetiro: cuentasDelRetiro,
                         pendiente: pendiente, mensajeRechazo: mensajeRechazo, palabras: palabras });
});
/* Portal: requests-view. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalRequestsView = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["V154P","document","esc","estadoCerrado","fecha","money","renderHistorialUnificado","window"]);
  function create(deps){
const api = {};
  // Los retiros que se están pagando POR PARTES salen de la lista principal y se agrupan en su
  // propio botón: son trabajo en curso (a veces por días) y tapaban las solicitudes nuevas.
  // Al botón 💸 van los retiros CON PROGRESO parcial, estén a medio pagar o ya saldados pero sin
  // cerrar (esos últimos quedaban tapando la lista principal sin forma de sacarlos).
  // UN solo criterio, el mismo que usa el modal al abrirse (NodoDomain.parciales.enProceso).
  // Estaban escritos aparte: el modal decía «saldado» y este filtro lo devolvía a la caja, y al
  // revés — un retiro ya cobrado entero seguía figurando con «falta $38.907» (D-108).
  function esParcial(s){
    try{
      const dom = deps.window.NodoDomain && deps.window.NodoDomain.parciales;
      if(!dom) return false;
      return dom.enProceso(s, {
        info: deps.window._retiroParcialInfo,
        cerrado: deps.window._retiroCerradoAMano,
        estadoCerrado: deps.estadoCerrado,
        sigueAbierto: deps.window._retiroParcialSigueAbierto
      });
    }catch(_e){ return false; }
  }
  // Tres lugares: pagándose por partes, TOMADAS (alguien ya las agarró) y sin tocar. Las dos
  // primeras van al botón 💸 En proceso; la lista principal queda sólo con lo que nadie tocó.
  // La que está en la cola de carga se queda acá: es donde se ve "2º en la cola" / "Cargando…".
  function repartir(abiertas){
    const dom = deps.window.NodoDomain && deps.window.NodoDomain.parciales;
    // "No la veo": mientras se le pregunta al jugador, el pedido no está en la lista. Al volver va primero, aunque
    // figure tomado: si se quedara en "En proceso" nadie lo vería.
    const espera = function(s){ try{ return deps.window.nodoEsperaDe ? deps.window.nodoEsperaDe(s) : null; }catch(_e){ return null; } };
    const enCola = function(s){ return !!(deps.window._colaCargaEstado || {})[String(s.ID || s.SOLICITUD_ID || '')]; };
    const esperando = [], volvieron = [], resto = [];
    (abiertas || []).forEach(function(s){ const e = espera(s); (!e || enCola(s) ? resto : e.esperando ? esperando : volvieron).push(s); });
    const r = (!dom || !dom.repartirAbiertas) ? { parciales: [], tomadas: [], pendientes: resto }
      : dom.repartirAbiertas(resto, { esParcial: esParcial, enCola: enCola });
    return { parciales: r.parciales, tomadas: r.tomadas, pendientes: volvieron.length ? volvieron.concat(r.pendientes) : r.pendientes, esperando: esperando };
  }
  api.nodoSolicitudesEsperando = function(abiertas){
    try{ return repartir(abiertas).esperando || []; }catch(_e){ return []; }
  };
  let relojEspera = null;
  api.nodoVerEsperando = function(){ deps.window._verEsperando = !deps.window._verEsperando; renderSolicitudesPortalEnInicio(); };
  // Lo que nadie tocó, de cualquier lista de solicitudes abiertas. Es la misma cuenta de la lista
  // de Inicio, y la usan el cartel amarillo y el número del menú: si cada uno contaba a su manera,
  // el menú decía 5 y la lista mostraba 2.
  api.nodoSolicitudesSinTocar = function(abiertas){
    try{ return repartir(abiertas).pendientes; }catch(_e){ return (abiertas || []).slice(); }
  };
  function renderSolicitudesPortalEnInicio(){
    const box = deps.document.getElementById("tablaSolicitudesInicio");
    if(!box) return;

    const all = (deps.V154P.solicitudes || []).slice();
    // INICIO: solo muestra CARGA y RETIRO pendientes. SOPORTE va al chat inbox, no acá.
    const abiertas = all.filter(s => (!deps.estadoCerrado(s.ESTADO) || (deps.window._retiroParcialSigueAbierto && deps.window._retiroParcialSigueAbierto(s))) && String(s.TIPO||s.TIPO_SOLICITUD||"").toUpperCase()!=="SOPORTE");
    const _rep = repartir(abiertas);
    const parciales = _rep.parciales, tomadas = _rep.tomadas, pendientes = _rep.pendientes;
    deps.window._parcialesEnProceso = parciales;
    deps.window._tomadasEnProceso = tomadas;
    const esperando = _rep.esperando || [];
    // Cuando se cumplen los 5 minutos vuelve sola, aunque no haya llegado nada nuevo.
    if(relojEspera){ clearTimeout(relojEspera); relojEspera = null; }
    if(esperando.length){
      const prox = Math.min.apply(null, esperando.map(function(s){ return deps.window.nodoEsperaDe(s).vence; }));
      relojEspera = setTimeout(renderSolicitudesPortalEnInicio, Math.max(1000, prox - Date.now() + 500));
      if(relojEspera && relojEspera.unref) relojEspera.unref();   // en las pruebas no deja el proceso abierto
    }
    try{ if(deps.window.nodoNexoPedidos) deps.window.nodoNexoPedidos(pendientes.length); }catch(_e){}
    // El número que ve el operador. Discord muestra ESTE, no uno contado aparte (Juan, 2/11).
    // Va con la lista de la que salió, para no usarlo si la lista cambió y todavía no se redibujó.
    deps.window._nodoPendientesPantalla = { n: pendientes.length, lista: deps.V154P.solicitudes, largo: all.length };
    const _enProceso = parciales.length + tomadas.length;
    try{
      const bp = deps.document.getElementById("btnParcialesEnProceso");
      const bc = deps.document.getElementById("btnParcialesCount");
      if(bc) bc.textContent = String(_enProceso);
      if(bp) bp.style.display = _enProceso ? "" : "none";
      // El mismo botón en el centro de control, que trae sólo el turno actual: un parcial de ayer no
      // aparecía en ningún lado ("tenía una parte para el retiro parcial, no sé por qué no aparece más").
      const bcc = deps.document.getElementById("btnParcialesCC");
      const bccN = deps.document.getElementById("btnParcialesCCCount");
      if(bccN) bccN.textContent = String(_enProceso);
      if(bcc) bcc.style.display = _enProceso ? "" : "none";
    }catch(_e){}
    const visibles = pendientes.slice(0,8).concat(deps.window._verEsperando ? esperando : []);
    // Un mismo jugador con DOS solicitudes abiertas del mismo tipo. El portal lo permitía (se está
    // corrigiendo del lado del portal), pero acá se veían como dos tarjetas sin relación entre sí
    // — y cargar las dos es plata de verdad. La tarjeta ahora lo dice; no bloquea nada, porque a
    // veces son dos transferencias reales.
    const _abiertasPorJugador = {};
    pendientes.forEach(function(x){
      const u = String(x.USUARIO||'').toLowerCase().trim();
      if(!u) return;
      const k = u + '|' + String(x.TIPO||x.TIPO_SOLICITUD||'').toUpperCase();
      _abiertasPorJugador[k] = (_abiertasPorJugador[k]||0) + 1;
    });

    try{
      const stat = deps.document.getElementById("statPendientes");
      if(stat) stat.textContent = String(pendientes.length);
      const badge = deps.document.getElementById("badgeSolicitudes");
      if(badge){
        if(pendientes.length){ badge.classList.remove("hidden"); badge.textContent = String(pendientes.length); }
        else badge.classList.add("hidden");
      }
      const sub = deps.document.getElementById("statRetiros");
      if(sub){
        const retiros = pendientes.filter(s => String(s.TIPO || s.TIPO_SOLICITUD || "").toUpperCase()==="RETIRO").length;
        sub.textContent = "Retiros: " + retiros;
      }
    }catch(e){}

    let html = "";
    const lineaEspera = esperando.length ? `<div class="small" style="margin:0 0 8px;color:#93c5fd">⏳ ${esperando.length} esperando al jugador · <button type="button" onclick="nodoVerEsperando()" style="border:0;background:none;color:#93c5fd;font:inherit;font-weight:800;text-decoration:underline;cursor:pointer;padding:2px">${deps.window._verEsperando ? 'ocultar' : 'ver'}</button></div>` : '';
    if(!visibles.length){
      // "No hay" y "no pude preguntar" NO son lo mismo. Si el último refresco falló, la lista está
      // vacía porque no se pudo traer nada — y afirmarle al operador que no hay solicitudes lo deja
      // tranquilo mientras se le acumulan. El aviso de arriba avisaba, pero esta línea lo tapaba
      // igual, que es justo lo que no puede hacer un motor de verificación (Juan, 30/9).
      const noSePudo = !!(deps.window.V154P && deps.V154P.solicitudesErrorAt);
      html = noSePudo
        ? '<div class="alert-box">No se pudo consultar. <b>Puede haber solicitudes esperando</b> — no es que no haya.</div>'
        : '<div class="alert-box">No hay solicitudes Portal pendientes.</div>';
    }else{
      html = `<div class="small" style="margin:0 0 8px;color:#98a2b3">Mostrando ${pendientes.length} solicitud/es pendiente/s del portal.</div>` + visibles.map(s => {
        const id = Number(s.ID || s.SOLICITUD_ID || 0);
        const tomada = ["EN_REVISION","EN_PROCESO"].includes(String(s.ESTADO||"").toUpperCase());
        const _esRet = String(s.TIPO||s.TIPO_SOLICITUD||"").toUpperCase()==="RETIRO";
        // Los enums de la base no le dicen nada al operador ("¿ERROR_OPERATIVO qué es?"). Se
        // traducen a lo que significan para él. Lo que no esté mapeado se muestra tal cual, en
        // minúscula, para que se note que falta traducir en vez de gritarle en mayúsculas.
        function _estadoLegible(e){
          const k = String(e||'').toUpperCase().trim();
          // EN_PROCESO es el estado GENERAL de "tomada y trabajándose" — no significa parcial.
          // Sólo se dice "por partes" cuando esta solicitud REALMENTE tiene pagos parciales.
          if(k==='EN_PROCESO'){
            try{
              const pp = deps.window._retiroParcialInfo ? deps.window._retiroParcialInfo(s) : null;
              if(pp && pp.hasProg && pp.restante > 0.5) return 'Pagando por partes';
            }catch(_e){}
            return 'En proceso';
          }
          const M = { PENDIENTE:'Sin tomar', NUEVA:'Sin tomar', EN_ESPERA:'Sin tomar',
                      TOMADA:'Tomada', TOMADO:'Tomada', EN_REVISION:'En revisión',
                      PROCESANDO:'Procesando',
                      ERROR_OPERATIVO:'Falló · reintentar', PAGADA:'Pagada', ACREDITADA:'Acreditada',
                      APROBADA:'Aprobada', RECHAZADA:'Rechazada', CANCELADA:'Cancelada' };
          return M[k] || (k ? k.toLowerCase().replace(/_/g,' ') : '—');
        }
        const _saldoChk = (deps.window._retiroSaldoCheck||{})[String(s.USUARIO||"").toLowerCase()];
        const _esRetiroS = String(s.TIPO||s.TIPO_SOLICITUD||"").toUpperCase()==="RETIRO";
        const _accS = _esRetiroS ? '#fb923c' : (String(s.TIPO||s.TIPO_SOLICITUD||"").toUpperCase()==="CARGA" ? '#22c55e' : ''); // 🟠 retiro · 🟢 carga
        // Si declaró MÁS de lo que tiene pero igual hay fichas retirables, ofrecemos el retiro por
        // lo que HAY (típico: un cero de más) → abre el modal de parcial ya ajustado al saldo real.
        // Lo MÁXIMO que tiene para retirar. El botón deja la solicitud en ese monto (D-96).
        const _maxS = (_esRetiroS && _saldoChk && !_saldoChk.suficiente && _saldoChk.confiable && deps.window._retiroMaxRetirable)
          ? deps.window._retiroMaxRetirable(_saldoChk.saldo) : 0;
        const _saldoBadge = (_esRetiroS && _saldoChk) ? `<div style="font-size:10px;font-weight:800;margin-top:2px;color:${_saldoChk.suficiente?'#22c55e':'#ef4444'}">saldo ${deps.esc(_saldoChk.raw||"")}${_saldoChk.suficiente?' ✓':' ⚠ no alcanza'}</div>`
          + (_maxS ? `<button class="mini-btn" style="margin-top:3px;background:#ea580c;color:#fff;font-weight:800;font-size:10px" onclick="_retiroAjustarASaldo(${id})" title="Deja la solicitud en ${deps.esc(deps.money(_maxS))}, que es todo lo que tiene para retirar">✔ Retirar ${deps.esc(deps.money(_maxS))}</button>` : "") : "";
        const _pp = (deps.window._retiroParcialInfo ? deps.window._retiroParcialInfo(s) : {restante:Number(s.MONTO_REAL||s.MONTO_DECLARADO||0),pagado:0,total:Number(s.MONTO_REAL||s.MONTO_DECLARADO||0),hasProg:false});
        const _montoCell = (_esRetiroS && _pp.hasProg)
          ? `${deps.money(_pp.restante)}<div style="font-size:10px;font-weight:800;margin-top:2px;color:#a78bfa">parcial · pagado ${deps.money(_pp.pagado)} de ${deps.money(_pp.total)}</div>`
          : deps.money(s.MONTO_REAL || s.MONTO_DECLARADO || 0);
        // Avisos de bono sin liberar / CBU compartido. Informativos: no tocan los botones.
        const _alertaHtml = (_esRetiroS && deps.window._alertaRetiroHtml)
          ? deps.window._alertaRetiroHtml(id, { monto: (_pp.hasProg ? _pp.restante : Number(s.MONTO_REAL || s.MONTO_DECLARADO || 0)) })
          : "";
        // ── CAMBIO DE CLAVE ──────────────────────────────────────────────────
        // No es una carga ni un retiro: no hay monto, no hay billetera, no hay "Tomar" ni
        // "Parcial". Lo único que el operador necesita es QUIÉN pidió, QUÉ clave, y un botón
        // para hacerlo. Todo lo demás en esta tarjeta sería ruido.
        // Normalmente ya se ejecutó sola (ver _claveAutoTick en automatizaciones.js): si llegó
        // hasta acá es porque el operador la bloqueó o porque la automática falló.
        if(String(s.TIPO||s.TIPO_SOLICITUD||"").toUpperCase()==="CAMBIO_CLAVE"){
          const _clave = s.PASSWORD_NUEVO || "1a2b3c4d";
          const _bloq  = !!(deps.window._clavesBloqueadas && deps.window._clavesBloqueadas[String(id)]);
          return `<div class="v154p-card">
            <div>
              <div class="v154p-main">${deps.esc(s.USUARIO || "-")}</div>
              <div class="v154p-small">#${id} · ${deps.fecha(s.FECHA_CREACION)} · ${deps.esc(s.ORIGEN || "PORTAL")}</div>
              <div class="v154p-small" style="color:#c0cad8">pidió cambio de clave</div>
            </div>
            <div><span class="v154p-badge" style="background:#7c3aed22;color:#a78bfa;border:1px solid #7c3aed66">🔑 CLAVE</span></div>
            <div class="v154p-main" style="color:#a78bfa;font-family:ui-monospace,monospace">${deps.esc(_clave)}</div>
            <div><span class="v154p-badge">${_bloq ? "⏸ En pausa" : deps.esc(_estadoLegible(s.ESTADO))}</span></div>
            <div class="v154p-actions">
              <button class="v154p-btn green" onclick="ejecutarAutoClave(${id})">▶ Realizar</button>
            </div>
          </div>`;
        }
        // El jugador no refrescó el portal y transfirió a la billetera anterior. Tiene que
        // verse ACÁ, en la tarjeta, sin desplegar nada: es lo que decide a qué billetera
        // mirar antes de aprobar.
        const _bv = deps.window._billeteraVieja ? deps.window._billeteraVieja(s) : null;
        // ¿Ya está en la cola de carga? Se dice ACÁ y las acciones cambian. Antes la aprobabas,
        // la tarjeta quedaba EXACTAMENTE igual que antes, y se aprobaba de nuevo pensando que el
        // clic se había perdido. Lo único que tiene que cambiar al aceptar es cómo se presenta.
        const _cola = (deps.window._colaCargaEstado || {})[String(id)] || null;
        const _colaCorre = !!(_cola && _cola.estado === 'corriendo');
        const _colaCol = _colaCorre ? '#22c55e' : '#7cc4ff';
        const _borde = _cola
          ? ` style="border-color:${_colaCol};box-shadow:inset 3px 0 0 ${_colaCol}"`
          : (_bv ? ' style="border-color:#f59e0b;box-shadow:inset 3px 0 0 #f59e0b"' : '');
        // "Ya cargada" NO va en la tarjeta: ya tiene cinco botones y es un caso raro (124 en 30
        // días). Vive dentro del modal de rechazo, que es cuando el operador se da cuenta.
        const _acciones = _cola
          ? ((_colaCorre
                ? `<button class="v154p-btn" disabled style="opacity:.55;cursor:default">⚙ Cargando…</button>`
                : `<button class="v154p-btn" onclick="colaCargaQuitar('${_cola.cid}')" style="background:transparent;border:1px solid #7f1d1d;color:#fca5a5">Sacar de la cola</button>`)
             + `<button class="v154p-btn" onclick="v154pDetalleSolicitud(${id},true)">Ver</button>`)
          : ((tomada ? `<button class="v154p-btn yellow" disabled>Tomada</button>`
                     : `<button class="v154p-btn yellow" onclick="v154pTomarSolicitud(${id})">Tomar</button>`)
             // Desde la lista, Aprobar abre el cartel con el monto ya seleccionado para cotejar antes
             // de aprobar. Aprobar de una es sólo adentro de "Ver", donde ya se revisó todo (Juan, 1/11).
             + `<button class="v154p-btn green" onclick="v154pCrearJobSolicitud(${id})">Aprobar</button>`
             + (_esRet ? `<button class="v154p-btn blue" onclick="v154pRegistrarParcial(${id})">💸 Parcial</button>` : "")
             + `<button class="v154p-btn" onclick="v154pDetalleSolicitud(${id},true)">Ver</button>`
             + `<button class="v154p-btn red" onclick="v154pRechazarSolicitud(${id})">Rechazar</button>`);
        const _esp = deps.window.nodoEsperaDe ? deps.window.nodoEsperaDe(s) : null;
        const _hhmm = function(t){ try{ return new Date(t).toLocaleTimeString('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hour12:false}); }catch(_e){ return ''; } };
        const _espTxt = !_esp ? '' : _esp.esperando ? 'Se le preguntó si ya la hizo · hasta las ' + _hhmm(_esp.vence)
          : _esp.respuesta === 'YA' ? 'Dice que la hizo a las ' + _hhmm(_esp.respondio) : _esp.respuesta === 'NO' ? 'Dijo que todavía no la hizo' : 'No contestó si la hizo';
        const _dup = _abiertasPorJugador[String(s.USUARIO||'').toLowerCase().trim() + '|'
                   + String(s.TIPO||s.TIPO_SOLICITUD||'').toUpperCase()] || 0;
        return `<div class="v154p-card" id="v154pCard${id}"${_borde}>
          <div>
            <div class="v154p-main">${deps.esc(s.USUARIO || "-")}</div>
            ${_dup > 1 ? `<div style="margin:3px 0;font-size:10.5px;font-weight:900;color:#fca5a5;background:rgba(239,68,68,.12);border:1px solid #ef444455;border-radius:6px;padding:2px 6px;display:inline-block">⚠ ${_dup} solicitudes abiertas de este jugador — mirá que no sea la misma transferencia</div>` : ""}
            ${_espTxt ? `<div style="margin:3px 0;font-size:12px;font-weight:800;color:#ddd6fe;background:rgba(109,79,214,.2);border:1px solid #6d4fd6;border-radius:6px;padding:2px 7px;display:inline-block">${deps.esc(_espTxt)}</div>` : ""}
            ${_bv ? `<div style="margin:3px 0;font-size:10.5px;font-weight:900;color:#fbbf24;background:rgba(245,158,11,.12);border:1px solid #f59e0b55;border-radius:6px;padding:2px 6px;display:inline-block">⚠ Transfirió a ${deps.esc(_bv.vieja)} · ahora ${deps.esc(_bv.actual)}</div>` : ""}

            <div class="v154p-small">#${id} · ${deps.fecha(s.FECHA_CREACION)} · ${deps.esc(s.ORIGEN || "PORTAL")}</div>
            ${s.TITULAR ? `<div class="v154p-small" style="color:#fde68a">Titular: ${deps.esc(s.TITULAR)}${(function(){
              // Si ese titular está bloqueado (ficha del jugador), que se vea ACÁ, que es donde
              // el operador decide. Informa: no deshabilita ni rechaza nada por su cuenta.
              try{
                const b = deps.window.titularBloqueado ? deps.window.titularBloqueado(s.USUARIO||'', s.TITULAR) : null;
                if(!b) return '';
                return ' <span title="'+deps.esc(b.motivo||'')+'" style="background:#7f1d1d;color:#fecaca;border-radius:999px;padding:1px 7px;font-size:9px;font-weight:900">🚫 '+(b.global?'BLOQUEADO · TODAS':'BLOQUEADO')+'</span>';
              }catch(_e){ return ''; }
            })()}</div>` : ""}
          </div>
          <div><span class="v154p-badge"${_accS?` style="background:${_accS}22;color:${_accS};border:1px solid ${_accS}66"`:``}>${deps.esc(s.TIPO || "-")}</span></div>
          <div class="v154p-main"${_accS?` style="color:${_accS}"`:``}>${_montoCell}${_saldoBadge}</div>
          <div>${_cola
            ? `<span class="v154p-badge" style="background:${_colaCorre?'rgba(34,197,94,.15)':'rgba(124,196,255,.12)'};color:${_colaCol};border:1px solid ${_colaCorre?'rgba(34,197,94,.35)':'rgba(124,196,255,.35)'}">${_colaCorre?'⚙ Cargando…':'🕒 '+_cola.pos+'º en la cola'}</span>`
            : `<span class="v154p-badge">${deps.esc(_estadoLegible(s.ESTADO))}</span>`}</div>
          <div class="v154p-actions">${_acciones}</div>
          ${_alertaHtml ? `<div style="grid-column:1/-1">${_alertaHtml}</div>` : ""}
        </div>`;
      }).join("");
    }

    html = lineaEspera + html;
    // No repintar si el HTML no cambió: evita el parpadeo de intervalos/realtime.
    if(deps.V154P.solicitudesLastHtml !== html){
      box.innerHTML = html;
      deps.V154P.solicitudesLastHtml = html;
      deps.V154P.solicitudesLastRenderAt = Date.now();
    }
  }

  function renderSolicitudesPortalCompleto(){
    const box = deps.document.getElementById("tablaSolicitudesCompleta");
    if(!box) return;
    // ⛔ La tabla propia de solicitudes SE INTERPONÍA al Historial completo: cada poll del portal
    // re-pintaba este contenedor con la vista vieja (Titular + Ver) pisando la tabla unificada
    // (con multi-select + cambio de billetera en lote). Las PENDIENTES ya viven en el Inicio →
    // acá SIEMPRE delegamos en el historial unificado (portado de NexoBetaChan · "tal cual mi nodo").
    try{ if(typeof deps.renderHistorialUnificado === 'function'){ deps.renderHistorialUnificado(); return; } }catch(_e){}
    return;
  }


// Cartel de "esto está viejo". Vive FUERA de la tabla porque la tabla se repinta entera
// y se lo llevaría puesto. Se define acá arriba porque la primera carga puede fallar
// antes de que el render haya corrido una sola vez — y ese es justo el caso que importa.
// El cartel ya no se dibuja: va a la CONSOLA. Decía la verdad — sólo aparece cuando la consulta
// falla de verdad — pero el operador se pasaba el turno mirándolo y apretando el botón por algo
// que no podía resolver. Lo que hace falta es que el dato esté donde yo lo pueda ir a buscar sin
// preguntarle a nadie (Juan, 2/10). `verDesfasaje()` en la consola de cualquier PC lo devuelve.
//
// Lo que SÍ queda en pantalla es que la caja vacía no mienta: si no se pudo consultar, no puede
// decir "no hay solicitudes". Eso no es un cartel que moleste, es la lista diciendo la verdad.
const _desfasajes = [];
api._v154pAvisoDesfasaje = function(motivo){
  if(!motivo) return;
  const desde = (deps.window.V154P && (deps.V154P.solicitudesOkAt || deps.V154P.solicitudesLastRenderAt)) || 0;
  const min = desde ? Math.round((Date.now()-desde)/60000) : null;
  // Escrito para el que está atendiendo, no para nosotros. Decía "no la tomes como la foto de
  // ahora" y "el servidor rechazó la consulta": nadie en una oficina sabe qué hacer con eso.
  // Lo que el operador necesita saber son tres cosas, en este orden:
  //   qué le falta (puede haber solicitudes que no ve) · desde cuándo · que no tiene que hacer nada.
  // Sin lo último apretaba el botón una y otra vez creyendo que era la única forma de destrabarlo.
  const esRed = !!(deps.window.V154P && deps.V154P.solicitudesEsRed);
  const reg = {
    t: new Date().toISOString(),
    pc: String(deps.window.pcOperativa || ''),
    causa: esRed ? 'conexion' : 'servidor',
    minutosSinActualizar: min,
    motivo: String(motivo).slice(0, 300)
  };
  _desfasajes.push(reg);
  if(_desfasajes.length > 200) _desfasajes.shift();
  console.warn('[bandeja] no se pudo refrescar', reg);
};
// Para leerlo desde la consola de cualquier PC, sin molestar a quien esté atendiendo.
api.verDesfasaje = function(){
  if(!_desfasajes.length){ console.log('[bandeja] sin fallas registradas'); return []; }
  console.table(_desfasajes.slice(-50));
  return _desfasajes.slice();
};

    return { globals: api, renderSolicitudesPortalEnInicio, renderSolicitudesPortalCompleto };
  }
  return Object.freeze({ create, dependencies });
});
/* Portal: requests. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalRequests = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["V154P","_portalAutoRechazar","_v154pAvisoDesfasaje","alert","cargarAlertasRetiro","document","esc","getCanal","mapSolicitudPortal","money","normArr","operador","renderInicio","renderSolicitudesPortalCompleto","renderSolicitudesPortalEnInicio","rpc","setTimeout","solicitudes","toast","verificarSolicitudes","window"]);
  function create(deps){
const api = {};
// A successful transport is not evidence that the server supplied a usable list.
// Match the legacy envelopes accepted by data.normArr, without turning null/errors into [].
function _listaSolicitudesValida(data){
  const options=[data,data?.data,data?.data?.data,data?.mensaje,data?.mensajes,data?.chats,
    data?.solicitudes,data?.items,data?.rows];
  let rows=options.find(Array.isArray);
  if(!rows && data && typeof data==='object' && Object.keys(data).length && Object.keys(data).every(k=>/^\d+$/.test(k)))rows=Object.values(data);
  return !!rows && rows.every(row=>row && typeof row==='object' && !Array.isArray(row)
    && (row.id!=null || row.ID!=null || row.solicitud_id!=null));
}
// Leer la bandeja no reintentaba NADA, mientras que escribir (actualizarSolicitudPortal) ya
// reintenta 3 veces ante fallos de red, por "la mirror con proxy que pestañea". En una oficina con
// la red inestable eso deja la bandeja congelada: el operador ve "Esta lista está desactualizada",
// no le entra ninguna carga, y tiene que apretar Reintentar a mano hasta que una pega — y ahí le
// entran todas juntas. Reportado por OFI-SAN el 29/9 a las 21:10, y el cartel no mentía.
//
// Ahora la lectura reintenta igual que la escritura, y si aun así falla se vuelve a intentar sola
// con esperas cada vez más largas. Sin esto, entre intento e intento pasaban los 60 s del reloj de
// la bandeja, que es una eternidad con gente esperando que le carguen.
function _esErrorDeRed(e){
  const m = String((e && (e.message || e)) || '').toLowerCase();
  // "canceling statement due to statement timeout" NO es la red: es el servidor cortando una
  // consulta que tardó más de lo que tiene permitido (el panel entra como anon, con 3 s de tope).
  // Contenía la palabra "timeout" y caía acá, así que el cartel decía "se cortó la conexión" y se
  // reintentaba tres veces seguidas contra una base que ya estaba ahogada — empujando para el lado
  // equivocado. Se vio en la consola de Sánchez el 2/10 con el error desplegado.
  if(/statement timeout|canceling statement/.test(m)) return false;
  return /fetch failed|failed to fetch|network|timeout|econn|socket|load failed|networkerror/.test(m);
}
// Cada cambio de estado se traía la bandeja ENTERA otra vez, y encima la esperaba. En P4 la
// respuesta pesa 427 kB —cuatro veces la de P3, P6, P7 o P9— y una carga hace cuatro o cinco
// cambios de estado. Con 117 cargas en dos horas y media son 195 MB, unos 624 MB en un turno de
// ocho, bajados por una conexión de oficina para repintar una lista que casi nunca cambió.
// Es la explicación más probable de por qué a esa PC se le corta la bandeja y a las otras no.
//
// Ahora se refresca UNA vez cuando la ráfaga termina, y sin esperarla: el resultado de la
// operación no depende de que la lista esté repintada. Donde sí hace falta tenerla fresca, el
// llamador la pide él mismo (operation-execution.js ya lo hace en los puntos que importan).
let _refrescoPedido = null;
function refrescarBandejaPronto(){
  if(_refrescoPedido) return;
  _refrescoPedido = deps.setTimeout(function(){
    _refrescoPedido = null;
    try{ cargarSolicitudesPortal(true); }catch(_e){}
  }, 1200);
}

let _reintentoTimer = null, _reintentoNro = 0;
function _cancelarReintento(){
  if(_reintentoTimer){
    try{ deps.window.clearTimeout(_reintentoTimer); }catch(_e){}
    _reintentoTimer = null;
  }
  _reintentoNro = 0;
}
function _programarReintento(){
  if(_reintentoTimer) return;                                  // ya hay uno en camino
  _reintentoNro = Math.min(_reintentoNro + 1, 4);
  const espera = Math.min(8000 * Math.pow(2, _reintentoNro - 1), 60000);  // 8s · 16s · 32s · 60s
  _reintentoTimer = deps.setTimeout(function(){
    _reintentoTimer = null;
    try{ cargarSolicitudesPortal(true); }catch(_e){}
  }, espera);
}

// Refresco de los retiros sostenidos: corre DESPUÉS de pintar y fuera del cierre anti-solapamiento,
// así no puede clavar la bandeja. Con tope de cuántos y con límite de espera por cada uno — sin el
// límite, una sola llamada colgada volvía a dejar todo esperando, que es lo que se vino a arreglar.
const TOPE_SOSTENIDOS = 8;
const ESPERA_SOSTENIDO_MS = 6000;
let _sostenidosCorriendo = false;
async function refrescarSostenidos(lista){
  if(_sostenidosCorriendo || !lista || !lista.length) return;
  _sostenidosCorriendo = true;
  let cambio = false;
  try{
    for(const c of lista.slice(0, TOPE_SOSTENIDOS)){
      let fresco = null;
      try{
        const rp = await Promise.race([
          deps.rpc('landing_retiro_progreso', { p_solicitud_id: Number(c.id) }),
          new Promise(res => deps.setTimeout(function(){ res({ error:{ message:'timeout' } }); }, ESPERA_SOSTENIDO_MS))
        ]);
        const row = Array.isArray(rp && rp.data) ? rp.data[0] : (rp && rp.data);
        if(!(rp && rp.error) && row && row.ok !== false) fresco = row;
      }catch(_e){}
      // Sin respuesta de la base NO se suelta: un retiro con plata debida no puede perderse de
      // vista por un error de red. Se queda como está y se vuelve a preguntar en el próximo ciclo.
      if(!fresco) continue;
      try{
        let m = (c.v.METADATA !== undefined ? c.v.METADATA : c.v.metadata) || {};
        if(typeof m === 'string'){ try{ m = JSON.parse(m); }catch(_e){ m = {}; } }
        const rpPrev = (m && m.retiro_parcial) || {};
        const rpNuevo = Object.assign({}, rpPrev, {
          total: Number(fresco.total) || rpPrev.total,
          pagado: Number(fresco.pagado) || 0
        });
        if(fresco.pagos) rpNuevo.pagos = fresco.pagos;
        if(fresco.cierre) rpNuevo.cierre = fresco.cierre;
        const mNuevo = Object.assign({}, m, { retiro_parcial: rpNuevo });
        c.v.metadata = mNuevo; c.v.METADATA = mNuevo;
        if(fresco.estado) c.v.ESTADO = String(fresco.estado);
        cambio = true;
      }catch(_e){}
      // Saldado o cerrado en la base → se suelta. Es lo que antes no podía pasar nunca.
      const restante = Number(fresco.restante);
      if(fresco.cierre || (Number.isFinite(restante) && restante <= 0.5)){
        console.warn('[portal] retiro #'+c.id+' ya está saldado o cerrado en la base — se suelta');
        deps.V154P.solicitudes = (deps.V154P.solicitudes||[])
          .filter(function(x){ return String(x.ID||x.SOLICITUD_ID||'') !== String(c.id); });
        cambio = true;
      }
    }
  }finally{ _sostenidosCorriendo = false; }
  if(cambio){
    deps.window.solicitudes = (deps.V154P.solicitudes||[]).slice();
    try{ deps.renderSolicitudesPortalEnInicio(); }catch(_e){}
    try{ deps.renderSolicitudesPortalCompleto(); }catch(_e){}
  }
}

async function cargarSolicitudesPortal(silencioso=false){
    // SAFE: anti-solapamiento. Si hay una carga en curso, dejamos una sola cola.
    if(deps.V154P.solicitudesLoading){
      deps.V154P.solicitudesQueued = true;
      return {ok:true, skipped:true, reason:"solicitudes_loading"};
    }
    deps.V154P.solicitudesLoading = true;
    const health=deps.window.NodoSalud?.begin('BANDEJA');
    let healthStage='DATA';
    try{
      const canal = await deps.getCanal();
      // Sólo se insiste ante fallos de RED. Si el servidor contesta y rechaza, insistir no arregla
      // nada y sólo demora el aviso.
      let r = null;
      const _pApi = deps.window && deps.window.panelAPI;
      let _useBetaBandeja = false;
      if(_pApi && typeof _pApi.rpc === 'function' && canal){
        try{
          deps.V154P._bandejaCapCache = deps.V154P._bandejaCapCache || {};
          const _pcUp = String(canal).trim().toUpperCase();
          if(typeof _pApi.getContext === 'function'){
            const _rawCtx = await _pApi.getContext();
            const _ctx = (_rawCtx && _rawCtx.beta) ? _rawCtx.beta : _rawCtx;
            if(_ctx && _ctx.enabled === true && (!Array.isArray(_ctx.offices) || _ctx.offices.includes(_pcUp))){
              if(deps.V154P._bandejaCapCache[_pcUp] === undefined){
                const _capRes = await _pApi.rpc('nodo_beta_capacidades_v1', { p_pc_codigo: _pcUp, p_activate: false });
                const _capData = _capRes && _capRes.data;
                const _caps = (_capData && Array.isArray(_capData.capabilities)) ? _capData.capabilities : [];
                deps.V154P._bandejaCapCache[_pcUp] = !!(_capData && _capData.ok === true && _capData.contract === 'nodo.beta.v1' && String(_capData.scope?.pc_codigo || '').trim().toUpperCase() === _pcUp && _caps.includes('bandeja.queue.v1'));
              }
              _useBetaBandeja = deps.V154P._bandejaCapCache[_pcUp] === true;
            }
          }
        }catch(_e){ _useBetaBandeja = false; }
      }
      if(_useBetaBandeja){
        // POR CAMBIOS (Juan, 23/11: "¿con qué necesidad va a traer todo?"). NODO le dice al servidor qué tiene
        // —el número y la firma de cada solicitud— y el servidor devuelve sólo las nuevas o cambiadas, y cuáles
        // ya no están en la bandeja. La firma la saca el servidor de la fila entera, así que cuenta cualquier
        // cambio: de NODO, del Portal, del chat o de un disparador. Por hora de cambio no alcanza: seis funciones
        // escriben la solicitud sin tocar updated_at (entre ellas, el comprobante que adjunta el jugador).
        // Medido en P4: entera son 138 solicitudes y 270 kB; sin cambios, 0,1 kB. Entera sólo al arrancar y al
        // cambiar de oficina (servidor/beta-bandeja-v1.sql).
        const _pcB = String(canal).trim().toUpperCase();
        const _cache = (deps.V154P._bandejaPc === _pcB && deps.V154P._bandejaCache instanceof Map) ? deps.V154P._bandejaCache : null;
        const _tengo = {};
        if(_cache) _cache.forEach((v, id) => { _tengo[id] = v.firma; });
        const _br = await _pApi.rpc('nodo_beta_bandeja_v1', { p_pc_codigo: _pcB, p_filtros: {}, p_limit: 300, p_cursor: _cache ? { tengo: _tengo } : null });
        if(_br && !_br.error && _br.data && _br.data.ok === true && Array.isArray(_br.data.operativas)){
          const _completa = _br.data.completa !== false || !_cache;   // si no dice, se toma como entera
          const _junta = _completa ? new Map() : new Map(_cache);
          const _quitar = Array.isArray(_br.data.quitar) ? _br.data.quitar : [];
          _quitar.forEach(id => _junta.delete(String(id)));
          _br.data.operativas.forEach(x => {
            _junta.set(String(x.id), { firma: String(x._firma || ''), creada: String(x.created_at || ''), json: JSON.stringify(x) });
          });
          // Si lo juntado no da lo que el servidor cuenta, la próxima vuelta se pide entera.
          const _cuadra = !Number.isFinite(Number(_br.data.total)) || Number(_br.data.total) === _junta.size;
          deps.V154P._bandejaCache = _cuadra ? _junta : null;
          deps.V154P._bandejaPc = _pcB;
          deps.V154P.bandejaCambios = { at: Date.now(), completa: _completa, llegaron: _br.data.operativas.length, quitadas: _quitar.length, total: _junta.size, cuadra: _cuadra };
          // Copias nuevas en cada vuelta, como cuando venía entera: lo que se le cuelgue a una solicitud en
          // pantalla no queda pegado a la copia guardada.
          const _filas = Array.from(_junta.values())
            .sort((a, b) => b.creada.localeCompare(a.creada))
            .map(v => JSON.parse(v.json));
          deps.V154P.bandejaTotales = _br.data.totales || null;
          deps.V154P.bandejaHasMore = !!_br.data.has_more;
          deps.V154P.bandejaNextCursor = _br.data.next_cursor || null;
          r = { data: _filas, error: null };
          health?.reply(null);
        } else if(_br && _br.error && (_br.error.code === 'PGRST202' || _br.error.code === '42883')){
          _useBetaBandeja = false;
        } else if(_br){
          r = _br;
          health?.reply(r?.error);
        }
      }
      for(let intento = 1; !_useBetaBandeja && intento <= 3; intento++){
        r = await deps.rpc("panel_v15_5_listar_solicitudes_portal", {p_pc_codigo: canal});
        health?.reply(r?.error);
        if(!r?.error || !_esErrorDeRed(r.error)) break;
        if(intento < 3) await new Promise(res => deps.setTimeout(res, 500 * intento));
      }

      if(health && !health.current())return {error:{code:'STALE_OFFICE',message:'La oficina cambió durante la consulta.'}};
      if(!r?.error && !_listaSolicitudesValida(r?.data)){
        r={data:null,error:{code:'BANDEJA_INVALID_DATA',message:'El servidor no devolvió una lista válida de solicitudes.'}};
      }
      if(r?.error){
        health?.record('DATA','ERROR',r.error.code==='BANDEJA_INVALID_DATA'?'BANDEJA_INVALID_DATA':health.errorCode(r.error));
        const msg = r.error.message || JSON.stringify(r.error);
        const box = deps.document.getElementById("tablaSolicitudesInicio");
        if(box && !deps.V154P.solicitudesLastHtml){
          box.innerHTML = `<div class="alert-box">Error solicitudes Portal: ${deps.esc(msg)}</div>`;
        }
        // Si ya había una lista pintada, se deja en pantalla para no vaciar la bandeja —
        // pero AVISANDO que está vieja. Sin esto los datos viejos se ven igual que los
        // frescos, y se puede aprobar dos veces algo que ya se resolvió.
        deps.V154P.solicitudesErrorAt = Date.now();
        deps.V154P.solicitudesEsRed = _esErrorDeRed(r.error);
        try{ deps._v154pAvisoDesfasaje(msg); }catch(_e){}
        // SIEMPRE a la consola, aunque la llamada sea silenciosa. `silencioso` existe para no
        // molestar al operador con carteles, no para tapar el diagnóstico: el reloj de 60 s de la
        // bandeja llama en silencio, así que TODOS los fallos del refresco automático quedaban sin
        // registrar. Cuando OFI-SAN reportó que no le entraban cargas, en su consola no había ni
        // una línea que dijera qué error era — había que adivinar entre red y servidor (29/9).
        console.error("[solicitudes portal] fallo el refresco",
          { silencioso: silencioso, esRed: _esErrorDeRed(r.error), error: r.error });
        _programarReintento();
        return r;
      }
      _cancelarReintento();
      deps.V154P.solicitudesOkAt = Date.now();
      deps.V154P.solicitudesErrorAt = null;
      deps.V154P.solicitudesEsRed = false;
      try{ deps._v154pAvisoDesfasaje(null); }catch(_e){}

      const _nuevas = deps.normArr(r.data).map(deps.mapSolicitudPortal);
      health?.record('DATA','OK','BANDEJA_LIST_VALID');

      // Medir ACÁ y no al dibujar: lo que se quiere saber es cuánto tardó el sistema en traer el
      // mensaje, no cuánto tardó el operador en abrir la conversación. Va a la consola de la PC,
      // el operador no ve nada. Ver renderer/core/latencia-panel.js.
      try{ if(deps.window.nodoLatencia) deps.window.nodoLatencia.medirTanda(_nuevas); }catch(_e){}
      // Un retiro a medio pagar NO puede desaparecer de la lista. La RPC filtra por estado, así que
      // al pasar el parcial a EN_PROCESO deja de devolverlo y el retiro se esfumaba del panel con
      // plata todavía debida — no había forma de terminar de pagarlo. Los que tienen progreso
      // parcial y ya no vienen del server se conservan del ciclo anterior, marcados, hasta que se
      // salden o los cierre alguien a mano.
      // La copia que se sostiene NO se refrescaba nunca: quedaba congelada con los números del
      // momento en que dejó de venir. Se pagaba el resto o se cerraba, y la copia vieja se volvía a
      // empujar en cada ciclo diciendo «falta $X» — no había forma de sacarla. Le pasó a #266250
      // (Maria6981x): pagado entero el 26/9 10:41 y seguía en la caja pidiendo $38.907 (D-109).
      // Ahora, antes de sostenerla, se le pregunta a la base cómo está.
      // Antes esto le preguntaba a la base POR CADA retiro sostenido, con `await`, DENTRO del
      // cargado de la bandeja. Cada sostenido sumaba un viaje a CADA refresco — y mientras corrían,
      // el cierre anti-solapamiento hacía que cualquier otro pedido saliera por "skipped",
      // incluido el botón del operador. Con la red lenta la bandeja queda clavada: se aprieta y no
      // pasa nada, hasta que termina el último viaje y entra todo junto. Es exactamente lo que
      // reportó OFI-SAN, y es de 2.1.3: en 2.1.2 este bloque no existía (ebfeaf3, 26/9).
      //
      // Ahora el sostenido entra a la lista EN EL ACTO — que era el punto, un retiro con plata
      // debida no puede desaparecer — y a la base se le pregunta DESPUÉS de pintar, sin bloquear.
      const _sostenidos = [];
      try{
        const _ids = new Set(_nuevas.map(function(x){ return String(x.ID||x.SOLICITUD_ID||''); }));
        (deps.V154P.solicitudes||[]).forEach(function(v){
          const id = String(v.ID||v.SOLICITUD_ID||'');
          if(!id || _ids.has(id)) return;
          const pp = deps.window._retiroParcialInfo ? deps.window._retiroParcialInfo(v) : null;
          if(pp && pp.hasProg && pp.restante > 0.5) _sostenidos.push({ id: id, v: v, pp: pp });
        });
        _sostenidos.forEach(function(c){
          c.v.__soloLocal = true;
          _nuevas.push(c.v);
          console.warn('[portal] retiro #'+c.id+' con '+deps.money(c.pp.restante)+' sin pagar dejó de venir de la RPC — se conserva local');
        });
      }catch(_e){}
      deps.V154P.solicitudes = _nuevas;
      try{ deps._portalAutoRechazar(deps.V154P.solicitudes); }catch(_e){}
      deps.window.solicitudes = deps.V154P.solicitudes.slice();
      try{ deps.solicitudes = deps.V154P.solicitudes.slice(); }catch(_e){}
      // Cosecha pasiva → base LOCAL de jugadores (portado de NexoBetaChan): cada solicitud del portal
      // trae usuario + teléfono y (según tipo) titular/CBU. Se registra UNA vez por solicitud (Set de
      // sesión) → TODO usuario que operó en el portal queda guardado, aunque nadie lo vincule a mano.
      try{
        if(deps.window.jugadorRegistrarDato && Array.isArray(deps.V154P.solicitudes)){
          deps.window.__jugHarvested = deps.window.__jugHarvested || new Set();
          const _tandaJug = [];
          deps.V154P.solicitudes.forEach(function(s){
            const sid = String(s.ID||s.SOLICITUD_ID||''); if(!sid || deps.window.__jugHarvested.has(sid)) return;
            // Una consulta de SOPORTE —y sobre todo un alta nueva ("soy nuevo, apodo X, tel Y")— es lo
            // que el cliente DECLARA, no un dato del sistema. Guardarla como jugador hacía que el cotejo
            // comparara la declaración contra sí misma y dijera "COINCIDEN · en sistema · mismo dueño"
            // para alguien sin cuenta (Juan, 12/09).
            if(String(s.TIPO||s.TIPO_SOLICITUD||'').toUpperCase()==='SOPORTE') return;
            const u = String(s.USUARIO||s.USUARIO_JUGADOR||'').trim(); if(!u) return;
            deps.window.__jugHarvested.add(sid);
            let meta = s.METADATA!==undefined?s.METADATA:(s.metadata||{});
            if(typeof meta==='string'){ try{ meta=JSON.parse(meta); }catch(_e){ meta={}; } }
            const esRet = String(s.TIPO||s.TIPO_SOLICITUD||'').toUpperCase()==='RETIRO';
            const dato = {
              telefono: s.TELEFONO || s.telefono || (meta&&meta.telefono) || '',
              titular: s.TITULAR || s.NOMBRE_COMPLETO || (meta&&meta.titular) || '',
              // CBU/alias SOLO de retiros: en una carga ese campo es NUESTRA billetera.
              cbu: esRet ? String(s.CBU||s.CVU||s.CBU_ALIAS||s.DESTINO||(meta&&(meta.cbu||meta.destino))||'').trim() : '',
              fecha: s.FECHA_CREACION || s.FECHA || undefined,
              solicitudId: sid   // cuenta una sola vez aunque NODO se reabra (ver _jugAplicarDato)
            };
            if(dato.telefono || dato.titular || dato.cbu) _tandaJug.push([u, dato]);
          });
          // Una sola lectura y escritura del almacén para toda la tanda (ver jugadorRegistrarDatos).
          if(deps.window.jugadorRegistrarDatos) deps.window.jugadorRegistrarDatos(_tandaJug);
          else _tandaJug.forEach(function(par){ deps.window.jugadorRegistrarDato(par[0], par[1]); });
        }
      }catch(_e){}
      // Actualizamos stats generales, pero la caja de inicio queda en manos del render portal.
      healthStage='RENDER';
      try{ if(typeof deps.renderInicio === "function") deps.renderInicio(); }catch(e){}
      deps.renderSolicitudesPortalEnInicio();
      const healthBox=deps.document.getElementById('tablaSolicitudesInicio');
      health?.record('RENDER',healthBox && healthBox.innerHTML && healthBox.innerHTML===deps.V154P.solicitudesLastHtml?'OK':'UNKNOWN',
        healthBox && healthBox.innerHTML && healthBox.innerHTML===deps.V154P.solicitudesLastHtml?'BANDEJA_DOM_UPDATED':'BANDEJA_DOM_UNCONFIRMED');
      // Si entró una carga con un retiro a medio pagar, ese parcial se cierra solo (Juan, 26/9).
      // Va después del render para no demorar la pantalla, y sin await: si falla, no arrastra nada.
      try{ if(deps.window.cerrarParcialesPorCarga) deps.window.cerrarParcialesPorCarga(); }catch(_e){}
      // Llegó un retiro: se le revisan las fichas en el momento, sin esperar a que el agente quede ocioso
      // (Juan, 23/11). Sin await: la bandeja ya está en pantalla y la lectura se dibuja cuando vuelve.
      try{ if(deps.window.revisarFichasAlLlegar) deps.window.revisarFichasAlLlegar(deps.V154P.solicitudes); }catch(_e){}
      // Llegó una carga: se averigua si le toca el bono, para que al abrir el cartel ya se sepa (26/12).
      try{ if(deps.window.nodoPromoAlLlegar) deps.window.nodoPromoAlLlegar(deps.V154P.solicitudes); }catch(_e){}
      try{ if(deps.window.nodoCartelPreparar) deps.window.nodoCartelPreparar(); }catch(_e){}
      // NODO en Discord: los renglones se rearman con lo que acaba de llegar.
      try{ if(deps.window.actualizarPresenciaDiscord) deps.window.actualizarPresenciaDiscord(); }catch(_e){}
      // Alertas de retiro (bono sin liberar / CBU compartido): async y cacheadas 60 s.
      // Cuando llegan, vuelven a pintar la lista solas.
      try{ deps.cargarAlertasRetiro(); }catch(_e){}
      deps.renderSolicitudesPortalCompleto();
      // Recién acá, con la bandeja ya en pantalla y sin bloquear nada. Sin await a propósito.
      try{ refrescarSostenidos(_sostenidos); }catch(_e){}
      try{ if(typeof deps.verificarSolicitudes === "function") deps.verificarSolicitudes(silencioso); }catch(e){}

      // Auto-refrescar conversación abierta cuando llegan nuevas solicitudes SOPORTE
      try{
        if(deps.window.__nodoChatCurrentTicket && typeof deps.window.renderChatMensajes === "function"){
          const usr = String(deps.window.__nodoChatCurrentTicket.usuario||"").toUpperCase();
          if(typeof deps.window.ticketsAgrupados === "function"){
            const actualizado = deps.window.ticketsAgrupados().find(t=>String(t.usuario||"").toUpperCase()===usr);
            if(actualizado) deps.window.__nodoChatCurrentTicket = actualizado;
          }
          deps.window.renderChatMensajes();
        }
      }catch(_e){}
      return r;
    }catch(error){
      health?.record(healthStage,'ERROR',healthStage==='RENDER'?'BANDEJA_RENDER_FAILED':health.errorCode(error));
      throw error;
    }finally{
      deps.V154P.solicitudesLoading = false;
      if(deps.V154P.solicitudesQueued){
        deps.V154P.solicitudesQueued = false;
        deps.setTimeout(()=>cargarSolicitudesPortal(true), 350);
      }
    }
  }
  async function actualizarSolicitudPortal(id, estado, extra){
    const payload = {
      p_id: Number(id),
      p_estado: estado,
      p_operador: deps.window.operador?.usuario || deps.window.operador?.nombre
               || (typeof deps.operador!=='undefined' ? (deps.operador?.usuario||deps.operador?.nombre||'') : '')
               || "",
      p_monto: null,
      p_metadata: extra || {}
    };

    // Reintento ante fallos de RED ("fetch failed"/timeout/socket) — típico en la mirror con proxy
    // que pestañea. Setear el estado es IDEMPOTENTE, así que reintentar es seguro (no duplica nada).
    let r, ultimoErr;
    for(let intento = 1; intento <= 3; intento++){
      r = await deps.rpc("panel_v15_5_actualizar_solicitud_portal", payload);
      if(!r?.error){ refrescarBandejaPronto(); return r; }
      ultimoErr = r.error;
      const msg = String(r.error.message || r.error || '').toLowerCase();
      const esRed = /fetch failed|failed to fetch|network|timeout|econn|socket|load failed|networkerror/.test(msg);
      if(!esRed) break; // error real de negocio → no reintentar
      if(intento < 3){
        try{ deps.toast('Red inestable, reintentando actualización ('+intento+'/3)…','yellow'); }catch(_e){}
        await new Promise(res => deps.setTimeout(res, 600 * intento));
      }
    }

    deps.alert("Error actualizando solicitud: " + (ultimoErr?.message || JSON.stringify(ultimoErr)));
    return r;
  }


    return { globals: api, cargarSolicitudesPortal, actualizarSolicitudPortal };
  }
  return Object.freeze({ create, dependencies });
});
/* Portal: rejections. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalRejections = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["V154P","abrirModal","actualizarSolicitudPortal","alert","callDrex","supabaseClient","cargarSolicitudesPortal","cerrarModal","document","escapeHtml","localStorage","notificarUsuarioEnChat","registrarEnHistorial","toast","window"]);
  function create(deps){
const api = {};
  api._portalMotivoRechazo = function(s){
    const tipo = String(s.TIPO||s.TIPO_SOLICITUD||'').toUpperCase();
    if(tipo!=='CARGA' && tipo!=='RETIRO') return null;             // soporte/clave no declaran titular
    const est = String(s.ESTADO||'').toUpperCase();
    if(est && !/PENDIENTE|NUEVA|EN_ESPERA/.test(est)) return null;  // ya la tocó alguien
    const titular = String(s.TITULAR||s.NOMBRE_COMPLETO||'').trim();
    if(!titular) return null;                                       // sin titular no inventamos nada
    const usuario = String(s.USUARIO||'').trim();
    // En una carga el titular es el de la cuenta DESDE la que transfirió; en un retiro, el de la cuenta
    // DONDE cobra. Antes los dos decían "desde la que transferís" (docs/FLUJOS.md).
    const laCuenta = tipo==='RETIRO' ? 'de la cuenta donde cobrás' : 'de la cuenta desde la que transferís';
    // 1) Datos nuestros
    const propio = deps.window.esDatoPropioBilletera ? deps.window.esDatoPropioBilletera(titular) : null;
    if(propio) return { motivo:'DATO_PROPIO',
      texto:'El titular que pusiste ("'+titular+'") es el de NUESTRA cuenta, no el tuyo. Poné el nombre completo del titular '+laCuenta+'.' };
    // 2) Sin una sola letra → no es el nombre de una persona
    if(!/[a-záéíóúñü]/i.test(titular)) return { motivo:'SOLO_NUMEROS',
      texto:'El titular tiene que ser un NOMBRE Y APELLIDO, no números. Escribí el nombre del titular '+laCuenta+'.' };
    // 3) Puso su PROPIO USUARIO como titular. Es el caso más común de "completé cualquier cosa":
    //    "usuariobet", "maria112x1". Ningún banco tiene una cuenta a nombre de un alias de casino,
    //    así que el comprobante nunca va a coincidir y el depósito no se puede cotejar.
    if(deps.window._normNombre(titular) === deps.window._normNombre(usuario)) return { motivo:'USUARIO_COMO_TITULAR',
      texto:'Pusiste tu usuario ("'+titular+'") en vez del titular de la cuenta. Necesitamos el NOMBRE Y APELLIDO del titular '+laCuenta+', tal como figura en el banco.' };
    // 3) Reincidencia
    if(deps.window.titularYaRechazado(usuario, titular)) return { motivo:'REINCIDENTE',
      texto:'Ya te rechazamos ese mismo titular ("'+titular+'"). Poné el nombre completo real del titular de la cuenta, o escribinos por soporte.' };
    return null;
  };
  // ── Lo que lee el jugador cuando algo no sale (Juan, 26/12) ─────────────────────────────────────────────────
  // Recibía "Sin fichas para retirar (saldo ARS 0.00, confirmado x2)". Ahora: qué pidió, por qué no salió y qué revisar.
  // El Portal los reconoce por cómo empiezan ("❌ No pudimos…", "Revisamos tu usuario…") y ofrece cómo seguir: si se
  // cambia el comienzo, cambiarlo también en casoDe del Portal.
  api.nodoAvisoRechazo = function(tipo, monto, motivo){
    const t = String(tipo||'').toUpperCase(), m = Math.abs(Number(monto)||0), cuanto = m ? ' de $'+Math.round(m).toLocaleString('es-AR') : '';
    return '❌ '+(t==='RETIRO' ? 'No pudimos pagar tu retiro'+cuanto : t==='CARGA' ? 'No pudimos acreditar tu carga'+cuanto
      : /CLAVE/.test(t) ? 'No pudimos cambiar tu clave' : 'No pudimos resolver tu pedido')+'.\n'+String(motivo||'').trim();
  };
  // Con las fichas que se leyeron. '' = no se leyeron o alcanzaban: ahí no se afirma ningún número.
  api.nodoMotivoFichas = function(usuario, saldo, monto){
    const u = String(usuario||'').trim(), n = saldo===null||saldo===undefined||saldo==='' ? NaN : Math.floor(Number(saldo)), pidio = Math.abs(Number(monto)||0);
    if(!u || !Number.isFinite(n) || n < 0 || (pidio && n >= pidio)) return '';
    const num = function(v){ return Math.round(v).toLocaleString('es-AR'); };
    const min = Number(deps.window.nodoMinimoRetiro ? deps.window.nodoMinimoRetiro() : 0) || 0;
    const tiene = 'Revisamos tu usuario '+u+' y tiene '+num(n)+(n===1 ? ' ficha' : ' fichas');
    if(min && n >= min) return tiene+': menos de lo que pediste. Podés pedir desde $'+num(min)+' hasta esa cantidad.';
    return tiene+'.'+(min ? ' El retiro mínimo es de $'+num(min)+'.' : '')+' Si en el juego entraste con otro usuario, las fichas están en ese.';
  };
  // Las fichas de un retiro abierto, si se leyeron hace poco.
  function _fichasLeidas(usuario){
    const c = (deps.window._retiroSaldoCheck||{})[String(usuario||'').toLowerCase()];
    return c && c.confiable && typeof c.saldo==='number' && Date.now()-Number(c.ts||0) < 10*60*1000 ? c.saldo : null;
  }
  // Interruptor de apagado. Esto rechaza SOLO y le escribe al cliente: si alguna vez se equivoca,
  // tiene que poder frenarse en el momento y no esperar a una release.
  //   apagar  → window.autoRechazoPortal(false)      (queda apagado también al reiniciar)
  //   prender → window.autoRechazoPortal(true)
  api.autoRechazoPortal = function(on){
    try{ deps.localStorage.setItem('nodo_auto_rechazo', on===false?'0':'1'); }catch(_e){}
    deps.toast(on===false?'⛔ Auto-rechazo APAGADO':'✅ Auto-rechazo prendido', on===false?'yellow':'green');
  };
  function _autoRechazoActivo(){ try{ return deps.localStorage.getItem('nodo_auto_rechazo')!=='0'; }catch(_e){ return true; } }

  async function _portalAutoRechazar(lista){
    if(!_autoRechazoActivo()) return;
    if(!Array.isArray(lista) || !lista.length) return;
    // Sin billeteras cargadas no se puede decidir el criterio 1 → no rechazamos nada a ciegas.
    if(!(deps.window.billeteras||[]).length) return;
    for(const s of lista){
      let r=null; try{ r=deps.window._portalMotivoRechazo(s); }catch(_e){ continue; }
      if(!r) continue;
      const id = s.ID||s.SOLICITUD_ID; if(!id) continue;
      if(deps.window.__autoRechDone && deps.window.__autoRechDone[String(id)]) continue;
      deps.window.__autoRechDone = deps.window.__autoRechDone || {};
      deps.window.__autoRechDone[String(id)] = true;
      const titular = String(s.TITULAR||s.NOMBRE_COMPLETO||'').trim();
      try{
        await deps.actualizarSolicitudPortal(String(id), 'RECHAZADA', {
          etapa:'AUTO_RECHAZO', motivo_rechazo:r.motivo, observacion:r.texto, motivo:r.texto, operador:'AUTO'
        });
        deps.window.marcarTitularRechazado(s.USUARIO, titular, r.motivo);
        s.ESTADO='RECHAZADA';
        // Iba a notificarUsuarioEnChat, que escribe en la generación de chat que el portal ya no
        // lee: el mensaje moría ahí. Además se llamaba con cuatro argumentos a una función de dos,
        // así que el id y 'RECHAZADA' nunca se usaron — señal de que nadie lo había revisado.
        // Si no tiene conversación se le abre una (Juan, 2/11): antes se frenaba por D-92 y el
        // motivo del rechazo no le llegaba.
        try{ await deps.window.avisarJugadorEnChat(s.USUARIO, api.nodoAvisoRechazo(s.TIPO||s.TIPO_SOLICITUD, s.MONTO_DECLARADO||s.MONTO, r.texto), { crearSiNoHay:false }); }catch(_e){}
        // Detalle completo: por qué se rechazó, qué había declarado y qué se le respondió. Sin esto
        // el historial dice "RECHAZADA" y nadie puede reconstruir el caso cuando el cliente vuelve.
        try{ await deps.registrarEnHistorial({ usuario:s.USUARIO, tipo:String(s.TIPO||'CARGA'), monto:Number(s.MONTO_DECLARADO||0),
          origen:'PORTAL', estado:'RECHAZADA', solicitud_id:id,
          notas:'AUTO-RECHAZO · '+r.motivo
            + ' · titular declarado: "'+titular+'"'
            + (s.TELEFONO?(' · tel '+s.TELEFONO):'')
            + (s.DESTINO?(' · destino '+s.DESTINO):'')
            + ' · se le respondió: '+String(r.texto||'').slice(0,140)
        }); }catch(_e){}
        try{ deps.toast('⛔ Auto-rechazo · '+s.USUARIO+' · '+r.motivo,'yellow'); }catch(_e){}
        console.warn('[auto-rechazo] #'+id+' '+s.USUARIO+' · '+r.motivo+' · titular: "'+titular+'"');
      }catch(e){ console.warn('[auto-rechazo] falló #'+id, e); }
    }
  }
  api._portalAutoRechazar = _portalAutoRechazar;

  // ── "Ya se la cargué" ───────────────────────────────────────────────────────
  // Medido en 30 días: 124 solicitudes rechazadas con el motivo escrito a mano como "CARGADO",
  // "YA FUE CARGADO", "FICHAS CARGADAS", "YA SE TE CARGO", "CARGADAS", "FUE CARGADO RECIEN".
  // Seis formas de decir lo mismo. Eso NO es un rechazo: el operador ya le cargó y usa
  // "Rechazar" para sacarla de la bandeja. El jugador queda viendo "Rechazada" en rojo con la
  // plata adentro, y encima el motivo suena a que hizo algo mal.
  //
  // Esto la cierra como ACREDITADA —que es lo que pasó— y le avisa en consecuencia.
  // ── Cotejo de una carga cerrada como "ya cargada" (Juan, 18/11) ─────────────────────────────────
  // Cerrar así no cargaba nada ni dejaba rastro: 9 de 12 de los últimos días no tenían ninguna fila en el
  // historial de NODO y "desaparecían". Criterio de Juan: simple — mismo usuario, mismo monto, mismo horario.
  // Los movimientos no tienen id: la hora con segundos ES su identidad. Ante la duda no se ata nada: se dice
  // "no se pudo extraer más información" y decide el operador.
  //   · Historial de NODO: cargas OK del usuario por ese monto desde 2 h antes del pedido.
  //   · AdminOnline "Movimientos de crédito": "Deposito de un jugador" DONE por ese monto a ese alias.
  //   · Se enganchan por horario: una fila de NODO y un movimiento de AdminOnline a menos de 3 minutos
  //     son la misma carga. La plata (Chunior / Mercado Pago) se muestra si la fila de NODO la tiene atada.
  const YA_CARGADA_VENTANA_MS = 180000;
  api._yaCargadaCotejo = async function(s, id){
    const usuario = String((s&&(s.USUARIO||s.USUARIO_JUGADOR))||'').trim();
    const monto = Math.round(Number((s&&(s.MONTO_REAL||s.MONTO_DECLARADO||s.MONTO))||0));
    const pedidoMs = Date.parse((s&&(s.FECHA_CREACION||s.CREATED_AT||s.created_at))||'') || (Date.now() - 24*3600000);
    const desdeMs = pedidoMs - 2*3600000;
    const out = { usuario, monto, decision:'sin_informacion', motivo:'', nodo:null, agentes:null, repetidoDe:null,
      candidatos:[], historialError:false, agentesEstado:'sin_revisar', yaUsados:[] };
    let filasNodo = [], usadas = [];
    try{
      const pat = usuario.replace(/[\\%_]/g, function(c){ return '\\'+c; });
      const r = await deps.supabaseClient.from('historial_ops')
        .select('id,created_at,monto,origen,estado,solicitud_id,notas,chunior_movimiento_id,mp_movimiento_id').ilike('usuario', pat).eq('tipo','CARGA')
        .gte('created_at', new Date(desdeMs).toISOString()).order('created_at',{ascending:true}).limit(60);
      if(r.error || !Array.isArray(r.data)) out.historialError = true;
      else{
        filasNodo = r.data.filter(function(h){ return h.estado === 'OK' && Math.round(Number(h.monto)||0) === monto; });
        // Movimientos de AdminOnline ya usados para cerrar otro pedido: su hora quedó escrita en las notas.
        usadas = r.data.map(function(h){ const m = String(h.notas||'').match(/AdminOnline (\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2})/); return m ? m[1] : null; }).filter(Boolean);
      }
    }catch(_e){ out.historialError = true; }
    let movs = [];
    try{
      if(typeof deps.callDrex === 'function' && deps.window.ctrlElectron){
        // Sólo la PRIMERA página (Juan, 21/11: "revisa como 4 páginas al reverendo pedo; si se marca como ya
        // cargado es actual, si no está en la página 1 se desestima"). Donde hay filtro por alias (AdminOnline)
        // esa página es la de ese jugador; si el filtro no anda, la primera página del informe general.
        const pedir = function(filtrar){ return deps.callDrex('leerMovimientosCredito',
          { desdeMs: desdeMs, alias: usuario, filtrarAlias: filtrar, maxPaginas: 1 }); };
        let m = await pedir(true);
        if(m && m.ok === false && m.motivo === 'SIN_FILTRO') m = await pedir(false);
        if(m && m.ok){
          movs = (m.filas||[]).filter(function(f){ return /dep[oó]sito de un jugador/i.test(f.tipo) && /DONE/i.test(f.estado)
            && Math.round(f.cantidad) === monto && String(f.alias||'').toLowerCase() === usuario.toLowerCase(); });
          // La página 1 es toda la revisión: lo que no está ahí no cuenta como "ya cargada".
          out.agentesEstado = 'leido';
        }else out.agentesEstado = (m && m.needsLogin) ? 'sin_sesion' : 'no_se_pudo';
      }
    }catch(e){ out.agentesEstado = /no permitido|not a function|desconocid/i.test(String(e&&e.message||'')) ? 'no_disponible' : 'no_se_pudo'; }
    const leidoAg = out.agentesEstado === 'leido' || out.agentesEstado === 'incompleto';
    const cerca = function(ms1, ms2){ return Number.isFinite(ms1) && Number.isFinite(ms2) && Math.abs(ms1 - ms2) <= YA_CARGADA_VENTANA_MS; };
    const msNodo = function(h){ return Date.parse(h.created_at); };
    const movDe = function(h){ return movs.filter(function(f){ return cerca(f.ms, msNodo(h)); }); };
    if(out.historialError){ out.motivo = 'no se pudo leer el historial de NODO'; return out; }
    const libres = filasNodo.filter(function(h){ return !h.solicitud_id || String(h.solicitud_id) === String(id); });
    const atadas = filasNodo.filter(function(h){ return h.solicitud_id && String(h.solicitud_id) !== String(id); });
    if(libres.length > 1){
      out.decision = 'ambiguo'; out.candidatos = libres;
      out.motivo = 'hay '+libres.length+' cargas iguales en NODO sin pedido; no se puede saber cuál es';
      return out;
    }
    if(libres.length === 1){
      out.nodo = libres[0];
      const ag = movDe(libres[0]);
      if(ag.length === 1) out.agentes = ag[0];
      out.decision = ag.length === 1 ? 'nodo_y_agentes' : 'solo_nodo';
      if(ag.length > 1) out.motivo = 'en AdminOnline hay '+ag.length+' movimientos a esa hora';
      return out;
    }
    // Ninguna libre en NODO: lo que esté en AdminOnline y no se explique por otra fila de NODO ni por otro cierre.
    const libresAg = movs.filter(function(f){
      return !atadas.some(function(h){ return cerca(f.ms, msNodo(h)); }) && usadas.indexOf(f.fecha) < 0;
    });
    out.yaUsados = movs.filter(function(f){ return usadas.indexOf(f.fecha) >= 0; });
    if(libresAg.length === 1){ out.agentes = libresAg[0]; out.decision = 'solo_agentes'; return out; }
    if(libresAg.length > 1){
      out.decision = 'ambiguo'; out.candidatos = libresAg;
      out.motivo = 'hay '+libresAg.length+' cargas iguales en AdminOnline; no se puede saber cuál es';
      return out;
    }
    if(atadas.length){ out.repetidoDe = atadas[atadas.length-1]; out.decision = 'repetido'; return out; }
    if(!leidoAg){ out.decision = 'sin_informacion'; out.motivo = 'no está en NODO y no se pudo revisar AdminOnline'; return out; }
    out.decision = out.agentesEstado === 'incompleto' ? 'sin_informacion' : 'sin_rastro';
    if(out.agentesEstado === 'incompleto') out.motivo = 'no está en NODO y en AdminOnline hay más movimientos de los que se pudieron revisar';
    return out;
  };
  api._yaCargadaCotejoHtml = function(c){
    const E = deps.escapeHtml, plata = function(n){ return '$' + Math.abs(Number(n||0)).toLocaleString('es-AR'); };
    const hora = function(v){ try{ return new Date(v).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}); }catch(_e){ return String(v||''); } };
    const linea = function(ok, txt){ return '<div style="margin:3px 0;color:'+(ok===true?'#86efac':ok===false?'#fca5a5':'#fde68a')+'">'+(ok===true?'✔ ':ok===false?'✖ ':'⚠ ')+txt+'</div>'; };
    const agTxt = { no_disponible:'esta versión o este casino no tiene ese informe', sin_sesion:'la sesión de AdminOnline está cerrada',
      no_se_pudo:'no se pudo leer Movimientos de crédito', sin_revisar:'sólo se revisa desde la aplicación de escritorio',
      incompleto:'hay más movimientos de los que se pudieron revisar', leido:'' };
    let h = '';
    if(c.nodo) h += linea(true, 'NODO: cargada '+E(plata(c.nodo.monto))+' el '+E(hora(c.nodo.created_at))+(c.nodo.solicitud_id?'':' · sin pedido: se ata a éste'));
    if(c.agentes) h += linea(true, 'AdminOnline: '+E(plata(c.agentes.cantidad))+' a '+E(c.agentes.alias)+' el '+E(c.agentes.fecha)+(c.nodo?' · misma hora que en NODO':''));
    if(c.nodo && !c.agentes) h += linea(null, 'AdminOnline: no se pudo extraer más información'+(c.motivo?' ('+E(c.motivo)+')':agTxt[c.agentesEstado]?' ('+E(agTxt[c.agentesEstado])+')':' (no aparece a esa hora)')+'.');
    if(c.nodo){
      const plataTxt = c.nodo.chunior_movimiento_id ? 'movimiento de Chunior #'+c.nodo.chunior_movimiento_id
        : c.nodo.mp_movimiento_id ? 'movimiento de Mercado Pago #'+c.nodo.mp_movimiento_id : '';
      h += plataTxt ? linea(true, 'La plata: '+E(plataTxt)+'.') : linea(null, 'La plata: no se pudo extraer más información (cotejala con el botón Cotejo).');
    }
    if(c.decision === 'repetido') h += linea(null, 'Pedido repetido: esa carga ya se hizo con el pedido #'+E(String(c.repetidoDe.solicitud_id))+' el '+E(hora(c.repetidoDe.created_at))+'. Al cerrar no se suma otra.');
    if(c.decision === 'ambiguo'){
      h += linea(null, 'No se pudo extraer más información: '+E(c.motivo)+'.');
      h += '<div style="margin:2px 0 4px 18px;color:#c9d1d9">'+c.candidatos.map(function(x){ return E(x.fecha || hora(x.created_at)); }).join(' · ')+'</div>';
      h += '<div style="color:#fde68a">No se ata ninguna: si la cerrás, queda "sin comprobar" con estas horas anotadas.</div>';
    }
    if(c.decision === 'sin_rastro') h += linea(false, 'No está en NODO ni en los últimos movimientos de AdminOnline. Si la cerrás, queda "sin comprobar".');
    if(c.decision === 'sin_informacion') h += linea(null, 'No se pudo extraer más información: '+E(c.motivo || agTxt[c.agentesEstado] || 'sin datos')+'. Si la cerrás, queda "sin comprobar".');
    if(c.yaUsados && c.yaUsados.length) h += '<div style="color:#8b949e;font-size:11px">Ya usadas para cerrar otro pedido: '+c.yaUsados.map(function(x){ return E(x.fecha); }).join(' · ')+'</div>';
    return h;
  };

  api.v154pYaCargada = function(id){
    const s = (deps.V154P.solicitudes||[]).find(function(x){ return String(x.ID||x.SOLICITUD_ID||0)===String(id); });
    // Sólo cargas: un retiro no se "carga" (docs/FLUJOS.md). Cerrarlo así lo dejaba ACREDITADO y le
    // decía al jugador "Tu carga ya está acreditada".
    if(String((s&&(s.TIPO||s.TIPO_SOLICITUD))||'').toUpperCase()==='RETIRO'){
      try{ deps.toast('Eso es sólo para cargas. Un retiro se aprueba o se rechaza.','yellow'); }catch(_e){}
      return;
    }
    const usuario = String((s&&(s.USUARIO||s.USUARIO_JUGADOR))||'').trim();
    const monto = Number((s&&(s.MONTO_REAL||s.MONTO_DECLARADO||s.MONTO))||0);

    deps.abrirModal("Marcar como ya cargada · #"+id,
      '<div style="padding:9px 11px;border-radius:9px;background:rgba(34,197,94,.10);border:1px solid rgba(34,197,94,.4);color:#bbf7d0;font-size:12.5px;margin-bottom:10px">'
      + 'Se cierra como <b>acreditada</b>, no como rechazo. '
      + (usuario ? ('A <b>'+deps.escapeHtml(usuario)+'</b> le va a figurar la carga confirmada.') : '')
      + '</div>'
      + '<div style="color:#c0cad8;font-size:12px;margin-bottom:10px">Usala cuando ya le cargaste las fichas por otro lado '
      + '(a mano, por el chat) y esta solicitud quedó dando vueltas. <b>No carga nada:</b> sólo cierra la solicitud.</div>'
      + '<div id="v154pYaCargCotejo" style="padding:8px 10px;border-radius:8px;background:#0d1117;border:1px solid #30363d;font-size:12px;margin-bottom:10px">🔎 Buscando la carga en el historial de NODO y en AdminOnline…</div>'
      + '<label>Aclaración <span style="color:#8b949e;font-weight:400">· opcional, la ve el jugador</span></label>'
      + '<textarea id="v154pYaCargObs" placeholder="Ej: te la cargué a mano recién"></textarea>',
      async function(){
        const obs = ((deps.document.getElementById("v154pYaCargObs")||{}).value||"").trim();
        const c = cotejo ? await cotejo : null;   // si todavía estaba buscando, se espera
        deps.cerrarModal();
        try{
          await deps.actualizarSolicitudPortal(id, "ACREDITADA", {
            etapa: "YA_CARGADA_MANUAL",
            cerrada_como: "YA_CARGADA",
            obs: obs || null,
            operador: (deps.window.operador && (deps.window.operador.usuario||deps.window.operador.nombre)) || 'panel',
            cotejo_ya_cargada: c ? { decision: c.decision, motivo: c.motivo || null, historial_id: c.nodo ? c.nodo.id : null,
              repetido_de: c.repetidoDe ? c.repetidoDe.solicitud_id : null, adminonline_fecha: c.agentes ? c.agentes.fecha : null } : { decision:'sin_informacion' }
          });
          // Que no desaparezca del historial: se ata la carga encontrada o se anota una fila. Nada se suma dos veces:
          // un pedido repetido no anota nada, y lo dudoso queda "sin comprobar" (se ve, no suma).
          try{
            const d = c ? c.decision : 'sin_informacion';
            if((d === 'nodo_y_agentes' || d === 'solo_nodo') && !c.nodo.solicitud_id){
              await deps.supabaseClient.from('historial_ops').update({ solicitud_id: Number(id) }).eq('id', c.nodo.id);
            }else if(d === 'solo_agentes' && typeof deps.registrarEnHistorial === 'function'){
              await deps.registrarEnHistorial({ usuario, tipo:'CARGA', monto, origen:'YA_CARGADA', solicitud_id:Number(id), estado:'OK',
                notas:'Cargada por fuera de NODO · AdminOnline '+c.agentes.fecha+' · pedido #'+id+(obs ? ' · '+obs : '') });
            }else if((d === 'ambiguo' || d === 'sin_rastro' || d === 'sin_informacion') && typeof deps.registrarEnHistorial === 'function'){
              const det = d === 'ambiguo' ? ('No se pudo extraer más información: '+c.motivo+' ('+c.candidatos.map(function(x){ return x.fecha || x.created_at; }).join(', ')+')')
                : d === 'sin_rastro' ? 'Cerrada como ya cargada sin encontrarla en NODO ni en AdminOnline'
                : 'No se pudo extraer más información'+(c && c.motivo ? ': '+c.motivo : '');
              await deps.registrarEnHistorial({ usuario, tipo:'CARGA', monto, origen:'YA_CARGADA', solicitud_id:Number(id), estado:'SIN_COMPROBAR',
                notas: det+' · pedido #'+id+(obs ? ' · '+obs : '') });
            }
          }catch(e){ deps.toast("#"+id+" se cerró, pero no se pudo anotar en el historial: "+(e.message||e), "yellow"); }
          // El aviso iba por notificarUsuarioEnChat, que escribe en chat_sesiones / chat_mensajes —
          // la generación de chat que el portal YA NO LEE. El mensaje se guardaba y moría ahí: ni
          // le llegaba al jugador ni quedaba a la vista de nadie. Era el mismo agujero del cambio
          // de clave (12/09), que se tapó sólo para la clave y quedó anotado en D-92.
          //
          // avisarJugadorEnChat sí va al hilo que el portal lee, y manda el push. crearSiNoHay en
          // true porque esto es un mensaje que el operador decidió mandar: si el jugador no tiene
          // conversación abierta, se le abre. (Lo que D-92 evitaba era hacer esto en los avisos
          // AUTOMÁTICOS, que llenarían la bandeja; éste lo dispara una persona a propósito.)
          let avisado = null;
          if(usuario){
            try{
              avisado = await deps.window.avisarJugadorEnChat(usuario,
                "✅ Tu carga" + (monto ? (" de $" + monto.toLocaleString("es-AR")) : "") + " ya está acreditada."
                + (obs ? ("\n📝 " + obs) : "")
                + "\nRevisá tu saldo. Si no la ves, escribinos por acá.",
                { crearSiNoHay: true });
            }catch(e){ avisado = { ok:false, error: e.message || String(e) }; }
          }
          // Si el aviso no salió, el operador tiene que enterarse ACÁ. Antes se lo tragaba un catch
          // vacío y la solicitud se cerraba igual, con el jugador sin saber nada.
          if(usuario && !(avisado && avisado.ok)){
            deps.toast("#"+id+" se cerró, pero NO se le pudo avisar a "+usuario+". Escribile por el chat.", "yellow");
          }else{
            deps.toast("✔ #"+id+" cerrada como ya cargada", "green");
          }
        }catch(e){
          deps.toast("No se pudo cerrar: "+(e.message||e), "red");
        }
      }, "Cerrar como cargada");
    const cotejo = api._yaCargadaCotejo(s, id).then(function(c){
      const box = deps.document.getElementById('v154pYaCargCotejo');
      if(box) box.innerHTML = api._yaCargadaCotejoHtml(c);
      return c;
    }).catch(function(){ return null; });
  };

  // Rechazar con un motivo ya elegido (los motivos rápidos del cartel nuevo de Aprobar). Es lo mismo que el
  // botón "Rechazar" del cartel de rechazo, y avisa si no se pudo: antes, si la base no contestaba, igual
  // decía "Solicitud rechazada" y le avisaba al jugador. → { ok }
  api.v154pRechazarConMotivo = async function(id, motivo){
    const s = (deps.V154P.solicitudes||[]).find(function(x){ return String(x.ID||x.SOLICITUD_ID||0)===String(id); });
    const m = String(motivo||'').trim() || "No pudimos procesar tu solicitud. Escribinos por el chat y lo resolvemos.";
    let r = null;
    try{ r = await deps.actualizarSolicitudPortal(id, "RECHAZADA", {etapa:"RECHAZADA_PANEL", motivo:m}); }
    catch(e){ r = { error: e }; }
    if(r && r.error){
      try{ console.warn('[rechazo]', r.error); }catch(_e){}
      deps.toast("No se pudo rechazar. Probá de nuevo.","red");
      return { ok:false };
    }
    const usuario = s&&(s.USUARIO||s.USUARIO_JUGADOR||"");
    try{ if(usuario) await deps.notificarUsuarioEnChat(usuario, api.nodoAvisoRechazo(s.TIPO||s.TIPO_SOLICITUD, s.MONTO_DECLARADO||s.MONTO, m)); }catch(_e){}
    deps.toast("Solicitud rechazada","red");
    try{ await deps.cargarSolicitudesPortal(true); }catch(_e){}
    return { ok:true };
  };

  api.v154pRechazarSolicitud = function(id){
    const s = (deps.V154P.solicitudes||[]).find(function(x){ return String(x.ID||x.SOLICITUD_ID||0)===String(id); });
    // Motivos rápidos: el usuario los VE en el portal (pantalla Estado), así que tienen que servirle.
    // El textarea arranca VACÍO (antes venía precargado "Rechazada desde panel" → todos veían ese texto inútil).
    // Cada tipo con SUS motivos: un retiro no tiene transferencia ni comprobante del jugador (pide la cuenta
    // donde cobra), así que "no nos llegó tu transferencia" no tiene sentido ahí (docs/FLUJOS.md).
    const _esRetiro = String((s&&(s.TIPO||s.TIPO_SOLICITUD))||'').toUpperCase()==='RETIRO';
    const _rap = _esRetiro ? [
      api.nodoMotivoFichas(s.USUARIO, _fichasLeidas(s.USUARIO), s.MONTO_DECLARADO||s.MONTO) || "Las fichas de tu usuario no alcanzan para ese monto.",
      "El titular de la cuenta donde cobrás no coincide. Escribinos por el chat.",
      "La cuenta de cobro (alias o CBU) no es válida. Revisala y volvé a pedir el retiro.",
      "No pudimos procesar el retiro ahora. Escribinos por el chat y lo resolvemos."
    ] : [
      "No nos llegó tu transferencia. Revisá el comprobante y volvé a intentar.",
      "El comprobante no coincide con el monto o la cuenta.",
      "Comprobante repetido / ya usado.",
      "Los datos del titular no coinciden. Escribinos por el chat."
    ];
    const _rapHtml = _rap.map(function(t, i){
      return '<button type="button" class="mini-btn" style="margin:2px;font-size:11px" data-t="'+deps.escapeHtml(t)+'" onclick="var e=document.getElementById(\'v154pRechObs\'); if(e) e.value=this.getAttribute(\'data-t\');">'+deps.escapeHtml(_esRetiro && !i ? 'Las fichas no alcanzan' : t.split(".")[0])+'</button>';
    }).join("");
    // Bloquear el titular a mano. El auto-rechazo cubre sólo criterios DUROS (datos nuestros, sin
    // letras, el propio usuario, reincidencia). Todo lo demás —"asdasd", un nombre inventado, el
    // apodo del cliente— lo tiene que ver un operador, y hasta ahora no tenía cómo dejarlo
    // bloqueado: lo rechazaba y el cliente lo volvía a mandar igual.
    const _tit = String((s&&(s.TITULAR||s.NOMBRE_COMPLETO))||'').trim();
    const _usr = String((s&&s.USUARIO)||'').trim();
    const _yaBloq = (_tit && deps.window.titularYaRechazado) ? deps.window.titularYaRechazado(_usr,_tit) : false;
    const _bloqHtml = _tit
      ? ('<label style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;padding-top:9px;border-top:1px solid #30363d;font-size:12px;cursor:pointer;color:#e6edf3">'
         + '<input type="checkbox" id="v154pBloqTitular" '+(_yaBloq?'checked disabled':'')+' style="width:16px;height:16px;margin-top:1px;flex-shrink:0">'
         + '<span>Bloquear el titular <b>"'+deps.escapeHtml(_tit)+'"</b> para <b>'+deps.escapeHtml(_usr)+'</b>'
         + '<div style="color:#8b949e;font-size:11px;margin-top:1px">'
         + (_yaBloq ? 'Ya está bloqueado — si lo vuelve a mandar, se le rechaza solo.'
                    : 'Si lo vuelve a mandar igual, se le rechaza solo y no te llega.')+'</div></span></label>')
      : '';
    let _sinMotivo = false;
    deps.abrirModal("Rechazar solicitud #"+id,
      // Si ya se la cargó, esto NO es un rechazo. Sale del rechazo y la cierra bien. SÓLO en cargas: en un
      // retiro lo cerraba como ACREDITADA y le decía al jugador "Tu carga ya está acreditada" (docs/FLUJOS.md).
      (_esRetiro ? '' :
      '<div style="padding:8px 10px;border-radius:9px;background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.35);margin-bottom:10px;font-size:12.5px;color:#bbf7d0;display:flex;align-items:center;gap:10px;flex-wrap:wrap">'+
      '<span>¿Ya se la cargaste por otro lado?</span>'+
      '<button type="button" class="mini-btn green" style="font-size:11.5px" onclick="cerrarModal();v154pYaCargada(\''+id+'\')">✅ Ya se la cargué</button>'+
      '</div>')+
      '<label>Motivo (se envía al usuario y lo ve en el portal)</label>'+

      '<textarea id="v154pRechObs" placeholder="Explicale al usuario por qué se rechaza (lo va a ver en su portal)"></textarea>'+
      '<div style="margin-top:6px;font-size:11px;color:#93a3b8">Motivos rápidos (tocá para usar):</div>'+
      '<div style="display:flex;flex-wrap:wrap;gap:2px;margin-top:3px">'+_rapHtml+'</div>'+
      _bloqHtml,
      async function(){
        const escrito = ((deps.document.getElementById("v154pRechObs")||{}).value||"").trim();
        // Uno de cada cinco rechazos salía sin explicación: el jugador no sabe qué hacer y vuelve a escribir. Se le
        // recuerda una vez; si igual no hay motivo, se rechaza.
        if(!escrito && !_sinMotivo){
          _sinMotivo = true;
          deps.toast("Tocá un motivo: sin eso el jugador no sabe qué hacer y vuelve a preguntar. Si no hay, tocá Rechazar de nuevo.","yellow");
          return;
        }
        const motivo = escrito || "No pudimos procesar tu solicitud. Escribinos por el chat y lo resolvemos.";
        // Se lee ANTES de cerrar el modal: después el checkbox ya no existe en el DOM.
        const _bloq = !!(deps.document.getElementById("v154pBloqTitular") && deps.document.getElementById("v154pBloqTitular").checked);
        deps.cerrarModal();
        try{
          const r = await api.v154pRechazarConMotivo(id, motivo);
          const usuario = s&&(s.USUARIO||s.USUARIO_JUGADOR||"");
          if(r.ok && _bloq && _tit && deps.window.marcarTitularRechazado){
            deps.window.marcarTitularRechazado(usuario, _tit, 'BLOQUEADO_POR_OPERADOR');
            try{ deps.toast('🚫 Titular "'+_tit+'" bloqueado para '+usuario,'yellow'); }catch(_e){}
          }
        }catch(e){ deps.alert(e.message||"Error al rechazar"); }
      }, "Rechazar");
  };

  api.clasificarRechazo = function(s){
    if(!s) return null;
    const est = String(s.ESTADO || s.estado || '').toUpperCase();
    const esRech = /RECHAZ|CANCEL/.test(est);
    const esErr  = /ERROR/.test(est);
    if(!esRech && !esErr) return null;

    let meta = s.METADATA !== undefined ? s.METADATA : (s.metadata || {});
    if(typeof meta === 'string'){ try{ meta = JSON.parse(meta); }catch(_e){ meta = {}; } }
    const notas = String((s._raw && s._raw.notas) || s.notas || '');
    const observacion = String(meta.observacion || meta.motivo || meta.motivo_rechazo || s.observacion || '').trim();
    const etapa = String(meta.etapa || '').toUpperCase();
    const mot = String(meta.motivo_rechazo || meta.motivo || '').toUpperCase();

    // 0) La canceló EL JUGADOR desde el portal. No es un rechazo nuestro y no hay nada que
    //    revisar: hasta ahora caía en el caso genérico y se pintaba en rojo como 'Rechazada',
    //    o directamente desaparecía de la bandeja sin dejar ninguna explicación de por qué.
    if(String(meta.cancelada_por || '').toUpperCase() === 'JUGADOR'){
      let cuando = '';
      try{ if(meta.cancelada_at) cuando = new Date(meta.cancelada_at).toLocaleString('es-AR'); }catch(_e){}
      return {
        esRechazo: true, esAuto: false, categoria: 'CANCELADA_JUGADOR', codigo: 'CANCELADA_JUGADOR',
        badge: 'La canceló el jugador',
        titulo: 'Cancelada por el jugador desde el portal',
        icono: '🚫', color: '#94a3b8', bg: 'rgba(148,163,184,0.15)',
        mensajeCliente: 'La cancelaste vos desde el portal' + (cuando ? (' el ' + cuando) : '') + '.',
        etapa: etapa || 'CANCELADA_PORTAL',
        accionSugerida: 'No hay nada que hacer: la dio de baja la persona antes de que nadie la tomara. Si vuelve a mandarla, va a entrar como una solicitud nueva.'
      };
    }

    // 1) Auto-rechazos de titular duro
    if(/AUTO_RECHAZO/.test(etapa) || /AUTO-RECHAZO/.test(notas) || /DATO_PROPIO|SOLO_NUMEROS|USUARIO_COMO_TITULAR|REINCIDENTE/.test(mot)){
      if(/DATO_PROPIO/.test(mot) || /DATO_PROPIO/.test(notas)){
        return {
          esRechazo: true, esAuto: true, categoria: 'AUTO_RECHAZO', codigo: 'DATO_PROPIO',
          badge: 'Titular propio',
          titulo: 'Auto-rechazo: Titular propio de nuestra cuenta',
          icono: '⛔', color: '#ef4444', bg: 'rgba(239,68,68,0.15)',
          mensajeCliente: observacion || 'El titular que pusiste es el de NUESTRA cuenta, no el tuyo. Poné el nombre completo del titular de la cuenta desde la que transferís.',
          etapa: etapa || 'AUTO_RECHAZO',
          accionSugerida: 'El usuario copió los datos de nuestra billetera en vez de la suya. Explicarle por chat que declare el titular de su propio banco.'
        };
      }
      if(/SOLO_NUMEROS/.test(mot) || /SOLO_NUMEROS/.test(notas)){
        return {
          esRechazo: true, esAuto: true, categoria: 'AUTO_RECHAZO', codigo: 'SOLO_NUMEROS',
          badge: 'Solo números',
          titulo: 'Auto-rechazo: Titular sin letras (números/DNI)',
          icono: '⛔', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)',
          mensajeCliente: observacion || 'El titular tiene que ser un NOMBRE Y APELLIDO, no números. Escribí el nombre del titular de la cuenta desde la que transferís.',
          etapa: etapa || 'AUTO_RECHAZO',
          accionSugerida: 'El cliente puso un DNI o CBU en el campo titular. Indicarle que declare nombre y apellido.'
        };
      }
      if(/USUARIO_COMO_TITULAR/.test(mot) || /USUARIO_COMO_TITULAR/.test(notas)){
        return {
          esRechazo: true, esAuto: true, categoria: 'AUTO_RECHAZO', codigo: 'USUARIO_COMO_TITULAR',
          badge: 'Usuario como titular',
          titulo: 'Auto-rechazo: Puso su usuario de casino como titular',
          icono: '⛔', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)',
          mensajeCliente: observacion || 'Pusiste tu usuario en vez del titular de la cuenta. Necesitamos el NOMBRE Y APELLIDO de la persona desde cuya cuenta transferís.',
          etapa: etapa || 'AUTO_RECHAZO',
          accionSugerida: 'Ningún banco emite a nombre de alias de casino. Pedirle el titular real de la cuenta bancaria emisora.'
        };
      }
      if(/REINCIDENTE/.test(mot) || /REINCIDENTE/.test(notas)){
        return {
          esRechazo: true, esAuto: true, categoria: 'AUTO_RECHAZO', codigo: 'REINCIDENTE',
          badge: 'Titular reincidente',
          titulo: 'Auto-rechazo: Titular ya rechazado previamente',
          icono: '⛔', color: '#dc2626', bg: 'rgba(220,38,38,0.18)',
          mensajeCliente: observacion || 'Ya te rechazamos ese mismo titular. Poné el nombre completo real del titular de la cuenta, o escribinos por soporte.',
          etapa: etapa || 'AUTO_RECHAZO',
          accionSugerida: 'El usuario insiste con un titular rechazado. Revisar su historial o contactarlo por chat.'
        };
      }
    }

    // 2) Bloqueado por operador
    if(/BLOQUEADO_POR_OPERADOR|TITULAR_BLOQUEADO/.test(mot) || /BLOQUEADO_POR_OPERADOR/.test(notas)){
      return {
        esRechazo: true, esAuto: false, categoria: 'OPERADOR', codigo: 'TITULAR_BLOQUEADO',
        badge: 'Titular bloqueado',
        titulo: 'Rechazo operador: Titular bloqueado manualmente',
        icono: '🚫', color: '#b91c1c', bg: 'rgba(185,28,28,0.18)',
        mensajeCliente: observacion || 'Titular no habilitado para operar.',
        etapa: etapa || 'RECHAZADA_PANEL',
        accionSugerida: 'Un operador bloqueó este titular para este jugador. Si acredita identidad con DNI, se puede desbloquear.'
      };
    }

    // 3) Motivos clásicos de operador en panel
    const obsNorm = observacion.toLowerCase();
    if(obsNorm.includes('no nos llegó') || obsNorm.includes('no llego') || obsNorm.includes('transferencia')){
      return {
        esRechazo: true, esAuto: false, categoria: 'OPERADOR', codigo: 'SIN_TRANSFERENCIA',
        badge: 'No llegó transferencia',
        titulo: 'Rechazo operador: Transferencia no acreditada en banco',
        icono: '❌', color: '#f87171', bg: 'rgba(248,113,113,0.15)',
        mensajeCliente: observacion,
        etapa: etapa || 'RECHAZADA_PANEL',
        accionSugerida: 'Revisar extracto bancario de la billetera receptora o solicitar comprobante con número de operación.'
      };
    }
    if(obsNorm.includes('no coincide') || obsNorm.includes('monto o la cuenta')){
      return {
        esRechazo: true, esAuto: false, categoria: 'OPERADOR', codigo: 'COMPROBANTE_NO_COINCIDE',
        badge: 'Comprobante no coincide',
        titulo: 'Rechazo operador: Comprobante no coincide con monto o cuenta',
        icono: '❌', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)',
        mensajeCliente: observacion,
        etapa: etapa || 'RECHAZADA_PANEL',
        accionSugerida: 'El comprobante enviado difiere en importe o cuenta con lo declarado en la solicitud.'
      };
    }
    if(obsNorm.includes('repetido') || obsNorm.includes('ya usado')){
      return {
        esRechazo: true, esAuto: false, categoria: 'OPERADOR', codigo: 'COMPROBANTE_REPETIDO',
        badge: 'Comprobante repetido',
        titulo: 'Rechazo operador: Comprobante ya utilizado previamente',
        icono: '🚨', color: '#dc2626', bg: 'rgba(220,38,38,0.18)',
        mensajeCliente: observacion,
        etapa: etapa || 'RECHAZADA_PANEL',
        accionSugerida: 'Posible intento de duplicación de saldo con el mismo recibo. Verificar contra el historial de cargas.'
      };
    }
    if(obsNorm.includes('datos del titular') || obsNorm.includes('titular no coinciden')){
      return {
        esRechazo: true, esAuto: false, categoria: 'OPERADOR', codigo: 'DATOS_NO_COINCIDEN',
        badge: 'Titular no coincide',
        titulo: 'Rechazo operador: Datos del titular no coinciden',
        icono: '❌', color: '#f97316', bg: 'rgba(249,115,22,0.15)',
        mensajeCliente: observacion,
        etapa: etapa || 'RECHAZADA_PANEL',
        accionSugerida: 'El titular de la cuenta bancaria de origen difiere del declarado.'
      };
    }

    if(etapa === 'AUTO_RECHAZO_SIN_SALDO' || /^(sin fichas para retirar|las fichas de tu usuario no alcanzan|revisamos tu usuario )/.test(obsNorm)){
      return {
        esRechazo: true, esAuto: etapa === 'AUTO_RECHAZO_SIN_SALDO', categoria: etapa === 'AUTO_RECHAZO_SIN_SALDO' ? 'AUTO_RECHAZO' : 'OPERADOR', codigo: 'SIN_FICHAS',
        badge: 'Sin fichas',
        titulo: (etapa === 'AUTO_RECHAZO_SIN_SALDO' ? 'Auto-rechazo' : 'Rechazo operador')+': las fichas no alcanzaban',
        icono: '⛔', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)',
        mensajeCliente: observacion,
        etapa: etapa || 'RECHAZADA_PANEL',
        accionSugerida: 'Preguntarle con qué usuario entra al juego: casi siempre las fichas están en otro.'
      };
    }

    // 4) Errores operativos / de sistema
    if(etapa === 'PORTAL_SALDO_INSUFICIENTE' || obsNorm.includes('saldo insuficiente') || /SALDO_INSUFICIENTE/.test(notas)){
      return {
        esRechazo: false, esAuto: true, categoria: 'ERROR_OPERATIVO', codigo: 'SALDO_INSUFICIENTE',
        badge: 'Saldo insuficiente',
        titulo: 'Error operativo: Saldo insuficiente en el casino',
        icono: '⚠️', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)',
        mensajeCliente: 'Saldo insuficiente en casino para procesar el retiro.',
        etapa: etapa,
        accionSugerida: 'El jugador no cuenta con las fichas suficientes. Usar el botón de Retiro Parcial o ajustar al saldo real.'
      };
    }
    if(etapa === 'PORTAL_CANCELADA_RETIRO_24H' || /24H/.test(notas)){
      return {
        esRechazo: true, esAuto: true, categoria: 'SISTEMA', codigo: 'RETIRO_24H',
        badge: 'Retiro en 24h',
        titulo: 'Políticas: Límite de retiros cada 24hs',
        icono: '🚫', color: '#eab308', bg: 'rgba(234,179,8,0.15)',
        mensajeCliente: 'Ya realizaste un retiro en las últimas 24 horas.',
        etapa: etapa,
        accionSugerida: 'Verificar en Blacklist 24hs si corresponde excepción de turno.'
      };
    }
    if(etapa === 'PORTAL_USUARIO_NO_ENCONTRADO' || obsNorm.includes('usuario no encontrado')){
      return {
        esRechazo: false, esAuto: true, categoria: 'ERROR_OPERATIVO', codigo: 'USUARIO_NO_EXISTE',
        badge: 'Usuario inexistente',
        titulo: 'Error operativo: Usuario no encontrado en backoffice',
        icono: '⚠️', color: '#f87171', bg: 'rgba(248,113,113,0.15)',
        mensajeCliente: 'El usuario especificado no existe en la plataforma.',
        etapa: etapa,
        accionSugerida: 'Validar si el usuario fue creado en el casino o si se ingresó con un error tipográfico.'
      };
    }

    // 5) Fallback general
    return {
      esRechazo: esRech, esAuto: false, categoria: esRech ? 'OPERADOR' : 'ERROR_OPERATIVO',
      codigo: mot || (esRech ? 'RECHAZADA_GENERAL' : 'ERROR_GENERAL'),
      badge: esRech ? (observacion ? (observacion.length > 22 ? observacion.slice(0, 20)+'…' : observacion) : 'Rechazada') : 'Error operativo',
      titulo: esRech ? 'Solicitud rechazada' : 'Error en la operación',
      icono: esRech ? '❌' : '⚠️', color: esRech ? '#ef4444' : '#f59e0b',
      bg: esRech ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
      mensajeCliente: observacion || (esRech ? 'Tu solicitud fue rechazada.' : 'Ocurrió un error al procesar.'),
      etapa: etapa || (esRech ? 'RECHAZADA' : 'ERROR'),
      accionSugerida: 'Revisar las notas y contactar al usuario mediante el chat.'
    };
  };

    return { globals: api, _portalAutoRechazar, clasificarRechazo: api.clasificarRechazo };
  }
  return Object.freeze({ create, dependencies });
});
/* Portal: withdrawals-view. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalWithdrawalsView = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["V154P","_rv2LeerSaldo","_rv2RenderConfirmar","abrirModalRetiroV2","billeteras","confirm","document","escapeHtml","money","recomendarRepartoRetiro","setTimeout","toast","window"]);
  function create(deps){
const api = {};
  // ── Sugerencia + selección de billetera de pago (fusión con el parcial del colega 1.0.85) ──
  // Base = NUESTRO flujo (un monto + progreso portal + push). Le sumamos el asistente del colega:
  // sugiere con qué billetera(s) pagar (greedy por saldo, redondeado) y deja editar el reparto.
  // Sin checkbox: la billetera "cuenta" si su monto > 0 (edición directa, sin re-render frágil).
  function _montoRedondo(v){ v=Math.abs(Number(v)||0); if(v>=100000)return Math.floor(v/100000)*100000; if(v>=10000)return Math.floor(v/10000)*10000; if(v>=1000)return Math.floor(v/1000)*1000; return Math.floor(v/100)*100; }
  api._montoRedondo = deps.window._montoRedondo || _montoRedondo;
  api.recomendarRepartoRetiro = function(monto, maxBils){
    maxBils = maxBils || 3;
    const objetivo = Math.abs(Number(monto)||0);
    const conSaldo = (deps.billeteras||[])
      .filter(function(b){ return Number(b.SALDO||0) >= 200000 && !/promo|referid/i.test(String(b.NOMBRE_VISIBLE||'')); })
      .map(function(b){ return { id:b.ID_BILLETERA, nombre:b.NOMBRE_VISIBLE||'—', saldo:Number(b.SALDO||0), chunior:b.CHUNIOR_UID }; })
      .sort(function(a,b){ return b.saldo - a.saldo; });
    if(!objetivo || !conSaldo.length) return { reparto:[], pagable:0, objetivo:objetivo };
    const reparto = []; let acum = 0;
    for(const b of conSaldo){
      if(acum >= objetivo - 0.5 || reparto.length >= maxBils) break;
      // Sin redondear: el reparto tiene que sumar el objetivo EXACTO. Redondeando hacia abajo
      // quedaba siempre un resto y el retiro salía parcial sin que nadie lo pidiera.
      let usar = Math.min(b.saldo, objetivo - acum);
      if(usar <= 0) continue;
      reparto.push({ id:b.id, nombre:b.nombre, saldo:b.saldo, usar:usar, chunior:b.chunior });
      acum += usar;
    }
    const pagable = reparto.reduce(function(s,x){ return s+x.usar; }, 0);
    return { reparto:reparto, pagable:pagable, objetivo:objetivo, cubre:pagable>=objetivo-0.5 };
  };
  // Pinta la caja de sugerencia/edición de billeteras según el monto del modal parcial.
  api.v154pReparto = function(){
    const box = deps.document.getElementById('v154pRepartoBox'); if(!box) return;
    const monto = Math.abs(Number((deps.document.getElementById('v154pParcialMonto')||{}).value||0));
    if(!monto){ box.innerHTML='<div class="small" style="color:#8b949e;margin-top:6px">Ingresá el monto para ver la sugerencia de billeteras.</div>'; return; }
    const rep = deps.window.recomendarRepartoRetiro(monto);
    const sug = {}; (rep.reparto||[]).forEach(function(x){ sug[String(x.id)]=x.usar; });
    const usables = (deps.billeteras||[]).filter(function(b){ return Number(b.SALDO||0)>=200000 && !/promo|referid/i.test(String(b.NOMBRE_VISIBLE||'')); }).sort(function(a,b){ return Number(b.SALDO||0)-Number(a.SALDO||0); });
    let html = '<div style="margin-top:10px;font-weight:800;color:#c9d1d9;font-size:13px">¿Con qué billetera(s) pagás? <span class="small" style="color:#8b949e;font-weight:400">· sugerido por saldo · editá o dejá en 0</span></div>';
    if(!usables.length){ box.innerHTML = html + '<div class="small" style="color:#fca5a5;margin-top:5px">⚠ Sin billeteras con saldo (≥$200k, sin promo/referido). Se usará la billetera por defecto.</div>'; return; }
    html += usables.slice(0,8).map(function(b){
      const bid=String(b.ID_BILLETERA); const m=Number(sug[bid]||0);
      return '<div style="display:flex;align-items:center;gap:8px;margin-top:4px">'
        + '<span style="flex:1;min-width:0;font-size:12px"><b>'+deps.escapeHtml(b.NOMBRE_VISIBLE||'—')+'</b> <span style="color:#8b949e">· '+deps.money(b.SALDO||0)+'</span></span>'
        + '<input type="number" inputmode="numeric" class="v154pRepInp" data-bil="'+bid+'" value="'+(m||'')+'" oninput="v154pRepartoTotal()" placeholder="0" style="width:120px;text-align:right;font-weight:700">'
        + '</div>';
    }).join('');
    html += '<div id="v154pRepartoTotal" style="margin-top:8px;font-size:12px"></div>';
    box.innerHTML = html;
    deps.window.v154pRepartoTotal();
  };
  api.v154pRepartoTotal = function(){
    const monto = Math.abs(Number((deps.document.getElementById('v154pParcialMonto')||{}).value||0));
    let tot=0; deps.document.querySelectorAll('.v154pRepInp').forEach(function(inp){ tot += Math.abs(Number(inp.value)||0); });
    const el=deps.document.getElementById('v154pRepartoTotal'); if(!el) return;
    const dif = monto - tot;
    el.innerHTML = 'Repartido: <b style="color:'+(Math.abs(dif)<=0.5?'#22c55e':'#f5c518')+'">'+deps.money(tot)+'</b> / '+deps.money(monto)
      + (Math.abs(dif)<=0.5 ? ' ✓' : (dif>0 ? ' · faltan '+deps.money(dif) : ' · te pasaste '+deps.money(-dif)));
  };
  api.v154pLeerRepartoSel = function(){
    const out=[]; deps.document.querySelectorAll('.v154pRepInp').forEach(function(inp){
      const m=Math.abs(Number(inp.value)||0);
      if(m>0){ const bid=inp.getAttribute('data-bil'); const b=(deps.billeteras||[]).find(function(x){return String(x.ID_BILLETERA)===bid;}); if(b) out.push({id:b.ID_BILLETERA, chunior:b.CHUNIOR_UID, nombre:b.NOMBRE_VISIBLE, monto:m}); }
    });
    return out;
  };

  // Retiros parciales (punto 3, opción 2 · "se retiran las fichas"): "Parcial" EJECUTA el retiro
  // real por el monto parcial (descuenta las fichas en casinodrex, mismos primitivos blindados que
  // retirarSaldoRapido) y SOLO si salió bien registra el progreso (landing_retiro_registrar_parcial)
  // y avisa al usuario por PUSH (el chat no siempre llega).

// ══════════════════════════════════════════════════════════════════════════
// RETIRO PARCIAL V2 (_rv2*) — portado de NexoBetaChan. Modal SEPARADO del retiro común.
// v154pRegistrarParcial delega acá (abrirModalRetiroV2). Ejecución propia:
// _rv2Aprobar→_rv2Confirmar→_rv2Finalizar (registra historial + actualiza solicitud + PUSH).
// Comparte recomendarRepartoRetiro/_montoRedondo con el madre. Incluye notificarRetiroParcialPortal.
// ══════════════════════════════════════════════════════════════════════════
deps.withdrawalState.current = null;
function _rv2Modal(){
  let el = deps.document.getElementById('retiroV2Modal');
  if(el) return el;
  el = deps.document.createElement('div');
  el.id = 'retiroV2Modal';
  el.style.cssText = 'display:none;position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:99999;width:min(460px,calc(100vw - 24px))';
  deps.document.body.appendChild(el);
  return el;
}
api.cerrarRetiroV2 = function(){ const el=deps.document.getElementById('retiroV2Modal'); if(el) el.style.display='none'; deps.withdrawalState.current=null; };

// opts.modoParcial: se abrió por el botón "💸 Parcial" → el operador YA declaró que va a pagar de
// menos, así que no se le vuelve a pedir que tilde "Confirmo retiro PARCIAL". En el retiro completo
// el tilde se mantiene, porque ahí sí es un freno útil (evita pagar de menos sin darse cuenta).
api.abrirModalRetiroV2 = function(id, opts){
  const S = (deps.window.V154P && Array.isArray(deps.V154P.solicitudes)) ? deps.V154P.solicitudes : [];
  const s = S.find(function(x){ return String(x.ID||x.SOLICITUD_ID||x.ID_SOLICITUD)===String(id); });
  if(!s){ deps.toast('Solicitud no encontrada','red'); return; }
  deps.withdrawalState.current = _rv2EstadoInicial(s, id, opts);
  // SIN pre-selección: los montos arrancan en 0 y los pone el operador. Pre-seleccionar el reparto
  // sugerido hacía que se pagara de más sin querer — un retiro de 1M salió por 821.778 porque el
  // modal ya venía con una segunda billetera tildada en 321.778 que nadie eligió.
  _rv2Render();
  deps._rv2LeerSaldo();
};

// El estado de un retiro en el motor del Parcial. Lo usan esta ventana y el cartel nuevo de Aprobar.
function _rv2EstadoInicial(s, id, opts){
  let meta={}; try{ meta=(typeof s.METADATA==='object'?s.METADATA:JSON.parse(s.METADATA||'{}'))||{}; }catch(_e){}
  const declarado = Math.abs(Number(String(s.MONTO_REAL||s.MONTO_DECLARADO||0).toString().replace(/[^\d.-]/g,''))||0);
  const restante = (meta.monto_restante!=null) ? Number(meta.monto_restante) : declarado;
  // SIN redondear: el objetivo es la deuda real. _montoRedondo redondea hacia abajo (1.430.000 →
  // 1.400.000), así que aplicado acá se "perdían" pesos del total. El redondeo es solo para SUGERIR.
  // OJO con el 0: si monto_restante existe y vale 0, el retiro está SALDADO. El `restante>0?:`
  // lo tomaba como "sin dato" y volvía a mostrar la deuda entera → el retiro quedaba en proceso
  // pidiendo de nuevo lo que ya se pagó.
  const objetivo = (meta.monto_restante!=null) ? Math.max(0, Number(meta.monto_restante)||0) : declarado;
  return {
    id:id, usuario:String(s.USUARIO||''), titular:String(s.TITULAR||s.NOMBRE_COMPLETO||''),
    solicitud:s, metadata:meta,
    cbu:String(s.CBU||s.CVU||s.CBU_ALIAS||s.DESTINO||'').trim(),
    declarado:declarado, objetivo:objetivo, yaPagado:Number(meta.monto_pagado||0)||0,
    _metaTotal:(meta.monto_total!=null?Number(meta.monto_total):null), // total real de un parcial previo
    // Total de la DEUDA, editable (si la solicitud entró con un monto mal cargado hay que poder
    // corregirlo). "Falta pagar" = totalReal - yaPagado, y se recalcula al editarlo.
    totalReal:(meta.monto_total!=null?Number(meta.monto_total):declarado),
    fase:'setup', saldoReal:null, sel:{}, montos:{}, hechas:{},
    // Modo parcial explícito: por el botón "Parcial" o porque ya hay un parcial en curso.
    modoParcial: !!((opts&&opts.modoParcial) || Number(meta.monto_pagado||0) > 0),
    // Lo que el jugador PIDIÓ, sin corregir: MONTO_REAL ya viene con la corrección aplicada. Con esto
    // se sabe si el monto quedó ajustado y hay que decirle por qué (D-88).
    declaradoOriginal: Number(meta.monto_declarado_original) || Number(s.MONTO_DECLARADO) || declarado,
    motivoAjuste: (meta.motivo_ajuste != null && String(meta.motivo_ajuste).trim()) ? String(meta.motivo_ajuste) : null,
    _motivoEditado: !!(meta.motivo_ajuste != null && String(meta.motivo_ajuste).trim()),
    _motivoAvisado: String(meta.motivo_ajuste || '')
  };
}

// El cartel nuevo de Aprobar (cartel-aprobar.js) paga por acá lo que no es un retiro entero de una sola
// billetera: una parte, lo que falta de un parcial, o repartido entre varias. Es el mismo camino del Parcial
// (_rv2Aprobar: busca al jugador, saca las fichas, Chunior, billeteras, historial y cierre), sin su ventana:
// las billeteras y los montos ya los eligió el operador tocando la billetera de la que salió la plata.
// pagos: [{ bid, monto }]. opts.notaInterna va sólo a las notas del historial, nunca al jugador.
// opts.saldo: las fichas recién leídas por el cartel. opts.alVolver: si el pago vuelve atrás sin mover
// plata (Agentes dijo que no), se llama en lugar de abrir esta ventana.
api.nodoRetiroPagarCon = async function(id, pagos, opts){
  opts = opts || {};
  const S = (deps.window.V154P && Array.isArray(deps.V154P.solicitudes)) ? deps.V154P.solicitudes : [];
  const s = S.find(function(x){ return String(x.ID||x.SOLICITUD_ID||x.ID_SOLICITUD)===String(id); });
  if(!s){ deps.toast('Solicitud no encontrada','red'); return { ok:false }; }
  const previo = deps.withdrawalState.current;
  if(previo && previo._pagando){ deps.toast('Hay otro retiro en curso. Esperá y tocá de nuevo.','yellow'); return { ok:false }; }
  if(typeof deps.window._rv2Aprobar !== 'function'){ deps.toast('Falta el pago por partes en este NODO.','red'); return { ok:false }; }
  api.cerrarRetiroV2();
  const st = _rv2EstadoInicial(s, id, { modoParcial:true });
  st.sinVentana = true;
  st.notaInterna = String(opts.notaInterna || '').trim().slice(0, 300);
  st.alVolver = typeof opts.alVolver === 'function' ? opts.alVolver : null;
  (pagos || []).forEach(function(p){
    const bid = String((p && p.bid) || ''), m = Math.abs(Number(p && p.monto) || 0);
    if(bid && m > 0){ st.sel[bid] = true; st.montos[bid] = m; }
  });
  if(opts.saldo != null && Number.isFinite(Number(opts.saldo))) st.saldoReal = Number(opts.saldo);
  deps.withdrawalState.current = st;
  try{ await deps.window._rv2Aprobar(); }
  finally{ if(deps.withdrawalState.current === st && !st._pagando) deps.withdrawalState.current = null; }
  return { ok:true };
};

// Billeteras utilizables para pagar: excluye error/promos/REFERIDOS, y oculta las que
// NO aportan al total (saldo < 5% del objetivo) — no tiene sentido mostrar $38k para un
// retiro de $5M. Siempre deja al menos las 4 más grandes por si hace falta.
const RV2_MIN_RETIRABLE = 5000;   // con 5.000 fichas o más, el retiro es viable (criterio operativo)
// Qué monto ofrecer cuando el usuario declaró MÁS de lo que tiene.
// Criterio del operador: se respeta lo que el usuario QUISO teclear, no se le da todo el saldo.
//   pidió 200.000 y tiene 203.015 → quiso 20.000... no: 200.000/10 = 20.000 entra → SÍ, 20.000.
//   Dicho de otra forma: si hubiera querido TODO habría tecleado 250 (con el cero de más);
//   como tecleó 200, quiere 20 — le sacamos el cero al DECLARADO, no lo capamos al saldo.
// Si sacando ceros nunca entra, recién ahí se ofrece todo lo que tiene.
// Lo MÁXIMO que se le puede sacar: sus fichas enteras (sin centavos, que Agentes no retira), y
// sólo si llegan al mínimo operativo. Es lo que ofrece el botón de la tarjeta de pendientes.
api._retiroMaxRetirable = function(saldo){
  const s = Math.floor(Math.abs(Number(saldo) || 0) + 1e-9);
  return s >= RV2_MIN_RETIRABLE ? s : 0;
};
api._retiroMontoSugerido = function(declarado, saldo){
  declarado = Math.abs(Number(declarado)||0); saldo = Math.abs(Number(saldo)||0);
  if(!(declarado>0) || !(saldo>0)) return null;
  if(declarado <= saldo + 0.5) return null;                 // alcanza → no hay nada que ajustar
  // El "cero de más" solo es creíble si lo declarado es MUY superior al saldo (≥3x). Si declaró
  // 60.000 y tiene 55.000 no se comió un cero: quiso ~todo, y ofrecerle 6.000 sería 10x menos.
  const unCero = declarado/10;
  if(declarado >= saldo*3 && unCero <= saldo + 0.5 && unCero >= RV2_MIN_RETIRABLE && Number.isInteger(unCero))
    return { monto:unCero, motivo:'ceros', ceros:1 };
  if(saldo >= RV2_MIN_RETIRABLE) return { monto:Math.floor(saldo), motivo:'todo' };
  return null;                                              // ni con todo el saldo llega al mínimo
};
const _RV2_EXCL = /error|promo|referid/i;
const _RV2_MIN_SALDO = 200000; // billeteras con menos de $200k no se usan para retiros
// TODAS las billeteras operables, ordenadas por saldo. Solo se excluyen las que no son de pago
// (error/promo/referidos). Antes se escondían las de saldo bajo y las que no "aportaban al total":
// eso rompía el parcial, porque muchas veces se quiere pagar justo desde una chica. La elección
// es del operador; el panel solo SUGIERE (ver _rv2BilsSugeridas).
function _rv2BilsUsables(objetivo){
  return (deps.billeteras||[])
    .filter(function(b){ return !_RV2_EXCL.test(String(b.NOMBRE_VISIBLE||'')); })
    .sort(function(a,b){ return Number(b.SALDO||0)-Number(a.SALDO||0); });
}
// Las que el panel recomienda para cubrir el objetivo. NO filtra la lista: devuelve un Set de IDs
// que el render marca con el chip "sugerida".
function _rv2BilsSugeridas(objetivo){
  let conSaldo = (deps.billeteras||[]).filter(function(b){
    return !_RV2_EXCL.test(String(b.NOMBRE_VISIBLE||'')) && Number(b.SALDO||0) >= _RV2_MIN_SALDO;
  }).sort(function(a,b){ return Number(b.SALDO||0)-Number(a.SALDO||0); });
  const obj = Math.abs(Number(objetivo)||0);
  if(obj > 0 && conSaldo.length > 4){
    const umbral = obj * 0.05;
    const relevantes = conSaldo.filter(function(b){ return Number(b.SALDO||0) >= umbral; });
    conSaldo = relevantes.length >= 2 ? relevantes : conSaldo.slice(0, 4);
  }
  return new Set(conSaldo.map(function(b){ return String(b.ID_BILLETERA); }));
}
function _rv2TotalSel(){
  const st = deps.withdrawalState.current; if(!st) return 0;
  return Object.keys(st.sel).reduce(function(acc,bid){ return acc + (st.sel[bid] ? (Number(st.montos[bid])||0) : 0); }, 0);
}
// Pre-relleno al tildar una billetera: SIEMPRE el RESTANTE que falta para llegar al objetivo,
// nunca el saldo completo de la billetera. Antes `falta||saldo` caía al saldo completo cuando
// `falta` daba 0 (JS trata 0 como falsy) → tildabas una billetera de más y te "pasabas" solo.
// Al tildar se completa con el monto EXACTO que cubre esa billetera: min(saldo, lo que falta).
// Antes pasaba por _montoRedondo, que redondea hacia ABAJO al múltiplo de 10k → tildabas para
// pagar 25.000 y te ponía 20.000. El redondeo sirve para SUGERIR, no para el auto-relleno.
api._rv2Toggle = function(bid){ const st=deps.withdrawalState.current; if(!st) return; bid=String(bid); st.sel[bid]=!st.sel[bid]; if(st.sel[bid] && !st.montos[bid]){ const b=(deps.billeteras||[]).find(function(x){return String(x.ID_BILLETERA)===bid;}); const falta=Math.max(0, st.objetivo - _rv2TotalSel()); st.montos[bid]= Math.min(Number(b&&b.SALDO||0), falta); } else if(!st.sel[bid]){ delete st.montos[bid]; } _rv2Render(); };
// Agregar una billetera desde el DESPLEGABLE. Le pone lo que cubre: min(saldo, lo que falta).
// Si el objetivo ya está cubierto entra en 0 (el operador reparte a mano) — así agregar una de
// más no infla el total sin querer. Siempre recalcula: sacarla y volver a elegirla no arrastra
// el monto viejo.
api._rv2AgregarBil = function(bid){
  const st = deps.withdrawalState.current; if(!st || !bid) return;
  bid = String(bid);
  const b = (deps.billeteras||[]).find(function(x){ return String(x.ID_BILLETERA)===bid; });
  if(!b) return;
  st.sel[bid] = true;
  st.montos[bid] = 0;   // el monto lo pone el operador — auto-llenar hacía pagar de más sin querer
  _rv2Render();
  // Foco en el campo de esa billetera para tipear el monto de una.
  try{ deps.setTimeout(function(){ const i=deps.document.querySelector('[data-rv2monto="'+bid+'"]'); if(i){ i.focus(); i.select(); } }, 40); }catch(_e){}
};
api._rv2SetMonto = function(bid, val){ const st=deps.withdrawalState.current; if(!st) return; st.montos[String(bid)] = Math.abs(Number(String(val).replace(/[^\d.-]/g,''))||0); _rv2ActualizarTotal(); };
api._rv2SetParcialOk = function(v){ if(deps.withdrawalState.current) deps.withdrawalState.current.parcialAceptado = !!v; };
// Fija el retiro al SALDO REAL del usuario (declaró de más). Al mover el objetivo, `montoTotal`
// del cierre pasa a ser ese monto → el retiro cierra COMPLETO, sin dejar un parcial fantasma por
// la diferencia mal declarada. Re-sugiere las billeteras para el monto nuevo.
// Atajo desde la card de pendientes: abre el modal de retiro YA ajustado al saldo real del usuario.
api._retiroAjustarASaldo = async function(id){
  const S=(deps.window.V154P&&deps.V154P.solicitudes)||[];
  const s=S.find(function(x){ return String(x.ID||x.SOLICITUD_ID||0)===String(id); });
  if(!s){ deps.toast('No encuentro la solicitud #'+id+' en pantalla.','red'); return; }
  const u=String(s.USUARIO||'').toLowerCase();
  const saldo=Number(((deps.window._retiroSaldoCheck||{})[u]||{}).saldo||0);
  const declarado=Number(s.MONTO_REAL||s.MONTO_DECLARADO||0);
  // Lo que se le deja pedido es TODO lo que tiene para retirar. Antes se ofrecía el monto "sin el
  // cero de más", que le dejaba fichas adentro (Juan, 14/09).
  const monto = deps.window._retiroMaxRetirable ? deps.window._retiroMaxRetirable(saldo) : 0;
  if(!saldo){ deps.toast('Todavía no se leyó el saldo de '+(s.USUARIO||'ese usuario')+'. Abrí el retiro y se lee.','yellow'); return; }
  if(!monto){ deps.toast(s.USUARIO+' tiene '+deps.money(saldo)+': menos del mínimo retirable ('+deps.money(RV2_MIN_RETIRABLE)+').','yellow'); return; }
  // SIN preguntar: el botón dice el monto y lo hace. El confirm que había acá frenaba todo — si no
  // se aceptaba (o no llegaba a aparecer) el botón parecía muerto.
  s.MONTO_REAL = monto;                               // en memoria, para que repinte ya
  if(s.metadata) s.metadata.monto_corregido = monto;
  // El monto corregido se escribe EN LA SOLICITUD, que es el único lugar donde tiene que cambiar:
  // de ahí sale MONTO_REAL y con eso quedan bien la tarjeta, el modal, el historial y lo que ve el
  // cliente. El error ya no se descarta en silencio: si no se guardó, hay que saberlo.
  try{
    await deps.window.actualizarSolicitudPortal(String(id), String(s.ESTADO||'PENDIENTE'), {
      monto_corregido: monto,
      monto_declarado_original: declarado,
      motivo_correccion: (declarado >= saldo*3 ? 'ceros' : 'todo'),
      motivo_ajuste: 'Tenías '+deps.money(saldo)+' en fichas y pediste '+deps.money(declarado)+': te pagamos todo lo que tenías.',
      operador: (deps.window.operador&&(deps.window.operador.usuario||deps.window.operador.nombre))||'panel'
    });
    deps.toast('Retiro #'+id+' ajustado a '+deps.money(monto)+' (todo lo que tiene).','green');
  }catch(e){
    deps.toast('No se pudo guardar el monto: '+((e&&e.message)||e)+' · reintentá.','red');
    return;
  }
  if(typeof deps.abrirModalRetiroV2!=='function'){ deps.toast('Modal de retiro no disponible.','red'); return; }
  deps.abrirModalRetiroV2(id);
  const sug={ monto:monto };
  // Cuando el modal terminó de montar, fijamos el objetivo al monto sugerido.
  let _intentos = 0;
  (function _ajustar(){
    const st = deps.withdrawalState.current;
    if(st && String(st.id) === String(id)){
      try{ st.saldoReal = saldo; deps.window._rv2AjustarASaldo(sug.monto); }catch(_e){}
      return;
    }
    if(++_intentos < 30) deps.setTimeout(_ajustar, 100);
  })();
};
api._rv2AjustarASaldo = function(montoFijo){
  const st=deps.withdrawalState.current; if(!st) return;
  let nuevo = Math.abs(Number(montoFijo)||0);
  if(!nuevo){                                    // sin monto explícito → lo calculamos
    const s = deps.window._retiroMontoSugerido(st.objetivo, st.saldoReal||0);
    nuevo = s ? s.monto : 0;
  }
  if(!(nuevo>0)) return;
  st.objetivo = nuevo;
  // Esto cambia la DEUDA, no sólo lo que se paga ahora. El total quedaba en lo declarado
  // ($50.000): el cierre calculaba contra eso y dejaba un parcial fantasma por la diferencia que el
  // jugador no tiene. Se corrige el total y se escribe en la solicitud, igual que el atajo de la
  // tarjeta — que era el único que lo hacía.
  st.totalReal = (Number(st.yaPagado)||0) + nuevo;
  st._metaTotal = st.totalReal;
  st._motivoEditado = false;      // el motivo sugerido se recalcula con el total nuevo
  try{
    const S=(deps.window.V154P&&deps.V154P.solicitudes)||[];
    const s=S.find(function(x){ return String(x.ID||x.SOLICITUD_ID||0)===String(st.id); });
    if(s) s.MONTO_REAL = st.totalReal;
    const _p = deps.window.actualizarSolicitudPortal(String(st.id), String((s&&s.ESTADO)||'PENDIENTE'), {
      monto_corregido: st.totalReal, monto_declarado_original: (st.declaradoOriginal||st.declarado), motivo_correccion: 'todo',
      motivo_ajuste: _rv2MotivoSugerido(st),
      operador: (deps.window.operador&&(deps.window.operador.usuario||deps.window.operador.nombre))||'panel'
    });
    if(_p && typeof _p.catch === 'function') _p.catch(function(){});
  }catch(_e){}
  st.sel={}; st.montos={};
  try{
    const rep = deps.recomendarRepartoRetiro(nuevo);
    (rep.reparto||[]).forEach(function(x){ st.sel[String(x.id)]=true; st.montos[String(x.id)]=x.usar; });
  }catch(_e){}
  if(!Object.keys(st.sel).length){
    let falta = nuevo, usadas = 0;
    _rv2BilsUsables(nuevo).forEach(function(b){
      if(falta <= 0.5 || usadas >= 3) return;
      const usar = Math.min(Math.max(0, Number(b.SALDO||0)), falta);
      if(usar <= 0) return;
      st.sel[String(b.ID_BILLETERA)] = true; st.montos[String(b.ID_BILLETERA)] = usar;
      falta -= usar; usadas++;
    });
  }
  _rv2Render();
  try{ deps.toast('Retiro ajustado a '+deps.money(nuevo)+' (lo que el usuario tiene)','blue'); }catch(_e){}
  deps._rv2LeerSaldo();
};
// Línea derivada del total: ya pagado / falta pagar. No se edita, se calcula.
function _rv2DeudaTxt(){
  const st=deps.withdrawalState.current; if(!st) return '';
  const ya=Number(st.yaPagado||0), tot=Number(st.totalReal||0);
  const falta=Math.max(0, tot-ya);
  if(ya<=0.5) return 'Sin pagos todavía · falta pagar <b style="color:#e6edf3">'+deps.money(falta)+'</b>';
  return 'Ya pagado <b style="color:#22c55e">'+deps.money(ya)+'</b> · falta pagar <b style="color:#f5c518">'+deps.money(falta)+'</b>';
}
// Editar el TOTAL cambia la deuda: se recalcula lo que falta y, con eso, lo que se paga ahora.
api._rv2InputTotal = function(el){
  const st=deps.withdrawalState.current; if(!st) return;
  const raw=Math.abs(Number(String(el.value).replace(/[^\d]/g,''))||0);
  st.totalReal=raw;
  el.value=_rv2FmtMiles(raw);
  const falta=Math.max(0, raw-Number(st.yaPagado||0));
  st.objetivo=falta;                                   // lo que se paga ahora sigue a la deuda
  try{ const d=deps.document.getElementById('rv2Deuda'); if(d) d.innerHTML=_rv2DeudaTxt(); }catch(_e){}
  _rv2PintarMotivo();
  _rv2ActualizarTotal();
};
api._rv2SetObjetivo = function(val){ const st=deps.withdrawalState.current; if(!st) return; st.objetivo = Math.abs(Number(String(val).replace(/[^\d.-]/g,''))||0); _rv2ActualizarTotal(); };
// Formato de miles en vivo (5.000.000) para que no marean los ceros. Parsea solo dígitos.
// OJO con los centavos: si llega un NÚMERO (538395.01) no se puede limpiar con replace(/[^\d]/),
// porque se come el punto decimal y pega los centavos → 53.839.501. Los números se redondean;
// el strip de no-dígitos es solo para lo que TIPEA el operador (donde el punto es de miles).
function _rv2FmtMiles(n){
  const v = (typeof n === 'number')
    ? Math.abs(Math.round(n))
    : Math.abs(Number(String(n).replace(/[^\d]/g,''))||0);
  return v ? v.toLocaleString('es-AR') : '';
}
api._rv2InputObjetivo = function(el){ const st=deps.withdrawalState.current; if(!st) return; const raw=Math.abs(Number(String(el.value).replace(/[^\d]/g,''))||0); st.objetivo=raw; el.value=_rv2FmtMiles(raw); _rv2ActualizarTotal(); };
api._rv2InputMonto = function(el, bid){ const st=deps.withdrawalState.current; if(!st) return; const raw=Math.abs(Number(String(el.value).replace(/[^\d]/g,''))||0); st.montos[String(bid)]=raw; el.value=_rv2FmtMiles(String(raw)); _rv2ActualizarTotal(); };
// (Acá había una SEGUNDA definición de _rv2InputTotal que pisaba a la de arriba y llamaba a
// _rv2Render(): redibujaba el modal entero en cada tecla y el campo perdía el foco — había que
// hacer clic de nuevo para escribir cada dígito. Se sacó; queda la de arriba, que actualiza sólo
// lo que cambia.)
function _rv2ActualizarTotal(){
  const st=deps.withdrawalState.current; if(!st) return;
  const tot=_rv2TotalSel(); const el=deps.document.getElementById('rv2Total');
  if(!el) return;
  // Se mide contra LO QUE FALTA de la deuda (totalReal − yaPagado), no contra st.objetivo, que se
  // lee al abrir y puede venir del metadata podrido. Si no, esta línea decía "/ $200.000" mientras
  // el campo de arriba mostraba que faltaban $250.000.
  const falta = Math.max(0, Number(st.totalReal||0) - Number(st.yaPagado||0));
  const parcial = tot < falta-0.5;
  const paso    = tot > falta+0.5;
  const ok = tot>0 && !paso;
  let html = 'Seleccionado: <b style="color:'+(ok?'#22c55e':'#f87171')+'">'+deps.money(tot)+'</b> / '+deps.money(st.objetivo)
    + (parcial?' · <span style="color:#f5c518">parcial</span>':(paso?' · <span style="color:#f87171">¡te pasaste!</span>':' ✓'));
  // Aviso VISIBLE (no solo el confirm al aprobar): entraste por "Parcial" pero el monto cubre todo.
  if(st.modoParcial && !parcial && !paso && tot > 0){
    // En la SEGUNDA cuota pagar el resto es lo normal (es la única forma de cerrar un parcial):
    // ahí no es una advertencia. En la primera sí, porque suele ser la billetera que se autocompletó.
    html += (Number(st.yaPagado||0) > 0)
      ? '<div style="margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(34,197,94,.10);border:1px solid rgba(34,197,94,.40);font-size:12px;font-weight:800;color:#22c55e">'
          + '✓ Con este pago se completa el retiro y se cierra.</div>'
      : '<div style="margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(240,68,56,.10);border:1px solid rgba(240,68,56,.40);font-size:12px;font-weight:800;color:#f87171">'
          + '⚠ Con este monto el retiro queda COMPLETO, no parcial — bajá el monto de la billetera si querías abonar solo una parte.</div>';
  }
  // Pagar de más no se frena, pero se ve (Juan, 12/09: "mientras dé un aviso de 'te pasaste' y sea visible").
  if(paso){
    html += '<div style="margin-top:8px;padding:7px 9px;border-radius:8px;background:rgba(240,68,56,.10);border:1px solid rgba(240,68,56,.40);font-size:12px;font-weight:800;color:#f87171">'
          + '⚠ Te pasaste: vas a pagar '+deps.money(tot)+' y faltan '+deps.money(falta)+' — son '+deps.money(tot-falta)+' de más. Si el total está mal, corregilo arriba.</div>';
  }
  // Retiro PARCIAL → tilde de aceptación (sin él, no deja aprobar). El tilde no pregunta "¿es
  // parcial?" (obvio, ya lo estás armando así) — confirma que quedan $X SIN pagar y la solicitud
  // sigue abierta para el resto (no se cierra como terminada).
  if(parcial){
    html += st.modoParcial
      // Modo parcial explícito: NO se pide tilde (ya se eligió pagar de a partes). Solo se informa
      // cuánto queda pendiente, para que el operador lo vea antes de confirmar.
      ? ('<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(245,197,24,.25);font-size:12px;color:#f5c518;font-weight:700">'
         + '💸 Quedan '+deps.money(st.objetivo-tot)+' pendientes · la solicitud sigue abierta para pagarlos después</div>')
      : ('<label style="display:flex;align-items:center;gap:8px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(245,197,24,.25);font-size:12px;color:#f5c518;font-weight:700;cursor:pointer">'
         + '<input type="checkbox" '+(st.parcialAceptado?'checked':'')+' onchange="_rv2SetParcialOk(this.checked)" style="width:16px;height:16px">'
         + 'Sí, transfiero solo esto ahora — quedan '+deps.money(st.objetivo-tot)+' PENDIENTES (la solicitud sigue abierta para pagarlos después)</label>');
  }
  el.innerHTML = html;
  _rv2ActualizarBotonAprobar();
  try{
    const nSel=Object.keys(st.sel||{}).filter(function(k){ return st.sel[k] && Number(st.montos[k])>0; }).length;
    const modo=deps.document.getElementById('rv2ModoCada');
    if(modo) modo.style.display = nSel>1 ? 'block' : 'none';
    // El veredicto y el resumen de arriba tienen que seguir a lo que se toca abajo.
    _rv2PintarVeredicto();
    const r=deps.document.getElementById('rv2Resumen');  if(r) r.innerHTML=_rv2ResumenPago();
  }catch(_e){}
}
// El botón dice exactamente lo que va a hacer. Antes decía siempre "Aprobar" y la diferencia
// entre pagar todo y pagar una parte quedaba escondida en un tilde.
function _rv2ActualizarBotonAprobar(){
  const st=deps.withdrawalState.current; if(!st) return;
  const btn=deps.document.getElementById('rv2BtnAprobar'); if(!btn) return;
  if(st._pagando){ btn.disabled=true; btn.style.opacity=.7; return; }   // buscando en Agentes
  const tot=_rv2TotalSel();
  // Lo único que TRABA es no haber elegido de dónde pagar. Antes se bloqueaba cuando el monto
  // superaba "lo que falta", y eso dejaba el botón muerto en "Te pasaste de $0" —sin salida—
  // cuando el progreso guardado venía mal o el operador todavía no había corregido la deuda.
  // Pagar de más SÍ importa, pero es un aviso: el que sabe cuánto se debe es el operador.
  if(tot<=0){ btn.textContent='Elegí de qué billetera pagar'; btn.disabled=true; btn.style.opacity=.55; return; }
  btn.disabled=false; btn.style.opacity=1;
  const falta = Math.max(0, Number(st.totalReal||0) - Number(st.yaPagado||0));
  const deMas = tot - falta;
  if(deMas > 0.5){
    btn.textContent = 'Pagar '+deps.money(tot)+' · ' + (falta<=0.5
      ? 'el retiro ya figura saldado — corregí el total arriba'
      : deps.money(deMas)+' MÁS de lo que falta');
    btn.style.background = '#b45309';
    return;
  }
  btn.style.background = '#ea580c';
  btn.textContent = (falta - tot > 0.5)
    ? ('Pagar '+deps.money(tot)+' ahora · quedan '+deps.money(falta-tot))
    : ('Pagar y cerrar el retiro · '+deps.money(tot));
}

// ── Veredicto: lo PRIMERO que se lee, antes de cualquier planilla ──────────────────────────
// El modal mostraba nueve bloques del mismo peso y el dato que decide todo — si el usuario tiene
// las fichas — era un subtítulo gris que además cargaba tarde. Acá se resuelve en una línea.
function _rv2Veredicto(){
  const st=deps.withdrawalState.current; if(!st) return null;
  const tot=_rv2TotalSel(), falta=Math.max(0, st.objetivo-tot);
  if(st.saldoReal==null && st.saldoFallo==='no_existe')
    return {n:'mal', c:'#f87171', ico:'🚫', tit:'ESTE USUARIO NO ESTÁ EN AGENTES', reintentar:true,
      det:'Buscamos a '+deps.escapeHtml(st.usuario)+' y no aparece. Revisá el nombre antes de pagar.'};
  if(st.saldoReal==null && st.saldoFallo)
    return {n:'espera', c:'#f59e0b', ico:'❓', tit:'NO PUDIMOS LEER SUS FICHAS', reintentar:true,
      det: st.saldoFallo==='ocupado' ? 'Hay otra operación en curso. Esperá un momento y reintentá.'
         : st.saldoFallo==='sesion'  ? 'Se cayó la sesión de Agentes. Tocá Reintentar: se abre el login y sigo desde acá.'
                                     : 'El casino no devolvió el saldo. Reintentá antes de pagar.'};
  if(st.saldoReal==null)
    return {n:'espera', c:'#8b949e', ico:'⏳', tit:'LEYENDO LAS FICHAS DEL USUARIO', det:'Un segundo…'};
  if(st.saldoReal<=0.5)
    return {n:'mal', c:'#f87171', ico:'🚫', tit:'NO TIENE FICHAS', det:'El saldo en Agentes es '+deps.money(0)+'. No hay nada para retirar.'};
  if(st.saldoReal < st.objetivo-0.5){
    const sug = deps.window._retiroMontoSugerido ? deps.window._retiroMontoSugerido(st.objetivo, st.saldoReal) : null;
    return {n:'mal', c:'#f87171', ico:'🚫', tit:'NO TIENE LAS FICHAS',
      det:'Pidió '+deps.money(st.objetivo)+' y tiene '+deps.money(st.saldoReal)+'.', sug:sug};
  }
  if(falta<=0.5)
    return {n:'ok', c:'#22c55e', ico:'✅',
      tit: st.yaPagado>0 ? 'SE PUEDE CERRAR EL RETIRO' : 'SE PUEDE PAGAR COMPLETO',
      det: st.yaPagado>0 ? ('Pagando '+deps.money(tot)+' queda saldado. Tiene '+deps.money(st.saldoReal)+' en fichas.')
                         : ('Tiene '+deps.money(st.saldoReal)+' en fichas.')};
  if(tot <= 0.5){
    const disp = _rv2BilsUsables(st.objetivo)
      .reduce(function(a,b){ return a + Math.max(0, Number(b.SALDO||0)); }, 0);
    return (disp >= falta - 0.5)
      ? {n:'medio', c:'#58a6ff', ico:'👇', tit:'ELEGÍ DE QUÉ BILLETERA PAGAR',
         det:'Hay '+deps.money(disp)+' en billeteras. Elegí abajo de cuál sale.'}
      : {n:'medio', c:'#f5c518', ico:'⚠️', tit:'LAS BILLETERAS NO ALCANZAN',
         det:'Entre todas hay '+deps.money(disp)+' y faltan '+deps.money(falta)+'. Se puede pagar una parte.'};
  }
  return {n:'medio', c:'#f5c518', ico:'⚠️', tit:'LO ELEGIDO NO CUBRE EL TOTAL',
    det:'Se paga '+deps.money(tot)+' ahora · quedan '+deps.money(falta)+' para después.'};
}
// Conviven dos modales de retiro segun de donde se abra el retiro: uno tiene #rv2Veredicto y el
// otro #rv2SaldoReal. Hay que pintar en el que exista — buscando solo el primero, en el modal que
// quedo tras el merge el saldo se leia (consulta real a Agentes, con reintentos) y no se mostraba
// en ningun lado: el if(v) lo hacia fallar en silencio, justo en la pantalla que mueve plata.
function _rv2PintarVeredicto(){
  try{
    const v = deps.document.getElementById('rv2Veredicto') || deps.document.getElementById('rv2SaldoReal');
    if(v) v.innerHTML = _rv2VeredictoHtml();
  }catch(_e){}
}
function _rv2VeredictoHtml(){
  const v=_rv2Veredicto(); if(!v) return '';
  const st=deps.withdrawalState.current;
  return '<div style="border-radius:12px;padding:12px 14px;border:1.5px solid '+v.c+'55;background:'+v.c+'12">'
    + '<div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:#8b949e;margin-bottom:3px">Cotejo de fichas</div>'
    + '<div style="font-size:14px;font-weight:900;color:'+v.c+';letter-spacing:.02em">'+v.ico+' '+v.tit+'</div>'
    + '<div style="font-size:13px;color:#e6edf3;margin-top:3px">'+v.det+'</div>'
    + (v.reintentar ? '<button class="mini-btn" style="margin-top:8px;background:#21262d;border:1px solid #30363d;color:#e6edf3;font-weight:800;font-size:12px" onclick="_rv2ReleerFichas()">🔄 Reintentar</button>' : '')
    + (v.sug ? '<button class="mini-btn" style="margin-top:8px;background:#ea580c;color:#fff;font-weight:800;font-size:12px" onclick="_rv2AjustarASaldo('+v.sug.monto+')">'
        + (v.sug.motivo==='ceros' ? ('✔ Le sobró un cero — pagar '+deps.money(v.sug.monto)) : ('✔ Pagarle todo lo que tiene · '+deps.money(v.sug.monto)))
        + '</button>' : '')
    + (st.yaPagado>0 ? '<div style="margin-top:8px;padding-top:7px;border-top:1px solid '+v.c+'33;font-size:12px;color:#f5c518;font-weight:700">'
        + '🔄 Segunda cuota · ya le transferiste '+deps.money(st.yaPagado)+(st._metaTotal!=null?(' de '+deps.money(st._metaTotal)):'')
        + ' — abajo va lo que FALTA, no el total</div>' : '')
    + '</div>';
}
// Resumen de UNA línea de con qué se paga. El detalle (elegir/editar) va plegado.
function _rv2ResumenPago(){
  const st=deps.withdrawalState.current; if(!st) return '';
  const sel=_rv2BilsUsables().filter(function(b){ return st.sel[String(b.ID_BILLETERA)] && Number(st.montos[String(b.ID_BILLETERA)])>0; });
  if(!sel.length) return '<div class="small" style="color:#f87171;margin-top:2px">Ninguna billetera elegida — abrí "cambiar" acá abajo.</div>';
  return sel.map(function(b){
    return '<div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:3px 0">'
      + '<span style="color:#c9d1d9">💳 '+deps.escapeHtml(b.NOMBRE_VISIBLE||'—')+'</span>'
      + '<b style="color:#e6edf3">'+deps.money(Number(st.montos[String(b.ID_BILLETERA)])||0)+'</b></div>';
  }).join('');
}
api._rv2ToggleDetalle=function(){
  const d=deps.document.getElementById('rv2Detalle'), t=deps.document.getElementById('rv2DetalleTog');
  if(!d) return;
  const abierto = d.style.display!=='none';
  d.style.display = abierto ? 'none' : 'block';
  if(t) t.textContent = abierto ? '▸ Cambiar billeteras, monto o pagar sólo una parte' : '▾ Ocultar el detalle';
};
// ── Motivo del ajuste del monto (D-88) ─────────────────────────────────────────────────────
// Cuando el total queda distinto de lo que pidió el jugador, el operador escribe (o acepta) el
// motivo. Se guarda en la solicitud, el portal lo muestra debajo del progreso y va UNA vez por chat.
function _rv2MotivoSugerido(st){
  const dec = Number(st.declaradoOriginal||0), tot = Number(st.totalReal||0);
  if(!(dec>0) || !(tot>0)) return '';
  if(dec > tot && Math.abs(dec - tot*10) <= 0.5)
    return 'Al monto le sobraba un cero: pediste '+deps.money(dec)+' y es '+deps.money(tot)+'.';
  const fichas = (st.saldoReal!=null) ? Number(st.saldoReal) + Number(st.yaPagado||0) : null;
  if(fichas!=null && tot < dec && Math.abs(fichas - tot) <= 0.5)
    return 'Tenías '+deps.money(fichas)+' en fichas y pediste '+deps.money(dec)+': te pagamos todo lo que tenías.';
  return 'Pediste '+deps.money(dec)+' y el retiro quedó en '+deps.money(tot)+'.';
}
function _rv2AjusteVisible(st){
  const dec = Number(st.declaradoOriginal||0), tot = Number(st.totalReal||0);
  return dec > 0 && tot > 0 && Math.abs(tot - dec) > 0.5;
}
function _rv2MotivoAjusteHtml(){
  const st = deps.withdrawalState.current; if(!st || !_rv2AjusteVisible(st)) return '';
  if(!st._motivoEditado) st.motivoAjuste = _rv2MotivoSugerido(st);
  return '<div style="margin-top:8px"><label style="font-weight:800">MOTIVO DEL AJUSTE '
    + '<span class="small" style="color:#8b949e;font-weight:600">(lo ve el jugador · había pedido '+deps.money(st.declaradoOriginal)+')</span></label>'
    + '<input id="rv2MotivoAjuste" type="text" maxlength="200" value="'+deps.escapeHtml(st.motivoAjuste||'')+'" oninput="_rv2SetMotivoAjuste(this.value)" '
    + 'placeholder="Por qué cambia el monto" style="width:100%;height:40px;background:#161b22;border:1.5px solid rgba(245,197,24,.45);color:#f0f6fc;border-radius:9px;font-size:13px;padding:0 11px;margin-top:4px"></div>';
}
// Sólo repinta la caja del motivo, y nunca mientras el operador está escribiendo en ella.
function _rv2PintarMotivo(){
  try{
    const mb = deps.document.getElementById('rv2MotivoBox'); if(!mb) return;
    const ae = deps.document.activeElement;
    if(ae && ae.id === 'rv2MotivoAjuste') return;
    mb.innerHTML = _rv2MotivoAjusteHtml();
  }catch(_e){}
}
api._rv2SetMotivoAjuste = function(v){
  const st = deps.withdrawalState.current; if(!st) return;
  st.motivoAjuste = String(v||'').slice(0,200);
  st._motivoEditado = true;
};

function _rv2Render(){
  const st = deps.withdrawalState.current; if(!st) return;
  // Lo paga el cartel nuevo de Aprobar, sin esta ventana. Si el pago vuelve atrás antes de mover plata,
  // vuelve ese cartel, no esta ventana.
  if(st.sinVentana){
    deps.withdrawalState.current = null;
    try{ if(typeof st.alVolver === 'function') st.alVolver(); }catch(_e){}
    return;
  }
  const el = _rv2Modal();
  if(st.fase==='confirmar'){ deps._rv2RenderConfirmar(); return; }
  const bils = _rv2BilsUsables(st.objetivo);
  const _sug = _rv2BilsSugeridas(st.objetivo);   // solo marca visual, no filtra la lista
  // ── Selector de billeteras: DESPLEGABLE (como la operación manual) ──────────────────────────
  // Antes era una lista de 10+ checkboxes que había que recorrer con la vista. Ahora se elige del
  // desplegable (ordenado de MAYOR a MENOR saldo) y la billetera pasa abajo con su monto. Se
  // pueden agregar varias: para un retiro grande se reparte, para un parcial se usa una sola.
  const _elegidas = bils.filter(function(b){ return !!st.sel[String(b.ID_BILLETERA)]; });
  const _libres   = bils.filter(function(b){ return  !st.sel[String(b.ID_BILLETERA)]; });
  const _faltaAun = Math.max(0, st.objetivo - _rv2TotalSel());

  const selectBil = '<select onchange="_rv2AgregarBil(this.value); this.selectedIndex=0;" '
    + 'style="width:100%;height:40px;background:#161b22;border:1px solid #30363d;color:#e6edf3;border-radius:9px;font-size:13px;font-weight:600;padding:0 10px;margin-top:5px;cursor:pointer">'
    + '<option value="">'+(_libres.length ? '+ Elegí una billetera…' : '— no quedan billeteras —')+'</option>'
    + _libres.map(function(b){
        return '<option value="'+deps.escapeHtml(String(b.ID_BILLETERA))+'">'
          + deps.escapeHtml(b.NOMBRE_VISIBLE||'—') + ' — ' + deps.money(b.SALDO||0)
          + (_sug.has(String(b.ID_BILLETERA)) ? '  ★ sugerida' : '')
          + '</option>';
      }).join('')
    + '</select>';

  const filasBil = selectBil + (_elegidas.length
    ? _elegidas.map(function(b){
        const bid=String(b.ID_BILLETERA); const monto=Number(st.montos[bid]||0);
        return '<div style="display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:8px;background:#12261a;border:1px solid rgba(34,197,94,.4);margin-top:6px">'
          + '<div style="flex:1;min-width:0;line-height:1.2"><span style="font-weight:700;color:#e6edf3;font-size:13px">'+deps.escapeHtml(b.NOMBRE_VISIBLE||'—')+'</span>'
          +   '<div style="color:#8b949e;font-size:11px">saldo '+deps.money(b.SALDO||0)+'</div></div>'
          // El monto se completa solo con min(saldo, lo que falta); se puede tocar para cambiarlo.
          + '<input type="text" inputmode="numeric" data-rv2monto="'+bid+'" value="'+_rv2FmtMiles(monto)+'" oninput="_rv2InputMonto(this,\''+bid+'\')" placeholder="0" title="Escribí cuánto pagás desde esta billetera" style="width:110px;text-align:right;background:transparent;border:none;border-bottom:1px dashed '+(monto>0?'rgba(34,197,94,.45)':'rgba(248,113,113,.55)')+';border-radius:0;color:'+(monto>0?'#22c55e':'#f87171')+';padding:4px;font-weight:800;font-size:15px">'
          + '<button type="button" onclick="_rv2Toggle(\''+bid+'\')" title="Sacar" style="background:transparent;border:none;color:#f87171;cursor:pointer;font-size:15px;padding:0 2px;flex-shrink:0">✕</button>'
          + '</div>';
      }).join('')
    : '<div class="small" style="color:#5a6474;margin-top:6px;text-align:center;padding:8px;border:1px dashed #262d3a;border-radius:8px">Todavía no elegiste con qué pagar</div>')
    + (_elegidas.length && _faltaAun > 0.5
        ? '<div class="small" style="color:#8b949e;margin-top:5px">Podés agregar otra billetera para cubrir los '+deps.money(_faltaAun)+' que faltan.</div>'
        : '');
  const cbuHtml = st.cbu ? ('<button type="button" onclick="portalCopiarCbu(this)" data-valor="'+deps.escapeHtml(st.cbu)+'" title="Tocá para copiar" style="display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;cursor:pointer;background:#161b22;border:1px solid rgba(251,146,60,.45);border-radius:9px;padding:8px 11px;color:#e6edf3;margin-top:8px"><span style="min-width:0;flex:1"><span style="display:block;font-size:10px;font-weight:800;text-transform:uppercase;color:#8b949e">CBU / Alias destino · tocá para copiar</span><span style="display:block;font-family:ui-monospace,monospace;font-size:15px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+deps.escapeHtml(st.cbu)+'</span></span><span class="pcopy-ico" style="font-size:15px">📋</span></button>') : '';
  el.innerHTML =
    '<div style="max-height:82vh;overflow:auto;background:#0d1117;border:1px solid #30363d;border-radius:16px;box-shadow:0 18px 55px rgba(0,0,0,.55);padding:16px;color:#e6edf3">'
    + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px">'
    +   '<div><div style="font-size:17px;font-weight:900;color:#fb923c">⬆ Aprobar retiro</div>'
    +     '<div class="small" style="color:#8b949e">#'+deps.escapeHtml(String(st.id))+' · '+deps.escapeHtml(st.usuario)+'</div></div>'
    +   '<button class="mini-btn" style="background:#21262d;border:1px solid #30363d;color:#c9d1d9;padding:7px 10px" onclick="cerrarRetiroV2()">Cerrar</button>'
    + '</div>'
    // Banner GRANDE si ya se pagó una parte antes: antes era un subtítulo chico y gris que
    // pasaba desapercibido ("no se entiende, no cambia el monto") — ahora no se puede no ver.
    + (st.yaPagado>0
      ? '<div style="border-radius:11px;padding:10px 12px;margin-bottom:10px;background:rgba(245,197,24,.1);border:1.5px solid rgba(245,197,24,.5);text-align:center">'
        +   '<div style="font-size:12px;font-weight:900;color:#f5c518;text-transform:uppercase;letter-spacing:.03em">🔄 Retiro parcial en curso</div>'
        +   '<div style="font-size:13px;color:#e6edf3;margin-top:3px">Ya le transferiste <b style="color:#22c55e">'+deps.money(st.yaPagado)+'</b>'+(st._metaTotal!=null?(' de '+deps.money(st._metaTotal)):'')+' · el monto de abajo es lo que <b>FALTA</b>, no el total original</div>'
        + '</div>'
      : '')
    // Avisos de bono sin liberar / CBU compartido, arriba de todo y antes de la plata.
    // SOLO INFORMAN: no deshabilitan nada, la decisión sigue siendo del operador.
    + ((deps.window._alertaRetiroHtml ? deps.window._alertaRetiroHtml(st.id, {monto: st.objetivo, expandido:true}) : '') || '')
    + '<div style="border-radius:11px;padding:11px;text-align:center;border:1px solid rgba(251,146,60,.35);background:rgba(251,146,60,.06)">'
    +   '<div style="font-size:11px;font-weight:800;text-transform:uppercase;color:#8b949e">Transferir a</div>'
    +   '<div style="font-size:19px;font-weight:900;color:#f0f6fc;line-height:1.2">'+deps.escapeHtml(st.titular||st.usuario)+'</div>'
    +   '<div id="rv2SaldoReal" class="small" style="color:#8b949e;margin-top:3px">💰 leyendo saldo real…</div>'
    +   cbuHtml
    +   '<div style="margin-top:9px;padding-top:8px;border-top:1px solid #262d3a">'
    +     '<div style="font-size:11px;font-weight:800;text-transform:uppercase;color:#8b949e;margin-bottom:2px">Sale de</div>'
    +     '<div id="rv2Resumen">'+_rv2ResumenPago()+'</div>'
    +   '</div>'
    + '</div>'
    // En modo PARCIAL este campo es lo que FALTA pagar y va bloqueado. Editable, se prestaba a un
    // error grave: el operador ponía acá "lo que pago ahora" (ej. 25.000 de un retiro de 50.000) y
    // el cierre tomaba ese número como TOTAL del retiro → lo daba por PAGADO con la mitad. Lo que
    // se paga ahora lo define la billetera, no este campo. En el retiro completo sigue editable,
    // porque ahí sí sirve para corregir un monto mal declarado.
    + (st.modoParcial
        // El TOTAL de la deuda es editable (si la solicitud entró con un monto mal cargado hay que
        // poder corregirlo). "Falta pagar" se deriva: total − ya pagado. Lo que se paga AHORA lo
        // define la billetera, no este campo.
        ? ('<div style="margin-top:12px"><label style="font-weight:800">TOTAL DEL RETIRO <span class="small" style="color:#8b949e;font-weight:600">(corregilo si vino mal)</span></label>'
           + '<input id="rv2TotalReal" type="text" inputmode="numeric" value="'+_rv2FmtMiles(st.totalReal)+'" oninput="_rv2InputTotal(this)" style="width:100%;height:44px;background:#161b22;border:1.5px solid #30363d;color:#f0f6fc;border-radius:9px;font-weight:900;font-size:20px;padding:0 12px;margin-top:4px">'
           + '<div style="display:flex;justify-content:space-between;gap:8px;margin-top:5px;font-size:12.5px">'
           +   '<span style="color:#8b949e">Ya pagado <b style="color:#a78bfa">'+deps.money(st.yaPagado||0)+'</b></span>'
           +   '<span style="color:#8b949e">FALTA PAGAR <b style="color:#f5c518">'+deps.money(st.objetivo)+'</b></span>'
           + '</div>'
           + '<div class="small" style="color:#8b949e;margin-top:3px">Elegí abajo con qué billetera pagás y escribí cuánto — el resto queda pendiente.</div></div>')
        : ('<div style="margin-top:12px"><label style="font-weight:800">MONTO REAL A RETIRAR</label>'
           + '<input id="rv2Objetivo" type="text" inputmode="numeric" value="'+_rv2FmtMiles(st.objetivo)+'" oninput="_rv2InputObjetivo(this)" style="width:100%;height:44px;background:#161b22;border:1.5px solid #fb923c;color:#f0f6fc;border-radius:9px;font-weight:900;font-size:20px;padding:0 12px;margin-top:4px"></div>'))
    + '<div style="margin-top:12px;font-weight:800;color:#c9d1d9">¿Con qué billetera pagás? <span class="small" style="color:#8b949e;font-weight:400">(elegí la que quieras · <span style="color:#f5c518">sugerida</span> = la que recomienda el panel)</span></div>'
    + filasBil
    + '<div id="rv2MotivoBox">'+_rv2MotivoAjusteHtml()+'</div>'
    + '<div id="rv2Total" style="margin-top:10px;padding:8px 10px;background:#161b22;border-radius:9px;font-size:13px"></div>'
    + '<div style="margin-top:10px"><label>💬 Mensaje al usuario <span class="small" style="color:#8b949e">(opcional · se le envía al pagar)</span></label>'
    +   '<textarea id="rv2Obs" rows="2" style="width:100%;background:#161b22;border:1px solid #30363d;color:#e6edf3;border-radius:9px;margin-top:3px" placeholder="Ej: te transferimos 400.000, el resto en cuanto se libere otra billetera"></textarea></div>'
    // ("Confirmar una por una" se sacó a pedido de Juan: no aportaba y era un segundo camino de
    //  código para lo mismo — un arreglo cubría uno y el otro seguía roto.)
    + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">'
    +   '<button class="mini-btn" style="background:transparent;border:1px solid #30363d;color:#c9d1d9" onclick="cerrarRetiroV2()">Cancelar</button>'
    +   '<button id="rv2BtnAprobar" class="mini-btn" style="background:#ea580c;color:#fff;font-weight:800" onclick="_rv2Aprobar()">Aprobar y transferir</button>'
    + '</div></div>';
  el.style.display='block';
  _rv2ActualizarTotal();
}

// Sólo LEE el saldo y refresca el veredicto. Antes armaba acá adentro su propio cartel con su
// propio botón de ajuste, en paralelo al de la tarjeta del pendiente: dos lugares distintos
// diciendo lo mismo con textos distintos. Ahora hay un solo veredicto y él decide qué mostrar.

    return { globals: api, _rv2TotalSel, _rv2BilsUsables, _rv2PintarVeredicto, _rv2ActualizarBotonAprobar, _rv2Modal, _rv2FmtMiles, _rv2Veredicto, _rv2Render };
  }
  return Object.freeze({ create, dependencies });
});
/* Portal: withdrawals-execution. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalWithdrawalsExecution = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["_drexGlobalLock","_drexGlobalUnlock","_rv2ActualizarBotonAprobar","_rv2BilsUsables","_rv2Finalizar","_rv2Modal","_rv2PintarVeredicto","_rv2Render","_rv2TotalSel","_trazaFin","_trazaInit","_trazaPaso","_wdLock","_wdUnlock","ajustarSaldoBilletera","alert","callDrex","cargarHistorial","cargarSolicitudesPortal","cerrarExpedienteSolicitud","cerrarPortalJobModal","cerrarRetiroV2","confirm","document","ensureDrexSession","escapeHtml","fetch","localStorage","money","notificarUsuarioEnChat","pcOperativa","registrarEnHistorial","registrarRetiroEnChunior","renderBillerasInicio","setTimeout","sincronizarBilleterasChunior","supabaseClient","toast","window"]);
  function create(deps){
const api = {};
async function notificarRetiroParcialPortal(solicitudId, montoPago, pagadoAcum, restante, montoTotal, saldoPost, desde){
  // El semáforo marcaba OK antes de llamar a la base: un parcial sin registrar se veía en verde.
  const _salud = deps.window.NodoSalud?.begin('RETIROS');
  const _marca = function(estado, codigo, duracion){ try{ _salud?.record('EFFECT', estado, codigo, duracion); }catch(_e){} };
  const _dato = function(estado,codigo,duracion){
    const lento=estado==='OK'&&duracion>3000;
    try{ _salud?.record('DATA',lento?'DEGRADED':estado,lento?'RETIRO_RPC_LENTO':codigo,duracion); }catch(_e){}
  };
  if(!deps.window.panelAPI || !deps.window.panelAPI.rpc || !solicitudId){ _marca('ERROR','RETIRO_PARCIAL_SIN_CLIENTE',0); return { ok:false, detail:'sin panelAPI/id' }; }
  const op = (deps.window.operador && (deps.window.operador.usuario||deps.window.operador.nombre)) || 'panel';
  const sid = Number(solicitudId);
  const formas = [
    // Firma REAL (verificada contra Supabase y usada por el camino original del panel):
    //   landing_retiro_registrar_parcial(p_id, p_monto_parcial, p_operador)
    // Las A/B/C eran conjeturas y NINGUNA coincidía → el parcial se pagaba pero nunca se
    // registraba el progreso. Va primera.
    // Con DESDE qué billetera salió (D-90): el portal le dice al jugador "te transfirió X". Si la
    // base no conociera p_desde devuelve error de firma y se prueba la de abajo, sin él: el pago
    // nunca queda sin registrar por el orden en que se publica cada cosa.
    { k:'ND', p:{ p_id:sid, p_monto_parcial:Number(montoPago)||0, p_operador:op,
                  p_saldo_post:(saldoPost!=null?Number(saldoPost):null), p_desde:(String(desde||'').trim()||null) } },
    { k:'N', p:{ p_id:sid, p_monto_parcial:Number(montoPago)||0, p_operador:op,
                 p_saldo_post:(saldoPost!=null?Number(saldoPost):null) } },
    { k:'A', p:{ p_solicitud_id:sid, p_monto_pagado:Number(pagadoAcum)||0, p_monto_restante:Number(restante)||0, p_monto_total:Number(montoTotal)||0, p_operador:op } },
    { k:'B', p:{ p_solicitud_id:sid, p_monto:Number(montoPago)||0, p_operador:op } },
    { k:'C', p:{ p_solicitud_id:sid, p_monto:Number(montoPago)||0 } }
  ];
  // La firma real va siempre primero. Un error de transporte puede llegar después
  // de confirmar el pago en la base: jamás se prueba otra firma en ese caso.
  for(const f of formas){
    let r;const _inicio=Date.now();
    try{
      r = await deps.window.panelAPI.rpc('landing_retiro_registrar_parcial', f.p);
    }catch(e){
      const detail = String(e.message || e);
      console.warn('[retiro-parcial-portal] resultado incierto; no se reintenta:', detail);
      const duracion=Math.max(0,Date.now()-_inicio);
      try{ _salud?.reply(e,duracion); }catch(_e){}
      _marca('DEGRADED','RETIRO_PARCIAL_INCIERTO',duracion);
      return { ok:false, uncertain:true, detail };
    }
    const _duracion=Math.max(0,Date.now()-_inicio);
    if(!r){
      try{ _salud?.reply({code:'NETWORK'},_duracion); }catch(_e){}
      _marca('DEGRADED','RETIRO_PARCIAL_INCIERTO',_duracion);
      return { ok:false, uncertain:true, detail:'sin respuesta al registrar el parcial' };
    }
    try{ _salud?.reply(r.error||null,_duracion); }catch(_e){}
    if(!r.error){
      let _datoRpc=Array.isArray(r.data)?r.data[0]:r.data;
      if(typeof _datoRpc==='string'){try{_datoRpc=JSON.parse(_datoRpc);}catch(_e){_datoRpc=null;}}
      const _pagadoRpc=Number(_datoRpc&&_datoRpc.pagado);
      if(!_datoRpc||typeof _datoRpc!=='object'||_datoRpc.ok!==true||!Number.isFinite(_pagadoRpc)
          ||_pagadoRpc<Number(pagadoAcum)-0.5){
        _dato('DEGRADED','RETIRO_PARCIAL_RESPUESTA_INVALIDA',_duracion);
        _marca('DEGRADED','RETIRO_PARCIAL_INCIERTO',_duracion);
        return { ok:false, uncertain:true, detail:'el servidor no confirmó el acumulado del retiro' };
      }
      // Guardar una preferencia local no forma parte de la transacción. Si falla,
      // el pago sigue confirmado y no debe enviarse otra vez.
      try{ deps.localStorage.setItem('nodo_rpc_parcial_shape', f.k); }catch(_e){}
      // Se devuelve lo que contestó la base: con eso el que llama comprueba que el pago ENTRÓ.
      _dato('OK','RETIRO_PARCIAL_RESPUESTA_CONFIRMADA',_duracion);
      _marca('OK','RETIRO_PARCIAL_CONFIRMADO',_duracion);
      return { ok:true, detail:'forma '+f.k, data:(r && r.data) || null };
    }
    const msg = String(r.error.message||'');
    const esFirma = /PGRST202|Could not find the function|function .* does not exist/i.test(
      String(r.error.code||'')+' '+msg+' '+String(r.error.details||''));
    if(!esFirma){ _marca('ERROR','RETIRO_PARCIAL_RECHAZADO',_duracion); return { ok:false, detail:msg }; }
  }
  _marca('ERROR','RETIRO_PARCIAL_SIN_FIRMA',0);
  return { ok:false, detail:'ninguna firma coincidió — mirá el hint en consola y avisá para ajustarla' };
}
api.notificarRetiroParcialPortal = notificarRetiroParcialPortal;

// Las fichas del modal salen de la misma lectura que "Ver" y la tarjeta de la lista: espera al agente
// si está ocupado y deja el resultado donde lo lee el resto del panel. Antes este modal tenía su
// propia copia y fallaba distinto que todo lo demás.
async function _rv2LeerSaldo(){
  const st = deps.withdrawalState.current; if(!st) return;
  const pintar=function(){ try{ deps._rv2PintarVeredicto(); deps._rv2ActualizarBotonAprobar(); }catch(_e){} };
  st.saldoFallo = null; pintar();
  let r = null;
  try{ r = await deps.window.revisarFichasRetiro({ usuario:st.usuario, monto:st.objetivo||st.declarado, forzar:true }); }
  catch(_e){}
  if(deps.withdrawalState.current!==st) return;
  // Sólo se cree un saldo LEÍDO de verdad: un 0 por sesión caída decía "NO TIENE FICHAS" con el
  // jugador teniendo $35.020.
  if(r && r.confiable===true){ st.saldoReal = r.saldo; st.saldoFallo = null; }
  else { st.saldoFallo = (r && r.motivo) || 'ilegible'; }
  pintar();
}
// Botón "Reintentar" del cotejo de fichas. Con la sesión caída, primero se entra de nuevo.
api._rv2ReleerFichas = async function(){
  const st = deps.withdrawalState.current; if(!st) return;
  if(st.saldoFallo==='sesion'){
    let ok = false; try{ ok = await deps.ensureDrexSession(); }catch(_e){}
    if(!ok || deps.withdrawalState.current!==st) return;
  }
  await _rv2LeerSaldo();
};

// APROBAR: valida, extrae las fichas UPFRONT (para que no se las jueguen) y pasa a
// la fase de confirmar cada transferencia.
api._rv2Aprobar = async function(){
  const st = deps.withdrawalState.current; if(!st) return;
  const total = deps._rv2TotalSel();
  const seleccionadas = deps._rv2BilsUsables()
    .filter(function(b){ return st.sel[String(b.ID_BILLETERA)] && Number(st.montos[String(b.ID_BILLETERA)])>0; })
    .map(function(b){ return { id:String(b.ID_BILLETERA), nombre:b.NOMBRE_VISIBLE||'—', titular:String(b.TITULAR||'').trim(), chunior:b.CHUNIOR_UID, saldo:Number(b.SALDO||0), monto:Number(st.montos[String(b.ID_BILLETERA)]||0) }; });
  if(!seleccionadas.length){ deps.toast('Tildá al menos una billetera con monto.','red'); return; }
  if(total<=0){ deps.toast('El total a pagar es 0.','red'); return; }
  // Se compara contra LO QUE FALTA de la deuda (totalReal − yaPagado), igual que el botón. Antes
  // comparaba contra st.objetivo, que es un valor que se lee al abrir el modal y puede venir del
  // metadata podrido: el botón te habilitaba y esta validación te rechazaba con "supera el monto
  // real ($200.000)" cuando en pantalla decía claramente que faltaban $250.000. Y no corta el
  // flujo: pagar de más se pregunta, no se prohíbe — el que sabe cuánto se debe es el operador.
  // Pagar de más ya NO se frena con un confirm: el modal lo avisa en rojo ("te pasaste") y el botón
  // dice cuánto de más. El que sabe cuánto se debe es el operador (Juan, 12/09).
  for(const b of seleccionadas){ if(b.monto > b.saldo+0.5){ deps.toast(b.nombre+' no tiene '+deps.money(b.monto)+' (saldo '+deps.money(b.saldo)+').','red'); return; } }
  // Chequeo de fichas. Si no se pudo leer al abrir el modal, se intenta AHORA — antes se salteaba
  // en silencio (la condición pedía saldoReal!=null) y el retiro salía sin verificar nada.
  if(st.saldoReal==null){
    deps.toast('Leyendo las fichas de '+st.usuario+' antes de pagar…','blue');
    try{ await _rv2LeerSaldo(); }catch(_e){}
    // Se cayó la sesión (PCs con poca actividad): se abre el login y, al entrar, se vuelve a leer
    // y se sigue. Antes decía "reabrí el retiro" y había que arrancar todo de nuevo.
    if(st.saldoReal==null && st.saldoFallo==='sesion'){
      deps.toast('Se cayó la sesión de Agentes · entrá y sigo con el retiro','yellow');
      let _okSes = false; try{ _okSes = await deps.ensureDrexSession(); }catch(_e){}
      if(!_okSes || deps.withdrawalState.current!==st) return;
      try{ await _rv2LeerSaldo(); }catch(_e){}
    }
  }
  if(st.saldoReal==null){
    if(!deps.confirm('No se pudieron leer las fichas de '+st.usuario+'.\n\nSi seguís, el retiro sale A CIEGAS: no sabemos si tiene el saldo.\n\n¿Continuar igual?')) return;
  } else if(total > Math.floor(Number(st.saldoReal) + 1e-9) + 0.001){
    // Contra las fichas ENTERAS: Agentes no retira centavos.
    if(!deps.confirm('El usuario tiene '+deps.money(st.saldoReal)+' de fichas (como mucho se le pueden sacar '+deps.money(Math.floor(Number(st.saldoReal)+1e-9))+') y vas a retirar '+deps.money(total)+'. ¿Seguir igual?')) return;
  }
  // Sin la ventana (cartel nuevo de Aprobar) no hay observación: un campo viejo escondido la pisaría, y la
  // observación va en el mensaje al jugador.
  st.obs = st.sinVentana ? '' : (deps.document.getElementById('rv2Obs')?deps.document.getElementById('rv2Obs').value:'').trim();
  st.pagar = seleccionadas; st.totalPagar = total;

  // El botón ya dice "Pagar $X ahora · quedan $Y": esa ES la confirmación. Antes había además un
  // tilde "confirmo retiro parcial" que sólo repetía lo que el operador acababa de armar a mano.
  const esParcial = total < st.objetivo - 0.5;
  // En modo parcial explícito no se pide confirmar que es parcial: ya se eligió ese camino.
  if(esParcial && !st.parcialAceptado && !st.modoParcial){
    deps.toast('Tildá "Confirmo retiro PARCIAL" para continuar (o completá el monto).','yellow');
    try{ const t=deps.document.getElementById('rv2Total'); if(t){ t.style.outline='2px solid #f5c518'; deps.setTimeout(function(){ t.style.outline=''; },1500); t.scrollIntoView({block:'center'}); } }catch(_e){}
    return;
  }
  // (Acá había un confirm "el retiro queda COMPLETO, no parcial" que frenaba el pago del resto de un
  //  parcial — la única forma de cerrarlo. Queda el aviso visible del modal; el operador decide.)
  const confirmarCada = !st.sinVentana && !!(deps.document.getElementById('rv2ConfCada') && deps.document.getElementById('rv2ConfCada').checked);
  // Un pago a la vez: el modal queda abierto mientras se busca al usuario y un segundo clic pagaba dos veces.
  if(st._pagando) return;

  // Sólo la solicitud beta marcada por el servidor usa el nuevo control. Las solicitudes
  // antiguas/manuales siguen su recorrido; una beta sin consumidor no llega a retirar fichas.
  let _retiroInstrumento = null;
  try{
    const _meta = st.metadata || (st.solicitud && (st.solicitud.METADATA || st.solicitud.metadata)) || {};
    _retiroInstrumento = typeof _meta === 'string' ? JSON.parse(_meta).retiro_instrumento_v1 : _meta.retiro_instrumento_v1;
  }catch(_e){ _retiroInstrumento = null; }
  if(st.id && _retiroInstrumento && _retiroInstrumento.instrumento_id){
    if(typeof deps.window.nodoRetiroCuentaValidada !== 'function'){
      try{ deps.window.NodoSalud?.begin('RETIROS')?.record('DATA','ERROR','RETIRO_VALIDADOR_NO_CARGADO'); }catch(_e){}
      deps.toast('No se cargó la validación de cuenta de este retiro. No se movió saldo.','red');
      return;
    }
    st._pagando = true;
    let _cuenta = null;
    try{
      _cuenta = await deps.window.nodoRetiroCuentaValidada(st.id, {
        usuario:st.usuario, monto:total, destino:st.destino || st.cbu, titular:st.titular,
        solicitud:st.solicitud || {metadata:st.metadata}
      });
    }finally{ st._pagando = false; }
    if(!_cuenta || !_cuenta.seguir){
      if(_cuenta && _cuenta.cerrar){ try{ deps.cerrarRetiroV2(); }catch(_e){} }
      return;
    }
    if(deps.withdrawalState.current !== st) return;
  }

  // 1) ANTES de cerrar el modal: candado, sesión y búsqueda. Si algo de esto falla no se movió
  //    plata y el modal queda como estaba para reintentar. Antes se cerraba primero, y cualquier
  //    falla (sesión caída, otra operación en curso) dejaba al operador sin nada: "el retiro
  //    parcial no continúa" (Juan, 12/09).
  if(!deps._drexGlobalLock('rv2-retiro')){
    // Con cargas en la cola espera su turno entre una y otra, en vez de hacer que el operador vuelva a tocar (26/12).
    const W = deps.window;
    let turno = false;
    if(typeof W.nodoTomarAgentes === 'function' && typeof W.nodoCargasEnCola === 'function' && W.nodoCargasEnCola() > 0){
      const b = st.sinVentana ? null : deps.document.getElementById('rv2BtnAprobar'), txt = b ? b.textContent : '';
      st._pagando = true;
      if(b){ b.disabled = true; b.textContent = 'Esperando su turno…'; }
      try{ turno = await W.nodoTomarAgentes('rv2-retiro', 30000); }
      finally{ st._pagando = false; if(b){ b.disabled = false; b.textContent = txt; } }
      if(turno && deps.withdrawalState.current !== st){ deps._drexGlobalUnlock(); return; }   // lo cerró mientras esperaba
    }
    if(!turno){ deps.toast('Hay otra operación en curso. Esperá y tocá Pagar de nuevo.','yellow'); return; }
  }
  st._pagando = true;
  const _btn = st.sinVentana ? null : deps.document.getElementById('rv2BtnAprobar');
  const _btnTxt = _btn ? _btn.textContent : '';
  if(_btn){ _btn.disabled = true; _btn.textContent = 'Buscando a '+st.usuario+' en Agentes…'; }
  deps._wdLock();
  deps._trazaInit('Retiro '+(esParcial?'PARCIAL':'')+' · '+st.usuario+' · '+deps.money(total)+(st.id?(' (sol. #'+st.id+')'):''));
  let fichasOk=false, _cerrado=false;
  try{
    deps._trazaPaso('Abriendo sesión de Agentes...');
    if(!await deps.ensureDrexSession()){
      deps.toast('Sesión de Agentes requerida · no se sacó nada','red');
      deps._trazaPaso('Falta sesión de Agentes','err');
      deps._trazaFin('err');
      return;
    }
    if(deps.window._drexPaginaError) deps._trazaPaso('Agentes muestra un error · volviendo a abrirlo','warn'); else deps._trazaPaso('Sesión de Agentes lista','ok');

    deps._trazaPaso('Buscando '+st.usuario+' en Agentes...');
    let bb = await deps.callDrex('buscarUsuario', st.usuario, { skipBalance:true });
    // Se cayó en el medio: login y se reintenta UNA vez. Todavía no se sacó nada, es seguro.
    if(bb && bb.needsLogin){
      deps._trazaPaso('Se cayó la sesión de Agentes · pidiendo login','warn');
      deps.toast('Se cayó la sesión de Agentes · entrá y sigo con el retiro','yellow');
      let _okSes = false; try{ _okSes = await deps.ensureDrexSession(); }catch(_e){}
      if(_okSes && deps.withdrawalState.current===st) bb = await deps.callDrex('buscarUsuario', st.usuario, { skipBalance:true });
    }
    if(deps.window._traza && deps.window._traza.cancelada){
      deps.toast('Cancelaste el retiro · no se sacó nada','yellow');
      deps._trazaFin('warn');
      return;
    }
    if(bb && (bb.needsLogin || bb.pageError)){
      const _mot = bb.needsLogin ? 'Se cayó la sesión de Agentes' : 'Agentes devolvió una página de error';
      deps.toast(_mot+' · no se sacó nada. Entrá de nuevo y tocá Pagar.','red');
      deps._trazaPaso(_mot+' · no se operó','err');
      deps._trazaFin('err');
      return;
    }
    if(!bb || !bb.exists){
      deps.toast('Usuario '+st.usuario+' no encontrado en Agentes · no se sacó nada.','red');
      deps._trazaPaso(st.usuario+' no existe en Agentes','err');
      deps._trazaFin('err');
      return;
    }
    // Cerrar el modal mientras se buscaba es la forma de frenar: no se paga.
    if(deps.withdrawalState.current !== st){
      deps.toast('Cancelaste el retiro · no se sacó nada','yellow');
      deps._trazaPaso('Cancelado por el operador antes de retirar','warn');
      deps._trazaFin('err');
      return;
    }
    deps._trazaPaso(st.usuario+' encontrado'+(bb.balance?.raw?(' · saldo '+bb.balance.raw.trim()):''), 'ok');

    // 2) Punto sin vuelta: recién ahora se cierra el modal y se retira.
    _cerrado = true;
    if(!confirmarCada){
      deps.cerrarRetiroV2();
      try{ if(typeof deps.cerrarExpedienteSolicitud === 'function') deps.cerrarExpedienteSolicitud(); else if(deps.window.cerrarExpedienteSolicitud) deps.window.cerrarExpedienteSolicitud(); }catch(_e){}
      try{ if(typeof deps.cerrarPortalJobModal === 'function') deps.cerrarPortalJobModal(); else if(deps.window.cerrarPortalJobModal) deps.window.cerrarPortalJobModal(); }catch(_e){}
    }
    deps.toast('Portal: retirando '+deps.money(total)+'...', 'blue');
    deps._trazaPaso('Retirando '+deps.money(total)+' en Agentes...');
    const rr = await deps.callDrex('retirarSaldo', total);
    if(!(rr && rr.ok!==false)){
      deps.toast('No se pudo extraer las fichas: '+((rr&&rr.message)||'error')+' — no se transfirió nada.','red');
      deps._trazaPaso('Falló extracción: '+((rr&&rr.message)||'error'),'err');
      deps._trazaFin('err');
      // Un ok:false del preload es SIEMPRE antes de tocar Aplicar (saldo insuficiente, sesión, campo
      // de monto): no se movió plata, así que el modal vuelve tal cual para corregir y reintentar.
      if(rr && rr.ok === false){
        _cerrado = false;
        deps.withdrawalState.current = st;
        try{ deps._rv2Render(); }catch(_e){}
      }
      return;
    }
    // El casino RECHAZÓ el retiro: apareció el modal y NO dijo "Operación correcta"
    // (bet300 lo manda escrito: "RETIRO RECHAZADO por BET300"). Las fichas NO salieron de la
    // cuenta del jugador, así que no hay NADA que transferirle.
    //
    // Hasta acá se miraba sólo `ok`, que es "la automatización corrió y contestó" — y es true
    // igual cuando el casino dice que no. Con un rechazo se seguía de largo: se transfería la
    // plata, se descontaba la billetera, se anotaba el historial en OK y se marcaba PAGADA.
    //
    // El criterio es el mismo que ya usan las operaciones manuales y los lotes:
    // exito === false es rechazo CLARO; null (no se vio el modal) se confía, como allá.
    const _rechazoCasino = rr && rr.exito === false;
    if(_rechazoCasino){
      deps.toast('El casino RECHAZÓ el retiro — no se transfirió nada.','red');
      deps._trazaPaso('Agentes RECHAZÓ el retiro (no dijo "Operación correcta") · '
        + ((rr&&rr.resultado)||(rr&&rr.message)||'sin detalle'), 'err');
      deps._trazaFin('err');
      try{ deps.alert('⛔ El casino RECHAZÓ el retiro de '+deps.money(total)+'.\n\n'
        + ((rr&&rr.resultado)||(rr&&rr.message)||'') + '\n\n'
        + 'Las fichas NO salieron de la cuenta del jugador y NO se transfirió nada.\n'
        + 'Revisá en Agentes y volvé a intentar.'); }catch(_e){}
      // No se movió plata: el modal vuelve tal cual para corregir y reintentar, igual que un ok:false.
      _cerrado = false;
      deps.withdrawalState.current = st;
      try{ deps._rv2Render(); }catch(_e){}
      return;
    }
    st.saldoPost = (typeof rr?.newBalance?.value==='number' && !rr?.newBalance?.unchanged) ? rr.newBalance.value : null;
    fichasOk=true;
    deps._trazaPaso('Retiro aplicado en Agentes'+(st.saldoPost!=null?(' · saldo '+deps.money(st.saldoPost)):''), 'ok');
    deps.toast('Retiro '+(esParcial?'parcial ':'')+'OK: '+st.usuario+' · '+deps.money(total), 'green');
  }catch(e){
    deps.toast('Error en retiro: '+(e.message||''),'red');
    deps._trazaPaso('Error: '+(e.message||String(e)),'err');
    deps._trazaFin('err');
  }finally{
    deps._wdUnlock();
    deps._drexGlobalUnlock();
    st._pagando = false;
    // Si el modal sigue abierto (no se llegó a mover plata), el botón vuelve para reintentar.
    if(!_cerrado && _btn){ _btn.disabled = false; _btn.textContent = _btnTxt; }
  }
  if(!fichasOk) return;

  // 2) Registrar las transferencias
  if(confirmarCada){ st.fase='confirmar'; _rv2RenderConfirmar(); return; } // fase de confirmar una x una
  // RÁPIDO (default): debita cada billetera + registra su retiro en Chunior con notificación y traza, y finaliza.
  st.chuMovs = st.chuMovs || [];
  for(const b of st.pagar){
    if(b.chunior){
      deps._trazaPaso('Registrando en Chunior ('+b.nombre+' · '+deps.money(b.monto)+')...');
      try{
        const _rc = await deps.registrarRetiroEnChunior(b.chunior, b.monto, st.usuario);
        if(_rc && _rc.ok && _rc.movimientoId){
          st.chuMovs.push(String(_rc.movimientoId));
          deps.toast('📋 Retiro Chunior N° '+_rc.movimientoId+' ('+b.nombre+')', 'blue');
          deps._trazaPaso('Registrado en Chunior (N° '+_rc.movimientoId+' · '+b.nombre+')', 'ok');
        } else if(_rc && _rc.ok && !_rc.movimientoId){
          deps.toast('📋 Retiro anotado en Chunior ('+b.nombre+', sin N° confirmado)', 'blue');
          deps._trazaPaso('Anotado en Chunior ('+b.nombre+')', 'ok');
        } else if(_rc && _rc.error){
          deps.toast('⚠️ Retiro OK pero falló Chunior ('+b.nombre+'): '+_rc.error, 'red');
          deps._trazaPaso('Falló Chunior ('+b.nombre+'): '+_rc.error, 'warn');
          try{ if(deps.window.chuniorPendienteAdd) deps.window.chuniorPendienteAdd({ tipo:'RETIRO', uid:b.chunior, monto:b.monto, usuario:st.usuario, histId:null, motivo:_rc.error }); }catch(_e){}
        }
      }catch(_e){
        console.warn('[rv2] chunior', _e);
        deps.toast('⚠️ Error Chunior ('+b.nombre+'): '+(_e.message||''), 'red');
        deps._trazaPaso('Error Chunior ('+b.nombre+')', 'warn');
        try{ if(deps.window.chuniorPendienteAdd) deps.window.chuniorPendienteAdd({ tipo:'RETIRO', uid:b.chunior, monto:b.monto, usuario:st.usuario, histId:null, motivo:_e.message||'excepción' }); }catch(_e2){}
      }
    }
    try{ await deps.ajustarSaldoBilletera(b.id, -b.monto); }catch(_e){}
    st.hechas[b.id]=true;
    try{ deps._trazaPaso('Billetera '+b.nombre+' debitada ('+deps.money(b.monto)+')', 'ok'); }catch(_e){}
  }
  // Sin try/catch, una excepción acá se perdía en un unhandled rejection: la plata YA salió,
  // el modal quedaba congelado en el último paso de la traza y no se registraba nada — ni en
  // historial_ops ni en la solicitud. Pasó con un parcial de $500.000 (sol. #198680).
  try{
    // CON el estado: el modal ya se cerró arriba (cerrarRetiroV2) y el global está en null.
    await deps._rv2Finalizar(st);
  }catch(e){
    const _d = (e && e.message) || String(e);
    try{ deps._trazaPaso('FALLÓ EL CIERRE: '+_d, 'err'); }catch(_e){}
    try{ deps.toast('⚠ Se pagó pero NO se cerró la solicitud · anotalo', 'red'); }catch(_e){}
    try{ deps.alert('⚠️ El retiro SE PAGÓ pero falló el cierre.\n\n' + _d
      + '\n\nLa plata ya salió y la solicitud quedó con el estado anterior.'
      + '\nAnotalo y cerralo desde 💸 En proceso.'); }catch(_e){}
  }
};

function _rv2RenderConfirmar(){
  const st = deps.withdrawalState.current; if(!st) return;
  const el = deps._rv2Modal();
  const filas = st.pagar.map(function(b){
    const done = st.hechas[b.id]===true; const proc = st.hechas[b.id]==='procesando';
    return '<div style="display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:9px;background:'+(done?'#12261a':'#161b22')+';border:1px solid '+(done?'rgba(34,197,94,.4)':'#30363d')+';margin-top:7px">'
      + '<div style="flex:1"><div style="font-weight:800;color:#f0f6fc">💳 '+deps.escapeHtml(b.nombre)+' → '+deps.money(b.monto)+'</div>'
      +   '<div class="small" style="color:#8b949e">'+(done?'✓ transferido y registrado':(proc?'registrando…':'Hacé la transferencia real y tocá Listo'))+'</div></div>'
      + (done?'<span style="color:#22c55e;font-weight:800">✓</span>':(proc?'<span class="small" style="color:#8b949e">…</span>':'<button class="mini-btn green" style="font-size:11px" onclick="_rv2Confirmar(\''+b.id+'\')">✅ Transferí, listo</button>'))
      + '</div>';
  }).join('');
  const faltan = st.pagar.filter(function(b){ return st.hechas[b.id]!==true; }).length;
  el.innerHTML =
    '<div style="max-height:82vh;overflow:auto;background:#0d1117;border:1px solid #30363d;border-radius:16px;box-shadow:0 18px 55px rgba(0,0,0,.55);padding:16px;color:#e6edf3">'
    + '<div style="font-size:17px;font-weight:900;color:#fb923c;margin-bottom:4px">⬆ Confirmá las transferencias</div>'
    + '<div class="small" style="color:#8b949e;margin-bottom:8px">Las fichas ('+deps.money(st.totalPagar)+') YA se extrajeron. Transferí desde cada billetera al CBU <b>'+deps.escapeHtml(st.cbu||'—')+'</b> y confirmá cada una.</div>'
    + filas
    + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">'
    // Con todas confirmadas el cierre ya salió solo (ver _rv2Confirmar). El botón queda como
    // reintento manual por si ese cierre automático falló, no como paso obligatorio.
    +   (faltan===0
         ? '<button class="mini-btn green" style="font-weight:800" onclick="this.disabled=true;_rv2Finalizar()">Cerrar el retiro</button>'
         : '<span class="small" style="color:#8b949e;align-self:center">Faltan '+faltan+' transferencia(s)</span>')
    + '</div></div>';
  el.style.display='block';
}

// Confirma UNA transferencia: registra el retiro en Chunior por esa billetera y la debita.
api._rv2Confirmar = async function(bid){
  const st = deps.withdrawalState.current; if(!st) return;
  bid = String(bid);
  const b = st.pagar.find(function(x){ return x.id===bid; });
  if(!b || st.hechas[bid]===true || st.hechas[bid]==='procesando') return;
  st.hechas[bid]='procesando'; _rv2RenderConfirmar();
  try{
    st.chuMovs = st.chuMovs || [];
    if(b.chunior){
      try{
        const _rc = await deps.registrarRetiroEnChunior(b.chunior, b.monto, st.usuario);
        if(_rc && _rc.ok && _rc.movimientoId){
          st.chuMovs.push(String(_rc.movimientoId));
          deps.toast('📋 Retiro Chunior N° '+_rc.movimientoId+' ('+b.nombre+')', 'blue');
          deps._trazaPaso('Registrado en Chunior (N° '+_rc.movimientoId+' · '+b.nombre+')', 'ok');
        } else if(_rc && _rc.ok && !_rc.movimientoId){
          deps.toast('📋 Retiro anotado en Chunior ('+b.nombre+', sin N° confirmado)', 'blue');
          deps._trazaPaso('Anotado en Chunior ('+b.nombre+')', 'ok');
        } else if(_rc && _rc.error){
          deps.toast('⚠️ Falló Chunior ('+b.nombre+'): '+_rc.error, 'red');
          deps._trazaPaso('Falló Chunior ('+b.nombre+'): '+_rc.error, 'warn');
          try{ if(deps.window.chuniorPendienteAdd) deps.window.chuniorPendienteAdd({ tipo:'RETIRO', uid:b.chunior, monto:b.monto, usuario:st.usuario, histId:null, motivo:_rc.error }); }catch(_e){}
        }
      }catch(_e){
        console.warn('[rv2] chunior', _e);
        deps.toast('⚠️ Error Chunior ('+b.nombre+'): '+(_e.message||''), 'red');
        deps._trazaPaso('Error Chunior ('+b.nombre+')', 'warn');
        try{ if(deps.window.chuniorPendienteAdd) deps.window.chuniorPendienteAdd({ tipo:'RETIRO', uid:b.chunior, monto:b.monto, usuario:st.usuario, histId:null, motivo:_e.message||'excepción' }); }catch(_e2){}
      }
    }
    try{ await deps.ajustarSaldoBilletera(b.id, -b.monto); }catch(_e){}
    st.hechas[bid]=true;
    try{ deps._trazaPaso('Transferido '+b.nombre+' · '+deps.money(b.monto),'ok'); }catch(_e){}
    deps.toast('✓ '+b.nombre+': '+deps.money(b.monto),'green');
  }catch(e){ st.hechas[bid]=false; deps.toast('Error en '+b.nombre+': '+(e.message||''),'red'); }
  _rv2RenderConfirmar();
  // CIERRE AUTOMÁTICO. Con la última billetera confirmada ya está TODO hecho: las fichas salieron,
  // los movimientos están anotados en Chunior y la plata se transfirió. Lo único que faltaba era
  // apretar "Finalizar retiro", que no decide nada — sólo registra. Y si el operador cerraba el
  // modal ahí (o se le colgaba la ventana), la plata YA se había movido pero no quedaba ni la fila
  // en el historial ni la solicitud actualizada: el retiro existía en Chunior y en ningún lado más.
  // Pasó de verdad con un parcial. Ahora cierra solo.
  if(st.pagar.every(function(x){ return st.hechas[x.id]===true; })){
    try{ await deps._rv2Finalizar(st); }catch(e){
      try{ deps.toast('⚠ Se transfirió todo pero falló el cierre: '+(e.message||'')+' — revisá el historial','red'); }catch(_e){}
    }
  }
};

// Finaliza: marca la solicitud (parcial/completa), avisa al usuario y registra el historial.
// Candado de reentrada. El botón "Cerrar el retiro" no tenía ninguno: cada clic escribía una
// fila en historial_ops y volvía a notificar al usuario. En la solicitud 84401 quedaron ONCE
// filas de $500.000 en 20 segundos —con intervalos de hasta 1 ms, imposibles para una persona—
// todas SIN número de Chunior: la transferencia fue una sola, el registro se disparó once
// veces. Si además cada clic ajustó el saldo de la billetera, ese saldo quedó mal (D-64).
let _rv2Cerrando = false;
const _rv2FinalizarInterno = async function(stCapturado){
  // El cierre automático le pasa el estado que ya tenía; el botón manual no pasa nada y usa el global.
  const st = (stCapturado && typeof stCapturado === 'object' && stCapturado.id != null)
    ? stCapturado : deps.withdrawalState.current;
  // Este return existía y era silencioso. Se llega acá DESPUÉS de haber extraído las fichas y
  // debitado la billetera: irse sin hacer nada y sin decir nada deja la plata afuera y la
  // solicitud intacta, que es como quedó el parcial de $500.000 (sol. #198680).
  if(!st){
    try{ deps._trazaPaso('Se perdió el estado del retiro antes de cerrarlo', 'err'); }catch(_e){}
    try{ deps.alert('⚠️ Se perdió el estado del retiro justo antes de cerrarlo.\n\n'
      + 'Si ya transferiste, la plata salió y la solicitud NO se actualizó.'
      + '\nRevisá el historial y cerrala desde 💸 En proceso.'); }catch(_e){}
    return;
  }
  try{ deps._trazaPaso('Cerrando la solicitud...'); }catch(_e){}
  const total = st.totalPagar;
  // Total REAL del retiro (la deuda). En modo parcial NO puede salir del objetivo: ahí el objetivo
  // es "lo que falta", y tomarlo como total cerraba el retiro con la mitad pagada.
  // En modo parcial manda st.totalReal (la deuda, editable arriba). El objetivo es "lo que falta",
  // tomarlo como total cerraba el retiro con una parte pagada.
  const montoTotal = st.modoParcial
    ? (Number(st.totalReal) || st._metaTotal || st.declarado || st.objetivo)
    : (st._metaTotal!=null ? st._metaTotal : st.objetivo);
  const pagadoAcum = (st.yaPagado||0) + total;
  const restante = Math.max(0, montoTotal - pagadoAcum);
  // Si al usuario no le quedan fichas, el retiro está terminado aunque no se haya llegado
  // al monto pedido: esa plata no existe. Antes quedaba EN_PROCESO para siempre y había
  // que cerrarlo a mano (meli1804 pidió 28.000, tenía 26.002, quedó con 0,48 de saldo).
  const _sinFichas = (st.saldoPost != null && Number(st.saldoPost) < 1);
  const completo = (restante <= 0.5) || _sinFichas;
  const listaBil = st.pagar.map(function(b){ return b.nombre+' '+deps.money(b.monto); }).join(' + ');
  // N° de movimiento de Chunior: el historial marca "⚠ Falta Chunior" cuando esta columna está
  // vacía. Se anotaba bien pero el número se descartaba. Con varias billeteras va el primero y
  // los demás quedan en las notas (la columna guarda uno solo).
  const _chuMovs = (st.chuMovs||[]).filter(Boolean);
  const _notaChu = _chuMovs.length>1 ? (' · Chunior: '+_chuMovs.join(' + ')) : '';
  const _notaHistorial = 'Retiro'+(completo?'':' PARCIAL')+' · pagado '+deps.money(total)+' desde: '+listaBil+(completo?'':(' · restan '+deps.money(restante)))
    +(String(st.titular||'').trim()?(' · Titular: '+String(st.titular).trim()):'')
    +(String(st.destino||st.cbu||'').trim()?(' · Alias: '+String(st.destino||st.cbu).trim()):'')
    +(st.obs?(' · Obs: '+st.obs):'')
    // Lo que anotó el cartel nuevo (p. ej. "Pagado igual: …" cuando la cuenta cobró con otro usuario). No va al jugador.
    +(st.notaInterna?(' · '+st.notaInterna):'')+_notaChu;
  let filaHist = null;
  try{
    filaHist = await deps.registrarEnHistorial({
      usuario:st.usuario, tipo:'RETIRO', monto:total,
      billetera_id: st.pagar[0]?st.pagar[0].id:null, billetera_nombre: listaBil,
      origen:'LANDING', estado:'OK',
      // Titular y Alias, como en portalNotasBase: sin ellos el parcial quedaba en el historial con
      // "👤 —" y su destino no llegaba a la ficha del jugador (detector de datos, 6/11).
      notas:_notaHistorial,
      // saldo_pre: las fichas que tenía ANTES de retirar (st.saldoReal, leído al abrir el modal).
      // Sin esto la columna "Saldo pre" del historial salía vacía en todos los parciales.
      saldo_pre: (st.saldoReal!=null ? st.saldoReal : null),
      saldo_post: st.saldoPost, solicitud_id: st.id,
      chunior_movimiento_id: _chuMovs[0] || null
    });
  }catch(_e){
    // Sin fila en historial_ops la operación no existe para el cotejo, para la regla de 24 h
    // ni para el jugador. Callarlo es perder el rastro de plata que ya salió.
    try{ deps._trazaPaso('No se pudo registrar en el historial: '+((_e&&_e.message)||_e), 'err'); }catch(_x){}
    try{ deps.toast('⚠ El retiro se pagó pero NO quedó en el historial · anotalo','red'); }catch(_x){}
  }
  // El titular y el CBU del retiro son el dato más fuerte que tenemos de esa persona:
  // vienen del banco. Hasta ahora quedaban sepultados en las notas y había que rescatarlos
  // con un backfill. Se guardan en el vínculo para que estén a mano en la ficha.
  // Va en try/catch y sin await bloqueante: si falla, el retiro NO se ve afectado.
  try{
    const _titRet = String(st.titular||'').trim();
    const _cbuRet = String(st.destino||st.cbu||'').replace(/\D/g,'');
    if(_titRet || _cbuRet.length >= 18){
      deps.supabaseClient.rpc('panel_guardar_datos_retiro',{
        p_secret: deps.window.PANEL_DATA_SECRET,
        p_pc_codigo:(typeof deps.pcOperativa!=='undefined'?deps.pcOperativa:'')||deps.window.pcOperativa||'',
        p_usuario: st.usuario, p_titular: _titRet||null, p_cbu: _cbuRet||null
      }).catch(function(){});
    }
  }catch(_e){}
  // Un parcial va a EN_PROCESO, NO a EN_REVISION: son bandejas distintas (EN_REVISION es "algo
  // falló / revisar") y además el portal muestra "💸 Te estamos pagando por partes" SOLO con
  // EN_PROCESO — con EN_REVISION el usuario veía "⏳ En verificación" y sin barra de progreso.
  const _estadoFinal = completo ? 'PAGADA' : 'EN_PROCESO';

  // ORDEN IMPORTANTE: primero la RPC, después el estado.
  // metadata.retiro_parcial la escribe SOLO landing_retiro_registrar_parcial, que ACUMULA sobre lo
  // que ya haya. Cuando el panel también la escribía, el pago se contaba DOS veces (pagabas 250k de
  // 500k y quedaba pagado=500k → la RPC lo daba por completo y cerraba el retiro con la mitad).
  // El panel solo la escribe como respaldo si la RPC no pudo registrar.
  let _rp = null;
  // También hay que registrar el pago que CIERRA el retiro. Con `if(!completo)` el último pago no
  // se anotaba: retiro_parcial se quedaba en el valor anterior (350.000 de 450.000) mientras
  // monto_pagado sí llegaba a 450.000 → los dos registros discrepaban y los 100.000 finales
  // figuraban como no pagos aunque estuvieran abonados.
  const _hayProgreso = (Number(st.yaPagado)||0) > 0;
  // El TITULAR de la billetera: es el nombre que el jugador ve en su cuenta cuando le llega la plata.
  // Va ACÁ AFUERA, no adentro del if: el respaldo de más abajo también lo usa, y declarado adentro
  // no existe allá. Cuando la RPC de progreso fallaba y entraba el respaldo, reventaba con
  // "_desde is not defined", lo agarraba el catch de la actualización y la solicitud NUNCA se
  // actualizaba: el jugador ya tenía la plata y el retiro quedaba con el estado viejo. Falla sobre
  // falla, justo en el camino que ya estaba degradado.
  const _desde = (st.pagar||[]).map(function(b){ return String(b.titular || b.nombre || '').trim(); })
    .filter(function(v, i, a){ return v && a.indexOf(v) === i; }).join(' + ');
  if(!completo || _hayProgreso){
    try{ _rp = await notificarRetiroParcialPortal(st.id, total, pagadoAcum, restante, montoTotal, st.saldoPost, _desde); }
    catch(e){ _rp = { ok:false, uncertain:true, detail:(e&&e.message)||String(e) }; }
    // ¿El progreso AVANZÓ de verdad? La base devuelve cuánto quedó pagado. Si contesta bien pero el
    // acumulado no se movió, el pago no entró y el retiro queda colgado en la caja pidiendo un monto
    // que ya se pagó (D-100). Se trata como fallo para que entre el respaldo de abajo.
    const _pagRpc = Number((( _rp && _rp.data) || {}).pagado);
    if(_rp && _rp.ok && Number.isFinite(_pagRpc) && _pagRpc < pagadoAcum - 0.5){
      _rp = { ok:false, detail:'la base quedó en '+deps.money(_pagRpc)+' y este pago de '+deps.money(total)+' no entró' };
    }
    if(!_rp || !_rp.ok){
      try{ deps.toast('⚠ Parcial PAGADO pero sin registrar el progreso · revisalo','red'); }catch(_e){}
      try{ deps.alert('⚠️ El retiro parcial SÍ se pagó ('+deps.money(total)+'), pero NO se pudo registrar el progreso.\n\n'
        + ((_rp&&_rp.detail)||'') + '\n\nEl usuario no va a ver el descuento hasta que se registre. Anotalo a mano.'); }catch(_e){}
    }
  }
  // Monto ajustado: el total quedó distinto de lo que PIDIÓ el jugador. Va la corrección con su
  // MOTIVO, que el portal le muestra debajo del progreso y se le avisa una vez por chat (D-88).
  const _decOrig = Number(st.declaradoOriginal || st.declarado || 0);
  const _ajustado = _decOrig > 0 && Math.abs(Number(montoTotal||0) - _decOrig) > 0.5;
  const _motivoAjuste = _ajustado
    ? (String(st.motivoAjuste||'').trim() || ('Pediste '+deps.money(_decOrig)+' y el retiro quedó en '+deps.money(montoTotal)+'.'))
    : '';
  // Hora exacta, con segundos (Juan: "en el aprobado agregá el horario de aprobación, creeme,
  // importa"). Ante un "me transferiste hace media hora" es la constancia.
  const _ahora = new Date();
  let _metaInstrumento = st.metadata || (st.solicitud && (st.solicitud.METADATA || st.solicitud.metadata)) || {};
  try{ if(typeof _metaInstrumento==='string') _metaInstrumento=JSON.parse(_metaInstrumento); }catch(_e){ _metaInstrumento={}; }
  const _esRetiroInstrumento = !!(_metaInstrumento.retiro_instrumento_v1 && _metaInstrumento.retiro_instrumento_v1.instrumento_id);
  let _selloRetiro = null;
  // El sello final se escribe cuando ya se completaron las transferencias. Si el movimiento ya
  // ocurrió y el RPC falla, se conserva el cierre para no duplicar dinero y se deja la auditoría
  // remota marcada como pendiente.
  if(completo && _esRetiroInstrumento){
    if(typeof deps.window.nodoSellarRetiroAprobado === 'function'){
      try{
        _selloRetiro = await deps.window.nodoSellarRetiroAprobado(st.id,{
          solicitud:st.solicitud || {metadata:_metaInstrumento},usuario:st.usuario,monto:pagadoAcum
        });
      }catch(_e){ _selloRetiro={ok:false}; }
    }else _selloRetiro=null;   // sin función de sello: se usa la hora de esta PC (recorrido del 18/11)
    if(_selloRetiro && !_selloRetiro.ok){
      try{ deps.window.NodoSalud?.begin('RETIROS')?.record('DATA','ERROR','RETIRO_SELLO_NO_CONFIRMADO'); }catch(_e){}
      try{ deps.toast('El retiro ya se transfirió, pero faltó guardar la hora en el servidor. No lo vuelvas a pagar; revisá el historial.','red'); }catch(_e){}
    }
  }
  const _hora = _selloRetiro && _selloRetiro.ok
    ? _selloRetiro.horaExacta
    : (typeof deps.window.nodoHoraExacta === 'function' ? deps.window.nodoHoraExacta(_ahora) : _ahora.toLocaleTimeString('es-AR'));
  const _horaAt = _selloRetiro && _selloRetiro.ok && _selloRetiro.aprobadoAt ? _selloRetiro.aprobadoAt : _ahora.toISOString();
  try{
    const _extra = {
      aprobado_at: _horaAt, aprobado_hora: _hora,
      etapa: completo?'RETIRO_V2_COMPLETO':'RETIRO_V2_PARCIAL',
      parcial:!completo, monto_pagado:pagadoAcum, monto_restante:restante, monto_total:montoTotal,
      operador:(deps.window.operador&&(deps.window.operador.usuario||deps.window.operador.nombre))||'panel'
    };
    if(completo && _esRetiroInstrumento){
      _extra.retiro_aprobado_hora_exacta = _hora;
      _extra.retiro_aprobado_servidor = !!(_selloRetiro && _selloRetiro.ok);
      _extra.observacion = 'Retiro transferido a las '+_hora+' hs.';
    }
    if(_ajustado){
      _extra.monto_corregido = montoTotal;
      _extra.monto_declarado_original = _decOrig;
      _extra.motivo_ajuste = _motivoAjuste;
    }
    // Respaldo SOLO si la RPC falló: si no, duplicaríamos el progreso.
    if((!completo || _hayProgreso) && (!_rp || (!_rp.ok && !_rp.uncertain))){
      // CONSERVANDO los pagos ya anotados: el respaldo los pisaba y se perdía el detalle de lo cobrado.
      let _rpPrev = {};
      try{
        const _sol = ((deps.window.V154P && deps.V154P.solicitudes) || []).find(function(x){ return String(x.ID||x.SOLICITUD_ID||0)===String(st.id); });
        let _mPrev = (_sol && (_sol.METADATA!==undefined ? _sol.METADATA : _sol.metadata)) || {};
        if(typeof _mPrev==='string'){ try{ _mPrev = JSON.parse(_mPrev); }catch(_e){ _mPrev = {}; } }
        _rpPrev = (_mPrev && _mPrev.retiro_parcial) || {};
      }catch(_e){}
      const _pagosPrev = Array.isArray(_rpPrev.pagos) ? _rpPrev.pagos.slice() : [];
      _pagosPrev.push({ monto: total, fecha: new Date().toISOString(),
        operador: (deps.window.operador&&(deps.window.operador.usuario||deps.window.operador.nombre))||'panel',
        desde: _desde || null, respaldo_panel: true });
      _extra.retiro_parcial = Object.assign({}, _rpPrev, { pagado:pagadoAcum, total:montoTotal, restante:restante, pagos:_pagosPrev });
    }
    if(completo && filaHist && filaHist.id){
      try{
        await deps.supabaseClient.from('historial_ops').update({
          notas:_notaHistorial+' · Transferido a las '+_hora+' hs.'+(_selloRetiro&&_selloRetiro.ok?'':' · sello servidor pendiente')
        }).eq('id',filaHist.id);
      }catch(_e){}
    }
    // Va DESPUÉS de la RPC a propósito: deja el estado correcto aunque la RPC lo haya marcado completo.
    const _ru = await deps.window.actualizarSolicitudPortal(String(st.id), _estadoFinal, _extra);
    // NO silencioso: si esto falla el retiro queda con el estado VIEJO. Un retiro ya saldado que
    // no llega a marcarse PAGADA se queda "en proceso" para siempre y nadie se entera.
    if(!_ru || _ru.error){
      try{ deps.toast('⚠ El retiro se pagó pero la solicitud quedó con el estado anterior','red'); }catch(_e){}
      try{ deps.alert('⚠️ Se pagó '+deps.money(total)+', pero la solicitud NO pasó a '+_estadoFinal+'.\n\n'
        + 'Va a seguir figurando con el estado viejo (por eso a veces un retiro ya saldado queda "en proceso").\n\n'
        + 'Cerralo desde el botón 💸 En proceso cuando puedas.'); }catch(_e){}
    }
  }catch(e){
    try{ deps.toast('⚠ El retiro se pagó pero falló actualizar la solicitud · revisalo','red'); }catch(_e){}
    try{ deps.alert('⚠️ El retiro se pagó ('+deps.money(total)+') pero falló actualizar la solicitud:\n\n'
      + ((e&&e.message)||String(e)) + '\n\nQuedó con el estado anterior — revisalo en 💸 En proceso.'); }catch(_e){}
  }
  try{
    const msg = completo
      ? '✅ Completamos tu retiro. Te transferimos '+deps.money(total)+' a las '+_hora+' hs. ¡Listo!'
      : '💸 Te transferimos '+deps.money(total)+' de tu retiro a las '+_hora+' hs · restan '+deps.money(restante)+'. El resto en cuanto se libere otra billetera.';
    // La solicitud ya está en su estado final (PAGADA/EN_PROCESO) → se lo pasamos explícito.
    // El motivo va UNA vez: si ya se le dijo este mismo motivo, no se repite en cada cuota.
    const _avisarAjuste = _ajustado && _motivoAjuste && _motivoAjuste !== String(st._motivoAvisado||'');
    const _pre = _avisarAjuste ? ('📝 Ajustamos tu retiro a '+deps.money(montoTotal)+'. '+_motivoAjuste+'\n') : '';
    // Al chat VIVO del portal (D-99): antes iba a la generación de chat que el portal ya no lee, o
    // sea a ningún lado. Si no tiene conversación abierta se le abre una (Juan, 2/11).
    const _txtAviso = _pre+(st.obs?st.obs+'\n':'')+msg;
    if(typeof deps.window.avisarJugadorEnChat === 'function') await deps.window.avisarJugadorEnChat(st.usuario, _txtAviso);
    else await deps.notificarUsuarioEnChat(st.usuario, _txtAviso, st.id, _estadoFinal);
  }catch(_e){}
  // Canal EXTRA: push directo con título/cuerpo claros del parcial (no depende del chat_thread).
  try{ notificarRetiroParcialPush(st.usuario, total, pagadoAcum, montoTotal, completo); }catch(_e){}
  try{ deps._trazaFin('ok', filaHist?.id); }catch(_e){}
  deps.toast(completo?('✅ Retiro completo · '+deps.money(total)):('💸 Parcial '+deps.money(total)+' · restan '+deps.money(restante)), completo?'green':'yellow');
  try{ await deps.sincronizarBilleterasChunior(true); }catch(_e){}
  try{ await deps.cargarHistorial(); }catch(_e){}
  try{ deps.renderBillerasInicio(); }catch(_e){}
  try{ if(typeof deps.cargarSolicitudesPortal==='function') await deps.cargarSolicitudesPortal(true); }catch(_e){}
  deps.cerrarRetiroV2();
  try{ if(typeof deps.cerrarExpedienteSolicitud === 'function') deps.cerrarExpedienteSolicitud(); else if(deps.window.cerrarExpedienteSolicitud) deps.window.cerrarExpedienteSolicitud(); }catch(_e){}
  try{ if(typeof deps.cerrarPortalJobModal === 'function') deps.cerrarPortalJobModal(); else if(deps.window.cerrarPortalJobModal) deps.window.cerrarPortalJobModal(); }catch(_e){}
};
api._rv2Finalizar = async function(){
  if(_rv2Cerrando){
    try{ deps.toast('El retiro ya se está cerrando · esperá','yellow'); }catch(_e){}
    return;
  }
  _rv2Cerrando = true;
  try{ return await _rv2FinalizarInterno.apply(this, arguments); }
  finally{ _rv2Cerrando = false; }
};


  // Aviso de retiro parcial al usuario por PUSH (si tiene push suscripto). Reemplaza el chat, que no siempre llega.
  function notificarRetiroParcialPush(usuario, montoParcial, pagado, total, completado){
    if(!usuario || !deps.window.PUSH_API_URL) return;
    const title = completado ? "BET300 · ¡Retiro completado! 🎉" : "BET300 · Pago de tu retiro 💸";
    const body = completado
      ? ("¡Listo! Te pagamos "+deps.money(montoParcial)+". Total: "+deps.money(pagado)+". Revisá tu cuenta.")
      : ("Te transferimos "+deps.money(montoParcial)+". Vas "+deps.money(pagado)+" de "+deps.money(total)+".");
    try{
      deps.fetch(deps.window.PUSH_API_URL,{ method:"POST",
        headers:{"Content-Type":"application/json","x-push-secret":deps.window.PUSH_SECRET||""},
        // tag COMPARTIDO con la notificación local del portal ("¡Retiro procesado!"): al usar el
        // mismo tag el SO las colapsa en UNA sola en vez de mostrar dos avisos del mismo pago.
        // Se mantienen los dos canales porque el push llega aunque el portal esté cerrado.
        body:JSON.stringify({usuario:usuario, title:title, body:body, url:"/", tag:"bet300-retiro"}) }).catch(function(){});
    }catch(_e){}
  }

api.v154pRegistrarParcial = function(id){ return deps.window.abrirModalRetiroV2(id, {modoParcial:true}); };

    return { globals: api, notificarRetiroParcialPortal, _rv2LeerSaldo, notificarRetiroParcialPush, _rv2RenderConfirmar };
  }
  return Object.freeze({ create, dependencies });
});
/* Portal: operation-modal. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalOperationModal = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["V154P","alert","billeteras","cargarBilleteras","cerrarPortalJobModal","document","ejecutarSolicitudPortalSimple","esc","fecha","getBilleraLanding","money","normalizar","pcAliasesHist","pcOperativa","portalCheckDiferencia","setTimeout","supabaseClient","toast","v154pRegistrarParcial","window"]);
  function create(deps){
const api = {};

  function esc(v){
    if(typeof deps.escapeHtml === 'function') return deps.escapeHtml(v);
    if(typeof deps.window?.escapeHtml === 'function') return deps.window.escapeHtml(v);
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function fmtMoney(v){
    if(typeof deps.money === 'function') return deps.money(v);
    if(typeof deps.window?.money === 'function') return deps.window.money(v);
    return '$' + Math.abs(Number(v || 0)).toLocaleString('es-AR');
  }
  function fmtFecha(v){
    if(typeof deps.fecha === 'function') return deps.fecha(v);
    if(typeof deps.window?.formatFecha === 'function') return deps.window.formatFecha(v);
    return v ? new Date(v).toLocaleString('es-AR') : '—';
  }
  // fmtFecha da "16/7 · 01:34 p. m.". El flujo quiere SOLO la hora: cortar los últimos 8
  // caracteres dejaba "34 p. m." (el minuto suelto). Se saca la hora de verdad.
  function soloHora(v){
    if(!v) return "";
    try{
      return new Date(v).toLocaleTimeString("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        hour: "2-digit", minute: "2-digit", hour12: false
      });
    }catch(_e){ return String(fmtFecha(v)).trim(); }
  }

  function portalParseMonto(v){
    const raw = String(v ?? '').trim().replace(/\$/g,'').replace(/\s/g,'');
    if(!raw) return 0;
    // Acepta 2000, 2.000, 2,000.50 o 2000,50 sin romper edición.
    let s = raw;
    if(s.includes(',') && s.includes('.')) s = s.replace(/\./g,'').replace(',', '.');
    else if(s.includes(',') && !s.includes('.')) s = s.replace(',', '.');
    else if(/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g,'');
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }
  function portalInputVal(id){ return (deps.document.getElementById(id)?.value || '').trim(); }
  function portalSolicitudById(id){
    return deps.V154P.solicitudes.find(x => Number(x.ID || x.SOLICITUD_ID) === Number(id));
  }
  function portalBilleteraPreferida(s){
    const id = s?.ID_BILLETERA || s?.BILLETERA_ID || '';
    let b = id ? (deps.billeteras || []).find(x => String(x.ID_BILLETERA) === String(id)) : null;
    if(!b && typeof deps.getBilleraLanding === 'function') b = deps.getBilleraLanding();
    if(!b) b = (deps.billeteras || []).find(x => deps.normalizar(x.ACTIVA)==='SI') || (deps.billeteras || [])[0] || null;
    return b;
  }
  function portalEnsureModal(){
    let el = deps.document.getElementById('portalJobModal');
    if(el) return el;
    el = deps.document.createElement('div');
    el.id = 'portalJobModal';
    el.style.cssText = 'display:none;position:fixed;top:82px;left:50%;transform:translateX(-50%);z-index:99999;width:min(420px,calc(100vw - 26px));';
    el.innerHTML = `
      <div style="display:flex;flex-direction:column;max-height:68vh;background:#111827;border:1px solid #2b3446;border-radius:18px;box-shadow:0 18px 55px rgba(0,0,0,.45);padding:14px;color:#fff">
        <div style="flex:0 0 auto;display:flex;justify-content:space-between;gap:10px;align-items:flex-start;margin-bottom:10px">
          <div>
            <div style="font-size:17px;font-weight:900">Aprobar portal</div>
            <div id="portalJobSub" class="small" style="color:#94a3b8;margin-top:3px"></div>
          </div>
          <div style="display:flex;gap:6px;align-items:center">
            <!-- El cartel nuevo de Aprobar (cartel-aprobar.js). La elección queda en esta PC. -->
            <button class="mini-btn" style="background:transparent;border:1px solid #3b4654;padding:7px 10px" type="button" onclick="if(window.nodoCartelVista) nodoCartelVista('nuevo')" title="El cartel nuevo de Aprobar: cada billetera es el botón">✨ Probar el nuevo</button>
            <button class="mini-btn" style="background:#374151;padding:7px 10px" type="button" onclick="cerrarPortalJobModal()">Cerrar</button>
          </div>
        </div>
        <!-- Sólo esta parte scrollea: es la que crece sola cuando llegan el vínculo, el bono y
             las alertas. Lo de abajo (monto, billetera, botones) queda fijo. -->
        <div id="portalJobScroll" style="flex:1 1 auto;overflow-y:auto;overflow-x:hidden;min-height:0">
        <!-- Lo que declaró el usuario (referencia, solo lectura) -->
        <div style="background:#0d1320;border:1px solid #243049;border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:13px">
          <div style="color:#64748b;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;margin-bottom:7px">Lo que declaró el usuario</div>
          <div id="portalJobRef" style="display:grid;grid-template-columns:1fr 1fr;gap:5px 14px;color:#cbd5e1"></div>
          <div id="portalJobPromo" style="margin-top:8px"></div>
          <div id="portalJobCobro" style="margin-top:6px"></div>
          <div id="portalJobAlertas" style="margin-top:6px"></div>
          <div id="portalJobFichas" style="display:none;margin-top:8px;padding-top:8px;border-top:1px solid #243049;font-size:13px"></div>
        </div>

        </div><!-- /portalJobScroll -->

        <!-- Acción del operador -->
        <div style="flex:0 0 auto;display:grid;grid-template-columns:1fr 1fr;gap:11px;align-items:end">
          <div>
            <label style="font-weight:800">Monto a procesar</label>
            <input id="portalJobMontoAprobado" type="text" inputmode="numeric" autocomplete="off" oninput="portalCheckDiferencia()" style="width:100%;height:44px;border-color:#22c55e;font-weight:900;font-size:21px">
          </div>
          <div>
            <label>Billetera destino</label>
            <select id="portalJobBilletera" style="width:100%;height:44px"></select>
          </div>
          <div id="portalJobDiferencia" style="display:none;grid-column:1/-1;background:#3b0d0d;border:1px solid #7f1d1d;color:#fca5a5;border-radius:9px;padding:8px 11px;font-size:12px;font-weight:800"></div>
          <div style="grid-column:1/-1">
            <label>Obs. <span class="small" style="color:#64748b">(opcional)</span></label>
            <textarea id="portalJobObs" rows="2" style="width:100%;resize:vertical" placeholder="Ej: declaró 10.000 pero el comprobante real es 2.000"></textarea>
          </div>
        </div>
        <div id="portalJobResultado" style="flex:0 0 auto;margin-top:9px"></div>
        <!-- De dónde viene el usuario: una línea corta al lado de los botones, donde sobra lugar (Juan, 21/11). -->
        <div style="flex:0 0 auto;display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:12px">
          <div id="portalJobVinculo" style="flex:1 1 auto;min-width:0;font-size:12px;color:#94a3b8;line-height:1.3"></div>
          <button id="portalJobParcialBtn" class="mini-btn" style="background:#7c3aed;display:none" type="button" onclick="portalJobIrParcial()" title="Pagar el retiro por partes / desde varias billeteras">💸 Parcial</button>
          <button class="mini-btn" style="background:#374151" type="button" onclick="cerrarPortalJobModal()">Cancelar</button>
          <button id="portalJobEnviarBtn" class="mini-btn green" type="button" onclick="confirmarPortalJobModal()">Aprobar</button>
        </div>
      </div>`;
    deps.document.body.appendChild(el);
    return el;
  }
  function portalPoblarBilleteras(sel, s){
    if(!sel) return;
    const pref = portalBilleteraPreferida(s);
    const opts = (deps.billeteras || []).map(b => {
      const selected = pref && String(pref.ID_BILLETERA) === String(b.ID_BILLETERA) ? ' selected' : '';
      const nombre = deps.esc(b.NOMBRE_VISIBLE || b.ID_BILLETERA || 'Billetera');
      return `<option value="${deps.esc(b.ID_BILLETERA)}"${selected}>${nombre} — ${deps.money(b.SALDO||0)}</option>`;
    }).join('');
    sel.innerHTML = opts || '<option value="">Sin billeteras disponibles</option>';
  }
  api.cerrarPortalJobModal = function(){
    const el = deps.document.getElementById('portalJobModal');
    if(el) el.style.display = 'none';
  };
  api.portalCheckDiferencia = function(){
    const modal = deps.document.getElementById('portalJobModal');
    const inp = deps.document.getElementById('portalJobMontoAprobado');
    const box = deps.document.getElementById('portalJobDiferencia');
    if(!modal || !inp || !box) return;
    const declarado = Math.abs(portalParseMonto(modal.dataset.montoDeclarado || '0'));
    const actual = Math.abs(portalParseMonto(inp.value || '0'));
    if(actual && declarado && actual !== declarado){
      box.style.display = 'block';
      box.textContent = '⚠ Distinto de lo declarado (' + deps.money(declarado) + ' → ' + deps.money(actual) + '). Anotá el motivo en Obs.';
      inp.style.borderColor = '#ef4444';
    } else {
      box.style.display = 'none';
      inp.style.borderColor = '#22c55e';
    }
    // Vista previa del bono con el tope ya aplicado: el operador ve el monto REAL que
    // se va a acreditar antes de aprobar, no solo el porcentaje.
    try{
      const pel = deps.document.getElementById('portalJobPromo');
      const pv  = deps.document.getElementById('portalJobBonoPreview');
      if(pel && pv){
        const pct  = Number(pel.dataset.bonoPct||0);
        const tope = Number(pel.dataset.bonoMax||0);
        if(pct > 0 && actual > 0){
          const bruto = Math.round(actual * pct / 100);
          const real  = tope > 0 ? Math.min(bruto, tope) : bruto;
          pv.innerHTML = real < bruto
            ? 'Se acreditan <b style="color:#fbbf24">'+deps.esc(deps.money(real))+'</b> (el '+pct+'% daba '+deps.esc(deps.money(bruto))+' — <b>tope aplicado</b>)'
            : 'Se acreditan <b style="color:#22c55e">'+deps.esc(deps.money(real))+'</b>';
        } else pv.textContent = '';
      }
    }catch(_e){}
  };
  // ── El bono de primer ingreso ──────────────────────────────────────────────────────────────
  // Una sola pregunta por jugador, para los dos carteles, "Aprobar" y la cola (Juan, 26/12: "hasta 2 min en revisar
  // todo antes de permitir aceptar una carga"). Medido en P4: de 347 jugadores que cargaron en un día, 344 ya lo habían
  // cobrado, y se preguntaba en cada cartel con el botón apagado hasta que el servidor contestara. El que ya lo cobró
  // no vuelve a ser "primer ingreso", así que se anota en la PC; y si la oficina no tiene la promo no se pregunta por
  // cada uno. Contesta { estado:'si', pct, max, … }, { estado:'no' } o { estado:'sin' } si no se pudo saber.
  const BONO_YA = 'nodo_bono_ya_v1', DIA_MS = 86400000, BONO_YA_DIAS = 3;
  const PROMO_VIVA_MS = 3 * 60000, SIN_PROMO_MS = 10 * 60000;
  const _promos = new Map();            // usuario → { p: la pregunta, dato, en }
  let _sinPromo = { pc:'', hasta:0 };
  let _bonoYa = null;                   // usuario → día en que se supo
  let _promoTanda = null;
  function _claveUsuario(u){ return String(u||'').trim().toLowerCase(); }
  function _oficina(){ return String(deps.pcOperativa||deps.window.pcOperativa||'').trim().toUpperCase(); }
  function _bonoYaLeer(){
    if(_bonoYa) return _bonoYa;
    let m = null;
    try{ m = JSON.parse(deps.window.localStorage.getItem(BONO_YA) || '{}'); }catch(_e){ m = null; }
    _bonoYa = (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
    const desde = Math.floor(Date.now() / DIA_MS) - BONO_YA_DIAS;
    Object.keys(_bonoYa).forEach(function(k){ if(!(Number(_bonoYa[k]) > desde)) delete _bonoYa[k]; });
    return _bonoYa;
  }
  function _bonoYaGuardar(){ try{ deps.window.localStorage.setItem(BONO_YA, JSON.stringify(_bonoYa || {})); }catch(_e){} }
  // Lo que ya se sabe, sin preguntar. null = hay que preguntar.
  function nodoPromoSabida(usuario){
    const u = _claveUsuario(usuario);
    if(!u) return { estado:'no' };
    const c = _promos.get(u);
    if(c && c.dato && Date.now() - c.en < PROMO_VIVA_MS) return c.dato;
    if(_sinPromo.pc === _oficina() && Date.now() < _sinPromo.hasta) return { estado:'no' };
    if(_bonoYaLeer()[u]) return { estado:'no', ya:true };
    return null;
  }
  function nodoPromoDe(usuario, forzar){
    const u = _claveUsuario(usuario);
    const sabida = forzar ? null : nodoPromoSabida(u);
    if(sabida) return Promise.resolve(sabida);
    if(!u) return Promise.resolve({ estado:'no' });
    const c = _promos.get(u);
    if(!forzar && c && !c.dato) return c.p;          // ya se está preguntando
    const fila = { p:null, dato:null, en:0 };
    fila.p = (async function(){
      let dato = { estado:'sin' };
      const pc = _oficina();
      try{
        const r = await deps.supabaseClient.rpc('panel_promo_primer_ingreso',{p_secret:deps.window.PANEL_DATA_SECRET,p_pc_codigo:(deps.pcOperativa||deps.window.pcOperativa||''),p_usuario:String(usuario).trim()});
        if(r && r.error) throw r.error;
        const d = typeof (r && r.data) === 'string' ? JSON.parse(r.data) : (r && r.data);
        if(!d || typeof d !== 'object') throw new Error('el servidor no contestó si le toca');
        if(d.primer_ingreso === false){ dato = { estado:'no', ya:true }; _bonoYaLeer()[u] = Math.floor(Date.now() / DIA_MS); _bonoYaGuardar(); }
        else if(!d.promo_activa){ dato = { estado:'no' }; _sinPromo = { pc:pc, hasta:Date.now() + SIN_PROMO_MS }; }
        else if(!(Number(d.bono_pct) > 0)) dato = { estado:'no' };
        else dato = { estado:'si', pct:Number(d.bono_pct)||0, max:Number(d.bono_max)||0,
          billeteraId:String(d.promo_billetera_id||''), billeteraNombre:String(d.promo_billetera_nombre||''),
          // La cuenta donde cobra ya recibió el bono con otro usuario: lo decide el operador, no sale solo.
          compartida:!!d.cuenta_compartida, otros:Number(d.otros_con_bono)||0, otrosUsuarios:String(d.otros_usuarios||''),
          push:!!d.push, app:!!d.app };
      }catch(e){ console.warn('[promo]', e); }
      fila.dato = dato; fila.en = Date.now();
      if(dato.estado === 'sin' && _promos.get(u) === fila) _promos.delete(u);   // la próxima vez se vuelve a preguntar
      return dato;
    })();
    _promos.set(u, fila);
    return fila.p;
  }
  // Se acreditó el bono: ya no le toca. Se revirtió: puede volver a tocarle.
  function nodoBonoDado(usuario){ const u = _claveUsuario(usuario); if(!u) return; _promos.delete(u); _bonoYaLeer()[u] = Math.floor(Date.now() / DIA_MS); _bonoYaGuardar(); }
  function nodoBonoOlvidar(usuario){ const u = _claveUsuario(usuario); if(!u) return; _promos.delete(u); delete _bonoYaLeer()[u]; _bonoYaGuardar(); }
  // Entró una carga: se pregunta en segundo plano, de a uno, y al abrir el cartel ya se sabe.
  function nodoPromoAlLlegar(solicitudes){
    if(_promoTanda || !Array.isArray(solicitudes)) return;
    const faltan = new Set();
    solicitudes.forEach(function(s){
      if(String(s.TIPO||s.TIPO_SOLICITUD||'').toUpperCase() !== 'CARGA') return;
      if(deps.window._estadoYaCerrado && deps.window._estadoYaCerrado(s.ESTADO)) return;
      const u = _claveUsuario(s.USUARIO);
      if(u && !nodoPromoSabida(u)) faltan.add(u);
    });
    if(!faltan.size) return;
    _promoTanda = (async function(){
      for(const u of Array.from(faltan).slice(0, 40)){
        if((await nodoPromoDe(u)).estado === 'sin') break;      // el servidor no contesta: se prueba en la próxima vuelta
      }
    })().catch(function(){}).then(function(){ _promoTanda = null; });
  }
  try{ Object.assign(deps.window, { nodoPromoSabida, nodoPromoDe, nodoBonoDado, nodoBonoOlvidar, nodoPromoAlLlegar }); }catch(_e){}

  async function portalRenderPromo(usuario, tipo){
    const el = deps.document.getElementById('portalJobPromo');
    if(!el) return;
    el.innerHTML=''; el.dataset.bonoPct='0'; el.dataset.bonoMax='0'; el.dataset.promoBilleteraId=''; el.dataset.promoBilleteraNombre='';
    // El bono de primer ingreso es de CARGAS (sólo se aplica si tipo==='CARGA'). En un retiro salía igual,
    // con "Cargar con bono" tildado: ruido que confunde (Juan, 8/11: "es un retiro, para qué el bono ahí").
    if(String(tipo||'CARGA').toUpperCase() !== 'CARGA') return;
    const u = String(usuario||'').trim();
    if(!u) return;
    el.dataset.de = _claveUsuario(u);
    try{
      const p = await nodoPromoDe(u);
      if(p.estado !== 'si' || el.dataset.de !== _claveUsuario(u)) return; // no aplica, o ya se abrió el cartel de otro
      const d = { bono_pct:p.pct, bono_max:p.max, promo_billetera_id:p.billeteraId, promo_billetera_nombre:p.billeteraNombre,
        push:p.push, app:p.app, cuenta_compartida:p.compartida, otros_con_bono:p.otros, otros_usuarios:p.otrosUsuarios };
      el.dataset.bonoPct=String(d.bono_pct);
      // TOPE del bono (lo fija la RPC, hoy $50.000). Sin esto una carga de $520.000
      // regalaba $260.000: el bono se calculaba como % puro, sin techo.
      el.dataset.bonoMax=String(Number(d.bono_max)||0);
      el.dataset.promoBilleteraId=String(d.promo_billetera_id||'');
      el.dataset.promoBilleteraNombre=String(d.promo_billetera_nombre||'');
      const reqs = '🔔 Push '+(d.push?'✅':'❌')+' &nbsp;·&nbsp; 📱 App '+(d.app?'✅':'❌');
      const _bmax = Number(d.bono_max)||0;
      const _topeTxt = _bmax ? ` <span style="color:#fbbf24">· tope ${deps.esc(deps.money(_bmax))}</span>` : '';
      // El bono se controla por USUARIO, pero la misma persona puede abrir otro usuario y volver
      // a cobrarlo. Lo único que no puede cambiar es la cuenta donde cobra. Si esa cuenta ya
      // recibió el bono con otro usuario, avisamos y dejamos el tilde APAGADO: no lo bloqueamos
      // (puede ser familia compartiendo cuenta) pero que sea una decisión y no el default.
      const _cuentaRepetida = !!d.cuenta_compartida;
      const _avisoCuenta = _cuentaRepetida ? `
        <div style="background:rgba(251,191,36,.12);border:1px solid rgba(251,191,36,.42);border-radius:9px;padding:7px 9px;margin-top:8px">
          <div style="font-weight:800;color:#fbbf24;font-size:12.5px">⚠️ La cuenta donde cobra ya recibió el bono con ${Number(d.otros_con_bono)||0} usuario${(Number(d.otros_con_bono)||0)===1?'':'s'} más</div>
          <div style="font-size:11px;color:#cbd5e1;margin-top:3px;word-break:break-word">${deps.esc(String(d.otros_usuarios||''))}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:4px">Puede ser familia o pareja compartiendo cuenta. Si corresponde darlo, tildá el bono.</div>
        </div>` : '';
      el.innerHTML = `<div style="background:rgba(34,197,94,.1);border:1px solid rgba(34,197,94,.35);border-radius:10px;padding:9px 11px">
        <div style="font-weight:900;color:#22c55e">🎁 PRIMER INGRESO — bono ${d.bono_pct}%${_topeTxt}</div>
        <div style="font-size:12px;color:#cbd5e1;margin-top:3px">${reqs}</div>
        ${_avisoCuenta}
        <label style="display:flex;align-items:center;gap:7px;margin-top:7px;font-size:13px;font-weight:700;cursor:pointer">
          <input type="checkbox" id="portalJobBonoChk" ${_cuentaRepetida?'':'checked'}> Cargar con bono (+${d.bono_pct}% en billetera ${deps.esc(d.promo_billetera_nombre||'PROMO')})
        </label>
        <div id="portalJobBonoPreview" style="font-size:11px;color:#94a3b8;margin-top:4px"></div>
        ${(!d.promo_billetera_id)?'<div style="font-size:11px;color:#fca5a5;margin-top:4px">⚠ No encontré la billetera PROMO de esta oficina (revisá que exista una con \"PROMO\" en el nombre).</div>':''}
      </div>`;
      // La tarjeta llega async (después de que el modal ya pintó el monto) → recalcular
      // la vista previa del bono ahora que ya sabemos el % y el tope.
      try{ deps.portalCheckDiferencia(); }catch(_e){}
    }catch(e){ console.warn('[promo]',e); }
  }
  async function portalRenderVinculo(usuario){
    const el = deps.document.getElementById('portalJobVinculo');
    if(!el) return;
    const u = String(usuario||'').toLowerCase().trim();
    if(!u){ el.innerHTML=''; return; }
    el.dataset.usuario = u;
    delete el.dataset.vinculoId;
    el.innerHTML = '';
    try{
      const pcs = (typeof deps.pcAliasesHist==='function') ? deps.pcAliasesHist() : [String(deps.pcOperativa||'')];
      deps.window.NodoSalud?.begin('IDENTIDAD')?.record('DATA','OK','PORTAL_VINCULO_READ');
      // El mismo usuario puede venir escrito distinto (con o sin acento, mayúsculas): se busca como lo escribió,
      // sin acentos, y como figura en Agentes según la última operación que anduvo (Juan, 21/11).
      const { data } = await deps.supabaseClient.from('usuarios_portal_vinculos')
        .select('id,estado_vinculo,fuente')
        .in('pc_codigo', pcs).in('usuario', variantesUsuario(u)).limit(1);
      if(el.dataset.usuario !== u) return;   // se abrió otra solicitud mientras tanto
      el.innerHTML = vinculoHtml((data && data[0]) || null, deps.esc);
      if(data && data[0]) el.dataset.vinculoId = data[0].id;
    }catch(e){ el.innerHTML=''; }
  }
  function sinAcentos(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,''); }
  function variantesUsuario(u){
    const out = [u, sinAcentos(u)];
    try{
      const rec = typeof deps.window.nodoAliasCasinoRecordado === 'function' ? deps.window.nodoAliasCasinoRecordado(u) : '';
      if(rec) out.push(String(rec).toLowerCase().trim(), sinAcentos(String(rec).toLowerCase().trim()));
    }catch(_e){}
    return out.filter(function(x, i){ return x && out.indexOf(x) === i; });
  }
  // Para el operador, en castellano: nada de VINCULADO, CSV_WHATICKET ni códigos de importación.
  const FUENTES = { CSV_WHATICKET:'base de WhatsApp', OPERADOR_PANEL:'lo cargó un operador',
    PORTAL_PRIMER_INGRESO:'entró por el portal', SOPORTE_AUTO:'por el chat de soporte' };
  function vinculoHtml(v, esc){
    if(!v) return '<span title="Este usuario nunca pasó por la validación: no tiene teléfono vinculado.">⚪ Sin vínculo</span>';
    const est = String(v.estado_vinculo||'').toUpperCase();
    const txt = est==='VINCULADO' ? '🟢 Vinculado' : est==='BLOQUEADO' ? '🔴 Vínculo bloqueado'
      : est==='PENDIENTE' ? '🟡 Vínculo sin confirmar' : est==='DUPLICADO' ? '🟡 Teléfono repetido con otro usuario' : '🟡 Vínculo a revisar';
    const de = FUENTES[String(v.fuente||'').toUpperCase().replace(/[-\s]+/g,'_')] || '';
    let html = '<span>'+esc(txt)+(de ? ' <span style="color:#64748b">· '+esc(de)+'</span>' : '')+'</span>';
    if(est==='PENDIENTE') html += ' <button class="mini-btn green" style="font-size:11px;padding:3px 7px;margin-left:4px" onclick="portalConfirmarVinculo()">Confirmar</button>';
    return html;
  }
  api._vinculoHtml = vinculoHtml;
  api._variantesUsuario = variantesUsuario;
  api.portalConfirmarVinculo = async function(){
    const el = deps.document.getElementById('portalJobVinculo');
    const id = el && el.dataset.vinculoId;
    if(!id) return;
    try{
      const operador = (deps.window.operador?.usuario || deps.window.operador?.nombre || 'panel');
      const { error } = await deps.supabaseClient.rpc('panel_vinculo_confirmar',{p_secret:deps.window.PANEL_DATA_SECRET,p_id:Number(id),p_operador:operador});
      if(error) throw error;
      if(typeof deps.toast==='function') deps.toast('Vínculo confirmado','green');
      portalRenderVinculo(el.dataset.usuario || '');
    }catch(e){ deps.alert('No se pudo confirmar el vínculo: '+(e.message||e)); }
  };
  api.abrirModalPortalSolicitud = async function(id){
    const s = portalSolicitudById(id);
    if(!s) return deps.alert('Solicitud no encontrada');
    try{ await deps.cargarBilleteras(false); }catch(e){}
    const el = portalEnsureModal();
    el.dataset.solicitudId = String(id);
    const tipo = String(s.TIPO || s.TIPO_SOLICITUD || '').toUpperCase() || 'CARGA';
    const monto = Number(s.MONTO_REAL || s.MONTO_DECLARADO || 0);
    const _titular = s.TITULAR || s.NOMBRE_COMPLETO || '—';
    const _destino = s.DESTINO || s.BILLETERA_NOMBRE || '—';
    deps.document.getElementById('portalJobSub').textContent = '#'+id+' · '+(s.USUARIO||'')+' · '+tipo+' · '+deps.fecha(s.FECHA_CREACION || s.FECHA);
    // Info del retiro más clara (importado del nodo del colega): en RETIRO, titular GRANDE + CBU
    // del que solicita con botón de copiar; en carga se mantiene compacto.
    const _esRetiroJob = tipo==='RETIRO';
    const _hayCelulares = !!(deps.window.ctrlElectron && deps.window.ctrlElectron.celularesAbrirEn && typeof deps.window.nodoAbrirBilleteraDeModal === 'function');
    const _cbuJob = _esRetiroJob ? String(s.CBU||s.CVU||s.CBU_ALIAS||s.RETIRO_ALIAS_CBU||s.ALIAS_CBU||(_destino!=='—'?_destino:'')||'').trim() : '';
    // Badge de tipo (prioriza la vista): verde CARGA ⬆️ · naranja RETIRO ⬇️ + monto declarado.
    const _tipoBadge = _esRetiroJob
      ? '<span style="display:inline-block;background:rgba(251,146,60,.15);color:#fb923c;border:1px solid rgba(251,146,60,.4);border-radius:999px;padding:2px 10px;font-size:11px;font-weight:900">⬇️ RETIRO</span>'
      : '<span style="display:inline-block;background:rgba(34,197,94,.15);color:#22c55e;border:1px solid rgba(34,197,94,.4);border-radius:999px;padding:2px 10px;font-size:11px;font-weight:900">⬆️ CARGA</span>';
    let _refHtml = '<div style="grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px">'+_tipoBadge+'<span style="font-size:16px;font-weight:900;color:#fff">'+deps.esc(deps.money(monto))+'</span></div>';
    if(_esRetiroJob){
      _refHtml += '<div style="grid-column:1/-1"><span style="color:#64748b;font-size:11px;text-transform:uppercase;font-weight:800">Titular</span>'
        + '<div style="font-size:19px;font-weight:900;color:#fff;line-height:1.15">'+deps.esc(_titular)+'</div></div>';
      if(_cbuJob){
        _refHtml += '<div style="grid-column:1/-1"><button type="button" onclick="portalCopiarCbu(this)" data-valor="'+deps.esc(_cbuJob)+'" title="Tocá para copiar" style="display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;cursor:pointer;background:#0d1117;border:1px solid rgba(251,146,60,.5);border-radius:9px;padding:8px 11px;color:#e6edf3;margin-top:6px"><span style="min-width:0;flex:1"><span style="display:block;font-size:10px;font-weight:800;text-transform:uppercase;color:#8b949e">CBU / Alias del que retira · tocá para copiar</span><span style="display:block;font-family:ui-monospace,monospace;font-size:15px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+deps.esc(_cbuJob)+'</span></span><span class="pcopy-ico" style="font-size:15px">📋</span></button></div>';
      }
      // Pagar desde el celular de la billetera (Juan, 21/12): copia el alias/CBU y abre la billetera elegida en
      // "Billetera destino" en su celular (renderer/core/celulares.js). Sólo en NODO de escritorio.
      if(_hayCelulares){
        _refHtml += '<div style="grid-column:1/-1;margin-top:6px"><button type="button" class="mini-btn" data-para="retiro" data-valor="'+deps.esc(_cbuJob)+'" onclick="nodoAbrirBilleteraDeModal(this)" oncontextmenu="event.preventDefault();nodoAbrirBilleteraDeModal(this,true)" title="Copia el alias/CBU y abre en su celular la billetera de abajo (Billetera destino) · clic derecho: elegir otro celular" style="width:100%;background:#10283f;border:1px solid #3b9eff;color:#dbeeff;font-weight:800">📱 Abrir billetera y copiar el alias</button></div>';
      }
    } else {
      // CARGA prolijo: titular (quien transfiere) prominente + destino declarado (billetera que usó).
      _refHtml += '<div style="grid-column:1/-1"><span style="color:#64748b;font-size:11px;text-transform:uppercase;font-weight:800">Titular que transfiere</span>'
        + '<div style="font-size:17px;font-weight:900;color:#fff;line-height:1.15">'+deps.esc(_titular)+'</div></div>'
        + ((_destino&&_destino!=='—') ? '<div style="grid-column:1/-1;margin-top:3px"><span style="color:#64748b">Destino declarado:</span> <b style="color:#e6edf3">'+deps.esc(_destino)+'</b></div>' : '')
        // Ver en el celular de la billetera si entró la plata (Juan, 21/12).
        + (_hayCelulares ? '<div style="grid-column:1/-1;margin-top:6px"><button type="button" class="mini-btn" data-para="carga" onclick="nodoAbrirBilleteraDeModal(this)" oncontextmenu="event.preventDefault();nodoAbrirBilleteraDeModal(this,true)" title="Abre en su celular la billetera de abajo (Billetera destino) para ver si entró la plata · clic derecho: elegir otro celular" style="width:100%;background:#10283f;border:1px solid #3b9eff;color:#dbeeff;font-weight:800">📱 Ver en la billetera si entró</button></div>' : '')
        // El jugador no refrescó el portal: transfirió a la billetera que estaba antes.
        // Va acá arriba y en ámbar porque es el dato que cambia la decisión.
        + (function(){
            try{
              const bv = deps.window._billeteraVieja ? deps.window._billeteraVieja(s) : null;
              if(!bv) return '';
              return '<div style="grid-column:1/-1;margin-top:6px;padding:8px 10px;border-radius:8px;'
                + 'background:rgba(245,158,11,.14);border:1px solid #f59e0b;color:#fde68a;font-size:12.5px;line-height:1.5">'
                + '<b>⚠ No refrescó el portal.</b> Transfirió a <b>'+deps.esc(bv.vieja)+'</b>, '
                + 'pero la billetera activa ahora es <b>'+deps.esc(bv.actual)+'</b>. '
                + 'Revisá en cuál entró la plata antes de aprobar.</div>';
            }catch(_e){ return ''; }
          })()
    }
    deps.document.getElementById('portalJobRef').innerHTML = _refHtml;
    // Avisos de bono sin liberar / CBU compartido (solo en RETIRO). Informan, no bloquean.
    // Cuenta de cobro (Juan, 17/12): va en el lugar del aviso viejo de CBU compartido y lo reemplaza cuando el
    // servidor contesta. Si hay algo que decidir, Aprobar espera la respuesta (renderer/portal/cobro-cruce.js).
    try{
      let _cobroOk = false;
      const _pintarAlertas = function(){
        try{
          const el2 = deps.document.getElementById('portalJobAlertas');
          const m2 = deps.document.getElementById('portalJobModal');
          if(!el2 || (m2 && String(m2.dataset.solicitudId||'') !== String(id))) return;
          el2.innerHTML = (_esRetiroJob && deps.window._alertaRetiroHtml)
            ? (deps.window._alertaRetiroHtml(id, {monto: Math.abs(monto||0), expandido:true, sinCbu:_cobroOk}) || '')
            : '';
        }catch(_e){}
      };
      _pintarAlertas();
      // Acá es donde el dato importa: pedimos una lectura fresca y repintamos cuando llega.
      // En la lista el refresco es cada 5 min; en el modal, al abrirlo.
      if(_esRetiroJob && deps.window.cargarAlertasRetiro){
        deps.window.cargarAlertasRetiro(true).then(_pintarAlertas).catch(function(){});
      }
      const _cobroEl = deps.document.getElementById('portalJobCobro');
      if(_cobroEl) _cobroEl.innerHTML = '';
      if(_esRetiroJob && _cobroEl && typeof deps.window.nodoCobroBloque === 'function'){
        deps.window.nodoCobroBloque(_cobroEl, {
          id, usuario: s.USUARIO || '', destino: s.DESTINO || s.BILLETERA_NOMBRE || '',
          cbu: s.CBU || s.CVU || s.CBU_ALIAS || s.RETIRO_ALIAS_CBU || s.ALIAS_CBU || '',
          titular: s.TITULAR || s.NOMBRE_COMPLETO || '', monto: Math.abs(monto||0)
        }, function(est){
          const m3 = deps.document.getElementById('portalJobModal');
          if(m3 && String(m3.dataset.solicitudId||'') !== String(id)) return;
          if(est.cerrar){
            try{ deps.cerrarPortalJobModal(); }catch(_e){}
            try{ if(deps.window.cargarSolicitudesPortal) deps.window.cargarSolicitudesPortal(true); }catch(_e){}
            return;
          }
          if(est.conDatos && !_cobroOk){ _cobroOk = true; _pintarAlertas(); }
          const b3 = deps.document.getElementById('portalJobEnviarBtn');
          if(b3 && !est.cargando){
            b3.disabled = !est.listo;
            b3.style.opacity = est.listo ? '' : '.5';
            b3.textContent = est.listo ? 'Aprobar' : 'Aprobar · respondé arriba';
          }
        });
      }
    }catch(_e){}
    el.dataset.montoDeclarado = String(Math.abs(monto || 0));
    deps.document.getElementById('portalJobMontoAprobado').value = String(Math.abs(monto || 0));
    deps.document.getElementById('portalJobObs').value = '';
    try{ deps.portalCheckDiferencia(); }catch(_e){}
    try{ portalRenderVinculo(s.USUARIO); }catch(_e){}
    try{ portalRenderPromo(s.USUARIO, tipo); }catch(_e){}
    const res = deps.document.getElementById('portalJobResultado');
    if(res) res.innerHTML = '';
    portalPoblarBilleteras(deps.document.getElementById('portalJobBilletera'), s);
    const btn = deps.document.getElementById('portalJobEnviarBtn');
    if(btn){ btn.disabled=false; btn.style.opacity=''; btn.textContent='Aprobar'; }
    // Botón "Parcial" solo en RETIROS (unifica: desde el mismo modal se puede aprobar completo o parcial).
    const _pb=deps.document.getElementById('portalJobParcialBtn'); if(_pb) _pb.style.display = _esRetiroJob ? '' : 'none';
    try{ api.portalJobRevisarFichas(); }catch(_e){}
    el.style.display = 'block';
    deps.setTimeout(()=>{ const inp = deps.document.getElementById('portalJobMontoAprobado'); if(inp){ inp.focus(); inp.select(); } }, 80);
  };
  // Desde el modal de aprobar un RETIRO → ir al pago parcial (mismo id). Unifica el flujo.
  api.portalJobIrParcial = async function(){
    const modal=deps.document.getElementById('portalJobModal');
    const id=Number(modal?.dataset?.solicitudId||0);
    if(!id) return;
    const _cobroSt = (typeof deps.window.nodoCobroEsperar === 'function') ? await deps.window.nodoCobroEsperar(id) : null;
    if(_cobroSt && !_cobroSt.listo){ deps.toast('Primero respondé arriba lo de la cuenta de cobro.', 'yellow'); return; }
    try{ deps.cerrarPortalJobModal(); }catch(_e){}
    try{ if(deps.window.cerrarExpedienteSolicitud) deps.window.cerrarExpedienteSolicitud(); }catch(_e){}
    if(typeof deps.v154pRegistrarParcial==="function") deps.v154pRegistrarParcial(id);
    else if(deps.window.v154pRegistrarParcial) deps.window.v154pRegistrarParcial(id);
  };
  api.confirmarPortalJobModal = async function(){
    const modal = deps.document.getElementById('portalJobModal');
    const id = Number(modal?.dataset?.solicitudId || 0);
    const s = portalSolicitudById(id);
    if(!s) return deps.alert('Solicitud no encontrada');
    const usuario = s.USUARIO || '';
    const tipo = String(s.TIPO || s.TIPO_SOLICITUD || 'CARGA').toUpperCase();
    const montoAprobado = Math.abs(portalParseMonto(portalInputVal('portalJobMontoAprobado')));
    const bilId = portalInputVal('portalJobBilletera');
    const titular = s.TITULAR || s.NOMBRE_COMPLETO || '';
    const destino = s.DESTINO || s.BILLETERA_NOMBRE || '';
    const cbu = s.CBU || s.CVU || s.CBU_ALIAS || '';
    const obs = portalInputVal('portalJobObs');
    // Bono de primer ingreso (lo leemos antes de ocultar el modal)
    const _promoEl = deps.document.getElementById('portalJobPromo');
    const _bonoChk = deps.document.getElementById('portalJobBonoChk');
    const _bonoPct = Number((_promoEl && _promoEl.dataset.bonoPct) || 0);
    const _bonoMax = Number((_promoEl && _promoEl.dataset.bonoMax) || 0);
    const bonoAplicar = !!(_bonoChk && _bonoChk.checked && _bonoPct>0 && tipo==='CARGA');
    const promoBilleteraId = (_promoEl && _promoEl.dataset.promoBilleteraId) || '';
    // Confirmó antes de que el servidor contestara: lo resuelve la cola (antes el bono se perdía sin avisar).
    const promoPendiente = (tipo==='CARGA' && !(_bonoPct>0) && !nodoPromoSabida(usuario)) ? nodoPromoDe(usuario) : null;
    if(!usuario) return deps.toast('Falta usuario', 'red');
    if(!montoAprobado || montoAprobado <= 0) return deps.toast('Monto aprobado inválido', 'red');
    if(!bilId) return deps.toast('Seleccioná una billetera', 'red');
    let _cobroSt = null;
    if(tipo === 'RETIRO' && typeof deps.window.nodoCobroEsperar === 'function'){
      _cobroSt = await deps.window.nodoCobroEsperar(id);
      if(_cobroSt && !_cobroSt.listo){ deps.toast('Primero respondé arriba lo de la cuenta de cobro.', 'yellow'); return; }
    }
    const modalEl = deps.document.getElementById('portalJobModal');
    if(modalEl) modalEl.style.display = 'none';
    try{ if(deps.window.cerrarExpedienteSolicitud) deps.window.cerrarExpedienteSolicitud(); }catch(_e){}
    deps.toast('Portal: operación enviada. Podés seguir usando el panel.', 'blue');
    // No dejamos el modal bloqueando la pantalla: el flujo continúa en segundo plano
    // y al terminar actualiza Solicitudes/Historial como LANDING.
    deps.ejecutarSolicitudPortalSimple({id, solicitud:s, usuario, tipo, montoAprobado, bilId, titular, destino, cbu, obs, bonoAplicar, bonoPct:_bonoPct, bonoMax:_bonoMax, promoBilleteraId, promoPendiente,
      cobroRevisado: !!_cobroSt, notaCobro: (_cobroSt && _cobroSt.nota) || undefined})
      .catch(function(e){ console.error('portal job error:', e); deps.toast('Portal con error: '+(e.message||''), 'red'); });
  };

  // La nota lleva SOLO lo que no está en las columnas de la tabla. El monto ya se ve en su columna
  // y la billetera en la suya: repetirlos hacía que la línea de detalle fuera casi toda ruido, y
  // lo único que se quería leer —el titular, el alias del cliente— quedaba enterrado al final.
  // Si el retiro YA tiene un parcial en curso (pagado>0 y < total), "Aprobar" NO debe hacer un
  // retiro COMPLETO: eso marcaría PAGADA ignorando lo ya pagado (y sin tocar metadata.retiro_parcial),
  // cerrando el retiro con saldo real pendiente. En ese caso, redirigimos al flujo Parcial por lo que
  // falta → el cierre lo decide SOLO la RPC del parcial cuando pagado>=total.
  // Devuelve true si redirigió (y entonces el que llama no sigue).
  function _irAParcialSiCorresponde(id){
    try{
      const s = (deps.V154P.solicitudes||[]).find(x=>Number(x.ID||x.SOLICITUD_ID)===Number(id));
      if(s && deps.window._retiroParcialSigueAbierto && deps.window._retiroParcialSigueAbierto(s)){
        const pp = deps.window._retiroParcialInfo(s);
        try{ deps.toast('Este retiro tiene un parcial en curso · pagado '+deps.money(pp.pagado)+' de '+deps.money(pp.total)+'. Abro "Parcial" por lo que falta ('+deps.money(pp.restante)+').','yellow'); }catch(_e){}
        if(typeof deps.window.v154pRegistrarParcial==='function'){ deps.window.v154pRegistrarParcial(id); return true; }
      }
    }catch(_e){}
    return false;
  }

  // Abre el cartel de aprobar: para cuando hay que cambiar el monto, la billetera o dejar una
  // observación. El botón "Aprobar" común ya no pasa por acá (ver v154pAprobarSolicitud).
  api.v154pCrearJobSolicitud = async function(id){
    if(_irAParcialSiCorresponde(id)) return;
    return deps.window.abrirModalPortalSolicitud(id);
  };

  // APROBAR DE UNA. El operador ya miró el expediente: acá no se le pide nada más. Se usa lo que el
  // propio cartel proponía de entrada —el monto declarado, la billetera donde entró la plata y el
  // bono si le toca— y se encola igual que cuando se confirmaba desde el cartel (misma cola, que
  // además no deja encolar dos veces la misma solicitud).
  //
  // Hay UN caso en que el cartel se abre igual: el bono con cuenta compartida. Es una decisión que
  // el sistema dejó explícitamente en manos del operador (puede ser familia), y no se puede tomar
  // después: el bono viaja en la misma operación que la carga.
  const _aprobando = new Set();
  api.v154pAprobarSolicitud = async function(id){
    const nid = Number(id);
    if(!nid || _aprobando.has(nid)) return;                    // doble clic: una sola vez
    _aprobando.add(nid);
    try{
      if(_irAParcialSiCorresponde(nid)) return;
      const s = portalSolicitudById(nid);
      if(!s) return deps.alert('Solicitud no encontrada');
      // Con las billeteras ya en pantalla no se espera a la red para aceptar (26/12): se refrescan aparte.
      if(!(deps.billeteras||[]).length){ try{ await deps.cargarBilleteras(false); }catch(_e){} }
      else Promise.resolve().then(function(){ return deps.cargarBilleteras(false); }).catch(function(){});

      const usuario = s.USUARIO || '';
      const tipo = String(s.TIPO || s.TIPO_SOLICITUD || 'CARGA').toUpperCase();
      const montoAprobado = Math.abs(Number(s.MONTO_REAL || s.MONTO_DECLARADO || 0));
      const bil = portalBilleteraPreferida(s);
      // Sin monto o sin billetera no hay nada que proponer: ahí SÍ hace falta el cartel.
      if(!usuario || !montoAprobado || !bil || !bil.ID_BILLETERA){
        try{ deps.toast('Falta el monto o la billetera: completalo en el cartel.', 'yellow'); }catch(_e){}
        return deps.window.abrirModalPortalSolicitud(nid);
      }

      let promo = null, promoPendiente = null;
      if(tipo === 'CARGA'){
        // Casi siempre ya se sabe (se preguntó al llegar). Si no, un instante y se acepta igual: lo resuelve la cola.
        const p = nodoPromoDe(usuario);
        const r = await Promise.race([p, new Promise(function(listo){ deps.setTimeout(function(){ listo(null); }, 400); })]);
        if(!r) promoPendiente = p;
        else if(r.estado === 'si') promo = r;
        if(promo && promo.compartida){
          try{ deps.toast('Hay que decidir el bono: esa cuenta ya cobró el bono con '+promo.otros+' usuario'+(promo.otros===1?'':'s')+' más.', 'yellow'); }catch(_e){}
          return deps.window.abrirModalPortalSolicitud(nid);
        }
      }

      if(tipo === 'RETIRO' && typeof deps.window.nodoCobroCruce === 'function' && typeof deps.window.nodoCobroHayQueRevisar === 'function'){
        const _cr = await deps.window.nodoCobroCruce(usuario, s.DESTINO || s.BILLETERA_NOMBRE || '',
          s.CBU || s.CVU || s.CBU_ALIAS || s.RETIRO_ALIAS_CBU || s.ALIAS_CBU || '', s.TITULAR || s.NOMBRE_COMPLETO || '');
        if(deps.window.nodoCobroHayQueRevisar(_cr)){
          try{ deps.toast('Revisá la cuenta de cobro antes de pagar.', 'yellow'); }catch(_e){}
          return deps.window.abrirModalPortalSolicitud(nid);
        }
      }
      try{ if(deps.window.cerrarExpedienteSolicitud) deps.window.cerrarExpedienteSolicitud(); }catch(_e){}
      return Promise.resolve(deps.ejecutarSolicitudPortalSimple({
        id: nid, solicitud: s, usuario, tipo, montoAprobado,
        bilId: bil.ID_BILLETERA,
        titular: s.TITULAR || s.NOMBRE_COMPLETO || '',
        destino: s.DESTINO || s.BILLETERA_NOMBRE || '',
        cbu: s.CBU || s.CVU || s.CBU_ALIAS || '',
        obs: '',
        bonoAplicar: !!promo, bonoPct: promo ? promo.pct : 0, bonoMax: promo ? promo.max : 0,
        promoBilleteraId: promo ? promo.billeteraId : '', promoPendiente
      })).catch(function(e){ console.error('portal job error:', e); deps.toast('Portal con error: '+(e.message||''), 'red'); });
    } finally {
      // Se suelta recién cuando el clic ya hizo su efecto (encolado, o cartel abierto): así dos
      // clics seguidos no se pisan, pero tampoco queda trabada para siempre si algo falla.
      deps.setTimeout(function(){ _aprobando.delete(nid); }, 1500);
    }
  };

  let _expedienteActualData = null;

  function expedienteEnsureModal(){
    let el = deps.document.getElementById('modalExpedienteOverlay');
    if(el) return el;
    el = deps.document.createElement('div');
    el.id = 'modalExpedienteOverlay';
    el.className = 'expediente-overlay hidden';
    el.innerHTML = `
      <div class="expediente-drawer" data-ocupa-derecha onclick="event.stopPropagation()">
        <div class="expediente-head">
          <div style="display:flex;align-items:center;gap:12px;min-width:0">
            <div id="expedienteTipoIco" class="expediente-ico">📋</div>
            <div style="min-width:0">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <h2 id="expedienteTitulo" class="expediente-title">Expediente #0</h2>
                <span id="expedienteEstadoBadge" class="exp-badge">-</span>
              </div>
              <div id="expedienteSubtitulo" class="expediente-sub">Cargando detalles...</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
            <button class="mini-btn gray" type="button" onclick="copiarResumenExpediente()" title="Copia los datos de esta operación (jugador, monto, estado, billetera y titular) listos para pegar en el chat o en WhatsApp">📋 Copiar datos</button>
            <button class="expediente-close-btn" type="button" onclick="cerrarExpedienteSolicitud()" title="Cerrar (Esc)">✕</button>
          </div>
        </div>
        <div id="expedienteVe" class="ver-jugador solo-avisos"></div>
        <div id="expedienteBody" class="expediente-body"></div>
        <div id="expedienteFooter" class="expediente-footer"></div>
      </div>
    `;
    el.addEventListener('click', function(e){
      if(e.target === el) api.cerrarExpedienteSolicitud();
    });
    deps.document.body.appendChild(el);
    return el;
  }

  api.cerrarExpedienteSolicitud = function(){
    const el = deps.document.getElementById('modalExpedienteOverlay');
    if(el) el.classList.add('hidden');
    _expedienteActualData = null;
    _anclarCartel();
  };

  // El cartel de versión vive arriba a la derecha, que es justo donde se abre el cajón del
  // expediente: lo pisaba y tapaba el título. Se corre hacia el costado mientras el cajón esté
  // abierto y vuelve cuando se cierra (la cuenta la hace _updaterAnclar, en core/actualizaciones.js).
  function _anclarCartel(){
    try{
      const f = deps.window && deps.window._updaterAnclar;
      if(typeof f !== 'function') return;
      f();
      // El cajón entra deslizándose (.24 s): se vuelve a medir cuando ya llegó a su lugar.
      deps.setTimeout(f, 320);
    }catch(_e){}
  }

  deps.window.cerrarExpedienteSolicitud = api.cerrarExpedienteSolicitud;

  // El expediente que se le MANDA al jugador, con el formato que pidió Juan (12/09): sin "Origen"
  // (vocabulario nuestro que del otro lado no significa nada), y sin titular → "No pudo ser extraído."
  // en vez de un "—" que parece un error. El número es el de la solicitud: es el que ve el jugador.
  function _textoExpediente(d){
    const tit = d.titular || 'No pudo ser extraído.';
    const rechTxt = d.rechazo
      ? ('\n⛔ RECHAZO / INCIDENCIA: [' + d.rechazo.codigo + '] ' + d.rechazo.titulo
         + '\n📝 Mensaje enviado: ' + d.rechazo.mensajeCliente)
      : '';
    return '📋 EXPEDIENTE #' + (d.solicitudId || d.id) + ' · ' + d.tipo + '\n'
      + '━━━━━━━━━━━━━━━━━━━━\n'
      + '👤 Jugador: ' + (d.usuario || '—') + '\n'
      + '📱 Teléfono: ' + (d.telefono || 'No informado') + '\n'
      + '💰 Monto: ' + fmtMoney(d.montoDeclarado) + '\n'
      + '📊 Estado: ' + d.estado + '\n'
      + '🏢 Billetera: ' + (d.billeteraNombre || '—') + '\n'
      + (d.tipo === 'RETIRO' ? ('💳 CBU/Destino: ' + (d.destino || '—') + '\n') : '')
      + '👤 Titular: ' + tit
      + (d.mensaje ? ('\n💬 Mensaje: "' + d.mensaje + '"') : '')
      + rechTxt + '\n'
      + '━━━━━━━━━━━━━━━━━━━━\n'
      + 'Fecha: ' + fmtFecha(d.fecha);
  }
  // El mismo texto para CUALQUIER operación, sin tocar el expediente que esté abierto en pantalla.
  // Lo usa el desplegable del chat.
  deps.window.expedienteTextoDe = function(row){
    const _prev = _expedienteActualData;
    try{
      api.construirDossierCompletoHtml(row);
      return _expedienteActualData ? _textoExpediente(_expedienteActualData) : '';
    }catch(_e){ return ''; }
    finally{ _expedienteActualData = _prev; }
  };

  deps.window.copiarResumenExpediente = function(){
    if(!_expedienteActualData){
      try{ deps.toast('No hay datos de la solicitud cargados', 'red'); }catch(_e){}
      return;
    }
    const txt = _textoExpediente(_expedienteActualData);

    // Por nodoCopiar: recupera el foco antes de copiar (el panel puede estar operando en la
    // ventana del backoffice) y, si aun así no puede, muestra el texto en vez de perderlo.
    try{ deps.window.nodoCopiar(txt, { etiqueta: '✓ Datos de la operación copiados' }); }
    catch(_e){ deps.toast('No se pudo copiar automáticamente', 'yellow'); }
  };

  api.construirDossierCompletoHtml = function(idOrObj){
    let s = null;
    let itemUnified = null;
    if(typeof idOrObj === 'object' && idOrObj !== null){
      itemUnified = idOrObj;
      s = idOrObj._raw || idOrObj;
    } else {
      const idStr = String(idOrObj);
      // "h<id>" = una fila puntual de historial_ops (la clave de las tarjetas, ver _claveStream).
      // Buscando por solicitud, un retiro pagado en partes devolvía siempre la misma fila.
      const _hId = /^h\d+$/.test(idStr) ? idStr.slice(1) : null;
      if(_hId){
        const _c = (deps.window && deps.window._histUnificadoCache) || [];
        itemUnified = _c.find(x => x.fuente === 'OPERACION' && String(x.historial_id || x.id) === _hId) || null;
        if(itemUnified) s = itemUnified._raw || itemUnified;
        if(!s) s = ((deps.window && deps.window._historialData) || []).find(x => String(x.id) === _hId) || null;
      }
      if(!s && !_hId && deps.window && deps.window._histUnificadoCache){
        // La carga y su bono de PROMOS comparten solicitud_id. Ganaba el PRIMERO de la lista —el bono,
        // que se registra después y el historial viene de más nuevo a más viejo— y la carga original
        // no se podía abrir (Juan, 12/09). Gana la original; el bono se elige aparte desde el chat.
        const _cands = deps.window._histUnificadoCache.filter(x => String(x.solicitud_id || x.id || x.historial_id) === idStr);
        itemUnified = _cands.find(x => String((x._raw && x._raw.origen) || '').toUpperCase() !== 'PROMO_BONO') || _cands[0];
        if(itemUnified) s = itemUnified._raw || itemUnified;
      }
      if(!s && deps.V154P && deps.V154P.solicitudes){
        s = deps.V154P.solicitudes.find(x => String(x.ID || x.SOLICITUD_ID || x.id) === idStr);
      }
      if(!s && deps.window && deps.window.solicitudes){
        s = deps.window.solicitudes.find(x => String(x.ID || x.SOLICITUD_ID || x.id) === idStr);
      }
      if(!s && deps.window && deps.window._historialData){
        const _hs = deps.window._historialData.filter(x => String(x.solicitud_id || x.id) === idStr);
        s = _hs.find(x => String(x.origen || '').toUpperCase() !== 'PROMO_BONO') || _hs[0];
      }
    }

    if(!s){
      return `
        <div class="sol-empty-dossier">
          <span class="sol-empty-icon">📂</span>
          <h3>Solicitud no seleccionada</h3>
          <p>Hacé clic en cualquier tarjeta de la lista para ver el expediente completo.</p>
        </div>`;
    }

    let meta = s.METADATA !== undefined ? s.METADATA : (s.metadata || {});
    if(typeof meta === 'string'){ try{ meta = JSON.parse(meta); }catch(_e){ meta = {}; } }

    const id = s.ID || s.SOLICITUD_ID || s.id || (typeof idOrObj !== 'object' ? idOrObj : 0);
    const tipo = String(s.TIPO || s.TIPO_SOLICITUD || s.tipo || (itemUnified && itemUnified.tipo) || 'OPERACION').toUpperCase();
    const usuario = String(s.USUARIO || s.USUARIO_JUGADOR || s.usuario || (itemUnified && itemUnified.usuario) || '').trim();
    const notas = String(s.notas || s.NOTAS || (meta && meta.notas) || '').trim();
    // Una operación MANUAL no tiene columna TITULAR: el titular viaja DENTRO de notas, tal como
    // lo escribe portalNotasBase ("#206911 · Titular: Fulano De Tal · Alias: ..."). Sin leerlo de
    // ahí, la ficha mostraba "Titular: —" con el dato a la vista dos renglones más abajo.
    let titular = String(s.TITULAR || s.NOMBRE_COMPLETO || s.titular || (meta && meta.titular)
      || ((notas.match(/Titular:\s*([^·\n]+)/i) || [])[1] || '')).trim();
    // Una fila sin titular propio —el bono de PROMOS, cuyas notas dicen "Bono primer ingreso…"— lo
    // toma de su solicitud o de la carga original, que comparten solicitud_id. Juan copió un
    // expediente desde la fila del bono y salió sin titular.
    if(!titular){
      const _sidT = String(s.solicitud_id || s.SOLICITUD_ID || '');
      if(_sidT){
        try{
          const _S = (deps.V154P && deps.V154P.solicitudes) || [];
          const _sol = _S.find(function(x){ return String(x.ID || x.SOLICITUD_ID || '') === _sidT; });
          if(_sol) titular = String(_sol.TITULAR || _sol.NOMBRE_COMPLETO || '').trim();
        }catch(_e){}
        if(!titular){
          try{
            for(const _h of ((deps.window && deps.window._historialData) || [])){
              if(String(_h.solicitud_id || '') !== _sidT) continue;
              const _m = String(_h.notas || '').match(/Titular:\s*([^·\n]+)/i);
              if(_m){ titular = _m[1].trim(); break; }
            }
          }catch(_e){}
        }
      }
    }
    const destino = String(s.DESTINO || s.CBU || s.cbu || s.destino || (meta && (meta.destino || meta.cbu)) || '').trim();
    const montoDecl = Number(s.MONTO_DECLARADO != null ? s.MONTO_DECLARADO : (s.monto != null ? s.monto : (itemUnified ? itemUnified.monto : 0)));
    const montoReal = Number(s.MONTO_REAL != null ? s.MONTO_REAL : (meta.monto_corregido != null ? meta.monto_corregido : montoDecl));
    const estado = String(s.ESTADO || s.estado || (itemUnified && itemUnified.estado) || 'OK').toUpperCase();
    const fechaCreacion = s.FECHA_CREACION || s.FECHA || s.created_at || s.fecha || (itemUnified && itemUnified.fecha) || null;
    // 6/10 · Acá decía "Teléfono: No informado" con el número a la vista en la MISMA pantalla.
    //
    // La cadena empezaba por la columna `telefono`, que está vacía en el 100% de las cargas,
    // los retiros y los cambios de clave (medido: 29.360 solicitudes en 7 días). Y si el
    // expediente se abría desde el historial de operaciones —que nunca tuvo teléfono— no había
    // de dónde sacarlo, aunque el padrón lo tuviera.
    //
    // Ahora la cadena es UNA sola y vive en NodoDomain.identidad, y el padrón que consulta ya
    // está en memoria: no agrega ni un viaje a la base.
    const telefono = (function(){
      try{
        const _id = deps.window.NodoDomain && deps.window.NodoDomain.identidad;
        if(_id) return _id.telefono(s, deps.window.padronTelefono) || _id.telefono({ metadata: meta });
      }catch(_e){}
      return String(s.TELEFONO || s.telefono || (meta && meta.telefono) || '').trim();
    })();
    const operador = String(s.OPERADOR || s.operador || (meta && meta.operador) || (itemUnified && itemUnified.operador) || '').trim();
    const origen = String(s.ORIGEN || s.origen || (itemUnified && itemUnified.fuente === 'OPERACION' ? 'MANUAL' : 'PORTAL')).toUpperCase();
    const movId = s.chunior_movimiento_id || (meta && meta.chunior_movimiento_id) || (itemUnified && itemUnified.chunior_movimiento_id) || null;
    const bilNombre = String(s.BILLETERA_NOMBRE || s.billetera_nombre || (meta && meta.billetera_nombre) || (itemUnified && itemUnified.billetera_nombre) || '').trim();
    const bilAlias = String(s.BILLETERA_ALIAS || (meta && meta.billetera_alias) || '').trim();
    const bilCbu = String(s.BILLETERA_CBU || (meta && meta.billetera_cbu) || '').trim();
    const bilTitular = String(s.BILLETERA_TITULAR || (meta && meta.billetera_titular) || '').trim();
    const saldoPre = s.SALDO_PRE != null ? s.SALDO_PRE : (meta.saldo_pre ?? (s.saldo_pre ?? (itemUnified && itemUnified.saldo_pre)));
    const saldoPost = s.SALDO_POST != null ? s.SALDO_POST : (meta.saldo_post ?? (s.saldo_post ?? (itemUnified && itemUnified.saldo_post)));
    const mensaje = String(s.MENSAJE_INICIAL || (meta && meta.mensaje_inicial) || s.mensaje || '').trim();
    const chatId = s.CHAT_ID || s.chat_id || (meta && meta.chat_id) || null;
    const comprobanteUrl = s.COMPROBANTE_URL || s.comprobante_url || (meta && meta.comprobante_url) || null;

    const esManual = origen === 'MANUAL' || origen === 'PANEL' || (itemUnified && itemUnified.fuente === 'OPERACION');
    // Un retiro pagado en partes tiene un movimiento de Chunior y un par de saldos POR PAGO: no
    // entran en un casillero. Van abajo, en el detalle del retiro (Juan, 13/09).
    const _partesRetiro = ((deps.window && deps.window._historialData) || []).filter(function(h){
      const sid = String((s && s.solicitud_id) || (itemUnified && itemUnified.solicitud_id) || '');
      return sid && String(h.solicitud_id || '') === sid
        && String(h.tipo || '').toUpperCase() === 'RETIRO' && Number(h.monto || 0) > 0;
    }).length;
    const esRetiro = tipo === 'RETIRO';
    const esCarga = tipo === 'CARGA';
    const esRechazo = ['RECHAZADA', 'CANCELADA'].includes(estado);

    // Cada tipo de operacion tiene datos DISTINTOS. Antes se pintaba la misma ficha de
    // carga/retiro para todo, asi que un CAMBIO_CLAVE mostraba monto $0, billetera "Sin
    // billetera", saldos vacios y un paso "2. Chunior · Pendiente" que no se completa nunca:
    // el cambio de clave se ejecuta con callDrex("cambiarClave"), NO genera movimiento en
    // Chunior. Medido: 744 RESET_CLAVE en 30 dias, 0 con numero de movimiento.
    const TIPOS_MOV_CHUNIOR = ['MOV_BILLETERA','CAMBIO_BILLETERA','DEPOSITO_SR','PROPINA','RECARGA_FICHAS'];
    const esClave      = tipo === 'CAMBIO_CLAVE' || tipo === 'RESET_CLAVE';
    const esConsulta   = tipo === 'CONSULTA';
    const esMovChunior = TIPOS_MOV_CHUNIOR.includes(tipo);
    const tieneMonto   = !esClave && !esConsulta;
    const usaChunior   = esCarga || esRetiro || esMovChunior;
    const esJugador    = esCarga || esRetiro || esClave || esConsulta;

    // El jugador no refresco el portal y transfirio a la billetera anterior.
    const bilVieja = (typeof deps.window._billeteraVieja === 'function' && itemUnified)
      ? deps.window._billeteraVieja(itemUnified) : null;

    // La ficha mostraba "Cuenta de transferencia" y "Billetera asignada" con el MISMO valor:
    // en una carga el destino declarado es NUESTRA billetera, asi que se leia dos veces lo
    // mismo. El dato que sirve es cuando NO coinciden: ahi el jugador transfirio a otra
    // billetera nuestra y el operador, que solo ve la activa, no tiene como enterarse.
    const _normCuenta = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const _huellasBilletera = [bilNombre, bilAlias, bilCbu].map(_normCuenta).filter(Boolean);
    const _destinoNorm = _normCuenta(destino);
    const destinoDifiere = !!_destinoNorm && _huellasBilletera.length > 0 &&
      !_huellasBilletera.some(function(h){ return h === _destinoNorm || h.indexOf(_destinoNorm) !== -1 || _destinoNorm.indexOf(h) !== -1; });

    // (notas se declara más arriba: el titular de las manuales sale de ahí)
    // Fila de historial_ops donde hay que escribir el N si lo encontramos en Chunior.
    const histIdParaMov = String(s.historial_id || (itemUnified && itemUnified.historial_id) || (!itemUnified || itemUnified.fuente === 'OPERACION' ? (s.id || '') : '') || '');
    // La clave nueva viaja en el metadata del portal o, en las manuales, dentro de notas
    // como "clave → xxxx" (asi la escribe registrarEnHistorial).
    const claveNueva = String(s.PASSWORD_NUEVO || (meta && meta.password_nuevo) || '').trim()
      || ((notas.match(/clave\s*(?:→|->|:)\s*(\S+)/i) || [])[1] || '');

    let rechazo = (typeof deps.window?.clasificarRechazo === 'function')
      ? deps.window.clasificarRechazo(s)
      : null;

    if(!rechazo && esRechazo){
      const mot = s.MOTIVO_RECHAZO || s.motivo_rechazo || (meta && meta.motivo_rechazo) || 'Rechazada por el operador o sistema';
      rechazo = {
        esRechazo: true,
        codigo: 'RECHAZADA',
        titulo: 'Solicitud rechazada',
        badge: 'Rechazada',
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.12)',
        icono: '⛔',
        mensajeCliente: mot,
        accionSugerida: 'Revisar datos o contactar al jugador.'
      };
    }

    // El encabezado se quedaba en "Expediente #0 · Cargando detalles…" para siempre.
    try{
      const _poner = (idEl, txt) => { const x = deps.document.getElementById(idEl); if(x) x.textContent = txt; };
      _poner('expedienteTitulo', 'Detalle de la operación'); _poner('expedienteSubtitulo', usuario || ''); _poner('expedienteEstadoBadge', estado || '-');
    }catch(_e){}
    try{ deps.document.getElementById('expedienteVe')?.setAttribute('data-usuario', String(usuario || '')); }catch(_e){}
    _expedienteActualData = {
      solicitudId: (s.solicitud_id || s.SOLICITUD_ID || s.ID || null),
      id, tipo, usuario, titular, destino, montoDeclarado: montoDecl, montoReal, estado,
      fecha: fechaCreacion, telefono, operador, origen, pc: 'Local', mensaje, billeteraNombre: bilNombre,
      billeteraAlias: bilAlias, billeteraCbu: bilCbu, billeteraTitular: bilTitular,
      saldoPre, saldoPost, movId, chatId, metadata: meta, rechazo, raw: s
    };

    const tipoIco = esCarga ? '⬆️' : (esRetiro ? '⬇️'
      : (esClave ? '🔑' : (esConsulta ? '🔍'
      : (tipo === 'MOV_BILLETERA' ? '🔀' : (tipo === 'CAMBIO_BILLETERA' ? '💳'
      : (tipo === 'DEPOSITO_SR' ? '💜' : (tipo === 'PROPINA' ? '🎁'
      : (tipo === 'RECARGA_FICHAS' ? '🎰' : '📋'))))))));
    const tipoNombre = esClave ? 'CAMBIO DE CLAVE'
      : (tipo === 'MOV_BILLETERA' ? 'TRANSFERENCIA ENTRE BILLETERAS'
      : (tipo === 'CAMBIO_BILLETERA' ? 'CAMBIO DE BILLETERA'
      : (tipo === 'DEPOSITO_SR' ? 'DEPÓSITO SIN RECLAMAR'
      : (tipo === 'RECARGA_FICHAS' ? 'RECARGA DE FICHAS' : tipo))));
    const tipoColor = esRetiro ? '#fb923c' : (esCarga ? '#34d399'
      : (esClave ? '#facc15' : (esMovChunior ? '#c084fc' : '#38bdf8')));

    const estadoCls = ['OK','ACREDITADA','PAGADA','APROBADA'].includes(estado) ? 'green'
      : (esRechazo ? 'red'
      : (['ERROR','ERROR_OPERATIVO'].includes(estado) ? 'yellow' : 'blue'));

    const tomada = ['EN_REVISION', 'EN_PROCESO'].includes(estado);
    // OK y COMPLETADA faltaban en esta lista. Son los estados finales de historial_ops (los
    // manuales y los automaticos cierran en OK, no en ACREDITADA), asi que toda operacion
    // manual terminada figuraba "4. En proceso" y decia "todavia no se ejecuto" donde faltaba
    // el N de Chunior. El badge verde ya las contaba como cerradas: quedaban las dos cosas
    // contradiciendose en la misma ficha.
    const abierta = !['ACREDITADA', 'PAGADA', 'APROBADA', 'RECHAZADA', 'CANCELADA', 'OK', 'COMPLETADA', 'REVERTIDA'].includes(estado);
    // Un retiro del portal que todavía no se pagó: al abrir el expediente se leen las fichas del
    // jugador (ver revisarFichasExpediente). En las cargas, los manuales y los ya cerrados no aplica.
    _expedienteActualData.fichasPendientes = !!(esRetiro && abierta && !esManual && usuario);

    // 1. Cabecera y Botones de Acción
    let actionsHtml = '';
    if(esManual){
      actionsHtml = `
        <div class="sol-manual-notice">
          <span>⚡ Operación registrada en Chunior</span>
          ${movId ? `<span class="sol-mov-tag">Movimiento: <b>N° ${esc(movId)}</b></span>` : ''}
        </div>`;
    } else if(abierta){
      if(!tomada){
        actionsHtml += `<button class="mini-btn yellow" type="button" onclick="window.v154pTomarSolicitud && window.v154pTomarSolicitud(${id})">Tomar</button>`;
      }
      // Aprobar aprueba DE UNA: acá ya está todo el expediente a la vista. Para cambiar el monto,
      // la billetera o dejar una observación está el botón de al lado.
      actionsHtml += `<button class="mini-btn green" type="button" onclick="window.v154pAprobarSolicitud && window.v154pAprobarSolicitud(${id})">✓ Aprobar</button>`;
      actionsHtml += `<button class="mini-btn" type="button" onclick="window.v154pCrearJobSolicitud && window.v154pCrearJobSolicitud(${id})" title="Aprobar cambiando el monto, la billetera o dejando una observación">✎ Otro monto</button>`;
      if(esRetiro){
        actionsHtml += `<button class="mini-btn purple" type="button" onclick="window.v154pRegistrarParcial && window.v154pRegistrarParcial(${id})">💸 Parcial</button>`;
      }
      actionsHtml += `<button class="mini-btn red" type="button" onclick="window.v154pRechazarSolicitud && window.v154pRechazarSolicitud(${id})">✕ Rechazar</button>`;
      // Tomada por error, o el que la tomó se fue: vuelve a la lista de pendientes para que otro la agarre.
      if(tomada){
        actionsHtml += `<button class="mini-btn" type="button" onclick="window.v154pSoltarSolicitud && window.v154pSoltarSolicitud(${id})" title="La devuelve a la lista de pendientes para que otro operador la tome">↩ Soltar</button>`;
      }
    } else if(esRechazo){
      actionsHtml = `
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <span style="font-size:12px;color:#f87171;font-weight:700">⛔ Solicitud rechazada</span>
          <button class="mini-btn blue" type="button" onclick="window.v154pTomarSolicitud && window.v154pTomarSolicitud(${id})" title="Reabrir solicitud en cola de revisión">🔄 Reabrir para revisión</button>
        </div>`;
    } else {
      actionsHtml = `<span style="font-size:12px;color:#86efac;font-weight:700">✓ Operación procesada (${esc(estado)})</span>`;
    }

    const telClean = telefono ? telefono.replace(/\D/g, '') : '';
    const waLink = telClean ? `https://wa.me/${telClean}` : '';

    // Flujo REAL segun el tipo. Un cambio de clave no pasa por Chunior ni por una billetera;
    // decir "2. Chunior Pendiente" en esa ficha es informar un paso que no existe.
    let stepperHtml;
    if(esClave){
      stepperHtml = `
          <div class="sol-step-item done">
            ✓ 1. Pedido
            <div style="font-size:9.5px;opacity:.8">${soloHora(fechaCreacion)}</div>
          </div>
          <div class="sol-step-item ${abierta ? 'idle' : 'done'}">
            ${abierta ? '·' : '✓'} 2. Agente
            <div style="font-size:9.5px;opacity:.8">${abierta ? 'Sin aplicar' : 'Clave cambiada'}</div>
          </div>
          <div class="sol-step-item ${claveNueva ? 'done' : 'idle'}">
            ${claveNueva ? '✓' : '·'} 3. Clave nueva
            <div style="font-size:9.5px;opacity:.8">${claveNueva ? esc(claveNueva) : 'Sin definir'}</div>
          </div>
          <div class="sol-step-item ${esRechazo ? 'error' : (abierta ? 'idle' : 'done')}">
            ${esRechazo ? '✕ Rechazada' : (abierta ? '4. En proceso' : '✓ Finalizada')}
            <div style="font-size:9.5px;opacity:.8">${esc(estado)}</div>
          </div>`;
    } else if(esConsulta){
      stepperHtml = `
          <div class="sol-step-item done">
            ✓ 1. Pedido
            <div style="font-size:9.5px;opacity:.8">${soloHora(fechaCreacion)}</div>
          </div>
          <div class="sol-step-item ${abierta ? 'idle' : 'done'}">
            ${abierta ? '·' : '✓'} 2. Consultado
            <div style="font-size:9.5px;opacity:.8">${abierta ? 'Pendiente' : 'Respondida'}</div>
          </div>
          <div class="sol-step-item ${esRechazo ? 'error' : (abierta ? 'idle' : 'done')}">
            ${esRechazo ? '✕ Rechazada' : (abierta ? '3. En proceso' : '✓ Finalizada')}
            <div style="font-size:9.5px;opacity:.8">${esc(estado)}</div>
          </div>`;
    } else {
      stepperHtml = `
          <div class="sol-step-item done">
            ✓ 1. Registro
            <div style="font-size:9.5px;opacity:.8">${soloHora(fechaCreacion)}</div>
          </div>
          <div class="sol-step-item ${movId ? 'done' : (saldoPre != null ? 'done' : 'idle')}">
            ${movId ? '✓' : '·'} 2. Chunior
            <div style="font-size:9.5px;opacity:.8">${movId ? `N° ${esc(movId)}` : (abierta ? 'Sin ejecutar' : 'Sin N° anotado')}</div>
          </div>
          <div class="sol-step-item ${bilNombre ? 'done' : 'idle'}">
            ${bilNombre ? '✓' : '·'} 3. Billetera
            <div style="font-size:9.5px;opacity:.8">${esc(bilNombre || 'Sin asignar')}</div>
          </div>
          <div class="sol-step-item ${esRechazo ? 'error' : (abierta ? 'idle' : 'done')}">
            ${esRechazo ? '✕ Rechazada' : (abierta ? '4. En proceso' : '✓ Finalizada')}
            <div style="font-size:9.5px;opacity:.8">${esc(estado)}</div>
          </div>`;
    }

    let html = `
      <div class="sol-dossier-head">
        <div class="sol-dossier-top-meta">
          <span class="sol-dossier-id">${esManual && movId ? `#MOV-${esc(movId)}` : `#SOL-${esc(id)}`}</span>
          <span class="exp-badge ${estadoCls}">${esc(estado)}</span>
          <span class="sol-origin-badge ${esManual ? 'manual' : 'portal'}">${esManual ? 'Manual' : 'Portal'}</span>
          <span style="font-size:11.5px;color:#94a3b8">${fmtFecha(fechaCreacion)}</span>
          ${operador ? `<span style="font-size:11.5px;color:#cbd5e1">· Op: <b>${esc(operador)}</b></span>` : ''}
        </div>

        <div class="sol-dossier-title">
          <span>${tipoIco} ${esc(tipoNombre)}${tieneMonto ? ` de <span style="color:${tipoColor}">${fmtMoney(montoDecl)}</span>` : ''}</span>
          <span style="font-size:16px;color:#94a3b8;font-weight:600">· ${esc(usuario || '—')}</span>
        </div>

        <div class="sol-dossier-actions">
          ${actionsHtml}
        </div>
      </div>

      <!-- Barra de Comunicaciones Inmediatas -->
      <div class="sol-comm-bar">
        <button type="button" class="sol-comm-btn chat" onclick="expedienteAbrirChatJugador('${esc(usuario)}', '${esc(chatId||'')}')" title="Abrir chat con el cliente">
          <span>💬</span> Chat Jugador
        </button>
        ${waLink ? `
          <a class="sol-comm-btn whatsapp" href="${waLink}" target="_blank" title="Contactar por WhatsApp">
            <span>📱</span> WhatsApp Directo
          </a>` : ''}
        <button type="button" class="sol-comm-btn" onclick="window.abrirPerfilJugador && window.abrirPerfilJugador('${esc(usuario)}')" title="Ver historial y perfil CRM del jugador">
          <span>👤</span> Ficha CRM
        </button>
        <button type="button" class="sol-comm-btn" onclick="copiarResumenExpediente()" title="Copia los datos de esta operación (jugador, monto, estado, billetera y titular) listos para pegar en el chat o en WhatsApp">
          <span>📋</span> Copiar datos de la operación
        </button>
      </div>

      <!-- Stepper / Timeline -->
      <div class="sol-stepper">
        <div class="sol-stepper-label">Flujo de la Operación</div>
        <div class="sol-stepper-grid">
${stepperHtml}
        </div>
      </div>
    `;

    // Banner de Rechazo
    if(rechazo){
      html += `
        <div class="sol-rej-banner" style="border-color:${rechazo.color};background:${rechazo.bg}">
          <div class="sol-rej-title" style="color:${rechazo.color}">
            <span>${rechazo.icono}</span>
            <span>Incidencia: [${esc(rechazo.codigo)}] ${esc(rechazo.titulo)}</span>
          </div>
          <div class="sol-rej-msg">
            <b>Mensaje informado:</b><br>
            <i>"${esc(rechazo.mensajeCliente)}"</i>
          </div>
          <div class="sol-rej-action">
            <b>💡 Acción sugerida:</b> ${esc(rechazo.accionSugerida)}
          </div>
          ${titular ? `
            <div style="margin-top:8px">
              <button type="button" class="mini-btn yellow" onclick="expedienteToggleBloqueoTitular('${esc(usuario)}', '${esc(titular)}')">🚫 Bloquear / Desbloquear titular en lista negra</button>
            </div>` : ''}
        </div>
      `;
    }

    // Retiro Parcial (si aplica)
    if(esRetiro){
      const pp = (typeof deps.window?.retiroParcialInfo === 'function')
        ? deps.window.retiroParcialInfo(s)
        : (deps.window?._retiroParcialInfo ? deps.window._retiroParcialInfo(s) : null);
      if(pp && pp.hasProg){
        const pct = Math.min(100, Math.round((pp.pagado / (pp.total || 1)) * 100));
        html += `
          <div style="background:#0e1524;border:1px solid #7c3aed;border-radius:12px;padding:12px 14px">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:6px">
              <span style="font-weight:900;color:#c084fc">💸 Progreso de Retiro Parcial:</span>
              <b style="color:#fff">${pct}%</b>
            </div>
            <div style="height:6px;background:#1e293b;border-radius:999px;overflow:hidden">
              <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#a855f7,#ec4899);border-radius:999px"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-top:6px;color:#94a3b8">
              <span>Pagado: <b style="color:#22c55e">${fmtMoney(pp.pagado)}</b></span>
              <span>Restante: <b style="color:#f59e0b">${fmtMoney(pp.restante)}</b></span>
              <span>Total: <b style="color:#fff">${fmtMoney(pp.total)}</b></span>
            </div>
          </div>
        `;
      }
    }

    // Grid de Datos en 2 Columnas
    html += `
      <div class="sol-cotejo-grid">
        <!-- Columna 1: quien / que -->
        <div class="sol-cotejo-card">
          <div class="sol-cotejo-card-title">
            <span>${esMovChunior ? '🧾 Detalle del movimiento' : '👤 Datos del Jugador'}</span>
            <span class="sol-origin-badge ${esManual ? 'manual' : 'portal'}">${esManual ? 'Manual' : 'Portal'}</span>
          </div>

          <div class="sol-cotejo-row">
            <span class="sol-cotejo-lbl">${esMovChunior ? 'Concepto:' : 'Usuario Casino:'}</span>
            <div class="sol-cotejo-val">
              <b style="color:#fff">${esc(usuario || '—')}</b>
              ${usuario && !esMovChunior ? `<button type="button" class="sol-copy-btn" onclick="expedienteCopiarTexto('${esc(usuario)}')">Copiar</button>` : ''}
            </div>
          </div>

          ${esClave ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Clave nueva:</span>
              <div class="sol-cotejo-val">
                ${claveNueva
                  ? `<b class="mono" style="color:#facc15;font-size:15px">${esc(claveNueva)}</b>
                     <button type="button" class="sol-copy-btn" onclick="expedienteCopiarTexto('${esc(claveNueva)}')">Copiar</button>`
                  : `<span style="color:#f87171">No llegó ninguna clave — se aplica la del sistema</span>`}
              </div>
            </div>` : ''}

          ${esJugador && !esClave ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Titular de cuenta:</span>
              <div class="sol-cotejo-val">
                <span>${esc(titular || '—')}</span>
                ${titular ? `<button type="button" class="sol-copy-btn" onclick="expedienteCopiarTexto('${esc(titular)}')">Copiar</button>` : ''}
              </div>
            </div>` : ''}

          ${esRetiro && destinoDifiere ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Cuenta de cobro del jugador:</span>
              <div class="sol-cotejo-val" style="color:#6ee7b7">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(destino)}</span>
                <button type="button" class="sol-copy-btn" onclick="expedienteCopiarTexto('${esc(destino)}')">Copiar</button>
              </div>
            </div>` : ''}
          ${esCarga && destinoDifiere ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl" style="color:#f59e0b">⚠ Transfirió a otra billetera:</span>
              <div class="sol-cotejo-val" style="color:#fbbf24;border-color:#f59e0b55">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(destino)}</span>
                <button type="button" class="sol-copy-btn" onclick="expedienteCopiarTexto('${esc(destino)}')">Copiar</button>
              </div>
            </div>` : ''}

          ${tieneMonto ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Monto de la operación:</span>
              <div class="sol-cotejo-val" style="color:${tipoColor};font-size:13px;font-weight:900">
                ${fmtMoney(montoDecl)}
              </div>
            </div>` : ''}

          ${telefono ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Teléfono registrado:</span>
              <div class="sol-cotejo-val">
                <span>${esc(deps.window._tel ? deps.window._tel(telefono) : telefono)}</span>
                ${waLink ? `<a href="${waLink}" target="_blank" style="color:#22c55e;font-size:11px;text-decoration:none;font-weight:700">📱 WhatsApp</a>` : ''}
              </div>
            </div>` : ''}

          ${esRetiro && deps.window && deps.window.nodoRetiroHistoriaHtml && (s.solicitud_id || (!esManual && id))
            ? deps.window.nodoRetiroHistoriaHtml(s.solicitud_id || id, esManual ? (s.id || '') : '') : ''}

          ${notas ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Notas de la operación:</span>
              <div style="background:#0b0f19;border:1px solid #1e293b;border-radius:6px;padding:6px 8px;font-size:11px;color:#f1f5f9">
                ${esc(notas)}
              </div>
            </div>` : ''}

          ${mensaje ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Mensaje / Nota:</span>
              <div style="background:#0b0f19;border:1px solid #1e293b;border-radius:6px;padding:6px 8px;font-size:11px;color:#f1f5f9;font-style:italic">
                "${esc(mensaje)}"
              </div>
            </div>` : ''}

          ${comprobanteUrl ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Comprobante adjunto:</span>
              <div class="sol-cotejo-val">
                <a href="${esc(comprobanteUrl)}" target="_blank" class="mini-btn blue" style="text-decoration:none;font-size:10.5px">🖼️ Ver Comprobante</a>
              </div>
            </div>` : ''}
        </div>

        <!-- Columna 2: donde se ejecuto de verdad -->
        <div class="sol-cotejo-card">
          <div class="sol-cotejo-card-title">
            <span>${usaChunior ? '🏢 Billetera & Chunior' : '⚙️ Ejecución'}</span>
            <span style="color:#86efac;font-size:9.5px">Auditoría Operativa</span>
          </div>

          ${usaChunior ? `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Billetera asignada:</span>
              <div class="sol-cotejo-val"${bilVieja ? ' style="border-color:#f59e0b55"' : ''}>
                <b${bilVieja ? ' style="color:#fbbf24"' : ''}>${esc(bilNombre || 'Sin billetera')}</b>
                ${bilAlias ? `<span style="color:#94a3b8;font-size:10.5px">(${esc(bilAlias)})</span>` : ''}
              </div>
            </div>
            ${bilVieja ? `
              <div class="sol-cotejo-row">
                <span class="sol-cotejo-lbl" style="color:#f59e0b">⚠ No refrescó el portal:</span>
                <div class="sol-cotejo-val" style="color:#fbbf24;border-color:#f59e0b55">
                  <span>transfirió a <b>${esc(bilVieja.vieja)}</b>, la activa ahora es <b>${esc(bilVieja.actual)}</b></span>
                </div>
              </div>` : ''}

            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">N° Movimiento Chunior:</span>
              <div class="sol-cotejo-val">
                ${_partesRetiro > 1
                  ? `<span style="color:#c084fc;font-size:11.5px">Uno por cada pago · abajo, en el detalle del retiro</span>`
                  : movId
                  ? `<b class="mono" style="color:#86efac;font-size:13px">N° ${esc(movId)}</b>
                     <button type="button" class="sol-copy-btn" onclick="expedienteCopiarTexto('${esc(movId)}')">Copiar</button>
                     ${histIdParaMov ? `<button type="button" class="mini-btn yellow" style="font-size:10.5px"
                       onclick="expedienteEditarMovimiento('${esc(histIdParaMov)}')"
                       title="Corregir monto o nota. Sólo puede hacerlo el operador que lo anotó, y queda registrado.">✏️ Editar</button>` : ''}`
                  : (abierta
                      ? `<span style="color:#64748b">Todavía no se ejecutó</span>`
                      : `<span style="color:#f59e0b">Sin N° anotado</span>
                         <button type="button" class="mini-btn yellow" style="font-size:10.5px"
                           onclick="expedienteBuscarMovChunior('${esc(histIdParaMov)}','${esc(usuario)}','${montoDecl}','${esc(fechaCreacion||'')}')"
                           title="Busca el movimiento en Chunior por usuario, monto y horario (±2 min) y lo guarda">🔎 Buscar en Chunior</button>`)}
              </div>
            </div>

            ${(_expedienteActualData.fichasPendientes && _partesRetiro <= 1 && saldoPre == null && saldoPost == null) ? `
              <div class="sol-cotejo-row">
                <span class="sol-cotejo-lbl">Fichas del jugador:</span>
                <div class="sol-cotejo-val">
                  <span data-fichas="1">${fichasHtml(fichasEnCache(usuario), montoDecl)}</span>
                </div>
              </div>` : (esCarga || esRetiro) ? `
              <div class="sol-cotejo-row">
                <span class="sol-cotejo-lbl">Saldos en casino:</span>
                <div class="sol-cotejo-val">
                  ${_partesRetiro > 1
                    ? `<span style="color:#c084fc;font-size:11.5px">Los de cada pago · abajo, en el detalle del retiro</span>`
                    : (saldoPre != null || saldoPost != null)
                    ? `<span>Prev: ${saldoPre != null ? fmtMoney(saldoPre) : '—'}</span>
                       <span style="color:#34d399">Post: ${saldoPost != null ? fmtMoney(saldoPost) : '—'}</span>`
                    : (abierta ? `<span style="color:#64748b">Se leen al ejecutar</span>`
                               : `<span style="color:#f59e0b">No quedaron registrados</span>`)}
                </div>
              </div>` : ''}
          ` : `
            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Se ejecuta en:</span>
              <div class="sol-cotejo-val">
                <b style="color:#facc15">${esClave ? 'Agente / Drex' : 'Panel'}</b>
              </div>
            </div>

            <div class="sol-cotejo-row">
              <span class="sol-cotejo-lbl">Movimiento en Chunior:</span>
              <div class="sol-cotejo-val">
                <span style="color:#64748b">No corresponde · ${esClave ? 'un cambio de clave no mueve plata' : 'una consulta no mueve plata'}</span>
              </div>
            </div>
          `}

          <div class="sol-cotejo-row">
            <span class="sol-cotejo-lbl">Operador responsable:</span>
            <div class="sol-cotejo-val">
              <span style="color:#cbd5e1">${esc(operador || 'Sistema')}</span>
            </div>
          </div>

          <div class="sol-cotejo-row">
            <span class="sol-cotejo-lbl">Tipo de origen:</span>
            <div class="sol-cotejo-val">
              <span class="sol-origin-badge ${esManual ? 'manual' : 'portal'}">${esManual ? (esMovChunior ? 'Movimiento Chunior' : 'Operación Manual') : 'Portal Clientes'}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Metadatos Técnicos: solo si hay algo adentro. Un "{}" ocupa lugar y no dice nada. -->
      ${(meta && typeof meta === "object" && Object.keys(meta).length) ? `
        <details style="background:#0b0f19;border:1px solid #1e293b;border-radius:10px;padding:8px 12px;font-size:11px;color:#94a3b8">
          <summary style="cursor:pointer;font-weight:700;color:#cbd5e1">🔧 Contexto técnico (Metadata)</summary>
          <pre class="exp-code-box" style="margin-top:8px">${esc(JSON.stringify(meta, null, 2))}</pre>
        </details>` : ''}
    `;

    return html;
  };

  // ── Fichas del jugador, en el expediente de un RETIRO ───────────────────────────────────────
  // "Ver" en un retiro tiene que decir cuántas fichas tiene el jugador AHORA: es lo que decide si se
  // paga entero, por partes o no se paga (Juan, 25/10). Se lee del casino al abrir, sin tocar nada.
  // La lectura la hace revisarFichasRetiro (core/chunior-recuperacion-y-transferencias.js), la misma
  // que usa el escaneo en segundo plano y que alimenta el "saldo … ✓/⚠" de la tarjeta.
  const _FICHAS_VIVA_MS = 3 * 60 * 1000;           // una lectura de hace menos de 3 min se reusa
  function fichasEnCache(usuario){
    try{
      const c = (deps.window._retiroSaldoCheck || {})[String(usuario||'').toLowerCase()];
      return (c && c.ts && (Date.now() - c.ts) < _FICHAS_VIVA_MS) ? c : null;
    }catch(_e){ return null; }
  }
  function fichasHtml(r, monto, releer){
    const boton = function(texto){
      return '<button type="button" class="sol-copy-btn" onclick="' + (releer || 'expedienteRevisarFichas') + '(true)" title="Vuelve a consultar el saldo en el casino">🔄 ' + texto + '</button>';
    };
    const _btnFichas = boton('Volver a leer');
    if(!r) return '<span style="color:#64748b">Leyendo las fichas…</span>';
    if(r.confiable === false) return '<span style="color:#f59e0b">No pude leer bien el saldo</span> ' + _btnFichas;
    if(r.error) return '<span style="color:#f59e0b">' + esc(r.error) + '</span> ' + boton('Reintentar');
    const pidio = Math.abs(Number(monto || 0));
    const saldo = Number(r.saldo || 0);
    const alcanza = saldo + 0.5 >= pidio;
    const color = alcanza ? '#34d399' : '#f87171';
    return '<b style="color:' + color + ';font-size:13px">' + esc(r.raw || fmtMoney(saldo)) + '</b> '
      + '<span style="color:' + color + '">' + (alcanza
          ? '✓ alcanza para lo que pidió (' + fmtMoney(pidio) + ')'
          : (saldo >= 0.5
              ? '⚠ no alcanza para ' + fmtMoney(pidio) + ' · se puede pagar por partes'
              : '⚠ sin fichas para retirar')) + '</span> ' + _btnFichas;
  }
  function _pintarFichas(html){
    try{
      const nodos = deps.document.querySelectorAll ? deps.document.querySelectorAll('[data-fichas]') : [];
      Array.prototype.forEach.call(nodos, function(n){ n.innerHTML = html; });
    }catch(_e){}
  }
  api.revisarFichasExpediente = async function(forzar){
    const d = _expedienteActualData;
    if(!d || !d.fichasPendientes) return null;
    const leer = deps.window && deps.window.revisarFichasRetiro;
    if(typeof leer !== 'function') return null;
    const monto = Math.abs(Number(d.montoDeclarado || 0));
    const previa = forzar ? null : fichasEnCache(d.usuario);
    if(previa){ _pintarFichas(fichasHtml(previa, monto)); return previa; }
    _pintarFichas(fichasHtml(null, monto));
    let r;
    try{ r = await leer({ usuario: d.usuario, solicitudId: d.id, monto: monto, forzar: !!forzar }); }
    catch(_e){ r = { error: 'No se pudieron leer las fichas. Probá de nuevo.' }; }
    // Mientras leía, el operador pudo cerrar el expediente o abrir otro: no se pisa lo que ve ahora.
    if(!_expedienteActualData || String(_expedienteActualData.id) !== String(d.id)) return r;
    _pintarFichas(fichasHtml(r, monto));
    return r;
  };
  if(deps.window) deps.window.expedienteRevisarFichas = function(forzar){ return api.revisarFichasExpediente(!!forzar); };

  // Una lectura que llegó por otro lado (la de cuando entró el retiro, un reintento) se dibuja también en el
  // cartel que esté abierto para ese jugador, sin volver a leer: si había quedado en "no pude leer", se
  // corrige solo.
  api.fichasRepintarAbiertos = function(usuario){
    const u = String(usuario || '').toLowerCase();
    const c = u ? fichasEnCache(u) : null;
    if(!c) return;
    try{
      const d = _expedienteActualData;
      if(d && d.fichasPendientes && String(d.usuario || '').toLowerCase() === u){
        _pintarFichas(fichasHtml(c, Math.abs(Number(d.montoDeclarado || 0))));
      }
    }catch(_e){}
    try{
      const modal = deps.document.getElementById('portalJobModal');
      const box = deps.document.getElementById('portalJobFichas');
      if(modal && box && (!modal.style || modal.style.display !== 'none')){
        const s = portalSolicitudById(Number(modal.dataset && modal.dataset.solicitudId));
        if(s && String(s.TIPO || s.TIPO_SOLICITUD || '').toUpperCase() === 'RETIRO' && String(s.USUARIO || '').toLowerCase() === u){
          box.innerHTML = '<span style="color:#64748b">Cotejo de fichas:</span> '
            + fichasHtml(c, Math.abs(Number(s.MONTO_REAL || s.MONTO_DECLARADO || 0)), 'portalJobRevisarFichas');
        }
      }
    }catch(_e){}
  };
  if(deps.window) deps.window.fichasRepintarAbiertos = function(usuario){ return api.fichasRepintarAbiertos(usuario); };

  // El cartel de aprobar un retiro coteja las fichas igual que "Ver": misma lectura, mismo texto y
  // botón de reintento. Antes no mostraba ninguna y se aprobaba sin saber si las tenía.
  api.portalJobRevisarFichas = async function(forzar){
    const modal = deps.document.getElementById('portalJobModal');
    const box = deps.document.getElementById('portalJobFichas');
    if(!modal || !box) return null;
    const id = modal.dataset.solicitudId;
    const s = portalSolicitudById(Number(id));
    const esRetiro = !!s && String(s.TIPO || s.TIPO_SOLICITUD || '').toUpperCase() === 'RETIRO';
    box.style.display = esRetiro ? '' : 'none';
    if(!esRetiro) return null;
    const monto = Math.abs(Number(s.MONTO_REAL || s.MONTO_DECLARADO || 0));
    const pintar = function(r){
      box.innerHTML = '<span style="color:#64748b">Cotejo de fichas:</span> ' + fichasHtml(r, monto, 'portalJobRevisarFichas');
    };
    const previa = forzar ? null : fichasEnCache(s.USUARIO);
    if(previa){ pintar(previa); return previa; }
    pintar(null);
    let r;
    try{ r = await deps.window.revisarFichasRetiro({ usuario: s.USUARIO, solicitudId: id, monto: monto, forzar: !!forzar }); }
    catch(_e){ r = { error: 'No se pudieron leer las fichas. Probá de nuevo.' }; }
    // Mientras leía, el operador pudo pasar a otra solicitud: no se pisa lo que ve ahora.
    if(modal.dataset.solicitudId === id) pintar(r);
    return r;
  };

  api.mostrarExpedienteEnPane = function(idOrObj){
    const html = api.construirDossierCompletoHtml(idOrObj);
    const pane = deps.document.getElementById('solicitudesDossierPane');
    if(pane && html){
      pane.innerHTML = html;
      try{ if(deps.window && deps.window.nodoRetiroHistoriaLlenar) deps.window.nodoRetiroHistoriaLlenar(pane); }catch(_e){}
    }
  };

  api.abrirExpedienteSolicitud = function(idOrObj, forzarModal){
    api.mostrarExpedienteEnPane(idOrObj);
    const isMobile = (deps.window?.innerWidth || 1200) < 1080;
    if(forzarModal || isMobile){ try{ expedienteEnsureModal(); }catch(_e){} }
    const modalEl = deps.document.getElementById('modalExpedienteOverlay');
    if(modalEl && (forzarModal || isMobile)){
      const bodyEl = deps.document.getElementById('expedienteBody');
      if(bodyEl){
        bodyEl.innerHTML = api.construirDossierCompletoHtml(idOrObj) || '';
        try{ if(deps.window && deps.window.nodoRetiroHistoriaLlenar) deps.window.nodoRetiroHistoriaLlenar(bodyEl); }catch(_e){}
      }
      modalEl.classList.remove('hidden');
    }
    _anclarCartel();
    // Si es un retiro abierto, "Ver" también revisa las fichas del jugador. Sin await: el expediente
    // ya está a la vista y la lectura se pinta cuando llega.
    try{ api.revisarFichasExpediente(); }catch(_e){}
  };

  api.v154pDetalleSolicitud = api.abrirExpedienteSolicitud;

  if(deps.window){
    deps.window.expedienteCopiarTexto = function(txt){
      // Antes no tenía .catch(): si el portapapeles rechazaba, no copiaba y no avisaba.
      try{ deps.window.nodoCopiar(txt, { etiqueta: '✓ Copiado al portapapeles' }); }catch(_e){}
    };

    deps.window.expedienteAbrirChatJugador = async function(usuario, chatId){
      api.cerrarExpedienteSolicitud();
      const u = String(usuario||'').toLowerCase().trim();
      // Primero ir a la vista de chat: abrir la conversación sin estar en la bandeja deja la
      // pantalla igual y parece que el botón no hizo nada.
      try{ if(typeof deps.window.mostrarVista === 'function') deps.window.mostrarVista('chat'); }catch(_e){}
      // La conversación se busca POR USUARIO. Antes sólo se abría si la solicitud traía chat_id,
      // y las manuales (y muchas del portal) no lo traen: se cambiaba de pantalla, se escribía el
      // nombre en un filtro y ahí terminaba todo. Reportado tal cual: "toco chat del jugador y me
      // abre el apartado pero no me abre el chat con el usuario".
      try{
        if(u && typeof deps.window.ticketsAgrupados === 'function'){
          const t = (deps.window.ticketsAgrupados() || []).find(function(x){
            return String(x.usuario||'').toLowerCase().trim() === u;
          });
          if(t && typeof deps.window.aceptarTicketLocalStep2 === 'function'){
            return deps.window.aceptarTicketLocalStep2(t.id);
          }
        }
      }catch(_e){}
      if(chatId && typeof deps.window.abrirChat === 'function'){
        return deps.window.abrirChat(chatId);
      }
      // No tiene conversación abierta: se le escribe una nueva (D-73). Antes esto terminaba en un
      // cartel de "todavía no se puede", que es lo único que el operador no necesitaba leer.
      if(typeof deps.window.nodoChatNuevo === 'function') return deps.window.nodoChatNuevo(usuario);
      try{ deps.toast((usuario||'Ese jugador') + ' no tiene ninguna conversación abierta', 'yellow'); }catch(_e){}
    };

    deps.window.expedienteToggleBloqueoTitular = function(usuario, titular){
      if(!usuario || !titular) return;
      const bloq = deps.window.titularYaRechazado ? deps.window.titularYaRechazado(usuario, titular) : false;
      if(bloq){
        if(deps.window.desmarcarTitularRechazado) deps.window.desmarcarTitularRechazado(usuario, titular);
        deps.toast(`Desbloqueado titular "${titular}" para ${usuario}`, 'blue');
      } else {
        if(deps.window.marcarTitularRechazado) deps.window.marcarTitularRechazado(usuario, titular, 'BLOQUEADO_POR_OPERADOR');
        deps.toast(`🚫 Titular "${titular}" bloqueado para ${usuario}`, 'yellow');
      }
      api.abrirExpedienteSolicitud(_expedienteActualData ? _expedienteActualData.id : 0);
    };
  }

  return {
    globals: api,
    mostrarExpedienteEnPane: api.mostrarExpedienteEnPane,
    construirDossierCompletoHtml: api.construirDossierCompletoHtml,
    abrirExpedienteSolicitud: api.abrirExpedienteSolicitud,
    cerrarExpedienteSolicitud: api.cerrarExpedienteSolicitud,
    portalParseMonto,
    portalBilleteraPreferida
  };
}
return Object.freeze({ create, dependencies });
});
/* Portal: operation-execution. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalOperationExecution = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["_autoregistrarUsuarioSiFalta","_drexGlobalLock","_drexGlobalUnlock","_historialData","_trazaFin","_trazaInit","_trazaPaso","_watchdogTrigger","_wdForceUnlock","_wdLock","_wdUnlock","actualizarSolicitudPortal","ajustarSaldoBilletera","alert","billeteras","callDrex","cargarHistorial","cargarSolicitudesPortal","cerrarPortalJobModal","colaPendientesAdd","confirmarRetiroDuplicado","document","ensureDrexSession","esc","money","normalizar","operador","poblarManualBilletera","portalBilleteraPreferida","refreshAgent","registrarCargaEnChunior","registrarEnHistorial","registrarRetiroEnChunior","renderBillerasInicio","renderSolicitudesPortalEnInicio","setTimeout","supabaseClient","toast","verificarRetiro24h","window"]);
  function create(deps){
const api = {};
  let _portalSolicitudOperacionEnCurso = false;

  function portalNotasBase(ctx){
    const {id, solicitud:s, montoAprobado, titular, destino, cbu, obs} = ctx;
    const notas = ['#'+id];
    // El monto va SOLO si el aprobado difiere del declarado. Cuando son iguales —el 95% de los
    // casos— "Declarado $6.000 / aprobado $6.000" no aporta nada.
    const _dec = Number(s.MONTO_DECLARADO||s.MONTO_REAL||0);
    if(Math.abs(_dec - Number(montoAprobado||0)) > 0.5) notas.push('pidió '+deps.money(_dec)+' · se aprobó '+deps.money(montoAprobado));
    if(titular) notas.push('Titular: '+titular);
    // destino suele traer "BILLETERA · alias". La billetera ya está en su columna: va sólo el alias.
    if(destino){
      const _d = String(destino).split('·').map(function(x){ return x.trim(); }).filter(Boolean);
      notas.push('Alias: '+(_d.length>1 ? _d.slice(1).join(' · ') : _d[0]));
    }
    if(cbu && String(cbu).trim() !== String(destino||'').trim()) notas.push('CBU/CVU: '+cbu);
    if(obs) notas.push('Obs: '+obs);
    // Si la cuenta ya cobró en otro usuario y se pagó igual, queda dicho en la fila (servidor/cobro-cruce.sql).
    if(ctx.notaCobro) notas.push(String(ctx.notaCobro));
    return notas.join(' · ');
  }

  async function portalUpdateHistorial(id, patch){
    deps.window.NodoSalud?.begin('PORTAL')?.record('EFFECT','OK','PORTAL_HIST_UPDATE');
    if(!id) return;
    try{ await deps.supabaseClient.from('historial_ops').update(patch).eq('id', id); }
    catch(e){ console.warn('portal historial update falló:', e); }
  }

  
function ultimoSaldoPostUsuarioHistorial(usuario){
  const u = deps.normalizar(usuario || '');
  if(!u) return null;
  // Una pasada, sin copiar y ordenar todo el historial en cada operación.
  let latest = null;
  let latestTime = -Infinity;
  for(const row of deps._historialData || []){
    if(deps.normalizar(row.usuario || '') !== u || row.saldo_post === null
      || row.saldo_post === undefined || row.saldo_post === '' || isNaN(Number(row.saldo_post))) continue;
    const timestamp = new Date(row.created_at || 0).getTime();
    const time = Number.isFinite(timestamp) ? timestamp : 0;
    if(latest === null || time > latestTime){ latest = row; latestTime = time; }
  }
  return latest === null ? null : Number(latest.saldo_post);
}

// ══════════════════════════════════════════════════════════════════════════════
// COLA DE CARGA
// Aprobar y ejecutar eran lo mismo: si el agente estaba ocupado, el panel contestaba
// "esperá a que termine" y no pasaba NADA — el operador tenía que acordarse de volver
// y apretar de nuevo. Y cuando sí salía, no quedaba nada visible entre el clic y el
// resultado: si tardaba, no se sabía si estaba corriendo o si el clic se había perdido.
//
// Ahora aprobar SIEMPRE encola, y la cola se drena sola cuando el agente se libera.
// Un solo camino, siempre a la vista. Como el agente es uno, la cola además serializa:
// es el orden explícito que hoy intentan sostener nueve candados sueltos.
//
// Vive en memoria a propósito: el ctx trae la solicitud entera y serializarla a
// localStorage es frágil. Si se cierra la app con cosas encoladas no se pierde nada —
// la solicitud sigue PENDIENTE en el portal y vuelve a aparecer en la bandeja.
// ══════════════════════════════════════════════════════════════════════════════
  const _colaCarga = [];          // [{cid, ctx, estado:'espera'|'corriendo'}]
  let _colaCargaTimer = null;
  let _dejePasar = false;         // ya se le dejó el lugar a uno después de la última carga
  // Las lecturas de fondo (fichas, movimientos) esperan a que la cola quede vacía: agentes-cola-y-sesion.js.
  try{ deps.window.nodoCargasEnCola = function(){ return _colaCarga.length; }; }catch(_e){}

  function _colaCargaBox(){
    let box = deps.document.getElementById('colaCargaBox');
    if(box) return box;
    const anchor = deps.document.getElementById('tablaSolicitudesInicio');
    if(!anchor || !anchor.parentElement) return null;
    box = deps.document.createElement('div');
    box.id = 'colaCargaBox';
    box.style.cssText = 'margin-bottom:10px';
    anchor.parentElement.insertBefore(box, anchor);
    return box;
  }
  function _colaCargaRender(){
    // Estado público de la cola: la tarjeta de la solicitud lo muestra EN SU LUGAR, en vez de que
    // la misma carga aparezca dos veces (una acá y otra en pendientes). Esa duplicación es lo que
    // daba la sensación de que la app no estaba haciendo nada hasta que la fila se borraba sola.
    const estado = {};
    _colaCarga.forEach(function(it, i){
      const sid = String((it.ctx && it.ctx.id) || '');
      if(sid) estado[sid] = { estado: it.estado, pos: i+1, cid: it.cid };
    });
    try{ deps.window._colaCargaEstado = estado; }catch(_e){}
    // Repintar la lista para que las tarjetas tomen el estado nuevo. No agrega parpadeo: el render
    // de la lista ya no repinta si el HTML le queda igual.
    // Por deps, no por window: el bridge lo deja acá (Object.assign(deps, service)) y requests-view
    // se monta ANTES que este módulo, así que ya está disponible. En window vive con otro nombre.
    try{
      const _repintar = deps.renderSolicitudesPortalEnInicio
                     || deps.window.v154pRenderSolicitudesPortalEnInicio;
      if(typeof _repintar === 'function') _repintar();
    }catch(_e){}

    const box = _colaCargaBox(); if(!box) return;
    // Acá abajo sólo quedan las que NO están a la vista en pendientes (la lista muestra 8). Antes
    // se dibujaban TODAS, y este bloque —que vive ARRIBA de la lista— aparecía y desaparecía
    // empujando todo hacia abajo y de vuelta arriba, justo cuando el operador iba a apretar
    // "Aprobar" en la tarjeta de al lado. De ahí que el clic terminara desfasado.
    const sueltas = _colaCarga.filter(function(it){
      const sid = String((it.ctx && it.ctx.id) || '');
      return !(sid && deps.document.getElementById('v154pCard' + sid));
    });
    if(!sueltas.length){ box.innerHTML=''; box.style.display='none'; return; }
    box.style.display='block';
    const filas = sueltas.map(function(it){
      const i = _colaCarga.indexOf(it);
      const c = it.ctx || {};
      const corriendo = it.estado==='corriendo';
      const tipo = String(c.tipo||'CARGA').toUpperCase();
      return '<div style="background:#161b22;border:1px solid #30363d;border-left:3px solid '
        + (corriendo?'#22c55e':'#7cc4ff') + ';border-radius:10px;padding:9px 12px;margin-top:6px;'
        + 'display:flex;align-items:center;gap:10px;flex-wrap:wrap">'
        + '<span style="font-size:11px;font-weight:900;border-radius:999px;padding:2px 9px;'
        +   (corriendo
              ? 'background:rgba(34,197,94,.15);color:#22c55e;border:1px solid rgba(34,197,94,.35)">⚙ Cargando…'
              : 'background:rgba(124,196,255,.12);color:#7cc4ff;border:1px solid rgba(124,196,255,.35)">🕒 '+(i+1)+'º en la cola')
        + '</span>'
        + '<b style="font-size:14px;color:#f0f6fc">'+deps.esc(c.usuario||'—')+'</b>'
        + '<b style="font-size:15px;color:#f5c518">'+deps.money(c.montoAprobado||0)+'</b>'
        + '<span style="font-size:11px;color:#8b949e">'+tipo+' · sol. #'+deps.esc(String(c.id||''))+'</span>'
        + (corriendo ? '' :
            '<button class="mini-btn" style="margin-left:auto;background:transparent;border:1px solid #7f1d1d;'
            + 'color:#fca5a5;font-size:11px" onclick="colaCargaQuitar(\''+it.cid+'\')">Sacar de la cola</button>')
        + '</div>';
    }).join('');
    box.innerHTML = '<div style="font-size:11px;font-weight:800;color:#8b949e;text-transform:uppercase;'
      + 'letter-spacing:.5px;margin:2px 2px 0">En cola para cargar · '+sueltas.length+'</div>' + filas;
  }
  // Sacar de la cola NO rechaza la solicitud: sólo la desencola. Vuelve a quedar en la
  // bandeja como estaba, para aprobarla de nuevo cuando se quiera.
  api.colaCargaQuitar = function(cid){
    const i = _colaCarga.findIndex(function(x){ return x.cid===cid; });
    if(i<0) return;
    if(_colaCarga[i].estado==='corriendo'){ deps.toast('Esa ya está corriendo, no se puede sacar.','yellow'); return; }
    const it = _colaCarga.splice(i,1)[0];
    _colaCargaRender();
    deps.toast('Sacada de la cola · '+((it.ctx&&it.ctx.usuario)||''),'yellow');
  };

  function _agenteLibre(){
    try{
      if(_portalSolicitudOperacionEnCurso) return false;
      if(deps.window._drexGlobalBusy) return false;
      if(deps.window._v154pParcialBusy) return false;
      if(deps.window._operacionManualEnCurso) return false;
      const w = deps.window._watchdog;
      if(w && w.busy > 0) return false;
      // Una lectura de fondo no cuenta: la cola de Agentes la corta apenas entra la carga (26/12: la primera de la cola
      // esperaba hasta 26 s a que terminara de leer las fichas).
      const cola = deps.window._drexCola;
      if(cola){
        const reales = cola.reales === undefined ? cola.pendientes : cola.reales;
        if((cola.activo && !cola.activo.cede) || reales > 0) return false;
      }
    }catch(_e){}
    return true;
  }
  async function _colaCargaTick(){
    if(!_colaCarga.length){ _colaCargaParar(); return; }
    if(_colaCarga.some(function(x){ return x.estado==='corriendo'; })) return;   // de a una
    if(!_agenteLibre()) return;                                                  // el agente es uno solo
    // Alguien espera Agentes para mirar las fichas de un retiro o pagarlo por partes: pasa uno entre carga y carga.
    if(!_dejePasar && Date.now() - Number(deps.window._nodoEsperaAgentes || 0) < 900){ _dejePasar = true; return; }
    _dejePasar = false;
    const it = _colaCarga[0];
    it.estado = 'corriendo';
    _colaCargaRender();
    try{ await _ejecutarSolicitudAhora(it.ctx); }
    catch(e){ console.warn('[cola carga]', e); }
    finally{
      const i = _colaCarga.indexOf(it);
      if(i>=0) _colaCarga.splice(i,1);
      _colaCargaRender();
    }
    _colaCargaTick();     // la que sigue arranca en el acto (antes esperaba la vuelta del reloj)
  }
  function _colaCargaArrancar(){
    if(_colaCargaTimer) return;
    _colaCargaTimer = setInterval(function(){ _colaCargaTick(); }, 400);
  }
  function _colaCargaParar(){
    if(_colaCargaTimer) clearInterval(_colaCargaTimer);
    _colaCargaTimer = null;
  }

  // Punto de entrada de "Aprobar": encola y devuelve enseguida. El operador puede seguir
  // trabajando; la cola se ocupa del resto.
  async function ejecutarSolicitudPortalSimple(ctx){
    if(!deps.window.ctrlElectron){ deps.alert('La automatización solo funciona en la app de escritorio.'); return; }
    const _id = String((ctx&&ctx.id)||'');
    if(_colaCarga.some(function(x){ return String((x.ctx&&x.ctx.id)||'')===_id; })){
      deps.toast('Esa solicitud ya está en la cola.','yellow');
      return;
    }
    _colaCarga.push({ cid:'cc'+Date.now()+Math.random().toString(36).slice(2,6), ctx:ctx, estado:'espera' });
    _colaCargaRender();
    _colaCargaArrancar();
    try{ deps.cerrarPortalJobModal && deps.cerrarPortalJobModal(); }catch(_e){}
    deps.toast(_colaCarga.length>1
      ? ('🕒 En cola · '+(_colaCarga.length-1)+' adelante')
      : '🕒 En cola · se carga en un momento', 'blue');
    _colaCargaTick();     // si el agente está libre, arranca ya
  }

// El bono de primer ingreso se averigua con la carga ya en la cola: nunca frena el "Acreditar" (Juan, 26/12:
// "hasta 2 min en revisar todo antes de permitir aceptar"). Dos casos:
//   · todavía no se sabía al aprobar (ctx.promoPendiente): si le toca, va; si su cuenta ya lo cobró con otro usuario,
//     no va solo — es la regla de siempre, y se avisa;
//   · el operador ya lo dejó puesto: se vuelve a mirar que no se lo hayan dado en el medio (dos cargas seguidas del
//     mismo jugador, aceptadas una atrás de la otra, cobraban el bono dos veces).
const BONO_ESPERA_MS = 6000;
async function _resolverBono(ctx){
  const W = deps.window, u = ctx.usuario;
  const conTope = function(p){
    let t = null;
    return Promise.race([Promise.resolve(p).catch(function(){ return null; }),
      new Promise(function(r){ t = deps.setTimeout(function(){ r(null); }, BONO_ESPERA_MS); })
    ]).then(function(x){ try{ clearTimeout(t); }catch(_e){} return x; });
  };
  try{
    if(ctx.promoPendiente){
      const p = await conTope(ctx.promoPendiente);
      ctx.promoPendiente = null;
      if(p && p.estado === 'si' && !p.compartida)
        Object.assign(ctx, { bonoAplicar:true, bonoPct:p.pct, bonoMax:p.max, promoBilleteraId:p.billeteraId });
      else if(p && p.estado === 'si') deps.toast('A '+u+' se le cargó sin bono: su cuenta ya lo cobró con otro usuario.','yellow');
      else if(!p || p.estado === 'sin') deps.toast('No se pudo ver si a '+u+' le toca el bono: se cargó sin bono.','yellow');
    }else if(ctx.bonoAplicar && typeof W.nodoPromoDe === 'function'){
      const p = await conTope(W.nodoPromoDe(u, true));
      if(p && p.estado === 'no'){
        ctx.bonoAplicar = false;
        deps.toast(u+' ya recibió el bono de primer ingreso: esta carga va sin bono.','yellow');
      }
    }
  }catch(e){ console.warn('[bono]', e); }
}

async function _ejecutarSolicitudAhora(ctx){
    // PORTAL SAFE V3: mismo motor estable que operación manual, pero origen LANDING.
    // No usa buscarUsuarioDrex ni funciones nuevas. Usa callDrex(), registrarEnHistorial(),
    // registrarCarga/RetiroEnChunior() y ajustarSaldoBilletera() ya probadas.
    if(_portalSolicitudOperacionEnCurso){ deps.toast('Hay una operación portal en curso. Esperá que termine.', 'yellow'); return; }
    if(!deps.window.ctrlElectron){ deps.alert('La automatización solo funciona en la app de escritorio.'); return; }
    // Sólo las solicitudes que el servidor marcó como retiro.instrumentos.v1 usan la validación
    // nueva. Los retiros viejos y WhatsApp conservan su recorrido. Una solicitud beta no continúa
    // si falta el consumidor o falla el RPC: el corte ocurre antes de EN_PROCESO y de Agentes.
    let _retiroMeta = {};
    try{
      const _rawMeta = ctx.solicitud && (ctx.solicitud.METADATA !== undefined ? ctx.solicitud.METADATA : ctx.solicitud.metadata);
      _retiroMeta = typeof _rawMeta === 'string' ? JSON.parse(_rawMeta || '{}') : (_rawMeta || {});
    }catch(_e){ _retiroMeta = {}; }
    const _retiroInstrumento = String(ctx.tipo||'').toUpperCase()==='RETIRO'
      && _retiroMeta.retiro_instrumento_v1 && _retiroMeta.retiro_instrumento_v1.instrumento_id;
    if(_retiroInstrumento){
      if(typeof deps.window.nodoRetiroCuentaValidada !== 'function'){
        try{ deps.window.NodoSalud?.begin('RETIROS')?.record('DATA','ERROR','RETIRO_VALIDADOR_NO_CARGADO'); }catch(_e){}
        deps.toast('No se cargó la validación de cuenta de este retiro. No se movió saldo.','red');
        return;
      }
      const _cuenta = await deps.window.nodoRetiroCuentaValidada(ctx.id, {
        usuario:ctx.usuario, monto:ctx.montoAprobado, destino:ctx.destino, titular:ctx.titular,
        solicitud:ctx.solicitud
      });
      if(!_cuenta || !_cuenta.seguir){
        if(_cuenta && _cuenta.cerrar){ try{ deps.cerrarPortalJobModal(); }catch(_e){} }
        return;
      }
    }
    // Cruce de cuentas de cobro (Juan, 17/12): si la cuenta de este retiro ya cobró en otro usuario, o el mismo
    // titular aparece en otro usuario, se pausa ACÁ, antes de tocar nada. Lo que se responde queda guardado y no
    // se vuelve a preguntar. Si el servidor no contesta, avisa y sigue (renderer/portal/cobro-cruce.js).
    if(String(ctx.tipo||'').toUpperCase()==='RETIRO' && !ctx.cobroRevisado && typeof deps.window.nodoCobroRevisar === 'function'){
      const _cobro = await deps.window.nodoCobroRevisar(ctx.id, {
        usuario:ctx.usuario, monto:ctx.montoAprobado, destino:ctx.destino, cbu:ctx.cbu, titular:ctx.titular
      });
      if(!_cobro || !_cobro.seguir){
        if(_cobro && _cobro.cerrar){
          try{ deps.cerrarPortalJobModal(); }catch(_e){}
          try{ await deps.cargarSolicitudesPortal(true); }catch(_e){}
        }
        return;
      }
      if(_cobro.nota) ctx.notaCobro = _cobro.nota;
    }
    // Un retiro que esperó una respuesta puede encontrar Agentes tomado: espera su turno. Antes salía de la cola sin hacerse.
    if(!deps._drexGlobalLock('portal') && !(typeof deps.window.nodoTomarAgentes === 'function' && await deps.window.nodoTomarAgentes('portal', 30000))){
      deps.toast('Hay otra operación corriendo en Agentes ahora mismo (manual u otra). Esperá a que termine.', 'yellow');
      return;
    }

    const {id, usuario, tipo, montoAprobado:montoAbs, bilId} = ctx;
    const bil = (deps.billeteras || []).find(b => String(b.ID_BILLETERA) === String(bilId)) || deps.portalBilleteraPreferida(ctx.solicitud);
    const _esMiModal = function(){
      try{
        const m = deps.document.getElementById('portalJobModal');
        return !!(m && m.style.display !== 'none'
               && Number(m.dataset && m.dataset.solicitudId) === Number(id));
      }catch(_e){ return false; }
    };
    const _pintarEn = function(idEl, html){
      if(!_esMiModal()) return;
      const e = deps.document.getElementById(idEl);
      if(e) e.innerHTML = html;
    };
    const res = { set innerHTML(v){ _pintarEn('portalJobResultado', v); } };
    const _btnEl = function(){ return _esMiModal() ? deps.document.getElementById('portalJobEnviarBtn') : null; };
    const btn = {
      set disabled(v){ const e=_btnEl(); if(e) e.disabled = v; },
      set textContent(v){ const e=_btnEl(); if(e) e.textContent = v; },
      get style(){ const e=_btnEl(); return e ? e.style : {}; }
    };

    _portalSolicitudOperacionEnCurso = true;
    if(btn){ btn.disabled = true; btn.style.opacity = '.65'; btn.textContent = 'Operando...'; }
    // Marcar la fila QUE SE ESTÁ OPERANDO y bloquear las demás. El guard ya evitaba la doble
    // ejecución, pero no se veía: apretabas, no pasaba nada visible, apretabas de nuevo y recién
    // ahí te saltaba un toast amarillo. Ahora la tarjeta muestra que está trabajando y las otras
    // acciones quedan apagadas mientras tanto.
    try{
      deps.document.body.classList.add('op-portal-en-curso');
      deps.document.body.dataset.opSolicitud = String(id);
    }catch(_e){}
    deps._trazaInit((tipo==='CARGA'?'Carga':'Retiro')+' PORTAL · '+usuario+' · '+deps.money(montoAbs)+' (sol. #'+id+')');

    const liberar = () => {
      _portalSolicitudOperacionEnCurso = false;
      try{ deps.document.body.classList.remove('op-portal-en-curso'); delete deps.document.body.dataset.opSolicitud; }catch(_e){}
      deps._drexGlobalUnlock();
      deps._wdForceUnlock(); // libera el candado del watchdog tomado al arrancar (mismo fix que en manual)
      if(btn){ btn.disabled = false; btn.style.opacity = ''; btn.textContent = 'Aprobar'; }
      try{ if(deps.window._traza && !deps.window._traza.fin && deps.window._traza.pasos && deps.window._traza.pasos.length){ deps._trazaFin('err'); } }catch(_e){}
    };

    let _marcada = Promise.resolve();
    try{
      // Mismo fix que en la carga manual: candado del watchdog para TODA la secuencia
      // (sesión + búsqueda + carga), sin huecos — evita que un check ya programado del
      // watchdog refresque la página de Agentes justo cuando se está por aplicar.
      deps._wdLock();
      if(res) res.innerHTML = '<div class="alert-box" style="padding:8px 10px">Operando en Agentes...</div>';
      // En una carga se marca mientras se busca al jugador (buscar no mueve plata) y se espera antes de seguir.
      _marcada = Promise.resolve(deps.actualizarSolicitudPortal(id, 'EN_PROCESO', {etapa:'PORTAL_OPERANDO_PANEL', monto_aprobado:montoAbs, titular:ctx.titular, destino:ctx.destino, cbu:ctx.cbu, observacion:ctx.obs}));
      _marcada.catch(function(){});
      if(tipo !== 'CARGA') await _marcada;
      const _bonoListo = tipo === 'CARGA' ? _resolverBono(ctx) : null;

      if(tipo === 'RETIRO'){
        // Con la cuenta de ESTE retiro (Juan, 17/12: "el sistema no prioriza los CBU o alias"): sin ella, la
        // misma persona sólo se buscaba por las cuentas de retiros anteriores del usuario, y una cuenta que ya
        // cobró para otro usuario pasaba si este nunca la había usado.
        const check = await deps.verificarRetiro24h(usuario, { destino: ctx.destino || '', cbu: ctx.cbu || '', titular: ctx.titular || '' });
        // r24Revisado: el operador ya lo vio y decidió en el cartel nuevo de Aprobar ("Ver y decidir").
        if(check.bloqueado && !ctx.r24Revisado){
          const proceder = await deps.confirmarRetiroDuplicado(check);
          if(!proceder){
            await deps.actualizarSolicitudPortal(id, 'EN_REVISION', {etapa:'PORTAL_CANCELADA_RETIRO_24H'});
            if(res) res.innerHTML = '<div class="alert-box" style="padding:8px 10px">Retiro detenido para revisión.</div>';
            return;
          }
        }
      }

      deps.toast('Portal: abriendo backoffice...', 'blue');
      deps._trazaPaso('Abriendo sesión de Agentes...');
      if(!await deps.ensureDrexSession()){
        await _marcada;
        await deps.actualizarSolicitudPortal(id, 'EN_REVISION', {etapa:'PORTAL_SIN_SESION_AGENTES'});
        if(res) res.innerHTML = '<div class="err-box" style="padding:8px 10px">Abrí la sesión de Agentes y reintentá.</div>';
        deps._trazaPaso('Falta sesión de Agentes','err'); deps._trazaFin('err');
        return;
      }
      if(deps.window._drexPaginaError) deps._trazaPaso('Agentes muestra un error · volviendo a abrirlo','warn'); else deps._trazaPaso('Sesión de Agentes lista','ok');

      deps.toast('Portal: buscando '+usuario+'...', 'blue');
      deps._trazaPaso('Buscando '+usuario+' en Agentes...');
      deps._wdLock();
      let busqueda;
      try{
        busqueda = await deps.callDrex('buscarUsuario', usuario, { skipBalance: false, confirmarSaldo: tipo === 'RETIRO' });
      }catch(e){
        // Falló buscando: no se tocó plata. Vuelve a la lista para reintentar, no queda como error.
        busqueda = { ok:false, pageError:true, exists:false, message:(e && e.message) || '' };
      }finally{
        deps._wdUnlock();
      }
      await _marcada;      // de acá en adelante se escribe otro estado o se mueve plata: el EN_PROCESO ya tiene que estar

      // Cancelación segura antes de aplicar (todavía no se tocó plata).
      if(deps.window._traza && deps.window._traza.cancelada){
        await deps.actualizarSolicitudPortal(id, 'EN_REVISION', {etapa:'PORTAL_CANCELADA_OPERADOR'});
        if(res) res.innerHTML = '<div class="alert-box" style="padding:8px 10px">⛔ Cancelada antes de aplicar. No se tocó nada en el casino.</div>';
        deps._trazaFin('warn'); deps.toast('Portal: cancelada', 'yellow');
        await deps.cargarSolicitudesPortal(true); return;
      }

      // Distinguir un error de página (403/CDN) o sesión caída de un "usuario no existe" real.
      // Antes ambos caían en el mismo mensaje engañoso "Usuario no encontrado". Acá la solicitud
      // queda EN_REVISION (no ERROR_OPERATIVO) para que se pueda reintentar sin marcarla mal.
      if(busqueda && (busqueda.pageError || busqueda.needsLogin)){
        const _motivo = busqueda.pageError ? (/^El casino/.test(busqueda.message||'') ? busqueda.message : 'Agentes no contestó') : 'Sesión de agentes caída';
        await deps.actualizarSolicitudPortal(id, 'EN_REVISION', {etapa: busqueda.pageError ? 'PORTAL_PAGE_ERROR_BUSCAR' : 'PORTAL_SESION_CAIDA_BUSCAR'});
        if(res) res.innerHTML = '<div class="err-box" style="padding:8px 10px">'+deps.esc(_motivo)+' · no se operó. '+(busqueda.needsLogin?'Reingresá credenciales':'Reintentá')+' y volvé a aprobar.</div>';
        deps.toast('Portal: '+_motivo+' · reintentá', 'red');
        deps._trazaPaso(_motivo+' · no se operó','err'); deps._trazaFin('err');
        await deps.cargarSolicitudesPortal(true);
        return;
      }

      if(!busqueda || !busqueda.exists){
        const _fh = await deps.registrarEnHistorial({usuario, tipo, monto:montoAbs, billetera_id:bil?bil.ID_BILLETERA:null, billetera_nombre:bil?bil.NOMBRE_VISIBLE:null, origen:'LANDING', estado:'ERROR', notas:portalNotasBase(ctx)+' · Usuario no encontrado'});
        await deps.actualizarSolicitudPortal(id, 'ERROR_OPERATIVO', {etapa:'PORTAL_USUARIO_NO_ENCONTRADO', monto_aprobado:montoAbs});
        if(res) res.innerHTML = '<div class="err-box" style="padding:8px 10px">Usuario no encontrado.</div>';
        deps._trazaPaso(usuario+' NO existe en Agentes','err'); deps._trazaFin('err', _fh&&_fh.id);
        await deps.cargarHistorial();
        await deps.cargarSolicitudesPortal(true);
        return;
      }
      deps._trazaPaso(usuario+' encontrado'+(busqueda.balance?.raw?(' · saldo '+busqueda.balance.raw.trim()):''), 'ok');

      // Mismo criterio que operación manual: para retiro solo bloqueamos si el saldo leído es confiable.
      if(tipo === 'RETIRO'){
        const saldoRaw = String(busqueda.balance?.raw || '');
        const saldo = busqueda.balance?.value ?? null;
        const saldoConfiable = /\d/.test(saldoRaw) && typeof saldo === 'number' && Number.isFinite(saldo);
        if(saldoConfiable && saldo >= 0 && saldo < montoAbs){
          await deps.registrarEnHistorial({usuario, tipo, monto:montoAbs, billetera_id:bil?bil.ID_BILLETERA:null, billetera_nombre:bil?bil.NOMBRE_VISIBLE:null, origen:'LANDING', estado:'ERROR', notas:portalNotasBase(ctx)+' · Saldo insuficiente'});
          await deps.actualizarSolicitudPortal(id, 'ERROR_OPERATIVO', {etapa:'PORTAL_SALDO_INSUFICIENTE', monto_aprobado:montoAbs});
          if(res) res.innerHTML = '<div class="err-box" style="padding:8px 10px">Saldo insuficiente: '+deps.esc(busqueda.balance?.raw||'')+'</div>';
          await deps.cargarHistorial();
          await deps.cargarSolicitudesPortal(true);
          return;
        }
      }

      // BONO: se calcula ANTES de la carga para poder mandarlo en la MISMA operación.
      // BET300 tiene un campo "Bono" propio y lo registra como "Bono jugador" (distinto de
      // "Deposito de un jugador"). Casinodrex no lo tiene → ahí el preload ignora la opción,
      // devuelve bonoAplicado:0 y se sigue haciendo la segunda carga de siempre.
      if(_bonoListo) await _bonoListo;
      const _bonoCalc = (function(){
        if(tipo !== 'CARGA' || !ctx.bonoAplicar || !(Number(ctx.bonoPct) > 0)) return { monto:0 };
        // Sin billetera PROMO no podríamos anotar el bono en Chunior ni en historial_ops. Si
        // igual lo mandáramos en el campo Bono, entraría plata sin registrar → mejor no mandarlo
        // y que el bloque de abajo avise, que es el comportamiento que ya existía.
        const _hayPromo = (deps.billeteras||[]).some(b => String(b.ID_BILLETERA) === String(ctx.promoBilleteraId))
                       || (deps.billeteras||[]).some(b => /promo/i.test(String(b.NOMBRE_VISIBLE||'')));
        if(!_hayPromo) return { monto:0 };
        const sinTope = Math.round(montoAbs * Number(ctx.bonoPct) / 100);
        const tope    = Number(ctx.bonoMax) || 0;
        const monto   = (tope > 0) ? Math.min(sinTope, tope) : sinTope;
        return { monto, sinTope, tope, topeAplicado: monto < sinTope };
      })();

      deps.toast(tipo === 'CARGA' ? 'Portal: cargando '+deps.money(montoAbs)+'...' : 'Portal: retirando '+deps.money(montoAbs)+'...', 'blue');
      deps._trazaPaso((tipo==='CARGA'?'Cargando ':'Retirando ')+deps.money(montoAbs)+' en Agentes...');
      deps._wdLock();
      let resultado;
      try{
        resultado = tipo === 'CARGA'
          ? await deps.callDrex('cargarSaldo', montoAbs, { bono: _bonoCalc.monto })
          : await deps.callDrex('retirarSaldo', montoAbs);
      }catch(e){
        resultado = {ok:false, message:e.message || 'Error en Agentes'};
      }finally{
        deps._wdUnlock();
      }

      // ok confirma que respondió la automatización; exito:false es el rechazo expreso del
      // casino. No se debe registrar, debitar la billetera ni cerrar como PAGADA en ese caso.
      const ok = resultado && resultado.ok !== false && resultado.exito !== false;
      const saldoPreCasino = (typeof resultado?.previousBalance?.value === 'number' && !resultado?.previousBalance?.unchanged) ? resultado.previousBalance.value : null;
      const saldoPostCasino = (typeof resultado?.newBalance?.value === 'number' && !resultado?.newBalance?.unchanged) ? resultado.newBalance.value : null;
      let saldoPre = saldoPreCasino !== null ? saldoPreCasino : ((typeof busqueda.balance?.value === 'number') ? busqueda.balance.value : null);
      let saldoPost = saldoPostCasino !== null ? saldoPostCasino : ((ok && saldoPre !== null) ? saldoPre + (tipo === 'CARGA' ? montoAbs : -montoAbs) : null);
      let saldoFuente = saldoPost !== null ? 'DREX' : '';

      // Si Drex no devolvió saldo confiable, hacemos una lectura fresca post-operación.
      if(ok && saldoPost === null){
        try{
          const postRead = await deps.callDrex('buscarUsuario', usuario, { skipBalance:false });
          if(typeof postRead?.balance?.value === 'number'){
            saldoPost = postRead.balance.value;
            saldoPre = tipo === 'CARGA' ? saldoPost - montoAbs : saldoPost + montoAbs;
            saldoFuente = 'LECTURA_POST';
          }
        }catch(_e){}
      }

      // Último resguardo: si Agentes no devolvió saldo pero el historial tiene saldo previo
      // para el mismo usuario, calculamos igual para que el flujo PORTAL quede limpio.
      if(ok && saldoPost === null){
        const ultimoSaldo = ultimoSaldoPostUsuarioHistorial(usuario);
        if(ultimoSaldo !== null){
          saldoPre = ultimoSaldo;
          saldoPost = tipo === 'CARGA' ? ultimoSaldo + montoAbs : ultimoSaldo - montoAbs;
          saldoFuente = 'HISTORIAL_PREVIO';
        }
      }

      const notas = ok ? (portalNotasBase(ctx)+' · '+(resultado?.previousBalance?.raw || resultado?.newBalance?.raw || busqueda.balance?.raw || (saldoFuente ? 'Saldo '+saldoFuente : 'OK Agentes'))) : (portalNotasBase(ctx)+' · '+(resultado?.message || 'error'));

      const filaHist = await deps.registrarEnHistorial({
        usuario, tipo, monto:montoAbs,
        billetera_id:bil?bil.ID_BILLETERA:null,
        billetera_nombre:bil?bil.NOMBRE_VISIBLE:null,
        origen:'LANDING',
        estado:ok?'OK':'ERROR',
        notas,
        chunior_movimiento_id:null,
        saldo_post:saldoPost,
        saldo_pre:saldoPre,
        solicitud_id:id
      });

      if(ok){
        // Si el insert mínimo del historial salió sin saldo_post por schema/cache,
        // intentamos completar la fila por update directo.
        if(filaHist && filaHist.id){
          try{
            await deps.supabaseClient.from('historial_ops')
              .update({
                saldo_pre:saldoPre,
                saldo_post:saldoPost,
                solicitud_id:id,
                operador: deps.operador?.usuario || deps.operador?.nombre || 'panel',
                billetera_id: bil?bil.ID_BILLETERA:null,
                billetera_nombre: bil?bil.NOMBRE_VISIBLE:null
              })
              .eq('id', filaHist.id);
          }catch(_e){}
        }
        if(bil && bil.ID_BILLETERA) await deps.ajustarSaldoBilletera(bil.ID_BILLETERA, tipo === 'CARGA' ? montoAbs : -montoAbs);
        const estadoFinal = tipo === 'RETIRO' ? 'PAGADA' : 'ACREDITADA';
        // La beta estampa la hora de aprobación en servidor después de que el pago ocurrió.
        // Si falla el sello no se repite la operación: se conserva PAGADA y la auditoría pendiente
        // queda visible para resolverla sin duplicar el retiro.
        const _ahoraFin = new Date();
        let _selloRetiro = null;
        if(tipo === 'RETIRO' && _retiroInstrumento){
          if(typeof deps.window.nodoSellarRetiroAprobado === 'function'){
            try{ _selloRetiro = await deps.window.nodoSellarRetiroAprobado(id,{solicitud:ctx.solicitud,usuario:usuario,monto:montoAbs}); }
            catch(_e){ _selloRetiro = {ok:false}; }
          }else _selloRetiro = null;
          // Recorrido del 18/11: la función del sello no existe en esta versión (su SQL nunca se publicó), así que
          // CADA retiro pagado terminaba con un cartel rojo "faltó guardar su hora". Sin sello se usa la hora de esta
          // PC, como en los retiros comunes; el cartel queda sólo para cuando el sello existe y falla.
          if(_selloRetiro && !_selloRetiro.ok){
            try{ deps.window.NodoSalud?.begin('RETIROS')?.record('DATA','ERROR','RETIRO_SELLO_NO_CONFIRMADO'); }catch(_e){}
            deps.toast('El retiro ya se ejecutó, pero faltó guardar su hora en el servidor. No lo vuelvas a pagar; revisá el historial.','red');
          }
        }
        const _horaExactaRetiro = _selloRetiro && _selloRetiro.ok
          ? _selloRetiro.horaExacta
          : (typeof deps.window.nodoHoraExacta === 'function' ? deps.window.nodoHoraExacta(_ahoraFin) : _ahoraFin.toLocaleTimeString('es-AR'));
        await deps.actualizarSolicitudPortal(id, estadoFinal, {
          aprobado_at: (_selloRetiro && _selloRetiro.ok && _selloRetiro.aprobadoAt) || _ahoraFin.toISOString(),
          aprobado_hora: _horaExactaRetiro,
          ...(tipo === 'RETIRO' ? { retiro_aprobado_hora_exacta:_horaExactaRetiro, retiro_aprobado_servidor:!!(_selloRetiro && _selloRetiro.ok) } : {}),
          ...(tipo === 'RETIRO' ? { observacion:'Retiro transferido a las '+_horaExactaRetiro+' hs.' } : {}),
          etapa:'PORTAL_COMPLETADA_PANEL',
          monto_aprobado:montoAbs,
          historial_id:filaHist?.id||null,
          saldo_pre:saldoPre,
          saldo_post:saldoPost,
          operador: deps.operador?.usuario || deps.operador?.nombre || 'panel',
          billetera_id: bil?bil.ID_BILLETERA:null,
          billetera_nombre: bil?bil.NOMBRE_VISIBLE:null
        });
        if(tipo==='RETIRO'){
          if(filaHist && filaHist.id){
            try{
              await deps.supabaseClient.from('historial_ops').update({
                notas:String(notas||'').trim()+' · Transferido a las '+_horaExactaRetiro+' hs.'
              }).eq('id',filaHist.id);
            }catch(_e){}
          }
          const _avisoRetiro='✅ Tu retiro de '+deps.money(montoAbs)+' fue transferido a las '+_horaExactaRetiro+' hs.';
          try{
            if(typeof deps.window.avisarJugadorEnChat==='function') await deps.window.avisarJugadorEnChat(usuario,_avisoRetiro);
            else if(typeof deps.window.notificarUsuarioEnChat==='function') await deps.window.notificarUsuarioEnChat(usuario,_avisoRetiro,id,estadoFinal);
          }catch(_e){}
        }
        if(res) res.innerHTML = '<div class="ok-box" style="padding:8px 10px">✅ '+tipo+' portal de '+deps.money(montoAbs)+' completada.'+(tipo==='RETIRO'?' · '+_horaExactaRetiro+' hs':'')+'. Historial: LANDING.</div>';
        deps.toast(tipo+' portal OK: '+usuario+' · '+deps.money(montoAbs)+(tipo==='RETIRO'?' · '+_horaExactaRetiro+' hs':''), 'green');
        deps._trazaPaso((tipo==='CARGA'?'Carga':'Retiro')+' aplicado en Agentes'+(saldoPost!=null?(' · saldo '+deps.money(saldoPost)):''), 'ok'); deps._trazaFin('ok', filaHist&&filaHist.id);

        // Chunior en background, igual que manual: no bloquea el flujo ni la próxima operación.
        if(bil && bil.CHUNIOR_UID){
          const chuPromise = tipo === 'CARGA'
            ? deps.registrarCargaEnChunior(bil.CHUNIOR_UID, montoAbs, usuario)
            : deps.registrarRetiroEnChunior(bil.CHUNIOR_UID, montoAbs, usuario);
          chuPromise.then(async function(rChu){
            if(rChu && rChu.ok && rChu.movimientoId){
              deps.toast('📋 '+tipo+' Chunior N° '+rChu.movimientoId, 'blue');
              if(filaHist && filaHist.id){
                try{
                  await deps.supabaseClient.from('historial_ops').update({chunior_movimiento_id:rChu.movimientoId}).eq('id', filaHist.id);
                  if(typeof deps.cargarHistorial === 'function') await deps.cargarHistorial();
                }catch(e){ console.warn('update chunior_movimiento_id portal falló:', e); }
              }
              deps._watchdogTrigger(1500);
            }else if(rChu && rChu.ok && !rChu.movimientoId){
              // Igual que en manual: Chunior aceptó pero no pudimos leer el N° — marcar en
              // notas para no dejar una false alarm de "no registrado" en el historial.
              deps.toast('📋 '+tipo+' anotado en Chunior (sin N° confirmado)', 'blue');
              if(filaHist && filaHist.id){
                try{
                  const notaMarcaP = (String(notas||'').trim()+' [CHUNIOR_OK_SIN_N]').trim();
                  await deps.supabaseClient.from('historial_ops').update({notas:notaMarcaP}).eq('id', filaHist.id);
                  if(typeof deps.cargarHistorial === 'function') await deps.cargarHistorial();
                }catch(e){ console.warn('update notas [CHUNIOR_OK_SIN_N] portal falló:', e); }
              }
              deps._watchdogTrigger(1500);
            }else if(rChu && rChu.error){
              deps.toast('⚠️ '+tipo+' OK en Agentes pero falló Chunior: '+rChu.error, 'red');
              // La plata ya se movió: la anotación queda pendiente y se reintenta sola cuando
              // Chunior vuelva. Antes se perdía y el operador se enteraba recién al cotejar.
              try{ deps.window.chuniorPendienteAdd({ tipo:tipo, uid:bil.CHUNIOR_UID, monto:montoAbs, usuario:usuario, histId:filaHist?.id||null, motivo:rChu.error }); }catch(_e){}
            }
          }).catch(function(e){
            deps.toast('⚠️ Error registrando en Chunior: '+(e.message||''), 'red');
            try{ deps.window.chuniorPendienteAdd({ tipo:tipo, uid:bil.CHUNIOR_UID, monto:montoAbs, usuario:usuario, histId:filaHist?.id||null, motivo:e.message||'excepción' }); }catch(_e){}
          });
        }
        // ── Bono de primer ingreso: 2da carga en la billetera PROMO (Chunior la audita aparte) ──
        if(tipo === 'CARGA' && ctx.bonoAplicar && Number(ctx.bonoPct)>0){
          try{
            // TOPE del bono: el % se lo gana el usuario (push/app), pero el MONTO tiene techo.
            // Sin esto una carga de $520.000 al 50% regalaba $260.000 — el % se aplicaba puro.
            // El tope lo manda la RPC (bono_max); si no viene, se respeta el comportamiento viejo.
            // El cálculo ya se hizo ANTES de la carga (_bonoCalc) para poder mandarlo en la misma
            // operación; acá solo se reusa para no calcularlo dos veces y que no puedan divergir.
            const bonoMonto     = _bonoCalc.monto;
            const _topeAplicado = !!_bonoCalc.topeAplicado;
            // ¿El bono ya viajó en la carga principal (campo "Bono" de BET300)? Entonces NO hay
            // que hacer la segunda carga en Agentes — pero sí se sigue anotando por separado en
            // Chunior y en historial_ops, que es como se lleva la contabilidad.
            const _bonoNativo   = Number(resultado && resultado.bonoAplicado) || 0;
            const _notaBono     = 'Bono primer ingreso '+ctx.bonoPct+'% sobre '+deps.money(montoAbs)
                                + (_topeAplicado ? (' · TOPE '+deps.money(_bonoCalc.tope)+' (sin tope hubiera sido '+deps.money(_bonoCalc.sinTope)+')') : '')
                                + (_bonoNativo > 0 ? ' · campo Bono' : '')
                                + ' · solicitud #'+id;
            const bilPromo = (deps.billeteras||[]).find(b => String(b.ID_BILLETERA) === String(ctx.promoBilleteraId))
                           || (deps.billeteras||[]).find(b => /promo/i.test(String(b.NOMBRE_VISIBLE||'')));
            if(bonoMonto>0 && bilPromo){
              let rb, _bonoPre = null, _bonoPost = null;
              if(_bonoNativo > 0){
                // Ya entró junto con la carga: nada que pedirle al agente.
                deps.toast('🎁 Bono '+ctx.bonoPct+'% ('+deps.money(bonoMonto)+')'+(_topeAplicado?' — TOPE aplicado':'')+' incluido en la carga', 'green');
                deps._trazaPaso('Bono '+deps.money(bonoMonto)+' incluido en la misma operación (campo Bono)');
                rb = { ok:true, incluido:true };
                // El saldo post de la operación ya trae monto + bono; el "pre" del bono es ese
                // total menos el bono. Si no hay lectura confiable, quedan en null (no inventamos).
                if(typeof resultado?.newBalance?.value === 'number' && !resultado?.newBalance?.unchanged){
                  _bonoPost = resultado.newBalance.value;
                  _bonoPre  = _bonoPost - bonoMonto;
                }
              } else {
                deps.toast('🎁 Cargando bono '+ctx.bonoPct+'% ('+deps.money(bonoMonto)+')'+(_topeAplicado?' — TOPE aplicado':'')+' en '+(bilPromo.NOMBRE_VISIBLE||'PROMO')+'...', 'blue');
                deps._wdLock();
                try{
                  await deps.callDrex('buscarUsuario', usuario, { skipBalance: true });   // re-seleccionar al jugador
                  rb = await deps.callDrex('cargarSaldo', bonoMonto);
                }catch(eb){ rb = {ok:false, message:eb.message}; }
                finally{ deps._wdUnlock(); }
                _bonoPre = (typeof rb?.previousBalance?.value === 'number') ? rb.previousBalance.value : null;
                _bonoPost = (typeof rb?.newBalance?.value === 'number' && !rb?.newBalance?.unchanged)
                  ? rb.newBalance.value
                  : ((rb && rb.ok !== false) && _bonoPre!==null ? _bonoPre + bonoMonto : null);
              }
              const okBono = rb && rb.ok !== false;
              // El saldo_post de ESTA fila es la línea de base para detectar el bono no jugado
              // (Δ entre este saldo y el que haya al pedir el retiro). Dejamos anotado si salió
              // de una LECTURA real o de una cuenta: una base estimada arrastra su error al Δ,
              // y ese error puede liberar un bono que nunca se jugó. Sin esta marca, después no
              // hay forma de saber de qué filas fiarse.
              const _fuenteSaldo = (_bonoNativo > 0) ? (resultado && resultado.newBalance) : (rb && rb.newBalance);
              const _marcaBase = (_bonoPost == null) ? ' [BASE_SIN_DATO]'
                               : (_fuenteSaldo && _fuenteSaldo.leido) ? ' [BASE_LEIDA]'
                               : (_fuenteSaldo && _fuenteSaldo.estimated) ? ' [BASE_ESTIMADA]' : '';
              const filaBono = await deps.registrarEnHistorial({
                usuario, tipo:'CARGA', monto:bonoMonto,
                billetera_id: bilPromo.ID_BILLETERA, billetera_nombre: bilPromo.NOMBRE_VISIBLE||'PROMO',
                origen:'PROMO_BONO', estado: okBono?'OK':'ERROR',
                notas:_notaBono+_marcaBase,
                solicitud_id:id, saldo_pre:_bonoPre, saldo_post:_bonoPost
              });
              if(okBono){
                if(filaBono && filaBono.id){ try{ await deps.supabaseClient.from('historial_ops').update({saldo_pre:_bonoPre, saldo_post:_bonoPost}).eq('id', filaBono.id); }catch(_e){} }
                try{ await deps.ajustarSaldoBilletera(bilPromo.ID_BILLETERA, bonoMonto); }catch(_e){}
                try{ if(deps.window.jugadorRegistrarDato) deps.window.jugadorRegistrarDato(usuario, { bono:{estado:'APLICADO', pct:ctx.bonoPct, monto:bonoMonto} }); }catch(_e){}
                try{ if(typeof deps.window.nodoBonoDado === 'function') deps.window.nodoBonoDado(usuario); }catch(_e){}
                deps.toast('🎁 Bono '+ctx.bonoPct+'% acreditado: '+deps.money(bonoMonto), 'green');
                if(bilPromo.CHUNIOR_UID){
                  // Igual que la carga del jugador. Antes, al llegar el N° no se volvía a dibujar el
                  // historial y el bono seguía con el botón de Chunior hasta la próxima recarga; y si
                  // la anotación fallaba no quedaba en ninguna cola: el botón no se iba más (Juan, 2/11).
                  const _bonoPendiente = function(motivo){
                    try{ deps.window.chuniorPendienteAdd({ tipo:'CARGA', uid:bilPromo.CHUNIOR_UID, monto:bonoMonto, usuario:usuario, histId:filaBono?.id||null, motivo:motivo }); }catch(_e){}
                  };
                  deps.registrarCargaEnChunior(bilPromo.CHUNIOR_UID, bonoMonto, usuario).then(async function(rChu){
                    if(rChu && rChu.ok && rChu.movimientoId && filaBono && filaBono.id){
                      try{
                        await deps.supabaseClient.from('historial_ops').update({chunior_movimiento_id:rChu.movimientoId}).eq('id', filaBono.id);
                        if(typeof deps.cargarHistorial === 'function') await deps.cargarHistorial();
                      }catch(_e){}
                    } else if(rChu && rChu.ok && !rChu.movimientoId && filaBono && filaBono.id){
                      // Chunior aceptó el bono pero no pudimos leer el N° → marcar [CHUNIOR_OK_SIN_N] para que el
                      // historial NO lo muestre como "no registrado" (mismo criterio que la carga del jugador).
                      try{
                        await deps.supabaseClient.from('historial_ops').update({notas:_notaBono+' [CHUNIOR_OK_SIN_N]'}).eq('id', filaBono.id);
                        if(typeof deps.cargarHistorial === 'function') await deps.cargarHistorial();
                      }catch(_e){}
                    } else if(rChu && rChu.error){
                      deps.toast('⚠️ Bono OK en Agentes pero falló Chunior: '+rChu.error, 'red');
                      _bonoPendiente(rChu.error);
                    }
                  }).catch(function(e){ _bonoPendiente((e && e.message) || 'excepción'); });
                }
              } else {
                deps.toast('⚠️ El bono no se cargó en Agentes: '+((rb&&rb.message)||'sin detalle')+' — cargalo a mano.', 'red');
              }
            } else if(!bilPromo){
              deps.toast('⚠️ No encontré la billetera PROMO — el bono no se cargó.', 'red');
            }
          }catch(eb){ console.warn('[bono]', eb); deps.toast('⚠️ Error con el bono: '+(eb.message||''), 'red'); }
        }
        if(tipo === 'CARGA' && busqueda?.user){ try{ deps._autoregistrarUsuarioSiFalta(busqueda.user); }catch(_e){} }
        // Cerrar SOLO si el modal sigue siendo el de ESTA solicitud. La operación corre en segundo
        // plano: para cuando esto dispara, el operador ya abrió el modal de la SIGUIENTE carga —
        // y le cerrábamos ese, en la cara, mientras lo estaba completando.
        deps.setTimeout(()=>{
          try{
            const _m = deps.document.getElementById('portalJobModal');
            if(_m && Number(_m.dataset && _m.dataset.solicitudId) === Number(id)) deps.cerrarPortalJobModal();
          }catch(_e){}
        }, 450);
      }else{
        await deps.actualizarSolicitudPortal(id, 'ERROR_OPERATIVO', {etapa:'PORTAL_ERROR_AGENTES', monto_aprobado:montoAbs, historial_id:filaHist?.id||null, error:resultado?.message||'error'});
        // La cola de reintentos vuelve a ejecutar cargarSaldo; no debe recibir retiros ni rechazos
        // explícitos del casino, porque convertiría una falla de retiro en una carga repetible.
        if(tipo==='CARGA'&&resultado?.exito!==false){
          try{ if(typeof deps.colaPendientesAdd==='function') deps.colaPendientesAdd({ clase:'CARGA', usuario, monto:montoAbs, motivo:resultado?.message||'error', solicitudId:id, billeteraNombre:(bil&&(bil.NOMBRE_VISIBLE||bil.NOMBRE))||'', titular:ctx.titular||'', destino:ctx.destino||'', cbu:ctx.cbu||'', obs:ctx.obs||'', posibleAplicada:/timeout|tard[oó] demasiado/i.test(String(resultado?.message||'')) }); }catch(_e){}
        }
        if(res) res.innerHTML = '<div class="err-box" style="padding:8px 10px">Error en Agentes: '+deps.esc(resultado?.message||'sin detalle')+'</div>';
        deps._trazaPaso('Agentes: no se pudo aplicar · '+(resultado?.message||'error'),'err'); deps._trazaFin('err', filaHist&&filaHist.id);
        deps.toast('Portal con error · revisar', 'red');
      }

      // Con otra esperando no se frena a ordenar la pantalla: Agentes lo mueve la que sigue, el historial se pide sin
      // esperarlo y la bandeja ya la refresca actualizarSolicitudPortal. Si la que sigue es del mismo jugador sí se
      // espera: su saldo de respaldo sale del historial.
      const _sigue = _colaCarga.find(function(x){ return x.estado === 'espera'; });
      if(_sigue && deps.normalizar((_sigue.ctx && _sigue.ctx.usuario) || '') !== deps.normalizar(usuario)){
        Promise.resolve(deps.cargarHistorial()).catch(function(e){ console.warn('[cola carga] historial', e); });
      }else{
        try{ await deps.window.ctrlElectron.navigateAgent(); }catch(e){}
        await deps.cargarHistorial();
        await deps.cargarSolicitudesPortal(true);
        try{ await deps.refreshAgent(); }catch(e){}
      }
      try{ deps.renderBillerasInicio(); deps.poblarManualBilletera(); }catch(e){}
    }catch(e){
      try{ await _marcada; }catch(_e){}
      const _fh = await deps.registrarEnHistorial({usuario, tipo, monto:montoAbs, billetera_id:bil?bil.ID_BILLETERA:null, billetera_nombre:bil?bil.NOMBRE_VISIBLE:null, origen:'LANDING', estado:'ERROR', notas:'Solicitud portal #'+id+' · '+(e.message||'excepción'), solicitud_id:id});
      await deps.actualizarSolicitudPortal(id, 'ERROR_OPERATIVO', {etapa:'PORTAL_EXCEPCION', error:e.message||String(e), monto_aprobado:montoAbs});
      try{ if(typeof deps.colaPendientesAdd==='function' && tipo==='CARGA') deps.colaPendientesAdd({ clase:'CARGA', usuario, monto:montoAbs, motivo:e.message||'excepción', solicitudId:id, billeteraNombre:(bil&&(bil.NOMBRE_VISIBLE||bil.NOMBRE))||'', titular:ctx.titular||'', destino:ctx.destino||'', cbu:ctx.cbu||'', obs:ctx.obs||'', posibleAplicada:/timeout|tard[oó] demasiado/i.test(String(e.message||'')) }); }catch(_e){}
      if(res) res.innerHTML = '<div class="err-box" style="padding:8px 10px">Error: '+deps.esc(e.message||String(e))+'</div>';
      deps._trazaPaso('Error inesperado: '+(e.message||String(e)),'err'); deps._trazaFin('err', _fh&&_fh.id);
      await deps.cargarHistorial();
      await deps.cargarSolicitudesPortal(true);
      deps.toast('Portal con error', 'red');
    }finally{
      liberar();
    }
  }


    return { globals: api, ejecutarSolicitudPortalSimple, portalNotasBase, ultimoSaldoPostUsuarioHistorial, isBusy: () => _portalSolicitudOperacionEnCurso };
  }
  return Object.freeze({ create, dependencies });
});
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
/* Portal: chat. Factories are inert until create(deps); legacy handlers are returned in globals. */
(function(root, define){
  const api = define();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.NodoPortalChat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(){
  'use strict';
  const dependencies = Object.freeze(["V154P","alert","chats","document","esc","getCanal","normArr","renderChatList","renderChatMensajes","rpc","setTimeout","v15RenderChatList","v15RenderChatMensajes","window"]);
  function create(deps){
const api = {};
  function mapChatSesion(c){
    const id = c.chat_id || c.id || c.ID || "";
    return {
      ID_CHAT: String(id),
      USUARIO: c.usuario || c.USUARIO || "Usuario",
      NOMBRE_COMPLETO: c.nombre || c.nombre_completo || "",
      TELEFONO: c.telefono || "",
      SOLICITUD_ID: c.solicitud_id || "",
      SIN_LEER: Number(c.sin_leer || 0),
      ULTIMO_MENSAJE: c.ultimo_mensaje || c.mensaje || "",
      FECHA_ULTIMO: c.updated_at || c.created_at || c.fecha_ultimo,
      FECHA: c.updated_at || c.created_at || c.fecha_ultimo,
      ESTADO: c.estado || "ABIERTO"
    };
  }

  async function cargarChatsPortal(silencioso=false){
    const canal = await deps.getCanal();
    let r;
    const beta = deps.window.NodoBetaChat;
    let betaActive=false,betaError=false;
    try{betaActive=beta && await beta.ready();}
    catch(e){betaError=true;r={data:null,error:{message:e.message}};}
    // El canal nuevo anota su propia salud (beta-chat.js). El camino de siempre no anotaba nada y el
    // semáforo decía "sin actividad" con los chats llegando (P4, 6/11).
    const health=!betaActive&&!betaError?deps.window.NodoSalud?.begin('CHAT'):null;
    let porRespaldo=false;
    if(betaActive){
      try { r={data:await deps.window._chatCanalNuevo.cargar(),error:null}; }
      catch(e) { r={data:null,error:{message:e.message}}; }
    }else if(!betaError){
      r = await deps.rpc("panel_core_get_chat_sesiones_json", {p_pc_codigo: canal});
      if(!r?.error){
        try{ deps.window._chatCanalNuevo?.recibir?.(deps.normArr(r?.data), canal); }catch(_e){}
      }
    }
    if(!betaActive && !betaError && (r?.error || !deps.normArr(r?.data).length)){
      const primeraFallo=!!r?.error;
      const fb = await deps.rpc("panel_v154_plus_listar_chat_sesiones", {p_pc_codigo: canal});
      if(!fb?.error){ r = fb; porRespaldo=primeraFallo || deps.normArr(fb?.data).length>0; }
    }
    if(health){
      health.reply(r?.error);
      if(r?.error) health.record('DATA','ERROR',health.errorCode(r.error));
      else if(!Array.isArray(r?.data) && !deps.normArr(r?.data).length) health.record('DATA','ERROR','CHAT_INVALID_DATA');
      // La lista vacía con chats ya cargados se descarta (ver ANTI-PARPADEO): no se la da por buena.
      else if(!deps.normArr(r.data).length && Array.isArray(deps.V154P.chats) && deps.V154P.chats.length) health.record('DATA','DEGRADED','CHAT_LIST_EMPTY_KEPT');
      // La lista de respaldo no trae la hora del último mensaje: llega, pero a medias.
      else health.record('DATA',porRespaldo?'DEGRADED':'OK',porRespaldo?'CHAT_LIST_FALLBACK':'CHAT_LIST_VALID');
    }

    if(r?.error){
      console.warn('cargarChatsPortal error', r.error);
      if(!silencioso){
        const msg = r.error.message || JSON.stringify(r.error);
        const box1 = deps.document.getElementById("v15ChatList");
        const box2 = deps.document.getElementById("chatList");
        if(box1) box1.innerHTML = `<div class="v154p-chat-note">Error chat: ${deps.esc(msg)}</div>`;
        if(box2) box2.innerHTML = `<div class="alert-box">Error chat: ${deps.esc(msg)}</div>`;
      }
      return r;
    }

    const _nuevosChats = deps.normArr(r.data).map(mapChatSesion);
    // ANTI-PARPADEO (contador 0↔N): si la RPC devolvió VACÍO pero ya teníamos chats cargados, NO pisamos
    // con 0 — casi siempre es un timeout/vacío transitorio de la RPC (no "0 sin leer" real). Mantenemos
    // lo último bueno. Un 0 legítimo (todo leído) igual pasa: ahí la RPC devuelve las sesiones con SIN_LEER=0
    // (array NO vacío), así que este guard no se activa.
    if(betaActive || !(_nuevosChats.length === 0 && Array.isArray(deps.V154P.chats) && deps.V154P.chats.length > 0)){
      deps.V154P.chats = _nuevosChats;
      deps.window.chats = deps.V154P.chats.slice();
      try{ deps.chats = deps.V154P.chats.slice(); }catch(_e){}
    }

    try{
      if(typeof deps.v15RenderChatList === "function") deps.v15RenderChatList();
      else if(typeof deps.renderChatList === "function") deps.renderChatList();
      else health?.record('RENDER','UNKNOWN','CHAT_RENDER_UNAVAILABLE');
    }catch(e){ health?.record('RENDER','ERROR','CHAT_RENDER_FAILED'); throw e; }
    if(health && (typeof deps.v15RenderChatList === "function" || typeof deps.renderChatList === "function")){
      // Se dibujó sin errores en una lista que está en la pantalla; si no hay lista, no se sabe.
      const caja=deps.document.getElementById("chatList")||deps.document.getElementById("v15ChatList");
      health.record('RENDER',caja?'OK':'UNKNOWN',caja?'CHAT_LIST_RENDERED':'CHAT_LIST_NOT_ON_SCREEN');
    }

    // Auto-refrescar conversación abierta si hay un ticket activo
    try{
      if(deps.window.__nodoChatCurrentTicket && typeof deps.window.renderChatMensajes === "function"){
        deps.window.renderChatMensajes();
      }
    }catch(_e){}

    try{
      const count = deps.V154P.chats.filter(c => String(c.ESTADO || "").toUpperCase() !== "CERRADO").length;
      const badge = deps.document.getElementById("v15ChatCount");
      if(badge) badge.textContent = String(count);
      deps.window.nodoChatRefreshUnread?.();
    }catch(e){}

    return r;
  }

  async function cargarChatPortalActual(silencioso=false){
    // Manda el chat que está en pantalla. La marca suelta la vacían varios lados del código viejo, y
    // con ella vacía NODO dejaba de pedir los mensajes: la conversación quedaba con lo que había
    // escrito el operador y nada del jugador (Juan, 2/11: "los chats titilan y desaparecen").
    const _enPantalla = deps.window.__nodoChatCurrentTicket;
    const chatId = (_enPantalla && _enPantalla._beta && _enPantalla._chatId) || deps.window.chatActualId || deps.window.v15ChatActualId || deps.V154P.chatActual;
    if(!chatId) return;

    deps.V154P.chatActual = String(chatId);
    let r;
    const beta = deps.window.NodoBetaChat;
    let betaActive=false,betaError=false;
    try{betaActive=beta && await beta.ready();}
    catch(e){betaError=true;r={data:null,error:{message:e.message}};}
    if(betaActive){
      const current=deps.window.__nodoChatCurrentTicket;
      // A stale five-second timer must not fetch or mark a previous conversation.
      if(!current?._beta || String(current._chatId)!==String(chatId)) return;
      try { r={data:await deps.window._chatCanalNuevo.mensajesDe(String(chatId)),error:null}; }
      catch(e) { r={data:null,error:{message:e.message}}; }
      if(String(deps.window.__nodoChatCurrentTicket?._chatId)!==String(chatId)) return;
    }else if(!betaError) r = await deps.rpc("panel_core_get_chat_mensajes_json", {p_chat_id: String(chatId)});
    if(!betaActive && !betaError && (r?.error || !deps.normArr(r.data).length)){
      const fb = await deps.rpc("panel_v154_plus_get_chat_mensajes", {p_chat_id: String(chatId)});
      if(!fb?.error) r = fb;
    }

    if(r?.error){
      if(betaActive || betaError) return r; // Keep the last confirmed page; the beta status exposes the error.
      const msg = r.error.message || JSON.stringify(r.error);
      const b1 = deps.document.getElementById("chatBody");
      const b2 = deps.document.getElementById("v15ChatBody");
      if(b1) b1.innerHTML = `<div class="alert-box">Error mensajes: ${deps.esc(msg)}</div>`;
      if(b2) b2.innerHTML = `<div class="v154p-chat-note">Error mensajes: ${deps.esc(msg)}</div>`;
      return r;
    }

    deps.V154P.chatMensajes = deps.normArr(r.data).map(m => ({
      ...m,
      MENSAJE: m.mensaje || "",
      IMAGEN_URL: m.imagen_url || "",
      TIPO_EMISOR: m.tipo_emisor || m.emisor_tipo || "",
      EMISOR: m.emisor || "",
      FECHA: m.created_at
    }));
    deps.window.chatMensajes = deps.V154P.chatMensajes.slice();

    if(typeof deps.renderChatMensajes === "function") deps.renderChatMensajes();
    if(typeof deps.v15RenderChatMensajes === "function") deps.v15RenderChatMensajes();

    return r;
  }

  async function enviarChatPortal(){
    const chatId = deps.window.chatActualId || deps.window.v15ChatActualId || deps.V154P.chatActual;
    if(!chatId){
      deps.alert("Seleccioná un chat primero.");
      return;
    }

    let input = deps.document.getElementById("chatInput");
    let msg = input ? input.value.trim() : "";
    if(!msg){
      input = deps.document.getElementById("v15ChatInput");
      msg = input ? input.value.trim() : "";
    }
    if(!msg) return;

    let r = await deps.rpc("panel_core_enviar_chat_json", {
      p_chat_id: String(chatId),
      p_mensaje: msg,
      p_emisor: (deps.window.operador?.usuario || deps.window.operador?.nombre || "panel")
    });
    if(r?.error || r?.data?.ok === false){
      const fb = await deps.rpc("panel_v154_plus_enviar_chat", {
        p_chat_id: String(chatId),
        p_mensaje: msg,
        p_emisor: (deps.window.operador?.usuario || deps.window.operador?.nombre || "panel")
      });
      if(!fb?.error && fb?.data?.ok !== false) r = fb;
    }

    if(r?.error || r?.data?.ok === false){
      deps.alert("Error enviando chat: " + (r?.error?.message || r?.data?.error || JSON.stringify(r)));
      return r;
    }

    if(input) input.value = "";
    await cargarChatPortalActual(false);
    deps.setTimeout(()=>cargarChatPortalActual(true), 800);
    return r;
  }

    return { globals: api, mapChatSesion, cargarChatsPortal, cargarChatPortalActual, enviarChatPortal };
  }
  return Object.freeze({ create, dependencies });
});
