// The shaders behind looks.ts, as lists of passes for screen.ts.
//
// ScaleFX, xBR, Super-xBR and OmniScale are their authors' algorithms, written again for WebGL 2
// from the sources named at each: the same decisions and numbers, with the reads and sums that
// change nothing taken out. Their licences are in public/licenses.txt. tests/browser/upscaler-accuracy.ts draws
// test pictures with the authors' own code and with this, and compares.
//
// A pass: { code, in: { sampler: texture }, to: [textures], at: size as a multiple of the game's,
// half: 16-bit floats, data: what goes into its uniform block }. `game` is the game's picture,
// blue first. A pass without `to` draws on the canvas. `when(k)` leaves a pass out by how many
// times larger than the game the canvas is.
import type { Look } from './upscaler-options.ts';

interface Work {
  code: string;
  in: Record<string, string>;
  half?: boolean;
  when?: ((k: number) => boolean) | undefined;
  data?: Float32Array;
  buffer?: WebGLBuffer; // where screen.ts has put `data`
}
interface Between extends Work {
  to: string[];
  at: number;
}
interface Last extends Work {
  to?: undefined;
  at?: undefined;
}
export type Pass = Between | Last;

/** What every shader starts with. `p` is the texel a T() counts from. */
export const head = (samplers: string | string[], precision: 'highp' | 'mediump' = 'highp'): string => `#version 300 es
precision ${precision} float; precision highp int; precision ${precision} sampler2D;
uniform sampler2D ${String(samplers)};
uniform highp vec2 src, dst;
#define T(t, x, y) texelFetch(t, clamp(p + ivec2(x, y), ivec2(0), textureSize(t, 0) - 1), 0)
#define G(x, y) T(game, x, y).bgr
#define AT (vec2(gl_FragCoord.x, dst.y - gl_FragCoord.y) / dst * src)
`;

// ---- Without upscaling ----

const PIXELS = `${head('game')}out vec4 c;
void main() { ivec2 p = ivec2(AT); c = vec4(G(0, 0), 1.0); }`;

// Linear between texels, but only over the one pixel of the screen where they meet.
const SHARP = `vec2 sharp(vec2 at, vec2 size) {
  vec2 f = floor(at - 0.5) + 0.5;
  return (f + clamp((at - f - 0.5) * max(dst / size, vec2(1.0)) + 0.5, 0.0, 1.0)) / size;
}
`;
const CRISP = `${head('game')}out vec4 c;
${SHARP}void main() { c = vec4(textureLod(game, sharp(AT, src), 0.0).bgr, 1.0); }`;

// Each pixel of the screen gets the part of a stripe that lies under it, or the stripes would tint
// the picture wherever their number does not go into the pixels.
const LCD = `${head('game')}out vec4 c;
vec3 upTo(float x) { return floor(x) / 3.0 + clamp(fract(x) - vec3(0.0, 1.0, 2.0) / 3.0, 0.0, 1.0 / 3.0); }
void main() {
  vec2 at = AT; float w = src.x / dst.x, y = fract(at.y); ivec2 p = ivec2(at);
  vec3 base = G(0, 0), tint = 0.72 + 0.58 * (upTo(at.x + w * 0.5) - upTo(at.x - w * 0.5)) / w;
  float edge = smoothstep(0.0, 0.12, y) * smoothstep(1.0, 0.88, y);
  c = vec4(mix(base, base * tint * mix(0.62, 1.08, edge), clamp(1.0 / w / 3.0 - 0.6, 0.0, 1.0)), 1.0);
}`;

/** The upscaled picture onto the canvas. */
export const FIT = `${head('up')}out vec4 c;
${SHARP}void main() { vec2 size = vec2(textureSize(up, 0)); c = vec4(textureLod(up, sharp(AT * size / src, size), 0.0).rgb, 1.0); }`;

