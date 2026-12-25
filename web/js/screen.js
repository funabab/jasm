// Puts game frames on a canvas. With WebGPU a small neural network redraws each 240x320 frame at
// four times the size, adding the texture the phone had no room for. The other looks need no more
// than WebGL, which on a phone costs a third less processor time than WebGPU to show the same.

const LOOKS = { detail: 0, crisp: 1, pixels: 2, lcd: 3 };

async function graphics() {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return null;
  const half = adapter.features.has('shader-f16');
  return { half, device: await adapter.requestDevice({ requiredFeatures: half ? ['shader-f16'] : [] }) };
}
/** Picks a drawing method for the canvas and the look, and answers a Screen, a GlScreen or a PlainScreen. */
export async function openScreen(canvas, models, look = 'detail') {
  if (look === 'detail') try {
    const g = await graphics();
    if (g) return new Screen(canvas, g, models);
  } catch (e) { console.warn('WebGPU is not usable here:', e); }
  // Safari 16.4 draws in a worker in two dimensions only.
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  return gl ? new GlScreen(canvas, gl) : new PlainScreen(canvas);
}

/** WebGL 2: all looks but the network's. */
class GlScreen {
  kind = 'webgl';
  look = 'crisp';
  split = 0;
  constructor(canvas, gl) {
    this.canvas = canvas; this.gl = gl;
    this.begin();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.begin(); if (this.kept) this.frame(...this.kept); });
  }
  begin() {
    const { gl } = this, p = gl.createProgram();
    for (const [t, code] of [[gl.VERTEX_SHADER, CORNER], [gl.FRAGMENT_SHADER, SHADE]]) { const s = gl.createShader(t); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); gl.useProgram(p);
    this.at = Object.fromEntries(['src', 'dst', 'look', 'split'].map((n) => [n, gl.getUniformLocation(p, n)]));
    this.w = 0;
  }
  close() { this.lost = true; this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  set(o) { Object.assign(this, o); this.draw(); }
  resize(w, h) { this.canvas.width = w; this.canvas.height = h; this.draw(); }
  frame(px, w, h) {
    this.kept = [px, w, h];
    if (this.lost) return;
    const { gl } = this;
    if (this.w !== w || this.h !== h) {
      this.w = w; this.h = h;
      gl.deleteTexture(this.small); gl.bindTexture(gl.TEXTURE_2D, this.small = gl.createTexture());
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    this.draw();
  }
  draw() {
    const { gl, at, canvas: { width: W, height: H } } = this;
    if (!this.w || !W || this.lost) return;
    gl.viewport(0, 0, W, H);
    gl.uniform2f(at.src, this.w, this.h); gl.uniform2f(at.dst, W, H);
    gl.uniform1i(at.look, LOOKS[this.look] || 1); gl.uniform1f(at.split, this.split);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** 2D canvas fallback. */
class PlainScreen {
  kind = '2d';
  look = 'crisp';
  constructor(canvas) { this.canvas = canvas; this.g = canvas.getContext('2d', { alpha: false }); }
  set(o) { Object.assign(this, o); this.draw(); }
  resize(w, h) { this.canvas.width = w; this.canvas.height = h; this.draw(); }
  frame(px, w, h) {
    if (this.w !== w || this.hh !== h) { this.small = new OffscreenCanvas(w, h); this.sg = this.small.getContext('2d'); this.image = new ImageData(w, h); this.w = w; this.hh = h; }
    const d = this.image.data;
    for (let i = 0; i < px.length; i += 4) { d[i] = px[i + 2]; d[i + 1] = px[i + 1]; d[i + 2] = px[i]; d[i + 3] = 255; }
    this.sg.putImageData(this.image, 0, 0);
    this.draw();
  }
  draw() {
    if (!this.small || !this.canvas.width) return;
    const { width: W, height: H } = this.canvas, k = Math.ceil(W / this.w);
    let from = this.small;
    // Whole-number squares first, then smoothed down to size: texel edges stay one pixel wide.
    if (this.look !== 'pixels' && k > 1 && k < 9) {
      if (this.mid?.width !== this.w * k || this.mid.height !== this.hh * k) { this.mid = new OffscreenCanvas(this.w * k, this.hh * k); this.mg = this.mid.getContext('2d', { alpha: false }); this.mg.imageSmoothingEnabled = false; }
      this.mg.drawImage(this.small, 0, 0, this.w * k, this.hh * k); from = this.mid;
    }
    this.g.imageSmoothingEnabled = this.look !== 'pixels';
    this.g.drawImage(from, 0, 0, W, H);
  }
}

class Screen {
  kind = 'webgpu';
  look = 'detail';
  strength = 1;
  split = 0;
  tier = 'auto';
  light = false;
  costs = {};
  pace = 50; // ms between pictures of the game
  failed = null; // when the large network was too slow, and for which pace
  patience = 30000;
  constructor(canvas, g, models) {
    Object.assign(this, { canvas, models });
    this.ctx = canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.begin(g);
  }
  begin({ device, half }) {
    Object.assign(this, { device, half, nets: {}, small: null, large: null, last: null, timing: false, w: 0, h: 0 });
    this.ctx.configure({ device, format: this.format, alphaMode: 'opaque' });
    device.lost.then((why) => { if (this.device === device) { this.device = null; if (why.reason !== 'destroyed') this.again(); } });
    const module = device.createShaderModule({ code: PRESENT });
    this.present = device.createRenderPipeline({
      layout: 'auto', primitive: { topology: 'triangle-list' },
      vertex: { module, entryPoint: 'corner' }, fragment: { module, entryPoint: 'shade', targets: [{ format: this.format }] },
    });
    this.knobs = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.linear = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }
  /** The driver was reset or the GPU went away: take what is there now and draw the last frame again. */
  async again(tries = 0) {
    try {
      const g = await graphics();
      if (!g) throw new Error('no adapter');
      this.begin(g);
      if (this.kept) this.frame(...this.kept);
    } catch (e) { if (tries < 8) setTimeout(() => this.again(tries + 1), 300 * 2 ** tries); else console.error('The graphics card did not come back:', e); }
  }
  set(o) { Object.assign(this, o); this.redraw(); }
  close() { const d = this.device; this.device = null; d?.destroy(); }
  resize(w, h) { this.canvas.width = w; this.canvas.height = h; this.redraw(); }
  frame(px, w, h) {
    this.kept = [px, w, h];
    // How often the game draws: a slow average, so one pause in it does not count.
    const now = performance.now(), gap = Math.min(now - (this.came ?? now), 100);
    this.came = now; if (gap) this.pace += (gap - this.pace) * 0.03;
    if (!this.device) return;
    if (this.w !== w || this.h !== h) this.size(w, h);
    this.device.queue.writeTexture({ texture: this.small }, px, { bytesPerRow: w * 4 }, [w, h]);
    this.stale = true;
    this.redraw();
  }
  size(w, h) {
    const T = GPUTextureUsage;
    this.small?.destroy(); this.large?.destroy();
    this.w = w; this.h = h;
    this.small = this.device.createTexture({ size: [w, h], format: 'bgra8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST });
    this.large = this.device.createTexture({ size: [w * 4, h * 4], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.STORAGE_BINDING });
    this.group = this.device.createBindGroup({ layout: this.present.getBindGroupLayout(0), entries: [
      { binding: 0, resource: this.small.createView() }, { binding: 1, resource: this.large.createView() },
      { binding: 2, resource: this.linear }, { binding: 3, resource: { buffer: this.knobs } }] });
    for (const n of Object.values(this.nets)) n.size?.(w, h, this.small, this.large);
  }
  /** Which network to use now. Phones begin with the small one and move up only with room to spare;
   *  when even that is too slow it rests, and is tried again later. */
  pick() {
    if (this.tier !== 'auto') return this.tier;
    const c = this.costs, now = performance.now();
    if (this.off) { if (now < this.off) return null; this.off = 0; delete c.fast; }
    if (c.fast > 26) { this.off = now + 30000; return null; }
    if (this.light) return c.high === undefined ? (c.fast < 2 ? 'high' : 'fast') : c.high > 14 ? 'fast' : 'high';
    // The large one has to fit between two pictures of the game. When it does not, frames queue up and its
    // time says little, so it is tried afresh once the game draws less often. If the game was slow already,
    // something else kept the GPU busy: try again after a while, later each time.
    const room = Math.min(30, this.pace), f = this.failed;
    if (!f) { if (c.high > room * 0.95) this.failed = { room, at: now }; }
    else if (now - f.at < 2000) f.room = Math.min(f.room, room);
    else if (room > f.room * 1.2 || f.room > 29 && now - f.at > this.patience) {
      if (f.room > 29) this.patience *= 2;
      this.failed = null; delete c.high;
    }
    return this.failed ? 'fast' : 'high';
  }
  net() {
    const want = this.pick();
    if (!want) { this.using = 'off'; return null; }
    // The small network draws until the large one is here, however long that takes.
    this.ask('fast'); this.ask(want);
    const have = this.nets[want];
    this.using = have ? want : Object.keys(this.nets).find((k) => this.nets[k]);
    return this.nets[this.using];
  }
  /** Fetches a network, once; one that did not come, for want of a connection say, is asked for again a minute later. */
  ask(tier) {
    if (this.nets[tier] !== undefined) return;
    this.nets[tier] = null;
    const { device, nets } = this;
    this.models(tier).then((data) => {
      if (this.device !== device) return;
      const net = new Net(this.device, this.half, data);
      if (this.small) net.size(this.w, this.h, this.small, this.large);
      nets[tier] = net; this.stale = true; this.redraw();
    }).catch((e) => { console.error('No upscaler model:', e); setTimeout(() => { delete nets[tier]; }, 60000); });
  }
  redraw() {
    if (!this.device || !this.small || !this.canvas.width) return;
    const enc = this.device.createCommandEncoder();
    let look = this.look, ran = null;
    if (look === 'detail') {
      const net = this.net();
      if (!net) look = 'crisp';
      else if (this.stale || this.last !== net) { net.run(enc); this.stale = false; this.last = net; ran = this.using; }
    }
    this.device.queue.writeBuffer(this.knobs, 0, new Float32Array([this.w, this.h, this.canvas.width, this.canvas.height, LOOKS[look] ?? 1, this.strength, this.split, 0]));
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(this.present); pass.setBindGroup(0, this.group); pass.draw(3); pass.end();
    const t = performance.now();
    this.device.queue.submit([enc.finish()]);
    // Every so often, time one frame from submission to completion.
    if (ran && !this.timing && t > (this.next ?? 0)) {
      this.timing = true; this.next = t + 400;
      this.device.queue.onSubmittedWorkDone().then(() => {
        const ms = performance.now() - t, c = this.costs;
        c[ran] = c[ran] === undefined ? Math.min(ms, 20) : c[ran] * 0.8 + ms * 0.2;
        this.timing = false;
      });
    }
  }
}

/** A stack of 3x3 convolutions over buffers with a one-pixel rim of zeros. */
class Net {
  constructor(device, half, data) {
    const [magic, nf, layers] = new Uint32Array(data, 0, 3);
    if (magic !== 0x3150554a) throw new Error('not a model');
    this.device = device; this.half = half; this.nf = nf; this.steps = [];
    const raw = new Uint8Array(data, 16);
    let bytes = raw;
    if (!half) { const h = new Uint16Array(data, 16), f = new Float32Array(h.length); for (let i = 0; i < h.length; i++) f[i] = unhalf(h[i]); bytes = new Uint8Array(f.buffer); }
    this.weights = device.createBuffer({ size: bytes.length, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.weights, 0, bytes);
    // Offsets count vec4s: matrices first (4 each), then bias, then slopes.
    let at = 0;
    for (let i = 0; i < layers; i++) {
      const ins = i ? nf / 4 : 1, outs = i === layers - 1 ? 12 : nf / 4, last = i === layers - 1;
      this.steps.push({ ins, outs, at, first: !i, last });
      at += outs * ins * 9 * 4 + outs + (last ? 0 : outs);
    }
  }
  size(w, h, small, large) {
    const d = this.device, bytes = (w + 2) * (h + 2) * (this.nf / 4) * (this.half ? 8 : 16);
    this.bufs?.forEach((b) => b.destroy());
    this.bufs = [0, 1].map(() => d.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE }));
    this.w = w; this.h = h;
    this.passes = this.steps.map((s, i) => {
      const pipe = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: layer(s, w, h, this.half) }), entryPoint: 'main' } });
      const e = [{ binding: 0, resource: { buffer: this.weights } }];
      if (!s.first) e.push({ binding: 1, resource: { buffer: this.bufs[(i + 1) % 2] } });
      if (s.first || s.last) e.push({ binding: 2, resource: small.createView() });
      e.push(s.last ? { binding: 4, resource: large.createView() } : { binding: 3, resource: { buffer: this.bufs[i % 2] } });
      return { pipe, group: d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: e }) };
    });
  }
  run(enc) {
    const p = enc.beginComputePass();
    for (const s of this.passes) { p.setPipeline(s.pipe); p.setBindGroup(0, s.group); p.dispatchWorkgroups(Math.ceil(this.w / 8), Math.ceil(this.h / 8)); }
    p.end();
  }
}

