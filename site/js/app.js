/**
 * Site bootstrap: wires the WebGL2 SegmentedControl navbar to cached, keep-alive
 * component iframes and renders a real WebGL2 Liquid Glass HUD card in the
 * bottom-left corner with unified `Theme: Image | Dark | Light` across all 7 components.
 */

import { SITE_COMPONENTS, NAVBAR_CONFIG } from './config.js';
import { createSegmentedNavbar } from './navbar.js';
import { GlassHudCard } from './hudCard.js';
import { HUD_SPECS } from './hudSpecs.js';
import { ThemePill } from './themePill.js';

const DEMO_GLOBAL_BY_ID = {
  tabbar: '__tabbarDemo',
  slider: '__sliderDemo',
  switch: '__switchDemo',
  btn: '__btnDemo',
  menu: '__menuDemo',
  'segmented-control': '__segmentedDemo',
  glasses: '__glassesDemo',
  siri: '__siriDemo',
};

const canvas = document.getElementById('nav-segmented-canvas');
const stage = document.getElementById('preview-stage');
const hudEl = document.getElementById('component-hud');
const hudCanvas = document.getElementById('component-hud-canvas');
const hudCardEl = document.getElementById('component-hud-card');
const themePillEl = document.getElementById('theme-pill');
const themePillCanvas = document.getElementById('theme-pill-canvas');
const themePillCardEl = document.getElementById('theme-pill-card');

let currentIndex = resolveInitialIndex();

// Shared theme/backdrop mode across the entire site (matches TabBar behavior everywhere)
let activeBackdropMode = 'image'; // 'image' | 'dark' | 'light'

// TabBar-specific glass variant & drag mode
const tabbarState = {
  glassVariant: 'regular', // 'regular' | 'clear'
  dragMode: 'select',      // 'select' | 'move'
};

// Cache one iframe per component so each WebGL2 context stays warm in memory.
const frameCache = new Map();
const readyFrames = new Set();

// Load & decode the shared backdrop image into memory ONCE at startup.
const sharedBackdropImage = new Image();
sharedBackdropImage.decoding = 'async';
sharedBackdropImage.src = NAVBAR_CONFIG.backdropImage;
if (typeof sharedBackdropImage.decode === 'function') {
  sharedBackdropImage.decode().catch(() => { });
}

// Mount the reusable WebGL2 Liquid Glass HUD card in the bottom-left corner.
const hudGlass = new GlassHudCard(hudCanvas, hudCardEl, {
  sharedImage: sharedBackdropImage,
  cornerRadius: 22,
});

// Mount the vertical icon-only Theme Pill in the bottom-right corner.
const themePill = new ThemePill(themePillCanvas, themePillCardEl, {
  sharedImage: sharedBackdropImage,
  initialMode: activeBackdropMode,
  onChange: (mode) => {
    activeBackdropMode = mode;
    applyThemeToAllLoadedComponents();
    syncChromeForActiveComponent();
  },
});

