/**
 * Shared white-background Liquid Glass shader (liquid-glass-main lighting.glsl +
 * corners.glsl rimCoverage + glass.frag.glsl ambientRim).
 *
 * Used automatically by core/gl/whiteGlass.js whenever backdropMode is 'light' / 'white'
 * (#FFFFFF). On 'image' and 'dark' (#000000) backdrops, all components keep using the
 * classic UiUi / IPR shaders (glass.glsl.js + glassGroup.glsl.js).
 *
 * Supports 1 capsule OR up to MAX_GLASS_GROUP_PLATTERS (8) merged sdfUnion() capsules.
 */

import { COMMON_GLSL } from './common.glsl.js';
import { SDF_ELEMENT_GLSL } from './sdfElement.glsl.js';
import { MAX_GLASS_GROUP_PLATTERS } from './glassGroup.glsl.js';

export const WHITE_GLASS_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSource;       // Full-res level-0 backdrop (sharp)
uniform sampler2D uBackdrop;     // Mipmapped backdrop (smooth frost + ambientRim)
uniform vec2 uViewportSize;
uniform float uPixel;            // Local CSS px per output pixel (1 / dpr)
uniform int uCount;
uniform vec4 uRects[${MAX_GLASS_GROUP_PLATTERS}];   // xy = center (pt), zw = halfSize (pt)
uniform float uRadii[${MAX_GLASS_GROUP_PLATTERS}];  // corner radius (pt)
uniform float uSmoothness;       // sdfUnion smoothness (pt)
uniform int uFrosted;            // 1 = regular/light/dark frosted, 0 = clear sharp
uniform float uFrostLod;
uniform float uRimLod;
uniform vec4 uFace;              // lift, gain, curve, saturation
uniform vec4 uLighting;          // shine, sheen, hairline, hairlineCap
uniform vec4 uOptics;            // bezel, pull, darkFlag, outerMix
uniform vec4 uShadow;            // x, y, sigma, alpha
uniform vec2 uLight;             // specular light direction (default 0, -1 = straight above)
uniform float uOpacity;

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

const int kMaxPlatters = ${MAX_GLASS_GROUP_PLATTERS};
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec2 LIGHT_AXIS = vec2(0.0, -1.0);
const float BEVEL = 1.2;
const float SHADE_DEPTH = 18.0;
const float SHEEN_DEPTH = 6.0;
const float SHADE = 0.019;
const float HAIRLINE_WIDTH = 0.85;
const float REFLECTION_REACH = 28.0;

float gaussianEdge(float x) {
    float a = abs(x) * 0.70710678;
    float t = 1.0 + a * (0.278393 + a * (0.230389 + a * (0.000972 + a * 0.078108)));
    float t2 = t * t;
    float e = 1.0 - 1.0 / (t2 * t2);
    return 0.5 * (1.0 + sign(x) * e);
}

float coverage(float d) {
    return 1.0 - smoothstep(-0.8 * uPixel, 0.8 * uPixel, d);
}

float coverageFast(float d, float e, float invBand) {
    float t = clamp((d + e) * invBand, 0.0, 1.0);
    return 1.0 - t * t * (3.0 - 2.0 * t);
}

// Exact 3-point Gauss-Lobatto stroke coverage from liquid-glass-main corners.glsl
float rimCoverage(float d, float width) {
    float stroke = 0.0;
    float e = 0.8 * uPixel;
    if (d > -e && d < width + e) {
        float invBand = 0.625 / max(uPixel, 1e-4);
        float inner = coverageFast(d - width * 0.173, e, invBand);
        float middle = coverageFast(d - width * 0.5, e, invBand);
        float outer = coverageFast(d - width * 0.827, e, invBand);
        stroke = max((7.0 * (inner + outer) + 16.0 * middle) * (1.0 / 30.0) - coverageFast(d, e, invBand), 0.0);
    }
    return stroke;
}

float lensProfile(float within, float band) {
    float t = clamp(within / max(band, 1e-4), 0.0, 1.0);
    return 1.0 - sqrt(max(0.0, t * (2.0 - t)));
}

vec2 toUv(vec2 logicalPos) {
    return clamp(vec2(logicalPos.x / uViewportSize.x, 1.0 - logicalPos.y / uViewportSize.y), vec2(0.001), vec2(0.999));
}

