// OmniScale by Lior Halphon, MIT (Expat) licence (public/licenses.txt), from LIJI32/SameBoy, Shaders/OmniScale.fsh.
import { shaderHeader } from './shader-header.ts';
import type { Pass } from './upscalers.ts';

const OMNISCALE = `${shaderHeader('game')}out vec4 c;
vec3 hq(vec3 v) { return vec3(0.25 * (v.r + v.g + v.b), 0.25 * (v.r - v.b), 0.25 * v.g - 0.125 * (v.r + v.b)); }
bool far(vec3 a, vec3 b) { vec3 d = abs(a - b); return d.x > 0.125 || d.y > 0.027 || d.z > 0.031; }
#define P(m, r) ((n & (m)) == (r))
#define R(h, v) T(game, (h) * o.x, (v) * o.y).bgr
ivec2 p, o; vec2 f; vec3 w0, w1, w3, w4, h0, h1, h3;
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
  if (f.x > 0.5) { o.x = -1; f.x = 1.0 - f.x; }
  if (f.y > 0.5) { o.y = -1; f.y = 1.0 - f.y; }
  c = vec4(scale(), 1.0);
}`;

export const OMNISCALE_PASSES: Pass[] = [{ code: OMNISCALE, inputs: { game: 'game' } }];
