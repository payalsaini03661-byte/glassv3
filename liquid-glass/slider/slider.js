/**
 * 1:1 port of UiUi Source/Views/Slider/Slider.cpp,
 * Source/Views/Slider/Internal/SliderGlassVisualElement.cpp,
 * and LiquidLensView (LiquidLensStyle::Small).
 */

import { Spring, ScalarSpring } from '../core/math/spring.js';
import { FlexController } from '../core/math/flex.js';
import { VelocityIntegrator } from '../core/math/velocityIntegrator.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// SliderGlassVisualElement.cpp:63-76
export function rubberbandNormalizedValue(rawU, trackLength, stretchLimitPoints = 12.0, coeff = 0.55) {
  if (trackLength <= 0) return clamp(rawU, 0, 1);
  const s = stretchLimitPoints / trackLength;
  if (rawU > 1) {
    const excess = rawU - 1;
    return 1 + s * (1 - 1 / (coeff * (excess / s) + 1));
  }
  if (rawU < 0) {
    const excess = -rawU;
    return -s * (1 - 1 / (coeff * (excess / s) + 1));
  }
  return rawU;
}

// SliderGlassVisualElement.cpp:78-90
export function remapAcceleratedBarEdge(edgeX, trackWidth, thumbWidth, range = 0.02) {
  if (trackWidth <= 0) return edgeX;
  const p = clamp(edgeX / trackWidth, 0, 1);
  let effectiveThumb = thumbWidth;
  if (p <= range) {
    effectiveThumb = thumbWidth * (p / range);
  } else if (p >= 1 - range) {
    effectiveThumb = thumbWidth * ((1 - p) / range);
  }
  return clamp(0.5 * effectiveThumb + p * (trackWidth - effectiveThumb), 0, trackWidth);
}

class SliderScalarSpring {
  constructor(initial = 0) {
    this.value = initial;
    this.velocity = 0;
    this.target = initial;
    this.spring = Spring.fromResponse(0.4, 0.8);
  }

  isAnimating() {
    return Math.abs(this.value - this.target) > 1e-5 || Math.abs(this.velocity) > 1e-4;
  }

  snap(next) {
    this.value = next;
    this.target = next;
    this.velocity = 0;
  }

  retarget(next, response, dampingRatio) {
    this.target = next;
    this.spring = Spring.fromResponse(response, dampingRatio);
  }

  advance(dt) {
    if (!this.isAnimating()) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    const st = { position: this.value, velocity: this.velocity };
    this.spring.update(st, this.target, dt);
    this.value = st.position;
    this.velocity = st.velocity;
    if (!this.isAnimating()) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}

export class SliderController {
  constructor(config, onValueChange = null) {
    this.config = config;
    this.onValueChange = onValueChange;

    this.viewportWidth = 800;
    this.viewportHeight = 600;
    this.bounds = { x: 0, y: 0, width: config.layout.width, height: config.layout.minimumControlHeight };

    this.minValue = config.minimumValue;
    this.maxValue = config.maximumValue;
    this.value = clamp(config.value, this.minValue, this.maxValue);
    this.style = config.style || 'default';

    // SliderGlassVisualElement springs
    this.valueSpring = new SliderScalarSpring(this.normalizedValue());
    this.pressScaleSpring = new SliderScalarSpring(1.0);

    // LiquidLensView (Small) springs & hang-time
    this.expansion = new ScalarSpring(0);
    this.lift = new ScalarSpring(0);
    this.lifted = false;
    this.liftTimestamp = null;
    this.unliftDelayDeadline = null;

    // LiquidLens FlexInteraction (Movement only, lift=false, glow=false)
    this.lensFlex = new FlexController(config.flex.variant || 'liquidLens', 2);
    this.lensFlex.liftEnabled = false;
    this.lensFlex.flexEnabled = config.flex.enabled;
    this.lensFlex.glowEnabled = false;

    // Pan tracking & release velocity estimator
    this.pointerDown = false;
    this.pointerId = null;
    this.panActive = false;
    this.panStartX = 0;
    this.previousPanTranslation = 0;
    this.panTarget = this.normalizedValue();
    this.hasPendingNonContinuous = false;
    this.velocityEstimator = new VelocityIntegrator({
      maximumSampleCount: 5,
      hysteresisTimeInterval: 0.05,
      positionSmoothing: 0.3,
      velocitySmoothing: 0.3,
      accelerationSmoothing: 0.3,
      directionlessAcceleration: false,
      useSampleWindowForDifferentiation: false,
    });
    this.lastVelocityX = 0;

    this.lastTimestamp = null;
    this.dirty = true;
  }

