import fs from 'node:fs';
import path from 'node:path';
import { must } from '../../../tools/lib/args.ts';
import { inRoot } from '../../../tools/lib/paths.ts';
import { toWebGlShaders } from './shader-text.ts';
import type { ShaderCode, ShaderSettings } from './shader-text.ts';
import type { ShaderPass } from './shader-chain.ts';

export const COMPARED_UPSCALERS = ['scalefx', 'xbr', 'superxbr', 'omniscale'] as const;
export type ComparedUpscaler = (typeof COMPARED_UPSCALERS)[number];

const DOWNLOADS = inRoot('.blood/upscalers');
const LIBRETRO =
  'https://raw.githubusercontent.com/libretro/slang-shaders/3f4b8a3570d77de3f954effe053f62e855350885/edge-smoothing/';
const LIBRETRO_SHADERS = [
  ...['0', '1', '2', '3', '4-hybrid'].map((pass) => `scalefx/shaders/scalefx-pass${pass}`),
  'xbr/shaders/xbr-lv2-standalone',
  ...[0, 1, 2].map((pass) => `xbr/shaders/super-xbr/super-xbr-pass${pass}`),
];
const OMNISCALE =
  'https://raw.githubusercontent.com/LIJI32/SameBoy/ea667ad79aa28409f034b1fd6da7304e1844750d/Shaders/OmniScale.fsh';
const URLS = new Map([
  ...LIBRETRO_SHADERS.map((file) => [path.basename(file), `${LIBRETRO}${file}.slang`] as const),
  ['omniscale', OMNISCALE] as const,
]);

const PASS_START = `#version 450
#pragma stage vertex
layout(location = 0) in vec4 Position;
layout(location = 1) in vec2 TexCoord;
layout(location = 0) out vec2 vTexCoord;
void main()
{ gl_Position = global.MVP * Position; vTexCoord = TexCoord; }
#pragma stage fragment
layout(location = 0) in vec2 vTexCoord;
layout(location = 0) out vec4 FragColor;
layout(binding = 1) uniform sampler2D Source;
`;
const FIT_TO_SCREEN = toWebGlShaders(`${PASS_START}
void main() {
  vec2 size = SourceSize.xy, at = vTexCoord * size, texel = floor(at - 0.5) + 0.5;
  vec2 share = clamp((at - texel - 0.5) * max(OutputSize.xy / size, vec2(1.0)) + 0.5, 0.0, 1.0);
  FragColor = vec4(textureLod(Source, (texel + share) / size, 0.0).rgb, 1.0);
}`);
const BRIGHTNESS_AS_ALPHA = toWebGlShaders(`${PASS_START}
void main() {
  vec3 colour = texture(Source, vTexCoord).rgb;
  FragColor = vec4(colour, dot(colour, vec3(.2126, .7152, .0722)));
}`);
const OMNISCALE_START = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
#define STATIC
uniform vec4 SourceSize, OutputSize; uniform sampler2D Source; in vec2 vTexCoord; out vec4 FragColor;
vec4 texture_relative(sampler2D image, vec2 at, vec2 offset) {
  return texelFetch(image, clamp(ivec2(at * SourceSize.xy) + ivec2(offset), ivec2(0), ivec2(SourceSize.xy) - 1), 0);
}
`;
const OMNISCALE_END = `
void main() { FragColor = scale(Source, vTexCoord, SourceSize.xy, OutputSize.xy); }`;
const OMNISCALE_THRESHOLDS_OF_LIBRETRO = [
  ['0.018', '0.125'],
  ['0.002', '0.027'],
  ['0.005', '0.031'],
] as const;
const SUPER_XBR_SETTINGS = { XBR_EDGE_STR_P0: 3, XBR_EDGE_STR_P1: 3, XBR_EDGE_STR_P2: 3 };
const SUPER_XBR_DOUBLES_TWICE_ABOVE = 2.2;

async function fetchShader(name: string, url: string): Promise<string> {
  const file = path.join(DOWNLOADS, name);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const text = await response.text();
  fs.mkdirSync(DOWNLOADS, { recursive: true });
  fs.writeFileSync(file, text);
  return text;
}

export class AuthorsShaders {
  readonly #texts: Map<string, string>;

  private constructor(texts: Map<string, string>) {
    this.#texts = texts;
  }

  static async fetch(): Promise<AuthorsShaders> {
    const texts = [...URLS].map(async ([name, url]) => [name, await fetchShader(name, url)] as const);
    return new AuthorsShaders(new Map(await Promise.all(texts)));
  }

  passesOf(upscaler: ComparedUpscaler, scale: number): ShaderPass[] {
    if (upscaler === 'scalefx') return this.#scaleFx();
    if (upscaler === 'superxbr') return this.#superXbr(scale);
    const code = upscaler === 'xbr' ? this.#shader('xbr-lv2-standalone') : this.#omniScale();
    return [{ code, reads: { Source: 'game' } }];
  }

  #text(name: string): string {
    return must(this.#texts.get(name), name);
  }

  #shader(name: string, settings?: ShaderSettings): ShaderCode {
    return toWebGlShaders(this.#text(name), settings);
  }

  #omniScale(): ShaderCode {
    let code = this.#text('omniscale');
    for (const [own, libretros] of OMNISCALE_THRESHOLDS_OF_LIBRETRO) code = code.replace(own, libretros);
    return [FIT_TO_SCREEN[0], OMNISCALE_START + code + OMNISCALE_END];
  }

  #scaleFx(): ShaderPass[] {
    const withoutAntialiasing = { SFX_SAA: 0 };
    return [
      { code: this.#shader('scalefx-pass0'), reads: { Source: 'game' }, writes: 'metric', isFloat: true },
      {
        code: this.#shader('scalefx-pass1', withoutAntialiasing),
        reads: { Source: 'metric' },
        writes: 'strength',
        isFloat: true,
      },
      {
        code: this.#shader('scalefx-pass2'),
        reads: { Source: 'strength', scalefx_pass0: 'metric' },
        writes: 'corners',
      },
      { code: this.#shader('scalefx-pass3'), reads: { Source: 'corners' }, writes: 'edges' },
      {
        code: this.#shader('scalefx-pass4-hybrid'),
        reads: { Source: 'edges', refpass: 'game' },
        writes: 'upscaled',
        scale: 3,
        isLinear: true,
      },
      { code: FIT_TO_SCREEN, reads: { Source: 'upscaled' } },
    ];
  }

  #superXbr(scale: number): ShaderPass[] {
    const shader = (pass: number) => this.#shader(`super-xbr-pass${pass}`, SUPER_XBR_SETTINGS);
    const double = (source: string, round: number): ShaderPass[] => {
      const [bright, first, second] = [`bright${round}`, `first${round}`, `second${round}`];
      return [
        { code: BRIGHTNESS_AS_ALPHA, reads: { Source: source }, writes: bright },
        { code: shader(0), reads: { Source: bright }, writes: first },
        { code: shader(1), reads: { Source: first, XbrSource: bright }, writes: second, scale: 2 },
        { code: shader(2), reads: { Source: second }, writes: `doubled${round}`, isLinear: true },
      ];
    };
    if (scale <= SUPER_XBR_DOUBLES_TWICE_ABOVE)
      return [...double('game', 0), { code: FIT_TO_SCREEN, reads: { Source: 'doubled0' } }];
    return [...double('game', 0), ...double('doubled0', 1), { code: FIT_TO_SCREEN, reads: { Source: 'doubled1' } }];
  }
}
