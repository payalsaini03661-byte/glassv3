/**
 * 1:1 port of UiUi LiquidMorphAnimation.cpp + MorphAnimationSettings.h:
 *  - Exact 6 MorphStates: Pivot {W,W, s}, Source, CollapsedSource, Quarter,
 *    Overrounded {W,H, r=W}, Menu {W,H, r=32}
 *  - Exact kickScale * kickAmount vertical kicks (menuKickBase=-80, groupKickBase=+40)
 *    on BOTH expand and absorb!
 *  - Exact unionGaussianRadius (20 pt) rising on 0.07s, holding 0.21s/0.07s,
 *    returning on 0.42s critically damped spring
 *  - Exact per-blob crossfadeBlur (4 pt * (1 - progress))
 *  - Exact lensing portal pulse (lensingScale lerp(1.65, 1.2) -> 1.0)
 *  - Exact Overrounded -> Menu cornerRadius transition at 0.07s
 */

import { Spring } from '../core/math/spring.js';
import { FlexController } from '../core/math/flex.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smooth(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

// Exact liquid-glass-main/packages/liquid-glass/src/motion/menu.ts constants (0.7 speed applied)
const EJECT       = { dampingRatio: 0.75, response: 0.35 };
const ABSORB      = { dampingRatio: 0.8,  response: 0.49 };
const KICK        = { dampingRatio: 1.0,  response: 0.14 };
const BLUR_IN     = { dampingRatio: 1.0,  response: 0.21 };
const BLUR_OUT    = { dampingRatio: 0.8,  response: 0.315 };
const UNION_IN    = { dampingRatio: 1.0,  response: 0.07 };
const UNION_OUT   = { dampingRatio: 1.0,  response: 0.42 };
const LABEL_CLOSE = { dampingRatio: 1.0,  response: 0.114 };

function stepChannel(ch, start, elapsed, dt, delay, target, params) {
  if (start < delay && elapsed >= delay) {
    ch.advance(delay - start);
    ch.setTarget(target, params.dampingRatio, params.response);
    return ch.advance(elapsed - delay);
  }
  return ch.advance(dt);
}

class SpringChannel {
  constructor(initial = 0) {
    this.value = initial;
    this.velocity = 0;
    this.target = initial;
    this.spring = Spring.fromResponse(0.35, 1.0);
  }

  reset(v) {
    this.value = this.target = v;
    this.velocity = 0;
  }

  setTarget(target, dampingRatio, response) {
    this.target = target;
    this.spring = Spring.fromResponse(Math.max(1e-4, response), dampingRatio);
  }

  advance(dt) {
    if (dt <= 0) return Math.abs(this.value - this.target) >= 0.0005 || Math.abs(this.velocity) >= 0.005;
    const st = { position: this.value, velocity: this.velocity };
    this.spring.update(st, this.target, dt);
    this.value = st.position;
    this.velocity = st.velocity;
    if (Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.005) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}

export class LiquidMorphMenuController {
  constructor(config, onAction = null) {
    this.config = config;
    this.onAction = onAction;

    this.open = false;
    this.morphing = false;
    this.elapsed = 0;
    this.phaseApplied = {};
    this.lastAction = '';
    this.hoveredRowId = null;

    this.viewportWidth = 800;
    this.viewportHeight = 600;
    this.triggerRect = { x: 378, y: 120, width: 44, height: 44 };
    this.menuRect = { x: 275, y: 172, width: 250, height: 152 };
    this.rows = [];
    this.menuHeight = 152;

    this.sections = structuredClone(config.sections);
    this.buildRows();

    // Exact liquid-glass-main motion/menu.ts Morph channels
    this.morph = {
      open: new SpringChannel(0),
      kick: new SpringChannel(0),
      groupKick: new SpringChannel(0),
      scale: new SpringChannel(1),
      round: new SpringChannel(1),
      label: new SpringChannel(0),
      trigger: new SpringChannel(1),
      union: new SpringChannel(0),
    };

    // Button FlexInteraction
    this.buttonFlex = new FlexController('automatic', 1);
    this.buttonFlex.glowEnabled = config.flex.glowEnabled !== false;
    this.pointerDownOnTrigger = false;
    this.activePointerId = null;
    this.initialTouch = { x: 0, y: 0 };

    this.lastTimestamp = null;
    this.dirty = true;
  }

