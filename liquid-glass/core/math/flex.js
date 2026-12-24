/**
 * 1:1 port of Source/Interactions/FlexInteraction/FlexInteraction.cpp
 * and Source/Interactions/FlexInteraction/FlexAnimation.cpp
 */

import { Spring } from './spring.js';
import { VelocityIntegrator } from './velocityIntegrator.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function softLimit(value, lower, upper) {
  if (upper <= lower) return lower;
  const tail = (upper - lower) / 3;
  if (value < lower) {
    return lower + tail * Math.tanh(0.55 * (value - lower) / tail);
  }
  if (value > upper) {
    return upper + tail * Math.tanh(0.55 * (value - upper) / tail);
  }
  return value;
}

export function flexSpecification(size, variant = 'automatic') {
  const s = {
    lift: 16,
    threshold: 6000,
    normalization: 10000,
    movement: 10,
    minimum: 0.9,
    maximum: 1.1,
    response: 0.4,
    damping: 0.375,
    trackingResponse: 0.262,
    trackingDamping: 0.625,
    bigGlow: 1,
    littleGlow: 0.3,
    dissipation: 50,
    retargetImpulse: 0,
  };

  if (variant === 'loupe' || variant === 'liquidLens' || variant === 'smallLoupe') {
    const t = variant === 'loupe'
      ? 1
      : variant === 'smallLoupe'
        ? 0
        : clamp((Math.min(size.width, size.height) - 37) / 33, 0, 1);
    s.lift = 0;
    s.threshold = variant === 'smallLoupe' ? 6000 : 0;
    s.normalization = lerp(2000, 2500, t);
    s.movement = lerp(10, 100, t);
    s.minimum = lerp(0.9, 0.75, t);
    s.maximum = lerp(1.1, 1.15, t);
    s.response = s.trackingResponse = lerp(0.444, 0.5, t);
    s.damping = lerp(0.56, 1, t);
    s.trackingDamping = lerp(0.56, 0.9, t);
    s.bigGlow = s.littleGlow = 0;
    s.retargetImpulse = variant === 'smallLoupe' ? 0.032 : 0;
    return s;
  }

  if (variant === 'ultraSmall' || (variant === 'automatic' && Math.max(size.width, size.height) < 120)) {
    s.threshold = 2000;
    s.littleGlow = 1;
    return s;
  }

  const t = variant === 'large'
    ? 1
    : variant === 'small'
      ? 0
      : clamp((Math.min(size.width, size.height) - 44) / 116, 0, 1);
  const springT = variant === 'large'
    ? 1
    : variant === 'small'
      ? 0
      : clamp((Math.max(size.width, size.height) - 44) / 116, 0, 1);

  s.lift = lerp(16, 4, t);
  s.threshold = lerp(6000, 24000, t);
  s.movement = lerp(10, 5, t);
  s.response = lerp(0.4, 0.36, springT);
  s.damping = lerp(0.375, 0.6, springT);
  s.trackingResponse = lerp(0.262, 0.314, springT);
  s.bigGlow = lerp(1, 0, t);
  s.littleGlow = lerp(0.3, 0.2, t);
  return s;
}

export class FlexAnimation {
  constructor() {
    this.values = [1, 1, 0, 0];
    this.velocities = [0, 0, 0, 0];
    this.targets = [1, 1, 0, 0];
    this.spring = Spring.fromResponse(0.4, 0.375);
  }

  reset() {
    this.values = [1, 1, 0, 0];
    this.velocities = [0, 0, 0, 0];
    this.targets = [1, 1, 0, 0];
  }

  retarget(target, spring, retargetImpulse = 0) {
    const next = [target.scale.x, target.scale.y, target.translation.x, target.translation.y];
    let changed = false;
    for (let i = 0; i < 4; i++) {
      if (next[i] === this.targets[i]) continue;
      changed = true;
      if (retargetImpulse > 0) {
        this.velocities[i] += (next[i] - this.targets[i]) * (retargetImpulse * spring.stiffness);
      }
      this.targets[i] = next[i];
    }
    this.spring = spring;
    return changed;
  }

