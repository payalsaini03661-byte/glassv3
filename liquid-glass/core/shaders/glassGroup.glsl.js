/**
 * Reusable multi-platter Liquid Glass shaders (supports up to 8 capsules merged
 * with IPR's exact C^2 cubic smooth-min sdfUnion()).
 * Used by NavigationBar (smoothness = 12 pt), Toolbars, and GlassGroupView ports.
 */

import { COMMON_GLSL } from './common.glsl.js';
import { SDF_ELEMENT_GLSL } from './sdfElement.glsl.js';

export const MAX_GLASS_GROUP_PLATTERS = 8;
const MAX_PLATTERS = MAX_GLASS_GROUP_PLATTERS;

const GROUP_FIELD_HELPER_GLSL = /* glsl */ `
const int kMaxPlatters = ${MAX_PLATTERS};
uniform int uCount;
uniform vec4 uRects[${MAX_PLATTERS}];   // xy = center (pt), zw = halfSize (pt)
uniform float uRadii[${MAX_PLATTERS}];  // corner radius (pt)
uniform float uSmoothness;              // GlassGroupView smoothness (12 pt for NavigationBar)

vec4 sampleGroupField(vec2 logicalPos, vec2 offset, float ovalization) {
    vec4 acc = vec4(1e6, 0.0, 1.0, 0.0);
    for (int i = 0; i < kMaxPlatters; ++i) {
        if (i >= uCount) break;
        vec2 center = uRects[i].xy;
        vec2 halfSize = uRects[i].zw;
        float radius = uRadii[i];
        vec2 blend = continuousCornerBlend(halfSize, radius);
        vec4 elem = sdfElementTexel(logicalPos - center + offset, halfSize, radius, blend, ovalization);
        acc = sdfUnion(elem, acc, uSmoothness);
    }
    return acc;
}
`;

export const GLASS_GROUP_BG_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uViewportSize;
uniform float uOvalization;
uniform float uOpacity;

uniform vec4 uUvMatrix;
uniform vec4 uRefraction;
uniform vec4 uOuterAndBlur;
uniform vec4 uBlurDistances;
uniform vec4 uBlurWidths;
uniform vec4 uBlurFill;
uniform vec4 uFaceMatrix0;
uniform vec4 uFaceMatrix1;
uniform vec4 uFaceMatrix2;
uniform vec4 uFaceAndClamp;
uniform vec4 uBleedMatrix0;
uniform vec4 uBleedMatrix1;
uniform vec4 uBleedMatrix2;
uniform vec4 uBleedParams;
uniform vec4 uBleedBand;
uniform vec4 uDispersion;
uniform vec4 uDirections;
uniform vec4 uRimGeometry;
uniform vec4 uRimStyle;
uniform vec4 uRingGeometry;
uniform vec4 uRingStyle;
uniform vec4 uShadowGeometry;
uniform vec4 uShadowBackdrop;
uniform vec4 uShadowMatrix0;
uniform vec4 uShadowMatrix1;
uniform vec4 uShadowMatrix2;
uniform vec4 uShadowBlend;
uniform vec4 uToneHold;
uniform int uFlags;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}
${GROUP_FIELD_HELPER_GLSL}

const int kGlassFlagRefraction   = 1 << 0;
const int kGlassFlagBlurFill     = 1 << 1;
const int kGlassFlagBleed        = 1 << 2;
const int kGlassFlagRimHighlight = 1 << 3;
const int kGlassFlagRingShadow   = 1 << 4;
const int kGlassFlagDropShadow   = 1 << 5;
const float kEps = 1e-6;
const float kWidthFloor = 1e-4;
const vec3 kRec709Luma = vec3(0.2126, 0.7152, 0.0722);

vec2 projectNormalToUV(vec2 normal, vec4 uvMatrix) {
    return vec2(dot(uvMatrix.xy, normal), -dot(uvMatrix.zw, normal));
}

float bevelDisplacement(float depth, float offset, float amount, float height) {
    if (amount == 0.0) return 0.0;
    float effectiveDepth = depth - offset;
    if (height <= 0.0) return effectiveDepth <= 0.0 ? amount : 0.0;
    float u = saturate(effectiveDepth / height);
    return amount * (1.0 - sqrt(max(0.0, u * (2.0 - u))));
}

float hermiteRamp(float value, float start, float end) {
    float span = end - start;
    if (abs(span) <= kEps) return (value >= start) ? 1.0 : 0.0;
    float t = saturate((value - start) / span);
    return t * t * (3.0 - 2.0 * t);
}

