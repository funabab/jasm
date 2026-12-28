import type { Player } from '../../../web/src/emulator/player/player.ts';
import { screenshotToCanvas } from '../../../web/src/emulator/player/player.ts';
import type { Screenshot } from '../../../web/src/emulator/messages.ts';
import { CORE_BUILD } from '../built/core-build.ts';
import type { SavedMoment } from '../types.ts';
import { JasmError } from './jasm-error.ts';
import type { Keeper } from './keeper.ts';

const THUMB_QUALITY = 0.85;

const toPicture = (screenshot: Screenshot, type: string, quality?: number): Promise<Blob | null> =>
  new Promise((resolve) => screenshotToCanvas(screenshot).toBlob(resolve, type, quality));

const isSilent = () => new JasmError('not-responding', 'The game did not answer in time.');

export async function takeScreenshot(game: Player): Promise<Blob> {
  const screenshot = await game.request('screenshot');
  const picture = screenshot && (await toPicture(screenshot, 'image/png'));
  if (!picture) throw isSilent();
  return picture;
}

export async function saveMomentOf(game: Player, gameId: string, keeper: Keeper): Promise<SavedMoment> {
  const [screenshot, snapshot] = await Promise.all([game.request('screenshot'), game.request('snapshot')]);
  if (!screenshot || !snapshot) throw isSilent();
  return keeper.saveMoment(gameId, snapshot, CORE_BUILD, await toPicture(screenshot, 'image/webp', THUMB_QUALITY));
}
