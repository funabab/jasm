// Lets the site be installed and work offline. The network comes first, so a new version is never
// hidden behind an old copy. Games are kept by the app itself, in IndexedDB.
const KEPT = 'site-1', FIRST = ['play/', 'base.css', 'screens.css', 'play/app.css', 'play/app.js', 'bin/jasm.wasm', 'models/high.bin', 'models/fast.bin', 'sources.json', 'catalog/archive.json', 'fonts/archivo.woff2'];
addEventListener('install', (e) => { skipWaiting(); e.waitUntil(caches.open(KEPT).then((c) => c.addAll(FIRST))); });
addEventListener('activate', (e) => e.waitUntil(Promise.all([clients.claim(), caches.keys().then((all) => Promise.all(all.filter((k) => k !== KEPT).map((k) => caches.delete(k))))])));
addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(KEPT);
    try {
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch (x) { return await c.match(e.request, { ignoreSearch: true }) ?? Response.error(); }
  })());
});
