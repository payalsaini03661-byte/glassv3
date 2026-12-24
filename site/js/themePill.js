/**
 * Bottom-right vertical icon-only Theme Pill (Image | Dark | Light).
 * Reuses the EXACT real interactive glass engine from ../liquid-glass/core/:
 *  - GLASS_GROUP_BG_FRAG_GLSL / GLASS_GROUP_HIGHLIGHT_FRAG_GLSL (sdfUnion smoothness = 12pt)
 *    for the exact Download-button split morph into 3 separate glass circle buttons
 *  - FlexController squash/stretch/drag physics + 96x96 GlowCoverage LUT touch glow
 *  - Real UiUi Spring jump/ScalePulse physics on component & theme changes
 */

import { FULLSCREEN_VERTEX_GLSL } from '../../liquid-glass/core/shaders/common.glsl.js';
import {
  GLASS_GROUP_BG_FRAG_GLSL,
  GLASS_GROUP_HIGHLIGHT_FRAG_GLSL,
  MAX_GLASS_GROUP_PLATTERS,
} from '../../liquid-glass/core/shaders/glassGroup.glsl.js';
import {
  BLIT_FRAG_GLSL,
  BINOMIAL_DOWNSAMPLE_FRAG_GLSL,
  FLEX_GLOW_FRAG_GLSL,
} from '../../liquid-glass/core/shaders/filters.glsl.js';
import {
  createProgram,
  createRenderTarget,
  resizeRenderTarget,
  buildBinomialMipmap,
} from '../../liquid-glass/core/gl/glUtils.js';
import {
  GLOW_COVERAGE_EXTENT,
  makeBigGlowMatrix,
  makeLittleGlowMatrix,
  createGlowCoverageTexture,
} from '../../liquid-glass/core/gl/glow.js';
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
import { FlexController } from '../../liquid-glass/core/math/flex.js';
import { Spring } from '../../liquid-glass/core/math/spring.js';

