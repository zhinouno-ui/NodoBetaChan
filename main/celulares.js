'use strict';

// ── CELULARES DE LA OFICINA · VENTANA APARTE ─────────────────────────────────────────────────
//
// Juan, 30/11 y 4/12: los celulares están conectados a la PC del encargado, que corre "NODO Celulares"
// y da un enlace. NODO operativo abre ese enlace en una ventana aparte, no adentro del panel ("si llega
// otra solicitud hay que cambiar hacia esa pantalla"), y cada celular abre en su propia ventana.
//
// NODO es cliente remoto: guarda un enlace directo por código de oficina. ADB y los teléfonos viven en la
// PC encargada. El enlace y sus claves quedan en main y en la sesión aislada de celulares.
// Abre dos clases de enlace:
//   · NODO Celulares (puerto 8790) con el enlace de la oficina (?p=&k=): pantallas y Estados de WhatsApp.
//   · El "Teléfonos" de la PC de la encargada (puerto 8000), que ya tiene todos los celulares cargados. Del 21 al
//     26/12 NODO lo rechazó; fue un error: lo que estaba mal (Ctrl hacía zoom, no se podía copiar) se arregla del
//     lado de NODO (celulares-telefonos.js y su preload). No tiene clave por oficina ni Estados: los Estados los pone
//     NODO en la misma ventana (Juan, 29/12; celulares-estados.js).
const PARTICION = 'persist:nodo-celulares';
const crypto = require('crypto');
function particionDeOficina(pcCodigo) {
  const codigo = String(pcCodigo || '').trim().toUpperCase() || 'sin-oficina';
  const id = crypto.createHash('sha256').update(codigo).digest('hex').slice(0, 24);
  return `${PARTICION}-${id}`;
}
const path = require('path');
const fs = require('fs');
const tailscale = require('./celulares-tailscale');
const telefonos = require('./celulares-telefonos');

function enlaceSeguro(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if ((u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password) return u.toString();
  } catch (_) {}
  return null;
}

function mismoOrigen(url, origen) {
  try { return new URL(url).origin === origen; } catch (_) { return false; }
}

// Lo que ve el operador si la PC del encargado no responde: castellano y nada técnico.
const paginaAviso = (texto) => 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<!doctype html><meta charset="utf-8"><title>Celulares</title>'
  + '<body style="margin:0;display:grid;place-items:center;height:100vh;background:#0b1210;color:#d1e7dd;font:15px system-ui,sans-serif">'
  + '<div style="max-width:380px;text-align:center;line-height:1.5"><div style="font-size:40px">📱</div>'
  + '<p style="font-weight:700;font-size:17px;margin:8px 0">No se pudo llegar a los celulares</p>'
  + '<p style="color:#8fb3a3;margin:0">' + texto + '</p></div></body>');
const PAGINA_SIN_RESPUESTA = paginaAviso('Pedile a la encargada el enlace actualizado y pegalo en NODO para volver a conectar.');
const PAGINA_REINTENTANDO = paginaAviso('Fijate que la PC de los celulares esté prendida. Se vuelve a conectar solo.');

// ── Qué celular y qué app abrir desde NODO (Juan, 21/12) ─────────────────────────────────────────────
// Los celulares de la oficina se usan para: pagar un retiro desde la billetera (Mercado Pago, Ualá…), mirar a
// nombre de quién está una cuenta de cobro, ver si entró una carga, y las líneas de WhatsApp. NODO abre el
// celular que corresponde con la app ya abierta.
function normalizarNombre(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}
// Palabras que no identifican a la persona de la billetera ("DEMONTE MP" → DEMONTE).
const PALABRAS_GENERICAS = new Set(['MP', 'MERCADO', 'PAGO', 'MERCADOPAGO', 'UALA', 'BILLETERA', 'BILLE', 'BIL', 'CUENTA', 'BRUBANK',
  'NARANJA', 'NARANJAX', 'NJX', 'PREX', 'LEMON', 'PERSONAL', 'PAY', 'PPAY', 'DNI', 'CEL', 'CELULAR', 'SOPORTE', 'PRINCIPAL', 'LINEA']);
