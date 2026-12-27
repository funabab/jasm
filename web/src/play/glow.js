// The light the game in focus throws on the dark around it, in its own colours and in dots of six
// pixels, to the sides only. (The landing page's glow.js, for a picture as well as a running game.)
import { reduced } from './ui.js';
const CELL = 6;
const OVER = 18;
const TICK = 125;
const SW = 12;
const SH = 16;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** `source()` answers `{ from: canvas, rect, reach, moving }`, or null for no light. */
export function glow(canvas, source) {
  const g = canvas.getContext('2d');
  const s = Object.assign(document.createElement('canvas'), { width: SW, height: SH });
  const sg = s.getContext('2d', { willReadFrequently: true });
  sg.imageSmoothingQuality = 'high';
  let on = false;
  let strength = 0;
  let timer = 0;
  function draw(src) {
    const b = canvas.getBoundingClientRect();
    const cols = Math.ceil(b.width / CELL);
    const rows = Math.ceil(b.height / CELL);
    if (!cols || !rows) return;
    if (canvas.width !== cols || canvas.height !== rows) {
      canvas.width = cols;
      canvas.height = rows;
    } else g.clearRect(0, 0, cols, rows);
    if (!strength || !src) return;
    const r = src.rect;
    const REACH = src.reach;
    try {
      sg.drawImage(src.from, 0, 0, SW, SH);
    } catch {
      return;
    }
    const px = sg.getImageData(0, 0, SW, SH).data;
    const out = g.createImageData(cols, rows);
    const x0 = r.left - b.left;
    const y0 = r.top - b.top;
    for (let y = 0; y < rows; y++) {
      const Y = (y + 0.5) * CELL - y0;
      const dy = Y < 0 ? -Y : Y > r.height ? Y - r.height : 0;
      if (dy > OVER) continue;
      for (let x = 0; x < cols; x++) {
        const X = (x + 0.5) * CELL - x0;
        const dx = X < 0 ? -X : X > r.width ? X - r.width : 0;
        // Under the game's own edge too: a cell seldom ends just where the game does.
        if (X > CELL && X < r.width - CELL && Y > CELL && Y < r.height - CELL) continue;
        const near = 1 - Math.hypot(dx, dy * (REACH / OVER)) / REACH;
        if (near <= 0) continue;
        // The colour at the nearest edge, going softly from one sample to the next.
        const u = Math.max(0, Math.min(SW - 1, Math.floor((X / r.width) * SW)));
        const f = Math.max(0, Math.min(SH - 1, (Y / r.height) * SH - 0.5));
        const v = Math.min(SH - 2, Math.floor(f));
        const i = (v * SW + u) * 4;
        const j = i + SW * 4;
        const m = f - v;
        const at = (k) => px[i + k] + (px[j + k] - px[i + k]) * m;
        const l = (0.3 * at(0) + 0.59 * at(1) + 0.11 * at(2)) / 255;
        if (Math.min(0.75, near ** 1.5 * (0.35 + 0.75 * l)) * strength <= (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16)
          continue;
        const o = (y * cols + x) * 4;
        for (let k = 0; k < 3; k++) out.data[o + k] = 22 + at(k) * (0.25 + 0.4 * near);
        out.data[o + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
  }
  let last;
  function step() {
    timer = 0;
    const src = on ? (last = source()) : last;
    if (on && !src) on = false;
    const goal = on ? 1 : 0;
    const by = reduced.matches ? 1 : on ? 0.25 : 0.5;
    strength += Math.sign(goal - strength) * Math.min(by, Math.abs(goal - strength));
    draw(src);
    // A picture stands still: once its light is up there is nothing more to do.
    if (!document.hidden && (strength !== goal || (on && src?.moving))) timer = setTimeout(step, TICK);
  }
  document.addEventListener('visibilitychange', () => {
    if (!timer) step();
  });
  return (next) => {
    on = next;
    clearTimeout(timer);
    step();
  };
}
