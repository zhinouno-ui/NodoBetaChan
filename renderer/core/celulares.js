// ── CELULARES DE LA OFICINA ────────────────────────────────────────────────────────────────
// Los teléfonos están en la PC encargada. NODO guarda y abre el enlace directo de su oficina: el de siempre (el
// "Teléfonos" de la encargada, que termina en :8000; Juan, 26/12) o el de NODO Celulares. Los dos con sus Estados.
let _celularesPc = '';

const _CELULARES_PEGAR = 'Pegá el enlace de los celulares de esta oficina. Sirve el de siempre (el que termina en :8000) y el de NODO Celulares.';
function _celularesMotivoEnlace(motivo){
  return motivo === 'enlace-invalido' ? 'Ese enlace no es válido: tiene que empezar con http:// o https://.'
    : motivo === 'asignada' ? 'La PC de celulares de esta oficina la asignó la encargada. Si hay que cambiarla, pedíselo a ella.'
    : motivo === 'enlace-otra-cosa' ? 'Ese enlace abre otra página: ahí no hay celulares. Fijate que esté bien copiado.'
    : motivo === 'enlace-general' ? 'Ese es el enlace general de NODO Celulares, con todos los celulares. Pedile al encargado el de esta oficina (Perfiles y enlaces por oficina → Copiar recomendado).'
    : motivo === 'enlace-sin-oficina' ? 'A ese enlace de NODO Celulares le falta la parte de la oficina. Pedile al encargado el de esta oficina (Perfiles y enlaces por oficina → Copiar recomendado).'
    : motivo === 'enlace-vencido' ? 'Ese enlace de NODO Celulares cambió o se borró. Pedile al encargado el de esta oficina.'
    : motivo === 'sin-respuesta' ? 'Ese enlace no contestó. Fijate que la PC de los celulares esté prendida y que el enlace esté bien copiado.'
    : 'No se pudo guardar el enlace. Probá de nuevo.';
}
let _celularesPidiendoEnlace = false;

// Las billeteras de la oficina, como están en Chunior: con sus nombres NODO reconoce cuál es la PC de sus celulares si no hay
// enlace, y la ventana de Celulares y NEXO dicen a nombre de quién está cada una y en qué celular se abre (Juan, 29/12).
function _celularesBilleteras(){
  try{
    return (typeof billeteras !== 'undefined' && Array.isArray(billeteras)) ? billeteras.map(function(b){
      b = b || {};
      return { nombre: String(b.NOMBRE_VISIBLE || b.ID_BILLETERA || ''), chunior: String(b.NOMBRE_CHUNIOR || ''), titular: String(b.TITULAR || ''), alias: String(b.CBU_ALIAS || b.ALIAS || ''), portal: String(b.SELECCIONADA_MANUAL || '').toUpperCase() === 'SI' };
    }) : [];
  }catch(_e){ return []; }
}
window.nodoBilleterasDeLaOficina = _celularesBilleteras;

function _celularesBoton(){ return document.getElementById('navCelulares'); }

async function nodoCelularesRevisar(pcCodigo){
  const btn = _celularesBoton();
  if(!btn) return;
  const pc = String(pcCodigo || '').trim();
  _celularesPc = pc;
  const disponible = !!pc && !!(window.ctrlElectron && ctrlElectron.celularesAbrir && ctrlElectron.celularesGuardarEnlace);
  btn.classList.toggle('hidden', !disponible);
  btn.title = disponible ? 'Abrir los celulares de esta oficina · clic derecho: cambiar o desconectar el enlace' : 'Los celulares estarán disponibles cuando se resuelva la oficina';
}
window.nodoCelularesRevisar = nodoCelularesRevisar;

