/**
 * Exact spring physics, menu morph, press deformation, highlight pill, and submenu motion
 * extracted from liquid-glass-main:
 *  - core/spring.ts
 *  - motion/constants.ts
 *  - motion/menu.ts
 *  - motion/press.ts
 *  - motion/highlight.ts
 *  - react/submenu-motion.ts
 */

import { clamp, clamp01, lerp, concentricRadii, resolveRadii } from './material.js';

// ─── core/spring.ts ─────────────────────────────────────────────────────────────────────────

export const springRest = { displacement: 1e-4, speed: 1e-3 };

export const createSpring = (value = 0) => ({
  value,
  velocity: 0,
  target: value,
  params: null,
  active: false,
});

export function springTo(spring, target, params, velocity) {
  spring.target = target;
  spring.params = params;
  spring.active = true;
  if (velocity !== undefined) spring.velocity = velocity;
}

export function springSet(spring, value) {
  spring.value = value;
  spring.target = value;
  spring.velocity = 0;
  spring.active = false;
}

export function stepSpring(spring, dt) {
  const params = spring.params;
  if (!spring.active || !params || !(dt > 0)) return spring.active;
  const x0 = spring.value - spring.target;
  const v0 = spring.velocity;
  const omega = (2 * Math.PI) / params.response;
  const zeta = params.dampingRatio;
  let offset;
  let velocity;
  if (zeta < 1) {
    const zw = zeta * omega;
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zw * dt);
    const b = (v0 + zw * x0) / wd;
    const cos = Math.cos(wd * dt);
    const sin = Math.sin(wd * dt);
    offset = decay * (x0 * cos + b * sin);
    velocity = decay * ((b * wd - zw * x0) * cos - (x0 * wd + zw * b) * sin);
  } else if (zeta === 1) {
    const b = v0 + omega * x0;
    const decay = Math.exp(-omega * dt);
    const displacement = x0 + b * dt;
    offset = displacement * decay;
    velocity = (b - omega * displacement) * decay;
  } else {
    const zw = zeta * omega;
    const root = omega * Math.sqrt(zeta * zeta - 1);
    const r1 = -zw + root;
    const r2 = -zw - root;
    const c2 = (v0 - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);
    offset = c1 * e1 + c2 * e2;
    velocity = c1 * r1 * e1 + c2 * r2 * e2;
  }
  const crossed = params.clamp === true && (offset === 0 || (x0 !== 0 && Math.sign(offset) !== Math.sign(x0)));
  const resting = Math.abs(offset) < springRest.displacement && Math.abs(velocity) < springRest.speed;
  if (crossed || resting) {
    spring.value = spring.target;
    spring.velocity = 0;
    spring.active = false;
  } else {
    spring.value = spring.target + offset;
    spring.velocity = velocity;
  }
  return spring.active;
}

export function cubicBezier([x1, y1, x2, y2], x, steps = 24) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let low = 0;
  let high = 1;
  let s = x;
  for (let i = 0; i < steps; i++) {
    s = (low + high) / 2;
    const r = 1 - s;
    const cx = 3 * r * r * s * x1 + 3 * r * s * s * x2 + s * s * s;
    if (cx < x) low = s;
    else high = s;
  }
  const r = 1 - s;
  return 3 * r * r * s * y1 + 3 * r * s * s * y2 + s * s * s;
}

// ─── motion/menu.ts ─────────────────────────────────────────────────────────────────────────

const EJECT = { dampingRatio: 0.75, response: 0.35 };
const ABSORB = { dampingRatio: 0.8, response: 0.49 };
const KICK = { dampingRatio: 1, response: 0.14 };
const BLUR_IN = { dampingRatio: 1, response: 0.21 };
const BLUR_OUT = { dampingRatio: 0.8, response: 0.315 };
const VEIL = { dampingRatio: 1, response: 0.17 };
const UNION_IN = { dampingRatio: 1, response: 0.07 };
const UNION_OUT = { dampingRatio: 1, response: 0.42 };
const LABEL_CLOSE = { dampingRatio: 1, response: 0.114 };

