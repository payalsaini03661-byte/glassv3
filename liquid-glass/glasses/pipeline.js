/**
 * WebGL2 compositor for core Liquid Glass cards & buttons using shared core/ engine:
 *  - GlassEffectStyle::Regular & GlassEffectStyle::Clear (exact GlassMaterialProvider recipes)
 *  - Exact 4-lobe SDF specular highlight on every card & pill
 *  - Real IPR sdfUnion() merging between Regular A & Regular B pills
 *  - Per-element FlexInteraction + touch glow on interactive cards & pills
 */

import { FULLSCREEN_VERTEX_GLSL } from '../core/shaders/common.glsl.js';
import { GLASS_BACKGROUND_FRAG_GLSL } from '../core/shaders/glass.glsl.js';
import { SDF_HIGHLIGHT_FRAG_GLSL } from '../core/shaders/sdfEffect.glsl.js';
import {
  GLASS_GROUP_BG_FRAG_GLSL,
  GLASS_GROUP_HIGHLIGHT_FRAG_GLSL,
  MAX_GLASS_GROUP_PLATTERS,
} from '../core/shaders/glassGroup.glsl.js';
import {
  BLIT_FRAG_GLSL,
  BINOMIAL_DOWNSAMPLE_FRAG_GLSL,
  FLEX_GLOW_FRAG_GLSL,
} from '../core/shaders/filters.glsl.js';
import {
  createProgram,
  createRenderTarget,
  resizeRenderTarget,
  buildBinomialMipmap,
  createEmptyTexture,
  clearAndResizeTexture,
  uploadCanvasRegion,
} from '../core/gl/glUtils.js';
import {
  GLOW_COVERAGE_EXTENT,
  makeBigGlowMatrix,
  makeLittleGlowMatrix,
  createGlowCoverageTexture,
} from '../core/gl/glow.js';
import {
  resolveGlass,
  HIGHLIGHT_VIBRANCY,
} from '../core/glass/materialProvider.js';
import { buildGlassBackgroundUniforms } from '../core/glass/renderParams.js';
import {
  shouldUseWhiteGlass,
  createWhiteGlassProgram,
  drawWhiteGlass,
} from '../core/gl/whiteGlass.js';

