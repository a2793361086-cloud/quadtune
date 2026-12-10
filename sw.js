// Offline cache for the QuadTune app shell. Bump CACHE when files change.
const CACHE = 'quadtune-v5';
const FILES = ['./', 'index.html', 'style.css', 'print.css', 'manifest.webmanifest', 'icon.svg', 'js/boards.js', 'js/data.js', 'js/cli.js', 'js/bbl.js', 'js/blackbox.js', 'js/tune.js', 'js/setup.js', 'js/extras.js', 'js/ai.js', 'js/serial.js', 'js/app.js'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // network first so updates show up; the cache is the offline fallback
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
