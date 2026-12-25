/**
 * Exact WebGL2 Liquid Glass pipeline for the menu, implementing liquid-glass-main's:
 *  - render/shaders/glass.frag.glsl (#define GLASS_EXTENDED, REFLECTION_REACH = 60.0)
 *  - render/shaders/corners.glsl (SQUIRCLE = 0.8125 continuous corners)
 *  - render/shaders/lighting.glsl (bevel specular, sheen, flank shade, hairline)
 *  - render/frost.ts (gamma-weighted cell downsample + bilinear-paired separable Gaussian)
 *  - render/glass.ts (mergeRadius, arrangeShapes, body bounds, interior fast-path)
 */

import {
  FULLSCREEN_VERT,
  FROST_DOWN_FRAG,
  FROST_BLUR_FRAG,
  GLASS_EXTENDED_FRAG,
  BLIT_TOP_DOWN_FRAG,
} from './shaders.js';
import {
  MAX_SHAPES,
  arrangeShapes,
  frostCell,
  frostGamma,
  frostTaps,
  gaussianLinearKernel,
  resolveMaterial,
} from './material.js';

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`[menu shader:${label}] ${info}`);
  }
  return shader;
}

function linkProgram(gl, vertSrc, fragSrc, label, uniformNames) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc, `${label}.vert`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc, `${label}.frag`);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`[menu program:${label}] ${info}`);
  }
  const u = {};
  for (const name of uniformNames) {
    u[name] = gl.getUniformLocation(program, name);
  }
  return { program, u };
}

function createTarget(gl, width, height) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return { texture, fbo, width, height };
}

function deleteTarget(gl, t) {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.texture);
}

const GLASS_UNIFORMS = [
  'uFragToLocal',
  'uLocalToBackdrop',
  'uLocalToFrost',
  'uPixel',
  'uBackdrop',
  'uFrost',
  'uFrosted',
  'uInvFrostGamma',
  'uLabels',
  'uLabeled',
  'uLabelMap',
  'uSelectionColor',
  'uBodyEnd',
  'uInterior',
  'uBodyBounds',
  'uLensEnd',
  'uLensKind',
  'uLensExpansion',
  'uPillEnd',
  'uBox',
  'uRadii',
  'uSplits',
  'uShape',
  'uShapeTint',
  'uShapeLight',
  'uSmoothing',
  'uOptics',
  'uParams',
  'uFace',
  'uLighting',
  'uSharp',
  'uLight',
  'uTint',
  'uShadow',
  'uCast',
  'uOpacity',
];

