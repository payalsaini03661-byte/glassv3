/**
 * WebGL2 compositor for morphing Liquid Glass buttons (btn/) sharing core/:
 *  - Single-platter GlassBackground + 4-lobe highlight for Continue & Save
 *  - Merged sdfUnion(12 pt) GlassGroup shaders for Download's splitting spinner + ✕ cancel
 *  - Exact ContentView.cpp root-sum-of-squares Gaussian blur crossfade (blur = 10 * amount)
 *  - Exact ActivityIndicatorView 8-spoke discrete spinner
 */

import { FULLSCREEN_VERTEX_GLSL } from '../core/shaders/common.glsl.js';
import { GLASS_BACKGROUND_FRAG_GLSL } from '../core/shaders/glass.glsl.js';
import {
  GLASS_GROUP_BG_FRAG_GLSL,
  GLASS_GROUP_HIGHLIGHT_FRAG_GLSL,
  MAX_GLASS_GROUP_PLATTERS,
} from '../core/shaders/glassGroup.glsl.js';
import { SDF_HIGHLIGHT_FRAG_GLSL } from '../core/shaders/sdfEffect.glsl.js';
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
import { resolveGlass, HIGHLIGHT_VIBRANCY } from '../core/glass/materialProvider.js';
import { buildGlassBackgroundUniforms } from '../core/glass/renderParams.js';
import { SPINNER_DIRECTIONS } from './btn.js';
import {
  shouldUseWhiteGlass,
  createWhiteGlassProgram,
  drawWhiteGlass,
} from '../core/gl/whiteGlass.js';

