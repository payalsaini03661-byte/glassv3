/**
 * 1:1 port of Source/Glass/GlassMaterialProvider/GlassMaterialProvider.cpp
 * and Source/Glass/GlassLayers/GlassLayers.cpp
 */

const PI = Math.PI;

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function shorterSide(size) {
  return Math.max(0, Math.min(size.width, size.height));
}

function highlightSpread(m) {
  return lerp(80 * PI / 180, PI / 2, clamp((m - 96) / 96, 0, 1));
}

export function makeLuminanceChromaMatrix(luminanceGain, chromaGain, bias) {
  const lumaRed = 0.2126;
  const lumaGreen = 0.7152;
  const lumaBlue = 0.0722;
  const lumaDiff = luminanceGain - chromaGain;
  const r = lumaDiff * lumaRed;
  const g = lumaDiff * lumaGreen;
  const b = lumaDiff * lumaBlue;
  return [
    chromaGain + r, g, b, 0, bias,
    r, chromaGain + g, b, 0, bias,
    r, g, chromaGain + b, 0, bias,
    0, 0, 0, 1, 0,
  ];
}

// GlassLayers.cpp: highlightVibrancy
export const HIGHLIGHT_VIBRANCY = makeLuminanceChromaMatrix(0.912, 1.1765, 0.147);

// Exact struct defaults from UiUi GlassMaterialProvider.h (ResolvedGlass{})
export function createDefaultGlass() {
  return {
    gradientOvalization: 0,
    innerRefractionAmount: 0,
    innerRefractionHeight: 0,
    outerRefractionAmount: 0,
    outerRefractionHeight: 0,
    outerRefractionDistance: 0,
    outerRefractionOpacity: 0,
    blurRadius: 0,
    blurDistance: 0,
    blurDistance1: 0,
    blurOpacity0: 0,
    blurOpacity1: 0,
    blurOpacity2: 0,
    blurOpacity3: 0,
    blurFillRadius: 0,
    blurFillDarkenOpacity: 0,
    blurFillLightenOpacity: 0,
    blurFillNormalOpacity: 0,
    faceWhite: 1,
    faceBlack: 0,
    faceSaturation: 1,
    faceFillOpacity: 0,
    faceOpacity: 0,
    faceMaxLuminance: 1,
    bleed: 0,
    bleedBlurRadius: 0,
    bleedOpacity: 0,
    bleedDistance: 0,
    bleedWhite: 1,
    bleedBlack: 0,
    bleedSaturation: 1,
    bleedDarkenBlend: true,
    ringShadowWidth: 0,
    ringShadowBlurRadius: 0,
    ringShadowOffset: 0,
    ringShadowOpacity: 0,
    ringShadowMask: 1,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: 0,
    shadowColor: { r: 0, g: 0, b: 0, a: 0.3 },
    lightingAmount: 0,
    lightingHeight: 0,
    lightingSpread: 0,
    lightingOffset: 0,
    lightingColorBias: -0.3,
    highlightSpread: 0,
    aberrationAmount: 0,
    aberrationOffset: 0,
    aberrationAngle: 0,
    aberrationHeight: 0,
    foregroundRefractionHeight: 0,
    foregroundRefractionOffset: 0,
    foregroundEdgeStart: 0,
    foregroundEdgeOpacityEnd: 0,
    contentLensingAmount: 0,
    contentLensingHeight: 0,
  };
}

// Exact ResolvedGlass::identity() from GlassMaterialProvider.cpp:178-195
export function createIdentityGlass() {
  const result = createDefaultGlass();
  result.faceWhite = 1;
  result.faceSaturation = 1;
  result.ringShadowBlurRadius = 1;
  result.ringShadowMask = 1;
  result.shadowOffset = 8;
  result.lightingAmount = 0.4;
  result.lightingSpread = 5 * PI / 12;
  result.highlightSpread = 80 * PI / 180;
  result.aberrationAngle = PI / 2;
  result.aberrationHeight = 6.6;
  result.foregroundRefractionHeight = 16;
  result.foregroundRefractionOffset = -3.3;
  result.foregroundEdgeOpacityEnd = 1;
  return result;
}

