// Lets the player be installed and work offline. offline.js fills in what to keep when the site is
// built. Files under /_astro/ carry their fingerprint in their names and never change: the copy
// kept here is as good as the one on the server. For all others the network comes first, so a new
// version is never hidden behind an old copy. Games are kept by the player itself (js/keep.js).
const KEPT = 'site-' + 'VERSION', FILES = [/* FILES */];
addEventListener('install', (e) => e.waitUntil(caches.open(KEPT).then((c) => c.addAll(FILES))));
addEventListener('activate', (e) => e.waitUntil(Promise.all([clients.claim(), caches.keys().then((names) => Promise.all(names.filter((k) => k !== KEPT).map((k) => caches.delete(k))))])));
addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(KEPT), had = () => c.match(pathname);
    if (pathname.startsWith('/_astro/')) return await had() ?? fetch(e.request);
    // A link to one game is the same page as any other.
    try { return await fetch(e.request); } catch { return await had() ?? Response.error(); }
  })());
});
