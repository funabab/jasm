// Puts game frames on a canvas, drawn large by one of the looks of looks.js. The work is done by the
// graphics card through WebGL 2, and only when there is a new frame. Nothing is made for a look that
// is not in use. A card too slow for the look somebody chose gets the next lighter one.
import { known } from './looks.js';
import { UPSCALERS, head, CUBIC } from './upscalers.js';

// What to draw while a look is not possible: its shaders do not compile, or it takes too long.
const LIGHTER = {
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

/** Picks a drawing method for the canvas, and answers a GlScreen or a PlainScreen. `tell` hears which
 *  look is on the canvas, and why if it is not the one asked for: `slow` or `cannot`. Its `done`, if
 *  set, is called when a picture is finished. */
export function openScreen(canvas, look, tell) {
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

class GlScreen {
  kind = 'webgl';
  split = 0; // how much of the width, from the left, shows the game's own pixels
  using = null; // the look on the canvas
  cost = 0; // milliseconds a frame takes the graphics card, roughly
  pace = 50; // milliseconds between frames of the game
  slow = {}; // looks that took too long: until when, and how long the wait was
  constructor(canvas, gl, look, tell) {
    Object.assign(this, { canvas, gl, look, tell });
    this.begin();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.closed) return;
      this.lost = false;
      this.begin();
      if (this.kept) this.frame(...this.kept);
    });
  }
  begin() {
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
    gl.shaderSource((this.corner = gl.createShader(gl.VERTEX_SHADER)), CORNER);
    gl.compileShader(this.corner);
    this.ready('pixels');
    this.ready(this.look);
  }
  close() {
    this.closed = this.lost = true;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  set(o) {
    if ('split' in o) this.split = o.split;
    if ('look' in o && (o.look = known(o.look)) !== this.look) {
      this.look = o.look;
      this.slow = {};
    }
    this.draw();
  }
  resize(w, h) {
    if (w === this.canvas.width && h === this.canvas.height) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.slow = {};
    this.times = [];
    this.draw();
  }
  frame(px, w, h) {
    this.kept = [px, w, h];
    // A slow average, so that one pause in the game does not count.
    const now = performance.now();
    const gap = Math.min(now - (this.came ?? now), 100);
    this.came = now;
    if (gap) this.pace += (gap - this.pace) * 0.03;
    if (this.lost) return;
    const { gl } = this;
    if (this.w !== w || this.h !== h) {
      for (const n in this.textures) this.drop(n);
      this.w = w;
      this.h = h;
      this.slow = {};
      this.times = [];
      this.texture('game', w, h, gl.RGBA8, gl.LINEAR);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.textures.game.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    this.drawn = null;
    this.draw(true);
  }

  texture(name, w, h, format, filter) {
    const { gl } = this;
    const was = this.textures[name];
    if (was?.w === w && was.h === h && was.format === format && was.filter === filter) return was;
    this.drop(name);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, filter],
      [gl.TEXTURE_MAG_FILTER, filter],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    return (this.textures[name] = { t, w, h, format, filter });
  }
  drop(name) {
    const { gl } = this;
    const t = this.textures[name];
    if (!t) return;
    if (t.f) gl.deleteFramebuffer(t.f);
    gl.deleteTexture(t.t);
    delete this.textures[name];
  }

  /** The passes of a look, once its shaders are ready: null while they are not, false if they never will be. */
  ready(look) {
    const { gl } = this;
    let s = this.sets[look];
    if (!s) {
      s = this.sets[look] = { passes: UPSCALERS[look] };
      if (s.passes) this.build(s);
      else if (this.half)
        import('./artcnn.js').then(
          (m) => {
            if (this.sets[look] !== s) return;
            s.passes = m.default({ head, CUBIC });
            this.build(s);
            this.draw();
          },
          (e) => {
            s.failed = true;
            console.warn('ArtCNN did not load:', e);
            this.draw();
          },
        );
      else s.failed = true;
    }
    if (s.failed) return false;
    if (s.done) return s.passes;
    if (!s.passes) return null;
    const all = [...new Set(s.passes.map((p) => this.programs.get(p.code)))];
    if (this.parallel && !all.every((p) => gl.getProgramParameter(p.program, this.parallel.COMPLETION_STATUS_KHR)))
      return null;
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
      p.at = {};
      for (let i = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i--;) {
        const { name } = gl.getActiveUniform(p.program, i);
        p.at[name] = gl.getUniformLocation(p.program, name);
      }
    }
    s.done = true;
    return s.passes;
  }
  /** Hands a look's shaders to the driver, which may work on them while the game goes on. */
  build({ passes }) {
    const { gl } = this;
    for (const { code } of passes)
      if (!this.programs.has(code)) {
        const program = gl.createProgram();
        const shader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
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
  pick() {
    const now = performance.now();
    let look = this.look;
    for (; ; look = LIGHTER[look]) {
      if (this.slow[look]?.until > now) continue;
      const passes = this.ready(look);
      if (passes) return [look, passes, true];
      if (passes === null) {
        // Until it is ready the picture stays as it was, or is plain.
        const plain = this.using && this.sets[this.using]?.done ? this.using : 'pixels';
        return [plain, this.ready(plain), false];
      }
      if (!LIGHTER[look]) return [look, null, true];
    }
  }
  /** Draws again shortly, when the driver may have got further. */
  soon() {
    this.waiting ??= setTimeout(() => {
      this.waiting = null;
      this.draw();
    }, 16);
  }
  draw(fresh) {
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
      if (own) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, Math.round(W * this.split), H);
        this.pass(own[0]);
        gl.disable(gl.SCISSOR_TEST);
      } else this.soon();
    }
    if (fresh) this.time();
    this.done?.();
  }
  pass({ code, in: from, to, at, half, buffer }) {
    const { gl } = this;
    const { program, at: u } = this.programs.get(code);
    let w = this.canvas.width;
    let h = this.canvas.height;
    if (to) {
      w = this.w * at;
      h = this.h * at;
      const all = to.map((n) =>
        this.texture(n, w, h, half && this.half ? gl.RGBA16F : gl.RGBA8, at > 1 ? gl.LINEAR : gl.NEAREST),
      );
      const first = all[0];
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
    for (const name in from) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[from[name]].t);
      gl.uniform1i(u[name], unit++);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Watches how long the graphics card is busy with a frame, and gives up on a look that is too slow. */
  time() {
    if (this.fence || this.using === 'pixels') return;
    const { gl, using } = this;
    const fence = (this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
    const from = performance.now();
    gl.flush();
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
      this.cost = this.times.slice(3).sort((a, b) => a - b)[3];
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

/** Without WebGL 2: whole squares, or evened out. */
class PlainScreen {
  kind = '2d';
  constructor(canvas, look, tell) {
    this.tell = tell;
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false });
    this.set({ look });
  }
  set(o) {
    if ('look' in o) {
      this.using = o.look === 'pixels' ? 'pixels' : 'crisp';
      this.tell?.(this.using, known(o.look) === this.using ? '' : 'cannot');
    }
    this.draw();
  }
  close() {}
  resize(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.draw();
  }
  frame(px, w, h) {
    this.kept = [px, w, h];
    if (this.w !== w || this.h !== h) {
      this.small = new OffscreenCanvas(w, h);
      this.sg = this.small.getContext('2d');
      this.image = new ImageData(w, h);
      this.w = w;
      this.h = h;
    }
    const d = this.image.data;
    for (let i = 0; i < px.length; i += 4) {
      d[i] = px[i + 2];
      d[i + 1] = px[i + 1];
      d[i + 2] = px[i];
      d[i + 3] = 255;
    }
    this.sg.putImageData(this.image, 0, 0);
    this.draw();
  }
  draw() {
    if (!this.small || !this.canvas.width) return;
    const { width: W, height: H } = this.canvas;
    const k = Math.ceil(W / this.w);
    const soft = this.using !== 'pixels';
    let from = this.small;
    // Whole-number squares first, then smoothed down to size: texel edges stay one pixel wide.
    if (soft && k > 1 && k < 9) {
      if (this.mid?.width !== this.w * k || this.mid.height !== this.h * k) {
        this.mid = new OffscreenCanvas(this.w * k, this.h * k);
        this.mg = this.mid.getContext('2d', { alpha: false });
        this.mg.imageSmoothingEnabled = false;
      }
      this.mg.drawImage(this.small, 0, 0, this.w * k, this.h * k);
      from = this.mid;
    }
    this.g.imageSmoothingEnabled = soft;
    this.g.drawImage(from, 0, 0, W, H);
    this.done?.();
  }
}
