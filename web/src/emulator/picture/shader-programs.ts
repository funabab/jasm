import { isNumber } from '../../shared/guards.ts';
import { shaderHeader } from './shader-header.ts';
import { DRAW_DOUBLED_PICTURE } from './simple-upscalers.ts';
import type { UpscalerId } from './upscaler-options.ts';
import { UPSCALER_PASSES } from './upscalers.ts';
import type { Pass } from './upscalers.ts';

export interface Program {
  program: WebGLProgram;
  fragmentShader: WebGLShader;
  uniforms?: Record<string, WebGLUniformLocation | null>;
}
interface PreparedUpscaler {
  passes?: Pass[];
  hasFailed?: boolean;
  isReady?: boolean;
}

const VERTEX_SHADER = `#version 300 es
void main() { gl_Position = vec4(float(gl_VertexID & 1) * 4.0 - 1.0, float(gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

function compileShader(gl: WebGL2RenderingContext, kind: number, code: string): WebGLShader {
  const shader = gl.createShader(kind);
  if (!shader) throw new Error('the graphics card makes no shader');
  gl.shaderSource(shader, code);
  gl.compileShader(shader);
  return shader;
}

export class ShaderPrograms {
  private readonly gl: WebGL2RenderingContext;
  private readonly canDrawFloats: boolean;
  private readonly onNetworkLoaded: () => void;
  private readonly vertexShader: WebGLShader;
  private readonly parallelCompile: KHR_parallel_shader_compile | null;
  private readonly upscalers: Partial<Record<UpscalerId, PreparedUpscaler>> = {};
  private readonly programs = new Map<string, Program>();
  private isDiscarded = false;

  constructor(gl: WebGL2RenderingContext, canDrawFloats: boolean, onNetworkLoaded: () => void) {
    this.gl = gl;
    this.canDrawFloats = canDrawFloats;
    this.onNetworkLoaded = onNetworkLoaded;
    this.vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    this.parallelCompile = gl.getExtension('KHR_parallel_shader_compile');
  }

  discard(): void {
    this.isDiscarded = true;
  }

  get(code: string): Program | undefined {
    return this.programs.get(code);
  }

  isReady(id: UpscalerId): boolean {
    return !!this.upscalers[id]?.isReady;
  }

  passesWhenReady(id: UpscalerId): Pass[] | 'preparing' | 'failed' {
    const upscaler = (this.upscalers[id] ??= this.prepare(id));
    if (upscaler.hasFailed) return 'failed';
    if (!upscaler.passes) return 'preparing';
    if (upscaler.isReady) return upscaler.passes;
    const programs = [...new Set(upscaler.passes.flatMap((pass) => this.programs.get(pass.code) ?? []))];
    if (!this.areCompiled(programs)) return 'preparing';
    for (const program of programs) {
      if (program.uniforms) continue;
      if (!this.isLinked(program, id)) {
        if (!this.gl.isContextLost()) upscaler.hasFailed = true;
        return 'failed';
      }
      program.uniforms = this.findUniforms(program);
    }
    upscaler.isReady = true;
    return upscaler.passes;
  }

  private prepare(id: UpscalerId): PreparedUpscaler {
    const passes = UPSCALER_PASSES[id];
    if (passes) this.build(passes);
    else if (!this.canDrawFloats) return { hasFailed: true };
    const upscaler: PreparedUpscaler = { passes };
    if (!passes) void this.loadNetwork(upscaler);
    return upscaler;
  }

  private loadNetwork(upscaler: PreparedUpscaler) {
    return import('./artcnn.ts').then(
      ({ createArtCnnPasses }) => {
        if (this.isDiscarded || this.gl.isContextLost()) return;
        const passes = createArtCnnPasses({ shaderHeader, enlargeShader: DRAW_DOUBLED_PICTURE });
        this.build(passes);
        upscaler.passes = passes;
        this.onNetworkLoaded();
      },
      (e) => {
        upscaler.hasFailed = true;
        console.warn('ArtCNN did not load:', e);
        this.onNetworkLoaded();
      },
    );
  }

  private areCompiled(programs: Program[]) {
    const { gl, parallelCompile } = this;
    return (
      !parallelCompile ||
      programs.every(({ program }) => gl.getProgramParameter(program, parallelCompile.COMPLETION_STATUS_KHR))
    );
  }

  private isLinked({ program, fragmentShader }: Program, id: UpscalerId) {
    const { gl } = this;
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return true;
    if (!gl.isContextLost())
      console.warn(
        `${id} does not work on this graphics card:`,
        gl.getShaderInfoLog(fragmentShader) || gl.getProgramInfoLog(program),
      );
    return false;
  }

  private findUniforms({ program }: Program) {
    const { gl } = this;
    const uniforms: Program['uniforms'] = {};
    const count: unknown = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = isNumber(count) ? count : 0; i--;) {
      const name = gl.getActiveUniform(program, i)?.name;
      if (name) uniforms[name] = gl.getUniformLocation(program, name);
    }
    return uniforms;
  }

  private build(passes: Pass[]) {
    const { gl } = this;
    for (const { code } of passes)
      if (!this.programs.has(code)) {
        const program = gl.createProgram();
        const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, code);
        gl.attachShader(program, this.vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.linkProgram(program);
        this.programs.set(code, { program, fragmentShader });
      }
    for (const pass of passes)
      if (pass.uniformData) {
        gl.bindBuffer(gl.UNIFORM_BUFFER, (pass.uniformBuffer = gl.createBuffer()));
        gl.bufferData(gl.UNIFORM_BUFFER, pass.uniformData, gl.STATIC_DRAW);
      }
  }
}
