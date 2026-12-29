'use strict';

// ── EL ENLACE DE SIEMPRE: "TELÉFONOS", EN LA PC DE LA ENCARGADA (PUERTO 8000) ─────────────────────────
//
// Juan, 26/12: NODO tiene que abrir ese enlace. Es un ws-scrcpy (NetrisTV, MIT) con cambios de la encargada: ya
// tiene todos los celulares cargados y con nombre, no pide clave y no sabe de oficinas. Acá está lo que NODO
// necesita para entenderlo; cómo se ve y cómo se maneja está en celulares-telefonos-preload.js.
//
// Lo que usa de ese servidor (visto en la PC de la encargada el 16/12 y en el código de ws-scrcpy):
//   lista:      ws://pc:8000/?action=goog-device-list → {type:'devicelist', data:{list:[{udid, state, pid,
//               'ro.product.manufacturer', 'ro.product.model' (el nombre que le pusieron)…}]}}
//   pantalla:   http://pc:8000/#!action=stream&udid=…&player=mse&ws=<ws del celular>&fitToScreen=true
//   reconectar: http://pc:8000/gw-reconnect-caidos (lo agregó la encargada)

const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');

const PUERTO = 8000;
const PUERTO_EN_EL_CELULAR = 8886;
const TOPE_BYTES = 4 * 1024 * 1024;

// La dirección del servidor, pegue lo que pegue: la raíz, el enlace de la pantalla de un celular o la lista.
function enlaceBase(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return null;
    u.hash = '';
    u.search = '';
    u.pathname = u.pathname.replace(/[^/]*$/, '');
    return u.toString();
  } catch (_) { return null; }
}

// "100.x.x.x" sin puerto: se prueba como está y con el 8000. Con puerto, sólo ese.
function variantes(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.port || u.protocol !== 'http:' || u.searchParams.has('k')) return [u.toString()];
    const conPuerto = new URL(u.toString());
    conPuerto.port = String(PUERTO);
    return [u.toString(), conPuerto.toString()];
  } catch (_) { return []; }
}

function esPagina(html) {
  return /ws[ -]?scrcpy|<title>\s*Device list/i.test(String(html || ''));
}

// Un celular por Wi-Fi aparece como "adb-SERIAL-xxxxxx (2)._adb-tls-connect._tcp" y ese "(2)" cambia cuando se
// reconecta. Para recordarlo se usa el SERIAL, que es siempre el mismo (también si después va por cable).
function serialReal(udid) {
  const s = String(udid || '').trim();
  const m = /^adb-(.+?)-[A-Za-z0-9]{6}(?:\s*\(\d+\))?(?:\._adb-tls-connect\._tcp\.?)?$/.exec(s);
  return m ? m[1] : s;
}

function nombreDe(d) {
  const marca = String(d['ro.product.manufacturer'] || '').trim();
  const modelo = String(d['ro.product.model'] || '').trim();
  const nombre = marca && !modelo.toLowerCase().startsWith(marca.toLowerCase()) ? `${marca} ${modelo}`.trim() : modelo;
  return (nombre || serialReal(d.udid) || 'Celular').slice(0, 60);
}

