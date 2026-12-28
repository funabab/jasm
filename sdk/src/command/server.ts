import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { errorMessage } from '../../../web/src/shared/errors.ts';
import { isString, oneOf, recordOf } from '../../../web/src/shared/guards.ts';
import type { SavesFolder } from './saves-folder.ts';

export interface PageReport {
  what: 'running' | 'error' | 'link';
  text: string;
}
export interface Page {
  jar: { name: string; bytes: Uint8Array };
  saves: SavesFolder | null;
  onOpen(): void;
  onClose(): void;
  onReport(report: PageReport): void;
}

interface Answer {
  status?: number;
  type?: string;
  body?: string | Uint8Array;
}

const DIST = import.meta.dirname;
const FILES: Record<string, string> = {
  '': 'command/index.html',
  'page.css': 'command/page.css',
  'icon.svg': 'command/icon.svg',
  'command-page.js': 'command-page.js',
  'index.js': 'index.js',
};
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};
const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; " +
    "img-src 'self' blob:; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};
const BYTES = 'application/octet-stream';
const RELOAD_MS = 1500;
const NOT_FOUND: Answer = { status: 404, body: 'Not found' };

const isReport = recordOf<PageReport>({ what: oneOf('running', 'error', 'link'), text: isString }, {});

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  for await (const piece of request) if (piece instanceof Uint8Array) pieces.push(piece);
  if (!request.complete) throw new Error('the page sent only a part');
  return Buffer.concat(pieces);
}

async function answerFile(name: string): Promise<Answer> {
  const file = FILES[name] ?? (/^files\/[\w-]+\.\w+$/.test(name) ? name : null);
  if (!file) return NOT_FOUND;
  return { type: TYPES[path.extname(file)], body: await fs.readFile(path.join(DIST, file)) };
}

async function answerSaves(request: IncomingMessage, saves: SavesFolder, key: string): Promise<Answer> {
  if (request.method === 'PUT') await saves.save(key, await readBody(request));
  else if (request.method === 'DELETE') await saves.remove(key);
  else {
    const body = await saves.load(key);
    return body ? { type: BYTES, body } : NOT_FOUND;
  }
  return {};
}

function createConnections({ onOpen, onClose }: Page) {
  const open = new Set<ServerResponse>();
  let closing: NodeJS.Timeout | undefined;
  return (response: ServerResponse) => {
    clearTimeout(closing);
    open.add(response);
    response.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream' });
    response.write('retry: 500\n\n');
    response.on('close', () => {
      open.delete(response);
      if (!open.size) closing = setTimeout(onClose, RELOAD_MS);
    });
    onOpen();
  };
}

export async function serveGame(page: Page): Promise<{ address: string; close(): void }> {
  const { jar, saves } = page;
  const secret = `/${randomBytes(16).toString('hex')}/`;
  const jarAddress = `game/${encodeURIComponent(jar.name)}`;
  const connect = createConnections(page);

  async function answer(request: IncomingMessage, { pathname, searchParams }: URL): Promise<Answer> {
    const name = pathname.slice(secret.length);
    if (name === 'about')
      return { type: 'application/json', body: JSON.stringify({ jar: jarAddress, saves: !!saves }) };
    if (name === jarAddress) return { type: BYTES, body: jar.bytes };
    if (saves && name === 'saves')
      return { type: 'application/json', body: JSON.stringify(await saves.list(searchParams.get('prefix') ?? '')) };
    if (saves && name.startsWith('saves/'))
      return answerSaves(request, saves, decodeURIComponent(name.slice('saves/'.length)));
    if (name === 'report') {
      const report: unknown = JSON.parse((await readBody(request)).toString());
      if (isReport(report)) page.onReport(report);
      return {};
    }
    return answerFile(name);
  }

  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (`http://${request.headers.host}` !== address || !url.pathname.startsWith(secret)) {
      response.writeHead(403, HEADERS).end();
      return;
    }
    if (url.pathname === `${secret}connection`) {
      connect(response);
      return;
    }
    answer(request, url)
      .catch((e: unknown): Answer => ({ status: 500, body: errorMessage(e) }))
      .then(({ status = 200, type = 'text/plain; charset=utf-8', body = '' }) => {
        const size = Buffer.byteLength(body);
        response.writeHead(status, { ...HEADERS, 'content-type': type, 'content-length': size }).end(body);
      })
      .catch(() => response.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const listening = server.address();
  if (!listening || isString(listening)) throw new Error('no port is free');
  const address = `http://127.0.0.1:${listening.port}`;
  return {
    address: address + secret,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
