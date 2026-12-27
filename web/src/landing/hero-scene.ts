// The first picture, alive. The layers hold only tones of grey; every frame the light is worked out
// first (sun, water, wind, the pointer) and then the whole picture is turned into dots
// on one fixed grid, so the pattern itself moves when the light does. One dot is a whole number of
// screen pixels. Without WebGL the finished picture stands there instead.
import day from './art/day.webp?url';
import still from './art/day.png?url';
import { reducedMotion } from '../shared/media-queries.ts';
const W = 880;
const H = 330;
const STOP = 590;
const TABLE = {
  rows: 743,
  sky: [0, 0, 330],
  hills: [330, 243, 17],
  sea: [347, 260, 70],
  stop: [417, 187, 143],
  front: [560, 147, 183],
} as const;
const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
const FRAG = `precision highp float;
uniform sampler2D art; uniform float rows, t, born, lift, held; uniform vec2 size, origin, lean;
uniform vec3 ground, sky, hills, sea, stop, front, wake[8], ring;
const vec2 SUN = vec2(597., 216.);
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
vec3 look(vec3 l, vec2 q){ // tone, red, there
  if (l.z < 1. || q.y < l.y || q.y >= l.y + l.z || q.x < 0. || q.x >= ${W}.) return vec3(0);
  vec4 c = texture2D(art, vec2((q.x + .5) / ${W}., (q.y - l.y + l.x + .5) / rows)); return c.rbg; }
float cell(vec2 a){ return a.x == a.y ? a.x : a.x > a.y ? 2. : 3.; }
float bayer(vec2 p){ return (cell(mod(p, 2.)) * 16. + cell(mod(floor(p / 2.), 2.)) * 4. + cell(mod(floor(p / 4.), 2.)) + .5) / 64.; }
// Nine greys: the section's own ground, and up to the brightest light. Silhouettes go below the ground.
vec3 grey(float i){ return i < .5 ? ground : vec3(i < 1.5 ? 44. : i < 2.5 ? 64. : i < 3.5 ? 88. : i < 4.5 ? 116. : i < 5.5 ? 146. : i < 6.5 ? 178. : i < 7.5 ? 208. : 236.) / 255.; }
vec3 deep(float i){ return vec3(i < .5 ? 10. : i < 1.5 ? 22. : i < 2.5 ? 38. : i < 3.5 ? 62. : i < 4.5 ? 90. : i < 5.5 ? 124. : i < 6.5 ? 164. : i < 7.5 ? 204. : 236.) / 255.; }
vec2 shift(float d){ return vec2(floor(lean.x * d * 5. + .5), floor(-lift * (1. - d) + .5)); }
void main(){
  vec2 p = vec2(floor(gl_FragCoord.x), size.y - 1. - floor(gl_FragCoord.y)), q = p + origin;
  float v = 0., red = 0., lit = 1., done = 0., dark = 0.; vec3 c; vec2 s;
  // Wind: tall things lean by a dot or two, the more the higher they stand.
  float gust = sin(t * .8 + q.x * .012) + .5 * sin(t * 1.9 + q.x * .05), high = clamp((318. - q.y) / 150., 0., 1.);
  s = q + shift(1.35); s.x += floor(gust * high * 2.6 + .5); c = look(front, s); if (c.z > .5) { v = c.x; done = dark = 1.; lit = .35; }
  if (done < .5) { s = q + shift(1.); c = look(stop, s); if (c.z > .5) { v = c.x; done = dark = 1.; } }
  float water = 0.;
  if (done < .5) { s = q + shift(.35); vec2 w = s; w.x += floor(sin(t * .7 + s.y * 1.7) * 2.2); c = look(sea, w);
    if (c.z > .5) { v = c.x * (.55 + .9 * noise(vec2(s.x * .16 - t * .5, s.y * .9 + t * .8))); done = 1.; water = 1.; } }
  if (done < .5) { s = q + shift(.22); s.y = min(s.y, hills.y + hills.z - 1.); c = look(hills, s); if (c.z > .5) { v = c.x; done = 1.; } }
  // While a file is held over the page the sun is the place for it: higher, twice as large, and light runs in to it.
  // On a narrow window the words are close above, so it grows less.
  float room = step(300., size.x), rise = (1. - born) * 44. - held * (6. + room * 28.), wide = 56. + held * (10. + room * 42.);
  if (done < .5) {
    s = q + shift(.1); vec2 m = s; m.x += floor(sin(t * .045) * 7. + .5); c = look(sky, vec2(clamp(m.x, 0., ${W - 1}.), max(s.y, 0.))); v = c.x;
    { v *= 1. + .06 * sin(t * .5); vec2 u = q + shift(.14); if (length(u - SUN - vec2(0., rise)) < wide) { red = 1.; v = .72 + .3 * smoothstep(46., -30., u.y - SUN.y - rise); } } }
  { float d = length(floor((q - SUN - vec2(0., rise)) / 4.) * 4.) - wide; v *= 1. - .62 * held * (1. - red) * lit; if (d > 0. && dark < .5) v += held * .55 * smoothstep(.72, 1., fract(d / 44. + t * .9)) * clamp(1. - d / (44. + room * 76.), 0., 1.) * step(red, .5); }
  // The phone lights a face, a little unsteadily.
  vec2 o = q + shift(1.);
  { float d = length((o - vec2(590., 249.)) * vec2(1., 1.1)); v += .2 * exp(-d * d / 90.) * (.75 + .25 * noise(vec2(t * 7., 3.))) * step(red, .5); }
  // The pointer is a lamp made of large squares in four strengths. A press sends out a ring.
  vec2 sq = floor(p / 4.) * 4. + 2.;
  float lamp = 0.; for (int i = 0; i < 8; i++) { vec2 d = sq - wake[i].xy; lamp += wake[i].z * exp(-dot(d, d) / 420.); }
  lamp = floor(min(lamp, 1.2) * 4. + .5) / 4.;
  float r = length(sq - ring.xy) - ring.z * 170.; lamp += ring.z < 1. ? exp(-r * r / 40.) * (1. - ring.z) * 1.1 : 0.;
  v += lamp * (.1 + v * .55 + water * .16) * lit;
  // It all comes up out of the dark from the sun outwards, and goes back into it on leaving.
  float far = length((q - SUN) * vec2(.8, 1.)); far = floor(far / 8.) * 8.; float come = floor(clamp((born * 560. - far) / 170., 0., 1.) * 5. + .5) / 5.; v *= come;
  if (red > .5 && born * 560. < far + 60.) { v *= .9; }
  v -= max(0., lift / 330.) * .5;
  float b = bayer(p), n = clamp(floor(clamp(v, 0., 1.) * 8. + b), 0., 8.); vec3 rgb = dark > .5 ? mix(ground, deep(n), step(.1, come)) : grey(n);
  if (red > .5) { float k = clamp(floor(clamp(v, 0., 1.) * 3.4 + b), 0., 3.); rgb = k < .5 ? ground : k < 1.5 ? vec3(74., 37., 35.) / 255. : k < 2.5 ? vec3(140., 68., 64.) / 255. : vec3(190., 92., 86.) / 255.; }
  gl_FragColor = vec4(rgb, 1.);
}`;

