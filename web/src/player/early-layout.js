// Runs in the page itself, before the first picture. It puts the name where measure() of library.ts
// will, so that it does not move when the scripts come, and marks a visitor who will begin elsewhere
// than with the first popular game: one who was here before, who comes by a link to a game or without a connection, or who brings a file.
// It also stays to say so when the library does not come, or takes long: library.ts itself cannot.
// Its types are in comments, since it is served as it is written; they are taken out with all other comments.
{
  const root = document.documentElement;
  /** @type {(q: string) => HTMLElement} */
  const $ = (q) => {
    const el = document.querySelector(q);
    if (el instanceof HTMLElement) return el;
    throw new Error(q);
  };
  const main = $('#library');
  const now = $('.now');
  const W = innerWidth;
  const H = innerHeight;
  const has = (/** @type {() => Storage} */ where, /** @type {string} */ key) => {
    try {
      return !!where().getItem(key);
    } catch {
      return false;
    }
  };
  if (
    /[?&]game=/.test(location.search) ||
    !/\/play\/$/.test(location.pathname) ||
    location.hash ||
    !navigator.onLine ||
    has(() => localStorage, 'jasm.back') ||
    has(() => sessionStorage, 'jasm.at') ||
    has(() => sessionStorage, 'jasm.dropped')
  )
    root.classList.add('back');
  if (H > W * 1.05) main.classList.add('tall');
  else if (H < 500) main.classList.add('flat');
  else {
    const top = $('.top').offsetHeight;
    const box = Math.min(H * 0.58, H - top - now.offsetHeight - 52, 820);
    now.style.top = Math.round(top + (H - top - box - 28 - now.offsetHeight) / 2 + box + 28) + 'px';
  }
  const tell = (/** @type {string} */ text) => {
    if (root.classList.contains('ready')) return;
    const sub = $('#sub');
    const said = document.createElement('span');
    const key = document.createElement('button');
    said.textContent = text;
    key.type = 'button';
    key.className = 'maker';
    key.textContent = 'Load again';
    key.onclick = () => location.reload();
    sub.className = 'sub bad';
    sub.setAttribute('role', 'alert');
    sub.replaceChildren(said, key);
    root.classList.remove('back');
  };
  const failed = (/** @type {Event} */ e) => {
    if (e.type === 'error' && e.target instanceof Element && e.target.tagName !== 'SCRIPT') return;
    tell(navigator.onLine ? 'The library did not load.' : 'No connection.');
  };
  addEventListener('error', failed, true);
  addEventListener('unhandledrejection', failed);
  setTimeout(() => tell(navigator.onLine ? 'The library takes long to load.' : 'No connection.'), 12000);
}