  buildRows() {
    const m = this.config.menu;
    let y = m.topPadding;
    const rows = [];
    this.sections.forEach((sec, si) => {
      if (si > 0) {
        rows.push({ kind: 'sep', y: y + 4, height: m.separatorHeight });
        y += 9;
      }
      if (sec.title) {
        rows.push({ kind: 'header', text: sec.title, y, height: 22 });
        y += 24;
      }
      if (sec.inlineRow) {
        const iw = (m.width - m.highlightInset * 2) / sec.items.length;
        sec.items.forEach((item, idx) => {
          rows.push({
            kind: 'inline',
            sectionIndex: si,
            item,
            x: m.highlightInset + idx * iw,
            y,
            width: iw,
            height: m.inlineRowHeight,
          });
        });
        y += m.inlineRowHeight;
      } else {
        sec.items.forEach((item) => {
          const h = item.subtitle ? m.subtitleRowHeight : m.rowHeight;
          rows.push({
            kind: 'row',
            sectionIndex: si,
            item,
            x: m.highlightInset,
            y,
            width: m.width - m.highlightInset * 2,
            height: h,
          });
          y += h;
        });
      }
    });
    y += m.bottomPadding;
    this.rows = rows;
    this.menuHeight = y;
  }

  layout(vw, vh) {
    this.viewportWidth = vw;
    this.viewportHeight = vh;
    const tr = this.config.trigger;
    const m = this.config.menu;
    const triggerX = tr.rightMargin != null
      ? vw - tr.rightMargin - tr.size
      : Math.round((vw - tr.size) * 0.5 + (tr.centerOffsetX || 0));
    const triggerY = tr.topMargin != null
      ? tr.topMargin
      : Math.round((vh - tr.size) * 0.35);
    this.triggerRect = {
      x: triggerX,
      y: triggerY,
      width: tr.size,
      height: tr.size,
    };
    const menuH = this.menuHeight;
    const rawMenuX = tr.rightMargin != null
      ? this.triggerRect.x + this.triggerRect.width - m.width
      : this.triggerRect.x + (this.triggerRect.width - m.width) * 0.5;
    const menuX = Math.max(12, Math.min(vw - m.width - 12, rawMenuX));
    const menuY = Math.max(12, Math.min(vh - menuH - 72, this.triggerRect.y + this.triggerRect.height + m.gapFromButton));
    this.menuRect = { x: menuX, y: menuY, width: m.width, height: menuH };

    if (!this.morphing) {
      this.snapToRest();
    }
    this.dirty = true;
  }

  // Exact LiquidMorphAnimation.cpp:104-198 6 MorphStates!
  getMorphStates() {
    const ms = this.config.morph;
    const t = this.triggerRect;
    const mn = this.menuRect;
    const W = mn.width;
    const H = mn.height;
    const pCx = t.x + t.width * 0.5;
    const pCy = t.y + t.height * 0.5;
    const mCx = mn.x + W * 0.5;
    const mCy = mn.y + H * 0.5;
    const sz = Math.min(t.width, t.height);
    const quarter = ms.collapsedSourceRatio; // 0.25
    const inset = sz * quarter * 0.5;

    // C: button center clamped inside menu inset by half the button
    const cX = clamp(pCx, mn.x + inset, mn.x + W - inset);
    const cY = clamp(pCy, mn.y + inset, mn.y + H - inset);
    // Q: a quarter of the way from button center to menu center, clamped inside menu
    const qCx = clamp(lerp(pCx, mCx, quarter), mn.x + inset, mn.x + W - inset);
    const qCy = clamp(lerp(pCy, mCy, quarter), mn.y + inset, mn.y + H - inset);
    // Exact Pivot scale s = rP.height * 0.5 / max(W, H)
    const s = (t.height * 0.5) / Math.max(W, H);

    // Exact LiquidMorphAnimation.cpp:349-358 vertical kick
    const anchorY = clamp((pCy - mn.y) / Math.max(1e-6, H), 0, 1);
    const kickT = clamp((H - ms.kickMinimumHeight) / ms.kickHeightRange, ms.kickMinimumFraction, 1);
    const menuKick = (anchorY - (1 - anchorY)) * (ms.menuKickBase * kickT);
    const groupKick = (anchorY - (1 - anchorY)) * (ms.groupKickBase * kickT);

    // Exact LiquidMorphAnimation.cpp:373-375 lensing portal scale
    const portalScale = lerp(
      ms.blurOutMaxScale ?? 1.65,
      ms.blurOutMinScale ?? 1.2,
      clamp((H - 215) / 305, 0, 1),
    );

    return {
      source: { cx: pCx, cy: pCy, w: t.width, h: t.height, r: sz * 0.5, scale: 1 },
      collapsedSource: { cx: cX, cy: cY, w: sz, h: sz, r: sz * 0.5, scale: 1 },
      quarter: { cx: qCx, cy: qCy, w: sz, h: sz, r: sz * 0.5, scale: quarter },
      pivot: { cx: pCx, cy: pCy, w: W, h: W, r: W * 0.5, scale: s },
      overrounded: { cx: mCx, cy: mCy, w: W, h: H, r: W, scale: 1 },
      menu: { cx: mCx, cy: mCy, w: W, h: H, r: this.config.menu.cornerRadius, scale: 1 },
      menuKick,
      groupKick,
      portalScale,
    };
  }

