{
  const root = document.documentElement;
  /** @type {(selector: string) => HTMLElement} */
  const find = (selector) => {
    const el = document.querySelector(selector);
    if (el instanceof HTMLElement) return el;
    throw new Error(selector);
  };
  const library = find('#library');
  const caption = find('.now');
  const hasStored = (/** @type {() => Storage} */ storage, /** @type {string} */ key) => {
    try {
      return !!storage().getItem(key);
    } catch {
      return false;
    }
  };
  const isLinkToGame = /[?&]game=/.test(location.search) || !/\/play\/$/.test(location.pathname);
  const startsElsewhere =
    isLinkToGame ||
    location.hash ||
    !navigator.onLine ||
    hasStored(() => localStorage, 'jasm.back') ||
    hasStored(() => sessionStorage, 'jasm.at') ||
    hasStored(() => sessionStorage, 'jasm.dropped');
  if (startsElsewhere) root.classList.add('back');
  if (innerHeight > innerWidth * 1.05) library.classList.add('tall');
  else if (innerHeight < 500) library.classList.add('flat');
  else {
    const top = find('.top').offsetHeight;
    const room = innerHeight - top - caption.offsetHeight;
    const cover = Math.min(innerHeight * 0.58, room - 52, 820);
    caption.style.top = Math.round(top + (room - cover - 28) / 2 + cover + 28) + 'px';
  }
  const showProblem = (/** @type {string} */ text) => {
    if (root.classList.contains('ready')) return;
    const status = find('#sub');
    const message = document.createElement('span');
    const button = document.createElement('button');
    message.textContent = text;
    button.type = 'button';
    button.className = 'maker';
    button.textContent = 'Load again';
    button.onclick = () => location.reload();
    status.className = 'sub bad';
    status.setAttribute('role', 'alert');
    status.replaceChildren(message, button);
    root.classList.remove('back');
  };
  const handleFailure = (/** @type {Event} */ e) => {
    if (e.type === 'error' && e.target instanceof Element && e.target.tagName !== 'SCRIPT') return;
    showProblem(navigator.onLine ? 'The library did not load.' : 'No connection.');
  };
  addEventListener('error', handleFailure, true);
  addEventListener('unhandledrejection', handleFailure);
  setTimeout(() => showProblem(navigator.onLine ? 'The library takes long to load.' : 'No connection.'), 12000);
}
