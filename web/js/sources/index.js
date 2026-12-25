// Where games come from. A source is `{ id, kind, name, ... }`; the module for its kind lists games
// and fetches one. To support another kind of place, write a module and add it to KINDS.
//
//   list(source)         -> [{ file, title, maker?, size?, screen?, cover? }]
//   open(source, entry, on)  -> ArrayBuffer of the JAR; `on` hears how much of it has come, 0 to 1
//
// An entry with a .jad file has its address in `jad`, or what it says in `attrs`: the text, or an
// object. Some games keep settings there that the JAR lacks.
import * as catalog from './catalog.js';
import * as archive from './archive.js';
import * as github from './github.js';
import * as folder from './folder.js';
import * as mine from './mine.js';
import * as store from '../store.js';

export const KINDS = { catalog, archive, github, folder, mine };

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
export const open = (game, on) => KINDS[game.source.kind].open(game.source, game, on);
/** What the game's .jad file says, as text: empty when it has none or it cannot be had. */
export async function attrs(game) {
  const a = game.attrs;
  if (a) return typeof a === 'string' ? a : Object.entries(a).map(([k, v]) => `${k}: ${v}\n`).join('');
  if (!game.jad) return '';
  const key = game.id + '.jad', here = game.source.kind === 'folder';
  try {
    let b = !here && await store.get('jars', key);
    if (!b) { b = await open({ ...game, file: game.jad, handle: game.paper }); if (!here) store.put('jars', key, b).catch(() => {}); }
    return new TextDecoder().decode(b);
  } catch { return ''; }
}
/** Gives each game the .jad beside it: the same path but for the ending. */
export function paired(games, jads) {
  const stem = (f) => f.toLowerCase().replace(/\.ja[rd]$/, ''), by = new Map(jads.map((j) => [stem(j.file), j]));
  for (const g of games) { const j = by.get(stem(g.file)); if (j) { g.jad = j.file; if (j.handle) g.paper = j.handle; } }
  return games;
}

const plain = (t) => t.normalize('NFKD').toLowerCase().replace(/[’'\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
/** The address of a source, as `fromAddress` reads it. Folders and added files have none. */
export const toAddress = (s) => ({ archive: () => `archive.org/details/${s.item}`, github: () => `github.com/${s.repo}${s.path || s.branch ? `/tree/${s.branch ?? 'main'}/${s.path ?? ''}` : ''}`, catalog: () => s.url })[s.kind]?.();
/** Makes a source out of whatever address was typed or pasted. */
export function fromAddress(text) {
  const t = text.trim();
  let m;
  if ((m = /archive\.org\/(?:details|download|metadata)\/([^/?#\s]+)/.exec(t))) return { kind: 'archive', item: m[1], name: m[1].replace(/[_-]+/g, ' ') };
  if ((m = /github\.com\/([^/\s]+)\/([^/?#\s]+?)(?:\.git)?(?:\/tree\/([^/\s]+)\/?([^?#\s]*))?\/?$/.exec(t))) return { kind: 'github', repo: `${m[1]}/${m[2]}`, branch: m[3], path: m[4] ?? '', name: m[2] };
  if (/^https?:\/\/\S+$/.test(t)) return { kind: 'catalog', url: t, name: new URL(t).hostname };
  if (/^[\w.-]+\/[\w.-]+$/.test(t)) return { kind: 'github', repo: t, path: '', name: t.split('/')[1] };
  if (/^[\w.-]{3,}$/.test(t)) return { kind: 'archive', item: t, name: t.replace(/[_-]+/g, ' ') };
  return null;
}

/** A readable title from a file name: `Bounce_Tales_(240x320).jar` is `Bounce Tales`, 240x320. */
export function fromFile(path) {
  const name = decodeURIComponent(path.split('/').pop()).replace(/\.jar$/i, '');
  const s = /(?<!\d)(\d{3})\s?[xX*_]\s?(\d{3})(?!\d)/.exec(name);
  const title = name.replace(/[([]?\d{3}\s?[xX*_]\s?\d{3}[)\]]?.*$/, '').replace(/[_+]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').replace(/[\s([-]+$/, '').trim();
  return { title: title || name, screen: s ? `${s[1]}x${s[2]}` : undefined };
}
export async function fetched(url, how) {
  let r;
  try { r = await fetch(url, how); } catch { throw Object.assign(new Error(`Could not reach ${new URL(url, location.href).hostname}. It may be down, or it may not allow other sites to read it.`), { offline: !navigator.onLine }); }
  if (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') throw new Error(`GitHub lists 60 repositories an hour for each connection, and that is used up. Try again after ${new Date(r.headers.get('x-ratelimit-reset') * 1000).toLocaleTimeString([], { timeStyle: 'short' })}.`);
  if (!r.ok) throw new Error(`${new URL(r.url || url, location.href).hostname} answered ${r.status} for ${decodeURIComponent(url.split('/').pop())}.`);
  return r;
}
/** The bytes at an address. `size` is what the list says of them, for `on`: a packed answer does not say itself. */
export async function bytes(url, size, on) {
  const r = await fetched(url);
  if (!on) return r.arrayBuffer();
  const parts = [], from = r.body.getReader(), all = size || +r.headers.get('content-length') || 4e5;
  for (let n = 0; ;) { const { done, value } = await from.read(); if (done) break; parts.push(value); n += value.length; on(Math.min(1, n / all)); }
  return new Blob(parts).arrayBuffer();
}
