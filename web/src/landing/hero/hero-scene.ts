import { coarsePointer, reducedMotion } from '../../shared/media-queries.ts';
import layerSheet from '../art/day.webp?url';
import stillPicture from '../art/day.png?url';
import { FRAGMENT_SHADER, PICTURE_COLUMNS, POINTER_LIGHTS, VERTEX_SHADER } from './hero-shader.ts';

interface Point {
  clientX: number;
  clientY: number;
}
const FRAME_UNIFORMS = [
  'seconds',
  'sunrise',
  'scrolled',
  'fileHeld',
  'size',
  'origin',
  'lean',
  'ground',
  'pointerLights',
  'ring',
] as const;
type Uniforms = Record<(typeof FRAME_UNIFORMS)[number], WebGLUniformLocation | null>;
interface Painter {
  gl: WebGLRenderingContext;
  uniforms: Uniforms;
}

const PICTURE_ROWS = 330;
const BUS_STOP_COLUMN = 590;
const SHEET_ROWS = 743;
const LAYERS_AS_SHEET_ROW_TOP_HEIGHT = {
  sky: [0, 0, 330],
  hills: [330, 243, 17],
  sea: [347, 260, 70],
  stop: [417, 187, 143],
  front: [560, 147, 183],
} as const;

const NARROW_WINDOW_PX = 700;
const STEP_MS = 83;
const MIN_FRAME_MS = 30;
const SUNRISE_MS = 1000;
const RING_MS = 1300;
const FADED = 0.3;
const MIN_LIGHT_DISTANCE = 9;
const SHADER_CHECK_MS = 30;

async function buildProgram(gl: WebGLRenderingContext): Promise<WebGLProgram> {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('no shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
  gl.bindAttribLocation(program, 0, 'corner');
  gl.linkProgram(program);
  const parallelCompile = gl.getExtension('KHR_parallel_shader_compile');
  while (
    parallelCompile &&
    !gl.isContextLost() &&
    !gl.getProgramParameter(program, parallelCompile.COMPLETION_STATUS_KHR)
  )
    await new Promise((resolve) => setTimeout(resolve, SHADER_CHECK_MS));
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'no shader');
  return program;
}

function coverCanvasWithOneTriangle(gl: WebGLRenderingContext): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

function uploadSheet(gl: WebGLRenderingContext, sheet: HTMLImageElement): void {
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, sheet);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

async function createPainter(canvas: HTMLCanvasElement): Promise<Painter> {
  const sheet = new Image();
  sheet.src = layerSheet;
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) throw new Error('no WebGL');
  await sheet.decode();
  const program = await buildProgram(gl);
  gl.useProgram(program);
  coverCanvasWithOneTriangle(gl);
  uploadSheet(gl, sheet);
  const locate = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform1f(locate('sheetRows'), SHEET_ROWS);
  for (const [name, layer] of Object.entries(LAYERS_AS_SHEET_ROW_TOP_HEIGHT)) gl.uniform3fv(locate(name), layer);
  const uniforms: Uniforms = {
    seconds: locate('seconds'),
    sunrise: locate('sunrise'),
    scrolled: locate('scrolled'),
    fileHeld: locate('fileHeld'),
    size: locate('size'),
    origin: locate('origin'),
    lean: locate('lean'),
    ground: locate('ground'),
    pointerLights: locate('pointerLights'),
    ring: locate('ring'),
  };
  return { gl, uniforms };
}

export class HeroScene {
  private readonly el: HTMLElement;
  private readonly hero: HTMLElement;
  private readonly canvas = document.createElement('canvas');
  private painter: Painter | null = null;
  private isStill = false;
  private isVisible = false;
  private windowWidth = 0;
  private dotPx = 1;
  private leftColumn = 0;
  private topRow = 0;

  private frameRequest = 0;
  private lastFrameAt = 0;
  private firstFrameAt = 0;
  private lastStep = -1;
  private lastTop = 0;