function palabrasClave(t) {
  return normalizarNombre(t).split(' ').map(p => p.replace(/\d+$/, '').replace(/^([A-Z]{4,})MP$/, '$1')).filter(p => p.length >= 3 && !PALABRAS_GENERICAS.has(p));
}
function appDeBilletera(nombre) {
  const n = ' ' + normalizarNombre(nombre) + ' ';
  if (/ UALA /.test(n)) return 'uala';
  if (/ (MP|MERCADO ?PAGO) |[A-Z]{4}MP /.test(n)) return 'mercadopago';
  if (/BRUBANK/.test(n)) return 'brubank';
  if (/NARANJA| N(J)?X /.test(n)) return 'naranjax';
  if (/ PREX /.test(n)) return 'prex';
  if (/ LEMON /.test(n)) return 'lemon';
  if (/PERSONAL ?PAY| PP(AY)? /.test(n)) return 'personalpay';
  if (/CUENTA ?DNI/.test(n)) return 'cuentadni';
  return 'billetera';
}
const NOMBRE_APP = { whatsapp: 'WhatsApp', mercadopago: 'Mercado Pago', uala: 'Ualá', brubank: 'Brubank', naranjax: 'Naranja X', prex: 'Prex', lemon: 'Lemon', personalpay: 'Personal Pay', cuentadni: 'Cuenta DNI', billetera: 'la billetera' };
// Las billeteras de la oficina, como están en Chunior (Juan, 29/12: "identificar las billeteras con sus cuentas de chunior
// para saber cuál corresponde abrir"). El panel manda nombre, titular y alias; antes mandaba sólo los nombres.
function limpiarBilleteras(lista) {
  const t = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n), ya = new Set();
  return (Array.isArray(lista) ? lista : []).slice(0, 80).map(b => (b && typeof b === 'object'
    ? { nombre: t(b.nombre, 80), chunior: t(b.chunior, 80), titular: t(b.titular, 80), alias: t(b.alias, 80), portal: b.portal === true } : { nombre: t(b, 80), chunior: '', titular: '', alias: '', portal: false }))
    .filter(b => { const n = normalizarNombre(b.nombre); if (!n || ya.has(n)) return false; ya.add(n); return true; });
}
// Cuentas internas de Chunior: no están en ningún celular. Nombres vistos en las 14 oficinas el 29/12.
const CUENTA_INTERNA = /ERROR|GASTO|^PROMO|^BON(O|US)|^REFERID|^RECUPER|^BANCO$/;
const esBilletera = (nombre) => { const n = normalizarNombre(nombre); return !!n && !CUENTA_INTERNA.test(n); };
// "SOPORTE3" y "SOPORTE 3" son el mismo celular.
const separado = (t) => normalizarNombre(t).replace(/([A-Z])(?=\d)/g, '$1 ').replace(/(\d)(?=[A-Z])/g, '$1 ');
// El nombre de la billetera ya dice en qué celular está: "PAREDES UALA (SOPORTE 3)" → SOPORTE 3.
function celularNombrado(lista, nombre) {
  const dicho = ' ' + separado(nombre) + ' ';
  const hay = lista.map(c => ({ c, n: separado(c.nombre) })).filter(x => x.n.length >= 4 && dicho.includes(' ' + x.n + ' ')).sort((a, b) => b.n.length - a.n.length);
  return hay.length && (hay.length === 1 || hay[1].n.length < hay[0].n.length) ? hay[0].c : null;
}
function candidatosPara(lista, tipo) {
  const marca = tipo === 'linea' ? 'principal' : 'billetera';
  const marcados = lista.filter(c => String(c.marca || '').includes(marca));
  return marcados.length ? marcados : lista;
}
// El celular de esa línea o billetera, si se sabe sin preguntar. null = que elija el operador (una vez).
function celularPara(lista, objetivo, recordado) {
  if (recordado) { const r = lista.find(c => c.serial === recordado); if (r) return r; }
  const candidatos = candidatosPara(lista, objetivo.tipo);
  if (objetivo.tipo === 'linea') {
    const n = normalizarNombre(objetivo.nombre);
    const iguales = lista.filter(c => normalizarNombre(c.nombre) === n);
    return iguales.length === 1 ? iguales[0] : null;
  }
  const nombrado = celularNombrado(lista, objetivo.nombre);
  if (nombrado) return nombrado;
  const claves = palabrasClave(objetivo.nombre);
  const coinciden = claves.length ? candidatos.filter(c => palabrasClave(c.nombre).some(p => claves.includes(p))) : [];
  if (coinciden.length === 1) return coinciden[0];
  // Sin coincidencia de nombre no se adivina: abrir la billetera equivocada es pagar desde otra cuenta. Sólo si
  // la oficina tiene un único celular.
  if (!coinciden.length && lista.length === 1) return lista[0];
  return null;
}
// Cuántos celulares de una PC llevan el nombre de una billetera de la oficina ("DEMONTE1" ↔ "DEMONTE MP"). Sirve
// para saber de quién es una PC encontrada por Tailscale. Las líneas no cuentan: PRINCIPAL 1 hay en todas.
const PALABRAS_DE_TODAS = new Set(['ERROR', 'PROMOS', 'PROMO', 'REFERIDOS', 'RECUPERADOS', 'DERIVACION', 'MOTO', 'MOTOROLA', 'SAMSUNG', 'XIAOMI', 'REDMI', 'GALAXY']);
function coincidenConBilleteras(celulares, billeteras) {
  const claves = new Set(limpiarBilleteras(billeteras).flatMap(b => palabrasClave(b.nombre)).filter(p => !PALABRAS_DE_TODAS.has(p)));
  return celulares.filter(c => !/^(PRINCIPAL|SOP)/.test(normalizarNombre(c.nombre)) && palabrasClave(c.nombre).some(p => claves.has(p))).length;
}
// Corre en la página de NODO Celulares. Si es una versión anterior a la 0.1.7 (sin abrirEnCelular), abre la
// pantalla y, para WhatsApp, usa la llamada vieja.
const ABRIR_EN_PAGINA = `(function (s, a) {
  if (typeof abrirEnCelular === 'function') return abrirEnCelular(s, a);
  verPantalla(s);
  if (a === 'whatsapp') return pedir('/api/whatsapp', { serial: s }).then(function () { return { ok: true }; }, function (e) { return { ok: false, error: e.message }; });
  return { ok: true, viejo: true };
})`;

