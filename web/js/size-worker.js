// Asks one game which screen it was made for, and shows it at sizes the visitor looks at: size.js in
// a worker of its own, so that a game that never comes back can be ended. See sizing.js.
import { load } from './core.js';
import { sizeOf, shots } from './size.js';

let game;
onmessage = async ({ data: q }) => {
  try {
    if (q.core) {
      await load(q.core);
      game = { jar: q.jar, attrs: q.attrs };
      postMessage({ id: q.id, ok: q.had ?? sizeOf(game) });
      return;
    }
    const all = shots(game, q.sizes, { at: q.at });
    for (const { px } of all)
      if (px)
        for (let i = 0; i < px.length; i += 4) {
          const b = px[i];
          px[i] = px[i + 2];
          px[i + 2] = b;
          px[i + 3] = 255;
        }
    postMessage({ id: q.id, ok: all });
  } catch (e) {
    postMessage({ id: q.id, error: String(e?.message ?? e) });
  }
};