export class GlassesGLPipeline {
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
    if (!gl) throw new Error('WebGL2 is not supported in this browser.');
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.progBlit = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BLIT_FRAG_GLSL, 'blit');
    this.progGlassBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_BACKGROUND_FRAG_GLSL, 'glassBg');
    this.progHighlight = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SDF_HIGHLIGHT_FRAG_GLSL, 'sdfHighlight');
    this.progGroupBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_GROUP_BG_FRAG_GLSL, 'groupBg');
    this.progGroupHl = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_GROUP_HIGHLIGHT_FRAG_GLSL, 'groupHl');
    this.progWhiteGlass = createWhiteGlassProgram(gl, 'glassesWhiteGlass');
    this.progGlow = createProgram(gl, FULLSCREEN_VERTEX_GLSL, FLEX_GLOW_FRAG_GLSL, 'flexGlow');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'binomialDownsample');

    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.rtStatic = createRenderTarget(gl, 2, 2, false);
    this.rtSurface = createRenderTarget(gl, 2, 2, false);
    this.rtScratch = createRenderTarget(gl, 2, 2, false);

    this.glowCoverageTex = createGlowCoverageTexture(gl);
    this.bigGlowMatrix = makeBigGlowMatrix();
    this.littleGlowMatrixDark = makeLittleGlowMatrix(true);
    this.littleGlowMatrixLight = makeLittleGlowMatrix(false);

    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');
    this.backdropImage = null;
    this.backdropDirty = true;
    this.staticDirty = true;
    this.lastOverlayKey = '';
    this.lastStaticKey = '';
    this.lastDirtyRect = null;

    this.overlayCanvas = document.createElement('canvas');
    this.overlayCtx = this.overlayCanvas.getContext('2d');
    this.overlayTex = createEmptyTexture(gl, 2, 2);

    this.rectBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS * 4);
    this.radiiBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS);

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
  }

  setBackdropImage(img) {
    this.backdropImage = img;
    this.backdropDirty = true;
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
      resizeRenderTarget(this.gl, this.rtStatic, pw, ph);
      resizeRenderTarget(this.gl, this.rtSurface, pw, ph);
      resizeRenderTarget(this.gl, this.rtScratch, pw, ph);
      clearAndResizeTexture(this.gl, this.overlayTex, pw, ph);
      this.backdropDirty = true;
      this.staticDirty = true;
      this.lastOverlayKey = '';
      this.lastStaticKey = '';
      this.lastDirtyRect = null;
    }
  }

  updateBackdrop(fit = 'cover', mode = 'image') {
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
      ctx.fillStyle = '#0c0f14';
      ctx.fillRect(0, 0, pw, ph);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(this.backdropImage, (pw - iw * scale) * 0.5, (ph - ih * scale) * 0.5, iw * scale, ih * scale);
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, pw, ph);
      grad.addColorStop(0, '#10141b');
      grad.addColorStop(0.5, '#1d2735');
      grad.addColorStop(1, '#090c10');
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
    this.staticDirty = true;
    this.lastStaticKey = '';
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

  itemDirtyRect(item, padPt = 40) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const x0 = Math.max(0, Math.floor((item.cx - item.drawW * 0.5 - padPt) * this.dpr));
    const x1 = Math.min(pw, Math.ceil((item.cx + item.drawW * 0.5 + padPt) * this.dpr));
    const glY0 = Math.max(0, ph - Math.ceil((item.cy + item.drawH * 0.5 + padPt) * this.dpr));
    const glY1 = Math.min(ph, ph - Math.floor((item.cy - item.drawH * 0.5 - padPt) * this.dpr));
    return { x: x0, y: glY0, w: Math.max(1, x1 - x0), h: Math.max(1, glY1 - glY0) };
  }

  unionRects(a, b) {
    if (!a) return b;
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const x0 = Math.max(0, Math.min(a.x, b.x));
    const y0 = Math.max(0, Math.min(a.y, b.y));
    const x1 = Math.min(pw, Math.max(a.x + a.w, b.x + b.w));
    const y1 = Math.min(ph, Math.max(a.y + a.h, b.y + b.h));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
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

  copySurfaceToScratch(rect = null) {
    if (rect) {
      this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, rect);
      return;
    }
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.rtSurface.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.rtScratch.fbo);
    gl.blitFramebuffer(0, 0, this.rtSurface.width, this.rtSurface.height, 0, 0, this.rtSurface.width, this.rtSurface.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  bindGlassParams(u, params, vw, vh, ovalization) {
    const gl = this.gl;
    gl.uniform2f(u.uViewportSize, vw, vh);
    gl.uniform1f(u.uOvalization, ovalization);
    gl.uniform1f(u.uOpacity, 1.0);
    gl.uniform4fv(u.uUvMatrix, params.uvMatrix);
    gl.uniform4fv(u.uRefraction, params.refraction);
    gl.uniform4fv(u.uOuterAndBlur, params.outerAndBlur);
    gl.uniform4fv(u.uBlurDistances, params.blurDistances);
    gl.uniform4fv(u.uBlurWidths, params.blurWidths);
    gl.uniform4fv(u.uBlurFill, params.blurFill);
    gl.uniform4fv(u.uFaceMatrix0, params.faceMatrix0);
    gl.uniform4fv(u.uFaceMatrix1, params.faceMatrix1);
    gl.uniform4fv(u.uFaceMatrix2, params.faceMatrix2);
    gl.uniform4fv(u.uFaceAndClamp, params.faceAndClamp);
    gl.uniform4fv(u.uBleedMatrix0, params.bleedMatrix0);
    gl.uniform4fv(u.uBleedMatrix1, params.bleedMatrix1);
    gl.uniform4fv(u.uBleedMatrix2, params.bleedMatrix2);
    gl.uniform4fv(u.uBleedParams, params.bleedParams);
    gl.uniform4fv(u.uBleedBand, params.bleedBand);
    gl.uniform4fv(u.uDispersion, params.dispersion);
    gl.uniform4fv(u.uDirections, params.directions);
    gl.uniform4fv(u.uRimGeometry, params.rimGeometry);
    gl.uniform4fv(u.uRimStyle, params.rimStyle);
    gl.uniform4fv(u.uRingGeometry, params.ringGeometry);
    gl.uniform4fv(u.uRingStyle, params.ringStyle);
    gl.uniform4fv(u.uShadowGeometry, params.shadowGeometry);
    gl.uniform4fv(u.uShadowBackdrop, params.shadowBackdrop);
    gl.uniform4fv(u.uShadowMatrix0, params.shadowMatrix0);
    gl.uniform4fv(u.uShadowMatrix1, params.shadowMatrix1);
    gl.uniform4fv(u.uShadowMatrix2, params.shadowMatrix2);
    gl.uniform4fv(u.uShadowBlend, params.shadowBlend);
    gl.uniform4fv(u.uToneHold, params.toneHold);
    gl.uniform1i(u.uFlags, params.flags);
  }

  drawSingleGlass(item, config, dark, targetFbo = this.rtSurface.fbo) {
    const gl = this.gl;
    const rect = this.itemDirtyRect(item);

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
    this.applyScissor(rect);
    if (shouldUseWhiteGlass(config.backdrop?.mode)) {
      const shorter = Math.min(item.drawW, item.drawH);
      const panel = Math.max(0, Math.min(1, (shorter - 64) / 96));
      drawWhiteGlass(gl, this.progWhiteGlass, {
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        items: [{ cx: item.cx, cy: item.cy, halfW: item.drawW * 0.5, halfH: item.drawH * 0.5, radius: item.drawRadius }],
        dark,
        clear: item.variant === 'clear',
        shadowY: 7.0 + panel,
        shadowSigma: 2.2 + (12.0 - 2.2) * panel,
        shadowAlpha: dark ? 0.24 : (0.012 + (0.06 - 0.012) * panel),
        sourceTex: this.rtBackdrop.texture,
        backdropTex: this.rtBackdrop.texture,
        vao: this.vao,
      });
      this.drawGlow(item, dark, targetFbo, rect);
      gl.disable(gl.SCISSOR_TEST);
      return;
    }

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const effScale = config.displayScale === 'auto' ? this.dpr : Math.max(1, Number(config.displayScale) || this.dpr);
    const glass = resolveGlass(item.variant, { width: item.width, height: item.height }, config.theme, effScale);
    const params = buildGlassBackgroundUniforms(glass, pw, ph, this.dpr, true);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const u = this.progGlassBg.uniforms;
    gl.useProgram(this.progGlassBg.program);
    this.bindGlassParams(u, params, this.width, this.height, glass.gradientOvalization);
    gl.uniform2f(u.uCenter, item.cx, item.cy);
    gl.uniform2f(u.uHalfSize, item.drawW * 0.5, item.drawH * 0.5);
    gl.uniform1f(u.uCornerRadius, item.drawRadius);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.uniform1i(u.uSource, 0);
    this.drawFullscreenQuad();

    this.copyFboRect(targetFbo, this.rtScratch.fbo, rect);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
    this.applyScissor(rect);
    const uh = this.progHighlight.uniforms;
    gl.useProgram(this.progHighlight.program);
    gl.uniform2f(uh.uViewportSize, this.width, this.height);
    gl.uniform2f(uh.uCenter, item.cx, item.cy);
    gl.uniform2f(uh.uHalfSize, item.drawW * 0.5, item.drawH * 0.5);
    gl.uniform1f(uh.uCornerRadius, item.drawRadius);
    gl.uniform1f(uh.uOvalization, glass.gradientOvalization);
    gl.uniform1f(uh.uHighlightSpread, glass.highlightSpread);
    gl.uniform1f(uh.uOpacity, 1.0);
    gl.uniform4f(uh.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
    gl.uniform4f(uh.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
    gl.uniform4f(uh.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
    gl.uniform1f(uh.uBias, HIGHLIGHT_VIBRANCY[4]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
    gl.uniform1i(uh.uBackdrop, 0);
    this.drawFullscreenQuad();

    this.drawGlow(item, dark, targetFbo, rect);
    gl.disable(gl.SCISSOR_TEST);
  }

  drawMergedGlassGroup(items, variant, smoothness, config, dark, targetFbo = this.rtSurface.fbo) {
    if (!items.length) return;
    const gl = this.gl;
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const effScale = config.displayScale === 'auto' ? this.dpr : Math.max(1, Number(config.displayScale) || this.dpr);
    const ref = items[0];
    const glass = resolveGlass(variant, { width: ref.width, height: ref.height }, config.theme, effScale);
    const params = buildGlassBackgroundUniforms(glass, pw, ph, this.dpr, true);

    const count = Math.min(MAX_GLASS_GROUP_PLATTERS, items.length);
    let groupRect = null;
    const whiteItems = [];
    this.rectBuf.fill(0);
    this.radiiBuf.fill(0);
    for (let i = 0; i < count; i++) {
      const p = items[i];
      this.rectBuf[i * 4 + 0] = p.cx;
      this.rectBuf[i * 4 + 1] = p.cy;
      this.rectBuf[i * 4 + 2] = p.drawW * 0.5;
      this.rectBuf[i * 4 + 3] = p.drawH * 0.5;
      this.radiiBuf[i] = p.drawRadius;
      whiteItems.push({ cx: p.cx, cy: p.cy, halfW: p.drawW * 0.5, halfH: p.drawH * 0.5, radius: p.drawRadius });
      groupRect = this.unionRects(groupRect, this.itemDirtyRect(p, 48));
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
    this.applyScissor(groupRect);
    if (shouldUseWhiteGlass(config.backdrop?.mode)) {
      drawWhiteGlass(gl, this.progWhiteGlass, {
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        items: whiteItems,
        smoothness,
        dark,
        clear: variant === 'clear',
        shadowY: 7.0,
        shadowSigma: 2.2,
        shadowAlpha: dark ? 0.24 : 0.012,
        sourceTex: this.rtBackdrop.texture,
        backdropTex: this.rtBackdrop.texture,
        vao: this.vao,
      });
      for (let i = 0; i < count; i++) {
        this.drawGlow(items[i], dark, targetFbo, this.itemDirtyRect(items[i]));
      }
      gl.disable(gl.SCISSOR_TEST);
      return;
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const u = this.progGroupBg.uniforms;
    gl.useProgram(this.progGroupBg.program);
    this.bindGlassParams(u, params, this.width, this.height, glass.gradientOvalization);
    gl.uniform1i(u.uCount, count);
    gl.uniform4fv(u['uRects[0]'], this.rectBuf);
    gl.uniform1fv(u['uRadii[0]'], this.radiiBuf);
    gl.uniform1f(u.uSmoothness, smoothness);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.uniform1i(u.uSource, 0);
    this.drawFullscreenQuad();

    this.copyFboRect(targetFbo, this.rtScratch.fbo, groupRect);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
    this.applyScissor(groupRect);
    const uh = this.progGroupHl.uniforms;
    gl.useProgram(this.progGroupHl.program);
    gl.uniform2f(uh.uViewportSize, this.width, this.height);
    gl.uniform1f(uh.uOvalization, glass.gradientOvalization);
    gl.uniform1f(uh.uHighlightSpread, glass.highlightSpread);
    gl.uniform1f(uh.uOpacity, 1.0);
    gl.uniform1i(uh.uCount, count);
    gl.uniform4fv(uh['uRects[0]'], this.rectBuf);
    gl.uniform1fv(uh['uRadii[0]'], this.radiiBuf);
    gl.uniform1f(uh.uSmoothness, smoothness);
    gl.uniform4f(uh.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
    gl.uniform4f(uh.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
    gl.uniform4f(uh.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
    gl.uniform1f(uh.uBias, HIGHLIGHT_VIBRANCY[4]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
    gl.uniform1i(uh.uBackdrop, 0);
    this.drawFullscreenQuad();

    for (let i = 0; i < count; i++) {
      this.drawGlow(items[i], dark, targetFbo, this.itemDirtyRect(items[i]));
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  drawGlow(item, dark, targetFbo = this.rtSurface.fbo, rect = null) {
    if (!item.glow) return;
    const gl = this.gl;
    const u = this.progGlow.uniforms;
    const box = rect || this.itemDirtyRect(item);
    const run = (matrix, opacity, localized, gx, gy, ex, ey) => {
      if (opacity <= 0.001) return;
      this.copyFboRect(targetFbo, this.rtScratch.fbo, box);
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
      this.applyScissor(box);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progGlow.program);
      gl.uniform2f(u.uViewportSize, this.width, this.height);
      gl.uniform2f(u.uPlatterCenter, item.cx, item.cy);
      gl.uniform2f(u.uPlatterHalfSize, item.drawW * 0.5, item.drawH * 0.5);
      gl.uniform1f(u.uPlatterRadius, item.drawRadius);
      gl.uniform4f(u.uColorRow0, matrix[0], matrix[1], matrix[2], matrix[3]);
      gl.uniform4f(u.uColorRow1, matrix[5], matrix[6], matrix[7], matrix[8]);
      gl.uniform4f(u.uColorRow2, matrix[10], matrix[11], matrix[12], matrix[13]);
      gl.uniform4f(u.uColorBias, matrix[4], matrix[9], matrix[14], 0);
      gl.uniform1f(u.uOpacity, opacity);
      gl.uniform1i(u.uLocalized, localized ? 1 : 0);
      gl.uniform2f(u.uGlowCenter, gx, gy);
      gl.uniform2f(u.uGlowExtent, ex, ey);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
      gl.uniform1i(u.uBackdrop, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.glowCoverageTex);
      gl.uniform1i(u.uCoverage, 1);
      this.drawFullscreenQuad();
    };
    const littleMat = dark ? this.littleGlowMatrixDark : this.littleGlowMatrixLight;
    run(this.bigGlowMatrix, item.glow.bigAlpha, false, item.cx, item.cy, 1, 1);
    const drawLoc = (loc) => {
      if (!loc || loc.alpha <= 0.001) return;
      const lx = item.x + loc.location.x;
      const ly = item.y + loc.location.y;
      const cx0 = item.x + item.width * 0.5;
      const cy0 = item.y + item.height * 0.5;
      const gx = cx0 + (lx - cx0) * item.flex.scale.x + item.flex.translation.x * item.flex.scale.x;
      const gy = cy0 + (ly - cy0) * item.flex.scale.y + item.flex.translation.y * item.flex.scale.y;
      const baseExt = loc.diameter * GLOW_COVERAGE_EXTENT * loc.scale;
      run(littleMat, loc.alpha, true, gx, gy, baseExt * item.flex.scale.x, baseExt * item.flex.scale.y);
    };
    if (item.glow.tails) {
      for (const tail of item.glow.tails) drawLoc(tail);
    }
    drawLoc(item.glow.little);
  }

  renderOverlay(state, config) {
    const allItems = [...state.cards, ...state.buttons];
    const overlayKey = `${config.theme}|${this.width}|${this.height}|${this.dpr}|${allItems.map((it) => `${it.id}:${it.cx.toFixed(1)},${it.cy.toFixed(1)},${it.flex.scale.x.toFixed(3)},${it.flex.scale.y.toFixed(3)}`).join('|')}`;
    if (overlayKey === this.lastOverlayKey) return;
    this.lastOverlayKey = overlayKey;

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = config.theme === 'dark';
    const t = config.typography;

    // Upload only the horizontal band covering the 4 cards + 3 pill buttons (cuts bytes ~4x!)
    const minTopPt = Math.max(0, Math.min(...allItems.map((it) => it.cy - it.drawH * 0.5)) - 40);
    const maxBotPt = Math.min(this.height, Math.max(...allItems.map((it) => it.cy + it.drawH * 0.5)) + 48);
    const topPx = Math.max(0, Math.floor(minTopPt * this.dpr));
    const botPx = Math.min(ph, Math.ceil(maxBotPt * this.dpr));
    const stripH = Math.max(1, botPx - topPx);

    if (this.overlayCanvas.width !== pw || this.overlayCanvas.height !== stripH) {
      this.overlayCanvas.width = pw;
      this.overlayCanvas.height = stripH;
    }
    const ctx = this.overlayCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, stripH);
    ctx.translate(0, -topPx);
    ctx.scale(this.dpr, this.dpr);

    const fg = dark ? 'rgba(255,255,255,0.96)' : 'rgba(0,0,0,0.90)';

    ctx.fillStyle = fg;
    for (const c of state.cards) {
      ctx.save();
      ctx.translate(c.cx, c.cy);
      ctx.scale(c.flex.scale.x, c.flex.scale.y);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${t.titleSize}px ${t.fontFamily}`;
      ctx.fillText(c.title, 0, 0.5);
      ctx.restore();
    }

    for (const b of state.buttons) {
      ctx.save();
      ctx.translate(b.cx, b.cy);
      ctx.scale(b.flex.scale.x, b.flex.scale.y);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${t.buttonSize}px ${t.fontFamily}`;
      ctx.fillText(b.label, 0, 0.5);
      ctx.restore();
    }
    ctx.restore();

    uploadCanvasRegion(this.gl, this.overlayTex, this.overlayCanvas, 0, topPx, ph);
  }

  render(state, config) {
    const gl = this.gl;
    const backdropMode = config.backdrop?.mode || 'image';
    if (this.backdropDirty || this.lastBackdropMode !== backdropMode) {
      this.lastBackdropMode = backdropMode;
      this.updateBackdrop(config.backdrop.fit, backdropMode);
    }

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = config.theme === 'dark';

    // Cache backdrop + static cards into rtStatic ONCE (never re-drawn during drags!)
    const firstCard = state.cards[0];
    const staticKey = `${backdropMode}|${config.theme}|${this.width}|${this.height}|${this.dpr}|${firstCard ? `${firstCard.x},${firstCard.y}` : ''}`;
    if (this.staticDirty || staticKey !== this.lastStaticKey) {
      this.lastStaticKey = staticKey;
      this.staticDirty = false;
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtStatic.fbo);
      gl.viewport(0, 0, pw, ph);
      gl.disable(gl.BLEND);
      this.blitToCurrent(this.rtBackdrop.texture, 1.0);

      for (const c of state.cards.filter((x) => !x.interactive)) {
        this.drawSingleGlass(c, config, dark, this.rtStatic.fbo);
      }

      // Seed rtSurface with rtStatic once
      gl.disable(gl.SCISSOR_TEST);
      this.copyFboRect(this.rtStatic.fbo, this.rtSurface.fbo, { x: 0, y: 0, w: pw, h: ph });
      this.lastDirtyRect = null;
    }

    // Only restore + redraw the dynamic interactive band (2 cards + 3 pills), NOT the whole screen!
    const dynCards = state.cards.filter((c) => c.interactive);
    const regularPills = state.buttons.filter((b) => b.group === 'regular');
    const clearPills = state.buttons.filter((b) => b.group !== 'regular');
    let currDirty = null;
    for (const it of [...dynCards, ...state.buttons]) {
      currDirty = this.unionRects(currDirty, this.itemDirtyRect(it, 48));
    }
    const frameDirty = this.unionRects(this.lastDirtyRect, currDirty);

    this.copyFboRect(this.rtStatic.fbo, this.rtSurface.fbo, frameDirty);
    for (const c of dynCards) {
      this.drawSingleGlass(c, config, dark, this.rtSurface.fbo);
    }
    this.drawMergedGlassGroup(regularPills, 'regular', config.layout.smoothness, config, dark, this.rtSurface.fbo);
    for (const b of clearPills) {
      this.drawSingleGlass(b, config, dark, this.rtSurface.fbo);
    }
    this.lastDirtyRect = currDirty;

    this.renderOverlay(state, config);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    this.blitToCurrent(this.rtSurface.texture, 1.0);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.blitToCurrent(this.overlayTex, 1.0);
  }
}
