import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  css: 'text/css',
  html: 'text/html; charset=utf-8',
  jar: 'application/java-archive',
  js: 'text/javascript',
  json: 'application/json',
  png: 'image/png',
  svg: 'image/svg+xml',
  ts: 'text/javascript',
  txt: 'text/plain; charset=utf-8',
  wasm: 'application/wasm',
  webmanifest: 'application/manifest+json',
  webp: 'image/webp',
  woff2: 'font/woff2',
};

export const contentTypeOf = (file: string): string =>
  CONTENT_TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream';

const isTypeScript = (file: string): boolean => /\.m?ts$/.test(file);

export const readForBrowser = (file: string): Buffer =>
  isTypeScript(file) ? Buffer.from(stripTypeScriptTypes(fs.readFileSync(file, 'utf8'))) : fs.readFileSync(file);
