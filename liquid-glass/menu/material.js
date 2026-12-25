/**
 * Exact glass material, geometry, merging, and frost kernel math extracted from liquid-glass-main:
 *  - core/material.ts
 *  - core/geometry.ts
 *  - render/glass.ts
 *  - render/frost.ts
 */

export const MAX_SHAPES = 8;
export const CLEAR_PANEL_FROST = 3;

const MERGE_START_GAP = 7.33;
const MERGE_MAX_RADIUS = 24;

const MAX_CELL = 4;
const CELLS_PER_SIGMA = 2.5;
const MAX_TAPS = 16;
const MAX_PAIRS = MAX_TAPS / 2;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const clamp01 = (x) => clamp(x, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;

// ─── core/material.ts ───────────────────────────────────────────────────────────────────────

export function panelAmount(size) {
  return clamp01((size - 64) / 96);
}

export function tintAmountOf(amount) {
  if (amount === 'clear') return 0;
  if (amount === 'tinted') return 1;
  if (amount === undefined || amount === 'default' || !Number.isFinite(amount)) return 0.5;
  return clamp01(amount);
}

const LIGHTING = {
  light: { shine: 0.165, sheen: 0.099, hairline: 0.34, hairlineCap: 0.3 },
  dark: { shine: 0.22, sheen: 0.0825, hairline: 0.34, hairlineCap: 0 },
};

const FACE = {
  light: { frost: 10, lift: 128 / 255, gain: 0.55, curve: 0.06, saturation: 1.2 },
  dark: { frost: 10, lift: 30 / 255, gain: 0.83, curve: 0.405, saturation: 1.3 },
};

const RESTING_SHADOW_CONTROL = { x: 0, y: 7, blur: 4.4, spread: 0, color: [0, 0, 0, 0.012] };
const RESTING_SHADOW_PANEL = { x: 0, y: 8, blur: 24, spread: 0, color: [0, 0, 0, 0.06] };
const FLOATING_SHADOW_LIGHT = { x: 0, y: 8, blur: 48, spread: 0, color: [0, 0, 0, 0.12] };
const FLOATING_SHADOW_DARK = { x: 0, y: 8, blur: 48, spread: 0, color: [0, 0, 0, 0.18] };

function restingShadow(panel) {
  if (panel <= 0) return RESTING_SHADOW_CONTROL;
  if (panel >= 1) return RESTING_SHADOW_PANEL;
  const sigma = lerp(2.2, 12, panel);
  return {
    x: 0,
    y: lerp(7, 8, panel),
    blur: sigma * 2,
    spread: 0,
    color: [0, 0, 0, lerp(0.012, 0.06, panel)],
  };
}

function mixShadow(a, b, t) {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    blur: lerp(a.blur, b.blur, t),
    spread: lerp(a.spread, b.spread, t),
    color: [0, 0, 0, lerp(a.color[3], b.color[3], t)],
  };
}

function floatingShadow(dark) {
  return dark ? FLOATING_SHADOW_DARK : FLOATING_SHADOW_LIGHT;
}

export function resolveMaterial({
  kind = 'regular',
  appearance = 'dark',
  width = 44,
  height = 44,
  tint = null,
  floating = false,
  tintAmount = 'default',
  shadowLift = 0,
}) {
  const dark = appearance === 'dark';
  const shorter = Math.max(1, Math.min(width, height));
  const panel = floating ? 1 : panelAmount(shorter);
  const lighting = LIGHTING[appearance];
  const lifted = clamp01(shadowLift);
  const shadow = floating
    ? floatingShadow(dark)
    : lifted > 0
      ? mixShadow(restingShadow(panel), floatingShadow(dark), lifted)
      : restingShadow(panel);

  if (kind === 'clear') {
    return {
      kind,
      appearance,
      frost: floating ? CLEAR_PANEL_FROST : 0,
      bezel: Math.min(20, shorter * 0.36),
      pull: Math.min(1.3, 120 / shorter),
      falloff: 0,
      dispersion: 0.22,
      sharp: 0,
      rimSharp: 0,
      lift: 0,
      gain: 1,
      curve: 0,
      saturation: 1,
      shine: lighting.shine,
      sheen: lighting.sheen,
      hairline: lighting.hairline,
      hairlineCap: lighting.hairlineCap,
      tint,
      dim: 0,
      shadow,
      lightAngle: null,
    };
  }

  const amount = tintAmountOf(tintAmount);
  const face = FACE[appearance];
  const t = amount - 0.5;
  const range = 1 - (dark ? 0.3 : 0.5) * t;
  return {
    kind,
    appearance,
    frost: face.frost * (1 + 0.8 * t),
    bezel: Math.min(20, shorter * 0.25),
    pull: Math.min(1, 120 / shorter),
    falloff: 0,
    dispersion: 0,
    sharp: 0,
    rimSharp: 0,
    lift: dark ? face.lift : clamp01(face.lift * (1 + 0.5 * t)),
    gain: face.gain * range,
    curve: face.curve * range,
    saturation: face.saturation * (1 - 0.4 * t),
    shine: dark ? 0.275 : 0.198,
    sheen: lighting.sheen,
    hairline: dark ? 0.46 : 0.38,
    hairlineCap: lighting.hairlineCap,
    tint,
    dim: 0,
    shadow,
    lightAngle: null,
  };
}

