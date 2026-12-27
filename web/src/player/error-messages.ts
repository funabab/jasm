import { BROWSER_REQUIREMENTS, isOnline } from '../shared/errors.ts';
import type { ErrorKind } from '../shared/errors.ts';

type Remedy = 'again' | 'reload' | null;
export interface ErrorDescription {
  head: string;
  text: string;
  act: Remedy;
}
export interface ErrorContext {
  title: string;
  own?: boolean;
  message?: string;
  early?: boolean;
}

export function describeError(
  kind: ErrorKind | undefined,
  { title, own, message = '', early }: ErrorContext,
): ErrorDescription {
  const messageWithoutStop = message.replace(/\.$/, '');
  const shownKind = kind === 'site-file-missing' && !isOnline() ? 'offline' : kind;
  switch (shownKind) {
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
        text: `${own ? `${title} is damaged, or not a game for phones` : `${title} cannot be started`}: ${messageWithoutStop}.`,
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
      return { head: 'Power cut', text: `${title} stopped: ${messageWithoutStop}.`, act: 'again' };
    default:
      return { head: 'Power cut', text: `${title} did not start.`, act: 'again' };
  }
}

type BriefDescription = [text: string, act: Remedy];
const BRIEF_DESCRIPTIONS: Partial<Record<ErrorKind, BriefDescription>> = {
  'archive-unavailable': ['The Internet Archive is not available.', 'again'],
  'download-interrupted': ['The download broke off.', 'again'],
  withdrawn: ['The Internet Archive does not give out this game now.', 'again'],
  'wrong-file': ['The Internet Archive sent another file.', 'again'],
  'site-file-missing': ['The emulator did not load.', 'reload'],
  'browser-too-old': ['This browser cannot run the emulator.', null],
  'file-missing': ['The file is not here any more.', 'again'],
};

export function describeErrorBriefly(kind?: ErrorKind): BriefDescription {
  if (!isOnline() || kind === 'offline') return ['No connection.', 'again'];
  return (kind && BRIEF_DESCRIPTIONS[kind]) ?? ['This game would not start.', 'again'];
}