  normalizedValue() {
    const span = this.maxValue - this.minValue;
    return span > 0 ? (this.value - this.minValue) / span : 0;
  }

  setStyle(style) {
    this.style = style === 'thumbless' ? 'thumbless' : 'default';
    this.config.style = this.style;
    if (this.style === 'thumbless') {
      this.lifted = false;
      this.expansion.setImmediate(0);
      this.lift.setImmediate(0);
      this.lensFlex.deactivate();
    }
    this.pressScaleSpring.snap(
      this.pointerDown && this.style === 'thumbless' ? this.config.layout.thumblessExpansionFactor : 1.0
    );
    this.dirty = true;
  }

  setValue(nextValue, animated = false) {
    const clamped = clamp(nextValue, this.minValue, this.maxValue);
    const changed = clamped !== this.value;
    this.value = clamped;
    const norm = this.normalizedValue();
    if (animated) {
      const sp = this.config.springs.programmatic;
      this.valueSpring.retarget(norm, sp.response, sp.dampingRatio);
    } else {
      this.valueSpring.snap(norm);
    }
    this.dirty = true;
    if (changed && this.onValueChange) {
      this.onValueChange(this.value, norm);
    }
  }

  layout(viewportWidth, viewportHeight) {
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;
    const l = this.config.layout;
    const w = Math.min(l.width, Math.max(80, viewportWidth - 42));
    const h = l.minimumControlHeight;
    this.bounds = {
      x: (viewportWidth - w) * 0.5,
      y: (viewportHeight - h) * 0.5 + (l.centerOffsetY || 0),
      width: w,
      height: h,
    };
    this.dirty = true;
  }

  nominalTrackRect() {
    const h = this.style === 'thumbless'
      ? this.config.layout.thumblessTrackHeight
      : this.config.layout.trackHeight;
    return {
      x: this.bounds.x,
      y: this.bounds.y + (this.bounds.height - h) * 0.5,
      width: this.bounds.width,
      height: h,
    };
  }

  restingThumbSize() {
    return {
      width: this.config.layout.restingThumbWidth,
      height: this.config.layout.restingThumbHeight,
    };
  }

  liftedThumbSize() {
    const s = this.restingThumbSize();
    const k = this.config.layout.liftedThumbScale;
    return { width: s.width * k, height: s.height * k };
  }

  currentLensRect() {
    const rest = this.restingThumbSize();
    const lift = this.liftedThumbSize();
    const exp = this.expansion.value;
    const w = Math.max(0, rest.width + (lift.width - rest.width) * exp);
    const h = Math.max(0, rest.height + (lift.height - rest.height) * exp);
    const geom = this.computeTrackAndThumb();
    return {
      x: geom.thumbCenter.x - w * 0.5,
      y: geom.thumbCenter.y - h * 0.5,
      width: w,
      height: h,
    };
  }

  shouldBeginAt(x, y) {
    if (!this.config.enabled) return false;
    const b = this.bounds;
    const pad = 12;
    if (x < b.x - pad || x > b.x + b.width + pad || y < b.y - pad || y > b.y + b.height + pad) {
      return false;
    }
    if (this.style === 'thumbless' || this.config.trackEnabled) {
      return true;
    }
    const lens = this.currentLensRect();
    const cx = lens.x + lens.width * 0.5;
    const cy = lens.y + lens.height * 0.5;
    const model = this.lifted ? this.liftedThumbSize() : this.restingThumbSize();
    const hitW = Math.max(this.config.layout.minimumThumbHitSize, model.width);
    const hitH = Math.max(this.config.layout.minimumThumbHitSize, model.height);
    return x >= cx - hitW * 0.5 && x <= cx + hitW * 0.5 && y >= cy - hitH * 0.5 && y <= cy + hitH * 0.5;
  }

