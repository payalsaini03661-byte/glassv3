/**
 * WebGL2 compositor for the Liquid Glass Morphing Menu (menu/) sharing core/:
 *  - Uses core/shaders/glassGroup.glsl.js (exact IPR sdfUnion()) to physically merge
 *    the ••• circle (groupBlob) and the expanding menu platter (menuBlob) with
 *    MorphAnimationSettings.h's dynamic 20 pt Gaussian union radius!
 *  - Exact 4-lobe specular highlight flowing seamlessly across the morphing liquid neck
 *  - Crossfade blur (4 pt) clipping menu content cleanly inside the morphing SDF capsule
 */

import { FULLSCREEN_VERTEX_GLSL } from '../core/shaders/common.glsl.js';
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
import { resolveGlass, HIGHLIGHT_VIBRANCY } from '../core/glass/materialProvider.js';
import { buildGlassBackgroundUniforms } from '../core/glass/renderParams.js';
import {
  shouldUseWhiteGlass,
  createWhiteGlassProgram,
  drawWhiteGlass,
} from '../core/gl/whiteGlass.js';

function drawMenuIcon(ctx, name, cx, cy) {
  ctx.save();
  ctx.translate(cx - 8, cy - 8);
  ctx.scale(16 / 24, 16 / 24);
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const paths = {
    copy: 'M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
    share: 'M12 3v12m0-12l-4 4m4-4l4 4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5',
    heart: 'M12 20.5l-1.2-1.1C5.7 14.8 2.5 11.9 2.5 8.3 2.5 5.4 4.8 3.2 7.6 3.2c1.6 0 3.2.8 4.4 2 1.2-1.2 2.8-2 4.4-2 2.8 0 5.1 2.2 5.1 5.1 0 3.6-3.2 6.5-8.3 11.1L12 20.5z',
    scissors: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm14-15L8.1 17.9M20 18L8.1 6.1',
    clipboard: 'M9 4h6v3H9zM7 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2',
    plus: 'M12 5v14M5 12h14',
    archive: 'M3 5h18v4H3zM5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9m-9 4h4',
    trash: 'M4 7h16m-2 0l-1 13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1L6 7m3-3h6a1 1 0 0 1 1 1v2H8V5a1 1 0 0 1 1-1z',
    pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6zm3 9v8',
  };
  const d = paths[name];
  if (d) {
    if (name === 'heart') ctx.fill(new Path2D(d));
    else ctx.stroke(new Path2D(d));
  }
  ctx.restore();
}

