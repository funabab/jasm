import { setTimeout as sleep } from 'node:timers/promises';

export type ChecksumsByName = Map<string, string>;
type ByteRange = [first: number, last: number];

const ATTEMPTS = 4;
const LONGEST_END_OF_DIRECTORY = 70_000;
const END_OF_DIRECTORY = 'PK\x05\x06';
const END_OF_ZIP64_DIRECTORY = 'PK\x06\x06';
const DIRECTORY_ENTRY = 0x02014b50;
const ENTRY_SIZE = 46;
const IS_IN_ZIP64 = 0xffffffff;

export async function fetchPatiently<T>(
  url: string,
  read: (response: Response) => Promise<T>,
  range?: ByteRange,
): Promise<T> {
  for (let attempt = 1; ; attempt++)
    try {
      const response = await fetch(url, {
        headers: range && { range: `bytes=${range[0]}-${range[1]}` },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok || (range && response.status !== 206)) throw new Error(`${response.status} ${url}`);
      return await read(response);
    } catch (e) {
      if (attempt === ATTEMPTS) throw e;
      await sleep(attempt * 3000);
    }
}

const readBytes = async (response: Response) => Buffer.from(await response.arrayBuffer());

function locateDirectory(end: Buffer): ByteRange {
  const record = end.lastIndexOf(END_OF_DIRECTORY, undefined, 'latin1');
  let size = end.readUInt32LE(record + 12);
  let start = end.readUInt32LE(record + 16);
  if (size === IS_IN_ZIP64 || start === IS_IN_ZIP64) {
    const longRecord = end.lastIndexOf(END_OF_ZIP64_DIRECTORY, undefined, 'latin1');
    size = Number(end.readBigUInt64LE(longRecord + 40));
    start = Number(end.readBigUInt64LE(longRecord + 48));
  }
  return [start, start + size - 1];
}

export async function fetchZipDirectory(url: string, zipSize: number): Promise<ChecksumsByName> {
  const endOfZip: ByteRange = [Math.max(0, zipSize - LONGEST_END_OF_DIRECTORY), zipSize - 1];
  const directory = await fetchPatiently(
    url,
    readBytes,
    locateDirectory(await fetchPatiently(url, readBytes, endOfZip)),
  );
  const checksums: ChecksumsByName = new Map();
  for (let at = 0; at + 4 <= directory.length && directory.readUInt32LE(at) === DIRECTORY_ENTRY;) {
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    const name = directory.toString('utf8', at + ENTRY_SIZE, at + ENTRY_SIZE + nameLength);
    const checksum = directory.readUInt32LE(at + 16);
    if (!name.endsWith('/')) checksums.set(name, checksum.toString(16).padStart(8, '0'));
    at += ENTRY_SIZE + nameLength + extraLength + commentLength;
  }
  return checksums;
}
