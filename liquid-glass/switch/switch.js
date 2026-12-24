/**
 * 1:1 port of UiUi Source/Views/Switch/Switch.cpp,
 * SwitchModernVisualElement.cpp, SwitchMVEGestureTrackingSession.cpp,
 * and LiquidLensView (LiquidLensStyle::Small).
 */

import { Spring, ScalarSpring } from '../core/math/spring.js';
import { FlexController } from '../core/math/flex.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// SwitchModernVisualElement.cpp:422-437
export function switchKnobPositionAdjusted(adjusted, on, offset, pressed, layout, rtl = false) {
  const minP = layout.knobMinimumPosition;
  const maxP = layout.knobMaximumPosition;
  const onPos = rtl ? minP : maxP;
  const offPos = rtl ? maxP : minP;
  let pos = on ? onPos : offPos;
  if (adjusted) {
    const raw = pos + offset;
    const clamped = clamp(raw, minP, maxP);
    const limit = raw < minP ? -layout.rubberbandLimit : layout.rubberbandLimit;
    pos = clamped + limit * (1 - 1 / (((raw - clamped) / limit) * layout.rubberbandCoefficient + 1));
  }
  return pos;
}

// Spring settling duration helper for critically damped well spring (Spring.cpp:58-98)
function computeWellSettlingDuration(response) {
  // For dampingRatio = 1, solve exp(-x)*(x+1) = 0.001 -> x ≈ 9.2334
  return (9.2334 * response) / (2 * Math.PI);
}

export class SwitchController {
  constructor(config, onChange = null) {
    this.config = config;
    this.onChange = onChange;

    this.on = Boolean(config.on);
    this.pressed = false;
    this.startedOn = this.on;
    this.pendingOn = null;
    this.pendingFromPan = false;
    this.lastCommittedOn = this.on;
    this.zeroOffset = 0;

    this.viewportWidth = 800;
    this.viewportHeight = 600;
    this.origin = { x: 0, y: 0 };

    // Knob position spring (response 0.3, damping 1.0)
    const initKnob = this.knobPositionOn(this.on, false);
    this.knobPosition = initKnob;
    this.knobTarget = initKnob;
    this.knobVelocity = 0;

    // Well gradient sliding position animation (SwitchModernVisualElement.cpp:400-415)
    this.wellStatic = true;
    this.wellPos = this.wellPositionOn(this.on);
    this.wellAnim = null;

    // LiquidLensView (Small) springs & hang-time
    this.expansion = new ScalarSpring(0);
    this.lift = new ScalarSpring(0);
    this.lifted = false;
    this.liftTimestamp = null;
    this.unliftDelayDeadline = null;

    // LiquidLens FlexInteraction (Movement only)
    this.lensFlex = new FlexController(config.flex.variant || 'liquidLens', 2);
    this.lensFlex.liftEnabled = false;
    this.lensFlex.flexEnabled = config.flex.enabled;
    this.lensFlex.glowEnabled = false;

    this.pointerDown = false;
    this.pointerId = null;
    this.panStartX = 0;
    this.lastTimestamp = null;
    this.dirty = true;
  }

  effectiveScale() {
    return Math.max(0.5, Number(this.config.previewScale) || 1.0);
  }

  layout(viewportWidth, viewportHeight) {
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;
    const s = this.effectiveScale();
    const w = this.config.layout.width * s;
    const h = this.config.layout.height * s;
    this.origin = {
      x: (viewportWidth - w) * 0.5,
      y: (viewportHeight - h) * 0.5 + (this.config.layout.centerOffsetY || 0),
    };
    this.dirty = true;
  }

  knobPositionOn(on, pressed) {
    return switchKnobPositionAdjusted(false, on, 0, pressed, this.config.layout, this.config.rtl);
  }

  wellPositionOn(on) {
    const imgW = this.config.layout.wellImageWidth;
    const w = this.config.layout.width;
    return on === Boolean(this.config.rtl) ? w - imgW * 0.5 : imgW * 0.5;
  }

  wellPresentedX() {
    return this.wellAnim ? this.wellAnim.position : this.wellPos;
  }

