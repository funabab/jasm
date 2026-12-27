// What can go wrong on the way to a game and in it. An error is caught far from where it began, and
// what the visitor can do about it depends on its kind, so whoever finds out what happened says so:
//
//   offline   this device has no connection
//   away      the Internet Archive does not answer, or with an error of its own; or a network in between keeps it out
//   cut       the connection broke while the file came
//   gone      the Archive no longer gives out this file
//   other     it sent something else than the list means
//   lost      a file of the visitor's own that is not there any more
//   part      a part of this site did not come: the emulator, a script, the list
//   old       the browser lacks what the emulator needs
//   damaged   the file holds no game that can be run
//   crash     the emulator itself failed in the middle of the game
//   hung      the game keeps the emulator busy and nothing comes back
//   game      the game stopped, for a reason of its own that `message` has
//   ended     the game was left by its own menu
//
// web/src/play/faults.js has the words. An error without a kind is one nobody thought of.
export class Trouble extends Error {
  constructor(kind, message = kind, cause) {
    super(message, { cause });
    this.name = 'Trouble';
    this.kind = kind;
  }
}
/** Whether this device has a connection, as far as the browser knows. */
export const online = () => globalThis.navigator?.onLine !== false;
/** The kind of an error, or undefined. */
export const kindOf = (e) => e?.kind;

/**
 * A file of this site. It gives up when nothing comes for FIRST milliseconds, or when the whole takes
 * longer than ALL, so that nobody waits for ever. The answer is one the server meant: anything else is a Trouble.
 */
const FIRST = 20000;
const ALL = 120000;
export async function part(url) {
  const stop = new AbortController();
  const first = setTimeout(() => stop.abort(), FIRST);
  setTimeout(() => stop.abort(), ALL).unref?.(); // nothing happens once all has come; Node, in the tests, would wait for it
  let r;
  try {
    r = await fetch(url, { signal: stop.signal });
  } catch (e) {
    throw new Trouble(online() ? 'part' : 'offline', `${url} did not come`, e);
  } finally {
    clearTimeout(first);
  }
  if (!r.ok) throw Object.assign(new Trouble('part', `${url}: ${r.status}`), { status: r.status });
  return r;
}
/** The same for JSON, which has to be what `is` says: a network that wants a sign-in first answers everything with a page of its own. */
export async function json(url, is) {
  const r = await part(url);
  let v;
  try {
    v = await r.json();
  } catch (e) {
    throw new Trouble(online() ? 'part' : 'offline', `${url} is no JSON`, e);
  }
  if (!is(v)) throw new Trouble('part', `${url} is not what was expected`);
  return v;
}
/** What the visitor reads when the browser lacks what the emulator needs. */
export const TOO_OLD = 'It needs Safari 16.4, Chrome 91 or Firefox 105, or a later one.';
/** What a game says when it cannot begin (core/), and whether that is the file's fault. */
export const faultKind = (text) =>
  /is not a JAR|main class .* is missing|is not a MIDlet|code is damaged/.test(text) ? 'damaged' : 'game';