float blurSigmaToLod(float sigma) {
    if (sigma <= 0.0) return 0.0;
    return 0.5 * log2(max(1.0, 1.0 + (12.0 / 11.0) * sigma * sigma));
}

float evaluateLayeredBlurSigma(float value, vec4 distances, vec4 widths, float baseSigma) {
    float w = widths.x;
    w = mix(w, widths.y, hermiteRamp(value, distances.x, distances.y));
    w = mix(w, widths.z, hermiteRamp(value, distances.y, distances.z));
    w = mix(w, widths.w, hermiteRamp(value, distances.z, distances.w));
    return baseSigma * w;
}

vec3 unpremultiplySafe(vec4 color) {
    return color.rgb / max(color.a, kEps);
}

vec3 applyColorMatrix3x4(vec3 rgb, vec4 row0, vec4 row1, vec4 row2) {
    return vec3(
        dot(row0.xyz, rgb) + row0.w,
        dot(row1.xyz, rgb) + row1.w,
        dot(row2.xyz, rgb) + row2.w
    );
}

vec3 applyLuminanceCeiling(vec3 rgb, float maxLuma) {
    if (maxLuma >= 0.9999) {
        return rgb;
    }
    float luma = max(dot(rgb, kRec709Luma), 0.0);
    float scale = maxLuma / max(maxLuma + (1.0 - maxLuma) * luma, kEps);
    return rgb * scale;
}

vec3 applyFaceTransfer(vec3 rgb) {
    vec3 rolled = applyLuminanceCeiling(rgb, uFaceAndClamp.y);
    return applyColorMatrix3x4(rolled, uFaceMatrix0, uFaceMatrix1, uFaceMatrix2);
}

vec4 sampleBackdrop(vec2 uv, float lod) {
    return textureLod(uSource, clamp(uv, vec2(0.001), vec2(0.999)), lod);
}

