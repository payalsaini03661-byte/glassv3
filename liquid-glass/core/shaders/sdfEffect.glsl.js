/**
 * 1:1 port of IPR Source/Platform/WebGL/Shaders/SDFEffect.glsl
 * Used for key/fill glass highlight + vibrant color matrix compositing,
 * and for LiquidLens content/background displacement warping.
 */

import { COMMON_GLSL } from './common.glsl.js';
import { SDF_ELEMENT_GLSL } from './sdfElement.glsl.js';

export const SDF_HIGHLIGHT_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform float uOvalization;
uniform float uHighlightSpread;
uniform float uOpacity;
// VibrantColorMatrix (GlassLayers.cpp highlightVibrancy)
uniform vec4 uColorRow0;
uniform vec4 uColorRow1;
uniform vec4 uColorRow2;
uniform float uBias;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

const float kSDFEpsilon = 1e-4;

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
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 sdfPoint = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    vec4 texel = sdfElementTexel(sdfPoint, uHalfSize, uCornerRadius, blend, uOvalization);
    float depth = -texel.x;
    float width = max(fwidth(depth), 1e-4);
    float curvature = 0.75; // GlassLayers.cpp makeHighlight()

    // Exact 4-lobe SDFDiffuseKeyFillHighlight (GlassLayers.cpp + SDFDraw.cpp)
    // keyHeight=1, fillHeight=1, keyAmount=0.5, fillAmount=0.5
    // diffuseHeightScale=8, diffuseAmountScale=0.15, diffuseSpreadScale=0.65
    float cosSpread = cos(uHighlightSpread);
    float diffuseCosSpread = cos(uHighlightSpread * 0.65);
    float specBias = 0.0;              // 1 / 0.5 - 2 = 0
    float diffBias = 1.0 / 0.075 - 2.0; // 11.3333

    // keyAngle = 0 -> (0, -1), fillAngle = PI -> (0, 1)
    vec2 keyDir = vec2(0.0, -1.0);
    vec2 fillDir = vec2(0.0, 1.0);
    float keyLobe = evaluateHighlightLobe(texel.yz, depth, width, 1.0, cosSpread, keyDir, curvature);
    float fillLobe = evaluateHighlightLobe(texel.yz, depth, width, 1.0, cosSpread, fillDir, curvature);
    float diffKeyLobe = evaluateHighlightLobe(texel.yz, depth, width, 8.0, diffuseCosSpread, keyDir, 1.0);
    float diffFillLobe = evaluateHighlightLobe(texel.yz, depth, width, 8.0, diffuseCosSpread, fillDir, 1.0);

    float total = keyLobe + fillLobe + diffKeyLobe + diffFillLobe;
    if (total < kSDFEpsilon) {
        discard;
    }

    float coverage =
        applyHighlightBias(keyLobe, specBias) +
        applyHighlightBias(fillLobe, specBias) +
        applyHighlightBias(diffKeyLobe, diffBias) +
        applyHighlightBias(diffFillLobe, diffBias);

    vec4 d = texture(uBackdrop, vUv);
    vec3 straight = d.rgb / max(d.a, 1e-6);
    vec3 mapped = vec3(
        dot(uColorRow0.xyz, straight) + uBias,
        dot(uColorRow1.xyz, straight) + uBias,
        dot(uColorRow2.xyz, straight) + uBias
    );
    mapped = clamp(mapped, vec3(-0.75), vec3(1.0));
    float a = clamp(coverage * uOpacity, 0.0, 1.0);
    fragColor = vec4(mapped * a, a);
}
`;

export const DISPLACEMENT_WARP_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform float uOvalization;
uniform float uMapHeight;       // MaterialView.cpp: 11.2 pt
uniform float uAmount;          // MaterialView.cpp: 9 * expansion (bg), -17.5 * lift (content)
uniform float uOpacity;
uniform int uClipToLens;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

const float kFlatDiagonalInset = 1.0 - 0.70710678;

void main() {
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 sdfPoint = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    vec4 texel = sdfElementTexel(sdfPoint, uHalfSize, uCornerRadius, blend, uOvalization);
    float depth = -texel.x;
    float width = max(fwidth(depth), 1e-4);
    float coverage = saturate(depth / width + 0.5) * texel.w;

    if (uClipToLens != 0 && coverage <= 0.001) {
        discard;
    }

    float height = max(uMapHeight, 1e-4);
    float t = saturate(depth / height);
    float circularProfile = sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)));
    float magnitude = circularProfile; // curvature = 1.0
    vec2 disp = texel.yz * (1.0 - magnitude) * saturate((height - depth) / width + 0.5);

    vec2 offsetUv = vec2(disp.x, -disp.y) * (uAmount / uViewportSize);
    vec4 sampled = texture(uSource, clamp(vUv + offsetUv, vec2(0.001), vec2(0.999)));
    if (uClipToLens != 0) {
        fragColor = sampled * coverage * uOpacity;
    } else {
        fragColor = sampled * uOpacity;
    }
}
`;