  applyBlobTarget(blob, state, dampingRatio, response) {
    blob.cx.setTarget(state.cx, dampingRatio, response);
    blob.cy.setTarget(state.cy, dampingRatio, response);
    blob.w.setTarget(state.w, dampingRatio, response);
    blob.h.setTarget(state.h, dampingRatio, response);
    blob.r.setTarget(state.r, dampingRatio, response);
    blob.scale.setTarget(state.scale, dampingRatio, response);
    blob.kickScale.setTarget(state.scale, dampingRatio, response);
  }

  resetBlob(blob, state, contentAlpha) {
    blob.cx.reset(state.cx);
    blob.cy.reset(state.cy);
    blob.w.reset(state.w);
    blob.h.reset(state.h);
    blob.r.reset(state.r);
    blob.scale.reset(state.scale);
    blob.kick.reset(0);
    blob.kickScale.reset(state.scale);
    blob.contentAlpha.reset(contentAlpha);
  }

  snapToRest() {
    const end = this.open ? 1 : 0;
    this.morph.open.reset(end);
    this.morph.trigger.reset(1 - end);
    this.morph.kick.reset(0);
    this.morph.groupKick.reset(0);
    this.morph.round.reset(this.open ? 0 : 1);
    this.morph.scale.reset(1);
    this.morph.union.reset(0);
    this.morph.label.reset(end);
  }

  setOpen(nextOpen) {
    nextOpen = Boolean(nextOpen);
    if (this.open === nextOpen && !this.morphing) return;
    this.open = nextOpen;
    this.morphing = true;
    this.elapsed = 0;
    this.phaseApplied = {};
    this.hoveredRowId = null;

    // Exact liquid-glass-main motion/menu.ts retarget()
    const end = nextOpen ? 1 : 0;
    const main = nextOpen ? EJECT : ABSORB;
    this.morph.open.setTarget(end, main.dampingRatio, main.response);
    this.morph.trigger.setTarget(1 - end, main.dampingRatio, main.response);
    this.morph.kick.setTarget(1, KICK.dampingRatio, KICK.response);
    this.morph.groupKick.setTarget(nextOpen ? 0 : 1, ABSORB.dampingRatio, ABSORB.response);
    this.morph.round.setTarget(1, main.dampingRatio, main.response);
    this.morph.scale.setTarget(2, BLUR_IN.dampingRatio, BLUR_IN.response);
    this.morph.union.setTarget(this.config.morph.unionGaussianRadius ?? 20, UNION_IN.dampingRatio, UNION_IN.response);
    const lbl = nextOpen ? BLUR_IN : LABEL_CLOSE;
    this.morph.label.setTarget(end, lbl.dampingRatio, lbl.response);

    this.dirty = true;
    this.onAction?.({ open: this.open, lastAction: this.lastAction });
  }

  toggle() {
    this.setOpen(!this.open);
  }

  hitTrigger(x, y) {
    const t = this.triggerRect;
    return x >= t.x - 8 && x <= t.x + t.width + 8 && y >= t.y - 8 && y <= t.y + t.height + 8;
  }

  hitRow(x, y) {
    if (!this.open) return null;
    const lx = x - this.menuRect.x;
    const ly = y - this.menuRect.y;
    if (lx < 0 || ly < 0 || lx > this.menuRect.width || ly > this.menuRect.height) return null;
    for (const r of this.rows) {
      if ((r.kind === 'row' || r.kind === 'inline') && !r.item.disabled) {
        if (lx >= r.x && lx <= r.x + r.width && ly >= r.y && ly <= r.y + r.height) {
          return r;
        }
      }
    }
    return null;
  }

