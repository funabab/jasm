// Puts game frames on a canvas, drawn large by one of the looks of looks.ts. The work is done by the
// graphics card through WebGL 2, and only when there is a new frame. Nothing is made for a look that
// is not in use. A card too slow for the look somebody chose gets the next lighter one.
import { isNumber } from '../../shared/guards.ts';
import { known } from './upscaler-options.ts';
import type { Look } from './upscaler-options.ts';
import type { Drawing } from '../messages.ts';
import { UPSCALERS, head, CUBIC } from './upscalers.ts';
import type { Pass } from './upscalers.ts';

// What to draw while a look is not possible: its shaders do not compile, or it takes too long.
const LIGHTER: Partial<Record<Look, Look>> = {
  artcnn: 'scalefx',
  superxbr: 'xbr',
  scalefx: 'xbr',
  xbr: 'crisp',
  omniscale: 'crisp',
  lcd: 'pixels',
  crisp: 'pixels',
};
// A look must be done within ROOM of the time between two frames of the game, and within MOST
// milliseconds whatever the game does. One found too slow is tried again after REST, then ever later.
const ROOM = 0.9;
const MOST = 30;
const REST = 60000;

/** What draws the game. */
export interface Screen {
  /** The look on the canvas, and null before there is one. */
  using: Look | null;
  /** Milliseconds a frame takes the graphics card, roughly. */
  cost: number;
  /** Called when a picture is finished. */
  done?: () => void;
  /** Takes a new frame, blue first, and draws it. */
  frame(px: Uint8Array, w: number, h: number): void;
  draw(): void;
  resize(w: number, h: number): void;
  set(o: Drawing): void;
  close(): void;
}
export type Tell = (using: Look, why: '' | 'slow' | 'cannot') => void;
/** What a canvas of the page and one of a worker have in common: a worker does not know the page's. */
interface Canvas {
  width: number;
  height: number;
  getContext(kind: 'webgl2', o: WebGLContextAttributes): WebGL2RenderingContext | null;
  getContext(kind: '2d', o: { alpha: boolean }): Flat | null;
  addEventListener(kind: string, hear: (e: Event) => void): void;
}
type Flat = Pick<OffscreenCanvasRenderingContext2D, 'drawImage' | 'imageSmoothingEnabled'>;

/** Picks a drawing method for the canvas, and answers a GlScreen or a PlainScreen. `tell` hears which
 *  look is on the canvas, and why if it is not the one asked for: `slow` or `cannot`. Its `done`, if
 *  set, is called when a picture is finished. */
export function openScreen(canvas: Canvas, look: Look | undefined, tell?: Tell): Screen {
  look = known(look);
  // Of two graphics cards the frugal one is enough for all but the network.
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: look === 'artcnn' ? 'high-performance' : 'low-power',
  });
  // Safari 16.4 draws in a worker in two dimensions only.
  return gl ? new GlScreen(canvas, gl, look, tell) : new PlainScreen(canvas, look, tell);
}

