/**
 * 1:1 port of UiUi SegmentedControl.cpp + SegmentView.cpp:
 *  - Exact 32 pt pill track + 2 pt inset resting indicator
 *  - Exact drag-to-slide LiquidLens (Large) with outset (+24 w, +16 h) on lift
 *  - Exact rubberband past physically first/last segment center (limit 12, coeff 0.55)
 *  - Exact center/width spring retargeting (0.4 tap / 0.2 drag / 0.85 damping)
 *  - Exact unselected segment dim on press (0.4 dark / 0.2 light over 0.47 s)
 *  - Switch cleanly between Titles bar and Images bar (plus Equal / By Content)
 */

import { Spring } from '../core/math/spring.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rubberband(offset, limit = 12, coeff = 0.55) {
  if (offset === 0) return 0;
  const s = Math.sign(offset);
  const a = Math.abs(offset);
  return s * (1 - 1 / ((a / limit) * coeff + 1)) * limit;
}

class IndicatorChannel {
  constructor(initial = 0, response = 0.4, dampingRatio = 0.85) {
    this.value = initial;
    this.velocity = 0;
    this.target = initial;
    this.response = response;
    this.dampingRatio = dampingRatio;
  }

  snap(next) {
    this.value = this.target = next;
    this.velocity = 0;
  }

  animate(next, response, dampingRatio) {
    this.target = next;
    this.response = Math.max(1e-4, response);
    this.dampingRatio = dampingRatio;
  }

  isSettled() {
    return Math.abs(this.value - this.target) < 0.001 && Math.abs(this.velocity) < 0.001;
  }

  advance(dt) {
    if (this.isSettled()) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    const st = { position: this.value, velocity: this.velocity };
    Spring.fromResponse(this.response, this.dampingRatio).update(st, this.target, dt);
    this.value = st.position;
    this.velocity = st.velocity;
    if (this.isSettled()) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}

export class SegmentedControlController {
  constructor(config, onChange = null) {
    this.config = config;
    this.onChange = onChange;

    this.measureCanvas = document.createElement('canvas');
    this.measureCtx = this.measureCanvas.getContext('2d');

    this.viewportWidth = 800;
    this.viewportHeight = 400;
    this.controlRect = { x: 100, y: 180, width: 440, height: 32 };
    this.frames = [];
    this.segments = [];

    this.selectedIndex = 0;
    this.highlightedIndex = null;
    this.initiallyDraggedIndex = null;
    this.draggedOffset = 0;
    this.tracking = false;
    this.draggingLens = false;
    this.activePointerId = null;
    this.lastPointerX = 0;
    this.hoveredIndex = null;
    this.tapLiftRemaining = 0;

    this.centerX = new IndicatorChannel(0, config.springs.centerResponse, config.springs.centerDampingRatio);
    this.width = new IndicatorChannel(100, config.springs.centerResponse, config.springs.centerDampingRatio);
    this.height = new IndicatorChannel(28, config.springs.centerResponse, config.springs.centerDampingRatio);
    this.lift = new IndicatorChannel(0, config.springs.liftDuration, 0.85);
    this.dimAlphas = [];

    this.lastTimestamp = null;
    this.dirty = true;

    this.loadMode(config.mode || 'titles', false);
  }

  loadMode(mode, animate = false) {
    this.config.mode = mode === 'images' ? 'images' : 'titles';
    const bar = this.config.bars[this.config.mode];
    this.segments = bar.segments.map((s) => ({ ...s }));
    this.selectedIndex = clamp(bar.selectedIndex || 0, 0, Math.max(0, this.segments.length - 1));
    this.highlightedIndex = null;
    this.initiallyDraggedIndex = null;
    this.draggingLens = false;
    this.tracking = false;
    this.tapLiftRemaining = 0;
    this.dimAlphas = this.segments.map(() => 1.0);
    this.computeFrames();
    this.syncIndicator(animate, true);
    this.dirty = true;
    this.onChange?.(this.getSelectionInfo());
  }

  naturalWidth(seg) {
    const t = this.config.typography;
    if (seg.icon) return Math.max(32, t.iconSize + 18);
    if (!seg.title) return 32;
    this.measureCtx.font = `${t.weightSelected} ${t.fontSize}px ${t.fontFamily}`;
    return Math.max(32, Math.ceil(this.measureCtx.measureText(seg.title).width) + 18);
  }

  computeFrames() {
    const c = this.config.control;
    const sc = c.previewScale || 1;
    const maxW = Math.max(240, this.viewportWidth - 48);
    const w = Math.min(maxW, Math.round(c.width * sc));
    const h = Math.round(c.height * sc);
    this.controlRect = {
      x: Math.round((this.viewportWidth - w) * 0.5),
      y: Math.round((this.viewportHeight - h) * 0.5),
      width: w,
      height: h,
    };

    const count = this.segments.length;
    if (count === 0) { this.frames = []; return; }

    const naturals = this.segments.map((s) => this.naturalWidth(s) * sc);
    const idealSum = naturals.reduce((a, b) => a + b, 0);
    const ratio = idealSum > 0 ? w / idealSum : 1;
    const equal = w / count;

    this.frames = [];
    let x = 0;
    let carry = 0;
    for (let i = 0; i < count; i++) {
      const last = i + 1 === count;
      let sw;
      if (c.byContent) {
        const raw = ratio * naturals[i];
        sw = last ? w - x : Math.floor(raw);
      } else {
        sw = last ? w - x : Math.floor(equal + carry);
        carry = equal - sw;
      }
      this.frames.push({ x, y: 0, width: Math.max(0, sw), height: h });
      x += sw;
    }
  }

