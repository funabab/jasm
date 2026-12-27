import { shaderHeader } from './shader-header.ts';
import type { Pass } from './upscalers.ts';

const PIXELS = `${shaderHeader('game')}out vec4 c;
void main() { ivec2 p = ivec2(AT); c = vec4(G(0, 0), 1.0); }`;

const SHARP_SAMPLING = `vec2 sharp(vec2 at, vec2 size) {
  vec2 f = floor(at - 0.5) + 0.5;
  return (f + clamp((at - f - 0.5) * max(dst / size, vec2(1.0)) + 0.5, 0.0, 1.0)) / size;
}
`;

const SMOOTH = `${shaderHeader('game')}out vec4 c;
${SHARP_SAMPLING}void main() { c = vec4(textureLod(game, sharp(AT, src), 0.0).bgr, 1.0); }`;

const LCD = `${shaderHeader('game')}out vec4 c;
vec3 upTo(float x) { return floor(x) / 3.0 + clamp(fract(x) - vec3(0.0, 1.0, 2.0) / 3.0, 0.0, 1.0 / 3.0); }
void main() {
  vec2 at = AT; float w = src.x / dst.x, y = fract(at.y); ivec2 p = ivec2(at);
  vec3 base = G(0, 0), tint = 0.72 + 0.58 * (upTo(at.x + w * 0.5) - upTo(at.x - w * 0.5)) / w;
  float edge = smoothstep(0.0, 0.12, y) * smoothstep(1.0, 0.88, y);
  c = vec4(mix(base, base * tint * mix(0.62, 1.08, edge), clamp(1.0 / w / 3.0 - 0.6, 0.0, 1.0)), 1.0);
}`;

export const DRAW_LARGE_PICTURE = `${shaderHeader('up')}out vec4 c;
${SHARP_SAMPLING}void main() { vec2 size = vec2(textureSize(up, 0)); c = vec4(textureLod(up, sharp(AT * size / src, size), 0.0).rgb, 1.0); }`;

export const DRAW_DOUBLED_PICTURE = `${shaderHeader('up')}out vec4 c;
void main() {
  vec2 size = vec2(textureSize(up, 0)), at = AT * size / src, m = floor(at - 0.5) + 0.5, f = at - m;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w = w1 + w2;
  vec2 a = (m - 1.0) / size, b = (m + w2 / w) / size, d = (m + 2.0) / size;
#define U(x, y) textureLod(up, vec2(x, y), 0.0).rgb
  vec3 v = (U(a.x, a.y) * w0.x + U(b.x, a.y) * w.x + U(d.x, a.y) * w3.x) * w0.y
         + (U(a.x, b.y) * w0.x + U(b.x, b.y) * w.x + U(d.x, b.y) * w3.x) * w.y
         + (U(a.x, d.y) * w0.x + U(b.x, d.y) * w.x + U(d.x, d.y) * w3.x) * w3.y;
  c = vec4(clamp(v, 0.0, 1.0), 1.0);
}`;

export const PIXELS_PASSES: Pass[] = [{ code: PIXELS, inputs: { game: 'game' } }];
export const SMOOTH_PASSES: Pass[] = [{ code: SMOOTH, inputs: { game: 'game' } }];
export const LCD_PASSES: Pass[] = [{ code: LCD, inputs: { game: 'game' } }];
