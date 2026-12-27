import type { FallbackReason, PictureOptions } from '../messages.ts';
import type { GamePicture, OnUpscalerChange, PictureCanvas } from './game-picture.ts';
import { ShaderPrograms } from './shader-programs.ts';
import { toUpscalerId } from './upscaler-options.ts';
import type { UpscalerId } from './upscaler-options.ts';
import type { Pass, TexturePass } from './upscalers.ts';

interface Texture {
  texture: WebGLTexture;
  width: number;
  height: number;
  format: number;
  filter: number;
  framebuffer?: WebGLFramebuffer;
}
interface DrawingPlan {
  upscaler: UpscalerId;
  passes: Pass[] | null;
  isSettled: boolean;
}

const LIGHTER_UPSCALER: Partial<Record<UpscalerId, UpscalerId>> = {
  artcnn: 'scalefx',
  superxbr: 'xbr',
  scalefx: 'xbr',
  xbr: 'crisp',
  omniscale: 'crisp',
  lcd: 'pixels',
  crisp: 'pixels',
};
const MAX_SHARE_OF_FRAME_GAP = 0.9;
const MAX_UPSCALER_MS = 30;
const FIRST_REST_MS = 60000;
const REST_GROWTH = 4;
const TYPICAL_FRAME_GAP_MS = 50;
const LONGEST_COUNTED_GAP_MS = 100;
const FRAME_GAP_SMOOTHING = 0.03;
const TIMINGS_WITH_PREPARATION = 3;
const TIMINGS_FOR_MEDIAN = 7;
const MOST_TIMINGS = TIMINGS_WITH_PREPARATION + TIMINGS_FOR_MEDIAN;
const LONGEST_GPU_WAIT_MS = 1000;
const REDRAW_DELAY_MS = 16;

