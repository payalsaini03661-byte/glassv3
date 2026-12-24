/**
 * Bootstrap for the WebGL2 Liquid Glass Slider (1:1 UiUi + IPR).
 */

import { SLIDER_CONFIG } from './config.js';
import { SliderGLPipeline } from './pipeline.js';
import { SliderController } from './slider.js';

export function mountSlider(canvas, customConfig = {}) {
  const config = structuredClone(SLIDER_CONFIG);
  Object.assign(config, customConfig);

  const pipeline = new SliderGLPipeline(canvas);
  const statusEl = document.getElementById('slider-status');

  const updateStatus = (val) => {
    if (statusEl) statusEl.textContent = `Value: ${val.toFixed(2)}`;
  };

  const controller = new SliderController(config, (val) => {
    updateStatus(val);
  });
  updateStatus(controller.value);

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

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (controller.handlePointerDown(x, y, e.pointerId, performance.now() * 0.001)) {
      canvas.setPointerCapture(e.pointerId);
      requestFrame();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    controller.handlePointerMove(x, y, e.pointerId, performance.now() * 0.001);
    if (controller.pointerDown) {
      requestFrame();
    }
    canvas.style.cursor = controller.shouldBeginAt(x, y) ? 'grab' : 'default';
  });

  function onPointerFinish(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    controller.handlePointerUp(x, y, e.pointerId, performance.now() * 0.001);
    requestFrame();
  }

  canvas.addEventListener('pointerup', onPointerFinish);
  canvas.addEventListener('pointercancel', onPointerFinish);

  // Live HUD controls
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

  const btnStyle = document.getElementById('btn-style');
  if (btnStyle) {
    const sync = () => { btnStyle.textContent = `Style: ${controller.style === 'thumbless' ? 'Thumbless' : 'Default'}`; };
    sync();
    btnStyle.addEventListener('click', () => {
      controller.setStyle(controller.style === 'default' ? 'thumbless' : 'default');
      sync();
      requestFrame();
    });
  }

  const btnLift = document.getElementById('btn-lift');
  if (btnLift) {
    btnLift.addEventListener('click', () => {
      const next = !controller.lifted;
      controller.liftTimestamp = null;
      controller.actuallySetLifted(next);
      btnLift.textContent = `Lens: ${next ? 'Lifted' : 'Rest'}`;
      requestFrame();
    });
  }

  const btnJump = document.getElementById('btn-jump');
  if (btnJump) {
    btnJump.addEventListener('click', () => {
      const next = controller.value < 0.5 ? 0.85 : 0.15;
      controller.setValue(next, true);
      requestFrame();
    });
  }

  const inpWidth = document.getElementById('inp-width');
  if (inpWidth) {
    inpWidth.value = String(config.layout.width);
    inpWidth.addEventListener('input', () => {
      config.layout.width = Number(inpWidth.value);
      controller.layout(window.innerWidth, window.innerHeight);
      requestFrame();
    });
  }

  return { controller, pipeline, config, requestFrame };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) {
  window.__sliderDemo = mountSlider(canvas);
}
