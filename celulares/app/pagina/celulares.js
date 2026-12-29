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

// Abre la pantalla del celular y, en el celular, la app: 'whatsapp' o 'billetera' (la que tenga instalada:
// Mercado Pago, Ualá…), o una billetera puntual ('mercadopago', 'uala'…). La pantalla se abre en el mismo
// clic (si no, el navegador la frena). NODO llama a esta misma función para abrir la billetera de un retiro o
// el WhatsApp de una línea caída.
async function abrirEnCelular(serial, app) {
  verPantalla(serial);
  try {
    const r = await pedir('/api/app', { serial, app });
    return { ok: true, app: r.app || app, nombre: r.nombre || '' };
  } catch (e) {
    return { ok: false, error: e.message || 'No se pudo abrir la aplicación en el celular' };
  }
}
window.abrirEnCelular = abrirEnCelular;

async function botonApp(serial, app, boton) {
  boton.disabled = true;
  try {
    const r = await abrirEnCelular(serial, app);
    if (!r.ok) avisar(r.error);
  } finally { boton.disabled = false; }
}

// Para qué sirve cada celular, según la marca que le puso el encargado: las líneas (principal) abren
// WhatsApp y las billeteras abren la app de la billetera. Sin marca, los dos.
function usosDe(c) {
  const m = String(c.marca || '');
  const p = m.includes('principal'), b = m.includes('billetera');
  return p || b ? [p && 'whatsapp', b && 'billetera'].filter(Boolean) : ['whatsapp', 'billetera'];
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
    </select>
    <label class="asignacion">Oficina
      <select data-asignar="${esc(c.serial)}" title="Qué oficina puede usar este celular">
        <option value="">Sin asignar</option>
        ${(datos.perfiles || []).map(p => `<option value="${esc(p.id)}"${c.perfilId === p.id ? ' selected' : ''}>${esc(p.nombre)}</option>`).join('')}
      </select>
    </label>` : '';
  return `<div class="cel${c.conectado ? '' : ' apagado'}">
    <div class="fila"><span class="nombre" title="${esc(c.nombre)}">${esc(c.nombre)}</span>${estado}</div>
    ${c.modelo && c.modelo !== c.nombre ? `<span class="modelo">${esc(c.modelo)}</span>` : ''}
    ${extra}
    <div class="botones">
      <button class="primario" data-ver="${esc(c.serial)}"${c.conectado ? '' : ' disabled'}>Ver pantalla</button>
      ${ENCARGADO ? '' : usosDe(c).map(u => u === 'whatsapp'
        ? `<button class="wsp" data-app="whatsapp" data-serial="${esc(c.serial)}"${c.conectado ? '' : ' disabled'} title="Abre la pantalla y WhatsApp en el celular">WhatsApp</button>`
        : `<button class="billetera" data-app="billetera" data-serial="${esc(c.serial)}"${c.conectado ? '' : ' disabled'} title="Abre la pantalla y la billetera del celular (Mercado Pago, Ualá…)">Billetera</button>`).join('')}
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
    $('listas').innerHTML = `${ENCARGADO ? '' : '<h2>Celulares</h2>'}<div class="vacio" style="margin-top:12px">${ENCARGADO ? 'No hay celulares conectados a esta PC. Conectalos por cable con la depuración USB activada, o por Wi-Fi con la dirección de arriba.' : 'Esta oficina todavía no tiene celulares. El encargado los asigna desde NODO Celulares.'}</div>`;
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
  $('perfiles').innerHTML = (e.perfiles || []).map(p => {
    const enlaces = p.enlaces || [];
    const recomendado = enlaces.find(x => x.tipo === 'tailscale') || enlaces.find(x => x.tipo === 'internet') || enlaces[0];
    const tituloRecomendado = recomendado?.tipo === 'tailscale'
      ? `Tailscale · ${esc(recomendado.interfaz)}`
      : recomendado?.tipo === 'internet' ? 'Internet' : recomendado ? `Red · ${esc(recomendado.interfaz)}` : '';
    const enlaceRecomendado = recomendado ? `<div class="enlace recomendado">
      <span class="etiqueta">Recomendado · ${tituloRecomendado}</span><code>${esc(recomendado.url)}</code>
      <button class="primario" data-copiar="${esc(recomendado.url)}">Copiar recomendado</button>
    </div>` : '';
    const links = enlaces.filter(x => x !== recomendado).map(x => {
      const tipo = x.tipo === 'internet' ? 'Desde cualquier lugar' : x.tipo === 'tailscale' ? `Tailscale (${esc(x.interfaz)})` : `Red (${esc(x.interfaz)})`;
      return `<div class="enlace"><span class="etiqueta">${tipo}</span><code>${esc(x.url)}</code><button data-copiar="${esc(x.url)}">Copiar enlace</button></div>`;
    }).join('');
    return `<section class="perfil">
      <div class="perfil-cabecera"><strong>${esc(p.nombre)}</strong><span class="pastilla">${p.cantidad} celular${p.cantidad === 1 ? '' : 'es'}</span></div>
      <div class="perfil-enlaces">${enlaceRecomendado}${links || (!enlaceRecomendado ? '<div class="vacio">No se detectaron direcciones de red activas.</div>' : '')}</div>
      <div class="acciones perfil-acciones">
        <button data-perfil-renovar="${esc(p.id)}">Renovar enlace</button>
        <button data-perfil-eliminar="${esc(p.id)}"${e.perfiles.length <= 1 ? ' disabled' : ''}>Eliminar oficina</button>
      </div>
    </section>`;
  }).join('') || '<div class="vacio">No hay oficinas. Agregá una para generar un enlace.</div>';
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
    if (b.dataset.app && b.dataset.serial) return botonApp(b.dataset.serial, b.dataset.app, b);
    if (b.dataset.copiar) { await navigator.clipboard.writeText(b.dataset.copiar); return avisar('Copiado'); }
    if (b.id === 'btnPerfilCrear') {
      const nombre = $('perfilNombre').value.trim();
      if (!nombre) return avisar('Escribí el nombre de la oficina.');
      b.disabled = true;
      await pedir('/api/perfil', { nombre });
      $('perfilNombre').value = '';
      avisar('Oficina agregada');
      return;
    }
    if (b.dataset.perfilRenovar) {
      if (!confirm('El enlace actual dejará de servir. Compartí el nuevo enlace con esa oficina. ¿Renovarlo?')) return;
      b.disabled = true;
      await pedir('/api/perfil/renovar', { id: b.dataset.perfilRenovar });
      avisar('Enlace renovado');
      return;
    }
    if (b.dataset.perfilEliminar) {
      const nombre = (datos.perfiles || []).find(p => p.id === b.dataset.perfilEliminar)?.nombre || 'esta oficina';
      if (!confirm(`Se invalidará su enlace y sus celulares quedarán sin asignar. ¿Eliminar ${nombre}?`)) return;
      b.disabled = true;
      await pedir('/api/perfil/eliminar', { id: b.dataset.perfilEliminar });
      avisar('Oficina eliminada');
      return;
    }
    if (b.id === 'btnEmparejar') {
      const direccion = $('dirEmparejar').value.trim();
      const codigo = $('codigoEmparejar').value.trim();
      const puertoDepuracion = $('puertoDepuracion').value.trim();
      b.disabled = true;
      const r = await pedir('/api/emparejar', { direccion, codigo, puertoDepuracion });
      avisar(r.mensaje || 'Emparejamiento completado');
      $('codigoEmparejar').value = '';
      if (r.conectado) { $('dirEmparejar').value = ''; $('puertoDepuracion').value = ''; }
      return;
    }
    if (b.id === 'btnConectarEmparejado') {
      const direccion = $('dirEmparejar').value.trim();
      const puerto = $('puertoDepuracion').value.trim();
      const corte = direccion.lastIndexOf(':');
      if (corte < 1 || !puerto) return avisar('Escribí el puerto de depuración que muestra el celular.');
      b.disabled = true;
      await pedir('/api/conectar', { direccion: `${direccion.slice(0, corte)}:${puerto}` });
      $('dirEmparejar').value = '';
      $('puertoDepuracion').value = '';
      $('codigoEmparejar').value = '';
      avisar('Celular conectado por Wi-Fi');
      return;
    }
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
    else if (t.dataset.asignar !== undefined) await pedir('/api/asignacion', { serial: t.dataset.asignar, perfilId: t.value });
    else return;
    avisar('Guardado');
    t.blur();
    refrescar();
  } catch (e) { avisar(e.message); }
});

$('buscar')?.addEventListener('input', e => { filtro = e.target.value.trim().toLowerCase(); dibujar(); });
$('codigoEmparejar')?.addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); });
$('puertoDepuracion')?.addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 5); });
$('perfilNombre')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('btnPerfilCrear')?.click(); } });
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
