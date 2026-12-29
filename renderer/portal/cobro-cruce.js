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
