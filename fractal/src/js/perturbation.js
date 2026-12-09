import { PARAMETERS } from './settings.js';

export const REFERENCE_WIDTH = 128;
export const REFERENCE_ROWS = Math.ceil((PARAMETERS.iterations.max + 1) / REFERENCE_WIDTH);

const fractionalBits = 96n;
const fixedScale = 2 ** Number(fractionalBits);

const toFixed = value => BigInt(Math.round(value * fixedScale));

function writeComponent(data, index, value) {
    const high = Math.fround(Number(value) / fixedScale);
    data[index] = high;
    data[index + 2] = Number(value - toFixed(high)) / fixedScale;
}

function referenceOrbit(x, y, cr, ci, limit, escapeRadius) {
    let real = toFixed(x), imaginary = toFixed(y);
    const cReal = toFixed(cr), cImaginary = toFixed(ci);
    // Keep some escaped samples available when neighboring pixels are still bounded.
    const limitSquared = toFixed((Math.max(4, escapeRadius) * 4) ** 2) << fractionalBits;
    const data = new Float32Array(Math.ceil((limit + 1) / REFERENCE_WIDTH) * REFERENCE_WIDTH * 4);
    for (let index = 0; index <= limit; index++) {
        writeComponent(data, index * 4, real);
        writeComponent(data, index * 4 + 1, imaginary);
        const realSquared = real * real, imaginarySquared = imaginary * imaginary;
        if (index === limit || (index > 0 && realSquared + imaginarySquared > limitSquared)) {
            const count = index + 1;
            const rows = Math.ceil(count / REFERENCE_WIDTH);
            return { count, rows, data: data.subarray(0, rows * REFERENCE_WIDTH * 4) };
        }
        const nextImaginary = ((real * imaginary) >> (fractionalBits - 1n)) + cImaginary;
        real = ((realSquared - imaginarySquared) >> fractionalBits) + cReal;
        imaginary = nextImaginary;
    }
}

// The second Julia orbit starts at the critical point (zero). After rebasing,
// the pixel delta represents its complete current iterate relative to that zero.
export function makeReferences(state) {
    const { centerX, centerY, juliaR, juliaC, iterations, escapeRadius } = state;
    if (state.preset === 'julia') {
        return [
            referenceOrbit(centerX, centerY, juliaR, juliaC, iterations, escapeRadius),
            referenceOrbit(0, 0, juliaR, juliaC, iterations, escapeRadius),
        ];
    }
    return [referenceOrbit(0, 0, centerX, centerY, iterations, escapeRadius)];
}

export const PERTURBATION_GLSL = `
uniform highp sampler2D referenceOrbit;
uniform ivec2 referenceLengths;
uniform vec2 pixelScaleLow, orientationLow;

vec4 referenceAt(int index, int row) {
  return texelFetch(referenceOrbit, ivec2(index % ${REFERENCE_WIDTH}, index / ${REFERENCE_WIDTH} + row * ${REFERENCE_ROWS}), 0);
}

// Complex pairs store (realHi, imagHi, realLo, imagLo). Error-free transforms
// preserve offsets and iterates as nearby orbits separate and are rebased.
vec4 pairAdd(vec4 a, vec4 b) {
  vec2 sum = a.xy + b.xy;
  vec2 tail = sum - a.xy;
  vec2 error = ((a.xy - (sum - tail)) + (b.xy - tail)) + (a.zw + b.zw);
  vec2 high = sum + error;
  return vec4(high, error - (high - sum));
}

void products(vec4 a, vec4 b, out vec4 high, out vec4 error) {
  high = a * b;
  // Split float32's 24 significant bits into two exactly multiplicable halves.
  vec4 ax = uintBitsToFloat(floatBitsToUint(a) & uvec4(0xfffff000u));
  vec4 bx = uintBitsToFloat(floatBitsToUint(b) & uvec4(0xfffff000u));
  vec4 ay = a - ax;
  vec4 by = b - bx;
  error = ((ax * bx - high) + ax * by + ay * bx) + ay * by;
}

vec4 pairMul(vec4 a, vec4 b) {
  vec4 productsHigh, error;
  products(a.xyxy, b.xyyx, productsHigh, error);
  error += a.xyxy * b.zwwz + a.zwzw * b.xyyx;
  return pairAdd(vec4(productsHigh.xz, error.xz), vec4(-productsHigh.y, productsHigh.w, -error.y, error.w));
}

vec4 perturbationOffset(vec2 pixel) {
  vec4 high, error;
  products(vec4(pixel, 0.0, 0.0), vec4(pixelScale, 0.0, 0.0), high, error);
  error.xy += pixel * pixelScaleLow;
  return pairMul(vec4(high.xy, error.xy), vec4(orientation, orientationLow));
}

vec4 perturb(vec2 pixel) {
  vec4 offset = perturbationOffset(pixel);
  vec4 dc = julia ? vec4(0.0) : offset;
  vec4 delta = julia ? offset : vec4(0.0);
  int row = 0;
  int index = 0;
  int length = referenceLengths.x;
  vec4 reference = referenceAt(0, 0);
  for (int i = 0; i < ${PARAMETERS.iterations.max}; ++i) {
    if (i >= iterations) break;
    delta = pairAdd(pairMul(pairAdd(2.0 * reference, delta), delta), dc);
    reference = referenceAt(++index, row);
    vec4 z = pairAdd(reference, delta);
    float magSq = dot(z.xy, z.xy);
    if (!(magSq <= radiusSq)) return escapeColor(i, magSq);
    // Rebase to the zero seed when the relative terms cancel or the reference ends.
    if (magSq < dot(delta.xy, delta.xy) || index + 1 >= length) {
      delta = z;
      row = julia ? 1 : 0;
      index = 0;
      length = julia ? referenceLengths.y : referenceLengths.x;
      reference = vec4(0.0);
    }
  }
  return interior();
}
`;