const MODES = [
  {
    value: 'image',
    label: 'Image theme',
    svg: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="4" />
      <circle cx="9" cy="10" r="1.6" fill="currentColor" stroke="none" />
      <path d="M4.5 17.5l4.8-4.8a1.4 1.4 0 0 1 2 0l2.2 2.2 2.1-2.1a1.4 1.4 0 0 1 2 0l2.9 2.9" />
    </svg>`,
  },
  {
    value: 'dark',
    label: 'Dark theme',
    svg: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M20.2 14.5A8.2 8.2 0 1 1 9.5 3.8a6.5 6.5 0 0 0 10.7 10.7Z" />
    </svg>`,
  },
  {
    value: 'light',
    label: 'Light theme',
    svg: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.2M12 19v2.2M4.8 4.8l1.6 1.6M17.6 17.6l1.6 1.6M2.8 12H5M19 12h2.2M4.8 19.2l1.6-1.6M17.6 6.4l1.6-1.6" />
    </svg>`,
  },
];

// Exact UiUi springs from liquid-glass/btn/config.js & segmented-control/config.js
const POS_SPRING = Spring.fromResponse(0.36, 0.78);
const GEOM_SPRING = Spring.fromDurationBounce(0.416, 0.25); // Exact NavigationBar.cpp:308-309
const PULSE_GROW = Spring.fromDurationBounce(0.292, 0.5);
const PULSE_RETURN_X = Spring.fromDurationBounce(0.416, 0.5);
const PULSE_RETURN_Y = Spring.fromDurationBounce(0.416, 0.416);
const PULSE_DELAY_X = 0.142;
const PULSE_DELAY_Y = 0.113;

// Exact PlatterContainerView.cpp:20 sdfUnion smoothness = 12 pt
const UNION_SMOOTHNESS = 12;
const SPLIT_CIRCLE = 44;
const SPLIT_EXTRA_GAP = 16;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rubberband(offset, limit = 8, coeff = 0.55) {
  if (offset === 0) return 0;
  const s = Math.sign(offset);
  const a = Math.abs(offset);
  return s * (1 - 1 / ((a / limit) * coeff + 1)) * limit;
}

export class ThemePill {
  constructor(canvas, cardEl, { sharedImage = null, initialMode = 'image', onChange } = {}) {
    this.canvas = canvas;
    this.cardEl = cardEl;
    this.sharedImage = sharedImage;
    this.onChange = onChange;

    this.theme = 'dark';
    this.backdropMode = initialMode;
    this.variant = 'regular';

    // Real interactive glass FlexController (exact same as liquid-glass/glasses/)
    this.flex = new FlexController('automatic', 1);
    this.flex.glowEnabled = true;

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

    this.progBlit = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BLIT_FRAG_GLSL, 'tpBlit');
    this.progGroupBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_GROUP_BG_FRAG_GLSL, 'tpGroupBg');
    this.progGroupHl = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_GROUP_HIGHLIGHT_FRAG_GLSL, 'tpGroupHl');
    this.progWhiteGlass = createWhiteGlassProgram(gl, 'tpWhiteGlass');
    this.progGlow = createProgram(gl, FULLSCREEN_VERTEX_GLSL, FLEX_GLOW_FRAG_GLSL, 'tpGlow');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'tpDownsample');

    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.rtScratch = createRenderTarget(gl, 2, 2, false);

    this.glowCoverageTex = createGlowCoverageTexture(gl);
    this.bigGlowMatrix = makeBigGlowMatrix();
    this.littleGlowMatrixDark = makeLittleGlowMatrix(true);
    this.littleGlowMatrixLight = makeLittleGlowMatrix(false);

    this.rectBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS * 4);
    this.radiiBuf = new Float32Array(MAX_GLASS_GROUP_PLATTERS);

    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.originX = 0;
    this.originY = 0;
    this.baseBox = { x: 0, y: 0, width: 48, height: 128 };
    this.lastBackdropKey = '';

    // Selection + jump spring + sdfUnion split state
    this.activeIndex = Math.max(0, MODES.findIndex((m) => m.value === initialMode));
    this.buttons = [];
    this.slotStep = 40;
    this.dragging = false;
    this.justDragged = false;
    this.activePointerId = null;
    this.initialTouch = { x: 0, y: 0 };
    this.dragOriginPos = 0;
    this.downIndex = null;

    this.yState = { position: 0, velocity: 0 };
    this.yTarget = 0;
    this.splitState = { position: 0, velocity: 0 }; // 0 = merged pill, 1 = 3 separate circles
    this.splitTarget = 0;
    this.sxState = { position: 1, velocity: 0 };
    this.syState = { position: 1, velocity: 0 };
    this.pulseTimer = -1;
    this.rafId = 0;
    this.lastTime = 0;

    if (this.sharedImage && !this.sharedImage.complete) {
      this.sharedImage.addEventListener('load', () => {
        this.lastBackdropKey = '';
        this.renderGL();
      }, { once: true });
    }

    this.buildDOM();
    this.measureSlots();
    this.yState.position = this.activeIndex * this.slotStep;
    this.yTarget = this.yState.position;
    this.applyChildTransforms();
    this.updateActiveClasses();
    this.bindEvents();
  }

  buildDOM() {
    this.cardEl.innerHTML = '';

    this.indicatorEl = document.createElement('div');
    this.indicatorEl.className = 'theme-pill-indicator';
    this.indicatorEl.setAttribute('aria-hidden', 'true');
    this.cardEl.appendChild(this.indicatorEl);

    this.buttons = MODES.map((mode, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-pill-btn';
      btn.dataset.mode = mode.value;
      btn.setAttribute('aria-label', mode.label);
      btn.setAttribute('title', mode.label);
      btn.setAttribute('aria-pressed', index === this.activeIndex ? 'true' : 'false');
      btn.innerHTML = mode.svg;
      btn.addEventListener('click', (e) => {
        if (e.detail === 0) {
          this.selectIndex(index, true);
        }
      });
      this.cardEl.appendChild(btn);
      return btn;
    });
  }

  measureSlots() {
    if (this.buttons.length >= 2) {
      const a = this.buttons[0].offsetTop;
      const b = this.buttons[1].offsetTop;
      if (b > a) this.slotStep = b - a;
    }
  }

  measureBaseBox() {
    this.baseBox = {
      x: this.cardEl.offsetLeft,
      y: this.cardEl.offsetTop,
      width: this.cardEl.offsetWidth || 48,
      height: this.cardEl.offsetHeight || 128,
    };
  }

  updateActiveClasses() {
    this.buttons.forEach((btn, idx) => {
      const isSelected = idx === this.activeIndex;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
  }

  triggerJumpPulse(strength = 1) {
    this.pulseTimer = 0;
    this.sxPeak = 1 + 0.16 * strength;
    this.syPeak = 1 + 0.24 * strength;
    this.startLoop();
  }

  bounce(strength = 1) {
    this.measureBaseBox();
    this.triggerJumpPulse(strength);
  }

  // Exact 1:1 Download button split/merge trigger (uses GEOM_SPRING, ScalePulse, no fake timers)
  setSplit(split) {
    const next = split ? 1 : 0;
    if (this.splitTarget !== next) {
      this.splitTarget = next;
      this.measureBaseBox();
      this.startLoop();
    }
  }

  selectIndex(index, emit = false) {
    const next = clamp(index, 0, MODES.length - 1);
    const changed = next !== this.activeIndex;
    const distance = Math.abs(next - this.activeIndex);
    this.activeIndex = next;
    this.measureSlots();
    this.yTarget = next * this.slotStep;
    this.updateActiveClasses();

    if (changed) {
      this.triggerJumpPulse(distance > 1 ? 1.2 : 1.0);
      if (emit) {
        this.onChange?.(MODES[next].value);
      }
    } else {
      this.triggerJumpPulse(0.65);
    }
    this.startLoop();
  }

  setState({ theme, backdropMode, variant }) {
    if (theme) this.theme = theme;
    if (backdropMode) {
      this.backdropMode = backdropMode;
      const modeIdx = MODES.findIndex((m) => m.value === backdropMode);
      if (modeIdx >= 0 && modeIdx !== this.activeIndex) {
        this.activeIndex = modeIdx;
        this.yTarget = modeIdx * this.slotStep;
        this.updateActiveClasses();
        this.startLoop();
      }
    }
    if (variant) this.variant = variant;
    this.lastBackdropKey = '';
    this.renderGL();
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
      resizeRenderTarget(this.gl, this.rtScratch, pw, ph);
    }

    this.measureBaseBox();
    this.measureSlots();
    if (!this.dragging) {
      this.yTarget = this.activeIndex * this.slotStep;
      if (!this.rafId) {
        this.yState.position = this.yTarget;
        this.applyChildTransforms();
      }
    }
    this.lastBackdropKey = '';
    this.renderGL();
  }

  updateBackdrop() {
    const stageEl = document.getElementById('preview-stage');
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

  // Computes vertical shift for each icon (index 0, 1, 2) anchoring bottom icon flush at bottom
  getButtonSplitOffset(index, splitVal = this.splitState.position) {
    // 2 = bottom (0 shift), 1 = middle (-1 * gap), 0 = top (-2 * gap)
    return -(2 - index) * SPLIT_EXTRA_GAP * splitVal;
  }

  indexFromClientY(clientY) {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < this.buttons.length; i++) {
      const r = this.buttons[i].getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) return i;
      const d = Math.abs(clientY - (r.top + r.height * 0.5));
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  bindEvents() {
    this.cardEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.dragging = true;
      this.justDragged = false;
      this.activePointerId = e.pointerId;
      this.initialTouch = { x: e.clientX, y: e.clientY };
      this.downIndex = this.indexFromClientY(e.clientY);
      this.dragOriginPos = this.activeIndex * this.slotStep;
      this.measureBaseBox();
      this.measureSlots();
      this.cardEl.setPointerCapture?.(e.pointerId);

      const localX = clamp(e.clientX - this.originX - this.baseBox.x, 0, this.baseBox.width);
      const localY = clamp(e.clientY - this.originY - this.baseBox.y, 0, this.baseBox.height);
      this.flex.activate();
      this.flex.translation = { x: 0, y: 0 };
      this.flex.internalTranslation = { x: 0, y: 0 };
      this.flex.showGlow({ x: localX, y: localY });

      this.triggerJumpPulse(0.75);
      this.startLoop();
    });

    this.cardEl.addEventListener('pointermove', (e) => {
      if (!this.dragging || e.pointerId !== this.activePointerId) return;
      const dx = e.clientX - this.initialTouch.x;
      const dy = e.clientY - this.initialTouch.y;
      if (Math.abs(dy) > 4 || Math.abs(dx) > 4) {
        this.justDragged = true;
      }

      const localX = clamp(e.clientX - this.originX - this.baseBox.x, 0, this.baseBox.width);
      const localY = clamp(e.clientY - this.originY - this.baseBox.y, 0, this.baseBox.height);
      const initLocalX = clamp(this.initialTouch.x - this.originX - this.baseBox.x, 0, this.baseBox.width);
      const initLocalY = clamp(this.initialTouch.y - this.originY - this.baseBox.y, 0, this.baseBox.height);
      this.flex.translation = { x: dx, y: dy };
      this.flex.internalTranslation = { x: localX - initLocalX, y: localY - initLocalY };
      this.flex.setGlowContact({ x: localX, y: localY }, Math.hypot(dx, dy) > 50);

      if (Math.abs(dy) > 4) {
        const hoverIdx = this.indexFromClientY(e.clientY);
        const step = this.slotStep + SPLIT_EXTRA_GAP * this.splitState.position;
        const rawSlot = (e.clientY - this.initialTouch.y) / Math.max(1, step);
        const clampedY = this.dragOriginPos + rawSlot * this.slotStep;
        const maxY = (MODES.length - 1) * this.slotStep;
        if (clampedY < 0) {
          this.yTarget = rubberband(clampedY, 8, 0.55);
        } else if (clampedY > maxY) {
          this.yTarget = maxY + rubberband(clampedY - maxY, 8, 0.55);
        } else {
          this.yTarget = clampedY;
        }

        if (hoverIdx !== this.activeIndex) {
          this.activeIndex = hoverIdx;
          this.updateActiveClasses();
          this.onChange?.(MODES[hoverIdx].value);
        }
      }
      this.startLoop();
    });

    const endPointer = (e) => {
      if (!this.dragging || e.pointerId !== this.activePointerId) return;
      const wasDrag = this.justDragged;
      const tapIndex = this.downIndex;
      this.dragging = false;
      this.activePointerId = null;
      this.flex.deactivate();

      if (!wasDrag && e.type !== 'pointercancel' && tapIndex != null) {
        this.selectIndex(tapIndex, true);
      } else {
        this.yTarget = this.activeIndex * this.slotStep;
        if (wasDrag) {
          this.triggerJumpPulse(0.9);
        }
      }
      this.startLoop();
      this.justDragged = false;
    };

    this.cardEl.addEventListener('pointerup', endPointer);
    this.cardEl.addEventListener('pointercancel', endPointer);
  }

  applyChildTransforms() {
    const s = this.splitState.position;
    // Move each SVG icon button vertically along with its separating glass circle
    for (let i = 0; i < this.buttons.length; i++) {
      const oy = this.getButtonSplitOffset(i, s);
      this.buttons[i].style.transform = Math.abs(oy) > 0.01 ? `translate3d(0, ${oy.toFixed(2)}px, 0)` : '';
    }

    // Keep active indicator pill smoothly riding the active icon (including split offset!)
    const slotFrac = this.slotStep > 0 ? this.yState.position / this.slotStep : this.activeIndex;
    const indicatorSplitOffset = -(2 - slotFrac) * SPLIT_EXTRA_GAP * s;
    const y = this.yState.position + indicatorSplitOffset;
    const sx = this.sxState.position;
    const sy = this.syState.position;
    this.indicatorEl.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  }

  applyGlassUniforms(u, p, ovalization) {
    const gl = this.gl;
    gl.uniform2f(u.uViewportSize, this.width, this.height);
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

  drawGlow(cx, cy, drawW, drawH, drawRadius, f, glow, dark) {
    if (!glow) return;
    const gl = this.gl;
    const u = this.progGlow.uniforms;
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const run = (matrix, opacity, localized, gx, gy, ex, ey) => {
      if (opacity <= 0.001) return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.rtScratch.fbo);
      gl.blitFramebuffer(0, 0, pw, ph, 0, 0, pw, ph, gl.COLOR_BUFFER_BIT, gl.NEAREST);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progGlow.program);
      gl.uniform2f(u.uViewportSize, this.width, this.height);
      gl.uniform2f(u.uPlatterCenter, cx, cy);
      gl.uniform2f(u.uPlatterHalfSize, drawW * 0.5, drawH * 0.5);
      gl.uniform1f(u.uPlatterRadius, drawRadius);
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
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const littleMat = dark ? this.littleGlowMatrixDark : this.littleGlowMatrixLight;
    run(this.bigGlowMatrix, glow.bigAlpha, false, cx, cy, 1, 1);

    const drawLoc = (loc) => {
      if (!loc || loc.alpha <= 0.001) return;
      const b = this.baseBox;
      const lx = b.x + loc.location.x;
      const ly = b.y + loc.location.y;
      const cx0 = b.x + b.width * 0.5;
      const cy0 = b.y + b.height * 0.5;
      const gx = cx0 + (lx - cx0) * f.scale.x + f.translation.x * f.scale.x;
      const gy = cy0 + (ly - cy0) * f.scale.y + f.translation.y * f.scale.y;
      const baseExt = loc.diameter * GLOW_COVERAGE_EXTENT * loc.scale;
      run(littleMat, loc.alpha, true, gx, gy, baseExt * f.scale.x, baseExt * f.scale.y);
    };
    if (glow.tails) {
      for (const tail of glow.tails) drawLoc(tail);
    }
    drawLoc(glow.little);
  }

  renderGL() {
    if (this.width <= 0 || this.height <= 0) return;
    this.updateBackdrop();

    const gl = this.gl;
    const b = this.baseBox;
    const f = this.flex.output();
    const glow = this.flex.glowOutput({ width: b.width, height: b.height });
    const s = this.splitState.position;
    const sc = clamp(s, 0, 1);

    // Combine interactive Flex scale with the real btn ScalePulse bounce spring
    const pulseX = 1 + (this.sxState.position - 1) * 0.5;
    const pulseY = 1 + (this.syState.position - 1) * 0.5;
    const totalSx = f.scale.x * pulseX;
    const totalSy = f.scale.y * pulseY;
    const tx = f.translation.x * f.scale.x;
    const ty = f.translation.y * f.scale.y;

    const pillCx = b.x + b.width * 0.5;
    const pillCy = b.y + b.height * 0.5;

    // Sync the DOM icons card with live Flex + ScalePulse bounce transform
    if (Math.abs(totalSx - 1) > 0.0005 || Math.abs(totalSy - 1) > 0.0005 ||
        Math.abs(tx) > 0.05 || Math.abs(ty) > 0.05) {
      this.cardEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${totalSx.toFixed(4)}, ${totalSy.toFixed(4)})`;
    } else {
      this.cardEl.style.transform = '';
    }

    // Exact 1:1 Download button split geometry:
    //  - Circle 2 (bottom/main): shrinks from FULL pill (48x128) -> 44x44 circle at bottom slot
    //  - Circles 0 & 1 (companions): grow from scale 0 -> 1 out of the main pill via sdfUnion(12pt)
    const whiteItems = [];
    const showCompanions = s > 0.02;
    let count = 0;

    // Companion circles 0 (top) & 1 (middle) — exact cancelScale/cancelOffsetX from btn.js
    if (showCompanions) {
      for (let i = 0; i < 2; i++) {
        const cs = Math.max(0.01, s);
        const csx = cs * totalSx;
        const csy = cs * totalSy;
        const targetCy = b.y + 24 + i * this.slotStep + this.getButtonSplitOffset(i, s);
        const localCy = pillCy + (targetCy - pillCy) * s;
        const icx = pillCx + tx;
        const icy = pillCy + (localCy - pillCy) * totalSy + ty;
        const hw = SPLIT_CIRCLE * 0.5 * csx;
        const hh = SPLIT_CIRCLE * 0.5 * csy;
        const rad = Math.min(hw, hh);
        this.rectBuf[count * 4 + 0] = icx;
        this.rectBuf[count * 4 + 1] = icy;
        this.rectBuf[count * 4 + 2] = hw;
        this.rectBuf[count * 4 + 3] = hh;
        this.radiiBuf[count] = rad;
        whiteItems.push({ cx: icx, cy: icy, halfW: hw, halfH: hh, radius: rad });
        count++;
      }
    }

    // Main pill -> bottom circle 2 (exact widthSpring: 128 -> 44, mainOffsetX -> bottom slot)
    const mainW = b.width * (1 - sc) + SPLIT_CIRCLE * sc;
    const mainH = b.height * (1 - sc) + SPLIT_CIRCLE * sc;
    const mainTargetCy = b.y + 24 + 2 * this.slotStep;
    const mainLocalCy = pillCy + (mainTargetCy - pillCy) * s;
    const mainCx = pillCx + tx;
    const mainCy = pillCy + (mainLocalCy - pillCy) * totalSy + ty;
    const halfW = mainW * 0.5 * totalSx;
    const halfH = mainH * 0.5 * totalSy;
    const radius = Math.min(halfW, halfH);

    this.rectBuf[count * 4 + 0] = mainCx;
    this.rectBuf[count * 4 + 1] = mainCy;
    this.rectBuf[count * 4 + 2] = halfW;
    this.rectBuf[count * 4 + 3] = halfH;
    this.radiiBuf[count] = radius;
    whiteItems.push({ cx: mainCx, cy: mainCy, halfW, halfH, radius });
    count++;

    const isFullyMerged = count === 1;
    const activeSmoothness = UNION_SMOOTHNESS;
    const baseCircleW = mainW;
    const baseCircleH = mainH;

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = this.theme === 'dark';
    const glass = resolveGlass(
      this.variant,
      { width: baseCircleW * totalSx, height: baseCircleH * totalSy },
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

    // 2. Real sdfUnion(12pt) Liquid Glass group (1 clean pill at s=0, 3 circles at s=1!)
    if (shouldUseWhiteGlass(this.backdropMode)) {
      drawWhiteGlass(gl, this.progWhiteGlass, {
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        items: whiteItems,
        smoothness: activeSmoothness,
        dark,
        clear: this.variant === 'clear',
        shadowY: 7.0,
        shadowSigma: 2.2,
        shadowAlpha: dark ? 0.24 : 0.08,
        sourceTex: this.rtBackdrop.texture,
        backdropTex: this.rtBackdrop.texture,
        vao: this.vao,
      });
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const u = this.progGroupBg.uniforms;
      gl.useProgram(this.progGroupBg.program);
      this.applyGlassUniforms(u, params, glass.gradientOvalization);
      gl.uniform1i(u.uCount, count);
      gl.uniform4fv(u['uRects[0]'], this.rectBuf);
      gl.uniform1fv(u['uRadii[0]'], this.radiiBuf);
      gl.uniform1f(u.uSmoothness, activeSmoothness);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Copy current framebuffer into scratch for exact group specular highlight
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.rtScratch.fbo);
      gl.blitFramebuffer(0, 0, pw, ph, 0, 0, pw, ph, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const uh = this.progGroupHl.uniforms;
      gl.useProgram(this.progGroupHl.program);
      gl.uniform2f(uh.uViewportSize, this.width, this.height);
      gl.uniform1f(uh.uOvalization, glass.gradientOvalization);
      gl.uniform1f(uh.uHighlightSpread, glass.highlightSpread);
      gl.uniform1f(uh.uOpacity, 1.0);
      gl.uniform1i(uh.uCount, count);
      gl.uniform4fv(uh['uRects[0]'], this.rectBuf);
      gl.uniform1fv(uh['uRadii[0]'], this.radiiBuf);
      gl.uniform1f(uh.uSmoothness, activeSmoothness);
      gl.uniform4f(uh.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
      gl.uniform4f(uh.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
      gl.uniform4f(uh.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
      gl.uniform1f(uh.uBias, HIGHLIGHT_VIBRANCY[4]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
      gl.uniform1i(uh.uBackdrop, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 3. Real interactive glass touch glow (96x96 GlowCoverage LUT)
    // Flashes across all 3 circles when breaking apart, or on the touched circle during drag/tap
    if (glow && (glow.bigAlpha > 0.001 || glow.little?.alpha > 0.001)) {
      if (isFullyMerged) {
        this.drawGlow(pillCx + tx, pillCy + ty, b.width * totalSx, b.height * totalSy, halfW, f, glow, dark);
      } else if (this.dragging && this.downIndex != null) {
        const gcx = this.rectBuf[this.downIndex * 4 + 0];
        const gcy = this.rectBuf[this.downIndex * 4 + 1];
        this.drawGlow(gcx, gcy, halfW * 2, halfH * 2, radius, f, glow, dark);
      } else {
        for (let i = 0; i < count; i++) {
          const gcx = this.rectBuf[i * 4 + 0];
          const gcy = this.rectBuf[i * 4 + 1];
          this.drawGlow(gcx, gcy, halfW * 2, halfH * 2, radius, f, glow, dark);
        }
      }
    }
    gl.disable(gl.BLEND);
  }

  startLoop() {
    if (this.rafId) return;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  tick(now) {
    this.rafId = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) * 0.001));
    this.lastTime = now;

    const flexRes = this.flex.advance(
      { width: this.baseBox.width, height: this.baseBox.height },
      dt,
      now * 0.001,
      null
    );
    const flexActive = !flexRes.settled;

    // Advance exact Download button geometry spring (duration 0.416, bounce 0.25)
    GEOM_SPRING.update(this.splitState, this.splitTarget, dt);
    const splitActive = Math.abs(this.splitState.position - this.splitTarget) > 0.001 ||
      Math.abs(this.splitState.velocity) > 0.005;
    if (!splitActive) {
      this.splitState.position = this.splitTarget;
      this.splitState.velocity = 0;
    }

    // Advance vertical travel spring
    POS_SPRING.update(this.yState, this.yTarget, dt);

    // Advance real btn ScalePulse jump spring
    let pulseActive = false;
    if (this.pulseTimer >= 0) {
      this.pulseTimer += dt;
      const sxSpring = this.pulseTimer >= PULSE_DELAY_X ? PULSE_RETURN_X : PULSE_GROW;
      const sySpring = this.pulseTimer >= PULSE_DELAY_Y ? PULSE_RETURN_Y : PULSE_GROW;
      const sxTarget = this.pulseTimer >= PULSE_DELAY_X ? 1 : (this.sxPeak || 1.16);
      const syTarget = this.pulseTimer >= PULSE_DELAY_Y ? 1 : (this.syPeak || 1.24);

      sxSpring.update(this.sxState, sxTarget, dt);
      sySpring.update(this.syState, syTarget, dt);

      const sxDone = this.pulseTimer >= PULSE_DELAY_X &&
        Math.abs(this.sxState.position - 1) < 0.001 && Math.abs(this.sxState.velocity) < 0.005;
      const syDone = this.pulseTimer >= PULSE_DELAY_Y &&
        Math.abs(this.syState.position - 1) < 0.001 && Math.abs(this.syState.velocity) < 0.005;

      if (sxDone && syDone) {
        this.sxState.position = 1; this.sxState.velocity = 0;
        this.syState.position = 1; this.syState.velocity = 0;
        this.pulseTimer = -1;
      } else {
        pulseActive = true;
      }
    }

    const yActive = Math.abs(this.yState.position - this.yTarget) > 0.05 ||
      Math.abs(this.yState.velocity) > 0.2;
    if (!yActive) {
      this.yState.position = this.yTarget;
      this.yState.velocity = 0;
    }

    this.applyChildTransforms();
    this.renderGL();

    if (flexActive || splitActive || yActive || pulseActive || this.dragging) {
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    }
  }
}
