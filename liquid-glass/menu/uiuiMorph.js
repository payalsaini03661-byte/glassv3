/**
 * 1:1 port of UiUi-main:
 *  - Source/Animation/Morph/MorphAnimationSettings/MorphAnimationSettings.h
 *  - Source/Animation/Morph/LiquidMorphAnimation/LiquidMorphAnimation.cpp
 *
 * Implements all 6 MorphStates (Pivot, Source, CollapsedSource, Quarter, Overrounded, Menu),
 * independent menuBlob & groupBlob spring channels, vertical kickScale * kickAmount kicks,
 * unionGaussianRadius (20 pt), lensing portal scale (1.2–1.65), lensingBlur (4 pt),
 * lensingHeight/Amount (±75 pt), and interruptible mid-flight reversal.
 */

import { createSpring, springSet, springTo, stepSpring } from './physics.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rectCenter = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const roundedCenter = (center, side) => Math.round(center - side / 2) + side / 2;

export const UIUI_MORPH_SETTINGS = {
  speed: 0.7,
  mainEjectSpring: { dampingRatio: 0.75, response: 0.5 },
  mainAbsorbSpring: { dampingRatio: 0.8, response: 0.7 },
  collapsedSourceSpring: { dampingRatio: 1.0, response: 0.3 },
  blurInSpring: { dampingRatio: 1.0, response: 0.3 },
  blurOutSpring: { dampingRatio: 0.8, response: 0.45 },
  lensingGrowReturnSpring: { dampingRatio: 1.0, response: 0.6 },
  lensingShrinkReturnSpring: { dampingRatio: 1.0, response: 0.4 },
  blurOutMinScale: 1.2,
  blurOutMaxScale: 1.65,
  collapsedSourceRatio: 0.25,
  lensingGrowDelay: 0.12,
  lensingShrinkDelay: 0.1,
  unionGaussianRadius: 20,
  unionGrowDuration: 0.3 * 0.7,
  unionShrinkDuration: 0.1 * 0.7,
  unionRiseSpring: { dampingRatio: 1.0, response: 0.1 },
  unionReturnSpring: { dampingRatio: 1.0, response: 0.6 },
  crossfadeBlur: 4,
  fullyExpandedDelay: 0.1,
  liquidMorphSourceSpring: { dampingRatio: 0.8, response: 0.3 },
  kickRiseSpring: { dampingRatio: 1.0, response: 0.2 },
  menuKickBase: -80,
  groupKickBase: 40,
  kickMinimumHeight: 60,
  kickHeightRange: 140,
  kickMinimumFraction: 0.5,
  menuKickReturnDelay: 0.1,
  groupKickReturnDelay: 0.15,
  lensingBlurRadius: 4,
  lensingDimensionReference: 250,
  lensingDisplacement: 75,
  lensingMinimumAmount: -0.001,
};

function makeBlob() {
  return {
    x: createSpring(0),
    y: createSpring(0),
    scaleX: createSpring(1),
    scaleY: createSpring(1),
    width: createSpring(0),
    height: createSpring(0),
    radius: createSpring(0),
    kickAmount: createSpring(0),
    kickScale: createSpring(1),
    progress: createSpring(0),
  };
}

export class UiUiLiquidMorph {
  constructor(settings = UIUI_MORPH_SETTINGS) {
    this.settings = settings;
    this.running = false;
    this.expanding = false;
    this.time = 0;
    this.steps = [];

    this.collapsed = { frame: { x: 0, y: 0, width: 44, height: 44 }, cornerRadius: 22, scale: 1 };
    this.expanded = { frame: { x: 0, y: 0, width: 256, height: 256 }, cornerRadius: 32, anchorY: 0.5 };
    this.pivot = { frame: { x: 0, y: 0, width: 44, height: 44 } };

    this.menuBlob = makeBlob();
    this.groupBlob = makeBlob();

    this.lensingAmount = createSpring(-0.001);
    this.lensingHeight = createSpring(20);
    this.lensingBlur = createSpring(0);
    this.lensingScale = createSpring(1);
    this.unionRadius = createSpring(0);
  }

  _sp(params) {
    return { dampingRatio: params.dampingRatio, response: Math.max(1e-4, params.response * this.settings.speed) };
  }

  _write(channel, value, sp, epsilon = 0) {
    if (epsilon > 0 ? Math.abs(channel.target - value) <= epsilon : channel.target === value) return;
    springTo(channel, value, sp);
  }

