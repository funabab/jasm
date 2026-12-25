// A folder on this computer, read in place through the File System Access API. The browser keeps
// the permission; after a restart it may ask again, which takes a click.
import { fromFile } from './index.js';

/** Gives each game the .jad beside it: the same path but for the ending. */
function paired(games, jads) {
  const stem = (f) => f.toLowerCase().replace(/\.ja[rd]$/, ''), by = new Map(jads.map((j) => [stem(j.file), j]));
  for (const g of games) g.paper = by.get(stem(g.file))?.handle;
  return games;
}

export const usable = 'showDirectoryPicker' in globalThis;
export async function pick() {
  const handle = await showDirectoryPicker({ id: 'games', mode: 'read' });
  return { kind: 'folder', name: handle.name, handle };
}
export async function allowed(s, ask) {
  const o = { mode: 'read' };
  if (await s.handle.queryPermission(o) === 'granted') return true;
  return ask ? await s.handle.requestPermission(o) === 'granted' : false;
}
export async function list(s) {
  if (!await allowed(s, false)) throw Object.assign(new Error(`The browser needs your permission to read "${s.name}" again.`), { ask: true });
  const out = [], jads = [];
  async function walk(dir, path, deep) {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') { if (deep < 6) await walk(h, path + name + '/', deep + 1); }
      else if (/\.jar$/i.test(name)) out.push({ file: path + name, handle: h, ...fromFile(name) });
      else if (/\.jad$/i.test(name)) jads.push({ file: path + name, handle: h });
    }
  }
  await walk(s.handle, '', 0);
  await Promise.all(out.map(async (g) => { g.size = (await g.handle.getFile()).size; }));
  if (!out.length) throw new Error(`"${s.name}" holds no JAR files.`);
  return paired(out, jads);
}
export async function open(s, g) { return (await g.handle.getFile()).arrayBuffer(); }
