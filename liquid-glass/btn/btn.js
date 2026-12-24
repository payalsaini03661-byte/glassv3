/**
 * 1:1 morphing Liquid Glass Buttons controller (btn/):
 *  1. 'spinner' (Continue): capsule -> exact 44x44 circle + 8-spoke ActivityIndicatorView
 *  2. 'swap'    (Save <-> Saving): exact NavigationBar.cpp match transition:
 *               ScalePulse + geometry Spring(0.416, 0.25) + TranslationKick +
 *               appearance opacity/blur crossfade (blur = 10 * amount, combined with
 *               pulseBlur via sqrt(p^2 + a^2) per ContentView.cpp:222)
 *  3. 'split'   (Download): morphs into circular spinner AND splits out a companion
 *               ✕ cancel circle via PlatterContainerView sdfUnion(12 pt) + TranslationKick,
 *               then merges back into ✓ Done -> Download
 */

import { Spring } from '../core/math/spring.js';
import { FlexController } from '../core/math/flex.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Exact ActivityIndicatorView.cpp:40-55 clockwise spoke unit vectors starting at 9 o'clock
const INV_SQRT2 = Math.SQRT2 * 0.5;
export const SPINNER_DIRECTIONS = [
  [-1.0, 0.0],
  [-INV_SQRT2, -INV_SQRT2],
  [0.0, -1.0],
  [INV_SQRT2, -INV_SQRT2],
  [1.0, 0.0],
  [INV_SQRT2, INV_SQRT2],
  [0.0, 1.0],
  [-INV_SQRT2, INV_SQRT2],
];

function stepScalar(sv, spring, dt) {
  const st = { position: sv.value, velocity: sv.velocity };
  spring.update(st, sv.target, dt);
  sv.value = st.position;
  sv.velocity = st.velocity;
  if (Math.abs(sv.value - sv.target) < 0.0001 && Math.abs(sv.velocity) < 0.001) {
    sv.value = sv.target;
    sv.velocity = 0;
    return false;
  }
  return true;
}

// Exact ScalePulse.h
export class ScalePulse {
  constructor() {
    this.reset();
  }

  reset() {
    const base = Math.sqrt(1.2);
    const inv = 1 / base;
    this.blur = { value: 0, velocity: 0, target: 0 };
    this.transforms = [
      [{ value: base, velocity: 0, target: base }, { value: base, velocity: 0, target: base }],
      [{ value: inv, velocity: 0, target: inv }, { value: inv, velocity: 0, target: inv }],
    ];
    this.springs = [
      [Spring.fromDurationBounce(0.292, 0.5), Spring.fromDurationBounce(0.292, 0.5)],
      [Spring.fromDurationBounce(0.416, 0.5), Spring.fromDurationBounce(0.416, 0.416)],
    ];
    this.growing = 0;
    this.elapsed = 0;
    this.active = false;
  }

  start(blurContent = true) {
    this.growing = 1 - this.growing;
    this.elapsed = 0;
    this.active = true;
    this.blur.target = blurContent ? 10 : 0;
    const base = Math.sqrt(1.2);
    for (let axis = 0; axis < 2; axis++) {
      this.transforms[this.growing][axis].target = base;
      this.springs[this.growing][axis] = Spring.fromDurationBounce(0.292, 0.5);
    }
  }

  advance(delta) {
    if (!this.active) return false;
    const prev = this.elapsed;
    this.elapsed += Math.max(0, delta);
    let pending = false;
    const base = Math.sqrt(1.2);
    for (let axis = 0; axis < 2; axis++) {
      pending = stepScalar(this.transforms[this.growing][axis], this.springs[this.growing][axis], delta) || pending;
      const delay = axis === 0 ? 0.142 : 0.113;
      const ret = this.transforms[1 - this.growing][axis];
      const sp = Spring.fromDurationBounce(0.416, axis === 0 ? 0.5 : 0.416);
      const before = Math.max(0, Math.min(this.elapsed, delay) - prev);
      if (before > 0) stepScalar(ret, this.springs[1 - this.growing][axis], before);
      if (this.elapsed >= delay) {
        this.springs[1 - this.growing][axis] = sp;
        ret.target = 1 / base;
        pending = stepScalar(ret, sp, this.elapsed - Math.max(prev, delay)) || pending;
      } else {
        pending = true;
      }
    }
    const blurSpring = Spring.fromDurationBounce(0.416, 0.25);
    const beforeBlur = Math.max(0, Math.min(this.elapsed, 0.142) - prev);
    if (beforeBlur > 0) stepScalar(this.blur, blurSpring, beforeBlur);
    if (this.elapsed >= 0.142) {
      this.blur.target = 0;
      pending = stepScalar(this.blur, blurSpring, this.elapsed - Math.max(prev, 0.142)) || pending;
    } else {
      pending = true;
    }
    this.active = pending;
    return pending;
  }

