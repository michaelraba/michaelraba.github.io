/* sw.js — offline cache. Bump the version in version.js whenever you deploy, so phones pick it up. */
importScripts('version.js');
const VERSION = self.CALC_VERSION;   // bump it in version.js
const FILES = [
  './', 'index.html', 'version.js', 'style.css', 'engine.js', 'units.js', 'algebra.js', 'probability.js', 'commands.js', 'keyboard.js', 'plot.js', 'plot3d.js', 'sounds.js', 'help.js', 'app.js', 'manifest.json',
  'katex/katex.min.js', 'katex/katex.min.css',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (ev) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new version never
  // caches a mix of new and old files.
  ev.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first: always the current files when online; the cached copy when
// there's no signal (or the network takes more than 3 s).
self.addEventListener('fetch', (ev) => {
  if (ev.request.method !== 'GET' || new URL(ev.request.url).origin !== location.origin) return;
  ev.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const net = await Promise.race([
        fetch(ev.request, { cache: 'no-cache' }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 3000)),
      ]);
      if (net.ok) cache.put(ev.request, net.clone());
      return net;
    } catch (_) {
      const hit = await cache.match(ev.request, { ignoreSearch: true });
      return hit || fetch(ev.request);
    }
  })());
});