function resolveInitialIndex() {
  // Clean path URL first: /menu, /tabbar, /segmented-control, ...
  const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').trim();
  if (slug) {
    const byPath = SITE_COMPONENTS.findIndex((c) => c.id === slug);
    if (byPath >= 0) return byPath;
  }
  // Fallback for legacy hash links: #menu, #tabbar, ...
  const hash = window.location.hash.replace(/^#/, '').trim();
  if (hash) {
    const byHash = SITE_COMPONENTS.findIndex((c) => c.id === hash);
    if (byHash >= 0) return byHash;
  }
  return 0;
}

function getEffectiveTheme(backdropMode) {
  return backdropMode === 'light' ? 'light' : 'dark';
}

function getIframeDoc(componentId) {
  try {
    return frameCache.get(componentId)?.contentDocument || null;
  } catch {
    return null;
  }
}

function getDemoObject(componentId) {
  const key = DEMO_GLOBAL_BY_ID[componentId];
  if (!key) return null;
  try {
    return frameCache.get(componentId)?.contentWindow?.[key] || null;
  } catch {
    return null;
  }
}

function applyThemeToComponent(componentId) {
  const demo = getDemoObject(componentId);
  if (!demo) return;
  const theme = getEffectiveTheme(activeBackdropMode);

  if (componentId === 'tabbar' && typeof demo.setBackdropMode === 'function') {
    demo.setTheme(theme);
    demo.setBackdropMode(activeBackdropMode);
    demo.setGlassVariant(tabbarState.glassVariant);
    demo.setMoveMode?.(tabbarState.dragMode === 'move');
    return;
  }

  if (demo.config) {
    demo.config.theme = theme;
    if (demo.config.backdrop) {
      demo.config.backdrop.mode = activeBackdropMode;
    }
  }
  if (demo.pipeline) {
    demo.pipeline.backdropDirty = true;
    demo.pipeline.lastBackdropKey = '';
  }
  demo.requestFrame?.();
}

function applyThemeToAllLoadedComponents() {
  for (const id of readyFrames) {
    applyThemeToComponent(id);
  }
}

function syncStageBackground(backdropMode) {
  if (backdropMode === 'dark') {
    stage.style.backgroundImage = 'none';
    stage.style.backgroundColor = '#000000';
  } else if (backdropMode === 'light') {
    stage.style.backgroundImage = 'none';
    stage.style.backgroundColor = '#ecebe7';
  } else {
    stage.style.backgroundColor = '#0e1116';
    stage.style.backgroundImage = `url("${NAVBAR_CONFIG.backdropImage}")`;
    stage.style.backgroundSize = 'cover';
    stage.style.backgroundPosition = 'center center';
    stage.style.backgroundRepeat = 'no-repeat';
  }
}

function stripLabelPrefix(text, prefix) {
  if (!text) return '';
  const re = new RegExp(`^${prefix}\\s*:\\s*`, 'i');
  return text.replace(re, '').trim() || text;
}

function formatRangeValue(value, spec) {
  const num = Number(value);
  const formatted = spec.decimals != null ? num.toFixed(spec.decimals) : String(num);
  return `${formatted}${spec.unit || ''}`;
}

function syncChromeForActiveComponent() {
  const compId = SITE_COMPONENTS[currentIndex]?.id || 'tabbar';
  const theme = getEffectiveTheme(activeBackdropMode);
  const glassVariant = compId === 'tabbar' ? tabbarState.glassVariant : 'regular';

  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-backdrop', activeBackdropMode);
  syncStageBackground(activeBackdropMode);

  if (navbar) {
    navbar.setTheme('light');
    navbar.setBackdropMode('light');
  }

  hudEl.hidden = false;
  hudGlass.setState({ theme, backdropMode: activeBackdropMode, variant: glassVariant });
  hudGlass.resize();
  themePill.setState({ theme, backdropMode: activeBackdropMode, variant: glassVariant });
  themePill.resize();
}

function renderHudForComponent(componentId) {
  const specs = HUD_SPECS[componentId] || [];
  const doc = getIframeDoc(componentId);
  hudCardEl.innerHTML = '';

  for (const spec of specs) {
    const row = document.createElement('div');
    row.className = 'hud-row';

    const label = document.createElement('span');
    label.className = 'hud-label';
    label.textContent = spec.label;
    row.appendChild(label);

    if (spec.type === 'segmented') {
      const group = document.createElement('div');
      group.className = 'hud-group';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', spec.label);

      const optionBtns = spec.options.map((opt) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hud-option';
        btn.textContent = opt.label;
        group.appendChild(btn);
        return { btn, opt };
      });

      const refreshSelected = () => {
        if (componentId === 'tabbar') {
          const cur = tabbarState[spec.key];
          for (const { btn, opt } of optionBtns) {
            btn.classList.toggle('is-selected', opt.value === cur);
          }
          return;
        }
        const iframeDoc = getIframeDoc(componentId);
        let anyActive = false;
        for (const { btn, opt } of optionBtns) {
          const srcEl = opt.selector ? iframeDoc?.querySelector(opt.selector) : null;
          const active = Boolean(srcEl?.classList.contains('active'));
          if (active) anyActive = true;
          btn.classList.toggle('is-selected', active);
        }
        if (!anyActive && optionBtns.length > 0) {
          optionBtns[0].btn.classList.add('is-selected');
        }
      };

      for (const { btn, opt } of optionBtns) {
        btn.addEventListener('click', () => {
          if (componentId === 'tabbar') {
            tabbarState[spec.key] = opt.value;
            applyThemeToComponent('tabbar');
            refreshSelected();
            syncChromeForActiveComponent();
            return;
          }
          const srcEl = opt.selector ? getIframeDoc(componentId)?.querySelector(opt.selector) : null;
          srcEl?.click();
          refreshSelected();
        });
      }

      refreshSelected();
      row.appendChild(group);
    } else if (spec.type === 'toggle') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-btn';

      const syncText = () => {
        const srcEl = getIframeDoc(componentId)?.querySelector(spec.selector);
        const raw = srcEl?.textContent?.trim() || spec.fallback || spec.label;
        btn.textContent = stripLabelPrefix(raw, spec.label);
      };

      btn.addEventListener('click', () => {
        const srcEl = getIframeDoc(componentId)?.querySelector(spec.selector);
        srcEl?.click();
        syncText();
      });

      syncText();
      row.appendChild(btn);
    } else if (spec.type === 'action') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-btn';
      btn.textContent = spec.text;
      btn.addEventListener('click', () => {
        getIframeDoc(componentId)?.querySelector(spec.selector)?.click();
      });
      row.appendChild(btn);
    } else if (spec.type === 'range') {
      const wrap = document.createElement('div');
      wrap.className = 'hud-range-wrap';

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'hud-range';
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);

      const srcInput = doc?.querySelector(spec.selector);
      input.value = srcInput ? srcInput.value : String(spec.value);

      const valLabel = document.createElement('span');
      valLabel.className = 'hud-range-value';
      valLabel.textContent = formatRangeValue(input.value, spec);

      input.addEventListener('input', () => {
        valLabel.textContent = formatRangeValue(input.value, spec);
        const target = getIframeDoc(componentId)?.querySelector(spec.selector);
        if (target) {
          target.value = input.value;
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });

      wrap.appendChild(input);
      wrap.appendChild(valLabel);
      row.appendChild(wrap);
    }

    hudCardEl.appendChild(row);
  }

  requestAnimationFrame(() => {
    hudGlass.animateToContentSize();
    syncChromeForActiveComponent();
  });
}

