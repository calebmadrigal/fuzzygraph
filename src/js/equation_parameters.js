import { editExactValue } from './exact_slider.js';

const FRAME_INTERVAL_MS = 1000 / 30;

export function createParameter(name, saved = {}, defaults = { min: -5, max: 5, value: 1 }) {
  const hasRange = Number.isFinite(saved.min) && Number.isFinite(saved.max) && saved.min < saved.max &&
    (defaults.limitMin === undefined || saved.min >= defaults.limitMin);
  const min = hasRange ? saved.min : defaults.min;
  const max = hasRange ? saved.max : defaults.max;
  const value = Math.min(max, Math.max(min, Number.isFinite(saved.value) ? saved.value : defaults.value));
  const mode = ['repeat', 'reverse-repeat'].includes(saved.mode) ? saved.mode : 'ping-pong';
  const steps = Number.isSafeInteger(saved.steps) && saved.steps > 0 && saved.steps <= Math.floor(Number.MAX_SAFE_INTEGER / 2) ? saved.steps : 30;
  const speed = Number.isFinite(saved.speed) && saved.speed >= 0.001 && saved.speed <= 1000000 ? saved.speed : 30;
  const parameter = { name, min, max, value, mode, steps, speed, step: null };
  const savedStep = saved.step ?? (Number.isFinite(saved.progress) ? Math.round(saved.progress * steps) : null);
  if (saved.playing === true && Number.isSafeInteger(savedStep) && savedStep >= 0) {
    parameter.step = savedStep % animationPeriod(parameter);
  }
  return parameter;
}

export function animationPeriod({ steps, mode }) {
  return mode === 'ping-pong' ? steps * 2 : steps + 1;
}

export function animationValue({ min, max, steps, mode }, step) {
  let position = step;
  if (mode === 'reverse-repeat') position = steps - step;
  else if (mode === 'ping-pong' && step > steps) position = 2 * steps - step;
  const fraction = position / steps;
  return min * (1 - fraction) + max * fraction;
}

function stepAtValue({ min, max, value, steps, mode }) {
  const scale = Math.max(Math.abs(min), Math.abs(max));
  const ascendingStep = Math.round(steps * (value / scale - min / scale) / (max / scale - min / scale));
  return mode === 'reverse-repeat' ? steps - ascendingStep : ascendingStep;
}

// Equation groups are connected by shared names. Keep row order within each group.
export function groupEquations(rowNames) {
  const parents = rowNames.map((_, index) => index);
  const firstUse = new Map();
  function root(index) {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  }
  for (const [index, names] of rowNames.entries()) {
    for (const name of names) {
      if (firstUse.has(name)) parents[root(index)] = root(firstUse.get(name));
      else firstUse.set(name, index);
    }
  }
  const groups = new Map();
  for (const index of parents.keys()) {
    const key = root(index);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
  }
  return [...groups.values()];
}