// De lo que manda el servidor a la lista de NODO: un renglón por celular (si está dos veces, por cable y por
// Wi-Fi, queda el que anda), conectados primero y por nombre.
function ordenar(crudos) {
  const porSerial = new Map();
  for (const d of Array.isArray(crudos) ? crudos : []) {
    if (!d || typeof d.udid !== 'string' || !d.udid) continue;
    const c = { serial: serialReal(d.udid), udid: d.udid, nombre: nombreDe(d), conectado: d.state === 'device', andando: Number(d.pid) > 0 };
    const antes = porSerial.get(c.serial);
    const valor = (x) => (x.conectado ? 2 : 0) + (x.andando ? 1 : 0);
    if (!antes || valor(c) > valor(antes)) porSerial.set(c.serial, c);
  }
  return [...porSerial.values()].sort((a, b) => (Number(b.conectado) - Number(a.conectado))
    || a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' }));
}

function urlDelCanal(base, parametros) {
  const u = new URL(base);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  for (const [k, v] of Object.entries(parametros)) u.searchParams.set(k, v);
  return u.toString();
}

function urlPantalla(base, udid) {
  const ws = urlDelCanal(base, { action: 'proxy-adb', remote: `tcp:${PUERTO_EN_EL_CELULAR}`, udid: String(udid) });
  return `${base}#!${new URLSearchParams({ action: 'stream', udid: String(udid), player: 'mse', ws, fitToScreen: 'true' })}`;
}

// El celular de un enlace "Ver pantalla" de la página de la encargada ('' si no es uno de esos).
function udidDeEnlace(url) {
  try {
    const q = new URLSearchParams(new URL(url).hash.replace(/^#!?/, ''));
    return q.get('action') === 'stream' ? String(q.get('udid') || '') : '';
  } catch (_) { return ''; }
}

// Lee la lista una vez. → [{serial, udid, nombre, conectado, andando}] o null si ahí no hay un "Teléfonos".
// Es un cliente WebSocket mínimo (sólo recibe texto): NODO no tiene la librería `ws` y para esto no hace falta.
function leerLista(enlace, { espera = 6000 } = {}) {
  return new Promise((resolve) => {
    const base = enlaceBase(enlace);
    if (!base) { resolve(null); return; }
    let req = null, socket = null, reloj = null, listo = false;
    const terminar = (lista) => {
      if (listo) return;
      listo = true;
      clearTimeout(reloj);
      try { if (socket) socket.destroy(); } catch (_) {}
      try { if (req) req.destroy(); } catch (_) {}
      resolve(lista);
    };
    reloj = setTimeout(() => terminar(null), espera);
    let pendiente = Buffer.alloc(0), texto = [];
    const leer = (datos) => {
      pendiente = pendiente.length ? Buffer.concat([pendiente, datos]) : datos;
      if (pendiente.length > TOPE_BYTES) return terminar(null);
      while (!listo && pendiente.length >= 2) {
        const fin = (pendiente[0] & 0x80) !== 0, tipo = pendiente[0] & 0x0f, tapado = (pendiente[1] & 0x80) !== 0;
        let largo = pendiente[1] & 0x7f, desde = 2;
        if (largo === 126) { if (pendiente.length < 4) return; largo = pendiente.readUInt16BE(2); desde = 4; }
        else if (largo === 127) { if (pendiente.length < 10) return; largo = Number(pendiente.readBigUInt64BE(2)); desde = 10; }
        if (tapado || largo > TOPE_BYTES) return terminar(null); // un servidor nunca manda con máscara
        if (pendiente.length < desde + largo) return;
        const cuerpo = pendiente.subarray(desde, desde + largo);
        pendiente = pendiente.subarray(desde + largo);
        if (tipo === 8) return terminar(null);
        if (tipo > 2) continue; // ping y pong: la conexión dura un segundo, no hace falta contestar
        if (tipo !== 0) texto = [];
        texto.push(cuerpo);
        if (!fin) continue;
        let m = null;
        try { m = JSON.parse(Buffer.concat(texto).toString('utf8')); } catch (_) {}
        texto = [];
        if (m && m.type === 'devicelist' && m.data && Array.isArray(m.data.list)) terminar(ordenar(m.data.list));
      }
    };
    try {
      const u = new URL(base);
      u.searchParams.set('action', 'goog-device-list');
      req = (u.protocol === 'https:' ? https : http).request(u, {
        agent: false,
        headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64') },
      });
      req.on('error', () => terminar(null));
      req.on('response', (r) => { r.resume(); terminar(null); });
      req.on('upgrade', (_r, s, inicio) => {
        socket = s;
        s.on('error', () => terminar(null));
        s.on('close', () => terminar(null));
        s.on('data', leer);
        if (inicio && inicio.length) leer(inicio);
      });
      req.end();
    } catch (_) { terminar(null); }
  });
}

module.exports = { PUERTO, enlaceBase, variantes, esPagina, serialReal, nombreDe, ordenar, urlPantalla, urlDelCanal, udidDeEnlace, leerLista };
