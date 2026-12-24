/**
 * Layout & FlexInteraction controller for the core Liquid Glass cards & buttons
 * (exact GalleryScene.cpp:1105-1155 layout & automatic Flex + glow).
 */

import { FlexController } from '../core/math/flex.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class GlassesController {
  constructor(config) {
    this.config = config;
    this.viewportWidth = 1024;
    this.viewportHeight = 420;
    this.cards = [];
    this.buttons = [];
    this.flexMap = new Map();
    this.activeId = null;
    this.activePointerId = null;
    this.initialTouch = { x: 0, y: 0 };
    this.lastTimestamp = null;
    this.dirty = true;
  }

  getFlex(id) {
    let f = this.flexMap.get(id);
    if (!f) {
      f = new FlexController(this.config.flex.variant || 'automatic', 1);
      f.glowEnabled = this.config.flex.glowEnabled !== false;
      this.flexMap.set(id, f);
    }
    f.glowEnabled = this.config.flex.glowEnabled !== false;
    return f;
  }

  layout(vw, vh) {
    this.viewportWidth = vw;
    this.viewportHeight = vh;
    const l = this.config.layout;
    const contentWidth = Math.min(l.maxContentWidth, Math.max(240, vw - l.outerMargin * 2));
    const startX = Math.round((vw - contentWidth) * 0.5);
    const cols = vw >= 760 ? 4 : 2;
    const rows = Math.ceil(this.config.cards.length / cols);
    const totalH = rows * l.cardHeight + (rows - 1) * l.gridGap + l.gridGap + l.stageHeight;
    let y = Math.max(24, Math.round((vh - totalH) * 0.5));

    // 4 Glass cards
    const cardW = Math.floor((contentWidth - l.gridGap * (cols - 1)) / cols);
    this.cards = this.config.cards.map((spec, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      return {
        ...spec,
        kind: 'card',
        x: startX + col * (cardW + l.gridGap),
        y: y + row * (l.cardHeight + l.gridGap),
        width: cardW,
        height: l.cardHeight,
        radius: l.cardRadius,
      };
    });
    y += rows * l.cardHeight + (rows - 1) * l.gridGap + l.gridGap;

    // 3 Glass pill buttons (Regular A, Regular B, Clear)
    const pillW = Math.min(l.pillMaxWidth, Math.max(l.pillMinWidth, Math.floor((contentWidth - l.mergeGap - l.clearGap - 24) / 3)));
    const totalPillsW = pillW * 3 + l.mergeGap + l.clearGap;
    const pillStartX = Math.round((vw - totalPillsW) * 0.5);
    const pillY = Math.round(y + (l.stageHeight - l.pillHeight) * 0.5);
    const xs = [
      pillStartX,
      pillStartX + pillW + l.mergeGap,
      pillStartX + pillW * 2 + l.mergeGap + l.clearGap,
    ];
    this.buttons = this.config.buttons.map((spec, i) => ({
      ...spec,
      kind: 'button',
      x: xs[i],
      y: pillY,
      width: pillW,
      height: l.pillHeight,
      radius: l.pillHeight * 0.5,
    }));
    this.dirty = true;
  }

  allItems() {
    return [...this.cards, ...this.buttons];
  }

  hitTest(x, y) {
    const items = this.allItems();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.interactive) continue;
      if (x >= it.x && x <= it.x + it.width && y >= it.y && y <= it.y + it.height) {
        return it;
      }
    }
    return null;
  }

  handlePointerDown(x, y, pointerId, now) {
    const item = this.hitTest(x, y);
    if (!item) return false;
    this.activeId = item.id;
    this.activePointerId = pointerId;
    this.initialTouch = { x, y };
    if (this.config.flex.enabled) {
      const f = this.getFlex(item.id);
      f.activate();
      f.translation = { x: 0, y: 0 };
      f.internalTranslation = { x: 0, y: 0 };
      f.showGlow({ x: clamp(x - item.x, 0, item.width), y: clamp(y - item.y, 0, item.height) });
    }
    if (this.lastTimestamp == null || now - this.lastTimestamp > 0.1) {
      this.lastTimestamp = now;
    }
    this.dirty = true;
    return true;
  }

  handlePointerMove(x, y, pointerId) {
    if (!this.activeId || pointerId !== this.activePointerId) return;
    const item = this.allItems().find((it) => it.id === this.activeId);
    if (!item || !this.config.flex.enabled) return;
    const f = this.getFlex(item.id);
    const cx = clamp(x, item.x, item.x + item.width);
    const cy = clamp(y, item.y, item.y + item.height);
    const ix = clamp(this.initialTouch.x, item.x, item.x + item.width);
    const iy = clamp(this.initialTouch.y, item.y, item.y + item.height);
    f.translation = { x: x - this.initialTouch.x, y: y - this.initialTouch.y };
    f.internalTranslation = { x: cx - ix, y: cy - iy };
    const dist = Math.hypot(x - this.initialTouch.x, y - this.initialTouch.y);
    f.setGlowContact({ x: cx - item.x, y: cy - item.y }, dist > 50);
    this.dirty = true;
  }

  handlePointerUp(pointerId) {
    if (!this.activeId || pointerId !== this.activePointerId) return;
    this.getFlex(this.activeId).deactivate();
    this.activeId = null;
    this.activePointerId = null;
    this.dirty = true;
  }

  step(timestamp) {
    if (this.lastTimestamp == null) this.lastTimestamp = timestamp;
    const dt = Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    let active = false;
    for (const item of this.allItems()) {
      if (!item.interactive) continue;
      const res = this.getFlex(item.id).advance({ width: item.width, height: item.height }, dt, timestamp, null);
      if (!res.settled) active = true;
    }
    const keepGoing = active || this.dirty;
    this.dirty = false;
    return keepGoing;
  }

  project(item) {
    const f = item.interactive ? this.getFlex(item.id).output() : { scale: { x: 1, y: 1 }, translation: { x: 0, y: 0 } };
    const cx = item.x + item.width * 0.5 + f.translation.x * f.scale.x;
    const cy = item.y + item.height * 0.5 + f.translation.y * f.scale.y;
    const w = item.width * f.scale.x;
    const h = item.height * f.scale.y;
    return {
      ...item,
      cx,
      cy,
      drawW: w,
      drawH: h,
      drawRadius: Math.min(item.radius * Math.min(f.scale.x, f.scale.y), Math.min(w, h) * 0.5),
      flex: f,
      glow: item.interactive && this.config.flex.enabled
        ? this.getFlex(item.id).glowOutput({ width: item.width, height: item.height })
        : null,
    };
  }

  getRenderState() {
    return {
      cards: this.cards.map((c) => this.project(c)),
      buttons: this.buttons.map((b) => this.project(b)),
    };
  }
}
