/**
 * WebGL2 Compositor for the iOS 27 Siri Orb (Clear Liquid Glass + Top Black Gradient + Center Aurora)
 *
 * Rendering layers:
 *  1. Shared backdrop wallpaper (../image.png, cover fit, binomial mipmap pyramid)
 *  2. Soft ambient aurora caustic glow cast underneath the bottom edge of the glass orb
 *  3. Clear Liquid Glass body (exact core/ GlassMaterialProvider 'clear' + GLASS_BACKGROUND_FRAG_GLSL)
 *     or whiteGlass when backdrop mode is 'light'
 *  4. Top-half smooth OLED black gradient (with faint Face ID / camera lens optics)
 *     + smooth luminous center aurora ribbon (white core, warm gold/amber upper, cool cyan/blue lower)
 *  5. Crisp 4-lobe SDF specular highlight + lower rim sheen on top so it reads as one glass sphere/pill
 *  6. Interactive FlexInteraction touch glow (GlowView)
 */

import { FULLSCREEN_VERTEX_GLSL, COMMON_GLSL } from '../core/shaders/common.glsl.js';
import { SDF_ELEMENT_GLSL } from '../core/shaders/sdfElement.glsl.js';
import { GLASS_BACKGROUND_FRAG_GLSL } from '../core/shaders/glass.glsl.js';
import { SDF_HIGHLIGHT_FRAG_GLSL } from '../core/shaders/sdfEffect.glsl.js';
import {
  BLIT_FRAG_GLSL,
  BINOMIAL_DOWNSAMPLE_FRAG_GLSL,
  FLEX_GLOW_FRAG_GLSL,
} from '../core/shaders/filters.glsl.js';
import {
  createProgram,
  createRenderTarget,
  resizeRenderTarget,
  buildBinomialMipmap,
  createEmptyTexture,
  clearAndResizeTexture,
  uploadCanvasRegion,
} from '../core/gl/glUtils.js';
import {
  GLOW_COVERAGE_EXTENT,
  makeBigGlowMatrix,
  makeLittleGlowMatrix,
  createGlowCoverageTexture,
} from '../core/gl/glow.js';
import {
  resolveGlass,
  HIGHLIGHT_VIBRANCY,
} from '../core/glass/materialProvider.js';
import { buildGlassBackgroundUniforms } from '../core/glass/renderParams.js';
import {
  shouldUseWhiteGlass,
  createWhiteGlassProgram,
  drawWhiteGlass,
} from '../core/gl/whiteGlass.js';

/**
 * Custom fragment shader:
 *  - Soft bottom ambient glow outside the orb (when uPass == 0)
 *  - Top-half smooth black Dynamic Island gradient + faint optics + center aurora band (when uPass == 1)
 */
const SIRI_ORB_FX_FRAG_GLSL = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uViewportSize;
uniform vec2 uCenter;
uniform vec2 uHalfSize;
uniform float uCornerRadius;
uniform float uMorph;          // 0 = compact black Dynamic Island, 1 = orb / response glass
uniform float uAuroraVis;      // 1 = orb aurora active, 0 = tucked in island / dissolved in response
uniform float uThinkingMix;    // 0 = other, 1 = compact black-to-clear thinking capsule
uniform float uResponseMix;    // 0 = island/orb, 1 = expanded wide response pill
uniform float uTime;
uniform float uBlackCoverage;  // default ~0.48 (top half)
uniform float uBlackSoftness;  // default ~0.30 (smooth gradient)
uniform float uAuroraIntensity;
uniform float uAuroraSpeed;
uniform float uShowSensors;
uniform float uBottomGlow;
uniform int uPass;             // 0 = external ambient bottom glow, 1 = interior black + aurora + edge depth

${COMMON_GLSL}
${SDF_ELEMENT_GLSL}

// Exact 21-knot asymmetric Gaussian RGB fits measured directly from the 2000x668 target aurora
// Each vec4 is (amplitude, peakY, sigmaTop, sigmaBot) — MAE 2.74/255 (~37.1 dB PSNR)
const int kAuroraKnots = 21;
const vec4 kAuroraR[21] = vec4[21](
    vec4(0.000,0.545,0.024,0.020), vec4(0.025,0.522,0.023,0.020), vec4(0.082,0.498,0.020,0.017),
    vec4(0.173,0.471,0.023,0.021), vec4(0.327,0.440,0.027,0.031), vec4(0.550,0.413,0.029,0.039),
    vec4(0.801,0.391,0.033,0.046), vec4(0.962,0.373,0.040,0.056), vec4(0.999,0.360,0.047,0.066),
    vec4(1.000,0.354,0.052,0.072), vec4(1.000,0.356,0.055,0.074), vec4(0.999,0.367,0.055,0.070),
    vec4(0.975,0.386,0.052,0.060), vec4(0.833,0.411,0.050,0.053), vec4(0.547,0.434,0.055,0.058),
    vec4(0.334,0.461,0.061,0.059), vec4(0.209,0.490,0.066,0.056), vec4(0.141,0.518,0.062,0.050),
    vec4(0.097,0.549,0.054,0.038), vec4(0.053,0.560,0.048,0.030), vec4(0.000,0.576,0.040,0.024)
);
const vec4 kAuroraG[21] = vec4[21](
    vec4(0.000,0.545,0.024,0.020), vec4(0.025,0.522,0.023,0.020), vec4(0.083,0.498,0.018,0.017),
    vec4(0.178,0.470,0.022,0.021), vec4(0.337,0.439,0.027,0.030), vec4(0.567,0.413,0.030,0.038),
    vec4(0.801,0.394,0.036,0.052), vec4(0.962,0.381,0.043,0.070), vec4(0.997,0.374,0.049,0.091),
    vec4(0.997,0.376,0.055,0.108), vec4(0.999,0.387,0.058,0.110), vec4(0.989,0.404,0.056,0.102),
    vec4(0.902,0.428,0.054,0.090), vec4(0.685,0.452,0.055,0.081), vec4(0.470,0.475,0.056,0.075),
    vec4(0.319,0.495,0.057,0.067), vec4(0.220,0.516,0.058,0.057), vec4(0.154,0.536,0.052,0.047),
    vec4(0.100,0.560,0.045,0.036), vec4(0.053,0.566,0.039,0.028), vec4(0.000,0.580,0.032,0.022)
);
const vec4 kAuroraB[21] = vec4[21](
    vec4(0.000,0.545,0.024,0.020), vec4(0.025,0.522,0.023,0.020), vec4(0.080,0.498,0.020,0.018),
    vec4(0.165,0.471,0.023,0.023), vec4(0.296,0.444,0.030,0.033), vec4(0.469,0.431,0.040,0.042),
    vec4(0.718,0.430,0.052,0.050), vec4(0.922,0.437,0.067,0.062), vec4(0.983,0.444,0.080,0.081),
    vec4(0.992,0.426,0.067,0.092), vec4(0.990,0.445,0.074,0.090), vec4(0.981,0.509,0.105,0.062),
    vec4(0.918,0.543,0.103,0.050), vec4(0.727,0.554,0.096,0.046), vec4(0.478,0.550,0.087,0.053),
    vec4(0.296,0.531,0.068,0.068), vec4(0.209,0.531,0.056,0.064), vec4(0.153,0.545,0.047,0.052),
    vec4(0.101,0.565,0.038,0.039), vec4(0.055,0.569,0.032,0.028), vec4(0.000,0.582,0.028,0.022)
);