/** The same for a picture only twice the size, whose texels would show: Catmull-Rom, in nine reads. */
export const CUBIC = `${head('up')}out vec4 c;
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

// ---- ScaleFX-Hybrid ---- Sp00kyFox, MIT. libretro/slang-shaders, edge-smoothing/scalefx,
// preset scalefx-hybrid: threshold 0.5, corners filtered, no filter anti-aliasing, reverse
// anti-aliasing 2.0; the first two passes in floating point.

const FX_METRIC = `${head('game')}out vec4 c;
float dist(vec3 a, vec3 b) { float r = 0.5 * (a.r + b.r); vec3 d = a - b; return sqrt(dot(vec3(2.0 + r, 4.0, 3.0 - r) * d, d)) / 3.0; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec3 e = G(0, 0);
  c = vec4(dist(e, G(-1, -1)), dist(e, G(0, -1)), dist(e, G(1, -1)), dist(e, G(1, 0)));
}`;

const FX_CORNERS = `${head('metric')}out vec4 c;
float str(float d, vec2 a, vec2 b) {
  float diff = a.x - a.y, w1 = max(0.5 - d, 0.0) / 0.5;
  float w2 = clamp((1.0 - d) + (min(a.x, b.x) + a.x > min(a.y, b.y) + a.y ? diff : -diff), 0.0, 1.0);
  return 2.0 * d < a.x + a.y ? w1 * w2 * (a.x * a.y) : 0.0;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 A = T(metric, -1, -1), B = T(metric, 0, -1), D = T(metric, -1, 0), E = T(metric, 0, 0), F = T(metric, 1, 0), G = T(metric, -1, 1), H = T(metric, 0, 1), I = T(metric, 1, 1);
  c = vec4(str(D.z, vec2(D.w, E.y), vec2(A.w, D.y)), str(F.x, vec2(E.w, E.y), vec2(B.w, F.y)),
           str(H.z, vec2(E.w, H.y), vec2(H.w, I.y)), str(H.x, vec2(D.w, H.y), vec2(G.w, G.y)));
}`;

const FX_RULES = `${head('metric, corners')}out vec4 c;
#define LE(x, y) (1.0 - step(y, x))
#define GE(x, y) (1.0 - step(x, y))
#define LEQ(x, y) step(x, y)
#define NOT(x) (1.0 - (x))
vec4 dom(vec3 x, vec3 y, vec3 z, vec3 w) { return 2.0 * vec4(x.y, y.y, z.y, w.y) - (vec4(x.x, y.x, z.x, w.x) + vec4(x.z, y.z, z.z, w.z)); }
float clear(vec2 crn, vec2 a, vec2 b) { return crn.x >= max(min(a.x, a.y), min(b.x, b.y)) && crn.y >= max(min(a.x, b.y), min(b.x, a.y)) ? 1.0 : 0.0; }
vec4 junction(vec4 d) { return min(GE(d, vec4(0.0)) * (LEQ(d.yzwx, vec4(0.0)) * LEQ(d.wxyz, vec4(0.0)) + GE(d + d.zwxy, d.yzwx + d.wxyz)), 1.0); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 A = T(metric, -1, -1), B = T(metric, 0, -1), D = T(metric, -1, 0), E = T(metric, 0, 0), F = T(metric, 1, 0), G = T(metric, -1, 1), H = T(metric, 0, 1), I = T(metric, 1, 1);
  vec4 As = T(corners, -1, -1), Bs = T(corners, 0, -1), Cs = T(corners, 1, -1), Ds = T(corners, -1, 0), Es = T(corners, 0, 0), Fs = T(corners, 1, 0), Gs = T(corners, -1, 1), Hs = T(corners, 0, 1), Is = T(corners, 1, 1);
  vec4 jSx = vec4(As.z, Bs.w, Es.x, Ds.y), jSy = vec4(Bs.z, Cs.w, Fs.x, Es.y), jSz = vec4(Es.z, Fs.w, Is.x, Hs.y), jSw = vec4(Ds.z, Es.w, Hs.x, Gs.y);
  vec4 jx = junction(dom(As.yzw, Bs.zwx, Es.wxy, Ds.xyz)), jy = junction(dom(Bs.yzw, Cs.zwx, Fs.wxy, Es.xyz));
  vec4 jz = junction(dom(Es.yzw, Fs.zwx, Is.wxy, Hs.xyz)), jw = junction(dom(Ds.yzw, Es.zwx, Hs.wxy, Gs.xyz));
  vec4 res;
  res.x = min(jx.z + NOT(jx.y) * NOT(jx.w) * GE(jSx.z, 0.0) * (jx.x + GE(jSx.x + jSx.z, jSx.y + jSx.w)), 1.0);
  res.y = min(jy.w + NOT(jy.z) * NOT(jy.x) * GE(jSy.w, 0.0) * (jy.y + GE(jSy.y + jSy.w, jSy.x + jSy.z)), 1.0);
  res.z = min(jz.x + NOT(jz.w) * NOT(jz.y) * GE(jSz.x, 0.0) * (jz.z + GE(jSz.x + jSz.z, jSz.y + jSz.w)), 1.0);
  res.w = min(jw.y + NOT(jw.x) * NOT(jw.z) * GE(jSw.y, 0.0) * (jw.w + GE(jSw.y + jSw.w, jSw.x + jSw.z)), 1.0);
  res = min(res * (vec4(jx.z, jy.w, jz.x, jw.y) + NOT(res.wxyz * res.yzwx)), 1.0); // single pixels, end pixels
  vec4 clr = vec4(clear(vec2(D.z, E.x), vec2(D.w, E.y), vec2(A.w, D.y)), clear(vec2(F.x, E.z), vec2(E.w, E.y), vec2(B.w, F.y)),
                  clear(vec2(H.z, I.x), vec2(E.w, H.y), vec2(H.w, I.y)), clear(vec2(H.x, G.z), vec2(D.w, H.y), vec2(G.w, G.y)));
  vec4 h = vec4(min(D.w, A.w), min(E.w, B.w), min(E.w, H.w), min(D.w, G.w)), v = vec4(min(E.y, D.y), min(E.y, F.y), min(H.y, I.y), min(H.y, G.y));
  vec4 orient = GE(h + vec4(D.w, E.w, E.w, D.w), v + vec4(E.y, E.y, H.y, H.y));
  c = (res + 2.0 * LE(h, v) * clr + 4.0 * GE(h, v) * clr + 8.0 * orient) / 15.0;
}`;

const FX_LEVELS = `${head('rules')}out vec4 c;
bvec4 bit(vec4 x, float m, float a) { return greaterThan(floor(mod(x * m + a, 2.0)), vec4(0.5)); }
#define CORN(x) bit(x, 15.0, 0.5)
#define HORI(x) bit(x, 7.5, 0.25)
#define VERT(x) bit(x, 3.75, 0.125)
#define ORI(x) bit(x, 1.875, 0.0625)
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 E = T(rules, 0, 0), D = T(rules, -1, 0), D0 = T(rules, -2, 0), D1 = T(rules, -3, 0), F = T(rules, 1, 0), F0 = T(rules, 2, 0), F1 = T(rules, 3, 0);
  vec4 B = T(rules, 0, -1), B0 = T(rules, 0, -2), B1 = T(rules, 0, -3), H = T(rules, 0, 1), H0 = T(rules, 0, 2), H1 = T(rules, 0, 3);
  bvec4 Ec = CORN(E), Eh = HORI(E), Ev = VERT(E), Eo = ORI(E);
  bvec4 Dc = CORN(D), Dh = HORI(D), Do = ORI(D), D0c = CORN(D0), D0h = HORI(D0), D1h = HORI(D1);
  bvec4 Fc = CORN(F), Fh = HORI(F), Fo = ORI(F), F0c = CORN(F0), F0h = HORI(F0), F1h = HORI(F1);
  bvec4 Bc = CORN(B), Bv = VERT(B), Bo = ORI(B), B0c = CORN(B0), B0v = VERT(B0), B1v = VERT(B1);
  bvec4 Hc = CORN(H), Hv = VERT(H), Ho = ORI(H), H0c = CORN(H0), H0v = VERT(H0), H1v = VERT(H1);
  bool l1x = Ec.x, l1y = Ec.y, l1z = Ec.z, l1w = Ec.w;
  bvec2 l2x = bvec2((Ec.x && Eh.y) && Dc.z, (Ec.y && Eh.x) && Fc.w);
  bvec2 l2y = bvec2((Ec.y && Ev.z) && Bc.w, (Ec.z && Ev.y) && Hc.x);
  bvec2 l2z = bvec2((Ec.w && Eh.z) && Dc.y, (Ec.z && Eh.w) && Fc.x);
  bvec2 l2w = bvec2((Ec.x && Ev.w) && Bc.z, (Ec.w && Ev.x) && Hc.y);
  bvec2 l3x = bvec2(l2x.y && (Dh.y && Dh.x) && Fh.z, l2w.y && (Bv.w && Bv.x) && Hv.z);
  bvec2 l3y = bvec2(l2x.x && (Fh.x && Fh.y) && Dh.w, l2y.y && (Bv.z && Bv.y) && Hv.w);
  bvec2 l3z = bvec2(l2z.x && (Fh.w && Fh.z) && Dh.x, l2y.x && (Hv.y && Hv.z) && Bv.x);
  bvec2 l3w = bvec2(l2z.y && (Dh.z && Dh.w) && Fh.y, l2w.x && (Hv.x && Hv.w) && Bv.y);
  bvec2 l4x = bvec2((Dc.x && Dh.y && Eh.x && Eh.y && Fh.x && Fh.y) && (D0c.z && D0h.w), (Bc.x && Bv.w && Ev.x && Ev.w && Hv.x && Hv.w) && (B0c.z && B0v.y));
  bvec2 l4y = bvec2((Fc.y && Fh.x && Eh.y && Eh.x && Dh.y && Dh.x) && (F0c.w && F0h.z), (Bc.y && Bv.z && Ev.y && Ev.z && Hv.y && Hv.z) && (B0c.w && B0v.x));
  bvec2 l4z = bvec2((Fc.z && Fh.w && Eh.z && Eh.w && Dh.z && Dh.w) && (F0c.x && F0h.y), (Hc.z && Hv.y && Ev.z && Ev.y && Bv.z && Bv.y) && (H0c.x && H0v.w));
  bvec2 l4w = bvec2((Dc.w && Dh.z && Eh.w && Eh.z && Fh.w && Fh.z) && (D0c.y && D0h.x), (Hc.w && Hv.x && Ev.w && Ev.x && Bv.w && Bv.x) && (H0c.y && H0v.z));
  bvec2 l5x = bvec2(l4x.x && (F0h.x && F0h.y) && (D1h.z && D1h.w), l4y.x && (D0h.y && D0h.x) && (F1h.w && F1h.z));
  bvec2 l5y = bvec2(l4y.y && (H0v.y && H0v.z) && (B1v.w && B1v.x), l4z.y && (B0v.z && B0v.y) && (H1v.x && H1v.w));
  bvec2 l5z = bvec2(l4w.x && (F0h.w && F0h.z) && (D1h.y && D1h.x), l4z.x && (D0h.z && D0h.w) && (F1h.x && F1h.y));
  bvec2 l5w = bvec2(l4x.y && (H0v.x && H0v.w) && (B1v.z && B1v.y), l4w.y && (B0v.w && B0v.x) && (H1v.y && H1v.z));
  bvec2 l6x = bvec2(l5x.y && (D1h.y && D1h.x), l5w.y && (B1v.w && B1v.x));
  bvec2 l6y = bvec2(l5x.x && (F1h.x && F1h.y), l5y.y && (B1v.z && B1v.y));
  bvec2 l6z = bvec2(l5z.x && (F1h.w && F1h.z), l5y.x && (H1v.y && H1v.z));
  bvec2 l6w = bvec2(l5z.y && (D1h.z && D1h.w), l5w.x && (H1v.x && H1v.w));
  // Which texel each ninth of this one is to show: 0 itself, 1-2 left, 3-4 right, 5-6 up, 7-8 down.
  vec4 crn, mid;
  crn.x = (l1x && Eo.x || l3x.x && Eo.y || l4x.x && Do.x || l6x.x && Fo.y) ? 5.0 : (l1x || l3x.y && !Eo.w || l4x.y && !Bo.x || l6x.y && !Ho.w) ? 1.0 : l3x.x ? 3.0 : l3x.y ? 7.0 : l4x.x ? 2.0 : l4x.y ? 6.0 : l6x.x ? 4.0 : l6x.y ? 8.0 : 0.0;
  crn.y = (l1y && Eo.y || l3y.x && Eo.x || l4y.x && Fo.y || l6y.x && Do.x) ? 5.0 : (l1y || l3y.y && !Eo.z || l4y.y && !Bo.y || l6y.y && !Ho.z) ? 3.0 : l3y.x ? 1.0 : l3y.y ? 7.0 : l4y.x ? 4.0 : l4y.y ? 6.0 : l6y.x ? 2.0 : l6y.y ? 8.0 : 0.0;
  crn.z = (l1z && Eo.z || l3z.x && Eo.w || l4z.x && Fo.z || l6z.x && Do.w) ? 7.0 : (l1z || l3z.y && !Eo.y || l4z.y && !Ho.z || l6z.y && !Bo.y) ? 3.0 : l3z.x ? 1.0 : l3z.y ? 5.0 : l4z.x ? 4.0 : l4z.y ? 8.0 : l6z.x ? 2.0 : l6z.y ? 6.0 : 0.0;
  crn.w = (l1w && Eo.w || l3w.x && Eo.z || l4w.x && Do.w || l6w.x && Fo.z) ? 7.0 : (l1w || l3w.y && !Eo.x || l4w.y && !Ho.w || l6w.y && !Bo.x) ? 1.0 : l3w.x ? 3.0 : l3w.y ? 5.0 : l4w.x ? 2.0 : l4w.y ? 8.0 : l6w.x ? 4.0 : l6w.y ? 6.0 : 0.0;
  mid.x = (l2x.x && Eo.x || l2x.y && Eo.y || l5x.x && Do.x || l5x.y && Fo.y) ? 5.0 : l2x.x ? 1.0 : l2x.y ? 3.0 : l5x.x ? 2.0 : l5x.y ? 4.0 : (Ec.x && Dc.z && Ec.y && Fc.w) ? (Eo.x ? Eo.y ? 5.0 : 3.0 : 1.0) : 0.0;
  mid.y = (l2y.x && !Eo.y || l2y.y && !Eo.z || l5y.x && !Bo.y || l5y.y && !Ho.z) ? 3.0 : l2y.x ? 5.0 : l2y.y ? 7.0 : l5y.x ? 6.0 : l5y.y ? 8.0 : (Ec.y && Bc.w && Ec.z && Hc.x) ? (!Eo.y ? !Eo.z ? 3.0 : 7.0 : 5.0) : 0.0;
  mid.z = (l2z.x && Eo.w || l2z.y && Eo.z || l5z.x && Do.w || l5z.y && Fo.z) ? 7.0 : l2z.x ? 1.0 : l2z.y ? 3.0 : l5z.x ? 2.0 : l5z.y ? 4.0 : (Ec.z && Fc.x && Ec.w && Dc.y) ? (Eo.z ? Eo.w ? 7.0 : 1.0 : 3.0) : 0.0;
  mid.w = (l2w.x && !Eo.x || l2w.y && !Eo.w || l5w.x && !Bo.x || l5w.y && !Ho.w) ? 1.0 : l2w.x ? 5.0 : l2w.y ? 7.0 : l5w.x ? 6.0 : l5w.y ? 8.0 : (Ec.w && Hc.y && Ec.x && Bc.z) ? (!Eo.w ? !Eo.x ? 1.0 : 5.0 : 7.0) : 0.0;
  c = (crn + 9.0 * mid) / 80.0;
}`;

const FX_DRAW = `${head('game, levels')}out vec4 c;
vec4 corner(vec4 x) { return floor(mod(x * 80.0 + 0.5, 9.0)); }
vec4 middle(vec4 x) { return floor(mod(x * 8.888888 + 0.055555, 9.0)); }
vec3 reverse(vec3 a, vec3 b, vec3 px, vec3 d, vec3 e) {
  vec3 l = px - b, r = d - px, m = mix(px, 1.0 - px, step(px, vec3(0.5)));
  m = 2.0 * min(m, min(abs(l), abs(r)));
  return clamp((7.0 * (l + r) - 3.0 * ((b - a) + (e - d))) / 16.0, -m, m);
}
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy), p = o / 3, f = o - p * 3;
  vec4 E = T(levels, 0, 0), hn = T(levels, f.x - 1, 0), vn = T(levels, 0, f.y - 1);
  vec4 crn = corner(E), hc = corner(hn), vc = corner(vn), mid = middle(E), hm = middle(hn), vm = middle(vn);
  vec3 res = f.y == 0 ? (f.x == 0 ? vec3(crn.x, hc.y, vc.w) : f.x == 1 ? vec3(mid.x, 0.0, vm.z) : vec3(crn.y, hc.x, vc.z))
           : f.y == 1 ? (f.x == 0 ? vec3(mid.w, hm.y, 0.0) : f.x == 1 ? vec3(0.0) : vec3(mid.y, hm.w, 0.0))
                      : (f.x == 0 ? vec3(crn.w, hc.z, vc.x) : f.x == 1 ? vec3(mid.z, 0.0, vm.x) : vec3(crn.z, hc.w, vc.y));
  if (res.x != 0.0) {
    int n = int(res.x) - 1, far = n & 1, way = n >> 1;
    c = vec4(way == 0 ? G(-1 - far, 0) : way == 1 ? G(1 + far, 0) : way == 2 ? G(0, -1 - far) : G(0, 1 + far), 1.0);
    return;
  }
  vec3 E0 = G(0, 0), B0 = G(0, -1), H0 = G(0, 1), D0 = G(-1, 0), F0 = G(1, 0);
  vec2 w = vec2(res.y == 0.0 ? f.x - 1 : 0, res.z == 0.0 ? f.y - 1 : 0) * (2.0 / 3.0);
  vec3 lo = min(min(min(min(B0, D0), E0), F0), H0), hi = max(max(max(max(B0, D0), E0), F0), H0);
  c = vec4(clamp(E0 + w.x * reverse(G(-2, 0), D0, E0, F0, G(2, 0)) + w.y * reverse(G(0, -2), B0, E0, H0, G(0, 2)), lo, hi), 1.0);
}`;

// ---- xBR ---- Hyllian, MIT. libretro/slang-shaders, edge-smoothing/xbr, xbr-lv2-standalone with
// its own numbers: corner rule C, equal below 0.32, slopes 2.3, blended edges. The standalone
// shader decides again for every pixel of the screen; here, as in the author's multipass version,
// each texel decides once and the screen only looks the answer up.

const XBR_RULES = `${head('game')}out vec4 c;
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
  // The four corners at once, each a quarter turn from the last: b = (B D H F), c = (C A G I) and
  // so on, as in the original. Turning a distance turns its vector.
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

