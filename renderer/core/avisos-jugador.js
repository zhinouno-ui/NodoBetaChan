// ── QUÉ VE EL JUGADOR, Y AVISOS QUE LE QUEDAN FIJOS (Juan, 26/12) ─────────────────────────────
// Reemplaza a "mandame una captura": el Portal del jugador cuenta qué pantalla está mostrando, y lo que se le
// avisa acá le queda arriba de todo hasta que lo resuelve. Servidor: servidor/nexo-avisos.sql, por oficina.
// Va ADENTRO del chat, de Ver y de la ficha: un renglón siempre a la vista y, si lo tocan, los avisos. La primera
// versión flotaba y tapaba el chat (Juan, 26/12: "no entiendo por qué eso aparece ahí").
// {de} es el monto de lo que tiene sin resolver.
const AVISOS_JUGADOR = [
  ['COMPROBANTE', 'Pedirle el comprobante', 'Mandanos el comprobante de tu transferencia{de}. Que se vean el monto, la fecha y el nombre de quien la hizo.'],
  ['TITULAR', 'Preguntarle quién transfirió', 'Decinos el nombre y apellido de quien hizo la transferencia{de}, así la encontramos.'],
  ['NO_LLEGO', 'Decirle que no llegó la plata', 'Todavía no encontramos tu transferencia{de}. Decinos a qué cuenta la mandaste y a qué hora, o subí el comprobante.'],
  ['RETIRO', 'Decirle que su retiro está en marcha', 'Tu retiro{de} ya está en marcha. No hace falta que mandes otro pedido.'],
  ['TEXTO', 'Escribirle otra cosa', '']
];
const VJ_HIZO = { CARGA: 'pidió una carga', RETIRO: 'pidió un retiro', CAMBIO_CLAVE: 'pidió cambiar la clave', SOPORTE: 'escribió en el chat', MENSAJE: 'escribió en el chat', ENLACE: 'entró con un enlace' };
const VJ_QUEDO = { CARGA: { ACREDITADA: 'acreditada', RECHAZADA: 'rechazada', CANCELADA: 'cancelada' }, RETIRO: { PAGADA: 'pagado', ACREDITADA: 'pagado', RECHAZADA: 'rechazado', CANCELADA: 'cancelado' },
  CAMBIO_CLAVE: { APROBADA: 'hecho', ACREDITADA: 'hecho', RECHAZADA: 'rechazado' } };
