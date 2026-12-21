/* EcoSense AI service worker: keeps the app shell available; never caches API calls or satellite data. */
const CACHE = 'ecosense-shell-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;              // other sites (maps, satellite, weather)
  if (/\/(api|ndvi|satellite|land-cover|weather|overlays|trend|lulc)/.test(url.pathname)) return; // data calls
  e.respondWith(
    fetch(req).then((res) => {                                   // network first, fall back to cache when offline
      if (res.ok && (req.mode === 'navigate' || /\.(js|css|png|jpg|svg|woff2?)$/.test(url.pathname))) {
        const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match(self.registration.scope)))
  );
});