export class WebGlPicture implements GamePicture {
  upscaler: UpscalerId | null = null;
  upscalerMs = 0;
  onDrawn?: () => void;
  private readonly canvas: PictureCanvas;
  private readonly gl: WebGL2RenderingContext;
  private readonly onUpscalerChange: OnUpscalerChange | undefined;
  private wantedUpscaler: UpscalerId;
  private originalShare = 0;
  private reportedUpscaler = '';
  private tooSlow: Partial<Record<UpscalerId, { restMs: number; until: number }>> = {};
  private isContextLost = false;
  private isClosed = false;
  private canDrawFloats = false;
  private programs: ShaderPrograms;
  private textures: Record<string, Texture> = {};
  private gameWidth = 0;
  private gameHeight = 0;
  private lastFrame: [bgra: Uint8Array, width: number, height: number] | null = null;
  private lastFrameAt: number | null = null;
  private frameGapMs = TYPICAL_FRAME_GAP_MS;
  private drawnFor: string | null = null;
  private gpuFence: WebGLSync | null = null;
  private timings: number[] = [];
  private redrawTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    canvas: PictureCanvas,
    gl: WebGL2RenderingContext,
    wanted: UpscalerId,
    onUpscalerChange: OnUpscalerChange | undefined,
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.wantedUpscaler = wanted;
    this.onUpscalerChange = onUpscalerChange;
    this.programs = this.startContext();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.isContextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.isClosed) return;
      this.isContextLost = false;
      this.programs.discard();
      this.programs = this.startContext();
      if (this.lastFrame) this.showFrame(...this.lastFrame);
    });
  }

  private startContext(): ShaderPrograms {
    const { gl } = this;
    const floatExtension = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
    this.canDrawFloats = !!floatExtension;
    this.textures = {};
    this.gameWidth = 0;
    this.drawnFor = this.gpuFence = this.upscaler = null;
    this.timings = [];
    const programs = new ShaderPrograms(gl, this.canDrawFloats, () => this.draw());
    programs.passesWhenReady('pixels');
    programs.passesWhenReady(this.wantedUpscaler);
    return programs;
  }

  close(): void {
    this.isClosed = this.isContextLost = true;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  setOptions(options: PictureOptions): void {
    if ('originalShare' in options) this.originalShare = options.originalShare ?? 0;
    const wanted = 'upscaler' in options ? toUpscalerId(options.upscaler) : this.wantedUpscaler;
    if (wanted !== this.wantedUpscaler) {
      this.wantedUpscaler = wanted;
      this.tooSlow = {};
    }
    this.draw();
  }

  resize(width: number, height: number): void {
    if (width === this.canvas.width && height === this.canvas.height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.forgetTimings();
    this.draw();
  }

  showFrame(bgra: Uint8Array, width: number, height: number): void {
    this.lastFrame = [bgra, width, height];
    this.measureFrameGap();
    if (this.isContextLost) return;
    const { gl } = this;
    let game = this.textures.game;
    if (!game || this.gameWidth !== width || this.gameHeight !== height) {
      for (const name in this.textures) this.dropTexture(name);
      this.gameWidth = width;
      this.gameHeight = height;
      this.forgetTimings();
      game = this.textureFor('game', width, height, gl.RGBA8, gl.LINEAR);
    }
    gl.bindTexture(gl.TEXTURE_2D, game.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bgra);
    this.drawnFor = null;
    this.draw(true);
  }

  private measureFrameGap() {
    const now = performance.now();
    const gapMs = Math.min(now - (this.lastFrameAt ?? now), LONGEST_COUNTED_GAP_MS);
    this.lastFrameAt = now;
    if (gapMs) this.frameGapMs += (gapMs - this.frameGapMs) * FRAME_GAP_SMOOTHING;
  }

  private forgetTimings() {
    this.tooSlow = {};
    this.timings = [];
  }

  private textureFor(name: string, width: number, height: number, format: number, filter: number): Texture {
    const { gl } = this;
    const existing = this.textures[name];
    if (
      existing?.width === width &&
      existing.height === height &&
      existing.format === format &&
      existing.filter === filter
    )
      return existing;
    this.dropTexture(name);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    return (this.textures[name] = { texture, width, height, format, filter });
  }

  private dropTexture(name: string) {
    const { gl } = this;
    const dropped = this.textures[name];
    if (!dropped) return;
    if (dropped.framebuffer) gl.deleteFramebuffer(dropped.framebuffer);
    gl.deleteTexture(dropped.texture);
    delete this.textures[name];
  }

  private planDrawing(): DrawingPlan {
    const now = performance.now();
    let upscaler = this.wantedUpscaler;
    for (;;) {
      const isResting = (this.tooSlow[upscaler]?.until ?? 0) > now;
      const passes = isResting ? 'failed' : this.programs.passesWhenReady(upscaler);
      if (passes === 'preparing') return this.planWhilePreparing();
      if (passes !== 'failed') return { upscaler, passes, isSettled: true };
      const lighter = LIGHTER_UPSCALER[upscaler];
      if (!lighter) return { upscaler, passes: null, isSettled: true };
      upscaler = lighter;
    }
  }

  private planWhilePreparing(): DrawingPlan {
    const canKeepCurrent = this.upscaler && this.programs.isReady(this.upscaler);
    const upscaler = canKeepCurrent && this.upscaler ? this.upscaler : 'pixels';
    return { upscaler, passes: this.readyPasses(upscaler), isSettled: false };
  }

  private readyPasses(upscaler: UpscalerId) {
    const passes = this.programs.passesWhenReady(upscaler);
    return Array.isArray(passes) ? passes : null;
  }

  private redrawSoon() {
    if (this.redrawTimer) return;
    this.redrawTimer = setTimeout(() => {
      this.redrawTimer = null;
      this.draw();
    }, REDRAW_DELAY_MS);
  }

  draw(isNewFrame = false): void {
    const { width, height } = this.canvas;
    if (!this.gameWidth || !width || this.isContextLost) return;
    const { upscaler, passes, isSettled } = this.planDrawing();
    if (!isSettled) this.redrawSoon();
    if (!passes) return;
    if (upscaler !== this.upscaler) this.switchTo(upscaler, passes);
    if (isSettled) this.reportUpscaler(upscaler);
    const scale = Math.min(width / this.gameWidth, height / this.gameHeight);
    const drawingFor = `${upscaler} ${width} ${height}`;
    const texturesAreCurrent = this.drawnFor === drawingFor;
    for (const pass of passes) {
      const isNeeded = !pass.isNeeded || pass.isNeeded(scale);
      if (isNeeded && !(texturesAreCurrent && pass.outputs)) this.drawPass(pass);
    }
    this.drawnFor = drawingFor;
    if (this.originalShare > 0) this.drawOriginalShare();
    if (isNewFrame) this.timeDrawing();
    this.onDrawn?.();
  }

  private switchTo(upscaler: UpscalerId, passes: Pass[]) {
    const used = new Set(['game', ...passes.flatMap((pass) => pass.outputs ?? [])]);
    for (const name in this.textures) if (!used.has(name)) this.dropTexture(name);
    this.upscaler = upscaler;
    this.timings = [];
    this.upscalerMs = 0;
  }

  private reportUpscaler(upscaler: UpscalerId) {
    const wanted = this.wantedUpscaler;
    const fallbackReason: FallbackReason = this.tooSlow[wanted] ? 'slow' : 'cannot';
    const reason = upscaler === wanted ? '' : fallbackReason;
    if (this.reportedUpscaler === upscaler + reason) return;
    this.reportedUpscaler = upscaler + reason;
    this.onUpscalerChange?.(upscaler, reason);
  }

  private drawOriginalShare() {
    const { gl } = this;
    const pixelsPass = this.readyPasses('pixels')?.[0];
    if (!pixelsPass) {
      this.redrawSoon();
      return;
    }
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, Math.round(this.canvas.width * this.originalShare), this.canvas.height);
    this.drawPass(pixelsPass);
    gl.disable(gl.SCISSOR_TEST);
  }

  private drawPass(pass: Pass) {
    const { gl } = this;
    const { program, uniforms } = this.programs.get(pass.code) ?? {};
    if (!program || !uniforms) return;
    const width = pass.outputs ? this.gameWidth * pass.scale : this.canvas.width;
    const height = pass.outputs ? this.gameHeight * pass.scale : this.canvas.height;
    if (pass.outputs) this.bindOutputs(pass, width, height);
    else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    if (pass.uniformBuffer) gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, pass.uniformBuffer);
    if (uniforms.src) gl.uniform2f(uniforms.src, this.gameWidth, this.gameHeight);
    if (uniforms.dst) gl.uniform2f(uniforms.dst, this.canvas.width, this.canvas.height);
    for (const [unit, [sampler, texture]] of Object.entries(pass.inputs).entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[texture]?.texture ?? null);
      gl.uniform1i(uniforms[sampler] ?? null, unit);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private bindOutputs({ outputs, scale, needsFloats }: TexturePass, width: number, height: number) {
    const { gl } = this;
    const format = needsFloats && this.canDrawFloats ? gl.RGBA16F : gl.RGBA8;
    const filter = scale > 1 ? gl.LINEAR : gl.NEAREST;
    const textures = outputs.map((name) => this.textureFor(name, width, height, format, filter));
    const attachments = outputs.map((_, i) => gl.COLOR_ATTACHMENT0 + i);
    const [first] = textures;
    if (!first) return;
    if (first.framebuffer) gl.bindFramebuffer(gl.FRAMEBUFFER, first.framebuffer);
    else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, (first.framebuffer = gl.createFramebuffer()));
      for (const [i, { texture }] of textures.entries())
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
      gl.drawBuffers(attachments);
    }
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, attachments);
  }

  private timeDrawing() {
    const { gl, upscaler } = this;
    if (this.gpuFence || !upscaler || upscaler === 'pixels') return;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.gpuFence = fence;
    const startedAt = performance.now();
    gl.flush();
    if (!fence) return;
    const checkFence = () => {
      if (this.gpuFence !== fence || this.isContextLost) return;
      const tookMs = performance.now() - startedAt;
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && tookMs < LONGEST_GPU_WAIT_MS) {
        setTimeout(checkFence, 1);
        return;
      }
      gl.deleteSync(fence);
      this.gpuFence = null;
      if (this.upscaler === upscaler) this.judgeSpeed(upscaler, tookMs);
    };
    setTimeout(checkFence, 1);
  }

  private judgeSpeed(upscaler: UpscalerId, tookMs: number) {
    const { timings } = this;
    timings.push(tookMs);
    if (timings.length < MOST_TIMINGS) return;
    if (timings.length > MOST_TIMINGS) timings.splice(TIMINGS_WITH_PREPARATION, 1);
    const measured = timings.slice(TIMINGS_WITH_PREPARATION).sort((a, b) => a - b);
    this.upscalerMs = measured[(TIMINGS_FOR_MEDIAN - 1) / 2] ?? 0;
    const allowedMs = Math.min(MAX_UPSCALER_MS, this.frameGapMs * MAX_SHARE_OF_FRAME_GAP);
    if (this.upscalerMs <= allowedMs || !LIGHTER_UPSCALER[upscaler]) return;
    const lastRestMs = this.tooSlow[upscaler]?.restMs;
    const restMs = lastRestMs ? lastRestMs * REST_GROWTH : FIRST_REST_MS;
    this.tooSlow[upscaler] = { restMs, until: performance.now() + restMs };
    this.drawnFor = null;
    this.draw();
  }
}
