import { matplotlibColorData } from './ga_color.js';

export const PRESETS = {
    mandelbrot: { rule: 'z^2 + c', centerX: -0.5, centerY: 0, width: 3.15, height: 2.55 },
    julia: { rule: 'z^2 + c', centerX: 0, centerY: 0, width: 3.55, height: 2.65, juliaR: -0.8, juliaC: 0.156 },
};
export const MAPS = Object.keys(matplotlibColorData).sort((a, b) => a.localeCompare(b));
export const BEHAVIORS = { loop: 'Loop', pingpong: 'Ping-pong', once: 'Once' };
export const TRACK_TIMING = {
    steps: { label: 'Animation steps', initial: 16, min: 2, sliderMax: 360, step: 1 },
    speed: { label: 'Speed (steps per second)', initial: 8, min: 0.25, sliderMax: 60, step: 0.25 },
};
export const clamp = (number, min, max) => Math.min(max, Math.max(min, number));

const numeric = (label, initial, min, max, options = {}) => ({ label, initial, min, max, type: 'number', ...options });
const toggle = (label, initial) => ({ label, initial, type: 'toggle', choices: [[false, 'Off'], [true, 'On']] });
export const PARAMETERS = {
    preset: { label: 'Preset', initial: 'mandelbrot', type: 'choice', choices: [['mandelbrot', 'Mandelbrot'], ['julia', 'Julia']] },
    rule: { label: 'Evolution rule', initial: PRESETS.mandelbrot.rule, type: 'rule' },
    iterations: numeric('Iterations', 160, 1, 4096, { integer: true, span: [80, 320] }),
    maxIterations: numeric('Max iterations', 1000, 1, 4096, { integer: true, span: [100, 500] }),
    escapeRadius: numeric('Escape radius', 4, 1.01, 1000, { span: [2, 8] }),
    juliaR: numeric('Julia r', PRESETS.julia.juliaR, -100, 100, { span: [-0.85, -0.65] }),
    juliaC: numeric('Julia c', PRESETS.julia.juliaC, -100, 100, { span: [0.1, 0.25] }),
    centerX: numeric('Center X', PRESETS.mandelbrot.centerX, -10000, 10000, { span: [-0.75, -0.5] }),
    centerY: numeric('Center Y', 0, -10000, 10000, { span: [-0.25, 0.25] }),
    zoom: numeric('Zoom (%)', 100, 2, undefined, { span: [100, 200], geometric: true }),
    rotationDegrees: numeric('Rotation (degrees)', 0, -36000, 36000, { span: [0, 360], period: 360 }),
    fuzzyLevel: numeric('Fuzzy Level', 100, 0, 100, { span: [0, 100] }),
    minOverrideEnabled: toggle('Min Override enabled', false),
    minOverride: numeric('Min Override', 0, 0, 4096, { span: [0, 8] }),
    maxOverrideEnabled: toggle('Max Override enabled', false),
    maxOverride: numeric('Max Override', 24, 0, 4096, { span: [12, 48] }),
    colorMap: { label: 'Color map', initial: 'twilight', type: 'choice', choices: MAPS.map(name => [name, name]) },
    reverseColor: toggle('Reverse Color', false),
    invertColor: toggle('Invert Color', false),
    colorStart: numeric('Color Start', 0, 0, 255, { span: [0, 256], period: 256 }),
    colorCycles: numeric('Color Cycles', 1, 0.01, 100, { span: [0.5, 2] }),
    hueShiftDegrees: numeric('Hue Shift', 0, -360, 360, { span: [0, 360], period: 360 }),
    saturationPercent: numeric('Saturation', 0, -100, 100, { span: [-50, 50] }),
    luminosityPercent: numeric('Luminosity', 0, -100, 100, { span: [-40, 40] }),
    backgroundColor: { label: 'Background color', initial: '#0e1116', type: 'color' },
    zoomSpeed: numeric('Zoom Flight speed', 0.45, 0.05, 4, { span: [0.1, 1] }),
};

export const MAX_TRACKS = Object.keys(PARAMETERS).length;

export function parameterValue(key, value, endpoint = false) {
    const { type, initial, min, max, integer, choices } = PARAMETERS[key];
    if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) {
        const upper = endpoint && key === 'colorStart' ? 256 : (max ?? Infinity);
        return clamp(integer ? Math.round(value) : value, min, upper);
    }
    if (type === 'color' && typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) return value;
    if (type === 'rule' && typeof value === 'string' && value.trim() && value.length <= 500) return value.trim();
    if (choices?.some(([option]) => option === value)) return value;
    return initial;
}

export function defaultProject() {
    return {
        app: 'fuzzygraph-fractal',
        version: 2,
        settings: Object.fromEntries(Object.entries(PARAMETERS).map(([key, spec]) => [key, spec.initial])),
        timeline: { tracks: [] },
        camera: { x: 0, y: 0, scale: 1 },
    };
}

export function newTrack(key) {
    const spec = PARAMETERS[key];
    let endpoints = spec.span;
    if (spec.choices) {
        const other = spec.choices.find(([value]) => value !== spec.initial)[0];
        endpoints = [spec.initial, other];
    }
    if (key === 'backgroundColor') endpoints = [spec.initial, '#2e163c'];
    if (key === 'rule') endpoints = [spec.initial, 'conj(z)^2 + c'];
    return {
        key, behavior: 'loop', from: endpoints[0], to: endpoints[1],
        steps: TRACK_TIMING.steps.initial, speed: TRACK_TIMING.speed.initial, position: 0,
    };
}