  pointInside(x, y) {
    if (!this.config.enabled) return false;
    const s = this.effectiveScale();
    const pad = 16 * s;
    const w = this.config.layout.width * s;
    const h = this.config.layout.height * s;
    return x >= this.origin.x - pad && x <= this.origin.x + w + pad &&
           y >= this.origin.y - pad && y <= this.origin.y + h + pad;
  }

  setOn(nextOn, animated = true, emit = false) {
    nextOn = Boolean(nextOn);
    if (this.on === nextOn) return;
    this.on = nextOn;
    this.knobTarget = this.pressed
      ? switchKnobPositionAdjusted(true, this.startedOn, 0, true, this.config.layout, this.config.rtl)
      : this.knobPositionOn(this.on, false);
    if (!animated) {
      this.knobPosition = this.knobTarget;
      this.knobVelocity = 0;
    }

    const presented = this.wellPresentedX();
    this.wellPos = this.wellPositionOn(this.on);
    if (animated) {
      this.wellStatic = false;
      const spCfg = this.on ? this.config.springs.wellTowardOn : this.config.springs.wellTowardOff;
      const spring = Spring.fromResponse(spCfg.response, spCfg.dampingRatio);
      this.wellAnim = {
        toValue: this.wellPos,
        position: presented,
        velocity: 0,
        elapsed: 0,
        spring,
        duration: computeWellSettlingDuration(spCfg.response),
      };
    } else {
      this.wellAnim = null;
      this.wellStatic = true;
    }

    if (emit && this.onChange) {
      this.lastCommittedOn = this.on;
      this.onChange(this.on);
    }
    this.dirty = true;
  }

  setLifted(lifted, now) {
    if (lifted === this.lifted) return;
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
    if (!this.pointInside(x, y)) return false;
    this.pointerDown = true;
    this.pointerId = pointerId;
    this.pressed = true;
    this.startedOn = this.on;
    this.lastCommittedOn = this.on;
    this.pendingOn = !this.on;
    this.pendingFromPan = false;
    this.panStartX = x;
    this.zeroOffset = 0;

    this.wellStatic = false;
    this.knobTarget = switchKnobPositionAdjusted(true, this.startedOn, 0, true, this.config.layout, this.config.rtl);
    this.setLifted(true, now);
    if (this.lastTimestamp == null || now - this.lastTimestamp > 0.1) {
      this.lastTimestamp = now;
    }
    this.dirty = true;
    return true;
  }

  handlePointerMove(x, y, pointerId) {
    if (!this.pointerDown || pointerId !== this.pointerId) return;
    const s = this.effectiveScale();
    const totalTx = (x - this.panStartX) / s;
    const panDelta = totalTx - this.zeroOffset;
    const naturalDir = this.config.rtl ? -1 : 1;
    const targetVec = (this.on ? -naturalDir : naturalDir) * this.config.layout.panToggleThreshold;

    // SwitchMVEGestureTrackingSession.cpp:95-100
    const trackable = (panDelta > 0) !== (targetVec <= 0);
    if (trackable && Math.abs(panDelta) > Math.abs(targetVec)) {
      this.pendingOn = !this.on;
      this.pendingFromPan = true;
      this.zeroOffset = totalTx;
      this.setOn(this.pendingOn, true, false);
      this.pendingOn = null;
    }

    this.knobTarget = switchKnobPositionAdjusted(true, this.startedOn, totalTx, true, this.config.layout, this.config.rtl);
    this.dirty = true;
  }

  handlePointerUp(x, y, pointerId, now, cancelled = false) {
    if (!this.pointerDown || pointerId !== this.pointerId) return;
    this.pointerDown = false;
    this.pointerId = null;
    this.pressed = false;

    if (!cancelled && this.pendingOn != null && !this.pendingFromPan) {
      this.setOn(this.pendingOn, true, false);
    }
    this.pendingOn = null;
    this.pendingFromPan = false;
    this.zeroOffset = 0;

    this.knobTarget = this.knobPositionOn(this.on, false);
    this.setLifted(false, now);

    if (this.on !== this.lastCommittedOn) {
      this.lastCommittedOn = this.on;
      this.onChange?.(this.on);
    }
    this.dirty = true;
  }