function stepChannel(s, start, elapsed, dt, delay, target, params) {
  if (start < delay && elapsed >= delay) {
    stepSpring(s, delay - start);
    springTo(s, target, params);
    return stepSpring(s, elapsed - delay);
  }
  return stepSpring(s, dt);
}

const smooth = (value) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

export function createMorph() {
  return {
    open: createSpring(0),
    kick: createSpring(0),
    groupKick: createSpring(0),
    scale: createSpring(1),
    round: createSpring(1),
    label: createSpring(0),
    trigger: createSpring(1),
    union: createSpring(0),
    veil: createSpring(0),
    elapsed: 0,
  };
}

export function retargetMorph(m, opening, instant = false) {
  m.elapsed = 0;
  const end = Number(opening);
  const main = opening ? EJECT : ABSORB;
  springTo(m.open, end, main);
  springTo(m.trigger, 1 - end, main);
  springTo(m.veil, end, VEIL);
  springTo(m.kick, instant ? 0 : 1, KICK);
  springTo(m.groupKick, instant || opening ? 0 : 1, ABSORB);
  springTo(m.round, opening && instant ? 0 : 1, main);
  springTo(m.scale, instant ? 1 : 2, BLUR_IN);
  springTo(m.union, instant ? 0 : 20, UNION_IN);
  springTo(m.label, end, opening ? BLUR_IN : LABEL_CLOSE);
  if (instant) {
    for (const k of ['open', 'trigger', 'veil', 'kick', 'groupKick', 'round', 'scale', 'union', 'label']) {
      springSet(m[k], m[k].target);
    }
  }
}

export function stepMorph(m, dt) {
  const opening = m.open.target === 1;
  const main = opening ? EJECT : ABSORB;
  const start = m.elapsed;
  const elapsed = (m.elapsed = start + dt);
  let moving = stepSpring(m.open, dt);
  moving = stepSpring(m.label, dt) || moving;
  moving = stepSpring(m.trigger, dt) || moving;
  moving = stepSpring(m.veil, dt) || moving;
  moving = stepChannel(m.kick, start, elapsed, dt, 0.07, 0, main) || moving;
  moving = stepChannel(m.groupKick, start, elapsed, dt, 0.105, 0, ABSORB) || moving;
  moving = stepChannel(m.scale, start, elapsed, dt, opening ? 0.084 : 0.07, 1, BLUR_OUT) || moving;
  moving = stepChannel(m.union, start, elapsed, dt, opening ? 0.21 : 0.07, 0, UNION_OUT) || moving;
  moving = stepChannel(m.round, start, elapsed, dt, 0.07, opening ? 0 : 1, main) || moving;
  return moving;
}

