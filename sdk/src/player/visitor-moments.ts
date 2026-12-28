import type { JasmPlayer } from '../types.ts';
import { toJasmError } from './errors.ts';
import type { PlayerHost } from './host.ts';

export async function saveMomentForVisitor(host: PlayerHost, player: JasmPlayer): Promise<void> {
  try {
    await player.saveMoment();
    host.notice.show('Moment saved');
    host.redrawSaves();
  } catch (e) {
    if (toJasmError(e).code === 'storage-failed') host.reportStorageFailure(e);
    else host.notice.show('The moment was not saved. Try again.');
  }
}

export async function openMomentForVisitor(host: PlayerHost, player: JasmPlayer, id: string): Promise<void> {
  host.toggleSettings(false);
  host.view.screen.focus({ preventScroll: true });
  try {
    await player.openMoment(id);
  } catch (e) {
    if (host.state !== 'failed') host.notice.show('This moment cannot be opened.');
    console.error('jasm-player:', e);
  }
}