// Por jugador, para que un repintado de la ficha no pierda lo abierto ni lo escrito.
const _vj = {};
function _vjDe(u){ const k = String(u || '').trim().toLowerCase(); return _vj[k] || (_vj[k] = { r: null, at: 0, abierto: false, tipo: '', texto: '' }); }
function _vjHace(seg){
  if(seg < 60) return 'recién';
  if(seg < 3600) return 'hace ' + Math.round(seg / 60) + ' min';
  if(seg < 86400) return 'hace ' + Math.round(seg / 3600) + ' h';
  const d = Math.round(seg / 86400); return 'hace ' + d + (d === 1 ? ' día' : ' días');
}
function _vjHora(iso){
  const d = new Date(iso); if(isNaN(d)) return '';
  const hoy = d.toDateString() === new Date().toDateString();
  return (hoy ? '' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ') + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
}
function _vjPlata(m){ return Number(m) > 0 ? ' de $' + Number(m).toLocaleString('es-AR') : ''; }
function _vjCuando(iso){
  const seg = (Date.now() - Date.parse(iso)) / 1000;
  if(isNaN(seg)) return '';
  if(seg < 86400) return _vjHace(seg);
  return 'el ' + (seg < 180 * 86400 ? _vjHora(iso) : new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }));
}
// Lo que se sabe por sus pedidos, sus mensajes y los enlaces con los que entró. No depende de que su Portal lo cuente
// (Juan, 29/12: "este aviso de todavía no entró no está enganchado a nada"). Mismo criterio que Intercom: se separa lo
// último que hizo él de lo que le mandamos nosotros.
function _vjHechos(h){
  const abiertos = (h.abiertos || []).slice(0, 2), u = h.ultima, f = abiertos.map(function(a){
    const ret = a.tipo === 'RETIRO';
    return '<b>Tiene ' + (ret ? 'un retiro' : 'una carga') + _vjPlata(a.monto) + ' sin resolver</b>, ' + (ret ? 'pedido ' : 'pedida ') + _vjCuando(a.cuando);
  });
  if(u && !abiertos.some(function(a){ return a.tipo === u.que && a.cuando === u.cuando; })){
    const quedo = VJ_QUEDO[u.que] && VJ_QUEDO[u.que][u.estado];
    f.push('Lo último que hizo: <b>' + (VJ_HIZO[u.que] || 'usó el portal') + _vjPlata(u.monto) + '</b>, ' + _vjCuando(u.cuando) + (quedo ? ' (' + quedo + ')' : ''));
  }
  return f.length ? f.map(function(x){ return '<span>' + x + '</span>'; }).join(' · ') : '<span>Está validado, pero nunca pidió nada ni escribió</span>';
}
// De qué se le puede avisar: sale de lo que tiene sin resolver, no de una lista fija. Sin ese dato se ofrecen todos.
function _vjTemas(e){
  const h = e.r && e.r.hechos; if(!h) return null;
  const abierto = function(t){ return (h.abiertos || []).find(function(a){ return a.tipo === t; }); };
  const reciente = function(iso, horas){ const t = Date.parse(iso || ''); return t > 0 && Date.now() - t < horas * 3600000; };
  const carga = abierto('CARGA') || h.caida, retiro = abierto('RETIRO'), temas = { TEXTO: {} };
  // Con una carga abierta o caída en el día; o si escribió hoy, que es cuando reclama una que no pidió.
  if(carga || (h.ultima && /^(MENSAJE|SOPORTE)$/.test(h.ultima.que) && reciente(h.ultima.cuando, 24))) temas.COMPROBANTE = temas.TITULAR = temas.NO_LLEGO = carga || {};
  if(retiro) temas.RETIRO = retiro;
  return temas;
}
function _vjPantalla(r){
  if(!r) return '<span>Leyendo…</span>';
  if(r.fallo) return '<span>No se pudo leer. Se vuelve a intentar solo.</span>';
  const p = r.pantalla, h = r.hechos;
  // Lo que contó su pantalla vale mientras no haya hecho algo después por otro lado.
  const despues = h && h.ultima && r.hace != null && (Date.now() - Date.parse(h.ultima.cuando)) / 1000 < r.hace - 90;
  if(h && (!p || r.hace == null || despues)) return _vjHechos(h);
  if(!p || r.hace == null) return '<span>No hay datos de qué ve</span>';
  const enVivo = r.hace <= 90;
  const donde = { home: 'el inicio', carga: 'Cargar', retiro: 'Retirar', estado: 'Estado', chat: 'el chat', clave: 'cambio de clave', casino: 'el casino' }[p.pantalla] || 'el portal';
  const f = ['<b class="' + (enVivo ? 'vivo' : '') + '">' + (enVivo ? 'Está en ' + donde : 'Estuvo en ' + donde + ' ' + _vjHace(r.hace)) + '</b>'];
  if(p.pedido){
    const seg = p.desde ? Math.max(0, Math.round((Date.now() - Date.parse(p.desde)) / 1000)) : NaN;
    f.push('<span>ve su ' + (p.tipo === 'RETIRO' ? 'retiro' : 'carga') + (p.monto ? ' de $' + Number(p.monto).toLocaleString('es-AR') : '') + ' en revisión' + (isNaN(seg) ? '' : ', pedida ' + _vjHace(seg)) + '</span>');
  } else f.push('<span>no ve ningún pedido abierto</span>');
  if(p.cartel === 'ESPERA') f.push('<span>tiene la pregunta "¿Ya la hiciste?"</span>');
  if(p.cuenta) f.push('<span>le figura la cuenta <b>' + escapeHtml(p.cuenta) + '</b></span>');
  return f.join(' · ');
}
function _vjAvisos(lista){
  const abiertos = lista.filter(function(a){ return a.abierto; }), viejos = lista.filter(function(a){ return !a.abierto && a.cerrado_por !== 'REEMPLAZADO'; }).slice(0, abiertos.length ? 0 : 1);
  const uno = function(a){
    const estado = a.abierto ? (a.visto ? '<i class="si">Lo vio ' + _vjHora(a.visto) + '</i>' : '<i class="no">Todavía no lo vio</i>')
      : '<i>' + (a.cerrado_por === 'JUGADOR' ? 'Lo resolvió ' + _vjHora(a.cerrado) : a.cerrado_por === 'RESUELTO' ? 'Se resolvió ' + _vjHora(a.cerrado) : a.cerrado ? 'Lo quitó ' + escapeHtml(a.cerrado_por || '') : 'Venció') + '</i>';
    return '<li><div>' + escapeHtml(a.texto) + '<small>' + escapeHtml(a.operador || '') + ' · ' + _vjHora(a.creado) + ' · ' + estado + '</small></div>'
      + (a.abierto ? '<button type="button" class="mini-btn gray" data-id="' + Number(a.id) + '" onclick="nodoAvisoQuitar(this)">Quitar</button>' : '') + '</li>';
  };
  return (abiertos.length ? '<h5>Tiene fijo arriba</h5><ul>' + abiertos.map(uno).join('') + '</ul>' : '')
    + (viejos.length ? '<h5>El último</h5><ul class="viejos">' + viejos.map(uno).join('') + '</ul>' : '');
}
function _vjTipos(e){
  const temas = _vjTemas(e), van = AVISOS_JUGADOR.filter(function(a){ return !temas || temas[a[0]]; });
  // Con una sola opción no hay nada que elegir: queda el cuadro para escribirle. La clave no es un mensaje: el botón
  // la cambia y se la manda (Juan, 29/12: "le enviamos la clave y no hay algo para cambiarla").
  return (van.length < 2 ? '' : van.map(function(a){ return '<button type="button" class="' + (e.tipo === a[0] ? 'on' : '') + '" data-t="' + a[0] + '" onclick="nodoAvisoElegir(this)">' + a[1] + '</button>'; }).join(''))
    + '<button type="button" class="mini-btn yellow vj-clave" onclick="nodoAvisoClave(this)">🔑 Cambiarle la clave</button>';
}
// Los textos que la oficina escribió en NEXO, en Notificar: con un toque quedan escritos acá, con su usuario puesto (Juan, 29/12).
const _vjDicho = { at: 0, lista: [] };
async function _vjTextosLeer(u){
  if(Date.now() - _vjDicho.at < 300000) return;
  _vjDicho.at = Date.now();
  const r = await window.nodoNexoPedir('nexo_textos_v1');
  if(r && r.ok && Array.isArray(r.textos)){ _vjDicho.lista = r.textos; _vjPintarDe(u); }
}
function _vjTextos(e){
  if(e.tipo !== 'TEXTO') return '';
  return _vjDicho.lista.map(function(t, i){ return '<button type="button" title="' + escapeHtml(t.texto) + '" data-i="' + i + '" onclick="nodoAvisoGuardado(this)">' + escapeHtml(t.titulo || String(t.texto).slice(0, 30)) + '</button>'; }).join('');
}
function _vjUna(e){ const t = _vjTemas(e); return !!t && Object.keys(t).length < 2; }
function _vjCuerpo(e, u){
  if(!e.tipo && _vjUna(e)) e.tipo = 'TEXTO';
  return '<p class="vj-para">Esto le aparece a <b>' + escapeHtml(u) + '</b>, arriba de todo en su portal, hasta que lo resuelva.</p><div class="vj-tipos">' + _vjTipos(e) + '</div><div class="vj-tipos vj-textos"></div>'
    + '<div class="vj-escribir' + (e.tipo ? '' : ' hidden') + '"><textarea rows="2" maxlength="280" placeholder="Qué le querés decir" oninput="nodoAvisoTexto(this)">' + escapeHtml(e.texto) + '</textarea><button type="button" class="mini-btn blue" onclick="nodoAvisoMandar(this)">Mandárselo</button></div><div class="vj-lista"></div>';
}
function _vjPintar(el){
  const u = el.getAttribute('data-usuario') || '', e = _vjDe(u);
  if(el._de !== u || !el.firstChild){
    el._de = u; el._linea = el._lista = null;
    el.innerHTML = '<div class="vj-fila"><div class="vj-linea"></div><button type="button" class="mini-btn blue" onclick="nodoAvisosAbrir(this)"></button></div><div class="vj-cuerpo' + (e.abierto ? '' : ' hidden') + '">' + (e.abierto ? _vjCuerpo(e, u) : '') + '</div>';
  }
  const avisos = (e.r && Array.isArray(e.r.avisos)) ? e.r.avisos : [], fijos = avisos.filter(function(a){ return a.abierto; });
  const sinVer = fijos.filter(function(a){ return !a.visto; }).length;
  const linea = _vjPantalla(e.r) + (fijos.length ? ' · <i class="' + (sinVer ? 'no' : 'si') + '">' + (sinVer ? sinVer + (sinVer === 1 ? ' aviso sin ver' : ' avisos sin ver') : (fijos.length === 1 ? 'vio el aviso' : 'vio los avisos')) + '</i>' : '');
  if(el._linea !== linea){ el._linea = linea; el.querySelector('.vj-linea').innerHTML = linea; }
  el.querySelector('.vj-fila button').textContent = e.abierto ? 'Cerrar' : 'Avisarle';
  const caja = el.querySelector('.vj-lista'); if(!caja) return;
  const tipos = _vjTipos(e);
  if(el._tipos !== tipos){ el._tipos = tipos; el.querySelector('.vj-tipos').innerHTML = tipos; }
  const textos = _vjTextos(e), donde = el.querySelector('.vj-textos'); if(donde && donde._van !== textos){ donde._van = textos; donde.innerHTML = textos; }
  if(e.tipo === 'TEXTO') _vjTextosLeer(u);
  const lista = _vjAvisos(avisos);
  if(el._lista !== lista){ el._lista = lista; caja.innerHTML = lista; }
}
function _vjPintarDe(u){
  const k = String(u || '').trim().toLowerCase();
  document.querySelectorAll('.ver-jugador').forEach(function(el){ if(String(el.getAttribute('data-usuario') || '').trim().toLowerCase() === k) _vjPintar(el); });
}
async function _vjLeer(u){
  const e = _vjDe(u); e.at = Date.now();
  const r = await window.nodoNexoPedir('nexo_jugador_ve_v1', { p_usuario: u });
  if(r && r.ok) e.r = r; else if(!e.r) e.r = { fallo: true };
  _vjPintarDe(u);
}
// Pone cada renglón con el jugador que corresponde. Sólo lee del que está a la vista, cada 10 segundos.
function _vjVuelta(){
  const n = window.nodoNexo && window.nodoNexo();
  if(document.hidden || !n || !n.avisos) return;
  const chat = String(window.__nodoChatCurrentUser || '').trim();
  document.querySelectorAll('.ver-jugador').forEach(function(el){
    if(el.hasAttribute('data-chat') && el.getAttribute('data-usuario') !== chat) el.setAttribute('data-usuario', chat);
    const u = String(el.getAttribute('data-usuario') || '').trim(), e = _vjDe(u);
    // Sin validar en el portal no hay a quién avisarle: no va nada. Se sigue mirando por si lo validan con la ficha abierta.
    const sinPortal = !!(e.r && e.r.hechos && !e.r.hechos.validado);
    el.classList.toggle('hidden', !u || sinPortal);
    if(!u || (sinPortal ? el.parentElement : el).offsetParent === null) return;
    if(!sinPortal) _vjPintar(el);
    if(Date.now() - e.at >= 10000) _vjLeer(u);
  });
}
window.nodoVerJugadorVuelta = _vjVuelta;
try{ setInterval(_vjVuelta, 1000); }catch(_e){}
function _vjCaja(btn){ return btn.closest('.ver-jugador'); }
window.nodoAvisosAbrir = function(btn){
  const el = _vjCaja(btn), e = _vjDe(el.getAttribute('data-usuario')), c = el.querySelector('.vj-cuerpo');
  e.abierto = !e.abierto; el._lista = null;
  c.classList.toggle('hidden', !e.abierto); c.innerHTML = e.abierto ? _vjCuerpo(e, el.getAttribute('data-usuario') || '') : '';
  _vjPintar(el);
};
window.nodoAvisoClave = function(btn){ window.cambiarClaveJugador(_vjCaja(btn).getAttribute('data-usuario')); };
window.nodoAvisoElegir = function(btn){
  const a = AVISOS_JUGADOR.find(function(x){ return x[0] === btn.getAttribute('data-t'); }); if(!a) return;
  const el = _vjCaja(btn), e = _vjDe(el.getAttribute('data-usuario')), temas = _vjTemas(e);
  e.tipo = a[0]; e.texto = a[2].replace('{de}', _vjPlata(temas && temas[a[0]] && temas[a[0]].monto));
  _vjPintar(el);
  el.querySelector('.vj-escribir').classList.remove('hidden');
  const t = el.querySelector('textarea'); t.value = e.texto; t.focus();
};
window.nodoAvisoGuardado = function(btn){
  const x = _vjDicho.lista[Number(btn.getAttribute('data-i'))]; if(!x) return;
  const el = _vjCaja(btn), u = String(el.getAttribute('data-usuario') || '').trim(), t = el.querySelector('textarea');
  t.value = _vjDe(u).texto = String(x.texto || '').replace(/\{usuario\}/gi, u).slice(0, 280); t.focus();
};
window.nodoAvisoTexto = function(t){ _vjDe(_vjCaja(t).getAttribute('data-usuario')).texto = t.value; };
window.nodoAvisoMandar = async function(btn){
  const el = _vjCaja(btn), u = String(el.getAttribute('data-usuario') || '').trim(), e = _vjDe(u);
  const texto = String(e.texto || '').trim(), n = window.nodoNexo();
  if(texto.length < 3){ toast('Escribí qué le querés decir.', 'orange'); return; }
  if(!n || !n.operador){ toast('Primero entrá a Chunior, así queda anotado quién lo avisó.', 'orange'); return; }
  btn.disabled = true;
  try{
    const r = await window.nodoNexoPedir('nexo_aviso_mandar_v1', { p_operador: n.operador, p_usuario: u, p_tipo: e.tipo, p_texto: texto });
    if(!r || !r.ok){
      toast({ YA_TRES: 'Ya tiene tres avisos. Quitá uno antes.', NO_ESTA: 'Ese usuario no está validado en esta oficina.' }[r && r.motivo] || 'No se pudo dejar el aviso. Probá de nuevo.', 'red');
      return;
    }
    toast('Listo. A ' + u + ' le queda fijo hasta que lo resuelva.', 'green');
    try{ if(typeof window.nodoNexoNotificar === 'function') Promise.resolve(window.nodoNexoNotificar(u, texto)).catch(function(){}); }catch(_e){}
    e.tipo = ''; e.texto = '';
    if(e.r && Array.isArray(r.avisos)) e.r.avisos = r.avisos;
    if(el.getAttribute('data-usuario') === u && e.abierto){ el._lista = null; el.querySelector('.vj-cuerpo').innerHTML = _vjCuerpo(e, u); }
    _vjPintarDe(u);
  } finally { btn.disabled = false; }
};
window.nodoAvisoQuitar = async function(btn){
  const u = _vjCaja(btn).getAttribute('data-usuario'), e = _vjDe(u), n = window.nodoNexo();
  btn.disabled = true;
  const r = await window.nodoNexoPedir('nexo_aviso_quitar_v1', { p_operador: (n && n.operador) || '', p_id: Number(btn.getAttribute('data-id')) });
  if(!r || !r.ok){ btn.disabled = false; toast('No se pudo quitar. Probá de nuevo.', 'red'); return; }
  if(e.r) e.r.avisos = r.avisos;
  _vjPintarDe(u);
};
