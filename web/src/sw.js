// Lets the player be installed and work without a connection. offline.js fills in what to keep when
// the site is built: the player's page and all it uses, the emulator too. Files under _astro/ carry
// their fingerprint in their names and never change: the copy kept here is as good as the one on the
// server. For all others the network comes first, so a new version is never hidden behind an old
// copy, unless it takes longer than anybody waits. Games are kept by the player itself (js/keep.js).
// LARGE files, such as a big upscaler model, are not fetched beforehand: the first use of one keeps it,
// and it outlives new versions of the site for as long as they still name it.
// All addresses are relative: the site may stand in a folder, and its origin may hold other sites.
const MARK = 'jasm-', KEPT = MARK + 'VERSION', FILES = [/* FILES */], LARGE = [/* LARGE */], WAIT = 3000;
const FIXED = new URL('_astro/', location).pathname, PLAYER = new URL('play/', location).href, BIG = MARK + 'large', big = new Set(LARGE.map((f) => new URL(f, location).pathname));
// A browser may hold an older copy of what has no fingerprint; it would not fit the new files.
addEventListener('install', (e) => e.waitUntil(caches.open(KEPT).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: f.startsWith('_astro/') ? 'default' : 'reload' }))))));
addEventListener('activate', (e) => e.waitUntil(Promise.all([clients.claim(), caches.keys().then((names) => Promise.all(names.filter((k) => k.startsWith(MARK) && k !== KEPT && k !== BIG).map((k) => caches.delete(k)))), tidy()])));
async function tidy() { if (!await caches.has(BIG)) return; const c = await caches.open(BIG); for (const r of await c.keys()) if (!big.has(new URL(r.url).pathname)) await c.delete(r); }
addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  e.respondWith((async () => {
    if (big.has(pathname)) {
      const c = await caches.open(BIG), had = await c.match(pathname);
      if (had) return had;
      const r = await fetch(e.request);
      // Kept beside its use, not before it; a disk that is full is no reason to go without.
      if (r.status === 200) e.waitUntil(c.put(pathname, r.clone()).catch(() => {}));
      return r;
    }
    // A link to one game is the same page as any other.
    const had = await (await caches.open(KEPT)).match(pathname);
    if (had && pathname.startsWith(FIXED)) return had;
    const come = fetch(e.request);
    try { return await (had ? Promise.race([come, new Promise((go) => setTimeout(go, WAIT, had))]) : come); }
    catch { return had ?? (e.request.mode === 'navigate' ? Response.redirect(PLAYER) : Response.error()); }
  })());
});
