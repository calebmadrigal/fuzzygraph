export const DEFAULT_COMBINE_MODE = 'multiply';
export const COMBINE_MODES = ['multiply', 'overlay', 'intersection', 'addition'];
export const RESIDUAL_LIMIT = 1e30;
const logLimit = Math.log(RESIDUAL_LIMIT);

export function createEquation(text = '', enabled = true, weight = 1, smoothing = 0, rotationDegrees = 0) {
  return { text, enabled, weight, smoothing, rotationDegrees };
}

export function normalizeEquations(value) {
  const rows = Array.isArray(value) ? value : [value];
  const equations = rows.flatMap(row => {
    if (typeof row === 'string') return [createEquation(row)];
    if (!row || typeof row.text !== 'string') return [];
    const weight = Number.isFinite(row.weight) && row.weight >= 0 ? row.weight : 1;
    const smoothing = Number.isFinite(row.smoothing) ? Math.round(Math.max(0, Math.min(100, row.smoothing))) : 0;
    const rotationDegrees = Number.isFinite(row.rotationDegrees) ? row.rotationDegrees : 0;
    const equation = createEquation(row.text, row.enabled !== false, weight, smoothing, rotationDegrees);
    if (Array.isArray(row.parameters)) equation.parameters = row.parameters;
    return [equation];
  });
  return equations.length ? equations : [createEquation()];
}

export function combineEquationValues(values, weights, mode) {
  if (!values.length) return 0;
  let combined = mode === 'overlay' ? RESIDUAL_LIMIT : 0;
  for (let index = 0; index < values.length; index++) {
    const magnitude = Math.abs(values[index]);
    const residual = Number.isNaN(magnitude) ? RESIDUAL_LIMIT : Math.min(magnitude, RESIDUAL_LIMIT);
    if (mode === 'multiply') {
      if (residual === 0) return 0;
      combined += weights[index] * Math.log(residual);
    } else {
      const weighted = Math.min(residual * weights[index], RESIDUAL_LIMIT);
      if (mode === 'overlay') combined = Math.min(combined, weighted);
      else if (mode === 'intersection') combined = Math.max(combined, weighted);
      else combined = Math.min(combined + weighted, RESIDUAL_LIMIT);
    }
  }
  return mode === 'multiply' ? Math.exp(Math.min(combined, logLimit)) : combined;
}

function neighborResidual(values, index, center) {
  const sample = Math.abs(values[index]);
  return Number.isFinite(sample) ? Math.min(sample, RESIDUAL_LIMIT) : center;
}

export function smoothEquationField(values, width, height, smoothing) {
  if (!smoothing) return values;
  const smoothed = new Float32Array(values.length);
  const neighborWeight = smoothing / 800;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const sample = Math.abs(values[i]);
      if (!Number.isFinite(sample)) {
        smoothed[i] = sample;
        continue;
      }
      const center = Math.min(sample, RESIDUAL_LIMIT);
      const left = neighborResidual(values, x > 0 ? i - 1 : i, center);
      const right = neighborResidual(values, x + 1 < width ? i + 1 : i, center);
      const above = neighborResidual(values, y > 0 ? i - width : i, center);
      const below = neighborResidual(values, y + 1 < height ? i + width : i, center);
      smoothed[i] = center * (1 - 4 * neighborWeight) + (left + right + above + below) * neighborWeight;
    }
  }
  return smoothed;
}