  private lean = 0;
  private targetLean = 0;
  private fileHeld = 0;
  private targetFileHeld = 0;
  private readonly pointerLights = new Float32Array(POINTER_LIGHTS * 3);
  private newestLight = 0;
  private ringX = 0;
  private ringY = 0;
  private ringStartedAt = -Infinity;

  constructor(el: HTMLElement) {
    if (!el.parentElement) throw new Error('the scene is not in the hero');
    this.el = el;
    this.hero = el.parentElement;
    this.hero.addEventListener('pointermove', (e) => this.followPointer(e), { passive: true });
    this.hero.addEventListener('pointerdown', (e) => {
      const isOnControl = e.target instanceof Element && e.target.closest('a,button');
      if (!isOnControl) this.sendRing(e);
    });
    new IntersectionObserver(([entry]) => {
      this.isVisible = entry?.isIntersecting ?? false;
      if (this.isVisible) this.requestDraw();
    }).observe(this.hero);
    new ResizeObserver(() => {
      const isOnlyPhoneToolbar = coarsePointer.matches && innerWidth === this.windowWidth;
      if (!isOnlyPhoneToolbar) this.fit();
    }).observe(this.hero);
    addEventListener('scroll', () => this.requestDraw(), { passive: true });
    reducedMotion.addEventListener('change', () => this.requestDraw());
    document.addEventListener('visibilitychange', () => this.requestDraw());
  }

  async load(): Promise<void> {
    try {
      const painter = await createPainter(this.canvas);
      this.canvas.addEventListener('webglcontextlost', () => this.showStillPicture());
      this.el.append(this.canvas);
      this.painter = painter;
      this.fit();
    } catch {
      this.showStillPicture();
    }
  }

  setFileHeld(isHeld: boolean): void {
    this.targetFileHeld = isHeld ? 1 : 0;
    this.requestDraw();
  }

  sendRing(point: Point): void {
    if (reducedMotion.matches || !this.painter) return;
    [this.ringX, this.ringY] = this.dotAt(point);
    this.ringStartedAt = performance.now();
  }

  followPointer(point: Point & { pointerType: string }): void {
    if (point.pointerType !== 'mouse' || reducedMotion.matches || !this.painter) return;
    this.targetLean = (point.clientX / innerWidth) * 2 - 1;
    const [x, y] = this.dotAt(point);
    const [lightX = 0, lightY = 0, brightness = 0] = this.pointerLights.subarray(this.newestLight * 3);
    const needsNewLight = Math.hypot(x - lightX, y - lightY) > MIN_LIGHT_DISTANCE || brightness < FADED;
    if (needsNewLight) this.newestLight = (this.newestLight + 1) % POINTER_LIGHTS;
    this.pointerLights.set([x, y, 1], this.newestLight * 3);
    this.requestDraw();
  }

  private dotAt({ clientX, clientY }: Point): [x: number, y: number] {
    const box = this.canvas.getBoundingClientRect();
    return [(clientX - box.left) / this.dotPx, (clientY - box.top) / this.dotPx];
  }

  private showStillPicture(): void {
    this.painter = null;
    this.isStill = true;
    this.canvas.remove();
    this.fit();
  }