// Real-time WebGL2 SDF bevel refraction shader for morphing menu content (icons + text).
const CONTENT_LENS_FRAG = `#version 300 es
precision highp float;

uniform sampler2D uContent;
uniform vec2 uViewportCss;
uniform float uDpr;
uniform vec4 uPanelRect;       // (x, y, w, h) current morphing SDF capsule (CSS px)
uniform float uPanelRadius;    // current corner radius (CSS px)
uniform vec4 uContentRect;     // (x, y, w, h) resting menu content box (CSS px)
uniform vec2 uContentShift;    // (dx, dy) content shift relative to uContentRect
uniform float uContentScale;   // content scale around center
uniform float uLensHeight;     // UiUi lensingHeight_ (pt)
uniform float uLensAmount;     // UiUi lensingAmount_ (negative = inward bend)
uniform float uAlpha;
uniform float uBlurPx;

out vec4 outColor;

vec3 sdRoundRectGrad(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  float k = max(q.x, q.y);
  if (k <= 0.0) {
    vec2 g = q.x > q.y ? vec2(s.x, 0.0) : vec2(0.0, s.y);
    return vec3(k - r, g);
  }
  vec2 v = max(q, 0.0);
  float len = length(v);
  vec2 g = (len > 1e-5 ? v / len : vec2(0.0, 1.0)) * s;
  return vec3(len - r, g);
}

float bevelBend(float depth, float band) {
  if (band <= 0.5 || depth >= band) return 0.0;
  float u = clamp(depth / band, 0.0, 1.0);
  return 1.0 - sqrt(max(0.0, u * (2.0 - u)));
}

vec4 sampleContent(vec2 cssPos) {
  vec2 local = cssPos - (uContentRect.xy + uContentRect.zw * 0.5) - uContentShift;
  local /= max(uContentScale, 0.05);
  vec2 uv = (local + uContentRect.zw * 0.5) / uContentRect.zw;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
  return texture(uContent, uv);
}

vec4 sampleBlurred(vec2 cssPos, float blurPx) {
  if (blurPx < 0.15) return sampleContent(cssPos);
  vec2 o = vec2(blurPx * 0.72, 0.0);
  vec2 oy = vec2(0.0, blurPx * 0.72);
  vec2 d = vec2(blurPx * 0.51, blurPx * 0.51);
  vec2 d2 = vec2(blurPx * 0.51, -blurPx * 0.51);
  return sampleContent(cssPos) * 0.24
    + (sampleContent(cssPos + o) + sampleContent(cssPos - o)
     + sampleContent(cssPos + oy) + sampleContent(cssPos - oy)) * 0.115
    + (sampleContent(cssPos + d) + sampleContent(cssPos - d)
     + sampleContent(cssPos + d2) + sampleContent(cssPos - d2)) * 0.075;
}

void main() {
  if (uAlpha <= 0.002) discard;
  vec2 cssPos = vec2(gl_FragCoord.x / uDpr, uViewportCss.y - gl_FragCoord.y / uDpr);
  vec2 halfSize = uPanelRect.zw * 0.5;
  vec2 center = uPanelRect.xy + halfSize;
  float r = min(uPanelRadius, min(halfSize.x, halfSize.y));

  vec3 sdf = sdRoundRectGrad(cssPos - center, halfSize, r);
  float d = sdf.x;
  vec2 n = sdf.yz;
  float fw = max(fwidth(d), 1.0 / uDpr);
  float cov = smoothstep(fw * 0.6, -fw * 0.6, d);
  if (cov <= 0.001) discard;

  float depth = max(-d, 0.0);
  float band = clamp(uLensHeight * 0.85, 0.0, min(halfSize.x, halfSize.y) * 0.98);
  float bend = bevelBend(depth, band);

  vec2 radial = normalize(cssPos - center + vec2(1e-4));
  vec2 dir = normalize(mix(n, radial, 0.4 * bend));
  float shiftAmt = (-uLensAmount) * 0.88 * bend;
  vec2 refracted = cssPos - dir * shiftAmt;

  float disp = clamp(abs(uLensAmount) * 0.032, 0.0, 2.8) * bend;
  vec4 cR = sampleBlurred(refracted + dir * disp, uBlurPx);
  vec4 cG = sampleBlurred(refracted, uBlurPx);
  vec4 cB = sampleBlurred(refracted - dir * disp, uBlurPx);

  vec3 rgb = vec3(cR.r, cG.g, cB.b);
  float a = max(cG.a, max(cR.a, cB.a)) * cov * uAlpha;
  outColor = vec4(rgb * cov * uAlpha, a);
}
`;

const LENS_UNIFORMS = [
  'uContent',
  'uViewportCss',
  'uDpr',
  'uPanelRect',
  'uPanelRadius',
  'uContentRect',
  'uContentShift',
  'uContentScale',
  'uLensHeight',
  'uLensAmount',
  'uAlpha',
  'uBlurPx',
];

export class LiquidMenuGLPipeline {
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

