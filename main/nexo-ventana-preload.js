'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexo', {
  quien: () => ipcRenderer.invoke('nexo-ventana:quien'),
  pedir: (funcion, args) => ipcRenderer.invoke('nexo-ventana:rpc', { funcion, args }),
  cargas: (que, mes) => ipcRenderer.invoke('nexo-ventana:cargas', { que, mes }),
  alAvanzar: (cb) => ipcRenderer.on('nexo-ventana:avance', (_e, d) => { try { cb(d || {}); } catch (_) {} }),
  irANodo: (usuario) => ipcRenderer.invoke('nexo-ventana:nodo', { usuario }),
  whatsapp: (telefono, texto) => ipcRenderer.invoke('nexo-ventana:whatsapp', { telefono, texto }),
  notificar: (usuario, texto, titulo) => ipcRenderer.invoke('nexo-ventana:notificar', { usuario, texto, titulo }),
  notificarVarios: (lista) => ipcRenderer.invoke('nexo-ventana:notificar-varios', lista),
  billeteras: () => ipcRenderer.invoke('nexo-ventana:billeteras'),
  abrirBilletera: (nombre, serial, elegir) => ipcRenderer.invoke('nexo-ventana:billetera-abrir', { nombre, serial, elegir }),
  guardar: (nombre, contenido) => ipcRenderer.invoke('nexo-ventana:guardar', { nombre, contenido }),
  alCambiar: (cb) => ipcRenderer.on('nexo-ventana:datos', (_e, d) => { try { cb(d || {}); } catch (_) {} })
});