  private fit(): void {
    const pixelRatio = devicePixelRatio || 1;
    const width = this.hero.clientWidth;
    const height = this.hero.clientHeight;
    const isNarrow = width < NARROW_WINDOW_PX;
    const busStopAt = isNarrow ? 0.5 : 0.68;
    this.windowWidth = innerWidth;
    const wantedDot = isNarrow ? Math.min(width / 200, height / 410) : height / 430;
    const coveringDot = Math.max(
      (width * busStopAt) / BUS_STOP_COLUMN,
      (width * (1 - busStopAt)) / (PICTURE_COLUMNS - BUS_STOP_COLUMN),
    );
    const dotPx = Math.max(Math.round(wantedDot * pixelRatio), Math.ceil(coveringDot * pixelRatio)) / pixelRatio;
    const columns = Math.ceil(width / dotPx);
    const rows = Math.ceil(height / dotPx);
    this.dotPx = dotPx;
    this.leftColumn = Math.round(BUS_STOP_COLUMN - (width * busStopAt) / dotPx);
    this.topRow = PICTURE_ROWS - rows;
    if (this.isStill) {
      const size = `${PICTURE_COLUMNS * dotPx}px ${PICTURE_ROWS * dotPx}px`;
      this.el.style.background = `url(${stillPicture}) ${-this.leftColumn * dotPx}px 100% / ${size} no-repeat`;
      return;
    }
    if (!this.painter) return;
    const { gl, uniforms } = this.painter;
    this.canvas.width = columns;
    this.canvas.height = rows;
    Object.assign(this.canvas.style, { width: `${columns * dotPx}px`, height: `${rows * dotPx}px` });
    gl.viewport(0, 0, columns, rows);
    gl.uniform2f(uniforms.size, columns, rows);
    gl.uniform2f(uniforms.origin, this.leftColumn, this.topRow);
    const [red = 0, green = 0, blue = 0] = getComputedStyle(this.hero).backgroundColor.match(/\d+/g)?.map(Number) ?? [];
    gl.uniform3f(uniforms.ground, red / 255, green / 255, blue / 255);
    this.requestDraw();
  }

  private requestDraw(): void {
    if (!this.frameRequest && this.painter) this.frameRequest = requestAnimationFrame((now) => this.drawIfDue(now));
  }

  private drawIfDue(now: number): void {
    this.frameRequest = 0;
    if (!this.isVisible || !this.painter || document.hidden) return;
    const { top } = this.hero.getBoundingClientRect();
    const isCalm = reducedMotion.matches;
    const isTooSoon = !!this.lastFrameAt && now - this.lastFrameAt < MIN_FRAME_MS;
    const step = Math.floor(now / STEP_MS);
    const isNewStep = step !== this.lastStep;
    const hasScrolled = Math.round(top) !== this.lastTop;
    if (isCalm || (!isTooSoon && (isNewStep || hasScrolled))) {
      this.lastStep = step;
      this.lastTop = Math.round(top);
      this.lastFrameAt = now;
      this.firstFrameAt ||= now;
      if (isNewStep) this.advance();
      if (isCalm) this.fileHeld = this.targetFileHeld;
      this.draw(this.painter, now, top);
    }
    if (!isCalm) this.requestDraw();
  }

  private advance(): void {
    const missing = this.targetFileHeld - this.fileHeld;
    this.fileHeld = Math.abs(missing) < 0.02 ? this.targetFileHeld : this.fileHeld + missing * 0.34;
    this.lean += (this.targetLean - this.lean) * 0.3;
    for (let i = 0; i < POINTER_LIGHTS; i++) this.pointerLights[i * 3 + 2]! *= i === this.newestLight ? 0.96 : 0.7;
  }

  private draw({ gl, uniforms }: Painter, now: number, top: number): void {
    const isCalm = reducedMotion.matches;
    const risen = isCalm ? 1 : Math.min(1, (now - this.firstFrameAt) / SUNRISE_MS);
    const ringAge = Math.min(1, (now - this.ringStartedAt) / RING_MS);
    gl.uniform1f(uniforms.seconds, isCalm ? 0 : (this.lastStep * STEP_MS) / 1000);
    gl.uniform1f(uniforms.sunrise, 1 - (1 - risen) ** 2.4);
    gl.uniform1f(uniforms.scrolled, isCalm ? 0 : (Math.max(0, -top) / this.dotPx) * 0.3);
    gl.uniform2f(uniforms.lean, isCalm ? 0 : -this.lean, 0);
    gl.uniform1f(uniforms.fileHeld, this.fileHeld);
    gl.uniform3fv(uniforms.pointerLights, this.pointerLights);
    gl.uniform3f(uniforms.ring, this.ringX, this.ringY, ringAge);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export function startHeroScene(el: HTMLElement): HeroScene {
  const scene = new HeroScene(el);
  void scene.load();
  return scene;
}