export class LiquidMorphMenuGLPipeline {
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
    this.progGroupBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_GROUP_BG_FRAG_GLSL, 'groupBg');
    this.progGroupHl = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_GROUP_HIGHLIGHT_FRAG_GLSL, 'groupHl');
    this.progWhiteGlass = createWhiteGlassProgram(gl, 'menuWhiteGlass');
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

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.lastDirtyRect = null;
    this.lastOverlayRange = null;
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
      const colors = ['#99ccf9', '#bfabf2', '#f7c491', '#a6dbc2', '#eba8ba', '#bac9f7'];
      for (let i = 0; i < colors.length; i++) {
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        ctx.roundRect(24, 36 + i * 108, vw - 48, 92, 20);
        ctx.fill();
      }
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

  computeDirtyRect(state, padPt = 58) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const g = state.groupBlob;
    const m = state.menuBlob;
    const minX = Math.min(g.cx - g.drawW * 0.5, m.cx - m.drawW * 0.5) - padPt;
    const maxX = Math.max(g.cx + g.drawW * 0.5, m.cx + m.drawW * 0.5) + padPt;
    const minY = Math.min(g.cy - g.drawH * 0.5, m.cy - m.drawH * 0.5) - padPt;
    const maxY = Math.max(g.cy + g.drawH * 0.5, m.cy + m.drawH * 0.5) + padPt;
    const x0 = Math.max(0, Math.floor(minX * this.dpr));
    const x1 = Math.min(pw, Math.ceil(maxX * this.dpr));
    const y0 = Math.max(0, ph - Math.ceil(maxY * this.dpr));
    const y1 = Math.min(ph, ph - Math.floor(minY * this.dpr));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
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

  isDarkGlass(config) {
    if (config.glassVariant === 'dark') return true;
    if (config.glassVariant === 'light') return false;
    return config.theme === 'dark';
  }

  renderOverlay(state, config) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = this.isDarkGlass(config);
    const fg = dark ? 'rgba(255,255,255,0.96)' : 'rgba(0,0,0,0.90)';
    const sub = dark ? 'rgba(235,235,245,0.58)' : 'rgba(60,60,67,0.62)';
    const sep = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.10)';
    const hoverBg = dark ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.08)';
    const t = config.typography;

    const g = state.groupBlob;
    const m = state.menuBlob;
    const minTop = Math.max(0, Math.min(g.cy - g.drawH * 0.5, m.cy - m.drawH * 0.5) - 24);
    const maxBot = Math.min(this.height, Math.max(g.cy + g.drawH * 0.5, m.cy + m.drawH * 0.5) + 24);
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

    // 1. ••• dots inside groupBlob (per-blob crossfadeBlur per LiquidMorphAnimation.cpp)
    if (g.contentAlpha > 0.01) {
      const gBlur = Math.min(4.0, g.contentBlur || 0);
      ctx.save();
      ctx.translate(g.cx, g.cy);
      ctx.scale(Math.max(0.05, g.scale), Math.max(0.05, g.scale));
      ctx.globalAlpha = g.contentAlpha;
      ctx.filter = gBlur > 0.2 ? `blur(${gBlur.toFixed(2)}px)` : 'none';
      ctx.fillStyle = fg;
      for (const ox of [-7.0, 0.0, 7.0]) {
        ctx.beginPath();
        ctx.arc(ox, 0, 2.15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Menu items clipped strictly inside the morphing menuBlob SDF capsule!
    if (m.contentAlpha > 0.01 && m.drawW > 8 && m.drawH > 8) {
      const mBlur = Math.min(4.5, m.contentBlur || 0);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(m.cx - m.drawW * 0.5, m.cy - m.drawH * 0.5, m.drawW, m.drawH, m.radius);
      ctx.clip();

      ctx.translate(m.cx, m.cy);
      ctx.scale(Math.max(0.05, m.drawW / state.menuRect.width), Math.max(0.05, m.drawH / state.menuRect.height));
      ctx.translate(-state.menuRect.width * 0.5, -state.menuRect.height * 0.5);
      ctx.globalAlpha = m.contentAlpha;
      ctx.filter = mBlur > 0.2 ? `blur(${mBlur.toFixed(2)}px)` : 'none';

      for (const row of state.rows) {
        if (row.kind === 'sep') {
          ctx.fillStyle = sep;
          ctx.fillRect(config.menu.separatorInset, row.y, state.menuRect.width - config.menu.separatorInset * 2, row.height);
        } else if (row.kind === 'header') {
          ctx.fillStyle = sub;
          ctx.font = `600 ${t.headerSize}px ${t.fontFamily}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(row.text, 20, row.y + row.height * 0.5);
        } else if (row.kind === 'inline') {
          const hovered = state.hoveredRowId === row.item.id;
          if (hovered) {
            ctx.fillStyle = hoverBg;
            ctx.beginPath();
            ctx.roundRect(row.x + 2, row.y + 2, row.width - 4, row.height - 4, 16);
            ctx.fill();
          }
          ctx.fillStyle = fg;
          ctx.strokeStyle = fg;
          drawMenuIcon(ctx, row.item.icon, row.x + row.width * 0.5, row.y + 22);
          ctx.font = `500 11px ${t.fontFamily}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(row.item.label, row.x + row.width * 0.5, row.y + 42);
        } else if (row.kind === 'row') {
          const item = row.item;
          if (state.hoveredRowId === item.id) {
            ctx.fillStyle = hoverBg;
            ctx.beginPath();
            ctx.roundRect(row.x, row.y + 1, row.width, row.height - 2, config.menu.highlightRadius);
            ctx.fill();
          }
          const alpha = item.disabled ? 0.35 : 1.0;
          ctx.save();
          ctx.globalAlpha = m.contentAlpha * alpha;
          const color = item.destructive ? '#ff453a' : fg;
          ctx.fillStyle = color;
          ctx.strokeStyle = color;

          if (item.checked) {
            ctx.font = `600 14px ${t.fontFamily}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('✓', 24, row.y + row.height * 0.5);
          }

          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.font = `400 ${t.itemSize}px ${t.fontFamily}`;
          const textX = 38;
          if (item.subtitle) {
            ctx.fillText(item.label, textX, row.y + row.height * 0.36);
            ctx.fillStyle = sub;
            ctx.font = `400 ${t.subtitleSize}px ${t.fontFamily}`;
            ctx.fillText(item.subtitle, textX, row.y + row.height * 0.68);
          } else {
            ctx.fillText(item.label, textX, row.y + row.height * 0.5);
          }

          if (item.icon) {
            ctx.fillStyle = color;
            ctx.strokeStyle = color;
            drawMenuIcon(ctx, item.icon, state.menuRect.width - 28, row.y + row.height * 0.5);
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }
    ctx.restore();

    uploadCanvasRegion(this.gl, this.overlayTex, this.overlayCanvas, 0, topPx, ph);
  }

  render(state, config) {
    const gl = this.gl;
    this.updateBackdrop(config);

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = this.isDarkGlass(config);

    const currDirty = this.computeDirtyRect(state);
    const frameDirty = this.unionRects(this.lastDirtyRect, currDirty);
    this.copyFboRect(this.rtBackdrop.fbo, this.rtSurface.fbo, frameDirty);

    // Build the 2-blob array: [groupBlob (•••), menuBlob (expanded menu)]
    const showMenuBlob = (state.open || state.morphing) && state.menuBlob.drawW > 1 && state.menuBlob.drawH > 1;
    const showGroupBlob = state.groupBlob.drawW > 1 && state.groupBlob.drawH > 1;
    const activeItems = [];
    if (showGroupBlob) {
      const g = state.groupBlob;
      activeItems.push({ cx: g.cx, cy: g.cy, halfW: g.drawW * 0.5, halfH: g.drawH * 0.5, radius: Math.max(0.5, g.radius) });
    }
    if (showMenuBlob) {
      const m = state.menuBlob;
      activeItems.push({ cx: m.cx, cy: m.cy, halfW: m.drawW * 0.5, halfH: m.drawH * 0.5, radius: Math.max(0.5, m.radius) });
    }
    const count = activeItems.length;
    this.rectBuf.fill(0);
    this.radiiBuf.fill(0);
    for (let i = 0; i < count; i++) {
      const it = activeItems[i];
      this.rectBuf[i * 4 + 0] = it.cx;
      this.rectBuf[i * 4 + 1] = it.cy;
      this.rectBuf[i * 4 + 2] = it.halfW;
      this.rectBuf[i * 4 + 3] = it.halfH;
      this.radiiBuf[i] = it.radius;
    }

    const effScale = config.displayScale === 'auto' ? this.dpr : Math.max(1, Number(config.displayScale) || this.dpr);
    const activeH = showMenuBlob ? Math.max(state.groupBlob.drawH, state.menuBlob.drawH) : state.triggerRect.height;
    const refH = Math.max(state.triggerRect.height, Math.min(activeH, 160));
    const glass = resolveGlass(config.glassVariant || 'regular', { width: refH, height: refH }, config.theme, effScale);
    const params = buildGlassBackgroundUniforms(glass, pw, ph, this.dpr, true);

    // ─── PASS 1 + 2: White-ready core glass on pure white, classic UiUi/IPR on Image & Dark ───
    if (count > 0 && shouldUseWhiteGlass(config.backdrop.mode)) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(frameDirty);
      drawWhiteGlass(gl, this.progWhiteGlass, {
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        items: activeItems,
        smoothness: count > 1 ? state.unionSmoothness : 0,
        dark,
        clear: config.glassVariant === 'clear',
        shadowY: showMenuBlob ? 8.0 : 7.0,
        shadowSigma: showMenuBlob ? 14.0 : 5.5,
        shadowAlpha: showMenuBlob ? (dark ? 0.14 : 0.08) : (dark ? 0.22 : 0.05),
        sourceTex: this.rtBackdrop.texture,
        backdropTex: this.rtBackdrop.texture,
        vao: this.vao,
      });
    } else if (count > 0) {
      // ─── PASS 1: Merged Liquid Glass group (groupBlob + menuBlob with dynamic 20 pt sdfUnion!) ───
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(frameDirty);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const ub = this.progGroupBg.uniforms;
      gl.useProgram(this.progGroupBg.program);
      gl.uniform2f(ub.uViewportSize, this.width, this.height);
      gl.uniform1f(ub.uOvalization, glass.gradientOvalization);
      gl.uniform1f(ub.uOpacity, 1.0);
      gl.uniform1i(ub.uCount, count);
      gl.uniform4fv(ub['uRects[0]'], this.rectBuf);
      gl.uniform1fv(ub['uRadii[0]'], this.radiiBuf);
      gl.uniform1f(ub.uSmoothness, state.unionSmoothness);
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

      // ─── PASS 2: 4-lobe specular highlight flowing over the morphing liquid neck ───
      this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, frameDirty);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(frameDirty);
      const uh = this.progGroupHl.uniforms;
      gl.useProgram(this.progGroupHl.program);
      gl.uniform2f(uh.uViewportSize, this.width, this.height);
      gl.uniform1f(uh.uOvalization, glass.gradientOvalization);
      gl.uniform1f(uh.uHighlightSpread, glass.highlightSpread);
      gl.uniform1f(uh.uOpacity, 1.0);
      gl.uniform1i(uh.uCount, count);
      gl.uniform4fv(uh['uRects[0]'], this.rectBuf);
      gl.uniform1fv(uh['uRadii[0]'], this.radiiBuf);
      gl.uniform1f(uh.uSmoothness, state.unionSmoothness);
      gl.uniform4f(uh.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
      gl.uniform4f(uh.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
      gl.uniform4f(uh.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
      gl.uniform1f(uh.uBias, HIGHLIGHT_VIBRANCY[4]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
      gl.uniform1i(uh.uBackdrop, 0);
      this.drawFullscreenQuad();
    }

    // ─── PASS 3: Button FlexInteraction glow ───
    if (!state.open && !state.morphing && state.buttonGlow) {
      const tr = state.triggerRect;
      const ug = this.progGlow.uniforms;
      const runGlow = (mat, opacity, loc, gx, gy, ex, ey) => {
        if (opacity <= 0.001) return;
        this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, frameDirty);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
        this.applyScissor(frameDirty);
        gl.useProgram(this.progGlow.program);
        gl.uniform2f(ug.uViewportSize, this.width, this.height);
        gl.uniform2f(ug.uPlatterCenter, g.cx, g.cy);
        gl.uniform2f(ug.uPlatterHalfSize, g.drawW * 0.5, g.drawH * 0.5);
        gl.uniform1f(ug.uPlatterRadius, g.radius);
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
      runGlow(this.bigGlowMatrix, state.buttonGlow.bigAlpha, false, g.cx, g.cy, 1, 1);
      const drawLoc = (item) => {
        if (!item || item.alpha <= 0.001) return;
        const f = state.buttonFlex;
        const lx = tr.x + item.location.x;
        const ly = tr.y + item.location.y;
        const cx0 = tr.x + tr.width * 0.5;
        const cy0 = tr.y + tr.height * 0.5;
        const gx = cx0 + (lx - cx0) * f.scale.x + f.translation.x * f.scale.x;
        const gy = cy0 + (ly - cy0) * f.scale.y + f.translation.y * f.scale.y;
        const ext = item.diameter * GLOW_COVERAGE_EXTENT * item.scale;
        runGlow(lm, item.alpha, true, gx, gy, ext * f.scale.x, ext * f.scale.y);
      };
      if (state.buttonGlow.tails) for (const t of state.buttonGlow.tails) drawLoc(t);
      drawLoc(state.buttonGlow.little);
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
