// Service Worker anti-caché para la App Web PWA de gmDEI Admin (iPhone / Android)
const CACHE_NAME = 'gmdei-admin-pwa-v2';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // Para navegaciones HTML (abrir la App en iPhone/Android), forzar validación en red
  // evitando que el caché HTTP de 10 minutos de GitHub Pages muestre una versión vieja.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request, { cache: 'no-cache' }).catch(() =>
        caches.match(event.request)
      )
    );
    return;
  }

  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
