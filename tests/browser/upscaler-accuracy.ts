// The upscalers (web/src/emulator/picture/upscalers.ts, web/src/emulator/picture/artcnn.ts) in Chrome, on this machine's graphics card:
//   - ScaleFX, xBR, Super-xBR and OmniScale against their authors' own shaders, which are fetched
//     into .blood/upscalers and turned from Vulkan GLSL to WebGL 2 by rule: pixel by pixel, at
//     whole and odd scales. What little is left is sums that end in a tie, rounded differently;
//   - what a frame of 240x320 costs on a phone's screen;
//   - that a look too slow, impossible or interrupted gives way and comes back.
// usage: node tests/browser/upscaler-accuracy.ts [PICTURE.png ...]     pictures the size of a phone game's screen
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { readForBrowser } from '../../tools/lib/browser-files.ts';
import type { UpscalerId } from '../../web/src/emulator/picture/upscaler-options.ts';
import type { GamePicture } from '../../web/src/emulator/picture/game-picture.ts';

/** How far two pictures are apart: the most of 255, how much of them by more than 8; and what WebGL says. */
interface Apart {
  most: number;
  off: number;
  error: number;
}
type Theirs = 'scalefx' | 'xbr' | 'superxbr' | 'omniscale';
// What the page keeps between two calls from here.
declare global {
  var apart: (look: Theirs, n: number, k: number) => Promise<Apart>;
  var cost: (look: UpscalerId) => Promise<{ ms: number; mb: number }>;
  var behaves: () => Promise<[name: string, ok: boolean][]>;
}

interface WebGlPicture extends GamePicture {
  canvas: OffscreenCanvas;
  gl: WebGL2RenderingContext;
  drawnFor: string | null;
  isContextLost: boolean;
  textures: Record<string, { width: number; height: number; format: number }>;
  tooSlow: Partial<Record<UpscalerId, { restMs: number; until: number }>>;
  timeDrawing: () => void;
}
/** A picture: `px` blue first, as the emulator gives it. */
interface Frame {
  px: Uint8Array;
  w: number;
  h: number;
}
/** The two shaders of a pass. */
type Code = [vertex: string, fragment: string];
interface Step {
  code: Code;
  /** The name of a texture in the shader, and which it is. */
  in: Record<string, string>;
  to: string | undefined;
  /** How much larger than the texture it reads. */
  k: number | undefined;
  half: number | undefined;
  linear: number | undefined;
}
type Settings = Record<string, number>;
/** A pass as `chains` lists it: a shader by its file's name or written here, what it reads, what it makes. */
type Link = [
  code: string | Code,
  from: Record<string, string>,
  to?: string,
  o?: { half?: number; k?: number; linear?: number; set?: Settings },
];

const top = path.join(import.meta.dirname, '../..');
const KEPT = path.join(top, '.blood/upscalers');
const LIBRETRO =
  'https://raw.githubusercontent.com/libretro/slang-shaders/3f4b8a3570d77de3f954effe053f62e855350885/edge-smoothing/';
const THEIRS: Record<string, string> = Object.fromEntries(
  [
    ...['0', '1', '2', '3', '4-hybrid'].map((n) => `scalefx/shaders/scalefx-pass${n}`),
    'xbr/shaders/xbr-lv2-standalone',
    ...[0, 1, 2].map((n) => `xbr/shaders/super-xbr/super-xbr-pass${n}`),
  ]
    .map((f): [name: string, url: string] => [path.basename(f), `${LIBRETRO}${f}.slang`])
    .concat([
      [
        'omniscale',
        'https://raw.githubusercontent.com/LIJI32/SameBoy/ea667ad79aa28409f034b1fd6da7304e1844750d/Shaders/OmniScale.fsh',
      ],
    ]),
);
fs.mkdirSync(KEPT, { recursive: true });
const texts: Record<string, string> = {};
await Promise.all(
  Object.entries(THEIRS).map(async ([name, url]) => {
    const file = path.join(KEPT, name);
    if (!fs.existsSync(file)) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      fs.writeFileSync(file, await r.text());
    }
    texts[name] = fs.readFileSync(file, 'utf8');
  }),
);
const pictures = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [path.join(top, 'web/src/landing/art/still-pixels.png')];

