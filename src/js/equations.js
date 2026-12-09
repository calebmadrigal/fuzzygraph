export const DEFAULT_COMBINE_MODE = 'multiply';
export const COMBINE_MODES = ['multiply', 'overlay', 'intersection', 'addition'];
export const RESIDUAL_LIMIT = 1e30;
const logLimit = Math.log(RESIDUAL_LIMIT);

export function createEquation(text = '', enabled = true, weight = 1) {
  return { text, enabled, weight };
}

export function normalizeEquations(value) {
  const rows = Array.isArray(value) ? value : [value];
  const equations = rows.flatMap(row => {
    if (typeof row === 'string') return [createEquation(row)];
    if (!row || typeof row.text !== 'string') return [];
    const weight = Number.isFinite(row.weight) && row.weight >= 0 ? row.weight : 1;
    return [createEquation(row.text, row.enabled !== false, weight)];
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
