// Serves web/ for development: node tools/serve.mjs [port]. Any static host will do as well.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../web'), port = +process.argv[2] || 8080;
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', jar: 'application/java-archive' };
http.createServer((q, r) => {
  let f = path.join(root, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  if (!f.startsWith(root)) { r.writeHead(403).end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!q.url.split('?')[0].endsWith('/')) { r.writeHead(301, { location: q.url + '/' }).end(); return; }
    f = path.join(f, 'index.html');
  }
  if (!fs.existsSync(f)) { r.writeHead(404).end('Not found'); return; }
  r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(f).pipe(r);
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
