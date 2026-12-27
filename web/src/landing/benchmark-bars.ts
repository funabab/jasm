// The figures (components/Speed.astro) are all in the page already; this gives the bars their
// length, shows one measure at a time and lets the bars grow when they are first seen.
import { $, $$, getElementOf } from '../shared/dom.ts';
export function start(): void {
  for (const i of $$('.track i')) i.style.width = i.dataset.part + '%';
  for (const t of $$('.speed tbody')) $$(':scope > tr', t).forEach((r, n) => r.style.setProperty('--n', String(n)));
  const box = $('.benchmark');
  const chart = $('.chart', box);
  const select = getElementOf(HTMLSelectElement, 'select', box);
  const buttons = $$('button', box);
  const sheets = $$(':scope > *', chart);
  function show(i: number) {
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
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
  io.observe($('.starts'));
}
