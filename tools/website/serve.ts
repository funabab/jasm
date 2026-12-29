import fs from 'node:fs';
import http from 'node:http';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { Args } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';
import { contentTypeOf, readForBrowser } from '../lib/browser-files.ts';

interface HeaderRule {
  path: string;
  headers: [name: string, value: string][];
}

const USAGE = `usage: node tools/website/serve.ts [PORT] [FOLDER] [--site DIR]
Serves the built site (npm --prefix web run build, or DIR) at http://localhost:PORT, 8080 if not said, with the
headers of web/public/_headers, and web/ as it is under /raw/, for tests of single modules.
FOLDER is the one the site was built for, such as jasm after SITE_URL=http://localhost:8080/jasm.`;
const HTML = contentTypeOf('page.html');
const COMPRESSIBLE = /\.(html|js|ts|css|json|wasm|svg|bin|txt|webmanifest)$/;
const RAW = '/raw/';
const ONLY_FOR_HTTPS = 'strict-transport-security';

const web = inRoot('web');
const args = new Args(USAGE);
const site = path.resolve(args.value('--site') ?? path.join(web, 'dist'));
const [port = '8080', folder = ''] = args.expectRest(0, 2);
const base = folder.replace(/^\/*(?=.)/, '/').replace(/\/+$/, '');
const headerRules = readHeaderRules(path.join(web, 'public/_headers'));
const compressedFiles = new Map<string, Buffer>();

function readHeaderRules(file: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('/')) rules.push({ path: line.trim(), headers: [] });
    else if (/^\s+\S/.test(line)) {
      const colon = line.indexOf(':');
      rules.at(-1)?.headers.push([line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()]);
    }
  }
  return rules;
}

const isRuleFor = (rule: HeaderRule, url: string): boolean =>
  rule.path.endsWith('*') ? url.startsWith(rule.path.slice(0, -1)) : url === rule.path;

function headersFor(url: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of headerRules.filter((rule) => isRuleFor(rule, url)).flatMap((rule) => rule.headers))
    if (name !== ONLY_FOR_HTTPS) headers[name] = headers[name] ? `${headers[name]}, ${value}` : value;
  return headers;
}

function decodePath(url: string): string | null {
  try {
    return path.posix.normalize(decodeURIComponent(new URL(url, 'http://localhost').pathname));
  } catch {
    return null;
  }
}

const redirect = (response: ServerResponse, location: string) => response.writeHead(301, { location }).end();

function sendNotFound(response: ServerResponse, url: string): void {
  const page = path.join(site, '404.html');
  response
    .writeHead(404, { ...headersFor(url), 'content-type': HTML, 'cache-control': 'no-store' })
    .end(fs.existsSync(page) ? fs.readFileSync(page) : 'Not found');
}

function readCompressed(file: string, etag: string): Buffer {
  const key = file + etag;
  const kept = compressedFiles.get(key);
  if (kept) return kept;
  const compressed = zlib.gzipSync(readForBrowser(file), { level: 9 });
  compressedFiles.set(key, compressed);
  return compressed;
}

function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  file: string,
  headers: OutgoingHttpHeaders,
): void {
  const { size, mtimeMs } = fs.statSync(file);
  const etag = `"${size.toString(36)}-${Math.round(mtimeMs).toString(36)}"`;
  const isCompressed = COMPRESSIBLE.test(file) && /gzip/.test(String(request.headers['accept-encoding']));
  const allHeaders = {
    'content-type': contentTypeOf(file),
    'cache-control': 'no-cache',
    etag,
    ...headers,
    ...(isCompressed && { 'content-encoding': 'gzip', vary: 'accept-encoding' }),
  };
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, allHeaders).end();
    return;
  }
  const content = isCompressed ? readCompressed(file, etag) : readForBrowser(file);
  response.writeHead(200, { ...allHeaders, 'content-length': content.length }).end(content);
}

function answer(request: IncomingMessage, response: ServerResponse): void {
  const address = request.url ?? '/';
  const requestedPath = decodePath(address);
  if (requestedPath === null) {
    response.writeHead(400).end();
    return;
  }
  if (requestedPath === RAW) {
    response.writeHead(200, { 'content-type': HTML }).end('<!doctype html><title>raw</title>');
    return;
  }
  const isRaw = requestedPath.startsWith(RAW);
  if (!isRaw && base && requestedPath === base) {
    redirect(response, `${base}/`);
    return;
  }
  const isUnderBase = requestedPath.startsWith(`${base}/`);
  const url = isRaw ? requestedPath : isUnderBase ? requestedPath.slice(base.length) : '/nothing';
  const root = isRaw ? web : site;
  let file = path.join(root, isRaw ? url.slice(RAW.length - 1) : url);
  if (file !== root && !file.startsWith(root + path.sep)) {
    response.writeHead(403).end();
    return;
  }
  if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) {
    if (!/^[^?]*\/(\?|$)/.test(address)) {
      redirect(response, `${address}/`);
      return;
    }
    file = path.join(file, 'index.html');
  }
  if (fs.existsSync(file)) sendFile(request, response, file, isRaw ? {} : headersFor(url));
  else sendNotFound(response, url);
}

http.createServer(answer).listen(+port, '127.0.0.1', () => console.log(`http://localhost:${port}${base}/`));
