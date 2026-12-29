// ── NEXO · EL APARTADO DE REVISIÓN ─────────────────────────────────────────────────────────
// La ventana vive en main/nexo-ventana.js. Acá sólo está el botón del menú, que aparece si la oficina lo tiene
// prendido (nexo_oficinas en el servidor), y lo que NODO le cuenta: oficina, operador y pedidos esperando.
const _nexoV = { pc: '', nexo: false, espera: false, avisos: false, minRetiro: 0, dicho: '' };
function _nexoOperador(){
  const o = (typeof operador !== 'undefined' && operador) || window.operador || {};
  return String(o.usuario || o.nombre || '').trim();
}
// Lo usan los carteles: null = esta oficina no lo tiene, y todo sigue como siempre.
window.nodoNexo = function(){ return _nexoV.nexo ? { pc: _nexoV.pc, espera: _nexoV.espera, avisos: _nexoV.avisos, operador: _nexoOperador() } : null; };
// El mínimo de retiro de esta oficina, para decírselo al jugador. 0 = no se sabe: ahí no se nombra ninguno.
window.nodoMinimoRetiro = function(){ return _nexoV.minRetiro; };
// Una consulta de NEXO desde el panel. Si falla o tarda, devuelve null y el cartel sigue como si no estuviera.
window.nodoNexoPedir = async function(funcion, datos){
  if(!_nexoV.nexo) return null;
  try{
    const consulta = supabaseClient.rpc(funcion, Object.assign({ p_secret: window.PANEL_DATA_SECRET, p_pc_codigo: _nexoV.pc }, datos || {}));
    const r = await Promise.race([consulta, new Promise(function(listo){ setTimeout(function(){ listo(null); }, 6000); })]);
    return r && !r.error && r.data ? r.data : null;
  }catch(_e){ return null; }
};
window.nodoNexoHacer = function(accion, usuario, dato){
  return window.nodoNexoPedir('nexo_hacer_v1', { p_operador: _nexoOperador(), p_accion: accion, p_usuario: usuario || null, p_dato: dato || {} });
};
async function nodoNexoRevisar(pcCodigo){
  const btn = document.getElementById('navNexo');
  const pc = String(pcCodigo || '').trim().toUpperCase();
  _nexoV.pc = pc; _nexoV.nexo = false; _nexoV.espera = false; _nexoV.avisos = false; _nexoV.minRetiro = 0; _nexoV.dicho = '';
  document.body.classList.remove('con-avisos');
  if(btn) btn.classList.add('hidden');
  if(!pc || !(window.ctrlElectron && ctrlElectron.nexoEstado)) return;
  let st = null;
  try{ st = await ctrlElectron.nexoEstado({ pc: pc, clave: window.PANEL_DATA_SECRET }); }catch(_e){}
  if(_nexoV.pc !== pc) return;   // cambió la oficina mientras contestaba
  _nexoV.minRetiro = Number(st && st.ok && st.minRetiro) || 0;
  _nexoV.nexo = !!(st && st.ok && st.nexo); _nexoV.espera = _nexoV.nexo && !!st.espera; _nexoV.avisos = _nexoV.nexo && !!st.avisos;
  document.body.classList.toggle('con-avisos', _nexoV.avisos);
  if(btn) btn.classList.toggle('hidden', !_nexoV.nexo);
  try{ ctrlElectron.nexoActualizar({ pc: _nexoV.nexo ? pc : '', operador: _nexoOperador(), clave: window.PANEL_DATA_SECRET }); }catch(_e){}
}
window.nodoNexoRevisar = nodoNexoRevisar;
// Lo llama la lista de Inicio cada vez que se dibuja: a NEXO se le avisa sólo si cambió algo.
window.nodoNexoPedidos = function(cuantos){
  if(!_nexoV.nexo) return;
  const op = _nexoOperador(), clave = cuantos + '|' + op;
  if(clave === _nexoV.dicho) return;
  _nexoV.dicho = clave;
  try{ ctrlElectron.nexoActualizar({ pedidos: cuantos, operador: op }); }catch(_e){}
};
window.nodoAbrirNexo = async function(){
  if(!_nexoV.nexo) return;
  if(!_nexoOperador()){ toast('Primero entrá a Chunior, así queda anotado quién trabaja.', 'orange'); return; }
  let r = null;
  try{ r = await ctrlElectron.nexoAbrir({ pc: _nexoV.pc, operador: _nexoOperador(), clave: window.PANEL_DATA_SECRET }); }catch(_e){}
  if(!r || !r.ok) toast('No se pudo abrir NEXO. Probá de nuevo.', 'red');
};
try{
  if(window.ctrlElectron && ctrlElectron.onNexoIr) ctrlElectron.onNexoIr(function(d){
    const u = String((d && d.usuario) || '').trim();
    if(u && typeof window.abrirPerfilJugador === 'function') window.abrirPerfilJugador(u);
  });
}catch(_e){}

// ── "NO LA VEO": EL PEDIDO ESPERA AL JUGADOR EN VEZ DE RECHAZARSE (Juan, 24/12) ───────────────
// El servidor anota la espera adentro del pedido (metadata.espera) y no le cambia el estado: una PC con un NODO
// viejo lo sigue viendo abierto. null = nunca se le preguntó.
window.nodoEsperaDe = function(s){
  let m = s && (s.METADATA !== undefined ? s.METADATA : s.metadata);
  if(typeof m === 'string'){ try{ m = JSON.parse(m); }catch(_e){ m = null; } }
  const e = m && m.espera;
  if(!e || !e.vence) return null;
  const vence = Date.parse(e.vence) || 0;
  const respuesta = String(e.respuesta || '').toUpperCase();
  const esperando = vence > Date.now() && respuesta !== 'YA';
  return { esperando: esperando, vence: vence, respuesta: respuesta, respondio: e.respondio || null, veces: Number(e.n) || 1, nombre: String(e.nombre || '') };
};
// → { ok } si quedó esperando; { ok:false } si hay que decidir ahora (apagado, ya se le preguntó dos veces, sin conexión).
window.nodoEsperaAbrir = async function(id, usuario){
  const n = window.nodoNexo();
  if(!n || !n.espera) return { ok: false, motivo: 'APAGADO' };
  const r = await window.nodoNexoPedir('nexo_espera_abrir_v1', { p_solicitud_id: Number(id), p_operador: n.operador });
  // Puede tener el Portal cerrado: si tiene las notificaciones prendidas, le llega. No se espera.
  if(r && r.ok && usuario && typeof window.nodoNexoNotificar === 'function'){
    try{ Promise.resolve(window.nodoNexoNotificar(usuario, 'Tu cajero todavía no ve tu transferencia. Entrá y decinos si ya la hiciste.')).catch(function(){}); }catch(_e){}
  }
  return r || { ok: false, motivo: 'SIN_CONEXION' };
};
