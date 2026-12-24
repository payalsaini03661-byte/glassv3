/**
 * Multi-pass WebGL2 Liquid Glass TabBar compositor.
 * Mirrors UiUi TabBar.cpp + LiquidLens/MaterialView.cpp + ContentView.cpp
 * using IPR's exact WebGL2 shaders and exact layer capture order.
 */

import { FULLSCREEN_VERTEX_GLSL } from '../../core/shaders/common.glsl.js';
import { GLASS_BACKGROUND_FRAG_GLSL, GLASS_FOREGROUND_FRAG_GLSL } from '../../core/shaders/glass.glsl.js';
import { SDF_HIGHLIGHT_FRAG_GLSL, DISPLACEMENT_WARP_FRAG_GLSL } from '../../core/shaders/sdfEffect.glsl.js';
import {
  BLIT_FRAG_GLSL,
  VIBRANT_CONTENT_FRAG_GLSL,
  RESTING_LENS_FRAG_GLSL,
  INNER_SHADOW_FRAG_GLSL,
  BINOMIAL_DOWNSAMPLE_FRAG_GLSL,
  FLEX_GLOW_FRAG_GLSL,
} from '../../core/shaders/filters.glsl.js';
import {
  GLOW_COVERAGE_EXTENT,
  makeBigGlowMatrix,
  makeLittleGlowMatrix,
  createGlowCoverageTexture,
} from '../../core/gl/glow.js';
import {
  createProgram,
  createRenderTarget,
  resizeRenderTarget,
  buildBinomialMipmap,
  createEmptyTexture,
  clearAndResizeTexture,
  uploadCanvasRegion,
} from '../../core/gl/glUtils.js';
import { TabContentRenderer } from './icons.js';
import {
  resolveGlass,
  interpolateGlass,
  createIdentityGlass,
  HIGHLIGHT_VIBRANCY,
  resolveAdaptiveColor,
} from '../../core/glass/materialProvider.js';
import {
  buildGlassBackgroundUniforms,
  buildGlassForegroundUniforms,
} from '../../core/glass/renderParams.js';
import {
  shouldUseWhiteGlass,
  createWhiteGlassProgram,
  drawWhiteGlass,
} from '../../core/gl/whiteGlass.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function makeColorMatrixValues(luminanceGain, chromaGain, bias) {
  const lumaDiff = luminanceGain - chromaGain;
  const r = lumaDiff * 0.2126;
  const g = lumaDiff * 0.7152;
  const b = lumaDiff * 0.0722;
  return [
    chromaGain + r, g, b, 0, bias,
    r, chromaGain + g, b, 0, bias,
    r, g, chromaGain + b, 0, bias,
    0, 0, 0, 1, 0,
  ];
}

export class TabBarGLPipeline {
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