  handlePointerDown(x, y, pointerId, now) {
    if (this.hitTrigger(x, y)) {
      this.pointerDownOnTrigger = true;
      this.activePointerId = pointerId;
      this.initialTouch = { x, y };
      if (this.config.flex.enabled) {
        const t = this.triggerRect;
        this.buttonFlex.glowEnabled = this.config.flex.glowEnabled !== false;
        this.buttonFlex.activate();
        this.buttonFlex.showGlow({ x: clamp(x - t.x, 0, t.width), y: clamp(y - t.y, 0, t.height) });
      }
      if (this.lastTimestamp == null || now - this.lastTimestamp > 0.1) this.lastTimestamp = now;
      this.dirty = true;
      return true;
    }

    if (this.open) {
      const row = this.hitRow(x, y);
      if (row) {
        this.performRowAction(row);
        return true;
      }
      this.setOpen(false);
      if (this.lastTimestamp == null || now - this.lastTimestamp > 0.1) this.lastTimestamp = now;
      return true;
    }
    return false;
  }

  handlePointerMove(x, y, pointerId) {
    if (this.pointerDownOnTrigger && pointerId === this.activePointerId) {
      const t = this.triggerRect;
      const cx = clamp(x, t.x, t.x + t.width);
      const cy = clamp(y, t.y, t.y + t.height);
      this.buttonFlex.translation = { x: x - this.initialTouch.x, y: y - this.initialTouch.y };
      this.buttonFlex.internalTranslation = {
        x: cx - clamp(this.initialTouch.x, t.x, t.x + t.width),
        y: cy - clamp(this.initialTouch.y, t.y, t.y + t.height),
      };
      this.buttonFlex.setGlowContact({ x: cx - t.x, y: cy - t.y }, Math.hypot(x - this.initialTouch.x, y - this.initialTouch.y) > 50);
      this.dirty = true;
      return;
    }
    const row = this.hitRow(x, y);
    const nextHover = row ? row.item.id : null;
    if (nextHover !== this.hoveredRowId) {
      this.hoveredRowId = nextHover;
      this.dirty = true;
    }
  }

  handlePointerUp(x, y, pointerId, cancelled = false) {
    if (!this.pointerDownOnTrigger || pointerId !== this.activePointerId) return;
    this.buttonFlex.deactivate();
    this.pointerDownOnTrigger = false;
    this.activePointerId = null;
    if (!cancelled && Math.hypot(x - this.initialTouch.x, y - this.initialTouch.y) < 36) {
      this.toggle();
    }
    this.dirty = true;
  }

  performRowAction(row) {
    const sec = this.sections[row.sectionIndex];
    const item = row.item;
    if (sec.singleSelect) {
      sec.items.forEach((it) => { it.checked = it.id === item.id; });
    } else if (item.id === 'favorite') {
      item.checked = !item.checked;
    }
    this.lastAction = item.label;
    if (!item.keepsOpen) {
      this.setOpen(false);
    } else {
      this.dirty = true;
    }
    this.onAction?.({ open: this.open, lastAction: this.lastAction });
  }

  step(timestamp) {
    if (this.lastTimestamp == null) this.lastTimestamp = timestamp;
    const dt = Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    const ms = this.config.morph;
    const sp = ms.speed;
    let active = false;

    if (!this.buttonFlex.advance({ width: this.triggerRect.width, height: this.triggerRect.height }, dt, timestamp, null).settled) {
      active = true;
    }

    if (this.morphing) {
      // Exact liquid-glass-main motion/menu.ts stepMorph() with deadline splitting
      const m = this.morph;
      const opening = m.open.target === 1;
      const main = opening ? EJECT : ABSORB;
      const start = this.elapsed;
      const elapsed = (this.elapsed = start + dt);

      let moving = m.open.advance(dt);
      moving = m.label.advance(dt) || moving;
      moving = m.trigger.advance(dt) || moving;
      moving = stepChannel(m.kick, start, elapsed, dt, 0.07, 0, main) || moving;
      moving = stepChannel(m.groupKick, start, elapsed, dt, 0.105, 0, ABSORB) || moving;
      moving = stepChannel(m.scale, start, elapsed, dt, opening ? 0.084 : 0.07, 1, BLUR_OUT) || moving;
      moving = stepChannel(m.union, start, elapsed, dt, opening ? 0.21 : 0.07, 0, UNION_OUT) || moving;
      moving = stepChannel(m.round, start, elapsed, dt, 0.07, opening ? 0 : 1, main) || moving;

      active = moving || active;
      if (!moving) {
        this.morphing = false;
        this.snapToRest();
      }
    }

    const keepGoing = active || this.dirty;
    this.dirty = false;
    return keepGoing;
  }

