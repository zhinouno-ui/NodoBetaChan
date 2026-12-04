'use strict';
// Service worker mínimo: permite instalar la app y que abra aunque la PC no responda
// (muestra lo último cargado y avisa que no hay conexión). La API nunca se cachea.
const CACHE = 'estados-v1';
const BASE = ['/', '/app.js', '/estilo.css', '/icono.svg', '/icono-192.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname === '/vincular') return;
  if (u.pathname.startsWith('/t/')) {
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) c.put(req, r.clone());
      return r;
    }));
    return;
  }
  if (u.pathname.startsWith('/f/')) return;
  e.respondWith(fetch(req).then(r => {
    if (r.ok && (BASE.includes(u.pathname) || req.mode === 'navigate')) {
      const copia = r.clone();
      caches.open(CACHE).then(c => c.put(req.mode === 'navigate' ? '/' : req, copia));
    }
    return r;
  }).catch(async () => (await caches.match(req)) || (req.mode === 'navigate' ? caches.match('/') : Response.error())));
});