const type: Record<string, string> = {
  '.ts': 'text/javascript',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.html': 'text/html',
};
const server = http
  .createServer((q, r) => {
    const url = q.url ?? '';
    const n = url.match(/^\/picture\/(\d+)$/);
    const file = n ? pictures[Number(n[1])] : path.join(top, 'web', path.normalize(url.replace(/^\/raw/, '')));
    if (url === '/') {
      r.writeHead(200, { 'content-type': 'text/html' });
      r.end('<!doctype html><title>upscalers</title>');
      return;
    }
    if (!file || !fs.existsSync(file)) {
      r.writeHead(404);
      r.end();
      return;
    }
    r.writeHead(200, { 'content-type': type[n ? '.png' : path.extname(file)] ?? 'text/plain' });
    r.end(readForBrowser(file));
  })
  .listen(0);
const mac = process.platform === 'darwin' ? ['--use-angle=metal'] : [];
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [...mac, '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
page.on('console', (m) => {
  if (!/404/.test(m.text())) console.log('  >', m.text().slice(0, 600));
});
const address = server.address();
if (!address || typeof address === 'string') throw new Error('the server has no port');
await page.goto(`http://localhost:${address.port}/`);

/* Everything in here runs in the page. */
await page.evaluate(async (texts) => {
  const { openGamePicture: openScreen } = await import('/raw/src/emulator/picture/game-picture.ts');
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const need = <T>(x: T | null | undefined, what: string): T => {
    if (x === null || x === undefined) throw new Error(`missing: ${what}`);
    return x;
  };
  const isCard = (s: GamePicture): s is WebGlPicture => 'gl' in s && s.gl instanceof WebGL2RenderingContext;
  const card = (s: GamePicture): WebGlPicture => {
    if (!isCard(s)) throw new Error('this screen is drawn without WebGL 2');
    return s;
  };
  const load = async (n: number) => {
    const b = await createImageBitmap(await (await fetch(`/picture/${n}`)).blob(), { colorSpaceConversion: 'none' });
    const g = need(new OffscreenCanvas(b.width, b.height).getContext('2d'), 'a canvas');
    g.drawImage(b, 0, 0);
    const rgb = g.getImageData(0, 0, b.width, b.height).data;
    const px = new Uint8Array(rgb.length);
    for (let i = 0; i < px.length; i += 4) {
      px[i] = rgb[i + 2]!;
      px[i + 1] = rgb[i + 1]!;
      px[i + 2] = rgb[i]!;
      px[i + 3] = 255;
    }
    return { px, rgb, w: b.width, h: b.height };
  };
  const read = (gl: WebGL2RenderingContext, W: number, H: number) => {
    const a = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a);
    return a;
  };
  const until = async (ok: () => boolean, ms = 5000) => {
    for (const end = performance.now() + ms; performance.now() < end;) {
      if (ok()) return true;
      await wait(5);
    }
    return false;
  };
  const open = async (look: UpscalerId, f: Frame, W: number, H: number) => {
    const s = card(openScreen(new OffscreenCanvas(W, H), look));
    s.showFrame(f.px, f.w, f.h);
    if (!(await until(() => s.upscaler === look))) throw new Error(`${look} did not come: ${s.upscaler}`);
    return s;
  };
  const now = (s: WebGlPicture) => {
    s.drawnFor = null;
    s.draw();
    return read(s.gl, s.canvas.width, s.canvas.height);
  };

  function slang(code: string, set: Settings = {}): Code {
    const defs: string[] = [];
    for (const [, n = '', v = ''] of code.matchAll(/#pragma parameter (\w+)\s+"[^"]*"\s+(-?[\d.]+)/g))
      defs.push(`#define ${n}_ ${(+(set[n] ?? v)).toFixed(6)}`);
    code = code
      .replace(/#pragma (parameter|name|format).*/g, '')
      .replace(/#version.*/g, '')
      .replace(/layout\s*\([^)]*\)\s*uniform\s+(Push|UBO)\s*\{[^}]*\}\s*\w+;/g, '');
    const names = defs.map((d) => need(d.split(' ')[1], 'a name').slice(0, -1));
    for (const n of names)
      code = code
        .replace(new RegExp(`#define\\s+${n}\\s+params\\.${n}\\s*$`, 'gm'), '')
        .replace(new RegExp(`(params\\.)?\\b${n}\\b`, 'g'), `${n}_`);
    code = code
      .replace(/(params|global)\.(\w+)/g, '$2')
      .replace(/MVP \* Position/g, 'Position')
      .replace(/\* 1\.0001/g, '');
    code = code
      .replace(/layout\s*\([^)]*\)\s*uniform/g, 'uniform')
      .replace(/layout\s*\([^)]*\)\s*(in|out) (vec\d|float) (\w+)/g, '$1 $2 $3');
    // Whole numbers where the language wants decimals.
    code = code
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
      .replace(
        /((?:TEX|ivec\d)\([^()]*\)|\[\d+\]|^\s*#(?:if|line|extension).*$)|(?<![\w.])(\d+)(?![\w.])/gm,
        (_, keep: string | undefined, n: string) => keep ?? n + '.0',
      );
    const [pre = '', vs = '', fs = ''] = code.split(/#pragma stage \w+/);
    const top = `#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\nuniform vec4 SourceSize, OriginalSize, OutputSize;\n${defs.join('\n')}\n`;
    return [
      top +
        pre +
        vs
          .replace('in vec4 Position;', '')
          .replace('in vec2 TexCoord;', '')
          .replace(
            /void main\(\)\s*\{/,
            'uniform float flip; void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; vec4 Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); vec2 TexCoord = flip > 0.0 ? vec2(q.x, 1.0 - q.y) : q;',
          ),
      top + pre + fs,
    ];
  }
  async function chain(f: Frame & { rgb: Uint8ClampedArray }, W: number, H: number, passes: Step[]) {
    const gl = need(new OffscreenCanvas(W, H).getContext('webgl2', { alpha: false, antialias: false }), 'WebGL 2');
    gl.getExtension('EXT_color_buffer_float');
    const tex = (w: number, h: number, half?: number, data?: Uint8Array | null, linear?: number) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, k, linear ? gl.LINEAR : gl.NEAREST);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        half ? gl.RGBA16F : gl.RGBA8,
        w,
        h,
        0,
        gl.RGBA,
        half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
        data ?? null,
      );
      return t;
    };
    const at: Record<string, { t: WebGLTexture; w: number; h: number }> = {
      game: { t: tex(f.w, f.h, 0, new Uint8Array(f.rgb.buffer)), w: f.w, h: f.h },
    };
    for (const p of passes) {
      const pr = gl.createProgram();
      for (const [i, c] of p.code.entries()) {
        const s = need(gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER), 'a shader');
        gl.shaderSource(s, c);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          const log = gl.getShaderInfoLog(s) ?? '';
          throw new Error(
            ' ' +
              log +
              c
                .split('\n')
                .map((l, i) => i + 1 + ' ' + l)
                .filter((_, i) => log.includes(`0:${i + 1}:`))
                .join('\n'),
          );
        }
        gl.attachShader(pr, s);
      }
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr) ?? '');
      const main = need(at[Object.values(p.in)[0] ?? ''], 'what a pass reads');
      const w = p.k ? Math.round(main.w * p.k) : W;
      const h = p.k ? Math.round(main.h * p.k) : H;
      let fb: WebGLFramebuffer | null = null;
      if (p.to) {
        const t = tex(w, h, p.half, null, p.linear);
        fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        at[p.to] = { t, w, h };
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, w, h);
      gl.useProgram(pr);
      const u = (n: string) => gl.getUniformLocation(pr, n);
      const size = (n: string, a: number, b: number) => gl.uniform4f(u(n), a, b, 1 / a, 1 / b);
      size('SourceSize', main.w, main.h);
      size('OriginalSize', f.w, f.h);
      size('OutputSize', w, h);
      gl.uniform1f(u('flip'), p.to ? 0 : 1);
      Object.entries(p.in).forEach(([n, x], i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, need(at[x], x).t);
        gl.uniform1i(u(n), i);
      });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const px = read(gl, W, H);
    need(gl.getExtension('WEBGL_lose_context'), 'WEBGL_lose_context').loseContext();
    return px;
  }
  const STOCK = slang(`#version 450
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
  void main() { vec2 z = SourceSize.xy, at = vTexCoord * z, f = floor(at - 0.5) + 0.5; vec2 q = (f + clamp((at - f - 0.5) * max(OutputSize.xy / z, vec2(1.0)) + 0.5, 0.0, 1.0)) / z; FragColor = vec4(textureLod(Source, q, 0.0).rgb, 1.0); }`);
  const LUMA = slang(`#version 450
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
  void main() { vec3 v = texture(Source, vTexCoord).rgb; FragColor = vec4(v, dot(v, vec3(.2126, .7152, .0722))); }`);
  const chains: Record<Theirs, (k: number) => Link[]> = {
    scalefx: () => [
      ['scalefx-pass0', { Source: 'game' }, 'metric', { half: 1 }],
      ['scalefx-pass1', { Source: 'metric' }, 'b', { half: 1, set: { SFX_SAA: 0 } }],
      ['scalefx-pass2', { Source: 'b', scalefx_pass0: 'metric' }, 'c'],
      ['scalefx-pass3', { Source: 'c' }, 'd'],
      ['scalefx-pass4-hybrid', { Source: 'd', refpass: 'game' }, 'e', { k: 3, linear: 1 }],
      [STOCK, { Source: 'e' }],
    ],
    xbr: () => [['xbr-lv2-standalone', { Source: 'game' }]],
    superxbr: (k: number) => {
      const set = { XBR_EDGE_STR_P0: 3, XBR_EDGE_STR_P1: 3, XBR_EDGE_STR_P2: 3 };
      const all: Link[] = [];
      let from = 'game';
      for (const r of k > 2.2 ? [0, 1] : [0]) {
        all.push(
          [LUMA, { Source: from }, 'l' + r],
          ['super-xbr-pass0', { Source: 'l' + r }, 'x' + r, { set }],
          ['super-xbr-pass1', { Source: 'x' + r, XbrSource: 'l' + r }, 'y' + r, { k: 2, set }],
          ['super-xbr-pass2', { Source: 'y' + r }, 'z' + r, { linear: 1, set }],
        );
        from = 'z' + r;
      }
      return [...all, [STOCK, { Source: from }]];
    },
    // With the thresholds of libretro's version of it.
    omniscale: () => [
      [
        [
          STOCK[0],
          `#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n#define STATIC\nuniform vec4 SourceSize, OutputSize; uniform sampler2D Source; in vec2 vTexCoord; out vec4 FragColor;\nvec4 texture_relative(sampler2D t, vec2 at, vec2 o) { return texelFetch(t, clamp(ivec2(at * SourceSize.xy) + ivec2(o), ivec2(0), ivec2(SourceSize.xy) - 1), 0); }\n${need(texts.omniscale, 'OmniScale').replace('0.018', '0.125').replace('0.002', '0.027').replace('0.005', '0.031')}\nvoid main() { FragColor = scale(Source, vTexCoord, SourceSize.xy, OutputSize.xy); }`,
        ],
        { Source: 'game' },
      ],
    ],
  };
  // At an odd scale a dot of the screen may lie exactly between two texels, and then both are right.
  // Prime sizes have no such dots.
  const prime = (v: number, k: number) => {
    if (k % 1) while ([...Array(60).keys()].some((d) => d > 1 && v % d === 0)) v++;
    return v;
  };
  globalThis.apart = async (look, n, k) => {
    const f = await load(n);
    const W = prime(Math.round(f.w * k), k);
    const H = prime(Math.round(f.h * k), k);
    const s = await open(look, f, W, H);
    const a = now(s);
    const error = s.gl.getError();
    s.close();
    const b = await chain(
      f,
      W,
      H,
      chains[look](k).map(([code, from, to, o = {}]) => ({
        code: typeof code === 'string' ? slang(need(texts[code], code), o.set) : code,
        in: from,
        to,
        k: to ? (o.k ?? 1) : undefined,
        half: o.half,
        linear: o.linear,
      })),
    );
    let most = 0;
    let off = 0;
    for (let i = 0; i < a.length; i++)
      if (i % 4 < 3) {
        const d = Math.abs(a[i]! - b[i]!);
        if (d > most) most = d;
        if (d > 8) off++;
      }
    return { most, off: off / (a.length * 0.75), error };
  };
  const phone = () => {
    const w = 240;
    const h = 320;
    const px = new Uint8Array(w * h * 4).map((_, i) =>
      i % 4 === 3 ? 255 : ((((i >> 2) % w) ^ ((i >> 2) / w)) * (1 + (i % 4)) * 37) & 0xe0,
    );
    return { px, w, h };
  };
  globalThis.cost = async (look) => {
    const f = phone();
    const s = await open(look, f, 1080, 1440);
    const q = new Uint8Array(4);
    const t: number[] = [];
    s.timeDrawing = () => {};
    // Reading a dot back waits for the picture; without it a hidden one may never be drawn.
    for (let i = 0; i < 40; i++) {
      const from = performance.now();
      s.showFrame(f.px, f.w, f.h);
      s.gl.readPixels(0, 0, 1, 1, s.gl.RGBA, s.gl.UNSIGNED_BYTE, q);
      if (i > 9) t.push(performance.now() - from);
    }
    const mb =
      Object.values(s.textures).reduce((n, t) => n + t.width * t.height * (t.format === s.gl.RGBA16F ? 8 : 4), 0) /
      1048576;
    s.close();
    return { ms: need(t.sort((a, b) => a - b)[15], 'thirty times'), mb };
  };
  globalThis.behaves = async () => {
    const out: [name: string, ok: boolean][] = [];
    const ok = (name: string, on: boolean) => out.push([name, on]);
    const f = phone();
    const told: string[] = [];
    // Too slow: the clock of a card that takes 40 ms over the network.
    const s = card(openScreen(new OffscreenCanvas(480, 640), 'artcnn', (using, why) => told.push(`${using} ${why}`)));
    const real: (y: WebGLSync, p: number) => unknown = s.gl.getSyncParameter.bind(s.gl);
    const since = new WeakMap<WebGLSync, number>();
    s.gl.getSyncParameter = (y: WebGLSync, p: number) => {
      const from = since.get(y) ?? performance.now();
      since.set(y, from);
      return s.upscaler === 'artcnn' && performance.now() - from < 40 ? s.gl.UNSIGNALED : real(y, p);
    };
    const play = async (ok: () => boolean, ms = 6000) => {
      for (const end = performance.now() + ms; performance.now() < end;) {
        s.showFrame(f.px, f.w, f.h);
        if (ok()) return true;
        await wait(16);
      }
      return false;
    };
    ok(
      'a look too slow gives way to a lighter one',
      (await play(() => s.upscaler === 'scalefx' && told.at(-1) === 'scalefx slow')) && told.includes('artcnn '),
    );
    ok('and stays away', !(await play(() => s.upscaler === 'artcnn', 500)));
    need(s.tooSlow.artcnn, 'what was too slow').until = 0;
    ok('is tried again after a rest', await play(() => s.upscaler === 'artcnn'));
    ok(
      'and rests longer if it is still too slow',
      (await play(() => s.upscaler === 'scalefx')) && s.tooSlow.artcnn?.restMs === 240000,
    );
    s.setOptions({ upscaler: 'xbr' });
    ok(
      'another look is drawn without a new frame',
      (await until(() => s.upscaler === 'xbr')) && Object.keys(s.textures).join() === 'game,a',
    );
    // Interrupted: the card is reset.
    const was = now(s).join();
    const lose = need(s.gl.getExtension('WEBGL_lose_context'), 'WEBGL_lose_context');
    lose.loseContext();
    await until(() => s.isContextLost);
    s.showFrame(f.px, f.w, f.h);
    lose.restoreContext();
    ok(
      'the picture comes back after the graphics card was reset',
      (await until(() => !s.isContextLost && s.upscaler === 'xbr')) && now(s).join() === was,
    );
    // Half and half, and another size.
    s.resize(720, 960);
    const all = now(s);
    s.setOptions({ upscaler: 'pixels' });
    await until(() => s.upscaler === 'pixels');
    const own = now(s);
    s.setOptions({ upscaler: 'xbr', originalShare: 0.5 });
    await until(() => s.upscaler === 'xbr');
    const half = now(s);
    let left = true;
    let right = true;
    for (let i = 0; i < half.length; i++) {
      const x = (i >> 2) % 720;
      if (x < 360 ? half[i] !== own[i] : half[i] !== all[i]) x < 360 ? (left = false) : (right = false);
    }
    ok('compare: the game\u2019s own pixels left of the line, the look right of it', left && right);
    s.showFrame(f.px.subarray(0, 128 * 128 * 4), 128, 128);
    ok('a game of another size', s.textures.game?.width === 128 && s.gl.getError() === 0);
    s.close();
    // Impossible: no drawing into floats, or no WebGL 2.
    const bare = (hide: 'floats' | 'webgl2', look: UpscalerId): [GamePicture, string[]] => {
      const c = new OffscreenCanvas(480, 640);
      const get = c.getContext.bind(c);
      const heard: string[] = [];
      Object.assign(c, {
        getContext: (k: OffscreenRenderingContextId, o?: object) => {
          if (hide === k) return null;
          const g = get(k, o);
          if (hide === 'floats' && g instanceof WebGL2RenderingContext) {
            const ext: (n: string) => unknown = g.getExtension.bind(g);
            Object.assign(g, { getExtension: (n: string) => (/float/.test(n) ? null : ext(n)) });
          }
          return g;
        },
      });
      const x = openScreen(c, look, (u, w) => heard.push(`${u} ${w}`));
      x.showFrame(f.px, f.w, f.h);
      return [x, heard];
    };
    const [a, ha] = bare('floats', 'artcnn');
    ok(
      'without floats: ScaleFX for the network',
      (await until(() => ha.at(-1) === 'scalefx cannot')) && card(a).gl.getError() === 0,
    );
    a.close();
    const [, hb] = bare('webgl2', 'scalefx');
    ok('without WebGL 2: smooth, and it says so', hb.at(-1) === 'crisp cannot');
    return out;
  };
}, texts);