function resolveRegular(size, dark) {
  const m = shorterSide(size);
  const t = clamp((m - 64) / 96, 0, 1);
  const result = createDefaultGlass();
  result.innerRefractionAmount = -Math.min(m / 2, 60);
  result.innerRefractionHeight = Math.min(m / 4, 20);
  result.outerRefractionAmount = Math.max(16, m / 4);
  result.outerRefractionHeight = Math.max(16, m / 5);
  result.outerRefractionDistance = -1;
  result.outerRefractionOpacity = 0.6;
  result.blurRadius = 5;
  result.blurDistance = -m / 2;
  result.blurDistance1 = -1;
  result.blurOpacity0 = 0.8 * t;
  result.blurOpacity1 = 0.4 * t;
  result.blurOpacity2 = 0.5;
  result.blurOpacity3 = 1;
  result.blurFillRadius = 8;
  result.blurFillDarkenOpacity = dark ? 0.9 : 0;
  result.blurFillLightenOpacity = dark ? 0 : 0.9;
  result.blurFillNormalOpacity = 0.5;
  result.faceWhite = dark ? 1.125 : 1.03;
  result.faceBlack = dark ? 0.125 : 0.4;
  result.faceSaturation = dark ? 1.3 : 1.2;
  result.faceFillOpacity = dark ? 0 : 0.2;
  result.faceOpacity = 1;
  result.faceMaxLuminance = dark ? Math.max(0.35, 0.6 * (1 - t)) : 0.94;
  result.bleed = 0.35 * m;
  result.bleedBlurRadius = t > 0 ? Math.min(0.35 * m, 160) : 0;
  result.bleedOpacity = (dark ? 0.8 : 0.5) * t;
  result.gradientOvalization = result.bleedOpacity > 0 ? 0.5 : 0;
  result.bleedDistance = 1;
  result.bleedWhite = dark ? 0.5 : 1;
  result.bleedBlack = dark ? 0.125 : 0.9;
  result.bleedSaturation = dark ? 1 : 1.2;
  result.bleedDarkenBlend = !dark;
  result.ringShadowWidth = 4;
  result.ringShadowBlurRadius = 5;
  result.ringShadowOffset = 8;
  result.ringShadowOpacity = 0.06;
  result.ringShadowMask = 1;
  result.shadowOpacity = lerp(0.04, dark ? 0.6 : 0.4, t);
  result.shadowRadius = lerp(4, 24, t);
  result.shadowOffset = 8;
  result.shadowColor = { r: 0, g: 0, b: 0, a: 0.3 };
  result.lightingAmount = 0.4;
  result.lightingHeight = 8 / 15;
  result.lightingSpread = dark ? 5 * PI / 12 : 106 * PI / 180;
  result.highlightSpread = highlightSpread(m);
  result.aberrationAmount = 0;
  return result;
}

function resolveClear(size) {
  const m = shorterSide(size);
  const result = createDefaultGlass();
  result.shadowColor = { r: 0, g: 0, b: 0, a: 0.1 };
  result.ringShadowMask = 0;
  result.innerRefractionAmount = -Math.min(0.65 * m, 60);
  result.innerRefractionHeight = Math.min(0.36 * m, 20);
  result.outerRefractionAmount = 0.2 * m;
  result.outerRefractionHeight = 0.125 * m;
  result.outerRefractionDistance = -1;
  result.blurRadius = 0.75;
  result.blurDistance = -m / 2;
  result.blurDistance1 = -1;
  result.blurOpacity0 = 1;
  result.blurOpacity1 = 0.5;
  result.blurOpacity2 = 0.5;
  result.blurOpacity3 = 1;
  result.faceWhite = 1.08;
  result.faceBlack = 0.125;
  result.faceSaturation = 1.06;
  result.faceOpacity = 1;
  result.bleedDistance = 1;
  result.bleedBlack = 0.75;
  result.bleedSaturation = 1.2;
  result.shadowOffset = 8;
  result.lightingAmount = 0.4;
  result.lightingHeight = 8 / 15;
  result.lightingSpread = 5 * PI / 12;
  result.highlightSpread = highlightSpread(m);
  return result;
}

