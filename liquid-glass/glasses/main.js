/**
 * Bootstrap for the core Liquid Glass cards & buttons showcase (glasses/).
 */

import { GLASSES_CONFIG } from './config.js';
import { GlassesGLPipeline } from './pipeline.js';
import { GlassesController } from './glasses.js';

export function mountGlasses(canvas) {
  const config = structuredClone(GLASSES_CONFIG);
  const pipeline = new GlassesGLPipeline(canvas);
  const controller = new GlassesController(config);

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
    if (controller.activeId) requestFrame();
    canvas.style.cursor = controller.hitTest(x, y) ? 'pointer' : 'default';
  });
  const finish = (e) => { controller.handlePointerUp(e.pointerId); requestFrame(); };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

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

  const inpSmooth = document.getElementById('inp-smooth');
  const lblSmooth = document.getElementById('lbl-smooth');
  if (inpSmooth) {
    inpSmooth.value = String(config.layout.smoothness);
    if (lblSmooth) lblSmooth.textContent = `${config.layout.smoothness} pt`;
    inpSmooth.addEventListener('input', () => {
      config.layout.smoothness = Number(inpSmooth.value);
      if (lblSmooth) lblSmooth.textContent = `${config.layout.smoothness} pt`;
      requestFrame();
    });
  }

  return { controller, pipeline, config, requestFrame };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) window.__glassesDemo = mountGlasses(canvas);
