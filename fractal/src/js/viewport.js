import { clamp, PARAMETERS, PRESETS, scaleZoom, viewOffset } from './settings.js';

const $ = id => document.getElementById(id);
const keys = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
    arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
const display = value => String(+value.toPrecision(16));

export function bindViewport(canvas, getState, moveCamera, requestDraw) {
    const held = new Set();
    const pointers = new Map();
    let flying = false;
    let steering = null;

    const aspect = () => canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const locate = event => {
        const rect = canvas.getBoundingClientRect();
        return [(event.clientX - rect.left) / Math.max(1, rect.width), (event.clientY - rect.top) / Math.max(1, rect.height)];
    };

    function navigate(state, factor, anchor = [0.5, 0.5], target = anchor) {
        const zoom = scaleZoom(state.zoom, factor);
        const [x, y] = viewOffset(state, aspect(), ...anchor);
        const [u, v] = viewOffset({ ...state, zoom }, aspect(), ...target);
        moveCamera({ zoom, centerX: state.centerX + (x - u), centerY: state.centerY + (y - v) });
    }

    function syncFlight() {
        canvas.classList.toggle('flying', flying);
        const cursor = $('flightCursor');
        cursor.hidden = !flying || !steering;
        if (!cursor.hidden) {
            cursor.style.left = 100 * steering[0] + '%';
            cursor.style.top = 100 * steering[1] + '%';
        }
    }

    function setFlight(active) {
        flying = active;
        steering = null;
        held.clear();
        syncFlight();
        requestDraw();
    }

    function setSidebar(open) {
        document.body.classList.toggle('sidebar-hidden', !open);
        $('openControlPanelButton').setAttribute('aria-expanded', String(open));
        $('hideControlPanelButton').setAttribute('aria-expanded', String(open));
        requestDraw();
    }

    function setFullscreen(active) {
        document.body.classList.toggle('fullscreen-mode', active);
        const button = $('fullscreenButton');
        button.setAttribute('aria-pressed', String(active));
        button.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
        button.setAttribute('aria-label', button.title);
        requestDraw();
    }

    $('zoomInButton').addEventListener('click', () => navigate(getState(), 1.35));
    $('zoomOutButton').addEventListener('click', () => navigate(getState(), 1 / 1.35));
    $('homeButton').addEventListener('click', () => {
        const { centerX, centerY } = PRESETS[getState().preset];
        moveCamera({ centerX, centerY, zoom: 100 });
    });
    $('gotoButton').addEventListener('click', () => {
        const state = getState();
        $('gotoX').value = state.centerX;
        $('gotoY').value = state.centerY;
        $('gotoZoom').value = state.zoom;
        for (const [id, key] of [['gotoX', 'centerX'], ['gotoY', 'centerY'], ['gotoZoom', 'zoom']]) {
            const input = $(id);
            input.min = PARAMETERS[key].min;
            if (PARAMETERS[key].max !== undefined) input.max = PARAMETERS[key].max;
        }
        $('gotoModal').showModal();
    });
    $('gotoForm').addEventListener('submit', event => {
        event.preventDefault();
        moveCamera({ centerX: $('gotoX').valueAsNumber, centerY: $('gotoY').valueAsNumber, zoom: $('gotoZoom').valueAsNumber });
        $('gotoModal').close();
    });

    $('hideControlPanelButton').addEventListener('click', () => {
        setSidebar(false);
        $('openControlPanelButton').focus();
    });
    $('openControlPanelButton').addEventListener('click', () => {
        setSidebar(true);
        $('hideControlPanelButton').focus();
    });
    $('fullscreenButton').addEventListener('click', async () => {
        if (document.fullscreenElement) {
            await document.exitFullscreen();
        } else if (document.body.classList.contains('fullscreen-mode')) {
            setFullscreen(false);
        } else {
            setFullscreen(true);
            try {
                await document.documentElement.requestFullscreen?.();
            } catch {
                // The expanded in-page view works in browsers without native fullscreen.
            }
        }
    });
    document.addEventListener('fullscreenchange', () => setFullscreen(Boolean(document.fullscreenElement)));

    canvas.addEventListener('wheel', event => {
        event.preventDefault();
        const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
        navigate(getState(), Math.exp(-clamp(event.deltaY * units, -500, 500) * 0.002), locate(event));
    }, { passive: false });
    canvas.addEventListener('pointerdown', event => {
        if (event.button !== 0 || pointers.size === 2) return;
        canvas.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, locate(event));
    });
    canvas.addEventListener('pointermove', event => {
        const point = locate(event);
        const state = getState();
        $('coordinates').hidden = false;
        const [x, y] = viewOffset(state, aspect(), ...point);
        $('coordinates').textContent = 'X ' + display(state.centerX + x) + '  Y ' + display(state.centerY + y);
        if (flying) {
            steering = point.every(component => component >= 0 && component <= 1) ? point : null;
            syncFlight();
        }

        const old = pointers.get(event.pointerId);
        if (!old) return;
        pointers.set(event.pointerId, point);
        if (pointers.size === 1) {
            if (!flying) navigate(state, 1, old, point);
            return;
        }
        const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1];
        const distance = ([a, b]) => Math.hypot((a - other[0]) * aspect(), b - other[1]);
        const midpoint = ([a, b]) => [(a + other[0]) / 2, (b + other[1]) / 2];
        if (distance(old) > 0) navigate(state, distance(point) / distance(old), midpoint(old), midpoint(point));
    });
    for (const type of ['lostpointercapture', 'pointerup', 'pointercancel']) {
        canvas.addEventListener(type, event => {
            pointers.delete(event.pointerId);
            if (event.pointerType !== 'mouse') {
                steering = null;
                syncFlight();
            }
        });
    }
    canvas.addEventListener('pointerleave', () => {
        steering = null;
        $('coordinates').hidden = true;
        syncFlight();
    });
    window.addEventListener('blur', () => held.clear());
    window.addEventListener('keyup', event => held.delete(event.key.toLowerCase()));
    window.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !document.fullscreenElement) setFullscreen(false);
        if (!flying || document.querySelector('dialog[open]') || event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable]')) return;
        const key = event.key.toLowerCase();
        if (Object.hasOwn(keys, key)) {
            held.add(key);
            event.preventDefault();
        }
    });

    return {
        get flying() { return flying; },
        start() { setFlight(true); },
        stop() { setFlight(false); },
        advance(delta) {
            if (!flying || !delta) return;
            const state = getState();
            const factor = 2 ** (state.zoomSpeed * delta);
            const dx = [...held].reduce((sum, key) => sum + keys[key][0], 0);
            const dy = [...held].reduce((sum, key) => sum + keys[key][1], 0);
            if (dx || dy) {
                const speed = 0.55 * delta / Math.hypot(dx, dy);
                navigate(state, factor, [0.5 + dx * speed, 0.5 + dy * speed], [0.5, 0.5]);
            } else if (steering) {
                const [x, y] = steering;
                // Keep the pointer as the zoom anchor while gently steering the center toward it.
                navigate(state, factor, steering, [x - (x - 0.5) * delta * 0.6, y - (y - 0.5) * delta * 0.6]);
            } else {
                navigate(state, factor);
            }
        },
    };
}