  scale(axis, length) {
    if (!this.active) return 1;
    const base = Math.sqrt(1.2);
    const inv = 1 / base;
    const m = length > 0 ? Math.min(base, Math.sqrt((length + 16) / length)) : base;
    let out = 1;
    for (let i = 0; i < 2; i++) {
      const prog = (this.transforms[i][axis].value - inv) / (base - inv);
      out *= 1 / m + prog * (m - 1 / m);
    }
    return out;
  }

  blurRadius() {
    return Math.max(0, this.blur.value);
  }
}

// Exact TranslationKick.h
export class TranslationKick {
  constructor() {
    this.reset();
  }

  reset() {
    this.offsets = [];
    this.x = { value: 0, velocity: 0, target: 0 };
    this.y = { value: 0, velocity: 0, target: 0 };
    this.elapsed = 0;
    this.active = false;
  }

  start(offset) {
    this.offsets.push({ x: offset.x, y: offset.y });
    this.elapsed = 0;
    this.active = true;
  }

  kickDistance() {
    if (!this.offsets.length) return { x: 0, y: 0 };
    let sx = 0;
    let sy = 0;
    for (const o of this.offsets) { sx += o.x; sy += o.y; }
    const n = this.offsets.length;
    return { x: sx / n / 6, y: sy / n / 6 };
  }

  advance(delta) {
    if (!this.active) return false;
    const prev = this.elapsed;
    this.elapsed += Math.max(0, delta);
    const dist = this.kickDistance();
    const offsetSpring = Spring.fromDurationBounce(0.25, 0);
    const returnSpring = Spring.fromDurationBounce(0.5, 0.166);
    const offsetDelay = 0.05;
    const returnDelay = 0.15;
    let pending = this.elapsed < returnDelay;

    const run = (from, to, spring, tx, ty) => {
      const step = Math.max(0, Math.min(this.elapsed, to) - Math.max(prev, from));
      this.x.target = tx;
      this.y.target = ty;
      if (step > 0) {
        stepScalar(this.x, spring, step);
        stepScalar(this.y, spring, step);
      }
    };

    run(offsetDelay, returnDelay, offsetSpring, dist.x, dist.y);
    if (this.elapsed >= returnDelay) {
      run(returnDelay, this.elapsed, returnSpring, 0, 0);
      pending = Math.abs(this.x.value) >= 0.0001 || Math.abs(this.x.velocity) >= 0.001 ||
                Math.abs(this.y.value) >= 0.0001 || Math.abs(this.y.velocity) >= 0.001;
    }
    if (!pending) this.reset();
    return pending;
  }

  translation() {
    return { x: this.x.value, y: this.y.value };
  }
}

