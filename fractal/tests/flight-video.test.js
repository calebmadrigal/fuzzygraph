import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFlight, flightDuration, flightState, normalizeFlight, recordFlightFrame } from '../src/js/flight.js';
import { defaultProject, newTrack } from '../src/js/settings.js';
import { animationVideo, videoPlan } from '../src/js/video.js';

test('flight records camera turns and appearance changes and restores them from JSON', () => {
    const initial = { ...defaultProject().settings, rotationDegrees: 350 };
    const take = createFlight(16 / 9);
    const looks = new Map();
    recordFlightFrame(take, looks, 0, initial);
    recordFlightFrame(take, looks, 1, { ...initial, centerX: -0.25, zoom: 400, rotationDegrees: 10 });
    recordFlightFrame(take, looks, 2, { ...initial, zoom: 1600, colorStart: 128 });
    const read = normalizeFlight(JSON.parse(JSON.stringify(take)));
    assert.equal(read.looks.length, 2);
    assert.equal(read.aspect, 16 / 9);
    assert.equal(flightDuration(read), 2);
    assert.equal(flightState(read, 0.5).zoom, 200);
    assert.equal(flightState(read, 0.5).centerX, -0.375);
    assert.equal(flightState(read, 0.5).rotationDegrees, 360);
    assert.equal(flightState(read, 1.999).colorStart, 0);
    assert.equal(flightState(read, 2).colorStart, 128);
    assert.equal(flightState(read, 4).zoom, 1600);
    assert.throws(() => normalizeFlight({ ...take, path: [take.path[0], take.path[0]] }), /Invalid flight path/);
});

test('animation export uses track timing and never moves the live project', () => {
    const project = defaultProject();
    project.timeline.tracks = [
        { ...newTrack('rotationDegrees'), steps: 100, speed: 25 },
        { ...newTrack('colorStart'), steps: 128, speed: 128, position: 32 },
    ];
    const all = animationVideo(project, 'all');
    assert.equal(all.duration, 4);
    assert.equal(all.at(1).rotationDegrees, 90);
    assert.equal(all.at(1).colorStart, 0);
    assert.equal(all.at(0.5).colorStart, 128);
    const rotation = animationVideo(project, 'rotationDegrees');
    assert.equal(rotation.at(1).colorStart, 64);
    assert.equal(project.timeline.tracks[0].position, 0);
    assert.equal(project.timeline.tracks[1].position, 32);
});

test('video plans preserve the requested resolution and the flight endpoint', () => {
    assert.deepEqual(videoPlan(3840, 2160, 60, 1.25, true), { width: 3840, height: 2160, fps: 60, frames: 76 });
    assert.equal(videoPlan(1920, 1080, 30, 4).frames, 120);
    assert.throws(() => videoPlan(1921, 1080, 30, 4), /even video dimensions/);
});

test('recordings keep magnification beyond the former zoom limit', () => {
    const take = createFlight(1);
    const lookups = new Map();
    const settings = defaultProject().settings;
    recordFlightFrame(take, lookups, 0, { ...settings, zoom: 1e20 });
    recordFlightFrame(take, lookups, 2, { ...settings, zoom: 1e26 });
    const saved = normalizeFlight(JSON.parse(JSON.stringify(take)));
    assert.equal(flightState(saved, 1).zoom, 1e23);
    assert.equal(flightState(saved, 2).zoom, 1e26);
});