export function morphFrame(m, at) {
  const { panel: p, button: b, seedless } = at;
  const vertical = at.side === 'top' || at.side === 'bottom';
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  const dx = p.x + p.width / 2 - bx;
  const dy = p.y + p.height / 2 - by;
  const h = Math.max(0, m.open.value);
  const seed = seedless ? 0 : (b.height * 0.5) / Math.max(1, p.width, p.height);
  const panelScale = lerp(seed, 1, h);
  const width = p.width * panelScale;
  const height = lerp(p.width, p.height, h) * panelScale;
  const travel = seedless ? 0 : 0.25 * h;
  const edge = at.side === 'top' ? 1 : at.side === 'bottom' ? 0 : 0.5;
  const kick = (seedless && !at.kicked) || !vertical
    ? 0
    : (1 - 2 * edge) * Math.max(0.5, clamp01((p.height - 60) / 140));
  const x = bx + dx * h - width / 2;
  const y = by + dy * h + 80 * kick * m.kick.value * panelScale - height / 2;
  const press = at.pressed;
  const flight = seedless ? 1 : smooth((h - 0.06) / 0.2);
  const remaining = lerp(1, Math.max(0, m.trigger.value), flight);
  const scale = remaining * (press && b.width ? press.width / b.width : 1);
  const scaleY = remaining * (press && b.height ? press.height / b.height : 1);
  const bw = b.width * scale;
  const bh = b.height * scaleY;
  const radius = Math.max(0, Math.min(width, height) / 2);
  const pressX = (press ? press.x + (press.width - b.width) / 2 : 0) * remaining;
  const pressY = (press ? press.y + (press.height - b.height) / 2 : 0) * remaining;
  let tx = dx * travel + pressX;
  let ty = dy * travel - 40 * kick * m.groupKick.value * scaleY + pressY;

  if (!seedless && scale > 0) {
    const cx = x + width / 2;
    const cy = y + radius + (height - 2 * radius) * edge;
    const vx = cx - bx - tx;
    const vy = cy - by - ty;
    const reach = 0.86 * (radius + Math.min(bw, bh) / 2);
    const join = clamp01(1 - reach / Math.max(1, Math.hypot(vx, vy))) * clamp01(Math.abs(m.open.velocity) / 3);
    tx += vx * join;
    ty += vy * join;
  }
  tx = lerp(pressX, tx, flight);
  ty = lerp(pressY, ty, flight);

  const there = Math.pow(clamp01(h), 1.2);
  return {
    panel: { x, y, width, height },
    corner: Math.min(radius, lerp(at.radius, p.width, clamp01(m.round.value)) * panelScale),
    button: { x: bx + tx - bw / 2, y: by + ty - bh / 2, width: bw, height: bh },
    buttonScale: scale,
    buttonScaleY: scaleY,
    tx,
    ty,
    merge: seedless ? 0 : Math.max(0, m.union.value) * flight,
    grown: h,
    alpha: seedless ? there * clamp01(m.veil.value) : 1,
    iconAlpha: seedless ? 1 - clamp01(h) : clamp01(remaining),
    contentAlpha: clamp01(m.label.value) * there,
    contentScale: 1 + 0.3 * (m.scale.value - 1),
    blur: 2.5 * clamp01(m.scale.value - 1),
    shift: {
      x: x + width / 2 - p.x - p.width / 2,
      y: y + height / 2 - p.y - p.height / 2,
    },
  };
}

export function contentBlur(radius, alpha) {
  if (alpha < 0.01) return '';
  const px = Math.round(radius);
  return px > 0 ? `blur(${px}px)` : '';
}

export const morphGone = (state) => state.veil.value < 0.004 && state.label.value < 0.004;

// ─── motion/press.ts ────────────────────────────────────────────────────────────────────────

const PRESS_PULL_LIMIT = 32;
const LIGHT_ON = { response: 0.1, dampingRatio: 1 };
const LIGHT_OFF = { response: 0.5, dampingRatio: 1 };

function pullAmount(p, start, length, limit, threshold) {
  const travel = p - start;
  const inside = clamp(p, 0, length) - clamp(start, 0, length);
  return Math.sign(travel) * Math.min(limit / Math.max(1, length), (Math.abs(travel) - 0.75 * Math.abs(inside)) / threshold);
}

function settleAxis(axis, unit) {
  if (Math.abs(axis.value - axis.target) * unit < 0.01 && Math.abs(axis.velocity) * unit < 0.2) {
    springSet(axis, axis.target);
  }
}

function flexSize(width, height) {
  const long = Math.max(width, height);
  const compact = long < 120;
  const t = compact ? 0 : clamp((Math.min(width, height) - 44) / 116, 0, 1);
  const sp = compact ? 0 : clamp((long - 44) / 116, 0, 1);
  return {
    scale: long > 0 ? 1 + (16 - 12 * t) / long : 1,
    threshold: compact ? 2000 : 6000 + 18000 * t,
    tracking: { response: 0.262 + 0.052 * sp, dampingRatio: 0.625 },
    release: { response: 0.4 - 0.04 * sp, dampingRatio: 0.375 + 0.225 * sp },
  };
}

