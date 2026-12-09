import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineEquationValues, normalizeEquations, smoothEquationField } from '../src/js/equations.js';
import { animationPeriod, animationValue, createParameter, groupEquations } from '../src/js/equation_parameters.js';
import { CYMATICS_WAVEFORMS, cymatics_equation_generator } from '../src/js/cymatics.js';
import { compileEquationToGLSL } from '../src/js/equation_glsl.js';
import { calculateEquationsForWindow, parseEquationString } from '../src/js/fuzzygraph_glsl.js';

const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} differs from ${expected}`);

test('old single equations and new weighted lists normalize to editable rows', () => {
    assert.deepEqual(normalizeEquations('y=x^2'), [{ text: 'y=x^2', enabled: true, weight: 1, smoothing: 0, rotationDegrees: 0 }]);
    assert.deepEqual(normalizeEquations([{ text: 'y=x', enabled: false, weight: 0.25, smoothing: 75, rotationDegrees: -22.5 }, 'x=1']), [
        { text: 'y=x', enabled: false, weight: 0.25, smoothing: 75, rotationDegrees: -22.5 },
        { text: 'x=1', enabled: true, weight: 1, smoothing: 0, rotationDegrees: 0 },
    ]);
    assert.equal(normalizeEquations([{ text: 'x=0', weight: 0 }])[0].weight, 0);
    assert.equal(normalizeEquations([{ text: 'x=0', rotationDegrees: NaN }])[0].rotationDegrees, 0);
    assert.deepEqual(normalizeEquations([]), [{ text: '', enabled: true, weight: 1, smoothing: 0, rotationDegrees: 0 }]);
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

test('smoothing blends adjacent pixels without wrapping around the image or spreading undefined values', () => {
    const input = new Float32Array([0, 8, NaN, 0]);
    assert.equal(smoothEquationField(input, 2, 2, 0), input);
    assert.deepEqual([...smoothEquationField(input, 2, 2, 100)], [1, 6, NaN, 1]);
});

test('smoothing runs on each equation before combining its value', () => {
    const bounds = { xMin: -0.5, xMax: 2.5, yMin: -0.5, yMax: 0.5 };
    const first = { func: parseEquationString('x=0'), weight: 1, smoothing: 100 };
    const second = { func: parseEquationString('x=1'), weight: 2, smoothing: 0 };
    const unsmoothed = calculateEquationsForWindow([{ ...first, smoothing: 0 }, second], 'addition', bounds, 3, 1);
    const smoothed = calculateEquationsForWindow([first, second], 'addition', bounds, 3, 1);
    assert.deepEqual([...unsmoothed.pixelValues], [2, 1, 4]);
    assert.deepEqual([...smoothed.pixelValues], [2.125, 1, 3.875]);
});

test('equation parameters support compact coefficients and typed names without shadowing coordinates or constants', () => {
    const values = new Map([['a', 2], ['offset', 1]]);
    const equation = parseEquationString('y = ax^2 + offset + sin(pi)', values);
    assert.deepEqual(equation._parameterNames, ['a', 'offset']);
    closeTo(equation(3, 20), 1);
    values.set('a', 3);
    closeTo(equation(3, 20), 8);

    const polar = parseEquationString('r = gain * cos(t) + x + y + e');
    assert.deepEqual(polar._parameterNames, ['gain']);
    assert.equal(polar._isPolar, true);
    assert.deepEqual(parseEquationString('y = sin(x) + pi')._parameterNames, []);

    const uniforms = new Map([['a', 'uCoefficient'], ['offset', 'uOffset']]);
    const shader = compileEquationToGLSL(equation._source, uniforms);
    assert.match(shader.statements, /uCoefficient/);
    assert.match(shader.statements, /uOffset/);
});

test('step playback visits both bounds and returns differently in each mode', () => {
    const sequence = mode => {
        const track = { min: -2, max: 4, steps: 3, mode };
        return Array.from({ length: 8 }, (_, step) => animationValue(track, step % animationPeriod(track)));
    };
    sequence('repeat').forEach((value, index) => closeTo(value, [-2, 0, 2, 4, -2, 0, 2, 4][index]));
    sequence('reverse-repeat').forEach((value, index) => closeTo(value, [4, 2, 0, -2, 4, 2, 0, -2][index]));
    sequence('ping-pong').forEach((value, index) => closeTo(value, [-2, 0, 2, 4, 2, 0, -2, 0][index]));
});

test('saved parameter ranges, modes, and values restore with defaults for invalid settings', () => {
    const saved = { name: 'a', value: 1.25, min: -2, max: 6, mode: 'repeat', playing: true, progress: 0.4 };
    const row = normalizeEquations([{ text: 'y=a*x', parameters: [saved] }])[0];
    assert.deepEqual(row.parameters, [saved]);
    assert.deepEqual(createParameter('a', row.parameters[0]), { name: 'a', value: 1.25, min: -2, max: 6, mode: 'repeat', steps: 30, speed: 30, step: 12 });
    const reversed = createParameter('a', { ...saved, mode: 'reverse-repeat', step: 12 });
    assert.equal(reversed.mode, 'reverse-repeat');
    assert.equal(createParameter('a', { speed: 10 }).speed, 10);
    closeTo(animationValue(reversed, reversed.step), 2.8);
    assert.deepEqual(createParameter('b', { min: 10, max: 0 }), { name: 'b', value: 1, min: -5, max: 5, mode: 'ping-pong', steps: 30, speed: 30, step: null });
});

test('video plans use the longest selected track at the chosen frame rate', async () => {
    const { video_plan } = await import('../src/js/video.js');
    const tracks = [
        { steps: 15, speed: 10, mode: 'ping-pong' },
        { steps: 39, speed: 10, mode: 'reverse-repeat' }
    ];
    assert.equal(video_plan(tracks, { width: 1280, height: 720, fps: 30, cycles: 2 }).totalFrames, 240);
    assert.throws(() => video_plan([], { width: 1280, height: 720, fps: 30, cycles: 1 }), /Add an animation/);
});

test('shared variables group non-adjacent equations transitively in equation order', () => {
    assert.deepEqual(groupEquations([['p'], [], ['q', 'p'], ['q'], ['r'], ['r']]), [[0, 2, 3], [1], [4, 5]]);
});

test('Cymatics keeps amplitude, frequency, and phase variables linked to other equations', () => {
    const values = new Map([['amplitude', 2], ['frequency', 0.25], ['p', 0]]);
    for (const waveform of ['sine', 'sinc']) {
        const source = cymatics_equation_generator(1, 0, 'amplitude', 'frequency', 'p', '+', 0, waveform);
        const wave = parseEquationString(source, values);
        const shared = parseEquationString('y=p', values);
        assert.deepEqual(wave._parameterNames, ['amplitude', 'frequency', 'p']);
        values.set('p', 0);
        const first = wave(0.5, 0);
        closeTo(shared(0, 0), 0);
        values.set('p', Math.PI / 4);
        assert.ok(Math.abs(wave(0.5, 0) - first) > 0.1);
        closeTo(shared(0, 0), Math.PI / 4);
    }
});

test('new Cymatics waveforms match the phase convention and compile to GLSL', () => {
    assert.deepEqual(CYMATICS_WAVEFORMS, ['sinc', 'sine', 'square', 'sawtooth', 'triangle']);
    const samples = new Map([
        ['square', [[0, 2], [-Math.PI / 2, -2], [Math.PI / 4, 2]]],
        ['sawtooth', [[0, 0], [-3 * Math.PI / 2, 1], [Math.PI / 2, 1], [Math.PI, -2]]],
        ['triangle', [[0, 0], [-Math.PI / 2, -2], [Math.PI / 4, 1], [Math.PI / 2, 2]]]
    ]);
    const values = new Map([['amplitude', 2], ['frequency', 1], ['phase', 0]]);
    const uniforms = new Map([['amplitude', 'uAmplitude'], ['frequency', 'uFrequency'], ['phase', 'uPhase']]);
    for (const [waveform, points] of samples) {
        const source = cymatics_equation_generator(1, 0, 'amplitude', 'frequency', 'phase', '+', 0, waveform);
        const fn = parseEquationString(source.replace(/= 0$/, '= 3'), values);
        assert.deepEqual(fn._parameterNames, ['amplitude', 'frequency', 'phase']);
        for (const [phase, wave] of points) {
            values.set('phase', phase);
            closeTo(fn(0, 0), 3 - wave);
        }
        assert.match(compileEquationToGLSL(source, uniforms).statements, /uPhase/);
    }
});
