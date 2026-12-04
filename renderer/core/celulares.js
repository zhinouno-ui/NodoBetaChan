// ── CELULARES DE LA OFICINA ────────────────────────────────────────────────────────────────
// "📱 Celulares" en el menú abre, en una ventana aparte, los celulares conectados a la PC del encargado
// (NODO Celulares). Aparece sólo si la oficina está prendida en Supabase (celulares_oficinas); si no, o si
// la consulta falla, el botón queda oculto y NODO sigue como siempre. El enlace con su clave lo maneja
// main (main/celulares.js): acá sólo se sabe si mostrar el botón. Ver docs/CELULARES.md.

let _celularesPc = '';

function _celularesBoton(){ return document.getElementById('navCelulares'); }

// Se llama cuando queda resuelta la oficina (chunior-sesion-y-billeteras.js). Nunca frena nada.
async function nodoCelularesRevisar(pcCodigo){
  const btn = _celularesBoton();
  if(!btn) return;
  const pc = String(pcCodigo || '').trim();
  if(!pc || !(window.ctrlElectron && ctrlElectron.celularesEstado)){ btn.classList.add('hidden'); return; }
  try{
    const r = await ctrlElectron.celularesEstado(pc);
    _celularesPc = pc;
    btn.classList.toggle('hidden', !(r && r.ok && r.habilitado));
  }catch(e){
    console.warn('[celulares] estado', (e && e.message) || e);
    btn.classList.add('hidden');
  }
}
window.nodoCelularesRevisar = nodoCelularesRevisar;

window.nodoAbrirCelulares = async function(el){
  const pc = _celularesPc || String(window.pcOperativa || '').trim();
  if(!(window.ctrlElectron && ctrlElectron.celularesAbrir) || !pc){
    toast('Los celulares no están disponibles en esta PC.', 'red');
    return;
  }
  if(el) el.disabled = true;
  try{
    const r = await ctrlElectron.celularesAbrir(pc);
    if(r && r.ok === true) return;
    console.warn('[celulares] abrir', r);
    if(r && r.motivo === 'apagado'){
      toast('Los celulares no están activos en esta oficina.', 'blue');
      const btn = _celularesBoton(); if(btn) btn.classList.add('hidden');
    }else{
      toast('No se pudieron abrir los celulares. Probá de nuevo.', 'red');
    }
  }catch(e){
    console.warn('[celulares] abrir', (e && e.message) || e);
    toast('No se pudieron abrir los celulares. Probá de nuevo.', 'red');
  }finally{
    if(el) el.disabled = false;
  }
};
