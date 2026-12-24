/**
 * 1:1 port of IPR Source/Core/Rendering/GlassBackgroundRender.cpp
 * and GlassForegroundRender.cpp
 */

const K_GLASS_FLAG_REFRACTION      = 1 << 0;
const K_GLASS_FLAG_BLUR_FILL       = 1 << 1;
const K_GLASS_FLAG_BLEED           = 1 << 2;
const K_GLASS_FLAG_RIM_HIGHLIGHT   = 1 << 3;
const K_GLASS_FLAG_RING_SHADOW     = 1 << 4;
const K_GLASS_FLAG_DROP_SHADOW     = 1 << 5;
const K_GLASS_FLAG_DISPERSION      = 1 << 6;
const K_GLASS_FLAG_SKIPS_BASE_LVL  = 1 << 7;

const K_RGB_TO_YCC = [
  0.2126, 0.7152, 0.0722, 0, 0,
  -0.1146, -0.3854, 0.5, 0, 0.5,
  0.5, -0.4542, -0.0458, 0, 0.5,
  0, 0, 0, 1, 0,
];

const K_YCC_TO_RGB = [
  1.0, 0.0, 1.5748, 0, -0.7874,
  1.0, -0.187324, -0.468124, 0, 0.327724,
  1.0, 1.8556, 0.0, 0, -0.9278,
  0, 0, 0, 1, 0,
];

function multiplyColorMatrices(a, b) {
  const out = new Array(20).fill(0);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[5 * row + k] * b[5 * k + col];
      }
      out[5 * row + col] = sum;
    }
    let bias = a[5 * row + 4];
    for (let k = 0; k < 4; k++) {
      bias += a[5 * row + k] * b[5 * k + 4];
    }
    out[5 * row + 4] = bias;
  }
  return out;
}

