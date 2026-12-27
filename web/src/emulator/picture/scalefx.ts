// ScaleFX-Hybrid by Sp00kyFox, MIT licence (public/licenses.txt), from libretro/slang-shaders, edge-smoothing/scalefx.
import { shaderHeader } from './shader-header.ts';
import { DRAW_LARGE_PICTURE } from './simple-upscalers.ts';
import type { Pass } from './upscalers.ts';

const COLOUR_DISTANCES = `${shaderHeader('game')}out vec4 c;
float dist(vec3 a, vec3 b) { float r = 0.5 * (a.r + b.r); vec3 d = a - b; return sqrt(dot(vec3(2.0 + r, 4.0, 3.0 - r) * d, d)) / 3.0; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec3 e = G(0, 0);
  c = vec4(dist(e, G(-1, -1)), dist(e, G(0, -1)), dist(e, G(1, -1)), dist(e, G(1, 0)));
}`;

const CORNER_STRENGTHS = `${shaderHeader('metric')}out vec4 c;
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

const CORNER_RULES = `${shaderHeader('metric, corners')}out vec4 c;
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
  res = min(res * (vec4(jx.z, jy.w, jz.x, jw.y) + NOT(res.wxyz * res.yzwx)), 1.0);
  vec4 clr = vec4(clear(vec2(D.z, E.x), vec2(D.w, E.y), vec2(A.w, D.y)), clear(vec2(F.x, E.z), vec2(E.w, E.y), vec2(B.w, F.y)),
                  clear(vec2(H.z, I.x), vec2(E.w, H.y), vec2(H.w, I.y)), clear(vec2(H.x, G.z), vec2(D.w, H.y), vec2(G.w, G.y)));
  vec4 h = vec4(min(D.w, A.w), min(E.w, B.w), min(E.w, H.w), min(D.w, G.w)), v = vec4(min(E.y, D.y), min(E.y, F.y), min(H.y, I.y), min(H.y, G.y));
  vec4 orient = GE(h + vec4(D.w, E.w, E.w, D.w), v + vec4(E.y, E.y, H.y, H.y));
  c = (res + 2.0 * LE(h, v) * clr + 4.0 * GE(h, v) * clr + 8.0 * orient) / 15.0;
}`;

const EDGE_LEVELS = `${shaderHeader('rules')}out vec4 c;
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

const DRAW_AT_THREE_TIMES = `${shaderHeader('game, levels')}out vec4 c;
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

export const SCALEFX_PASSES: Pass[] = [
  { code: COLOUR_DISTANCES, inputs: { game: 'game' }, outputs: ['a'], scale: 1, needsFloats: true },
  { code: CORNER_STRENGTHS, inputs: { metric: 'a' }, outputs: ['b'], scale: 1, needsFloats: true },
  { code: CORNER_RULES, inputs: { metric: 'a', corners: 'b' }, outputs: ['c'], scale: 1 },
  { code: EDGE_LEVELS, inputs: { rules: 'c' }, outputs: ['d'], scale: 1 },
  { code: DRAW_AT_THREE_TIMES, inputs: { game: 'game', levels: 'd' }, outputs: ['e'], scale: 3 },
  { code: DRAW_LARGE_PICTURE, inputs: { up: 'e' } },
];
