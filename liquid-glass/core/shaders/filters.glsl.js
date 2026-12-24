/**
 * Utility shaders matching IPR Filters.glsl:
 * - VibrantColorMatrix (for normal & selected tab icon/label content)
 * - RestingMaterial (blur + color matrix + SDF clip for unlifted lens)
 * - InnerShadow (capsule inner shadow for lifted lens)
 * - Blit / Textured quad / DestinationOut cutout
 */

import { COMMON_GLSL } from './common.glsl.js';
import { SDF_ELEMENT_GLSL } from './sdfElement.glsl.js';

export const BLIT_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTexture;
uniform float uOpacity;
void main() {
    fragColor = texture(uTexture, vUv) * uOpacity;
}
`;

export const VIBRANT_CONTENT_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uCoverage;
uniform vec4 uColorRow0;
uniform vec4 uColorRow1;
uniform vec4 uColorRow2;
uniform vec4 uColorBias;
uniform float uOpacity;
uniform int uUseCutout;
uniform vec2 uViewportSize;
uniform vec2 uCutoutCenter;
uniform vec2 uCutoutHalfSize;
uniform float uCutoutRadius;
uniform int uInvertCutout; // 0 = exclude lens (normal row), 1 = inside lens only (selected row)

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

void main() {
    float maskAlpha = texture(uCoverage, vUv).a;
    if (maskAlpha <= 0.001) {
        discard;
    }

    float cutout = 1.0;
    if (uUseCutout != 0) {
        vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
        vec2 p = logicalPos - uCutoutCenter;
        vec2 blend = continuousCornerBlend(uCutoutHalfSize, uCutoutRadius);
        float d = sdfElementTexel(p, uCutoutHalfSize, uCutoutRadius, blend, 0.0).x;
        float fw = max(fwidth(d), 1e-4);
        float inside = saturate(-d / fw + 0.5);
        cutout = (uInvertCutout != 0) ? inside : (1.0 - inside);
    }

    float finalAlpha = maskAlpha * cutout * uOpacity;
    if (finalAlpha <= 0.001) {
        discard;
    }

    vec4 d = texture(uBackdrop, vUv);
    vec4 src = vec4(d.rgb / max(d.a, 1e-6), d.a);
    vec3 mapped = vec3(
        dot(uColorRow0, src) + uColorBias.r,
        dot(uColorRow1, src) + uColorBias.g,
        dot(uColorRow2, src) + uColorBias.b
    );
    mapped = clamp(mapped, vec3(0.0), vec3(1.0));
    fragColor = vec4(mapped * finalAlpha, finalAlpha);
}
`;

export const RESTING_LENS_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform float uOpacity;
uniform float uBlurLod;
uniform vec4 uColorRow0;
uniform vec4 uColorRow1;
uniform vec4 uColorRow2;
uniform vec4 uColorBias;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

