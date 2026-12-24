/**
 * WebGL2 helpers for compiling programs, managing textures/FBOs, and setting uniforms.
 */

export function compileShader(gl, type, source, label = '') {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error (${label}):\n${log}`);
  }
  return shader;
}

export function createProgram(gl, vertSrc, fragSrc, label = '') {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc, `${label}.vert`);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc, `${label}.frag`);
  const program = gl.createProgram();
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Program link error (${label}):\n${log}`);
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) {
      uniforms[info.name] = gl.getUniformLocation(program, info.name);
    }
  }
  return { program, uniforms, label };
}

export function createRenderTarget(gl, width, height, mipmapped = false) {
  const levels = mipmapped ? computeMipLevels(width, height) : 1;
  const texture = allocateTextureStorage(gl, width, height, levels, mipmapped);
  const { fbo, levelFbos } = createLevelFramebuffers(gl, texture, levels);
  return { fbo, levelFbos, texture, width, height, mipmapped, levels };
}

function computeMipLevels(width, height) {
  const maxDim = Math.max(width, height, 1);
  return Math.min(8, Math.floor(Math.log2(maxDim)) + 1);
}

/**
 * Matches IPR Source/Platform/WebGL/Texture.cpp:78 exactly:
 * uses immutable gl.texStorage2D so every mip level framebuffer is complete
 * even when TEXTURE_BASE_LEVEL / TEXTURE_MAX_LEVEL change during downsampling.
 */
function allocateTextureStorage(gl, width, height, levels, mipmapped) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, Math.max(1, width), Math.max(1, height));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels - 1);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

function createLevelFramebuffers(gl, texture, levels) {
  const levelFbos = [];
  for (let lvl = 0; lvl < levels; lvl++) {
    const lfbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, lfbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, lvl);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(`Framebuffer incomplete at mip level ${lvl}: 0x${status.toString(16)}`);
    }
    levelFbos.push(lfbo);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo: levelFbos[0], levelFbos };
}

export function resizeRenderTarget(gl, rt, width, height) {
  if (rt.width === width && rt.height === height) return;
  for (const fb of rt.levelFbos) {
    gl.deleteFramebuffer(fb);
  }
  gl.deleteTexture(rt.texture);

  rt.width = width;
  rt.height = height;
  rt.levels = rt.mipmapped ? computeMipLevels(width, height) : 1;
  rt.texture = allocateTextureStorage(gl, width, height, rt.levels, rt.mipmapped);
  const { fbo, levelFbos } = createLevelFramebuffers(gl, rt.texture, rt.levels);
  rt.fbo = fbo;
  rt.levelFbos = levelFbos;
}

/**
 * Exact 1:1 port of IPR VariableBlurPrograms binomial mip pyramid build.
 * Replaces WebGL2's 2x2 box gl.generateMipmap() with a 9-tap separable
 * [1/4, 1/2, 1/4] x [1/4, 1/2, 1/4] Gaussian mip pyramid.
 * Optional `dirtyRect` (level-0 WebGL bottom-left pixel box {x, y, w, h})
 * restricts shading strictly to the changed region plus the 3x3 filter halo.
 */
export function buildBinomialMipmap(gl, rt, progDownsample, vao, dirtyRect = null) {
  if (!rt.mipmapped || rt.levels <= 1) return;
  gl.disable(gl.BLEND);
  gl.useProgram(progDownsample.program);
  gl.bindVertexArray(vao);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, rt.texture);
  gl.uniform1i(progDownsample.uniforms.uChainInput, 0);

  let w = rt.width;
  let h = rt.height;
  let rx0 = dirtyRect ? dirtyRect.x : 0;
  let ry0 = dirtyRect ? dirtyRect.y : 0;
  let rx1 = dirtyRect ? dirtyRect.x + dirtyRect.w : w;
  let ry1 = dirtyRect ? dirtyRect.y + dirtyRect.h : h;

  if (dirtyRect) {
    gl.enable(gl.SCISSOR_TEST);
  }
  for (let lvl = 1; lvl < rt.levels; lvl++) {
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    if (w < 1 || h < 1) break;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, lvl - 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, lvl - 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.levelFbos[lvl]);
    gl.viewport(0, 0, w, h);
    if (dirtyRect) {
      rx0 = Math.max(0, Math.floor(rx0 * 0.5) - 2);
      ry0 = Math.max(0, Math.floor(ry0 * 0.5) - 2);
      rx1 = Math.min(w, Math.ceil(rx1 * 0.5) + 2);
      ry1 = Math.min(h, Math.ceil(ry1 * 0.5) + 2);
      gl.scissor(rx0, ry0, Math.max(1, rx1 - rx0), Math.max(1, ry1 - ry0));
    }
    gl.uniform2f(progDownsample.uniforms.uTexel, 1.0 / w, 1.0 / h);
    gl.uniform2f(progDownsample.uniforms.uSize, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  if (dirtyRect) {
    gl.disable(gl.SCISSOR_TEST);
  }

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, rt.levels - 1);
  gl.viewport(0, 0, rt.width, rt.height);
}

export function createTextureFromCanvas(gl, canvas) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

export function createEmptyTexture(gl, width = 2, height = 2) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, Math.max(1, width), Math.max(1, height), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

export function clearAndResizeTexture(gl, texture, width, height) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  const zeros = new Uint8Array(Math.max(1, width) * Math.max(1, height) * 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, Math.max(1, width), Math.max(1, height), 0, gl.RGBA, gl.UNSIGNED_BYTE, zeros);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

/**
 * Uploads only a sub-rectangle canvas (in top-left CSS*DPR coordinates) into a full-size WebGL texture.
 */
export function uploadCanvasRegion(gl, texture, canvas, destX, destTopY, fullHeight) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const destGlY = fullHeight - destTopY - canvas.height;
  gl.texSubImage2D(gl.TEXTURE_2D, 0, destX, destGlY, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.bindTexture(gl.TEXTURE_2D, null);
}
