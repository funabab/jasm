// The figures (components/Speed.astro) are all in the page already; this gives the bars their
// length, shows one measure at a time and lets the bars grow when they are first seen.
export function start() {
  for (const i of document.querySelectorAll('.track i')) i.style.width = i.dataset.part + '%';
  for (const t of document.querySelectorAll('.speed tbody'))
    [...t.rows].forEach((r, n) => r.style.setProperty('--n', n));
  const box = document.querySelector('.benchmark');
  const chart = box.querySelector('.chart');
  const select = box.querySelector('select');
  const buttons = [...box.querySelectorAll('button')];
  const sheets = [...chart.children];
  function show(i) {
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', i === j));
    select.selectedIndex = i;
    sheets.forEach((s, j) => {
      s.hidden = i !== j;
    });
    // A new measure grows its bars again.
    chart.classList.remove('played');
    void chart.offsetWidth;
    chart.classList.add('played');
  }
  buttons.forEach((b, i) => {
    b.onclick = () => show(i);
  });
  select.onchange = () => show(select.selectedIndex);
  const io = new IntersectionObserver(
    (all) => {
      for (const e of all)
        if (e.isIntersecting) {
          e.target.classList.add('played');
          io.unobserve(e.target);
        }
    },
    { threshold: 0.25 },
  );
  io.observe(chart);
  io.observe(document.querySelector('.starts'));
}