const CORNER = `#version 300 es
void main() { gl_Position = vec4(float(gl_VertexID & 1) * 4.0 - 1.0, float(gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

interface Texture {
  t: WebGLTexture;
  w: number;
  h: number;
  format: number;
  filter: number;
  f?: WebGLFramebuffer; // where it is the first one drawn into
}
interface Program {
  program: WebGLProgram;
  shader: WebGLShader;
  at?: Record<string, WebGLUniformLocation | null>; // its uniforms, once it is linked
}
/** The passes of a look, and how far they have got. */
interface Stages {
  passes?: Pass[];
  failed?: boolean;
  done?: boolean;
}

function shaderOf(gl: WebGL2RenderingContext, kind: number, code: string): WebGLShader {
  const shader = gl.createShader(kind);
  if (!shader) throw new Error('the graphics card makes no shader');
  gl.shaderSource(shader, code);
  gl.compileShader(shader);
  return shader;
}

class GlScreen implements Screen {
  kind = 'webgl';
  split = 0; // how much of the width, from the left, shows the game's own pixels
  using: Look | null = null; // the look on the canvas
  cost = 0; // milliseconds a frame takes the graphics card, roughly
  pace = 50; // milliseconds between frames of the game
  slow: Partial<Record<Look, { rest: number; until: number }>> = {}; // looks that took too long: until when, and how long the wait was
  done?: () => void;
  private canvas: Canvas;
  private gl: WebGL2RenderingContext;
  private look: Look;
  private tell: Tell | undefined;
  private told = ''; // what `tell` heard last
  private lost = false;
  private closed = false;
  private half = false; // whether it can draw into 16-bit floats
  private parallel: KHR_parallel_shader_compile | null = null;
  private sets: Partial<Record<Look, Stages>> = {};
  private programs = new Map<string, Program>();
  private textures: Record<string, Texture> = {};
  private corner: WebGLShader;
  private w = 0; // the size of the game's picture
  private h = 0;
  private kept: [px: Uint8Array, w: number, h: number] | null = null; // the last frame
  private came: number | null = null; // when that was
  private drawn: string | null = null; // the look and size the last frame was worked out for
  private fence: WebGLSync | null = null;
  private times: number[] = [];
  private waiting: ReturnType<typeof setTimeout> | null = null;
  constructor(canvas: Canvas, gl: WebGL2RenderingContext, look: Look, tell: Tell | undefined) {
    this.canvas = canvas;
    this.gl = gl;
    this.look = look;
    this.tell = tell;
    this.corner = shaderOf(gl, gl.VERTEX_SHADER, CORNER);
    this.begin();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.closed) return;
      this.lost = false;
      this.corner = shaderOf(gl, gl.VERTEX_SHADER, CORNER);
      this.begin();
      if (this.kept) this.frame(...this.kept);
    });
  }
  private begin() {
    const { gl } = this;
    // Either extension allows drawing into 16-bit floats.
    this.half = !!(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.sets = {};
    this.programs = new Map();
    this.textures = {};
    this.w = 0;
    this.drawn = this.fence = this.using = null;
    this.times = [];
    this.ready('pixels');
    this.ready(this.look);
  }
  close() {
    this.closed = this.lost = true;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  set(o: Drawing) {
    if ('split' in o) this.split = o.split ?? 0;
    const look = 'look' in o ? known(o.look) : this.look;
    if (look !== this.look) {
      this.look = look;
      this.slow = {};
    }
    this.draw();
  }
  resize(w: number, h: number) {
    if (w === this.canvas.width && h === this.canvas.height) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.slow = {};
    this.times = [];
    this.draw();
  }
  frame(px: Uint8Array, w: number, h: number) {
    this.kept = [px, w, h];
    // A slow average, so that one pause in the game does not count.
    const now = performance.now();
    const gap = Math.min(now - (this.came ?? now), 100);
    this.came = now;
    if (gap) this.pace += (gap - this.pace) * 0.03;
    if (this.lost) return;
    const { gl } = this;
    let game = this.textures.game;
    if (!game || this.w !== w || this.h !== h) {
      for (const n in this.textures) this.drop(n);
      this.w = w;
      this.h = h;
      this.slow = {};
      this.times = [];
      game = this.texture('game', w, h, gl.RGBA8, gl.LINEAR);
    }
    gl.bindTexture(gl.TEXTURE_2D, game.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    this.drawn = null;
    this.draw(true);
  }

  private texture(name: string, w: number, h: number, format: number, filter: number): Texture {
    const { gl } = this;
    const was = this.textures[name];
    if (was?.w === w && was.h === h && was.format === format && was.filter === filter) return was;
    this.drop(name);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const how: [number, number][] = [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, filter],
      [gl.TEXTURE_MAG_FILTER, filter],
    ];
    for (const [k, v] of how) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    return (this.textures[name] = { t, w, h, format, filter });
  }
  private drop(name: string) {
    const { gl } = this;
    const t = this.textures[name];
    if (!t) return;
    if (t.f) gl.deleteFramebuffer(t.f);
    gl.deleteTexture(t.t);
    delete this.textures[name];
  }

  /** The passes of a look, once its shaders are ready: null while they are not, false if they never will be. */
  private ready(look: Look): Pass[] | null | false {
    const { gl } = this;
    let s = this.sets[look];
    if (!s) {
      const made: Stages = { passes: UPSCALERS[look] };
      s = this.sets[look] = made;
      if (made.passes) this.build(made.passes);
      else if (this.half)
        import('./artcnn.ts').then(
          (m) => {
            if (this.sets[look] !== made) return;
            made.passes = m.default({ head, CUBIC });
            this.build(made.passes);
            this.draw();
          },
          (e) => {
            made.failed = true;
            console.warn('ArtCNN did not load:', e);
            this.draw();
          },
        );
      else s.failed = true;
    }
    if (s.failed) return false;
    if (!s.passes) return null;
    if (s.done) return s.passes;
    const all = [...new Set(s.passes.flatMap((p) => this.programs.get(p.code) ?? []))];
    const { parallel } = this;
    if (parallel && !all.every((p) => gl.getProgramParameter(p.program, parallel.COMPLETION_STATUS_KHR))) return null;
    for (const p of all) {
      if (p.at) continue;
      if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) {
        if (!gl.isContextLost()) {
          s.failed = true;
          console.warn(
            `${look} does not work on this graphics card:`,
            gl.getShaderInfoLog(p.shader) || gl.getProgramInfoLog(p.program),
          );
        }
        return false;
      }
      const at: Program['at'] = (p.at = {});
      const count: unknown = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS);
      for (let i = isNumber(count) ? count : 0; i--;) {
        const name = gl.getActiveUniform(p.program, i)?.name;
        if (name) at[name] = gl.getUniformLocation(p.program, name);
      }
    }
    s.done = true;
    return s.passes;
  }
  /** Hands a look's shaders to the driver, which may work on them while the game goes on. */
  private build(passes: Pass[]) {
    const { gl } = this;
    for (const { code } of passes)
      if (!this.programs.has(code)) {
        const program = gl.createProgram();
        const shader = shaderOf(gl, gl.FRAGMENT_SHADER, code);
        gl.attachShader(program, this.corner);
        gl.attachShader(program, shader);
        gl.linkProgram(program);
        this.programs.set(code, { program, shader });
      }
    for (const p of passes)
      if (p.data) {
        gl.bindBuffer(gl.UNIFORM_BUFFER, (p.buffer = gl.createBuffer()));
        gl.bufferData(gl.UNIFORM_BUFFER, p.data, gl.STATIC_DRAW);
      }
  }

  /** The look to draw now, its passes, and whether that is settled: the one chosen, or a lighter one
   *  while that is too slow or impossible. */
  private pick(): [look: Look, passes: Pass[] | null | false, settled: boolean] {
    const now = performance.now();
    let look = this.look;
    for (;;) {
      const passes = (this.slow[look]?.until ?? 0) > now ? false : this.ready(look);
      if (passes) return [look, passes, true];
      if (passes === null) {
        // Until it is ready the picture stays as it was, or is plain.
        const plain = this.using && this.sets[this.using]?.done ? this.using : 'pixels';
        return [plain, this.ready(plain), false];
      }
      const lighter = LIGHTER[look];
      if (!lighter) return [look, null, true];
      look = lighter;
    }
  }
  /** Draws again shortly, when the driver may have got further. */
  private soon() {
    if (this.waiting) return;
    this.waiting = setTimeout(() => {
      this.waiting = null;
      this.draw();
    }, 16);
  }
  draw(fresh = false) {
    const {
      gl,
      canvas: { width: W, height: H },
    } = this;
    if (!this.w || !W || this.lost) return;
    const [look, passes, settled] = this.pick();
    if (!settled) this.soon();
    if (!passes) return;
    if (look !== this.using) {
      const keep = new Set(passes.flatMap((p) => p.to ?? []));
      for (const n in this.textures) if (n !== 'game' && !keep.has(n)) this.drop(n);
      this.using = look;
      this.times = [];
      this.cost = 0;
    }
    const why = look === this.look ? '' : this.slow[this.look] ? 'slow' : 'cannot';
    if (settled && this.told !== look + why) {
      this.told = look + why;
      this.tell?.(look, why);
    }
    const k = Math.min(W / this.w, H / this.h);
    const state = `${look} ${W} ${H}`;
    // What was worked out for this frame still holds when only the split has moved.
    const again = this.drawn === state;
    for (const p of passes) if ((!p.when || p.when(k)) && !(again && p.to)) this.pass(p);
    this.drawn = state;
    if (this.split > 0) {
      const own = this.ready('pixels');
      if (own && own[0]) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, Math.round(W * this.split), H);
        this.pass(own[0]);
        gl.disable(gl.SCISSOR_TEST);
      } else this.soon();
    }
    if (fresh) this.time();
    this.done?.();
  }
  private pass({ code, in: from, to, at, half, buffer }: Pass) {
    const { gl } = this;
    const made = this.programs.get(code);
    if (!made?.at) return; // only passes that are ready come here
    const { program, at: u } = made;
    let w = this.canvas.width;
    let h = this.canvas.height;
    if (to) {
      w = this.w * at;
      h = this.h * at;
      const all = to.map((n) =>
        this.texture(n, w, h, half && this.half ? gl.RGBA16F : gl.RGBA8, at > 1 ? gl.LINEAR : gl.NEAREST),
      );
      const first = all[0];
      if (!first) return;
      if (!first.f) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, (first.f = gl.createFramebuffer()));
        all.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.t, 0));
        gl.drawBuffers(all.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      } else gl.bindFramebuffer(gl.FRAMEBUFFER, first.f);
      // Nothing of the old picture is needed, which saves a phone from loading it.
      gl.invalidateFramebuffer(
        gl.FRAMEBUFFER,
        all.map((_, i) => gl.COLOR_ATTACHMENT0 + i),
      );
    } else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(program);
    if (buffer) gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer);
    if (u.src) gl.uniform2f(u.src, this.w, this.h);
    if (u.dst) gl.uniform2f(u.dst, this.canvas.width, this.canvas.height);
    let unit = 0;
    for (const [name, texture] of Object.entries(from)) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[texture]?.t ?? null);
      gl.uniform1i(u[name] ?? null, unit++);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Watches how long the graphics card is busy with a frame, and gives up on a look that is too slow. */
  private time() {
    const { gl, using } = this;
    if (this.fence || !using || using === 'pixels') return;
    const fence = (this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
    const from = performance.now();
    gl.flush();
    if (!fence) return; // the graphics card is being reset
    const look = () => {
      if (this.fence !== fence || this.lost) return;
      const took = performance.now() - from;
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && took < 1000) {
        setTimeout(look, 1);
        return;
      }
      gl.deleteSync(fence);
      this.fence = null;
      if (this.using !== using) return;
      // The first pictures of a look include its preparation. After that the middle one of seven
      // counts, so that something else on the graphics card for a moment does not.
      if (this.times.push(took) < 10) return;
      if (this.times.length > 10) this.times.splice(3, 1);
      this.cost = this.times.slice(3).sort((a, b) => a - b)[3] ?? 0;
      if (this.cost > Math.min(MOST, this.pace * ROOM) && LIGHTER[using]) {
        const rest = (this.slow[using]?.rest ?? REST / 4) * 4;
        this.slow[using] = { rest, until: performance.now() + rest };
        this.drawn = null;
        this.draw();
      }
    };
    setTimeout(look, 1);
  }
}

interface Sheet {
  canvas: OffscreenCanvas;
  g: OffscreenCanvasRenderingContext2D;
}
function sheet(w: number, h: number, o?: { alpha: boolean }): Sheet {
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d', o);
  if (!g) throw new Error('there is no room for another canvas');
  return { canvas, g };
}

/** Without WebGL 2: whole squares, or evened out. */
class PlainScreen implements Screen {
  kind = '2d';
  using: Look = 'crisp';
  cost = 0;
  done?: () => void;
  private canvas: Canvas;
  private g: Flat;
  private tell: Tell | undefined;
  private game: (Sheet & { image: ImageData; w: number; h: number }) | null = null; // the last frame
  private mid: Sheet | null = null; // the same in whole squares
  constructor(canvas: Canvas, look: Look, tell: Tell | undefined) {
    this.tell = tell;
    this.canvas = canvas;
    const g = canvas.getContext('2d', { alpha: false });
    if (!g) throw new Error('the canvas cannot be drawn on');
    this.g = g;
    this.set({ look });
  }
  set(o: Drawing) {
    if ('look' in o) {
      this.using = o.look === 'pixels' ? 'pixels' : 'crisp';
      this.tell?.(this.using, known(o.look) === this.using ? '' : 'cannot');
    }
    this.draw();
  }
  close() {}
  resize(w: number, h: number) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.draw();
  }
  frame(px: Uint8Array, w: number, h: number) {
    let { game } = this;
    if (game?.w !== w || game.h !== h) this.game = game = { ...sheet(w, h), image: new ImageData(w, h), w, h };
    const d = game.image.data;
    for (let i = 0; i < px.length; i += 4) {
      d[i] = px[i + 2]!;
      d[i + 1] = px[i + 1]!;
      d[i + 2] = px[i]!;
      d[i + 3] = 255;
    }
    game.g.putImageData(game.image, 0, 0);
    this.draw();
  }
  draw() {
    const { game } = this;
    if (!game || !this.canvas.width) return;
    const { width: W, height: H } = this.canvas;
    const k = Math.ceil(W / game.w);
    const soft = this.using !== 'pixels';
    let from = game.canvas;
    // Whole-number squares first, then smoothed down to size: texel edges stay one pixel wide.
    if (soft && k > 1 && k < 9) {
      const w = game.w * k;
      const h = game.h * k;
      let { mid } = this;
      if (mid?.canvas.width !== w || mid.canvas.height !== h) {
        this.mid = mid = sheet(w, h, { alpha: false });
        mid.g.imageSmoothingEnabled = false;
      }
      mid.g.drawImage(game.canvas, 0, 0, w, h);
      from = mid.canvas;
    }
    this.g.imageSmoothingEnabled = soft;
    this.g.drawImage(from, 0, 0, W, H);
    this.done?.();
  }
}
