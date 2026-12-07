/* Tilli service worker: keeps the app itself on the device, so a till that is
   refreshed or restarted without internet still opens. Data lives in IndexedDB. */
const CACHE = 'tilli-app-v2';
self.addEventListener('install', (e) => {
  // Save the page and every script and style it loads (their names change with each build).
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const html = await (await fetch('/index.html', { cache: 'no-store' })).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await c.addAll(['/', '/index.html', '/img/tilli-logo.png', ...assets]);
    await c.put('/index.html', new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return; // API calls always go to the network
  if (req.mode === 'navigate') {
    // Pages: try the network, fall back to the saved app.
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copy)); return r; })
      .catch(() => caches.match('/index.html')));
    return;
  }
  // Scripts, styles, fonts, images: saved copy first (file names change on every build).
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  })));
});