  layout(vw, vh) {
    this.viewportWidth = vw;
    this.viewportHeight = vh;
    this.computeFrames();
    this.syncIndicator(false, true);
    this.dirty = true;
  }

  setByContent(enabled) {
    this.config.control.byContent = Boolean(enabled);
    this.computeFrames();
    this.syncIndicator(true, false);
    this.dirty = true;
  }

  closestSegment(localX, localY) {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.frames.length; i++) {
      const r = this.frames[i];
      if (localX >= r.x && localX < r.x + r.width && localY >= r.y && localY < r.y + r.height) {
        return i;
      }
      const dx = Math.max(r.x - localX, 0, localX - (r.x + r.width));
      const dy = Math.max(r.y - localY, 0, localY - (r.y + r.height));
      const d = Math.hypot(dx, dy);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    return best;
  }

  pointInControl(x, y, pad = 10) {
    const r = this.controlRect;
    return x >= r.x - pad && x <= r.x + r.width + pad && y >= r.y - pad && y <= r.y + r.height + pad;
  }

  pointMostlyInside(localX, localY) {
    const m = (this.config.control.mostlyInsideMargin || 70) * (this.config.control.previewScale || 1);
    return localX >= -m && localX < this.controlRect.width + m &&
           localY >= -m && localY < this.controlRect.height + m;
  }

  syncIndicator(animate, snap = false) {
    const idx = (this.draggingLens && this.highlightedIndex != null) ? this.highlightedIndex : this.selectedIndex;
    const frame = this.frames[idx];
    if (!frame) return;

    const c = this.config.control;
    const sp = this.config.springs;
    const sc = c.previewScale || 1;
    const inset = c.indicatorInset * sc;
    const lifted = this.draggingLens || this.tapLiftRemaining > 0;

    let cx = frame.x + frame.width * 0.5;
    if (this.draggingLens && this.initiallyDraggedIndex != null && this.frames[this.initiallyDraggedIndex]) {
      const init = this.frames[this.initiallyDraggedIndex];
      const dragged = init.x + init.width * 0.5 + this.draggedOffset;
      const first = this.frames[0];
      const last = this.frames[this.frames.length - 1];
      const firstCx = first.x + first.width * 0.5;
      const lastCx = last.x + last.width * 0.5;
      const limit = sp.rubberbandLimit * sc;
      if (dragged < firstCx) {
        cx = firstCx + rubberband(dragged - firstCx, limit, sp.rubberbandCoeff);
      } else if (dragged > lastCx) {
        cx = lastCx + rubberband(dragged - lastCx, limit, sp.rubberbandCoeff);
      } else {
        cx = dragged;
      }
    }

    const restW = Math.max(0, frame.width - inset * 2);
    const restH = Math.max(0, frame.height - inset * 2);
    const targetW = lifted ? restW + c.liftedOutsetX * 2 * sc : restW;
    const targetH = lifted ? restH + c.liftedOutsetY * 2 * sc : restH;
    const targetLift = lifted ? 1 : 0;

    if (snap || !animate) {
      this.centerX.snap(cx);
      this.width.snap(targetW);
      this.height.snap(targetH);
      this.lift.snap(targetLift);
      return;
    }

    const cResp = this.draggingLens ? sp.draggedCenterResponse : sp.centerResponse;
    this.centerX.animate(cx, cResp, sp.centerDampingRatio);
    if (this.draggingLens && lifted) {
      this.width.animate(targetW, sp.draggedWidthResponse, sp.draggedWidthDamping);
      this.height.animate(targetH, sp.liftDuration, 1 - sp.liftBounce);
    } else if (lifted) {
      this.width.animate(targetW, sp.liftDuration, 1 - sp.liftBounce);
      this.height.animate(targetH, sp.liftDuration, 1 - sp.liftBounce);
    } else {
      this.width.animate(targetW, sp.dropDuration, 1 - sp.dropBounce);
      this.height.animate(targetH, sp.dropDuration, 1 - sp.dropBounce);
    }
    this.lift.animate(targetLift, lifted ? sp.liftDuration : sp.dropDuration, lifted ? 1 - sp.liftBounce : 1 - sp.dropBounce);
  }

  getSelectionInfo() {
    const seg = this.segments[this.selectedIndex];
    return {
      mode: this.config.mode,
      index: this.selectedIndex,
      label: seg ? (seg.title || seg.label || seg.id) : '',
    };
  }