let bad = 0;
const say = (ok: boolean, text: string) => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'BAD '} ${text}`);
};
for (const look of ['scalefx', 'xbr', 'superxbr', 'omniscale'] as const)
  for (const [n, file] of pictures.entries())
    for (const k of [2, 4, 4.875]) {
      const r = await page.evaluate(([l, n, k]) => apart(l, n, k), [look, n, k] as const);
      say(
        r.off < 0.0005 && !r.error,
        `${look.padEnd(10)}${path.basename(file)} at ${k}: differs by ${r.most} of 255 at most, by more than 8 in ${(r.off * 100).toFixed(4)}%`,
      );
    }
for (const [name, ok] of await page.evaluate(() => behaves())) say(ok, name);
console.log('\nA frame of 240x320 on 1080x1440:');
for (const look of ['pixels', 'lcd', 'crisp', 'xbr', 'omniscale', 'scalefx', 'superxbr', 'artcnn'] as const) {
  const r = await page.evaluate((l) => cost(l), look);
  console.log(`  ${look.padEnd(10)}${r.ms.toFixed(1).padStart(5)} ms ${r.mb.toFixed(1).padStart(5)} MB`);
}
await browser.close();
server.close();
console.log(bad ? `\n${bad} bad` : '\nall well');
process.exit(bad ? 1 : 0);
