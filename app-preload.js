const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_AUTOMATION_METHODS = new Set([
  'estadoPagina',
  'irABusquedaUsuarios',
  'buscarUsuario',
  'cargarSaldo',
  'retirarSaldo',
  'cambiarClave',
  'crearUsuario',
  'obtenerSaldoAgente',
  'iniciarSesion',
  'recuperarFlujo',
  'abortarOperacion',
  // Corta una lectura de fondo (fichas, movimientos) cuando entra una operación.
  'soltarLectura',
  // WhatsApp de Personalizar página: lectura y guardado explícito del número en AdminOnline.
  'leerWhatsappOficina',
  'guardarWhatsappOficina',
  // 18/11: "Movimientos de crédito" de AdminOnline, para cotejar una carga cerrada como ya cargada.
  'leerMovimientosCredito'
]);

contextBridge.exposeInMainWorld('ctrlElectron', {
  openAgentWindow: () => ipcRenderer.invoke('drex:open-agent-window'),
  showAgentWindow: () => ipcRenderer.invoke('drex:show-agent-window'),
  navigateAgent:   (url) => ipcRenderer.invoke('drex:navigate', url),
  // Consola de la ventana de Agentes: la usa la caja negra al anotar una falla.
  leerConsolaAgentes: () => ipcRenderer.invoke('drex:consola'),
  // NODO en Discord: el panel arma los dos renglones y main los publica.
  discordPresencia: (estado) => ipcRenderer.invoke('nodo:discord', estado),
  // 18/11: la ventana de Agentes avisa apenas aparece "session is invalid" (ver main.js).
  onSesionAgentesCaida: (cb) => {
    if (typeof cb !== 'function') return;
    ipcRenderer.on('drex:sesion-caida', (_e, datos) => { try { cb(datos || {}); } catch (_) {} });
  },
  drexAutomation: (method, ...args) => {
    if (!ALLOWED_AUTOMATION_METHODS.has(method)) {
      return Promise.reject(new Error(`Método no permitido: ${method}`));
    }
    return ipcRenderer.invoke('drex:automation', { method, args });
  },
  // Auto-login del agente con credenciales blindadas (la clave se resuelve en main, no acá).
  drexAutoLogin: (pcCodigo) => ipcRenderer.invoke('drex:auto-login', { pcCodigo }),
  verifyUser: (usuario) => ipcRenderer.invoke('drex:verify-user', { usuario }),
  // Aplica el proxy de la oficina (la config/clave se resuelve en main, no acá).
  proxyApply: (pcCodigo) => ipcRenderer.invoke('proxy:apply', { pcCodigo }),
  // Celulares de la oficina: el panel sólo sabe si mostrar el botón; el enlace queda en main.
  celularesEstado: (pcCodigo) => ipcRenderer.invoke('celulares:estado', { pcCodigo }),
  // billeteras: los nombres de las de la oficina, para reconocer sus celulares si no hay enlace guardado.
  celularesAbrir:  (pcCodigo, billeteras) => ipcRenderer.invoke('celulares:abrir', { pcCodigo, billeteras }),
  celularesUsarEncontrados: (pcCodigo) => ipcRenderer.invoke('celulares:usar-encontrados', { pcCodigo }),
  celularesGuardarEnlace: (pcCodigo, enlace) => ipcRenderer.invoke('celulares:guardar-enlace', { pcCodigo, enlace }),
  celularesOlvidar: (pcCodigo) => ipcRenderer.invoke('celulares:olvidar', { pcCodigo }),
  // Abre en el celular de la oficina la billetera de un retiro/carga o el WhatsApp de una línea (Juan, 21/12).
  celularesAbrirEn: (pcCodigo, objetivo, extra) => ipcRenderer.invoke('celulares:abrir-en', { pcCodigo, objetivo, serial: extra && extra.serial, elegir: !!(extra && extra.elegir), billeteras: extra && extra.billeteras }),
  // NEXO, el apartado de revisión en su propia ventana (main/nexo-ventana.js).
  nexoEstado:     (datos) => ipcRenderer.invoke('nexo-ventana:estado', datos),
  nexoAbrir:      (datos) => ipcRenderer.invoke('nexo-ventana:abrir', datos),
  nexoActualizar: (datos) => ipcRenderer.invoke('nexo-ventana:actualizar', datos),
  onNexoIr: (cb) => { if (typeof cb === 'function') ipcRenderer.on('nexo-ventana:ir', (_e, d) => { try { cb(d || {}); } catch (_) {} }); },
  onCelularesServidorCaido: (cb) => {
    if (typeof cb !== 'function') return;
    ipcRenderer.on('celulares:servidor-caido', (_e, datos) => { try { cb(datos || {}); } catch (_) {} });
  },
  // Switch de backend de Agentes (casinodrex ⇄ bet300). El proxy no se toca (misma partición).
  getAgentBackend: () => ipcRenderer.invoke('agent:get-backend'),
  setAgentBackend: (backend) => ipcRenderer.invoke('agent:set-backend', { backend }),
  // Recupera el foco de teclado tras un confirm() nativo (bug Electron: la ventana queda sin input).
  refocus: () => ipcRenderer.invoke('panel:refocus')
});

