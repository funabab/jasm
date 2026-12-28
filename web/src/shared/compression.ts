import type { Bytes } from './bytes.ts';

export const compress = (bytes: Bytes): Promise<Blob> =>
  new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();

export const decompress = async (blob: Blob): Promise<Bytes> =>
  new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
