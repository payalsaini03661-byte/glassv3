/**
 * Real WebGL2 Liquid Glass Card renderer for site HUD panels.
 * Reuses ../liquid-glass/core/ shaders, GlassMaterialProvider, and binomial mipmaps
 * (NO CSS backdrop-filter fake glass). Samples the exact full-viewport backdrop
 * coordinates so the glass card sits seamlessly over Image / Dark / Light scenes.
 */

import { FULLSCREEN_VERTEX_GLSL } from '../../liquid-glass/core/shaders/common.glsl.js';
import { GLASS_BACKGROUND_FRAG_GLSL } from '../../liquid-glass/core/shaders/glass.glsl.js';
import { SDF_HIGHLIGHT_FRAG_GLSL } from '../../liquid-glass/core/shaders/sdfEffect.glsl.js';
import {
  BLIT_FRAG_GLSL,
  BINOMIAL_DOWNSAMPLE_FRAG_GLSL,
} from '../../liquid-glass/core/shaders/filters.glsl.js';
import {
  createProgram,
  createRenderTarget,
  resizeRenderTarget,
  buildBinomialMipmap,
} from '../../liquid-glass/core/gl/glUtils.js';
import {
  resolveGlass,
  HIGHLIGHT_VIBRANCY,
} from '../../liquid-glass/core/glass/materialProvider.js';
import { buildGlassBackgroundUniforms } from '../../liquid-glass/core/glass/renderParams.js';
import {
  shouldUseWhiteGlass,
  createWhiteGlassProgram,
  drawWhiteGlass,
} from '../../liquid-glass/core/gl/whiteGlass.js';

