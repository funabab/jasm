const CACHE_PREFIX = 'jasm-';
const CACHE_NAME = CACHE_PREFIX + '__VERSION__';
const FILES = ['__FILES__'];
const NETWORK_WAIT_MS = 3000;

const toUrl = (/** @type {string} */ path) => new URL(path, location.href);
const CATALOG_PATH = toUrl('catalog/').pathname;
const UNCHANGING_PATHS = [toUrl('_astro/').pathname, CATALOG_PATH];
const LIBRARY_URL = toUrl('play/').href;

async function storeFiles() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(
    FILES.map((file) => {
      const isUnchanging = /^(_astro|catalog)\//.test(file);
      return new Request(file, { cache: isUnchanging ? 'default' : 'reload' });
    }),
  );
}

async function deleteOldCaches() {
  const names = await caches.keys();
  const oldNames = names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
  await Promise.all(oldNames.map((name) => caches.delete(name)));
}

async function findStored(/** @type {Cache} */ cache, /** @type {Request} */ request) {
  const stored = await cache.match(new URL(request.url).pathname);
  if (stored) return stored;
  const isPlayerPage = request.mode === 'navigate' && request.url.startsWith(LIBRARY_URL);
  return isPlayerPage ? cache.match(LIBRARY_URL) : undefined;
}

async function storeResponse(
  /** @type {Cache} */ cache,
  /** @type {string} */ pathname,
  /** @type {Promise<Response>} */ fetching,
) {
  const response = await fetching;
  if (response.ok) await cache.put(pathname, response.clone());
}

async function respond(/** @type {FetchEvent} */ event) {
  const { request } = event;
  const { pathname } = new URL(request.url);
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  if (!cache) return fetch(request);
  const stored = await findStored(cache, request);
  if (stored && UNCHANGING_PATHS.some((path) => pathname.startsWith(path))) return stored;
  const fetching = fetch(request);
  if (pathname.startsWith(CATALOG_PATH)) event.waitUntil(storeResponse(cache, pathname, fetching).catch(() => {}));
  try {
    if (!stored) return await fetching;
    const storedAfterWaiting = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT_MS, stored));
    return await Promise.race([fetching, storedAfterWaiting]);
  } catch {
    if (stored) return stored;
    return request.mode === 'navigate' ? Response.redirect(LIBRARY_URL) : Response.error();
  }
}

addEventListener('install', (event) => event.waitUntil(storeFiles()));
addEventListener('activate', (event) => event.waitUntil(Promise.all([clients.claim(), deleteOldCaches()])));
addEventListener('fetch', (event) => {
  const isOwnFile = new URL(event.request.url).origin === location.origin;
  if (event.request.method === 'GET' && isOwnFile) event.respondWith(respond(event));
});
