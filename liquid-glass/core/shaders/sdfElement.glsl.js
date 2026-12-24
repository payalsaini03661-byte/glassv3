/**
 * 1:1 port of IPR Source/Platform/WebGL/Shaders/SDFElement.glsl
 */

export const SDF_ELEMENT_GLSL = /* glsl */ `
vec3 sdfCorner(vec2 p, vec2 halfSize, float radius, vec2 blend) {
    float absRadius = abs(radius);
    float extent = absRadius * kContinuousCornerExpansion;
    float inset = mix(extent, absRadius, max(blend.x, blend.y));
    vec2 q = p - halfSize + inset;
    vec2 u = abs(max(vec2(0.0), (p - halfSize + extent) / max(extent, 1e-6)));
    float magnitude = length(u);
    float hi = max(u.x, u.y);
    float lo = min(u.x, u.y);
    float t = (hi > 0.0) ? saturate(lo / hi) : 0.0;
    float continuous = magnitude + 1.0 - 1.0 / max(1.0 - t * t * saturate(magnitude) * continuousCornerQuartic(t), 1e-6);
    float circular = continuousCornerCircularRadius(u);
    float alongX = mix(continuous, circular, blend.x);
    float alongY = mix(continuous, circular, blend.y);
    float axisSign = (u.y > u.x) ? 1.0 : -1.0;
    float contourOffset = mix(alongX, alongY, saturate(0.5 - axisSign + axisSign * t)) - 1.0;

    vec2 outside = max(vec2(0.0), q);
    float squared = dot(outside, outside);
    vec2 gradient = (q.x > q.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    if (squared > 0.0) {
        vec2 normal = outside / sqrt(squared);
        if (normal.x + normal.y > 0.0) {
            gradient = normal;
        }
    }
    float distance = min(max(q.x, q.y), 0.0) + extent * contourOffset;
    return vec3(distance, gradient);
}

vec4 sdfElementTexel(
    vec2 p,
    vec2 halfSize,
    float radius,
    vec2 blend,
    float ovalization
) {
    vec3 shape = sdfCorner(abs(p), halfSize, radius, blend);
    vec2 signs = vec2((p.x >= 0.0) ? 1.0 : -1.0, (p.y >= 0.0) ? 1.0 : -1.0);
    shape = vec3(shape.x, shape.yz * signs);
    vec2 ellipse = vec2(p.x, halfSize.x * p.y / max(halfSize.y, 1e-6));
    float ellipseSquared = dot(ellipse, ellipse);
    vec2 radial = (ellipseSquared > 0.0) ? (ellipse * inversesqrt(ellipseSquared)) : shape.yz;
    vec2 mixed = mix(shape.yz, radial, ovalization);
    float mixedSquared = dot(mixed, mixed);
    vec2 normalized = (mixedSquared > 0.0) ? (mixed * inversesqrt(mixedSquared)) : shape.yz;
    return vec4(shape.x, normalized, 1.0);
}

// 1:1 port of IPR Source/Platform/WebGL/Shaders/SDFElement.glsl:128-145
// C^2 cubic polynomial smooth-min modulated by chord-based normal opposition sin^2(theta / 2),
// calibrated with k = 1.5 * k_eff so the bridge depth at d_a == d_b equals k_eff / 4.
vec4 sdfUnion(vec4 source, vec4 destination, float smoothness) {
    if (destination.w < 0.5) {
        return vec4(source.xyz, 1.0);
    }
    vec2 normalDiff = source.yz - destination.yz;
    float opposition = min(1.0, 0.25 * dot(normalDiff, normalDiff));
    float k = 1.5 * smoothness * opposition;
    if (k <= 1e-5) {
        return (source.x <= destination.x) ? vec4(source.xyz, 1.0) : vec4(destination.xyz, 1.0);
    }
    float h = max(k - abs(source.x - destination.x), 0.0) / k;
    float distance = min(source.x, destination.x) - (1.0 / 6.0) * k * h * h * h;
    float halfH2 = 0.5 * h * h;
    float sourceWeight = (source.x <= destination.x) ? (1.0 - halfH2) : halfH2;
    return vec4(distance, mix(destination.yz, source.yz, sourceWeight), 1.0);
}
`;