export function createPressMachine() {
  let width = 44;
  let height = 44;
  let spec = flexSize(width, height);
  let held = false;
  let sampled = false;
  let originX = 22;
  let originY = 22;
  const growth = createSpring(1);
  const x = createSpring(0);
  const y = createSpring(0);
  const strain = createSpring(0);
  const light = createSpring(0);

  function target(active, px = originX, py = originY) {
    const sp = active ? spec.tracking : spec.release;
    const dx = pullAmount(px, originX, width, PRESS_PULL_LIMIT, spec.threshold);
    const dy = pullAmount(py, originY, height, PRESS_PULL_LIMIT, spec.threshold);
    springTo(growth, active ? spec.scale : 1, sp);
    springTo(x, dx * width, sp);
    springTo(y, dy * height, sp);
    springTo(strain, Math.abs(dx) - Math.abs(dy), sp);
    springTo(light, Number(active), active ? LIGHT_ON : LIGHT_OFF);
  }

  return {
    get pressed() { return held; },
    size(w, h) {
      if (width === w && height === h) return;
      width = w; height = h;
      spec = flexSize(w, h);
      if (held) target(true);
    },
    press(point) {
      originX = point ? point.x : width / 2;
      originY = point ? point.y : height / 2;
      sampled = false;
      held = true;
      target(true);
    },
    move(point) {
      if (!held) return;
      target(true, point.x, point.y);
    },
    release() {
      if (!held) return;
      held = false;
      if (sampled) target(false);
    },
    advance(dt) {
      stepSpring(growth, dt);
      stepSpring(x, dt);
      stepSpring(y, dt);
      stepSpring(strain, dt);
      stepSpring(light, dt);
      if (!sampled && dt > 0) {
        sampled = true;
        if (!held && light.target) target(false);
      }
      if (!held && sampled) {
        const extent = Math.max(width, height);
        settleAxis(x, 1);
        settleAxis(y, 1);
        settleAxis(growth, extent);
        settleAxis(strain, extent);
      }
      const scale = growth.value;
      const sx = Math.max(0.01, scale + strain.value);
      const sy = Math.max(0.01, scale - strain.value);
      const bw = width * sx;
      const bh = height * sy;
      return {
        body: { x: width / 2 + x.value * sx - bw / 2, y: height / 2 + y.value * sy - bh / 2, width: bw, height: bh },
        scale,
        sx,
        sy,
        light: light.value,
        moving: growth.active || x.active || y.active || strain.active || light.active,
      };
    },
  };
}

// ─── motion/highlight.ts ────────────────────────────────────────────────────────────────────

const HIGHLIGHT = {
  fade: { dampingRatio: 1, response: 0.28 },
  slide: { dampingRatio: 0.9, response: 0.15 },
  leadSeconds: 0.012,
  maxLead: 0.18,
};

function lead(axis, size) {
  const distance = axis.target - axis.value;
  if (axis.velocity * distance <= 0) return 0;
  return Math.sign(distance) * Math.min(Math.abs(distance), Math.abs(axis.velocity) * HIGHLIGHT.leadSeconds, size * HIGHLIGHT.maxLead);
}