  handlePointerDown(x, y, pointerId, now) {
    if (!this.pointInControl(x, y, 14)) return false;
    const lx = x - this.controlRect.x;
    const ly = y - this.controlRect.y;
    const idx = this.closestSegment(lx, ly);
    if (idx == null) return false;

    this.tracking = true;
    this.activePointerId = pointerId;
    this.lastPointerX = lx;
    this.highlightedIndex = idx;
    this.draggingLens = (idx === this.selectedIndex);
    this.initiallyDraggedIndex = this.draggingLens ? idx : null;
    this.draggedOffset = 0;
    this.tapLiftRemaining = 0;
    if (this.lastTimestamp == null || now - this.lastTimestamp > 0.1) this.lastTimestamp = now;

    this.syncIndicator(true, false);
    this.dirty = true;
    return true;
  }

  handlePointerMove(x, y, pointerId) {
    const lx = x - this.controlRect.x;
    const ly = y - this.controlRect.y;
    if (!this.tracking || pointerId !== this.activePointerId) {
      const nextHover = this.pointInControl(x, y, 4) ? this.closestSegment(lx, ly) : null;
      if (nextHover !== this.hoveredIndex) {
        this.hoveredIndex = nextHover;
        this.dirty = true;
      }
      return;
    }

    if (this.initiallyDraggedIndex != null) {
      this.draggedOffset += lx - this.lastPointerX;
    }
    this.lastPointerX = lx;

    if (this.draggingLens || this.pointMostlyInside(lx, ly)) {
      const idx = this.closestSegment(lx, ly);
      if (idx != null) this.highlightedIndex = idx;
    } else {
      this.highlightedIndex = null;
    }
    this.syncIndicator(true, false);
    this.dirty = true;
  }

  handlePointerUp(x, y, pointerId, cancelled = false) {
    if (!this.tracking || pointerId !== this.activePointerId) return;
    const lx = x - this.controlRect.x;
    const ly = y - this.controlRect.y;
    const wasDragged = this.draggingLens;
    const prevSelected = this.selectedIndex;

    this.tracking = false;
    this.draggingLens = false;
    this.initiallyDraggedIndex = null;
    this.draggedOffset = 0;
    this.activePointerId = null;

    if (!cancelled && (wasDragged || this.pointMostlyInside(lx, ly)) && this.highlightedIndex != null) {
      this.selectedIndex = this.highlightedIndex;
      this.config.bars[this.config.mode].selectedIndex = this.selectedIndex;
      if (this.selectedIndex !== prevSelected && !wasDragged) {
        // SegmentedControl.cpp:761: brief lift-and-lower hang time when tapping a different segment
        this.tapLiftRemaining = 0.14;
      }
      if (this.selectedIndex !== prevSelected) {
        this.onChange?.(this.getSelectionInfo());
      }
    }
    this.highlightedIndex = null;
    this.syncIndicator(true, false);
    this.dirty = true;
  }

  step(timestamp) {
    if (this.lastTimestamp == null) this.lastTimestamp = timestamp;
    const dt = Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    let active = false;
    if (this.tapLiftRemaining > 0) {
      this.tapLiftRemaining = Math.max(0, this.tapLiftRemaining - dt);
      active = true;
      if (this.tapLiftRemaining === 0) {
        this.syncIndicator(true, false);
      }
    }

    active = this.centerX.advance(dt) || active;
    active = this.width.advance(dt) || active;
    active = this.height.advance(dt) || active;
    active = this.lift.advance(dt) || active;

    // Exact unselected segment dim fade (0.4 dark / 0.2 light)
    const dimFloor = this.config.theme === 'dark' ? this.config.colors.dimAlphaDark : this.config.colors.dimAlphaLight;
    const dimRate = dt / Math.max(0.05, this.config.springs.dimDuration * 0.45);
    for (let i = 0; i < this.segments.length; i++) {
      const dims = this.tracking && !this.draggingLens && i === this.highlightedIndex && i !== this.selectedIndex;
      const target = dims ? dimFloor : 1.0;
      const prev = this.dimAlphas[i] ?? 1.0;
      if (Math.abs(prev - target) > 0.002) {
        this.dimAlphas[i] = prev + (target - prev) * Math.min(1, dimRate);
        active = true;
      } else {
        this.dimAlphas[i] = target;
      }
    }

    const keepGoing = active || this.dirty;
    this.dirty = false;
    return keepGoing;
  }

  getRenderState() {
    const r = this.controlRect;
    const liftVal = clamp(this.lift.value, 0, 1);
    const activeIdx = (this.draggingLens && this.highlightedIndex != null) ? this.highlightedIndex : this.selectedIndex;
    return {
      controlRect: r,
      frames: this.frames,
      segments: this.segments,
      selectedIndex: this.selectedIndex,
      activeIndex: activeIdx,
      hoveredIndex: this.hoveredIndex,
      dimAlphas: this.dimAlphas,
      indicator: {
        cx: r.x + this.centerX.value,
        cy: r.y + r.height * 0.5,
        width: this.width.value,
        height: this.height.value,
        radius: Math.min(this.width.value, this.height.value) * 0.5,
        lift: liftVal,
      },
    };
  }
}