    this.progBlit = linkProgram(gl, FULLSCREEN_VERT, BLIT_TOP_DOWN_FRAG, 'blit', [
      'uSource',
      'uViewportPx',
    ]);
    this.progFrostDown = linkProgram(gl, FULLSCREEN_VERT, FROST_DOWN_FRAG, 'frostDown', [
      'uSource',
      'uSourceSize',
      'uCell',
      'uTaps',
      'uGamma',
    ]);
    this.progFrostBlur = linkProgram(gl, FULLSCREEN_VERT, FROST_BLUR_FRAG, 'frostBlur', [
      'uSource',
      'uInvSize',
      'uStep',
      'uCenterWeight',
      'uPairs',
      'uKernel',
    ]);
    this.progGlass = linkProgram(gl, FULLSCREEN_VERT, GLASS_EXTENDED_FRAG, 'glassExtended', GLASS_UNIFORMS);
    this.progLens = linkProgram(gl, FULLSCREEN_VERT, CONTENT_LENS_FRAG, 'contentLens', LENS_UNIFORMS);
    this.contentTex = null;

    // Fixed sampler unit bindings
    gl.useProgram(this.progBlit.program);
    gl.uniform1i(this.progBlit.u.uSource, 0);
    gl.useProgram(this.progFrostDown.program);
    gl.uniform1i(this.progFrostDown.u.uSource, 0);
    gl.useProgram(this.progFrostBlur.program);
    gl.uniform1i(this.progFrostBlur.u.uSource, 0);
    gl.useProgram(this.progGlass.program);
    gl.uniform1i(this.progGlass.u.uBackdrop, 0);
    gl.uniform1i(this.progGlass.u.uFrost, 1);
    gl.uniform1i(this.progGlass.u.uLabels, 2);
    gl.useProgram(this.progLens.program);
    gl.uniform1i(this.progLens.u.uContent, 0);

    this.emptyTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.emptyTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    this.backdropTex = null;
    this.backdropVersion = 0;
    this.backdropDirty = true;
    this.lastBackdropKey = '';
    this.backdropCanvas = document.createElement('canvas');
    this.backdropCtx = this.backdropCanvas.getContext('2d');
    this.backdropImage = null;

    // Frost cache keyed by sigma + gamma + size + backdropVersion
    this.frostEntries = new Map();
    this.frostScratch = new Map();

