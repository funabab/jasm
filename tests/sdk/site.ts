import fs from 'node:fs';
import http from 'node:http';
import type { OutgoingHttpHeaders } from 'node:http';
import { contentTypeOf } from '../../tools/lib/browser-files.ts';
import { inRoot } from '../../tools/lib/paths.ts';

export interface Site {
  address: string;
  otherAddress: string;
  embedAddress: string;
  requests: string[];
  close(): void;
}

const STRICT =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:; base-uri 'none'";
const strictWithCdn = (cdn: string) =>
  `default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${cdn}; worker-src blob: ${cdn}; connect-src 'self' ${cdn}; img-src 'self' blob:`;
const JAR = '/red-route.jar';
const CDN = '/npm/jasm-player@0.1.0';
const HTML = contentTypeOf('page.html');
const FILES: Record<string, string> = {
  [JAR]: 'web/demo/red-route.jar',
  '/letters.jar': '.blood/letters.jar',
  '/screens.jar': '.blood/screens.jar',
  '/photo.jar': 'web/public/icon-192.png',
};

const page = (head: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Shop</title>${head}</head>
<body><h1>Shop</h1><div class="place" id="first"></div><div class="place" id="second"></div></body></html>`;

const PAGES: Record<string, (other: string) => string> = {
  '/': () => page('<link rel="stylesheet" href="/shop.css"><script type="module" src="/shop.js"></script>'),
  '/strict': () => page('<link rel="stylesheet" href="/shop.css"><script type="module" src="/shop.js"></script>'),
  '/script': (other) => page(`<script src="${other}/dist/jasm.js"></script>`),
  '/cdn': (other) => page(`<script src="${other}${CDN}"></script>`),
  '/module-elsewhere': (other) =>
    page(`<script type="module">globalThis.JASM = await import('${other}/dist/index.js')</script>`),
  '/shop.js': () => "import * as JASM from '/dist/index.js'; globalThis.JASM = JASM;",
  '/embed.css': () => '.jasm-bar button { background: rgb(1, 2, 3) }',
  '/shop.css': () => `body { margin: 20px; font-family: sans-serif }
.place { max-width: 300px; margin-bottom: 20px }
button { background: blue; color: red; padding: 2em; text-transform: uppercase; border: 5px solid }
canvas { max-width: 50%; height: auto }
p { margin: 3em }`,
};

interface Answer {
  status: number;
  headers: OutgoingHttpHeaders;
  body: Buffer | string;
}

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

function framePage({ searchParams }: URL): string {
  const attributes = [...searchParams].map(([name, value]) => `${name}="${escapeHtml(value)}"`).join(' ');
  return page(`<style>iframe { width: 300px; height: 460px; border: 0 }</style>`).replace(
    '<div class="place" id="first"></div>',
    `<iframe ${attributes}></iframe>`,
  );
}

const elementPage = ({ searchParams }: URL, embed: string) =>
  page(`<script src="${embed}/embed/v1/embed.js"></script>`).replace(
    '<div class="place" id="first"></div>',
    `<div style="max-width: 300px; color: rgb(10, 20, 200); font-family: Georgia"><jasm-player ${[...searchParams]
      .map(([name, value]) => `${name}="${escapeHtml(value)}"`)
      .join(' ')}></jasm-player></div>`,
  );

const PUBLISHED_AT = 'https://jasmplayer.devfunsho.me';

function readHeaderRules(address: string): { pattern: RegExp; headers: [name: string, value: string][] }[] {
  const text = fs.readFileSync(inRoot('sdk/dist-site/_headers'), 'utf8').replaceAll(PUBLISHED_AT, address);
  return text
    .split(/\n(?=\/)/)
    .map((rule) => rule.trimEnd().split('\n'))
    .map(([path = '', ...lines]) => ({
      pattern: new RegExp(`^${path.replaceAll('*', '.*')}$`),
      headers: lines
        .filter((line) => !line.trim().startsWith('!'))
        .map((line): [string, string] => {
          const [name = '', ...value] = line.trim().split(': ');
          return [name.toLowerCase(), value.join(': ')];
        }),
    }));
}

function answerAsEmbed({ pathname }: URL, address: string): Answer {
  const headers: OutgoingHttpHeaders = {};
  for (const rule of readHeaderRules(address))
    if (rule.pattern.test(pathname)) for (const [name, value] of rule.headers) headers[name] = value;
  const file = inRoot(`sdk/dist-site${pathname.endsWith('/') ? `${pathname}index.html` : pathname}`);
  if (!fs.existsSync(file)) return { status: 404, headers, body: 'Not found' };
  return { status: 200, headers: { ...headers, 'content-type': contentTypeOf(file) }, body: fs.readFileSync(file) };
}

function answer(url: URL, other: string, embed: string): Answer {
  const { pathname } = url;
  const write = PAGES[pathname];
  const headers: OutgoingHttpHeaders = { 'cache-control': 'no-store' };
  if (!pathname.startsWith('/closed/')) headers['access-control-allow-origin'] = '*';
  if (pathname === '/strict')
    headers['content-security-policy'] = STRICT.replace('img-src', "style-src 'self'; img-src");
  if (pathname === '/cdn') headers['content-security-policy'] = strictWithCdn(other);
  if (pathname === '/frame' || pathname === '/embed')
    return {
      status: 200,
      headers: { ...headers, 'content-type': HTML },
      body: pathname === '/frame' ? framePage(url) : elementPage(url, embed),
    };
  if (pathname === '/moved.jar') return { status: 302, headers: { ...headers, location: `${other}${JAR}` }, body: '' };
  if (write)
    return {
      status: 200,
      headers: { ...headers, 'content-type': pathname.includes('.') ? contentTypeOf(pathname) : HTML },
      body: write(other),
    };
  const name = pathname === CDN ? '/dist/jasm.js' : pathname.replace(/^\/closed/, '').replace(CDN, '');
  const file = inRoot(FILES[name] ?? (name.startsWith('/dist/') ? `sdk${name}` : 'missing'));
  if (!fs.existsSync(file)) return { status: 404, headers, body: 'Not found' };
  const body = fs.readFileSync(file);
  return {
    status: 200,
    headers: { ...headers, 'content-type': contentTypeOf(file), 'content-length': body.length },
    body,
  };
}

async function listen(
  answerTo: (url: URL) => Answer,
  requests: string[] = [],
): Promise<{ address: string; close(): void }> {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    requests.push(url.pathname);
    const { status, headers, body } = answerTo(url);
    response.writeHead(status, headers).end(body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port is free');
  return { address: `http://127.0.0.1:${address.port}`, close: () => server.close() };
}

export async function openSite(): Promise<Site> {
  const requests: string[] = [];
  const embed = await listen((url) => answerAsEmbed(url, embed.address));
  const elsewhere = await listen((url) => answer(url, '', ''));
  const own = await listen((url) => answer(url, elsewhere.address, embed.address), requests);
  return {
    address: own.address,
    otherAddress: elsewhere.address,
    embedAddress: embed.address,
    requests,
    close() {
      embed.close();
      own.close();
      elsewhere.close();
    },
  };
}