export function frostGamma(material) {
  return material.appearance === 'dark' ? 0.8 : 1.4;
}

// ─── core/geometry.ts ───────────────────────────────────────────────────────────────────────

export const uniformRadii = (r) => [r, r, r, r];

export function fitRadii(radii, size) {
  const tl = Math.max(0, radii[0]);
  const tr = Math.max(0, radii[1]);
  const br = Math.max(0, radii[2]);
  const bl = Math.max(0, radii[3]);
  const w = size.width;
  const h = size.height;
  let factor = 1;
  const top = tl + tr;
  if (top > w) factor = Math.min(factor, top > 0 ? w / top : 0);
  const right = tr + br;
  if (right > h) factor = Math.min(factor, right > 0 ? h / right : 0);
  const bottom = br + bl;
  if (bottom > w) factor = Math.min(factor, bottom > 0 ? w / bottom : 0);
  const left = bl + tl;
  if (left > h) factor = Math.min(factor, left > 0 ? h / left : 0);
  return factor < 1 ? [tl * factor, tr * factor, br * factor, bl * factor] : [tl, tr, br, bl];
}

export function resolveRadii(spec, size) {
  if (spec === 'capsule') {
    const r = Math.max(0, Math.min(size.width, size.height) / 2);
    return [r, r, r, r];
  }
  if (typeof spec === 'number') {
    const r = Math.max(0, spec);
    return fitRadii([r, r, r, r], size);
  }
  return fitRadii(spec, size);
}

export function concentricRadii(inner, container, containerRadii, own) {
  const left = inner.x;
  const top = inner.y;
  const right = container.width - inner.x - inner.width;
  const bottom = container.height - inner.y - inner.height;
  const f0 = Math.max(0, containerRadii[0] - Math.max(top, left, 0));
  const f1 = Math.max(0, containerRadii[1] - Math.max(top, right, 0));
  const f2 = Math.max(0, containerRadii[2] - Math.max(bottom, right, 0));
  const f3 = Math.max(0, containerRadii[3] - Math.max(bottom, left, 0));
  const [o0, o1, o2, o3] = own;
  let r0 = Math.max(f0, o0);
  let r1 = Math.max(f1, o1);
  let r2 = Math.max(f2, o2);
  let r3 = Math.max(f3, o3);
  const w = inner.width;
  const h = inner.height;
  if (r0 + r3 > h) {
    const fa = f0 >= r0 && r0 > o0;
    const fb = f3 >= r3 && r3 > o3;
    if (fa && !fb) r3 = Math.max(0, h - Math.min(r0, h));
    else if (fb && !fa) r0 = Math.max(0, h - Math.min(r3, h));
    else { const k = h / (r0 + r3); r0 *= k; r3 *= k; }
    r0 = Math.min(r0, h); r3 = Math.min(r3, h);
  }
  if (r1 + r2 > h) {
    const fa = f1 >= r1 && r1 > o1;
    const fb = f2 >= r2 && r2 > o2;
    if (fa && !fb) r2 = Math.max(0, h - Math.min(r1, h));
    else if (fb && !fa) r1 = Math.max(0, h - Math.min(r2, h));
    else { const k = h / (r1 + r2); r1 *= k; r2 *= k; }
    r1 = Math.min(r1, h); r2 = Math.min(r2, h);
  }
  if (r0 + r1 > w) {
    const fa = f0 >= r0 && r0 > o0;
    const fb = f1 >= r1 && r1 > o1;
    if (fa && !fb) r1 = Math.max(0, w - Math.min(r0, w));
    else if (fb && !fa) r0 = Math.max(0, w - Math.min(r1, w));
    else { const k = w / (r0 + r1); r0 *= k; r1 *= k; }
    r0 = Math.min(r0, w); r1 = Math.min(r1, w);
  }
  if (r3 + r2 > w) {
    const fa = f3 >= r3 && r3 > o3;
    const fb = f2 >= r2 && r2 > o2;
    if (fa && !fb) r2 = Math.max(0, w - Math.min(r3, w));
    else if (fb && !fa) r3 = Math.max(0, w - Math.min(r2, w));
    else { const k = w / (r3 + r2); r3 *= k; r2 *= k; }
    r3 = Math.min(r3, w); r2 = Math.min(r2, w);
  }
  return [r0, r1, r2, r3];
}