function createCelularesService({
  BrowserWindow, ipcMain, env = process.env, fetch = globalThis.fetch, icon,
  userDataPath = path.join(env.LOCALAPPDATA || env.APPDATA || process.cwd(), 'NODO'),
  onServidorCaido = () => {},
  esperaPagina = 10000,
  descubrirTailscale = (o) => tailscale.descubrir(o),
  leerTelefonos = telefonos.leerLista,
  copiarEnLaPc = null,
  areaUtil = () => null,
  estados = null
}) {
  let win = null;
  let oficinaAbierta = '';
  let enlaceAbierto = '';
  const ARCH_ENLACES = path.join(userDataPath, 'celulares-oficinas.json');
  let enlacesOficinas = {};
  try {
    const guardados = JSON.parse(fs.readFileSync(ARCH_ENLACES, 'utf8'));
    if (guardados && typeof guardados === 'object' && !Array.isArray(guardados)) enlacesOficinas = guardados;
  } catch (_) {}
  let vigilar = null;
  let fallosVigilar = 0;
  let avisandoCaida = false;
  // Ventanas sobre el "Teléfonos": qué puede pedir cada una (WeakMap: se va con la ventana) y las de cada celular.
  const permisos = new WeakMap();
  const pantallas = new Map();
  const propuestas = new Map();
  let caidasEstados = [];
  const deChunior = new Map(); // las billeteras de cada oficina, las últimas que mandó el panel
  const anotarBilleteras = (pcCodigo, lista) => { const l = limpiarBilleteras(lista); if (l.length) deChunior.set(String(pcCodigo || '').trim().toUpperCase(), l); };
  let muestra = ''; // de dónde sale lo que muestra la ventana: los Estados de esta PC o el servidor de los celulares

  async function pedir(url, espera = 6000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), espera);
    try {
      const resp = await fetch(url, { signal: controller.signal, redirect: 'manual' });
      let texto = '';
      if (resp.status === 200 || resp.status === 401) {
        try { texto = typeof resp.text === 'function' ? String(await resp.text()).slice(0, 256 * 1024) : ''; } catch (_) {}
      } else {
        try { if (resp.body && typeof resp.body.cancel === 'function') await resp.body.cancel(); } catch (_) {}
      }
      return { status: Number(resp.status) || 0, headers: resp.headers, texto };
    } catch (_) {
      return { status: 0, headers: null, texto: '' };
    } finally {
      clearTimeout(timeout);
    }
  }
  // El portero de NODO Celulares contesta así cuando falta la clave de la oficina o ya no sirve.
  const esPortero = (r) => r.status === 401 && /enlace nuevo al encargado/i.test(r.texto);

  // Qué es el enlace:
  //   'nodo'          NODO Celulares con el enlace de una oficina (?p=&k=) válido, o NODO Celulares en esta
  //                   misma PC (127.0.0.1, el encargado mirando los suyos)
  //   'general'       enlace general del encargado (?k= sin oficina): muestra todos los celulares, no se usa
  //   'vencido'       NODO Celulares, pero esa clave de oficina cambió o se borró
  //   'sin-oficina'   NODO Celulares, pero al enlace le falta la parte de la oficina
  //   'telefonos'     el "Teléfonos" de la PC de la encargada (puerto 8000)
  //   'otra-cosa'     contesta, pero ahí no hay celulares
  //   'sin-respuesta' no contesta
  async function tipoDeServidor(enlace, espera = 6000) {
    let u;
    try { u = new URL(enlace); } catch (_) { return 'sin-respuesta'; }
    const esPerfil = u.searchParams.has('p') && u.searchParams.has('k');
    const esGeneral = !esPerfil && u.searchParams.has('k');
    if (!esPerfil && !esGeneral) {
      const r = await pedir(u.origin + '/api/celulares', espera);
      if (!r.status || r.status >= 500) return 'sin-respuesta';
      if (r.status === 200) {
        try { const d = JSON.parse(r.texto); if (d && Array.isArray(d.celulares)) return 'nodo'; } catch (_) {}
      }
      if (esPortero(r)) return 'sin-oficina';
      if (await leerTelefonos(enlace, { espera })) return 'telefonos';
      const pagina = await pedir(telefonos.enlaceBase(enlace) || enlace, espera);
      return telefonos.esPagina(pagina.texto) ? 'telefonos' : 'otra-cosa';
    }
    const r = await pedir(enlace, espera);
    if (!r.status || r.status >= 500) return 'sin-respuesta';
    if (esPortero(r)) return 'vencido';
    if (r.status >= 300 && r.status < 400 && r.headers) {
      let mismaOrigen = false;
      try { mismaOrigen = new URL(r.headers.get('location') || '', enlace).origin === u.origin; } catch (_) {}
      const cookies = typeof r.headers.getSetCookie === 'function'
        ? r.headers.getSetCookie().join('\n')
        : String(r.headers.get('set-cookie') || '');
      if (mismaOrigen && esPerfil && /ncp_mode=perfil(?:;|,|\s|$)/i.test(cookies)) return 'nodo';
      if (mismaOrigen && esGeneral && /nc_mode=global(?:;|,|\s|$)/i.test(cookies)) return 'general';
    }
    return 'otra-cosa';
  }
  // Para el panel: por qué no sirve un enlace pegado.
  const MOTIVO_DE_TIPO = { general: 'enlace-general', vencido: 'enlace-vencido', 'sin-oficina': 'enlace-sin-oficina', 'otra-cosa': 'enlace-otra-cosa', 'sin-respuesta': 'sin-respuesta' };

  async function consultar(pcCodigo) {
    const url = String(env.SUPABASE_URL || '').replace(/\/$/, '');
    const anon = env.SUPABASE_ANON_KEY || env.SUPABASE_KEY || '';
    const secret = env.PANEL_DATA_SECRET;
    const pc = String(pcCodigo || env.PC_CODIGO || '').trim();
    if (!secret) return { ok: false, motivo: 'sin-secret' };
    if (!url || !anon || !pc) return { ok: false, motivo: 'config' };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(`${url}/rest/v1/rpc/panel_get_celulares`, {
        method: 'POST',
        headers: { apikey: anon, Authorization: 'Bearer ' + anon, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_secret: secret, p_pc_codigo: pc }),
        signal: controller.signal
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || data.ok !== true) return { ok: false, motivo: 'consulta' };
      const enlace = data.habilitado === true ? enlaceSeguro(data.enlace) : null;
      // apagado: la oficina tiene fila y la apagaron (admin_set_celulares o la tabla celulares_oficinas).
      const apagado = data.apagado === true;
      return enlace ? { ok: true, habilitado: true, enlace, apagado: false } : { ok: true, habilitado: false, apagado };
    } catch (e) {
      return { ok: false, motivo: (e && e.name === 'AbortError') ? 'tiempo' : 'consulta' };
    } finally {
      clearTimeout(timeout);
    }
  }

  function enlaceGuardado(pcCodigo) {
    return enlaceSeguro(enlacesOficinas[String(pcCodigo || '').trim().toUpperCase()]);
  }

  function escribirEnlaces(proximo) {
    fs.mkdirSync(userDataPath, { recursive: true });
    const temporal = ARCH_ENLACES + '.tmp';
    fs.writeFileSync(temporal, JSON.stringify(proximo, null, 2), { mode: 0o600 });
    fs.renameSync(temporal, ARCH_ENLACES);
    enlacesOficinas = proximo;
  }

  // Oficinas donde el operador desconectó el enlace: NODO no vuelve a conectarse solo por Tailscale hasta
  // que peguen uno (si no, "desconectar" volvía a abrir la misma PC al toque siguiente).
  function sinBusquedaAuto(pc) {
    const m = enlacesOficinas._sinBusquedaAuto;
    return !!(m && typeof m === 'object' && m[pc]);
  }

  function guardarEnlace(pcCodigo, enlace) {
    const pc = String(pcCodigo || '').trim().toUpperCase();
    if (!pc || pc.length > 32 || pc.startsWith('_')) return false;
    const sinAuto = { ...(enlacesOficinas._sinBusquedaAuto || {}) };
    delete sinAuto[pc];
    escribirEnlaces({ ...enlacesOficinas, [pc]: enlace, _sinBusquedaAuto: sinAuto });
    return true;
  }

  // Desconectar (Juan, 21/12): NODO olvida el enlace de esa oficina y cierra su ventana de celulares.
  function olvidarEnlace(pcCodigo) {
    const pc = String(pcCodigo || '').trim().toUpperCase();
    if (!pc || pc.length > 32 || pc.startsWith('_')) return false;
    const proximo = { ...enlacesOficinas };
    delete proximo[pc];
    proximo._sinBusquedaAuto = { ...(enlacesOficinas._sinBusquedaAuto || {}), [pc]: true };
    escribirEnlaces(proximo);
    if (win && !win.isDestroyed() && oficinaAbierta === pc) {
      detenerVigilancia();
      try { win.destroy(); } catch (_) {}
      win = null; enlaceAbierto = ''; oficinaAbierta = '';
    }
    cerrarPantallas(pc);
    return true;
  }

  // La encargada asigna la PC de celulares de cada oficina en el servidor (celulares_oficinas.enlace). Puede
  // escribir el nombre de la máquina de Tailscale en vez de la IP (http://desktop-abc123e/): NODO lo busca
  // entre las PCs de Tailscale de esta PC y usa su IP; sin puerto, usa el de NODO Celulares (8790).
  async function enlaceAsignado(enlace) {
    let u;
    try { u = new URL(enlace); } catch (_) { return { enlace }; }
    const host = u.hostname.toLowerCase();
    if (!host || host.includes('.') || host.includes(':') || host.startsWith('[') || host === 'localhost') return { enlace };
    const red = await descubrirTailscale({ env }).catch(() => null);
    const todas = red && red.disponible === true ? [...(red.puertas || []), ...(red.otras || [])] : [];
    const pc = todas.find(p => String(p.nombre || '').toLowerCase() === host
      || String(p.dns || '').split('.')[0].toLowerCase() === host);
    if (!pc) return { enlace, sinPc: true };
    u.hostname = pc.ip;
    if (!u.port) u.port = String(pc.puerto || 8790);
    return { enlace: u.toString() };
  }

  // Celular elegido por el operador para una billetera o una línea, por oficina (se pregunta una sola vez).
  const ARCH_ELEGIDOS = path.join(userDataPath, 'celulares-elegidos.json');
  let elegidos = {};
  try {
    const e = JSON.parse(fs.readFileSync(ARCH_ELEGIDOS, 'utf8'));
    if (e && typeof e === 'object' && !Array.isArray(e)) elegidos = e;
  } catch (_) {}
  function recordado(pc, clave) {
    const m = elegidos[pc];
    return m && typeof m === 'object' && typeof m[clave] === 'string' ? m[clave] : '';
  }
  function recordar(pc, clave, valor) {
    const proximo = { ...elegidos, [pc]: { ...(elegidos[pc] || {}), [clave]: valor } };
    try {
      fs.mkdirSync(userDataPath, { recursive: true });
      fs.writeFileSync(ARCH_ELEGIDOS + '.tmp', JSON.stringify(proximo, null, 2), { mode: 0o600 });
      fs.renameSync(ARCH_ELEGIDOS + '.tmp', ARCH_ELEGIDOS);
    } catch (_) {}
    elegidos = proximo;
  }
  // El "Teléfonos" no sabe de oficinas: si en esa PC hay celulares de otra, se elige una vez cuáles se ven acá.
  function deLaOficina(pc, lista) {
    const suyos = elegidos[pc] && Array.isArray(elegidos[pc]._visibles) ? elegidos[pc]._visibles : null;
    const quedan = suyos ? lista.filter(c => suyos.includes(c.serial)) : [];
    return quedan.length ? quedan : lista;
  }

  // La ventana de la oficina hace de puente: tiene la sesión del enlace y la página de NODO Celulares, que sabe
  // abrir la pantalla de un celular y pedirle una app. Si no estaba abierta, se abre escondida.
  async function puente(pc, enlace) {
    const origen = new URL(enlace).origin;
    if (!(win && !win.isDestroyed() && oficinaAbierta === pc && mismoOrigen(enlaceAbierto, origen))) {
      abrirVentana(enlace, pc, { mostrar: false });
    }
    const ventana = win;
    const hasta = Date.now() + esperaPagina;
    while (ventana && !ventana.isDestroyed() && Date.now() < hasta) {
      try {
        const lista = await ventana.webContents.executeJavaScript("typeof verPantalla === 'function' && typeof pedir === 'function' && document.readyState === 'complete'");
        if (lista === true) return ventana.webContents;
      } catch (_) {}
      await new Promise(r => setTimeout(r, 250));
    }
    return null;
  }

  // Una billetera puede venir con el nombre de NODO o con el de Chunior: es la misma.
  function comoSeLlama(pc, nombre) {
    const n = normalizarNombre(nombre), b = (deChunior.get(pc) || []).find(x => normalizarNombre(x.nombre) === n || normalizarNombre(x.chunior) === n);
    return b ? b.nombre : nombre;
  }
  // En qué celular está cada billetera de la oficina: el que se eligió o el que se sabe por el nombre. Las que no tienen quedan
  // para elegirlo (lo usa la ventana de Celulares).
  function billeterasEnCelulares(pc, lista) {
    return (deChunior.get(pc) || []).filter(b => esBilletera(b.nombre)).map(b => {
      const elegida = recordado(pc, 'billetera:' + normalizarNombre(b.nombre)), cel = celularPara(lista, { tipo: 'billetera', nombre: b.nombre }, elegida), app = appDeBilletera(b.nombre);
      return { nombre: b.nombre, titular: b.titular, alias: b.alias, portal: b.portal, app: app === 'billetera' ? '' : NOMBRE_APP[app], serial: cel ? cel.serial : '', elegida: !!(cel && cel.serial === elegida) };
    });
  }

  // El celular de esa billetera o línea: el que eligió el operador, el recordado o el que se sabe por el nombre.
  // Si no se sabe, → { respuesta } con las opciones para preguntarle.
  function elegirCelular(pc, lista, { tipo, nombre }, { serial, elegir }) {
    const clave = tipo + ':' + normalizarNombre(tipo === 'billetera' ? comoSeLlama(pc, nombre) : nombre);
    let cel = null;
    if (serial) {
      cel = lista.find(c => c.serial === String(serial)) || null;
      if (cel) recordar(pc, clave, cel.serial);
    } else if (!elegir) {
      cel = celularPara(lista, { tipo, nombre }, recordado(pc, clave));
    }
    if (!cel) {
      const opciones = (tipo === 'linea' ? lista : candidatosPara(lista, tipo)).map(c => ({ serial: c.serial, nombre: c.nombre, conectado: c.conectado }));
      return { respuesta: { ok: false, motivo: 'elegir', opciones } };
    }
    return cel.conectado ? { cel } : { respuesta: { ok: false, motivo: 'celular-desconectado', celular: cel.nombre } };
  }

  async function abrirEn(pcCodigo, objetivo = {}, { serial = '', elegir = false, billeteras = [] } = {}) {
    const pc = String(pcCodigo || '').trim().toUpperCase();
    const tipo = objetivo.tipo === 'linea' ? 'linea' : 'billetera';
    const nombre = String(objetivo.nombre || '').trim().slice(0, 80);
    if (!pc) return { ok: false, motivo: 'sin-oficina' };
    anotarBilleteras(pc, billeteras);
    const app = tipo === 'linea' ? 'whatsapp' : appDeBilletera(nombre);
    const r = await resolver(pc, billeteras);
    if (r.tipo === 'telefonos') {
      // Por ese enlace se llega a la pantalla del celular; la app la abre el operador.
      const suyos = deLaOficina(pc, (await leerTelefonos(r.enlace)) || []);
      if (!suyos.length) return { ok: false, motivo: 'sin-celulares' };
      const { cel, respuesta } = elegirCelular(pc, suyos, { tipo, nombre }, { serial, elegir });
      if (respuesta) return respuesta;
      abrirPantalla(pc, r.enlace, cel);
      return { ok: true, celular: cel.nombre, app: NOMBRE_APP[app] || '', aMano: true };
    }
    if (r.tipo !== 'nodo') return { ok: false, motivo: r.motivo || 'sin-enlace', tailscale: r.tailscale || null, desconectado: r.desconectado === true || undefined };
    const wc = await puente(pc, r.enlace);
    if (!wc) return { ok: false, motivo: 'sin-pagina' };
    let datos = null;
    try { datos = await wc.executeJavaScript("pedir('/api/celulares')"); } catch (_) {}
    const lista = (datos && Array.isArray(datos.celulares) ? datos.celulares : []).map(c => ({
      serial: String(c.serial || ''), nombre: String(c.nombre || c.modelo || c.serial || '').slice(0, 60),
      marca: String(c.marca || ''), conectado: c.conectado === true,
    })).filter(c => c.serial);
    if (!lista.length) return { ok: false, motivo: 'sin-celulares' };
    const { cel, respuesta } = elegirCelular(pc, lista, { tipo, nombre }, { serial, elegir });
    if (respuesta) return respuesta;
    let res = null;
    try { res = await wc.executeJavaScript(`${ABRIR_EN_PAGINA}(${JSON.stringify(cel.serial)}, ${JSON.stringify(app)})`, true); } catch (_) {}
    if (res && res.ok) return { ok: true, celular: cel.nombre, app: String(res.nombre || NOMBRE_APP[app] || ''), sinApp: res.viejo === true || undefined };
    return { ok: false, motivo: 'app', celular: cel.nombre, error: String((res && res.error) || 'No se pudo abrir la aplicación en el celular').slice(0, 160) };
  }

  // Orden (Juan, 21/12):
  // 1. Servidor (fila de celulares_oficinas). Apagada → no abre. Con enlace → es el de esta oficina y es el
  //    ÚNICO que se usa: si no contesta, se avisa y no se busca otro, para no terminar en otra oficina.
  // 2. Enlace guardado en esta PC (pegado al tocar 📱 o con clic derecho). Sólo se olvida si es de NODO Celulares
  //    y la clave de la oficina cambió.
  // 3. Sin enlace: se busca por Tailscale una PC con el "Teléfonos". Se usa sola si dos o más celulares llevan el
  //    nombre de billeteras de esta oficina; si no alcanza para estar seguro, NODO pregunta una vez mostrando los
  //    nombres de los celulares. Con varias PCs y ninguna reconocible no se elige: nunca se ofrece la de otra oficina.
  async function resolver(pcCodigo, billeteras = []) {
    const pc = String(pcCodigo || '').trim().toUpperCase();
    const supa = await consultar(pcCodigo).catch(() => ({ ok: false, motivo: 'consulta' }));
    if (supa.ok && supa.apagado) return { tipo: 'nada', motivo: 'apagado-admin' };
    if (supa.ok && supa.habilitado) {
      const asignado = await enlaceAsignado(supa.enlace);
      const tipo = asignado.sinPc ? 'sin-respuesta' : await tipoDeServidor(asignado.enlace);
      if (tipo === 'nodo') return { tipo, enlace: asignado.enlace, desdeAdmin: true };
      if (tipo === 'telefonos') return { tipo, enlace: telefonos.enlaceBase(asignado.enlace), desdeAdmin: true };
      return { tipo: 'nada', motivo: tipo === 'sin-respuesta' ? 'asignada-sin-respuesta' : 'asignada-no-sirve' };
    }
    let motivo = 'sin-enlace';
    const guardado = enlaceGuardado(pcCodigo);
    if (guardado) {
      const tipo = await tipoDeServidor(guardado);
      if (tipo === 'nodo') return { tipo, enlace: guardado };
      if (tipo === 'telefonos') return { tipo, enlace: telefonos.enlaceBase(guardado) };
      if (tipo === 'sin-respuesta' || tipo === 'otra-cosa') return { tipo: 'nada', motivo: 'sin-respuesta' };
      // La clave de la oficina cambió en NODO Celulares: ese enlace no sirve más.
      try { const proximo = { ...enlacesOficinas }; delete proximo[pc]; escribirEnlaces(proximo); } catch (_) {}
      motivo = 'enlace-vencido';
    }
    if (sinBusquedaAuto(pc) && motivo === 'sin-enlace') return { tipo: 'nada', motivo, desconectado: true };
    const red = await descubrirTailscale({ env }).catch(() => ({ instalado: false, disponible: false, puertas: [], otras: [] }));
    const conectado = red.disponible === true;
    const pcs = conectado ? [...(red.puertas || []), ...(red.otras || []).slice(0, 20)] : [];
    const [tipos, listas] = await Promise.all([
      Promise.all(pcs.map(p => tipoDeServidor(p.enlace, 3000))),
      motivo === 'sin-enlace' ? Promise.all(pcs.map(p => leerTelefonos(`http://${p.ip}:${telefonos.PUERTO}/`, { espera: 4000 }))) : [],
    ]);
    const halladas = pcs.map((p, i) => ({ enlace: `http://${p.ip}:${telefonos.PUERTO}/`, celulares: listas[i] || [] }))
      .filter(h => h.celulares.length)
      .map(h => ({ ...h, puntos: coincidenConBilleteras(h.celulares, billeteras) }))
      .sort((a, b) => b.puntos - a.puntos);
    const [mejor, segunda] = halladas;
    if (mejor && (!segunda || mejor.puntos > segunda.puntos)) {
      if (mejor.puntos >= 2) {
        try { guardarEnlace(pc, mejor.enlace); } catch (_) {}
        return { tipo: 'telefonos', enlace: mejor.enlace };
      }
      propuestas.set(pc, mejor.enlace);
      return { tipo: 'nada', motivo: 'confirmar', celulares: mejor.celulares.map(c => c.nombre).slice(0, 40) };
    }
    const tailscale = {
      instalado: red.instalado !== false,
      disponible: conectado,
      estado: String(red.estado || '').slice(0, 60),
      pcs: pcs.length,
      conNodo: tipos.filter(t => t === 'sin-oficina' || t === 'nodo').length,
      conCelulares: halladas.length,
    };
    return { tipo: 'nada', motivo, tailscale };
  }

  async function enlaceResponde(enlace, espera = 6000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), espera);
    try {
      const resp = await fetch(enlace, { signal: controller.signal, redirect: 'manual' });
      try { if (resp.body && typeof resp.body.cancel === 'function') await resp.body.cancel(); } catch (_) {}
      // Contesta = la PC está prendida y el servidor anda (aunque pida clave o redirija).
      return resp.status > 0 && resp.status < 500;
    } catch (_) { return false; }
    finally { clearTimeout(timeout); }
  }

  function detenerVigilancia() {
    if (vigilar) clearInterval(vigilar);
    vigilar = null;
    fallosVigilar = 0;
    avisandoCaida = false;
  }

  function vigilarEnlace(pcCodigo, enlace) {
    detenerVigilancia();
    vigilar = setInterval(async () => {
      if (!win || win.isDestroyed() || enlace !== enlaceAbierto) return detenerVigilancia();
      if (await enlaceResponde(enlace)) { fallosVigilar = 0; return; }
      fallosVigilar += 1;
      if (fallosVigilar < 3 || avisandoCaida) return;
      avisandoCaida = true;
      detenerVigilancia();
      if (win && !win.isDestroyed()) win.loadURL(PAGINA_SIN_RESPUESTA).catch(() => {});
      try { onServidorCaido(String(pcCodigo || '').trim().toUpperCase()); } catch (_) {}
    }, 10000);
    if (vigilar && typeof vigilar.unref === 'function') vigilar.unref();
  }

  // Las ventanas de cada celular: del mismo servidor y nada más. Ni navegan afuera ni abren otras.
  function encerrar(contenido, origen) {
    contenido.on('will-navigate', (e, url) => { if (!mismoOrigen(url, origen)) e.preventDefault(); });
  }

  // Medidas que entren en pantallas chicas (1366 × 768) y, para los celulares, uno al lado del otro desde la
  // derecha en vez de todos encimados.
  function medidas(ancho, alto) {
    const a = areaUtil() || null;
    return a && a.height ? { width: Math.min(ancho, a.width), height: Math.min(alto, a.height) } : { width: ancho, height: alto };
  }
  // Con los Estados, la ventana va a la izquierda y deja a la derecha el lugar de un celular: se publica mirando los dos.
  function lugarConEstados() {
    const a = areaUtil() || null;
    if (!a || !a.height || a.width < 1200) return medidas(980, 760);
    return { x: a.x || 0, y: a.y || 0, width: Math.min(1120, a.width - (a.height < 860 ? 390 : 440)), height: Math.min(900, a.height) };
  }
  function lugarDeCelular(numero) {
    const a = areaUtil() || null, m = medidas(440, 900);
    if (!a || !a.height) return m;
    const width = m.height < 860 ? 390 : m.width, porFila = Math.max(1, Math.floor(a.width / width));
    return { width, height: m.height, x: (a.x || 0) + a.width - width * ((numero % porFila) + 1), y: (a.y || 0) + Math.round((a.height - m.height) / 2) };
  }

  // Si la PC de los celulares no contesta, la ventana lo dice y vuelve a probar sola hasta que conteste.
  function insistir(ventana, url) {
    ventana.webContents.on('did-fail-load', (_e, codigo, _desc, cual, principal) => {
      if (!principal || codigo === -3 || String(cual || '').startsWith('data:')) return;
      ventana.loadURL(PAGINA_REINTENTANDO).catch(() => {});
      const t = setTimeout(() => { if (!ventana.isDestroyed()) ventana.loadURL(url).catch(() => {}); }, 5000);
      if (t && typeof t.unref === 'function') t.unref();
    });
  }

  const preferencias = (pc, preload, mas) => ({ partition: particionDeOficina(pc), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, ...(preload ? { preload } : {}), ...mas });
  const PRELOAD_TELEFONOS = path.join(__dirname, 'celulares-telefonos-preload.js');

  // Un celular del "Teléfonos" en su ventana, una por celular. Se queda aunque se cierre la lista. → true si es nueva.
  function abrirPantalla(pc, enlace, cel) {
    const clave = pc + '|' + cel.serial;
    const abierta = pantallas.get(clave);
    if (abierta && !abierta.isDestroyed()) {
      if (abierta.isMinimized()) abierta.restore();
      abierta.show();
      abierta.focus();
      return false;
    }
    const ocupados = new Set([...pantallas.values()].map(v => v.nodoLugar));
    let lugar = 0;
    while (ocupados.has(lugar)) lugar++;
    const base = telefonos.enlaceBase(enlace), url = telefonos.urlPantalla(base, cel.udid);
    const ventana = new BrowserWindow({
      ...lugarDeCelular(lugar), minWidth: 280, minHeight: 400,
      title: cel.nombre + ' · ' + pc, icon, backgroundColor: '#000000', autoHideMenuBar: true, show: false,
      webPreferences: preferencias(pc, PRELOAD_TELEFONOS)
    });
    ventana.nodoLugar = lugar;
    pantallas.set(clave, ventana);
    permisos.set(ventana.webContents, { de: 'pantalla', pc });
    // Sin menú: sus atajos (Ctrl+W, Ctrl+R, el zoom con Ctrl y +) se comían teclas que son para el celular.
    if (typeof ventana.removeMenu === 'function') ventana.removeMenu();
    ventana.on('page-title-updated', (e) => e.preventDefault());
    ventana.on('closed', () => { if (pantallas.get(clave) === ventana) pantallas.delete(clave); });
    ventana.once('ready-to-show', () => { try { ventana.show(); } catch (_) {} });
    ventana.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    encerrar(ventana.webContents, new URL(base).origin);
    insistir(ventana, url);
    ventana.loadURL(url).catch(() => {});
    return true;
  }
  function cerrarPantallas(pc) {
    for (const [clave, ventana] of [...pantallas]) {
      if (!clave.startsWith(pc + '|')) continue;
      pantallas.delete(clave);
      try { if (!ventana.isDestroyed()) ventana.destroy(); } catch (_) {}
    }
  }

  // conEstados: { origen, url } de celulares-estados.js. La ventana muestra esa pantalla (los celulares con sus flyers); si
  // no arrancó, la lista de NODO sobre la página de la encargada: los celulares se abren igual.
  function abrirVentana(enlace, pcCodigo = '', { mostrar = true, deTelefonos = false, conEstados = null } = {}) {
    const oficina = String(pcCodigo || '').trim().toUpperCase();
    const origen = new URL(enlace).origin;
    const propio = conEstados ? conEstados.origen : origen;
    // Si la oficina cambió de PC (otro servidor), la ventana vieja se cierra: sus reglas son de aquel. También si había
    // quedado con la lista de siempre y ahora los Estados sí arrancaron.
    if (win && !win.isDestroyed()) {
      const otraPc = oficinaAbierta !== oficina || !mismoOrigen(enlaceAbierto, origen);
      if (otraPc) cerrarPantallas(oficinaAbierta);
      if (otraPc || propio !== muestra) {
        const vieja = win;
        win = null; // antes de cerrarla: al cerrarse, apaga sólo los Estados que eran suyos
        try { vieja.destroy(); } catch (_) {}
      }
    }
    if (win && !win.isDestroyed()) {
      if (enlace !== enlaceAbierto) { enlaceAbierto = enlace; if (!conEstados) win.loadURL(enlace).catch(() => {}); }
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return { ok: true };
    }
    // backgroundThrottling: mientras se publica, la ventana en uso es la del celular y ésta tiene que seguir.
    const webPreferences = preferencias(oficina, deTelefonos ? PRELOAD_TELEFONOS : '', conEstados ? { backgroundThrottling: false, additionalArguments: [`--nodo-estados=${conEstados.origen}`, `--nodo-servidor=${telefonos.enlaceBase(enlace)}`] }
      : deTelefonos && estados && estados.motivo ? { additionalArguments: [`--nodo-sin-estados=${estados.motivo}`] } : {});
    win = new BrowserWindow({
      ...(conEstados ? lugarConEstados() : medidas(980, 760)), minWidth: 420, minHeight: 360,
      title: 'Celulares · ' + oficina, icon, backgroundColor: '#0b1210', autoHideMenuBar: true, show: false,
      webPreferences
    });
    enlaceAbierto = enlace;
    oficinaAbierta = oficina;
    muestra = propio;
    const ventana = win;
    const permiso = { de: 'lista', pc: oficina, enlace, celulares: [] };
    if (deTelefonos) {
      permisos.set(ventana.webContents, permiso);
      ventana.on('page-title-updated', (e) => e.preventDefault()); // el de la página está en inglés
    }
    ventana.webContents.setWindowOpenHandler(({ url }) => {
      if (conEstados || !mismoOrigen(url, origen)) return { action: 'deny' };
      if (deTelefonos) {
        // "Ver pantalla" de la página de la encargada: se abre igual que desde la lista de NODO.
        const udid = telefonos.udidDeEnlace(url), serial = telefonos.serialReal(udid);
        if (udid) abrirPantalla(oficina, enlace, permiso.celulares.find(c => c.serial === serial) || { serial, udid, nombre: serial });
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 440, height: 900, minWidth: 280, minHeight: 400,
          icon, backgroundColor: '#000000', autoHideMenuBar: true, webPreferences
        }
      };
    });
    ventana.webContents.on('did-create-window', (hija) => {
      try {
        hija.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        encerrar(hija.webContents, origen);
      } catch (_) {}
    });
    encerrar(ventana.webContents, propio);
    if (conEstados) {
      // Si los Estados se cortan, se levantan de nuevo; si no quieren, queda la lista de siempre.
      estados.alCaer(async () => {
        const ahora = Date.now();
        caidasEstados = caidasEstados.filter(t => ahora - t < 10 * 60000).concat(ahora);
        const otra = caidasEstados.length > 3 || ventana.isDestroyed() ? null : await estados.iniciar(oficina).catch(() => null);
        if (ventana.isDestroyed()) { if (otra) estados.detener(otra.origen); return; }
        if (win === ventana) win = null;
        ventana.destroy();
        abrirVentana(enlace, oficina, { deTelefonos: true, conEstados: otra });
      });
    } else if (deTelefonos) insistir(ventana, enlace);
    else ventana.webContents.on('did-fail-load', (_e, codigo, _desc, url, principal) => {
      // -3 = la carga se cortó porque empezó otra (por ejemplo, la redirección del enlace): no es una falla.
      if (!principal || codigo === -3 || String(url || '').startsWith('data:')) return;
      ventana.loadURL(PAGINA_SIN_RESPUESTA).catch(() => {});
    });
    if (mostrar) ventana.once('ready-to-show', () => { try { ventana.show(); } catch (_) {} });
    ventana.on('closed', () => {
      if (conEstados) estados.detener(conEstados.origen);
      if (win === ventana) { win = null; enlaceAbierto = ''; oficinaAbierta = ''; }
    });
    ventana.loadURL(conEstados ? conEstados.url : enlace).catch(() => {});
    return { ok: true };
  }

  if (ipcMain && typeof ipcMain.handle === 'function') {
    // El botón aparece al resolver la oficina, aunque todavía no hayan pegado el enlace del encargado.
    ipcMain.handle('celulares:estado', async (_e, { pcCodigo } = {}) => {
      const g = enlaceGuardado(pcCodigo);
      let actual = '';
      try { if (g) actual = new URL(g).host; } catch (_) {}
      // asignada: la encargada fijó la PC de esta oficina en el servidor; el operador no la cambia desde acá.
      let asignada = false;
      try { const supa = await consultar(pcCodigo); asignada = !!(supa.ok && supa.habilitado); } catch (_) {}
      return { ok: true, habilitado: !!String(pcCodigo || '').trim(), configurado: !!g, actual, asignada };
    });
    ipcMain.handle('celulares:abrir-en', async (_e, { pcCodigo, objetivo, serial, elegir, billeteras } = {}) => {
      try { return await abrirEn(pcCodigo, objetivo || {}, { serial: serial ? String(serial) : '', elegir: elegir === true, billeteras }); }
      catch (_) { return { ok: false, motivo: 'ventana' }; }
    });
    ipcMain.handle('celulares:olvidar', async (_e, { pcCodigo } = {}) => {
      try { return { ok: olvidarEnlace(pcCodigo) }; } catch (_) { return { ok: false }; }
    });
    ipcMain.handle('celulares:guardar-enlace', async (_e, { pcCodigo, enlace } = {}) => {
      const limpio = enlaceSeguro(enlace);
      if (!limpio) return { ok: false, motivo: 'enlace-invalido' };
      try { const supa = await consultar(pcCodigo); if (supa.ok && supa.habilitado) return { ok: false, motivo: 'asignada' }; } catch (_) {}
      let tipo = 'sin-respuesta', bueno = limpio;
      for (const opcion of telefonos.variantes(limpio)) {
        bueno = opcion;
        tipo = await tipoDeServidor(opcion);
        if (tipo !== 'sin-respuesta') break;
      }
      if (tipo === 'telefonos') bueno = telefonos.enlaceBase(bueno);
      else if (tipo !== 'nodo') return { ok: false, motivo: MOTIVO_DE_TIPO[tipo] || 'sin-respuesta' };
      try {
        if (!guardarEnlace(pcCodigo, bueno)) return { ok: false, motivo: 'oficina-invalida' };
        return { ok: true };
      } catch (_) { return { ok: false, motivo: 'guardar' }; }
    });
    // El operador confirmó que los celulares encontrados por Tailscale son los de su oficina.
    ipcMain.handle('celulares:usar-encontrados', async (_e, { pcCodigo } = {}) => {
      const pc = String(pcCodigo || '').trim().toUpperCase();
      try { return { ok: propuestas.has(pc) && guardarEnlace(pc, propuestas.get(pc)) }; } catch (_) { return { ok: false }; }
    });
    ipcMain.handle('celulares:abrir', async (_e, { pcCodigo, billeteras } = {}) => {
      anotarBilleteras(pcCodigo, billeteras);
      try {
        const r = await resolver(pcCodigo, billeteras);
        if (r.tipo === 'telefonos') {
          detenerVigilancia();
          const conEstados = estados ? await estados.iniciar(pcCodigo).catch(() => null) : null;
          return abrirVentana(r.enlace, pcCodigo, { deTelefonos: true, conEstados });
        }
        if (r.tipo === 'nodo') {
          const respuesta = abrirVentana(r.enlace, pcCodigo);
          if (respuesta.ok) vigilarEnlace(pcCodigo, r.enlace);
          return respuesta;
        }
        if (r.motivo === 'sin-respuesta' || r.motivo === 'asignada-sin-respuesta') detenerVigilancia();
        return { ok: false, motivo: r.motivo || 'apagado', tailscale: r.tailscale || null, desconectado: r.desconectado === true || undefined, ...(r.celulares ? { celulares: r.celulares } : {}) };
      } catch (e) { return { ok: false, motivo: 'ventana' }; }
    });

    // Lo que piden las ventanas del "Teléfonos" (celulares-telefonos-preload.js). Cada una sólo lo suyo: una
    // página que no abrió NODO, o el panel, reciben que no.
    const conPermiso = (de, hacer) => async (e, datos) => {
      const permiso = e && e.sender ? permisos.get(e.sender) : null;
      if (!permiso || permiso.de !== de) return { ok: false };
      try { return await hacer(permiso, datos || {}); } catch (_) { return { ok: false }; }
    };
    ipcMain.handle('celulares:telefonos-lista', conPermiso('lista', (p, { celulares }) => {
      p.celulares = telefonos.ordenar(celulares);
      const suyos = new Set(deLaOficina(p.pc, p.celulares));
      return { ok: true, oficina: p.pc, celulares: p.celulares.map(c => ({ serial: c.serial, udid: c.udid, nombre: c.nombre, conectado: c.conectado, visible: suyos.has(c) })) };
    }));
    ipcMain.handle('celulares:telefonos-elegir', conPermiso('lista', (p, { seriales }) => {
      const elegidosAhora = Array.isArray(seriales) ? p.celulares.map(c => c.serial).filter(s => seriales.includes(s)) : null;
      recordar(p.pc, '_visibles', elegidosAhora && elegidosAhora.length ? elegidosAhora : null);
      return { ok: true };
    }));
    // Qué billetera de Chunior está en cada celular, y elegirlo cuando el nombre no alcanza (serial vacío = que lo busque NODO).
    ipcMain.handle('celulares:telefonos-billeteras', conPermiso('lista', (p) => ({ ok: true, billeteras: billeterasEnCelulares(p.pc, deLaOficina(p.pc, p.celulares)) })));
    ipcMain.handle('celulares:telefonos-billetera', conPermiso('lista', (p, { nombre, serial }) => {
      const b = (deChunior.get(p.pc) || []).find(x => x.nombre === nombre), cel = p.celulares.find(c => c.serial === serial);
      if (!b || (serial && !cel)) return { ok: false };
      recordar(p.pc, 'billetera:' + normalizarNombre(b.nombre), cel ? cel.serial : '');
      return { ok: true, billeteras: billeterasEnCelulares(p.pc, deLaOficina(p.pc, p.celulares)) };
    }));
    ipcMain.handle('celulares:telefonos-ver', conPermiso('lista', (p, { serial }) => {
      const cel = p.celulares.find(c => c.serial === serial);
      return cel ? { ok: true, nueva: abrirPantalla(p.pc, p.enlace, cel) } : { ok: false };
    }));
    // La pantalla que se abrió para publicar se cierra al terminar: con cinco celulares no quedan cinco ventanas encima.
    ipcMain.handle('celulares:telefonos-cerrar', conPermiso('lista', (p, { serial }) => {
      const ventana = pantallas.get(p.pc + '|' + serial);
      if (ventana && !ventana.isDestroyed()) ventana.close();
      return { ok: true };
    }));
    // "Reconectar caídos" de la encargada.
    ipcMain.handle('celulares:telefonos-reconectar', conPermiso('lista', async (p) => {
      const r = await pedir(new URL('gw-reconnect-caidos', telefonos.enlaceBase(p.enlace)).toString(), 60000);
      let dicho = null;
      try { dicho = JSON.parse(r.texto); } catch (_) {}
      return { ok: r.status === 200 && !!dicho && dicho.ok !== false };
    }));
    ipcMain.handle('celulares:telefonos-copiar', conPermiso('pantalla', (_p, { texto }) => {
      const t = String(texto || '').slice(0, 20000);
      if (!t || !copiarEnLaPc) return { ok: false };
      copiarEnLaPc(t);
      return { ok: true };
    }));
  }

  return { consultar, resolver, abrirVentana, abrirEn, tipoDeServidor, guardarEnlace, olvidarEnlace, enlaceGuardado, detenerVigilancia, get ventana() { return win; } };
}

module.exports = { createCelularesService, enlaceSeguro, PARTICION, normalizarNombre, palabrasClave, appDeBilletera, celularPara, coincidenConBilleteras, limpiarBilleteras, esBilletera };