function unhalf(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  return e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * (m / 1024);
}

/** WGSL for one layer. */
function layer({ ins, outs, at, first, last }, w, h, half) {
  const F = half ? 'f16' : 'f32', V = `vec4<${F}>`, M = `mat4x4<${F}>`, row = w + 2, bias = at + outs * ins * 36, all = [...Array(outs).keys()];
  return `${half ? 'enable f16;' : ''}
@group(0) @binding(0) var<storage, read> W: array<${M}>;
${first ? '' : `@group(0) @binding(1) var<storage, read> A: array<${V}>;`}
${first || last ? '@group(0) @binding(2) var P: texture_2d<f32>;' : ''}
${last ? '@group(0) @binding(4) var O: texture_storage_2d<rgba8unorm, write>;' : `@group(0) @binding(3) var<storage, read_write> B: array<${V}>;`}
fn v(i: u32) -> ${V} { return W[i >> 2u][i & 3u]; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= ${w}u || id.y >= ${h}u) { return; }
  let c = ((id.y + 1u) * ${row}u + id.x + 1u);
  ${all.map((o) => `var o${o} = v(${bias + o}u);`).join(' ')}
  var m = ${at / 4}u;
  for (var y = 0u; y < 3u; y++) { for (var x = 0u; x < 3u; x++) {
    ${first
    ? `let a = ${V}(textureLoad(P, vec2<i32>(id.xy + vec2<u32>(x, y)) - 1, 0)) * ${V}(1, 1, 1, 0);`
    : `let n = (c + y * ${row}u + x - ${row + 1}u) * ${ins}u;`}
    for (var i = 0u; i < ${ins}u; i++) {
      ${first ? '' : 'let a = A[n + i];'}
      ${all.map((o) => `o${o} += W[m + ${o * ins * 9}u] * a;`).join(' ')}
      m++;
    }
  } }
${last ? `  let base = textureLoad(P, vec2<i32>(id.xy), 0).rgb; let q = id.xy * 4u;
${[...Array(16).keys()].map((k) => `  textureStore(O, q + vec2<u32>(${k % 4}u, ${k >> 2}u), vec4<f32>(base + vec3<f32>(${[0, 1, 2].map((ch) => `f32(o${(ch * 16 + k) >> 2}[${k & 3}])`).join(', ')}), 1.0));`).join('\n')}`
    : all.map((o) => `  B[c * ${outs}u + ${o}u] = max(o${o}, ${V}(0)) + v(${bias + outs + o}u) * min(o${o}, ${V}(0));`).join('\n')}
}`;
}

