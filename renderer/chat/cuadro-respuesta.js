/* El cuadro donde se contesta: uno por conversación.

   Juan, 26/12: "acabo de mandar un comprobante que se quedó pegado de otro chat". La foto vivía en variables sueltas
   de la página, sin decir de quién era. Cada Ctrl+V la subía dos veces; la segunda subida terminaba después de mandar,
   quedaba guardada sin verse y salía con el próximo mensaje, a quien fuera. Desde el 3/12 pasó ocho veces.

   El modelo es el de Chatwoot (ReplyBox.vue): al pasar a otra conversación el texto a medio escribir se guarda con la
   suya (switchDraftContext) y la foto sin mandar se suelta (resetRecorderAndClearAttachments). Acá, además, la foto es
   un objeto con dueño: su subida se guarda en ella, así que lo que termina tarde no puede salir en otro mensaje. */
(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory();
  else root.NodoCuadroRespuesta = factory();
})(globalThis, function(){
  'use strict';
  const TOPE_BORRADORES = 60, CAJAS = ['chatInput', 'v15ChatInput'];   // el chat y su versión compacta
  const conTope = (promesa, ms) => new Promise((bien, mal) => {
    const t = setTimeout(() => mal(new Error('TARDA_DEMASIADO')), ms);
    Promise.resolve(promesa).then(v => { clearTimeout(t); bien(v); }, e => { clearTimeout(t); mal(e); });
  });

  // conversación: { clave, ids, quien }. `clave` es la oficina y el jugador; `ids`, sus chats. Un jugador que cambia
  // de nombre al vincularlo sigue siendo la misma conversación si comparte un chat.
  function misma(a, b){
    if(!a || !b) return false;
    return a.clave === b.clave || (a.ids || []).some(id => (b.ids || []).includes(id));
  }

  function crear({ doc, achicar, subir, avisar = () => {}, ajustar = () => {}, topeAchicar = 15000, topeSubida = 20000 }){
    let actual = null, foto = null;
    const borradores = new Map();
    const el = id => doc.getElementById(id);
    const caja = id => el(id === CAJAS[1] ? id : CAJAS[0]) || el(CAJAS[1]);
    const leer = () => CAJAS.map(id => String(el(id)?.value || ''));

    function escribir(c, texto){
      if(!c || c.value === texto) return;
      c.value = texto;
      ajustar(c);
    }
    function guardar(conv, textos){
      borradores.delete(conv.clave);
      if(!textos.some(t => t.trim())) return;
      borradores.set(conv.clave, textos);
      while(borradores.size > TOPE_BORRADORES) borradores.delete(borradores.keys().next().value);
    }
    function pintar(){
      const zona = el('chatPreview'), img = el('chatPreviewImg');
      if(!zona) return;
      zona.classList[foto ? 'add' : 'remove']('show');
      if(img){
        if(foto && foto.base64) img.src = foto.base64; else img.removeAttribute('src');
      }
      const titulo = el('chatPreviewTitulo'), bajo = el('chatPreviewTexto');
      if(titulo) titulo.textContent = foto ? 'Foto para ' + (actual?.quien || 'este jugador') : '';
      if(bajo) bajo.textContent = !foto ? '' : foto.base64 ? 'Se manda con el mensaje' : 'Preparándola…';
    }
    // Sin esto, elegir dos veces el mismo archivo no avisa la segunda.
    function vaciarArchivo(){ const a = el('chatFile'); if(a) a.value = ''; }
    // Suelta la foto que estaba por mandarse. Lo que siga subiendo queda en ese objeto y no vuelve.
    function soltar(){
      if(foto) foto.suelta = true;
      foto = null;
      vaciarArchivo();
      pintar();
    }

    // Se llama cada vez que se dibuja una conversación, y otra vez antes de mandar. Sin conversación: null.
    function abrir(conv){
      if(misma(actual, conv)){
        const otroNombre = actual.quien !== conv.quien;
        actual = conv;
        if(foto && otroNombre) pintar();
        return false;
      }
      if(!actual && !conv) return false;
      const antes = actual, quedaba = !!foto;
      if(antes) guardar(antes, leer());
      actual = conv || null;
      if(quedaba) soltar();
      const suyo = conv && borradores.get(conv.clave);
      if(antes || suyo) CAJAS.forEach((id, i) => escribir(el(id), suyo ? suyo[i] : ''));
      if(quedaba) avisar('La foto que pegaste para ' + antes.quien + ' no se mandó.', 'yellow');
      return true;
    }

    function adjuntar(file){
      if(!actual){ avisar('Abrí la conversación y pegá la foto de nuevo.', 'yellow'); return null; }
      if(!file || !/^image\//.test(String(file.type || ''))){ avisar('Eso no es una imagen.', 'yellow'); return null; }
      soltar();
      const f = { de: actual, base64: '', url: '', suelta: false };
      f.lista = conTope(achicar(file), topeAchicar).then(b64 => {
        if(!b64) throw new Error('IMAGEN_ILEGIBLE');
        f.base64 = b64;
        if(f === foto) pintar();
        return b64;
      });
      f.lista.catch(() => {
        if(f !== foto) return;
        soltar();
        avisar('No se pudo leer esa imagen. Probá pegarla de nuevo.', 'red');
      });
      // Se sube mientras el operador escribe. Si la subida falla, el mensaje lleva la foto adentro.
      f.subida = f.lista.then(b64 => f.suelta ? '' : conTope(subir(b64), topeSubida)).then(url => { f.url = url || ''; }, () => {});
      foto = f;
      pintar();
      return f;
    }

    // Lo que se va a mandar. Desde acá el cuadro queda vacío: un segundo Enter no manda nada.
    function tomar(id){
      const c = caja(id), texto = String(c?.value || '').trim(), f = foto;
      escribir(c, '');
      if(f){
        foto = null;
        vaciarArchivo();
        pintar();
      }
      return { texto, foto: f };
    }
    // La dirección de una foto ya tomada. Falla sólo si la imagen no se pudo leer.
    async function direccion(f){
      await f.lista;
      await f.subida;
      return f.url || f.base64;
    }
    // Lo que no salió vuelve a su conversación, no a la que esté abierta.
    function devolver(conv, texto){
      if(!texto) return;
      const junto = hay => [texto, String(hay || '').trim()].filter(Boolean).join('\n');
      if(misma(actual, conv)){ const c = caja(); escribir(c, junto(c?.value)); return; }
      const [suyo, compacto] = borradores.get(conv.clave) || ['', ''];
      guardar(conv, [junto(suyo), compacto]);
    }

    return { abrir, adjuntar, soltar, tomar, direccion, devolver, abierta: () => actual, hayFoto: () => !!foto };
  }
  return { crear, misma };
});