void sampleAuroraParams(float u, out vec4 pr, out vec4 pg, out vec4 pb) {
    float f = clamp(u, 0.0, 1.0) * float(kAuroraKnots - 1);
    int i0 = min(kAuroraKnots - 2, int(floor(f)));
    float frac = f - float(i0);
    vec4 r0 = kAuroraR[0], r1 = kAuroraR[1];
    vec4 g0 = kAuroraG[0], g1 = kAuroraG[1];
    vec4 b0 = kAuroraB[0], b1 = kAuroraB[1];
    for (int k = 0; k < kAuroraKnots; k++) {
        if (k == i0)     { r0 = kAuroraR[k]; g0 = kAuroraG[k]; b0 = kAuroraB[k]; }
        if (k == i0 + 1) { r1 = kAuroraR[k]; g1 = kAuroraG[k]; b1 = kAuroraB[k]; }
    }
    pr = mix(r0, r1, frac);
    pg = mix(g0, g1, frac);
    pb = mix(b0, b1, frac);
}

float evalAsymGaussian(float y, vec4 p) {
    float dy = y - p.y;
    float sig = dy < 0.0 ? p.z : p.w;
    return p.x * exp(-(dy * dy) / max(2.0 * sig * sig, 1e-6));
}

void main() {
    // Convert GL UV (origin bottom-left) to CSS logical pt (origin top-left)
    vec2 pCss = vec2(vUv.x * uViewportSize.x, (1.0 - vUv.y) * uViewportSize.y);
    vec2 local = pCss - uCenter;

    vec2 blend = continuousCornerBlend(uHalfSize, uCornerRadius);
    vec4 field = sdfElementTexel(local, uHalfSize, uCornerRadius, blend, 0.0);
    float d = field.x; // < 0 inside

    // Normalized coordinates inside the orb: nx in [-1, 1], ny in [-1 (top), +1 (bottom)]
    float nx = local.x / max(uHalfSize.x, 1e-4);
    float ny = local.y / max(uHalfSize.y, 1e-4);

    float t = uTime * uAuroraSpeed;

    // -------------------------------------------------------------------------
    // PASS 0: Soft luminous caustic glow cast below the bottom rim of the orb
    // -------------------------------------------------------------------------
    if (uPass == 0) {
        if (uBottomGlow <= 0.001 || uAuroraIntensity <= 0.001 || uMorph <= 0.01) {
            fragColor = vec4(0.0);
            return;
        }
        // Only outside the bottom rim
        float outside = smoothstep(-2.0, 2.0, d);
        float glowDist = max(0.0, d);
        float bottomMask = smoothstep(0.32, 0.98, ny) * smoothstep(1.15, 0.0, abs(nx));
        float halo = exp(-glowDist * 0.095) * bottomMask;
        float core = exp(-glowDist * 0.24) * smoothstep(0.55, 1.0, ny) * exp(-nx * nx * 3.0);

        float shift = sin(t * 0.9) * 0.08;
        vec3 warmCol = vec3(1.00, 0.72, 0.56);
        vec3 coolCol = vec3(0.52, 0.78, 1.00);
        vec3 glowCol = mix(warmCol, coolCol, smoothstep(-0.55, 0.55, nx + shift));
        glowCol = mix(glowCol, vec3(1.0, 0.95, 0.93), 0.35);

        float alpha = clamp((halo * 0.26 + core * 0.32) * uBottomGlow * uAuroraIntensity * uMorph * outside, 0.0, 1.0);
        fragColor = vec4(glowCol * alpha, alpha);
        return;
    }

    // -------------------------------------------------------------------------
    // PASS 1: Interior layers strictly masked to the orb's ContinuousCorner SDF
    // -------------------------------------------------------------------------
    float aa = max(fwidth(d), 0.6);
    float inside = 1.0 - smoothstep(-aa * 0.5, aa * 0.5, d);
    if (inside <= 0.001) {
        fragColor = vec4(0.0);
        return;
    }

    // Map ny from [-1..1] to top-to-bottom v in [0..1]
    float v = ny * 0.5 + 0.5;
    float ax = clamp(abs(nx), 0.0, 1.0);

    // Compute live aurora motion & crest position FIRST so the black transparency lift
    // moves dynamically right above the aurora instead of staying hardcoded!
    float auroraFade = uAuroraVis * uAuroraIntensity;
    // Organic non-repeating motion using incommensurate harmonic ratios
    // (keeps the exact pixel-fitted core shape & colors while behaving subtly differently every moment!)
    float driftX =
        sin(t * 0.71) * 0.115 +
        sin(t * 1.19 + 2.3) * 0.048 +
        sin(t * 0.29 + 4.1) * 0.035;
    float archTilt = (sin(t * 0.47 + 0.8) * 0.022 + sin(t * 0.93 + 3.1) * 0.011) * nx;
    float driftY =
        sin(t * 1.13 + nx * 2.1) * 0.024 +
        cos(t * 0.67 - nx * 1.7 + 1.4) * 0.014 +
        sin(t * 1.61 + nx * 3.1 + 2.8) * 0.006 +
        archTilt;
    float dispBreath = 1.0 + sin(t * 0.83 + nx * 1.3 + 0.9) * 0.14 + sin(t * 1.41 - nx * 0.9 + 2.2) * 0.07;
    float ampBreath = 0.93 + 0.07 * sin(t * 0.97 + nx * 1.1 + 1.6) + 0.04 * cos(t * 1.53 - nx * 2.3);
    float uStretch = 0.44 + sin(t * 0.38 + 1.7) * 0.038 + sin(t * 0.89 + 0.5) * 0.016;
    float vScale = 1.94 / dispBreath; // -20% thinner center

    float u = clamp(nx * uStretch + 0.5 + driftX, 0.0, 1.0);
    float vAurora = (v - (uBlackCoverage - 0.04) - driftY) * vScale + 0.43;

    vec4 pr, pg, pb;
    sampleAuroraParams(u, pr, pg, pb);
    // Live crest Y in aurora frame (moves with both horizontal glide & vertical ripple!)
    float liveCrestVAurora = min(pr.y, pg.y);
    // Proportional distance above crest in units of the aurora's OWN live top width (no hardcoded px!)
    float normAbove = (liveCrestVAurora - vAurora) / max(pr.z, 0.025);

    // 1) Top-half smooth black gradient (full OLED black in island mode, smooth fade in orb/response)
    float cov = mix(uBlackCoverage, 0.42, uResponseMix);
    float soft = mix(uBlackSoftness, 0.46, uResponseMix);
    float edge0 = max(0.0, cov - soft * 0.78);
    float edge1 = min(1.0, cov + soft * 0.88);
    // Curve the black boundary slightly upward at left/right edges so it hugs the upper dome smoothly
    float domeCurve = mix(0.08, 0.03, uResponseMix) * (nx * nx);
    float orbBlack = 1.0 - smoothstep(edge0 - domeCurve, edge1 - domeCurve, v);
    // Double-smooth curve so the transition into clear glass feels silky
    orbBlack = orbBlack * orbBlack * (3.0 - 2.0 * orbBlack);

    // Dynamic, non-hardcoded transparency lift right above the aurora:
    //  - Scales proportionally with the aurora's own live crest width (no fixed px height)
    //  - Opposite-side reactive: when aurora shifts LEFT, the RIGHT side opens more
    //    translucent while the active side stays richer dark (and vice versa!)
    float nearCrest = smoothstep(3.2, 0.2, normAbove) * smoothstep(-0.8, 0.2, normAbove);
    float driftNorm = clamp(driftX / 0.185, -1.0, 1.0); // -1 = shifted left, +1 = shifted right
    float retreatSide = smoothstep(-0.15, 0.85, nx * (-driftNorm));
    float thinnerGap = 1.0 - smoothstep(0.18, 0.92, max(pr.x, pg.x));
    float liftAmount = nearCrest * (0.28 + 0.50 * max(retreatSide, thinnerGap * 0.7)) * smoothstep(0.0, 0.5, uAuroraIntensity) * uAuroraVis;
    orbBlack *= 1.0 - clamp(liftAmount, 0.0, 0.74);

    // Soft thinking-pill & response-card dark smoked top glass (keeps bottom clear & refracting)
    float respDark = (1.0 - smoothstep(0.12, 0.86, v)) * 0.86 + smoothstep(0.65, 1.02, ax) * (1.0 - smoothstep(0.45, 0.95, v)) * 0.28;
    float thinkDark = (1.0 - smoothstep(0.18, 0.98, v)) * 0.90 + 0.14;
    float darkCardMix = clamp(uResponseMix + uThinkingMix, 0.0, 1.0);
    float darkCardVal = uThinkingMix > 0.001
        ? mix(respDark, thinkDark, uThinkingMix / max(uThinkingMix + uResponseMix, 1e-4))
        : respDark;
    float finalOrbBlack = mix(orbBlack, clamp(darkCardVal, 0.0, 0.94), darkCardMix);
    float blackAlpha = mix(1.0, finalOrbBlack, uMorph);

    // Subtle glossy smoky vignette hugging the upper-left / upper-right shoulders of the orb
    float sideDark = smoothstep(0.60, 1.05, abs(nx)) * (1.0 - smoothstep(0.42, 0.88, v)) * 0.48 * uMorph * (1.0 - darkCardMix * 0.45);
    blackAlpha = clamp(blackAlpha + sideDark * (1.0 - blackAlpha), 0.0, 1.0);

    vec3 outColor = vec3(0.0);
    float outAlpha = blackAlpha;

    // Faint Face ID pill & front camera lens optics sitting inside the top black zone (fades out in thinking/response)
    if (uShowSensors > 0.5 && darkCardMix < 0.98) {
        float sensorMask = smoothstep(0.45, 0.08, v) * smoothstep(0.18, 0.55, uBlackCoverage + (1.0 - uMorph)) * (1.0 - darkCardMix);
        // Subtle dark Face ID slot on left-center
        vec2 fp = vec2((nx + 0.24) / 0.34, (ny + 0.50) / 0.14);
        float faceSlot = 1.0 - smoothstep(0.7, 1.0, length(fp));
        // Front camera subtle deep-blue optical glint on right
        vec2 cp = vec2((nx - 0.50) / 0.11, (ny + 0.49) / 0.11);
        float camDist = length(cp);
        float camRing = smoothstep(1.05, 0.72, camDist) * smoothstep(0.32, 0.72, camDist);
        float camCore = 1.0 - smoothstep(0.0, 0.55, camDist);
        vec3 camTint = vec3(0.07, 0.11, 0.26) * camRing * 0.65 + vec3(0.14, 0.24, 0.55) * camCore * 0.38;
        // Subtle specular speck inside lens
        float speck = exp(-dot(cp - vec2(-0.22, -0.22), cp - vec2(-0.22, -0.22)) * 22.0) * 0.18;
        vec3 optics = (camTint + vec3(0.55, 0.72, 1.0) * speck) * sensorMask * (0.45 + 0.55 * uMorph);
        // Darken slot slightly (already on black) and add faint blue lens glint
        outColor += optics * (1.0 - faceSlot * 0.5);
    }

    // 2) Exact Pixel-Fitted 3-Channel Asymmetric Gaussian Aurora (MAE 2.77/255 vs 2000x668 target)
    //    - Center stays dominant with exact pixel-fitted colors & flat blue crescent bottom
    //    - Thin RGB extensions smoothly reach & touch both left and right glass borders
    //    - Very thin, low-opacity spread curves along the rounded border with merging tips
    //    - Fluid living wave movement (horizontal glide, vertical ripple, subtle dispersion breath)
    if (auroraFade > 0.001) {
        vec3 auroraRgb = vec3(
            evalAsymGaussian(vAurora, pr),
            evalAsymGaussian(vAurora, pg),
            evalAsymGaussian(vAurora, pb)
        );
        auroraRgb = clamp(auroraRgb * ampBreath, 0.0, 1.0);

        // Thin delicate RGB extension from outer edge of the center aurora all the way to both rims
        // Keeps exact left/right exit slopes and splits R/G/B slightly for crisp optical continuity
        float isRight = smoothstep(-0.15, 0.15, nx);
        float extY = mix(0.515, 0.548, isRight) + pow(ax, 2.2) * 0.025 + driftY * 0.8;
        float extMask = smoothstep(0.46, 0.96, ax);
        float extAmp = mix(0.32, 0.19, smoothstep(0.55, 1.0, ax)) * extMask * ampBreath;
        float extSig = mix(0.0336, 0.0179, smoothstep(0.50, 1.0, ax)); // +5% outer thickness
        float extSep = mix(0.008, 0.016, isRight); // slight warm-top / cool-bottom prismatic split
        vec3 extRgb = vec3(
            exp(-pow((vAurora - (extY - extSep)) / extSig, 2.0)) * mix(0.75, 1.00, isRight),
            exp(-pow((vAurora - extY) / extSig, 2.0)) * mix(0.82, 0.84, isRight),
            exp(-pow((vAurora - (extY + extSep)) / extSig, 2.0)) * mix(0.78, 0.98, isRight)
        ) * extAmp;
        auroraRgb = clamp(auroraRgb + extRgb * (1.0 - auroraRgb * 0.55), 0.0, 1.0);

        // Soft smoky cushion right behind the aurora crest so colors pop with Image 2 contrast
        // while keeping the lower clear glass window crisp and transparent!
        float auroraPeak = max(auroraRgb.r, max(auroraRgb.g, auroraRgb.b));
        float smokeBand = exp(-pow((vAurora - 0.45) / 0.22, 2.0)) * (1.0 - smoothstep(0.62, 0.85, v));
        float smokeAdd = smokeBand * 0.34 * uMorph;
        outAlpha = clamp(outAlpha + smokeAdd * (1.0 - outAlpha), 0.0, 1.0);

        // Subtle smoky wall shading on left & right curved edges (matches Image 2!)
        float sideSmoke = smoothstep(0.58, 1.0, ax) * smoothstep(0.18, 0.92, v) * 0.26 * uMorph;
        outAlpha = clamp(outAlpha + sideSmoke * (1.0 - outAlpha), 0.0, 1.0);

        // Very thin curved border spread where the aurora touches the left/right glass rims:
        // Low opacity, hugs the rounded SDF curve, tapers BOTH thickness & opacity cleanly to zero!
        float rimDist = max(0.0, -d);
        float contactY = extY + 0.025;
        float vFromRim = vAurora - contactY;
        float spreadSpan = vFromRim >= 0.0 ? 0.36 : 0.16; // flows gently down the curved wall
        float tAlong = clamp(abs(vFromRim) / spreadSpan, 0.0, 1.0);
        float spreadThick = mix(4.41, 0.74, smoothstep(0.0, 1.0, tAlong)); // +5% outer thickness
        float spreadFade = pow(1.0 - tAlong, 2.5) * smoothstep(0.72, 1.0, ax) * 0.36;
        // Subtle prismatic tint along the curved border rim (warm upper edge -> aqua/blue tail)
        float spreadSep = mix(1.0, 1.8, isRight);
        vec3 borderSpread = vec3(
            exp(-max(0.0, rimDist - 0.6 * spreadSep) / spreadThick),
            exp(-rimDist / spreadThick),
            exp(-max(0.0, rimDist + 0.6 * spreadSep) / spreadThick)
        ) * spreadFade;
        vec3 borderTint = mix(
            mix(vec3(0.86, 0.84, 0.74), vec3(1.00, 0.56, 0.28), isRight),
            mix(vec3(0.58, 0.72, 0.92), vec3(0.32, 0.76, 0.96), isRight),
            smoothstep(-0.04, 0.18, vFromRim)
        );
        vec3 borderLight = borderSpread * borderTint;

        // Screen/premultiplied light composite onto the smoky black-to-clear glass
        vec3 lightAdd = (auroraRgb * auroraFade) + borderLight * auroraFade;
        outColor = clamp(outColor + lightAdd * (1.0 - outColor * 0.35), 0.0, 1.0);
        float borderEnergy = max(borderLight.r, max(borderLight.g, borderLight.b));
        outAlpha = clamp(outAlpha + auroraPeak * auroraFade * 0.66 * (1.0 - outAlpha) + borderEnergy * 0.45 * auroraFade, 0.0, 1.0);
    }

    // 3) Subtle dark smoky inner edge on the left & right equator so the orb reads spherical/volumetric
    float sideEdge = smoothstep(0.0, 18.0, max(0.0, -d));
    float innerRim = (1.0 - sideEdge) * (1.0 - smoothstep(0.0, 0.32, abs(ny))) * 0.18 * uMorph;
    // Crisp bright thin outer glass lip along the bottom arc
    float lowerLip = exp(-max(0.0, -d) * 0.55) * smoothstep(0.18, 0.95, v) * 0.36 * uMorph;
    outColor += vec3(1.0, 0.98, 0.96) * lowerLip;
    outAlpha = clamp(outAlpha + innerRim * 0.25 + lowerLip * 0.35, 0.0, 1.0);

    // Subtle light specular reflection along upper-left glass lip of the capsule
    float topHighlight = exp(-max(0.0, -d) * 0.55) * smoothstep(0.35, 0.02, v) * smoothstep(0.95, 0.25, abs(nx + 0.12)) * 0.16;
    outColor += vec3(0.90, 0.94, 1.00) * topHighlight;
    outAlpha = clamp(outAlpha + topHighlight * 0.5, 0.0, 1.0);

    // Subtle milky-white inner smoke/haze hugging the lower curved glass border
    float bottomRimDist = max(0.0, -d);
    float bottomBand = smoothstep(0.60, 0.98, v) * (1.0 - smoothstep(0.88, 1.04, abs(nx)) * 0.35);
    float milkyHaze = exp(-bottomRimDist / 16.0) * bottomBand * 0.14 * uMorph;
    float milkyCore = exp(-bottomRimDist / 5.5) * smoothstep(0.68, 1.0, v) * 0.10 * uMorph;
    float milkyAmt = clamp(milkyHaze + milkyCore, 0.0, 0.22);
    vec3 milkyCol = vec3(0.96, 0.97, 1.00);
    outColor = outColor * (1.0 - milkyAmt) + milkyCol * milkyAmt;
    outAlpha = clamp(outAlpha + milkyAmt * (1.0 - outAlpha), 0.0, 1.0);

    // Apply anti-aliased SDF capsule mask (premultiplied)
    fragColor = vec4(outColor * inside, outAlpha * inside);
}
`;

export class SiriGLPipeline {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not supported in this browser.');
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);

    this.progBlit = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BLIT_FRAG_GLSL, 'blit');
    this.progGlassBg = createProgram(gl, FULLSCREEN_VERTEX_GLSL, GLASS_BACKGROUND_FRAG_GLSL, 'glassBg');
    this.progHighlight = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SDF_HIGHLIGHT_FRAG_GLSL, 'sdfHighlight');
    this.progWhiteGlass = createWhiteGlassProgram(gl, 'siriWhiteGlass');
    this.progGlow = createProgram(gl, FULLSCREEN_VERTEX_GLSL, FLEX_GLOW_FRAG_GLSL, 'flexGlow');
    this.progDownsample = createProgram(gl, FULLSCREEN_VERTEX_GLSL, BINOMIAL_DOWNSAMPLE_FRAG_GLSL, 'binomialDownsample');
    this.progSiriFx = createProgram(gl, FULLSCREEN_VERTEX_GLSL, SIRI_ORB_FX_FRAG_GLSL, 'siriOrbFx');

    this.rtBackdrop = createRenderTarget(gl, 2, 2, true);
    this.rtSurface = createRenderTarget(gl, 2, 2, false);
    this.rtScratch = createRenderTarget(gl, 2, 2, false);

    this.glowCoverageTex = createGlowCoverageTexture(gl);
    this.bigGlowMatrix = makeBigGlowMatrix();
    this.littleGlowMatrixDark = makeLittleGlowMatrix(true);
    this.littleGlowMatrixLight = makeLittleGlowMatrix(false);

    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');
    this.backdropImage = null;
    this.backdropDirty = true;
    this.lastBackdropKey = '';

    // 2D text overlay strip for the expanded Siri Response pill (fast sub-rect upload)
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCtx = this.overlayCanvas.getContext('2d');
    this.overlayTex = createEmptyTexture(gl, 2, 2);
    this.lastOverlayKey = '';
    this.overlayTopPx = 0;
    this.overlayBotPx = 0;
    this.overlayActive = false;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
  }

  setBackdropImage(img) {
    this.backdropImage = img;
    this.backdropDirty = true;
    this.lastBackdropKey = '';
  }

  resize(cssWidth, cssHeight, dpr) {
    const pw = Math.max(2, Math.round(cssWidth * dpr));
    const ph = Math.max(2, Math.round(cssHeight * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.width !== cssWidth || this.height !== cssHeight || this.dpr !== dpr) {
      this.width = cssWidth;
      this.height = cssHeight;
      this.dpr = dpr;
      resizeRenderTarget(this.gl, this.rtBackdrop, pw, ph);
      resizeRenderTarget(this.gl, this.rtSurface, pw, ph);
      resizeRenderTarget(this.gl, this.rtScratch, pw, ph);
      clearAndResizeTexture(this.gl, this.overlayTex, pw, ph);
      this.backdropDirty = true;
      this.lastBackdropKey = '';
      this.lastOverlayKey = '';
      this.overlayTopPx = 0;
      this.overlayBotPx = 0;
    }
  }

  updateBackdrop(fit = 'cover', mode = 'image') {
    const gl = this.gl;
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    this.backdropCanvas.width = pw;
    this.backdropCanvas.height = ph;
    const ctx = this.backdropCtx;

    if (mode === 'dark') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, pw, ph);
    } else if (mode === 'light') {
      ctx.fillStyle = '#ecebe7';
      ctx.fillRect(0, 0, pw, ph);
    } else if (this.backdropImage && this.backdropImage.complete && this.backdropImage.naturalWidth > 0) {
      const iw = this.backdropImage.naturalWidth;
      const ih = this.backdropImage.naturalHeight;
      const scale = fit === 'contain' ? Math.min(pw / iw, ph / ih) : Math.max(pw / iw, ph / ih);
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, pw, ph);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(this.backdropImage, (pw - iw * scale) * 0.5, (ph - ih * scale) * 0.5, iw * scale, ih * scale);
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, pw, ph);
      grad.addColorStop(0, '#10141b');
      grad.addColorStop(0.5, '#1d2735');
      grad.addColorStop(1, '#090c10');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, pw, ph);
    }

    gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.backdropCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    buildBinomialMipmap(gl, this.rtBackdrop, this.progDownsample, this.vao);
    this.backdropDirty = false;
  }

  drawFullscreenQuad() {
    this.gl.bindVertexArray(this.vao);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
  }

  blitToCurrent(texture, opacity = 1.0) {
    const gl = this.gl;
    gl.useProgram(this.progBlit.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.progBlit.uniforms.uTexture, 0);
    gl.uniform1f(this.progBlit.uniforms.uOpacity, opacity);
    this.drawFullscreenQuad();
  }

  itemDirtyRect(state, padPt = 84) {
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const x0 = Math.max(0, Math.floor((state.cx - state.drawW * 0.5 - padPt) * this.dpr));
    const x1 = Math.min(pw, Math.ceil((state.cx + state.drawW * 0.5 + padPt) * this.dpr));
    const glY0 = Math.max(0, ph - Math.ceil((state.cy + state.drawH * 0.5 + padPt) * this.dpr));
    const glY1 = Math.min(ph, ph - Math.floor((state.cy - state.drawH * 0.5 - padPt) * this.dpr));
    return { x: x0, y: glY0, w: Math.max(1, x1 - x0), h: Math.max(1, glY1 - glY0) };
  }

  copyFboRect(srcFbo, dstFbo, rect) {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dstFbo);
    gl.blitFramebuffer(
      rect.x, rect.y, rect.x + rect.w, rect.y + rect.h,
      rect.x, rect.y, rect.x + rect.w, rect.y + rect.h,
      gl.COLOR_BUFFER_BIT, gl.NEAREST
    );
  }

  applyScissor(rect) {
    const gl = this.gl;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(rect.x, rect.y, rect.w, rect.h);
  }

  bindGlassParams(u, params, vw, vh, ovalization) {
    const gl = this.gl;
    gl.uniform2f(u.uViewportSize, vw, vh);
    gl.uniform1f(u.uOvalization, ovalization);
    gl.uniform1f(u.uOpacity, 1.0);
    gl.uniform4fv(u.uUvMatrix, params.uvMatrix);
    gl.uniform4fv(u.uRefraction, params.refraction);
    gl.uniform4fv(u.uOuterAndBlur, params.outerAndBlur);
    gl.uniform4fv(u.uBlurDistances, params.blurDistances);
    gl.uniform4fv(u.uBlurWidths, params.blurWidths);
    gl.uniform4fv(u.uBlurFill, params.blurFill);
    gl.uniform4fv(u.uFaceMatrix0, params.faceMatrix0);
    gl.uniform4fv(u.uFaceMatrix1, params.faceMatrix1);
    gl.uniform4fv(u.uFaceMatrix2, params.faceMatrix2);
    gl.uniform4fv(u.uFaceAndClamp, params.faceAndClamp);
    gl.uniform4fv(u.uBleedMatrix0, params.bleedMatrix0);
    gl.uniform4fv(u.uBleedMatrix1, params.bleedMatrix1);
    gl.uniform4fv(u.uBleedMatrix2, params.bleedMatrix2);
    gl.uniform4fv(u.uBleedParams, params.bleedParams);
    gl.uniform4fv(u.uBleedBand, params.bleedBand);
    gl.uniform4fv(u.uDispersion, params.dispersion);
    gl.uniform4fv(u.uDirections, params.directions);
    gl.uniform4fv(u.uRimGeometry, params.rimGeometry);
    gl.uniform4fv(u.uRimStyle, params.rimStyle);
    gl.uniform4fv(u.uRingGeometry, params.ringGeometry);
    gl.uniform4fv(u.uRingStyle, params.ringStyle);
    gl.uniform4fv(u.uShadowGeometry, params.shadowGeometry);
    gl.uniform4fv(u.uShadowBackdrop, params.shadowBackdrop);
    gl.uniform4fv(u.uShadowMatrix0, params.shadowMatrix0);
    gl.uniform4fv(u.uShadowMatrix1, params.shadowMatrix1);
    gl.uniform4fv(u.uShadowMatrix2, params.shadowMatrix2);
    gl.uniform4fv(u.uShadowBlend, params.shadowBlend);
    gl.uniform4fv(u.uToneHold, params.toneHold);
    gl.uniform1i(u.uFlags, params.flags);
  }

  drawSiriFx(state, config, pass, rect) {
    const gl = this.gl;
    const fx = config.effects;
    const u = this.progSiriFx.uniforms;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
    this.applyScissor(rect);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progSiriFx.program);
    gl.uniform2f(u.uViewportSize, this.width, this.height);
    gl.uniform2f(u.uCenter, state.cx, state.cy);
    gl.uniform2f(u.uHalfSize, state.drawW * 0.5, state.drawH * 0.5);
    gl.uniform1f(u.uCornerRadius, state.drawRadius);
    gl.uniform1f(u.uMorph, state.morph);
    gl.uniform1f(u.uAuroraVis, state.auroraVis ?? state.morph);
    gl.uniform1f(u.uThinkingMix, state.thinkingMix ?? 0.0);
    gl.uniform1f(u.uResponseMix, state.responseMix ?? 0.0);
    gl.uniform1f(u.uTime, state.time);
    gl.uniform1f(u.uBlackCoverage, fx.blackTopCoverage ?? 0.48);
    gl.uniform1f(u.uBlackSoftness, fx.blackTopSoftness ?? 0.30);
    gl.uniform1f(u.uAuroraIntensity, fx.auroraIntensity ?? 1.0);
    gl.uniform1f(u.uAuroraSpeed, fx.auroraSpeed ?? 1.0);
    gl.uniform1f(u.uShowSensors, fx.showSensorOptics !== false ? 1.0 : 0.0);
    gl.uniform1f(u.uBottomGlow, fx.bottomGlow ?? 0.55);
    gl.uniform1i(u.uPass, pass);
    this.drawFullscreenQuad();
  }

  drawGlow(state, dark, rect) {
    if (!state.glow) return;
    const gl = this.gl;
    const u = this.progGlow.uniforms;
    const run = (matrix, opacity, localized, gx, gy, ex, ey) => {
      if (opacity <= 0.001) return;
      this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, rect);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(rect);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progGlow.program);
      gl.uniform2f(u.uViewportSize, this.width, this.height);
      gl.uniform2f(u.uPlatterCenter, state.cx, state.cy);
      gl.uniform2f(u.uPlatterHalfSize, state.drawW * 0.5, state.drawH * 0.5);
      gl.uniform1f(u.uPlatterRadius, state.drawRadius);
      gl.uniform4f(u.uColorRow0, matrix[0], matrix[1], matrix[2], matrix[3]);
      gl.uniform4f(u.uColorRow1, matrix[5], matrix[6], matrix[7], matrix[8]);
      gl.uniform4f(u.uColorRow2, matrix[10], matrix[11], matrix[12], matrix[13]);
      gl.uniform4f(u.uColorBias, matrix[4], matrix[9], matrix[14], 0);
      gl.uniform1f(u.uOpacity, opacity);
      gl.uniform1i(u.uLocalized, localized ? 1 : 0);
      gl.uniform2f(u.uGlowCenter, gx, gy);
      gl.uniform2f(u.uGlowExtent, ex, ey);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
      gl.uniform1i(u.uBackdrop, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.glowCoverageTex);
      gl.uniform1i(u.uCoverage, 1);
      this.drawFullscreenQuad();
    };
    const littleMat = dark ? this.littleGlowMatrixDark : this.littleGlowMatrixLight;
    run(this.bigGlowMatrix, state.glow.bigAlpha, false, state.cx, state.cy, 1, 1);
    const drawLoc = (loc) => {
      if (!loc || loc.alpha <= 0.001) return;
      const lx = state.x + loc.location.x;
      const ly = state.y + loc.location.y;
      const cx0 = state.x + state.width * 0.5;
      const cy0 = state.y + state.height * 0.5;
      const gx = cx0 + (lx - cx0) * state.flex.scale.x + state.flex.translation.x * state.flex.scale.x;
      const gy = cy0 + (ly - cy0) * state.flex.scale.y + state.flex.translation.y * state.flex.scale.y;
      const baseExt = loc.diameter * GLOW_COVERAGE_EXTENT * loc.scale;
      run(littleMat, loc.alpha, true, gx, gy, baseExt * state.flex.scale.x, baseExt * state.flex.scale.y);
    };
    if (state.glow.tails) {
      for (const tail of state.glow.tails) drawLoc(tail);
    }
    drawLoc(state.glow.little);
  }

  renderResponseOverlay(state, config) {
    const gl = this.gl;
    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const thinkMix = state.thinkingMix ?? 0;
    const respMix = state.responseMix ?? 0;

    if (thinkMix <= 0.01 && respMix <= 0.01) {
      if (this.overlayActive) {
        clearAndResizeTexture(gl, this.overlayTex, pw, ph);
        this.overlayActive = false;
        this.lastOverlayKey = '';
        this.overlayTopPx = 0;
        this.overlayBotPx = 0;
      }
      return;
    }

    const rCfg = config.response;
    const tCfg = config.thinking || {};
    const tElapsed = state.responseElapsed ?? 2.0;
    const scale = state.scale || 1;
    const key = `${this.width}|${this.height}|${this.dpr}|${state.cx.toFixed(1)}|${state.cy.toFixed(1)}|${state.drawW.toFixed(1)}|${state.drawH.toFixed(1)}|${thinkMix.toFixed(3)}|${respMix.toFixed(3)}|${state.time.toFixed(3)}|${tElapsed.toFixed(2)}`;
    if (key === this.lastOverlayKey) return;
    this.lastOverlayKey = key;

    const topPt = Math.max(0, state.cy - state.drawH * 0.5 - 12);
    const botPt = Math.min(this.height, state.cy + state.drawH * 0.5 + 12);
    const curTopPx = Math.max(0, Math.floor(topPt * this.dpr));
    const curBotPx = Math.min(ph, Math.ceil(botPt * this.dpr));
    // Union previous strip when shrinking so old text/spinner never lingers outside the card
    const upTopPx = this.overlayActive ? Math.min(this.overlayTopPx, curTopPx) : curTopPx;
    const upBotPx = this.overlayActive ? Math.max(this.overlayBotPx, curBotPx) : curBotPx;
    const stripH = Math.max(1, upBotPx - upTopPx);

    if (this.overlayCanvas.width !== pw || this.overlayCanvas.height !== stripH) {
      this.overlayCanvas.width = pw;
      this.overlayCanvas.height = stripH;
    }

    const ctx = this.overlayCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, stripH);
    ctx.translate(0, -upTopPx);
    ctx.scale(this.dpr, this.dpr);

    // Clip softly inside the morphing rounded card silhouette
    const left = state.cx - state.drawW * 0.5;
    const top = state.cy - state.drawH * 0.5;
    const r = Math.min(state.drawRadius, state.drawW * 0.5, state.drawH * 0.5);
    ctx.beginPath();
    ctx.roundRect(left + 4, top + 4, Math.max(1, state.drawW - 8), Math.max(1, state.drawH - 8), Math.max(0, r - 4));
    ctx.clip();

    // A) Intermediate Thinking Spinner (6 glowing white dots on the left of the pill)
    if (thinkMix > 0.01) {
      const dotCount = tCfg.dotCount ?? 6;
      const orbitR = (tCfg.orbitRadius ?? 9.8) * scale * (0.72 + 0.28 * thinkMix);
      const cxSpin = left + (tCfg.offsetX ?? 28) * scale;
      const cySpin = state.cy;
      const headAngle = state.time * (tCfg.spinSpeed ?? 1.55) * Math.PI * 2.0;

      ctx.save();
      for (let i = 0; i < dotCount; i++) {
        // Angle of dot i around the circle; compute trailing distance [0..1) behind rotating head
        const angle = (i / dotCount) * Math.PI * 2.0;
        const delta = ((headAngle - angle) % (Math.PI * 2.0) + Math.PI * 2.0) % (Math.PI * 2.0);
        const tail = delta / (Math.PI * 2.0); // 0 = brightest leading dot, ~1 = smallest trailing dot
        const strength = Math.pow(1.0 - tail, 1.45);
        const dotR = (1.15 + 2.05 * strength) * scale * (0.65 + 0.35 * thinkMix);
        const dotA = (0.24 + 0.76 * strength) * thinkMix;

        const dx = cxSpin + Math.cos(angle) * orbitR;
        const dy = cySpin + Math.sin(angle) * orbitR;

        ctx.save();
        ctx.globalAlpha = dotA;
        ctx.shadowColor = 'rgba(255, 255, 255, 0.85)';
        ctx.shadowBlur = (2.5 + 5.5 * strength) * scale;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(dx, dy, dotR, 0, Math.PI * 2.0);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // B) Response Welcome Text (staggered line-by-line fade + upward glide)
    if (respMix > 0.01 && rCfg?.lines?.length) {
      const fontSize = rCfg.fontSize * scale;
      const lineHeight = rCfg.lineHeight * scale;
      const startX = left + rCfg.paddingX * scale;
      const startY = top + rCfg.paddingTop * scale;
      const lines = rCfg.lines;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 6 * scale;
      ctx.shadowOffsetY = 1 * scale;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const delay = 0.08 + i * 0.075;
        const rawP = Math.max(0, Math.min(1, (tElapsed - delay) / 0.38));
        const ease = 1 - Math.pow(1 - rawP, 3);
        const alpha = ease * respMix;
        if (alpha <= 0.005) continue;

        const riseY = (1 - ease) * 10 * scale;
        const y = startY + i * lineHeight + riseY;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.font = `400 ${fontSize}px ${rCfg.fontFamily}`;
        ctx.fillText(line.text, startX, y);

        if (line.bold) {
          const prefixW = ctx.measureText(line.text).width;
          ctx.fillStyle = '#ffffff';
          ctx.font = `600 ${fontSize}px ${rCfg.fontFamily}`;
          ctx.fillText(line.bold, startX + prefixW, y);
        }
        ctx.restore();
      }
    }
    ctx.restore();

    uploadCanvasRegion(gl, this.overlayTex, this.overlayCanvas, 0, upTopPx, ph);
    this.overlayTopPx = curTopPx;
    this.overlayBotPx = curBotPx;
    this.overlayActive = true;
  }

  render(state, config) {
    const gl = this.gl;
    const backdropMode = config.backdrop?.mode || 'image';
    const backdropKey = `${backdropMode}|${config.backdrop?.fit || 'cover'}|${this.width}|${this.height}|${this.dpr}`;
    if (this.backdropDirty || backdropKey !== this.lastBackdropKey) {
      this.lastBackdropKey = backdropKey;
      this.updateBackdrop(config.backdrop?.fit || 'cover', backdropMode);
    }

    const pw = this.rtBackdrop.width;
    const ph = this.rtBackdrop.height;
    const dark = config.theme === 'dark';
    const rect = this.itemDirtyRect(state, 96);

    // 1. Copy backdrop onto surface
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    this.blitToCurrent(this.rtBackdrop.texture, 1.0);

    // 2. Ambient caustic glow right beneath the bottom rim of the orb
    this.drawSiriFx(state, config, 0, rect);

    // 3. Clear Liquid Glass orb body (reusing core/ recipes 1:1)
    if (shouldUseWhiteGlass(backdropMode)) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(rect);
      drawWhiteGlass(gl, this.progWhiteGlass, {
        width: this.width,
        height: this.height,
        dpr: this.dpr,
        items: [{
          cx: state.cx,
          cy: state.cy,
          halfW: state.drawW * 0.5,
          halfH: state.drawH * 0.5,
          radius: state.drawRadius,
        }],
        dark,
        clear: true,
        shadowY: 8.0,
        shadowSigma: 10.0,
        shadowAlpha: dark ? 0.28 : 0.05,
        sourceTex: this.rtBackdrop.texture,
        backdropTex: this.rtBackdrop.texture,
        vao: this.vao,
      });
    } else {
      const effScale = config.displayScale === 'auto'
        ? this.dpr
        : Math.max(1, Number(config.displayScale) || this.dpr);
      const glass = resolveGlass(
        'clear',
        { width: state.width, height: state.height },
        config.theme,
        effScale
      );
      // Do NOT double-scale sourceScale when zoomed — pass raw this.dpr
      const params = buildGlassBackgroundUniforms(glass, pw, ph, this.dpr, true);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(rect);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const u = this.progGlassBg.uniforms;
      gl.useProgram(this.progGlassBg.program);
      this.bindGlassParams(u, params, this.width, this.height, glass.gradientOvalization);
      gl.uniform2f(u.uCenter, state.cx, state.cy);
      gl.uniform2f(u.uHalfSize, state.drawW * 0.5, state.drawH * 0.5);
      gl.uniform1f(u.uCornerRadius, state.drawRadius);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtBackdrop.texture);
      gl.uniform1i(u.uSource, 0);
      this.drawFullscreenQuad();
    }

    // 4. Interior top-half black gradient + faint sensor optics + smooth center aurora band
    this.drawSiriFx(state, config, 1, rect);

    // 5. Crisp 4-lobe SDF specular highlight on top of the whole orb so it reads as one continuous glass piece
    if (!shouldUseWhiteGlass(backdropMode)) {
      const effScale = config.displayScale === 'auto'
        ? this.dpr
        : Math.max(1, Number(config.displayScale) || this.dpr);
      const glass = resolveGlass(
        'clear',
        { width: state.width, height: state.height },
        config.theme,
        effScale
      );
      this.copyFboRect(this.rtSurface.fbo, this.rtScratch.fbo, rect);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtSurface.fbo);
      this.applyScissor(rect);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const uh = this.progHighlight.uniforms;
      gl.useProgram(this.progHighlight.program);
      gl.uniform2f(uh.uViewportSize, this.width, this.height);
      gl.uniform2f(uh.uCenter, state.cx, state.cy);
      gl.uniform2f(uh.uHalfSize, state.drawW * 0.5, state.drawH * 0.5);
      gl.uniform1f(uh.uCornerRadius, state.drawRadius);
      gl.uniform1f(uh.uOvalization, glass.gradientOvalization);
      gl.uniform1f(uh.uHighlightSpread, glass.highlightSpread);
      gl.uniform1f(uh.uOpacity, 0.92);
      gl.uniform4f(uh.uColorRow0, HIGHLIGHT_VIBRANCY[0], HIGHLIGHT_VIBRANCY[1], HIGHLIGHT_VIBRANCY[2], 0);
      gl.uniform4f(uh.uColorRow1, HIGHLIGHT_VIBRANCY[5], HIGHLIGHT_VIBRANCY[6], HIGHLIGHT_VIBRANCY[7], 0);
      gl.uniform4f(uh.uColorRow2, HIGHLIGHT_VIBRANCY[10], HIGHLIGHT_VIBRANCY[11], HIGHLIGHT_VIBRANCY[12], 0);
      gl.uniform1f(uh.uBias, HIGHLIGHT_VIBRANCY[4]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.rtScratch.texture);
      gl.uniform1i(uh.uBackdrop, 0);
      this.drawFullscreenQuad();
    }

    // 6. Interactive touch glow
    this.drawGlow(state, dark, rect);

    // 6b. Update welcome response text overlay strip (skipped when not in response state)
    this.renderResponseOverlay(state, config);

    // 7. Present to screen
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.BLEND);
    this.blitToCurrent(this.rtSurface.texture, 1.0);

    if (this.overlayActive) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.blitToCurrent(this.overlayTex, 1.0);
    }
  }
}
