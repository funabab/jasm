// What the visitor reads when a game does not come, or does not go on. The kinds are those of js/trouble.ts.
import { TOO_OLD, online } from '../shared/errors.ts';
import type { Kind } from '../shared/errors.ts';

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
export function fault(kind: Kind | undefined, { title, own, message = '', early }: About): Fault {
  if (kind === 'part' && !online()) kind = 'offline';
  const why = message.replace(/\.$/, '');
  switch (kind) {
    case 'offline':
      return { head: 'No connection', text: 'The game could not be fetched. Connect, then try again.', act: 'again' };
    case 'away':
      return {
        head: 'The Internet Archive is not available',
        text: `${title} is fetched from there. Try again in a few minutes. Downloaded games still open.`,
        act: 'again',
      };
    case 'cut':
      return {
        head: 'The download broke off',
        text: `Not all of ${title} came from the Internet Archive.`,
        act: 'again',
      };
    case 'gone':
      return {
        head: 'This game cannot be fetched now',
        text: `The Internet Archive does not give out the file of ${title} any more.`,
        act: 'again',
      };
    case 'other':
      return {
        head: 'This is not the right file',
        text: `The Internet Archive sent something other than ${title}, so it was not opened.`,
        act: 'again',
      };
    case 'lost':
      return { head: 'The file is not here any more', text: message, act: 'again' };
    case 'part':
      return {
        head: 'The emulator did not load',
        text: 'A part of this page did not come. Load the page again.',
        act: 'reload',
      };
    case 'old':
      return { head: 'This browser cannot run the emulator', text: TOO_OLD, act: null };
    case 'damaged':
      return {
        head: 'This file cannot be played',
        text: `${own ? `${title} is damaged, or not a game for phones` : `${title} cannot be started`}: ${why}.`,
        act: null,
      };
    case 'ended':
      return {
        head: 'The game has ended',
        text: early ? `${title} closed itself right after it started.${own ? ' The file may be damaged.' : ''}` : '',
        act: 'again',
      };
    case 'crash':
      return {
        head: 'Power cut',
        text: `${title} stopped because the emulator failed.${own ? ' The file may be damaged.' : ''}`,
        act: 'again',
      };
    case 'hung':
      return {
        head: 'Power cut',
        text: `${title} stopped answering.${own ? ' The file may be damaged.' : ''}`,
        act: 'again',
      };
    case 'game':
      return { head: 'Power cut', text: `${title} stopped: ${why}.`, act: 'again' };
    default:
      return { head: 'Power cut', text: `${title} did not start.`, act: 'again' };
  }
}
type Short = [text: string, act: Help];
const SHORT: Partial<Record<Kind, Short>> = {
  away: ['The Internet Archive is not available.', 'again'],
  cut: ['The download broke off.', 'again'],
  gone: ['The Internet Archive does not give out this game now.', 'again'],
  other: ['The Internet Archive sent another file.', 'again'],
  part: ['The emulator did not load.', 'reload'],
  old: ['This browser cannot run the emulator.', null],
  lost: ['The file is not here any more.', 'again'],
};
/** The same in one short line under a game on the shelf, and what its button does. */
export function short(kind?: Kind): Short {
  if (!online() || kind === 'offline') return ['No connection.', 'again'];
  return (kind && SHORT[kind]) ?? ['This game would not start.', 'again'];
}
