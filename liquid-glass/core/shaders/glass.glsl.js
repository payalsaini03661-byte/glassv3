/**
 * 1:1 port of IPR Source/Platform/WebGL/Shaders/Glass.glsl
 * Contains both GlassBackground and GlassForeground shaders.
 */

import { COMMON_GLSL } from './common.glsl.js';
import { SDF_ELEMENT_GLSL } from './sdfElement.glsl.js';

export const GLASS_BACKGROUND_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uViewportSize;     // logical points
uniform vec2 uCenter;           // logical points, top-left origin
uniform vec2 uHalfSize;         // logical points
uniform float uCornerRadius;    // logical points
uniform float uOvalization;     // SDF gradient ovalization
uniform float uOpacity;         // overall layer opacity

// GlassBackgroundParams (1:1 with IPR Glass.glsl)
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

const float kEps = 1e-6;
const float kWidthFloor = 1e-4;
const vec3 kRec709Luma = vec3(0.2126, 0.7152, 0.0722);

const int kGlassFlagRefraction     = 1 << 0;
const int kGlassFlagBlurFill       = 1 << 1;
const int kGlassFlagBleed          = 1 << 2;
const int kGlassFlagRimHighlight   = 1 << 3;
const int kGlassFlagRingShadow     = 1 << 4;
const int kGlassFlagDropShadow     = 1 << 5;
const int kGlassFlagDispersion     = 1 << 6;

struct GlassSurface {
    vec2 sourceUV;
    vec2 shadowField;
    vec2 ringField;
    float distance;
    float aaWidth;
    vec2 normal;
    float coverage;
    float shapeWeight;
    vec2 uvAxis;
};

vec2 projectNormalToUV(vec2 normal, vec4 uvMatrix) {
    // Flip Y for WebGL texture coordinates (bottom-left origin vs top-left logical points)
    return vec2(dot(uvMatrix.xy, normal), -dot(uvMatrix.zw, normal));
}

vec2 dispersionAxisUV(vec2 normal, vec2 dirCS, vec4 uvMatrix) {
    vec2 tangent = vec2(-normal.y, normal.x);
    return projectNormalToUV(tangent * dirCS.x + normal * dirCS.y, uvMatrix);
}

float bevelDisplacement(float depth, float offset, float amount, float height) {
    if (amount == 0.0) {
        return 0.0;
    }
    float effectiveDepth = depth - offset;
    if (height <= 0.0) {
        return effectiveDepth <= 0.0 ? amount : 0.0;
    }
    float u = saturate(effectiveDepth / height);
    return amount * (1.0 - sqrt(max(0.0, u * (2.0 - u))));
}

float hermiteRamp(float x, float edge0, float edge1) {
    float span = edge1 - edge0;
    if (abs(span) < kEps) {
        return x >= edge0 ? 1.0 : 0.0;
    }
    float t = saturate((x - edge0) / span);
    return t * t * (3.0 - 2.0 * t);
}

float blurSigmaToLod(float sigma) {
    if (sigma <= 0.0) {
        return 0.0;
    }
    return 0.5 * log2(max(1.0, 1.0 + (12.0 / 11.0) * sigma * sigma));
}

float evaluateLayeredBlurSigma(float d, vec4 dists, vec4 widths, float baseSigma) {
    float w = widths.x;
    if (d > dists.x) {
        if (d < dists.y) {
            float span = dists.y - dists.x;
            w = span > kEps ? mix(widths.x, widths.y, (d - dists.x) / span) : widths.y;
        } else if (d < dists.z) {
            float span = dists.z - dists.y;
            w = span > kEps ? mix(widths.y, widths.z, (d - dists.y) / span) : widths.z;
        } else if (d < dists.w) {
            float span = dists.w - dists.z;
            w = span > kEps ? mix(widths.z, widths.w, (d - dists.z) / span) : widths.w;
        } else {
            w = widths.w;
        }
    }
    return baseSigma * w;
}

vec4 sampleBackdrop(vec2 uv, float lod) {
    return textureLod(uSource, clamp(uv, vec2(0.001), vec2(0.999)), lod);
}

