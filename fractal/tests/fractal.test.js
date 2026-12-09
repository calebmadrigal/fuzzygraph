import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorRange } from '../src/js/colors.js';
import { compileRule } from '../src/js/equation.js';
import { enoughPrecision, makeOrbit } from '../src/js/render.js';
import { advanceTrack, defaultProject, effectiveSettings, newTrack, normalizeProject, scaleZoom, setProjectZoom, trackFinished, viewOffset } from '../src/js/settings.js';

test('presets use the correct seed and constant, and edited rules change the orbit', () => {
    const state = defaultProject().settings;
    const mandelbrot = makeOrbit({ ...state, fuzzyLevel: 0 });
    assert.equal(mandelbrot(0, 0), null);
    assert.equal(mandelbrot(2, 0), 1);
    const julia = makeOrbit({ ...state, preset: 'julia', juliaR: 0, juliaC: 0, fuzzyLevel: 0 });
    assert.equal(julia(0.1, 0), null);
    assert.equal(julia(1.5, 0), 1);
    assert.equal(makeOrbit({ ...state, rule: 'z_next = conj(z)^2 + c', fuzzyLevel: 0 })(2, 0), 1);
    assert.equal(makeOrbit({ ...state, rule: 'z + 10', fuzzyLevel: 0 })(0, 0), 0);
    assert.throws(() => compileRule('z + unknown'), /Unsupported symbol/);
    assert.throws(() => compileRule('z; 2'), /Unsupported AST/);
});

test('a 16-step cycle wraps together without duplicating the endpoint', () => {
    const project = defaultProject();
    project.timeline.tracks = [newTrack('colorStart'), newTrack('rotationDegrees')];
    for (let step = 0; step <= 18; step++) {
        for (const track of project.timeline.tracks) track.position = step;
        const state = effectiveSettings(project);
        assert.equal(state.colorStart, (step % 16) * 16);
        assert.equal(state.rotationDegrees, (step % 16) * 22.5);
    }
});

test('ping-pong and once reach their endpoints while camera changes compose with animation', () => {
    const project = defaultProject();
    const zoom = { ...newTrack('zoom'), behavior: 'pingpong', steps: 5 };
    const julia = { ...newTrack('juliaR'), behavior: 'once', from: 0, to: 1, steps: 5 };
    project.timeline.tracks = [zoom, julia];
    for (const track of project.timeline.tracks) advanceTrack(track, 2);
    project.camera = { x: 0.25, y: -0.5, scale: 3 };
    let state = effectiveSettings(normalizeProject(JSON.parse(JSON.stringify(project))));
    assert.equal(state.zoom, 600);
    assert.equal(state.centerX, -0.25);
    assert.equal(state.centerY, -0.5);
    assert.equal(state.juliaR, 0.5);
    for (const track of project.timeline.tracks) advanceTrack(track, 3);
    state = effectiveSettings(project);
    assert.equal(state.zoom, 300);
    assert.equal(state.juliaR, 1);
    assert.deepEqual(viewOffset(state, 3 / 2, 0.5, 0.5), [0, 0]);
});

test('maximum iterations caps the effective iteration budget', () => {
    const project = defaultProject();
    project.settings.maxIterations = 32;
    assert.equal(effectiveSettings(project).iterations, 32);
    project.settings.maxIterations = 200;
    assert.equal(effectiveSettings(project).iterations, 160);
});

test('track timing is independent, retains fractional progress and migrates old saves', () => {
    const project = defaultProject();
    const color = { ...newTrack('colorStart'), speed: 4 };
    const rotation = { ...newTrack('rotationDegrees'), steps: 8, speed: 8 };
    project.timeline.tracks = [color, rotation];
    advanceTrack(color, 0.625 * color.speed);
    advanceTrack(rotation, 0.625 * rotation.speed);
    assert.equal(effectiveSettings(project).colorStart, 32);
    assert.equal(effectiveSettings(project).rotationDegrees, 225);

    // Only the running track advances, including across a project round trip.
    advanceTrack(rotation, 0.375 * rotation.speed);
    const restored = normalizeProject(JSON.parse(JSON.stringify(project)));
    assert.equal(restored.timeline.tracks[0].position, 2.5);
    assert.equal(effectiveSettings(restored).rotationDegrees, 0);
    assert.equal(effectiveSettings(restored).colorStart, 32);

    const legacy = { ...project, version: 1, timeline: { tracks: [color, rotation], steps: 12, speed: 3, position: 17 } };
    for (const track of normalizeProject(legacy).timeline.tracks) {
        assert.equal(track.steps, 12);
        assert.equal(track.speed, 3);
        assert.equal(track.position, 5);
    }
    rotation.behavior = 'once';
    advanceTrack(rotation, 20);
    assert.equal(rotation.position, 7);
    assert.equal(trackFinished(rotation), true);
});

test('zoom precision depends on the pixel spacing and the color scale follows escape counts', () => {
    const state = defaultProject().settings;
    assert.equal(enoughPrecision(state, 1600, 900), true);
    const zoomed = { ...state, zoom: 2e6 };
    assert.equal(enoughPrecision(zoomed, 400, 225), true);
    assert.equal(enoughPrecision(zoomed, 2400, 1350), false);
    assert.deepEqual(colorRange(state, [235, 1200]), [235, 1200]);
    assert.deepEqual(colorRange({ ...state, minOverrideEnabled: true }, [235, 1200]), [0, 1200]);
    assert.deepEqual(colorRange({ ...state, maxOverrideEnabled: true, maxOverride: 1800 }, [235, 1200]), [235, 1800]);
});

test('track step count and speed support long and fast cycles', () => {
    const project = defaultProject();
    project.timeline.tracks = [{ ...newTrack('colorStart'), steps: 12000, speed: 240 }];
    const loaded = normalizeProject(project);
    assert.equal(loaded.timeline.tracks[0].steps, 12000);
    assert.equal(loaded.timeline.tracks[0].speed, 240);
    advanceTrack(loaded.timeline.tracks[0], 3000);
    assert.equal(effectiveSettings(loaded).colorStart, 64);
});


test('zoom beyond the old ceiling persists and remains controllable with animation', () => {
    const project = defaultProject();
    setProjectZoom(project, 1e24);
    assert.equal(effectiveSettings(normalizeProject(JSON.parse(JSON.stringify(project)))).zoom, 1e24);
    assert.equal(scaleZoom(Number.MAX_VALUE, 2), Number.MAX_VALUE);

    project.timeline.tracks = [{ ...newTrack('zoom'), from: 1e20, to: 1e28, steps: 4, position: 2 }];
    setProjectZoom(project, 5e28);
    const saved = normalizeProject(JSON.parse(JSON.stringify(project)));
    assert.equal(effectiveSettings(saved).zoom, 5e28);
    setProjectZoom(saved, 100);
    assert.equal(effectiveSettings(saved).zoom, 100);
});
