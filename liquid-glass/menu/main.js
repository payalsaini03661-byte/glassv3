/**
 * Bootstrap for the Liquid Glass Morphing Menu (menu/).
 */

import { MENU_CONFIG } from './config.js';
import { LiquidMorphMenuGLPipeline } from './pipeline.js';
import { LiquidMorphMenuController } from './menu.js';

export function mountMenu(canvas) {
  const config = structuredClone(MENU_CONFIG);
  const pipeline = new LiquidMorphMenuGLPipeline(canvas);
  const statusEl = document.getElementById('menu-status');

  const controller = new LiquidMorphMenuController(config, (st) => {
    if (statusEl) {
      statusEl.textContent = st.lastAction ? `Action: ${st.lastAction}` : (st.open ? 'Menu: Open' : 'Menu: Closed');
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
      if (controller.pointerDownOnTrigger) canvas.setPointerCapture(e.pointerId);
      flushFrame();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    controller.handlePointerMove(x, y, e.pointerId);
    if (controller.dirty || controller.pointerDownOnTrigger) requestFrame();
    canvas.style.cursor = (controller.hitTrigger(x, y) || controller.hitRow(x, y)) ? 'pointer' : 'default';
  });
  const finish = (e, cancelled) => {
    const rect = canvas.getBoundingClientRect();
    controller.handlePointerUp(e.clientX - rect.left, e.clientY - rect.top, e.pointerId, cancelled);
    flushFrame();
  };
  canvas.addEventListener('pointerup', (e) => finish(e, false));
  canvas.addEventListener('pointercancel', (e) => finish(e, true));

  const btnToggle = document.getElementById('btn-toggle');
  if (btnToggle) btnToggle.addEventListener('click', () => { controller.toggle(); flushFrame(); });

  const glassBtns = Array.from(document.querySelectorAll('[data-glass]'));
  const syncGlassBtns = () => {
    for (const b of glassBtns) {
      b.classList.toggle('active', b.dataset.glass === config.glassVariant);
    }
  };
  for (const b of glassBtns) {
    b.addEventListener('click', () => {
      config.glassVariant = b.dataset.glass;
      syncGlassBtns();
      requestFrame();
    });
  }
  syncGlassBtns();

  const btnTheme = document.getElementById('btn-theme');
  if (btnTheme) {
    const sync = () => { btnTheme.textContent = `Theme: ${config.theme === 'dark' ? 'Dark' : 'Light'}`; };
    sync();
    btnTheme.addEventListener('click', () => { config.theme = config.theme === 'dark' ? 'light' : 'dark'; sync(); requestFrame(); });
  }
  const btnBg = document.getElementById('btn-bg');
  if (btnBg) {
    const sync = () => { btnBg.textContent = `Backdrop: ${config.backdrop.mode === 'image' ? 'Image' : 'Cards'}`; };
    sync();
    btnBg.addEventListener('click', () => { config.backdrop.mode = config.backdrop.mode === 'image' ? 'cards' : 'image'; sync(); requestFrame(); });
  }
  const inpSpeed = document.getElementById('inp-speed');
  const lblSpeed = document.getElementById('lbl-speed');
  if (inpSpeed) {
    inpSpeed.value = String(config.morph.speed);
    if (lblSpeed) lblSpeed.textContent = `${config.morph.speed.toFixed(2)}×`;
    inpSpeed.addEventListener('input', () => {
      config.morph.speed = Number(inpSpeed.value);
      if (lblSpeed) lblSpeed.textContent = `${config.morph.speed.toFixed(2)}×`;
    });
  }

  return { controller, pipeline, config, requestFrame };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) window.__menuDemo = mountMenu(canvas);