// The looks once more, for WebGL. The game's blue and red come swapped.
const CORNER = `#version 300 es
void main() { gl_Position = vec4(float(gl_VertexID & 1) * 4.0 - 1.0, float(gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
const SHADE = `#version 300 es
precision highp float;
uniform sampler2D small; uniform vec2 src, dst; uniform int look; uniform float split; out vec4 c;
void main() {
  vec2 uv = vec2(gl_FragCoord.x, dst.y - gl_FragCoord.y) / dst, p = uv * src;
  c = texelFetch(small, ivec2(p), 0).bgra;
  if (uv.x >= split && look == 1) {
    vec2 f = floor(p - 0.5) + 0.5;
    c = textureLod(small, (f + clamp((p - f - 0.5) * max(dst / src, vec2(1.0)) + 0.5, 0.0, 1.0)) / src, 0.0).bgra;
  } else if (uv.x >= split && look == 3) {
    vec2 cell = fract(p); int s = int(cell.x * 3.0);
    vec3 tint = vec3(s == 0 ? 1.3 : 0.72, s == 1 ? 1.3 : 0.72, s == 2 ? 1.3 : 0.72);
    float edge = smoothstep(0.0, 0.12, cell.y) * smoothstep(1.0, 0.88, cell.y);
    c.rgb = mix(c.rgb, c.rgb * tint * mix(0.62, 1.08, edge), clamp(dst.x / src.x / 3.0 - 0.6, 0.0, 1.0));
  }
  c.a = 1.0;
}`;

const PRESENT = /* wgsl */`
struct Knobs { src: vec2<f32>, dst: vec2<f32>, look: f32, strength: f32, split: f32, pad: f32 }
@group(0) @binding(0) var small: texture_2d<f32>;
@group(0) @binding(1) var large: texture_2d<f32>;
@group(0) @binding(2) var soft: sampler;
@group(0) @binding(3) var<uniform> k: Knobs;
@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
  return vec4<f32>(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}