void main() {
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 sdfPoint = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    vec4 field = sdfElementTexel(sdfPoint, uHalfSize, uCornerRadius, blend, 0.0);
    float d = field.x;
    float fw = max(fwidth(d), 1e-4);
    float cov = saturate(-d / fw + 0.5);
    if (cov <= 0.001 || uOpacity <= 0.001) {
        discard;
    }
    vec4 bg = textureLod(uSource, vUv, uBlurLod);
    vec4 src = vec4(bg.rgb / max(bg.a, 1e-6), bg.a);
    vec3 mapped = vec3(
        dot(uColorRow0, src) + uColorBias.r,
        dot(uColorRow1, src) + uColorBias.g,
        dot(uColorRow2, src) + uColorBias.b
    );
    mapped = clamp(mapped, vec3(0.0), vec3(1.0));
    float a = cov * uOpacity;
    fragColor = vec4(mapped * a, a);
}
`;

export const INNER_SHADOW_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform float uShadowRadius;
uniform float uShadowOffsetY;
uniform float uOpacity;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

void main() {
    if (uOpacity <= 0.001 || uShadowRadius <= 0.001) {
        discard;
    }
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 p = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    float d = sdfElementTexel(p, uHalfSize, uCornerRadius, blend, 0.0).x;
    float fw = max(fwidth(d), 1e-4);
    float inside = saturate(-d / fw + 0.5);
    if (inside <= 0.001) {
        discard;
    }
    float shiftedD = sdfElementTexel(p - vec2(0.0, uShadowOffsetY), uHalfSize, uCornerRadius, blend, 0.0).x;
    float shadow = gaussianShadowFalloff(-shiftedD / max(uShadowRadius, 1e-4));
    float a = inside * shadow * uOpacity;
    fragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

/**
 * 1:1 port of IPR Source/Platform/WebGL/Shaders/VariableBlur.glsl (IPR_VB_DOWNSAMPLE)
 * 9-tap separable binomial [1/4, 1/2, 1/4] (x) [1/4, 1/2, 1/4] Gaussian mip pyramid.
 */
export const BINOMIAL_DOWNSAMPLE_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

out vec4 fragColor;

uniform sampler2D uChainInput;
uniform vec2 uTexel;
uniform vec2 uSize;

vec4 combineBinomial3x3(vec4 center, vec4 cardinalSum, vec4 diagonalSum) {
    return center * 0.25 + cardinalSum * 0.125 + diagonalSum * 0.0625;
}

void main() {
    vec2 centerUV = (floor(gl_FragCoord.xy) + 0.5) * uTexel;
    vec2 stepX = vec2(uTexel.x, 0.0);
    vec2 stepY = vec2(0.0, uTexel.y);
    vec4 center = textureLod(uChainInput, centerUV, 0.0);
    vec4 cardinalSum = textureLod(uChainInput, centerUV - stepX, 0.0) +
        textureLod(uChainInput, centerUV + stepX, 0.0) +
        textureLod(uChainInput, centerUV - stepY, 0.0) +
        textureLod(uChainInput, centerUV + stepY, 0.0);
    vec4 diagonalSum = textureLod(uChainInput, centerUV - stepX - stepY, 0.0) +
        textureLod(uChainInput, centerUV - stepX + stepY, 0.0) +
        textureLod(uChainInput, centerUV + stepX - stepY, 0.0) +
        textureLod(uChainInput, centerUV + stepX + stepY, 0.0);
    fragColor = combineBinomial3x3(center, cardinalSum, diagonalSum);
}
`;

/**
 * 1:1 port of FlexInteraction GlowView (VibrantColorMatrixFilter with clampLimit = 1.0)
 * clipped to GlowContainer's continuous-corner capsule SDF.
 */
export const FLEX_GLOW_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uCoverage;
uniform vec2 uViewportSize;
uniform vec2 uPlatterCenter;
uniform vec2 uPlatterHalfSize;
uniform float uPlatterRadius;
uniform vec4 uColorRow0;
uniform vec4 uColorRow1;
uniform vec4 uColorRow2;
uniform vec4 uColorBias;
uniform float uOpacity;
uniform int uLocalized;
uniform vec2 uGlowCenter;
uniform vec2 uGlowExtent; // diameter * extent * scale * platterFlex.scale

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