  advance(dt) {
    let settled = true;
    for (let i = 0; i < 4; i++) {
      const state = { position: this.values[i], velocity: this.velocities[i] };
      this.spring.update(state, this.targets[i], dt);
      this.values[i] = state.position;
      this.velocities[i] = state.velocity;
      const rests = Math.abs(this.values[i] - this.targets[i]) < 0.00001 &&
        Math.abs(this.velocities[i]) < 0.0001;
      if (rests) {
        this.values[i] = this.targets[i];
        this.velocities[i] = 0;
      }
      settled = settled && rests;
    }
    return settled;
  }

  output() {
    return {
      scale: { x: this.values[0], y: this.values[1] },
      translation: { x: this.values[2], y: this.values[3] },
    };
  }
}

export class FlexController {
  constructor(variant = 'automatic', sources = 1) {
    this.variant = variant;
    this.sources = sources; // bit 0: contact/lift, bit 1: movement
    this.animation = new FlexAnimation();
    this.integrator = new VelocityIntegrator({
      maximumSampleCount: 5,
      hysteresisTimeInterval: 0.05,
      positionSmoothing: 0.3,
      velocitySmoothing: 0.3,
      accelerationSmoothing: 0.3,
      directionlessAcceleration: true,
      useSampleWindowForDifferentiation: false,
    });
    this.active = false;
    this.contactSampled = false;
    this.releaseAfterSample = false;
    this.liftEnabled = true;
    this.flexEnabled = true;
    this.sensitivity = 1.0;
    this.translation = { x: 0, y: 0 };
    this.internalTranslation = { x: 0, y: 0 };
    this.lastMovement = { velocity: { x: 0, y: 0 }, acceleration: { x: 0, y: 0 } };
    this.movementSampleTime = null;

    // Glow state (exact port of FlexInteraction.cpp:630-725)
    this.glowEnabled = false;
    this.glowActive = false;
    this.glowTarget = 0;
    this.glowOpacity = 0;
    this.glowVelocity = 0;
    this.littleOpacity = 0;
    this.littleVelocity = 0;
    this.glowLocation = { x: 0, y: 0 };
    this.glowTargetLocation = { x: 0, y: 0 };
    this.glowLocationVelocity = { x: 0, y: 0 };
    this.glowScale = 1;
    this.glowScaleVelocity = 0;
    this.dissipated = false;
    this.glowTails = [];
  }

  showGlow(location) {
    if (!this.glowEnabled) return;
    if (this.glowActive && this.littleOpacity > 0.001) {
      this.glowTails.push({
        location: { x: this.glowLocation.x, y: this.glowLocation.y },
        opacity: this.littleOpacity,
        opacityVelocity: this.littleVelocity,
        scale: this.glowScale,
        scaleVelocity: this.glowScaleVelocity,
      });
    }
    this.glowActive = true;
    this.littleOpacity = 0;
    this.littleVelocity = 0;
    this.glowScale = 1;
    this.glowScaleVelocity = 0;
    this.dissipated = false;
    this.glowLocation = { x: location.x, y: location.y };
    this.glowTargetLocation = { x: location.x, y: location.y };
    this.glowLocationVelocity = { x: 0, y: 0 };
    this.glowTarget = 1;
  }

  setGlowContact(location, dissipated = false) {
    if (!this.glowEnabled || !this.glowActive) return;
    this.glowTargetLocation = { x: location.x, y: location.y };
    if (dissipated) this.dissipated = true;
  }

  endGlow() {
    this.glowTarget = 0;
  }

