import zlib from 'node:zlib';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const BITS_PER_CHANNEL = 8;
const RGB = 2;
const NO_FILTER = Buffer.from([0]);

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([length, body, checksum]);
}

export function encodePng(width: number, height: number, rgb: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([BITS_PER_CHANNEL, RGB], 8);
  const stride = width * 3;
  const rows = Array.from({ length: height }, (_, y) => rgb.subarray(y * stride, (y + 1) * stride));
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows.flatMap((row) => [NO_FILTER, row])))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function shrinkToRgb(bgra: Uint8Array, width: number, height: number, step = 1): Buffer {
  const source = Buffer.from(bgra.buffer, bgra.byteOffset, bgra.byteLength);
  const columns = Math.floor(width / step);
  const rows = Math.floor(height / step);
  const rgb = Buffer.alloc(columns * rows * 3);
  let to = 0;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++, to += 3) rgb.writeUIntBE(source.readUIntLE((y * width + x) * step * 4, 3), to, 3);
  return rgb;
}