// Clic derecho en el botón de Celulares: cambiar o desconectar el enlace de esta PC, sin reinstalar nada (Juan, 21/12).
window.nodoCambiarCelulares = async function(){
  const pc = _celularesPc || String(window.pcOperativa || '').trim();
  if(!pc || !(window.ctrlElectron && ctrlElectron.celularesOlvidar && ctrlElectron.celularesGuardarEnlace)){
    toast('Primero hay que abrir la oficina en NODO.', 'red');
    return;
  }
  let actual = '';
  let asignada = false;
  try{ const st = await ctrlElectron.celularesEstado(pc); actual = (st && st.actual) || ''; asignada = !!(st && st.asignada); }catch(_e){}
  if(asignada){
    toast('La PC de celulares de esta oficina la asignó la encargada. Si hay que cambiarla, pedíselo a ella.', 'blue');
    return;
  }
  const valor = await window.nodoPedirTexto({
    titulo: 'Enlace de celulares de ' + pc,
    texto: (actual ? 'Ahora se conecta a ' + actual + '. ' : 'Esta PC no tiene un enlace guardado. ')
      + 'Pegá el enlace nuevo para cambiarlo. Si lo dejás vacío y tocás Guardar, NODO lo desconecta y no se vuelve a conectar solo hasta que pegues otro.',
    confirmar: 'Guardar', requerido: false
  });
  if(valor === null) return;
  if(!String(valor).trim()){
    const r = await ctrlElectron.celularesOlvidar(pc);
    if(r && r.ok) toast('Listo: se desconectó el enlace de celulares de ' + pc + '.', 'blue');
    else toast('No se pudo desconectar. Probá de nuevo.', 'red');
    return;
  }
  let limpio = String(valor).trim();
  if(!/^https?:\/\//i.test(limpio)) limpio = 'http://' + limpio.replace(/^\/+/, '');
  toast('Probando el enlace…', 'blue');
  const g = await ctrlElectron.celularesGuardarEnlace(pc, limpio);
  if(!g || g.ok !== true){
    toast(_celularesMotivoEnlace(g && g.motivo), 'red');
    return;
  }
  toast('Listo: se cambió el enlace de celulares de ' + pc + '.', 'blue');
  const r = await ctrlElectron.celularesAbrir(pc, _celularesBilleteras());
  if(!(r && r.ok === true)) toast('Se guardó el enlace, pero no se pudo abrir. Probá de nuevo.', 'red');
};

async function _celularesPedirEnlace(pc, porCaida, redTailscale){
  if(_celularesPidiendoEnlace) return;
  _celularesPidiendoEnlace = true;
  try{
    // Qué vio NODO antes de pedir el enlace (Juan, 21/12): así se sabe por qué no se abrió solo.
    const ts = redTailscale || {};
    const conNodo = Number(ts.conNodo) || 0;
    const porque = porCaida ? 'Los celulares no contestan. Fijate que la PC del encargado esté prendida; si es así, el enlace cambió.'
      : Number(ts.conCelulares) > 1 ? 'En la red hay ' + Number(ts.conCelulares) + ' PCs con celulares y NODO no puede saber cuál es la de esta oficina.'
      : ts.motivo === 'enlace-vencido' ? 'El enlace guardado de NODO Celulares cambió o se borró.'
      : ts.desconectado ? 'El enlace de celulares de esta PC está desconectado.'
      : conNodo ? 'En la red hay ' + (conNodo === 1 ? 'una PC' : conNodo + ' PCs') + ' con NODO Celulares, pero esta oficina todavía no tiene su enlace.'
      : ts.instalado === false ? 'Esta oficina todavía no tiene el enlace de sus celulares.'
      : ts.disponible === false ? 'Tailscale está instalado pero no conectado' + (ts.estado ? ' (dice: ' + String(ts.estado).slice(0, 60) + ')' : '') + '.'
      : Number(ts.pcs) ? 'NODO no encontró celulares en ninguna PC de la red.'
      : 'Esta oficina todavía no tiene el enlace de sus celulares.';
    const enlace = await window.nodoPedirTexto({
      titulo: 'Celulares de ' + pc,
      texto: porque + ' ' + _CELULARES_PEGAR,
      confirmar: 'Conectar', requerido: true, faltaTexto: 'Pegá el enlace de los celulares.'
    });
    if(enlace === null) return;
    const oficinaActual = String(_celularesPc || window.pcOperativa || '').trim();
    if(oficinaActual.toUpperCase() !== pc.toUpperCase()){
      toast('Cambió la oficina. Volvé a abrir Celulares desde la oficina actual.', 'blue');
      return;
    }
    // Si pegan sólo la dirección (100.x.x.x:8000), se completa con http://.
    let limpio = String(enlace).trim();
    if(limpio && !/^https?:\/\//i.test(limpio)) limpio = 'http://' + limpio.replace(/^\/+/, '');
    toast('Probando el enlace…', 'blue');
    const guardado = await ctrlElectron.celularesGuardarEnlace(pc, limpio);
    if(!guardado || guardado.ok !== true){
      console.warn('[celulares] guardar enlace', guardado);
      toast(_celularesMotivoEnlace(guardado && guardado.motivo), 'red');
      return;
    }
    const r = await ctrlElectron.celularesAbrir(pc, _celularesBilleteras());
    if(r && r.ok === true) return;
    console.warn('[celulares] abrir tras vincular', r);
    toast('Se guardó el enlace, pero no se pudo abrir. Probá de nuevo.', 'red');
  }catch(e){
    console.warn('[celulares] vincular', (e && e.message) || e);
    toast('No se pudo conectar con los celulares. Probá de nuevo.', 'red');
  }finally{
    _celularesPidiendoEnlace = false;
  }
}

window.nodoAbrirCelulares = async function(el){
  const pc = _celularesPc || String(window.pcOperativa || '').trim();
  if(!(window.ctrlElectron && ctrlElectron.celularesAbrir) || !pc){
    toast('Primero hay que abrir la oficina en NODO.', 'red');
    return;
  }
  if(el) el.disabled = true;
  const tarda = setTimeout(function(){ toast('Buscando los celulares…', 'blue'); }, 1500);
  try{
    const r = await ctrlElectron.celularesAbrir(pc, _celularesBilleteras());
    clearTimeout(tarda);
    if(r && r.ok === true) return;
    console.warn('[celulares] abrir', r);
    if(r && r.motivo === 'confirmar'){
      await _celularesConfirmarEncontrados(pc, r.celulares || []);
    }else if(r && r.motivo === 'apagado-admin'){
      toast('Los celulares de esta oficina están apagados desde el admin.', 'blue');
    }else if(r && r.motivo === 'asignada-sin-respuesta'){
      toast('La PC de los celulares de esta oficina no contesta. Fijate que esté prendida.', 'red');
    }else if(r && r.motivo === 'asignada-no-sirve'){
      toast('El enlace de celulares que asignó la encargada para esta oficina ya no sirve. Avisale para que lo actualice.', 'red');
    }else if(r && (r.motivo === 'sin-enlace' || r.motivo === 'sin-respuesta' || r.motivo === 'enlace-vencido')){
      await _celularesPedirEnlace(pc, r.motivo === 'sin-respuesta',
        Object.assign({}, r.tailscale || {}, { motivo: r.motivo, desconectado: r.desconectado === true }));
    }else if(r && r.motivo === 'apagado'){
      toast('La PC encargada no respondió. Pedile un enlace actualizado.', 'blue');
      await _celularesPedirEnlace(pc, true);
    }else{
      toast('No se pudieron abrir los celulares. Probá de nuevo.', 'red');
    }
  }catch(e){
    console.warn('[celulares] abrir', (e && e.message) || e);
    toast('No se pudieron abrir los celulares. Probá de nuevo.', 'red');
  }finally{
    clearTimeout(tarda);
    if(el) el.disabled = false;
  }
};

// NODO encontró por Tailscale una PC con celulares pero los nombres no alcanzan para saber que son de esta
// oficina: se pregunta una vez y queda guardado (se cambia con clic derecho en el botón).
async function _celularesConfirmarEncontrados(pc, nombres){
  const muestra = nombres.slice(0, 8).join(', ') + (nombres.length > 8 ? ' y ' + (nombres.length - 8) + ' más' : '');
  const eligio = await _celularesElegirCelular('¿Estos son los celulares de ' + pc + '?',
    [{ serial: 'si', nombre: 'Sí, usar estos' }, { serial: 'no', nombre: 'No, pegar el enlace de los de ' + pc }],
    'NODO encontró una PC con estos: ' + muestra + '.');
  if(eligio === 'no'){ await _celularesPedirEnlace(pc, false); return; }
  if(eligio !== 'si') return;
  const u = await ctrlElectron.celularesUsarEncontrados(pc);
  const r = u && u.ok ? await ctrlElectron.celularesAbrir(pc, _celularesBilleteras()) : null;
  if(!(r && r.ok === true)) toast('No se pudieron abrir los celulares. Probá de nuevo.', 'red');
}

if(window.ctrlElectron && ctrlElectron.onCelularesServidorCaido){
  ctrlElectron.onCelularesServidorCaido(async datos => {
    const pc = String(datos && datos.pcCodigo || '').trim();
    const actual = _celularesPc || String(window.pcOperativa || '').trim();
    if(!pc || pc.toUpperCase() !== actual.toUpperCase()) return;
    let asignada = false;
    try{ const st = await ctrlElectron.celularesEstado(pc); asignada = !!(st && st.asignada); }catch(_e){}
    if(asignada){
      toast('Se perdió la conexión con los celulares. Fijate que la PC de los celulares esté prendida.', 'red');
      return;
    }
    toast('Se perdió la conexión con los celulares. Pegá el enlace actualizado de la encargada.', 'red');
    await _celularesPedirEnlace(pc, true);
  });
}

// ── Abrir la billetera o la línea en su celular (Juan, 21/12) ─────────────────────────────────────────
// "¿Para qué necesitamos que el celular abra MP? Si es para transferir, ponelo al lado del retiro, que copie el
// CBU y abra MP." NODO abre la pantalla del celular de esa billetera con la app ya abierta. Para pegar el
// alias en el celular: tocar el campo y Ctrl+V (la pantalla del celular pega lo copiado en la PC).

function _celularesCopiar(texto){
  const t = String(texto || '');
  if(!t) return Promise.resolve(false);
  const aMano = function(){
    try{
      const ta = document.createElement('textarea');
      ta.value = t; ta.setAttribute('readonly','');
      ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;padding:0;border:0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    }catch(_e){ return false; }
  };
  try{
    if(navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(function(){ return true; }, aMano);
  }catch(_e){}
  return Promise.resolve(aMano());
}

// Elegir el celular de una billetera o línea (una sola vez por oficina; clic derecho en el botón lo cambia).
function _celularesElegirCelular(titulo, opciones, aclaracion){
  return new Promise(function(resolve){
    const anterior = document.getElementById('nodoCelularesElegir');
    if(anterior) anterior.remove();
    const capa = document.createElement('div');
    capa.id = 'nodoCelularesElegir';
    capa.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(5,8,12,.72);display:flex;align-items:center;justify-content:center;padding:18px';
    const caja = document.createElement('div');
    caja.setAttribute('role','dialog');
    caja.setAttribute('aria-modal','true');
    caja.style.cssText = 'width:min(420px,100%);max-height:80vh;overflow:auto;box-sizing:border-box;background:#111821;border:1px solid #2b3442;border-radius:12px;padding:16px;color:#e6edf3;font:13px/1.45 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.5)';
    const t = document.createElement('div');
    t.textContent = titulo;
    t.style.cssText = 'font-weight:800;font-size:14px;margin-bottom:4px';
    const ayuda = document.createElement('div');
    ayuda.textContent = aclaracion || 'Se elige una sola vez. Para cambiarlo, clic derecho en el mismo botón.';
    ayuda.style.cssText = 'color:#8b949e;margin-bottom:10px;font-size:12px';
    caja.append(t, ayuda);
    let cerrado = false;
    const cerrar = function(v){ if(cerrado) return; cerrado = true; capa.remove(); document.removeEventListener('keydown', tecla, true); resolve(v); };
    const tecla = function(e){ if(e.key === 'Escape'){ e.preventDefault(); cerrar(null); } };
    (opciones || []).forEach(function(op){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = (op.nombre || 'Celular') + (op.conectado === false ? ' · desconectado' : '');
      b.style.cssText = 'display:block;width:100%;margin:0 0 8px;padding:10px 12px;border-radius:8px;border:1px solid #2f6f4f;background:#13251c;color:#d1e7dd;font-weight:700;font-size:14px;text-align:left;cursor:pointer' + (op.conectado === false ? ';opacity:.6' : '');
      b.addEventListener('click', function(){ cerrar(op.serial); });
      caja.appendChild(b);
    });
    const cancelar = document.createElement('button');
    cancelar.type = 'button';
    cancelar.textContent = 'Cancelar';
    cancelar.style.cssText = 'margin-top:4px;border-radius:8px;padding:8px 14px;font-weight:800;font-size:13px;cursor:pointer;border:1px solid #3b4654;background:transparent;color:#e6edf3';
    cancelar.addEventListener('click', function(){ cerrar(null); });
    caja.appendChild(cancelar);
    capa.addEventListener('click', function(e){ if(e.target === capa) cerrar(null); });
    document.addEventListener('keydown', tecla, true);
    capa.appendChild(caja);
    document.body.appendChild(capa);
  });
}

const _CELULARES_PROBLEMA_ENLACE = ['sin-enlace','sin-respuesta','confirmar','enlace-vencido','apagado-admin','asignada-sin-respuesta','asignada-no-sirve','apagado'];

// objetivo = { tipo:'billetera'|'linea', nombre }. opciones = { copiar, para:'retiro'|'carga'|'linea', elegir }.
window.nodoCelularAbrirEn = async function(objetivo, opciones){
  const op = opciones || {};
  const pc = _celularesPc || String(window.pcOperativa || '').trim();
  if(!(window.ctrlElectron && ctrlElectron.celularesAbrirEn) || !pc){
    toast('Abrir el celular funciona en NODO de escritorio, con la oficina abierta.', 'red');
    return;
  }
  const nombre = String(objetivo && objetivo.nombre || '').trim();
  if(!nombre){ toast(objetivo && objetivo.tipo === 'linea' ? 'Falta el nombre de la línea.' : 'Elegí la billetera primero.', 'red'); return; }
  let copiado = false;
  if(op.copiar) copiado = await _celularesCopiar(op.copiar);
  let r = await ctrlElectron.celularesAbrirEn(pc, objetivo, { elegir: op.elegir === true, billeteras: _celularesBilleteras() });
  if(r && r.motivo === 'elegir'){
    if(!Array.isArray(r.opciones) || !r.opciones.length){ toast('No hay ningún celular de esta oficina conectado.', 'red'); return; }
    const titulo = objetivo.tipo === 'linea' ? '¿Cuál es el celular de la línea ' + nombre + '?' : '¿En qué celular está ' + nombre + '?';
    const serial = await _celularesElegirCelular(titulo, r.opciones);
    if(!serial) return;
    r = await ctrlElectron.celularesAbrirEn(pc, objetivo, { serial: serial });
  }
  const copia = op.copiar ? (copiado ? 'Alias/CBU copiado. ' : 'No se pudo copiar el alias/CBU: ' + op.copiar + '. ') : '';
  if(r && r.ok){
    if(r.sinApp){ toast(copia + 'Se abrió la pantalla de ' + r.celular + '. Abrí la app a mano: NODO Celulares de la PC del encargado está desactualizado.', 'blue'); return; }
    const app = r.app || (objetivo.tipo === 'linea' ? 'WhatsApp' : 'la billetera');
    // Con el enlace de siempre (:8000) NODO llega hasta la pantalla del celular; la app la abre el operador.
    if(r.aMano){
      toast(copia + 'Se abrió la pantalla de ' + r.celular + '. Abrí ' + app + ' ahí'
        + (op.para === 'retiro' ? ', tocá donde va el alias o CBU y apretá Ctrl+V.' : op.para === 'carga' ? ' y fijate si entró la plata.' : '.'), 'green');
      return;
    }
    if(op.para === 'retiro') toast(copia + 'Se abrió ' + app + ' en ' + r.celular + '. Tocá donde va el alias o CBU y apretá Ctrl+V.', 'green');
    else if(op.para === 'carga') toast('Se abrió ' + app + ' en ' + r.celular + '. Fijate en la actividad si entró la plata.', 'green');
    else toast(copia + 'Se abrió ' + app + ' en ' + r.celular + '.', 'green');
    return;
  }
  const m = r && r.motivo;
  if(m === 'celular-desconectado') toast(copia + 'El celular ' + r.celular + ' no está conectado a la PC del encargado.', 'red');
  else if(m === 'app') toast(copia + r.celular + ': ' + (r.error || 'no se pudo abrir la aplicación') + '.', 'red');
  else if(m === 'sin-celulares') toast('No hay ningún celular de esta oficina conectado.', 'red');
  else if(m === 'sin-pagina') toast('No se pudo llegar a los celulares. Probá de nuevo.', 'red');
  else if(_CELULARES_PROBLEMA_ENLACE.indexOf(m) >= 0){ await window.nodoAbrirCelulares(null); }
  else toast('No se pudo abrir el celular. Probá de nuevo.', 'red');
};

// Botón de la ventana Aprobar: la billetera elegida en "Billetera destino" (en un retiro, desde la que se paga).
window.nodoAbrirBilleteraDeModal = function(btn, elegir){
  const sel = document.getElementById('portalJobBilletera');
  const opcion = sel && sel.selectedOptions && sel.selectedOptions[0];
  let nombre = '';
  try{
    const lista = (typeof billeteras !== 'undefined' && Array.isArray(billeteras)) ? billeteras : [];
    const b = sel && sel.value ? lista.find(function(x){ return String(x.ID_BILLETERA) === String(sel.value); }) : null;
    nombre = b ? String(b.NOMBRE_VISIBLE || b.ID_BILLETERA || '') : '';
  }catch(_e){}
  if(!nombre && opcion) nombre = String(opcion.textContent || '').replace(/\s+—\s+.*$/, '').trim();
  const para = (btn && btn.dataset && btn.dataset.para) === 'carga' ? 'carga' : 'retiro';
  return window.nodoCelularAbrirEn({ tipo: 'billetera', nombre: nombre }, { copiar: para === 'retiro' ? ((btn && btn.dataset && btn.dataset.valor) || '') : '', para: para, elegir: elegir === true });
};

// Botón del aviso de líneas de WhatsApp caídas.
window.nodoAbrirLineaEnCelular = function(btn, elegir){
  return window.nodoCelularAbrirEn({ tipo: 'linea', nombre: (btn && btn.dataset && btn.dataset.linea) || '' }, { para: 'linea', elegir: elegir === true });
};