const XBR_DRAW = `${head('game, rules')}out vec4 c;
float dist(vec3 a, vec3 b) { return dot(abs(a - b), vec3(0.2627, 0.6780, 0.0593)); }
vec4 bits(int i) { return vec4(i & 1, i >> 1 & 1, i >> 2 & 1, i >> 3 & 1); }
void main() {
  vec2 at = AT, f = fract(at); ivec2 p = ivec2(at);
  vec3 E = G(0, 0); ivec4 r = ivec4(T(rules, 0, 0) * 255.0 + 0.5);
  if (r.x + r.w == 0) { c = vec4(E, 1.0); return; } // nothing to round here, as in most texels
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

// ---- Super-xBR ---- Hyllian, MIT. libretro/slang-shaders, edge-smoothing/xbr/super-xbr, preset
// super-xbr: mode 1 ("details"), edge strength 3, filter weight 0 in the first pass and 1 in the
// others. A round of three passes doubles the size: the texels at the crossings, those between,
// then all of them once more, half a texel back. Brightness travels in the alpha channel.

const LUMA = `float luma(vec3 v) { return dot(v, vec3(0.2126, 0.7152, 0.0722)); }
#define df(a, b) abs(a - b)
`;
const SX_START = `${head('game')}out vec4 c;
${LUMA}void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec3 v = G(0, 0); c = vec4(v, luma(v)); }`;

const SX_CROSS = `${head('from')}out vec4 c;
${LUMA}#define S(x, y) T(from, x, y)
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

