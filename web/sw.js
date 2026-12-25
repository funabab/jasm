// Lets the player be installed and work offline. The network comes first, so a new version is never
// hidden behind an old copy. Games are kept by the player itself, in IndexedDB (js/keep.js).
// All the player needs is fetched at the first visit; node tools/app.mjs checks that nothing is missing.
const KEPT = 'site-2', all = (dir, end, names) => names.split(' ').map((n) => `${dir}/${n}.${end}`);
const FIRST = ['play/', 'screens.css', 'logo.svg', 'icon.svg', 'sources.json', 'bin/jasm.wasm',
  ...all('catalog', 'json', 'archive showcase'), ...all('models', 'bin', 'high fast'), ...all('fonts', 'woff2', 'bricolagegrotesque dmsans ibmplexmono'),
  ...all('play', 'css', 'base library panels play keys'), ...all('play', 'js', 'library panels play engine config covers fonts trail glow ui'),
  ...all('js', 'js', 'camera core dither files finder finder-worker jit keep keys opener opening pads player screen screens showcase speaker store worker'),
  ...all('js/sources', 'js', 'index catalog archive github folder mine')];
addEventListener('install', (e) => { skipWaiting(); e.waitUntil(caches.open(KEPT).then((c) => c.addAll(FIRST))); });
addEventListener('activate', (e) => e.waitUntil(Promise.all([clients.claim(), caches.keys().then((names) => Promise.all(names.filter((k) => k !== KEPT).map((k) => caches.delete(k))))])));
addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(KEPT);
    try {
      const r = await fetch(e.request);
      // A link to one game is the same page as any other.
      if (r.ok) c.put(e.request.url.split('?')[0], r.clone());
      return r;
    } catch { return await c.match(e.request, { ignoreSearch: true }) ?? Response.error(); }
  })());
});
