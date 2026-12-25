/**
 * Exact MenuDemo controller & DOM renderer extracted from liquid-glass-main:
 *  - apps/site/src/demos/MenuDemo.tsx (items, icons, context menu, align, submenu)
 *  - packages/liquid-glass/src/react/menu.tsx (placePanel, keyboard nav, dismiss)
 *  - packages/liquid-glass/src/react/panel-morph.ts (trigger proxy, clip-path, blur)
 *  - packages/liquid-glass/src/react/submenu-motion.ts (stack & side submenu, recede)
 *  - packages/liquid-glass/src/motion/press.ts & highlight.ts (press & sliding hover pill)
 */

import { MENU_CONFIG, MENU_SYMBOLS } from './config.js';
import { LiquidMenuGLPipeline } from './pipeline.js';
import { menuBody } from './material.js';
import {
  SUBMENU_CLOSE_SPRING,
  SUBMENU_DISMISS_CURVE,
  SUBMENU_DISMISS_MS,
  SUBMENU_OPEN_SPRING,
  SUBMENU_RECEDE,
  contentBlur,
  createHighlightMachine,
  createMorph,
  createPressMachine,
  createSpring,
  cubicBezier,
  highlightPillShape,
  morphFrame,
  morphGone,
  retargetMorph,
  springSet,
  springTo,
  stepMorph,
  stepSpring,
  submenuFrame,
} from './physics.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);

function iconSvg(name, showIcons) {
  if (!showIcons || !MENU_SYMBOLS[name]) return '';
  return `<span class="lg-menu-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${MENU_SYMBOLS[name]}</svg></span>`;
}

function checkSvg() {
  return `<svg class="lg-menu-check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`;
}