export class MorphButtonsController {
  constructor(config, onStateChange = null) {
    this.config = config;
    this.onStateChange = onStateChange;

    this.measureCanvas = document.createElement('canvas');
    this.measureCtx = this.measureCanvas.getContext('2d');

    this.viewportWidth = 800;
    this.viewportHeight = 400;
    this.activeId = null;
    this.activeTarget = 'main'; // 'main' | 'cancel'
    this.activePointerId = null;
    this.initialTouch = { x: 0, y: 0 };
    this.lastTimestamp = null;
    this.dirty = true;

    this.items = config.buttons.map((spec) => {
      const idleW = this.measureButtonWidth(spec.label, spec);
      const altW = spec.altLabel ? this.measureButtonWidth(spec.altLabel, spec) : idleW;
      const doneW = spec.doneLabel ? this.measureButtonWidth(`✓ ${spec.doneLabel}`, spec) : idleW;
      const flex = new FlexController(config.flex.variant || 'automatic', 1);
      flex.glowEnabled = config.flex.glowEnabled !== false;
      const cancelFlex = new FlexController(config.flex.variant || 'automatic', 1);
      cancelFlex.glowEnabled = config.flex.glowEnabled !== false;

      return {
        spec,
        mode: 'idle', // 'idle' | 'active' | 'loading' | 'done'
        modeElapsed: 0,
        cx: 0,
        cy: 0,
        idleWidth: idleW,
        altWidth: altW,
        doneWidth: doneW,
        height: spec.height,
        widthSpring: { value: idleW, velocity: 0, target: idleW },
        // Single-spring appearance progress per layer (0 = shown, 1 = hidden -> opacity=1-p, blur=10*p)
        labelHide: { value: 0, velocity: 0, target: 0 },
        altHide: { value: 1, velocity: 0, target: 1 },
        spinnerHide: { value: 1, velocity: 0, target: 1 },
        doneHide: { value: 1, velocity: 0, target: 1 },
        // For 'split' button: companion ✕ cancel circle offset & scale (PlatterContainerView sdfUnion)
        mainOffsetX: { value: 0, velocity: 0, target: 0 },
        cancelOffsetX: { value: 0, velocity: 0, target: 0 },
        cancelScale: { value: 0, velocity: 0, target: 0 },
        cancelHide: { value: 1, velocity: 0, target: 1 },
        spinnerStep: 0,
        spinnerStart: null,
        pulse: new ScalePulse(),
        cancelPulse: new ScalePulse(),
        kick: new TranslationKick(),
        cancelKick: new TranslationKick(),
        flex,
        cancelFlex,
      };
    });
  }

  measureButtonWidth(text, spec) {
    const t = this.config.typography;
    this.measureCtx.font = `${t.buttonWeight} ${t.buttonSize}px ${t.fontFamily}`;
    const tw = Math.ceil(this.measureCtx.measureText(text).width);
    return Math.max(spec.minWidth || spec.height, tw + (spec.paddingX || 20) * 2);
  }

  slotWidth(it) {
    if (it.spec.behavior === 'swap') return Math.max(it.idleWidth, it.altWidth);
    if (it.spec.behavior === 'split') {
      const splitTotal = it.height * 2 + (it.spec.splitGap || 10);
      return Math.max(it.idleWidth, it.doneWidth, splitTotal);
    }
    return it.idleWidth;
  }

  layout(vw, vh) {
    this.viewportWidth = vw;
    this.viewportHeight = vh;
    const gap = 34;
    const totalW = this.items.reduce((acc, it) => acc + this.slotWidth(it), 0) + gap * (this.items.length - 1);
    let x = (vw - totalW) * 0.5;
    const cy = vh * 0.5;
    for (const it of this.items) {
      const sw = this.slotWidth(it);
      it.cx = x + sw * 0.5;
      it.cy = cy;
      x += sw + gap;
    }
    this.dirty = true;
  }

  // Exact NavigationBar.cpp:538: blur content when area ratio < 3
  shouldBlur(wA, wB) {
    const larger = Math.max(wA, wB);
    const smaller = Math.max(1, Math.min(wA, wB));
    return larger / smaller < 3.0;
  }

