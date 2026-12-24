// Opens one game and hands it back as a snapshot, then is ended: see `Machine.open` in core.js.
import { load, Machine } from './core.js';

onmessage = async ({ data }) => {
  try {
    await load(data.module);
    const machine = new Machine(data.game).snapshot();
    postMessage({ machine }, [machine.memory.buffer]);
  } catch (e) {
    postMessage({ error: String(e?.message ?? e) }); // the caller opens it itself and meets the same trouble where it can be told
  }
};
