/* sw.js — offline cache. Bump VERSION whenever you deploy changes so phones pick them up. */
const VERSION = 'calc-v13';
const FILES = [
  './', 'index.html', 'style.css', 'engine.js', 'units.js', 'algebra.js', 'probability.js', 'commands.js', 'keyboard.js', 'plot.js', 'app.js', 'manifest.json',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first: the app opens instantly and works with no signal.
self.addEventListener('fetch', (ev) => {
  if (ev.request.method !== 'GET') return;
  ev.respondWith(caches.match(ev.request).then((hit) => hit || fetch(ev.request)));
});
