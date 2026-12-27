export const shaderHeader = (
  samplers: string | string[],
  precision: 'highp' | 'mediump' = 'highp',
): string => `#version 300 es
precision ${precision} float; precision highp int; precision ${precision} sampler2D;
uniform sampler2D ${String(samplers)};
uniform highp vec2 src, dst;
#define T(t, x, y) texelFetch(t, clamp(p + ivec2(x, y), ivec2(0), textureSize(t, 0) - 1), 0)
#define G(x, y) T(game, x, y).bgr
#define AT (vec2(gl_FragCoord.x, dst.y - gl_FragCoord.y) / dst * src)
`;