  setLifted(lifted, now) {
    if (this.style === 'thumbless' || lifted === this.lifted) return;
    this.unliftDelayDeadline = null;
    if (lifted) {
      this.liftTimestamp = now;
      this.actuallySetLifted(true);
    } else if (this.liftTimestamp != null) {
      const remainder = this.config.springs.lensHangTime - (now - this.liftTimestamp);
      if (remainder > 0) {
        this.unliftDelayDeadline = now + remainder;
        this.dirty = true;
        return;
      }
      this.actuallySetLifted(false);
    } else {
      this.actuallySetLifted(false);
    }
  }

  actuallySetLifted(lifted) {
    this.lifted = lifted;
    const sp = this.config.springs;
    const expCfg = lifted ? sp.lensExpansionUp : sp.lensExpansionDown;
    const liftCfg = lifted ? sp.lensLiftUp : sp.lensLiftDown;
    this.expansion.retarget(lifted ? 1 : 0, expCfg.response, expCfg.dampingRatio, expCfg.retargetImpulse);
    this.lift.retarget(lifted ? 1 : 0, liftCfg.response, liftCfg.dampingRatio, liftCfg.retargetImpulse);
    if (lifted) {
      this.lensFlex.activate();
    }
    this.dirty = true;
  }

  handlePointerDown(x, y, pointerId, now) {
    if (!this.shouldBeginAt(x, y)) return false;
    this.pointerDown = true;
    this.pointerId = pointerId;
    this.panActive = true;
    this.panStartX = x;
    this.previousPanTranslation = 0;
    this.velocityEstimator.reset();
    this.velocityEstimator.sample({ x, y }, now);
    this.lastVelocityX = 0;

    if (this.style === 'thumbless') {
      const sp = this.config.springs.pressScale;
      this.pressScaleSpring.retarget(this.config.layout.thumblessExpansionFactor, sp.response, sp.dampingRatio);
    } else {
      this.setLifted(true, now);
    }

    // Track-click jump (exact SliderGlassVisualElement.cpp:498-522)
    const track = this.nominalTrackRect();
    const isTrackJump = this.style === 'thumbless' || this.config.trackEnabled;
    if (isTrackJump && track.width > 0) {
      let t = clamp((x - track.x) / track.width, 0, 1);
      if (this.config.rtl) t = 1 - t;
      const nextValue = this.minValue + t * (this.maxValue - this.minValue);
      const changed = nextValue !== this.value;
      this.value = nextValue;
      this.panTarget = this.normalizedValue();
      const sp = this.config.springs.programmatic;
      this.valueSpring.retarget(this.panTarget, sp.response, sp.dampingRatio);
      if (changed) {
        if (this.config.continuous) {
          this.onValueChange?.(this.value, this.panTarget);
        } else {
          this.hasPendingNonContinuous = true;
        }
      }
    } else {
      this.panTarget = this.valueSpring.value;
    }

    if (this.lastTimestamp == null || now - this.lastTimestamp > 0.1) {
      this.lastTimestamp = now;
    }
    this.dirty = true;
    return true;
  }

  handlePointerMove(x, y, pointerId, now) {
    if (!this.pointerDown || pointerId !== this.pointerId) return;
    const sample = this.velocityEstimator.sample({ x, y }, now);
    this.lastVelocityX = sample.velocity.x;

    const track = this.nominalTrackRect();
    const tx = x - this.panStartX;
    const deltaX = (tx - this.previousPanTranslation) * this.config.speedMultiplier;
    this.previousPanTranslation = tx;
    if (track.width > 0) {
      const signed = this.config.rtl ? -deltaX : deltaX;
      this.panTarget += signed / track.width;
    }

    const sp = this.config.springs.interactivePan;
    this.valueSpring.retarget(this.panTarget, sp.response, sp.dampingRatio);

    const clampedTarget = clamp(this.panTarget, 0, 1);
    const nextValue = this.minValue + clampedTarget * (this.maxValue - this.minValue);
    const changed = nextValue !== this.value;
    this.value = nextValue;
    if (changed) {
      if (this.config.continuous) {
        this.onValueChange?.(this.value, clampedTarget);
      } else {
        this.hasPendingNonContinuous = true;
      }
    }
    this.dirty = true;
  }