// Acceso a la ventana separada de Chunior (visible, backoffice secundario)
contextBridge.exposeInMainWorld('chunior', {
  exec:     (script) => ipcRenderer.invoke('chunior:exec', script),
  getUrl:   ()       => ipcRenderer.invoke('chunior:get-url'),
  navigate: (url)    => ipcRenderer.invoke('chunior:navigate', url),
  reload:   ()       => ipcRenderer.invoke('chunior:reload'),
  reset:    (opts)   => ipcRenderer.invoke('chunior:reset', opts),
  focus:    ()       => ipcRenderer.invoke('chunior:focus'),
});


// ============================================================
// PANEL V15 · panelAPI
// ============================================================
// Puente seguro para RPC Supabase desde main.js.
// No reemplaza ctrlElectron ni chunior.
// ============================================================
contextBridge.exposeInMainWorld('panelAPI', {
  rpc: (fn, params = {}) => ipcRenderer.invoke('panel:rpc', { fn, params }),
  ping: () => ipcRenderer.invoke('panel:ping'),
  getContext: () => ipcRenderer.invoke('panel:get-context'),
  // Abre en el navegador del operador, NO en una ventana de NODO: así usa la sesión de
  // WhatsApp Web que ya tiene abierta y no hay que escanear el QR adentro de la app.
  abrirExterno: (url) => ipcRenderer.invoke('app:abrir-externo', url),
  // Visor de imágenes del chat en VENTANA APARTE. Main garantiza que haya una sola: abrir otra
  // mata la anterior. Así mirar un comprobante no tapa el panel ni traba tomar cargas.
  verImagen:   (url, titulo) => ipcRenderer.invoke('visor:abrir', { url, titulo })
});

// ============================================================
// Auto-actualización · chequeo/descarga/instalación MANUAL
// ============================================================
contextBridge.exposeInMainWorld('updaterAPI', {
  getVersion: () => ipcRenderer.invoke('updater:version'),
  check:      (arg) => ipcRenderer.invoke('updater:check', arg),
  download:   () => ipcRenderer.invoke('updater:download'),
  install:    () => ipcRenderer.invoke('updater:install'),
  openReleases: () => ipcRenderer.invoke('updater:open-releases'),
  onStatus:   (cb) => ipcRenderer.on('updater:status', (_event, payload) => cb(payload))
});

// ============================================================
// Nexo · integración por archivo (opcional, no estricta · portado de NexoBetaChan)
// nodo escribe %APPDATA%/nexo-desktop/shared/nodo-datos.json; Nexo lo lee y fusiona.
// ============================================================
// pedidos: LEE nexo-pedidos.json (archivo de Nexo). Nexo encola ahí lo que no puede escribir solo
// —la RPC de identidad exige PANEL_DATA_SECRET y ese secreto no se comparte— y NODO lo aplica con
// el suyo. Solo lectura: el acuse va por nodo-datos.json, que es el archivo del que NODO es dueño.
contextBridge.exposeInMainWorld('nexoFile', {
  estado:  () => ipcRenderer.invoke('nexo:estado'),
  write:   (content) => ipcRenderer.invoke('nexo:write', { content }),
  pedidos: () => ipcRenderer.invoke('nexo:pedidos')
});
