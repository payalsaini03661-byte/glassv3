/**
 * 1:1 port of Source/Animation/VelocityIntegrator/VelocityIntegrator.cpp
 */

function emaFilter(input, previous, weight) {
  if (!previous) {
    return { x: input.x, y: input.y };
  }
  return {
    x: weight * input.x + (1 - weight) * previous.x,
    y: weight * input.y + (1 - weight) * previous.y,
  };
}

export class VelocityIntegrator {
  constructor(config = {}) {
    this.config = {
      maximumSampleCount: config.maximumSampleCount ?? 20,
      hysteresisTimeInterval: config.hysteresisTimeInterval ?? 0.05,
      positionSmoothing: config.positionSmoothing ?? 1,
      velocitySmoothing: config.velocitySmoothing ?? 1,
      accelerationSmoothing: config.accelerationSmoothing ?? 1,
      directionlessAcceleration: config.directionlessAcceleration ?? false,
      useSampleWindowForDifferentiation: config.useSampleWindowForDifferentiation ?? true,
    };
    this.samples = [];
    this.positionFilter = null;
    this.velocityFilter = null;
    this.accelerationFilter = null;
  }

  reset() {
    this.samples.length = 0;
    this.positionFilter = null;
    this.velocityFilter = null;
    this.accelerationFilter = null;
  }

  sample(point, timestamp) {
    const previous = this.samples.length > 0
      ? this.samples[this.samples.length - 1].motion
      : { velocity: { x: 0, y: 0 }, acceleration: { x: 0, y: 0 } };

    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(timestamp)) {
      return previous;
    }

    if (this.samples.length > 0) {
      const dt = timestamp - this.samples[this.samples.length - 1].timestamp;
      if (dt < 0.0001) {
        return previous;
      }
      if (dt > this.config.hysteresisTimeInterval) {
        this.reset();
      }
    }

    this.positionFilter = emaFilter(point, this.positionFilter, this.config.positionSmoothing);
    const position = this.positionFilter;
    const entry = {
      timestamp,
      position,
      displacement: { x: 0, y: 0 },
      motion: { velocity: { x: 0, y: 0 }, acceleration: { x: 0, y: 0 } },
    };

    if (this.samples.length > 0) {
      const last = this.config.useSampleWindowForDifferentiation
        ? this.samples[0]
        : this.samples[this.samples.length - 1];
      const back = this.samples[this.samples.length - 1];
      const dt = timestamp - last.timestamp;
      entry.displacement = {
        x: position.x - back.position.x,
        y: position.y - back.position.y,
      };
      this.velocityFilter = emaFilter(
        { x: (position.x - last.position.x) / dt, y: (position.y - last.position.y) / dt },
        this.velocityFilter,
        this.config.velocitySmoothing
      );
      entry.motion.velocity = this.velocityFilter;

      const comp = (v) => (this.config.directionlessAcceleration ? Math.abs(v) : v);
      this.accelerationFilter = emaFilter(
        {
          x: (comp(entry.motion.velocity.x) - comp(last.motion.velocity.x)) / dt,
          y: (comp(entry.motion.velocity.y) - comp(last.motion.velocity.y)) / dt,
        },
        this.accelerationFilter,
        this.config.accelerationSmoothing
      );
      entry.motion.acceleration = this.accelerationFilter;
    }

    while (
      this.samples.length > 0 &&
      (timestamp - this.samples[0].timestamp > this.config.hysteresisTimeInterval ||
        this.samples.length >= this.config.maximumSampleCount)
    ) {
      this.samples.shift();
    }
    this.samples.push(entry);
    return entry.motion;
  }
}