interface Spot {
  clientX: number;
  clientY: number;
}
type Uniform = WebGLUniformLocation | null;
/** What it is drawn with, once the shader is there. */
interface Lit {
  gl: WebGLRenderingContext;
  u: Record<'t' | 'born' | 'lift' | 'held' | 'size' | 'origin' | 'lean' | 'ground' | 'wake' | 'ring', Uniform>;
}

class Scene {
  private el: HTMLElement;
  private host: HTMLElement;
  private canvas = document.createElement('canvas');
  private ready: Lit | null = null;
  private flat = false;
  private seen = false;
  private frame = 0;
  private last = 0;
  private start = 0;
  private tick = -1;
  private at = 0;
  private px = 0;
  private tx = 0;
  private held = 0;
  private goal = 0;
  private wake = new Float32Array(24);
  private turn = 0;
  private ring: [x: number, y: number, age: number] = [0, 0, 1];
  private ringAt = -1e9;
  private width = 0;
  private k = 1;
  private ox = 0;
  private oy = 0;
  constructor(el: HTMLElement) {
    if (!el.parentElement) throw new Error('the picture stands nowhere');
    this.el = el;
    this.host = el.parentElement;
    this.host.addEventListener('pointermove', (e) => this.point(e), { passive: true });
    this.host.addEventListener('pointerdown', (e) => {
      if (!(e.target instanceof Element && e.target.closest('a,button'))) this.press(e);
    });
    new IntersectionObserver(([e]) => {
      this.seen = e?.isIntersecting ?? false;
      if (this.seen) this.wakeUp();
    }).observe(this.host);
    const coarse = matchMedia('(pointer: coarse)').matches;
    new ResizeObserver(() => {
      if (!coarse || innerWidth !== this.width) this.fit();
    }).observe(this.host);
  }
  async load(): Promise<void> {
    const img = new Image();
    img.src = day;
    try {
      const gl = this.canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
      if (!gl) throw new Error('no WebGL');
      await img.decode();
      const make = (type: number, src: string) => {
        const s = gl.createShader(type);
        if (!s) throw new Error('no shader');
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, make(gl.VERTEX_SHADER, VERT));
      gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAG));
      gl.bindAttribLocation(p, 0, 'a');
      gl.linkProgram(p);
      // The shader is built beside the page, not while the page waits.
      const side = gl.getExtension('KHR_parallel_shader_compile');
      while (side && !gl.isContextLost() && !gl.getProgramParameter(p, side.COMPLETION_STATUS_KHR))
        await new Promise((ok) => setTimeout(ok, 30));
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'no shader');
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
        [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ] as const)
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      const at = (n: string) => gl.getUniformLocation(p, n);
      gl.uniform1f(at('rows'), TABLE.rows);
      for (const n of ['sky', 'hills', 'sea', 'stop', 'front'] as const) {
        const [from, top, high] = TABLE[n];
        gl.uniform3f(at(n), from, top, high);
      }
      this.canvas.addEventListener('webglcontextlost', () => this.still());
      this.el.append(this.canvas);
      this.ready = {
        gl,
        u: {
          t: at('t'),
          born: at('born'),
          lift: at('lift'),
          held: at('held'),
          size: at('size'),
          origin: at('origin'),
          lean: at('lean'),
          ground: at('ground'),
          wake: at('wake'),
          ring: at('ring'),
        },
      };
    } catch {
      this.still();
    }
    this.fit();
  }
  /** A file is held over the page, or no more. */
  hold(on: boolean): void {
    this.goal = on ? 1 : 0;
    this.wakeUp();
  }
  /** A ring of light from where something was let go. */
  press(e: Spot): void {
    if (reducedMotion.matches || !this.ready) return;
    const r = this.canvas.getBoundingClientRect();
    this.ring = [(e.clientX - r.left) / this.k, (e.clientY - r.top) / this.k, 0];
    this.ringAt = performance.now();
  }
  private still(): void {
    this.ready = null;
    this.flat = true;
    this.canvas.remove();
    this.fit();
  }
  /** One dot is a whole number of screen pixels, the stop keeps its place, the picture covers the window. */
  private fit(): void {
    const dpr = devicePixelRatio || 1;
    const vw = this.host.clientWidth;
    const vh = this.host.clientHeight;
    const narrow = vw < 700;
    const at = narrow ? 0.5 : 0.68;
    this.width = innerWidth;
    const wish = narrow ? Math.min(vw / 200, vh / 410) : vh / 430;
    const cover = Math.max((vw * at) / STOP, (vw * (1 - at)) / (W - STOP));
    const k = (this.k = Math.max(Math.round(wish * dpr), Math.ceil(cover * dpr)) / dpr);
    const cols = Math.ceil(vw / k);
    const rows = Math.ceil(vh / k);
    this.ox = Math.round(STOP - (vw * at) / k);
    this.oy = H - rows;
    if (this.flat) {
      Object.assign(this.el.style, {
        background: `url(${still}) ${-this.ox * k}px 100% / ${W * k}px ${H * k}px no-repeat`,
      });
      return;
    }
    if (!this.ready) return;
    const { gl, u } = this.ready;
    this.canvas.width = cols;
    this.canvas.height = rows;
    Object.assign(this.canvas.style, { width: `${cols * k}px`, height: `${rows * k}px` });
    gl.viewport(0, 0, cols, rows);
    gl.uniform2f(u.size, cols, rows);
    gl.uniform2f(u.origin, this.ox, this.oy);
    const [r = 0, g = 0, b = 0] = getComputedStyle(this.host).backgroundColor.match(/\d+/g)?.map(Number) ?? [];
    gl.uniform3f(u.ground, r / 255, g / 255, b / 255);
    this.wakeUp();
  }
  point(e: Spot & { pointerType: string }): void {
    if (e.pointerType !== 'mouse' || reducedMotion.matches || !this.ready) return;
    this.tx = (e.clientX / innerWidth) * 2 - 1;
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / this.k;
    const y = (e.clientY - r.top) / this.k;
    const i = this.turn * 3;
    if (Math.hypot(x - this.wake[i]!, y - this.wake[i + 1]!) > 9 || this.wake[i + 2]! < 0.3)
      this.turn = (this.turn + 1) % 8;
    this.wake.set([x, y, 1], this.turn * 3);
    this.wakeUp();
  }
  wakeUp(): void {
    if (!this.frame && this.ready) this.frame = requestAnimationFrame((t) => this.draw(t));
  }
  private draw(now: number): void {
    this.frame = 0;
    if (!this.seen || !this.ready || document.hidden) return;
    const top = this.host.getBoundingClientRect().top;
    const calm = reducedMotion.matches;
    const dt = Math.min(100, now - (this.last || now));
    // Thirty pictures a second are enough for water and wind.
    if (this.last && dt < 30 && !calm) {
      this.wakeUp();
      return;
    }
    // Everything in it moves in twelve steps a second; only scrolling is followed at once.
    const tick = Math.floor(now / 83);
    const at = Math.round(top);
    if (!calm && tick === this.tick && at === this.at) {
      this.wakeUp();
      return;
    }
    const ticks = tick !== this.tick;
    this.tick = tick;
    this.at = at;
    this.last = now;
    if (!this.start) this.start = now;
    const { gl, u } = this.ready;
    const born = calm ? 1 : this.start ? Math.min(1, (now - this.start) / 1000) : 0;
    if (calm) this.held = this.goal;
    else if (ticks)
      this.held = Math.abs(this.goal - this.held) < 0.02 ? this.goal : this.held + (this.goal - this.held) * 0.34;
    if (ticks) {
      this.px += (this.tx - this.px) * 0.3;
      for (let i = 0; i < 8; i++) this.wake[i * 3 + 2]! *= i === this.turn ? 0.96 : 0.7;
    }
    this.ring[2] = Math.min(1, (now - this.ringAt) / 1300);
    gl.uniform1f(u.t, calm ? 0 : (tick * 83) / 1000);
    gl.uniform1f(u.born, 1 - (1 - born) ** 2.4);
    gl.uniform1f(u.lift, calm ? 0 : (Math.max(0, -top) / this.k) * 0.3);
    gl.uniform2f(u.lean, calm ? 0 : -this.px, 0);
    gl.uniform1f(u.held, this.held);
    gl.uniform3fv(u.wake, this.wake);
    gl.uniform3f(u.ring, ...this.ring);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!calm) this.wakeUp();
  }
}
export type { Scene };
export function start(el: HTMLElement): Scene {
  const s = new Scene(el);
  void s.load();
  addEventListener('scroll', () => s.wakeUp(), { passive: true });
  reducedMotion.addEventListener('change', () => s.wakeUp());
  document.addEventListener('visibilitychange', () => s.wakeUp());
  return s;
}