  _states() {
    const s = this.settings;
    const rP = this.pivot.frame;
    const rS = this.collapsed.frame;
    const rL = this.expanded.frame;
    const W = rL.width;
    const H = rL.height;
    const pivotCenter = rectCenter(rP);
    const c = {
      x: clamp(pivotCenter.x, rS.x + rP.width / 2, rS.x + rS.width - rP.width / 2),
      y: clamp(pivotCenter.y, rS.y + rP.height / 2, rS.y + rS.height - rP.height / 2),
    };
    const m = Math.min(rS.width, rS.height);
    const sc = (rP.height * 0.5) / Math.max(1, W, H);
    const quarter = s.collapsedSourceRatio;
    const menuCenter = rectCenter(rL);
    const inset = m * quarter * 0.5;
    const q = {
      x: clamp(lerp(pivotCenter.x, menuCenter.x, quarter), rL.x + inset, rL.x + rL.width - inset),
      y: clamp(lerp(pivotCenter.y, menuCenter.y, quarter), rL.y + inset, rL.y + rL.height - inset),
    };

    return {
      Pivot: {
        kind: 'pivot',
        center: { x: roundedCenter(c.x, W), y: roundedCenter(c.y, W) },
        size: { width: W, height: W },
        scale: { x: sc, y: sc },
        radius: W / 2,
      },
      Source: {
        kind: 'group',
        center: rectCenter(rS),
        size: { width: rS.width, height: rS.height },
        scale: { x: this.collapsed.scale, y: this.collapsed.scale },
        radius: this.collapsed.cornerRadius,
      },
      CollapsedSource: {
        kind: 'group',
        center: { x: roundedCenter(c.x, m), y: roundedCenter(c.y, m) },
        size: { width: m, height: m },
        scale: { x: 1, y: 1 },
        radius: m / 2,
      },
      Quarter: {
        kind: 'pivot',
        center: { x: roundedCenter(q.x, m), y: roundedCenter(q.y, m) },
        size: { width: m, height: m },
        scale: { x: quarter, y: quarter },
        radius: m / 2,
      },
      Overrounded: {
        kind: 'menu',
        center: menuCenter,
        size: { width: W, height: H },
        scale: { x: 1, y: 1 },
        radius: W,
      },
      Menu: {
        kind: 'menu',
        center: menuCenter,
        size: { width: W, height: H },
        scale: { x: 1, y: 1 },
        radius: this.expanded.cornerRadius,
      },
    };
  }

  _setUp(blob, target, prog) {
    springSet(blob.x, target.center.x);
    springSet(blob.y, target.center.y);
    springSet(blob.scaleX, target.scale.x);
    springSet(blob.scaleY, target.scale.y);
    springSet(blob.width, target.size.width);
    springSet(blob.height, target.size.height);
    springSet(blob.radius, target.radius);
    springSet(blob.kickAmount, 0);
    springSet(blob.kickScale, target.scale.y);
    springSet(blob.progress, prog);
  }

  _animate(blob, target, sp, targetProg) {
    this._write(blob.x, target.center.x, sp, 0.001);
    this._write(blob.y, target.center.y, sp, 0.001);
    this._write(blob.scaleX, target.scale.x, sp, 0.001);
    this._write(blob.scaleY, target.scale.y, sp, 0.001);
    this._write(blob.width, target.size.width, sp, 0.001);
    this._write(blob.height, target.size.height, sp, 0.001);
    this._write(blob.radius, target.radius, sp, 0);
    this._write(blob.kickScale, target.scale.y, sp, 0);
    this._write(blob.progress, targetProg, sp, 0);
  }

  _kickAmount(base) {
    const s = this.settings;
    const t = clamp((this.expanded.frame.height - s.kickMinimumHeight) / s.kickHeightRange, s.kickMinimumFraction, 1.0);
    let anchor = this.expanded.anchorY;
    if (anchor === 0.5) {
      anchor = clamp(
        (rectCenter(this.pivot.frame).y - this.expanded.frame.y) / Math.max(this.expanded.frame.height, 1e-6),
        0,
        1,
      );
    }
    return (anchor - (1 - anchor)) * (base * t);
  }

  _writeLensing(lensing) {
    const s = this.settings;
    const small = this.collapsed.frame;
    const large = this.expanded.frame;
    const dimension = this.expanding ? Math.min(large.width, large.height) : Math.min(small.width, small.height);
    const strength = lensing ? Math.min(dimension / s.lensingDimensionReference, 1.0) : 0.0;
    const lensSp = this._sp(
      lensing
        ? (this.expanding ? s.mainEjectSpring : s.mainAbsorbSpring)
        : (this.expanding ? s.lensingGrowReturnSpring : s.lensingShrinkReturnSpring),
    );
    this._write(this.lensingHeight, s.lensingDisplacement * strength, lensSp);
    this._write(this.lensingAmount, Math.min(-s.lensingDisplacement * strength, s.lensingMinimumAmount), lensSp);
    const blurOutScale = lerp(s.blurOutMaxScale, s.blurOutMinScale, clamp((large.height - 215) / 305, 0, 1));
    const blurSp = this._sp(lensing ? s.blurInSpring : s.blurOutSpring);
    this._write(this.lensingBlur, lensing ? s.lensingBlurRadius : 0.0, blurSp);
    this._write(this.lensingScale, lensing ? blurOutScale : 1.0, blurSp);
  }

