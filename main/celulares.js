'use strict';

// ── CELULARES DE LA OFICINA · VENTANA APARTE ─────────────────────────────────────────────────
//
// Juan, 30/11 y 4/12: los celulares están conectados a la PC del encargado, que corre "NODO Celulares"
// y da un enlace. NODO operativo abre ese enlace en una ventana aparte, no adentro del panel ("si llega
// otra solicitud hay que cambiar hacia esa pantalla"), y cada celular abre en su propia ventana.
//
// Todo depende de la oficina: el enlace se guarda en Supabase (celulares_oficinas, ver
// servidor/celulares-oficinas.sql). Si la oficina no está prendida o la consulta falla, NODO sigue como
// hoy: el botón no aparece.
//
// El enlace lleva la clave de la PC del encargado: se trae acá, en el main, con el secret del panel, y
// nunca pasa al renderer. La ventana usa una partición propia: la clave queda en su cookie y no se
// mezcla con Agentes ni con Chunior.
const PARTICION = 'persist:nodo-celulares';

function enlaceSeguro(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch (_) {}
  return null;
}

function mismoOrigen(url, origen) {
  try { return new URL(url).origin === origen; } catch (_) { return false; }
}

// Lo que ve el operador si la PC del encargado no responde: castellano y nada técnico.
const PAGINA_SIN_RESPUESTA = 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<!doctype html><meta charset="utf-8"><title>Celulares</title>'
  + '<body style="margin:0;display:grid;place-items:center;height:100vh;background:#0b1210;color:#d1e7dd;font:15px system-ui,sans-serif">'
  + '<div style="max-width:380px;text-align:center;line-height:1.5"><div style="font-size:40px">📱</div>'
  + '<p style="font-weight:700;font-size:17px;margin:8px 0">No se pudo llegar a los celulares</p>'
  + '<p style="color:#8fb3a3;margin:0">La PC del encargado tiene que estar prendida y con NODO Celulares andando. '
  + 'Cerrá esta ventana y probá de nuevo en un rato.</p></div></body>');

function createCelularesService({ BrowserWindow, ipcMain, env = process.env, fetch = globalThis.fetch, icon }) {
  let win = null;
  let enlaceAbierto = '';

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
      return enlace ? { ok: true, habilitado: true, enlace } : { ok: true, habilitado: false };
    } catch (e) {
      return { ok: false, motivo: (e && e.name === 'AbortError') ? 'tiempo' : 'consulta' };
    } finally {
      clearTimeout(timeout);
    }
  }

  // Las ventanas de cada celular: del mismo servidor y nada más. Ni navegan afuera ni abren otras.
  function encerrar(contenido, origen) {
    contenido.on('will-navigate', (e, url) => { if (!mismoOrigen(url, origen)) e.preventDefault(); });
  }

  function abrirVentana(enlace) {
    const origen = new URL(enlace).origin;
    // Si la oficina cambió de PC (otro servidor), la ventana vieja se cierra: sus reglas son de aquel.
    if (win && !win.isDestroyed() && !mismoOrigen(enlaceAbierto, origen)) {
      try { win.destroy(); } catch (_) {}
      win = null;
    }
    if (win && !win.isDestroyed()) {
      if (enlace !== enlaceAbierto) { enlaceAbierto = enlace; win.loadURL(enlace).catch(() => {}); }
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return { ok: true };
    }
    const webPreferences = { partition: PARTICION, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false };
    win = new BrowserWindow({
      width: 980, height: 760, minWidth: 420, minHeight: 360,
      title: 'Celulares', icon, backgroundColor: '#0b1210', autoHideMenuBar: true, show: false,
      webPreferences
    });
    enlaceAbierto = enlace;
    const ventana = win;
    ventana.webContents.setWindowOpenHandler(({ url }) => {
      if (!mismoOrigen(url, origen)) return { action: 'deny' };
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
    encerrar(ventana.webContents, origen);
    ventana.webContents.on('did-fail-load', (_e, codigo, _desc, url, principal) => {
      // -3 = la carga se cortó porque empezó otra (por ejemplo, la redirección del enlace): no es una falla.
      if (!principal || codigo === -3 || String(url || '').startsWith('data:')) return;
      ventana.loadURL(PAGINA_SIN_RESPUESTA).catch(() => {});
    });
    ventana.once('ready-to-show', () => { try { ventana.show(); } catch (_) {} });
    ventana.on('closed', () => { if (win === ventana) { win = null; enlaceAbierto = ''; } });
    ventana.loadURL(enlace).catch(() => {});
    return { ok: true };
  }

  if (ipcMain && typeof ipcMain.handle === 'function') {
    // El renderer sólo se entera de si mostrar el botón. El enlace no sale del main.
    ipcMain.handle('celulares:estado', async (_e, { pcCodigo } = {}) => {
      const r = await consultar(pcCodigo);
      return { ok: r.ok, habilitado: r.habilitado === true };
    });
    ipcMain.handle('celulares:abrir', async (_e, { pcCodigo } = {}) => {
      const r = await consultar(pcCodigo);
      if (!r.ok) return { ok: false, motivo: r.motivo };
      if (!r.habilitado) return { ok: false, motivo: 'apagado' };
      try { return abrirVentana(r.enlace); } catch (e) { return { ok: false, motivo: 'ventana' }; }
    });
  }

  return { consultar, abrirVentana, get ventana() { return win; } };
}

module.exports = { createCelularesService, enlaceSeguro, PARTICION };
