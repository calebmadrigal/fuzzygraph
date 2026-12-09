import { version as APP_VERSION } from '../../package.json';
import { compileRule } from './equation.js';
import { bindFiles, readStartup } from './files.js';
import { bindFlightRecorder, normalizeFlight } from './flight.js';
import { bindTracks } from './tracks.js';
import { bindViewport } from './viewport.js';
import { createRenderer } from './render.js';
import { paletteIndex } from './colors.js';
import { editable_slider } from './slider.js';
import { MAPS, PARAMETERS, PRESETS, advanceTrack, defaultProject, effectiveSettings, normalizeProject, parameterValue, setProjectZoom, trackFinished } from './settings.js';

const $ = id => document.getElementById(id);
const canvas = $('mainCanvas');
const renderer = createRenderer(canvas, ([low, high]) => {
    $('minDisplay').textContent = format(low);
    $('maxDisplay').textContent = format(high);
});
const preview = $('colorPreview').getContext('2d');
const inputs = [...document.querySelectorAll('[data-config]')];
const switches = [...document.querySelectorAll('[data-switch]')];
const sliderButtons = [...document.querySelectorAll('[data-slider-value]')];
const errors = $('errorBanner');
const format = number => String(+number.toPrecision(8));

let project = defaultProject();
let advanced = false;
const playingTracks = new Set();
let lastTime;
let frame = null;
let inFrame = false;
let toastTimer;
let lastPreview;

function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600);
}

function requestDraw() {
    if (frame === null && !inFrame) frame = requestAnimationFrame(draw);
}

const stateNow = () => effectiveSettings(project);
const tracks = bindTracks(() => project.timeline, () => {
    for (const track of playingTracks) {
        if (!project.timeline.tracks.includes(track) || trackFinished(track)) playingTracks.delete(track);
    }
    transportChanged();
}, toggleTrack, track => playingTracks.has(track));
const viewport = bindViewport(canvas, displayedState, changes => {
    flight.exit();
    const state = stateNow();
    if (changes.centerX !== undefined) project.camera.x += parameterValue('centerX', changes.centerX) - state.centerX;
    if (changes.centerY !== undefined) project.camera.y += parameterValue('centerY', changes.centerY) - state.centerY;
    if (changes.zoom !== undefined) setProjectZoom(project, changes.zoom);
    requestDraw();
}, requestDraw);

function displayedState() {
    return flight.view() ?? stateNow();
}
const viewAspect = () => canvas.clientWidth / Math.max(1, canvas.clientHeight);
const flight = bindFlightRecorder({
    getState: stateNow,
    getAspect: viewAspect,
    startFlight: viewport.start,
    stopFlight: viewport.stop,
    beforeReplay: () => {
        viewport.stop();
        playingTracks.clear();
        transportChanged();
    },
    onChange: requestDraw,
    onSave: () => openSave('flight-video'),
    toast,
});

function drawPreview(state) {
    const table = renderer.getPalette(state);
    const settings = [table, state.colorStart, state.colorCycles];
    if (lastPreview && settings.every((value, index) => value === lastPreview[index])) return;
    lastPreview = settings;
    const strip = preview.createImageData(256, 1);
    for (let x = 0; x < 256; x++) {
        const color = paletteIndex(x, [0, 255], state) * 4;
        strip.data.set(table.subarray(color, color + 4), x * 4);
    }
    for (let y = 0; y < preview.canvas.height; y++) preview.putImageData(strip, 0, y);
}

function draw(time) {
    frame = null;
    inFrame = true;
    const delta = lastTime === undefined ? 0 : Math.max(0, (time - lastTime) / 1000);
    lastTime = time;
    try {
        let finished = false;
        for (const track of playingTracks) {
            advanceTrack(track, delta * track.speed);
            if (trackFinished(track)) {
                playingTracks.delete(track);
                finished = true;
            }
        }
        if (finished) syncTransport();
        viewport.advance(Math.min(delta, 0.1));
        flight.tick(delta, stateNow());
        const state = displayedState();
        const backend = renderer.draw(state);
        if (document.activeElement !== $('zoom')) $('zoom').value = state.zoom;
        $('renderStatus').textContent = format(state.zoom) + '% · ' + state.iterations + ' iterations · ' + backend;
        drawPreview(state);
        tracks.sync(state);
        errors.hidden = true;
    } catch (error) {
        errors.textContent = error.message;
        errors.hidden = false;
        playingTracks.clear();
        flight.finish();
        flight.exit();
        syncTransport();
    } finally {
        inFrame = false;
        if (playingTracks.size || viewport.flying || flight.active) requestDraw();
        else lastTime = undefined;
    }
}

