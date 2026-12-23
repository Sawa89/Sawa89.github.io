// Alle Teile einer Version zusammen installieren, bevor sie offline aktiv wird.
const CACHE = 'sensorfusion-v5';
const FILES = ['./', 'index.html', 'studio.css', 'studio.js', 'telemetry.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-512.png', 'beispiel.mp3'];
const paths = new Set(FILES.map(file => new URL(file, self.registration.scope).pathname));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(FILES.map(file => new Request(file, {cache:'reload'}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('sensorfusion-') && k !== CACHE)
      .map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || !paths.has(url.pathname)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const saved = await cache.match(event.request, {ignoreSearch:true});
    return saved || fetch(event.request);
  }));
});