  updateGlow(size, dt) {
    if (!this.glowActive && this.glowTails.length === 0) return;

    const tailSpring = Spring.fromResponse(0.5, 1.0);
    for (const tail of this.glowTails) {
      const os = { position: tail.opacity, velocity: tail.opacityVelocity };
      tailSpring.update(os, 0, dt);
      tail.opacity = os.position;
      tail.opacityVelocity = os.velocity;
      const ss = { position: tail.scale, velocity: tail.scaleVelocity };
      tailSpring.update(ss, 4, dt);
      tail.scale = ss.position;
      tail.scaleVelocity = ss.velocity;
    }
    this.glowTails = this.glowTails.filter((tail) => tail.opacity > 0.001);

    if (this.glowActive) {
      const opState = { position: this.glowOpacity, velocity: this.glowVelocity };
      Spring.fromResponse(this.glowTarget > 0 ? 0.1 : 0.5, 1.0).update(opState, this.glowTarget, dt);
      this.glowOpacity = opState.position;
      this.glowVelocity = opState.velocity;

      const litState = { position: this.littleOpacity, velocity: this.littleVelocity };
      Spring.fromResponse(this.dissipated || this.glowTarget === 0 ? 0.5 : 0.1, 1.0)
        .update(litState, this.glowTarget * (this.dissipated ? 0.5 : 1.0), dt);
      this.littleOpacity = litState.position;
      this.littleVelocity = litState.velocity;

      const trackSpring = Spring.fromResponse(0.15, 1.0);
      const lx = { position: this.glowLocation.x, velocity: this.glowLocationVelocity.x };
      const ly = { position: this.glowLocation.y, velocity: this.glowLocationVelocity.y };
      trackSpring.update(lx, this.glowTargetLocation.x, dt);
      trackSpring.update(ly, this.glowTargetLocation.y, dt);
      this.glowLocation = { x: lx.position, y: ly.position };
      this.glowLocationVelocity = { x: lx.velocity, y: ly.velocity };

      const scState = { position: this.glowScale, velocity: this.glowScaleVelocity };
      const scTarget = this.glowTarget === 0 ? 4 : (this.dissipated ? 2 : 1);
      Spring.fromResponse(this.dissipated || this.glowTarget === 0 ? 0.5 : 0.1, 1.0)
        .update(scState, scTarget, dt);
      this.glowScale = scState.position;
      this.glowScaleVelocity = scState.velocity;

      if (this.glowTarget === 0 && this.glowOpacity < 0.001 && this.glowTails.length === 0) {
        this.glowActive = false;
        this.glowOpacity = 0;
        this.littleOpacity = 0;
        this.glowVelocity = 0;
        this.littleVelocity = 0;
      }
    }
  }

  glowOutput(size) {
    if (!this.glowActive && this.glowTails.length === 0) return null;
    const s = flexSpecification(size, this.variant);
    const diameter = Math.min(160.0, 1.5 * Math.min(size.width, size.height));
    return {
      bigAlpha: s.bigGlow * Math.max(0, this.glowOpacity),
      little: this.glowActive ? {
        alpha: s.littleGlow * Math.max(0, this.littleOpacity),
        location: this.glowLocation,
        scale: this.glowScale,
        diameter,
      } : null,
      tails: this.glowTails.map((tail) => ({
        alpha: s.littleGlow * Math.max(0, tail.opacity),
        location: tail.location,
        scale: tail.scale,
        diameter,
      })),
    };
  }

  activate() {
    if (!this.active) {
      this.active = true;
      this.contactSampled = false;
      this.releaseAfterSample = false;
      this.integrator.reset();
      this.movementSampleTime = null;
      this.lastMovement = { velocity: { x: 0, y: 0 }, acceleration: { x: 0, y: 0 } };
    }
  }

  // Exact FlexInteraction.cpp:585-596 — preserve a press that begins and ends
  // between two display updates so its lift/glow impulse is sampled once.
  endContact(cancelled = false) {
    this.translation = { x: 0, y: 0 };
    this.internalTranslation = { x: 0, y: 0 };
    if (!cancelled && this.active && !this.contactSampled) {
      this.releaseAfterSample = true;
      return;
    }
    this.deactivate();
  }

  deactivate() {
    this.releaseAfterSample = false;
    this.active = false;
    this.translation = { x: 0, y: 0 };
    this.internalTranslation = { x: 0, y: 0 };
    this.integrator.reset();
    this.movementSampleTime = null;
    this.lastMovement = { velocity: { x: 0, y: 0 }, acceleration: { x: 0, y: 0 } };
    this.glowTarget = 0;
  }

