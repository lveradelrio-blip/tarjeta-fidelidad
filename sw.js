// Service worker: permite instalar la app y abrir la interfaz aunque la señal sea mala.
var CACHE = 'fidelidad-v3';
var ARCHIVOS = ['index.html', 'conductor.html', 'styles.css', 'app.js', 'nucleo.js', 'cliente.js', 'conductor.js',
                'icono.svg', 'icono-192.png', 'icono-conductor-192.png', 'manifest.json', 'manifest-conductor.json'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }));
});

// Primero la red (para tener siempre la última versión); si no hay red, la copia guardada.
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(function (r) {
      var copia = r.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copia); });
      return r;
    }).catch(function () { return caches.match(e.request, { ignoreSearch: true }); })
  );
});