    // Uniform packing buffers
    this.boxBuf = new Float32Array(MAX_SHAPES * 4);
    this.radiiBuf = new Float32Array(MAX_SHAPES * 4);
    this.splitsBuf = new Float32Array(MAX_SHAPES * 4);
    this.shapeBuf = new Float32Array(MAX_SHAPES * 4);
    this.tintBuf = new Float32Array(MAX_SHAPES * 4);
    this.lightBuf = new Float32Array(MAX_SHAPES);
    this.smoothBuf = new Float32Array(MAX_SHAPES);

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.pw = 0;
    this.ph = 0;
  }

  setBackdropImage(img) {
    this.backdropImage = img;
    this.lastBackdropKey = '';
    this.backdropDirty = true;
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
      this.pw = pw;
      this.ph = ph;
      this.lastBackdropKey = '';
      this.backdropDirty = true;
    }
  }

  ensureBackdrop(config) {
    const imgReady = this.backdropImage && this.backdropImage.complete && this.backdropImage.naturalWidth > 0 ? 1 : 0;
    const mode = config.backdrop?.mode || 'image';
    const key = `${mode}|${config.theme}|${this.pw}|${this.ph}|${imgReady}`;
    if (!this.backdropDirty && key === this.lastBackdropKey && this.backdropTex) return;
    this.lastBackdropKey = key;
    this.backdropDirty = false;

    const vw = this.width;
    const vh = this.height;
    const dark = config.theme === 'dark';

    this.backdropCanvas.width = this.pw;
    this.backdropCanvas.height = this.ph;
    const ctx = this.backdropCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(this.dpr, this.dpr);

    if (mode === 'dark') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, vw, vh);
    } else if (mode === 'light') {
      ctx.fillStyle = '#ecebe7';
      ctx.fillRect(0, 0, vw, vh);
    } else if (mode === 'image' && imgReady) {
      const iw = this.backdropImage.naturalWidth;
      const ih = this.backdropImage.naturalHeight;
      const scale = Math.max(vw / iw, vh / ih);
      ctx.fillStyle = '#0e1116';
      ctx.fillRect(0, 0, vw, vh);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.drawImage(this.backdropImage, (vw - iw * scale) * 0.5, (vh - ih * scale) * 0.5, iw * scale, ih * scale);
      ctx.restore();
    } else {
      ctx.fillStyle = dark ? '#0e1116' : '#f2f2f7';
      ctx.fillRect(0, 0, vw, vh);
      const colors = ['#99ccf9', '#bfabf2', '#f7c491', '#a6dbc2', '#eba8ba', '#bac9f7'];
      for (let i = 0; i < colors.length; i++) {
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        ctx.roundRect(24, 36 + i * 108, Math.max(40, vw - 48), 92, 20);
        ctx.fill();
      }
    }
    ctx.restore();

    const gl = this.gl;
    if (!this.backdropTex) {
      this.backdropTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    }
    // Row 0 = top of viewport, matching liquid-glass-main's top-down UV convention!
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.backdropCanvas);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.backdropVersion += 1;
  }

  ensureFrost(sigma, gamma) {
    if (sigma <= 0) return null;
    const cell = frostCell(sigma);
    const width = Math.max(1, Math.ceil(this.width / cell));
    const height = Math.max(1, Math.ceil(this.height / cell));
    const id = `${sigma}|${gamma}`;
    let entry = this.frostEntries.get(id);
    if (entry && (entry.width !== width || entry.height !== height)) {
      deleteTarget(this.gl, entry.blurred);
      this.frostEntries.delete(id);
      entry = undefined;
    }
    if (!entry) {
      const scaled = sigma / cell;
      const taps = frostTaps(sigma);
      entry = {
        cell,
        sigma: scaled,
        taps,
        linear: gaussianLinearKernel(scaled, taps),
        gamma,
        width,
        height,
        blurred: createTarget(this.gl, width, height),
        uvScale: [1 / (cell * width), 1 / (cell * height)],
        version: -1,
      };
      this.frostEntries.set(id, entry);
    }
    if (entry.version === this.backdropVersion) return entry;

    const gl = this.gl;
    const scratchKey = `${width}x${height}`;
    let scratch = this.frostScratch.get(scratchKey);
    if (!scratch) {
      scratch = {
        down: createTarget(gl, width, height),
        across: createTarget(gl, width, height),
      };
      this.frostScratch.set(scratchKey, scratch);
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.vao);

    // Step 1: Gamma-weighted cell downsample
    gl.useProgram(this.progFrostDown.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scratch.down.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    gl.uniform2f(this.progFrostDown.u.uSourceSize, this.pw, this.ph);
    const texelsPerCell = (cell * this.pw) / Math.max(1, this.width);
    gl.uniform1f(this.progFrostDown.u.uCell, texelsPerCell);
    gl.uniform1i(this.progFrostDown.u.uTaps, Math.min(8, Math.max(1, Math.ceil(texelsPerCell / 2))));
    gl.uniform1f(this.progFrostDown.u.uGamma, gamma);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Step 2 & 3: Separable Gaussian with bilinear-paired taps
    const invW = 1 / width;
    const invH = 1 / height;
    const { center, pairs, kernel } = entry.linear;
    gl.useProgram(this.progFrostBlur.program);
    gl.uniform2f(this.progFrostBlur.u.uInvSize, invW, invH);
    gl.uniform1f(this.progFrostBlur.u.uCenterWeight, center);
    gl.uniform1i(this.progFrostBlur.u.uPairs, pairs);
    gl.uniform2fv(this.progFrostBlur.u.uKernel, kernel, 0, pairs * 2);

    gl.bindFramebuffer(gl.FRAMEBUFFER, scratch.across.fbo);
    gl.bindTexture(gl.TEXTURE_2D, scratch.down.texture);
    gl.uniform2f(this.progFrostBlur.u.uStep, invW, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, entry.blurred.fbo);
    gl.bindTexture(gl.TEXTURE_2D, scratch.across.texture);
    gl.uniform2f(this.progFrostBlur.u.uStep, 0, invH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    entry.version = this.backdropVersion;
    return entry;
  }

  drawSurface(rawShapes, material, opacity = 1) {
    const set = arrangeShapes(rawShapes);
    const count = set.shapes.length;
    if (count === 0 || set.bodyEnd === 0 || opacity <= 0.001) return;

    const frost = material.frost > 0 ? this.ensureFrost(material.frost, frostGamma(material)) : null;

    const box = this.boxBuf;
    const radii = this.radiiBuf;
    const splits = this.splitsBuf;
    const shapeData = this.shapeBuf;
    const tint = this.tintBuf;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    // Exact render/glass.ts body bounds & interior fast-path math
    let bLeft = Infinity;
    let bTop = Infinity;
    let bRight = -Infinity;
    let bBottom = -Infinity;
    let pad = 0;
    let opaque = true;
    let candidate = 0;
    let deepest = 0;
    let prior = 0;
    let inset = 0;

    for (let i = 0; i < count; i++) {
      const s = set.shapes[i];
      const r = s.rect;
      const o = i * 4;
      const hx = r.width / 2;
      const hy = r.height / 2;
      box[o] = r.x + hx;
      box[o + 1] = r.y + hy;
      box[o + 2] = hx;
      box[o + 3] = hy;

      const c = s.radii;
      const r0 = c[0];
      const r1 = c[1];
      const r2 = c[2];
      const r3 = c[3];
      radii[o] = r0;
      radii[o + 1] = r1;
      radii[o + 2] = r2;
      radii[o + 3] = r3;

      const even = r0 >= 1e-3 && r0 === r1 && r0 === r2 && r0 === r3;
      splits[o] = even ? 0 : hy * ((2 * r0) / Math.max(r0 + r3, 1e-3) - 1);
      splits[o + 1] = even ? 0 : hy * ((2 * r1) / Math.max(r1 + r2, 1e-3) - 1);
      splits[o + 2] = even ? 0 : hx * ((2 * r0) / Math.max(r0 + r1, 1e-3) - 1);
      splits[o + 3] = even ? 0 : hx * ((2 * r3) / Math.max(r3 + r2, 1e-3) - 1);

      const k = set.merge[i] || 0;
      shapeData[o] = Math.min(1, Math.max(0, s.lift || 0));
      shapeData[o + 1] = s.magnify > 0 ? s.magnify : 1;
      shapeData[o + 2] = Math.min(1, Math.max(0, s.alpha));
      shapeData[o + 3] = k;

      const col = s.tint;
      tint[o] = col ? col[0] : 0;
      tint[o + 1] = col ? col[1] : 0;
      tint[o + 2] = col ? col[2] : 0;
      tint[o + 3] = col ? col[3] : 0;

      this.lightBuf[i] = Math.min(1, Math.max(0, s.light || 0));
      this.smoothBuf[i] = Math.min(1, Math.max(0, s.smoothing ?? 1));

      if (i < set.bodyEnd) {
        const depth = Math.min(
          hx + Math.max(Math.abs(splits[o + 2]), Math.abs(splits[o + 3])),
          hy + Math.max(Math.abs(splits[o]), Math.abs(splits[o + 1])),
        );
        bLeft = Math.min(bLeft, r.x);
        bTop = Math.min(bTop, r.y);
        bRight = Math.max(bRight, r.x + r.width);
        bBottom = Math.max(bBottom, r.y + r.height);
        opaque = opaque && shapeData[o + 2] === 1;
        pad += k / 4;
        if (depth > deepest) {
          candidate = i;
          deepest = depth;
          inset = prior + k;
        } else {
          inset = Math.max(inset, depth + k);
        }
        prior = Math.max(prior, depth) + k / 4;

        minX = Math.min(minX, r.x - k * 0.35);
        minY = Math.min(minY, r.y - k * 0.35);
        maxX = Math.max(maxX, r.x + r.width + k * 0.35);
        maxY = Math.max(maxY, r.y + r.height + k * 0.35);
      }
    }

    const sh = material.shadow;
    const sigma = (sh?.blur || 0) / 2;
    const reach = sh && sh.color[3] > 0
      ? Math.ceil(2.5 * sigma + Math.max(Math.abs(sh.x), Math.abs(sh.y)) + Math.max(0, sh.spread))
      : 4;
    const sx0 = Math.max(0, Math.floor((minX - reach - 4) * this.dpr));
    const sx1 = Math.min(this.pw, Math.ceil((maxX + reach + 4) * this.dpr));
    const sy0 = Math.max(0, this.ph - Math.ceil((maxY + reach + 4) * this.dpr));
    const sy1 = Math.min(this.ph, this.ph - Math.floor((minY - reach - 4) * this.dpr));
    if (sx1 <= sx0 || sy1 <= sy0) return;

    const gl = this.gl;
    const u = this.progGlass.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.pw, this.ph);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(sx0, sy0, sx1 - sx0, sy1 - sy0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.progGlass.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, frost ? frost.blurred.texture : this.emptyTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.emptyTex);

    gl.uniform4f(u.uFragToLocal, 1 / this.dpr, -1 / this.dpr, 0, this.height);
    gl.uniform4f(u.uLocalToBackdrop, 1 / this.width, 1 / this.height, 0, 0);
    if (frost) {
      gl.uniform4f(u.uLocalToFrost, frost.uvScale[0], frost.uvScale[1], 0, 0);
    }
    gl.uniform1f(u.uPixel, 1 / this.dpr);
    gl.uniform1i(u.uFrosted, frost ? 1 : 0);
    gl.uniform1f(u.uInvFrostGamma, frost ? 1 / frost.gamma : 1);
    gl.uniform1i(u.uLabeled, 0);
    gl.uniform4f(u.uLabelMap, 0, 0, 0, 0);

    gl.uniform1i(u.uBodyEnd, set.bodyEnd);
    gl.uniform1i(u.uLensEnd, set.lensEnd);
    gl.uniform1i(u.uLensKind, 0);
    gl.uniform1f(u.uLensExpansion, 0);
    gl.uniform1i(u.uPillEnd, count);

    const co = candidate * 4;
    const maxR = Math.max(radii[co], radii[co + 1], radii[co + 2], radii[co + 3]);
    gl.uniform2f(u.uInterior, candidate, Math.max(inset, maxR));
    if (opaque) {
      gl.uniform4f(u.uBodyBounds, bLeft - pad, bTop - pad, bRight + pad, bBottom + pad);
    } else {
      gl.uniform4f(u.uBodyBounds, 0, 0, -1, -1);
    }

    gl.uniform4fv(u.uBox, box, 0, count * 4);
    gl.uniform4fv(u.uRadii, radii, 0, count * 4);
    gl.uniform4fv(u.uSplits, splits, 0, count * 4);
    gl.uniform4fv(u.uShape, shapeData, 0, count * 4);
    gl.uniform4fv(u.uShapeTint, tint, 0, count * 4);
    gl.uniform1fv(u.uShapeLight, this.lightBuf, 0, count);
    gl.uniform1fv(u.uSmoothing, this.smoothBuf, 0, count);

    gl.uniform4f(
      u.uOptics,
      material.appearance === 'dark' ? 1 : 0,
      Math.max(0, material.bezel),
      Math.max(0, material.pull),
      material.falloff === 0 ? 0 : Math.max(0.5, material.falloff),
    );
    gl.uniform2f(u.uLight, 0, -1);
    gl.uniform4f(u.uLighting, material.shine, material.sheen, material.hairline, material.hairlineCap);
    gl.uniform3f(u.uParams, Math.min(1, Math.max(0, material.dispersion)), Math.min(1, Math.max(0, material.dim)), sh ? sh.color[3] : 0);
    gl.uniform2f(u.uSharp, material.sharp, material.rimSharp);
    gl.uniform4f(u.uFace, material.lift, material.gain, material.curve, material.saturation);
    if (material.tint) gl.uniform4f(u.uTint, material.tint[0], material.tint[1], material.tint[2], material.tint[3]);
    else gl.uniform4f(u.uTint, 0, 0, 0, 0);
    gl.uniform4f(u.uShadow, sh?.x || 0, sh?.y || 0, sigma, sh?.spread || 0);
    gl.uniform1f(u.uCast, 0);
    gl.uniform1f(u.uOpacity, Math.min(1, Math.max(0, opacity)));

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  render(frame, config) {
    if (!this.width || !this.height) return;
    this.ensureBackdrop(config);

    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.pw, this.ph);
    gl.bindVertexArray(this.vao);

    // Draw sharp backdrop across full viewport
    gl.useProgram(this.progBlit.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    gl.uniform2f(this.progBlit.u.uViewportPx, this.pw, this.ph);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const kind = config.material === 'clear' || config.glassVariant === 'clear' ? 'clear' : 'regular';
    const appearance = config.glassVariant === 'light'
      ? 'light'
      : config.glassVariant === 'dark'
        ? 'dark'
        : config.theme === 'light'
          ? 'light'
          : 'dark';

    // Draw main trigger / morphing menu glass surface
    if (frame.mainShapes && frame.mainShapes.length > 0) {
      const floating = Boolean(frame.floating);
      const refSize = frame.refSize || { width: 44, height: 44 };
      const mat = resolveMaterial({
        kind,
        appearance,
        width: refSize.width,
        height: refSize.height,
        floating,
        shadowLift: frame.shadowLift ?? (floating ? 1 : 0),
      });
      this.drawSurface(frame.mainShapes, mat, 1);
    }

    // Draw submenu glass surface above the receded parent menu
    if (frame.submenuShapes && frame.submenuShapes.length > 0) {
      const subSize = frame.submenuRefSize || { width: 256, height: 144 };
      const subMat = resolveMaterial({
        kind,
        appearance,
        width: subSize.width,
        height: subSize.height,
        floating: true,
        shadowLift: 1,
      });
      this.drawSurface(frame.submenuShapes, subMat, 1);
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  uploadContentCanvas(canvasEl) {
    const gl = this.gl;
    if (!this.contentTex) {
      this.contentTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.contentTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.contentTex);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvasEl);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  drawRefractedContent(params) {
    if (!params || !this.contentTex || params.alpha <= 0.002) return;
    const gl = this.gl;
    const { program, u } = this.progLens;
    const p = params.panelRect;
    const sx0 = Math.max(0, Math.floor((p.x - 4) * this.dpr));
    const sx1 = Math.min(this.pw, Math.ceil((p.x + p.width + 4) * this.dpr));
    const sy0 = Math.max(0, this.ph - Math.ceil((p.y + p.height + 4) * this.dpr));
    const sy1 = Math.min(this.ph, this.ph - Math.floor((p.y - 4) * this.dpr));
    if (sx1 <= sx0 || sy1 <= sy0) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.pw, this.ph);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(sx0, sy0, sx1 - sx0, sy1 - sy0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.contentTex);

    gl.uniform2f(u.uViewportCss, this.width, this.height);
    gl.uniform1f(u.uDpr, this.dpr);
    gl.uniform4f(u.uPanelRect, p.x, p.y, p.width, p.height);
    gl.uniform1f(u.uPanelRadius, params.panelRadius);
    const cr = params.contentRect;
    gl.uniform4f(u.uContentRect, cr.x, cr.y, cr.width, cr.height);
    gl.uniform2f(u.uContentShift, params.shiftX, params.shiftY);
    gl.uniform1f(u.uContentScale, params.contentScale);
    gl.uniform1f(u.uLensHeight, params.lensHeight);
    gl.uniform1f(u.uLensAmount, params.lensAmount);
    gl.uniform1f(u.uAlpha, params.alpha);
    gl.uniform1f(u.uBlurPx, params.blurPx);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }
}
