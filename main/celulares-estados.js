'use strict';

// ── LOS ESTADOS DE WHATSAPP, ADENTRO DE NODO ──────────────────────────────────────────────────────────
//
// Juan, 4/12, 21/12 y 29/12: el gestor de Estados tiene que estar en la ventana de Celulares, también con el enlace de
// siempre (:8000), que no trae Estados. NODO corre el mismo programa que usa NODO Celulares (celulares/estados) en esta
// PC mientras la ventana está abierta. Los flyers quedan en la carpeta de NODO, uno por oficina; no van a internet.
//
// Es un proceso aparte y no parte de main: si se cae, NODO sigue. Escucha sólo en 127.0.0.1, en un puerto cualquiera, y
// pide una llave nueva cada vez: ni otra PC ni otra página abierta en ésta pueden entrar.
const path = require('node:path');
const crypto = require('node:crypto');

const PROGRAMA = path.join(__dirname, '..', 'celulares', 'estados', 'nodo.js');
// Lo que Windows necesita para correrlo. Las claves de NODO no se le pasan.
const DEL_SISTEMA = ['SystemRoot', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'PATH', 'Path'];

function createEstados({ utilityProcess, userDataPath, env = process.env, programa = PROGRAMA, espera = 12000 }) {
  let actual = null, motivo = '';

  // → { origen, url } cuando está listo, o null si no arrancó (motivo: 'ocupado' = los tiene abiertos otro NODO de esta
  // PC). Si ya corre para esa oficina, es el mismo.
  function iniciar(pcCodigo) {
    const pc = String(pcCodigo || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_') || 'SIN-OFICINA';
    if (actual && actual.pc === pc) return actual.listo;
    detener();
    motivo = '';
    const llave = crypto.randomBytes(24).toString('hex');
    const este = { pc, proc: null, listo: null, origen: '', vivo: false, alCaer: null };
    actual = este;
    este.listo = new Promise((resolve) => {
      const reloj = setTimeout(() => terminar(null), espera);
      function terminar(r) {
        clearTimeout(reloj);
        este.vivo = !!r;
        if (!r && actual === este) detener();
        resolve(r);
      }
      try {
        const limpio = {};
        for (const k of DEL_SISTEMA) if (env[k]) limpio[k] = env[k];
        este.proc = utilityProcess.fork(programa, [], {
          serviceName: 'NODO Estados', stdio: 'ignore',
          env: { ...limpio, NC_MODO: 'nodo', NC_LLAVE: llave, GALERIA_DATOS: path.join(userDataPath, 'celulares-estados', pc) },
        });
      } catch (_) { terminar(null); return; }
      este.proc.on('message', (m) => {
        if (m && m.tipo === 'ocupado') { motivo = 'ocupado'; terminar(null); return; }
        if (!m || m.tipo !== 'listo' || !(m.puerto > 0)) return;
        const origen = este.origen = `http://127.0.0.1:${m.puerto}`;
        terminar({ origen, url: `${origen}/?llave=${llave}` });
      });
      este.proc.on('exit', () => {
        const andaba = este.vivo, seguia = actual === este;
        este.proc = null;
        if (seguia) actual = null;
        terminar(null);
        if (andaba && seguia && este.alCaer) este.alCaer();
      });
    });
    return este.listo;
  }

  // Qué hacer si se cae solo mientras la ventana está abierta.
  function alCaer(hacer) { if (actual) actual.alCaer = hacer; }

  // Se le avisa para que guarde lo último; si no se va, se lo cierra. Con `origen`, sólo si es ése el que está corriendo
  // (una ventana que se cierra no puede apagar los Estados de la que se abrió después).
  function detener(origen) {
    const este = actual;
    if (origen && este && este.origen !== origen) return;
    actual = null;
    if (!este || !este.proc) return;
    const proc = este.proc;
    try { proc.postMessage({ tipo: 'salir' }); } catch (_) {}
    const t = setTimeout(() => { try { if (este.proc) proc.kill(); } catch (_) {} }, 2000);
    if (t && typeof t.unref === 'function') t.unref();
  }

  return { iniciar, alCaer, detener, get motivo() { return motivo; } };
}

module.exports = { createEstados, PROGRAMA };
