/**
 * WebGL2 compositor for SegmentedControl (segmented-control/) sharing core/:
 * Exact 1:1 port of LiquidLensStyle::Large (MaterialView.cpp + tabbar/gl/pipeline.js):
 *  1. rtBackdrop + tertiarySystemFill track -> rtPlatter (mipmapped)
 *  2. rtScene = rtPlatter + normal titles/icons OUTSIDE the lens (cutout) -> mipmapped
 *  3. rtLensBg = rtScene + backgroundWarp (36 pt, +9 * lift, oval 0.5, clipped)
 *  4. rtLensComposite = rtLensBg + resting pill (1 - lift)
 *     (if restingOpacity > 0, copy rtLensComposite -> rtLensBg + mipmap!)
 *  5. GlassBackground (active = 1.0, NO squaring lift!)
 *  6. Inside-lens titles/icons (cutout inverted) -> rtWarped
 *     -> contentWarp (11.2 pt, -17.5 * lift, oval 0.5) -> rtWarped2
 *     -> materialWarp (contentLensingHeight / Amount, oval 0.0) -> rtLensComposite
 *  7. GlassForeground (5-tap chromatic dispersion) over rtLensComposite
 *  8. 4-lobe specular highlight over rtLensComposite
 */

import { FULLSCREEN_VERTEX_GLSL } from '../core/shaders/common.glsl.js';
import {
  GLASS_BACKGROUND_FRAG_GLSL,
  GLASS_FOREGROUND_FRAG_GLSL,
} from '../core/shaders/glass.glsl.js';
import {
  SDF_HIGHLIGHT_FRAG_GLSL,
  DISPLACEMENT_WARP_FRAG_GLSL,
} from '../core/shaders/sdfEffect.glsl.js';
import {
  BLIT_FRAG_GLSL,
  BINOMIAL_DOWNSAMPLE_FRAG_GLSL,
  SOLID_CAPSULE_FRAG_GLSL,
  VIBRANT_CONTENT_FRAG_GLSL,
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
  resolveGlass,
  createDefaultGlass,
  interpolateGlass,
  HIGHLIGHT_VIBRANCY,
} from '../core/glass/materialProvider.js';
import {
  buildGlassBackgroundUniforms,
  buildGlassForegroundUniforms,
} from '../core/glass/renderParams.js';

