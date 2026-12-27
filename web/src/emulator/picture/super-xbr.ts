// Super-xBR by Hyllian, MIT licence (public/licenses.txt), from libretro/slang-shaders, edge-smoothing/xbr/super-xbr.
import { shaderHeader } from './shader-header.ts';
import { DRAW_LARGE_PICTURE } from './simple-upscalers.ts';
import type { Pass } from './upscalers.ts';

const SCALE_WITH_ROOM_FOR_TWO_ROUNDS = 2.2;

const LUMA_FUNCTIONS = `float luma(vec3 v) { return dot(v, vec3(0.2126, 0.7152, 0.0722)); }
#define df(a, b) abs(a - b)
`;

const ADD_LUMA_TO_PICTURE = `${shaderHeader('game')}out vec4 c;
${LUMA_FUNCTIONS}void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec3 v = G(0, 0); c = vec4(v, luma(v)); }`;

const TEXELS_AT_CROSSINGS = `${shaderHeader('from')}out vec4 c;
${LUMA_FUNCTIONS}#define S(x, y) T(from, x, y)
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 E = S(0, 0), F = S(1, 0), H = S(0, 1), I = S(1, 1);
  float e = E.a, f = F.a, h = H.a, i = I.a, p0 = S(-1, -1).a, b = S(0, -1).a, k = S(1, -1).a, p1 = S(2, -1).a, d = S(-1, 0).a, f4 = S(2, 0).a;
  float g = S(-1, 1).a, i4 = S(2, 1).a, p2 = S(-1, 2).a, h5 = S(0, 2).a, i5 = S(1, 2).a, p3 = S(2, 2).a;
  float edge = 2.0 * (df(e, k) + df(e, g) + df(i, h5) + df(i, f4)) + df(f, p1) + df(p2, h) - df(h, p1) - df(p2, f) + 4.0 * df(h, f) - df(g, k) - df(h5, f4) + df(d, b) + df(i5, i4)
    - (2.0 * (df(f, i4) + df(f, b) + df(h, d) + df(h, i5)) + df(i, p3) + df(p0, e) - df(e, p3) - df(p0, i) + 4.0 * df(e, i) - df(b, i4) - df(d, i5) + df(k, f4) + df(g, h5));
  vec3 v = mix((E + F + H + I).rgb * 0.25, (edge < 0.0 ? H + F : E + I).rgb * 0.5, smoothstep(0.0, 3.000001, abs(edge)));
  c = vec4(v, luma(v));
}`;

const BLEND_FUNCTION = `vec4 blend(float edge, float hv, vec3 P0, vec3 P1, vec3 P2, vec3 P3, vec3 B, vec3 C, vec3 D, vec3 E, vec3 F, vec3 G_, vec3 H, vec3 I, vec3 F4, vec3 I4, vec3 H5, vec3 I5) {
  const float w = 0.129633, u = 0.087534;
  vec3 slope = edge < 0.0 ? (H + F) * (w + 0.5) - (P2 + P1) * w : (E + I) * (w + 0.5) - (P0 + P3) * w;
  vec3 plain = (E + F + H + I) * (u + 0.25) - (hv < 0.0 ? D + G_ + F4 + I4 : C + B + I5 + H5) * u;
  vec3 v = clamp(mix(plain, slope, smoothstep(0.0, 3.000001, abs(edge))), min(min(E, F), min(H, I)), max(max(E, F), max(H, I)));
  return vec4(v, luma(v));
}
`;

const TEXELS_BETWEEN = `${shaderHeader('from, crossed')}out vec4 c;
${LUMA_FUNCTIONS}${BLEND_FUNCTION}#define X(v) texelFetch(from, clamp(p + v, ivec2(0), textureSize(from, 0) - 1), 0)
#define Y(v) texelFetch(crossed, clamp(p + v, ivec2(0), textureSize(crossed, 0) - 1), 0)
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy), p = o >> 1, q = o & 1;
  if (q.x == q.y) { c = q.x == 1 ? Y(ivec2(0)) : X(ivec2(0)); return; }
  ivec2 a = q, b = 1 - q;
  vec4 P0 = X(-a), P3 = X(2 * a), P1 = Y(-2 * b), P2 = Y(b), B = Y(-a - b), C = X(-b), D = Y(-a), E = X(ivec2(0)), F = Y(-b), G_ = X(b), H = Y(ivec2(0)), I = X(a);
  vec4 F4 = X(a - b), H5 = X(a + b), I4 = Y(a - b), I5 = Y(a);
  float edge = df(E.a, C.a) + df(E.a, G_.a) + df(I.a, H5.a) + df(I.a, F4.a) - df(F.a, I4.a) - df(F.a, B.a) - df(H.a, D.a) - df(H.a, I5.a);
  float hv = df(F.a, C.a) + df(I.a, I5.a) + df(E.a, B.a) + df(H.a, H5.a) - df(E.a, D.a) - df(F.a, F4.a) - df(H.a, G_.a) - df(I.a, I4.a);
  c = blend(edge, hv, P0.rgb, P1.rgb, P2.rgb, P3.rgb, B.rgb, C.rgb, D.rgb, E.rgb, F.rgb, G_.rgb, H.rgb, I.rgb, F4.rgb, I4.rgb, H5.rgb, I5.rgb);
}`;

const SHIFT_BACK_HALF_TEXEL = `${shaderHeader('from')}out vec4 c;
${LUMA_FUNCTIONS}${BLEND_FUNCTION}#define S(x, y) T(from, x, y)
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 E = S(-1, -1), F = S(0, -1), H = S(-1, 0), I = S(0, 0);
  c = blend(df(H.a, F.a) - df(E.a, I.a), df(F.a, I.a) + df(E.a, H.a) - df(E.a, F.a) - df(H.a, I.a), S(-2, -2).rgb, S(1, -2).rgb, S(-2, 1).rgb, S(1, 1).rgb,
    S(-1, -2).rgb, S(0, -2).rgb, S(-2, -1).rgb, E.rgb, F.rgb, S(-2, 0).rgb, H.rgb, I.rgb, S(1, -1).rgb, S(1, 0).rgb, S(-1, 1).rgb, S(0, 1).rgb);
}`;

const needsTwoRounds = (scale: number) => scale > SCALE_WITH_ROOM_FOR_TWO_ROUNDS;
const needsOneRound = (scale: number) => scale <= SCALE_WITH_ROOM_FOR_TWO_ROUNDS;

const doublingRound = (
  source: string,
  [crossed, between, doubled]: [string, string, string],
  scale: number,
  isNeeded?: Pass['isNeeded'],
): Pass[] => [
  { code: TEXELS_AT_CROSSINGS, inputs: { from: source }, outputs: [crossed], scale, isNeeded },
  { code: TEXELS_BETWEEN, inputs: { from: source, crossed }, outputs: [between], scale: scale * 2, isNeeded },
  { code: SHIFT_BACK_HALF_TEXEL, inputs: { from: between }, outputs: [doubled], scale: scale * 2, isNeeded },
];

export const SUPER_XBR_PASSES: Pass[] = [
  { code: ADD_LUMA_TO_PICTURE, inputs: { game: 'game' }, outputs: ['a'], scale: 1 },
  ...doublingRound('a', ['b', 'c', 'd'], 1),
  ...doublingRound('d', ['e', 'f', 'g'], 2, needsTwoRounds),
  { code: DRAW_LARGE_PICTURE, inputs: { up: 'g' }, isNeeded: needsTwoRounds },
  { code: DRAW_LARGE_PICTURE, inputs: { up: 'd' }, isNeeded: needsOneRound },
];