function matrixRow(m, row) {
  return [m[5 * row], m[5 * row + 1], m[5 * row + 2], m[5 * row + 4]];
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

export function yccComposite(white, black, saturation, fill) {
  const luma = new Array(20).fill(0);
  luma[0] = white - black;
  luma[4] = black;
  luma[6] = 1;
  luma[12] = 1;
  luma[18] = 1;

  const chromaOffset = 0.5 - 0.5 * saturation;
  const chroma = new Array(20).fill(0);
  chroma[0] = 1;
  chroma[6] = saturation;
  chroma[9] = chromaOffset;
  chroma[12] = saturation;
  chroma[14] = chromaOffset;
  chroma[18] = 1;

  const m = multiplyColorMatrices(
    K_YCC_TO_RGB,
    multiplyColorMatrices(chroma, multiplyColorMatrices(luma, K_RGB_TO_YCC))
  );
  const keep = 1 - fill.a;
  for (let i = 0; i < 20; i++) {
    m[i] *= keep;
  }
  m[4] += fill.r;
  m[9] += fill.g;
  m[14] += fill.b;
  m[18] += fill.a;
  return m;
}

/**
 * Converts a ResolvedGlass (UiUi) into IPR GlassBackgroundFilter uniform parameters
 * matching GlassLayers::applyBackground + applyDropShadow + GlassBackgroundRender.cpp.
 */
export function buildGlassBackgroundUniforms(glass, sourceWidth, sourceHeight, sourceScale, includeDropShadow = false) {
  // Exact inputs matching GlassLayers::applyBackground + GlassBackgroundInputs defaults
  const faceFillAlpha = clamp01(glass.faceFillOpacity);
  const faceMat = yccComposite(
    glass.faceWhite,
    glass.faceBlack,
    glass.faceSaturation,
    { r: faceFillAlpha, g: faceFillAlpha, b: faceFillAlpha, a: faceFillAlpha }
  );
  const bleedMat = yccComposite(
    glass.bleedWhite,
    glass.bleedBlack,
    glass.bleedSaturation,
    { r: 0, g: 0, b: 0, a: 0 }
  );
  const shadowColor = glass.shadowColor ?? { r: 0, g: 0, b: 0, a: 0.3 };
  const shadowMat = yccComposite(1, 0, 1, {
    r: shadowColor.r * shadowColor.a,
    g: shadowColor.g * shadowColor.a,
    b: shadowColor.b * shadowColor.a,
    a: shadowColor.a,
  });

  // Scale point-space blur radii into target Gaussian sigma in level-0 texels (sigma = 2 * radius)
  const blurScale = sourceScale * 2.0;
  const baseBlur = glass.blurRadius * blurScale;
  const bleedBlur = (glass.bleedOpacity > 0 ? glass.bleedBlurRadius * 0.5 : 0) * blurScale;
  const fillLighten = clamp01(glass.blurFillLightenOpacity);
  const fillDarken = clamp01(glass.blurFillDarkenOpacity);
  const fillNormal = clamp01(glass.blurFillNormalOpacity);
  const hasFill = fillDarken > 0 || fillLighten > 0 || fillNormal > 0;
  const fillBlur = (hasFill ? glass.blurFillRadius : 0) * blurScale;
  const fillDualSum = fillLighten + fillDarken;
  const effLighten = fillDualSum > 1 ? fillLighten / fillDualSum : fillLighten;
  const effDarken = fillDualSum > 1 ? fillDarken / fillDualSum : fillDarken;

  // Sort the 4 (distance, width) blur knots in ascending distance order
  const blurKnots = [
    [glass.blurDistance, glass.blurOpacity0],
    [glass.blurDistance1, glass.blurOpacity1],
    [0, glass.blurOpacity2],
    [0, glass.blurOpacity3],
  ];
  blurKnots.sort((a, b) => a[0] - b[0]);

  const bleedOpacity = clamp01(glass.bleedOpacity);
  const ringOpacity = clamp01(glass.ringShadowOpacity);
  const shadowOpacity = includeDropShadow && glass.shadowRadius > 0 ? clamp01(glass.shadowOpacity) : 0;
  const rimAmount = clamp01(glass.lightingAmount);
  const rimHeight = rimAmount > 0 ? glass.lightingHeight : 0;
  const rimOffset = rimAmount > 0 ? glass.lightingOffset : 0;
  const rimAngle = Math.PI / 2; // GlassLayers.cpp
  // GlassLayers::applyBackground does NOT set aberrationAmount (defaults to 0);
  // dispersion runs in GlassForegroundFilter!
  const aberrationAmount = 0;

  let flags = 0;
  const variableBlur = baseBlur !== 0 && (
    blurKnots[0][1] !== blurKnots[1][1] ||
    blurKnots[1][1] !== blurKnots[2][1] ||
    blurKnots[2][1] !== blurKnots[3][1]
  );
  if (glass.innerRefractionAmount !== 0 || glass.outerRefractionAmount !== 0 || variableBlur) {
    flags |= K_GLASS_FLAG_REFRACTION;
  }
  if (hasFill) {
    flags |= K_GLASS_FLAG_BLUR_FILL;
  }
  if (bleedOpacity > 0) {
    flags |= K_GLASS_FLAG_BLEED;
  }
  if (rimHeight > 0 && rimAmount > 0) {
    flags |= K_GLASS_FLAG_RIM_HIGHLIGHT;
  }
  if (ringOpacity > 0 && glass.ringShadowWidth > 0) {
    flags |= K_GLASS_FLAG_RING_SHADOW;
  }
  if (shadowOpacity > 0) {
    flags |= K_GLASS_FLAG_DROP_SHADOW;
  }
  if (aberrationAmount !== 0) {
    flags |= K_GLASS_FLAG_DISPERSION;
  }

  return {
    uvMatrix: [sourceScale / sourceWidth, 0, 0, sourceScale / sourceHeight],
    refraction: [
      glass.innerRefractionAmount,
      glass.innerRefractionHeight,
      glass.outerRefractionAmount,
      glass.outerRefractionHeight,
    ],
    outerAndBlur: [
      glass.outerRefractionDistance,
      0,
      clamp01(glass.outerRefractionOpacity),
      baseBlur,
    ],
    blurDistances: [blurKnots[0][0], blurKnots[1][0], blurKnots[2][0], blurKnots[3][0]],
    blurWidths: [blurKnots[0][1], blurKnots[1][1], blurKnots[2][1], blurKnots[3][1]],
    blurFill: [fillBlur, effDarken, effLighten, fillNormal],
    faceMatrix0: matrixRow(faceMat, 0),
    faceMatrix1: matrixRow(faceMat, 1),
    faceMatrix2: matrixRow(faceMat, 2),
    faceAndClamp: [clamp01(glass.faceOpacity), clamp01(glass.faceMaxLuminance), 0, 0],
    bleedMatrix0: matrixRow(bleedMat, 0),
    bleedMatrix1: matrixRow(bleedMat, 1),
    bleedMatrix2: matrixRow(bleedMat, 2),
    bleedParams: [glass.bleed, glass.bleed, bleedBlur, bleedOpacity],
    bleedBand: [glass.bleedDistance, 0, glass.bleedDarkenBlend ? 1 : 0, 0],
    dispersion: [aberrationAmount, 20, 0, 0], // GlassBackgroundInputs default aberrationHeight=20, offset=0
    directions: [
      Math.cos(0), Math.sin(0),
      Math.sin(rimAngle), -Math.cos(rimAngle),
    ],
    rimGeometry: [rimHeight, rimOffset, Math.cos(glass.lightingSpread), rimAmount],
    rimStyle: [glass.lightingColorBias, rimOffset < 0 ? 1 : 0, 0, 0],
    ringGeometry: [0, -glass.ringShadowOffset, glass.ringShadowWidth, Math.max(glass.ringShadowBlurRadius, 1e-4)],
    ringStyle: [ringOpacity, glass.ringShadowMask, 0, 0],
    shadowGeometry: [0, -glass.shadowOffset, Math.max(glass.shadowRadius, 1e-4), shadowOpacity],
    shadowBackdrop: [200, 250, -50, 0],
    shadowMatrix0: matrixRow(shadowMat, 0),
    shadowMatrix1: matrixRow(shadowMat, 1),
    shadowMatrix2: matrixRow(shadowMat, 2),
    shadowBlend: [0, shadowColor.a, 0, 0],
    toneHold: [0, -2.5, -1.5, 0.97],
    flags,
  };
}

/**
 * Converts a ResolvedGlass into IPR GlassForegroundFilter uniform parameters
 * matching GlassLayers::applyForeground + GlassForegroundRender.cpp.
 */
export function buildGlassForegroundUniforms(glass, sourceWidth, sourceHeight, sourceScale) {
  return {
    uvMatrix: [sourceScale / sourceWidth, 0, 0, sourceScale / sourceHeight],
    refraction: [0, glass.foregroundRefractionHeight, glass.foregroundRefractionOffset, 0],
    dispersion: [glass.aberrationAmount, glass.aberrationHeight, glass.aberrationOffset, 0],
    directions: [
      Math.cos(0), Math.sin(0),
      Math.cos(glass.aberrationAngle), Math.sin(glass.aberrationAngle),
    ],
    edgeFade: [glass.foregroundEdgeStart, 0, 1, clamp01(glass.foregroundEdgeOpacityEnd)],
  };
}
