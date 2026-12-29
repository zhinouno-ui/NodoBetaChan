'use strict';
// Control de los celulares por ADB. Prefiere el adb.exe que trae Vysor: usar otra
// versión de adb puede reiniciar el servidor adb y cortar la imagen de Vysor.
const { execFile, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function ejecutar(ruta, args, timeout = 30000) {
  return new Promise(resolve => {
    execFile(ruta, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const salida = String(stdout || '');
      let error = String(stderr || '').trim();
      if (err && !error) error = err.killed ? 'adb tardó demasiado en responder' : err.message;
      resolve({ ok: !err, salida, error });
    });
  });
}

function versionDe(nombre) {
  const m = /^app-(\d+)\.(\d+)\.(\d+)$/.exec(nombre);
  return m ? m.slice(1).map(Number) : null;
}

function candidatos(rutaConfig) {
  const lista = [];
  if (rutaConfig) lista.push({ ruta: rutaConfig, origen: 'configurado' });
  // El adb que ya está corriendo en esta PC (el del panel de Teléfonos, Vysor o el que sea): usar
  // justo ese evita que dos versiones distintas se corten entre sí.
  try {
    const w = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='adb.exe'\" | ForEach-Object { $_.ExecutablePath }"],
      { windowsHide: true, encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] });
    for (const p of w.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) lista.push({ ruta: p, origen: 'el que ya corre' });
  } catch { /* no hay adb corriendo */ }
  const la = process.env.LOCALAPPDATA;
  if (la) {
    const vysor = path.join(la, 'vysor');
    try {
      const apps = fs.readdirSync(vysor).map(n => ({ n, v: versionDe(n) })).filter(x => x.v)
        .sort((a, b) => b.v[0] - a.v[0] || b.v[1] - a.v[1] || b.v[2] - a.v[2]);
      for (const a of apps) lista.push({ ruta: path.join(vysor, a.n, 'resources', 'app.asar.unpacked', 'native', 'win32', 'adb.exe'), origen: 'Vysor ' + a.n.slice(4) });
    } catch { /* sin Vysor */ }
    lista.push({ ruta: path.join(la, 'Android', 'Sdk', 'platform-tools', 'adb.exe'), origen: 'Android SDK' });
  }
  try {
    const w = execFileSync('where', ['adb'], { windowsHide: true, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    for (const p of w.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) lista.push({ ruta: p, origen: 'PATH' });
  } catch { /* no está en el PATH */ }
  lista.push({ ruta: 'C:\\Program Files\\platform-tools\\adb.exe', origen: 'platform-tools' });
  lista.push({ ruta: 'C:\\platform-tools\\adb.exe', origen: 'platform-tools' });
  // El que trae NODO Celulares (platform-tools oficial de Google): sólo si la PC no tiene ninguno.
  lista.push({ ruta: path.join(__dirname, '..', 'bin', 'adb', 'adb.exe'), origen: 'incluido' });
  return lista;
}

let cache = { clave: null, valor: null, cuando: 0 };
function encontrar(rutaConfig) {
  const clave = rutaConfig || '';
  if (cache.clave === clave && Date.now() - cache.cuando < 5 * 60000) return cache.valor;
  let valor = null;
  for (const c of candidatos(rutaConfig)) {
    try { if (fs.statSync(c.ruta).isFile()) { valor = c; break; } } catch { /* no existe */ }
  }
  cache = { clave, valor, cuando: Date.now() };
  return valor;
}
function olvidar() { cache.cuando = 0; }

async function dispositivos(ruta) {
  const r = await ejecutar(ruta, ['devices', '-l'], 15000);
  if (!r.ok) throw new Error(r.error || 'adb no respondió');
  return r.salida.split(/\r?\n/).map(l => l.trim())
    .filter(l => l && !l.startsWith('*') && !l.startsWith('List of'))
    .map(l => {
      const partes = l.split(/\s+/);
      const info = {};
      for (const p of partes.slice(2)) { const i = p.indexOf(':'); if (i > 0) info[p.slice(0, i)] = p.slice(i + 1); }
      return { serial: partes[0], estado: partes[1] || '', modelo: (info.model || '').replace(/_/g, ' '), producto: info.product || '' };
    });
}

// Comillas para el shell del celular.
const q = s => "'" + String(s).replace(/'/g, "'\\''") + "'";

function shell(ruta, serial, cmd, timeout = 60000) { return ejecutar(ruta, ['-s', serial, 'shell', cmd], timeout); }

function escanear(ruta, serial, rutas) {
  if (!rutas.length) return Promise.resolve();
  const cmd = rutas.map(p => `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d ${q('file://' + p)} >/dev/null 2>&1`).join('; ');
  return shell(ruta, serial, cmd, 120000);
}

// Borra solo lo que puso esta herramienta (archivos que empiezan con el prefijo).
async function vaciar(ruta, serial, dir, prefijo = 'est_') {
  const r = await shell(ruta, serial, `ls -1 ${q(dir)} 2>/dev/null`);
  const viejos = r.salida.split(/\r?\n/).map(s => s.trim())
    .filter(n => n.startsWith(prefijo) && /^[\w.-]+$/.test(n)).map(n => `${dir}/${n}`);
  if (viejos.length) {
    await shell(ruta, serial, `rm -f ${viejos.map(q).join(' ')}`);
    await escanear(ruta, serial, viejos);
  }
  return viejos.length;
}

// archivos: [{ local, nombre }]
async function enviar(ruta, serial, archivos, dir, limpiar) {
  let r = await shell(ruta, serial, `mkdir -p ${q(dir)}`);
  if (!r.ok) throw new Error('No pude crear la carpeta en el celular: ' + r.error);
  const borrados = limpiar ? await vaciar(ruta, serial, dir) : 0;
  const subidos = [];
  for (const a of archivos) {
    const destino = `${dir}/${a.nombre}`;
    r = await ejecutar(ruta, ['-s', serial, 'push', a.local, destino], 300000);
    if (!r.ok) throw new Error(`Falló el envío de ${a.nombre}: ${r.error}`);
    subidos.push(destino);
  }
  if (subidos.length) await shell(ruta, serial, `touch ${subidos.map(q).join(' ')}`);
  await escanear(ruta, serial, subidos);
  return { enviados: subidos.length, borrados };
}

function reverse(ruta, serial, puerto) {
  return ejecutar(ruta, ['-s', serial, 'reverse', `tcp:${puerto}`, `tcp:${puerto}`], 15000);
}

function abrirUrl(ruta, serial, url) {
  return shell(ruta, serial, `am start -a android.intent.action.VIEW -d ${q(url)}`, 20000);
}

// ---------------------------------------------------------------- gestor de archivos
// Solo dentro de la memoria del usuario: nada de carpetas del sistema.
const RAIZ_CEL = '/sdcard';
function rutaSegura(p) {
  let s = String(p || RAIZ_CEL).replace(/\\/g, '/').replace(/\/+/g, '/');
  if (s.length > 1) s = s.replace(/\/$/, '');
  if (s.startsWith('/storage/emulated/0')) s = RAIZ_CEL + s.slice('/storage/emulated/0'.length);
  if (s.split('/').includes('..')) throw new Error('Ruta inválida');
  if (s !== RAIZ_CEL && !s.startsWith(RAIZ_CEL + '/')) throw new Error('Solo se puede usar la memoria del celular');
  return s;
}
const nombreSeguro = n => {
  const s = String(n || '').trim();
  if (!s || s === '.' || s === '..' || /[\/\\\0]/.test(s)) throw new Error('Nombre inválido');
  return s;
};
const esMedia = n => /\.(jpe?g|png|webp|gif|mp4|3gp|mov|webm)$/i.test(n);

async function listar(ruta, serial, dir) {
  dir = rutaSegura(dir);
  // stat de toybox: tipo|tamaño|fecha (epoch)|nombre. Los ocultos (.algo) no se muestran.
  const cmd = `cd ${q(dir)} || exit 3; for f in *; do [ -e "$f" ] && stat -c '%F|%s|%Y|%n' "$f"; done`;
  const r = await shell(ruta, serial, cmd, 30000);
  if (!r.ok && !r.salida.trim()) throw new Error(r.error || 'No pude leer esa carpeta');
  const items = [];
  for (const l of r.salida.split(/\r?\n/)) {
    const m = /^([^|]+)\|(\d+)\|(\d+)\|(.+)$/.exec(l.trim());
    if (!m) continue;
    const carpeta = /directory/.test(m[1]);
    items.push({ nombre: m[4], carpeta, tam: carpeta ? 0 : Number(m[2]), fecha: Number(m[3]) * 1000, ruta: `${dir}/${m[4]}` });
  }
  items.sort((a, b) => (b.carpeta - a.carpeta) || b.fecha - a.fecha);
  return { dir, items };
}

// Datos del celular para la ficha: modelo, Android, batería, espacio libre y WhatsApp.
async function info(ruta, serial) {
  const partes = [
    'getprop ro.product.manufacturer', 'getprop ro.product.model', 'getprop ro.build.version.release',
    'dumpsys battery', 'df /sdcard', 'pm list packages com.whatsapp',
  ];
  const r = await shell(ruta, serial, partes.map(c => `echo @@; ${c} 2>/dev/null`).join('; '), 20000);
  if (!r.ok && !r.salida) throw new Error(r.error || 'El celular no respondió');
  const [, fab = '', modelo = '', android = '', bat = '', df = '', pm = ''] = r.salida.split('@@').map(s => s.trim());
  const nivel = /level:\s*(\d+)/.exec(bat);
  const cargando = /(AC|USB|Wireless) powered:\s*true/i.test(bat);
  const filaDf = df.split(/\r?\n/).filter(l => l.trim() && !/^Filesystem/i.test(l)).pop() || '';
  const col = filaDf.trim().split(/\s+/);
  const total = Number(col[1]) * 1024, libre = Number(col[3]) * 1024;
  const paquetes = pm.split(/\r?\n/).map(s => s.replace(/^package:/, '').trim());
  return {
    fabricante: fab, modelo, android,
    bateria: nivel ? Number(nivel[1]) : null, cargando,
    libre: Number.isFinite(libre) ? libre : null, total: Number.isFinite(total) ? total : null,
    whatsapp: paquetes.includes('com.whatsapp'), business: paquetes.includes('com.whatsapp.w4b'),
  };
}

async function bajar(ruta, serial, remoto, local) {
  remoto = rutaSegura(remoto);
  const r = await ejecutar(ruta, ['-s', serial, 'pull', remoto, local], 300000);
  if (!r.ok) throw new Error('No pude bajar el archivo: ' + r.error);
}

async function subirA(ruta, serial, dir, local, nombre) {
  dir = rutaSegura(dir);
  const destino = `${dir}/${nombreSeguro(nombre)}`;
  const r = await ejecutar(ruta, ['-s', serial, 'push', local, destino], 300000);
  if (!r.ok) throw new Error('No pude subir el archivo: ' + r.error);
  if (esMedia(destino)) await escanear(ruta, serial, [destino]);
  return destino;
}

// Borra archivos, nunca carpetas.
async function borrar(ruta, serial, rutas) {
  const lista = rutas.map(rutaSegura).filter(p => p !== RAIZ_CEL);
  if (!lista.length) return 0;
  const r = await shell(ruta, serial, lista.map(p => `[ -f ${q(p)} ] && rm -f ${q(p)} && echo ok`).join('; '), 60000);
  const n = (r.salida.match(/^ok$/gm) || []).length;
  await escanear(ruta, serial, lista.filter(esMedia));
  return n;
}

async function crearCarpeta(ruta, serial, dir, nombre) {
  const destino = `${rutaSegura(dir)}/${nombreSeguro(nombre)}`;
  const r = await shell(ruta, serial, `mkdir -p ${q(destino)}`);
  if (!r.ok) throw new Error('No pude crear la carpeta: ' + r.error);
  return destino;
}

// Abre el menú Compartir de Android con una imagen que ya está en el celular.
// SIN PROBAR en un celular real: puede fallar el permiso del URI según la versión de Android.
async function compartir(ruta, serial, remoto) {
  remoto = rutaSegura(remoto);
  const real = '/storage/emulated/0' + remoto.slice(RAIZ_CEL.length);
  const donde = `_data='${real.replace(/'/g, "''")}'`;
  const r = await shell(ruta, serial, `content query --uri content://media/external/images/media --projection _id --where ${q(donde)}`, 20000);
  const m = /_id=(\d+)/.exec(r.salida);
  if (!m) throw new Error('El celular todavía no tiene esa imagen en la galería');
  const uri = `content://media/external/images/media/${m[1]}`;
  const tipo = /\.png$/i.test(remoto) ? 'image/png' : 'image/jpeg';
  const a = await shell(ruta, serial, `am start -a android.intent.action.SEND -t ${tipo} --eu android.intent.extra.STREAM ${q(uri)} --grant-read-uri-permission`, 20000);
  if (!a.ok || /Error|Exception/.test(a.salida)) throw new Error('No pude abrir Compartir: ' + (a.error || a.salida.trim()));
  return { uri };
}

// Aplicaciones que se pueden abrir en un celular desde NODO (Juan, 21/12: "si el botón de wsp debe ir a wsp…
// para qué necesitamos que el celular abra MP"). WhatsApp para las líneas; las billeteras para pagar retiros,
// mirar a nombre de quién está una cuenta y ver si entró una carga. `exactos` va primero; `buscar` encuentra el
// paquete instalado por una parte de su nombre (no hace falta saber el nombre exacto de cada app).
const APPS = {
  whatsapp: { nombre: 'WhatsApp', exactos: ['com.whatsapp', 'com.whatsapp.w4b'] },
  mercadopago: { nombre: 'Mercado Pago', exactos: ['com.mercadopago.wallet'], buscar: 'mercadopago' },
  uala: { nombre: 'Ualá', exactos: ['ar.com.bancar.uala'], buscar: 'uala' },
  brubank: { nombre: 'Brubank', buscar: 'brubank' },
  naranjax: { nombre: 'Naranja X', buscar: 'naranja' },
  prex: { nombre: 'Prex', buscar: 'prex' },
  lemon: { nombre: 'Lemon', buscar: 'lemoncash|lemon\\.' },
  personalpay: { nombre: 'Personal Pay', buscar: 'personalpay|personal\\.pay' },
  cuentadni: { nombre: 'Cuenta DNI', buscar: 'cuentadni' },
};
// "billetera": la primera billetera instalada, en este orden.
const BILLETERAS = ['mercadopago', 'uala', 'brubank', 'naranjax', 'prex', 'lemon', 'personalpay', 'cuentadni'];

// Comando de shell que abre la app y escribe el paquete que abrió. Todo sale de APPS: nada de lo que manda
// el operador entra en el comando.
function comandoAbrir(clave) {
  const claves = clave === 'billetera' ? BILLETERAS : [clave];
  const exactos = [], buscar = [];
  for (const k of claves) {
    const a = APPS[k];
    if (!a) continue;
    exactos.push(...(a.exactos || []));
    if (a.buscar) buscar.push(a.buscar);
  }
  if (!exactos.length && !buscar.length) return '';
  const lista = buscar.length
    ? `$(echo ${exactos.join(' ')}; pm list packages 2>/dev/null | sed 's/^package://' | grep -i -E '${buscar.join('|')}')`
    : exactos.join(' ');
  return `for p in ${lista}; do `
    + 'a=$(cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $p 2>/dev/null | tail -n 1); '
    + 'case "$a" in */*) am start -n "$a" >/dev/null 2>&1 && echo "$p" && exit 0;; esac; done; exit 1';
}

function appDePaquete(paquete) {
  for (const [k, a] of Object.entries(APPS)) {
    if ((a.exactos || []).includes(paquete)) return k;
    if (a.buscar && new RegExp(a.buscar, 'i').test(paquete)) return k;
  }
  return '';
}

// Abre la app en el celular con am start (≈0,2 s; monkey tardaba ≈2,5 s). Devuelve el paquete que abrió.
async function abrirApp(ruta, serial, clave) {
  const cmd = comandoAbrir(clave);
  if (!cmd) throw new Error('Esa aplicación no se puede abrir desde acá');
  const r = await shell(ruta, serial, cmd, 20000);
  const paquete = r.salida.trim().split(/\s+/).pop() || '';
  if (!r.ok || !/^[A-Za-z0-9_.]+$/.test(paquete) || !paquete.includes('.')) {
    throw new Error(clave === 'billetera' ? 'Este celular no tiene ninguna billetera instalada' : `Este celular no tiene ${APPS[clave].nombre}`);
  }
  const k = appDePaquete(paquete);
  return { paquete, app: k, nombre: (APPS[k] && APPS[k].nombre) || paquete };
}

async function abrirWhatsapp(ruta, serial) {
  return (await abrirApp(ruta, serial, 'whatsapp')).paquete;
}

module.exports = {
  APPS, comandoAbrir, abrirApp, abrirWhatsapp,
  encontrar, olvidar, dispositivos, enviar, vaciar, reverse, abrirUrl, ejecutar,
  rutaSegura, listar, info, bajar, subirA, borrar, crearCarpeta, compartir,
};
