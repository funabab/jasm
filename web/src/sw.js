// Lets the player be installed and work without a connection. offline.js fills in what to keep when
// the site is built: the player's page and all it uses, the emulator too. Files under _astro/ carry
// their fingerprint in their names and never change: the copy kept here is as good as the one on the
// server. For all others the network comes first, so a new version is never hidden behind an old
// copy, unless it takes longer than anybody waits. Games are kept by the player itself (js/keep.js).
// All addresses are relative: the site may stand in a folder, and its origin may hold other sites.
const MARK = 'jasm-', KEPT = MARK + 'VERSION', FILES = [/* FILES */], WAIT = 3000;
const FIXED = new URL('_astro/', location).pathname, PLAYER = new URL('play/', location).href;
// A browser may hold an older copy of what has no fingerprint; it would not fit the new files.
addEventListener('install', (e) => e.waitUntil(caches.open(KEPT).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: f.startsWith('_astro/') ? 'default' : 'reload' }))))));
addEventListener('activate', (e) => e.waitUntil(Promise.all([clients.claim(), caches.keys().then((names) => Promise.all(names.filter((k) => k.startsWith(MARK) && k !== KEPT).map((k) => caches.delete(k))))])));
addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  e.respondWith((async () => {
    // A link to one game is the same page as any other.
    const had = await (await caches.open(KEPT)).match(pathname);
    if (had && pathname.startsWith(FIXED)) return had;
    const come = fetch(e.request);
    try { return await (had ? Promise.race([come, new Promise((go) => setTimeout(go, WAIT, had))]) : come); }
    catch { return had ?? (e.request.mode === 'navigate' ? Response.redirect(PLAYER) : Response.error()); }
  })());
});
