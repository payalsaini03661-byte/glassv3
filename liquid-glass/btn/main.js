/**
 * Bootstrap for Morphing Liquid Glass Buttons (btn/).
 */

import { BTN_CONFIG } from './config.js';
import { MorphBtnGLPipeline } from './pipeline.js';
import { MorphButtonsController } from './btn.js';

export function mountButtons(canvas) {
  const config = structuredClone(BTN_CONFIG);
  const pipeline = new MorphBtnGLPipeline(canvas);
  const statusEl = document.getElementById('btn-status');

  const controller = new MorphButtonsController(config, (item) => {
    if (!statusEl) return;
    if (item.spec.behavior === 'swap') {
      statusEl.textContent = item.mode === 'active' ? `${item.spec.label} → ${item.spec.altLabel}` : item.spec.label;
    } else if (item.spec.behavior === 'split') {
      statusEl.textContent = item.mode === 'loading' ? `${item.spec.label}: split loading` : item.mode === 'done' ? `${item.spec.label}: ${item.spec.doneLabel}` : item.spec.label;
    } else {
      statusEl.textContent = `${item.spec.label}: ${item.mode}`;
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
    pipeline.pointer = { x, y };
    controller.handlePointerMove(x, y, e.pointerId);
    if (controller.activeId || config.backdrop.mode === 'light' || config.backdrop.mode === 'white') {
      requestFrame();
    }
    canvas.style.cursor = controller.hitTest(x, y) ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => {
    pipeline.pointer = null;
    if (config.backdrop.mode === 'light' || config.backdrop.mode === 'white') {
      requestFrame();
    }
  });
  const finish = (e, cancelled) => {
    const rect = canvas.getBoundingClientRect();
    controller.handlePointerUp(e.clientX - rect.left, e.clientY - rect.top, e.pointerId, performance.now() * 0.001, cancelled);
    requestFrame();
  };
  canvas.addEventListener('pointerup', (e) => finish(e, false));
  canvas.addEventListener('pointercancel', (e) => finish(e, true));

  const btnTheme = document.getElementById('btn-theme');
  if (btnTheme) {
    const sync = () => { btnTheme.textContent = `Theme: ${config.theme === 'dark' ? 'Dark' : 'Light'}`; };
    sync();
    btnTheme.addEventListener('click', () => { config.theme = config.theme === 'dark' ? 'light' : 'dark'; sync(); requestFrame(); });
  }
  const btnBg = document.getElementById('btn-bg');
  if (btnBg) {
    const modes = ['image', 'light', 'dark', 'cards'];
    const labels = { image: 'Image', light: 'Light', dark: 'Dark', cards: 'Cards' };
    const sync = () => { btnBg.textContent = `Backdrop: ${labels[config.backdrop.mode] || config.backdrop.mode}`; };
    sync();
    btnBg.addEventListener('click', () => {
      const next = modes[(modes.indexOf(config.backdrop.mode) + 1) % modes.length];
      config.backdrop.mode = next;
      config.theme = next === 'light' ? 'light' : 'dark';
      sync();
      requestFrame();
    });
  }
  const btnAll = document.getElementById('btn-trigger-all');
  if (btnAll) btnAll.addEventListener('click', () => { controller.triggerAll(); flushFrame(); });

  const btnAuto = document.getElementById('btn-auto');
  if (btnAuto) {
    const sync = () => { btnAuto.textContent = `Auto-Finish: ${config.loading.autoFinish ? 'On' : 'Off'}`; };
    sync();
    btnAuto.addEventListener('click', () => { config.loading.autoFinish = !config.loading.autoFinish; sync(); });
  }

  return { controller, pipeline, config, requestFrame };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) window.__btnDemo = mountButtons(canvas);
