// Where games come from. There are three places, and none of them is an address somebody typed or
// put into a link: the list that comes with the site, files the visitor added, and a folder on the
// visitor's own disk. A source is `{ id, kind, name, ... }`; the module for its kind has
//
//   list(source)             -> [{ file, title, maker?, size?, screen? }]
//   open(source, entry, on)  -> ArrayBuffer of the JAR; `on` hears how much of it has come, 0 to 1
//
// A game of the site's list is played only if it is the very file the list means (`genuine`).
import * as catalog from './catalog.js';
import * as folder from './folder.js';
import * as mine from './mine.js';

export const KINDS = { catalog, folder, mine };

export async function list(source) {
  const games = await KINDS[source.kind].list(source);
  const used = new Set();
  return games.map((g) => {
    let slug = plain(g.title) || 'game';
    if (used.has(slug) && g.maker) slug += '-' + plain(g.maker);
    for (let n = 2, was = slug; used.has(slug); n++) slug = `${was}-${n}`;
    used.add(slug);
    return { ...g, id: `${source.id}/${g.file}`, slug, source };
  });
}
/** Whether a game is on the visitor's own disk, or here since they added it. */
export const own = (g) => ['folder', 'mine'].includes(g.source.kind);
export async function open(game, on) {
  const jar = await KINDS[game.source.kind].open(game.source, game, on);
  if (!await genuine(game, jar)) throw new Error('What came is not the file this list means, so it was not opened.');
  return jar;
}
/** A JAR's fingerprint: the first half of its SHA-256, in the letters of base64url. */
export async function sumOf(jar) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', jar), 0, 16);
  return btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** Whether these bytes are the game the list means. The visitor's own files are the visitor's business. */
export const genuine = async (game, jar) => own(game) || (!!game.sum && await sumOf(jar) === game.sum);

/** What the game's .jad file says, as text: empty when it has none or it cannot be had. */
export async function attrs(game) {
  const a = game.attrs;
  if (a) return typeof a === 'string' ? a : Object.entries(a).map(([k, v]) => `${k}: ${v}\n`).join('');
  if (!game.paper) return '';
  try { return await (await game.paper.getFile()).text(); } catch { return ''; }
}

const plain = (t) => t.normalize('NFKD').toLowerCase().replace(/[’'\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
/** A readable title from a file name: `Bounce_Tales_(240x320).jar` is `Bounce Tales`, 240x320. */
export function fromFile(path) {
  const name = path.split('/').pop().replace(/\.jar$/i, '');
  const s = /(?<!\d)(\d{3})\s?[xX*_]\s?(\d{3})(?!\d)/.exec(name);
  const title = name.replace(/[([]?\d{3}\s?[xX*_]\s?\d{3}[)\]]?.*$/, '').replace(/[_+]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').replace(/[\s([-]+$/, '').trim();
  return { title: title || name, screen: s ? `${s[1]}x${s[2]}` : undefined };
}