function syncTransport() {
    const hasTracks = Boolean(project.timeline.tracks.length);
    const playing = playingTracks.size > 0;
    $('playPauseButton').disabled = !hasTracks;
    $('restartButton').disabled = !hasTracks;
    $('animationPlayButton').disabled = !hasTracks;
    $('animationStepButton').disabled = !hasTracks || playing;
    $('animationPlayButton').textContent = playing ? 'Pause all' : 'Play all';
    $('playPauseButton').setAttribute('aria-pressed', String(playing));
    $('playPauseButton').title = playing ? 'Pause animations' : 'Play animations';
    $('playPauseButton').setAttribute('aria-label', $('playPauseButton').title);
    $('pauseIcon').toggleAttribute('hidden', !playing);
    $('playIcon').toggleAttribute('hidden', playing);
}

function transportChanged() {
    syncTransport();
    tracks.sync(stateNow());
    requestDraw();
}

function startTrack(track) {
    flight.exit();
    if (trackFinished(track)) track.position = 0;
    playingTracks.add(track);
}

function toggleTrack(track) {
    if (!playingTracks.delete(track)) startTrack(track);
    transportChanged();
}

function toggleAnimation() {
    if (playingTracks.size) playingTracks.clear();
    else for (const track of project.timeline.tracks) startTrack(track);
    transportChanged();
}

$('animationPlayButton').addEventListener('click', toggleAnimation);
$('playPauseButton').addEventListener('click', toggleAnimation);
$('animationStepButton').addEventListener('click', () => {
    flight.exit();
    for (const track of project.timeline.tracks) advanceTrack(track, 1);
    transportChanged();
});
$('restartButton').addEventListener('click', () => {
    flight.exit();
    for (const track of project.timeline.tracks) track.position = 0;
    transportChanged();
});

function syncMode() {
    $('advancedModeToggle').setAttribute('aria-checked', String(advanced));
    $('controlsModeLabel').textContent = advanced ? 'Advanced' : 'Basic';
    for (const element of document.querySelectorAll('[data-advanced]')) element.hidden = !advanced;
}
$('advancedModeToggle').addEventListener('click', () => {
    advanced = !advanced;
    syncMode();
});

function controlValue(input) {
    return project.settings[input.dataset.config];
}

function syncInputs() {
    const state = project.settings;
    for (const input of inputs) {
        input.value = input.id === 'zoom' ? stateNow().zoom : controlValue(input);
        const output = $(input.id + 'Display');
        if (output && !output.hasAttribute('data-slider-value')) output.textContent = format(controlValue(input));
    }
    for (const button of sliderButtons) {
        const input = $(button.dataset.sliderValue);
        button.textContent = format(controlValue(input));
    }
    for (const button of switches) button.setAttribute('aria-checked', String(state[button.dataset.switch]));
    $('minOverride').disabled = !state.minOverrideEnabled;
    $('maxOverride').disabled = !state.maxOverrideEnabled;
    $('juliaFields').hidden = state.preset !== 'julia' && !/\b[ab]\b/.test(state.rule);
    $('ruleHint').textContent = state.preset === 'julia' ? 'z starts at the pixel. c = Julia r + Julia c × i.'
        : 'z starts at 0. c is the pixel.';
}

function setRule(text) {
    const field = $('evolutionRule');
    const error = $('ruleError');
    try {
        compileRule(text);
        flight.exit();
        project.settings.rule = text.trim();
        field.value = project.settings.rule;
        field.removeAttribute('aria-invalid');
        error.textContent = '';
        syncInputs();
        requestDraw();
    } catch (failure) {
        error.textContent = failure.message;
        field.setAttribute('aria-invalid', 'true');
        field.focus();
    }
}

$('applyRuleButton').addEventListener('click', () => setRule($('evolutionRule').value));
$('evolutionRule').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setRule(event.currentTarget.value);
    }
});

function commit(input, value) {
    flight.exit();
    const key = input.dataset.config;
    if (key === 'zoom') {
        setProjectZoom(project, value);
    } else if (key === 'preset') {
        const preset = PRESETS[value];
        project.settings.preset = value;
        const { rule, centerX, centerY, juliaR, juliaC } = preset;
        Object.assign(project.settings, { rule, centerX, centerY, zoom: 100, rotationDegrees: 0 });
        if (value === 'julia') Object.assign(project.settings, { juliaR, juliaC });
        project.camera = { x: 0, y: 0, scale: 1 };
        setRule(rule);
    } else {
        project.settings[key] = parameterValue(key, value);
    }
    syncInputs();
    requestDraw();
}

