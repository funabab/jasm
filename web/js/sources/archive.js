// Any Internet Archive item: loose JARs, and JARs inside its ZIP files, which the Archive can
// list and unpack itself, so a 160 MB pack costs only the games that are played.
import { fetched, fromFile, paired } from './index.js';

const HOST = 'https://archive.org/';
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

export async function list(s) {
  const d = await (await fetched(`${HOST}metadata/${encodeURIComponent(s.item)}`)).json();
  if (!d.files) throw new Error(`The Internet Archive has no item called "${s.item}".`);
  if (d.metadata?.title) s.name = [].concat(d.metadata.title)[0];
  const out = d.files.filter((f) => /\.jar$/i.test(f.name)).map((f) => ({ file: f.name, size: +f.size, ...fromFile(f.name) }));
  const jads = d.files.filter((f) => /\.jad$/i.test(f.name)).map((f) => ({ file: f.name }));
  for (const z of d.files.filter((f) => /\.zip$/i.test(f.name))) {
    const page = await (await fetched(`${HOST}download/${enc(s.item)}/${enc(z.name)}/`)).text();
    const text = document.createElement('textarea');
    for (const m of page.matchAll(/<a href="[^"]*">([^<]*)<\/a><td>(?:<td>)?[^<]*<td id="size">(\d*)/g)) {
      text.innerHTML = m[1];
      if (/\.jar$/i.test(text.value)) out.push({ file: `${z.name}/${text.value}`, zip: z.name, size: +m[2], ...fromFile(text.value) });
      else if (/\.jad$/i.test(text.value)) jads.push({ file: `${z.name}/${text.value}` });
    }
  }
  if (!out.length) throw new Error(`"${s.item}" holds no JAR files, loose or in a ZIP.`);
  return paired(out, jads);
}
export async function open(s, g) {
  const url = g.zip
    ? `${HOST}download/${enc(s.item)}/${enc(g.zip)}/${encodeURIComponent(g.file.slice(g.zip.length + 1))}`
    : `${HOST}cors/${enc(s.item)}/${enc(g.file)}`;
  return (await fetched(url)).arrayBuffer();
}
