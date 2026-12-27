import { errorName } from '../../shared/errors.ts';
import { tell } from '../interface/dialog.ts';

export const NO_STORAGE = 'This browser gives no access to its storage.';

export const describeStorageProblem = (error: unknown, consequence = ''): string =>
  errorName(error) === 'QuotaExceededError'
    ? 'This browser has no room left. Remove downloaded games in Settings, then try again.'
    : `${NO_STORAGE} ${consequence}`.trim();

export async function isStored(writing: Promise<unknown>): Promise<boolean> {
  try {
    await writing;
    return true;
  } catch (e) {
    console.warn(e);
    await tell({ title: 'This could not be kept', text: describeStorageProblem(e) });
    return false;
  }
}