  handlePointerUp(x, y, pointerId, now) {
    if (!this.pointerDown || pointerId !== this.pointerId) return;
    this.pointerDown = false;
    this.pointerId = null;
    this.panActive = false;

    const track = this.nominalTrackRect();
    const sign = this.config.rtl ? -1 : 1;
    const vNorm = track.width > 0
      ? (sign * this.lastVelocityX * this.config.speedMultiplier) / track.width
      : 0;
    const rel = this.config.release;
    const projected = this.valueSpring.value + rel.projectionSeconds * vNorm;
    const candidate = (track.width > 0 && Math.abs(projected - this.valueSpring.value) >= rel.projectionThresholdPoints / track.width)
      ? projected
      : this.panTarget;
    const clampedTarget = this.maxValue > this.minValue ? clamp(candidate, 0, 1) : 0;

    this.panTarget = clampedTarget;
    this.previousPanTranslation = 0;
    const sp = this.config.springs.interactivePan;
    this.valueSpring.retarget(clampedTarget, sp.response, sp.dampingRatio);

    const nextValue = this.minValue + clampedTarget * (this.maxValue - this.minValue);
    const changed = nextValue !== this.value;
    this.value = nextValue;

    if (this.style === 'thumbless') {
      const psp = this.config.springs.pressScale;
      this.pressScaleSpring.retarget(1.0, psp.response, psp.dampingRatio);
    } else {
      this.setLifted(false, now);
    }

    if (this.config.continuous) {
      if (changed) this.onValueChange?.(this.value, clampedTarget);
    } else if (changed || this.hasPendingNonContinuous) {
      this.hasPendingNonContinuous = false;
      this.onValueChange?.(this.value, clampedTarget);
    }
    this.dirty = true;
  }

  // Exact SliderGlassVisualElement.cpp:668-750
  computeTrackAndThumb() {
    const nominal = this.nominalTrackRect();
    const nominalCenterX = nominal.x + nominal.width * 0.5;
    const nominalCenterY = nominal.y + nominal.height * 0.5;
    const isRTL = this.config.rtl;
    const isThumbless = this.style === 'thumbless';
    const st = this.config.stretch;
    const stretchWidthFactor = 1.0 - st.driftFactor;     // 0.73
    const driftTranslationFactor = st.driftFactor + 0.5; // 0.77

    const u = rubberbandNormalizedValue(
      this.valueSpring.value,
      nominal.width,
      st.stretchLimitPoints,
      st.rubberbandCoefficient
    );
    const overflow = u < 0 ? u : Math.max(u - 1, 0);
    const pixelOverflow = nominal.width * overflow;
    const absOverflow = Math.abs(pixelOverflow);

    const stretchedWidth = Math.max(0, nominal.width + stretchWidthFactor * absOverflow);
    const pressScale = isThumbless ? this.pressScaleSpring.value : 1.0;
    const expandedHeight = nominal.height * pressScale;
    const minSquished = Math.max(0, Math.min(expandedHeight * st.squishFactor, expandedHeight - st.minSquishPoints));
    const tSquish = clamp(absOverflow / st.stretchLimitPoints, 0, 1);
    const squishedHeight = expandedHeight * (1 - tSquish) + minSquished * tSquish;
    const tx = (isRTL ? -driftTranslationFactor : driftTranslationFactor) * pixelOverflow;
    const cornerRadius = Math.min(stretchedWidth, squishedHeight) * 0.5;

    const clipRect = {
      x: nominalCenterX - stretchedWidth * 0.5 + tx,
      y: nominalCenterY - squishedHeight * 0.5,
      width: stretchedWidth,
      height: squishedHeight,
      radius: cornerRadius,
    };

    const hasSpan = this.maxValue > this.minValue;
    const clampedU = hasSpan ? clamp(u, 0, 1) : 0;
    const rawMinX = isRTL ? stretchedWidth * (1 - clampedU) : 0;
    const rawMaxX = isRTL ? stretchedWidth : stretchedWidth * clampedU;
    const rest = this.restingThumbSize();
    const barMinX = isThumbless ? rawMinX : remapAcceleratedBarEdge(rawMinX, stretchedWidth, rest.width, st.acceleratedThumbFillRange);
    const barMaxX = isThumbless ? rawMaxX : remapAcceleratedBarEdge(rawMaxX, stretchedWidth, rest.width, st.acceleratedThumbFillRange);
    const barRect = {
      x: clipRect.x + barMinX,
      y: clipRect.y,
      width: Math.max(0, barMaxX - barMinX),
      height: squishedHeight,
      radius: cornerRadius,
    };

    const effectiveT = isRTL ? (1 - clampedU) : clampedU;
    let thumbX = clipRect.x + (clipRect.width - rest.width) * effectiveT;
    let thumbY = clipRect.y + (clipRect.height - rest.height) * 0.5;
    if (!this.pointerDown && !this.valueSpring.isAnimating() && !this.pressScaleSpring.isAnimating()) {
      thumbX = Math.round(thumbX);
      thumbY = Math.round(thumbY);
    }
    const thumbCenter = {
      x: thumbX + rest.width * 0.5,
      y: thumbY + rest.height * 0.5,
    };

    return { clipRect, barRect, thumbCenter, u, overflow };
  }

