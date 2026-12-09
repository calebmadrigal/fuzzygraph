import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineEquationValues, normalizeEquations } from '../src/js/equations.js';
import { calculateEquationsForWindow, parseEquationString } from '../src/js/fuzzygraph_glsl.js';

const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} differs from ${expected}`);

test('old single equations and new weighted lists normalize to editable rows', () => {
    assert.deepEqual(normalizeEquations('y=x^2'), [{ text: 'y=x^2', enabled: true, weight: 1 }]);
    assert.deepEqual(normalizeEquations([{ text: 'y=x', enabled: false, weight: 0.25 }, 'x=1']), [
        { text: 'y=x', enabled: false, weight: 0.25 },
        { text: 'x=1', enabled: true, weight: 1 },
    ]);
    assert.equal(normalizeEquations([{ text: 'x=0', weight: 0 }])[0].weight, 0);
    assert.deepEqual(normalizeEquations([]), [{ text: '', enabled: true, weight: 1 }]);
});

test('equation combinations apply positive weights and preserve their zeros', () => {
    closeTo(combineEquationValues([2, 3], [2, 1], 'multiply'), 12);
    closeTo(combineEquationValues([2, 3], [2, 1], 'overlay'), 3);
    closeTo(combineEquationValues([2, 3], [2, 1], 'intersection'), 4);
    closeTo(combineEquationValues([2, 3], [2, 1], 'addition'), 7);
    assert.equal(combineEquationValues([10, 0], [2, 0.5], 'multiply'), 0);
    assert.equal(combineEquationValues([10, 0], [2, 0.5], 'intersection'), 20);
});

test('the CPU evaluator combines two equations at the same pixel centers', () => {
    const equations = ['y=x^2', 'y=x'].map(text => ({ func: parseEquationString(text), weight: 1 }));
    const bounds = { xMin: -0.5, xMax: 1.5, yMin: 0.5, yMax: 1.5 };
    // Samples are (0, 1) and (1, 1). Only the latter satisfies both equations.
    for (const [mode, expected] of [['multiply', 1], ['overlay', 1], ['intersection', 1], ['addition', 2]]) {
        const { pixelValues } = calculateEquationsForWindow(equations, mode, bounds, 2, 1);
        closeTo(pixelValues[0], expected);
        assert.equal(pixelValues[1], 0);
    }
});

test('zero-weight equations are excluded in every combine mode', () => {
    const included = { func: parseEquationString('y=0'), weight: 1 };
    const excluded = { func: parseEquationString('x=0'), weight: 0 };
    const bounds = { xMin: -0.5, xMax: 0.5, yMin: 0.5, yMax: 1.5 };
    for (const mode of ['multiply', 'overlay', 'intersection', 'addition']) {
        const { pixelValues } = calculateEquationsForWindow([included, excluded], mode, bounds, 1, 1);
        closeTo(pixelValues[0], 1);
        assert.equal(calculateEquationsForWindow([excluded], mode, bounds, 1, 1).pixelValues.length, 0);
    }
});
