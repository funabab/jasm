import type { ShaderCode } from './shader-text.ts';

export interface ShaderPass {
  code: ShaderCode;
  reads: { Source: string; [sampler: string]: string };
  writes?: string;
  scale?: number;
  isFloat?: boolean;
  isLinear?: boolean;
}
export interface RgbaFrame {
  rgba: Uint8Array;
  width: number;
  height: number;
}
interface Texture {
  texture: WebGLTexture;
  width: number;
  height: number;
}
interface TextureOptions {
  isFloat?: boolean;
  isLinear?: boolean;
  data?: Uint8Array;
}

export function mustHave<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`missing: ${what}`);
  return value;
}

export function readPixels(gl: WebGL2RenderingContext, width: number, height: number): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}

export function loseContext(gl: WebGL2RenderingContext): WEBGL_lose_context {
  const extension = mustHave(gl.getExtension('WEBGL_lose_context'), 'WEBGL_lose_context');
  extension.loseContext();
  return extension;
}

class ShaderChain {
  readonly #gl: WebGL2RenderingContext;
  readonly #textures = new Map<string, Texture>();
  readonly #width: number;
  readonly #height: number;
  readonly #game: RgbaFrame;

  constructor(game: RgbaFrame, width: number, height: number) {
    this.#game = game;
    this.#width = width;
    this.#height = height;
    const canvas = new OffscreenCanvas(width, height);
    this.#gl = mustHave(canvas.getContext('webgl2', { alpha: false, antialias: false }), 'WebGL 2');
    this.#gl.getExtension('EXT_color_buffer_float');
    this.#createTexture('game', game.width, game.height, { data: game.rgba });
  }

  draw(passes: ShaderPass[]): Uint8Array {
    for (const pass of passes) this.#drawPass(pass);
    const pixels = readPixels(this.#gl, this.#width, this.#height);
    loseContext(this.#gl);
    return pixels;
  }

  #createTexture(name: string, width: number, height: number, { isFloat, isLinear, data }: TextureOptions): Texture {
    const gl = this.#gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, isLinear ? gl.LINEAR : gl.NEAREST);
    const format = isFloat ? gl.RGBA16F : gl.RGBA8;
    const type = isFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGBA, type, data ?? null);
    const created = { texture, width, height };
    this.#textures.set(name, created);
    return created;
  }

  #compile(kind: number, code: string): WebGLShader {
    const gl = this.#gl;
    const shader = mustHave(gl.createShader(kind), 'a shader');
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    const log = gl.getShaderInfoLog(shader) ?? '';
    const wrongLines = code.split('\n').filter((_line, i) => log.includes(`0:${i + 1}:`));
    throw new Error([log, ...wrongLines].join('\n'));
  }

  #link([vertex, fragment]: ShaderCode): WebGLProgram {
    const gl = this.#gl;
    const program = gl.createProgram();
    gl.attachShader(program, this.#compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, this.#compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? '');
    return program;
  }

  #drawPass({ code, reads, writes, scale = 1, ...options }: ShaderPass): void {
    const gl = this.#gl;
    const source = mustHave(this.#textures.get(reads.Source), reads.Source);
    const width = writes ? Math.round(source.width * scale) : this.#width;
    const height = writes ? Math.round(source.height * scale) : this.#height;
    const program = this.#link(code);
    const target = writes ? this.#createTexture(writes, width, height, options) : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target && gl.createFramebuffer());
    if (target) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const setSize = (name: string, size: { width: number; height: number }) =>
      gl.uniform4f(uniform(name), size.width, size.height, 1 / size.width, 1 / size.height);
    setSize('SourceSize', source);
    setSize('OriginalSize', this.#game);
    setSize('OutputSize', { width, height });
    gl.uniform1f(uniform('isUpsideDown'), target ? 0 : 1);
    for (const [i, [sampler, name]] of Object.entries(reads).entries()) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, mustHave(this.#textures.get(name), name).texture);
      gl.uniform1i(uniform(sampler), i);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export const drawWithShaders = (game: RgbaFrame, width: number, height: number, passes: ShaderPass[]): Uint8Array =>
  new ShaderChain(game, width, height).draw(passes);