function injectEmbeddedStyles(iframe) {
  try {
    const doc = iframe.contentDocument;
    if (!doc || doc.getElementById('site-embed-style')) return;
    const style = doc.createElement('style');
    style.id = 'site-embed-style';
    // Hide the individual page's HUD and hint ONLY when embedded inside site/.
    // Opening liquid-glass/<component>/index.html directly keeps its own HUD untouched.
    // Also apply the shared macOS SVG cursor set across every embedded component iframe.
    style.textContent = `
      .hud, .hint { display: none !important; }
      :root {
        --cursor-default: url("../../site/assets/default.svg") 11 7, auto;
        --cursor-pointer: url("../../site/assets/handpointing.svg") 15 9, pointer;
        --cursor-grab: url("../../site/assets/handopen.svg") 17 16, grab;
        --cursor-grabbing: url("../../site/assets/handgrabbing.svg") 17 17, grabbing;
        --cursor-not-allowed: url("../../site/assets/notallowed.svg") 17 17, not-allowed;
      }
      html, body, canvas {
        cursor: var(--cursor-default) !important;
      }
      button, a, input, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"] {
        cursor: var(--cursor-pointer) !important;
      }
      button:disabled, [aria-disabled="true"] {
        cursor: var(--cursor-not-allowed) !important;
      }
      [style*="cursor: pointer"] {
        cursor: var(--cursor-pointer) !important;
      }
      [style*="cursor: grab"] {
        cursor: var(--cursor-grab) !important;
      }
      [style*="cursor: grabbing"] {
        cursor: var(--cursor-grabbing) !important;
      }
      input[type="range"]:active {
        cursor: var(--cursor-grabbing) !important;
      }
    `;
    doc.head.appendChild(style);
  } catch {
    // Ignore cross-origin restrictions if any
  }
}

function getOrCreateFrame(component) {
  const cached = frameCache.get(component.id);
  if (cached) return cached;

  const iframe = document.createElement('iframe');
  iframe.className = 'preview-frame';
  iframe.title = `${component.label} Preview`;
  iframe.dataset.componentId = component.id;
  iframe.loading = 'eager';

  iframe.addEventListener('load', () => {
    injectEmbeddedStyles(iframe);
    readyFrames.add(component.id);
    applyThemeToComponent(component.id);
    if (SITE_COMPONENTS[currentIndex]?.id === component.id) {
      activateFrame(component.id);
      renderHudForComponent(component.id);
    }
  }, { once: true });

  iframe.src = component.path;
  stage.appendChild(iframe);
  frameCache.set(component.id, iframe);
  return iframe;
}

function activateFrame(componentId) {
  for (const [id, iframe] of frameCache.entries()) {
    iframe.classList.toggle('is-active', id === componentId);
  }
}

const SPLIT_PILL_COMPONENTS = new Set(['btn', 'menu', 'glasses']);

function showComponent(component, index) {
  currentIndex = index;
  const targetPath = `/${component.id}`;
  if (window.location.protocol.startsWith('http')) {
    if (window.location.pathname !== targetPath || window.location.hash) {
      window.history.replaceState(null, '', targetPath);
    }
  } else if (window.location.hash !== `#${component.id}`) {
    window.history.replaceState(null, '', `#${component.id}`);
  }

  getOrCreateFrame(component);
  if (readyFrames.has(component.id)) {
    applyThemeToComponent(component.id);
    activateFrame(component.id);
  }
  renderHudForComponent(component.id);
  themePill.setSplit(SPLIT_PILL_COMPONENTS.has(component.id));
}

