const names = ['JASM', 'J2ME-Loader', 'j2me-web', 'wie', 'FreeJ2ME-Plus', 'freej2me-web'];
const tests = [
  ['Android speed', 'Scenes per second', 'Android · Helio G99', [3178, 1792, 140, 184, 47, 3], ''],
  ['Mac speed', 'Scenes per second', 'MacBook · M2', [19596, 'Not on Mac', 1637, 1068, 1068, 29], ''],
  ['Download', 'First game download', 'Web or native Android install', [1.0, 10.8, 6, 8.9, 24.4, 29.7], ' MB'],
  ['Startup', 'Selection to first frame', 'MacBook · M2', [1.4, 'Not on Mac', 3.5, 1.8, 49.3, 13.9], ' s'],
  ['CPU', 'Share of one core at 30 fps', 'Android · Helio G99', [78, 26, 78, 104, 186, 130], '%'],
  ['Input', 'Key press to changed frame', 'Android · Helio G99', [27, 'Not measured', 30, 15, null, 66], ' ms'],
];

// Counts from the 24 December test. Only the five web emulators took part.
const starts = [
  ['JASM', 60],
  ['wie', 56],
  ['freej2me-web', 54],
  ['j2me-web', 48],
  ['FreeJ2ME-Plus', 43],
];

function compatibility() {
  const container = document.querySelector('.starts');
  container.innerHTML = `<div class="legend">
    <strong>Games started out of 60</strong><span>MacBook · M2 · Higher is better</span>
  </div>
  <table aria-label="Games started out of 60, M2 MacBook, higher is better">
    <tbody>${starts
      .map(
        ([name, count], n) =>
          `<tr class="${name === 'JASM' ? 'jasm' : ''}" style="--n:${n}">
        <th scope="row">${name}</th>
        <td aria-hidden="true"><span class="track"><i style="width:${(count / 60) * 100}%"></i></span></td>
        <td>${count}</td>
      </tr>`,
      )
      .join('')}</tbody>
  </table>
  <p class="criterion">A title screen, menu or gameplay counted as a start.</p>`;
  return container;
}

function benchmark(initial = 0) {
  const box = document.querySelector('.benchmark');
  const labels = tests.map((t) => t[0]);
  box.innerHTML = `<div class="metrics" role="group" aria-label="Benchmark metric">
    ${labels.map((label) => `<button class="key">${label}</button>`).join('')}
    <span class="pick key"><select aria-label="Benchmark metric">${labels.map((label) => `<option>${label}</option>`).join('')}</select><i></i></span>
    </div><div class="chart" aria-live="polite" aria-atomic="true"></div>
    <details class="method"><summary>How we measured · 24 and 25 Dec 2026</summary>
    <p>24 and 25 December 2026. Chrome 159 on an M2 MacBook and a Helio G99 Android phone. J2ME-Loader runs natively on Android. Its size is the installed app. All other sizes include the first game.</p>
    <p>Each synthetic scene draws a 240 × 320 tile map, 40 sprites and a line of text off screen. This measures drawing speed, independent of the screen’s refresh rate.</p></details>`;
  const buttons = box.querySelectorAll('button'),
    select = box.querySelector('select'),
    chart = box.querySelector('.chart');
  function draw(i) {
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', i === j));
    select.selectedIndex = i;
    const [, title, device, values, unit] = tests[i];
    const max = Math.max(...values.filter(Number.isFinite));
    const direction = i < 2 ? 'Higher is better' : 'Lower is better';
    const rows = names.map((name, j) => ({ name, j, v: values[j] })).filter((row) => row.v !== null);
    rows.sort((a, b) =>
      Number.isFinite(a.v) && Number.isFinite(b.v)
        ? i < 2
          ? b.v - a.v
          : a.v - b.v
        : Number.isFinite(b.v)
          ? 1
          : Number.isFinite(a.v)
            ? -1
            : 0,
    );
    chart.innerHTML = `<div class="legend"><strong>${title}</strong><span>${device} · ${direction}</span></div>
      <table aria-label="${title}, ${device}, ${direction}"><tbody>${rows
        .map(({ j, name, v }, n) => {
          const amount = Number.isFinite(v)
            ? v.toLocaleString('en-US', { minimumFractionDigits: i === 2 || i === 3 ? 1 : 0 }) +
              unit +
              (i === 2 && j === 1 ? ' installed' : '')
            : v;
          return `<tr class="${j ? '' : 'jasm'}" style="--n:${n}"><th scope="row">${name}</th>${
            Number.isFinite(v)
              ? `<td aria-hidden="true"><span class="track"><i style="width:${(100 * v) / max}%"></i></span></td><td>${amount}</td>`
              : `<td colspan="2">${amount}</td>`
          }</tr>`;
        })
        .join('')}</tbody></table>`;
  }
  // A new measure grows its bars again.
  const replay = (i) => { draw(i); chart.classList.remove('played'); void chart.offsetWidth; chart.classList.add('played'); };
  buttons.forEach((b, i) => (b.onclick = () => replay(i)));
  select.onchange = () => replay(select.selectedIndex);
  draw(initial);
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('played');
        observer.unobserve(entry.target);
      }
    },
    { threshold: 0.25 },
  );
  observer.observe(chart);
  observer.observe(compatibility());
}

export function start() {
  benchmark(0);
}
