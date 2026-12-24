/**
 * Bootstrap for SegmentedControl (segmented-control/).
 */

import { SEGMENTED_CONFIG } from './config.js';
import { SegmentedGLPipeline } from './pipeline.js';
import { SegmentedControlController } from './segmented.js';

export function mountSegmentedControl(canvas) {
  const config = structuredClone(SEGMENTED_CONFIG);
  const pipeline = new SegmentedGLPipeline(canvas);
  const statusEl = document.getElementById('seg-status');

  const controller = new SegmentedControlController(config, (info) => {
    if (statusEl) {
      statusEl.textContent = `${info.mode === 'images' ? 'Images' : 'Titles'}: ${info.label}`;
    }
  });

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
    const keepGoing = controller.step(performance.now() * 0.001);
    pipeline.render(controller.getRenderState(), config);
    if (keepGoing) rafId = requestAnimationFrame(renderFrame);
  }
  function requestFrame() {
    controller.dirty = true;
    if (!rafId) rafId = requestAnimationFrame(renderFrame);
  }
  function flushFrame() {
    controller.dirty = true;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    renderFrame();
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

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    if (controller.handlePointerDown(e.clientX - rect.left, e.clientY - rect.top, e.pointerId, performance.now() * 0.001)) {
      canvas.setPointerCapture(e.pointerId);
      flushFrame();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    controller.handlePointerMove(x, y, e.pointerId);
    if (controller.tracking) requestFrame();
    canvas.style.cursor = controller.pointInControl(x, y, 4) ? 'pointer' : 'default';
  });
  const finish = (e, cancelled) => {
    const rect = canvas.getBoundingClientRect();
    controller.handlePointerUp(e.clientX - rect.left, e.clientY - rect.top, e.pointerId, cancelled);
    flushFrame();
  };
  canvas.addEventListener('pointerup', (e) => finish(e, false));
  canvas.addEventListener('pointercancel', (e) => finish(e, true));

  // Titles / Images switch buttons!
  const modeBtns = Array.from(document.querySelectorAll('[data-mode]'));
  const syncModeBtns = () => {
    for (const b of modeBtns) {
      b.classList.toggle('active', b.dataset.mode === config.mode);
    }
  };
  for (const b of modeBtns) {
    b.addEventListener('click', () => {
      controller.loadMode(b.dataset.mode, false);
      syncModeBtns();
      flushFrame();
    });
  }
  syncModeBtns();

  const btnContent = document.getElementById('btn-content');
  if (btnContent) {
    const sync = () => { btnContent.textContent = `Width: ${config.control.byContent ? 'By Content' : 'Equal'}`; };
    sync();
    btnContent.addEventListener('click', () => {
      controller.setByContent(!config.control.byContent);
      sync();
      flushFrame();
    });
  }

  const btnTheme = document.getElementById('btn-theme');
  if (btnTheme) {
    const sync = () => { btnTheme.textContent = `Theme: ${config.theme === 'dark' ? 'Dark' : 'Light'}`; };
    sync();
    btnTheme.addEventListener('click', () => {
      config.theme = config.theme === 'dark' ? 'light' : 'dark';
      sync();
      requestFrame();
    });
  }

  const btnBg = document.getElementById('btn-bg');
  if (btnBg) {
    const sync = () => { btnBg.textContent = `Backdrop: ${config.backdrop.mode === 'image' ? 'Image' : 'Solid'}`; };
    sync();
    btnBg.addEventListener('click', () => {
      config.backdrop.mode = config.backdrop.mode === 'image' ? 'solid' : 'image';
      sync();
      requestFrame();
    });
  }

  return { controller, pipeline, config, requestFrame };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) window.__segmentedDemo = mountSegmentedControl(canvas);
