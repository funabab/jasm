import zlib from 'node:zlib';

export type ZipEntry = [name: string, data: Buffer];

const FILE_HEADER = 0x04034b50;
const FILE_HEADER_BYTES = 30;
const DIRECTORY_ENTRY = 0x02014b50;
const DIRECTORY_ENTRY_BYTES = 46;
const END_OF_DIRECTORY = 0x06054b50;
const END_OF_DIRECTORY_BYTES = 22;
const VERSION_WITH_DEFLATE = 20;
const DEFLATED = 8;

function readEntry(zip: Buffer, at: number): { entry: ZipEntry; next: number } {
  const isPacked = zip.readUInt16LE(at + 10) !== 0;
  const packedBytes = zip.readUInt32LE(at + 20);
  const nameEnd = at + DIRECTORY_ENTRY_BYTES + zip.readUInt16LE(at + 28);
  const next = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  const header = zip.readUInt32LE(at + 42);
  const start = header + FILE_HEADER_BYTES + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
  const packed = zip.subarray(start, start + packedBytes);
  const name = zip.toString('latin1', at + DIRECTORY_ENTRY_BYTES, nameEnd);
  return { entry: [name, isPacked ? zlib.inflateRawSync(packed) : Buffer.from(packed)], next };
}

export function readZip(zip: Buffer): ZipEntry[] {
  let end = zip.length - END_OF_DIRECTORY_BYTES;
  while (end >= 0 && zip.readUInt32LE(end) !== END_OF_DIRECTORY) end--;
  if (end < 0) return [];
  const entries: ZipEntry[] = [];
  let at = zip.readUInt32LE(end + 16);
  for (let count = zip.readUInt16LE(end + 10); count > 0; count--) {
    const { entry, next } = readEntry(zip, at);
    entries.push(entry);
    at = next;
  }
  return entries;
}

export function writeZip(entries: readonly ZipEntry[]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let size = 0;
  for (const [nameText, data] of entries) {
    const name = Buffer.from(nameText, 'latin1');
    const packed = zlib.deflateRawSync(data, { level: 1 });
    const header = Buffer.alloc(FILE_HEADER_BYTES);
    header.writeUInt32LE(FILE_HEADER);
    header.writeUInt16LE(VERSION_WITH_DEFLATE, 4);
    header.writeUInt16LE(DEFLATED, 8);
    header.writeUInt32LE(zlib.crc32(data), 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const listed = Buffer.alloc(DIRECTORY_ENTRY_BYTES);
    listed.writeUInt32LE(DIRECTORY_ENTRY);
    header.copy(listed, 6, 4);
    listed.writeUInt32LE(size, 42);
    files.push(header, name, packed);
    directory.push(listed, name);
    size += FILE_HEADER_BYTES + name.length + packed.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(END_OF_DIRECTORY_BYTES);
  end.writeUInt32LE(END_OF_DIRECTORY);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(size, 16);
  return Buffer.concat([...files, directoryBytes, end]);
}

export function claimSizeOfEveryFile(zip: Buffer, bytes: number): void {
  for (let at = 0; at < zip.length - 28; at++)
    if (zip.readUInt32LE(at) === DIRECTORY_ENTRY) zip.writeUInt32LE(bytes, at + 24);
}
