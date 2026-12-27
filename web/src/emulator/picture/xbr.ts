// xBR by Hyllian, MIT licence (public/licenses.txt), from libretro/slang-shaders, edge-smoothing/xbr, xbr-lv2-standalone.
import { shaderHeader } from './shader-header.ts';
import type { Pass } from './upscalers.ts';

const EDGE_RULES = `${shaderHeader('game')}out vec4 c;
float dist(vec3 a, vec3 b) { return dot(abs(a - b), vec3(0.2627, 0.6780, 0.0593)); }
#define DIST(a0, a1, a2, a3, b0, b1, b2, b3) vec4(dist(a0, b0), dist(a1, b1), dist(a2, b2), dist(a3, b3))
#define DIFF(a0, a1, a2, a3, b0, b1, b2, b3) vec4(a0 != b0, a1 != b1, a2 != b2, a3 != b3)
#define EQ(d) step(d, vec4(0.32))
#define NEQ(d) (1.0 - step(d, vec4(0.32)))
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 A1 = G(-1, -2), B1 = G(0, -2), C1 = G(1, -2), A0 = G(-2, -1), A = G(-1, -1), B = G(0, -1), C = G(1, -1), C4 = G(2, -1);
  vec3 D0 = G(-2, 0), D = G(-1, 0), E = G(0, 0), F = G(1, 0), F4 = G(2, 0), G0 = G(-2, 1), G = G(-1, 1), H = G(0, 1), I = G(1, 1), I4 = G(2, 1);
  vec3 G5 = G(-1, 2), H5 = G(0, 2), I5 = G(1, 2);
  vec4 ef = DIST(E, E, E, E, F, B, D, H), eh = ef.wxyz, ec = DIST(E, E, E, E, C, A, G, I), eg = ec.zwxy, ei = ec.wxyz;
  vec4 fg = DIST(F, B, D, H, G, I, C, A), hc = DIST(H, F, B, D, C, A, G, I), hf = DIST(H, F, B, D, F, B, D, H), hd = hf.wxyz, fb = hf.yzwx;
  vec4 fc = DIST(F, B, D, H, C, A, G, I), hg = DIST(H, F, B, D, G, I, C, A);
  vec4 ff4 = DIST(F, B, D, H, F4, B1, D0, H5), fi4 = DIST(F, B, D, H, I4, C1, A0, G5), hh5 = DIST(H, F, B, D, H5, F4, B1, D0), hi5 = DIST(H, F, B, D, I5, C4, A1, G0);
  vec4 ih5 = DIST(I, C, A, G, H5, F4, B1, D0), if4 = DIST(I, C, A, G, F4, B1, D0, H5);
  vec4 wd1 = ec + eg + ih5 + if4 + 4.0 * hf, wd2 = hd + hi5 + fi4 + fb + 4.0 * ei;
  vec4 on = DIFF(E, E, E, E, F, B, D, H) * DIFF(E, E, E, E, H, F, B, D);
  vec4 corner = clamp(on * (NEQ(fb) * NEQ(fc) + NEQ(hd) * NEQ(hg) + EQ(ei) * (NEQ(ff4) * NEQ(fi4) + NEQ(hh5) * NEQ(hi5)) + EQ(eg) + EQ(ec)), 0.0, 1.0);
  vec4 inner = step(wd1, wd2) * on;
  vec4 edge = vec4(lessThan(wd1, wd2)) * corner * (1.0 - inner.yzwx * inner.wxyz);
  vec4 left = step(2.3 * fg, hc) * DIFF(E, E, E, E, G, I, C, A) * DIFF(D, H, F, B, G, I, C, A) * edge * (1.0 - inner.yzwx) * EQ(ec);
  vec4 up = step(2.3 * hc, fg) * DIFF(E, E, E, E, C, A, G, I) * DIFF(B, D, H, F, C, A, G, I) * edge * (1.0 - inner.wxyz) * EQ(eg);
  const vec4 bit = vec4(1.0, 2.0, 4.0, 8.0);
  c = vec4(dot(edge, bit), dot(left, bit), dot(up, bit) + 16.0 * dot(step(ef, eh), bit), dot(inner, bit)) / 255.0;
}`;

const DRAW_EDGES = `${shaderHeader('game, rules')}out vec4 c;
float dist(vec3 a, vec3 b) { return dot(abs(a - b), vec3(0.2627, 0.6780, 0.0593)); }
vec4 bits(int i) { return vec4(i & 1, i >> 1 & 1, i >> 2 & 1, i >> 3 & 1); }
void main() {
  vec2 at = AT, f = fract(at); ivec2 p = ivec2(at);
  vec3 E = G(0, 0); ivec4 r = ivec4(T(rules, 0, 0) * 255.0 + 0.5);
  if (r.x + r.w == 0) { c = vec4(E, 1.0); return; }
  vec3 B = G(0, -1), D = G(-1, 0), F = G(1, 0), H = G(0, 1);
  vec4 fx = vec4(1, -1, -1, 1) * f.y + vec4(1, 1, -1, -1) * f.x, fl = vec4(1, -1, -1, 1) * f.y + vec4(0.5, 2, -0.5, -2) * f.x, fu = vec4(1, -1, -1, 1) * f.y + vec4(2, 0.5, -2, -0.5) * f.x;
  float aa = 2.0 * src.x / dst.x; vec4 al = vec4(0.5, 1, 0.5, 1) * aa, au = al.yxwz;
  const vec4 Co = vec4(1.5, 0.5, -0.5, 0.5);
  vec4 f45 = bits(r.x) * clamp(0.5 + (fx - Co) / aa, 0.0, 1.0), f45i = bits(r.w) * clamp(0.5 + (fx - Co - 0.25) / aa, 0.0, 1.0);
  vec4 f30 = bits(r.y) * clamp(0.5 + (fl - vec4(1, 1, -0.5, 0)) / al, 0.0, 1.0), f60 = bits(r.z) * clamp(0.5 + (fu - vec4(2, 0, -1, 0.5)) / au, 0.0, 1.0);
  vec4 px = bits(r.z >> 4), m = max(max(f30, f60), max(f45, f45i));
  vec3 r1 = mix(E, px.x > 0.5 ? F : H, m.x), r2 = mix(E, px.z > 0.5 ? D : B, m.z);
  vec3 a = mix(r1, r2, step(dist(E, r1), dist(E, r2)));
  r1 = mix(E, px.y > 0.5 ? B : F, m.y); r2 = mix(E, px.w > 0.5 ? H : D, m.w);
  vec3 b = mix(r1, r2, step(dist(E, r1), dist(E, r2)));
  c = vec4(mix(a, b, step(dist(E, a), dist(E, b))), 1.0);
}`;

export const XBR_PASSES: Pass[] = [
  { code: EDGE_RULES, inputs: { game: 'game' }, outputs: ['a'], scale: 1 },
  { code: DRAW_EDGES, inputs: { game: 'game', rules: 'a' } },
];