function drawSegIcon(ctx, name, cx, cy, size) {
  ctx.save();
  ctx.translate(cx - size * 0.5, cy - size * 0.5);
  ctx.scale(size / 24, size / 24);
  if (name === 'home') {
    const p = new Path2D('M12 3.2l8.5 7.4V20a1 1 0 0 1-1 1H14.5v-5.5a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1V21H4.5a1 1 0 0 1-1-1v-9.4L12 3.2z');
    ctx.fill(p);
  } else if (name === 'search') {
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(10.8, 10.8, 6.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(15.6, 15.6);
    ctx.lineTo(20.5, 20.5);
    ctx.stroke();
  } else if (name === 'profile') {
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(12, 12, 9.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12, 9.2, 3.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(12, 19.2, 5.2, Math.PI * 1.12, Math.PI * 1.88);
    ctx.fill();
  }
  ctx.restore();
}

export class SegmentedGLPipeline {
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
    this.progCapsule = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SOLID_CAPSULE_FRAG_GLSL, 'solidCapsule');
    this.progVibrant = createProgram(gl, FULLSCREEN_VERTEX_GLSL, VIBRANT_CONTENT_FRAG_GLSL, 'vibrantContent');
    this.progGlassBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_BACKGROUND_FRAG_GLSL, 'glassBg');
    this.progGlassFg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_FOREGROUND_FRAG_GLSL, 'glassFg');
    this.progHighlight = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SDF_HIGHLIGHT_FRAG_GLSL, 'sdfHighlight');
    this.progWarp = createProgram(gl, FULLSCREEN_VERTEX_GLSL, DISPLACEMENT_WARP_FRAG_GLSL, 'warp');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'binomialDownsample');

    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.rtPlatter = createRenderTarget(gl, 2, 2, true);
    this.rtScene = createRenderTarget(gl, 2, 2, true);
    this.rtLensBg = createRenderTarget(gl, 2, 2, true);
    this.rtLensComposite = createRenderTarget(gl, 2, 2, false);
    this.rtWarped = createRenderTarget(gl, 2, 2, false);
    this.rtWarped2 = createRenderTarget(gl, 2, 2, false);
    this.rtScratch = createRenderTarget(gl, 2, 2, false);

    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');
    this.backdropImage = null;
    this.lastBackdropKey = '';

    this.contentCanvas = document.createElement('canvas');
    this.contentCtx = this.contentCanvas.getContext('2d');
    this.contentTex = createEmptyTexture(gl, 2, 2);
    this.lastContentRange = null;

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
      resizeRenderTarget(this.gl, this.rtPlatter, pw, ph);
      resizeRenderTarget(this.gl, this.rtScene, pw, ph);
      resizeRenderTarget(this.gl, this.rtLensBg, pw, ph);
      resizeRenderTarget(this.gl, this.rtLensComposite, pw, ph);
      resizeRenderTarget(this.gl, this.rtWarped, pw, ph);
      resizeRenderTarget(this.gl, this.rtWarped2, pw, ph);
      resizeRenderTarget(this.gl, this.rtScratch, pw, ph);
      clearAndResizeTexture(this.gl, this.contentTex, pw, ph);
      this.lastBackdropKey = '';
      this.lastContentRange = null;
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
    } else if (config.backdrop.mode === 'light') {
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
      ctx.fillStyle = dark ? '#000000' : '#f2f2f7';
      ctx.fillRect(0, 0, vw, vh);
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';
      const cw = Math.min(vw - 24, config.control.width * (config.control.previewScale || 1) + 32);
      const ch = config.control.height * (config.control.previewScale || 1) + 28;
      ctx.beginPath();
      ctx.roundRect((vw - cw) * 0.5, (vh - ch) * 0.5, cw, ch, ch * 0.5);
      ctx.fill();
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

  renderContentStrip(state, config) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const r = state.controlRect;
    const sc = config.control.previewScale || 1;
    const t = config.typography;

    const curTop = Math.max(0, Math.floor((r.y - 24) * this.dpr));
    const curBot = Math.min(ph, Math.ceil((r.y + r.height + 24) * this.dpr));
    const topPx = this.lastContentRange ? Math.min(this.lastContentRange.top, curTop) : curTop;
    const botPx = this.lastContentRange ? Math.max(this.lastContentRange.bot, curBot) : curBot;
    const stripH = Math.max(1, botPx - topPx);
    this.lastContentRange = { top: curTop, bot: curBot };

    if (this.contentCanvas.width !== pw || this.contentCanvas.height !== stripH) {
      this.contentCanvas.width = pw;
      this.contentCanvas.height = stripH;
    }
    const ctx = this.contentCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, stripH);
    ctx.translate(0, -topPx);
    ctx.scale(this.dpr, this.dpr);

    // Draw pure white alpha mask; VIBRANT_CONTENT_FRAG_GLSL applies exact label color + SDF cutout!
    for (let i = 0; i < state.segments.length; i++) {
      const seg = state.segments[i];
      const f = state.frames[i];
      if (!f) continue;
      const cx = r.x + f.x + f.width * 0.5;
      const cy = r.y + f.height * 0.5;
      const isSelected = i === state.activeIndex;
      const alpha = state.dimAlphas[i] ?? 1.0;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#ffffff';
      if (seg.icon) {
        drawSegIcon(ctx, seg.icon, cx, cy, t.iconSize * sc);
      } else if (seg.title) {
        const weight = isSelected ? t.weightSelected : t.weightRegular;
        ctx.font = `${weight} ${Math.round(t.fontSize * sc)}px ${t.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(seg.title, cx, cy + 0.5);
      }
      ctx.restore();
    }
    ctx.restore();

    uploadCanvasRegion(this.gl, this.contentTex, this.contentCanvas, 0, topPx, ph);
  }

  drawCutoutContent(targetFbo, dirty, ind, fgRgb, invertCutout, backdropTex) {
    const gl = this.gl;
    const uv = this.progVibrant.uniforms;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
    this.applyScissor(dirty);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progVibrant.program);
    gl.uniform4f(uv.uColorRow0, 0, 0, 0, 0);
    gl.uniform4f(uv.uColorRow1, 0, 0, 0, 0);
    gl.uniform4f(uv.uColorRow2, 0, 0, 0, 0);
    gl.uniform4f(uv.uColorBias, fgRgb[0], fgRgb[1], fgRgb[2], 0);
    gl.uniform1f(uv.uOpacity, fgRgb[3]);
    gl.uniform1i(uv.uUseCutout, 1);
    gl.uniform2f(uv.uViewportSize, this.width, this.height);
    gl.uniform2f(uv.uCutoutCenter, ind.cx, ind.cy);
    gl.uniform2f(uv.uCutoutHalfSize, ind.width * 0.5, ind.height * 0.5);
    gl.uniform1f(uv.uCutoutRadius, ind.radius);
    gl.uniform1i(uv.uInvertCutout, invertCutout ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, backdropTex);
    gl.uniform1i(uv.uBackdrop, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.contentTex);
    gl.uniform1i(uv.uCoverage, 1);
    this.drawFullscreenQuad();
  }

  dirtyRectFor(state, pad = 44) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const r = state.controlRect;
    const ind = state.indicator;
    const minX = Math.min(r.x, ind.cx - ind.width * 0.5) - pad;
    const maxX = Math.max(r.x + r.width, ind.cx + ind.width * 0.5) + pad;
    const minY = Math.min(r.y, ind.cy - ind.height * 0.5) - pad;
    const maxY = Math.max(r.y + r.height, ind.cy + ind.height * 0.5) + pad;
    const x0 = Math.max(0, Math.floor(minX * this.dpr));
    const x1 = Math.min(pw, Math.ceil(maxX * this.dpr));
    const y0 = Math.max(0, ph - Math.ceil(maxY * this.dpr));
    const y1 = Math.min(ph, ph - Math.floor(minY * this.dpr));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  parseRgba(str, fallback) {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(str);
    if (!m) return fallback;
    return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255, m[4] != null ? Number(m[4]) : 1];
  }

  render(state, config) {
    const gl = this.gl;
    this.updateBackdrop(config);
    this.renderContentStrip(state, config);

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = config.theme === 'dark';
    const r = state.controlRect;
    const ind = state.indicator;
    const lift = ind.lift;
    const sc = config.control.previewScale || 1;
    const dirty = this.dirtyRectFor(state);
    const fgRgb = this.parseRgba(dark ? config.colors.labelDark : config.colors.labelLight, dark ? [1, 1, 1, 0.96] : [0, 0, 0, 0.92]);

    // ─── PASS 1: rtPlatter = Wallpaper + Track well (no titles/icons!) ───
    gl.disable(gl.SCISSOR_TEST);
    this.copyFboRect(this.rtBackdrop.fbo, this.rtPlatter.fbo, { x: 0, y: 0, w: pw, h: ph });
    const trackColor = this.parseRgba(dark ? config.colors.trackDark : config.colors.trackLight, [0.46, 0.46, 0.5, 0.24]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtPlatter.fbo);
    this.applyScissor(dirty);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    {
      const ur = this.progCapsule.uniforms;
      gl.useProgram(this.progCapsule.program);
      gl.uniform2f(ur.uViewportSize, this.width, this.height);
      gl.uniform2f(ur.uCenter, r.x + r.width * 0.5, r.y + r.height * 0.5);
      gl.uniform2f(ur.uHalfSize, r.width * 0.5, r.height * 0.5);
      gl.uniform1f(ur.uCornerRadius, r.height * 0.5);
      gl.uniform4f(ur.uColor, trackColor[0], trackColor[1], trackColor[2], trackColor[3]);
      gl.uniform1f(ur.uOpacity, 1.0);
      gl.uniform1i(ur.uUseClip, 0);
      gl.uniform1i(ur.uShadowOnly, 0);
      this.drawFullscreenQuad();
    }
    gl.disable(gl.SCISSOR_TEST);
    buildBinomialMipmap(gl, this.rtPlatter, this.progDownsample, this.vao, dirty);

    // ─── PASS 2: rtScene = rtPlatter + normal titles/icons OUTSIDE lens cutout ───
    // Neighboring titles/icons ARE refracted by the lens edge; the one directly inside is NOT double-ghosted!
    this.copyFboRect(this.rtPlatter.fbo, this.rtScene.fbo, { x: 0, y: 0, w: pw, h: ph });
    this.drawCutoutContent(this.rtScene.fbo, dirty, ind, fgRgb, false, this.rtPlatter.texture);
    gl.disable(gl.SCISSOR_TEST);
    buildBinomialMipmap(gl, this.rtScene, this.progDownsample, this.vao, dirty);

    // ─── PASS 3A: rtLensBg = rtScene + backgroundWarp (36 pt, +9 * lift, oval 0.5) ───
    this.copyFboRect(this.rtScene.fbo, this.rtLensBg.fbo, { x: 0, y: 0, w: pw, h: ph });
    const restingOpacity = 1 - lift < 1 / 512 ? 0 : 1 - lift;
    if (lift > 1 / 512) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensBg.fbo);
      this.applyScissor(dirty);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const uw = this.progWarp.uniforms;
      gl.useProgram(this.progWarp.program);
      gl.uniform2f(uw.uViewportSize, this.width, this.height);
      gl.uniform2f(uw.uCenter, ind.cx, ind.cy);
      gl.uniform2f(uw.uHalfSize, ind.width * 0.5, ind.height * 0.5);
      gl.uniform1f(uw.uCornerRadius, ind.radius);
      gl.uniform1f(uw.uOvalization, 0.5);
      gl.uniform1f(uw.uMapHeight, 36.0 * sc);
      gl.uniform1f(uw.uAmount, 9.0 * lift * sc);
      gl.uniform1f(uw.uOpacity, lift);
      gl.uniform1i(uw.uClipToLens, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScene.texture);
      gl.uniform1i(uw.uSource, 0);
      this.drawFullscreenQuad();
      gl.disable(gl.SCISSOR_TEST);
      if (restingOpacity === 0) {
        buildBinomialMipmap(gl, this.rtLensBg, this.progDownsample, this.vao, dirty);
      }
    }

    // ─── PASS 3B: rtLensComposite = rtLensBg + resting pill + GlassBackground ───
    this.copyFboRect(this.rtLensBg.fbo, this.rtLensComposite.fbo, { x: 0, y: 0, w: pw, h: ph });
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
    this.applyScissor(dirty);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (restingOpacity > 0) {
      const indColor = this.parseRgba(dark ? config.colors.indicatorDark : config.colors.indicatorLight, dark ? [0.92, 0.92, 0.96, 0.3] : [1, 1, 1, 1]);
      const ur = this.progCapsule.uniforms;
      gl.useProgram(this.progCapsule.program);
      gl.uniform2f(ur.uViewportSize, this.width, this.height);
      gl.uniform2f(ur.uCenter, ind.cx, ind.cy);
      gl.uniform2f(ur.uHalfSize, ind.width * 0.5, ind.height * 0.5);
      gl.uniform1f(ur.uCornerRadius, ind.radius);
      gl.uniform4f(ur.uColor, indColor[0], indColor[1], indColor[2], indColor[3]);
      gl.uniform1f(ur.uOpacity, restingOpacity);
      gl.uniform1i(ur.uUseClip, 0);
      gl.uniform1i(ur.uShadowOnly, 0);
      this.drawFullscreenQuad();
    }

    const effScale = config.displayScale === 'auto' ? this.dpr : Math.max(1, Number(config.displayScale) || this.dpr);
    const glassVariant = config.lensGlass === 'regular' || config.lensGlass === 'light' || config.lensGlass === 'dark'
      ? config.lensGlass
      : 'control';
    const liftedGlass = resolveGlass(glassVariant, { width: ind.width, height: ind.height }, config.theme, effScale);
    const glass = glassVariant === 'control'
      ? interpolateGlass(createDefaultGlass(), liftedGlass, lift)
      : liftedGlass;

    if (lift > 1 / 512) {
      if (restingOpacity > 0) {
        this.copyFboRect(this.rtLensComposite.fbo, this.rtLensBg.fbo, dirty);
        buildBinomialMipmap(gl, this.rtLensBg, this.progDownsample, this.vao, dirty);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
        gl.viewport(0, 0, pw, ph);
        this.applyScissor(dirty);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }

      const bgParams = buildGlassBackgroundUniforms(glass, pw, ph, this.dpr, false);
      const u = this.progGlassBg.uniforms;
      gl.useProgram(this.progGlassBg.program);
      gl.uniform2f(u.uViewportSize, this.width, this.height);
      gl.uniform2f(u.uCenter, ind.cx, ind.cy);
      gl.uniform2f(u.uHalfSize, ind.width * 0.5, ind.height * 0.5);
      gl.uniform1f(u.uCornerRadius, ind.radius);
      gl.uniform1f(u.uOvalization, 0.0);
      gl.uniform1f(u.uOpacity, 1.0);
      gl.uniform4fv(u.uUvMatrix, bgParams.uvMatrix);
      gl.uniform4fv(u.uRefraction, bgParams.refraction);
      gl.uniform4fv(u.uOuterAndBlur, bgParams.outerAndBlur);
      gl.uniform4fv(u.uBlurDistances, bgParams.blurDistances);
      gl.uniform4fv(u.uBlurWidths, bgParams.blurWidths);
      gl.uniform4fv(u.uBlurFill, bgParams.blurFill);
      gl.uniform4fv(u.uFaceMatrix0, bgParams.faceMatrix0);
      gl.uniform4fv(u.uFaceMatrix1, bgParams.faceMatrix1);
      gl.uniform4fv(u.uFaceMatrix2, bgParams.faceMatrix2);
      gl.uniform4fv(u.uFaceAndClamp, bgParams.faceAndClamp);
      gl.uniform4fv(u.uBleedMatrix0, bgParams.bleedMatrix0);
      gl.uniform4fv(u.uBleedMatrix1, bgParams.bleedMatrix1);
      gl.uniform4fv(u.uBleedMatrix2, bgParams.bleedMatrix2);
      gl.uniform4fv(u.uBleedParams, bgParams.bleedParams);
      gl.uniform4fv(u.uBleedBand, bgParams.bleedBand);
      gl.uniform4fv(u.uDispersion, bgParams.dispersion);
      gl.uniform4fv(u.uDirections, bgParams.directions);
      gl.uniform4fv(u.uRimGeometry, bgParams.rimGeometry);
      gl.uniform4fv(u.uRimStyle, bgParams.rimStyle);
      gl.uniform4fv(u.uRingGeometry, bgParams.ringGeometry);
      gl.uniform4fv(u.uRingStyle, bgParams.ringStyle);
      gl.uniform4fv(u.uShadowGeometry, bgParams.shadowGeometry);
      gl.uniform4fv(u.uShadowBackdrop, bgParams.shadowBackdrop);
      gl.uniform4fv(u.uShadowMatrix0, bgParams.shadowMatrix0);
      gl.uniform4fv(u.uShadowMatrix1, bgParams.shadowMatrix1);
      gl.uniform4fv(u.uShadowMatrix2, bgParams.shadowMatrix2);
      gl.uniform4fv(u.uShadowBlend, bgParams.shadowBlend);
      gl.uniform4fv(u.uToneHold, bgParams.toneHold);
      gl.uniform1i(u.uFlags, bgParams.flags);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtLensBg.texture);
      gl.uniform1i(u.uSource, 0);
      this.drawFullscreenQuad();
    }

    // ─── PASS 4: Inside-lens title/icon with EXACT contentWarp + materialWarp! ───
    if (lift > 1 / 512) {
      // 4a) Render clean inverted-cutout content into rtWarped
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtWarped.fbo);
      this.applyScissor(dirty);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.drawCutoutContent(this.rtWarped.fbo, dirty, ind, fgRgb, true, this.rtPlatter.texture);

      // 4b) contentWarp (MaterialView.cpp: 11.2 pt, -17.5 * lift, ovalization 0.5) -> rtWarped2
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtWarped2.fbo);
      this.applyScissor(dirty);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const uw = this.progWarp.uniforms;
      gl.useProgram(this.progWarp.program);
      gl.uniform2f(uw.uViewportSize, this.width, this.height);
      gl.uniform2f(uw.uCenter, ind.cx, ind.cy);
      gl.uniform2f(uw.uHalfSize, ind.width * 0.5, ind.height * 0.5);
      gl.uniform1f(uw.uCornerRadius, ind.radius);
      gl.uniform1f(uw.uOvalization, 0.5);
      gl.uniform1f(uw.uMapHeight, 11.2 * sc);
      gl.uniform1f(uw.uAmount, -17.5 * lift * sc);
      gl.uniform1f(uw.uOpacity, 1.0);
      gl.uniform1i(uw.uClipToLens, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtWarped.texture);
      gl.uniform1i(uw.uSource, 0);
      this.drawFullscreenQuad();

      // 4c) materialWarp (contentLensingHeight / contentLensingAmount, ovalization 0.0) -> rtLensComposite
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
      this.applyScissor(dirty);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progWarp.program);
      gl.uniform2f(uw.uViewportSize, this.width, this.height);
      gl.uniform2f(uw.uCenter, ind.cx, ind.cy);
      gl.uniform2f(uw.uHalfSize, ind.width * 0.5, ind.height * 0.5);
      gl.uniform1f(uw.uCornerRadius, ind.radius);
      gl.uniform1f(uw.uOvalization, 0.0);
      gl.uniform1f(uw.uMapHeight, Math.max(liftedGlass.contentLensingHeight, 0.1));
      gl.uniform1f(uw.uAmount, glass.contentLensingAmount);
      gl.uniform1f(uw.uOpacity, 1.0);
      gl.uniform1i(uw.uClipToLens, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtWarped2.texture);
      gl.uniform1i(uw.uSource, 0);
      this.drawFullscreenQuad();

      // ─── PASS 5: GlassForeground (5-tap chromatic dispersion over lens + warped content!) ───
      if (glassVariant === 'control') {
        this.copyFboRect(this.rtLensComposite.fbo, this.rtScratch.fbo, dirty);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
        this.applyScissor(dirty);
        const fgParams = buildGlassForegroundUniforms(glass, pw, ph, this.dpr);
        const uf = this.progGlassFg.uniforms;
        gl.useProgram(this.progGlassFg.program);
        gl.uniform2f(uf.uViewportSize, this.width, this.height);
        gl.uniform2f(uf.uCenter, ind.cx, ind.cy);
        gl.uniform2f(uf.uHalfSize, ind.width * 0.5, ind.height * 0.5);
        gl.uniform1f(uf.uCornerRadius, ind.radius);
        gl.uniform1f(uf.uOpacity, 1.0);
        gl.uniform4fv(uf.uUvMatrix, fgParams.uvMatrix);
        gl.uniform4fv(uf.uRefraction, fgParams.refraction);
        gl.uniform4fv(uf.uDispersion, fgParams.dispersion);
        gl.uniform4fv(uf.uDirections, fgParams.directions);
        gl.uniform4fv(uf.uEdgeFade, fgParams.edgeFade);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
        gl.uniform1i(uf.uSource, 0);
        this.drawFullscreenQuad();
      }

      // ─── PASS 6: 4-lobe specular highlight ───
      this.copyFboRect(this.rtLensComposite.fbo, this.rtScratch.fbo, dirty);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
      this.applyScissor(dirty);
      const uh = this.progHighlight.uniforms;
      gl.useProgram(this.progHighlight.program);
      gl.uniform2f(uh.uViewportSize, this.width, this.height);
      gl.uniform2f(uh.uCenter, ind.cx, ind.cy);
      gl.uniform2f(uh.uHalfSize, ind.width * 0.5, ind.height * 0.5);
      gl.uniform1f(uh.uCornerRadius, ind.radius);
      gl.uniform1f(uh.uOvalization, 0.0);
      gl.uniform1f(uh.uHighlightSpread, glass.highlightSpread);
      gl.uniform1f(uh.uOpacity, lift);
      gl.uniform4f(uh.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
      gl.uniform4f(uh.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
      gl.uniform4f(uh.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
      gl.uniform1f(uh.uBias, HIGHLIGHT_VIBRANCY[4]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
      gl.uniform1i(uh.uBackdrop, 0);
      this.drawFullscreenQuad();
    } else {
      // Resting state: draw crisp unwarped content directly inside the resting pill!
      this.drawCutoutContent(this.rtLensComposite.fbo, dirty, ind, fgRgb, true, this.rtPlatter.texture);
    }

    // Final blit to screen
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    this.blitToCurrent(this.rtLensComposite.texture, 1.0);
  }
}
