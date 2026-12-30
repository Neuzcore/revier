/* Revier - Service Worker
   Cache-Version bei jeder Auslieferung gemeinsam mit APP_VERSION hochzaehlen. */
const CACHE = 'revier-v1';
const ASSETS = [
  'revier.html',
  'manifest.json',
  'icon-192.png',
  'icon-512.png',
  'icon-512-maskable.png',
  'icon-180.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      /* einzeln, damit eine fehlende Datei nicht die ganze Installation scheitern laesst */
      return Promise.all(ASSETS.map(function (u) {
        return c.add(u).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  const url = new URL(e.request.url);
  /* Nur GET aus dem Cache bedienen. workers.dev niemals cachen,
     sonst kommt der Cloud-Stand vom letzten Oeffnen und der Sync bricht still. */
  if (e.request.method !== 'GET' || url.hostname.indexOf('.workers.dev') >= 0) return;
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    fetch(e.request).then(function (res) {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(e.request).then(function (hit) {
        return hit || caches.match('revier.html');
      });
    })
  );
});
