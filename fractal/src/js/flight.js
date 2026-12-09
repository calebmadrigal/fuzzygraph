import { compileRule } from './equation.js';
import { PARAMETERS, clamp, interpolateZoom, parameterValue } from './settings.js';

const cameraKeys = ['centerX', 'centerY', 'zoom', 'rotationDegrees'];
const lookKeys = Object.keys(PARAMETERS).filter(key => !cameraKeys.includes(key));

export function createFlight(aspect) {
    return { version: 1, aspect, looks: [], path: [] };
}

export function recordFlightFrame(flight, lookup, time, state) {
    const look = Object.fromEntries(lookKeys.map(key => [key, state[key]]));
    const signature = JSON.stringify(look);
    let index = lookup.get(signature);
    if (index === undefined) {
        index = flight.looks.length;
        flight.looks.push(look);
        lookup.set(signature, index);
    }
    const frame = { time, look: index };
    for (const key of cameraKeys) frame[key] = state[key];
    if (flight.path.at(-1)?.time === time) flight.path[flight.path.length - 1] = frame;
    else flight.path.push(frame);
}

export function normalizeFlight(input) {
    if (input?.version !== 1 || !Number.isFinite(input.aspect) || input.aspect <= 0 ||
        !Array.isArray(input.looks) || !Array.isArray(input.path) || input.path.length < 2) {
        throw new Error('This file does not contain a complete flight recording.');
    }
    const flight = createFlight(input.aspect);
    const rules = new Set();
    for (const look of input.looks) {
        if (!look || typeof look !== 'object') throw new Error('Invalid flight settings.');
        const settings = Object.fromEntries(lookKeys.map(key => [key, parameterValue(key, look[key])]));
        if (!rules.has(settings.rule)) {
            compileRule(settings.rule);
            rules.add(settings.rule);
        }
        settings.iterations = Math.min(settings.iterations, settings.maxIterations);
        flight.looks.push(settings);
    }
    for (const source of input.path) {
        const previous = flight.path.at(-1)?.time ?? -1;
        if (!source || !Number.isFinite(source.time) || source.time <= previous ||
            (!flight.path.length && source.time !== 0) || !Number.isInteger(source.look) ||
            !flight.looks[source.look] || cameraKeys.some(key => !Number.isFinite(source[key]))) {
            throw new Error('Invalid flight path.');
        }
        const frame = { time: source.time, look: source.look };
        for (const key of cameraKeys) frame[key] = parameterValue(key, source[key]);
        flight.path.push(frame);
    }
    return flight;
}

export function flightDuration(flight) {
    return flight.path.at(-1).time;
}

export function flightState(flight, time) {
    const path = flight.path;
    let low = 0, high = path.length;
    while (low + 1 < high) {
        const middle = Math.floor((low + high) / 2);
        if (path[middle].time <= time) low = middle;
        else high = middle;
    }
    const start = path[low], end = path[high];
    const state = { ...flight.looks[start.look] };
    for (const key of cameraKeys) state[key] = start[key];
    if (!end || time <= start.time) return state;

    const phase = (time - start.time) / (end.time - start.time);
    state.zoom = interpolateZoom(start.zoom, end.zoom, phase);
    state.centerX += (end.centerX - start.centerX) * phase;
    state.centerY += (end.centerY - start.centerY) * phase;
    const turn = ((end.rotationDegrees - start.rotationDegrees + 180) % 360 + 360) % 360 - 180;
    state.rotationDegrees += turn * phase;
    return state;
}

const $ = id => document.getElementById(id);

export function bindFlightRecorder({ getState, getAspect, startFlight, stopFlight, beforeReplay, onChange, onSave, toast }) {
    let take, draft, looks, recordingTime, playTime, playing = false;
    const recordButton = $('recordFlightButton');
    const playButton = $('replayFlightButton');
    const saveButton = $('saveFlightButton');
    const exitButton = $('exitReplayButton');
    const exitControls = $('exitReplayControls');
    const status = $('flightRecordStatus');
    const actions = $('recordedFlightActions');

    function update() {
        recordButton.textContent = draft ? 'Stop recording' : 'Record flight';
        recordButton.setAttribute('aria-pressed', String(Boolean(draft)));
        actions.hidden = !take || Boolean(draft);
        exitControls.hidden = playTime === undefined;
        playButton.textContent = playing ? 'Pause replay'
            : take && playTime > 0 && playTime < flightDuration(take) ? 'Resume replay' : 'Replay flight';
        const message = draft ? 'Recording · ' + recordingTime.toFixed(1) + ' s'
            : playTime !== undefined ? playTime.toFixed(1) + ' / ' + flightDuration(take).toFixed(1) + ' s'
            : take ? 'Recorded flight · ' + flightDuration(take).toFixed(1) + ' s' : '';
        if (status.textContent !== message) status.textContent = message;
        onChange();
    }

    function finish() {
        if (!draft) return;
        if (draft.path.length > 1) {
            take = draft;
            toast('Flight recorded.');
        }
        draft = undefined;
        looks = undefined;
        stopFlight();
        update();
    }

    function exit() {
        if (playTime === undefined) return;
        playTime = undefined;
        playing = false;
        update();
    }

    recordButton.addEventListener('click', () => {
        if (draft) {
            finish();
            return;
        }
        exit();
        draft = createFlight(getAspect());
        looks = new Map();
        recordingTime = 0;
        recordFlightFrame(draft, looks, 0, getState());
        startFlight();
        update();
    });
    playButton.addEventListener('click', () => {
        if (playing) {
            playing = false;
        } else {
            beforeReplay();
            if (playTime === undefined || playTime >= flightDuration(take)) playTime = 0;
            playing = true;
        }
        update();
    });
    exitButton.addEventListener('click', exit);
    saveButton.addEventListener('click', onSave);

    return {
        get take() { return take; },
        get active() { return Boolean(draft || playing); },
        get playbackTime() { return playing ? playTime : undefined; },
        finish,
        exit,
        load(flight, resumeTime) {
            draft = undefined;
            looks = undefined;
            take = flight;
            playing = Boolean(take && Number.isFinite(resumeTime) && resumeTime >= 0 && resumeTime < flightDuration(take));
            playTime = playing ? resumeTime : take ? 0 : undefined;
            update();
        },
        view() {
            return playTime === undefined ? undefined : flightState(take, playTime);
        },
        tick(delta, state) {
            if (draft) {
                recordingTime += delta;
                recordFlightFrame(draft, looks, recordingTime, state);
                update();
            } else if (playing) {
                playTime = clamp(playTime + delta, 0, flightDuration(take));
                if (playTime >= flightDuration(take)) playing = false;
                update();
            }
        },
    };
}