// Texel edges stay sharp and one output pixel wide, whatever the scale.
fn crisp(t: texture_2d<f32>, uv: vec2<f32>) -> vec3<f32> {
  let size = vec2<f32>(textureDimensions(t));
  let p = uv * size; let f = floor(p - 0.5) + 0.5;
  let step = clamp((p - f - 0.5) * max(k.dst / size, vec2<f32>(1.0)) + 0.5, vec2<f32>(0.0), vec2<f32>(1.0));
  return textureSampleLevel(t, soft, (f + step) / size, 0.0).rgb;
}
fn cubic(x: f32) -> f32 {
  let a = abs(x);
  if (a < 1.0) { return (1.5 * a - 2.5) * a * a + 1.0; }
  if (a < 2.0) { return ((-0.5 * a + 2.5) * a - 4.0) * a + 2.0; }
  return 0.0;
}
// Catmull-Rom, widened when shrinking so nothing is skipped.
fn fit(t: texture_2d<f32>, uv: vec2<f32>) -> vec3<f32> {
  let size = vec2<f32>(textureDimensions(t)); let p = uv * size - 0.5;
  let s = clamp(size / k.dst, vec2<f32>(1.0), vec2<f32>(2.0)); let r = vec2<i32>(ceil(s * 2.0));
  let c = vec2<i32>(floor(p)); let top = vec2<i32>(size) - 1;
  var sum = vec3<f32>(0.0); var all = 0.0;
  for (var y = 1 - r.y; y <= r.y; y++) {
    let wy = cubic((f32(c.y + y) - p.y) / s.y);
    if (wy == 0.0) { continue; }
    for (var x = 1 - r.x; x <= r.x; x++) {
      let w = wy * cubic((f32(c.x + x) - p.x) / s.x);
      sum += textureLoad(t, clamp(c + vec2<i32>(x, y), vec2<i32>(0), top), 0).rgb * w; all += w;
    }
  }
  return clamp(sum / all, vec3<f32>(0.0), vec3<f32>(1.0));
}
@fragment fn shade(@builtin(position) at: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = at.xy / k.dst;
  var c: vec3<f32>;
  let look = i32(k.look + 0.5);
  if (uv.x < k.split || look == 2) { c = textureLoad(small, vec2<i32>(uv * k.src), 0).rgb; }
  else if (look == 1) { c = crisp(small, uv); }
  else if (look == 3) {
    // Stripes of red, green and blue with a dark grid, as on the phone's own panel.
    let cell = fract(uv * k.src); let s = i32(cell.x * 3.0);
    let base = textureLoad(small, vec2<i32>(uv * k.src), 0).rgb;
    let tint = vec3<f32>(select(0.72, 1.3, s == 0), select(0.72, 1.3, s == 1), select(0.72, 1.3, s == 2));
    let edge = smoothstep(0.0, 0.12, cell.y) * smoothstep(1.0, 0.88, cell.y);
    let near = clamp(k.dst.x / k.src.x / 3.0 - 0.6, 0.0, 1.0);
    c = mix(base, base * tint * mix(0.62, 1.08, edge), near);
  }
  else { c = fit(large, uv); if (k.strength < 1.0) { c = mix(fit(small, uv), c, k.strength); } }
  return vec4<f32>(c, 1.0);
}`;
