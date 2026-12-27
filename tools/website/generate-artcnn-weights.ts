// Turns the author's GLSL of ArtCNN C4F16 into web/src/emulator/picture/artcnn-weights.ts: its numbers as 16-bit
// floats, which is what the shader itself asks a graphics card to keep them in.
//   node tools/website/generate-artcnn-weights.ts ArtCNN_C4F16.glsl      (github.com/Artoriuz/ArtCNN, GLSL/)
// Per layer, for each group of four outputs: the weights by input group, row and column, one
// number per output and input as in the original's matrices; then the biases of all groups.
import { readFileSync, writeFileSync } from 'node:fs';
import { must } from '../lib/args.ts';

const layers = readFileSync(must(process.argv[2], 'the path of ArtCNN_C4F16.glsl'), 'utf8')
  .split('//!DESC')
  .slice(1, 8);
const out: number[] = [];
for (const [n, text] of layers.entries()) {
  const biases: number[][] = [];
  const groups: number[][][] = [];
  for (const [, g = '', v = ''] of text.matchAll(/V4 result(\d) = V4\(([^)]*)\)/g))
    biases[+g] = v.split(',').map(Number);
  for (const [, g = '', v = '', i = '', x = '', y = ''] of text.matchAll(
    /result(\d) \+= [VM]4\(([^)]*)\) \* inp_(\d)_(\d)_(\d)/g,
  ))
    (groups[+g] ??= [])[+i * 9 + +y * 3 + +x] = v.split(',').map(Number);
  const flat = [...groups.flat(2), ...biases.flat()];
  const want = [n ? 0 : 160, 2320, 2320, 2320, 2320, 2320, 580][n] || 160;
  if (flat.length !== want || flat.some((v) => !Number.isFinite(v)))
    throw new Error(`layer ${n}: ${flat.length} numbers, not ${want}`);
  out.push(...flat);
}
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
const half = (v: number) => {
  f32[0] = v;
  const u = u32[0] ?? 0;
  const s = (u >>> 16) & 0x8000;
  const e = ((u >>> 23) & 255) - 112;
  const m = u & 0x7fffff;
  if (e >= 31) throw new Error('too large');
  if (e <= 0) return s | Math.round((m | 0x800000) / 2 ** (14 - e)); // counts in steps of 2^-24
  return s | ((e << 10) + Math.round(m / 8192));
};
const bytes = Buffer.from(Uint16Array.from(out, half).buffer);
writeFileSync(
  new URL('../../web/src/emulator/picture/artcnn-weights.ts', import.meta.url),
  `// Made by tools/website/generate-artcnn-weights.ts from ArtCNN_C4F16.glsl. ArtCNN is (c) 2024 Joao Chrisostomo, MIT: see public/licenses.txt.\nexport default '${bytes.toString('base64')}';\n`,
);
console.log(out.length, 'numbers,', bytes.length, 'bytes');