function resolveLens(size, control, dark, displayScale, controlTint = null) {
  const m = shorterSide(size);
  const result = createDefaultGlass();
  result.innerRefractionAmount = Math.max((control ? -0.15 : -0.3) * m, -60);
  result.innerRefractionHeight = Math.min((control ? 0.1 : 0.18) * m, 20);
  result.outerRefractionDistance = -1;
  result.blurDistance = -10;
  result.faceBlack = control ? 0 : 0.1;
  result.faceOpacity = 1;
  result.bleedDistance = 1;
  result.bleedDarkenBlend = !dark;
  result.ringShadowWidth = 4;
  result.ringShadowBlurRadius = 3;
  result.ringShadowOffset = 8;
  result.ringShadowOpacity = control ? 0.1 : (dark ? 0.4 : 0.15);
  result.ringShadowMask = 0;
  result.shadowOpacity = control ? 0.001 : 0.0018;
  result.shadowRadius = 8;
  result.shadowOffset = 7;
  result.shadowColor = { r: 0, g: 0, b: 0, a: 1 };
  // GlassMaterialProvider.cpp:144-160 — slider control tint shadow
  if (!control && controlTint) {
    const minimum = Math.min(controlTint.r, controlTint.g, controlTint.b);
    const maximum = Math.max(controlTint.r, controlTint.g, controlTint.b);
    const lightness = (minimum + maximum) * 0.5;
    const denominator = 1 - Math.abs(2 * lightness - 1);
    const factor = denominator > 0 ? 0.225 / denominator : 0;
    result.shadowColor = {
      r: 0.45 + (controlTint.r - lightness) * factor,
      g: 0.45 + (controlTint.g - lightness) * factor,
      b: 0.45 + (controlTint.b - lightness) * factor,
      a: 1,
    };
  }
  result.lightingAmount = 0.5;
  result.lightingHeight = 1;
  result.lightingSpread = 2 * PI / 3;
  result.lightingOffset = -2 / (displayScale > 0 ? displayScale : 1);
  result.highlightSpread = highlightSpread(m);
  result.aberrationAmount = control ? m / 19 : 0;
  result.aberrationOffset = m / 1.8;
  result.aberrationAngle = -PI / 12;
  result.foregroundEdgeStart = -14;
  result.contentLensingAmount = control ? -0.2 * m : 0;
  result.contentLensingHeight = control ? 0.16 * m : 0;
  return result;
}

function withPixelLengthLighting(glass, displayScale) {
  const pixelLength = 1 / (displayScale > 0 ? displayScale : 1);
  glass.lightingHeight = pixelLength < 0.5 ? 1.6 * pixelLength : pixelLength;
  glass.lightingOffset = pixelLength < 0.5 ? -1.6 * pixelLength : -pixelLength;
  glass.lightingColorBias = pixelLength < 0.5 ? -0.3 : -0.25;
  return glass;
}

export function resolveGlass(variant, size, style, displayScale = 3, controlTint = null) {
  const dark = style === 'dark';
  switch (variant) {
    case 'regular':
      return withPixelLengthLighting(resolveRegular(size, dark), displayScale);
    case 'light':
      return withPixelLengthLighting(resolveRegular(size, false), displayScale);
    case 'dark':
      return withPixelLengthLighting(resolveRegular(size, true), displayScale);
    case 'clear':
      return withPixelLengthLighting(resolveClear(size), displayScale);
    case 'control':
      return resolveLens(size, true, dark, displayScale, null);
    case 'slider':
      return resolveLens(size, false, dark, displayScale, controlTint);
    default:
      return withPixelLengthLighting(resolveRegular(size, dark), displayScale);
  }
}

