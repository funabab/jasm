// Serves the built site: npm --prefix web run build, then node tools/website/serve.ts [port] [folder],
// the folder when it was built for one (SITE_URL=http://localhost:8080/jasm). Any static host will do as well. Like one, it packs what gets smaller by it, answers 304 when the browser
// has the file already, and sends the headers of web/public/_headers. Under /raw/ it serves web/
// as it is, for the checks that try one module of web/js/ by itself; /raw/ alone is an empty page.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { plain } from '../lib/strip-types.ts';
const web = path.resolve(import.meta.dirname, '../../web');
const dist = web + '/dist';
const port = +(process.argv[2] ?? 0) || 8080;
const base = (process.argv[3] ?? '').replace(/^\/*(?=.)/, '/').replace(/\/+$/, '');
const types: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  ts: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
  webmanifest: 'application/manifest+json',
  txt: 'text/plain; charset=utf-8',
  webp: 'image/webp',
  png: 'image/png',
  woff2: 'font/woff2',
  jar: 'application/java-archive',
};
const packed = new Map<string, Buffer>();
/** The rules of `_headers`: a path, `*` at its end for all below it, and under it `Name: value`. */
const rules: { path: string; all: [string, string][] }[] = [];
for (const l of fs.readFileSync(web + '/public/_headers', 'utf8').split('\n')) {
  if (/^\//.test(l)) rules.push({ path: l.trim(), all: [] });
  else if (/^\s+\S/.test(l)) {
    const i = l.indexOf(':');
    rules.at(-1)?.all.push([l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]);
  }
}
function given(at: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { path: p, all } of rules)
    if (p.endsWith('*') ? at.startsWith(p.slice(0, -1)) : at === p)
      for (const [k, v] of all) if (k !== 'strict-transport-security') out[k] = out[k] ? `${out[k]}, ${v}` : v;
  return out;
}
http
  .createServer((q, r) => {
    const url = q.url ?? '/';
    let at: string;
    try {
      at = path.posix.normalize(decodeURIComponent(new URL(url, 'http://x').pathname));
    } catch {
      r.writeHead(400).end();
      return;
    }
    const raw = at.startsWith('/raw/');
    const root = raw ? web : dist;
    if (at === '/raw/') {
      r.writeHead(200, { 'content-type': types.html }).end('<!doctype html><title>raw</title>');
      return;
    }
    if (!raw && base) {
      if (at === base) {
        r.writeHead(301, { location: base + '/' }).end();
        return;
      }
      at = at.startsWith(base + '/') ? at.slice(base.length) : '/nothing';
    }
    let f = path.join(root, raw ? at.slice(4) : at);
    if (f !== root && !f.startsWith(root + path.sep)) {
      r.writeHead(403).end();
      return;
    }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
      if (!/^[^?]*\/(\?|$)/.test(url)) {
        r.writeHead(301, { location: url + '/' }).end();
        return;
      }
      f = path.join(f, 'index.html');
    }
    if (!fs.existsSync(f)) {
      r.writeHead(404, { ...given(at), 'content-type': types.html }).end(
        fs.existsSync(dist + '/404.html') ? fs.readFileSync(dist + '/404.html') : 'Not found',
      );
      return;
    }
    const s = fs.statSync(f);
    const etag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`;
    const zip =
      /\.(html|js|ts|css|json|wasm|svg|bin|txt|webmanifest)$/.test(f) &&
      /gzip/.test(String(q.headers['accept-encoding']));
    const head = {
      'content-type': types[path.extname(f).slice(1)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
      etag,
      ...(!raw && given(at)),
      ...(zip && { 'content-encoding': 'gzip', vary: 'accept-encoding' }),
    };
    if (q.headers['if-none-match'] === etag) {
      r.writeHead(304, head).end();
      return;
    }
    let d = zip ? packed.get(f + etag) : undefined;
    if (!d) {
      d = plain(f);
      if (zip) packed.set(f + etag, (d = zlib.gzipSync(d, { level: 9 })));
    }
    r.writeHead(200, { ...head, 'content-length': d.length }).end(d);
  })
  .listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}${base}/`));