  _writeUnion(smooth) {
    const s = this.settings;
    this._write(this.unionRadius, smooth ? s.unionGaussianRadius : 0.0, this._sp(smooth ? s.unionRiseSpring : s.unionReturnSpring));
  }

  _schedule(time, action) {
    this.steps.push({ time, action });
    this.steps.sort((a, b) => a.time - b.time);
  }

  morph(collapsed, expanded, pivot, expanding) {
    const s = this.settings;
    const wasRunning = this.running;
    const restarts = !this.running || expanding !== this.expanding;
    this.collapsed = collapsed;
    this.expanded = expanded;
    this.pivot = pivot;
    this.expanding = expanding;
    const all = this._states();

    if (!wasRunning) {
      this._setUp(this.menuBlob, expanding ? all.Pivot : all.Menu, expanding ? 0 : 1);
      this._setUp(this.groupBlob, expanding ? all.Source : all.Quarter, expanding ? 1 : 0);
      springSet(this.lensingAmount, -0.001);
      springSet(this.lensingBlur, 0);
      springSet(this.lensingHeight, 20);
      springSet(this.lensingScale, 1);
      springSet(this.unionRadius, 0);
    }

    if (restarts) {
      this.time = 0;
      this.steps = [];
      if (expanding) {
        if (wasRunning) {
          const sourceSp = this._sp(s.liquidMorphSourceSpring);
          this._animate(this.menuBlob, all.Pivot, sourceSp, 0);
          this._animate(this.groupBlob, all.Source, sourceSp, 1);
        }
        const collapsedSp = this._sp(s.collapsedSourceSpring);
        this._animate(this.menuBlob, all.Pivot, collapsedSp, 0);
        this._animate(this.groupBlob, all.CollapsedSource, collapsedSp, 1);

        const ejectSp = this._sp(s.mainEjectSpring);
        this._animate(this.menuBlob, all.Overrounded, ejectSp, 1);
        this._animate(this.groupBlob, all.Quarter, ejectSp, 0);
        this._write(this.menuBlob.kickAmount, this._kickAmount(s.menuKickBase), this._sp(s.kickRiseSpring));

        this._schedule(s.fullyExpandedDelay * s.speed, () => {
          const cur = this._states();
          const eSp = this._sp(s.mainEjectSpring);
          this._animate(this.menuBlob, cur.Menu, eSp, 1);
          this._animate(this.groupBlob, cur.Quarter, eSp, 0);
        });
        this._schedule(s.menuKickReturnDelay * s.speed, () => {
          this._write(this.menuBlob.kickAmount, 0, this._sp(s.mainEjectSpring));
        });
      } else {
        const absorbSp = this._sp(s.mainAbsorbSpring);
        this._animate(this.menuBlob, all.Pivot, absorbSp, 0);
        this._animate(this.groupBlob, all.Source, absorbSp, 1);
        this._write(this.menuBlob.kickAmount, this._kickAmount(s.menuKickBase), this._sp(s.kickRiseSpring));
        this._write(this.groupBlob.kickAmount, this._kickAmount(s.groupKickBase), absorbSp);
        this._schedule(s.menuKickReturnDelay * s.speed, () => {
          this._write(this.menuBlob.kickAmount, 0, this._sp(s.mainAbsorbSpring));
        });
        this._schedule(s.groupKickReturnDelay * s.speed, () => {
          this._write(this.groupBlob.kickAmount, 0, this._sp(s.mainAbsorbSpring));
        });
      }

      this._writeLensing(true);
      this._writeUnion(true);
      this._schedule((expanding ? s.lensingGrowDelay : s.lensingShrinkDelay) * s.speed, () => this._writeLensing(false));
      this._schedule(expanding ? s.unionGrowDuration : s.unionShrinkDuration, () => this._writeUnion(false));
    }
    this.running = true;
  }