export function createHighlightMachine() {
  const x = createSpring(0);
  const y = createSpring(0);
  const width = createSpring(0);
  const height = createSpring(0);
  const alpha = createSpring(0);
  let key = undefined;
  let shown = false;

  const place = (r, slide) => {
    if (slide) {
      springTo(x, r.x, HIGHLIGHT.slide);
      springTo(y, r.y, HIGHLIGHT.slide);
      springTo(width, r.width, HIGHLIGHT.slide);
      springTo(height, r.height, HIGHLIGHT.slide);
    } else {
      springSet(x, r.x);
      springSet(y, r.y);
      springSet(width, r.width);
      springSet(height, r.height);
    }
  };

  return {
    target(rect, nextKey) {
      if (!rect) {
        if (shown) springTo(alpha, 0, HIGHLIGHT.fade);
        shown = false;
        key = undefined;
        return;
      }
      if (alpha.value < 0.01 && !shown) place(rect, false);
      else if (nextKey !== undefined && nextKey === key) {
        const dx = rect.x - x.target;
        const dy = rect.y - y.target;
        if (dx !== 0 || dy !== 0 || rect.width !== width.target || rect.height !== height.target) {
          x.value += dx; y.value += dy;
          x.target = rect.x; y.target = rect.y;
          if (!x.active) springSet(x, rect.x);
          if (!y.active) springSet(y, rect.y);
          springTo(width, rect.width, HIGHLIGHT.slide);
          springTo(height, rect.height, HIGHLIGHT.slide);
        }
      } else place(rect, true);
      key = nextKey;
      if (!shown) springTo(alpha, 1, HIGHLIGHT.fade);
      shown = true;
    },
    advance(dt) {
      let moving = stepSpring(x, dt);
      moving = stepSpring(y, dt) || moving;
      moving = stepSpring(width, dt) || moving;
      moving = stepSpring(height, dt) || moving;
      moving = stepSpring(alpha, dt) || moving;
      const dx = lead(x, width.value);
      const dy = lead(y, height.value);
      return {
        rect: {
          x: x.value + Math.min(dx, 0),
          y: y.value + Math.min(dy, 0),
          width: width.value + Math.abs(dx),
          height: height.value + Math.abs(dy),
        },
        alpha: Math.max(0, Math.min(1, alpha.value)),
        moving,
      };
    },
  };
}

export function highlightPillShape(frame, ownRadius, containerRect, containerRadius, tint = null) {
  if (frame.alpha <= 0.001 || frame.rect.width <= 0 || frame.rect.height <= 0) return null;
  const own = resolveRadii(ownRadius, frame.rect);
  const localInner = {
    x: frame.rect.x - containerRect.x,
    y: frame.rect.y - containerRect.y,
    width: frame.rect.width,
    height: frame.rect.height,
  };
  const radii = concentricRadii(
    localInner,
    { width: containerRect.width, height: containerRect.height },
    [containerRadius, containerRadius, containerRadius, containerRadius],
    own,
  );
  return {
    role: 'pill',
    rect: frame.rect,
    radii,
    lift: 0,
    magnify: 1,
    alpha: frame.alpha,
    merge: 0,
    tint,
    light: 0,
    smoothing: 1,
  };
}

// ─── react/submenu-motion.ts ────────────────────────────────────────────────────────────────

export const SUBMENU_SEED = 0.4;
export const SUBMENU_STACK_INSET = 6;
export const SUBMENU_DISMISS_MS = 84;
export const SUBMENU_RECEDE = 0.03125;
export const SUBMENU_DISMISS_CURVE = [0.22, 0.62, 0.34, 1];
export const SUBMENU_OPEN_SPRING = { dampingRatio: 0.82, response: 0.32 };
export const SUBMENU_CLOSE_SPRING = { dampingRatio: 1, response: 0.22 };

export function submenuFrame(p, panelRect, side, stacked, radius) {
  const { width, height } = panelRect;
  if (stacked) {
    const start = Math.min(64, height);
    const inset = (1 - p) * SUBMENU_STACK_INSET;
    return {
      box: { x: panelRect.x + inset, y: panelRect.y, width: Math.max(1, width - 2 * inset), height: Math.max(1, start + (height - start) * p) },
      localBox: { x: inset, y: 0, width: Math.max(1, width - 2 * inset), height: Math.max(1, start + (height - start) * p) },
      corner: radius,
      alpha: clamp01(p * 2.5),
      rows: clamp01(p * 4),
    };
  }
  const scale = SUBMENU_SEED + (1 - SUBMENU_SEED) * p;
  const w = Math.max(1, width * scale);
  const h = Math.max(1, height * scale);
  const lx = side === 'left' ? width - w : 0;
  return {
    box: { x: panelRect.x + lx, y: panelRect.y, width: w, height: h },
    localBox: { x: lx, y: 0, width: w, height: h },
    corner: radius * scale,
    alpha: clamp01(p * 2.2),
    rows: smooth((p - 0.55) / 0.4),
  };
}
