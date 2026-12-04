'use strict';
// Apaga NODO Celulares sin que el vigilante lo vuelva a levantar (lo usa el desinstalador y el acceso "Detener").
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const raiz = path.resolve(__dirname, '..');
fs.writeFileSync(path.join(raiz, 'detener.flag'), String(Date.now()));
const datos = path.resolve(process.env.NC_DATOS || path.join(process.env.LOCALAPPDATA || os.homedir(), 'NodoCelulares', 'datos'));
let puerto = 8791;
try { puerto = JSON.parse(fs.readFileSync(path.join(datos, 'config.json'), 'utf8')).puertoAdmin || puerto; } catch { /* por defecto */ }
const fin = () => setTimeout(() => process.exit(0), 1500);
http.request({ host: '127.0.0.1', port: puerto, method: 'POST', path: '/api/apagar', timeout: 3000 }, r => { r.resume(); r.on('end', fin); })
  .on('error', fin).on('timeout', fin).end();