    // Compile all shader programs
    this.progBlit = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BLIT_FRAG_GLSL, 'blit');
    this.progGlassBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_BACKGROUND_FRAG_GLSL, 'glassBg');
    this.progGlassFg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_FOREGROUND_FRAG_GLSL, 'glassFg');
    this.progHighlight = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SDF_HIGHLIGHT_FRAG_GLSL, 'sdfHighlight');
    this.progWarp = createProgram(gl, FULLSCREEN_VERTEX_GLSL, DISPLACEMENT_WARP_FRAG_GLSL, 'warp');
    this.progVibrant = createProgram(gl, FULLSCREEN_VERTEX_GLSL, VIBRANT_CONTENT_FRAG_GLSL, 'vibrant');
    this.progResting = createProgram(gl, FULLSCREEN_VERTEX_GLSL, RESTING_LENS_FRAG_GLSL, 'resting');
    this.progInnerShadow = createProgram(gl, FULLSCREEN_VERTEX_GLSL, INNER_SHADOW_FRAG_GLSL, 'innerShadow');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'binomialDownsample');
    this.progGlow = createProgram(gl, FULLSCREEN_VERTEX_GLSL, FLEX_GLOW_FRAG_GLSL, 'flexGlow');
    this.progWhiteGlass = createWhiteGlassProgram(gl, 'tabbarWhiteGlass');
    this.glowCoverageTex = createGlowCoverageTexture(gl);
    this.bigGlowMatrix = makeBigGlowMatrix();
    this.littleGlowMatrixDark = makeLittleGlowMatrix(true);
    this.littleGlowMatrixLight = makeLittleGlowMatrix(false);

    // Render targets
    // Mipmapped targets (built with exact IPR 9-tap separable binomial Gaussian mip pyramid):
    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.rtPlatter = createRenderTarget(gl, 2, 2, true);
    this.rtScene = createRenderTarget(gl, 2, 2, true);
    this.rtLensBg = createRenderTarget(gl, 2, 2, true);
    // Non-mipmapped targets (read via texture() — prevents incomplete-mipmap black output!):
    this.rtLensComposite = createRenderTarget(gl, 2, 2, false);
    this.rtWarped = createRenderTarget(gl, 2, 2, false);
    this.rtWarped2 = createRenderTarget(gl, 2, 2, false);
    this.rtScratch = createRenderTarget(gl, 2, 2, false);

    // Offscreen 2D backdrop fitter canvas
    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');
    this.backdropImage = null;
    this.backdropDirty = true;

    // Template icon+label content renderer
    this.contentRenderer = new TabContentRenderer();
    this.normalContentTex = createEmptyTexture(gl, 2, 2);
    this.selectedContentTex = createEmptyTexture(gl, 2, 2);
    this.lastNormalKey = '';
    this.lastSelectedKey = '';
    this.lastPlatterKey = '';
    this.lastDirtyRect = null;
    this.fboBaseDirty = true;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.identityGlass = createIdentityGlass();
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
      resizeRenderTarget(this.gl, this.rtPlatter, pw, ph);
      resizeRenderTarget(this.gl, this.rtScene, pw, ph);
      resizeRenderTarget(this.gl, this.rtLensBg, pw, ph);
      resizeRenderTarget(this.gl, this.rtLensComposite, pw, ph);
      resizeRenderTarget(this.gl, this.rtWarped, pw, ph);
      resizeRenderTarget(this.gl, this.rtWarped2, pw, ph);
      resizeRenderTarget(this.gl, this.rtScratch, pw, ph);
      clearAndResizeTexture(this.gl, this.normalContentTex, pw, ph);
      clearAndResizeTexture(this.gl, this.selectedContentTex, pw, ph);
      this.contentRenderer.resetRegions();
      this.backdropDirty = true;
      this.fboBaseDirty = true;
      this.lastNormalKey = '';
      this.lastSelectedKey = '';
      this.lastPlatterKey = '';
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
      const scale = fit === 'contain'
        ? Math.min(pw / iw, ph / ih)
        : Math.max(pw / iw, ph / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = (pw - dw) * 0.5;
      const dy = (ph - dh) * 0.5;
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, pw, ph);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(this.backdropImage, dx, dy, dw, dh);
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
    this.fboBaseDirty = true;
    this.lastPlatterKey = '';
    this.lastDirtyRect = null;
    this.backdropDirty = false;
  }

  applyGlassUniforms(prog, p, viewportW, viewportH, centerX, centerY, halfW, halfH, radius, ovalization, opacity) {
    const gl = this.gl;
    const u = prog.uniforms;
    gl.useProgram(prog.program);
    gl.uniform2f(u.uViewportSize, viewportW, viewportH);
    gl.uniform2f(u.uCenter, centerX, centerY);
    gl.uniform2f(u.uHalfSize, halfW, halfH);
    gl.uniform1f(u.uCornerRadius, radius);
    gl.uniform1f(u.uOvalization, ovalization);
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

  applyHighlightUniforms(vw, vh, cx, cy, hw, hh, radius, ovalization, spread, opacity, backdropTex) {
    const gl = this.gl;
    const u = this.progHighlight.uniforms;
    gl.useProgram(this.progHighlight.program);
    gl.uniform2f(u.uViewportSize, vw, vh);
    gl.uniform2f(u.uCenter, cx, cy);
    gl.uniform2f(u.uHalfSize, hw, hh);
    gl.uniform1f(u.uCornerRadius, radius);
    gl.uniform1f(u.uOvalization, ovalization);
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

  drawGlowPass(platterCenterX, platterCenterY, platterW, platterH, platterRadius, matrix, opacity, localized, glowCenterX, glowCenterY, glowExtentX, glowExtentY, dirtyRect) {
    const gl = this.gl;
    if (opacity <= 0.001) return;
    // Snapshot the current composited platter so each sequential backdrop-aware VibrantColorMatrixFilter
    // samples what is immediately beneath it (matching FlexInteraction GlowContainer sublayer order).
    this.copyFboRect(this.rtPlatter.fbo, this.rtScratch.fbo, dirtyRect);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtPlatter.fbo);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const u = this.progGlow.uniforms;
    gl.useProgram(this.progGlow.program);
    gl.uniform2f(u.uViewportSize, this.width, this.height);
    gl.uniform2f(u.uPlatterCenter, platterCenterX, platterCenterY);
    gl.uniform2f(u.uPlatterHalfSize, platterW * 0.5, platterH * 0.5);
    gl.uniform1f(u.uPlatterRadius, platterRadius);
    gl.uniform4f(u.uColorRow0, matrix[0], matrix[1], matrix[2], matrix[3]);
    gl.uniform4f(u.uColorRow1, matrix[5], matrix[6], matrix[7], matrix[8]);
    gl.uniform4f(u.uColorRow2, matrix[10], matrix[11], matrix[12], matrix[13]);
    gl.uniform4f(u.uColorBias, matrix[4], matrix[9], matrix[14], 0);
    gl.uniform1f(u.uOpacity, opacity);
    gl.uniform1i(u.uLocalized, localized ? 1 : 0);
    gl.uniform2f(u.uGlowCenter, glowCenterX, glowCenterY);
    gl.uniform2f(u.uGlowExtent, glowExtentX, glowExtentY);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
    gl.uniform1i(u.uBackdrop, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.glowCoverageTex);
    gl.uniform1i(u.uCoverage, 1);
    this.drawFullscreenQuad();
  }

  applyOverridesToGlass(glass, cfg, isLens) {
    const g = { ...glass };
    if (isLens) {
      g.innerRefractionAmount *= cfg.lens.refractionAmountScale;
      g.aberrationAmount *= cfg.lens.aberrationScale;
      g.lightingAmount *= cfg.lens.highlightScale;
    } else {
      g.blurRadius *= cfg.glass.blurScale;
      g.innerRefractionAmount *= cfg.glass.refractionScale;
      g.outerRefractionAmount *= cfg.glass.refractionScale;
      g.bleedOpacity *= cfg.glass.bleedScale;
      g.lightingAmount *= cfg.glass.lightingScale;
      g.ringShadowOpacity *= cfg.glass.ringShadowScale;
      g.shadowOpacity *= cfg.glass.dropShadowScale;
      if (cfg.glass.faceFillOpacityOverride !== null) {
        g.faceFillOpacity = cfg.glass.faceFillOpacityOverride;
      }
    }
    return g;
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

  copyFbo(srcFbo, dstFbo, pw, ph) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(0, 0, pw, ph, 0, 0, pw, ph, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  copyFboRect(srcFbo, dstFbo, rect) {
    const gl = this.gl;
    const x0 = rect.x;
    const y0 = rect.y;
    const x1 = rect.x + rect.w;
    const y1 = rect.y + rect.h;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  applyScissor(rect) {
    const gl = this.gl;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(rect.x, rect.y, rect.w, rect.h);
  }

  computeDirtyRect(pCx, pCy, pW, pH, lCx, lCy, lW, lH, dpr, pw, ph) {
    // Generous margin covers platter drop shadow (24pt + 8pt offset), bleed, warp (24pt), and dispersion
    const pad = 48;
    const minX = Math.min(pCx - pW * 0.5, lCx - lW * 0.5) - pad;
    const maxX = Math.max(pCx + pW * 0.5, lCx + lW * 0.5) + pad;
    const minY = Math.min(pCy - pH * 0.5, lCy - lH * 0.5) - pad;
    const maxY = Math.max(pCy + pH * 0.5, lCy + lH * 0.5) + pad;
    const x0 = Math.max(0, Math.floor(minX * dpr));
    const x1 = Math.min(pw, Math.ceil(maxX * dpr));
    const topY0 = Math.max(0, Math.floor(minY * dpr));
    const topY1 = Math.min(ph, Math.ceil(maxY * dpr));
    const glY0 = Math.max(0, ph - topY1);
    const glY1 = Math.min(ph, ph - topY0);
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

  drawFullscreenQuad() {
    this.gl.bindVertexArray(this.vao);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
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

    // Seed all offscreen targets with the clean wallpaper once on resize/backdrop change
    if (this.fboBaseDirty) {
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      this.copyFbo(this.rtBackdrop.fbo, this.rtPlatter.fbo, pw, ph);
      buildBinomialMipmap(gl, this.rtPlatter, this.progDownsample, this.vao);
      this.copyFbo(this.rtBackdrop.fbo, this.rtScene.fbo, pw, ph);
      buildBinomialMipmap(gl, this.rtScene, this.progDownsample, this.vao);
      this.copyFbo(this.rtBackdrop.fbo, this.rtLensBg.fbo, pw, ph);
      buildBinomialMipmap(gl, this.rtLensBg, this.progDownsample, this.vao);
      this.copyFbo(this.rtBackdrop.fbo, this.rtLensComposite.fbo, pw, ph);
      this.fboBaseDirty = false;
    }

    // Update normal & selected content icon strips independently (sub-rect texSubImage2D upload!)
    const liftScale = 1 + config.itemContent.liftContentScale * clamp(state.expansion, 0, 1);
    const pfs = state.platterFlex.scale;
    const pft = state.platterFlex.translation;
    const normalKey = `${state.itemsRevision}|${vw}|${vh}|${dpr}|${config.layout.height}|${state.platter.x.toFixed(2)}|${state.platter.y.toFixed(2)}|${state.platter.width.toFixed(2)}|${pfs.x.toFixed(3)}|${pfs.y.toFixed(3)}|${pft.x.toFixed(2)}|${pft.y.toFixed(2)}`;
    if (normalKey !== this.lastNormalKey) {
      const nr = this.contentRenderer.renderNormal(vw, vh, dpr, state.items, state.itemCenters, config, pfs);
      uploadCanvasRegion(gl, this.normalContentTex, nr.canvas, nr.x, nr.y, nr.fullH);
      this.lastNormalKey = normalKey;
    }
    const selectedKey = `${normalKey}|${liftScale.toFixed(3)}`;
    if (selectedKey !== this.lastSelectedKey) {
      const sr = this.contentRenderer.renderSelected(vw, vh, dpr, state.items, state.itemCenters, config, liftScale, pfs);
      uploadCanvasRegion(gl, this.selectedContentTex, sr.canvas, sr.x, sr.y, sr.fullH);
      this.lastSelectedKey = selectedKey;
    }

    // Effective platter geometry (with Flex transform applied)
    const pf = state.platterFlex;
    const pCenterX = state.platter.x + state.platter.width * 0.5 + pf.translation.x * pf.scale.x;
    const pCenterY = state.platter.y + state.platter.height * 0.5 + pf.translation.y * pf.scale.y;
    const pW = state.platter.width * pf.scale.x;
    const pH = state.platter.height * pf.scale.y;
    const pRadius = Math.min(pW, pH) * 0.5;

    // Effective lens geometry (with Flex transform applied)
    const l = state.lensRect;
    const lCenterX = l.x + l.width * 0.5;
    const lCenterY = l.y + l.height * 0.5;
    const lW = l.width;
    const lH = l.height;
    const lRadius = Math.min(lW, lH) * 0.5;
    const lift = clamp(state.lift, 0, 1);
    const expansion = clamp(state.expansion, 0, 1);

    const currDirty = this.computeDirtyRect(pCenterX, pCenterY, pW, pH, lCenterX, lCenterY, lW, lH, dpr, pw, ph);
    const frameDirty = this.unionRects(this.lastDirtyRect, currDirty, pw, ph);

    // Resolve exact GlassMaterialProvider recipes
    const effectiveDisplayScale = config.displayScale === 'auto' ? dpr : Math.max(1, Number(config.displayScale) || dpr);
    const platterGlassRaw = resolveGlass(
      config.glass.variant,
      { width: state.platter.width, height: state.platter.height },
      config.theme,
      effectiveDisplayScale
    );
    const platterGlass = this.applyOverridesToGlass(platterGlassRaw, config, false);
    const platterParams = buildGlassBackgroundUniforms(platterGlass, pw, ph, dpr, true);

    const lensGlassRaw = resolveGlass('control', { width: lW, height: lH }, config.theme, effectiveDisplayScale);
    const lensGlassLifted = this.applyOverridesToGlass(lensGlassRaw, config, true);
    const lensGlassInterp = interpolateGlass(this.identityGlass, lensGlassLifted, lift);
    const lensParams = buildGlassBackgroundUniforms(lensGlassInterp, pw, ph, dpr, false);
    const lensFgParams = buildGlassForegroundUniforms(lensGlassInterp, pw, ph, dpr);

    // ─── PASS 1: Wallpaper + Platter GlassBackground + Highlight + Glow → rtPlatter (cached!) ───
    const glow = state.platterGlow;
    const glowKey = glow
      ? `${glow.bigAlpha.toFixed(3)}|${glow.little ? `${glow.little.alpha.toFixed(3)},${glow.little.location.x.toFixed(1)},${glow.little.location.y.toFixed(1)},${glow.little.scale.toFixed(2)}` : ''}|${glow.tails ? glow.tails.map((t) => `${t.alpha.toFixed(2)},${t.scale.toFixed(2)}`).join(';') : ''}`
      : 'none';
    const useWhite = shouldUseWhiteGlass(config.backdrop?.mode);
    const platterKey = `${useWhite ? 'W' : 'C'}|${config.backdrop?.mode || 'image'}|${config.theme}|${config.glass.variant}|${config.glass.blurScale}|${config.glass.refractionScale}|${config.glass.bleedScale}|${config.glass.lightingScale}|${config.glass.ringShadowScale}|${config.glass.dropShadowScale}|${config.glass.faceFillOpacityOverride}|${pCenterX.toFixed(2)}|${pCenterY.toFixed(2)}|${pW.toFixed(2)}|${pH.toFixed(2)}|${glowKey}`;

    if (platterKey !== this.lastPlatterKey) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtPlatter.fbo);
      gl.viewport(0, 0, pw, ph);
      this.applyScissor(frameDirty);
      gl.disable(gl.BLEND);
      this.blitToCurrent(this.rtBackdrop.texture, 1.0);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (useWhite) {
        drawWhiteGlass(gl, this.progWhiteGlass, {
          width: vw,
          height: vh,
          dpr,
          items: [{ cx: pCenterX, cy: pCenterY, halfW: pW * 0.5, halfH: pH * 0.5, radius: pRadius }],
          dark,
          clear: config.glass.variant === 'clear',
          shadowY: 8.0,
          shadowSigma: 24.0,
          shadowAlpha: dark ? 0.18 : 0.12,
          sourceTex: this.rtBackdrop.texture,
          backdropTex: this.rtBackdrop.texture,
          vao: this.vao,
        });
      } else {
        this.applyGlassUniforms(
          this.progGlassBg, platterParams, vw, vh,
          pCenterX, pCenterY, pW * 0.5, pH * 0.5, pRadius,
          platterGlass.gradientOvalization, 1.0
        );
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
        gl.uniform1i(this.progGlassBg.uniforms.uSource, 0);
        this.drawFullscreenQuad();

        // Snapshot platter surface before highlight vibrancy read
        this.copyFboRect(this.rtPlatter.fbo, this.rtScratch.fbo, frameDirty);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtPlatter.fbo);
        this.applyScissor(frameDirty);
        this.applyHighlightUniforms(
          vw, vh, pCenterX, pCenterY, pW * 0.5, pH * 0.5, pRadius,
          platterGlass.gradientOvalization, platterGlass.highlightSpread, 1.0,
          this.rtScratch.texture
        );
        this.drawFullscreenQuad();
      }

      // FlexInteraction GlowContainer (private subview of itemPlatterView_, clipped to platter SDF)
      if (glow) {
        const pcx0 = state.platter.x + state.platter.width * 0.5;
        const pcy0 = state.platter.y + state.platter.height * 0.5;
        const littleMatrix = dark ? this.littleGlowMatrixDark : this.littleGlowMatrixLight;
        const drawLocalized = (item) => {
          if (!item || item.alpha <= 0.001) return;
          const lx = state.platter.x + item.location.x;
          const ly = state.platter.y + item.location.y;
          const gx = pcx0 + (lx - pcx0) * pf.scale.x + pf.translation.x * pf.scale.x;
          const gy = pcy0 + (ly - pcy0) * pf.scale.y + pf.translation.y * pf.scale.y;
          const baseExtent = item.diameter * GLOW_COVERAGE_EXTENT * item.scale;
          this.drawGlowPass(
            pCenterX, pCenterY, pW, pH, pRadius,
            littleMatrix, item.alpha, true,
            gx, gy, baseExtent * pf.scale.x, baseExtent * pf.scale.y,
            frameDirty
          );
          this.applyScissor(frameDirty);
        };
        this.drawGlowPass(
          pCenterX, pCenterY, pW, pH, pRadius,
          this.bigGlowMatrix, glow.bigAlpha, false,
          pCenterX, pCenterY, 1, 1,
          frameDirty
        );
        this.applyScissor(frameDirty);
        if (glow.tails) {
          for (let i = 0; i < glow.tails.length; i++) {
            drawLocalized(glow.tails[i]);
          }
        }
        drawLocalized(glow.little);
      }

      gl.disable(gl.SCISSOR_TEST);
      buildBinomialMipmap(gl, this.rtPlatter, this.progDownsample, this.vao, frameDirty);
      this.lastPlatterKey = platterKey;
    }

    // ─── PASS 2: rtScene = rtPlatter + Normal Tab Row (with DestinationOut cutout) ───
    // Putting the normal row in rtScene ensures the lifted lens refracts neighboring icons!
    this.copyFboRect(this.rtPlatter.fbo, this.rtScene.fbo, frameDirty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtScene.fbo);
    this.applyScissor(frameDirty);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const normalBias = dark ? 0.9375 : -0.25;
    gl.useProgram(this.progVibrant.program);
    gl.uniform4f(this.progVibrant.uniforms.uColorRow0, 0.3125, 0, 0, 0);
    gl.uniform4f(this.progVibrant.uniforms.uColorRow1, 0, 0.3125, 0, 0);
    gl.uniform4f(this.progVibrant.uniforms.uColorRow2, 0, 0, 0.3125, 0);
    gl.uniform4f(this.progVibrant.uniforms.uColorBias, normalBias, normalBias, normalBias, 0);
    gl.uniform1f(this.progVibrant.uniforms.uOpacity, 1.0);
    gl.uniform1i(this.progVibrant.uniforms.uUseCutout, 1);
    gl.uniform2f(this.progVibrant.uniforms.uViewportSize, vw, vh);
    gl.uniform2f(this.progVibrant.uniforms.uCutoutCenter, lCenterX, lCenterY);
    gl.uniform2f(this.progVibrant.uniforms.uCutoutHalfSize, lW * 0.5, lH * 0.5);
    gl.uniform1f(this.progVibrant.uniforms.uCutoutRadius, lRadius);
    gl.uniform1i(this.progVibrant.uniforms.uInvertCutout, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.rtPlatter.texture);
    gl.uniform1i(this.progVibrant.uniforms.uBackdrop, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.normalContentTex);
    gl.uniform1i(this.progVibrant.uniforms.uCoverage, 1);
    this.drawFullscreenQuad();

    gl.disable(gl.SCISSOR_TEST);
    buildBinomialMipmap(gl, this.rtScene, this.progDownsample, this.vao, frameDirty);

    // ─── PASS 3A: Build rtLensBg = rtScene + backgroundWarp (MaterialView.cpp: height 36, oval 0.5) ───
    this.copyFboRect(this.rtScene.fbo, this.rtLensBg.fbo, frameDirty);
    const restingOpacity = 1 - lift < 1 / 512 ? 0 : 1 - lift;
    if (lift > 1 / 512) {
      if (config.lens.warpsContentBelow) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensBg.fbo);
        this.applyScissor(frameDirty);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(this.progWarp.program);
        gl.uniform2f(this.progWarp.uniforms.uViewportSize, vw, vh);
        gl.uniform2f(this.progWarp.uniforms.uCenter, lCenterX, lCenterY);
        gl.uniform2f(this.progWarp.uniforms.uHalfSize, lW * 0.5, lH * 0.5);
        gl.uniform1f(this.progWarp.uniforms.uCornerRadius, lRadius);
        gl.uniform1f(this.progWarp.uniforms.uOvalization, 0.5);
        gl.uniform1f(this.progWarp.uniforms.uMapHeight, 36.0);
        gl.uniform1f(this.progWarp.uniforms.uAmount, config.lens.backgroundWarpAmount * expansion);
        gl.uniform1f(this.progWarp.uniforms.uOpacity, lift);
        gl.uniform1i(this.progWarp.uniforms.uClipToLens, 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rtScene.texture);
        gl.uniform1i(this.progWarp.uniforms.uSource, 0);
        this.drawFullscreenQuad();
        gl.disable(gl.SCISSOR_TEST);
      }
      // If resting_ will be composited below glass_, mipmaps are built right after resting_ below.
      if (restingOpacity === 0) {
        buildBinomialMipmap(gl, this.rtLensBg, this.progDownsample, this.vao, frameDirty);
      }
    }

    // ─── PASS 3B: Build rtLensComposite = rtLensBg + resting + lensGlass + selected + innerShadow ───
    this.copyFboRect(this.rtLensBg.fbo, this.rtLensComposite.fbo, frameDirty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
    this.applyScissor(frameDirty);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Resting lens material (MaterialView.cpp: blur 2 + resting color matrix)
    if (restingOpacity > 0) {
      const rm = dark
        ? makeColorMatrixValues(0.87, 1.20, -0.07)
        : makeColorMatrixValues(1.13, 1.20, -0.20);
      const blurSigma = config.lens.restingBlurRadius * dpr * 2.0;
      const blurLod = 0.5 * Math.log2(Math.max(1.0, 1.0 + (12.0 / 11.0) * blurSigma * blurSigma));
      gl.useProgram(this.progResting.program);
      gl.uniform2f(this.progResting.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progResting.uniforms.uCenter, lCenterX, lCenterY);
      gl.uniform2f(this.progResting.uniforms.uHalfSize, lW * 0.5, lH * 0.5);
      gl.uniform1f(this.progResting.uniforms.uCornerRadius, lRadius);
      gl.uniform1f(this.progResting.uniforms.uOpacity, restingOpacity);
      gl.uniform1f(this.progResting.uniforms.uBlurLod, blurLod);
      gl.uniform4f(this.progResting.uniforms.uColorRow0, rm[0], rm[1], rm[2], rm[3]);
      gl.uniform4f(this.progResting.uniforms.uColorRow1, rm[5], rm[6], rm[7], rm[8]);
      gl.uniform4f(this.progResting.uniforms.uColorRow2, rm[10], rm[11], rm[12], rm[13]);
      gl.uniform4f(this.progResting.uniforms.uColorBias, rm[4], rm[9], rm[14], 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtPlatter.texture);
      gl.uniform1i(this.progResting.uniforms.uSource, 0);
      this.drawFullscreenQuad();
    }

    // Lifted Lens GlassBackground (MaterialView.cpp:422-436):
    // face opacity, refraction, and ring shadow are ALREADY interpolated by `lift` inside
    // `lensParams` — passing `uOpacity = lift` would square progress!
    // In C++ s.glass_ sits ABOVE s.resting_, so it reads the composited resting backdrop
    // (rtLensComposite copied to rtLensBg + mipmapped) with layer opacity `active = 1.0`.
    if (lift > 1 / 512) {
      if (restingOpacity > 0) {
        this.copyFboRect(this.rtLensComposite.fbo, this.rtLensBg.fbo, frameDirty);
        buildBinomialMipmap(gl, this.rtLensBg, this.progDownsample, this.vao, frameDirty);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
        gl.viewport(0, 0, pw, ph);
        this.applyScissor(frameDirty);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      this.applyGlassUniforms(
        this.progGlassBg, lensParams, vw, vh,
        lCenterX, lCenterY, lW * 0.5, lH * 0.5, lRadius,
        0.0, 1.0
      );
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtLensBg.texture);
      gl.uniform1i(this.progGlassBg.uniforms.uSource, 0);
      this.drawFullscreenQuad();
    }

    // Selected content vibrancy inside lens (MaterialView.cpp: contentWarp + materialWarp)
    const selMat = resolveAdaptiveColor(config.tintColor, config.theme);
    const drawSelectedVibrant = (targetFbo) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
      this.applyScissor(frameDirty);
      gl.useProgram(this.progVibrant.program);
      gl.uniform4f(this.progVibrant.uniforms.uColorRow0, selMat[0], selMat[1], selMat[2], selMat[3]);
      gl.uniform4f(this.progVibrant.uniforms.uColorRow1, selMat[5], selMat[6], selMat[7], selMat[8]);
      gl.uniform4f(this.progVibrant.uniforms.uColorRow2, selMat[10], selMat[11], selMat[12], selMat[13]);
      gl.uniform4f(this.progVibrant.uniforms.uColorBias, selMat[4], selMat[9], selMat[14], 0);
      gl.uniform1f(this.progVibrant.uniforms.uOpacity, 1.0);
      gl.uniform1i(this.progVibrant.uniforms.uUseCutout, 1);
      gl.uniform2f(this.progVibrant.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progVibrant.uniforms.uCutoutCenter, lCenterX, lCenterY);
      gl.uniform2f(this.progVibrant.uniforms.uCutoutHalfSize, lW * 0.5, lH * 0.5);
      gl.uniform1f(this.progVibrant.uniforms.uCutoutRadius, lRadius);
      gl.uniform1i(this.progVibrant.uniforms.uInvertCutout, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtPlatter.texture);
      gl.uniform1i(this.progVibrant.uniforms.uBackdrop, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.selectedContentTex);
      gl.uniform1i(this.progVibrant.uniforms.uCoverage, 1);
      this.drawFullscreenQuad();
    };

    if (lift > 1 / 512) {
      // 1) Draw selected content to rtWarped (clean, non-mipmapped!)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtWarped.fbo);
      this.applyScissor(frameDirty);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      drawSelectedVibrant(this.rtWarped.fbo);

      // 2) contentWarp (-17.5 * lift, 11.2 pt map, ovalization 0.5) -> rtWarped2
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtWarped2.fbo);
      this.applyScissor(frameDirty);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.progWarp.program);
      gl.uniform2f(this.progWarp.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progWarp.uniforms.uCenter, lCenterX, lCenterY);
      gl.uniform2f(this.progWarp.uniforms.uHalfSize, lW * 0.5, lH * 0.5);
      gl.uniform1f(this.progWarp.uniforms.uCornerRadius, lRadius);
      gl.uniform1f(this.progWarp.uniforms.uOvalization, 0.5);
      gl.uniform1f(this.progWarp.uniforms.uMapHeight, 11.2);
      gl.uniform1f(this.progWarp.uniforms.uAmount, config.lens.contentDisplacementAmount * lift);
      gl.uniform1f(this.progWarp.uniforms.uOpacity, 1.0);
      gl.uniform1i(this.progWarp.uniforms.uClipToLens, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtWarped.texture);
      gl.uniform1i(this.progWarp.uniforms.uSource, 0);
      this.drawFullscreenQuad();

      // 3) materialWarp (contentLensingAmount & contentLensingHeight) -> rtLensComposite
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtLensComposite.fbo);
      this.applyScissor(frameDirty);
      gl.useProgram(this.progWarp.program);
      gl.uniform2f(this.progWarp.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progWarp.uniforms.uCenter, lCenterX, lCenterY);
      gl.uniform2f(this.progWarp.uniforms.uHalfSize, lW * 0.5, lH * 0.5);
      gl.uniform1f(this.progWarp.uniforms.uCornerRadius, lRadius);
      gl.uniform1f(this.progWarp.uniforms.uOvalization, 0.0);
      gl.uniform1f(this.progWarp.uniforms.uMapHeight, Math.max(lensGlassLifted.contentLensingHeight, 0.1));
      gl.uniform1f(this.progWarp.uniforms.uAmount, lensGlassInterp.contentLensingAmount);
      gl.uniform1f(this.progWarp.uniforms.uOpacity, 1.0);
      gl.uniform1i(this.progWarp.uniforms.uClipToLens, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtWarped2.texture);
      gl.uniform1i(this.progWarp.uniforms.uSource, 0);
      this.drawFullscreenQuad();

      // Inner shadow (MaterialView.cpp: radius 3*lift, offsetY 7*lift, opacity 0.06*lift)
      gl.useProgram(this.progInnerShadow.program);
      gl.uniform2f(this.progInnerShadow.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progInnerShadow.uniforms.uCenter, lCenterX, lCenterY);
      gl.uniform2f(this.progInnerShadow.uniforms.uHalfSize, lW * 0.5, lH * 0.5);
      gl.uniform1f(this.progInnerShadow.uniforms.uCornerRadius, lRadius);
      gl.uniform1f(this.progInnerShadow.uniforms.uShadowRadius, config.lens.innerShadowRadius * lift);
      gl.uniform1f(this.progInnerShadow.uniforms.uShadowOffsetY, config.lens.innerShadowOffsetY * lift);
      gl.uniform1f(this.progInnerShadow.uniforms.uOpacity, config.lens.innerShadowOpacity * lift);
      this.drawFullscreenQuad();
    } else {
      // Resting state: draw selected content crisp inside the lens
      drawSelectedVibrant(this.rtLensComposite.fbo);
    }

    // ─── PASS 4: Draw rtLensComposite to screen ───
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    this.blitToCurrent(this.rtLensComposite.texture, 1.0);

    // ─── PASS 5: Lifted Lens GlassForeground (spectral dispersion) + 4-lobe Highlight ───
    // GlassForeground samples rtLensComposite (platter + normal Search + selected Home!)
    if (lift > 1 / 512) {
      this.applyScissor(frameDirty);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(this.progGlassFg.program);
      gl.uniform2f(this.progGlassFg.uniforms.uViewportSize, vw, vh);
      gl.uniform2f(this.progGlassFg.uniforms.uCenter, lCenterX, lCenterY);
      gl.uniform2f(this.progGlassFg.uniforms.uHalfSize, lW * 0.5, lH * 0.5);
      gl.uniform1f(this.progGlassFg.uniforms.uCornerRadius, lRadius);
      // MaterialView.cpp:435: s.foreground_->setOpacity(active) = 1.0 (edgeFade already interpolates 1 -> 0!)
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
        vw, vh, lCenterX, lCenterY, lW * 0.5, lH * 0.5, lRadius,
        0.0, lensGlassLifted.highlightSpread, lift,
        this.rtLensComposite.texture
      );
      this.drawFullscreenQuad();
      gl.disable(gl.SCISSOR_TEST);
    }
    this.lastDirtyRect = currDirty;
  }
}
