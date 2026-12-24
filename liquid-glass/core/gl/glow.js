/**
 * 1:1 port of GlowCoverage & GlowView color matrices from
 * UiUi-main/Source/Interactions/FlexInteraction/FlexInteraction.cpp:105-225
 * and ColorMatrix::saturation from IPR-main/Source/Core/Scene/ColorMatrix.cpp:35-45.
 */

export const GLOW_COVERAGE_SIDE = 96;
export const GLOW_COVERAGE_EXTENT = 3;

export function makeSaturationMatrix(amount) {
  const s = Math.max(amount, 0.0);
  const invS = 1.0 - s;
  const r = 0.2126 * invS;
  const g = 0.7152 * invS;
  const b = 0.0722 * invS;
  return [
    r + s, g,     b,     0, 0,
    r,     g + s, b,     0, 0,
    r,     g,     b + s, 0, 0,
    0,     0,     0,     1, 0,
  ];
}

// FlexInteraction.cpp:181-215
export function makeBigGlowMatrix() {
  const m = makeSaturationMatrix(1.2);
  m[4] = 0.05;
  m[9] = 0.05;
  m[14] = 0.05;
  return m;
}

export function makeLittleGlowMatrix(dark) {
  const white = dark ? 0.75 : 0.4;
  const gain = 1.0 / (1.0 - Math.min(white, 255.0 / 256.0));
  const m = makeSaturationMatrix(1.5);
  for (let row = 0; row < 3; row++) {
    m[row * 5 + 0] *= gain;
    m[row * 5 + 1] *= gain;
    m[row * 5 + 2] *= gain;
  }
  return m;
}

/**
 * Generates the exact 96x96 RGBA radial coverage of a disk of radius 1/2
 * blurred with Gaussian deviation 1/2, in units of D (FlexInteraction.cpp:105-145).
 */
export function buildGlowCoveragePixels() {
  const side = GLOW_COVERAGE_SIDE;
  const extent = GLOW_COVERAGE_EXTENT;
  const tableSize = 256;
  const samples = 48;
  const maximum = extent * 0.5 * Math.sqrt(2.0);
  const table = new Float64Array(tableSize);

  for (let index = 0; index < tableSize; index++) {
    const distance = (maximum * index) / (tableSize - 1);
    let sum = 0;
    for (let i = 0; i < samples; i++) {
      const x = -0.5 + (i + 0.5) / samples;
      for (let j = 0; j < samples; j++) {
        const y = -0.5 + (j + 0.5) / samples;
        if (x * x + y * y <= 0.25) {
          const dx = x - distance;
          sum += Math.exp(-(dx * dx + y * y) * 2.0);
        }
      }
    }
    table[index] = (sum / (samples * samples)) * (2.0 / Math.PI);
  }

  const pixels = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const u = ((x + 0.5) / side - 0.5) * extent;
      const v = ((y + 0.5) / side - 0.5) * extent;
      const position = (Math.hypot(u, v) / maximum) * (tableSize - 1);
      const lower = Math.min(tableSize - 2, Math.floor(position));
      const fraction = Math.max(0.0, Math.min(1.0, position - lower));
      const coverage = table[lower] + (table[lower + 1] - table[lower]) * fraction;
      const value = Math.round(Math.max(0.0, Math.min(1.0, coverage)) * 255);
      const offset = (y * side + x) * 4;
      pixels[offset] = value;
      pixels[offset + 1] = value;
      pixels[offset + 2] = value;
      pixels[offset + 3] = value;
    }
  }
  return pixels;
}

export function createGlowCoverageTexture(gl) {
  const pixels = buildGlowCoveragePixels();
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    GLOW_COVERAGE_SIDE,
    GLOW_COVERAGE_SIDE,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    pixels
  );
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}
