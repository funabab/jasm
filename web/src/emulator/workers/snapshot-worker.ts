import { errorMessage } from '../../shared/errors.ts';
import { CoreMemory } from '../machine/core-memory.ts';
import { openGame, takeSnapshot } from '../machine/opened-game.ts';
import type { SnapshotJob, SnapshotResult } from '../messages.ts';

const sendResult = (result: SnapshotResult, transfer: Transferable[] = []) => postMessage(result, { transfer });

onmessage = async ({ data: { core, game } }: MessageEvent<SnapshotJob>) => {
  try {
    if (!core) throw new Error('the emulator is not here yet');
    const memory = new CoreMemory(core instanceof WebAssembly.Module ? core : await WebAssembly.compile(core));
    const machine = takeSnapshot(memory, openGame(memory, game));
    sendResult({ machine }, [machine.memory.buffer]);
  } catch (e) {
    sendResult({ error: errorMessage(e) });
  }
};
