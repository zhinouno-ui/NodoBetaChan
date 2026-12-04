'use strict';
// ZIP sin compresión (las fotos ya vienen comprimidas) armado al vuelo, sin dependencias.
// El CRC de cada archivo se calcula al subirlo, así el ZIP sale con tamaño y CRC
// en la cabecera local y lo abre cualquier descompresor, incluidos los de Android.
const fs = require('fs');
const zlib = require('zlib');

let TABLA = null;
function crc32Js(buf, crc = 0) {
  if (!TABLA) {
    TABLA = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      TABLA[i] = c >>> 0;
    }
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) crc = TABLA[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
const crc32 = typeof zlib.crc32 === 'function' ? (b, c = 0) => zlib.crc32(b, c) >>> 0 : crc32Js;

function dosHora(d) { return ((d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)) & 0xffff; }
function dosFecha(d) { return ((Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff; }

function disposicion(tipo, nombre) {
  const ascii = String(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${tipo}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}

function volcar(res, ruta) {
  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(ruta);
    const alCerrar = () => { rs.destroy(); reject(new Error('Descarga cancelada')); };
    res.once('close', alCerrar);
    rs.on('error', e => { res.off('close', alCerrar); reject(e); });
    rs.on('end', () => { res.off('close', alCerrar); resolve(); });
    rs.pipe(res, { end: false });
  });
}

// entradas: [{ nombre, ruta, tam, crc, fecha }]
async function enviarZip(res, entradas, nombreZip) {
  const nombres = entradas.map(e => Buffer.from(e.nombre, 'utf8'));
  let total = 22;
  entradas.forEach((e, i) => { total += 30 + nombres[i].length + e.tam + 46 + nombres[i].length; });
  if (total > 0xffffffff || entradas.length > 0xffff) throw new Error('El ZIP pasaría los 4 GB. Descargalo por partes.');
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Length': total,
    'Content-Disposition': disposicion('attachment', nombreZip),
    'Cache-Control': 'no-store',
  });
  const central = [];
  let offset = 0;
  try {
    for (let i = 0; i < entradas.length; i++) {
      const e = entradas[i], n = nombres[i];
      const d = e.fecha instanceof Date ? e.fecha : new Date();
      const h = Buffer.alloc(30);
      h.writeUInt32LE(0x04034b50, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(0x0800, 6); // nombres en UTF-8
      h.writeUInt16LE(0, 8); // sin compresión
      h.writeUInt16LE(dosHora(d), 10);
      h.writeUInt16LE(dosFecha(d), 12);
      h.writeUInt32LE(e.crc >>> 0, 14);
      h.writeUInt32LE(e.tam, 18);
      h.writeUInt32LE(e.tam, 22);
      h.writeUInt16LE(n.length, 26);
      h.writeUInt16LE(0, 28);
      res.write(h);
      res.write(n);
      await volcar(res, e.ruta);
      central.push({ n, crc: e.crc >>> 0, tam: e.tam, hora: dosHora(d), fecha: dosFecha(d), offset });
      offset += 30 + n.length + e.tam;
    }
    const inicioCentral = offset;
    let tamCentral = 0;
    for (const c of central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x0800, 8);
      h.writeUInt16LE(0, 10);
      h.writeUInt16LE(c.hora, 12);
      h.writeUInt16LE(c.fecha, 14);
      h.writeUInt32LE(c.crc, 16);
      h.writeUInt32LE(c.tam, 20);
      h.writeUInt32LE(c.tam, 24);
      h.writeUInt16LE(c.n.length, 28);
      // extra, comentario, disco, atributos internos y externos en 0
      h.writeUInt32LE(c.offset, 42);
      res.write(h);
      res.write(c.n);
      tamCentral += 46 + c.n.length;
    }
    const fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0);
    fin.writeUInt16LE(central.length, 8);
    fin.writeUInt16LE(central.length, 10);
    fin.writeUInt32LE(tamCentral, 12);
    fin.writeUInt32LE(inicioCentral, 16);
    res.end(fin);
  } catch (e) {
    res.destroy();
    if (!/cancelada/.test(e.message)) throw e;
  }
}

module.exports = { crc32, enviarZip, disposicion };
