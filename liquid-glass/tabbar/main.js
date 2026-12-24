/**
 * Main bootstrap for the WebGL2 Liquid Glass TabBar.
 * Loads config.js, image.png, initializes TabBarGLPipeline & TabBarController,
 * wires pointer/touch/keyboard input, and optionally mounts live config controls.
 */

import { TABBAR_CONFIG } from './config.js';
import { TabBarGLPipeline } from './gl/pipeline.js';
import { TabBarController } from './tabbar.js';

export function mountTabBar(canvas, customConfig = {}) {
  const config = structuredClone(TABBAR_CONFIG);
  Object.assign(config, customConfig);

  const pipeline = new TabBarGLPipeline(canvas);
  const statusEl = document.getElementById('tab-status');

  const controller = new TabBarController(config, (index, item) => {
    if (statusEl) {
      statusEl.textContent = `Selected: ${item.label}`;
    }
  });

  if (statusEl && config.items[controller.selectedIndex]) {
    statusEl.textContent = `Selected: ${config.items[controller.selectedIndex].label}`;
  }

  // Load backdrop image
  if (config.backdrop?.image) {
    const img = new Image();
    img.onload = () => {
      pipeline.setBackdropImage(img);
      requestFrame();
    };
    img.src = config.backdrop.image;
  }

  let rafId = 0;
  function renderFrame() {
    rafId = 0;
    const now = performance.now() * 0.001;
    const keepGoing = controller.step(now);
    pipeline.render(controller.getRenderState(), config);
    if (keepGoing) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function requestFrame() {
    controller.dirty = true;
    if (!rafId) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function handleResize() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    pipeline.resize(vw, vh, dpr);
    controller.layout(vw, vh);
    requestFrame();
  }

  window.addEventListener('resize', handleResize);
  handleResize();

  // Pointer & touch handling (supports tap, lens drag, and moving the whole tab bar)
  let moveMode = false;
  let draggingBar = false;
  let dragPointerId = null;
  let lastDragPt = { x: 0, y: 0 };

  function updateCursor(x, y) {
    if (draggingBar) {
      canvas.style.cursor = 'grabbing';
    } else if (moveMode && controller.pointInside(x, y)) {
      canvas.style.cursor = 'grab';
    } else {
      canvas.style.cursor = 'default';
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const wantsMove = moveMode || e.shiftKey || e.altKey || e.button === 1;
    if (wantsMove && controller.pointInside(x, y)) {
      draggingBar = true;
      dragPointerId = e.pointerId;
      lastDragPt = { x, y };
      canvas.setPointerCapture(e.pointerId);
      updateCursor(x, y);
      requestFrame();
      return;
    }
    if (controller.handlePointerDown(x, y, e.pointerId, performance.now() * 0.001)) {
      canvas.setPointerCapture(e.pointerId);
      requestFrame();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (draggingBar && e.pointerId === dragPointerId) {
      controller.setPositionOffset(x - lastDragPt.x, y - lastDragPt.y);
      lastDragPt = { x, y };
      updateCursor(x, y);
      requestFrame();
      return;
    }
    controller.handlePointerMove(x, y, e.pointerId, performance.now() * 0.001);
    if (controller.tracking) {
      requestFrame();
    }
    updateCursor(x, y);
  });

  function onPointerFinish(e, cancelled) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (draggingBar && e.pointerId === dragPointerId) {
      draggingBar = false;
      dragPointerId = null;
      updateCursor(x, y);
      requestFrame();
      return;
    }
    controller.handlePointerUp(x, y, e.pointerId, performance.now() * 0.001, cancelled);
    requestFrame();
  }

  canvas.addEventListener('pointerup', (e) => onPointerFinish(e, false));
  canvas.addEventListener('pointercancel', (e) => onPointerFinish(e, true));

  // Keyboard navigation (ArrowLeft / ArrowRight)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      const next = (controller.selectedIndex + 1) % config.items.length;
      controller.setSelectedIndex(next, true);
      requestFrame();
    } else if (e.key === 'ArrowLeft') {
      const prev = (controller.selectedIndex - 1 + config.items.length) % config.items.length;
      controller.setSelectedIndex(prev, true);
      requestFrame();
    }
  });

  // Wire lightweight optional controls if present in index.html
  if (config.showControls) {
    const themeBtn = document.getElementById('btn-theme');
    const variantBtn = document.getElementById('btn-variant');
    const liftBtn = document.getElementById('btn-lift');
    const widthInput = document.getElementById('inp-width');
    const heightInput = document.getElementById('inp-height');
    const themeLabel = () => (config.theme === 'dark' ? 'Theme: Dark' : 'Theme: Light');
    const variantLabel = () => `Glass: ${config.glass.variant === 'regular' ? 'Regular' : 'Clear'}`;
    let holdLift = false;
    const liftLabel = () => (holdLift ? 'Lens: Lifted' : 'Lens: Rest');

    if (themeBtn) {
      themeBtn.textContent = themeLabel();
      themeBtn.addEventListener('click', () => {
        config.theme = config.theme === 'light' ? 'dark' : 'light';
        themeBtn.textContent = themeLabel();
        requestFrame();
      });
    }
    if (variantBtn) {
      variantBtn.textContent = variantLabel();
      variantBtn.addEventListener('click', () => {
        config.glass.variant = config.glass.variant === 'regular' ? 'clear' : 'regular';
        variantBtn.textContent = variantLabel();
        requestFrame();
      });
    }
    if (liftBtn) {
      liftBtn.textContent = liftLabel();
      liftBtn.addEventListener('click', () => {
        holdLift = !holdLift;
        liftBtn.textContent = liftLabel();
        controller.setLifted(holdLift, performance.now() * 0.001);
        requestFrame();
      });
    }
    if (widthInput) {
      widthInput.value = config.layout.maxWidth ?? 400;
      widthInput.addEventListener('input', () => {
        config.layout.maxWidth = Number(widthInput.value);
        controller.setConfig(config);
        requestFrame();
      });
    }
    if (heightInput) {
      heightInput.value = config.layout.height;
      heightInput.addEventListener('input', () => {
        config.layout.height = Number(heightInput.value);
        controller.setConfig(config);
        requestFrame();
      });
    }
  }

  return {
    config,
    controller,
    pipeline,
    requestFrame,
    setTheme(theme) {
      config.theme = theme === 'light' ? 'light' : 'dark';
      requestFrame();
    },
    setBackdropMode(mode) {
      config.backdrop.mode = mode === 'dark' || mode === 'light' ? mode : 'image';
      pipeline.backdropDirty = true;
      requestFrame();
    },
    setGlassVariant(variant) {
      config.glass.variant = variant === 'clear' ? 'clear' : 'regular';
      requestFrame();
    },
    setMoveMode(enabled) {
      moveMode = Boolean(enabled);
      canvas.style.cursor = moveMode ? 'grab' : 'default';
    },
    resetPosition() {
      controller.resetPosition();
      requestFrame();
    },
    updateConfig(partial) {
      Object.assign(config, partial);
      controller.setConfig(config);
      requestFrame();
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    },
  };
}

// Auto-mount if canvas#gl-canvas exists
const defaultCanvas = document.getElementById('gl-canvas');
if (defaultCanvas) {
  window.__tabbarDemo = mountTabBar(defaultCanvas);
}