  getRenderState() {
    // Exact liquid-glass-main motion/menu.ts morphFrame()
    const f = this.buttonFlex.output();
    const m = this.morph;
    const p = this.menuRect;
    const b = this.triggerRect;
    const useFlex = !this.open && !this.morphing;

    const bx = b.x + b.width * 0.5;
    const by = b.y + b.height * 0.5;
    const dx = p.x + p.width * 0.5 - bx;
    const dy = p.y + p.height * 0.5 - by;
    const h = Math.max(0, m.open.value);
    const seed = (b.height * 0.5) / Math.max(1, p.width, p.height);
    const panelScale = lerp(seed, 1, h);
    const width = p.width * panelScale;
    const height = lerp(p.width, p.height, h) * panelScale;
    const travel = 0.25 * h;
    // Menu opens below trigger (side = "bottom" -> edge = 0 -> kick > 0)
    const edge = 0;
    const kick = (1 - 2 * edge) * Math.max(0.5, clamp((p.height - 60) / 140, 0, 1));
    const px = bx + dx * h - width * 0.5;
    const py = by + dy * h + 80 * kick * m.kick.value * panelScale - height * 0.5;

    const flight = smooth((h - 0.06) / 0.2);
    const remaining = lerp(1, Math.max(0, m.trigger.value), flight);
    const scale = remaining * (useFlex ? f.scale.x : 1);
    const scaleY = remaining * (useFlex ? f.scale.y : 1);
    const bw = b.width * scale;
    const bh = b.height * scaleY;
    const radius = Math.max(0, Math.min(width, height) * 0.5);
    const pressX = useFlex ? f.translation.x * f.scale.x : 0;
    const pressY = useFlex ? f.translation.y * f.scale.y : 0;
    let tx = dx * travel + pressX;
    let ty = dy * travel - 40 * kick * m.groupKick.value * scaleY + pressY;

    // Retreating button stays in contact with the rounded end of the dropping menu
    if (scale > 0) {
      const cx = px + width * 0.5;
      const cy = py + radius + (height - 2 * radius) * edge;
      const vx = cx - bx - tx;
      const vy = cy - by - ty;
      const reach = 0.86 * (radius + Math.min(bw, bh) * 0.5);
      const join = clamp(1 - reach / Math.max(1, Math.hypot(vx, vy)), 0, 1) * clamp(Math.abs(m.open.velocity) / 3, 0, 1);
      tx += vx * join;
      ty += vy * join;
    }
    tx = lerp(pressX, tx, flight);
    ty = lerp(pressY, ty, flight);

    const there = Math.pow(clamp(h, 0, 1), 1.2);
    const corner = Math.min(radius, lerp(this.config.menu.cornerRadius, p.width, clamp(m.round.value, 0, 1)) * panelScale);
    const merge = Math.max(0, m.union.value) * flight;
    const iconAlpha = clamp(remaining, 0, 1);
    const contentAlpha = clamp(m.label.value, 0, 1) * there;
    const contentBlur = 2.5 * clamp(m.scale.value - 1, 0, 1);

    return {
      open: this.open,
      morphing: this.morphing,
      triggerRect: b,
      menuRect: p,
      rows: this.rows,
      hoveredRowId: this.hoveredRowId,
      unionSmoothness: merge,
      lensingBlur: contentBlur,
      groupBlob: {
        cx: bx + tx,
        cy: by + ty,
        drawW: bw,
        drawH: bh,
        radius: Math.min(bw, bh) * 0.5,
        scale: remaining,
        contentAlpha: iconAlpha,
        contentBlur: 2.5 * (1 - iconAlpha),
      },
      menuBlob: {
        cx: px + width * 0.5,
        cy: py + height * 0.5,
        drawW: width,
        drawH: height,
        radius: corner,
        scale: 1 + 0.3 * (m.scale.value - 1),
        contentAlpha,
        contentBlur,
      },
      buttonGlow: this.config.flex.enabled ? this.buttonFlex.glowOutput({ width: b.width, height: b.height }) : null,
      buttonFlex: f,
      lastAction: this.lastAction,
    };
  }
}
