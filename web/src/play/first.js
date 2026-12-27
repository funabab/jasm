// Runs in the page itself, before the first picture. It puts the name where measure() of library.js
// will, so that it does not move when the scripts come, and marks a visitor who will begin elsewhere
// than with the first popular game: one who was here before, who comes by a link to a game or without a connection, or who brings a file.
{
  const root = document.documentElement, main = document.getElementById('library'), now = main.querySelector('.now'), W = innerWidth, H = innerHeight
  if (/[?&]game=/.test(location.search) || !/\/play\/$/.test(location.pathname) || location.hash || !navigator.onLine || localStorage.getItem('jasm.back') || sessionStorage.getItem('jasm.at') || sessionStorage.getItem('jasm.dropped')) root.classList.add('back')
  if (H > W * 1.05) main.classList.add('tall')
  else if (H < 500) main.classList.add('flat')
  else {
    const top = main.querySelector('.top').offsetHeight, box = Math.min(H * .58, H - top - now.offsetHeight - 52, 820)
    now.style.top = Math.round(top + (H - top - box - 28 - now.offsetHeight) / 2 + box + 28) + 'px'
  }
}
