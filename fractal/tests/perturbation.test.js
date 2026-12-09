import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeReferences, REFERENCE_ROWS, REFERENCE_WIDTH } from '../src/js/perturbation.js';
import { defaultProject } from '../src/js/settings.js';

function sample(orbit, index) {
    const offset = index * 4;
    return [orbit.data[offset] + orbit.data[offset + 2], orbit.data[offset + 1] + orbit.data[offset + 3]];
}

test('Mandelbrot references start at zero and preserve the center below float32 precision', () => {
    const state = { ...defaultProject().settings, centerX: -0.743643887037151, centerY: 0.13182590420533, iterations: 3 };
    const [orbit] = makeReferences(state);
    assert.equal(orbit.count, 4);
    assert.deepEqual(sample(orbit, 0), [0, 0]);
    const [real, imaginary] = sample(orbit, 1);
    assert.notEqual(orbit.data[4], state.centerX);
    assert.ok(Math.abs(real - state.centerX) < 2e-15);
    assert.ok(Math.abs(imaginary - state.centerY) < 2e-15);
    const [nextReal, nextImaginary] = sample(orbit, 2);
    assert.ok(Math.abs(nextReal - (real * real - imaginary * imaginary + real)) < 2e-15);
    assert.ok(Math.abs(nextImaginary - (2 * real * imaginary + imaginary)) < 2e-15);
});

test('Julia includes a zero-seeded reference after an early escape at the camera', () => {
    const state = { ...defaultProject().settings, preset: 'julia', centerX: 3.5, centerY: 0.125,
        juliaR: -0.75, juliaC: 0.125, iterations: 4096 };
    const [camera, critical] = makeReferences(state);
    assert.deepEqual(sample(camera, 0), [3.5, 0.125]);
    assert.ok(camera.count < state.iterations + 1);
    assert.ok(camera.count >= 2);
    assert.deepEqual(sample(critical, 0), [0, 0]);
    assert.deepEqual(sample(critical, 1), [-0.75, 0.125]);
    assert.equal(camera.data.length, camera.rows * REFERENCE_WIDTH * 4);
    assert.ok(critical.rows <= REFERENCE_ROWS);
});