function chevronSvg(dir = 'right') {
  const d = dir === 'left' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6';
  return `<svg class="lg-menu-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
}

// Exact placePanel() from packages/liquid-glass/src/react/menu.tsx
function placePanel(anchor, size, side, align, offset, alignOffset, mode, view) {
  const m = MENU_CONFIG.menu.viewportMargin;
  const vw = view.width;
  const vh = view.height;
  const vertical = side === 'top' || side === 'bottom';
  const start = vertical ? anchor.y : anchor.x;
  const length = vertical ? anchor.height : anchor.width;
  const extent = vertical ? vh : vw;
  const want = vertical ? size.height : size.width;
  const forward = mode === 'over' ? start + offset : start + length + offset;
  const backward = mode === 'over' ? start + length - offset : start - offset;
  const roomForward = extent - m - forward;
  const roomBackward = backward - m;
  const towardsEnd = side === 'bottom' || side === 'right';
  let forwardChosen = towardsEnd;
  if (towardsEnd && want > roomForward && roomBackward > roomForward) forwardChosen = false;
  if (!towardsEnd && want > roomBackward && roomForward > roomBackward) forwardChosen = true;
  const used = Math.max(0, Math.min(want, extent - 2 * m));
  let main = forwardChosen ? forward : backward - used;
  main = Math.min(Math.max(main, m), extent - m - used);

  const crossStart = vertical ? anchor.x : anchor.y;
  const crossLength = vertical ? anchor.width : anchor.height;
  const crossExtent = vertical ? vw : vh;
  const crossSize = vertical ? size.width : Math.min(size.height, crossExtent - 2 * m);
  let cross = align === 'start'
    ? crossStart + alignOffset
    : align === 'end'
      ? crossStart + crossLength - crossSize - alignOffset
      : crossStart + (crossLength - crossSize) / 2;
  cross = Math.min(Math.max(cross, m), crossExtent - m - crossSize);

  const chosen = vertical ? (forwardChosen ? 'bottom' : 'top') : (forwardChosen ? 'right' : 'left');
  return vertical
    ? { left: Math.round(cross), top: Math.round(main), side: chosen, maxHeight: used }
    : { left: Math.round(main), top: Math.round(cross), side: chosen, maxHeight: crossSize };
}

function rectOf(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

export function mountMenu(canvas) {
  const config = structuredClone(MENU_CONFIG);
  const pipeline = new LiquidMenuGLPipeline(canvas);

  const stageEl = document.getElementById('menu-stage');
  const triggerEl = document.getElementById('menu-trigger');
  const triggerFaceEl = triggerEl.querySelector('.menu-more-face');
  const proxyEl = document.getElementById('menu-face-proxy');
  const contextHintEl = document.getElementById('context-hint');
  const resultEl = document.getElementById('menu-result');

  const popupEl = document.getElementById('menu-popup');
  const clipEl = document.getElementById('menu-clip');
  const contentEl = document.getElementById('menu-content');

  const subPopupEl = document.getElementById('submenu-popup');
  const subClipEl = document.getElementById('submenu-clip');
  const subContentEl = document.getElementById('submenu-content');

  // Menu state
  let autoSync = true;
  let density = 'Cozy';
  let lastAction = '';

  // Open / animation state
  let menuOpen = false;
  let menuMounted = false;
  let menuMorphing = false;
  let contextPoint = null;
  let seedless = false;
  let submenuOpen = false;
  let submenuMounted = false;
  let submenuDismissing = false;
  let submenuDismissStart = 0;
  let submenuDismissDepth = 0;
  let submenuDismissFrom = null;
  let submenuRowEl = null;

  const morph = createMorph();
  const press = createPressMachine();
  press.size(config.menu.triggerSize, config.menu.triggerSize);
  const mainHighlight = createHighlightMachine();
  const subHighlight = createHighlightMachine();
  const submenuSpring = createSpring(0);

  let geometry = null;        // { panel, button, side }
  let subGeometry = null;     // { panel, side, stacked }
  let mainHoverEl = null;
  let subHoverEl = null;
  let pressFrame = press.advance(0);
  let mainHlFrame = mainHighlight.advance(0);
  let subHlFrame = subHighlight.advance(0);
  let pointerIdDown = null;
  let pointerStart = { x: 0, y: 0 };
  let longPressTimer = 0;
  let dirty = true;
  let rafId = 0;
  let lastTime = performance.now();

  if (config.backdrop?.image) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      pipeline.setBackdropImage(img);
      requestFrame();
    };
    img.src = config.backdrop.image;
  }

  function syncThemeDom() {
    const dark = config.glassVariant === 'dark'
      ? true
      : config.glassVariant === 'light'
        ? false
        : config.theme !== 'light';
    document.documentElement.setAttribute('data-appearance', dark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-backdrop', config.backdrop?.mode || 'image');
  }

  function syncStageDom() {
    const isContext = config.opens === 'context';
    stageEl.className = isContext ? 'demo-context-area' : 'demo-menu-stage';
    stageEl.setAttribute('data-align', config.align);
    triggerEl.hidden = isContext;
    contextHintEl.hidden = !isContext;
    resultEl.textContent = lastAction ? `Last action: ${lastAction}` : '';
  }

  function renderMainItems() {
    const showIcons = config.icons !== 'off';
    const tileSvg = (name) => iconSvg(name, true);
    contentEl.innerHTML = `
      <div class="lg-menu-tiles" role="group" aria-label="Quick actions">
        <button type="button" class="lg-menu-tile" role="menuitem" data-action="copy-link">
          ${tileSvg('Link')}
          <span>Link</span>
        </button>
        <button type="button" class="lg-menu-tile" role="menuitem" data-action="share">
          ${tileSvg('Share')}
          <span>Share</span>
        </button>
        <button type="button" class="lg-menu-tile" role="menuitem" data-action="code">
          ${tileSvg('Code')}
          <span>Code</span>
        </button>
        <button type="button" class="lg-menu-tile" role="menuitem" data-action="stay-pinned">
          ${tileSvg('Pin')}
          <span>Pin</span>
        </button>
      </div>

      <div class="lg-menu-separator" role="separator"></div>

      <button type="button" class="lg-menu-item lg-menu-subtrigger" role="menuitem" aria-haspopup="menu" aria-expanded="${submenuOpen}" data-action="density-submenu">
        ${iconSvg('Density', showIcons)}
        <span class="lg-menu-label">Density</span>
        <span class="lg-menu-meta">${density}</span>
        ${chevronSvg('right')}
      </button>

      <button type="button" class="lg-menu-item" role="menuitemcheckbox" aria-checked="${autoSync}" data-action="auto-sync">
        ${iconSvg('Sync', showIcons)}
        <span class="lg-menu-label">Live Sync</span>
        <span class="lg-mini-switch" aria-hidden="true"></span>
      </button>

      <button type="button" class="lg-menu-item" role="menuitem" data-action="duplicate">
        ${iconSvg('Duplicate', showIcons)}
        <span class="lg-menu-label">Duplicate Scene</span>
        <span class="lg-menu-kbd">⌘D</span>
      </button>

      <button type="button" class="lg-menu-item" role="menuitem" data-action="export">
        ${iconSvg('Export', showIcons)}
        <span class="lg-menu-label">Export Tokens<span class="lg-menu-subtitle">JSON or CSS variables</span></span>
      </button>

      <div class="lg-menu-separator" role="separator"></div>

      <div class="lg-menu-footer" role="group" aria-label="Scene actions">
        <button type="button" class="lg-menu-pill" role="menuitem" aria-disabled="true" disabled data-action="history">
          ${iconSvg('History', showIcons)}
          <span>History</span>
        </button>
        <button type="button" class="lg-menu-pill lg-menu-pill-danger" role="menuitem" data-action="delete">
          ${iconSvg('Delete', showIcons)}
          <span>Delete</span>
        </button>
      </div>
    `;
    submenuRowEl = contentEl.querySelector('[data-action="density-submenu"]');
    bindItemEvents(contentEl, false);
  }

  function renderSubmenuItems() {
    const stacked = config.submenu !== 'side';
    const header = stacked
      ? `<button type="button" class="lg-menu-item lg-menu-back lg-menu-stacked" role="menuitem" data-action="sub-back">
           ${chevronSvg('left')}
           <span class="lg-menu-label">Density</span>
         </button>
         <div class="lg-menu-separator" role="separator"></div>`
      : '';
    subContentEl.innerHTML = `${header}${['Compact', 'Cozy', 'Airy'].map((opt) => `
      <button type="button" class="lg-menu-item has-check" role="menuitemradio" aria-checked="${density === opt}" data-density="${opt}">
        ${density === opt ? checkSvg() : ''}
        <span class="lg-menu-label">${opt}</span>
      </button>
    `).join('')}`;
    bindItemEvents(subContentEl, true);
  }

  function bindItemEvents(container, isSub) {
    const items = container.querySelectorAll('.lg-menu-item, .lg-menu-tile, .lg-menu-pill');
    for (const item of items) {
      if (item.classList.contains('lg-menu-item')) {
        item.addEventListener('pointerenter', () => {
          if (item.getAttribute('aria-disabled') === 'true' || item.disabled) {
            setHover(isSub, null);
            return;
          }
          setHover(isSub, item);
        });
      } else {
        item.addEventListener('pointerenter', () => setHover(isSub, null));
      }
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        if (item.getAttribute('aria-disabled') === 'true' || item.disabled) return;
        handleItemSelect(item);
      });
    }
    container.addEventListener('pointerleave', () => {
      setHover(isSub, null);
    });
  }

  function setHover(isSub, el) {
    if (isSub) {
      subHoverEl = el;
      if (subMountedVisible() && el) {
        subHighlight.target(rectOf(el), el);
      } else {
        subHighlight.target(null);
      }
    } else {
      mainHoverEl = el;
      if (menuMounted && el) {
        mainHighlight.target(rectOf(el), el);
      } else {
        mainHighlight.target(null);
      }
    }
    requestFrame();
  }

  function subMountedVisible() {
    return submenuMounted && !subPopupEl.hidden;
  }

  function handleItemSelect(item) {
    const densityOpt = item.dataset.density;
    if (densityOpt) {
      density = densityOpt;
      lastAction = densityOpt;
      resultEl.textContent = `Last action: ${lastAction}`;
      dismissAllFromSubmenu();
      return;
    }

    const action = item.dataset.action;
    if (action === 'sub-back') {
      closeSubmenu(false);
      return;
    }
    if (action === 'density-submenu') {
      if (submenuOpen) closeSubmenu(false);
      else openSubmenu();
      return;
    }
    if (action === 'auto-sync') {
      autoSync = !autoSync;
      item.setAttribute('aria-checked', String(autoSync));
      lastAction = autoSync ? 'Live Sync On' : 'Live Sync Off';
      resultEl.textContent = `Last action: ${lastAction}`;
      return;
    }
    if (action === 'stay-pinned') {
      lastAction = 'Pinned';
      resultEl.textContent = `Last action: ${lastAction}`;
      return;
    }
    const labels = {
      'copy-link': 'Link Copied',
      share: 'Shared Scene',
      code: 'Copied Code',
      duplicate: 'Duplicated Scene',
      export: 'Exported Tokens',
      delete: 'Deleted Scene',
    };
    if (labels[action]) {
      lastAction = labels[action];
      resultEl.textContent = `Last action: ${lastAction}`;
      closeMenu();
    }
  }

  function measureGeometry() {
    const view = { width: window.innerWidth, height: window.innerHeight };
    const anchor = seedless && contextPoint
      ? { x: contextPoint.x, y: contextPoint.y, width: 0, height: 0 }
      : rectOf(triggerEl);

    // Measure natural popup height
    popupEl.style.maxHeight = `${config.menu.maxHeight}px`;
    popupEl.style.width = `${config.menu.width}px`;
    const naturalH = Math.min(config.menu.maxHeight, contentEl.scrollHeight || popupEl.scrollHeight || 420);
    const size = { width: config.menu.width, height: naturalH };

    const placement = placePanel(
      anchor,
      size,
      'bottom',
      seedless ? 'start' : config.align,
      config.menu.offset,
      config.menu.alignOffset,
      'over',
      view,
    );

    popupEl.style.left = `${placement.left}px`;
    popupEl.style.top = `${placement.top}px`;
    popupEl.style.maxHeight = `${placement.maxHeight}px`;
    popupEl.dataset.side = placement.side;

    geometry = {
      panel: { x: placement.left, y: placement.top, width: size.width, height: Math.floor(placement.maxHeight) },
      button: anchor,
      side: placement.side,
    };
  }

  function measureSubmenuGeometry() {
    if (!geometry || !submenuRowEl) return;
    const stacked = config.submenu !== 'side';
    const view = { width: window.innerWidth, height: window.innerHeight };
    subPopupEl.style.width = `${config.menu.width}px`;
    subPopupEl.style.maxHeight = `${config.menu.maxHeight}px`;
    const naturalH = Math.min(config.menu.maxHeight, subContentEl.scrollHeight || 160);
    const size = { width: config.menu.width, height: naturalH };

    if (stacked) {
      const parentPanel = geometry.panel;
      subPopupEl.style.left = `${parentPanel.x}px`;
      subPopupEl.style.top = `${parentPanel.y}px`;
      subPopupEl.style.maxHeight = `${Math.max(size.height, 120)}px`;
      subGeometry = {
        panel: { x: parentPanel.x, y: parentPanel.y, width: parentPanel.width, height: size.height },
        side: 'bottom',
        stacked: true,
      };
    } else {
      const rowRect = rectOf(submenuRowEl);
      const prefSide = config.align === 'end' ? 'left' : 'right';
      const placement = placePanel(
        rowRect,
        size,
        prefSide,
        'start',
        config.menu.submenuOffset,
        config.menu.submenuAlignOffset,
        'beside',
        view,
      );
      subPopupEl.style.left = `${placement.left}px`;
      subPopupEl.style.top = `${placement.top}px`;
      subPopupEl.style.maxHeight = `${placement.maxHeight}px`;
      subGeometry = {
        panel: { x: placement.left, y: placement.top, width: size.width, height: Math.floor(placement.maxHeight) },
        side: placement.side,
        stacked: false,
      };
    }
  }

  function openMenu(atPoint = null) {
    if (atPoint) {
      contextPoint = atPoint;
      seedless = true;
    } else {
      seedless = config.opens === 'context';
      if (seedless && !contextPoint) {
        contextPoint = { x: window.innerWidth / 2, y: 120 };
      }
    }
    menuOpen = true;
    menuMounted = true;
    menuMorphing = true;
    popupEl.hidden = false;
    triggerEl.setAttribute('aria-expanded', 'true');
    if (!seedless) {
      triggerEl.setAttribute('data-hidden', '');
      triggerFaceEl.style.opacity = '0';
      proxyEl.hidden = false;
    }
    renderMainItems();
    measureGeometry();
    retargetMorph(morph, true, false);
    mainHighlight.target(null);
    lastTime = performance.now();
    requestFrame();
  }

  function closeMenu() {
    if (!menuMounted) return;
    if (submenuMounted) closeSubmenu(false);
    menuOpen = false;
    menuMorphing = true;
    triggerEl.setAttribute('aria-expanded', 'false');
    mainHoverEl = null;
    mainHighlight.target(null);
    retargetMorph(morph, false, false);
    lastTime = performance.now();
    requestFrame();
  }

  function openSubmenu() {
    if (!menuOpen || !geometry) return;
    submenuOpen = true;
    submenuMounted = true;
    submenuDismissing = false;
    mainHoverEl = null;
    mainHighlight.target(null);
    subPopupEl.hidden = false;
    if (submenuRowEl) submenuRowEl.setAttribute('aria-expanded', 'true');
    renderSubmenuItems();
    measureSubmenuGeometry();
    springTo(submenuSpring, 1, SUBMENU_OPEN_SPRING);
    subHighlight.target(null);
    lastTime = performance.now();
    requestFrame();
  }

  function closeSubmenu(dismissAll = false) {
    if (!submenuMounted) return;
    submenuOpen = false;
    subHoverEl = null;
    subHighlight.target(null);
    if (submenuRowEl) submenuRowEl.setAttribute('aria-expanded', 'false');
    if (dismissAll) {
      submenuDismissing = true;
      submenuDismissStart = performance.now();
      submenuDismissDepth = clamp01(submenuSpring.value);
      submenuDismissFrom = subGeometry
        ? submenuFrame(submenuDismissDepth, subGeometry.panel, subGeometry.stacked, config.menu.cornerRadius)
        : null;
      menuOpen = false;
      menuMorphing = true;
      triggerEl.setAttribute('aria-expanded', 'false');
      mainHoverEl = null;
      mainHighlight.target(null);
      retargetMorph(morph, false, false);
    } else {
      submenuDismissing = false;
      springTo(submenuSpring, 0, SUBMENU_CLOSE_SPRING);
    }
    lastTime = performance.now();
    requestFrame();
  }

  function dismissAllFromSubmenu() {
    closeSubmenu(true);
  }

  function finishMainClose() {
    menuMounted = false;
    menuMorphing = false;
    popupEl.hidden = true;
    clipEl.style.clipPath = '';
    contentEl.style.transform = '';
    contentEl.style.opacity = '';
    contentEl.style.filter = '';
    popupEl.style.transform = '';
    proxyEl.hidden = true;
    triggerEl.removeAttribute('data-hidden');
    triggerFaceEl.style.opacity = '';
    triggerFaceEl.style.transform = '';
    mainHoverEl = null;
    mainHighlight.target(null);
  }

  function finishSubmenuClose() {
    submenuMounted = false;
    submenuDismissing = false;
    submenuDismissFrom = null;
    subPopupEl.hidden = true;
    subClipEl.style.clipPath = '';
    subClipEl.style.opacity = '';
    popupEl.style.scale = '';
    popupEl.removeAttribute('data-covered');
    clipEl.style.opacity = '';
    if (submenuRowEl) submenuRowEl.style.opacity = '';
  }

  function stepFrame(now) {
    rafId = 0;
    const rawDt = clamp((now - lastTime) / 1000, 0, 0.05);
    lastTime = now;
    const speed = clamp(Number(config.morph?.speed) || 1.0, 0.2, 3.0);
    const dt = rawDt * speed;

    let moving = false;

    // 1. Trigger press machine
    pressFrame = press.advance(rawDt);
    if (pressFrame.moving) moving = true;

    // 2. Main menu morph
    if (menuMounted && menuMorphing) {
      const mMoving = stepMorph(morph, dt);
      moving = mMoving || moving;
      const doneClosing = !menuOpen && (
        seedless
          ? morphGone(morph)
          : morph.open.value <= 0.006 && Math.abs(1 - morph.trigger.value) < 0.012
      );
      if (!mMoving || doneClosing) {
        if (!menuOpen) {
          finishMainClose();
        } else {
          menuMorphing = false;
          retargetMorph(morph, true, true);
        }
      }
    }

    // 3. Highlight pills
    if (mainHoverEl && menuMounted && mainHoverEl.isConnected) {
      mainHighlight.target(rectOf(mainHoverEl), mainHoverEl);
    }
    mainHlFrame = mainHighlight.advance(rawDt);
    if (mainHlFrame.moving) moving = true;

    if (subHoverEl && subMountedVisible() && subHoverEl.isConnected) {
      subHighlight.target(rectOf(subHoverEl), subHoverEl);
    }
    subHlFrame = subHighlight.advance(rawDt);
    if (subHlFrame.moving) moving = true;

    // 4. Submenu motion
    let activeSubFrame = null;
    if (submenuMounted && subGeometry) {
      if (submenuDismissing) {
        const t = clamp01(((now - submenuDismissStart) * speed) / SUBMENU_DISMISS_MS);
        const ease = cubicBezier(SUBMENU_DISMISS_CURVE, t);
        const scale = 1 - 0.16 * ease;
        if (submenuDismissFrom) {
          const { width, height } = subGeometry.panel;
          const fb = submenuDismissFrom.box;
          activeSubFrame = {
            box: {
              x: subGeometry.panel.x + width * 0.5 + (fb.x - subGeometry.panel.x - width * 0.5) * scale,
              y: subGeometry.panel.y + height * 0.3 + (fb.y - subGeometry.panel.y - height * 0.3) * scale - 10 * ease,
              width: fb.width * scale,
              height: fb.height * scale,
            },
            localBox: {
              x: width * 0.5 + (submenuDismissFrom.localBox.x - width * 0.5) * scale,
              y: height * 0.3 + (submenuDismissFrom.localBox.y - height * 0.3) * scale - 10 * ease,
              width: submenuDismissFrom.localBox.width * scale,
              height: submenuDismissFrom.localBox.height * scale,
            },
            corner: submenuDismissFrom.corner * scale,
            alpha: submenuDismissFrom.alpha * (1 - ease),
            rows: submenuDismissFrom.rows * (1 - ease),
          };
        }
        popupEl.style.scale = String(1 - submenuDismissDepth * SUBMENU_RECEDE * (1 - t));
        clipEl.style.opacity = String((1 - submenuDismissDepth * 0.5) * (1 - t));
        if (t >= 1) {
          springSet(submenuSpring, 0);
          finishSubmenuClose();
        } else {
          moving = true;
        }
      } else {
        const sMoving = stepSpring(submenuSpring, dt);
        moving = sMoving || moving;
        const p = clamp01(submenuSpring.value);
        if (subGeometry.stacked) {
          popupEl.style.scale = p > 0.001 ? String(1 - SUBMENU_RECEDE * p) : '';
          clipEl.style.opacity = p > 0.001 ? String(1 - 0.5 * p) : '';
          if (p > 0.001) popupEl.setAttribute('data-covered', '');
          else popupEl.removeAttribute('data-covered');
        }
        activeSubFrame = submenuFrame(p, subGeometry.panel, subGeometry.stacked, config.menu.cornerRadius);
        if (!sMoving && !submenuOpen) {
          finishSubmenuClose();
          activeSubFrame = null;
        }
      }
    }

    // 5. Build WebGL2 shapes & update DOM clips/transforms
    const mainShapes = [];
    const submenuShapes = [];
    let floating = false;
    let shadowLift = 0;
    let refSize = { width: config.menu.triggerSize, height: config.menu.triggerSize };

    if (menuMounted && geometry) {
      const view = morphFrame(morph, {
        panel: geometry.panel,
        button: geometry.button,
        pressed: !seedless ? pressFrame.body : undefined,
        seedless,
        kicked: false,
        side: geometry.side,
        radius: config.menu.cornerRadius,
      });

      floating = true;
      shadowLift = clamp01(view.grown);
      refSize = { width: geometry.panel.width, height: geometry.panel.height };

      let panelRect = view.panel;
      let panelCorner = view.corner;
      if (activeSubFrame && subGeometry && subGeometry.stacked) {
        const s = submenuDismissing
          ? 1 - submenuDismissDepth * SUBMENU_RECEDE * (1 - clamp01(((now - submenuDismissStart) * speed) / SUBMENU_DISMISS_MS))
          : 1 - SUBMENU_RECEDE * clamp01(submenuSpring.value);
        const cx = panelRect.x + panelRect.width / 2;
        const cy = panelRect.y + panelRect.height / 2;
        const w = panelRect.width * s;
        const h = panelRect.height * s;
        panelRect = { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
        panelCorner = view.corner * s;
      }

      mainShapes.push(menuBody(panelRect, panelCorner, view.merge, view.alpha));
      if (!seedless && view.buttonScale > 0.01) {
        mainShapes.push(menuBody(view.button, Math.min(view.button.width, view.button.height) / 2, view.merge, 1, null, pressFrame.light));
      }

      // Sliding highlight pill inside main menu (exact concentric corners!)
      if (mainHlFrame.alpha > 0.001 && !submenuOpen) {
        const pill = highlightPillShape(mainHlFrame, config.menu.rowRadius, view.panel, view.corner, null);
        if (pill) mainShapes.push(pill);
      }

      // Clip DOM content strictly to the morphing SDF capsule
      if (view.grown >= 0.998 && menuOpen && !menuMorphing) {
        clipEl.style.clipPath = '';
      } else {
        const p = view.panel;
        const gp = geometry.panel;
        const top = p.y - gp.y;
        const right = (gp.x + gp.width) - (p.x + p.width);
        const bottom = (gp.y + gp.height) - (p.y + p.height);
        const left = p.x - gp.x;
        clipEl.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round ${view.corner}px)`;
      }

      contentEl.style.opacity = view.contentAlpha >= 0.999 ? '' : String(view.contentAlpha);
      const still = Math.abs(view.contentScale - 1) < 0.0005 && Math.abs(view.shift.x) < 0.05 && Math.abs(view.shift.y) < 0.05;
      contentEl.style.transform = still ? '' : `translate3d(${view.shift.x}px,${view.shift.y}px,0) scale(${view.contentScale})`;
      contentEl.style.filter = contentBlur(view.blur, view.contentAlpha);

      // Trigger face proxy riding the morphing button body
      if (!seedless) {
        proxyEl.style.left = `${geometry.button.x}px`;
        proxyEl.style.top = `${geometry.button.y}px`;
        proxyEl.style.width = `${geometry.button.width}px`;
        proxyEl.style.height = `${geometry.button.height}px`;
        proxyEl.style.opacity = view.iconAlpha < 0.01 ? '0' : String(view.iconAlpha);
        const sx = Math.max(0.01, view.buttonScale);
        const sy = Math.max(0.01, view.buttonScaleY);
        proxyEl.style.transform = `translate3d(${view.tx}px,${view.ty}px,0) scale(${sx},${sy})`;
      }
    } else if (config.opens !== 'context') {
      // Resting ••• trigger glass button with exact Flex press deformation & light
      const tr = rectOf(triggerEl);
      const bodyRect = {
        x: tr.x + pressFrame.body.x,
        y: tr.y + pressFrame.body.y,
        width: pressFrame.body.width,
        height: pressFrame.body.height,
      };
      mainShapes.push(menuBody(bodyRect, Math.min(bodyRect.width, bodyRect.height) / 2, 0, 1, null, pressFrame.light));
      refSize = { width: tr.width, height: tr.height };
      const tx = pressFrame.body.x + (pressFrame.body.width - tr.width) / 2;
      const ty = pressFrame.body.y + (pressFrame.body.height - tr.height) / 2;
      triggerFaceEl.style.transform = (pressFrame.sx === 1 && pressFrame.sy === 1 && tx === 0 && ty === 0)
        ? ''
        : `translate3d(${tx}px,${ty}px,0) scale(${pressFrame.sx},${pressFrame.sy})`;
    }

    if (activeSubFrame && subGeometry) {
      submenuShapes.push(menuBody(activeSubFrame.box, activeSubFrame.corner, 0, activeSubFrame.alpha));
      if (subHlFrame.alpha > 0.001) {
        const pill = highlightPillShape(subHlFrame, config.menu.rowRadius, activeSubFrame.box, activeSubFrame.corner, null);
        if (pill) submenuShapes.push(pill);
      }
      const lb = activeSubFrame.localBox;
      const sp = subGeometry.panel;
      subClipEl.style.opacity = String(activeSubFrame.rows);
      subClipEl.style.clipPath = `inset(${lb.y}px ${sp.width - lb.x - lb.width}px ${sp.height - lb.y - lb.height}px ${lb.x}px round ${activeSubFrame.corner}px)`;
      if (submenuRowEl && subGeometry.stacked) {
        submenuRowEl.style.opacity = String(clamp01(1 - 2 * activeSubFrame.rows));
      }
    }

    pipeline.render({
      mainShapes,
      submenuShapes,
      floating,
      shadowLift,
      refSize,
      submenuRefSize: subGeometry ? { width: subGeometry.panel.width, height: subGeometry.panel.height } : null,
    }, config);

    dirty = false;
    if (moving) rafId = requestAnimationFrame(stepFrame);
  }

  function requestFrame() {
    syncThemeDom();
    syncStageDom();
    dirty = true;
    if (!rafId) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(stepFrame);
    }
  }

  function handleResize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    pipeline.resize(window.innerWidth, window.innerHeight, dpr);
    if (menuMounted) measureGeometry();
    if (submenuMounted) measureSubmenuGeometry();
    requestFrame();
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  // Trigger pointer interactions (exact press deformation + click toggle)
  triggerEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pointerIdDown = e.pointerId;
    pointerStart = { x: e.clientX, y: e.clientY };
    const r = triggerEl.getBoundingClientRect();
    press.size(r.width, r.height);
    press.press({ x: e.clientX - r.left, y: e.clientY - r.top });
    triggerEl.setPointerCapture(e.pointerId);
    requestFrame();
  });
  triggerEl.addEventListener('pointermove', (e) => {
    if (pointerIdDown !== e.pointerId) return;
    const r = triggerEl.getBoundingClientRect();
    press.move({ x: e.clientX - r.left, y: e.clientY - r.top });
    requestFrame();
  });
  const endTriggerPress = (e, cancelled) => {
    if (pointerIdDown !== e.pointerId) return;
    pointerIdDown = null;
    press.release();
    if (!cancelled && Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) < 36) {
      if (menuOpen) closeMenu();
      else openMenu(null);
    }
    requestFrame();
  };
  triggerEl.addEventListener('pointerup', (e) => endTriggerPress(e, false));
  triggerEl.addEventListener('pointercancel', (e) => endTriggerPress(e, true));

  // Context menu mode (right-click or 725ms long-press)
  stageEl.addEventListener('contextmenu', (e) => {
    if (config.opens !== 'context') return;
    e.preventDefault();
    openMenu({ x: e.clientX, y: e.clientY });
  });
  stageEl.addEventListener('pointerdown', (e) => {
    if (config.opens === 'context' && e.button === 0 && e.pointerType === 'touch') {
      clearTimeout(longPressTimer);
      longPressTimer = setTimeout(() => {
        openMenu({ x: e.clientX, y: e.clientY });
      }, 725);
    }
    // Outside click closes menu
    if (menuOpen) {
      if (popupEl.contains(e.target) || subPopupEl.contains(e.target) || triggerEl.contains(e.target)) return;
      closeMenu();
    }
  });
  stageEl.addEventListener('pointerup', () => clearTimeout(longPressTimer));
  stageEl.addEventListener('pointermove', () => clearTimeout(longPressTimer));

  // Keyboard Escape
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (submenuOpen) closeSubmenu(false);
      else if (menuOpen) closeMenu();
    }
  });

  // Standalone / embedded HUD wiring
  const bindSeg = (attr, key, onChange) => {
    const btns = Array.from(document.querySelectorAll(`[data-${attr}]`));
    const sync = () => {
      for (const b of btns) b.classList.toggle('active', b.dataset[attr] === config[key]);
    };
    for (const b of btns) {
      b.addEventListener('click', () => {
        config[key] = b.dataset[attr];
        sync();
        onChange?.();
        requestFrame();
      });
    }
    sync();
  };

  bindSeg('opens', 'opens', () => {
    if (menuMounted) finishMainClose();
    if (submenuMounted) finishSubmenuClose();
    menuOpen = false;
  });
  bindSeg('align', 'align', () => {
    syncStageDom();
    if (menuMounted) measureGeometry();
    if (submenuMounted) measureSubmenuGeometry();
  });
  bindSeg('submenu', 'submenu', () => {
    if (submenuMounted) {
      renderSubmenuItems();
      measureSubmenuGeometry();
    }
  });
  bindSeg('icons', 'icons', () => {
    if (menuMounted) {
      renderMainItems();
      measureGeometry();
    }
  });
  bindSeg('material', 'material', () => {
    config.glassVariant = config.material;
  });

  const btnToggle = document.getElementById('btn-toggle');
  if (btnToggle) {
    btnToggle.addEventListener('click', () => {
      if (menuOpen) closeMenu();
      else openMenu(null);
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
    const sync = () => {
      const m = config.backdrop.mode;
      btnBg.textContent = `Backdrop: ${m.charAt(0).toUpperCase() + m.slice(1)}`;
    };
    sync();
    btnBg.addEventListener('click', () => {
      const order = ['image', 'dark', 'light', 'cards'];
      config.backdrop.mode = order[(order.indexOf(config.backdrop.mode) + 1) % order.length];
      sync();
      requestFrame();
    });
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

  syncThemeDom();
  syncStageDom();
  requestFrame();

  return {
    config,
    pipeline,
    requestFrame,
    openMenu,
    closeMenu,
    toggle: () => (menuOpen ? closeMenu() : openMenu(null)),
  };
}

const canvas = document.getElementById('gl-canvas');
if (canvas) window.__menuDemo = mountMenu(canvas);