  setMode(item, mode, now = performance.now() * 0.001) {
    const prevW = item.widthSpring.value;
    item.mode = mode;
    item.modeElapsed = 0;

    if (item.spec.behavior === 'swap') {
      const isSaving = mode === 'active';
      const targetW = isSaving ? item.altWidth : item.idleWidth;
      item.widthSpring.target = targetW;
      item.labelHide.target = isSaving ? 1 : 0;
      item.altHide.target = isSaving ? 0 : 1;
      item.spinnerHide.target = 1;
      item.doneHide.target = 1;
      item.pulse.start(this.shouldBlur(prevW, targetW));
      // Subtle horizontal TranslationKick proportional to width shift (factor 6)
      item.kick.start({ x: (targetW - prevW) * 0.5, y: 0 });
    } else if (item.spec.behavior === 'split') {
      const gap = item.spec.splitGap || 10;
      const halfSpan = (item.height + gap) * 0.5;
      if (mode === 'loading') {
        item.widthSpring.target = item.height;
        item.mainOffsetX.target = -halfSpan;
        item.cancelOffsetX.target = halfSpan;
        item.cancelScale.target = 1;
        item.cancelHide.target = 0;
        item.labelHide.target = 1;
        item.spinnerHide.target = 0;
        item.doneHide.target = 1;
        item.spinnerStart = now;
        item.pulse.start(true);
        item.cancelPulse.start(true);
        // Matched platter insertion kick (exact TranslationKick.h)
        item.kick.start({ x: -halfSpan, y: 0 });
        item.cancelKick.start({ x: halfSpan, y: 0 });
      } else if (mode === 'done') {
        item.widthSpring.target = item.doneWidth;
        item.mainOffsetX.target = 0;
        item.cancelOffsetX.target = 0;
        item.cancelScale.target = 0;
        item.cancelHide.target = 1;
        item.labelHide.target = 1;
        item.spinnerHide.target = 1;
        item.doneHide.target = 0;
        item.spinnerStart = null;
        item.pulse.start(true);
        item.kick.start({ x: halfSpan, y: 0 });
      } else {
        item.widthSpring.target = item.idleWidth;
        item.mainOffsetX.target = 0;
        item.cancelOffsetX.target = 0;
        item.cancelScale.target = 0;
        item.cancelHide.target = 1;
        item.labelHide.target = 0;
        item.spinnerHide.target = 1;
        item.doneHide.target = 1;
        item.spinnerStart = null;
        item.pulse.start(true);
        item.kick.start({ x: halfSpan * 0.5, y: 0 });
      }
    } else {
      // 'spinner' (Continue)
      if (mode === 'loading') {
        item.widthSpring.target = item.height;
        item.labelHide.target = 1;
        item.spinnerHide.target = 0;
        item.doneHide.target = 1;
        item.spinnerStart = now;
        item.pulse.start(this.shouldBlur(prevW, item.height));
      } else {
        item.widthSpring.target = item.idleWidth;
        item.labelHide.target = 0;
        item.spinnerHide.target = 1;
        item.doneHide.target = 1;
        item.spinnerStart = null;
        item.pulse.start(this.shouldBlur(prevW, item.idleWidth));
      }
    }

    this.dirty = true;
    this.onStateChange?.(item);
  }

  triggerAll() {
    const now = performance.now() * 0.001;
    for (const it of this.items) {
      if (it.spec.behavior === 'swap') {
        this.setMode(it, it.mode === 'active' ? 'idle' : 'active', now);
      } else {
        this.setMode(it, it.mode === 'loading' ? 'idle' : 'loading', now);
      }
    }
  }

  hitTest(x, y) {
    for (const it of this.items) {
      // Check split companion cancel circle first
      if (it.spec.behavior === 'split' && it.cancelScale.value > 0.35) {
        const ccx = it.cx + it.cancelOffsetX.value;
        const r = it.height * 0.5 + 6;
        if (Math.hypot(x - ccx, y - it.cy) <= r) {
          return { item: it, target: 'cancel' };
        }
      }
      const mcx = it.cx + it.mainOffsetX.value;
      const w = it.widthSpring.value;
      const h = it.height;
      if (x >= mcx - w * 0.5 - 8 && x <= mcx + w * 0.5 + 8 &&
          y >= it.cy - h * 0.5 - 8 && y <= it.cy + h * 0.5 + 8) {
        return { item: it, target: 'main' };
      }
    }
    return null;
  }

  handlePointerDown(x, y, pointerId, now) {
    const hit = this.hitTest(x, y);
    if (!hit) return false;
    const { item: it, target } = hit;
    this.activeId = it.spec.id;
    this.activeTarget = target;
    this.activePointerId = pointerId;
    this.initialTouch = { x, y };

    if (this.config.flex.enabled) {
      const isCancel = target === 'cancel';
      const fx = isCancel ? it.cancelFlex : it.flex;
      const cx = it.cx + (isCancel ? it.cancelOffsetX.value : it.mainOffsetX.value);
      const w = isCancel ? it.height : it.widthSpring.value;
      const h = it.height;
      fx.glowEnabled = this.config.flex.glowEnabled !== false;
      fx.activate();
      fx.translation = { x: 0, y: 0 };
      fx.internalTranslation = { x: 0, y: 0 };
      fx.showGlow({
        x: clamp(x - (cx - w * 0.5), 0, w),
        y: clamp(y - (it.cy - h * 0.5), 0, h),
      });
    }
    if (this.lastTimestamp == null || now - this.lastTimestamp > 0.1) {
      this.lastTimestamp = now;
    }
    this.dirty = true;
    return true;
  }

