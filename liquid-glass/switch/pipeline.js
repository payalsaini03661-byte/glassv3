/**
 * WebGL2 Liquid Glass Switch compositor using the shared core/ shaders & FBO helpers.
 * Mirrors SwitchModernVisualElement.cpp + LiquidLensView (Small) + MaterialView.cpp:
 *  - Off well (tertiaryLabel continuous capsule 63x28 r=14)
 *  - Sliding Track@3x.png gradient reveal tinted by systemGreen (wellSpring 0.68 / 0.4)
 *  - Solid white resting thumb (37x24) -> lifted LiquidLensStyle::Small glass (58x38.33)
 *  - Exact MaterialView.cpp:422-436 unsquared active=1.0 layer opacity!
 */

import { FULLSCREEN_VERTEX_GLSL, COMMON_GLSL } from '../core/shaders/common.glsl.js';
import { SDF_ELEMENT_GLSL } from '../core/shaders/sdfElement.glsl.js';
import { GLASS_BACKGROUND_FRAG_GLSL, GLASS_FOREGROUND_FRAG_GLSL } from '../core/shaders/glass.glsl.js';
import { SDF_HIGHLIGHT_FRAG_GLSL, DISPLACEMENT_WARP_FRAG_GLSL } from '../core/shaders/sdfEffect.glsl.js';
import {
  BLIT_FRAG_GLSL,
  INNER_SHADOW_FRAG_GLSL,
  BINOMIAL_DOWNSAMPLE_FRAG_GLSL,
  SOLID_CAPSULE_FRAG_GLSL,
  BLUR_CAPSULE_FRAG_GLSL,
} from '../core/shaders/filters.glsl.js';
import {
  createProgram,
  createRenderTarget,
  resizeRenderTarget,
  buildBinomialMipmap,
} from '../core/gl/glUtils.js';
import {
  resolveGlass,
  interpolateGlass,
  createIdentityGlass,
  HIGHLIGHT_VIBRANCY,
} from '../core/glass/materialProvider.js';
import {
  buildGlassBackgroundUniforms,
  buildGlassForegroundUniforms,
} from '../core/glass/renderParams.js';

const WELL_TRACK_GRADIENT_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTrackTex;
uniform vec2 uViewportSize;
uniform vec2 uWellCenter;
uniform vec2 uWellHalfSize;
uniform float uWellRadius;
uniform float uImageLeft;
uniform float uImageWidth;
uniform vec4 uOnTint;
uniform float uOpacity;
uniform int uFlipX;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

