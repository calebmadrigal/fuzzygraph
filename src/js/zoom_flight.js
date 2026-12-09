// A flight stores camera keyframes separately from its equation and animation values.
const cameraKeys = ['xCenter', 'yCenter', 'zoom', 'rotationDegrees'];
const steeringKeys = {
  arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
  arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0]
};

export function newFlight(aspect, project) {
  return { version: 1, aspect, project, scenes: [project], looks: [], path: [] };
}

export function recordFlightFrame(take, lookup, time, camera, look) {
  const signature = JSON.stringify(look);
  let index = lookup.get(signature);
  if (index === undefined) {
    index = take.looks.length;
    lookup.set(signature, index);
    take.looks.push(look);
  }
  const frame = { time, look: index };
  for (const key of cameraKeys) frame[key] = camera[key];
  if (take.path.at(-1)?.time === time) take.path[take.path.length - 1] = frame;
  else take.path.push(frame);
}

export const flightDuration = take => take.path.at(-1).time;

export function normalizeFlight(take) {
  if (take?.version !== 1 || !Number.isFinite(take.aspect) || take.aspect <= 0 ||
      !Array.isArray(take.project?.equations) || !Array.isArray(take.scenes) || !take.scenes.length ||
      !Array.isArray(take.looks) || !Array.isArray(take.path) || take.path.length < 2) {
    throw new Error('This file does not contain a complete Zoom Flight.');
  }
  for (const scene of take.scenes) {
    if (!Array.isArray(scene?.equations)) throw new Error('Invalid flight equations.');
  }
  for (const look of take.looks) {
    if (!look || !Number.isInteger(look.scene) || !take.scenes[look.scene] || !Array.isArray(look.variables) ||
        !look.variables.every(pair => Array.isArray(pair) && typeof pair[0] === 'string' && Number.isFinite(pair[1]))) {
      throw new Error('Invalid flight animation values.');
    }
  }
  let previous = -1;
  for (const frame of take.path) {
    if (!frame || !Number.isFinite(frame.time) || frame.time <= previous || (previous < 0 && frame.time !== 0) ||
        !Number.isInteger(frame.look) || !take.looks[frame.look] ||
        !cameraKeys.every(key => Number.isFinite(frame[key])) || frame.zoom <= 0) {
      throw new Error('Invalid Zoom Flight camera path.');
    }
    previous = frame.time;
  }
  return take;
}

export function flightState(take, time) {
  const path = take.path;
  let low = 0, high = path.length;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (path[middle].time <= time) low = middle;
    else high = middle;
  }
  const start = path[low], end = path[high];
  const camera = Object.fromEntries(cameraKeys.map(key => [key, start[key]]));
  if (end && time > start.time) {
    const progress = (time - start.time) / (end.time - start.time);
    const mix = (from, to) => from * (1 - progress) + to * progress;
    camera.xCenter = mix(start.xCenter, end.xCenter);
    camera.yCenter = mix(start.yCenter, end.yCenter);
    camera.zoom = Math.exp(mix(Math.log(start.zoom), Math.log(end.zoom)));
    const turn = ((end.rotationDegrees - start.rotationDegrees + 180) % 360 + 360) % 360 - 180;
    camera.rotationDegrees += turn * progress;
  }
  return { camera, look: take.looks[start.look] };
}

export function nextFlightCamera(camera, aspect, span, speed, delta, anchor, target) {
  const zoom = Math.min(Number.MAX_VALUE, camera.zoom * 2 ** (speed * delta));
  const nextSpan = span * (camera.zoom / zoom);
  return {
    zoom,
    xCenter: camera.xCenter + aspect * ((anchor[0] - 0.5) * span - (target[0] - 0.5) * nextSpan),
    yCenter: camera.yCenter + (0.5 - anchor[1]) * span - (0.5 - target[1]) * nextSpan
  };
}

