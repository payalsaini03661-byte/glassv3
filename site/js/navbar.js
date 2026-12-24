/**
 * Mounts the real WebGL2 Liquid Glass SegmentedControl from ../liquid-glass/
 * inside the topbar canvas as the site navbar.
 *
 * Key detail: overrides pipeline.updateBackdrop so the navbar samples the EXACT
 * same full-viewport (window.innerWidth × window.innerHeight) cover-fit image
 * coordinates as the component stage below — zero zoom mismatch, zero seam.
 */

import { SEGMENTED_CONFIG } from '../../liquid-glass/segmented-control/config.js';
import { SegmentedGLPipeline } from '../../liquid-glass/segmented-control/pipeline.js';
import { SegmentedControlController } from '../../liquid-glass/segmented-control/segmented.js';
import { buildBinomialMipmap } from '../../liquid-glass/core/gl/glUtils.js';
import { NAVBAR_CONFIG, SITE_COMPONENTS } from './config.js';

export function createSegmentedNavbar(canvas, { initialIndex = 0, sharedImage = null, onSelect, onDragBlur } = {}) {
  const config = structuredClone(SEGMENTED_CONFIG);
  config.theme = NAVBAR_CONFIG.theme;
  config.mode = 'titles';
  config.backdrop = {
    mode: NAVBAR_CONFIG.backdropMode,
    image: NAVBAR_CONFIG.backdropImage,
    fit: 'cover',
  };
  config.control.width = NAVBAR_CONFIG.controlWidth;
  config.control.height = NAVBAR_CONFIG.controlHeight;
  config.control.previewScale = NAVBAR_CONFIG.previewScale;
  config.control.byContent = NAVBAR_CONFIG.byContent;
  config.bars.titles = {
    selectedIndex: initialIndex,
    segments: SITE_COMPONENTS.map((comp) => ({
      id: comp.id,
      title: comp.label,
    })),
  };

  const pipeline = new SegmentedGLPipeline(canvas);

  // Align navbar backdrop strictly to full-viewport cover-fit coordinates so it is
  // seamless with the full-viewport preview stage below.
  pipeline.updateBackdrop = function updateAlignedBackdrop(cfg) {
    const fullW = window.innerWidth;
    const fullH = window.innerHeight;
    const ready = this.backdropImage && this.backdropImage.complete && this.backdropImage.naturalWidth > 0 ? 1 : 0;
    const key = `${cfg.backdrop.mode}|${cfg.theme}|${this.width}|${this.height}|${fullW}|${fullH}|${this.dpr}|${ready}`;
    if (key === this.lastBackdropKey) return;
    this.lastBackdropKey = key;

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = cfg.theme === 'dark';

    this.backdropCanvas.width = pw;
    this.backdropCanvas.height = ph;
    const ctx = this.backdropCtx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = '#e2e2e6';
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.restore();

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.backdropCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    buildBinomialMipmap(gl, this.rtBackdrop, this.progDownsample, this.vao);
  };

  const controller = new SegmentedControlController(config, (info) => {
    const selected = SITE_COMPONENTS[info.index];
    if (selected && typeof onSelect === 'function') {
      onSelect(selected, info.index);
    }
  });

  if (sharedImage) {
    pipeline.setBackdropImage(sharedImage);
    if (!sharedImage.complete) {
      sharedImage.addEventListener('load', () => {
        pipeline.lastBackdropKey = '';
        requestFrame();
      }, { once: true });
    }
  } else if (config.backdrop.image) {
    const img = new Image();
    img.onload = () => {
      pipeline.setBackdropImage(img);
      requestFrame();
    };
    img.src = config.backdrop.image;
  }

  let rafId = 0;
  let dragStartX = 0;
  let dragMoved = false;
  let blurProgress = 0;
  let blurSpeed = 0;
  let lastBlurTime = 0;
  let lastEmitKey = '';

  function emitDragBlur(dragging) {
    if (typeof onDragBlur !== 'function') return;
    const active = blurProgress > 0.002;
    const p = active ? blurProgress : 0;
    const s = active ? blurSpeed : 0;
    const key = active ? `${p.toFixed(3)}|${s.toFixed(3)}|${dragging ? 1 : 0}` : '0';
    if (key === lastEmitKey) return;
    lastEmitKey = key;
    onDragBlur({ active, progress: p, speed: s, dragging });
  }

  function stepDragBlur(nowMs) {
    if (!lastBlurTime) lastBlurTime = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastBlurTime) * 0.001));
    lastBlurTime = nowMs;

    const dragging = Boolean(controller.draggingLens || (controller.tracking && dragMoved));
    const target = dragging ? 1 : 0;

    // Fast, reactive attack while lifting/dragging; smooth, silky release when stopping
    const tau = dragging ? 0.065 : 0.11;
    const alpha = 1 - Math.exp(-dt / tau);
    blurProgress += (target - blurProgress) * alpha;
    if (!dragging && blurProgress < 0.002) {
      blurProgress = 0;
    }

    // Subtle velocity reactivity tied to the live glass lens spring speed
    const rawSpeed = dragging ? Math.min(1, Math.abs(controller.centerX.velocity) / 1400) : 0;
    const speedAlpha = 1 - Math.exp(-dt / (rawSpeed > blurSpeed ? 0.05 : 0.14));
    blurSpeed += (rawSpeed - blurSpeed) * speedAlpha;
    if (blurSpeed < 0.002) blurSpeed = 0;

    emitDragBlur(dragging);
    return dragging || blurProgress > 0.002;
  }

  function renderFrame() {
    rafId = 0;
    const nowMs = performance.now();
    const keepGoing = controller.step(nowMs * 0.001);
    const blurGoing = stepDragBlur(nowMs);
    pipeline.render(controller.getRenderState(), config);
    if (keepGoing || blurGoing) {
      rafId = requestAnimationFrame(renderFrame);
    } else {
      lastBlurTime = 0;
    }
  }

  function requestFrame() {
    controller.dirty = true;
    if (!rafId) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function flushFrame() {
    controller.dirty = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    renderFrame();
  }

  function handleResize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    pipeline.resize(w, h, dpr);
    controller.layout(w, h);
    requestFrame();
  }

  window.addEventListener('resize', handleResize);
  handleResize();

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (controller.handlePointerDown(x, y, e.pointerId, performance.now() * 0.001)) {
      dragStartX = x;
      dragMoved = false;
      lastBlurTime = performance.now();
      canvas.setPointerCapture(e.pointerId);
      flushFrame();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    controller.handlePointerMove(x, y, e.pointerId);
    if (controller.tracking) {
      if (!dragMoved && Math.abs(x - dragStartX) > 6) {
        dragMoved = true;
      }
      requestFrame();
    }
    canvas.style.cursor = controller.pointInControl(x, y, 4) ? 'pointer' : 'default';
  });

  const finishPointer = (e, cancelled) => {
    const rect = canvas.getBoundingClientRect();
    dragMoved = false;
    controller.handlePointerUp(e.clientX - rect.left, e.clientY - rect.top, e.pointerId, cancelled);
    flushFrame();
  };

  canvas.addEventListener('pointerup', (e) => finishPointer(e, false));
  canvas.addEventListener('pointercancel', (e) => finishPointer(e, true));

  function selectIndex(index, animate = true) {
    const clamped = Math.max(0, Math.min(SITE_COMPONENTS.length - 1, index));
    if (controller.selectedIndex === clamped) return;
    controller.selectedIndex = clamped;
    config.bars.titles.selectedIndex = clamped;
    controller.syncIndicator(animate, !animate);
    controller.dirty = true;
    onSelect?.(SITE_COMPONENTS[clamped], clamped);
    requestFrame();
  }

  function setTheme(theme) {
    config.theme = theme === 'light' ? 'light' : 'dark';
    requestFrame();
  }

  function setBackdropMode(mode) {
    config.backdrop.mode = mode === 'dark' || mode === 'light' ? mode : 'image';
    requestFrame();
  }

  return {
    config,
    controller,
    pipeline,
    selectIndex,
    setTheme,
    setBackdropMode,
    requestFrame,
  };
}
