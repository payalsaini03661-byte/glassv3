/**
 * Bootstrap for the WebGL2 Liquid Glass Switch (1:1 UiUi + IPR).
 */

import { SWITCH_CONFIG } from './config.js';
import { SwitchGLPipeline } from './pipeline.js';
import { SwitchController } from './switch.js';

export function mountSwitch(canvas, customConfig = {}) {
  const config = structuredClone(SWITCH_CONFIG);
  Object.assign(config, customConfig);

  const pipeline = new SwitchGLPipeline(canvas);
  const statusEl = document.getElementById('switch-status');
  const updateStatus = (on) => {
    if (statusEl) statusEl.textContent = `State: ${on ? 'ON' : 'OFF'}`;
  };

  const controller = new SwitchController(config, (on) => updateStatus(on));
  updateStatus(controller.on);

  if (config.backdrop?.image) {
    const img = new Image();
    img.onload = () => {
      pipeline.setBackdropImage(img);
      requestFrame();
    };
    img.src = config.backdrop.image;
  }

  const trackImg = new Image();
  trackImg.onload = () => {
    pipeline.setTrackGradientImage(trackImg);
    requestFrame();
  };
  trackImg.src = './Track@3x.png';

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
    controller.handlePointerMove(x, y, e.pointerId);
    if (controller.pointerDown) requestFrame();
    canvas.style.cursor = controller.pointInside(x, y) ? 'pointer' : 'default';
  });

  function onFinish(e, cancelled) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    controller.handlePointerUp(x, y, e.pointerId, performance.now() * 0.001, cancelled);
    requestFrame();
  }
  canvas.addEventListener('pointerup', (e) => onFinish(e, false));
  canvas.addEventListener('pointercancel', (e) => onFinish(e, true));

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

  const btnToggle = document.getElementById('btn-toggle');
  if (btnToggle) {
    btnToggle.addEventListener('click', () => {
      controller.setOn(!controller.on, true, true);
      requestFrame();
    });
  }

  const inpScale = document.getElementById('inp-scale');
  if (inpScale) {
    inpScale.value = String(config.previewScale);
    inpScale.addEventListener('input', () => {
      config.previewScale = Number(inpScale.value);
      controller.layout(window.innerWidth, window.innerHeight);
      requestFrame();
    });
  }

  return { controller, pipeline, config, requestFrame };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) {
  window.__switchDemo = mountSwitch(canvas);
}
