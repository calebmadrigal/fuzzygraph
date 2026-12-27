import { BLUE_NOISE } from './blue_noise.js';

export const FILTER_DEFAULTS = Object.freeze({
  grainAmount: 30,
  grainSize: 1,
  ditherMode: 'off',
  ditherSize: 4,
  ditherLevels: 16,
  ditherStrength: 100
});

export const DITHER_MODES = ['off', 'blue-noise', 'ordered'];

// Older graphs stored filters independently of Render Mode.
export function importedRenderMode(config) {
  if (config.renderMode && config.renderMode !== 'continuous') return config.renderMode;
  if (config.ditherMode === 'ordered' || config.ditherMode === 'blue-noise') return 'dither';
  if (Number(config.grainAmount) > 0 && (!config.renderMode || Object.hasOwn(config, 'ditherMode'))) return 'grain';
  return 'continuous';
}

export function normalizeFilterSettings(config = {}) {
  function bounded(key, min, max) {
    const value = config[key];
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return FILTER_DEFAULTS[key];
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : FILTER_DEFAULTS[key];
  }
  return {
    grainAmount: bounded('grainAmount', 0, 100),
    grainSize: Math.round(bounded('grainSize', 1, 16)),
    ditherMode: DITHER_MODES.includes(config.ditherMode) ? config.ditherMode : 'off',
    ditherSize: Math.round(bounded('ditherSize', 1, 16)),
    ditherLevels: Math.round(bounded('ditherLevels', 2, 256)),
    ditherStrength: bounded('ditherStrength', 0, 100)
  };
}

export function activeFilters(config) {
  const settings = normalizeFilterSettings(config);
  if (config.renderMode !== 'grain') settings.grainAmount = 0;
  // The dropdown offers ordered dithering. Retain the old pattern on imported graphs.
  settings.ditherMode = config.renderMode !== 'dither' ? 'off'
    : settings.ditherMode === 'blue-noise' ? 'blue-noise' : 'ordered';
  return settings;
}

// Pack both patterns into one repeating RG8 texture. Bayer's low coordinate
// bits determine the most significant threshold bits in the ordered pattern.
export function ditherThresholds() {
  const blue = atob(BLUE_NOISE);
  const data = new Uint8Array(blue.length * 2);
  const bayer = [0, 2, 3, 1];
  for (let i = 0; i < blue.length; i++) {
    const x = i % 64, y = Math.floor(i / 64);
    let rank = 0;
    for (let bit = 0; bit < 3; bit++) {
      rank = rank * 4 + bayer[((x >> bit) & 1) + 2 * ((y >> bit) & 1)];
    }
    data[2 * i] = blue.charCodeAt(i);
    data[2 * i + 1] = rank * 4 + 2;
  }
  return data;
}

export const FILTER_GLSL = `
uniform float uGrainAmount;
uniform float uGrainSize;
uniform int uDitherMode;
uniform float uDitherSize;
uniform float uDitherLevels;
uniform float uDitherStrength;
uniform sampler2D uDitherThresholds;

float ditherValue(float t) {
  if (uDitherMode == 0) return t;
  float intervals = uDitherLevels - 1.0;
  float offset = 0.0;
  if (uDitherStrength > 0.0) {
    ivec2 pixel = ivec2(gl_FragCoord.xy / uDitherSize) & ivec2(63);
    vec2 thresholds = texelFetch(uDitherThresholds, pixel, 0).rg;
    float threshold = uDitherMode == 1 ? (thresholds.r * 255.0 + 0.5) / 256.0
                                       : thresholds.g * 255.0 / 256.0;
    offset = (threshold - 0.5) * uDitherStrength;
  }
  return floor(t * intervals + 0.5 + offset) / intervals;
}

vec3 applyGrain(vec3 color) {
  if (uGrainAmount == 0.0) return color;
  // Fixed screen-space hash, independent of graph position and animation time.
  uvec2 cell = uvec2(gl_FragCoord.xy / uGrainSize);
  uint hash = cell.x * 0x9e3779b9u + cell.y * 0x85ebca6bu;
  hash = (hash ^ (hash >> 16u)) * 0x7feb352du;
  hash = (hash ^ (hash >> 15u)) * 0x846ca68bu;
  hash ^= hash >> 16u;
  float noise = float(hash >> 8u) / 16777216.0 - 0.5;
  return clamp(color + noise * uGrainAmount, 0.0, 1.0);
}
`;
