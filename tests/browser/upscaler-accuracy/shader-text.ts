export type ShaderCode = [vertex: string, fragment: string];
export type ShaderSettings = Record<string, number>;

const HEADER = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec4 SourceSize, OriginalSize, OutputSize;
`;
const START_OF_VERTEX_SHADER = `uniform float isUpsideDown;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  vec4 Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
  vec2 TexCoord = isUpsideDown > 0.0 ? vec2(corner.x, 1.0 - corner.y) : corner;`;

const COMMENTS = /\/\*[\s\S]*?\*\/|\/\/.*/g;
const KEEPS_WHOLE_NUMBERS = /(?:TEX|ivec\d)\([^()]*\)|\[\d+\]|^\s*#(?:if|line|extension).*$/;
const WHOLE_NUMBER = /(?<![\w.])(\d+)(?![\w.])/;
const KEPT_OR_WHOLE_NUMBER = new RegExp(`(${KEEPS_WHOLE_NUMBERS.source})|${WHOLE_NUMBER.source}`, 'gm');

const writeWholeNumbersAsDecimals = (code: string) =>
  code.replace(KEPT_OR_WHOLE_NUMBER, (_match, kept: string | undefined, number: string) => kept ?? `${number}.0`);

function takeOutParameters(code: string, settings: ShaderSettings): { code: string; defines: string } {
  const parameters = [...code.matchAll(/#pragma parameter (\w+)\s+"[^"]*"\s+(-?[\d.]+)/g)];
  let rest = code
    .replace(/#pragma (parameter|name|format).*/g, '')
    .replace(/#version.*/g, '')
    .replace(/layout\s*\([^)]*\)\s*uniform\s+(Push|UBO)\s*\{[^}]*\}\s*\w+;/g, '');
  const defines: string[] = [];
  for (const [, name = '', value = ''] of parameters) {
    defines.push(`#define ${name}_ ${Number(settings[name] ?? value).toFixed(6)}\n`);
    rest = rest
      .replace(new RegExp(`#define\\s+${name}\\s+params\\.${name}\\s*$`, 'gm'), '')
      .replace(new RegExp(`(params\\.)?\\b${name}\\b`, 'g'), `${name}_`);
  }
  return { code: rest, defines: defines.join('') };
}

export function toWebGlShaders(vulkanCode: string, settings: ShaderSettings = {}): ShaderCode {
  const { code, defines } = takeOutParameters(vulkanCode, settings);
  const plainUniforms = code
    .replace(/(params|global)\.(\w+)/g, '$2')
    .replace(/MVP \* Position/g, 'Position')
    .replace(/\* 1\.0001/g, '')
    .replace(/layout\s*\([^)]*\)\s*uniform/g, 'uniform')
    .replace(/layout\s*\([^)]*\)\s*(in|out) (vec\d|float) (\w+)/g, '$1 $2 $3')
    .replace(COMMENTS, '');
  const [shared = '', vertex = '', fragment = ''] =
    writeWholeNumbersAsDecimals(plainUniforms).split(/#pragma stage \w+/);
  const start = HEADER + defines + shared;
  const vertexWithoutInputs = vertex
    .replace('in vec4 Position;', '')
    .replace('in vec2 TexCoord;', '')
    .replace(/void main\(\)\s*\{/, START_OF_VERTEX_SHADER);
  return [start + vertexWithoutInputs, start + fragment];
}