  handlePointerMove(x, y, pointerId) {
    if (!this.activeId || pointerId !== this.activePointerId) return;
    const it = this.items.find((b) => b.spec.id === this.activeId);
    if (!it || !this.config.flex.enabled) return;
    const isCancel = this.activeTarget === 'cancel';
    const fx = isCancel ? it.cancelFlex : it.flex;
    const mcx = it.cx + (isCancel ? it.cancelOffsetX.value : it.mainOffsetX.value);
    const w = isCancel ? it.height : it.widthSpring.value;
    const h = it.height;
    const left = mcx - w * 0.5;
    const top = it.cy - h * 0.5;
    const cx = clamp(x, left, left + w);
    const cy = clamp(y, top, top + h);
    const ix = clamp(this.initialTouch.x, left, left + w);
    const iy = clamp(this.initialTouch.y, top, top + h);
    fx.translation = { x: x - this.initialTouch.x, y: y - this.initialTouch.y };
    fx.internalTranslation = { x: cx - ix, y: cy - iy };
    fx.setGlowContact({ x: cx - left, y: cy - top }, Math.hypot(x - this.initialTouch.x, y - this.initialTouch.y) > 50);
    this.dirty = true;
  }

  handlePointerUp(x, y, pointerId, now, cancelled = false) {
    if (!this.activeId || pointerId !== this.activePointerId) return;
    const it = this.items.find((b) => b.spec.id === this.activeId);
    const target = this.activeTarget;
    if (it) {
      it.flex.deactivate();
      it.cancelFlex.deactivate();
    }
    this.activeId = null;
    this.activePointerId = null;

    if (!cancelled && it && Math.hypot(x - this.initialTouch.x, y - this.initialTouch.y) < 36) {
      if (target === 'cancel') {
        this.setMode(it, 'idle', now);
      } else if (it.spec.behavior === 'swap') {
        this.setMode(it, it.mode === 'active' ? 'idle' : 'active', now);
      } else if (it.spec.behavior === 'split') {
        this.setMode(it, it.mode === 'loading' ? 'done' : 'loading', now);
      } else {
        this.setMode(it, it.mode === 'loading' ? 'idle' : 'loading', now);
      }
    }
    this.dirty = true;
  }

  step(timestamp) {
    if (this.lastTimestamp == null) this.lastTimestamp = timestamp;
    const dt = Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    const geomSp = Spring.fromDurationBounce(this.config.springs.geometry.duration, this.config.springs.geometry.bounce);
    const appSp = Spring.fromDurationBounce(this.config.springs.appearance.duration, this.config.springs.appearance.bounce);
    let active = false;

    for (const it of this.items) {
      if (it.mode === 'loading') {
        it.modeElapsed += dt;
        if (it.spinnerStart == null) it.spinnerStart = timestamp;
        const elapsed = Math.max(0, timestamp - it.spinnerStart);
        const rawSteps = (elapsed / this.config.spinner.fullLoopDuration) * 16;
        it.spinnerStep = Math.floor(rawSteps + 1e-9) % 16;
        active = true;
        if (this.config.loading.autoFinish && it.modeElapsed >= this.config.loading.durationSeconds) {
          this.setMode(it, it.spec.behavior === 'split' ? 'done' : 'idle', timestamp);
        }
      } else if (it.mode === 'done') {
        it.modeElapsed += dt;
        active = true;
        if (it.modeElapsed >= this.config.loading.doneHoldSeconds) {
          this.setMode(it, 'idle', timestamp);
        }
      }

      const w = it.widthSpring.value;
      if (!it.flex.advance({ width: w, height: it.height }, dt, timestamp, null).settled) active = true;
      if (!it.cancelFlex.advance({ width: it.height, height: it.height }, dt, timestamp, null).settled) active = true;
      if (it.pulse.advance(dt)) active = true;
      if (it.cancelPulse.advance(dt)) active = true;
      if (it.kick.advance(dt)) active = true;
      if (it.cancelKick.advance(dt)) active = true;

      if (stepScalar(it.widthSpring, geomSp, dt)) active = true;
      if (stepScalar(it.labelHide, appSp, dt)) active = true;
      if (stepScalar(it.altHide, appSp, dt)) active = true;
      if (stepScalar(it.spinnerHide, appSp, dt)) active = true;
      if (stepScalar(it.doneHide, appSp, dt)) active = true;

      if (stepScalar(it.mainOffsetX, geomSp, dt)) active = true;
      if (stepScalar(it.cancelOffsetX, geomSp, dt)) active = true;
      if (stepScalar(it.cancelScale, geomSp, dt)) active = true;
      if (stepScalar(it.cancelHide, appSp, dt)) active = true;
    }

    const keepGoing = active || this.dirty;
    this.dirty = false;
    return keepGoing;
  }

