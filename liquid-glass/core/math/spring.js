/**
 * 1:1 port of UiUi/Animation/Spring.h and Source/Animation/Spring.cpp
 * Exact analytic damped harmonic oscillator supporting underdamped (omega > 0),
 * critically damped (omega === 0), and overdamped (omega < 0) modes.
 */

const TAU = 2 * Math.PI;

export class Spring {
  constructor(angularFrequency = 0, decayConstant = 0, mass = 1) {
    this.angularFrequency = angularFrequency;
    this.decayConstant = decayConstant;
    this.mass = mass;
  }

  static fromDurationBounce(duration = 0.5, bounce = 0) {
    let factor = -TAU;
    let ratio = Infinity;
    if (bounce > -1) {
      ratio = 1;
      if (bounce < 0) {
        ratio = 1 / (bounce + 1);
      } else if (bounce !== 0) {
        ratio = 0;
        if (bounce <= 1) {
          ratio = 1 - bounce;
        }
      }
      if (ratio <= 1) {
        factor = TAU;
      }
    }
    const angularFrequency = Math.sqrt(Math.abs(1 - ratio * ratio)) * factor / duration;
    const decayConstant = ratio * TAU / duration;
    return new Spring(angularFrequency, decayConstant, 1);
  }

  static fromResponse(response, dampingRatio) {
    const safeResponse = Math.max(1e-5, response);
    const factor = dampingRatio > 1 ? -TAU : TAU;
    return new Spring(
      factor * Math.sqrt(Math.abs(1 - dampingRatio * dampingRatio)) / safeResponse,
      TAU * dampingRatio / safeResponse,
      1
    );
  }

  static fromPhysical(mass, stiffness, damping, allowOverdamping = false) {
    const naturalFrequency = Math.sqrt(stiffness / mass);
    const decay = damping / (2 * mass);
    if (decay > naturalFrequency && !allowOverdamping) {
      return new Spring(0, naturalFrequency, mass);
    }
    const oscillation = Math.sqrt(Math.abs(stiffness / mass - decay * decay));
    return new Spring(decay > naturalFrequency ? -oscillation : oscillation, decay, mass);
  }

  get stiffness() {
    return this.mass * (
      this.angularFrequency * Math.abs(this.angularFrequency) +
      this.decayConstant * this.decayConstant
    );
  }

  get damping() {
    return this.decayConstant * 2 * this.mass;
  }

  get response() {
    return TAU / Math.sqrt(
      this.decayConstant * this.decayConstant +
      this.angularFrequency * Math.abs(this.angularFrequency)
    );
  }

  get dampingRatio() {
    return this.decayConstant * this.response / TAU;
  }

  /**
   * Starts at zero; target is delta from current position. Time in seconds.
   */
  value(target, initialVelocity, time) {
    const w = this.angularFrequency;
    const d = this.decayConstant;
    if (w > 0) {
      const angle = w * time;
      const displacement = ((target * d - initialVelocity) * (Math.sin(angle) / w)) + target * Math.cos(angle);
      return target - displacement * Math.exp(-d * time);
    }
    if (w < 0) {
      const slow = -w - d;
      const exp1 = Math.exp(slow * time);
      const exp2 = Math.exp((w - d) * time);
      const factor = (d - w) * exp1 + slow * exp2;
      return target * (factor / (w * 2) + 1) - initialVelocity * ((exp1 - exp2) / (w * 2));
    }
    const displacement = target + (target * d - initialVelocity) * time;
    return target - displacement * Math.exp(-d * time);
  }

  velocity(target, initialVelocity, time) {
    const w = this.angularFrequency;
    const d = this.decayConstant;
    if (w > 0) {
      const exponential = Math.exp(-d * time);
      const sine = Math.sin(w * time);
      const cosine = Math.cos(w * time);
      const targetTerm = target * ((w * sine + d * cosine) * exponential);
      const factor = ((d * sine - w * cosine) * exponential) / w;
      return (target * d - initialVelocity) * factor + targetTerm;
    }
    if (w < 0) {
      const slow = -w - d;
      const fast = w - d;
      const term1 = slow * Math.exp(slow * time);
      const term2 = fast * Math.exp(fast * time);
      const factor = ((d - w) * term1 + slow * term2) / (w * 2);
      return target * factor - initialVelocity * ((term1 - term2) / (w * 2));
    }
    const exponential = Math.exp(-d * time);
    return (target * d - initialVelocity) * ((d * time - 1) * exponential) + target * (d * exponential);
  }

  /**
   * Advances { position, velocity } in place, retaining velocity across target changes.
   */
  update(state, target, deltaTime) {
    const delta = target - state.position;
    const nextVelocity = this.velocity(delta, state.velocity, deltaTime);
    const deltaValue = this.value(delta, state.velocity, deltaTime);
    state.position += deltaValue;
    state.velocity = nextVelocity;
  }
}

/**
 * 1:1 port of ScalarSpring in Source/Views/LiquidLens/LiquidLensView.cpp
 */
export class ScalarSpring {
  constructor(initial = 0) {
    this.value = initial;
    this.velocity = 0;
    this.target = initial;
    this.spring = Spring.fromResponse(0.25, 1);
  }

  retarget(next, response, damping, impulse = 0) {
    const frequency = TAU / Math.max(1e-5, response);
    this.velocity += (next - this.target) * frequency * frequency * impulse;
    this.target = next;
    this.spring = Spring.fromResponse(response, damping);
  }

  setImmediate(next) {
    this.value = next;
    this.target = next;
    this.velocity = 0;
  }

  advance(dt) {
    const s = { position: this.value, velocity: this.velocity };
    this.spring.update(s, this.target, dt);
    this.value = s.position;
    this.velocity = s.velocity;
    if (Math.abs(this.value - this.target) < 0.00001 && Math.abs(this.velocity) < 0.0001) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}