  _advanceBlob(blob, dt) {
    let m = false;
    m = stepSpring(blob.x, dt) || m;
    m = stepSpring(blob.y, dt) || m;
    m = stepSpring(blob.scaleX, dt) || m;
    m = stepSpring(blob.scaleY, dt) || m;
    m = stepSpring(blob.width, dt) || m;
    m = stepSpring(blob.height, dt) || m;
    m = stepSpring(blob.radius, dt) || m;
    m = stepSpring(blob.kickAmount, dt) || m;
    m = stepSpring(blob.kickScale, dt) || m;
    m = stepSpring(blob.progress, dt) || m;
    return m;
  }

  advance(dt) {
    if (!this.running) return false;
    let moving = false;
    if (dt > 0) {
      moving = this._advanceBlob(this.menuBlob, dt) || moving;
      moving = this._advanceBlob(this.groupBlob, dt) || moving;
      moving = stepSpring(this.lensingAmount, dt) || moving;
      moving = stepSpring(this.lensingHeight, dt) || moving;
      moving = stepSpring(this.lensingBlur, dt) || moving;
      moving = stepSpring(this.lensingScale, dt) || moving;
      moving = stepSpring(this.unionRadius, dt) || moving;
      this.time += dt;
    }
    while (this.steps.length > 0 && this.steps[0].time <= this.time + 1e-12) {
      const step = this.steps.shift();
      step.action();
      moving = true;
    }
    return moving || this.steps.length > 0;
  }

  _shape(blob) {
    const w = Math.max(0.01, blob.width.value);
    const h = Math.max(0.01, blob.height.value);
    const sx = Math.max(0.001, blob.scaleX.value);
    const sy = Math.max(0.001, blob.scaleY.value);
    const kick = blob.kickScale.value * blob.kickAmount.value;
    const cx = blob.x.value;
    const cy = blob.y.value + kick;
    const drawW = w * sx;
    const drawH = h * sy;
    const r = clamp(blob.radius.value, 0, Math.min(w / 2, h / 2)) * Math.min(sx, sy);
    return {
      rect: { x: cx - drawW / 2, y: cy - drawH / 2, width: drawW, height: drawH },
      radius: r,
      center: { x: cx, y: cy },
      scaleX: sx,
      scaleY: sy,
      progress: clamp(blob.progress.value, 0, 1),
    };
  }

  frame() {
    const menu = this._shape(this.menuBlob);
    const group = this._shape(this.groupBlob);
    return {
      menu,
      group,
      unionRadius: Math.max(0, this.unionRadius.value),
      lensingHeight: Math.max(0, this.lensingHeight.value),
      lensingAmount: Math.min(0, this.lensingAmount.value),
      lensingBlur: Math.max(0, this.lensingBlur.value),
      lensingScale: Math.max(0.5, this.lensingScale.value),
      menuAlpha: menu.progress,
      groupAlpha: group.progress,
      menuBlur: this.settings.crossfadeBlur * (1 - menu.progress),
      groupBlur: this.settings.crossfadeBlur * (1 - group.progress),
    };
  }

  finish() {
    this.running = false;
    this.steps = [];
  }

  /**
   * Visually settled checks so the button never stays unclickable or leaves a
   * tiny menuBlob sitting inside groupBlob during imperceptible sub-pixel tails.
   */
  isClosingSettled() {
    if (!this.running || this.expanding || this.steps.length > 0) return false;
    const g = this._shape(this.groupBlob);
    const m = this._shape(this.menuBlob);
    const s = this.collapsed.frame;
    const sc = rectCenter(s);
    const insideX = m.rect.width <= g.rect.width + 1.5;
    const insideY = m.rect.height <= g.rect.height + 1.5;
    const nearPos = Math.abs(g.center.x - sc.x) < 1.2 && Math.abs(g.center.y - sc.y) < 1.2;
    const nearScale = Math.abs(g.scaleX - 1) < 0.025 && Math.abs(g.scaleY - 1) < 0.025;
    const faded = m.progress < 0.03;
    return insideX && insideY && nearPos && nearScale && faded;
  }

  isOpeningSettled() {
    if (!this.running || !this.expanding || this.steps.length > 0) return false;
    const m = this._shape(this.menuBlob);
    const e = this.expanded.frame;
    const ec = rectCenter(e);
    const nearSize = Math.abs(m.rect.width - e.width) < 0.6 && Math.abs(m.rect.height - e.height) < 0.6;
    const nearPos = Math.abs(m.center.x - ec.x) < 0.6 && Math.abs(m.center.y - ec.y) < 0.6;
    const nearRadius = Math.abs(m.radius - this.expanded.cornerRadius) < 0.6;
    const lensDone = Math.abs(this.lensingAmount.value) < 0.5;
    return nearSize && nearPos && nearRadius && lensDone && m.progress > 0.99;
  }
}