export class MorphBtnGLPipeline {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: true, powerPreference: 'high-performance',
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
    this.progWhiteGlass = createWhiteGlassProgram(gl, 'btnWhiteGlass');
    this.progGlow = createProgram(gl, FULLSCREEN_VERTEX_GLSL, FLEX_GLOW_FRAG_GLSL, 'flexGlow');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'binomialDownsample');

    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.rtSurface = createRenderTarget(gl, 2, 2, false);
    this.rtScratch = createRenderTarget(gl, 2, 2, false);

    this.glowCoverageTex = createGlowCoverageTexture(gl);
    this.bigGlowMatrix = makeBigGlowMatrix();
    this.littleGlowMatrixDark = makeLittleGlowMatrix(true);
    this.littleGlowMatrixLight = makeLittleGlowMatrix(false);

    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');
    this.backdropImage = null;
    this.lastBackdropKey = '';

    this.overlayCanvas = document.createElement('canvas');
    this.overlayCtx = this.overlayCanvas.getContext('2d');
    this.overlayTex = createEmptyTexture(gl, 2, 2);

    this.rectBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS * 4);
    this.radiiBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS);

    this.lastDirtyRect = null;
    this.lastOverlayRange = null;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
  }

  setBackdropImage(img) {
    this.backdropImage = img;
    this.lastBackdropKey = '';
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
      resizeRenderTarget(this.gl, this.rtSurface, pw, ph);
      resizeRenderTarget(this.gl, this.rtScratch, pw, ph);
      clearAndResizeTexture(this.gl, this.overlayTex, pw, ph);
      this.lastBackdropKey = '';
      this.lastDirtyRect = null;
      this.lastOverlayRange = null;
    }
  }

  updateBackdrop(config) {
    const key = `${config.backdrop.mode}|${config.theme}|${this.width}|${this.height}|${this.dpr}|${this.backdropImage && this.backdropImage.complete ? 1 : 0}`;
    if (key === this.lastBackdropKey) return;
    this.lastBackdropKey = key;

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const vw = this.width;
    const vh = this.height;
    const dark = config.theme === 'dark';

    this.backdropCanvas.width = pw;
    this.backdropCanvas.height = ph;
    const ctx = this.backdropCtx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    if (config.backdrop.mode === 'dark') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, vw, vh);
    } else if (config.backdrop.mode === 'light' || config.backdrop.mode === 'white') {
      ctx.fillStyle = '#ecebe7';
      ctx.fillRect(0, 0, vw, vh);
    } else if (config.backdrop.mode === 'image' && this.backdropImage && this.backdropImage.complete && this.backdropImage.naturalWidth > 0) {
      const iw = this.backdropImage.naturalWidth;
      const ih = this.backdropImage.naturalHeight;
      const scale = Math.max(vw / iw, vh / ih);
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, vw, vh);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(this.backdropImage, (vw - iw * scale) * 0.5, (vh - ih * scale) * 0.5, iw * scale, ih * scale);
      ctx.restore();
    } else {
      ctx.fillStyle = dark ? '#11141a' : '#f2f4f8';
      ctx.fillRect(0, 0, vw, vh);
      const colors = ['#99ccf9', '#bfabf2', '#f7c491', '#a6dbc2'];
      const bandW = vw / colors.length;
      colors.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.globalAlpha = dark ? 0.42 : 0.72;
        ctx.fillRect(i * bandW + 12, vh * 0.25, bandW - 24, vh * 0.5);
      });
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.backdropCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    buildBinomialMipmap(gl, this.rtBackdrop, this.progDownsample, this.vao);

    gl.disable(gl.SCISSOR_TEST);
    this.copyFboRect(this.rtBackdrop.fbo, this.rtSurface.fbo, { x: 0, y: 0, w: pw, h: ph });
    this.lastDirtyRect = null;
    this.lastOverlayRange = null;
  }

  copyFboRect(srcFbo, dstFbo, rect) {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h, rect.x, rect.y, rect.x + rect.w, rect.y + rect.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  applyScissor(rect) {
    this.gl.enable(this.gl.SCISSOR_TEST);
    this.gl.scissor(rect.x, rect.y, rect.w, rect.h);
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

  shapeDirtyRect(s, pad = 42) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const x0 = Math.max(0, Math.floor((s.cx - s.drawW * 0.5 - pad) * this.dpr));
    const x1 = Math.min(pw, Math.ceil((s.cx + s.drawW * 0.5 + pad) * this.dpr));
    const y0 = Math.max(0, ph - Math.ceil((s.cy + s.drawH * 0.5 + pad) * this.dpr));
    const y1 = Math.min(ph, ph - Math.floor((s.cy - s.drawH * 0.5 - pad) * this.dpr));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  itemDirtyRect(b, pad = 42) {
    let r = this.shapeDirtyRect(b, pad);
    if (b.cancel) r = this.unionRects(r, this.shapeDirtyRect(b.cancel, pad));
    return r;
  }

  drawSpinner(ctx, step, alpha, colorRgb, config) {
    if (alpha <= 0.01) return;
    const sp = config.spinner;
    const isLarge = sp.style === 'large';
    const outerRadius = (isLarge ? 35.0 : 20.0) * 0.5;
    const spokeThickness = isLarge ? 5.0 : 2.5;
    const spokeLength = isLarge ? 12.0 : 6.5;
    const radialCenter = outerRadius - spokeLength * 0.5;

    ctx.save();
    for (let cw = 0; cw < 8; cw++) {
      const [cosA, sinA] = SPINNER_DIRECTIONS[cw];
      const spokeStep = (step + 16 - 2 * cw) % 16;
      const spokeAlpha = sp.stepAlphaTable[spokeStep] * sp.spokeBlendAlpha * alpha;
      ctx.save();
      ctx.translate(radialCenter * cosA, radialCenter * sinA);
      ctx.rotate(Math.atan2(sinA, cosA));
      ctx.fillStyle = `rgba(${colorRgb}, ${spokeAlpha.toFixed(4)})`;
      ctx.beginPath();
      const hw = spokeLength * 0.5;
      const hh = spokeThickness * 0.5;
      ctx.roundRect(-hw, -hh, spokeLength, spokeThickness, hh);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  drawBlurredText(ctx, text, layer, fgRgb, t) {
    if (!text || layer.opacity <= 0.01) return;
    ctx.save();
    const blurPx = Math.min(4.5, layer.blur * 0.42);
    ctx.filter = blurPx > 0.2 ? `blur(${blurPx.toFixed(2)}px)` : 'none';
    ctx.fillStyle = `rgba(${fgRgb}, ${(0.96 * layer.opacity).toFixed(3)})`;
    ctx.font = `${t.buttonWeight} ${t.buttonSize}px ${t.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0.5);
    ctx.restore();
  }

  isDarkGlass(config) {
    if (config.glassVariant === 'dark') return true;
    if (config.glassVariant === 'light') return false;
    return config.theme === 'dark';
  }

  renderOverlay(state, config) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = this.isDarkGlass(config);
    const fgRgb = dark ? '255,255,255' : '0,0,0';
    const t = config.typography;

    const minTop = Math.max(0, Math.min(...state.buttons.map((b) => b.cy - b.drawH * 0.5)) - 42);
    const maxBot = Math.min(this.height, Math.max(...state.buttons.map((b) => b.cy + b.drawH * 0.5)) + 42);
    const curTop = Math.max(0, Math.floor(minTop * this.dpr));
    const curBot = Math.min(ph, Math.ceil(maxBot * this.dpr));
    const topPx = this.lastOverlayRange ? Math.min(this.lastOverlayRange.top, curTop) : curTop;
    const botPx = this.lastOverlayRange ? Math.max(this.lastOverlayRange.bot, curBot) : curBot;
    const stripH = Math.max(1, botPx - topPx);
    this.lastOverlayRange = { top: curTop, bot: curBot };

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

    for (const b of state.buttons) {
      // Main button content clipped strictly inside the morphing glass capsule
      ctx.save();
      ctx.translate(b.cx, b.cy);
      ctx.scale(b.flex.scale.x, b.flex.scale.y);
      ctx.beginPath();
      ctx.roundRect(-b.width * 0.5, -b.height * 0.5, b.width, b.height, Math.min(b.width, b.height) * 0.5);
      ctx.clip();

      this.drawBlurredText(ctx, b.label, b.labelLayer, fgRgb, t);
      this.drawBlurredText(ctx, b.altLabel, b.altLayer, fgRgb, t);
      this.drawBlurredText(ctx, b.doneLabel ? `✓ ${b.doneLabel}` : '', b.doneLayer, fgRgb, t);

      if (b.spinnerLayer.opacity > 0.01) {
        const spBlur = Math.min(3.5, b.spinnerLayer.blur * 0.35);
        ctx.filter = spBlur > 0.2 ? `blur(${spBlur.toFixed(2)}px)` : 'none';
        this.drawSpinner(ctx, b.spinnerStep, b.spinnerLayer.opacity, fgRgb, config);
        ctx.filter = 'none';
      }
      ctx.restore();

      // Split companion ✕ cancel icon
      if (b.cancel && b.cancel.appearance.opacity > 0.01) {
        const c = b.cancel;
        ctx.save();
        ctx.translate(c.cx, c.cy);
        ctx.scale(c.flex.scale.x, c.flex.scale.y);
        const cBlur = Math.min(4.0, c.appearance.blur * 0.4);
        ctx.filter = cBlur > 0.2 ? `blur(${cBlur.toFixed(2)}px)` : 'none';
        ctx.strokeStyle = `rgba(${fgRgb}, ${(0.95 * c.appearance.opacity).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-5.5, -5.5);
        ctx.lineTo(5.5, 5.5);
        ctx.moveTo(5.5, -5.5);
        ctx.lineTo(-5.5, 5.5);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();

    uploadCanvasRegion(this.gl, this.overlayTex, this.overlayCanvas, 0, topPx, ph);
  }

  runGlowPass(target, rect, dark) {
    if (!target.glow) return;
    const gl = this.gl;
    const ug = this.progGlow.uniforms;
    const runGlow = (mat, opacity, loc, gx, gy, ex, ey) => {
      if (opacity <= 0.001) return;
      this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, rect);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(rect);
      gl.useProgram(this.progGlow.program);
      gl.uniform2f(ug.uViewportSize, this.width, this.height);
      gl.uniform2f(ug.uPlatterCenter, target.cx, target.cy);
      gl.uniform2f(ug.uPlatterHalfSize, target.drawW * 0.5, target.drawH * 0.5);
      gl.uniform1f(ug.uPlatterRadius, target.radius);
      gl.uniform4f(ug.uColorRow0, mat[0], mat[1], mat[2], mat[3]);
      gl.uniform4f(ug.uColorRow1, mat[5], mat[6], mat[7], mat[8]);
      gl.uniform4f(ug.uColorRow2, mat[10], mat[11], mat[12], mat[13]);
      gl.uniform4f(ug.uColorBias, mat[4], mat[9], mat[14], 0);
      gl.uniform1f(ug.uOpacity, opacity);
      gl.uniform1i(ug.uLocalized, loc ? 1 : 0);
      gl.uniform2f(ug.uGlowCenter, gx, gy);
      gl.uniform2f(ug.uGlowExtent, ex, ey);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
      gl.uniform1i(ug.uBackdrop, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.glowCoverageTex);
      gl.uniform1i(ug.uCoverage, 1);
      this.drawFullscreenQuad();
    };
    const lm = dark ? this.littleGlowMatrixDark : this.littleGlowMatrixLight;
    runGlow(this.bigGlowMatrix, target.glow.bigAlpha, false, target.cx, target.cy, 1, 1);
    const drawLoc = (item) => {
      if (!item || item.alpha <= 0.001) return;
      const lx = target.x + item.location.x;
      const ly = target.y + item.location.y;
      const cx0 = target.x + target.width * 0.5;
      const cy0 = target.y + target.height * 0.5;
      const gx = cx0 + (lx - cx0) * target.flex.scale.x + target.flex.translation.x * target.flex.scale.x;
      const gy = cy0 + (ly - cy0) * target.flex.scale.y + target.flex.translation.y * target.flex.scale.y;
      const ext = item.diameter * GLOW_COVERAGE_EXTENT * item.scale;
      runGlow(lm, item.alpha, true, gx, gy, ext * target.flex.scale.x, ext * target.flex.scale.y);
    };
    if (target.glow.tails) for (const tl of target.glow.tails) drawLoc(tl);
    drawLoc(target.glow.little);
  }

  renderEnhancedButton(b, rect, dark, clear = false) {
    const gl = this.gl;
    const items = [{ cx: b.cx, cy: b.cy, halfW: b.drawW * 0.5, halfH: b.drawH * 0.5, radius: b.radius }];
    if (b.cancel) {
      items.push({ cx: b.cancel.cx, cy: b.cancel.cy, halfW: b.cancel.drawW * 0.5, halfH: b.cancel.drawH * 0.5, radius: b.cancel.radius });
    }
    let light = [0.0, -1.0];
    if (this.pointer && Number.isFinite(this.pointer.x) && Number.isFinite(this.pointer.y)) {
      const dx = this.pointer.x - b.cx;
      const dy = this.pointer.y - b.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        const blend = Math.min(1, dist / 180);
        const nx = dx / dist;
        const ny = dy / dist;
        light = [nx * blend, -1.0 * (1 - blend) + ny * blend];
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
    this.applyScissor(rect);
    drawWhiteGlass(gl, this.progWhiteGlass, {
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      items,
      smoothness: b.unionSmoothness,
      dark,
      clear,
      shadowY: 7.0,
      shadowSigma: 5.5,
      shadowAlpha: dark ? 0.28 : 0.06,
      light,
      sourceTex: this.rtBackdrop.texture,
      backdropTex: this.rtBackdrop.texture,
      vao: this.vao,
    });
    this.runGlowPass(b, rect, dark);
    if (b.cancel) this.runGlowPass(b.cancel, rect, dark);
  }

  render(state, config) {
    const gl = this.gl;
    this.updateBackdrop(config);

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = this.isDarkGlass(config);
    // Automatic rule: pure white ('light' / 'white') -> core whiteGlass; 'image' / 'dark' -> classic UiUi raw
    const enhanced = shouldUseWhiteGlass(config.backdrop.mode);

    let currDirty = null;
    for (const b of state.buttons) currDirty = this.unionRects(currDirty, this.itemDirtyRect(b));
    const frameDirty = this.unionRects(this.lastDirtyRect, currDirty);
    this.copyFboRect(this.rtBackdrop.fbo, this.rtSurface.fbo, frameDirty);

    const effScale = config.displayScale === 'auto' ? this.dpr : Math.max(1, Number(config.displayScale) || this.dpr);

    for (const b of state.buttons) {
      const rect = this.itemDirtyRect(b);
      const glass = resolveGlass(config.glassVariant || 'regular', { width: b.height, height: b.height }, config.theme, effScale);
      const params = buildGlassBackgroundUniforms(glass, pw, ph, this.dpr, true);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(rect);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (enhanced) {
        this.renderEnhancedButton(b, rect, dark, config.glassVariant === 'clear');
        gl.disable(gl.SCISSOR_TEST);
        continue;
      }
      if (b.cancel) {
        // Merged sdfUnion(12 pt) glass group for Download spinner + ✕ cancel!
        this.rectBuf.fill(0);
        this.radiiBuf.fill(0);
        this.rectBuf[0] = b.cx;
        this.rectBuf[1] = b.cy;
        this.rectBuf[2] = Math.max(0.5, b.drawW * 0.5);
        this.rectBuf[3] = Math.max(0.5, b.drawH * 0.5);
        this.radiiBuf[0] = b.radius;

        this.rectBuf[4] = b.cancel.cx;
        this.rectBuf[5] = b.cancel.cy;
        this.rectBuf[6] = Math.max(0.5, b.cancel.drawW * 0.5);
        this.rectBuf[7] = Math.max(0.5, b.cancel.drawH * 0.5);
        this.radiiBuf[1] = b.cancel.radius;

        const ub = this.progGroupBg.uniforms;
        gl.useProgram(this.progGroupBg.program);
        gl.uniform2f(ub.uViewportSize, this.width, this.height);
        gl.uniform1f(ub.uOvalization, glass.gradientOvalization);
        gl.uniform1f(ub.uOpacity, 1.0);
        gl.uniform1i(ub.uCount, 2);
        gl.uniform4fv(ub['uRects[0]'], this.rectBuf);
        gl.uniform1fv(ub['uRadii[0]'], this.radiiBuf);
        gl.uniform1f(ub.uSmoothness, b.unionSmoothness);
        gl.uniform4fv(ub.uUvMatrix, params.uvMatrix);
        gl.uniform4fv(ub.uRefraction, params.refraction);
        gl.uniform4fv(ub.uOuterAndBlur, params.outerAndBlur);
        gl.uniform4fv(ub.uBlurDistances, params.blurDistances);
        gl.uniform4fv(ub.uBlurWidths, params.blurWidths);
        gl.uniform4fv(ub.uBlurFill, params.blurFill);
        gl.uniform4fv(ub.uFaceMatrix0, params.faceMatrix0);
        gl.uniform4fv(ub.uFaceMatrix1, params.faceMatrix1);
        gl.uniform4fv(ub.uFaceMatrix2, params.faceMatrix2);
        gl.uniform4fv(ub.uFaceAndClamp, params.faceAndClamp);
        gl.uniform4fv(ub.uBleedMatrix0, params.bleedMatrix0);
        gl.uniform4fv(ub.uBleedMatrix1, params.bleedMatrix1);
        gl.uniform4fv(ub.uBleedMatrix2, params.bleedMatrix2);
        gl.uniform4fv(ub.uBleedParams, params.bleedParams);
        gl.uniform4fv(ub.uBleedBand, params.bleedBand);
        gl.uniform4fv(ub.uDispersion, params.dispersion);
        gl.uniform4fv(ub.uDirections, params.directions);
        gl.uniform4fv(ub.uRimGeometry, params.rimGeometry);
        gl.uniform4fv(ub.uRimStyle, params.rimStyle);
        gl.uniform4fv(ub.uRingGeometry, params.ringGeometry);
        gl.uniform4fv(ub.uRingStyle, params.ringStyle);
        gl.uniform4fv(ub.uShadowGeometry, params.shadowGeometry);
        gl.uniform4fv(ub.uShadowBackdrop, params.shadowBackdrop);
        gl.uniform4fv(ub.uShadowMatrix0, params.shadowMatrix0);
        gl.uniform4fv(ub.uShadowMatrix1, params.shadowMatrix1);
        gl.uniform4fv(ub.uShadowMatrix2, params.shadowMatrix2);
        gl.uniform4fv(ub.uShadowBlend, params.shadowBlend);
        gl.uniform4fv(ub.uToneHold, params.toneHold);
        gl.uniform1i(ub.uFlags, params.flags);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
        gl.uniform1i(ub.uSource, 0);
        this.drawFullscreenQuad();

        this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, rect);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
        this.applyScissor(rect);
        const uh = this.progGroupHl.uniforms;
        gl.useProgram(this.progGroupHl.program);
        gl.uniform2f(uh.uViewportSize, this.width, this.height);
        gl.uniform1f(uh.uOvalization, glass.gradientOvalization);
        gl.uniform1f(uh.uHighlightSpread, glass.highlightSpread);
        gl.uniform1f(uh.uOpacity, 1.0);
        gl.uniform1i(uh.uCount, 2);
        gl.uniform4fv(uh['uRects[0]'], this.rectBuf);
        gl.uniform1fv(uh['uRadii[0]'], this.radiiBuf);
        gl.uniform1f(uh.uSmoothness, b.unionSmoothness);
        gl.uniform4f(uh.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
        gl.uniform4f(uh.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
        gl.uniform4f(uh.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
        gl.uniform1f(uh.uBias, HIGHLIGHT_VIBRANCY[4]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
        gl.uniform1i(uh.uBackdrop, 0);
        this.drawFullscreenQuad();

        this.runGlowPass(b, rect, dark);
        this.runGlowPass(b.cancel, rect, dark);
      } else {
        const u = this.progGlassBg.uniforms;
        gl.useProgram(this.progGlassBg.program);
        gl.uniform2f(u.uViewportSize, this.width, this.height);
        gl.uniform2f(u.uCenter, b.cx, b.cy);
        gl.uniform2f(u.uHalfSize, b.drawW * 0.5, b.drawH * 0.5);
        gl.uniform1f(u.uCornerRadius, b.radius);
        gl.uniform1f(u.uOvalization, glass.gradientOvalization);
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
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
        gl.uniform1i(u.uSource, 0);
        this.drawFullscreenQuad();

        this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, rect);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
        this.applyScissor(rect);
        const uh = this.progHighlight.uniforms;
        gl.useProgram(this.progHighlight.program);
        gl.uniform2f(uh.uViewportSize, this.width, this.height);
        gl.uniform2f(uh.uCenter, b.cx, b.cy);
        gl.uniform2f(uh.uHalfSize, b.drawW * 0.5, b.drawH * 0.5);
        gl.uniform1f(uh.uCornerRadius, b.radius);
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

        this.runGlowPass(b, rect, dark);
      }
      gl.disable(gl.SCISSOR_TEST);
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