export class GlassHudCard {
  constructor(canvas, cardEl, { sharedImage = null, cornerRadius = 22 } = {}) {
    this.canvas = canvas;
    this.cardEl = cardEl;
    this.sharedImage = sharedImage;
    this.cornerRadius = cornerRadius;

    this.theme = 'dark';          // 'dark' | 'light'
    this.backdropMode = 'image';  // 'image' | 'dark' | 'light'
    this.variant = 'regular';     // 'regular' | 'clear'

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

    this.progBlit = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BLIT_FRAG_GLSL, 'hudBlit');
    this.progGlassBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_BACKGROUND_FRAG_GLSL, 'hudGlassBg');
    this.progHighlight = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SDF_HIGHLIGHT_FRAG_GLSL, 'hudHighlight');
    this.progWhiteGlass = createWhiteGlassProgram(gl, 'hudWhiteGlass');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'hudDownsample');

    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.originX = 0;
    this.originY = 0;
    this.lastBackdropKey = '';

    if (this.sharedImage && !this.sharedImage.complete) {
      this.sharedImage.addEventListener('load', () => {
        this.lastBackdropKey = '';
        this.render();
      }, { once: true });
    }
  }

  setState({ theme, backdropMode, variant }) {
    if (theme) this.theme = theme;
    if (backdropMode) this.backdropMode = backdropMode;
    if (variant) this.variant = variant;
    this.lastBackdropKey = '';
    this.render();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(2, Math.round(rect.width));
    const h = Math.max(2, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const pw = Math.max(2, Math.round(w * dpr));
    const ph = Math.max(2, Math.round(h * dpr));

    this.originX = rect.left;
    this.originY = rect.top;

    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.width !== w || this.height !== h || this.dpr !== dpr) {
      this.width = w;
      this.height = h;
      this.dpr = dpr;
      resizeRenderTarget(this.gl, this.rtBackdrop, pw, ph);
    }
    this.lastBackdropKey = '';
    this.render();
  }

  updateBackdrop() {
    const stageEl = document.getElementById('preview-stage');
    const stageRect = stageEl
      ? stageEl.getBoundingClientRect()
      : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const fullW = stageRect.width;
    const fullH = stageRect.height;
    const ready = this.sharedImage && this.sharedImage.complete && this.sharedImage.naturalWidth > 0 ? 1 : 0;
    const key = `${this.backdropMode}|${this.theme}|${this.width}|${this.height}|${this.originX}|${this.originY}|${stageRect.left}|${stageRect.top}|${fullW}|${fullH}|${this.dpr}|${ready}`;
    if (key === this.lastBackdropKey) return;
    this.lastBackdropKey = key;

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    this.backdropCanvas.width = pw;
    this.backdropCanvas.height = ph;
    const ctx = this.backdropCtx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    if (this.backdropMode === 'dark') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, this.width, this.height);
    } else if (this.backdropMode === 'light') {
      ctx.fillStyle = '#ecebe7';
      ctx.fillRect(0, 0, this.width, this.height);
    } else if (ready) {
      const iw = this.sharedImage.naturalWidth;
      const ih = this.sharedImage.naturalHeight;
      const scale = Math.max(fullW / iw, fullH / ih);
      const dx = stageRect.left + (fullW - iw * scale) * 0.5 - this.originX;
      const dy = stageRect.top + (fullH - ih * scale) * 0.5 - this.originY;
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(this.sharedImage, dx, dy, iw * scale, ih * scale);
      ctx.restore();
    } else {
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, this.width, this.height);
    }
    ctx.restore();

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.backdropCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    buildBinomialMipmap(gl, this.rtBackdrop, this.progDownsample, this.vao);
  }

  applyGlassUniforms(prog, p, cx, cy, halfW, halfH, radius, ovalization) {
    const gl = this.gl;
    const u = prog.uniforms;
    gl.useProgram(prog.program);
    gl.uniform2f(u.uViewportSize, this.width, this.height);
    gl.uniform2f(u.uCenter, cx, cy);
    gl.uniform2f(u.uHalfSize, halfW, halfH);
    gl.uniform1f(u.uCornerRadius, radius);
    gl.uniform1f(u.uOvalization, ovalization);
    gl.uniform1f(u.uOpacity, 1.0);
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
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.uniform1i(u.uSource, 0);
  }

  render() {
    if (this.width <= 0 || this.height <= 0) return;
    this.updateBackdrop();

    const gl = this.gl;
    const cardRect = this.cardEl.getBoundingClientRect();
    const cx = cardRect.left - this.originX + cardRect.width * 0.5;
    const cy = cardRect.top - this.originY + cardRect.height * 0.5;
    const halfW = cardRect.width * 0.5;
    const halfH = cardRect.height * 0.5;
    const radius = Math.min(this.cornerRadius, Math.min(halfW, halfH));

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const glass = resolveGlass(
      this.variant,
      { width: cardRect.width, height: cardRect.height },
      this.theme,
      this.dpr
    );
    const params = buildGlassBackgroundUniforms(glass, pw, ph, this.dpr, true);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);

    // 1. Blit seamless backdrop slice
    gl.useProgram(this.progBlit.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.uniform1i(this.progBlit.uniforms.uTexture, 0);
    gl.uniform1f(this.progBlit.uniforms.uOpacity, 1.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Real Liquid Glass background (whiteGlass on pure white, classic UiUi/IPR on Image & Dark)
    if (shouldUseWhiteGlass(this.backdropMode)) {
      drawWhiteGlass(gl, this.progWhiteGlass, {
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        items: [{ cx, cy, halfW, halfH, radius }],
        dark: this.theme === 'dark',
        clear: this.variant === 'clear',
        shadowY: 8.0,
        shadowSigma: 24.0,
        shadowAlpha: this.theme === 'dark' ? 0.18 : 0.12,
        sourceTex: this.rtBackdrop.texture,
        backdropTex: this.rtBackdrop.texture,
        vao: this.vao,
      });
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.applyGlassUniforms(this.progGlassBg, params, cx, cy, halfW, halfH, radius, glass.gradientOvalization);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 3. Exact 4-lobe specular highlight (matches tabbar/gl/pipeline.js applyHighlightUniforms)
      const hu = this.progHighlight.uniforms;
      gl.useProgram(this.progHighlight.program);
      gl.uniform2f(hu.uViewportSize, this.width, this.height);
      gl.uniform2f(hu.uCenter, cx, cy);
      gl.uniform2f(hu.uHalfSize, halfW, halfH);
      gl.uniform1f(hu.uCornerRadius, radius);
      gl.uniform1f(hu.uOvalization, 0.0);
      gl.uniform1f(hu.uHighlightSpread, glass.highlightSpread);
      gl.uniform1f(hu.uOpacity, 1.0);
      gl.uniform4f(hu.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
      gl.uniform4f(hu.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
      gl.uniform4f(hu.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
      gl.uniform1f(hu.uBias, HIGHLIGHT_VIBRANCY[4]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
      gl.uniform1i(hu.uBackdrop, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.disable(gl.BLEND);
  }
}