export function normalizeProject(input) {
    if (input?.app !== 'fuzzygraph-fractal' || ![1, 2].includes(input.version) || !input.settings || !input.timeline) {
        throw new Error('Choose a project saved by FuzzyGraph / Fractal.');
    }
    const project = defaultProject();
    for (const key of Object.keys(PARAMETERS)) {
        project.settings[key] = parameterValue(key, input.settings[key]);
    }
    const { tracks } = input.timeline;
    const used = new Set();
    for (const track of Array.isArray(tracks) ? tracks.slice(0, MAX_TRACKS) : []) {
        if (!track || !Object.hasOwn(PARAMETERS, track.key) || used.has(track.key)) continue;
        used.add(track.key);
        const { key } = track;
        const timing = input.version === 1 ? input.timeline : track;
        const normalized = {
            key,
            behavior: Object.hasOwn(BEHAVIORS, track.behavior) ? track.behavior : 'loop',
            from: parameterValue(key, track.from, true),
            to: parameterValue(key, track.to, true),
            steps: timingValue('steps', timing.steps),
            speed: timingValue('speed', timing.speed),
            position: 0,
        };
        if (Number.isFinite(timing.position)) advanceTrack(normalized, Math.max(0, timing.position));
        project.timeline.tracks.push(normalized);
    }
    const { x, y, scale } = input.camera ?? {};
    if (Number.isFinite(x)) project.camera.x = clamp(x, -20000, 20000);
    if (Number.isFinite(y)) project.camera.y = clamp(y, -20000, 20000);
    if (Number.isFinite(scale) && scale > 0) project.camera.scale = scale;
    return project;
}

export function timingValue(key, value) {
    const { initial, min } = TRACK_TIMING[key];
    if (!Number.isFinite(value)) return initial;
    return Math.max(min, key === 'steps' ? Math.round(value) : value);
}

export function trackFinished(track) {
    return track.behavior === 'once' && track.position >= track.steps - 1;
}

export function advanceTrack(track, steps) {
    const position = track.position + steps;
    track.position = track.behavior === 'once' ? Math.min(position, track.steps - 1) : position % track.steps;
}

export function animationPhase(behavior, step, steps) {
    if (behavior === 'once') return Math.min(1, step / (steps - 1));
    if (behavior === 'pingpong') {
        const forward = Math.floor(steps / 2);
        const index = step % steps;
        return index <= forward ? index / forward : (steps - index) / (steps - forward);
    }
    return (step % steps) / steps;
}

export function trackValue(track) {
    const { key, behavior, from, to, position, steps } = track;
    const spec = PARAMETERS[key];
    const phase = animationPhase(behavior, Math.floor(position), steps);
    if (spec.type === 'color') {
        let color = '#';
        for (const start of [1, 3, 5]) {
            const first = parseInt(from.slice(start, start + 2), 16);
            const last = parseInt(to.slice(start, start + 2), 16);
            color += Math.round(first + (last - first) * phase).toString(16).padStart(2, '0');
        }
        return color;
    }
    if (spec.type !== 'number') {
        if (spec.type === 'choice' && key === 'colorMap') {
            const first = MAPS.indexOf(from);
            const last = MAPS.indexOf(to);
            return MAPS[Math.round(first + (last - first) * phase)];
        }
        return phase < 0.5 ? from : to;
    }
    if (spec.geometric) return interpolateZoom(from, to, phase);
    const value = from + (to - from) * phase;
    if (key === 'colorStart') return ((value % spec.period) + spec.period) % spec.period;
    return spec.integer ? Math.round(value) : value;
}

export function scaleZoom(zoom, factor) {
    return clamp(zoom * factor, PARAMETERS.zoom.min, Number.MAX_VALUE);
}

export function interpolateZoom(from, to, phase) {
    if (phase <= 0) return from;
    if (phase >= 1) return to;
    return scaleZoom(from, (to / from) ** phase);
}

export function setProjectZoom(project, zoom) {
    const track = project.timeline.tracks.find(item => item.key === 'zoom');
    const base = track ? trackValue(track) : project.settings.zoom;
    project.camera.scale = parameterValue('zoom', zoom) / base;
}

export function effectiveSettings(project) {
    const state = { ...project.settings };
    for (const track of project.timeline.tracks) state[track.key] = trackValue(track);
    state.centerX = parameterValue('centerX', state.centerX + project.camera.x);
    state.centerY = parameterValue('centerY', state.centerY + project.camera.y);
    state.zoom = scaleZoom(state.zoom, project.camera.scale);
    state.iterations = Math.min(state.iterations, state.maxIterations);
    return state;
}

export function viewSpan(state, aspect) {
    const { width, height } = PRESETS[state.preset];
    return Math.max(height, width / aspect) * 100 / state.zoom;
}

export function viewOffset(state, aspect, x, y) {
    const angle = state.rotationDegrees * Math.PI / 180;
    const span = viewSpan(state, aspect);
    const dx = (x - 0.5) * aspect * span;
    const dy = (0.5 - y) * span;
    return [dx * Math.cos(angle) - dy * Math.sin(angle), dx * Math.sin(angle) + dy * Math.cos(angle)];
}
