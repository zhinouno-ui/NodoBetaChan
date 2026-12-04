'use strict';
// Una sola lógica para la vista del operador y la del encargado (data-modo en <body>).
const MODO = document.body.dataset.modo;
const ENCARGADO = MODO === 'encargado';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let datos = { celulares: [] };
let filtro = '';

function avisar(texto) {
  const d = document.createElement('div');
  d.className = 'aviso-flotante';
  d.textContent = texto;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2600);
}

async function pedir(url, cuerpo) {
  const r = await fetch(url, cuerpo === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'No se pudo');
  return j;
}

// Pantalla de un celular: la de ws-scrcpy, por el mismo servidor que sirve esta página.
function urlPantalla(serial) {
  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = `${wsProto}//${location.host}/pantalla/?action=proxy-adb&remote=${encodeURIComponent('tcp:8886')}&udid=${encodeURIComponent(serial)}`;
  const player = window.isSecureContext && 'VideoDecoder' in window ? 'webcodecs' : 'mse';
  return `${location.origin}/pantalla/#!${new URLSearchParams({ action: 'stream', udid: serial, player, ws })}`;
}
function verPantalla(serial) {
  const nombre = 'cel_' + serial.replace(/[^A-Za-z0-9]/g, '_');
  const w = window.open(urlPantalla(serial), nombre, 'popup,width=440,height=900');
  if (w) w.focus();
}

const GRUPOS = [
  { titulo: 'Principales', es: c => c.marca.includes('principal') },
  { titulo: 'Billeteras', es: c => c.marca.includes('billetera') },
  { titulo: 'Sin marcar', es: c => !c.marca },
];

// WhatsApp: la pantalla se abre en el mismo clic (si no, el navegador la frena) y WhatsApp se abre en el celular.
async function abrirWhatsapp(serial, boton) {
  verPantalla(serial);
  boton.disabled = true;
  try { await pedir('/api/whatsapp', { serial }); }
  catch (e) { avisar(e.message || 'No se pudo abrir WhatsApp'); }
  finally { boton.disabled = false; }
}

function tarjeta(c) {
  const via = c.via === 'wifi' ? 'Wi-Fi' : 'cable';
  const estado = c.conectado
    ? `<span class="pastilla ok" title="Conectado a la PC del encargado por ${via}">Conectado · ${via}</span>`
    : `<span class="pastilla mal">${c.estado === 'unauthorized' ? 'Falta aceptar en el celular' : 'Desconectado de la PC'}</span>`;
  const extra = ENCARGADO ? `
    <input class="texto" data-nombre="${esc(c.serial)}" value="${esc(c.nombre)}" maxlength="40" title="Nombre">
    <select data-marca="${esc(c.serial)}" title="Para qué se usa">
      <option value="">Sin marcar</option>
      <option value="principal"${c.marca === 'principal' ? ' selected' : ''}>Principal</option>
      <option value="billetera"${c.marca === 'billetera' ? ' selected' : ''}>Billetera</option>
      <option value="principal+billetera"${c.marca === 'principal+billetera' ? ' selected' : ''}>Principal y billetera</option>
    </select>` : '';
  return `<div class="cel${c.conectado ? '' : ' apagado'}">
    <div class="fila"><span class="nombre" title="${esc(c.nombre)}">${esc(c.nombre)}</span>${estado}</div>
    ${c.modelo && c.modelo !== c.nombre ? `<span class="modelo">${esc(c.modelo)}</span>` : ''}
    ${extra}
    <div class="botones">
      <button class="primario" data-ver="${esc(c.serial)}"${c.conectado ? '' : ' disabled'}>Ver pantalla</button>
      ${ENCARGADO ? '' : `<button class="wsp" data-wsp="${esc(c.serial)}"${c.conectado ? '' : ' disabled'} title="Abre la pantalla y WhatsApp en el celular">WhatsApp</button>`}
    </div>
  </div>`;
}

function dibujar() {
  const lista = datos.celulares.filter(c => !filtro || c.nombre.toLowerCase().includes(filtro) || c.modelo.toLowerCase().includes(filtro));
  const ok = datos.celulares.filter(c => c.conectado).length;
  const mal = datos.celulares.length - ok;
  if ($('cuentaOk')) { $('cuentaOk').hidden = !ok; $('cuentaOk').textContent = `${ok} conectado${ok === 1 ? '' : 's'}`; }
  if ($('cuentaMal')) { $('cuentaMal').hidden = !mal; $('cuentaMal').textContent = `${mal} sin conexión`; }
  $('oficina').textContent = datos.oficina || '';
  if (!datos.celulares.length) {
    $('listas').innerHTML = `${ENCARGADO ? '' : '<h2>Celulares</h2>'}<div class="vacio" style="margin-top:12px">${ENCARGADO ? 'No hay celulares conectados a esta PC. Conectalos por cable con la depuración USB activada, o por Wi-Fi con la dirección de arriba.' : 'Todavía no hay celulares conectados en la PC del encargado.'}</div>`;
    return;
  }
  // Un celular con las dos marcas aparece en los dos grupos: abre la misma pantalla.
  $('listas').innerHTML = GRUPOS.map(g => {
    const de = lista.filter(g.es);
    return de.length ? `<h2>${g.titulo}</h2><div class="grilla">${de.map(tarjeta).join('')}</div>` : '';
  }).join('') || '<div class="vacio">Ningún celular coincide con la búsqueda.</div>';
}

