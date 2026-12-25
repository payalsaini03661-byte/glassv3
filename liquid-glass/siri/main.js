/**
 * Bootstrap for the iOS 27 Siri Orb demo (siri/).
 */

import { SIRI_CONFIG } from './config.js';
import { SiriGLPipeline } from './pipeline.js';
import { SiriController } from './siri.js';

export function mountSiri(canvas) {
  const config = structuredClone(SIRI_CONFIG);
  const pipeline = new SiriGLPipeline(canvas);
  const controller = new SiriController(config);

  if (config.backdrop?.image) {
    const img = new Image();
    img.onload = () => {
      pipeline.setBackdropImage(img);
      requestFrame();
    };
    img.src = config.backdrop.image;
  }

  let rafId = 0;
  let lastSyncedMode = '';
  function renderFrame() {
    rafId = 0;
    const keepGoing = controller.step(performance.now() * 0.001);
    if (controller.mode !== lastSyncedMode) {
      lastSyncedMode = controller.mode;
      syncStateBtn?.();
    }
    pipeline.render(controller.getRenderState(), config);
    if (keepGoing) rafId = requestAnimationFrame(renderFrame);
  }

  function requestFrame() {
    controller.dirty = true;
    if (!rafId) rafId = requestAnimationFrame(renderFrame);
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
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    pipeline.resize(vw, vh, dpr);
    controller.layout(vw, vh);
    requestFrame();
  }

  window.addEventListener('resize', handleResize);
  handleResize();

  const modeButtons = Array.from(document.querySelectorAll('[data-siri-mode]'));
  function syncStateBtn() {
    for (const btn of modeButtons) {
      btn.classList.toggle('active', btn.dataset.siriMode === controller.mode);
    }
  }
  syncStateBtn();

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => {
      controller.setMode(btn.dataset.siriMode, false);
      syncStateBtn();
      requestFrame();
    });
  }

  const btnFlow = document.getElementById('btn-flow');
  if (btnFlow) {
    btnFlow.addEventListener('click', () => {
      // Plays full Siri sequence cleanly from Orb -> Thinking (1.20 s) -> Response
      if (controller.mode !== 'orb') {
        controller.setMode('orb', true);
      }
      controller.setMode('thinking', false);
      syncStateBtn();
      requestFrame();
    });
  }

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
    controller.handlePointerMove(x, y, e.pointerId, performance.now() * 0.001);
    if (controller.activePointerId === e.pointerId) requestFrame();
    canvas.style.cursor = controller.hitTest(x, y) ? 'pointer' : 'default';
  });
  const finish = (e) => {
    const wasClick = controller.handlePointerUp(e.pointerId, performance.now() * 0.001);
    if (wasClick) {
      controller.toggleMode();
      syncStateBtn();
    }
    requestFrame();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

  const btnTheme = document.getElementById('btn-theme');
  if (btnTheme) {
    const sync = () => { btnTheme.textContent = `Theme: ${config.theme === 'dark' ? 'Dark' : 'Light'}`; };
    sync();
    btnTheme.addEventListener('click', () => {
      config.theme = config.theme === 'dark' ? 'light' : 'dark';
      if (config.backdrop) {
        config.backdrop.mode = config.theme === 'dark' ? 'image' : 'light';
      }
      pipeline.backdropDirty = true;
      sync();
      requestFrame();
    });
  }

  const bindRange = (inputId, labelId, getVal, setVal, fmt) => {
    const inp = document.getElementById(inputId);
    const lbl = document.getElementById(labelId);
    if (!inp) return;
    inp.value = String(getVal());
    if (lbl) lbl.textContent = fmt(getVal());
    inp.addEventListener('input', () => {
      const v = Number(inp.value);
      setVal(v);
      if (lbl) lbl.textContent = fmt(v);
      requestFrame();
    });
  };

  bindRange('inp-aurora', 'lbl-aurora', () => config.effects.auroraIntensity, (v) => { config.effects.auroraIntensity = v; }, (v) => v.toFixed(2));
  bindRange('inp-black', 'lbl-black', () => config.effects.blackTopCoverage, (v) => { config.effects.blackTopCoverage = v; }, (v) => `${Math.round(v * 100)}%`);
  bindRange('inp-speed', 'lbl-speed', () => config.effects.auroraSpeed, (v) => { config.effects.auroraSpeed = v; }, (v) => `${v.toFixed(2)}×`);
  bindRange('inp-delay', 'lbl-delay', () => config.thinking.duration, (v) => { config.thinking.duration = v; }, (v) => `${v.toFixed(2)} s`);
  bindRange('inp-scale', 'lbl-scale', () => config.previewScale, (v) => { config.previewScale = v; }, (v) => `${v.toFixed(2)}×`);

  return { controller, pipeline, config, requestFrame };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) window.__siriDemo = mountSiri(canvas);
