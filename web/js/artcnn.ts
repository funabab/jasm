// ArtCNN C4F16, Joao Chrisostomo (Artoriuz), MIT: a network of seven layers and sixteen channels
// that doubles the brightness of a picture; colour is stretched as it is. The original is made of
// compute shaders. Here a layer is one pass that writes its sixteen channels to four textures, with
// the weights in a uniform block, which every WebGL 2 has room for.
// It is loaded by the worker when it is chosen, and imports nothing the worker has: built, that would
// be an import of the worker's own file, which Safari then runs a second time, without a game.
import WEIGHTS from './artcnn-weights.ts';
import type { Pass } from './upscalers.ts';

type Head = typeof import('./upscalers.ts').head;

const numbers = () => {
  const raw = Uint8Array.from(atob(WEIGHTS), (c) => c.charCodeAt(0));
  const view = new DataView(raw.buffer);
  return Float32Array.from({ length: raw.length / 2 }, (_, i) => {
    const h = view.getUint16(i * 2, true);
    const e = (h >> 10) & 31;
    const m = h & 1023;
    return (h & 0x8000 ? -1 : 1) * (e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24);
  });
};
const four = [0, 1, 2, 3];
const nine = [...Array(9).keys()];
const at = (k: number) => `${(k % 3) - 1}, ${((k / 3) | 0) - 1}`;

/** One layer: `ins` groups of four channels in (0 is the picture), `outs` out. */
function layer(head: Head, ins: number, outs: number, { relu, plus }: { relu?: boolean; plus?: boolean } = {}): string {
  const o = four.slice(0, outs);
  const i = four.slice(0, ins);
  const names = ins ? [...i.map((n) => `a${n}`), ...(plus ? o.map((n) => `z${n}`) : [])] : ['game'];
  const per = 9 * (ins || 1);
  return `${head(names, 'mediump')}
layout(std140) uniform Data { ${ins ? 'mat4' : 'vec4'} w[${per * outs}]; vec4 b[${outs}]; };
${o.map((n) => `layout(location = ${n}) out vec4 o${n};`).join(' ')}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ${o.map((n) => `vec4 s${n} = b[${n}];`).join(' ')} ${ins ? 'vec4' : 'float'} x;
${(ins ? i : [0]).flatMap((g) => nine.map((k) => `  x = ${ins ? `T(a${g}, ${at(k)})` : `dot(G(${at(k)}), vec3(0.299, 0.587, 0.114))`}; ${o.map((n) => `s${n} += w[${n * per + g * 9 + k}] * x;`).join(' ')}`)).join('\n')}
  ${o.map((n) => `o${n} = ${relu ? `max(s${n}, 0.0)` : `s${n}${plus ? ` + T(z${n}, 0, 0)` : ''}`};`).join(' ')}
}`;
}

// The last layer's four channels are the four quarters of each texel.
const join = (head: Head) => `${head('game, quarters')}out vec4 c;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy), p = o >> 1;
  float y = clamp(T(quarters, 0, 0)[(o.y & 1) * 2 + (o.x & 1)], 0.0, 1.0);
  vec3 v = textureLod(game, gl_FragCoord.xy / (src * 2.0), 0.0).bgr;
  c = vec4(clamp(v + y - dot(v, vec3(0.299, 0.587, 0.114)), 0.0, 1.0), 1.0);
}`;

/** `head` and `CUBIC` are those of upscalers.ts. */
export default function artcnn({ head, CUBIC }: { head: Head; CUBIC: string }): Pass[] {
  const all = numbers();
  let from = 0;
  const data = (n: number) => all.subarray(from, (from += n));
  const set = (s: string) => four.map((n) => s + n);
  const ins = (s: string, n = 'a'): Record<string, string> => Object.fromEntries(four.map((i) => [n + i, s + i]));
  const mid = layer(head, 4, 4, { relu: true });
  return [
    { code: layer(head, 0, 4), in: { game: 'game' }, to: set('z'), at: 1, half: true, data: data(160) },
    { code: mid, in: ins('z'), to: set('a'), at: 1, half: true, data: data(2320) },
    { code: mid, in: ins('a'), to: set('b'), at: 1, half: true, data: data(2320) },
    { code: mid, in: ins('b'), to: set('a'), at: 1, half: true, data: data(2320) },
    { code: mid, in: ins('a'), to: set('b'), at: 1, half: true, data: data(2320) },
    {
      code: layer(head, 4, 4, { plus: true }),
      in: { ...ins('b'), ...ins('z', 'z') },
      to: set('a'),
      at: 1,
      half: true,
      data: data(2320),
    },
    { code: layer(head, 4, 1), in: ins('a'), to: ['q'], at: 1, half: true, data: data(580) },
    { code: join(head), in: { game: 'game', quarters: 'q' }, to: ['e'], at: 2 },
    { code: CUBIC, in: { up: 'e' } },
  ];
}
