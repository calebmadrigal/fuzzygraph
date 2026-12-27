import { TILE_DEFAULTS } from './tiles.js';
import { FILTER_DEFAULTS } from './filters.js';
import { createEquation, DEFAULT_COMBINE_MODE } from './equations.js';
import { clampAnimationValue, createParameter } from './equation_parameters.js';

export const GRAPH_DEFAULTS = Object.freeze({
  combineMode: DEFAULT_COMBINE_MODE,
  max_iterations: 1000,
  threshold: 100,
  juliaCReal: -0.796,
  juliaCImag: 0.185,
  fuzzyLevel: 30,
  colorMap: 'plasma',
  reverseColor: true,
  invertColor: false,
  colorStart: 0,
  colorCycles: 1,
  hueShiftDegrees: 0,
  saturationPercent: 0,
  luminosityPercent: 0,
  xCenter: 0,
  yCenter: 0,
  zoom: 1,
  rotationDegrees: 0,
  showAxes: true,
  ...TILE_DEFAULTS,
  ...FILTER_DEFAULTS,
  advancedMode: false,
  minOverride: null,
  maxOverride: ''
});

const defaultEquation = createEquation();
const defaultTrack = createParameter('', {});
const preciseViewKeys = new Set(['xCenter', 'yCenter', 'zoom', 'rotationDegrees', 'juliaCReal', 'juliaCImag']);
const nonzeroKeys = new Set(['zoom', 'colorCycles', 'threshold', 'maxOverride']);
const legacyArguments = {
  max_iterations: 'max_iterations', threshold: 'escape_radius', juliaCReal: 'julia_r', juliaCImag: 'julia_c'
};

function numberIfNumeric(value) {
  return typeof value === 'string' && value.trim() && Number.isFinite(Number(value)) ? Number(value) : value;
}

function shortNumber(value, keepNonzero = false) {
  if (!Number.isFinite(value)) return value;
  const rounded = Number(value.toFixed(2));
  return rounded === 0 && keepNonzero && value !== 0 ? Number(value.toPrecision(3)) : rounded;
}

function compactTrack(track, defaults, precise) {
  const result = track.key === undefined ? { name: track.name } : { key: track.key };
  const playing = track.playing === true;
  let { min, max, value } = track;
  if (!precise && !playing) {
    const keepNonzero = nonzeroKeys.has(track.key);
    const roundedMin = shortNumber(min, keepNonzero);
    const roundedMax = shortNumber(max, keepNonzero);
    if (roundedMin !== roundedMax) {
      min = roundedMin;
      max = roundedMax;
      value = clampAnimationValue({ min, max }, shortNumber(value, keepNonzero));
    }
  }
  // The track loader treats the two bounds as a pair.
  if (min !== defaults.min || max !== defaults.max) Object.assign(result, { min, max });
  const defaultValue = clampAnimationValue({ min, max }, defaults.value);
  if (playing) {
    // The step distinguishes the outgoing and returning legs at the same value.
    Object.assign(result, { playing: true, value, step: track.step });
  } else if (value !== defaultValue) result.value = value;
  if (track.mode !== defaultTrack.mode) result.mode = track.mode;
  if (track.steps !== defaultTrack.steps) result.steps = track.steps;
  const speed = shortNumber(track.speed, true);
  if (speed !== defaultTrack.speed) result.speed = speed;
  return result;
}

export function compactShareConfig(config, { fractals = [], cymaticsDefaults = {}, settingDefinitions = new Map() } = {}) {
  const hasFractal = fractals.some(Boolean);
  const preciseVariables = new Set(fractals.flatMap(func => func?._parameterNames ?? []));
  const playingSettings = new Set(config.animations?.filter(track => track.playing === true).map(track => track.key));
  const output = {};
  for (const [key, defaultValue] of Object.entries({ ...GRAPH_DEFAULTS, ...cymaticsDefaults })) {
    if (playingSettings.has(key)) continue;
    if (Object.hasOwn(legacyArguments, key)) {
      const usesDefault = fractals.some(func => func?.legacy && !func.argumentsByKey.has(legacyArguments[key]) &&
        (!key.startsWith('julia') || func.preset === 'julia'));
      if (!usesDefault) continue;
    }
    const raw = numberIfNumeric(config[key]);
    if (raw == null || raw === '') continue;
    const value = hasFractal && preciseViewKeys.has(key) ? raw : shortNumber(raw, nonzeroKeys.has(key));
    if (value !== defaultValue) output[key] = value;
  }

  const low = numberIfNumeric(config.minOverride);
  const high = numberIfNumeric(config.maxOverride);
  if (Number.isFinite(low) && Number.isFinite(high) && low < high && output.minOverride >= output.maxOverride) {
    output.minOverride = low;
    output.maxOverride = high;
  }

  output.equations = config.equations.map((row, index) => {
    const result = { text: row.text };
    const weight = shortNumber(row.weight, true);
    const rotation = fractals[index] ? row.rotationDegrees : shortNumber(row.rotationDegrees);
    if (row.enabled !== defaultEquation.enabled) result.enabled = row.enabled;
    if (weight !== defaultEquation.weight) result.weight = weight;
    if (row.smoothing !== defaultEquation.smoothing) result.smoothing = row.smoothing;
    if (rotation !== defaultEquation.rotationDegrees) result.rotationDegrees = rotation;
    if (row.parameters?.length) {
      result.parameters = row.parameters.map(track => compactTrack(track, defaultTrack, preciseVariables.has(track.name)));
    }
    return result;
  });

  if (config.animations?.length) {
    output.animations = config.animations.map(track => {
      const { min, max } = settingDefinitions.get(track.key);
      const current = track.playing === true ? track.value : (output[track.key] ?? GRAPH_DEFAULTS[track.key]);
      const value = Number.isFinite(current) ? current : undefined;
      const defaults = { min: Math.min(min, value ?? min), max: Math.max(max, value ?? max), value };
      return compactTrack(track, defaults, hasFractal && preciseViewKeys.has(track.key));
    });
  }
  return output;
}
