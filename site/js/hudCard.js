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
import { Spring } from '../../liquid-glass/core/math/spring.js';
import { ScalePulse } from '../../liquid-glass/btn/btn.js';

const HUD_GEOM_SPRING = Spring.fromDurationBounce(0.416, 0.25);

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

    // Spring-animated glass card size (bottom-left anchored)
    this.wState = { position: 0, velocity: 0 };
    this.hState = { position: 0, velocity: 0 };
    this.wTarget = 0;
    this.hTarget = 0;
    this.sizeRafId = 0;
    this.sizeAnimating = false;
    this.sizeLastTime = 0;
    // Exact UiUi ScalePulse bounce from liquid-glass/btn/btn.js
    this.pulse = new ScalePulse();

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

  animateToContentSize() {
    // Use untransformed layout dimensions so rapid switches mid-ScalePulse stay exact
    const nextW = Math.max(40, this.cardEl.offsetWidth);
    const nextH = Math.max(40, this.cardEl.offsetHeight);

    // First measurement: snap immediately with no animation
    if (this.wState.position <= 0 || this.hState.position <= 0) {
      this.wState.position = this.wTarget = nextW;
      this.hState.position = this.hTarget = nextH;
      this.resize();
      return;
    }

    const dw = Math.abs(nextW - this.wState.position);
    const dh = Math.abs(nextH - this.hState.position);
    this.wTarget = nextW;
    this.hTarget = nextH;

    if (dw < 0.5 && dh < 0.5 && !this.sizeAnimating) {
      this.resize();
      return;
    }

    // Trigger exact ScalePulse bounce from liquid-glass/btn/btn.js
    this.pulse.start(true);

    // Grow the canvas bounding box upfront so neither growing nor shrinking clips
    // (including ScalePulse outward overshoot) and never reallocate FBOs mid-animation.
    const padTop = 44;
    const padRight = 44;
    const padBottom = 24;
    const padLeft = 24;
    const maxCardW = Math.max(this.wState.position, nextW) + 40;
    const maxCardH = Math.max(this.hState.position, nextH) + 40;
    const canvasW = Math.max(2, Math.round(maxCardW + padLeft + padRight));
    const canvasH = Math.max(2, Math.round(maxCardH + padTop + padBottom));
    this.sizeAnimating = true;
    this.ensureCanvasSize(canvasW, canvasH);

    // Immediately draw the starting (old) size so there is zero 1-frame snap!
    this.render();

    if (!this.sizeRafId) {
      this.sizeLastTime = performance.now();
      this.sizeRafId = requestAnimationFrame((t) => this.tickSize(t));
    }
  }

  ensureCanvasSize(w, h) {
    const container = this.canvas.parentElement;
    const cRect = container ? container.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const pw = Math.max(2, Math.round(w * dpr));
    const ph = Math.max(2, Math.round(h * dpr));

    this.canvas.style.top = 'auto';
    this.canvas.style.right = 'auto';
    this.canvas.style.left = '0px';
    this.canvas.style.bottom = '0px';
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;

    this.originX = cRect.left;
    this.originY = cRect.bottom - h;

    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.width !== w || this.height !== h || this.dpr !== dpr) {
      this.width = w;
      this.height = h;
      this.dpr = dpr;
      resizeRenderTarget(this.gl, this.rtBackdrop, pw, ph);
      this.lastBackdropKey = '';
    }
  }

  tickSize(now) {
    this.sizeRafId = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.sizeLastTime) * 0.001));
    this.sizeLastTime = now;

    HUD_GEOM_SPRING.update(this.wState, this.wTarget, dt);
    HUD_GEOM_SPRING.update(this.hState, this.hTarget, dt);
    const pulseActive = this.pulse.advance(dt);

    const wDone = Math.abs(this.wState.position - this.wTarget) < 0.25 &&
      Math.abs(this.wState.velocity) < 1.0;
    const hDone = Math.abs(this.hState.position - this.hTarget) < 0.25 &&
      Math.abs(this.hState.velocity) < 1.0;

    if (wDone && hDone && !pulseActive) {
      this.wState.position = this.wTarget;
      this.wState.velocity = 0;
      this.hState.position = this.hTarget;
      this.hState.velocity = 0;
      this.cardEl.style.transform = '';
      this.cardEl.style.filter = '';
      this.sizeAnimating = false;
      this.resetCanvasAutoSize();
      return;
    }

    this.render();
    this.sizeRafId = requestAnimationFrame((t) => this.tickSize(t));
  }

  resetCanvasAutoSize() {
    this.canvas.style.top = '';
    this.canvas.style.right = '';
    this.canvas.style.left = '';
    this.canvas.style.bottom = '';
    this.canvas.style.width = '';
    this.canvas.style.height = '';
    this.resize();
  }

  resize() {
    if (this.sizeAnimating) {
      this.render();
      return;
    }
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
    if (this.cardEl.offsetWidth > 0 && this.cardEl.offsetHeight > 0) {
      this.wState.position = this.wTarget = this.cardEl.offsetWidth;
      this.hState.position = this.hTarget = this.cardEl.offsetHeight;
    }
    this.lastBackdropKey = '';
    this.render();
  }

  updateBackdrop() {
    const stageEl = document.getElementById('preview-stage');
    // Use untransformed layout coordinates (position: fixed) so CSS transform: scale()
    // during navbar drag blur never shifts stageRect and exposes a dark bar on the left.
    const stageRect = stageEl
      ? {
          left: stageEl.offsetLeft,
          top: stageEl.offsetTop,
          width: stageEl.offsetWidth,
          height: stageEl.offsetHeight,
        }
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
    const baseW = this.sizeAnimating ? Math.max(40, this.wState.position) : cardRect.width;
    const baseH = this.sizeAnimating ? Math.max(40, this.hState.position) : cardRect.height;
    const sx = this.sizeAnimating ? this.pulse.scale(0, baseW) : 1;
    const sy = this.sizeAnimating ? this.pulse.scale(1, baseH) : 1;
    const drawW = baseW * sx;
    const drawH = baseH * sy;
    const halfW = drawW * 0.5;
    const halfH = drawH * 0.5;
    // Anchor bottom-left edge solidly so height/width + ScalePulse spring upward & rightward
    const left = cardRect.left - this.originX;
    const bottom = cardRect.bottom - this.originY;
    const cx = left + baseW * 0.5;
    const cy = bottom - baseH * 0.5;
    const radius = Math.min(this.cornerRadius, Math.min(halfW, halfH));

    // Sync HUD controls subtly with the live ScalePulse bounce + Gaussian pulse blur
    if (this.sizeAnimating) {
      const pBlur = Math.min(3.5, this.pulse.blurRadius() * 0.35);
      this.cardEl.style.transformOrigin = 'left bottom';
      this.cardEl.style.transform = `scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      this.cardEl.style.filter = pBlur > 0.08 ? `blur(${pBlur.toFixed(2)}px)` : '';
    } else if (this.cardEl.style.transform || this.cardEl.style.filter) {
      this.cardEl.style.transform = '';
      this.cardEl.style.filter = '';
    }

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const glass = resolveGlass(
      this.variant,
      { width: drawW, height: drawH },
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
        shadowY: 6.0,
        shadowSigma: 11.0,
        shadowAlpha: this.theme === 'dark' ? 0.18 : 0.10,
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