// ─── render/glass.ts ────────────────────────────────────────────────────────────────────────

export function mergeRadius(a, b) {
  const largest = Math.min(a.merge || 0, b.merge || 0, MERGE_MAX_RADIUS * 4);
  if (largest <= 0) return 0;
  const start = (MERGE_START_GAP * largest) / MERGE_MAX_RADIUS;
  const dx = Math.abs(a.rect.x + a.rect.width / 2 - (b.rect.x + b.rect.width / 2)) - (a.rect.width + b.rect.width) / 2;
  const dy = Math.abs(a.rect.y + a.rect.height / 2 - (b.rect.y + b.rect.height / 2)) - (a.rect.height + b.rect.height) / 2;
  const gap = Math.max(dx, dy);
  const t = Math.min(1, Math.max(0, (start - gap) / start));
  return largest * t * t * (3 - 2 * t);
}

export function arrangeShapes(rawShapes) {
  const bodies = [];
  const pills = [];
  for (const s of rawShapes) {
    if (!s || s.alpha <= 0 || s.rect.width <= 0 || s.rect.height <= 0) continue;
    if (s.role === 'body') bodies.push(s);
    else if (s.role === 'pill') pills.push(s);
  }
  const shapes = bodies.concat(pills).slice(0, MAX_SHAPES);
  const bodyEnd = Math.min(bodies.length, MAX_SHAPES);
  const lensEnd = bodyEnd;
  const merge = shapes.map((s, index) => {
    const first = index < bodyEnd ? 0 : lensEnd;
    let r = 0;
    for (let other = first; other < index; other++) {
      r = Math.max(r, mergeRadius(shapes[other], s));
    }
    return r;
  });
  return { shapes, bodyEnd, lensEnd, merge };
}

export function menuBody(rect, radius, merge = 0, alpha = 1, tint = null, light = 0) {
  const corner = Math.min(radius, rect.width / 2, rect.height / 2);
  return {
    role: 'body',
    rect,
    radii: [corner, corner, corner, corner],
    lift: 0,
    magnify: 1,
    alpha,
    merge,
    tint,
    light,
    smoothing: 1,
  };
}

// ─── render/frost.ts ────────────────────────────────────────────────────────────────────────

export function frostCell(sigma) {
  const cell = Math.min(MAX_CELL, Math.max(1, sigma / CELLS_PER_SIGMA));
  return Math.max(cell, (2.5 * sigma) / MAX_TAPS);
}

export function frostTaps(sigma) {
  return Math.min(MAX_TAPS, Math.ceil((2.5 * sigma) / frostCell(sigma)));
}

export function gaussianWeights(sigma) {
  const weights = new Float32Array(MAX_TAPS);
  const s = Math.fround(Math.max(sigma, 0.01));
  const variance = Math.fround(s * s);
  for (let tap = 1; tap <= MAX_TAPS; tap++) {
    const exponent = Math.fround(Math.fround(-0.5 * tap * tap) / variance);
    weights[tap - 1] = Math.exp(exponent);
  }
  return weights;
}

export function gaussianLinearKernel(sigma, taps) {
  const weights = gaussianWeights(sigma);
  const clamped = Math.min(MAX_TAPS, Math.max(0, taps));
  let total = 1;
  for (let tap = 1; tap <= clamped; tap++) total += 2 * (weights[tap - 1] || 0);
  const invTotal = 1 / total;
  const kernel = new Float32Array(MAX_PAIRS * 2);
  let pairs = 0;
  for (let tap = 1; tap <= clamped; tap += 2) {
    const w1 = (weights[tap - 1] || 0) * invTotal;
    if (tap + 1 <= clamped) {
      const w2 = (weights[tap] || 0) * invTotal;
      const combined = w1 + w2;
      kernel[pairs * 2] = combined > 0 ? (tap * w1 + (tap + 1) * w2) / combined : tap;
      kernel[pairs * 2 + 1] = combined;
    } else {
      kernel[pairs * 2] = tap;
      kernel[pairs * 2 + 1] = w1;
    }
    pairs += 1;
  }
  return { center: invTotal, pairs, kernel };
}
