'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');

function rutaTailscale({ env = process.env, exists = fs.existsSync, plataforma = process.platform } = {}) {
  const configurada = String(env.CELULARES_TAILSCALE || env.TAILSCALE_PATH || '').trim();
  if (configurada) return configurada;
  if (plataforma === 'win32') {
    for (const ruta of [
      'C:\\Program Files\\Tailscale\\tailscale.exe',
      'C:\\Program Files (x86)\\Tailscale\\tailscale.exe',
    ]) if (exists(ruta)) return ruta;
  }
  return 'tailscale';
}

function esIPv4(valor) {
  return typeof valor === 'string' && /^(?:\d{1,3}\.){3}\d{1,3}$/.test(valor)
    && valor.split('.').every(octeto => Number(octeto) >= 0 && Number(octeto) <= 255);
}

function etiquetasPermitidas(env = process.env) {
  return new Set(String(env.CELULARES_TAILSCALE_ETIQUETAS || 'tag:nova-pc,tag:nova-hub')
    .split(',').map(x => x.trim()).filter(Boolean));
}

// PCs de la red Tailscale que están en línea y tienen IPv4. Las etiquetadas (tag:nova-pc / tag:nova-hub)
// van en `puertas`; las demás en `otras`, para probarlas si ninguna etiquetada muestra los celulares
// (Juan, 21/12: en P4 no se encontró nada y pedía un enlace que no había).
function pcsDesdeEstado(estado, { env = process.env } = {}) {
  const permitidas = etiquetasPermitidas(env);
  // 8790 = el portero de NODO Celulares. El "Teléfonos" de la encargada (8000) se busca aparte: celulares.js, resolver.
  const puerto = Number(env.CELULARES_TAILSCALE_PUERTO) || 8790;
  const peers = estado && estado.Peer && typeof estado.Peer === 'object' ? estado.Peer : {};
  const puertas = [], otras = [];
  for (const peer of Object.values(peers)) {
    if (!peer || peer.Online !== true) continue;
    const ip = (Array.isArray(peer.TailscaleIPs) ? peer.TailscaleIPs : []).find(esIPv4);
    if (!ip) continue;
    const dns = String(peer.DNSName || '').replace(/\.$/, '');
    const pc = {
      nombre: String(peer.HostName || dns || 'PC encargada').slice(0, 80),
      ip,
      dns,
      puerto,
      enlace: `http://${ip}:${puerto}/`,
    };
    const tags = Array.isArray(peer.Tags) ? peer.Tags : [];
    (tags.some(tag => permitidas.has(String(tag))) ? puertas : otras).push(pc);
  }
  const orden = (a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
  puertas.sort(orden);
  otras.sort(orden);
  return { puertas, otras };
}

function puertasDesdeEstado(estado, opciones = {}) {
  return pcsDesdeEstado(estado, opciones).puertas;
}

// → { instalado, disponible, puertas, otras }. instalado = Tailscale contestó; disponible = está conectado.
function descubrir({ env = process.env, ejecutar = execFile, exists = fs.existsSync, plataforma = process.platform } = {}) {
  const binario = rutaTailscale({ env, exists, plataforma });
  return new Promise(resolve => {
    ejecutar(binario, ['status', '--json'], {
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    }, (error, stdout, stderr) => {
      let estado = null;
      const texto = String(stdout || '');
      try { estado = JSON.parse(texto); } catch (_) {
        // Por si algo se imprime antes del JSON.
        const i = texto.indexOf('{');
        if (i > 0) { try { estado = JSON.parse(texto.slice(i)); } catch (_) {} }
      }
      if (!estado || !estado.Self) {
        // estado: lo que dijo Tailscale, para mostrarlo en el cartel (p. ej. "Tailscale is stopped").
        const dijo = String((estado && estado.BackendState) || String(stderr || '').trim() || texto.trim() || (error && (error.code || error.message)) || '').split(/\r?\n/)[0];
        resolve({ instalado: !!estado || !(error && error.code === 'ENOENT'), disponible: false, estado: dijo, puertas: [], otras: [] });
        return;
      }
      const { puertas, otras } = pcsDesdeEstado(estado, { env });
      resolve({
        instalado: true,
        disponible: String(estado.BackendState || '').toLowerCase() === 'running',
        estado: String(estado.BackendState || ''),
        puertas,
        otras,
      });
    });
  });
}

module.exports = { descubrir, puertasDesdeEstado, pcsDesdeEstado, rutaTailscale, esIPv4 };