export function bindZoomFlight({ canvas, camera, span, move, project, sceneKey, capture, prepare, requestFrame, save }) {
  const get = id => document.getElementById(id);
  const panel = get('zoomFlightAnimation');
  const recordButton = get('recordFlightButton');
  const pauseButton = get('pauseFlightButton');
  const replayButton = get('replayFlightButton');
  const exitButton = get('exitFlightReplay');
  const actions = get('recordedFlightActions');
  const status = get('flightStatus');
  const speed = get('flightZoomSpeed');
  const automatic = get('flightAutoplay');
  speed.addEventListener('input', () => {
    get('flightZoomSpeedDisplay').textContent = String(Number(Number(speed.value).toPrecision(4)));
  });
  const keys = new Set();
  let steering;
  let take, draft, lookup, revision;
  let recordingTime = 0, playbackTime, paused = false, replaying = false, drawReplay;

  const aspect = () => canvas.clientWidth / Math.max(1, canvas.clientHeight);

  function update() {
    recordButton.textContent = draft ? 'Stop recording' : 'Record flight';
    recordButton.setAttribute('aria-pressed', String(Boolean(draft)));
    pauseButton.hidden = !draft;
    pauseButton.textContent = paused ? 'Resume recording' : 'Pause recording';
    actions.hidden = !take || Boolean(draft);
    exitButton.hidden = playbackTime === undefined;
    replayButton.textContent = replaying ? 'Pause replay'
      : playbackTime > 0 && playbackTime < flightDuration(take) ? 'Resume replay' : 'Replay flight';
    const message = draft ? `${paused ? 'Paused' : 'Recording'} · ${recordingTime.toFixed(1)} s`
      : playbackTime !== undefined ? `${playbackTime.toFixed(1)} / ${flightDuration(take).toFixed(1)} s`
      : take ? `Recorded flight · ${flightDuration(take).toFixed(1)} s` : '';
    if (message !== status.textContent) status.textContent = message;
  }

  function stopReplay() {
    playbackTime = undefined;
    replaying = false;
    drawReplay = undefined;
  }

  function record() {
    const nextRevision = sceneKey();
    if (nextRevision !== revision) {
      draft.scenes.push(project());
      revision = nextRevision;
    }
    recordFlightFrame(draft, lookup, recordingTime, camera(), capture(draft.scenes.length - 1));
  }

  function startReplay() {
    if (!take) return;
    if (!drawReplay) drawReplay = prepare(take);
    if (playbackTime === undefined || playbackTime >= flightDuration(take)) playbackTime = 0;
    replaying = true;
  }

  function setReplayPlaying(active) {
    if (!take || draft || replaying === active) return;
    if (active) startReplay();
    else replaying = false;
    update();
    requestFrame();
  }

  recordButton.addEventListener('click', () => {
    if (draft) {
      if (draft.path.length > 1) take = draft;
      draft = undefined;
      lookup = undefined;
    } else {
      stopReplay();
      const start = camera();
      if (!Number.isFinite(start.zoom) || start.zoom <= 0 || !Number.isFinite(span())) move({ ...start, zoom: 1 });
      draft = newFlight(aspect(), project());
      lookup = new Map();
      revision = sceneKey();
      recordingTime = 0;
      paused = false;
      steering = undefined;
      keys.clear();
      record();
    }
    update();
    requestFrame();
  });
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    keys.clear();
    update();
    requestFrame();
  });
  replayButton.addEventListener('click', () => setReplayPlaying(!replaying));
  exitButton.addEventListener('click', () => {
    stopReplay();
    update();
    requestFrame();
  });
  get('saveRecordedFlight').addEventListener('click', save);
  get('removeRecordedFlight').addEventListener('click', () => {
    stopReplay();
    take = undefined;
    update();
    recordButton.focus({ preventScroll: true });
    requestFrame();
  });
  get('removeZoomFlightAnimation').addEventListener('click', () => {
    stopReplay();
    take = undefined;
    draft = undefined;
    lookup = undefined;
    revision = undefined;
    steering = undefined;
    keys.clear();
    paused = false;
    speed.value = speed.defaultValue;
    speed.dispatchEvent(new Event('input'));
    automatic.checked = automatic.defaultChecked;
    panel.hidden = true;
    update();
    get('addSettingAnimation').focus({ preventScroll: true });
    requestFrame();
  });
  canvas.addEventListener('pointermove', event => {
    if (!draft || paused) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const position = [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
    steering = position.every(value => value >= 0 && value <= 1) ? position : undefined;
  });
  for (const type of ['pointerleave', 'pointercancel', 'touchend']) {
    canvas.addEventListener(type, () => {
      steering = undefined;
    });
  }
  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
  window.addEventListener('keydown', event => {
    if (!draft || paused || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.closest?.('input, select, textarea, [contenteditable]') ||
        document.querySelector('[aria-modal="true"]:not(.hidden)')) return;
    const key = event.key.toLowerCase();
    if (Object.hasOwn(steeringKeys, key)) {
      keys.add(key);
      event.preventDefault();
    }
  });
  update();

  return {
    get take() { return take; },
    get autoplay() { return automatic.checked; },
    get active() { return Boolean(draft && !paused || replaying); },
    get recording() { return Boolean(draft); },
    get hasReplay() { return Boolean(take && !draft); },
    get replaying() { return replaying; },
    get controlsCamera() { return Boolean(draft || playbackTime !== undefined); },
    setReplayPlaying,
    add() {
      panel.hidden = false;
      recordButton.focus({ preventScroll: true });
    },
    tick(delta) {
      if (!delta) return false;
      if (draft && !paused) {
        const center = [0.5, 0.5];
        let dx = 0, dy = 0;
        for (const key of keys) {
          dx += steeringKeys[key][0];
          dy += steeringKeys[key][1];
        }
        let anchor = steering ?? center, target = center;
        if (dx || dy) {
          const distance = 0.55 * delta / Math.hypot(dx, dy);
          anchor = [0.5 + dx * distance, 0.5 + dy * distance];
        } else if (steering) {
          target = steering.map(value => value - (value - 0.5) * delta * 0.6);
        }
        move(nextFlightCamera(camera(), aspect(), span(), Number(speed.value), delta, anchor, target));
        recordingTime += delta;
        record();
      } else if (replaying) {
        playbackTime = Math.min(playbackTime + delta, flightDuration(take));
        if (playbackTime >= flightDuration(take)) replaying = false;
      } else return false;
      update();
      return true;
    },
    currentFrame() {
      return playbackTime === undefined ? undefined : flightState(take, playbackTime);
    },
    view() {
      return playbackTime === undefined ? undefined : drawReplay(playbackTime);
    },
    load(recording, autoplay = false) {
      stopReplay();
      draft = undefined;
      lookup = undefined;
      take = recording ? normalizeFlight(recording) : undefined;
      if (take) panel.hidden = false;
      automatic.checked = autoplay;
      if (autoplay) startReplay();
      update();
      requestFrame();
    }
  };
}
