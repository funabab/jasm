import { errorMessage, isOnline } from '../../../web/src/shared/errors.ts';
import type { JarDownload, JarFile, JarSource } from '../types.ts';
import { JasmError } from './jasm-error.ts';

type AskForJar = (download: JarDownload) => Promise<JarFile>;

const ZIP_SIGNATURE = [0x50, 0x4b];
const ID_WIDTH = 7;

const nameInAddress = (url: URL) => decodeURIComponent(url.pathname.split('/').pop() ?? '');

export function nameOf(source: JarSource): string {
  if (source instanceof File) return source.name;
  if (typeof source !== 'string' && !(source instanceof URL)) return '';
  return URL.canParse(source, document.baseURI) ? nameInAddress(new URL(source, document.baseURI)) : '';
}

export function explainRefusedDownload(url: URL): string {
  return (
    `The browser was not allowed to read ${url.href}, or the server did not answer. ` +
    `${url.host} has to send this header with it: Access-Control-Allow-Origin: ${location.origin}`
  );
}

async function request(url: URL, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (e) {
    if (init.signal?.aborted) throw e;
    if (!isOnline()) throw new JasmError('offline', `There is no connection to fetch ${url.href}`, e);
    const isElsewhere = url.origin !== location.origin;
    throw new JasmError('jar-blocked', isElsewhere ? explainRefusedDownload(url) : `${url.href} did not come`, e);
  }
  if (!response.ok) throw new JasmError('jar-missing', `${url.href} answered ${response.status}`);
  return response;
}

export async function downloadJar(
  url: URL,
  { signal, onProgress }: JarDownload,
  init: RequestInit = {},
): Promise<ArrayBuffer> {
  const response = await request(url, { ...init, signal });
  const expectedSize = Number(response.headers.get('content-length')) || 0;
  if (!response.body || !expectedSize || response.headers.has('content-encoding')) return response.arrayBuffer();
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
    pieces.push(piece.value);
    received += piece.value.length;
    onProgress?.(Math.min(1, received / expectedSize));
  }
  return new Blob(pieces).arrayBuffer();
}

async function bytesOf(file: JarFile): Promise<ArrayBuffer> {
  if (file instanceof ArrayBuffer) return file;
  if (file instanceof Uint8Array) return new Uint8Array(file).buffer;
  try {
    return await file.arrayBuffer();
  } catch (e) {
    throw new JasmError('jar-missing', 'The chosen file cannot be read any more.', e);
  }
}

async function askPage(source: AskForJar, options: JarDownload): Promise<ArrayBuffer> {
  try {
    return await bytesOf(await source(options));
  } catch (e) {
    if (e instanceof JasmError || options.signal?.aborted) throw e;
    throw new JasmError('jar-missing', `The function given as jar failed: ${errorMessage(e)}`, e);
  }
}

function readSource(source: JarSource, options: JarDownload): Promise<ArrayBuffer> {
  if (typeof source === 'function') return askPage(source, options);
  if (typeof source !== 'string' && !(source instanceof URL)) return bytesOf(source);
  if (!URL.canParse(source, document.baseURI)) throw new JasmError('wrong-use', `${source} is not an address`);
  return downloadJar(new URL(source, document.baseURI), options);
}

export async function readJar(source: JarSource, options: JarDownload = {}): Promise<ArrayBuffer> {
  const jar = await readSource(source, options);
  const start = new Uint8Array(jar, 0, Math.min(jar.byteLength, ZIP_SIGNATURE.length));
  if (!ZIP_SIGNATURE.every((byte, i) => start[i] === byte))
    throw new JasmError('jar-damaged', `${nameOf(source) || 'The file'} is not a JAR file.`);
  return jar;
}

export function idOfJar(jar: ArrayBuffer): string {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;
  for (const byte of new Uint8Array(jar)) {
    first = Math.imul(first ^ byte, 2654435761);
    second = Math.imul(second ^ byte, 1597334677);
  }
  const toText = (half: number) => (half >>> 0).toString(36).padStart(ID_WIDTH, '0');
  return `${toText(first)}${toText(second)}${jar.byteLength.toString(36)}`;
}