const SX_BLEND = `vec4 blend(float edge, float hv, vec3 P0, vec3 P1, vec3 P2, vec3 P3, vec3 B, vec3 C, vec3 D, vec3 E, vec3 F, vec3 G_, vec3 H, vec3 I, vec3 F4, vec3 I4, vec3 H5, vec3 I5) {
  const float w = 0.129633, u = 0.087534;
  vec3 slope = edge < 0.0 ? (H + F) * (w + 0.5) - (P2 + P1) * w : (E + I) * (w + 0.5) - (P0 + P3) * w;
  vec3 plain = (E + F + H + I) * (u + 0.25) - (hv < 0.0 ? D + G_ + F4 + I4 : C + B + I5 + H5) * u;
  vec3 v = clamp(mix(plain, slope, smoothstep(0.0, 3.000001, abs(edge))), min(min(E, F), min(H, I)), max(max(E, F), max(H, I)));
  return vec4(v, luma(v));
}
`;
const SX_BETWEEN = `${head('from, crossed')}out vec4 c;
${LUMA}${SX_BLEND}#define X(v) texelFetch(from, clamp(p + v, ivec2(0), textureSize(from, 0) - 1), 0)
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

const SX_BACK = `${head('from')}out vec4 c;
${LUMA}${SX_BLEND}#define S(x, y) T(from, x, y)
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 E = S(-1, -1), F = S(0, -1), H = S(-1, 0), I = S(0, 0);
  c = blend(df(H.a, F.a) - df(E.a, I.a), df(F.a, I.a) + df(E.a, H.a) - df(E.a, F.a) - df(H.a, I.a), S(-2, -2).rgb, S(1, -2).rgb, S(-2, 1).rgb, S(1, 1).rgb,
    S(-1, -2).rgb, S(0, -2).rgb, S(-2, -1).rgb, E.rgb, F.rgb, S(-2, 0).rgb, H.rgb, I.rgb, S(1, -1).rgb, S(1, 0).rgb, S(-1, 1).rgb, S(0, 1).rgb);
}`;

// ---- OmniScale ---- Lior Halphon, MIT (Expat). LIJI32/SameBoy, Shaders/OmniScale.fsh, with the
// colour thresholds of its libretro version: SameBoy's own are for a four-colour screen and find
// an edge between nearly any two texels of these games.

const OMNI = `${head('game')}out vec4 c;
vec3 hq(vec3 v) { return vec3(0.25 * (v.r + v.g + v.b), 0.25 * (v.r - v.b), 0.25 * v.g - 0.125 * (v.r + v.b)); }
bool far(vec3 a, vec3 b) { vec3 d = abs(a - b); return d.x > 0.125 || d.y > 0.027 || d.z > 0.031; }
#define P(m, r) ((n & (m)) == (r))
#define R(h, v) T(game, (h) * o.x, (v) * o.y).bgr
ivec2 p, o; vec2 f; vec3 w0, w1, w3, w4, h0, h1, h3;
// What lies beyond a corner that is cut off.
vec3 beyond() {
  if (far(h0, h1) || far(h0, h3)) return mix(w1, w3, f.y - f.x + 0.5);
  return mix(mix(w1 * 0.375 + w0 * 0.25 + w3 * 0.375, w3, f.y * 2.0), w1, f.x * 2.0);
}
#define CUT(d, at, size, r, near) { float k = clamp((d - at) / (size) + 0.5, 0.0, 1.0); return k >= 1.0 ? near : mix(r, near, k); }
vec3 scale() {
  float px = length(src / dst), slant = px * sqrt(5.0);
  w0 = R(-1, -1); w1 = R(0, -1); w3 = R(-1, 0); w4 = R(0, 0);
  h0 = hq(w0); h1 = hq(w1); h3 = hq(w3);
  vec3 h4 = hq(w4), h5 = hq(R(1, 0)), h7 = hq(R(0, 1));
  int n = int(far(h0, h4)) | int(far(h1, h4)) << 1 | int(far(hq(R(1, -1)), h4)) << 2 | int(far(h3, h4)) << 3
        | int(far(h5, h4)) << 4 | int(far(hq(R(-1, 1)), h4)) << 5 | int(far(h7, h4)) << 6 | int(far(hq(R(1, 1)), h4)) << 7;
  if ((P(0xBF, 0x37) || P(0xDB, 0x13)) && far(h1, h5)) return mix(w4, w3, 0.5 - f.x);
  if ((P(0xDB, 0x49) || P(0xEF, 0x6D)) && far(h7, h3)) return mix(w4, w1, 0.5 - f.y);
  if ((P(0x0B, 0x0B) || P(0xFE, 0x4A) || P(0xFE, 0x1A)) && far(h3, h1)) return w4;
  if ((P(0x6F, 0x2A) || P(0x5B, 0x0A) || P(0xBF, 0x3A) || P(0xDF, 0x5A) || P(0x9F, 0x8A) || P(0xCF, 0x8A) || P(0xEF, 0x4E) || P(0x3F, 0x0E)
    || P(0xFB, 0x5A) || P(0xBB, 0x8A) || P(0x7F, 0x5A) || P(0xAF, 0x8A) || P(0xEB, 0x8A)) && far(h3, h1)) return mix(w4, mix(w4, w0, 0.5 - f.x), 0.5 - f.y);
  if (P(0x0B, 0x08)) return mix(mix(w0 * 0.375 + w1 * 0.25 + w4 * 0.375, w4 * 0.5 + w1 * 0.5, f.x * 2.0), w4, f.y * 2.0);
  if (P(0x0B, 0x02)) return mix(mix(w0 * 0.375 + w3 * 0.25 + w4 * 0.375, w4 * 0.5 + w3 * 0.5, f.y * 2.0), w4, f.x * 2.0);
  if (P(0x2F, 0x2F)) { float k = clamp((length(f - 0.5) - 0.5) / px + 0.5, 0.0, 1.0); return k <= 0.0 ? w4 : mix(w4, beyond(), k); }
  if (P(0xBF, 0x37) || P(0xDB, 0x13)) CUT(f.x - 2.0 * f.y, 0.0, slant, mix(w3, w4, f.x + 0.5), w1)
  if (P(0xDB, 0x49) || P(0xEF, 0x6D)) CUT(f.y - 2.0 * f.x, 0.0, slant, mix(w1, w4, f.x + 0.5), w3)
  if (P(0xBF, 0x8F) || P(0x7E, 0x0E)) CUT(f.x + 2.0 * f.y, 1.0, slant, beyond(), w4)
  if (P(0x7E, 0x2A) || P(0xEF, 0xAB)) CUT(f.y + 2.0 * f.x, 1.0, slant, beyond(), w4)
  if (P(0x1B, 0x03) || P(0x4F, 0x43) || P(0x8B, 0x83) || P(0x6B, 0x43)) return mix(w4, w3, 0.5 - f.x);
  if (P(0x4B, 0x09) || P(0x8B, 0x89) || P(0x1F, 0x19) || P(0x3B, 0x19)) return mix(w4, w1, 0.5 - f.y);
  if (P(0xFB, 0x6A) || P(0x6F, 0x6E) || P(0x3F, 0x3E) || P(0xFB, 0xFA) || P(0xDF, 0xDE) || P(0xDF, 0x1E)) return mix(w4, w0, (1.0 - f.x - f.y) / 2.0);
  if (P(0x4F, 0x4B) || P(0x9F, 0x1B) || P(0x2F, 0x0B) || P(0xBE, 0x0A) || P(0xEE, 0x0A) || P(0x7E, 0x0A) || P(0xEB, 0x4B) || P(0x3B, 0x1B)) CUT(f.x + f.y, 0.5, px, beyond(), w4)
  if (P(0x0B, 0x01)) return mix(mix(w4, w3, 0.5 - f.x), mix(w1, (w1 + w3) / 2.0, 0.5 - f.x), 0.5 - f.y);
  if (P(0x0B, 0x00)) return mix(mix(w4, w3, 0.5 - f.x), mix(w1, w0, 0.5 - f.x), 0.5 - f.y);
  // A diagonal that these nine texels cannot tell from a chequered surface: ask seven more.
  float at = f.x + f.y;
  if (at > 0.5 + px / 2.0) return w4;
  int bias = -7;
  for (; n != 0; n >>= 1) bias += n & 1;
  bias += int(far(hq(R(-2, -2)), h4)) + int(far(hq(R(-1, -2)), h4)) + int(far(hq(R(0, -2)), h4)) + int(far(hq(R(1, -2)), h4))
        + int(far(hq(R(-2, -1)), h4)) + int(far(hq(R(-2, 0)), h4)) + int(far(hq(R(-2, 1)), h4));
  if (bias > 0) return w4;
  CUT(at, 0.5, px, mix(w1, w3, f.y - f.x + 0.5), w4)
}
void main() {
  vec2 at = AT; p = ivec2(at); f = fract(at); o = ivec2(1);
  // Worked out for the top left quarter of a texel; the others are that one turned over.
  if (f.x > 0.5) { o.x = -1; f.x = 1.0 - f.x; }
  if (f.y > 0.5) { o.y = -1; f.y = 1.0 - f.y; }
  c = vec4(scale(), 1.0);
}`;

const round = (from: string, a: string, b: string, to: string, at: number, when?: Work['when']): Pass[] => [
  { code: SX_CROSS, in: { from }, to: [a], at, when },
  { code: SX_BETWEEN, in: { from, crossed: a }, to: [b], at: at * 2, when },
  { code: SX_BACK, in: { from: b }, to: [to], at: at * 2, when },
];
// Two rounds, unless the canvas has no room for the second.
const large = (k: number) => k > 2.2;
const little = (k: number) => k <= 2.2;

/** All but the network, which is in artcnn.ts. */
export const UPSCALERS: Record<Exclude<Look, 'artcnn'>, Pass[]> & { artcnn?: undefined } = {
  scalefx: [
    { code: FX_METRIC, in: { game: 'game' }, to: ['a'], at: 1, half: true },
    { code: FX_CORNERS, in: { metric: 'a' }, to: ['b'], at: 1, half: true },
    { code: FX_RULES, in: { metric: 'a', corners: 'b' }, to: ['c'], at: 1 },
    { code: FX_LEVELS, in: { rules: 'c' }, to: ['d'], at: 1 },
    { code: FX_DRAW, in: { game: 'game', levels: 'd' }, to: ['e'], at: 3 },
    { code: FIT, in: { up: 'e' } },
  ],
  xbr: [
    { code: XBR_RULES, in: { game: 'game' }, to: ['a'], at: 1 },
    { code: XBR_DRAW, in: { game: 'game', rules: 'a' } },
  ],
  superxbr: [
    { code: SX_START, in: { game: 'game' }, to: ['a'], at: 1 },
    ...round('a', 'b', 'c', 'd', 1),
    ...round('d', 'e', 'f', 'g', 2, large),
    { code: FIT, in: { up: 'g' }, when: large },
    { code: FIT, in: { up: 'd' }, when: little },
  ],
  omniscale: [{ code: OMNI, in: { game: 'game' } }],
  crisp: [{ code: CRISP, in: { game: 'game' } }],
  lcd: [{ code: LCD, in: { game: 'game' } }],
  pixels: [{ code: PIXELS, in: { game: 'game' } }],
};
