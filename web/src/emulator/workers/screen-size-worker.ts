// Asks one game which screen it was made for, and shows it at sizes the visitor looks at: size.ts in
// a worker of its own, so that a game that never comes back can be ended. See sizing.ts.
import { load } from '../machine/machine.ts';
import { sizeOf, shots } from '../discovery/screen-size.ts';
import type { SizeJob, SizeResult } from '../messages.ts';
import { textOf } from '../../shared/errors.ts';

const say = (r: SizeResult) => postMessage(r);
let game: { jar: ArrayBuffer; attrs: string } | undefined;
onmessage = async ({ data: q }: MessageEvent<SizeJob>) => {
  try {
    if (q.what === 'game') {
      if (q.core) await load(q.core);
      game = { jar: q.jar, attrs: q.attrs };
      say({ id: q.id, what: q.what, ok: q.had ?? sizeOf(game) });
      return;
    }
    if (!game) throw new Error('no game yet');
    const all = shots(game, q.sizes, { at: q.at });
    for (const { px } of all)
      if (px)
        for (let i = 0; i < px.length; i += 4) {
          const b = px[i] ?? 0;
          px[i] = px[i + 2] ?? 0;
          px[i + 2] = b;
          px[i + 3] = 255;
        }
    say({ id: q.id, what: q.what, ok: all });
  } catch (e) {
    say({ id: q.id, what: q.what, error: textOf(e) });
  }
};
