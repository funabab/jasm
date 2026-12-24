// JARs kept in a public GitHub repository, or a folder of one.
import { fetched, fromFile, paired } from './index.js';

export async function list(s) {
  s.branch ||= (await (await fetched(`https://api.github.com/repos/${s.repo}`)).json()).default_branch;
  const d = await (await fetched(`https://api.github.com/repos/${s.repo}/git/trees/${encodeURIComponent(s.branch)}?recursive=1`)).json();
  const out = d.tree.filter((f) => f.type === 'blob' && /\.jar$/i.test(f.path) && f.path.startsWith(s.path ?? '')).map((f) => ({ file: f.path, size: f.size, ...fromFile(f.path) }));
  if (!out.length) throw new Error(`${s.repo} holds no JAR files${s.path ? ` under ${s.path}` : ''}.`);
  return paired(out, d.tree.filter((f) => /\.jad$/i.test(f.path)).map((f) => ({ file: f.path })));
}
export async function open(s, g) {
  return (await fetched(`https://raw.githubusercontent.com/${s.repo}/${encodeURIComponent(s.branch)}/${g.file.split('/').map(encodeURIComponent).join('/')}`)).arrayBuffer();
}
