// Lets the player be installed and work without a connection. offline.ts fills in what to keep when
// the site is built: the player's page and all it uses, the emulator too. Files under _astro/ and
// catalog/ carry their fingerprint in their names and never change: the copy kept here is as good as the one on the
// server. For all others the network comes first, so a new version is never hidden behind an old
// copy, unless it takes longer than anybody waits. Games are kept by the player itself (js/keep.ts).
// All addresses are relative: the site may stand in a folder, and its origin may hold other sites.
const MARK = 'jasm-';
const KEPT = MARK + 'VERSION';
/** @type {string[]} */
const FILES = [/* FILES */];
const WAIT = 3000;
const at = (/** @type {string} */ p) => new URL(p, location.href);
const CATALOG = at('catalog/').pathname;
const FIXED = [at('_astro/').pathname, CATALOG];
const PLAYER = at('play/').href;
// A browser may hold an older copy of what has no fingerprint; it would not fit the new files.
addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(KEPT)
      .then((c) =>
        c.addAll(FILES.map((f) => new Request(f, { cache: /^(_astro|catalog)\//.test(f) ? 'default' : 'reload' }))),
      ),
  ),
);
addEventListener('activate', (e) =>
  e.waitUntil(
    Promise.all([
      clients.claim(),
      caches
        .keys()
        .then((names) =>
          Promise.all(names.filter((k) => k.startsWith(MARK) && k !== KEPT).map((k) => caches.delete(k))),
        ),
    ]),
  ),
);
addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  e.respondWith(
    (async () => {
      // The page of any game is the player, which goes by the address: the library's stands in for one that does not come.
      // Where the browser gives no access to what is kept, everything comes from the network.
      const kept = await caches.open(KEPT).catch(() => null);
      if (!kept) return fetch(e.request);
      const had =
        (await kept.match(pathname)) ??
        (e.request.mode === 'navigate' && e.request.url.startsWith(PLAYER) ? await kept.match(PLAYER) : undefined);
      const fixed = FIXED.some((p) => pathname.startsWith(p));
      if (had && fixed) return had;
      const come = fetch(e.request);
      // The pages of the list somebody has come by stay for days without a connection, where the browser lets them.
      if (pathname.startsWith(CATALOG))
        come.then(
          (r) => {
            if (r.ok) {
              const copy = r.clone();
              e.waitUntil(kept.put(pathname, copy).catch(() => {}));
            }
          },
          () => {},
        );
      try {
        return await (had ? Promise.race([come, new Promise((go) => setTimeout(go, WAIT, had))]) : come);
      } catch {
        return had ?? (e.request.mode === 'navigate' ? Response.redirect(PLAYER) : Response.error());
      }
    })(),
  );
});
