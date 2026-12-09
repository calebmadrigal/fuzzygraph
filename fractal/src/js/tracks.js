import { compileRule } from './equation.js';
import { editable_slider } from './slider.js';
import { advanceTrack, BEHAVIORS, MAX_TRACKS, PARAMETERS, TRACK_TIMING, newTrack, parameterValue, timingValue } from './settings.js';

function selectOf(options) {
    const select = document.createElement('select');
    for (const [value, label] of options) select.add(new Option(label, value));
    return select;
}

function field(label, control) {
    const wrapper = document.createElement('label');
    wrapper.className = 'field';
    wrapper.append(label, control);
    return wrapper;
}

function endpointControl(track, side, onChange) {
    const spec = PARAMETERS[track.key];
    const control = spec.choices ? selectOf(spec.choices) : document.createElement('input');
    if (!spec.choices) {
        control.type = spec.type === 'rule' ? 'text' : spec.type;
        if (spec.type === 'rule') {
            control.maxLength = 500;
            control.spellcheck = false;
        } else if (spec.type === 'number') {
            control.min = spec.min;
            if (track.key === 'colorStart') control.max = 256;
            else if (spec.max !== undefined) control.max = spec.max;
            control.step = spec.integer ? '1' : 'any';
        }
    }
    control.value = track[side];
    control.addEventListener('change', () => {
        const value = spec.type === 'number' ? control.valueAsNumber
            : spec.type === 'toggle' ? control.value === 'true' : control.value;
        try {
            if (spec.type === 'rule') compileRule(value);
            if (spec.type === 'number' && !Number.isFinite(value)) throw new Error('Enter an endpoint value.');
            track[side] = parameterValue(track.key, value, true);
            onChange('');
        } catch (error) {
            onChange(error.message);
        }
        control.value = track[side];
    });
    return field(side === 'from' ? 'From' : 'To', control);
}

function timingControl(track, key, onChange, onDispose) {
    const spec = TRACK_TIMING[key];
    const input = document.createElement('input');
    input.type = 'range';
    input.id = 'track-' + track.key + '-' + key;
    input.min = spec.min;
    input.dataset.unbounded = 'true';
    input.step = spec.step;
    if (key === 'steps') input.dataset.integer = 'true';
    const value = document.createElement('button');
    value.type = 'button';
    value.className = 'slider-value';
    value.setAttribute('aria-label', 'Enter exact ' + spec.label.toLowerCase());
    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = spec.label;
    const wrapper = document.createElement('div');
    wrapper.className = 'field range-field';
    wrapper.append(label, value, input);
    const sync = () => {
        input.max = Math.max(track[key], spec.sliderMax);
        input.value = track[key];
        value.textContent = track[key];
    };
    const commit = number => {
        track[key] = timingValue(key, number);
        if (key === 'steps') advanceTrack(track, 0);
        sync();
        onChange();
    };
    input.addEventListener('input', () => commit(input.valueAsNumber));
    onDispose(editable_slider(input, value, { getValue: () => track[key], commit }).dispose);
    sync();
    return wrapper;
}

export function bindTracks(getTimeline, onChange, toggleTrack, isPlaying) {
    const container = document.getElementById('animationTracks');
    const add = document.getElementById('addAnimationButton');
    const error = document.getElementById('trackError');
    const live = new Map();
    let disposables = [];
    const options = Object.entries(PARAMETERS).map(([key, spec]) => [key, spec.label]);

    function changed(message = '') {
        error.textContent = message;
        onChange();
    }

    function refresh(openKey) {
        const { tracks } = getTimeline();
        const open = new Set([...container.querySelectorAll('details[open]')].map(element => element.dataset.key));
        if (openKey) open.add(openKey);
        for (const dispose of disposables) dispose();
        disposables = [];
        container.replaceChildren();
        live.clear();
        for (const track of tracks) {
            const card = document.createElement('li');
            card.className = 'animation-track';
            card.dataset.key = track.key;
            const details = document.createElement('details');
            details.dataset.key = track.key;
            details.name = 'animation-details';
            details.open = openKey ? openKey === track.key : open.has(track.key);
            const title = document.createElement('summary');
            const output = document.createElement('span');
            output.className = 'track-value';
            title.append(PARAMETERS[track.key].label, output);
            const play = document.createElement('button');
            play.type = 'button';
            play.className = 'button track-play';
            play.addEventListener('click', () => toggleTrack(track));
            live.set(track, { output, play });

            const key = selectOf(options);
            key.value = track.key;
            for (const option of key.options) {
                option.disabled = option.value !== track.key && tracks.some(other => other.key === option.value);
            }
            key.addEventListener('change', () => {
                const { steps, speed } = track;
                Object.assign(track, newTrack(key.value), { steps, speed });
                refresh(track.key);
                container.querySelector('details[data-key="' + track.key + '"] select').focus();
                changed();
            });

            const mode = selectOf(Object.entries(BEHAVIORS));
            mode.value = track.behavior;
            mode.addEventListener('change', () => {
                track.behavior = mode.value;
                advanceTrack(track, 0);
                changed();
            });
            const endpoints = document.createElement('div');
            if (PARAMETERS[track.key].type === 'number' || PARAMETERS[track.key].type === 'color') {
                endpoints.className = 'row';
            }
            endpoints.append(endpointControl(track, 'from', changed), endpointControl(track, 'to', changed));
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'button';
            remove.textContent = 'Remove';
            remove.setAttribute('aria-label', 'Remove ' + PARAMETERS[track.key].label + ' animation');
            remove.addEventListener('click', () => {
                tracks.splice(tracks.indexOf(track), 1);
                refresh();
                add.focus();
                changed();
            });
            const timing = Object.keys(TRACK_TIMING).map(setting =>
                timingControl(track, setting, changed, dispose => disposables.push(dispose)));
            details.append(title, field('Parameter', key), field('Behavior', mode), endpoints, ...timing, remove);
            card.append(details, play);
            container.append(card);
        }
        add.disabled = tracks.length >= MAX_TRACKS;
    }

    add.addEventListener('click', () => {
        const { tracks } = getTimeline();
        const key = ['colorStart', 'rotationDegrees', 'hueShiftDegrees', ...Object.keys(PARAMETERS)]
            .find(name => !tracks.some(track => track.key === name));
        if (!key || tracks.length >= MAX_TRACKS) return;
        tracks.push(newTrack(key));
        refresh(key);
        container.querySelector('details[data-key="' + key + '"] select').focus();
        changed();
    });

    return {
        refresh,
        sync(state) {
            for (const [track, { output, play }] of live) {
                const { key } = track;
                const action = isPlaying(track) ? 'Pause' : 'Play';
                if (play.textContent !== action) {
                    play.textContent = action;
                    play.setAttribute('aria-label', action + ' ' + PARAMETERS[key].label + ' animation');
                }
                const { choices } = PARAMETERS[key];
                const value = state[key];
                const text = typeof value === 'number' ? String(+value.toPrecision(6))
                    : choices?.find(([choice]) => choice === value)?.[1] ?? value;
                const summary = text + ' · Step ' + (Math.floor(track.position) + 1) + '/' + track.steps;
                if (output.textContent !== summary) output.textContent = summary;
            }
        },
    };
}
