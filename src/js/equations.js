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
    const smoothing = Number.isFinite(row.smoothing) ? Math.round(Math.max(-100, Math.min(100, row.smoothing))) : 0;
    const rotationDegrees = Number.isFinite(row.rotationDegrees) ? row.rotationDegrees : 0;
    const equation = createEquation(row.text, row.enabled !== false, weight, smoothing, rotationDegrees);
    if (Array.isArray(row.parameters)) equation.parameters = row.parameters;
    return [equation];
  });
  return equations.length ? equations : [createEquation()];
}

export function equationSmoothingExponent(smoothing = 0) {
  return 2 ** (-smoothing / 50);
}

export function combineEquationValues(values, weights, mode, exponents) {
  if (!values.length) return 0;
  let combined = mode === 'overlay' ? RESIDUAL_LIMIT : 0;
  for (let index = 0; index < values.length; index++) {
    const magnitude = Math.abs(values[index]);
    let residual = Number.isNaN(magnitude) ? RESIDUAL_LIMIT : Math.min(magnitude, RESIDUAL_LIMIT);
    const exponent = exponents?.[index] ?? 1;
    if (exponent !== 1 && Number.isFinite(magnitude)) {
      residual = Math.min(residual ** exponent, RESIDUAL_LIMIT);
    }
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