vec3 sharpAt(vec2 logicalPos) {
    vec4 s = textureLod(uSource, toUv(logicalPos), 0.0);
    return s.rgb / max(s.a, 1e-6);
}

vec3 frostAt(vec2 logicalPos, float lod) {
    vec4 s = textureLod(uBackdrop, toUv(logicalPos), lod);
    return s.rgb / max(s.a, 1e-6);
}

vec4 sampleGroup(vec2 logicalPos, out vec2 centerOut, out vec2 halfOut) {
    vec4 acc = vec4(1e6, 0.0, -1.0, 0.0);
    centerOut = vec2(0.0);
    halfOut = vec2(1.0);
    for (int i = 0; i < kMaxPlatters; ++i) {
        if (i >= uCount) break;
        vec2 c = uRects[i].xy;
        vec2 h = uRects[i].zw;
        float r = uRadii[i];
        vec2 blend = continuousCornerBlend(h, r);
        vec4 e = sdfElementTexel(logicalPos - c, h, r, blend, 0.0);
        if (i == 0) {
            acc = e;
            centerOut = c;
            halfOut = h;
        } else {
            float s = uSmoothness > 1e-3 ? clamp(0.5 + 0.5 * (e.x - acc.x) / uSmoothness, 0.0, 1.0) : (acc.x <= e.x ? 1.0 : 0.0);
            centerOut = mix(c, centerOut, s);
            halfOut = mix(h, halfOut, s);
            acc = sdfUnion(e, acc, uSmoothness);
        }
    }
    return acc;
}

vec3 faceTone(vec3 seen) {
    if (uFrosted == 0) return seen;
    float l = dot(seen, LUMA);
    float tl = uFace.x + l * (uFace.y - uFace.z * l);
    float chroma = max(max(seen.r, seen.g), seen.b) - min(min(seen.r, seen.g), seen.b);
    float sat = uFace.w * (1.0 - 0.38 * smoothstep(0.12, 0.72, chroma));
    return clamp(vec3(tl) + (seen - vec3(l)) * sat, 0.0, 1.0);
}

// Exact finish() from liquid-glass-main lighting.glsl
vec3 finishLighting(vec3 seen, vec2 n, float d) {
    if (d > -SHADE_DEPTH) {
        float within = max(-d, 0.0);
        float facing = dot(n, uLight);
        float alignment = abs(facing);
        float flank = 1.0 - alignment;
        float bump = within < 7.0 ? smoothstep(0.0, 7.0, within) : (1.0 - smoothstep(7.0, SHADE_DEPTH, within));
        float flankBand = within < 5.0 ? 1.0 : (within >= 17.0 ? 0.0 : 1.0 - smoothstep(5.0, 17.0, within));
        seen *= 1.0 - (SHADE * max(facing, 0.0) * bump + SHADE * flank * flankBand);

        float rawBevel = rimCoverage(-d, 0.85 * BEVEL);
        if (within < SHEEN_DEPTH || rawBevel > 0.0) {
            float shine = alignment * alignment * alignment;
            if (within < SHEEN_DEPTH) {
                float sheen = uLighting.y * shine * (1.0 - within * (1.0 / SHEEN_DEPTH));
                seen += (1.0 - seen) * sheen;
            }
            if (rawBevel > 0.0) {
                float bevel = rawBevel / max(coverage(d), 1e-4);
                seen = min(seen + uLighting.x * shine * bevel, vec3(1.0));
            }
        }
    }
    return seen;
}

// Exact hairline() from liquid-glass-main lighting.glsl (darkens flanks on pure white!)
float outerHairline(vec2 logicalPos, vec2 n, float d) {
    float dark = 0.0;
    if (uLighting.z > 0.0) {
        float band = rimCoverage(d, HAIRLINE_WIDTH);
        if (band > 0.0) {
            float flank = 1.0 - abs(dot(n, LIGHT_AXIS));
            float strength = uLighting.z * mix(uLighting.w, 1.0, flank);
            float luma = dot(sharpAt(logicalPos), LUMA);
            dark = band * min(strength / max(luma, 0.35), 0.9);
        }
    }
    return dark;
}