  computeTarget(size, movement) {
    const result = { scale: { x: 1, y: 1 }, translation: { x: 0, y: 0 }, active: this.active };
    if (!this.active || size.width <= 0 || size.height <= 0) {
      return result;
    }
    const s = flexSpecification(size, this.variant);

    if ((this.sources & 1) !== 0) {
      const lift = this.liftEnabled ? 1 + s.lift / Math.max(size.width, size.height) : 1;
      result.scale.x = lift;
      result.scale.y = lift;
      if (this.flexEnabled && s.threshold > 0) {
        const amount = (total, inside) =>
          (Math.abs(total) - Math.abs(inside) + Math.abs(inside) * 0.25) / s.threshold;
        const ax = amount(this.translation.x, this.internalTranslation.x);
        const ay = amount(this.translation.y, this.internalTranslation.y);
        result.scale.x += ax - ay;
        result.scale.y += ay - ax;
        result.translation.x = size.width * Math.sign(this.translation.x || 1) * ax;
        result.translation.y = size.height * Math.sign(this.translation.y || 1) * ay;
      }
    }

    if (this.flexEnabled && (this.sources & 2) !== 0) {
      const lx = Math.max(s.minimum, 1 - s.movement / size.width);
      const ux = Math.min(s.maximum, 1 + s.movement / size.width);
      const ly = Math.max(s.minimum, 1 - s.movement / size.height);
      const uy = Math.min(s.maximum, 1 + s.movement / size.height);
      const norm = s.normalization / Math.max(0.1, this.sensitivity);
      const ax = movement.acceleration.x / norm;
      const ay = movement.acceleration.y / norm;
      const xx = softLimit(1 + ax * (ux - 1), lx, ux);
      const xy = softLimit(1 + ax * (ly - 1), ly, uy);
      const yy = softLimit(1 + ay * (uy - 1), ly, uy);
      const yx = softLimit(1 + ay * (lx - 1), lx, ux);
      result.scale.x += xx + yx - 2;
      result.scale.y += xy + yy - 2;
      const svx = movement.velocity.x >= 0 ? 1 : -1;
      const svy = movement.velocity.y >= 0 ? 1 : -1;
      result.translation.x += (1 - xx) * size.width * 0.5 * svx;
      result.translation.y += (1 - yy) * size.height * 0.5 * svy;
    }

    return result;
  }

  advance(size, dt, timestamp, centerPoint = null) {
    let movement = { velocity: { x: 0, y: 0 }, acceleration: { x: 0, y: 0 } };
    if (this.active && centerPoint && (this.sources & 2) !== 0) {
      // Exact FlexInteraction.cpp:778 minimumSampleInterval = 0.4 / maxFramesPerSecond
      const minInterval = 0.4 / 120;
      if (this.movementSampleTime == null || timestamp - this.movementSampleTime >= minInterval) {
        movement = this.integrator.sample(centerPoint, timestamp);
        this.movementSampleTime = timestamp;
        if (Math.abs(movement.velocity.x) < 1e-3 && Math.abs(movement.velocity.y) < 1e-3) {
          movement.velocity = { x: 0, y: 0 };
        }
        if (Math.abs(movement.acceleration.x) < 1e-3 && Math.abs(movement.acceleration.y) < 1e-3) {
          movement.acceleration = { x: 0, y: 0 };
        }
        this.lastMovement = movement;
      } else {
        movement = this.lastMovement;
      }
    }
    const s = flexSpecification(size, this.variant);
    // Exact FlexInteraction.cpp:807 springForVariant(size, variant_, active_)
    const tracking = this.active;
    const spring = Spring.fromResponse(
      tracking ? s.trackingResponse : s.response,
      tracking ? s.trackingDamping : s.damping
    );
    // Exact FlexInteraction.cpp:792-817 — advance current spring FIRST, then
    // compute desired target and retarget; reset to exact identity when settled.
    const rested = this.animation.advance(dt);
    const desired = this.computeTarget(size, movement);
    const changed = this.animation.retarget(desired, spring, s.retargetImpulse);
    const settled = !changed && rested;
    if (!this.active && settled) {
      this.animation.reset();
    }
    this.updateGlow(size, dt);
    if (this.active && dt > 0) {
      this.contactSampled = true;
      if (this.releaseAfterSample) {
        this.releaseAfterSample = false;
        this.deactivate();
      }
    }
    const out = this.animation.output();
    out.active = this.active;
    const glowPending = this.glowActive || this.glowTails.length > 0;
    return { output: out, settled: settled && !this.active && !glowPending };
  }

  output() {
    const out = this.animation.output();
    out.active = this.active;
    return out;
  }
}