  getRenderState() {
    const appBlurMax = this.config.springs.appearanceBlurRadius; // 10 pt
    const layerState = (hideVal, pulseBlur) => {
      const amt = clamp(hideVal, 0, 1);
      const opacity = 1 - amt;
      const appBlur = appBlurMax * amt;
      // Exact ContentView.cpp:222 root-sum-of-squares Gaussian combination
      const blur = Math.hypot(pulseBlur, appBlur);
      return { opacity, blur };
    };

    return {
      buttons: this.items.map((it) => {
        const w = Math.max(it.height, it.widthSpring.value);
        const h = it.height;
        const f = it.flex.output();
        const k = it.kick.translation();
        const pulseBlur = it.pulse.blurRadius();
        const sx = f.scale.x * it.pulse.scale(0, w);
        const sy = f.scale.y * it.pulse.scale(1, h);
        const cx = it.cx + it.mainOffsetX.value + k.x + f.translation.x * f.scale.x;
        const cy = it.cy + k.y + f.translation.y * f.scale.y;
        const drawW = w * sx;
        const drawH = h * sy;

        let cancel = null;
        if (it.spec.behavior === 'split' && it.cancelScale.value > 0.02) {
          const cf = it.cancelFlex.output();
          const ck = it.cancelKick.translation();
          const cs = Math.max(0.01, it.cancelScale.value);
          const csx = cf.scale.x * it.cancelPulse.scale(0, h) * cs;
          const csy = cf.scale.y * it.cancelPulse.scale(1, h) * cs;
          const ccx = it.cx + it.cancelOffsetX.value + ck.x + cf.translation.x * cf.scale.x;
          const ccy = it.cy + ck.y + cf.translation.y * cf.scale.y;
          cancel = {
            x: it.cx + it.cancelOffsetX.value - h * 0.5,
            y: it.cy - h * 0.5,
            width: h,
            height: h,
            cx: ccx,
            cy: ccy,
            drawW: h * csx,
            drawH: h * csy,
            radius: Math.min(h * csx, h * csy) * 0.5,
            scale: cs,
            flex: { scale: { x: csx, y: csy }, translation: cf.translation },
            appearance: layerState(it.cancelHide.value, it.cancelPulse.blurRadius()),
            glow: this.config.flex.enabled ? it.cancelFlex.glowOutput({ width: h, height: h }) : null,
          };
        }

        return {
          id: it.spec.id,
          behavior: it.spec.behavior,
          label: it.spec.label,
          altLabel: it.spec.altLabel || '',
          doneLabel: it.spec.doneLabel || 'Done',
          mode: it.mode,
          unionSmoothness: it.spec.unionSmoothness || 12,
          x: it.cx + it.mainOffsetX.value - w * 0.5,
          y: it.cy - h * 0.5,
          width: w,
          height: h,
          cx,
          cy,
          drawW,
          drawH,
          radius: Math.min(drawW, drawH) * 0.5,
          flex: { scale: { x: sx, y: sy }, translation: f.translation },
          pulseBlur,
          labelLayer: layerState(it.labelHide.value, pulseBlur),
          altLayer: layerState(it.altHide.value, pulseBlur),
          spinnerLayer: layerState(it.spinnerHide.value, pulseBlur * 0.4),
          doneLayer: layerState(it.doneHide.value, pulseBlur),
          spinnerStep: it.spinnerStep,
          cancel,
          glow: this.config.flex.enabled ? it.flex.glowOutput({ width: w, height: h }) : null,
        };
      }),
    };
  }
}