function dibujarEstado(e) {
  const pon = (id, ok, txtOk, txtMal, aviso) => { const el = $(id); el.className = 'pastilla ' + (ok ? 'ok' : aviso ? 'aviso' : 'mal'); el.textContent = ok ? txtOk : txtMal; };
  pon('estServidor', true, 'Servidor andando', '');
  pon('estPantallas', e.pantallas.activo, 'Pantallas listas', 'Pantallas iniciando…', true);
  pon('estInternet', e.tunel.activo, 'Internet listo', e.tunel.disponible ? 'Internet conectando…' : 'Sin internet (solo red de la oficina)', e.tunel.disponible);
  $('enlaces').innerHTML = e.enlaces.map(x => `<div class="enlace">
      <span class="etiqueta">${x.tipo === 'internet' ? 'Desde cualquier lugar' : 'Red de la oficina (' + esc(x.interfaz) + ')'}</span>
      <code>${esc(x.url)}</code>
      <button data-copiar="${esc(x.url)}">Copiar</button>
    </div>`).join('') || '<div class="vacio">Sin enlaces todavía.</div>';
}

async function refrescar() {
  try {
    if (ENCARGADO) {
      const e = await pedir('/api/estado');
      datos = e;
      dibujarEstado(e);
    } else {
      datos = await pedir('/api/celulares');
    }
    const enfocado = document.activeElement;
    if (!(enfocado && (enfocado.matches('input.texto') || enfocado.tagName === 'SELECT'))) dibujar();
  } catch (e) { if (!ENCARGADO) $('listas').innerHTML = '<div class="vacio">No se pudo leer la lista. Revisá que la PC del encargado esté prendida.</div>'; }
}

document.addEventListener('click', async ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  try {
    if (b.dataset.ver) return verPantalla(b.dataset.ver);
    if (b.dataset.wsp) return abrirWhatsapp(b.dataset.wsp, b);
    if (b.dataset.copiar) { await navigator.clipboard.writeText(b.dataset.copiar); return avisar('Copiado'); }
    if (b.id === 'btnReconectar') {
      b.disabled = true;
      const r = await pedir('/api/reconectar', {});
      const ok = r.resultados.filter(x => x.ok).length;
      avisar(r.resultados.length ? `Reconectados ${ok} de ${r.resultados.length}` : 'No había ninguno caído');
    }
    if (b.id === 'btnWifi') { await pedir('/api/conectar', { direccion: $('dirWifi').value }); $('dirWifi').value = ''; avisar('Conectado'); }
    if (b.id === 'btnClave') {
      if (!confirm('El enlace actual deja de servir y hay que pasarles el nuevo a todos. ¿Seguro?')) return;
      await pedir('/api/clave/nueva', {}); avisar('Enlace cambiado');
    }
  } catch (e) { avisar(e.message); }
  finally { b.disabled = false; refrescar(); }
});

document.addEventListener('change', async ev => {
  const t = ev.target;
  try {
    if (t.dataset.nombre) await pedir('/api/celular', { serial: t.dataset.nombre, nombre: t.value });
    else if (t.dataset.marca !== undefined) await pedir('/api/celular', { serial: t.dataset.marca, marca: t.value });
    else return;
    avisar('Guardado');
    t.blur();
    refrescar();
  } catch (e) { avisar(e.message); }
});

$('buscar')?.addEventListener('input', e => { filtro = e.target.value.trim().toLowerCase(); dibujar(); });
refrescar();
setInterval(refrescar, 4000);

// Aviso en la pestaña de Estados: fotos mandadas desde los celulares que esperan aprobación.
async function pendientes() {
  const el = $('pendientes');
  if (!el) return;
  try {
    const r = await fetch('/estados/api/pendientes', { cache: 'no-store' });
    const n = r.ok ? (await r.json()).revisar || 0 : 0;
    el.hidden = !n;
    el.textContent = n ? String(n) : '';
    el.title = n ? `${n} para aprobar` : '';
  } catch { el.hidden = true; }
}
pendientes();
setInterval(pendientes, 15000);
