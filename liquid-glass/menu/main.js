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
  createPressMachine,
  createSpring,
  cubicBezier,
  highlightPillShape,
  springSet,
  springTo,
  stepSpring,
  submenuFrame,
} from './physics.js';
import { UiUiLiquidMorph } from './uiuiMorph.js';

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

  const uiuiMorph = new UiUiLiquidMorph();
  const press = createPressMachine();
  press.size(config.menu.triggerSize, config.menu.triggerSize);
  const mainHighlight = createHighlightMachine();
  const subHighlight = createHighlightMachine();
  const submenuSpring = createSpring(0);

  let contentSnapCanvas = null;
  let contentSnapKey = '';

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

  function snapshotMenuContent() {
    if (!geometry) return;
    const w = geometry.panel.width;
    const h = geometry.panel.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const dark = document.documentElement.getAttribute('data-appearance') !== 'light';
    const key = `${w}|${h}|${dpr}|${dark}|${config.icons}|${density}|${autoSync}`;
    if (contentSnapKey === key && contentSnapCanvas) return;
    contentSnapKey = key;

    if (!contentSnapCanvas) contentSnapCanvas = document.createElement('canvas');
    contentSnapCanvas.width = Math.max(2, Math.round(w * dpr));
    contentSnapCanvas.height = Math.max(2, Math.round(h * dpr));
    const ctx = contentSnapCanvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, contentSnapCanvas.width, contentSnapCanvas.height);
    ctx.scale(dpr, dpr);

    const origin = contentEl.getBoundingClientRect();
    const fg = dark ? '#ffffff' : '#000000';
    const danger = dark ? '#ff7b74' : '#c91d2d';
    const fontFamily = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter Variable", system-ui, sans-serif';
    const drawIconPath = (name, x, y, size, color, alpha = 0.92) => {
      const sym = MENU_SYMBOLS[name];
      if (!sym) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(size / 24, size / 24);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.75;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const m of sym.matchAll(/<path d="([^"]+)"\/>/g)) ctx.stroke(new Path2D(m[1]));
      for (const m of sym.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"\/>/g)) {
        ctx.beginPath();
        ctx.arc(Number(m[1]), Number(m[2]), Number(m[3]), 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const m of sym.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" rx="([^"]+)"\/>/g)) {
        ctx.beginPath();
        ctx.roundRect(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawTextEl = (el, font, color, alpha = 1, align = 'left') => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      ctx.save();
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.textBaseline = 'middle';
      ctx.textAlign = align;
      const tx = align === 'center' ? r.left - origin.left + r.width / 2 : r.left - origin.left;
      ctx.fillText(el.textContent.trim(), tx, r.top - origin.top + r.height / 2);
      ctx.restore();
    };

    // 1. Separators
    for (const sep of contentEl.querySelectorAll('.lg-menu-separator')) {
      const r = sep.getBoundingClientRect();
      ctx.save();
      ctx.fillStyle = fg;
      ctx.globalAlpha = 0.11;
      ctx.fillRect(r.left - origin.left, r.top - origin.top, r.width, Math.max(0.75, r.height * 0.75));
      ctx.restore();
    }

    // 2. Top tiles
    const tileMap = { 'copy-link': 'Link', share: 'Share', code: 'Code', 'stay-pinned': 'Pin' };
    for (const tile of contentEl.querySelectorAll('.lg-menu-tile')) {
      const svg = tile.querySelector('svg');
      if (svg) {
        const sr = svg.getBoundingClientRect();
        drawIconPath(tileMap[tile.dataset.action], sr.left - origin.left, sr.top - origin.top, sr.width, fg, 0.94);
      }
      drawTextEl(tile.querySelector('span:last-child'), `500 11.5px ${fontFamily}`, fg, 0.96, 'center');
    }

    // 3. Middle rows
    const rowMap = { 'density-submenu': 'Density', 'auto-sync': 'Sync', duplicate: 'Duplicate', export: 'Export' };
    for (const row of contentEl.querySelectorAll('.lg-menu-item')) {
      const iconWrap = row.querySelector('.lg-menu-icon svg');
      if (iconWrap) {
        const sr = iconWrap.getBoundingClientRect();
        drawIconPath(rowMap[row.dataset.action], sr.left - origin.left, sr.top - origin.top, sr.width, fg, 0.9);
      }
      const lbl = row.querySelector('.lg-menu-label');
      if (lbl) {
        const sub = lbl.querySelector('.lg-menu-subtitle');
        if (sub) {
          const lr = lbl.getBoundingClientRect();
          const title = lbl.childNodes[0]?.textContent?.trim() || '';
          ctx.save();
          ctx.font = `450 14.5px ${fontFamily}`;
          ctx.fillStyle = fg;
          ctx.textBaseline = 'top';
          ctx.fillText(title, lr.left - origin.left, lr.top - origin.top + 1);
          ctx.restore();
          drawTextEl(sub, `400 11.5px ${fontFamily}`, fg, 0.62, 'left');
        } else {
          drawTextEl(lbl, `450 14.5px ${fontFamily}`, fg, 0.96, 'left');
        }
      }
      drawTextEl(row.querySelector('.lg-menu-meta'), `500 12px ${fontFamily}`, fg, 0.56, 'left');
      const kbd = row.querySelector('.lg-menu-kbd');
      if (kbd) {
        const kr = kbd.getBoundingClientRect();
        ctx.save();
        ctx.fillStyle = fg;
        ctx.globalAlpha = 0.08;
        ctx.beginPath();
        ctx.roundRect(kr.left - origin.left, kr.top - origin.top, kr.width, kr.height, 6);
        ctx.fill();
        ctx.restore();
        drawTextEl(kbd, `500 11px ${fontFamily}`, fg, 0.48, 'center');
      }
      const sw = row.querySelector('.lg-mini-switch');
      if (sw) {
        const sr = sw.getBoundingClientRect();
        const checked = row.getAttribute('aria-checked') === 'true';
        ctx.save();
        ctx.fillStyle = checked ? '#30d158' : (dark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.18)');
        ctx.beginPath();
        ctx.roundRect(sr.left - origin.left, sr.top - origin.top, sr.width, sr.height, sr.height / 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(sr.left - origin.left + (checked ? sr.width - 9 : 9), sr.top - origin.top + sr.height / 2, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const chev = row.querySelector('.lg-menu-chevron');
      if (chev) {
        const cr = chev.getBoundingClientRect();
        ctx.save();
        ctx.translate(cr.left - origin.left, cr.top - origin.top);
        ctx.scale(cr.width / 24, cr.height / 24);
        ctx.strokeStyle = fg;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(new Path2D('m9 6 6 6-6 6'));
        ctx.restore();
      }
    }

    // 4. Footer pills
    const pillMap = { history: 'History', delete: 'Delete' };
    for (const pill of contentEl.querySelectorAll('.lg-menu-pill')) {
      const isDanger = pill.classList.contains('lg-menu-pill-danger');
      const disabled = pill.disabled || pill.getAttribute('aria-disabled') === 'true';
      const color = isDanger ? danger : fg;
      const alpha = disabled ? 0.34 : 0.96;
      const svg = pill.querySelector('svg');
      if (svg) {
        const sr = svg.getBoundingClientRect();
        drawIconPath(pillMap[pill.dataset.action], sr.left - origin.left, sr.top - origin.top, sr.width, color, alpha);
      }
      drawTextEl(pill.querySelector('span:last-child'), `500 13.5px ${fontFamily}`, color, alpha, 'center');
    }

    pipeline.uploadContentCanvas(contentSnapCanvas);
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
    contentSnapKey = '';
    snapshotMenuContent();
    const b = geometry.button;
    const p = geometry.panel;
    const collapsed = { frame: b, cornerRadius: Math.min(b.width, b.height) / 2, scale: 1 };
    const expanded = { frame: p, cornerRadius: config.menu.cornerRadius, anchorY: 0.5 };
    const pivot = { frame: b };
    uiuiMorph.morph(collapsed, expanded, pivot, true);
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
    snapshotMenuContent();
    const b = geometry.button;
    const p = geometry.panel;
    const collapsed = { frame: b, cornerRadius: Math.min(b.width, b.height) / 2, scale: 1 };
    const expanded = { frame: p, cornerRadius: config.menu.cornerRadius, anchorY: 0.5 };
    const pivot = { frame: b };
    uiuiMorph.morph(collapsed, expanded, pivot, false);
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
      if (geometry) {
        const b = geometry.button;
        const p = geometry.panel;
        uiuiMorph.morph(
          { frame: b, cornerRadius: Math.min(b.width, b.height) / 2, scale: 1 },
          { frame: p, cornerRadius: config.menu.cornerRadius, anchorY: 0.5 },
          { frame: b },
          false,
        );
      }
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
    uiuiMorph.finish();
    popupEl.hidden = true;
    clipEl.style.clipPath = '';
    contentEl.style.transform = '';
    contentEl.style.opacity = '';
    contentEl.style.filter = '';
    contentEl.style.visibility = '';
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

    // 2. Exact UiUi LiquidMorphAnimation advance
    if (menuMounted && menuMorphing) {
      const mMoving = uiuiMorph.advance(dt);
      moving = mMoving || moving;
      const done = !mMoving || (!menuOpen && uiuiMorph.isClosingSettled()) || (menuOpen && uiuiMorph.isOpeningSettled());
      if (done) {
        if (!menuOpen) {
          finishMainClose();
        } else {
          menuMorphing = false;
          uiuiMorph.finish();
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
    let lensDraw = null;

    if (menuMounted && geometry) {
      const mf = menuMorphing ? uiuiMorph.frame() : null;
      const basePanel = mf ? mf.menu.rect : geometry.panel;
      const baseCorner = mf ? mf.menu.radius : config.menu.cornerRadius;
      const unionR = mf ? mf.unionRadius : 0;
      const menuAlpha = mf ? mf.menuAlpha : 1;
      const groupBlob = mf ? mf.group : null;
      const refract = config.morph?.refract ?? 1.4;
      const lensH = mf ? mf.lensingHeight * refract : 0;
      const lensA = mf ? mf.lensingAmount * refract : 0;
      const lBlur = mf ? mf.lensingBlur : 0;
      const lScale = mf ? mf.lensingScale : 1;
      const shiftX = (basePanel.x + basePanel.width / 2) - (geometry.panel.x + geometry.panel.width / 2);
      const shiftY = (basePanel.y + basePanel.height / 2) - (geometry.panel.y + geometry.panel.height / 2);
      const contentScale = 1 + 0.14 * (lScale - 1);

      floating = true;
      shadowLift = menuAlpha;
      refSize = { width: geometry.panel.width, height: geometry.panel.height };

      let panelRect = basePanel;
      let panelCorner = baseCorner;
      if (activeSubFrame && subGeometry && subGeometry.stacked) {
        const s = submenuDismissing
          ? 1 - submenuDismissDepth * SUBMENU_RECEDE * (1 - clamp01(((now - submenuDismissStart) * speed) / SUBMENU_DISMISS_MS))
          : 1 - SUBMENU_RECEDE * clamp01(submenuSpring.value);
        const cx = panelRect.x + panelRect.width / 2;
        const cy = panelRect.y + panelRect.height / 2;
        const w = panelRect.width * s;
        const h = panelRect.height * s;
        panelRect = { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
        panelCorner = baseCorner * s;
      }

      const btnLight = menuOpen ? 0 : pressFrame.light;
      mainShapes.push(menuBody(panelRect, panelCorner, seedless ? 0 : unionR, seedless ? menuAlpha : 1, null, btnLight));
      if (!seedless && groupBlob && groupBlob.rect.width > 0.8 && groupBlob.rect.height > 0.8 && groupBlob.scaleX > 0.02) {
        mainShapes.push(menuBody(groupBlob.rect, groupBlob.radius, unionR, 1, null, btnLight));
      }

      // Sliding highlight pill inside main menu (exact concentric corners!)
      if (mainHlFrame.alpha > 0.001 && !submenuOpen) {
        const pill = highlightPillShape(mainHlFrame, config.menu.rowRadius, panelRect, panelCorner, null);
        if (pill) mainShapes.push(pill);
      }

      const useGpuLens = menuMorphing && !submenuMounted && Math.abs(lensA) > 0.35 && Boolean(contentSnapCanvas);

      if (useGpuLens) {
        contentEl.style.visibility = 'hidden';
        lensDraw = {
          panelRect,
          panelRadius: panelCorner,
          contentRect: geometry.panel,
          shiftX,
          shiftY,
          contentScale,
          lensHeight: lensH,
          lensAmount: lensA,
          alpha: menuAlpha,
          blurPx: lBlur * (1 - menuAlpha * 0.5),
        };
      } else {
        contentEl.style.visibility = '';
        if (!menuMorphing && menuOpen) {
          clipEl.style.clipPath = '';
        } else {
          const gp = geometry.panel;
          clipEl.style.clipPath = `inset(${panelRect.y - gp.y}px ${(gp.x + gp.width) - (panelRect.x + panelRect.width)}px ${(gp.y + gp.height) - (panelRect.y + panelRect.height)}px ${panelRect.x - gp.x}px round ${panelCorner}px)`;
        }
        contentEl.style.opacity = menuAlpha >= 0.999 ? '' : String(menuAlpha);
        const still = Math.abs(contentScale - 1) < 0.0005 && Math.abs(shiftX) < 0.05 && Math.abs(shiftY) < 0.05;
        contentEl.style.transform = still ? '' : `translate3d(${shiftX}px,${shiftY}px,0) scale(${contentScale})`;
        contentEl.style.filter = contentBlur(lBlur, menuAlpha);
      }

      // Trigger face proxy riding exact UiUi groupBlob
      if (!seedless && groupBlob) {
        const gb = geometry.button;
        const gx = groupBlob.center.x - (gb.x + gb.width / 2);
        const gy = groupBlob.center.y - (gb.y + gb.height / 2);
        proxyEl.style.left = `${gb.x}px`;
        proxyEl.style.top = `${gb.y}px`;
        proxyEl.style.width = `${gb.width}px`;
        proxyEl.style.height = `${gb.height}px`;
        proxyEl.style.opacity = mf.groupAlpha < 0.01 ? '0' : String(mf.groupAlpha);
        proxyEl.style.transform = `translate3d(${gx}px,${gy}px,0) scale(${Math.max(0.01, groupBlob.scaleX)},${Math.max(0.01, groupBlob.scaleY)})`;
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

    if (lensDraw) {
      pipeline.drawRefractedContent(lensDraw);
    }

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