// Chromatic ambient edge reflection on every glass size (suppressed on neutral/white)
vec3 ambientRim(vec3 lit, vec2 logicalPos, float d, vec2 n, vec2 center, vec2 halfSize, float wash) {
    vec2 edge = logicalPos - d * n;
    vec2 ray = n * REFLECTION_REACH;
    vec3 far = uFrosted == 1 ? frostAt(edge + ray, uRimLod) : sharpAt(edge + ray);
    vec3 nearby = uFrosted == 1
        ? max(
            0.42 * frostAt(edge + ray * 0.33, uRimLod)
            + 0.34 * frostAt(edge + ray * 0.66, uRimLod)
            + 0.24 * far,
            0.62 * far
        )
        : 0.35 * sharpAt(edge + ray * 0.33) + 0.35 * sharpAt(edge + ray * 0.66) + 0.30 * far;
    float chroma = max(nearby.r, max(nearby.g, nearby.b)) - min(nearby.r, min(nearby.g, nearby.b));
    if (chroma <= 0.008) return lit;

    vec3 local = uFrosted == 1 ? frostAt(edge, uRimLod) : sharpAt(edge);
    vec3 delta = max(nearby - local, vec3(0.0));
    float peak = max(delta.r, max(delta.g, delta.b));
    if (peak <= 0.0) return lit;

    float gain = uFrosted == 1 ? inversesqrt(0.05 + peak) : 0.55;
    vec3 spill = delta * (gain * smoothstep(0.008, 0.075, chroma));
    float weight = 0.30 * wash * wash;
    float rawBevel = rimCoverage(-d, BEVEL);
    if (rawBevel > 0.0) {
        float bevel = rawBevel / max(coverage(d), 1e-4);
        vec2 offset = (edge - center) / max(halfSize, vec2(1.0));
        float lateral = dot(offset, vec2(-n.y, n.x));
        float glint = 1.0 - smoothstep(0.0, 0.75, abs(lateral));
        weight += (0.66 + 0.20 * glint) * bevel;
    }
    return lit + (1.0 - lit) * spill * weight;
}

void main() {
    if (uCount <= 0 || uOpacity <= 0.001) discard;
    vec2 logicalPos = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 center, halfSize;
    vec4 elem = sampleGroup(logicalPos, center, halfSize);
    float d = elem.x;
    vec2 n = elem.yz;
    float cover = coverage(d) * elem.w;
    float dark = outerHairline(logicalPos, n, d) * elem.w;

    if (uShadow.w > 0.0 && cover < 1.0) {
        vec2 sc, sh;
        float sd = sampleGroup(logicalPos - uShadow.xy, sc, sh).x;
        float shade = 1.0 - gaussianEdge(sd / max(uShadow.z, 1e-4));
        dark += (1.0 - cover - dark) * uShadow.w * shade * elem.w;
    }

    if (cover <= 0.001 && dark <= 0.001) discard;

    vec3 body = vec3(0.0);
    if (cover > 0.001) {
        float within = max(-d, 0.0);
        float halfMin = max(min(halfSize.x, halfSize.y), 1.0);
        float band = clamp(uOptics.x, 1.0, halfMin);
        float pull = within < band ? halfMin * uOptics.y * lensProfile(within, band) : 0.0;
        vec2 at = logicalPos - n * pull;
        vec3 seen = uFrosted == 1 ? frostAt(at, uFrostLod) : sharpAt(at);
        seen = faceTone(seen);

        if (uFrosted == 1 && within < 1.0 && uOptics.w > 0.0) {
            float outer = max(16.0, halfMin * 0.5) * lensProfile(within, max(16.0, halfMin * 0.4));
            seen = mix(seen, frostAt(logicalPos + n * outer, uFrostLod), uOptics.w * (1.0 - within));
        }

        vec3 lit = finishLighting(seen, n, d);
        float rimDepth = min(uFrosted == 1 ? 12.0 : 5.0, 0.6 * halfMin);
        if (within < rimDepth) {
            lit = ambientRim(lit, logicalPos, d, n, center, halfSize, 1.0 - within / rimDepth);
        }
        body = lit;
    }

    fragColor = vec4(body * cover, cover + dark) * uOpacity;
}
`;
