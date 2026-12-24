// A list of games as a JSON file, anywhere on the web that lets other sites read it:
//
//   { "name": "My games", "base": "https://example.org/jars/",
//     "games": [{ "title": "Snake", "file": "snake.jar", "maker": "Nokia", "size": 61440,
//                 "screen": "240x320", "cover": "covers/snake.webp", "jad": "snake.jad" }] }
//
// `file` and `jad` are relative to `base`, `cover` to the JSON file. `attrs`, an object, can stand in for `jad`. Only `title` and `file` are needed.
import { fetched } from './index.js';

export async function list(s) {
  const url = new URL(s.url, document.baseURI), d = await (await fetched(url.href)).json();
  if (!Array.isArray(d.games)) throw new Error('This file has no "games" list.');
  s.base = d.base ? new URL(d.base, url).href : new URL('.', url).href;
  return d.games.map((g) => ({ ...g, cover: g.cover && new URL(g.cover, url).href }));
}
export async function open(s, g) {
  const url = /^https?:/.test(g.file) ? g.file : s.base + g.file.split('/').map(encodeURIComponent).join('/');
  return (await fetched(url)).arrayBuffer();
}
