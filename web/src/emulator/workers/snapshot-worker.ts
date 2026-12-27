// Opens one game and hands it back as a snapshot, then is ended: see `Machine.open` in core.ts.
import { load, Machine } from '../machine/machine.ts';
import type { OpenerJob, OpenerResult } from '../messages.ts';
import { textOf } from '../../shared/errors.ts';

const say = (r: OpenerResult, move: Transferable[] = []) => postMessage(r, { transfer: move });

onmessage = async ({ data }: MessageEvent<OpenerJob>) => {
  try {
    if (data.core) await load(data.core);
    const machine = new Machine(data.game).snapshot();
    say({ machine }, [machine.memory.buffer]);
  } catch (e) {
    say({ error: textOf(e) }); // the caller opens it itself and meets the same trouble where it can be told
  }
};
