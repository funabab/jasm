// The light the game throws on the page around it, in dots of six pixels: grey while it plays by
// itself, in the game's own colours once the visitor plays. It goes to the
// sides only: the words above and below stand on plain ground.
import { reduced } from '../../js/dither.js';
const CELL = 6, REACH = 168, OVER = 18, TICK = 125, SW = 12, SH = 16, BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const GREYS = [38, 44, 51, 59, 68];
export function glow(canvas, screen) {
  const g = canvas.getContext('2d'), s = Object.assign(document.createElement('canvas'), { width: SW, height: SH }), sg = s.getContext('2d', { willReadFrequently: true }); sg.imageSmoothingQuality = 'high';
  let mode = '', timer = 0, seen = false, strength = 0;
  function draw() {
    const b = canvas.getBoundingClientRect(), r = screen.getBoundingClientRect(), cols = Math.ceil(b.width / CELL), rows = Math.ceil(b.height / CELL);
    if (!cols || !rows) return;
    if (canvas.width !== cols || canvas.height !== rows) { canvas.width = cols; canvas.height = rows; }
    g.clearRect(0, 0, cols, rows); if (!strength) return;
    const from = screen.querySelector('.holder canvas'); if (!from) return;
    try { sg.drawImage(from, 0, 0, SW, SH); } catch { return; }
    const px = sg.getImageData(0, 0, SW, SH).data, out = g.createImageData(cols, rows), x0 = r.left - b.left, y0 = r.top - b.top, mine = mode === 'mine';
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const X = (x + 0.5) * CELL - x0, Y = (y + 0.5) * CELL - y0, dx = X < 0 ? -X : X > r.width ? X - r.width : 0, dy = Y < 0 ? -Y : Y > r.height ? Y - r.height : 0;
      if (!dx && !dy) continue;
      const near = 1 - Math.hypot(dx, dy * (REACH / OVER)) / REACH; if (near <= 0) continue;
      // The colour at the nearest edge, going softly from one sample to the next.
      const u = Math.max(0, Math.min(SW - 1, Math.floor((X / r.width) * SW))), f = Math.max(0, Math.min(SH - 1, (Y / r.height) * SH - 0.5)), v = Math.min(SH - 2, Math.floor(f)), i = (v * SW + u) * 4, j = i + SW * 4, m = f - v, at = (c) => px[i + c] + (px[j + c] - px[i + c]) * m, t = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16, o = (y * cols + x) * 4;
      const l = (0.3 * at(0) + 0.59 * at(1) + 0.11 * at(2)) / 255;
      if (near ** 1.5 * (0.35 + 0.75 * l) * strength > t) {
        const q = GREYS[Math.min(4, Math.floor(l * near * 6))];
        for (let c = 0; c < 3; c++) out.data[o + c] = mine ? 22 + at(c) * (0.25 + 0.4 * near) : q;
        out.data[o + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
  }
  function step() {
    timer = 0; const goal = mode ? 1 : 0, go = reduced.matches ? 1 : 0.25;
    strength += Math.sign(goal - strength) * Math.min(go, Math.abs(goal - strength));
    draw(); if (seen && !document.hidden && (mode || strength)) timer = setTimeout(step, TICK);
  }
  const wake = () => { if (!timer) step(); };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }).observe(canvas); document.addEventListener('visibilitychange', wake);
  return (next) => { if (next !== mode) { mode = next; wake(); } }; // '', 'demo' or 'mine'
}