// Quietly pre-warm the remaining component iframes one at a time when idle.
function prewarmNext(idx = 0) {
  if (idx >= SITE_COMPONENTS.length) return;
  const comp = SITE_COMPONENTS[idx];
  const schedule = () => {
    const idle = window.requestIdleCallback
      ? (fn) => window.requestIdleCallback(fn, { timeout: 600 })
      : (fn) => window.setTimeout(fn, 250);
    idle(() => prewarmNext(idx + 1));
  };

  if (frameCache.has(comp.id)) {
    prewarmNext(idx + 1);
    return;
  }

  const iframe = getOrCreateFrame(comp);
  if (readyFrames.has(comp.id)) {
    schedule();
  } else {
    iframe.addEventListener('load', schedule, { once: true });
  }
}

const brandLogo = document.querySelector('.brand-logo');

function applyDragBlurState({ active, progress, speed }) {
  if (!active || progress <= 0.002) {
    document.documentElement.classList.remove('is-nav-dragging');
    stage.style.filter = '';
    stage.style.transform = '';
    hudEl.style.filter = '';
    hudEl.style.opacity = '';
    themePillEl.style.filter = '';
    themePillEl.style.opacity = '';
    if (brandLogo) {
      brandLogo.style.filter = '';
      brandLogo.style.opacity = '';
    }
    return;
  }

  document.documentElement.classList.add('is-nav-dragging');
  // Base smooth blur + reactive boost tied to live drag velocity
  const stageBlur = progress * (14 + speed * 5);
  const hudBlur = progress * (10 + speed * 4);
  const logoBlur = progress * (7 + speed * 3);
  const scale = 1 - progress * (0.012 + speed * 0.004);

  stage.style.filter = `blur(${stageBlur.toFixed(2)}px)`;
  stage.style.transform = `scale(${scale.toFixed(4)})`;
  hudEl.style.filter = `blur(${hudBlur.toFixed(2)}px)`;
  hudEl.style.opacity = `${(1 - progress * 0.25).toFixed(3)}`;
  themePillEl.style.filter = `blur(${hudBlur.toFixed(2)}px)`;
  themePillEl.style.opacity = `${(1 - progress * 0.25).toFixed(3)}`;
  if (brandLogo) {
    brandLogo.style.filter = `blur(${logoBlur.toFixed(2)}px)`;
    brandLogo.style.opacity = `${(1 - progress * 0.45).toFixed(3)}`;
  }
}

let navbar = null;
navbar = createSegmentedNavbar(canvas, {
  initialIndex: currentIndex,
  sharedImage: sharedBackdropImage,
  onSelect: (component, index) => {
    showComponent(component, index);
  },
  onDragBlur: applyDragBlurState,
});

window.addEventListener('resize', () => {
  if (!hudEl.hidden) {
    hudGlass.resize();
  }
  themePill.resize();
});

// Show initial component immediately, then pre-warm the rest after it loads.
const initialComp = SITE_COMPONENTS[currentIndex];
showComponent(initialComp, currentIndex);
const initialFrame = getOrCreateFrame(initialComp);
initialFrame.addEventListener('load', () => {
  setTimeout(() => prewarmNext(0), 200);
}, { once: true });

// Keyboard navigation (Left / Right arrows when focus isn't inside an input)
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'ArrowRight') {
    navbar.selectIndex((currentIndex + 1) % SITE_COMPONENTS.length, true);
  } else if (e.key === 'ArrowLeft') {
    navbar.selectIndex((currentIndex - 1 + SITE_COMPONENTS.length) % SITE_COMPONENTS.length, true);
  }
});

// Sync when URL path or hash changes (back/forward or legacy #links)
function syncFromLocation() {
  const nextIndex = resolveInitialIndex();
  if (nextIndex !== currentIndex) {
    navbar.selectIndex(nextIndex, true);
  }
}
window.addEventListener('popstate', syncFromLocation);
window.addEventListener('hashchange', syncFromLocation);

// Handle brand logo click cleanly without full reload
if (brandLogo) {
  brandLogo.addEventListener('click', (e) => {
    e.preventDefault();
    navbar.selectIndex(0, true);
  });
}

window.__glassSite = { navbar, hudGlass, themePill, components: SITE_COMPONENTS, frameCache };