void main() {
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 p = logicalPos - uWellCenter;
    vec2 blend = continuousCornerBlend(uWellHalfSize, uWellRadius);
    float d = sdfElementTexel(p, uWellHalfSize, uWellRadius, blend, 0.0).x;
    float fw = max(fwidth(d), 1e-4);
    float clip = saturate(-d / fw + 0.5);
    if (clip <= 0.001) {
        discard;
    }
    float u = (logicalPos.x - uImageLeft) / max(uImageWidth, 1e-4);
    if (uFlipX != 0) u = 1.0 - u;
    float texA = texture(uTrackTex, vec2(clamp(u, 0.0, 1.0), 0.5)).a;
    float a = saturate(texA * clip * uOnTint.a * uOpacity);
    if (a <= 0.001) {
        discard;
    }
    fragColor = vec4(uOnTint.rgb * a, a);
}
`;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class SwitchGLPipeline {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is not supported in this browser.');
    }
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.progBlit = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BLIT_FRAG_GLSL, 'blit');
    this.progCapsule = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SOLID_CAPSULE_FRAG_GLSL, 'capsule');
    this.progWellGrad = createProgram(gl, FULLSCREEN_VERTEX_GLSL, WELL_TRACK_GRADIENT_FRAG_GLSL, 'wellGrad');
    this.progBlurCapsule = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BLUR_CAPSULE_FRAG_GLSL, 'blurCapsule');
    this.progGlassBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_BACKGROUND_FRAG_GLSL, 'glassBg');
    this.progGlassFg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_FOREGROUND_FRAG_GLSL, 'glassFg');
    this.progHighlight = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SDF_HIGHLIGHT_FRAG_GLSL, 'sdfHighlight');
    this.progWarp = createProgram(gl, FULLSCREEN_VERTEX_GLSL, DISPLACEMENT_WARP_FRAG_GLSL, 'warp');
    this.progInnerShadow = createProgram(gl, FULLSCREEN_VERTEX_GLSL, INNER_SHADOW_FRAG_GLSL, 'innerShadow');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'binomialDownsample');

    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.rtScene = createRenderTarget(gl, 2, 2, true);
    this.rtLensBg = createRenderTarget(gl, 2, 2, true);
    this.rtLensComposite = createRenderTarget(gl, 2, 2, false);

    // Default 2x1 fallback texture until Track@3x.png loads
    this.trackTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.trackTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 2, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255, 255, 255, 255, 0]));
    gl.bindTexture(gl.TEXTURE_2D, null);

    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');
    this.backdropImage = null;
    this.backdropDirty = true;
    this.fboBaseDirty = true;
    this.lastDirtyRect = null;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.identityGlass = createIdentityGlass();
  }

  setBackdropImage(img) {
    this.backdropImage = img;
    this.backdropDirty = true;
  }

  setTrackGradientImage(img) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.trackTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  resize(cssWidth, cssHeight, dpr) {
    const pw = Math.max(2, Math.round(cssWidth * dpr));
    const ph = Math.max(2, Math.round(cssHeight * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.width !== cssWidth || this.height !== cssHeight || this.dpr !== dpr) {
      this.width = cssWidth;
      this.height = cssHeight;
      this.dpr = dpr;
      resizeRenderTarget(this.gl, this.rtBackdrop, pw, ph);
      resizeRenderTarget(this.gl, this.rtScene, pw, ph);
      resizeRenderTarget(this.gl, this.rtLensBg, pw, ph);
      resizeRenderTarget(this.gl, this.rtLensComposite, pw, ph);
      this.backdropDirty = true;
      this.fboBaseDirty = true;
      this.lastDirtyRect = null;
    }
  }

  updateBackdropTexture(fit = 'cover', mode = 'image') {
    const gl = this.gl;
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    this.backdropCanvas.width = pw;
    this.backdropCanvas.height = ph;
    const ctx = this.backdropCtx;

    if (mode === 'dark') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, pw, ph);
    } else if (mode === 'light') {
      ctx.fillStyle = '#ecebe7';
      ctx.fillRect(0, 0, pw, ph);
    } else if (this.backdropImage && this.backdropImage.complete && this.backdropImage.naturalWidth > 0) {
      const iw = this.backdropImage.naturalWidth;
      const ih = this.backdropImage.naturalHeight;
      const scale = fit === 'contain' ? Math.min(pw / iw, ph / ih) : Math.max(pw / iw, ph / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, pw, ph);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(this.backdropImage, (pw - dw) * 0.5, (ph - dh) * 0.5, dw, dh);
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, pw, ph);
      grad.addColorStop(0, '#0f3f4a');
      grad.addColorStop(0.5, '#115e63');
      grad.addColorStop(1, '#082c36');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, pw, ph);
    }

    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.backdropCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    buildBinomialMipmap(gl, this.rtBackdrop, this.progDownsample, this.vao);
    this.backdropDirty = false;
    this.fboBaseDirty = true;
    this.lastDirtyRect = null;
  }

  copyFboRect(srcFbo, dstFbo, rect) {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h, rect.x, rect.y, rect.x + rect.w, rect.y + rect.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  applyScissor(rect) {
    const gl = this.gl;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(rect.x, rect.y, rect.w, rect.h);
  }

  drawFullscreenQuad() {
    this.gl.bindVertexArray(this.vao);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
  }

  blitToCurrent(texture, opacity = 1.0) {
    const gl = this.gl;
    gl.useProgram(this.progBlit.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.progBlit.uniforms.uTexture, 0);
    gl.uniform1f(this.progBlit.uniforms.uOpacity, opacity);
    this.drawFullscreenQuad();
  }

  drawCapsule(cx, cy, hw, hh, radius, color, opacity) {
    const gl = this.gl;
    const u = this.progCapsule.uniforms;
    gl.useProgram(this.progCapsule.program);
    gl.uniform2f(u.uViewportSize, this.width, this.height);
    gl.uniform2f(u.uCenter, cx, cy);
    gl.uniform2f(u.uHalfSize, Math.max(hw, 0.001), Math.max(hh, 0.001));
    gl.uniform1f(u.uCornerRadius, radius);
    gl.uniform4f(u.uColor, color.r, color.g, color.b, color.a);
    gl.uniform1f(u.uOpacity, opacity);
    gl.uniform1i(u.uUseClip, 0);
    gl.uniform2f(u.uClipCenter, 0, 0);
    gl.uniform2f(u.uClipHalfSize, 1, 1);
    gl.uniform1f(u.uClipRadius, 0);
    gl.uniform1i(u.uShadowOnly, 0);
    gl.uniform2f(u.uShadowOffset, 0, 0);
    gl.uniform1f(u.uShadowRadius, 1);
    this.drawFullscreenQuad();
  }

  applyGlassUniforms(prog, p, vw, vh, cx, cy, hw, hh, radius, opacity) {
    const gl = this.gl;
    const u = prog.uniforms;
    gl.useProgram(prog.program);
    gl.uniform2f(u.uViewportSize, vw, vh);
    gl.uniform2f(u.uCenter, cx, cy);
    gl.uniform2f(u.uHalfSize, hw, hh);
    gl.uniform1f(u.uCornerRadius, radius);
    gl.uniform1f(u.uOvalization, 0.0);
    gl.uniform1f(u.uOpacity, opacity);
    gl.uniform4fv(u.uUvMatrix, p.uvMatrix);
    gl.uniform4fv(u.uRefraction, p.refraction);
    gl.uniform4fv(u.uOuterAndBlur, p.outerAndBlur);
    gl.uniform4fv(u.uBlurDistances, p.blurDistances);
    gl.uniform4fv(u.uBlurWidths, p.blurWidths);
    gl.uniform4fv(u.uBlurFill, p.blurFill);
    gl.uniform4fv(u.uFaceMatrix0, p.faceMatrix0);
    gl.uniform4fv(u.uFaceMatrix1, p.faceMatrix1);
    gl.uniform4fv(u.uFaceMatrix2, p.faceMatrix2);
    gl.uniform4fv(u.uFaceAndClamp, p.faceAndClamp);
    gl.uniform4fv(u.uBleedMatrix0, p.bleedMatrix0);
    gl.uniform4fv(u.uBleedMatrix1, p.bleedMatrix1);
    gl.uniform4fv(u.uBleedMatrix2, p.bleedMatrix2);
    gl.uniform4fv(u.uBleedParams, p.bleedParams);
    gl.uniform4fv(u.uBleedBand, p.bleedBand);
    gl.uniform4fv(u.uDispersion, p.dispersion);
    gl.uniform4fv(u.uDirections, p.directions);
    gl.uniform4fv(u.uRimGeometry, p.rimGeometry);
    gl.uniform4fv(u.uRimStyle, p.rimStyle);
    gl.uniform4fv(u.uRingGeometry, p.ringGeometry);
    gl.uniform4fv(u.uRingStyle, p.ringStyle);
    gl.uniform4fv(u.uShadowGeometry, p.shadowGeometry);
    gl.uniform4fv(u.uShadowBackdrop, p.shadowBackdrop);
    gl.uniform4fv(u.uShadowMatrix0, p.shadowMatrix0);
    gl.uniform4fv(u.uShadowMatrix1, p.shadowMatrix1);
    gl.uniform4fv(u.uShadowMatrix2, p.shadowMatrix2);
    gl.uniform4fv(u.uShadowBlend, p.shadowBlend);
    gl.uniform4fv(u.uToneHold, p.toneHold);
    gl.uniform1i(u.uFlags, p.flags);
  }

  applyHighlightUniforms(vw, vh, cx, cy, hw, hh, radius, spread, opacity, backdropTex) {
    const gl = this.gl;
    const u = this.progHighlight.uniforms;
    gl.useProgram(this.progHighlight.program);
    gl.uniform2f(u.uViewportSize, vw, vh);
    gl.uniform2f(u.uCenter, cx, cy);
    gl.uniform2f(u.uHalfSize, hw, hh);
    gl.uniform1f(u.uCornerRadius, radius);
    gl.uniform1f(u.uOvalization, 0.0);
    gl.uniform1f(u.uHighlightSpread, spread);
    gl.uniform1f(u.uOpacity, opacity);
    gl.uniform4f(u.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
    gl.uniform4f(u.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
    gl.uniform4f(u.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
    gl.uniform1f(u.uBias, HIGHLIGHT_VIBRANCY[4]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, backdropTex);
    gl.uniform1i(u.uBackdrop, 0);
  }

  computeDirtyRect(well, lens, scale, dpr, pw, ph) {
    const pad = 42 * scale;
    const minX = Math.min(well.x, lens.x) - pad;
    const maxX = Math.max(well.x + well.width, lens.x + lens.width) + pad;
    const minY = Math.min(well.y, lens.y) - pad;
    const maxY = Math.max(well.y + well.height, lens.y + lens.height) + pad;
    const x0 = Math.max(0, Math.floor(minX * dpr));
    const x1 = Math.min(pw, Math.ceil(maxX * dpr));
    const glY0 = Math.max(0, ph - Math.ceil(maxY * dpr));
    const glY1 = Math.min(ph, ph - Math.floor(minY * dpr));
    return { x: x0, y: glY0, w: Math.max(1, x1 - x0), h: Math.max(1, glY1 - glY0) };
  }

  unionRects(a, b, pw, ph) {
    if (!a) return b;
    const x0 = Math.max(0, Math.min(a.x, b.x));
    const y0 = Math.max(0, Math.min(a.y, b.y));
    const x1 = Math.min(pw, Math.max(a.x + a.w, b.x + b.w));
    const y1 = Math.min(ph, Math.max(a.y + a.h, b.y + b.h));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  render(state, config) {
    const gl = this.gl;
    const backdropMode = config.backdrop?.mode || 'image';
    if (this.backdropDirty || this.lastBackdropMode !== backdropMode) {
      this.lastBackdropMode = backdropMode;
      this.updateBackdropTexture(config.backdrop.fit, backdropMode);
    }

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const vw = this.width;
    const vh = this.height;
    const dpr = this.dpr;
    const dark = config.theme === 'dark';
    const sc = state.scale;

    if (this.fboBaseDirty) {
      const full = { x: 0, y: 0, w: pw, h: ph };
      this.copyFboRect(this.rtBackdrop.fbo, this.rtScene.fbo, full);
      buildBinomialMipmap(gl, this.rtScene, this.progDownsample, this.vao);
      this.copyFboRect(this.rtBackdrop.fbo, this.rtLensBg.fbo, full);
      buildBinomialMipmap(gl, this.rtLensBg, this.progDownsample, this.vao);
      this.copyFboRect(this.rtBackdrop.fbo, this.rtLensComposite.fbo, full);
      this.fboBaseDirty = false;
    }

    const well = state.wellRect;
    const l = state.lensRect;
    const lCx = l.x + l.width * 0.5;
    const lCy = l.y + l.height * 0.5;
    const lRadius = Math.min(l.width, l.height) * 0.5;
    const lift = clamp(state.lift, 0, 1);
    const expansion = clamp(state.expansion, 0, 1);
    const elemAlpha = state.enabled ? 1.0 : config.colors.disabledAlpha;

    const currDirty = this.computeDirtyRect(well, l, sc, dpr, pw, ph);
    const frameDirty = this.unionRects(this.lastDirtyRect, currDirty, pw, ph);

    // ─── PASS 1: Backdrop + SwitchWell + Sliding Track@3x.png gradient → rtScene ───
    this.copyFboRect(this.rtBackdrop.fbo, this.rtScene.fbo, frameDirty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtScene.fbo);
    gl.viewport(0, 0, pw, ph);
    this.applyScissor(frameDirty);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const offColor = dark ? config.colors.offTrackDark : config.colors.offTrackLight;
    const onTint = config.colors.onTintOverride || (dark ? config.colors.onTintDark : config.colors.onTintLight);
    const wCx = well.x + well.width * 0.5;
    const wCy = well.y + well.height * 0.5;
    this.drawCapsule(wCx, wCy, well.width * 0.5, well.height * 0.5, well.radius, offColor, elemAlpha);

    if (state.wellStatic) {
      if (state.on) {
        this.drawCapsule(wCx, wCy, well.width * 0.5, well.height * 0.5, well.radius, onTint, elemAlpha);
      }
    } else {
      const u = this.progWellGrad.uniforms;
      gl.useProgram(this.progWellGrad.program);
      gl.uniform2f(u.uViewportSize, vw, vh);
      gl.uniform2f(u.uWellCenter, wCx, wCy);
      gl.uniform2f(u.uWellHalfSize, well.width * 0.5, well.height * 0.5);
      gl.uniform1f(u.uWellRadius, well.radius);
      gl.uniform1f(u.uImageLeft, state.wellImageX);
      gl.uniform1f(u.uImageWidth, state.wellImageWidth);
      gl.uniform4f(u.uOnTint, onTint.r, onTint.g, onTint.b, onTint.a);
      gl.uniform1f(u.uOpacity, elemAlpha);
      gl.uniform1i(u.uFlipX, config.rtl ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.trackTex);
      gl.uniform1i(u.uTrackTex, 0);
      this.drawFullscreenQuad();
    }

    gl.disable(gl.SCISSOR_TEST);
    buildBinomialMipmap(gl, this.rtScene, this.progDownsample, this.vao, frameDirty);

    // Resolve exact LiquidLensStyle::Small ('slider') glass recipe
    // Note: l.width / l.height are already in scaled CSS points, so sourceScale stays `dpr`.
    const effScale = config.displayScale === 'auto' ? dpr : Math.max(1, Number(config.displayScale) || dpr);
    const controlTint = state.on ? onTint : offColor;
    const lensGlassLifted = resolveGlass('slider', { width: l.width, height: l.height }, config.theme, effScale, controlTint);
    const lensGlassInterp = interpolateGlass(this.identityGlass, lensGlassLifted, lift);
    const lensParams = buildGlassBackgroundUniforms(lensGlassInterp, pw, ph, dpr, true);
    const lensFgParams = buildGlassForegroundUniforms(lensGlassInterp, pw, ph, dpr);

    // ─── PASS 2: Small-lens backgroundWarp (50-41*exp) + backgroundBlur (6*(1-exp)) ───
    this.copyFboRect(this.rtScene.fbo, this.rtLensBg.fbo, frameDirty);
    const restingOpacity = 1 - lift < 1 / 512 ? 0 : 1 - lift;
    if (lift > 1 / 512 && config.lens.warpsContentBelow) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensBg.fbo);
      this.applyScissor(frameDirty);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const warpAmount = (config.lens.smallBackgroundWarpStart - config.lens.smallBackgroundWarpDelta * expansion) * sc;
      gl.useProgram(this.progWarp.program);
      gl.uniform2f(this.progWarp.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progWarp.uniforms.uCenter, lCx, lCy);
      gl.uniform2f(this.progWarp.uniforms.uHalfSize, l.width * 0.5, l.height * 0.5);
      gl.uniform1f(this.progWarp.uniforms.uCornerRadius, lRadius);
      gl.uniform1f(this.progWarp.uniforms.uOvalization, 0.5);
      gl.uniform1f(this.progWarp.uniforms.uMapHeight, 36.0 * sc);
      gl.uniform1f(this.progWarp.uniforms.uAmount, warpAmount);
      gl.uniform1f(this.progWarp.uniforms.uOpacity, lift);
      gl.uniform1i(this.progWarp.uniforms.uClipToLens, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScene.texture);
      gl.uniform1i(this.progWarp.uniforms.uSource, 0);
      this.drawFullscreenQuad();

      const blurRadius = Math.max(0, config.lens.smallBackgroundBlurMax * (1 - expansion));
      if (blurRadius > 0.05) {
        const sigma = blurRadius * dpr * sc * 2.0;
        const lod = 0.5 * Math.log2(Math.max(1.0, 1.0 + (12.0 / 11.0) * sigma * sigma));
        gl.useProgram(this.progBlurCapsule.program);
        gl.uniform2f(this.progBlurCapsule.uniforms.uViewportSize, vw, vh);
        gl.uniform2f(this.progBlurCapsule.uniforms.uCenter, lCx, lCy);
        gl.uniform2f(this.progBlurCapsule.uniforms.uHalfSize, l.width * 0.5, l.height * 0.5);
        gl.uniform1f(this.progBlurCapsule.uniforms.uCornerRadius, lRadius);
        gl.uniform1f(this.progBlurCapsule.uniforms.uBlurLod, lod);
        gl.uniform1f(this.progBlurCapsule.uniforms.uOpacity, lift);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtScene.texture);
        gl.uniform1i(this.progBlurCapsule.uniforms.uSource, 0);
        this.drawFullscreenQuad();
      }
      gl.disable(gl.SCISSOR_TEST);
    }

    // ─── PASS 3: rtLensComposite = rtLensBg + white resting knob + lifted glass + innerShadow ───
    this.copyFboRect(this.rtLensBg.fbo, this.rtLensComposite.fbo, frameDirty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
    this.applyScissor(frameDirty);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (restingOpacity > 0) {
      this.drawCapsule(lCx, lCy, l.width * 0.5, l.height * 0.5, lRadius, config.colors.knobRestingColor, restingOpacity * elemAlpha);
    }

    if (lift > 1 / 512) {
      this.copyFboRect(this.rtLensComposite.fbo, this.rtLensBg.fbo, frameDirty);
      buildBinomialMipmap(gl, this.rtLensBg, this.progDownsample, this.vao, frameDirty);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
      gl.viewport(0, 0, pw, ph);
      this.applyScissor(frameDirty);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      // MaterialView.cpp:433: active = 1.0 (unsquared!)
      this.applyGlassUniforms(
        this.progGlassBg, lensParams, vw, vh,
        lCx, lCy, l.width * 0.5, l.height * 0.5, lRadius,
        1.0
      );
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtLensBg.texture);
      gl.uniform1i(this.progGlassBg.uniforms.uSource, 0);
      this.drawFullscreenQuad();

      gl.useProgram(this.progInnerShadow.program);
      gl.uniform2f(this.progInnerShadow.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progInnerShadow.uniforms.uCenter, lCx, lCy);
      gl.uniform2f(this.progInnerShadow.uniforms.uHalfSize, l.width * 0.5, l.height * 0.5);
      gl.uniform1f(this.progInnerShadow.uniforms.uCornerRadius, lRadius);
      gl.uniform1f(this.progInnerShadow.uniforms.uShadowRadius, config.lens.innerShadowRadius * lift * sc);
      gl.uniform1f(this.progInnerShadow.uniforms.uShadowOffsetY, config.lens.innerShadowOffsetY * lift * sc);
      gl.uniform1f(this.progInnerShadow.uniforms.uOpacity, config.lens.innerShadowOpacity * lift);
      this.drawFullscreenQuad();
    }

    // ─── PASS 4: Blit composite to screen ───
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    this.blitToCurrent(this.rtLensComposite.texture, 1.0);

    // ─── PASS 5: Foreground + 4-lobe specular highlight ───
    if (lift > 1 / 512) {
      this.applyScissor(frameDirty);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(this.progGlassFg.program);
      gl.uniform2f(this.progGlassFg.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progGlassFg.uniforms.uCenter, lCx, lCy);
      gl.uniform2f(this.progGlassFg.uniforms.uHalfSize, l.width * 0.5, l.height * 0.5);
      gl.uniform1f(this.progGlassFg.uniforms.uCornerRadius, lRadius);
      gl.uniform1f(this.progGlassFg.uniforms.uOpacity, 1.0);
      gl.uniform4fv(this.progGlassFg.uniforms.uUvMatrix, lensFgParams.uvMatrix);
      gl.uniform4fv(this.progGlassFg.uniforms.uRefraction, lensFgParams.refraction);
      gl.uniform4fv(this.progGlassFg.uniforms.uDispersion, lensFgParams.dispersion);
      gl.uniform4fv(this.progGlassFg.uniforms.uDirections, lensFgParams.directions);
      gl.uniform4fv(this.progGlassFg.uniforms.uEdgeFade, lensFgParams.edgeFade);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtLensComposite.texture);
      gl.uniform1i(this.progGlassFg.uniforms.uSource, 0);
      this.drawFullscreenQuad();

      this.applyHighlightUniforms(
        vw, vh, lCx, lCy, l.width * 0.5, l.height * 0.5, lRadius,
        lensGlassLifted.highlightSpread, lift,
        this.rtLensComposite.texture
      );
      this.drawFullscreenQuad();
      gl.disable(gl.SCISSOR_TEST);
    }

    this.lastDirtyRect = currDirty;
  }
}
