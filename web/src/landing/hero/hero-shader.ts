export const PICTURE_COLUMNS = 880;
export const POINTER_LIGHTS = 8;

export const VERTEX_SHADER = 'attribute vec2 corner; void main() { gl_Position = vec4(corner, 0., 1.); }';

export const FRAGMENT_SHADER = `precision highp float;
uniform sampler2D sheet;
uniform float sheetRows, seconds, sunrise, scrolled, fileHeld;
uniform vec2 size, origin, lean;
uniform vec3 ground, sky, hills, sea, stop, front, ring;
uniform vec3 pointerLights[${POINTER_LIGHTS}];

const vec2 SUN = vec2(597., 216.);
const vec2 PHONE = vec2(590., 249.);

struct Surface {
  float tone;
  float lampShare;
  bool isSun;
  bool isSilhouette;
  bool isWater;
};

float random(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(random(i), random(i + vec2(1, 0)), f.x),
    mix(random(i + vec2(0, 1)), random(i + 1.), f.x),
    f.y
  );
}

bool readLayer(vec3 layer, vec2 place, out float tone) {
  float sheetTop = layer.x, top = layer.y, height = layer.z;
  tone = 0.;
  if (height < 1. || place.y < top || place.y >= top + height || place.x < 0. || place.x >= ${PICTURE_COLUMNS}.) return false;
  vec4 texel = texture2D(sheet, vec2((place.x + .5) / ${PICTURE_COLUMNS}., (place.y - top + sheetTop + .5) / sheetRows));
  tone = texel.r;
  return texel.g > .5;
}

float bayer2x2(vec2 p) {
  return p.x == p.y ? p.x : p.x > p.y ? 2. : 3.;
}

float bayerThreshold(vec2 p) {
  return (bayer2x2(mod(p, 2.)) * 16. + bayer2x2(mod(floor(p / 2.), 2.)) * 4. + bayer2x2(mod(floor(p / 4.), 2.)) + .5) / 64.;
}

vec3 greyOfLight(float level) {
  return level < .5 ? ground : vec3(
    level < 1.5 ? 44. : level < 2.5 ? 64. : level < 3.5 ? 88. : level < 4.5 ? 116. :
    level < 5.5 ? 146. : level < 6.5 ? 178. : level < 7.5 ? 208. : 236.
  ) / 255.;
}

vec3 greyOfSilhouette(float level) {
  return vec3(
    level < .5 ? 10. : level < 1.5 ? 22. : level < 2.5 ? 38. : level < 3.5 ? 62. : level < 4.5 ? 90. :
    level < 5.5 ? 124. : level < 6.5 ? 164. : level < 7.5 ? 204. : 236.
  ) / 255.;
}

vec3 redOfSun(float level) {
  return level < .5 ? ground
    : level < 1.5 ? vec3(74., 37., 35.) / 255.
    : level < 2.5 ? vec3(140., 68., 64.) / 255.
    : vec3(190., 92., 86.) / 255.;
}

vec2 parallax(float nearness) {
  return vec2(floor(lean.x * nearness * 5. + .5), floor(-scrolled * (1. - nearness) + .5));
}

Surface findSurface(vec2 place, float sunDrop, float sunRadius) {
  float tone;
  float gust = sin(seconds * .8 + place.x * .012) + .5 * sin(seconds * 1.9 + place.x * .05);
  float heightAboveGround = clamp((318. - place.y) / 150., 0., 1.);
  vec2 inFront = place + parallax(1.35);
  inFront.x += floor(gust * heightAboveGround * 2.6 + .5);
  if (readLayer(front, inFront, tone)) return Surface(tone, .35, false, true, false);

  if (readLayer(stop, place + parallax(1.), tone)) return Surface(tone, 1., false, true, false);

  vec2 inSea = place + parallax(.35);
  vec2 wave = inSea;
  wave.x += floor(sin(seconds * .7 + inSea.y * 1.7) * 2.2);
  if (readLayer(sea, wave, tone)) {
    float glitter = noise(vec2(inSea.x * .16 - seconds * .5, inSea.y * .9 + seconds * .8));
    return Surface(tone * (.55 + .9 * glitter), 1., false, false, true);
  }

  vec2 inHills = place + parallax(.22);
  inHills.y = min(inHills.y, hills.y + hills.z - 1.);
  if (readLayer(hills, inHills, tone)) return Surface(tone, 1., false, false, false);

  vec2 inSky = place + parallax(.1);
  inSky.x += floor(sin(seconds * .045) * 7. + .5);
  readLayer(sky, vec2(clamp(inSky.x, 0., ${PICTURE_COLUMNS - 1}.), max(inSky.y, 0.)), tone);
  tone *= 1. + .06 * sin(seconds * .5);
  vec2 nearSun = place + parallax(.14);
  if (length(nearSun - SUN - vec2(0., sunDrop)) < sunRadius)
    return Surface(.72 + .3 * smoothstep(46., -30., nearSun.y - SUN.y - sunDrop), 1., true, false, false);
  return Surface(tone, 1., false, false, false);
}

float lightRunningIntoSun(float fromRim, float hasRoom) {
  return fileHeld * .55 * smoothstep(.72, 1., fract(fromRim / 44. + seconds * .9)) * clamp(1. - fromRim / (44. + hasRoom * 76.), 0., 1.);
}

float lightOfPhone(vec2 place) {
  float distance = length((place + parallax(1.) - PHONE) * vec2(1., 1.1));
  return .2 * exp(-distance * distance / 90.) * (.75 + .25 * noise(vec2(seconds * 7., 3.)));
}

float lampOfPointer(vec2 p) {
  vec2 square = floor(p / 4.) * 4. + 2.;
  float lamp = 0.;
  for (int i = 0; i < ${POINTER_LIGHTS}; i++) {
    vec2 away = square - pointerLights[i].xy;
    lamp += pointerLights[i].z * exp(-dot(away, away) / 420.);
  }
  lamp = floor(min(lamp, 1.2) * 4. + .5) / 4.;
  float fromRing = length(square - ring.xy) - ring.z * 170.;
  return lamp + (ring.z < 1. ? exp(-fromRing * fromRing / 40.) * (1. - ring.z) * 1.1 : 0.);
}

void main() {
  vec2 p = vec2(floor(gl_FragCoord.x), size.y - 1. - floor(gl_FragCoord.y));
  vec2 place = p + origin;
  float hasRoom = step(300., size.x);
  float sunDrop = (1. - sunrise) * 44. - fileHeld * (6. + hasRoom * 28.);
  float sunRadius = 56. + fileHeld * (10. + hasRoom * 42.);
  Surface surface = findSurface(place, sunDrop, sunRadius);
  float tone = surface.tone;

  if (!surface.isSun) {
    tone *= 1. - .62 * fileHeld * surface.lampShare;
    float fromRim = length(floor((place - SUN - vec2(0., sunDrop)) / 4.) * 4.) - sunRadius;
    if (fromRim > 0. && !surface.isSilhouette) tone += lightRunningIntoSun(fromRim, hasRoom);
    tone += lightOfPhone(place);
  }
  tone += lampOfPointer(p) * (.1 + tone * .55 + (surface.isWater ? .16 : 0.)) * surface.lampShare;

  float fromSun = floor(length((place - SUN) * vec2(.8, 1.)) / 8.) * 8.;
  float awake = floor(clamp((sunrise * 560. - fromSun) / 170., 0., 1.) * 5. + .5) / 5.;
  tone *= awake;
  if (surface.isSun && sunrise * 560. < fromSun + 60.) tone *= .9;
  tone -= max(0., scrolled / 330.) * .5;

  float threshold = bayerThreshold(p);
  float level = clamp(floor(clamp(tone, 0., 1.) * 8. + threshold), 0., 8.);
  vec3 colour = greyOfLight(level);
  if (surface.isSilhouette) colour = mix(ground, greyOfSilhouette(level), step(.1, awake));
  if (surface.isSun) colour = redOfSun(clamp(floor(clamp(tone, 0., 1.) * 3.4 + threshold), 0., 3.));
  gl_FragColor = vec4(colour, 1.);
}`;
