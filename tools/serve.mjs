// Serves web/ for development: node tools/serve.mjs [port]. Any static host will do as well.
// Like one, it packs what gets smaller by it and answers 304 when the browser has the file already.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const root = path.resolve(import.meta.dirname, '../web'), port = +process.argv[2] || 8080;
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', jar: 'application/java-archive' };
const packed = new Map();
http.createServer((q, r) => {
  let f = path.join(root, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  if (!f.startsWith(root)) { r.writeHead(403).end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!q.url.split('?')[0].endsWith('/')) { r.writeHead(301, { location: q.url + '/' }).end(); return; }
    f = path.join(f, 'index.html');
  }
  if (!fs.existsSync(f)) { r.writeHead(404).end('Not found'); return; }
  const s = fs.statSync(f), etag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`, zip = /\.(html|js|css|json|wasm|svg|bin)$/.test(f) && /gzip/.test(q.headers['accept-encoding']);
  const head = { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream', 'cache-control': 'no-cache', etag, ...(zip && { 'content-encoding': 'gzip', vary: 'accept-encoding' }) };
  if (q.headers['if-none-match'] === etag) { r.writeHead(304, head).end(); return; }
  let d = zip && packed.get(f + etag);
  if (!d) { d = fs.readFileSync(f); if (zip) packed.set(f + etag, d = zlib.gzipSync(d, { level: 9 })); }
  r.writeHead(200, { ...head, 'content-length': d.length }).end(d);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
