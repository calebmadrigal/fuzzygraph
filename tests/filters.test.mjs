import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeFilters, ditherThresholds, FILTER_DEFAULTS, importedRenderMode, normalizeFilterSettings } from '../src/js/filters.js';
import { compactShareConfig, GRAPH_DEFAULTS } from '../src/js/share_url.js';
import { normalizeEquations } from '../src/js/equations.js';

test('filter settings round-trip in compact shares and default to an unfiltered graph', () => {
    const equations = normalizeEquations('y=x');
    assert.deepEqual(normalizeFilterSettings(), FILTER_DEFAULTS);
    assert.deepEqual(compactShareConfig({...GRAPH_DEFAULTS, equations}), {equations: [{text: 'y=x'}]});
    for (const ditherMode of ['blue-noise', 'ordered']) {
        const filters = {grainAmount: 42.5, grainSize: 3, ditherMode, ditherSize: 6, ditherLevels: 8, ditherStrength: 25};
        const share = compactShareConfig({...GRAPH_DEFAULTS, equations, ...filters});
        assert.deepEqual(normalizeFilterSettings(Object.fromEntries(new URLSearchParams(share))), filters);
    }
    assert.deepEqual(normalizeFilterSettings({
        grainAmount: -1, grainSize: Infinity, ditherMode: 'invalid', ditherSize: 32, ditherLevels: 1, ditherStrength: 125
    }), {...FILTER_DEFAULTS, grainAmount: 0, ditherSize: 16, ditherLevels: 2});
});

test('Dither and Grain are exclusive render modes with continuous sampling', () => {
    const settings = {grainAmount: 40, ditherStrength: 60};
    assert.equal(activeFilters({...settings, renderMode: 'dither'}).ditherMode, 'ordered');
    assert.equal(activeFilters({...settings, renderMode: 'dither'}).grainAmount, 0);
    assert.equal(activeFilters({...settings, renderMode: 'grain'}).grainAmount, 40);
    assert.equal(activeFilters({...settings, renderMode: 'grain'}).ditherMode, 'off');
    for (const renderMode of ['continuous', 'triangle', 'square', 'hexagon']) {
        const filters = activeFilters({...settings, renderMode});
        assert.equal(filters.grainAmount, 0);
        assert.equal(filters.ditherMode, 'off');
    }
    const equations = normalizeEquations('y=x');
    for (const renderMode of ['dither', 'grain']) {
        const config = compactShareConfig({...GRAPH_DEFAULTS, equations, renderMode});
        assert.deepEqual(config, {renderMode, equations: [{text: 'y=x'}]});
        assert.equal(importedRenderMode(config), renderMode);
    }
    assert.equal(importedRenderMode({ditherMode: 'ordered'}), 'dither');
    assert.equal(importedRenderMode({grainAmount: 40}), 'grain');
    assert.equal(importedRenderMode({renderMode: 'continuous', grainAmount: 40}), 'continuous');
    const legacy = {ditherMode: 'blue-noise'};
    assert.equal(activeFilters({...legacy, renderMode: importedRenderMode(legacy)}).ditherMode, 'blue-noise');
});

test('screen-space thresholds are deterministic, balanced and ordered dithering repeats every eight pixels', () => {
    const data = ditherThresholds();
    assert.equal(data.length, 64 * 64 * 2);
    assert.deepEqual(data, ditherThresholds());
    const blueCounts = new Uint16Array(256);
    const ordered = new Set();
    for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
            const index = 2 * (y * 64 + x);
            blueCounts[data[index]]++;
            ordered.add(data[index + 1]);
            assert.equal(data[index + 1], data[2 * ((y % 8) * 64 + x % 8) + 1]);
        }
    }
    assert.ok(blueCounts.every(count => count === 16));
    assert.equal(ordered.size, 64);
});