void main() {
    if (uOpacity <= 0.001) {
        discard;
    }
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 p = logicalPos - uPlatterCenter;
    vec2 blend = continuousCornerBlend(uPlatterHalfSize, uPlatterRadius);
    float d = sdfElementTexel(p, uPlatterHalfSize, uPlatterRadius, blend, 0.0).x;
    float fw = max(fwidth(d), 1e-4);
    float clip = saturate(-d / fw + 0.5);
    if (clip <= 0.001) {
        discard;
    }

    float maskAlpha = 1.0;
    if (uLocalized != 0) {
        vec2 maskUv = (logicalPos - uGlowCenter) / max(uGlowExtent, vec2(1e-4)) + 0.5;
        if (any(lessThan(maskUv, vec2(0.0))) || any(greaterThan(maskUv, vec2(1.0)))) {
            discard;
        }
        maskAlpha = texture(uCoverage, maskUv).a;
        if (maskAlpha <= 0.001) {
            discard;
        }
    }

    vec4 bg = texture(uBackdrop, vUv);
    vec4 src = vec4(bg.rgb / max(bg.a, 1e-6), bg.a);
    vec3 mapped = vec3(
        dot(uColorRow0, src) + uColorBias.r,
        dot(uColorRow1, src) + uColorBias.g,
        dot(uColorRow2, src) + uColorBias.b
    );
    // FlexInteraction.cpp:211: clampLimit = 1.0 (extended-sRGB floor -0.75 from Filters.glsl:346)
    mapped = clamp(mapped, vec3(-0.75), vec3(1.0));
    float a = saturate(maskAlpha * clip * uOpacity);
    fragColor = vec4(mapped * a, a);
}
`;

/**
 * Reusable continuous-corner capsule shader for solid fills (Slider track, bar, resting thumb)
 * and punchout Gaussian drop shadows (MaterialView.cpp: setPunchoutShadow(true)).
 */
export const SOLID_CAPSULE_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform vec4 uColor;
uniform float uOpacity;
uniform int uUseClip;
uniform vec2 uClipCenter;
uniform vec2 uClipHalfSize;
uniform float uClipRadius;
uniform int uShadowOnly; // 1 = punchout drop shadow outside capsule
uniform vec2 uShadowOffset;
uniform float uShadowRadius;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

void main() {
    if (uOpacity <= 0.001 || uColor.a <= 0.001) {
        discard;
    }
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);

    float clip = 1.0;
    if (uUseClip != 0) {
        vec2 cp = logicalPos - uClipCenter;
        vec2 cBlend = continuousCornerBlend(uClipHalfSize, uClipRadius);
        float cd = sdfElementTexel(cp, uClipHalfSize, uClipRadius, cBlend, 0.0).x;
        float cfw = max(fwidth(cd), 1e-4);
        clip = saturate(-cd / cfw + 0.5);
        if (clip <= 0.001) {
            discard;
        }
    }

    vec2 p = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    float d = sdfElementTexel(p, uHalfSize, uCornerRadius, blend, 0.0).x;
    float fw = max(fwidth(d), 1e-4);
    float inside = saturate(-d / fw + 0.5);

    float cov;
    if (uShadowOnly != 0) {
        float sd = sdfElementTexel(p - uShadowOffset, uHalfSize, uCornerRadius, blend, 0.0).x;
        float falloff = gaussianShadowFalloff(sd / max(uShadowRadius, 1e-4));
        cov = (1.0 - inside) * falloff;
    } else {
        cov = inside;
    }

    float a = saturate(cov * clip * uColor.a * uOpacity);
    if (a <= 0.001) {
        discard;
    }
    fragColor = vec4(uColor.rgb * a, a);
}
`;

/**
 * Reusable mipmap Gaussian blur shader clipped to a continuous-corner capsule
 * (used for LiquidLensStyle::Small backgroundBlur in MaterialView.cpp:409).
 */
export const BLUR_CAPSULE_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;
uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform float uBlurLod;
uniform float uOpacity;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

void main() {
    if (uOpacity <= 0.001) {
        discard;
    }
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 p = logicalPos - uCenter;
    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    float d = sdfElementTexel(p, uHalfSize, uCornerRadius, blend, 0.0).x;
    float fw = max(fwidth(d), 1e-4);
    float cov = saturate(-d / fw + 0.5);
    if (cov <= 0.001) {
        discard;
    }
    vec4 s = textureLod(uSource, vUv, uBlurLod);
    fragColor = s * (cov * uOpacity);
}
`;
