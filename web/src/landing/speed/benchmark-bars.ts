import { $, $$, getElementOf } from '../../shared/dom.ts';

const SEEN_SHARE = 0.25;

function setBarLengths(): void {
  for (const bar of $$('.track i')) bar.style.width = bar.dataset.part + '%';
  for (const table of $$('.speed tbody'))
    for (const [i, row] of $$(':scope > tr', table).entries()) row.style.setProperty('--row-index', String(i));
}

function restartBars(chart: HTMLElement): void {
  chart.classList.remove('played');
  void chart.offsetWidth;
  chart.classList.add('played');
}

export function startBenchmarkBars(): void {
  setBarLengths();
  const benchmark = $('.benchmark');
  const chart = $('.chart', benchmark);
  const select = getElementOf(HTMLSelectElement, 'select', benchmark);
  const buttons = $$('button', benchmark);
  const sheets = $$(':scope > *', chart);

  function showMeasure(shown: number) {
    for (const [i, button] of buttons.entries()) button.setAttribute('aria-pressed', String(i === shown));
    select.selectedIndex = shown;
    for (const [i, sheet] of sheets.entries()) sheet.hidden = i !== shown;
    restartBars(chart);
  }
  for (const [i, button] of buttons.entries()) button.addEventListener('click', () => showMeasure(i));
  select.addEventListener('change', () => showMeasure(select.selectedIndex));

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries)
        if (isIntersecting) {
          target.classList.add('played');
          observer.unobserve(target);
        }
    },
    { threshold: SEEN_SHARE },
  );
  observer.observe(chart);
  observer.observe($('.starts'));
}
