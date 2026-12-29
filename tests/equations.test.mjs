import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineEquationValues, equationSmoothingExponent, normalizeEquations, RESIDUAL_LIMIT } from '../src/js/equations.js';
import { animationPeriod, animationValue, createParameter, groupEquations } from '../src/js/equation_parameters.js';
import { CYMATICS_WAVEFORMS, cymatics_equation_generator } from '../src/js/cymatics.js';
import { compileEquationToGLSL } from '../src/js/equation_glsl.js';
import { resolveEquationShortcut } from '../src/js/equation_shortcuts.js';
import { fractalCall, fractalState, fractalView, parseFractalRow } from '../src/js/fractal_rows.js';
import { flightState, newFlight, nextFlightCamera, normalizeFlight, recordFlightFrame } from '../src/js/zoom_flight.js';
import { calculateEquationsForWindow, parseEquationString } from '../src/js/fuzzygraph_glsl.js';
import { COLOR_TABLE_SIZE, getGraphColormap, wrapColorStart } from '../src/js/ga_color.js';
import { compactShareConfig, GRAPH_DEFAULTS } from '../src/js/share_url.js';

const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} differs from ${expected}`);

test('share settings keep equations, omit defaults and unused fractal options, and shorten explicit overrides', () => {
    const equations = normalizeEquations(['y=x', 'y=x^2']);
    const config = { ...GRAPH_DEFAULTS, equations, animations: [], max_iterations: 200, threshold: 5, version: '5' };
    assert.deepEqual(compactShareConfig(config), { equations: [{ text: 'y=x' }, { text: 'y=x^2' }] });
    const compact = compactShareConfig({ ...config, minOverride: '0.0000018096930034516845', maxOverride: '3.667048931121826',
        reverseColor: false, xCenter: 1.234567, yCenter: -0.000009 });
    assert.deepEqual(compact, { equations: [{ text: 'y=x' }, { text: 'y=x^2' }],
        minOverride: 0, maxOverride: 3.67, reverseColor: false, xCenter: 1.23 });
});

test('share settings retain exact fractal camera and Julia inputs while pruning overridden legacy options', () => {
    const text = 'julia(max_iterations=80, c_re=p)';
    const p = { name: 'p', min: -0.74999999999998, max: -0.74999999999995, value: -0.74999999999996 };
    const pose = { xCenter: -0.743643887037151, yCenter: 0.13182590420533, zoom: 800000000.2345678, rotationDegrees: 0.00123456789 };
    const config = { ...GRAPH_DEFAULTS, ...pose, threshold: 4, max_iterations: 200, juliaCReal: -0.72, juliaCImag: 0.000000000123456789,
        equations: normalizeEquations([{ text, parameters: [createParameter('p', p)] }]) };
    const compact = compactShareConfig(config, { fractals: [parseFractalRow(text)] });
    assert.deepEqual(compact, { ...pose, threshold: 4, juliaCImag: config.juliaCImag, equations: [{ text, parameters: [p] }] });
    const explicit = 'julia(iterations=80, julia_r=-0.743643887037151, julia_c=0.000000000123456789)';
    const explicitConfig = compactShareConfig({ ...config, equations: normalizeEquations(explicit) }, { fractals: [parseFractalRow(explicit)] });
    assert.deepEqual(explicitConfig, { ...pose, equations: [{ text: explicit }] });
});

test('compact animations restore their values and retain narrow ranges', () => {
    const p = createParameter('p', { min: 0.1231, max: 0.1232, value: 0.12315 });
    const q = createParameter('q');
    const animation = { key: 'colorStart', ...createParameter('Color start', {}, { min: 0, max: 256, value: 0, integer: true }) };
    const config = { ...GRAPH_DEFAULTS, equations: normalizeEquations([{ text: 'y=p*x+q', parameters: [p, q] }]), animations: [animation] };
    const compact = compactShareConfig(config, { settingDefinitions: new Map([['colorStart', { min: 0, max: 256 }]]) });
    assert.deepEqual(compact.animations, [{ key: 'colorStart' }]);
    assert.deepEqual(compact.equations[0].parameters[1], { name: 'q', mode: 'ping-pong-sine' });
    for (const [index, track] of [p, q].entries()) assert.deepEqual(createParameter(track.name, compact.equations[0].parameters[index]), track);
});

test('share settings preserve the value and direction of playing tracks', () => {
    const a = { ...createParameter('a', { min: -1.002345, max: 1.004321, mode: 'ping-pong-sine', steps: 60, speed: 60 }), playing: true, step: 80 };
    a.value = animationValue(a, a.step);
    const b = createParameter('b', { value: 2.25 });
    const color = { ...createParameter('Color start', { min: 0, max: 256, value: 42, mode: 'repeat' }), key: 'colorStart', playing: true, step: 5 };
    const config = { ...GRAPH_DEFAULTS, colorStart: 42, equations: normalizeEquations([{ text: 'y=a*x+b', parameters: [a, b] }]), animations: [color] };
    const compact = compactShareConfig(config, { settingDefinitions: new Map([['colorStart', { min: 0, max: 256 }]]) });
    assert.deepEqual(compact, {
        equations: [{ text: 'y=a*x+b', parameters: [
            { name: 'a', min: a.min, max: a.max, playing: true, value: a.value, step: 80, mode: 'ping-pong-sine', steps: 60, speed: 60 },
            { name: 'b', value: 2.25 }
        ] }],
        animations: [{ key: 'colorStart', playing: true, value: 42, step: 5, mode: 'repeat' }]
    });
    const restored = createParameter('a', compact.equations[0].parameters[0]);
    assert.equal(restored.value, a.value);
    assert.equal(restored.step, 80);
    assert.ok(animationValue(restored, restored.step + 1) < restored.value);
    const outgoing = createParameter('a', { ...compact.equations[0].parameters[0], step: 40 });
    assert.equal(outgoing.value, restored.value);
    assert.ok(animationValue(outgoing, outgoing.step + 1) > outgoing.value);
});

test('Color Start advances by one position in a 256-entry palette regardless of the source palette size', () => {
    for (const name of ['viridis', 'twilight', 'Accent']) {
        const ramp = offset => getGraphColormap(name, false, false, 1, offset);
        for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
            assert.deepEqual(ramp(256)(fraction), ramp(0)(fraction));
            assert.deepEqual(ramp(512)(fraction), ramp(0)(fraction));
        }
        assert.deepEqual(ramp(1)(0), ramp(0)(1 / 255));
        assert.deepEqual(ramp(-1)(0), ramp(0)(1));
    }
});

test('a standalone zero resolves to a JavaScript rendering function', () => {
    const source = resolveEquationShortcut(' 0 ');
    const fn = parseEquationString(source);
    assert.equal(fn?._isJsFunction, true);
    assert.match(source, /In the beginning.*and the Art was God\./);
    assert.equal(resolveEquationShortcut('0 = y'), '0 = y');
    assert.equal(resolveEquationShortcut('0.0'), '0.0');
    assert.equal(resolveEquationShortcut(source), source);
});

test('the GPU compiler supports real rounding with optional decimal places', () => {
    assert.match(compileEquationToGLSL('y = ceil(x)').statements, /ceil\(x\)/);
    assert.match(compileEquationToGLSL('y = floor(x)').statements, /floor\(x\)/);
    assert.match(compileEquationToGLSL('y = round(x)').statements, /fgRound\(x\)/);
    assert.match(compileEquationToGLSL('y = round(x, 2)').statements, /x \* 100\.0/);
    assert.match(compileEquationToGLSL('y = ceil(x, n)', new Map([['n', 'uDigits']])).statements, /fgDecimalScale\(uDigits\)/);
    assert.throws(() => compileEquationToGLSL('y = floor(x, 16)'), /integer from 0 to 15/);
});

test('the GPU compiler supports real and complex hyperbolic sine and cosine', () => {
    const real = compileEquationToGLSL('y = sinh(x) + cosh(x)');
    assert.match(real.statements, /sinh\(x\)/);
    assert.match(real.statements, /cosh\(x\)/);
    const complex = compileEquationToGLSL('y = re(sinh(x + i)) + im(cosh(x + i))');
    assert.match(complex.statements, /fgSinh\(/);
    assert.match(complex.statements, /fgCosh\(/);
});

test('infix modulus uses the same shader as mod(), including a zero or animated divisor', () => {
    const uniforms = new Map([['n', 'uDivisor']]);
    const compiled = compileEquationToGLSL('y = mod(x, n)', uniforms);
    assert.deepEqual(compileEquationToGLSL('y = x % n', uniforms), compiled);
    assert.deepEqual(compileEquationToGLSL('y = x mod n', uniforms), compiled);
    assert.match(compiled.statements, /uDivisor == 0\.0 \? x : mod\(x, uDivisor\)/);
    assert.deepEqual(compileEquationToGLSL('y = x % (-2)'), compileEquationToGLSL('y = mod(x, -2)'));
    assert.deepEqual(compileEquationToGLSL('y = 50%'), compileEquationToGLSL('y = 0.5'));
});

test('Color Start animations use integer values and omit matching endpoints when repeating full turns', () => {
    const defaults = { min: 0, max: COLOR_TABLE_SIZE, value: 0, integer: true, period: COLOR_TABLE_SIZE };
    const sequence = track => Array.from({ length: animationPeriod(track) }, (_, step) => wrapColorStart(animationValue(track, step)));
    const forward = createParameter('Color start', { min: 0.2, max: 256.2, value: 10.6, steps: 4, mode: 'repeat' }, defaults);
    assert.deepEqual([forward.min, forward.max, forward.value], [0, 256, 11]);
    assert.deepEqual(sequence(forward), [0, 64, 128, 192]);
    assert.deepEqual(sequence({ ...forward, mode: 'reverse-repeat' }), [0, 192, 128, 64]);
    assert.deepEqual(sequence({ ...forward, max: 512 }), [0, 128, 0, 128]);
    assert.equal(animationValue({ ...forward, steps: 30 }, 1), 9);
    assert.equal(animationValue({ ...forward, max: 255 }, 4), 255);
    assert.equal(animationPeriod({ ...forward, max: 255 }), 5);
    assert.equal(animationPeriod({ ...forward, mode: 'ping-pong' }), 8);
});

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

test('smoothing flattens or steepens residuals and preserves equation roots', () => {
    for (const [smoothing, expected] of [[-50, 0.0625], [0, 0.25], [50, 0.5]]) {
        const exponents = [equationSmoothingExponent(smoothing)];
        assert.equal(combineEquationValues([0.25], [1], 'addition', exponents), expected);
        assert.equal(combineEquationValues([0], [1], 'multiply', exponents), 0);
        assert.equal(combineEquationValues([NaN], [1], 'addition', exponents), RESIDUAL_LIMIT);
    }
    assert.equal(normalizeEquations([{ text: 'x=0', smoothing: -50 }])[0].smoothing, -50);
});

test('smoothing runs on each equation before combining its value', () => {
    const bounds = { xMin: -0.5, xMax: 2.5, yMin: -0.5, yMax: 0.5 };
    const first = { func: parseEquationString('x=0'), weight: 1, smoothing: 50 };
    const second = { func: parseEquationString('x=1'), weight: 2, smoothing: 0 };
    const unsmoothed = calculateEquationsForWindow([{ ...first, smoothing: 0 }, second], 'addition', bounds, 3, 1);
    const smoothed = calculateEquationsForWindow([first, second], 'addition', bounds, 3, 1);
    assert.deepEqual([...unsmoothed.pixelValues], [2, 1, 4]);
    assert.deepEqual([...smoothed.pixelValues.slice(0, 2)], [2, 1]);
    closeTo(smoothed.pixelValues[2], Math.sqrt(2) + 2);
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

test('Ping Pong Sine eases into and out of both bounds over a full round trip', () => {
    const track = createParameter('a', { min: 0, max: 8, mode: 'ping-pong-sine', steps: 4, playing: true, step: 13 });
    assert.equal(track.mode, 'ping-pong-sine');
    assert.equal(animationPeriod(track), 8);
    assert.equal(track.step, 5);
    const nearMin = 4 - 2 * Math.SQRT2;
    const nearMax = 4 + 2 * Math.SQRT2;
    const sequence = [0, nearMin, 4, nearMax, 8, nearMax, 4, nearMin];
    sequence.forEach((expected, step) => closeTo(animationValue(track, step), expected));
    assert.equal(animationValue({ ...track, integer: true }, 1), 1);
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
    assert.deepEqual(createParameter('b', { min: 10, max: Infinity }), { name: 'b', value: 1, min: -5, max: 5, mode: 'ping-pong', steps: 30, speed: 30, step: null });
});

test('animation endpoints can descend or match and survive sharing', () => {
    const descending = createParameter('a', { min: -0.8, max: -0.9, value: -0.85, steps: 2, mode: 'repeat' });
    [-0.8, -0.85, -0.9].forEach((expected, step) => closeTo(animationValue(descending, step), expected));
    assert.equal(animationValue({ ...descending, mode: 'reverse-repeat' }, 0), -0.9);
    assert.equal(animationValue({ ...descending, mode: 'reverse-repeat' }, 2), -0.8);
    const fixed = createParameter('b', { min: -0.95, max: -0.95, value: -0.85, steps: 2, mode: 'repeat' });
    assert.deepEqual([0, 1, 2].map(step => animationValue(fixed, step)), [-0.95, -0.95, -0.95]);

    const equations = normalizeEquations([{ text: 'y=a*x+b', parameters: [descending, fixed] }]);
    const { equations: [shared] } = compactShareConfig({ ...GRAPH_DEFAULTS, equations });
    assert.deepEqual(shared.parameters.map(({ name, ...saved }) => createParameter(name, saved)), [descending, fixed]);
});

test('video plans repeat the shortest shared loop at the chosen frame rate', async () => {
    const { video_plan } = await import('../src/js/video.js');
    const tracks = [
        { steps: 15, speed: 10, mode: 'ping-pong' },
        { steps: 39, speed: 10, mode: 'reverse-repeat' }
    ];
    assert.equal(video_plan(tracks, { width: 1280, height: 720, fps: 30, cycles: 2 }).totalFrames, 720);
    assert.equal(video_plan([{ steps: 4, speed: 8, mode: 'ping-pong-sine' }], { width: 1280, height: 720, fps: 30, cycles: 1 }).totalFrames, 30);
    assert.throws(() => video_plan([], { width: 1280, height: 720, fps: 30, cycles: 1 }), /Add an animation/);
});

test('shared video loops align playback modes, speeds and whole frames', async () => {
    const { video_plan } = await import('../src/js/video.js');
    const options = { width: 1280, height: 720, fps: 30, cycles: 1 };
    const tracks = [
        { steps: 60, speed: 30, mode: 'ping-pong-sine' },
        { steps: 40, speed: 30, mode: 'ping-pong' }
    ];
    assert.equal(video_plan(tracks, options).duration, 8);
    assert.equal(video_plan([
        { steps: 9, speed: 2.5, mode: 'repeat' },
        { steps: 15, speed: 5, mode: 'ping-pong' }
    ], options).duration, 12);
    const palette = { min: 0, max: 256, period: 256, steps: 4, speed: 12, mode: 'repeat' };
    assert.equal(video_plan([palette, { ...palette, steps: 6 }], { ...options, fps: 25 }).totalFrames, 25);
    assert.throws(() => video_plan([
        { steps: 60, speed: 30, mode: 'repeat' },
        { steps: 40, speed: 30, mode: 'repeat' }
    ], { ...options, fps: 1 }), /shortest shared loop exceeds five minutes/);
});

test('video animations retain their individual playback phases and directions', async () => {
    const { video_animation_value } = await import('../src/js/video.js');
    const base = { min: -2, max: 2, steps: 4, speed: 4 };
    const outward = { ...base, mode: 'ping-pong', step: 1, value: -1 };
    const returning = { ...base, mode: 'ping-pong', step: 7, value: -1 };
    const frames = track => Array.from({ length: 9 }, (_, frame) => video_animation_value(track, frame, 8));
    assert.deepEqual(frames(outward), [-1, -1, 0, 0, 1, 1, 2, 2, 1]);
    assert.deepEqual(frames(returning), [-1, -1, -2, -2, -1, -1, 0, 0, 1]);

    const repeat = { ...base, mode: 'repeat', step: 3, value: 1 };
    assert.deepEqual(frames(repeat), [1, 1, 2, 2, -2, -2, -1, -1, 0]);
    const reverse = { ...base, mode: 'reverse-repeat', step: 3, value: -1 };
    assert.deepEqual(frames(reverse), [-1, -1, -2, -2, 2, 2, 1, 1, 0]);

    const eased = { ...base, mode: 'ping-pong-sine', step: 5 };
    eased.value = animationValue(eased, eased.step);
    for (let frame = 0; frame < 16; frame++) {
        const expectedStep = (eased.step + Math.floor(frame / 2)) % animationPeriod(eased);
        closeTo(video_animation_value(eased, frame, 8), animationValue(eased, expectedStep));
    }

    const scrubbed = { ...outward, value: -0.9 };
    assert.deepEqual(frames(scrubbed).slice(0, 3), [-0.9, -0.9, 0]);
    const newTrack = { ...outward, step: null, value: 1 };
    assert.deepEqual(frames(newTrack).slice(0, 3), [-2, -2, -1]);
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

test('Cymatics can animate the resonator distance with the same variable as other equations', () => {
    const values = new Map([['d', 2]]);
    const uniforms = new Map([['d', 'uDistance']]);
    for (const waveform of CYMATICS_WAVEFORMS) {
        const source = cymatics_equation_generator(3, 'd', 2, 0.25, 0.4, '+', 0.37, waveform);
        const wave = parseEquationString(source, values);
        assert.deepEqual(wave._parameterNames, ['d']);
        assert.match(compileEquationToGLSL(source, uniforms).statements, /uDistance/);
        for (const distance of [0, 2, 4, -2]) {
            values.set('d', distance);
            const numericWave = parseEquationString(cymatics_equation_generator(3, distance, 2, 0.25, 0.4, '+', 0.37, waveform));
            closeTo(wave(0.5, 0.75), numericWave(0.5, 0.75));
        }
        assert.equal(
            cymatics_equation_generator(1, 'd', 2, 0.25, 0.4, '+', 0.37, waveform),
            cymatics_equation_generator(1, 0, 2, 0.25, 0.4, '+', 0.37, waveform)
        );
        assert.equal(
            cymatics_equation_generator(3, '2', 2, 0.25, 0.4, '+', 0.37, waveform),
            cymatics_equation_generator(3, 2, 2, 0.25, 0.4, '+', 0.37, waveform)
        );
    }
    const shared = parseEquationString('y=d', values);
    closeTo(shared(0, 0), 2);
    values.set('d', 4);
    closeTo(shared(0, 0), 4);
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

test('fractal calls accept legacy aliases and resolve shared variables in their orbit parameters', () => {
    const old = fractalState(parseFractalRow('julia(max_iterations=84, threshold=3, c_re=-0.75, c_im=0.125)'));
    assert.equal(old.iterations, 84);
    assert.equal(old.escapeRadius, 3);
    assert.equal(old.juliaR, -0.75);
    assert.equal(old.juliaC, 0.125);
    assert.equal(fractalState(parseFractalRow('julia')).juliaR, -0.796);
    const variables = new Map([['n', 300], ['p', -0.825]]);
    const text = fractalCall('julia', { iterations: 'n', maxIterations: 240, juliaR: 'p' }, 'conj(z)^2 + c');
    const row = parseFractalRow(text, variables);
    assert.deepEqual(row._parameterNames, ['n', 'p']);
    assert.equal(row.rule, 'conj(z)^2 + c');
    assert.equal(fractalState(row).iterations, 240);
    variables.set('n', 80);
    assert.equal(fractalState(row).iterations, 80);
    assert.equal(fractalState(row).juliaR, -0.825);
    assert.throws(() => parseFractalRow('julia(iterations=sin(x))'), /number or variable/);
});

test('deep fractal framing preserves pixel scale separately from the center', () => {
    const camera = { x: -2, y: 0, height: 6e-22 };
    assert.equal(camera.x - camera.height, camera.x + camera.height);
    const state = fractalState(parseFractalRow(fractalCall('mandelbrot')));
    const view = fractalView(state, camera, 0, 1024, 720);
    assert.ok(view.perturbation);
    assert.equal(view.centerX, -2);
    assert.equal(view.scale, camera.height / 720);
});

test('recorded Zoom Flight retains its starting pose, animated look, and deep camera path', async () => {
    const start = { xCenter: -2, yCenter: 0, rotationDegrees: 350, zoom: 1e12 };
    const project = { ...start, equations: [{ text: fractalCall('mandelbrot') }] };
    const take = newFlight(16 / 9, project);
    const lookup = new Map();
    recordFlightFrame(take, lookup, 0, start, { scene: 0, variables: [['p', 1]], colorStart: 3 });
    const next = nextFlightCamera(start, take.aspect, 6e-12, 2, 1, [0.8, 0.6], [0.5, 0.5]);
    recordFlightFrame(take, lookup, 1, { ...next, rotationDegrees: 10 }, { scene: 0, variables: [['p', 2]], colorStart: 16 });
    const restored = normalizeFlight(JSON.parse(JSON.stringify(take)));
    assert.deepEqual(flightState(restored, 0).camera, start);
    assert.deepEqual(flightState(restored, 1).look.variables, [['p', 2]]);
    const mid = flightState(restored, 0.5);
    assert.ok(Math.abs(mid.camera.zoom / 2e12 - 1) < 1e-12);
    assert.equal(mid.camera.rotationDegrees, 360);
    assert.ok(mid.camera.xCenter > start.xCenter);

    const { flight_video_plan } = await import('../src/js/video.js');
    const plan = flight_video_plan(1.01, { width: 1920, height: 1080, fps: 30 });
    assert.equal(plan.width, 1920);
    assert.equal(plan.height, 1080);
    assert.equal(plan.totalFrames, 32);
});
