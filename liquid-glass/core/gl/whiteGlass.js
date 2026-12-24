/**
 * Shared white-background Liquid Glass helper for ALL components in liquid-glass/ & site/.
 *
 * Automatic switching rule (user spec):
 *   - backdropMode === 'light' || 'white' (#FFFFFF pure white) -> NEW white-ready shader
 *   - backdropMode === 'image' || 'dark' (#000000 black)       -> CLASSIC UiUi / IPR shader
 */

import { FULLSCREEN_VERTEX_GLSL } from '../shaders/common.glsl.js';
import { WHITE_GLASS_FRAG_GLSL } from '../shaders/whiteGlass.glsl.js';
import { MAX_GLASS_GROUP_PLATTERS } from '../shaders/glassGroup.glsl.js';
import { createProgram } from './glUtils.js';

export function shouldUseWhiteGlass(backdropMode) {
  return backdropMode === 'light' || backdropMode === 'white';
}

export function createWhiteGlassProgram(gl, label = 'whiteGlass') {
  return createProgram(gl, FULLSCREEN_VERTEX_GLSL, WHITE_GLASS_FRAG_GLSL, label);
}

const _rectsBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS * 4);
const _radiiBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS);

/**
 * Draws 1 capsule or up to 8 merged sdfUnion() capsules using the liquid-glass-main
 * white-ready lighting model (adaptive 0.85 px flank hairline + 18 px curvature shade +
 * 6 px sheen + bevel + ambientRim).
 *
 * Caller binds the target framebuffer and scissor rect before calling.
 */
export function drawWhiteGlass(gl, prog, opts) {
  const {
    width,
    height,
    dpr,
    items,           // [{ cx, cy, halfW, halfH, radius }]
    smoothness = 0,
    dark = false,
    clear = false,
    shadowY = 7.0,
    shadowSigma = 2.2,
    shadowAlpha = null,
    light = [0.0, -1.0],
    opacity = 1.0,
    sourceTex,
    backdropTex = sourceTex,
    vao,
  } = opts;

  const count = Math.min(MAX_GLASS_GROUP_PLATTERS, items.length);
  if (count <= 0) return;

  _rectsBuf.fill(0);
  _radiiBuf.fill(0);
  let minSide = Infinity;
  for (let i = 0; i < count; i++) {
    const it = items[i];
    _rectsBuf[i * 4 + 0] = it.cx;
    _rectsBuf[i * 4 + 1] = it.cy;
    _rectsBuf[i * 4 + 2] = Math.max(0.5, it.halfW);
    _rectsBuf[i * 4 + 3] = Math.max(0.5, it.halfH);
    _radiiBuf[i] = it.radius;
    minSide = Math.min(minSide, it.halfW * 2, it.halfH * 2);
  }

  const shorter = Math.max(1, Number.isFinite(minSide) ? minSide : 44);
  const bezel = Math.min(20, shorter * (clear ? 0.36 : 0.25));
  const pull = Math.min(clear ? 1.3 : 1.0, 120 / shorter);
  const frostSigma = (clear ? 0 : 10) * dpr;
  const frostLod = frostSigma > 0 ? 0.5 * Math.log2(Math.max(1.0, 1.0 + (12.0 / 11.0) * frostSigma * frostSigma)) : 0;
  const rimSigma = 6 * dpr;
  const rimLod = 0.5 * Math.log2(Math.max(1.0, 1.0 + (12.0 / 11.0) * rimSigma * rimSigma));

  const u = prog.uniforms;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(prog.program);
  gl.uniform2f(u.uViewportSize, width, height);
  gl.uniform1f(u.uPixel, 1.0 / Math.max(1, dpr));
  gl.uniform1i(u.uCount, count);
  gl.uniform4fv(u['uRects[0]'], _rectsBuf);
  gl.uniform1fv(u['uRadii[0]'], _radiiBuf);
  gl.uniform1f(u.uSmoothness, smoothness);
  gl.uniform1i(u.uFrosted, clear ? 0 : 1);
  gl.uniform1f(u.uFrostLod, frostLod);
  gl.uniform1f(u.uRimLod, rimLod);

  if (dark) {
    gl.uniform4f(u.uFace, 30 / 255, 0.83, 0.405, 1.3);
    gl.uniform4f(u.uLighting, clear ? 0.22 : 0.275, 0.0825, clear ? 0.34 : 0.46, 0.0);
  } else {
    gl.uniform4f(u.uFace, 128 / 255, 0.55, 0.06, 1.2);
    gl.uniform4f(u.uLighting, clear ? 0.165 : 0.198, 0.099, clear ? 0.34 : 0.38, 0.30);
  }
  gl.uniform4f(u.uOptics, bezel, pull, dark ? 1.0 : 0.0, 0.0);

  const effShadowAlpha = shadowAlpha != null ? shadowAlpha : (dark ? 0.28 : 0.012);
  gl.uniform4f(u.uShadow, 0.0, shadowY, shadowSigma, effShadowAlpha);
  const lx = light[0];
  const ly = light[1];
  const lLen = Math.hypot(lx, ly);
  gl.uniform2f(u.uLight, lLen > 1e-4 ? lx / lLen : 0.0, lLen > 1e-4 ? ly / lLen : -1.0);
  gl.uniform1f(u.uOpacity, opacity);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, sourceTex);
  gl.uniform1i(u.uSource, 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, backdropTex);
  gl.uniform1i(u.uBackdrop, 1);

  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