  step(timestamp) {
    if (this.lastTimestamp == null) {
      this.lastTimestamp = timestamp;
    }
    const dt = Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    // 1. Knob position spring (0.3, 1.0)
    const ks = this.config.springs.knobPosition;
    const kState = { position: this.knobPosition, velocity: this.knobVelocity };
    Spring.fromResponse(ks.response, ks.dampingRatio).update(kState, this.knobTarget, dt);
    this.knobPosition = kState.position;
    this.knobVelocity = kState.velocity;
    const knobMoving = Math.abs(this.knobPosition - this.knobTarget) > 0.0001 || Math.abs(this.knobVelocity) > 0.001;
    if (!knobMoving) {
      this.knobPosition = this.knobTarget;
      this.knobVelocity = 0;
    }

    // 2. Well gradient spring (SwitchModernVisualElement.cpp:503-515)
    if (this.wellAnim) {
      const stepDt = Math.min(dt, this.wellAnim.duration - this.wellAnim.elapsed);
      if (stepDt > 0) {
        const ws = { position: this.wellAnim.position, velocity: this.wellAnim.velocity };
        this.wellAnim.spring.update(ws, this.wellAnim.toValue, stepDt);
        this.wellAnim.position = ws.position;
        this.wellAnim.velocity = ws.velocity;
      }
      this.wellAnim.elapsed += dt;
      if (this.wellAnim.elapsed >= this.wellAnim.duration) {
        this.wellAnim = null;
        this.wellStatic = true;
      }
    }

    // 3. LiquidLens unlift hang-time deadline + springs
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

    // 4. LiquidLens FlexInteraction (Movement only)
    const l = this.config.layout;
    const exp = clamp(this.expansion.value, 0, 1);
    const lensW = l.knobRestingWidth + (l.knobPressedWidth - l.knobRestingWidth) * exp;
    const lensH = l.knobRestingHeight + (l.knobPressedHeight - l.knobRestingHeight) * exp;
    const lfPrev = this.lensFlex.output();
    const s = this.effectiveScale();
    const worldCenter = {
      x: this.origin.x + (this.knobPosition + lfPrev.translation.x * lfPrev.scale.x) * s,
      y: this.origin.y + (l.knobCenterY + lfPrev.translation.y * lfPrev.scale.y) * s,
    };
    const lf = this.config.flex.enabled
      ? this.lensFlex.advance({ width: lensW * s, height: lensH * s }, dt, timestamp, worldCenter)
      : { output: { scale: { x: 1, y: 1 }, translation: { x: 0, y: 0 } }, settled: true };

    const active = this.pressed || knobMoving || this.wellAnim != null || this.lifted ||
      expPending || liftPending || this.unliftDelayDeadline != null || !lf.settled || this.dirty;
    this.dirty = false;
    return active;
  }

  getRenderState() {
    const l = this.config.layout;
    const s = this.effectiveScale();
    const exp = clamp(this.expansion.value, 0, 1);
    const lensW = (l.knobRestingWidth + (l.knobPressedWidth - l.knobRestingWidth) * exp) * s;
    const lensH = (l.knobRestingHeight + (l.knobPressedHeight - l.knobRestingHeight) * exp) * s;
    const lf = this.lensFlex.output();
    const projW = lensW * lf.scale.x;
    const projH = lensH * lf.scale.y;
    const cx = this.origin.x + this.knobPosition * s + lf.translation.x * lf.scale.x;
    const cy = this.origin.y + l.knobCenterY * s + lf.translation.y * lf.scale.y;

    return {
      on: this.on,
      pressed: this.pressed,
      enabled: this.config.enabled,
      scale: s,
      wellRect: {
        x: this.origin.x,
        y: this.origin.y,
        width: l.width * s,
        height: l.height * s,
        radius: l.wellCornerRadius * s,
      },
      wellStatic: this.wellStatic,
      wellImageX: this.origin.x + (this.wellPresentedX() - l.wellImageWidth * 0.5) * s,
      wellImageWidth: l.wellImageWidth * s,
      lensRect: {
        x: cx - projW * 0.5,
        y: cy - projH * 0.5,
        width: projW,
        height: projH,
      },
      lift: clamp(this.lift.value, 0, 1),
      expansion: exp,
      lensFlex: lf,
    };
  }
}