export function createEquationParameterControls(template, list, repaint, { playAll, pauseAll }) {
  const rows = new WeakMap();
  const variables = new Map();
  const values = new Map();
  const savedVariables = new Map();
  const settings = new Map();
  const tracks = new Set();
  const playing = new Set();
  let nextId = 0;
  let frame = 0;
  let lastFrameTime = null;
  let repaintPending = false;
  let suspended = false;

  function rowState(row) {
    if (!rows.has(row)) rows.set(row, new Set());
    return rows.get(row);
  }

  function updatePlaybackButtons() {
    playAll.disabled = tracks.size === 0;
    pauseAll.disabled = playing.size === 0;
  }

  playAll.addEventListener('click', () => {
    lastFrameTime = null;
    for (const track of tracks) {
      track.step = null;
      play(track, true);
    }
  });
  pauseAll.addEventListener('click', () => {
    for (const track of playing) play(track, false);
    lastFrameTime = null;
  });
  updatePlaybackButtons();

  function scheduleFrame() {
    if (!suspended && !frame) frame = requestAnimationFrame(tick);
  }

  function requestRepaint() {
    repaintPending = true;
    scheduleFrame();
  }

  function setValue(track, value, updateStep = false, notify = true) {
    track.value = value;
    if (updateStep && track.step !== null) {
      const step = stepAtValue(track);
      track.step = track.mode === 'ping-pong' && track.step > track.steps && step > 0
        ? 2 * track.steps - step : step;
      track.accumulated = 0;
    }
    if (notify) track.write(value);
    const displayValue = String(Number(value.toPrecision(8)));
    for (const view of track.views) {
      view.slider.value = value;
      view.display.textContent = displayValue;
      view.slider.setAttribute('aria-valuetext', displayValue);
    }
  }

  function tick(time) {
    frame = 0;
    if (suspended) return;
    prune();
    if (playing.size && (lastFrameTime === null || time - lastFrameTime >= FRAME_INTERVAL_MS - 1)) {
      const elapsed = lastFrameTime === null ? 0 : Math.min(time - lastFrameTime, 150) / 1000;
      lastFrameTime = time;
      for (const track of playing) {
        track.accumulated += elapsed * track.speed;
        const count = Math.floor(track.accumulated);
        if (!count) continue;
        track.accumulated -= count;
        track.step = (track.step + count) % animationPeriod(track);
        setValue(track, animationValue(track, track.step));
        repaintPending = true;
      }
    }
    if (repaintPending) {
      repaintPending = false;
      repaint();
    }
    if (playing.size) scheduleFrame();
    else lastFrameTime = null;
  }

  function play(track, active) {
    if (active) {
      if (!playing.size) lastFrameTime = null;
      if (track.step === null) {
        track.step = 0;
        track.accumulated = 0;
        setValue(track, animationValue(track, track.step));
      }
      playing.add(track);
      requestRepaint();
    } else playing.delete(track);
    for (const view of track.views) {
      const label = `${active ? 'Pause' : 'Play'} ${track.name}`;
      view.play.setAttribute('aria-label', label);
      view.play.setAttribute('aria-pressed', String(active));
      view.play.title = label;
    }
    updatePlaybackButtons();
  }

  function syncRange(track) {
    for (const view of track.views) {
      view.slider.min = track.min;
      view.slider.max = track.max;
      for (const bound of ['min', 'max']) view.bounds[bound].textContent = track[bound];
    }
  }

  function syncSettings(track) {
    for (const view of track.views) {
      view.mode.value = track.mode;
      view.steps.value = track.steps;
      view.speed.value = track.speed;
    }
  }

  function remove(track) {
    playing.delete(track);
    tracks.delete(track);
    for (const view of track.views) view.element.remove();
    updatePlaybackButtons();
  }

  function prune() {
    for (const [name, track] of variables) {
      for (const row of track.rows) if (!row.isConnected) track.rows.delete(row);
      if (track.rows.size) continue;
      remove(track);
      variables.delete(name);
      values.delete(name);
    }
  }

  function mount(track, container, inList = false) {
    const element = template.content.firstElementChild.cloneNode(true);
    const settingsButton = element.querySelector('.parameter-settings');
    const fields = element.querySelector('.parameter-mode');
    const view = {
      element,
      title: element.querySelector('.parameter-name'),
      slider: element.querySelector('input[type="range"]'),
      display: element.querySelector('.parameter-value'),
      play: element.querySelector('.parameter-play'),
      mode: fields.querySelector('select'),
      steps: fields.querySelector('.animation-steps'),
      speed: fields.querySelector('.animation-speed'),
      bounds: {
        min: element.querySelector('[data-bound="min"]'),
        max: element.querySelector('[data-bound="max"]')
      }
    };
    track.views.push(view);
    const { name } = track;
    view.title.textContent = name;
    view.slider.setAttribute('aria-label', `Value of ${name}`);
    view.display.setAttribute('aria-label', `Enter exact value of ${name}`);
    settingsButton.setAttribute('aria-label', `Animation settings for ${name}`);
    settingsButton.title = `Animation settings for ${name}`;
    view.mode.setAttribute('aria-label', `Playback mode for ${name}`);
    view.steps.setAttribute('aria-label', `Steps for ${name}`);
    view.speed.setAttribute('aria-label', `Speed for ${name}`);

    function scrub(value) {
      setValue(track, value, true);
      requestRepaint();
    }
    editExactValue(view.display, {
      read: () => track.value, write: scrub,
      constraints: () => ({ min: track.min, max: track.max })
    });

    for (const bound of ['min', 'max']) {
      const button = view.bounds[bound];
      button.setAttribute('aria-label', `Edit ${bound === 'min' ? 'minimum' : 'maximum'} for ${name}`);
      editExactValue(button, {
        read: () => track[bound],
        constraints: () => ({ min: track.limitMin }),
        write(value) {
          if (bound === 'min' ? value >= track.max : value <= track.min) {
            return bound === 'min' ? 'Enter a minimum below the maximum.' : 'Enter a maximum above the minimum.';
          }
          track[bound] = value;
          syncRange(track);
          scrub(Math.max(track.min, Math.min(track.max, track.value)));
        }
      });
    }
    view.slider.addEventListener('input', () => scrub(view.slider.valueAsNumber));
    view.play.addEventListener('click', () => play(track, !playing.has(track)));
    settingsButton.addEventListener('click', () => {
      fields.hidden = !fields.hidden;
      settingsButton.setAttribute('aria-expanded', String(!fields.hidden));
    });
    view.mode.addEventListener('change', () => {
      track.mode = view.mode.value;
      track.step = null;
      if (playing.has(track)) play(track, true);
      syncSettings(track);
    });
    view.steps.addEventListener('change', () => {
      const steps = view.steps.valueAsNumber;
      if (Number.isSafeInteger(steps) && steps > 0 && steps <= Math.floor(Number.MAX_SAFE_INTEGER / 2)) {
        const wasReturning = track.mode === 'ping-pong' && track.step > track.steps;
        track.steps = steps;
        if (track.step !== null) {
          const step = stepAtValue(track);
          track.step = wasReturning && step > 0 ? 2 * steps - step : step;
        }
      }
      syncSettings(track);
    });
    view.speed.addEventListener('change', () => {
      if (view.speed.checkValidity()) track.speed = view.speed.valueAsNumber;
      syncSettings(track);
    });

    const removeButton = fields.querySelector('.animation-remove');
    removeButton.hidden = !track.setting;
    removeButton.addEventListener('click', () => {
      settings.delete(track.setting);
      remove(track);
    });
    if (inList) {
      track.listTitle = view.title;
      view.title.title = name;
    } else track.inlineView = view.element;
    container.append(element);
  }

  function add(name, saved, defaults, write, options = {}) {
    const track = { ...createParameter(name, saved, defaults), ...options, id: String(++nextId),
      write, views: [], accumulated: 0 };
    tracks.add(track);
    if (track.rows) mount(track, track.rows.values().next().value.querySelector('.equation-parameters'));
    mount(track, list, true);
    syncRange(track);
    syncSettings(track);
    setValue(track, track.value, false, !track.setting);
    play(track, saved?.playing === true);
    return track;
  }

  function snapshot(track, includePlayback) {
    const { name, min, max, value, mode, steps, speed } = track;
    const saved = { name, min, max, value, mode, steps, speed };
    if (includePlayback && playing.has(track)) {
      saved.playing = true;
      saved.step = track.step;
    }
    return saved;
  }

  return {
    suspend(value) {
      suspended = value;
      lastFrameTime = null;
      if (!value && (repaintPending || playing.size)) scheduleFrame();
    },
    values,
    resetEquations(equations) {
      for (const track of variables.values()) remove(track);
      variables.clear();
      savedVariables.clear();
      values.clear();
      // Older files could save different settings for the same name per row.
      // Restore the first saved definition in equation order.
      for (const row of equations) {
        for (const parameter of row.parameters ?? []) {
          if (!parameter || savedVariables.has(parameter.name)) continue;
          savedVariables.set(parameter.name, parameter);
        }
      }
    },
    sync(row, names) {
      const previous = rowState(row);
      for (const name of previous) {
        if (!names.includes(name)) variables.get(name)?.rows.delete(row);
      }
      rows.set(row, new Set(names));
      for (const name of names) {
        let track = variables.get(name);
        if (!track) {
          track = add(name, savedVariables.get(name), undefined, value => values.set(name, value), { rows: new Set([row]) });
          variables.set(name, track);
          savedVariables.delete(name);
        } else track.rows.add(row);
      }
    },
    groupRows(equationRows) {
      prune();
      for (const track of variables.values()) {
        const numbers = [...track.rows].map(row => Number(row.dataset.equationIndex) + 1).sort((a, b) => a - b);
        const label = `Equation${numbers.length === 1 ? '' : 's'} ${numbers.join(', ')} · ${track.name}`;
        track.listTitle.textContent = label;
        track.listTitle.title = label;
      }
      const groups = groupEquations(equationRows.map(row => rowState(row))).map(group => group.map(index => equationRows[index]));
      for (const group of groups) {
        const container = group.at(-1).querySelector('.equation-parameters');
        const names = new Set(group.flatMap(row => [...rowState(row)]));
        let next = container.firstElementChild;
        for (const name of names) {
          const item = variables.get(name)?.inlineView;
          if (!item) continue;
          if (item !== next) container.insertBefore(item, next);
          next = item.nextElementSibling;
        }
      }
      return groups;
    },
    addSetting(key, name, defaults, write, saved) {
      if (settings.has(key)) {
        settings.get(key).listTitle.scrollIntoView({ block: 'nearest' });
        return;
      }
      settings.set(key, add(name, saved, defaults, write, { setting: key, limitMin: defaults.limitMin }));
    },
    clearSettings() {
      for (const track of settings.values()) remove(track);
      settings.clear();
    },
    settingChanged(key, value) {
      const track = settings.get(key);
      if (!track || track.value === value || !Number.isFinite(value) || playing.has(track)) return;
      setValue(track, Math.min(track.max, Math.max(track.min, value)), true, false);
    },
    snapshot(row, includePlayback) {
      return [...rowState(row)].map(name => snapshot(variables.get(name), includePlayback));
    },
    settingsSnapshot(includePlayback) {
      return Array.from(settings, ([key, track]) => ({ ...snapshot(track, includePlayback), key }));
    },
    exportTracks() {
      prune();
      return Array.from(tracks, track => ({ ...snapshot(track, false), id: track.id,
        label: track.listTitle.textContent, key: track.setting,
        rowIndices: track.rows ? [...track.rows].map(row => Number(row.dataset.equationIndex)) : null }));
    }
  };
}