const INTERPOLATED_KEYS = [
  'gradientOvalization', 'innerRefractionAmount', 'innerRefractionHeight',
  'outerRefractionAmount', 'outerRefractionHeight', 'outerRefractionDistance',
  'outerRefractionOpacity', 'blurRadius', 'blurDistance', 'blurDistance1',
  'blurOpacity0', 'blurOpacity1', 'blurOpacity2', 'blurOpacity3',
  'blurFillRadius', 'blurFillDarkenOpacity', 'blurFillLightenOpacity',
  'blurFillNormalOpacity', 'faceWhite', 'faceBlack', 'faceSaturation',
  'faceFillOpacity', 'faceOpacity', 'faceMaxLuminance', 'bleed',
  'bleedBlurRadius', 'bleedOpacity', 'bleedDistance', 'bleedWhite',
  'bleedBlack', 'bleedSaturation', 'ringShadowWidth', 'ringShadowBlurRadius',
  'ringShadowOffset', 'ringShadowOpacity', 'ringShadowMask', 'shadowOpacity',
  'shadowRadius', 'shadowOffset', 'lightingAmount', 'lightingHeight',
  'lightingSpread', 'lightingOffset', 'lightingColorBias', 'highlightSpread',
  'aberrationAmount', 'aberrationOffset', 'aberrationAngle', 'aberrationHeight',
  'foregroundRefractionHeight', 'foregroundRefractionOffset', 'foregroundEdgeStart',
  'foregroundEdgeOpacityEnd', 'contentLensingAmount', 'contentLensingHeight',
];

export function interpolateGlass(from, to, progress) {
  const result = {};
  for (const key of INTERPOLATED_KEYS) {
    result[key] = lerp(from[key], to[key], progress);
  }
  result.shadowColor = {
    r: lerp(from.shadowColor.r, to.shadowColor.r, progress),
    g: lerp(from.shadowColor.g, to.shadowColor.g, progress),
    b: lerp(from.shadowColor.b, to.shadowColor.b, progress),
    a: lerp(from.shadowColor.a, to.shadowColor.a, progress),
  };
  result.bleedDarkenBlend = to.bleedDarkenBlend;
  return result;
}

/**
 * 1:1 port of GlassMaterialProvider::ResolvedStyleProvider::resolveAdaptiveColor
 */
export function resolveAdaptiveColor(color, style) {
  const minDenominator = 1 / 256;
  const maxBlackClamp = 255 / 256;
  const channels = [color.r, color.g, color.b];
  const maximum = Math.max(color.r, color.g, color.b);
  const minimum = Math.min(color.r, color.g, color.b);
  const matrix = new Array(20).fill(0);

  if (maximum === minimum) {
    const white = Math.max(maximum + (1 - maximum) * 0.8, minDenominator);
    const black = Math.min(maximum * 0.2, maxBlackClamp);
    const inverseWhite = 1 / white;
    const inverseBlack = 1 / (1 - black);
    const gain = 0.25 * inverseWhite * inverseBlack;
    const bias = (0.75 * maximum * inverseWhite + 1 - inverseWhite) * inverseBlack;
    for (let row = 0; row < 3; row++) {
      matrix[row * 5 + row] = gain;
      matrix[row * 5 + 4] = bias;
    }
  } else {
    const dark = style === 'dark';
    const saturation = maximum > 0 ? (maximum - minimum) / maximum : 0;
    const achromaticWeight = 1 - saturation;
    const direction = [0, 0, 0];
    let normSquared = 0;
    let sum = 0;
    for (let col = 0; col < 3; col++) {
      direction[col] = dark ? channels[col] : 1 - channels[col];
      normSquared += direction[col] * direction[col];
      sum += direction[col];
    }
    for (let row = 0; row < 3; row++) {
      const baseBias = channels[row] - (dark ? 0 : 0.5);
      if (normSquared <= 1e-6) {
        matrix[row * 5 + row] = -saturation + achromaticWeight * 0.5;
        matrix[row * 5 + 4] = saturation + achromaticWeight * baseBias;
        continue;
      }
      const projectionScale = dark
        ? 0.5 / normSquared
        : (0.3 * (0.5 + 0.5 * channels[row])) / normSquared;
      for (let col = 0; col < 3; col++) {
        matrix[row * 5 + col] = saturation * projectionScale * direction[col];
      }
      matrix[row * 5 + row] += achromaticWeight * 0.5;
      const chromaticBias = dark ? channels[row] : channels[row] - sum * projectionScale;
      matrix[row * 5 + 4] = saturation * chromaticBias + achromaticWeight * baseBias;
    }
  }
  matrix[18] = color.a;
  return matrix;
}