vec3 unpremultiplySafe(vec4 color) {
    return color.rgb / max(color.a, kEps);
}

vec3 applyColorMatrix3x4(vec3 rgb, vec4 row0, vec4 row1, vec4 row2) {
    return vec3(dot(rgb, row0.xyz), dot(rgb, row1.xyz), dot(rgb, row2.xyz)) + vec3(row0.w, row1.w, row2.w);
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

vec4 sampleSpectralDispersion(vec2 center, vec2 offset, float lod) {
    if (dot(offset, offset) < 1e-12) {
        return sampleBackdrop(center, lod);
    }
    float taps[5] = float[5](-1.0, -0.5, 0.0, 0.5, 1.0);
    vec3 weights[5] = vec3[5](
        vec3(0.00, 0.00, 0.65),
        vec3(0.00, 0.25, 0.35),
        vec3(0.00, 0.50, 0.00),
        vec3(0.35, 0.25, 0.00),
        vec3(0.65, 0.00, 0.00)
    );
    vec3 accumRGB = vec3(0.0);
    float accumAlpha = 0.0;
    for (int i = 0; i < 5; ++i) {
        vec4 s = sampleBackdrop(center + taps[i] * offset, lod);
        accumRGB += unpremultiplySafe(s) * weights[i];
        accumAlpha += s.a;
    }
    float meanAlpha = accumAlpha * 0.2;
    return vec4(accumRGB * meanAlpha, meanAlpha);
}

float evaluateRimHighlight(GlassSurface surface) {
    float height = uRimGeometry.x;
    float amount = uRimGeometry.w;
    if (height <= 0.0 || amount <= 0.0 || surface.shapeWeight <= 0.0) {
        return 0.0;
    }
    float offset = uRimGeometry.y;
    float shifted = offset + surface.distance;
    float depth = -shifted;
    float halfWidth = surface.aaWidth * 0.5;
    bool exteriorStroke = (offset < 0.0) && (abs(height + offset) < 1e-3);
    if (shifted >= halfWidth || (exteriorStroke ? (surface.coverage >= 1.0) : (depth >= height + halfWidth))) {
        return 0.0;
    }
    float invWidth = 1.0 / surface.aaWidth;
    float outerEdge = saturate(depth * invWidth + 0.5);
    float innerEdge = 1.0 - surface.coverage;
    float radial = 1.0;
    if (!exteriorStroke) {
        innerEdge = saturate((height - depth) * invWidth + 0.5);
        float t = 1.0 - saturate(depth / height);
        radial = t * t * (3.0 - 2.0 * t);
    }
    float envelope = radial * surface.shapeWeight * innerEdge * outerEdge;

    float cosSpread = uRimGeometry.z;
    float alignment = abs(dot(uDirections.zw, surface.normal));
    float lobe = saturate((alignment - cosSpread) / max(1.0 - cosSpread, kEps));
    float angular = pow(lobe, 1.0 + amount);
    return envelope * angular;
}

float evaluateRingShadow(GlassSurface surface) {
    float opacity = uRingStyle.x;
    float interiorMask = uRingStyle.y;
    if (opacity <= 0.0 || (surface.coverage <= 0.0 && interiorMask >= 1.0)) {
        return 0.0;
    }
    float invRadius = 1.0 / max(uRingGeometry.w, kEps);
    float r0 = surface.ringField.x * invRadius;
    float r1 = r0 + uRingGeometry.z * invRadius;
    float band = saturate(
        gaussianShadowFalloff(r0 * kInverseSqrt2) - gaussianShadowFalloff(r1 * kInverseSqrt2)
    );
    return opacity * surface.ringField.y * band * mix(1.0, surface.coverage, interiorMask);
}

vec4 evaluateDropShadow(GlassSurface surface, out float shadowCoverage) {
    shadowCoverage = 0.0;
    if (surface.coverage >= 1.0 || uShadowGeometry.w <= 0.0) {
        return vec4(0.0);
    }
    float invRadius = 1.0 / max(uShadowGeometry.z, kEps);
    float falloff = gaussianShadowFalloff(surface.shadowField.x * invRadius);
    shadowCoverage = falloff * surface.shadowField.y * uShadowGeometry.w;
    vec4 shadowTint = vec4(uShadowMatrix0.w, uShadowMatrix1.w, uShadowMatrix2.w, uShadowBlend.y);
    return shadowTint * shadowCoverage;
}

vec4 evaluateFaceLayer(GlassSurface surface) {
    if (surface.coverage <= 0.0) {
        return vec4(0.0);
    }
    bool hasRefraction = (uFlags & kGlassFlagRefraction) != 0;
    bool hasBlurFill = (uFlags & kGlassFlagBlurFill) != 0;
    bool hasBleed = (uFlags & kGlassFlagBleed) != 0;
    bool hasDispersion = (uFlags & kGlassFlagDispersion) != 0;

    float depth = -surface.distance;
    float baseSigma = uOuterAndBlur.w;
    vec4 primarySample;

    if (hasRefraction || hasDispersion) {
        float innerShift = bevelDisplacement(depth, 0.0, uRefraction.x, uRefraction.y);
        float sigma = evaluateLayeredBlurSigma(surface.distance + innerShift, uBlurDistances, uBlurWidths, baseSigma);
        float lod = blurSigmaToLod(sigma);
        vec2 refractedUV = surface.sourceUV + innerShift * surface.uvAxis;
        if (hasDispersion) {
            float amp = bevelDisplacement(depth, uDispersion.z, uDispersion.x, uDispersion.y);
            vec2 dispDir = dispersionAxisUV(surface.normal, uDirections.xy, uUvMatrix);
            primarySample = sampleSpectralDispersion(refractedUV, amp * dispDir, lod);
        } else {
            primarySample = sampleBackdrop(refractedUV, lod);
        }
    } else {
        float lod = blurSigmaToLod(baseSigma * uBlurWidths.x);
        primarySample = sampleBackdrop(surface.sourceUV, lod);
    }

    vec4 face = vec4(unpremultiplySafe(primarySample), 1.0);

    if (hasBlurFill) {
        float fillLod = blurSigmaToLod(uBlurFill.x);
        vec3 fillRGB = unpremultiplySafe(sampleBackdrop(surface.sourceUV, fillLod));
        float darken = uBlurFill.y;
        float lighten = uBlurFill.z;
        vec3 blended =
            lighten * max(face.rgb, fillRGB) + darken * min(face.rgb, fillRGB) + (1.0 - darken - lighten) * face.rgb;
        face = vec4(mix(blended, fillRGB, uBlurFill.w), 1.0);
    }

    if (hasRefraction && uOuterAndBlur.z > 0.0) {
        float mixFactor = hermiteRamp(surface.distance, uOuterAndBlur.x, uOuterAndBlur.y);
        if (mixFactor > 0.0) {
            float outerShift = bevelDisplacement(depth, 0.0, uRefraction.z, uRefraction.w);
            float outerSigma =
                evaluateLayeredBlurSigma(surface.distance + outerShift, uBlurDistances, uBlurWidths, baseSigma);
            vec2 outerUV = surface.sourceUV + outerShift * surface.uvAxis;
            vec4 outerSample = sampleBackdrop(outerUV, blurSigmaToLod(outerSigma));
            face = mix(face, vec4(unpremultiplySafe(outerSample), outerSample.a), uOuterAndBlur.z * mixFactor);
        }
    }

    float faceOpacity = uFaceAndClamp.x;
    if (faceOpacity > 0.0) {
        face = vec4(mix(face.rgb, applyFaceTransfer(face.rgb), faceOpacity), face.a);
    }

    if (hasBleed) {
        float band = hermiteRamp(surface.distance, uBleedBand.x, uBleedBand.y);
        if (band > 0.0) {
            float bleedShift = bevelDisplacement(depth, 0.0, uBleedParams.x, uBleedParams.y);
            vec2 bleedUV = surface.sourceUV + bleedShift * surface.uvAxis;
            float bleedLod = blurSigmaToLod(uBleedParams.z);
            vec3 bleedSrc = unpremultiplySafe(sampleBackdrop(bleedUV, bleedLod));
            vec3 bleedRGB = applyColorMatrix3x4(bleedSrc, uBleedMatrix0, uBleedMatrix1, uBleedMatrix2);
            float luma = saturate(dot(face.rgb, kRec709Luma));
            float tone = uBleedBand.z > 0.5 ? luma : (1.0 - luma);
            float weight = band * (tone * tone * tone) * uBleedParams.w;
            face = vec4(mix(face.rgb, bleedRGB, weight), face.a);
        }
    }

    return face;
}

vec4 applyRimLighting(vec4 composited, float highlight, GlassSurface surface) {
    vec3 rgb = composited.rgb;
    vec3 backdrop = vec3(0.0);
    if (composited.a < 1.0) {
        backdrop = unpremultiplySafe(sampleBackdrop(surface.sourceUV, 0.0));
        vec3 exterior = backdrop;
        float faceOpacity = uFaceAndClamp.x;
        if (faceOpacity > 0.0) {
            vec3 transferred = applyFaceTransfer(backdrop);
            exterior = mix(backdrop, transferred, faceOpacity * highlight);
        }
        rgb = exterior * (1.0 - composited.a) + composited.rgb;
    }
    float bias = uRimStyle.x * highlight;
    vec3 lit = bias < 0.0 ? (rgb * exp(2.0 * bias)) : (vec3(1.0) - (vec3(1.0) - rgb) * exp(-2.0 * bias));
    float extension = uRimStyle.y * highlight;
    float litAlpha = composited.a + (1.0 - composited.a) * extension;
    return vec4(lit - (1.0 - litAlpha) * backdrop, litAlpha);
}

void main() {
    // Convert WebGL uv (bottom-left) to logical top-left point coordinates
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 sdfPoint = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    vec4 element = sdfElementTexel(sdfPoint, uHalfSize, uCornerRadius, blend, uOvalization);
    float d = element.x;
    float fw = max(fwidth(d), kWidthFloor);
    float cov = element.w * saturate(-d / fw + 0.5);
    vec2 normal = element.yz;

    bool hasRim = (uFlags & kGlassFlagRimHighlight) != 0;
    bool hasRing = (uFlags & kGlassFlagRingShadow) != 0;
    bool hasShadow = (uFlags & kGlassFlagDropShadow) != 0;

    vec2 shadowField = vec2(0.0);
    if (hasShadow && cov < 1.0) {
        shadowField = sdfElementTexel(sdfPoint + uShadowGeometry.xy, uHalfSize, uCornerRadius, blend, uOvalization).xw;
    }
    vec2 ringField = vec2(0.0);
    if (hasRing && (cov > 0.0 || uRingStyle.y < 1.0)) {
        ringField = sdfElementTexel(sdfPoint + uRingGeometry.xy, uHalfSize, uCornerRadius, blend, uOvalization).xw;
    }

    GlassSurface surface = GlassSurface(
        vUv,
        shadowField,
        ringField,
        d,
        fw,
        normal,
        cov,
        1.0,
        projectNormalToUV(normal, uUvMatrix)
    );

    float highlight = hasRim ? evaluateRimHighlight(surface) : 0.0;
    float ring = hasRing ? evaluateRingShadow(surface) : 0.0;
    float shadowCoverage = 0.0;
    vec4 shadow = hasShadow ? evaluateDropShadow(surface, shadowCoverage) : vec4(0.0);

    if (cov <= 0.0 && shadowCoverage < kEps && highlight < kEps && ring < kEps) {
        discard;
    }

    vec4 face = evaluateFaceLayer(surface);
    vec4 composited = mix(shadow, face, cov);
    if (hasRing && ring > 0.0) {
        composited = composited * (1.0 - ring) + vec4(0.0, 0.0, 0.0, ring);
    }
    if (hasRim && highlight > kEps) {
        composited = applyRimLighting(composited, highlight, surface);
    }
    fragColor = composited * uOpacity;
}
`;

export const GLASS_FOREGROUND_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform float uOpacity;

uniform vec4 uUvMatrix;
uniform vec4 uRefraction;
uniform vec4 uDispersion;
uniform vec4 uDirections;
uniform vec4 uEdgeFade;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

const float kEps = 1e-6;

vec2 rotate2D(vec2 v, vec2 cs) {
    return vec2(cs.x * v.x - cs.y * v.y, cs.y * v.x + cs.x * v.y);
}

vec2 projectNormalToUV(vec2 normal, vec4 uvMatrix) {
    return vec2(dot(uvMatrix.xy, normal), -dot(uvMatrix.zw, normal));
}

vec2 dispersionAxisUV(vec2 normal, vec2 dirCS, vec4 uvMatrix) {
    vec2 tangent = vec2(-normal.y, normal.x);
    return projectNormalToUV(tangent * dirCS.x + normal * dirCS.y, uvMatrix);
}

float bevelDisplacement(float depth, float offset, float amount, float height) {
    if (amount == 0.0) {
        return 0.0;
    }
    float effectiveDepth = depth - offset;
    if (height <= 0.0) {
        return effectiveDepth <= 0.0 ? amount : 0.0;
    }
    float u = saturate(effectiveDepth / height);
    return amount * (1.0 - sqrt(max(0.0, u * (2.0 - u))));
}

vec4 sampleForegroundSource(vec2 uv) {
    return texture(uSource, clamp(uv, vec2(0.001), vec2(0.999)));
}

vec4 sampleForegroundDispersion(vec2 center, vec2 offset) {
    if (dot(offset, offset) < 1e-12) {
        vec4 s = sampleForegroundSource(center);
        return vec4(s.rgb / max(s.a, kEps), s.a);
    }
    float taps[5] = float[5](-1.0, -0.5, 0.0, 0.5, 1.0);
    vec3 weights[5] = vec3[5](
        vec3(0.00, 0.00, 0.65),
        vec3(0.00, 0.25, 0.35),
        vec3(0.00, 0.50, 0.00),
        vec3(0.35, 0.25, 0.00),
        vec3(0.65, 0.00, 0.00)
    );
    vec3 accumRGB = vec3(0.0);
    float accumAlpha = 0.0;
    for (int i = 0; i < 5; ++i) {
        vec4 s = sampleForegroundSource(center + taps[i] * offset);
        accumRGB += (s.rgb / max(s.a, kEps)) * weights[i];
        accumAlpha += s.a;
    }
    return vec4(accumRGB, accumAlpha * 0.2);
}

void main() {
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 sdfPoint = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    vec4 field = sdfElementTexel(sdfPoint, uHalfSize, uCornerRadius, blend, 0.0);
    float d = field.x;
    float fw = fwidth(d);
    if (field.w < 0.001) {
        discard;
    }
    float coverage = saturate(0.5 - d / max(fw, 1e-4)) * field.w;
    if (coverage <= 0.0) {
        discard;
    }
    float depth = -d;
    vec2 normal = field.yz;

    vec2 refractionAxis = projectNormalToUV(rotate2D(normal, uDirections.xy), uUvMatrix);
    float refractionMagnitude = bevelDisplacement(depth, uRefraction.z, uRefraction.x, uRefraction.y);
    vec2 refractedUV = vUv + refractionMagnitude * refractionAxis;

    vec2 dispersionAxis = dispersionAxisUV(normal, uDirections.zw, uUvMatrix);
    float dispersionMagnitude = bevelDisplacement(depth, uDispersion.z, uDispersion.x, uDispersion.y);
    vec2 dispersionOffset = dispersionMagnitude * dispersionAxis;

    vec4 dispersed = sampleForegroundDispersion(refractedUV, dispersionOffset);
    float alpha = coverage * dispersed.a;
    vec4 premultiplied = vec4(dispersed.rgb * alpha, alpha);

    float edgeSpan = uEdgeFade.y - uEdgeFade.x;
    float edgeRamp = abs(edgeSpan) > kEps
        ? saturate((d - uEdgeFade.x) / edgeSpan)
        : (d >= uEdgeFade.x ? 1.0 : 0.0);
    float edgeMaskOpacity = mix(uEdgeFade.z, uEdgeFade.w, edgeRamp);
    fragColor = (1.0 - edgeMaskOpacity) * premultiplied * uOpacity;
}
`;