  step(timestamp) {
    if (this.lastTimestamp == null) {
      this.lastTimestamp = timestamp;
    }
    const dt = Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    const valueMoving = dt > 0 ? this.valueSpring.advance(dt) : this.valueSpring.isAnimating();
    const scaleMoving = dt > 0 ? this.pressScaleSpring.advance(dt) : this.pressScaleSpring.isAnimating();

    // LiquidLens unlift hang-time deadline + springs
    let beforeRelease = dt;
    const release = this.unliftDelayDeadline != null && timestamp >= this.unliftDelayDeadline;
    if (release) {
      beforeRelease = clamp(this.unliftDelayDeadline - (timestamp - dt), 0, dt);
    }
    let expPending = this.expansion.advance(beforeRelease);
    let liftPending = this.lift.advance(beforeRelease);
    if (release) {
      this.unliftDelayDeadline = null;
      this.actuallySetLifted(false);
      expPending = this.expansion.advance(dt - beforeRelease);
      liftPending = this.lift.advance(dt - beforeRelease);
    }
    if (!this.lifted && !expPending && !liftPending) {
      this.lensFlex.deactivate();
    }

    const lensRect = this.currentLensRect();
    const lfPrev = this.lensFlex.output();
    const lensCenter = {
      x: lensRect.x + lensRect.width * 0.5 + lfPrev.translation.x * lfPrev.scale.x,
      y: lensRect.y + lensRect.height * 0.5 + lfPrev.translation.y * lfPrev.scale.y,
    };
    const lf = this.config.flex.enabled
      ? this.lensFlex.advance({ width: lensRect.width, height: lensRect.height }, dt, timestamp, lensCenter)
      : { output: { scale: { x: 1, y: 1 }, translation: { x: 0, y: 0 } }, settled: true };

    const active = valueMoving || scaleMoving || this.lifted || expPending || liftPending ||
      this.unliftDelayDeadline != null || !lf.settled || this.dirty;
    this.dirty = false;
    return active;
  }

  getRenderState() {
    const geom = this.computeTrackAndThumb();
    const rest = this.restingThumbSize();
    const lifted = this.liftedThumbSize();
    const exp = clamp(this.expansion.value, 0, 1);
    const lensW = rest.width + (lifted.width - rest.width) * exp;
    const lensH = rest.height + (lifted.height - rest.height) * exp;
    const lf = this.lensFlex.output();
    const projW = lensW * lf.scale.x;
    const projH = lensH * lf.scale.y;
    const cx = geom.thumbCenter.x + lf.translation.x * lf.scale.x;
    const cy = geom.thumbCenter.y + lf.translation.y * lf.scale.y;

    return {
      style: this.style,
      bounds: this.bounds,
      clipRect: geom.clipRect,
      barRect: geom.barRect,
      lensRect: {
        x: cx - projW * 0.5,
        y: cy - projH * 0.5,
        width: projW,
        height: projH,
      },
      lift: clamp(this.lift.value, 0, 1),
      expansion: exp,
      lensFlex: lf,
      value: this.value,
      normalizedValue: this.normalizedValue(),
      enabled: this.config.enabled,
    };
  }
}
