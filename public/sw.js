// Service Worker ligero para habilitar la instalación PWA de gmDEI Admin en Android e iOS
const CACHE_NAME = 'gmdei-admin-pwa-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Estrategia network-first limpia: mantiene siempre los datos frescos del panel
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
