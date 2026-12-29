'use strict';
/*
 * Los Estados adentro de NODO operativo: lo corre main/celulares-estados.js, en la PC del operador.
 *
 * Un solo programa por carpeta de flyers. Dos a la vez (NODO abierto dos veces, o uno que todavía se está cerrando) se
 * pisarían lo guardado, así que antes de leer nada se toma un candado: un canal de Windows con el nombre de la carpeta.
 * Se suelta solo cuando el programa termina, también si se cae.
 */
const net = require('net');
const path = require('path');
const crypto = require('crypto');

const arrancar = () => require('./server.js');
const hasta = Date.now() + 5000;

function tomar(canal) {
  const candado = net.createServer(s => s.destroy());
  candado.once('error', () => {
    if (Date.now() < hasta) return setTimeout(tomar, 150, canal);
    if (process.parentPort) process.parentPort.postMessage({ tipo: 'ocupado' });
    setTimeout(() => process.exit(0), 300);
  });
  candado.listen(canal, arrancar);
}

if (process.platform !== 'win32') arrancar();
else tomar('\\\\.\\pipe\\nodo-estados-' + crypto.createHash('sha1').update(path.resolve(process.env.GALERIA_DATOS || '').toLowerCase()).digest('hex').slice(0, 20));