$('appVersion').textContent = APP_VERSION;

function stillProject() {
    const view = flight.view();
    return view ? { ...defaultProject(), settings: view } : structuredClone(project);
}

function appProject({ includeFlight, resumeReplay }) {
    if (includeFlight) {
        if (!flight.take) throw new Error('Record a flight before exporting it.');
        const saved = { ...structuredClone(project), flight: flight.take };
        const flightTime = resumeReplay ? flight.playbackTime : 0;
        if (flightTime !== undefined) saved.playback = { flightTime };
        return saved;
    }
    const saved = stillProject();
    if (playingTracks.size) saved.playback = { tracks: [...playingTracks].map(track => track.key) };
    return saved;
}

// Capture the original markup before populating the controls so saved apps start cleanly.
const { openSave } = bindFiles({
    getStillProject: stillProject,
    getAppProject: appProject,
    getFlight: () => flight.take,
    getAspect: viewAspect,
    exportRenderer: renderer.exportRenderer,
    getProject: () => structuredClone(project),
    loadProject,
    capture: saved => renderer.capture(effectiveSettings(saved)),
    toast,
});

for (const name of MAPS) $('colorMap').add(new Option(name, name));
for (const input of inputs) {
    const spec = PARAMETERS[input.dataset.config];
    if (input.type === 'number' && spec) {
        input.min = spec.min;
        if (spec.max !== undefined) input.max = spec.max;
    }
    input.addEventListener(input.type === 'range' || input.type === 'color' ? 'input' : 'change', () => {
        const value = ['number', 'range'].includes(input.type) ? input.valueAsNumber : input.value;
        if (typeof value === 'number' && !Number.isFinite(value)) {
            syncInputs();
            return;
        }
        commit(input, value);
    });
}
for (const button of switches) {
    button.addEventListener('click', () => {
        flight.exit();
        const key = button.dataset.switch;
        project.settings[key] = !project.settings[key];
        syncInputs();
        requestDraw();
    });
}
for (const button of sliderButtons) {
    const input = $(button.dataset.sliderValue);
    editable_slider(input, button, { getValue: () => controlValue(input), commit: value => commit(input, value) });
}

function loadProject(source) {
    const loaded = normalizeProject(source);
    compileRule(loaded.settings.rule);
    for (const track of loaded.timeline.tracks) {
        if (track.key === 'rule') {
            compileRule(track.from);
            compileRule(track.to);
        }
    }
    const recording = source.flight ? normalizeFlight(source.flight) : undefined;
    project = loaded;
    playingTracks.clear();
    lastTime = undefined;
    viewport.stop();
    flight.load(recording, source.playback?.flightTime);
    if (!recording && Array.isArray(source.playback?.tracks)) {
        const resume = new Set(source.playback.tracks);
        for (const track of project.timeline.tracks) {
            if (resume.has(track.key) && !trackFinished(track)) playingTracks.add(track);
        }
    }
    $('evolutionRule').value = project.settings.rule;
    $('evolutionRule').removeAttribute('aria-invalid');
    $('ruleError').textContent = '';
    tracks.refresh();
    tracks.sync(stateNow());
    syncInputs();
    syncTransport();
    requestDraw();
}

const mobileMenu = $('mobileMenuButton');
function setMenu(open) {
    $('navigation').classList.toggle('menu-open', open);
    mobileMenu.setAttribute('aria-expanded', String(open));
}
mobileMenu.addEventListener('click', () => setMenu(mobileMenu.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', event => {
    if (!event.target.closest('#mobileMenuButton')) setMenu(false);
});
document.addEventListener('visibilitychange', () => { lastTime = undefined; });
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') setMenu(false);
});
$('showHelpButton').addEventListener('click', () => $('helpModal').showModal());
for (const button of document.querySelectorAll('.close-modal')) {
    button.addEventListener('click', () => button.closest('dialog').close());
}

try {
    loadProject(readStartup() ?? defaultProject());
} catch (error) {
    loadProject(defaultProject());
    toast('Could not load saved settings. ' + error.message);
}
syncMode();
new ResizeObserver(requestDraw).observe(canvas);
requestDraw();
