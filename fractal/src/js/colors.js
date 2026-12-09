import { getMatplotlibColormap } from './ga_color.js';

// Sample the same palette and HSL adjustments used by Cymatics.art.
export function createColorTable(settings) {
    const { colorMap, reverseColor, invertColor, hueShiftDegrees, saturationPercent, luminosityPercent } = settings;
    const sample = getMatplotlibColormap(0, 255, colorMap, reverseColor, invertColor, 1, 0, 1,
        hueShiftDegrees, saturationPercent, luminosityPercent);
    const table = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
        table.set([...sample(i), 255], i * 4);
    }
    return table;
}

export function colorRange(state, [visibleMin, visibleMax]) {
    const sampled = Number.isFinite(visibleMin);
    const low = state.minOverrideEnabled ? state.minOverride : sampled ? visibleMin : 0;
    const high = state.maxOverrideEnabled ? state.maxOverride : sampled ? visibleMax : state.iterations;
    if (!state.minOverrideEnabled && state.maxOverrideEnabled && low >= high) return [high - 0.001, high];
    return [low, Math.max(low + 0.001, high)];
}

export function paletteIndex(value, [low, high], state) {
    const fraction = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return Math.round(state.colorStart + fraction * (256 * state.colorCycles - 1)) % 256;
}

export function backgroundRGB(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}
