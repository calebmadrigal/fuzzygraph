import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeTileSettings, TILE_DEFAULTS, tileSamplePixel } from '../src/js/tiles.js';
import { compactShareConfig, GRAPH_DEFAULTS } from '../src/js/share_url.js';
import { normalizeEquations } from '../src/js/equations.js';

test('tile settings default to continuous and sanitize imported values', () => {
    assert.deepEqual(normalizeTileSettings(), TILE_DEFAULTS);
    assert.deepEqual(normalizeTileSettings({renderMode: 'bad', tileSize: 0, tileGap: 50,
        tileRotation: 725, tileOffsetX: '3.5', tileOffsetY: Infinity}), {
        ...TILE_DEFAULTS, tileSize: 1, tileGap: 1, tileRotation: 5, tileOffsetX: 3.5
    });
    assert.deepEqual(tileSamplePixel(7, 9, 100, 100, {renderMode: 'continuous'}), [7, 9]);
});

test('square tiles snap to the same center, including shifted and rotated grids', () => {
    const settings = {renderMode: 'square', tileSize: 20};
    assert.deepEqual(tileSamplePixel(41, 41, 100, 100, settings), [50, 50]);
    assert.deepEqual(tileSamplePixel(59, 59, 100, 100, settings), [50, 50]);
    assert.deepEqual(tileSamplePixel(60, 50, 100, 100, settings), [70, 50]);
    const shift = {...settings, tileOffsetX: 3, tileOffsetY: 4};
    assert.deepEqual(tileSamplePixel(53, 46, 100, 100, shift), [53, 46]);
    const rotate = {...settings, tileRotation: 45};
    assert.deepEqual(tileSamplePixel(63, 35, 100, 100, rotate), [64, 35]);
    assert.deepEqual(tileSamplePixel(61, 36, 100, 100, rotate), [64, 35]);
    // A partly visible tile with its center off the canvas samples the edge.
    assert.deepEqual(tileSamplePixel(1, 1, 100, 100, {...settings, tileSize: 40}), [10, 10]);
    assert.deepEqual(tileSamplePixel(1, 1, 100, 100, {...settings, tileSize: 60}), [0, 0]);
});

test('hex tiles use staggered centers on a regular triangular lattice', () => {
    const settings = {renderMode: 'hexagon', tileSize: 20};
    assert.deepEqual(tileSamplePixel(50, 50, 100, 100, settings), [50, 50]);
    assert.deepEqual(tileSamplePixel(52, 57, 100, 100, settings), [50, 50]);
    assert.deepEqual(tileSamplePixel(60, 33, 100, 100, settings), [60, 32]);
    assert.deepEqual(tileSamplePixel(40, 67, 100, 100, settings), [40, 67]);
    assert.deepEqual(tileSamplePixel(70, 50, 100, 100, settings), [70, 50]);
    const shifted = {...settings, tileOffsetX: -3, tileOffsetY: 7};
    assert.deepEqual(tileSamplePixel(47, 43, 100, 100, shifted), [47, 43]);
    const rotated = {...settings, tileRotation: 90};
    assert.deepEqual(tileSamplePixel(50, 30, 100, 100, rotated), [50, 30]);
});

test('gaps leave tile centers fixed and exclude the space between adjacent edges', () => {
    for (const renderMode of ['square', 'hexagon']) {
        const settings = {renderMode, tileSize: 20, tileGap: 4};
        assert.deepEqual(tileSamplePixel(57, 50, 100, 100, settings), [50, 50]);
        for (const x of [58, 59, 60, 61]) {
            assert.equal(tileSamplePixel(x, 50, 100, 100, settings), null);
        }
        assert.deepEqual(tileSamplePixel(62, 50, 100, 100, settings), [70, 50]);
        assert.equal(tileSamplePixel(50, 50, 100, 100, {...settings, tileGap: 20}), null);
        assert.equal(normalizeTileSettings({...settings, tileGap: -1}).tileGap, 0);
    }
    const hex = {renderMode: 'hexagon', tileSize: 20, tileGap: 4};
    assert.deepEqual(tileSamplePixel(50, 58, 100, 100, hex), [50, 50]);
    assert.equal(tileSamplePixel(50, 59, 100, 100, hex), null);
    assert.equal(tileSamplePixel(50, 59, 100, 100, {...hex, tileRotation: 90}), null);
});

test('share URLs retain non-default tile appearance and omit default controls', () => {
    const equations = normalizeEquations('y=x');
    const appearance = {renderMode: 'hexagon', tileSize: 32, tileGap: 4,
        tileRotation: 15, tileOffsetX: 7, tileOffsetY: -3};
    assert.deepEqual(compactShareConfig({...GRAPH_DEFAULTS, equations}), {equations: [{text: 'y=x'}]});
    assert.deepEqual(compactShareConfig({...GRAPH_DEFAULTS, equations, ...appearance}),
        {...appearance, equations: [{text: 'y=x'}]});
});
