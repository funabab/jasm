// What the visitor reads when a game does not come, or does not go on. The kinds are those of js/trouble.ts.
import { BROWSER_REQUIREMENTS, isOnline } from '../shared/errors.ts';
import type { ErrorKind } from '../shared/errors.ts';

/** What the button beside it does: try once more, load the page anew, or nothing that would help. */
type Help = 'again' | 'reload' | null;
export interface Fault {
  head: string;
  text: string;
  act: Help;
}
/** The game it happened to, and what is known of it. */
export interface About {
  title: string;
  own?: boolean;
  message?: string;
  early?: boolean;
}

/** `{ head, text, act }` for the game's window. `act`: 'again' tries once more, 'reload' loads the page anew, null when neither would help. `own`: a file of the visitor's. `early`: it ended before anybody did anything in it. */
export function fault(kind: ErrorKind | undefined, { title, own, message = '', early }: About): Fault {
  if (kind === 'site-file-missing' && !isOnline()) kind = 'offline';
  const why = message.replace(/\.$/, '');
  switch (kind) {
    case 'offline':
      return { head: 'No connection', text: 'The game could not be fetched. Connect, then try again.', act: 'again' };
    case 'archive-unavailable':
      return {
        head: 'The Internet Archive is not available',
        text: `${title} is fetched from there. Try again in a few minutes. Downloaded games still open.`,
        act: 'again',
      };
    case 'download-interrupted':
      return {
        head: 'The download broke off',
        text: `Not all of ${title} came from the Internet Archive.`,
        act: 'again',
      };
    case 'withdrawn':
      return {
        head: 'This game cannot be fetched now',
        text: `The Internet Archive does not give out the file of ${title} any more.`,
        act: 'again',
      };
    case 'wrong-file':
      return {
        head: 'This is not the right file',
        text: `The Internet Archive sent something other than ${title}, so it was not opened.`,
        act: 'again',
      };
    case 'file-missing':
      return { head: 'The file is not here any more', text: message, act: 'again' };
    case 'site-file-missing':
      return {
        head: 'The emulator did not load',
        text: 'A part of this page did not come. Load the page again.',
        act: 'reload',
      };
    case 'browser-too-old':
      return { head: 'This browser cannot run the emulator', text: BROWSER_REQUIREMENTS, act: null };
    case 'damaged-file':
      return {
        head: 'This file cannot be played',
        text: `${own ? `${title} is damaged, or not a game for phones` : `${title} cannot be started`}: ${why}.`,
        act: null,
      };
    case 'game-ended':
      return {
        head: 'The game has ended',
        text: early ? `${title} closed itself right after it started.${own ? ' The file may be damaged.' : ''}` : '',
        act: 'again',
      };
    case 'emulator-crash':
      return {
        head: 'Power cut',
        text: `${title} stopped because the emulator failed.${own ? ' The file may be damaged.' : ''}`,
        act: 'again',
      };
    case 'not-responding':
      return {
        head: 'Power cut',
        text: `${title} stopped answering.${own ? ' The file may be damaged.' : ''}`,
        act: 'again',
      };
    case 'game-error':
      return { head: 'Power cut', text: `${title} stopped: ${why}.`, act: 'again' };
    default:
      return { head: 'Power cut', text: `${title} did not start.`, act: 'again' };
  }
}
type Short = [text: string, act: Help];
const SHORT: Partial<Record<ErrorKind, Short>> = {
  'archive-unavailable': ['The Internet Archive is not available.', 'again'],
  'download-interrupted': ['The download broke off.', 'again'],
  withdrawn: ['The Internet Archive does not give out this game now.', 'again'],
  'wrong-file': ['The Internet Archive sent another file.', 'again'],
  'site-file-missing': ['The emulator did not load.', 'reload'],
  'browser-too-old': ['This browser cannot run the emulator.', null],
  'file-missing': ['The file is not here any more.', 'again'],
};
/** The same in one short line under a game on the shelf, and what its button does. */
export function short(kind?: ErrorKind): Short {
  if (!isOnline() || kind === 'offline') return ['No connection.', 'again'];
  return (kind && SHORT[kind]) ?? ['This game would not start.', 'again'];
}
