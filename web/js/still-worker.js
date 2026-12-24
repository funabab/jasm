// Runs a game unseen for its picture. See still.js.
import { load, Machine } from './core.js';
import { play, way, rate, WAYS, WORTH, DAWN } from './opening.js';

// A game nobody has looked at yet is tried for this long, in the phone's time and in ours.
const TRY = 30000, PATIENCE = 4000, STEP = 500;

onmessage = async ({ data: o }) => {
  try {
    await load(o.core);
    const attrs = (o.attrs ? o.attrs.replace(/\s*$/, '\n') : '') + '@microedition.locale: en-US\n';
    const m = new Machine({ jar: o.jar, attrs, width: o.width, height: o.height, now: DAWN });
    let best;
    if (o.still) { for (const _ of play(m, way(o.still), { slice: 1e9 })); best = m.pixels(); }
    else {
      const px = new Uint8Array(m.size), start = performance.now();
      let top = WORTH, seen = -1;
      for (const _ of play(m, { keys: WAYS.a, until: TRY }, { every: STEP })) {
        if (m.frame === seen) continue;
        seen = m.frame;
        const score = rate(m.pixels(px), o.width);
        if (score > top * 1.08) { top = score; best = px.slice(); }
        if (performance.now() - start > PATIENCE) break;
      }
      if (!best && m.fault) throw new Error(m.fault);
    }
    m.close();
    if (!best) { postMessage({ blob: null }); return; }
    for (let i = 0; i < best.length; i += 4) { const b = best[i]; best[i] = best[i + 2]; best[i + 2] = b; best[i + 3] = 255; }
    const c = new OffscreenCanvas(o.width, o.height);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(best.buffer), o.width, o.height), 0, 0);
    postMessage({ blob: await c.convertToBlob({ type: 'image/png' }) });
  } catch (e) { postMessage({ error: e.message }); }
};