void main() {
    if (uCount <= 0 || uOpacity <= 0.001) discard;
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec4 element = sampleGroupField(logicalPos, vec2(0.0), uOvalization);
    float d = element.x;
    float fw = max(fwidth(d), kWidthFloor);
    float cov = element.w * saturate(-d / fw + 0.5);
    vec2 normal = element.yz;
    vec2 uvAxis = projectNormalToUV(normal, uUvMatrix);

    bool hasRefraction = (uFlags & kGlassFlagRefraction) != 0;
    bool hasBlurFill   = (uFlags & kGlassFlagBlurFill) != 0;
    bool hasBleed      = (uFlags & kGlassFlagBleed) != 0;
    bool hasRim        = (uFlags & kGlassFlagRimHighlight) != 0;
    bool hasRing       = (uFlags & kGlassFlagRingShadow) != 0;
    bool hasShadow     = (uFlags & kGlassFlagDropShadow) != 0;

    vec2 shadowField = vec2(0.0);
    if (hasShadow && cov < 1.0) {
        shadowField = sampleGroupField(logicalPos, uShadowGeometry.xy, uOvalization).xw;
    }
    vec2 ringField = vec2(0.0);
    if (hasRing && (cov > 0.0 || uRingStyle.y < 1.0)) {
        ringField = sampleGroupField(logicalPos, uRingGeometry.xy, uOvalization).xw;
    }

    float highlight = 0.0;
    if (hasRim) {
        // Exact 1:1 port of glass.glsl.js evaluateRimHighlight (strictly zero outside d = 0)
        float height = uRimGeometry.x;
        float amount = uRimGeometry.w;
        if (height > 0.0 && amount > 0.0 && element.w > 0.0) {
            float offset = uRimGeometry.y;
            float shifted = offset + d;
            float rDepth = -shifted;
            float halfWidth = fw * 0.5;
            bool exteriorStroke = (offset < 0.0) && (abs(height + offset) < 1e-3);
            if (shifted < halfWidth && (exteriorStroke ? (cov < 1.0) : (rDepth < height + halfWidth))) {
                float invWidth = 1.0 / fw;
                float outerEdge = saturate(rDepth * invWidth + 0.5);
                float innerEdge = 1.0 - cov;
                float radial = 1.0;
                if (!exteriorStroke) {
                    innerEdge = saturate((height - rDepth) * invWidth + 0.5);
                    float t = 1.0 - saturate(rDepth / height);
                    radial = t * t * (3.0 - 2.0 * t);
                }
                float envelope = radial * element.w * innerEdge * outerEdge;
                float cosSpread = uRimGeometry.z;
                float alignment = abs(dot(uDirections.zw, normal));
                float lobe = saturate((alignment - cosSpread) / max(1.0 - cosSpread, kEps));
                highlight = envelope * pow(lobe, 1.0 + amount);
            }
        }
    }

    float ring = 0.0;
    if (hasRing) {
        float ringSpan = saturate(1.0 - max(-ringField.x, 0.0) / max(uRingGeometry.z, kEps));
        float ringFall = gaussianShadowFalloff(ringField.x / uRingGeometry.w);
        float ringMask = mix(1.0, cov, uRingStyle.y);
        ring = ringSpan * ringFall * ringMask * uRingStyle.x;
    }

    vec4 shadow = vec4(0.0);
    float shadowCov = 0.0;
    if (hasShadow && cov < 1.0) {
        float falloff = gaussianShadowFalloff(shadowField.x / uShadowGeometry.z);
        shadowCov = falloff * uShadowGeometry.w * (1.0 - cov) * shadowField.y;
        shadow = vec4(0.0, 0.0, 0.0, shadowCov);
    }

    if (cov <= 0.0 && shadowCov < kEps && highlight < kEps && ring < kEps) discard;

    vec4 face = vec4(0.0);
    if (cov > 0.0) {
        float depth = -d;
        float baseSigma = uOuterAndBlur.w;
        vec4 primarySample;
        if (hasRefraction) {
            float innerShift = bevelDisplacement(depth, 0.0, uRefraction.x, uRefraction.y);
            float sigma = evaluateLayeredBlurSigma(d + innerShift, uBlurDistances, uBlurWidths, baseSigma);
            primarySample = sampleBackdrop(vUv + innerShift * uvAxis, blurSigmaToLod(sigma));
        } else {
            primarySample = sampleBackdrop(vUv, blurSigmaToLod(baseSigma * uBlurWidths.x));
        }
        face = vec4(unpremultiplySafe(primarySample), 1.0);

        if (hasBlurFill) {
            vec3 fillRGB = unpremultiplySafe(sampleBackdrop(vUv, blurSigmaToLod(uBlurFill.x)));
            float darken = uBlurFill.y;
            float lighten = uBlurFill.z;
            vec3 blended = lighten * max(face.rgb, fillRGB) + darken * min(face.rgb, fillRGB) + (1.0 - darken - lighten) * face.rgb;
            face = vec4(mix(blended, fillRGB, uBlurFill.w), 1.0);
        }

        if (hasRefraction && uOuterAndBlur.z > 0.0) {
            float mixFactor = hermiteRamp(d, uOuterAndBlur.x, uOuterAndBlur.y);
            if (mixFactor > 0.0) {
                float outerShift = bevelDisplacement(depth, 0.0, uRefraction.z, uRefraction.w);
                float outerSigma = evaluateLayeredBlurSigma(d + outerShift, uBlurDistances, uBlurWidths, baseSigma);
                vec4 outerSample = sampleBackdrop(vUv + outerShift * uvAxis, blurSigmaToLod(outerSigma));
                face = mix(face, vec4(unpremultiplySafe(outerSample), outerSample.a), uOuterAndBlur.z * mixFactor);
            }
        }

        float faceOpacity = uFaceAndClamp.x;
        if (faceOpacity > 0.0) {
            face = vec4(mix(face.rgb, applyFaceTransfer(face.rgb), faceOpacity), face.a);
        }

        if (hasBleed) {
            float band = hermiteRamp(d, uBleedBand.x, uBleedBand.y);
            if (band > 0.0) {
                float bleedShift = bevelDisplacement(depth, 0.0, uBleedParams.x, uBleedParams.y);
                vec3 bleedSrc = unpremultiplySafe(sampleBackdrop(vUv + bleedShift * uvAxis, blurSigmaToLod(uBleedParams.z)));
                vec3 bleedRGB = applyColorMatrix3x4(bleedSrc, uBleedMatrix0, uBleedMatrix1, uBleedMatrix2);
                float luma = saturate(dot(face.rgb, kRec709Luma));
                float tone = uBleedBand.z > 0.5 ? luma : (1.0 - luma);
                face = vec4(mix(face.rgb, bleedRGB, band * (tone * tone * tone) * uBleedParams.w), face.a);
            }
        }
    }

    vec4 composited = mix(shadow, face, cov);
    if (hasRing && ring > 0.0) {
        composited = composited * (1.0 - ring) + vec4(0.0, 0.0, 0.0, ring);
    }
    if (hasRim && highlight > kEps) {
        vec3 rgb = composited.rgb;
        vec3 backdrop = vec3(0.0);
        if (composited.a < 1.0) {
            backdrop = unpremultiplySafe(sampleBackdrop(vUv, 0.0));
            vec3 exterior = backdrop;
            float rimFaceOpacity = uFaceAndClamp.x;
            if (rimFaceOpacity > 0.0) {
                exterior = mix(backdrop, applyFaceTransfer(backdrop), rimFaceOpacity * highlight);
            }
            rgb = exterior * (1.0 - composited.a) + composited.rgb;
        }
        float bias = uRimStyle.x * highlight;
        vec3 lit = bias < 0.0 ? (rgb * exp(2.0 * bias)) : (vec3(1.0) - (vec3(1.0) - rgb) * exp(-2.0 * bias));
        float litAlpha = composited.a + (1.0 - composited.a) * (uRimStyle.y * highlight);
        composited = vec4(lit - (1.0 - litAlpha) * backdrop, litAlpha);
    }
    fragColor = composited * uOpacity;
}
`;

export const GLASS_GROUP_HIGHLIGHT_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform vec2 uViewportSize;
uniform float uOvalization;
uniform float uHighlightSpread;
uniform float uOpacity;
uniform vec4 uColorRow0;
uniform vec4 uColorRow1;
uniform vec4 uColorRow2;
uniform float uBias;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}
${GROUP_FIELD_HELPER_GLSL}

const float kSDFEpsilon = 1e-4;

// Exact 1:1 port of IPR SDFEffect.glsl evaluateHighlightLobe + sdfEffect.glsl.js
// Keeps the 4-lobe highlight strictly INSIDE the glass surface (depth >= 0).
float evaluateHighlightLobe(vec2 gradient, float depth, float width, float height, float cosSpread, vec2 dir, float curvature) {
    if (depth <= -width || height <= 1e-4) {
        return 0.0;
    }
    float t = saturate(depth / height);
    float radial = mix((t < 1.0) ? 1.0 : 0.0, 1.0 - t, curvature);
    float edgeEnvelope =
        saturate(depth / width + 0.5) *
        saturate((height - depth) / width + 0.5);
    float angular = saturate(
        (dot(dir, gradient) - cosSpread) / max(1.0 - cosSpread, kSDFEpsilon)
    );
    return radial * edgeEnvelope * angular;
}

float applyHighlightBias(float lobe, float bias) {
    float denominator = max((1.0 - lobe) * bias + 1.0, kSDFEpsilon);
    return lobe / denominator;
}

void main() {
    if (uCount <= 0 || uOpacity <= 0.001) discard;
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec4 elem = sampleGroupField(logicalPos, vec2(0.0), uOvalization);
    float depth = -elem.x;
    float width = max(fwidth(depth), 1e-4);
    float curvature = 0.75; // GlassLayers.cpp makeHighlight()

    // Exact 4-lobe SDFDiffuseKeyFillHighlight (GlassLayers.cpp + SDFDraw.cpp)
    // keyAngle = 0 -> (0, -1) TOP, fillAngle = PI -> (0, 1) BOTTOM
    float cosSpread = cos(uHighlightSpread);
    float diffuseCosSpread = cos(uHighlightSpread * 0.65);
    float specBias = 0.0;               // 1 / 0.5 - 2 = 0
    float diffBias = 1.0 / 0.075 - 2.0; // 11.3333

    vec2 keyDir = vec2(0.0, -1.0);
    vec2 fillDir = vec2(0.0, 1.0);
    float keyLobe = evaluateHighlightLobe(elem.yz, depth, width, 1.0, cosSpread, keyDir, curvature);
    float fillLobe = evaluateHighlightLobe(elem.yz, depth, width, 1.0, cosSpread, fillDir, curvature);
    float diffKeyLobe = evaluateHighlightLobe(elem.yz, depth, width, 8.0, diffuseCosSpread, keyDir, 1.0);
    float diffFillLobe = evaluateHighlightLobe(elem.yz, depth, width, 8.0, diffuseCosSpread, fillDir, 1.0);

    float total = keyLobe + fillLobe + diffKeyLobe + diffFillLobe;
    if (total < kSDFEpsilon) discard;

    float coverage =
        applyHighlightBias(keyLobe, specBias) +
        applyHighlightBias(fillLobe, specBias) +
        applyHighlightBias(diffKeyLobe, diffBias) +
        applyHighlightBias(diffFillLobe, diffBias);

    vec4 bg = texture(uBackdrop, vUv);
    vec3 src = bg.rgb / max(bg.a, 1e-6);
    vec3 mapped = vec3(
        dot(uColorRow0.xyz, src) + uBias,
        dot(uColorRow1.xyz, src) + uBias,
        dot(uColorRow2.xyz, src) + uBias
    );
    mapped = clamp(mapped, vec3(-0.75), vec3(1.0));
    float a = clamp(coverage * uOpacity, 0.0, 1.0);
    fragColor = vec4(mapped * a, a);
}
`;
