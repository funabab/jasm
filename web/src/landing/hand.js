// "Take it": while the game plays by itself, a large Play key lies over it and a hand of dots taps
// it, so that nobody has to read anything. As soon as the mouse is over the game, the hand is the
// pointer and carries the key along: wherever it clicks, it hits. On taking the game, a ring of dots
// runs over the whole picture and key and hand are gone.
import { reduced, dissolve, mouse } from '../../js/dither.js';
const HAND = ['    oo        ', '   o##o       ', '   o##o       ', '   o##o       ', '   o##ooo     ', '   o##o##ooo  ', ' oo o##o##o##o', 'o##oo##o##o##o', 'o###o########o', ' o##o########o', '  o##########o', '  o#########:o', '   o########:o', '   o#######:o ', '    o#####::o ', '    o::::::o  ', '    oooooooo  '];
const TIP = [4.5, 1], DOT = 3, CELL = 6, TICK = 50, ROUND = 30, BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** `over` covers the game; `take` is called when the visitor wants it. Answers show(on). */
export function hand(over, take) {
  const key = over.querySelector('.take'), rings = over.querySelector('.rings'), pic = over.querySelector('.hand'), shade = over.querySelector('.shade'), g = rings.getContext('2d'), h = pic.getContext('2d');
  pic.width = 14; pic.height = HAND.length;
  HAND.forEach((r, y) => [...r].forEach((c, x) => { if (c !== ' ') { h.fillStyle = c === 'o' ? '#101010' : c === ':' ? '#a8a8a8' : '#f2f2f2'; h.fillRect(x, y, 1, 1); } }));
  let on = false, timer = 0, n = 0, seen = false, at = null, ring = -1, burst = -1, W = 0, H = 0, down = false;
  const snap = (v) => Math.round(v / DOT) * DOT;
  function size() { const was = [W, H]; W = over.clientWidth; H = over.clientHeight; rings.width = Math.ceil(W / CELL); rings.height = Math.ceil(H / CELL); at = burst >= 0 && at && was[0] ? [at[0] * W / was[0], at[1] * H / was[1]] : null; draw(); }
  const inside = () => { if (!mouse.at) return null; const r = over.getBoundingClientRect(), x = mouse.at[0] - r.left, y = mouse.at[1] - r.top; return x >= 0 && y >= 0 && x < r.width && y < r.height ? [x, y] : null; };
  /** A ring of dots, `r` px outside the key, looser the further it is. */
  function circle(r, wide, gone) {
    const kw = key.offsetWidth / 2, kh = key.offsetHeight / 2;
    for (let y = 0; y < rings.height; y++) for (let x = 0; x < rings.width; x++) {
      const d = Math.hypot(Math.max(0, Math.abs((x + 0.5) * CELL - at[0]) - kw), Math.max(0, Math.abs((y + 0.5) * CELL - at[1]) - kh)), v = 1 - Math.abs(d - r) / wide;
      if (d > 0 && v * (1 - gone) > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16) g.fillRect(x, y, 1, 1);
    }
  }
  function draw() {
    if (!W || (!on && burst < 0)) return;
    const p = on ? inside() : null, kw = key.offsetWidth / 2, kh = key.offsetHeight / 2, home = [W / 2, H * 0.5];
    const goal = p ? [p[0] - kw * 0.66, p[1] - kh * 0.5] : home;
    goal[0] = Math.max(kw + 9, Math.min(W - kw - 9, goal[0])); goal[1] = Math.max(kh + 9, Math.min(H - kh - 9, goal[1]));
    if (!at || reduced.matches) at = goal; else if (burst < 0) for (const i of [0, 1]) { at[i] += (goal[i] - at[i]) * 0.45; if (Math.abs(goal[i] - at[i]) < 2) at[i] = goal[i]; }
    // By itself the hand comes, taps twice and draws back.
    const c = n % ROUND, tap = !p && !reduced.matches && ((c >= 12 && c < 15) || (c >= 18 && c < 21)), away = p || reduced.matches || tap ? 0 : c > 9 && c < 23 ? 9 : 18;
    if (tap && (c === 12 || c === 18)) ring = 0; else if (ring >= 0 && ++ring > 9) ring = -1;
    key.classList.toggle('down', tap || down); over.classList.toggle('near', !!p);
    key.style.transform = `translate(${snap(at[0] - kw)}px, ${snap(at[1] - kh)}px)`;
    if (p) place(...p); else place(at[0] + kw * 0.66 + away, at[1] + kh * 0.5 + away);
    g.clearRect(0, 0, rings.width, rings.height); g.fillStyle = '#f2f2f2';
    if (ring >= 0 && !p) circle(10 + ring * 9, 13, ring / 11);
    if (burst >= 0) circle(burst * (Math.max(W, H) / 7), 70, burst / 10);
  }
  const place = (x, y) => { pic.style.transform = `translate(${snap(x) - TIP[0] * DOT}px, ${snap(y) - TIP[1] * DOT}px)`; };
  function step() { timer = 0; n++; if (burst >= 0 && ++burst > 8) { burst = -1; g.clearRect(0, 0, rings.width, rings.height); } draw(); if ((on || burst >= 0) && seen && !document.hidden) timer = setTimeout(step, TICK); }
  const wake = () => { if (!timer && (on || burst >= 0)) step(); };
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || !on) return; const p = inside(); if (p) place(...p); if (reduced.matches) draw(); }, { passive: true });
  over.addEventListener('pointerdown', () => { down = true; draw(); }); addEventListener('pointerup', () => { down = false; });
  over.addEventListener('click', () => { if (on) take(); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }).observe(over);
  new ResizeObserver(size).observe(over); document.addEventListener('visibilitychange', wake); reduced.addEventListener('change', wake);
  return (next) => {
    if (next === on) return;
    on = next; n = 4; ring = -1; over.classList.toggle('on', on);
    if (on) { over.hidden = false; size(); dissolve(shade, true, 420); dissolve(key, true, 300); dissolve(pic, true, 300); }
    else { if (!reduced.matches && at) burst = 0; dissolve(shade, false, 420); dissolve(key, false, 200); dissolve(pic, false, 0); over.classList.remove('near'); }
    wake();
  };
}
