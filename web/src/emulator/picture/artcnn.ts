// ArtCNN C4F16 by Joao Chrisostomo (Artoriuz), MIT licence, see public/licenses.txt.
import WEIGHTS from './artcnn-weights.ts';
import type { shaderHeader as ShaderHeader } from './shader-header.ts';
import type { Pass, TexturePass } from './upscalers.ts';

type LayerKind = 'plain' | 'rectified' | 'residual';

const FOUR = [0, 1, 2, 3];
const TEXELS_IN_KERNEL = [...Array(9).keys()];

function readWeights(): Float32Array {
  const bytes = Uint8Array.from(atob(WEIGHTS), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: bytes.length / 2 }, (_, i) => halfToNumber(view.getUint16(i * 2, true)));
}

function halfToNumber(half: number): number {
  const sign = half & 0x8000 ? -1 : 1;
  const exponent = (half >> 10) & 31;
  const mantissa = half & 1023;
  return sign * (exponent ? (1 + mantissa / 1024) * 2 ** (exponent - 15) : mantissa * 2 ** -24);
}

const kernelOffset = (texel: number) => `${(texel % 3) - 1}, ${((texel / 3) | 0) - 1}`;

function layerShader(
  header: typeof ShaderHeader,
  inputGroups: number,
  outputGroups: number,
  kind: LayerKind = 'plain',
): string {
  const readsPicture = inputGroups === 0;
  const isResidual = kind === 'residual';
  const outputs = FOUR.slice(0, outputGroups);
  const inputs = FOUR.slice(0, inputGroups);
  const samplers = readsPicture
    ? ['game']
    : [...inputs.map((n) => `a${n}`), ...(isResidual ? outputs.map((n) => `z${n}`) : [])];
  const weightsPerOutput = TEXELS_IN_KERNEL.length * (inputGroups || 1);
  const read = (group: number, texel: number) =>
    readsPicture ? `dot(G(${kernelOffset(texel)}), vec3(0.299, 0.587, 0.114))` : `T(a${group}, ${kernelOffset(texel)})`;
  const addWeighted = (group: number, texel: number) =>
    outputs.map((n) => `s${n} += w[${n * weightsPerOutput + group * 9 + texel}] * x;`).join(' ');
  const sums = (readsPicture ? [0] : inputs).flatMap((group) =>
    TEXELS_IN_KERNEL.map((texel) => `  x = ${read(group, texel)}; ${addWeighted(group, texel)}`),
  );
  const result = (n: number) =>
    kind === 'rectified' ? `max(s${n}, 0.0)` : `s${n}${isResidual ? ` + T(z${n}, 0, 0)` : ''}`;
  return `${header(samplers, 'mediump')}
layout(std140) uniform Data { ${readsPicture ? 'vec4' : 'mat4'} w[${weightsPerOutput * outputGroups}]; vec4 b[${outputGroups}]; };
${outputs.map((n) => `layout(location = ${n}) out vec4 o${n};`).join(' ')}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ${outputs.map((n) => `vec4 s${n} = b[${n}];`).join(' ')} ${readsPicture ? 'float' : 'vec4'} x;
${sums.join('\n')}
  ${outputs.map((n) => `o${n} = ${result(n)};`).join(' ')}
}`;
}

const joinQuartersShader = (header: typeof ShaderHeader) => `${header('game, quarters')}out vec4 c;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy), p = o >> 1;
  float y = clamp(T(quarters, 0, 0)[(o.y & 1) * 2 + (o.x & 1)], 0.0, 1.0);
  vec3 v = textureLod(game, gl_FragCoord.xy / (src * 2.0), 0.0).bgr;
  c = vec4(clamp(v + y - dot(v, vec3(0.299, 0.587, 0.114)), 0.0, 1.0), 1.0);
}`;

const channelTextures = (prefix: string) => FOUR.map((n) => prefix + n);

const channelInputs = (textures: string, samplers = 'a'): Record<string, string> =>
  Object.fromEntries(FOUR.map((n) => [samplers + n, textures + n]));

export function createArtCnnPasses({
  shaderHeader,
  enlargeShader,
}: {
  shaderHeader: typeof ShaderHeader;
  enlargeShader: string;
}): Pass[] {
  const weights = readWeights();
  let used = 0;
  const layer = (code: string, inputs: TexturePass['inputs'], outputs: string[], weightCount: number): Pass => {
    const uniformData = weights.subarray(used, (used += weightCount));
    return { code, inputs, outputs, scale: 1, needsFloats: true, uniformData };
  };
  const hiddenLayer = layerShader(shaderHeader, 4, 4, 'rectified');
  return [
    layer(layerShader(shaderHeader, 0, 4), { game: 'game' }, channelTextures('z'), 160),
    layer(hiddenLayer, channelInputs('z'), channelTextures('a'), 2320),
    layer(hiddenLayer, channelInputs('a'), channelTextures('b'), 2320),
    layer(hiddenLayer, channelInputs('b'), channelTextures('a'), 2320),
    layer(hiddenLayer, channelInputs('a'), channelTextures('b'), 2320),
    layer(
      layerShader(shaderHeader, 4, 4, 'residual'),
      { ...channelInputs('b'), ...channelInputs('z', 'z') },
      channelTextures('a'),
      2320,
    ),
    layer(layerShader(shaderHeader, 4, 1), channelInputs('a'), ['q'], 580),
    { code: joinQuartersShader(shaderHeader), inputs: { game: 'game', quarters: 'q' }, outputs: ['e'], scale: 2 },
    { code: enlargeShader, inputs: { up: 'e' } },
  ];
}
