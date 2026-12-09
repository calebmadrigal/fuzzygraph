import { flightDuration, flightState } from './flight.js';
import { add_png_config, read_png_config } from './png.js';
import { PARAMETERS, clamp } from './settings.js';
import { animationVideo, encodeVideo, videoPlan } from './video.js';

const $ = id => document.getElementById(id);

function download(content, filename, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function archiveApp(source, project) {
    const payload = JSON.stringify(project).replaceAll('<', '\\u003c');
    return source.replace(/(<script\b[^>]*\bid=["']?savedProject\b[^>]*>)[\s\S]*?(<\/script>)/i,
        (_match, start, end) => start + payload + end);
}

function startupSource() {
    const clone = document.documentElement.cloneNode(true);
    return '<!doctype html>\n' + clone.outerHTML;
}

export function readStartup() {
    const hash = new URLSearchParams(location.hash.slice(1)).get('project');
    if (hash) return JSON.parse(hash);
    return JSON.parse($('savedProject').textContent);
}

export function bindFiles({ getProject, getStillProject, getAppProject, getFlight, getAspect, exportRenderer, loadProject, capture, toast }) {
    const original = startupSource();
    const openFile = async file => {
        if (!file) return;
        $('openError').textContent = '';
        try {
            if (file.size > 80 * 1024 * 1024) throw new Error('The selected file is larger than 80 MB.');
            let project;
            if (/\.png$/i.test(file.name) || file.type === 'image/png') {
                project = await read_png_config(file);
            } else if (/\.html?$/i.test(file.name) || file.type === 'text/html') {
                const page = new DOMParser().parseFromString(await file.text(), 'text/html');
                project = JSON.parse(page.getElementById('savedProject')?.textContent ?? 'null');
            } else {
                project = JSON.parse(await file.text());
            }
            loadProject(project);
            $('openModal').close();
            toast('Opened ' + file.name);
        } catch (error) {
            $('openError').textContent = error.message;
        }
    };

    $('downloadAppButton').addEventListener('click', () => {
        download(archiveApp(original, null), 'FuzzyGraph-Fractal.html', 'text/html');
        toast('Downloaded the offline app.');
    });
    $('showShareButton').addEventListener('click', () => {
        const url = location.protocol === 'file:' ? new URL('https://fuzzygraph.com/fractal/') : new URL(location.href);
        url.hash = new URLSearchParams({ project: JSON.stringify(getProject()) }).toString();
        $('shareURL').value = url.href;
        $('shareModal').showModal();
    });
    $('copyShareButton').addEventListener('click', async () => {
        const field = $('shareURL');
        try {
            await navigator.clipboard.writeText(field.value);
        } catch {
            field.select();
            if (!document.execCommand('copy')) {
                toast('Link selected. Copy it with your keyboard.');
                return;
            }
        }
        $('shareModal').close();
        toast('Copied link.');
    });

    const saveModal = $('saveModal');
    const saveFormat = $('saveFormat');
    const htmlFlightOption = $('htmlFlightOption');
    const includeRecordedFlight = $('includeRecordedFlight');
    const videoTrack = $('videoTrack');
    const videoOptions = $('videoOptions');
    const videoSummary = $('videoSummary');
    let busy = false;
    let controller;

    function videoSource(format) {
        if (format === 'animation-video') {
            return animationVideo(getProject(), videoTrack.value);
        }
        const flight = getFlight();
        if (!flight) throw new Error('Record a flight before exporting it.');
        return { duration: flightDuration(flight), at: time => flightState(flight, time) };
    }

    function readVideoPlan(format, source) {
        return videoPlan($('videoWidth').valueAsNumber, $('videoHeight').valueAsNumber, $('videoFPS').valueAsNumber,
            format === 'flight-video' ? source.duration : $('videoSeconds').valueAsNumber, format === 'flight-video');
    }

    function syncVideo(resetDimensions = false, resetDuration = false) {
        const format = saveFormat.value;
        const video = format === 'flight-video' || format === 'animation-video';
        const animation = format === 'animation-video';
        $('animationVideoOptions').hidden = !animation;
        videoOptions.hidden = !video;
        videoOptions.disabled = !video || busy;
        $('videoSeconds').disabled = !animation;
        videoTrack.disabled = !animation;
        if (!video) return;
        if (resetDimensions) {
            const aspect = format === 'flight-video' ? getFlight()?.aspect ?? getAspect() : getAspect();
            const even = value => clamp(2 * Math.round(value / 2), 64, 4096);
            $('videoWidth').value = even(Math.min(1920, aspect * 1080));
            $('videoHeight').value = even(Math.min(1080, 1920 / aspect));
        }
        try {
            const source = videoSource(format);
            if (animation && resetDuration) $('videoSeconds').value = source.duration;
            const plan = readVideoPlan(format, source);
            videoSummary.textContent = plan.frames.toLocaleString() + ' frames · ' +
                (+(plan.frames / plan.fps).toPrecision(5)) + ' seconds';
        } catch (error) {
            videoSummary.textContent = error.message;
        }
    }

    function syncFormat() {
        htmlFlightOption.hidden = saveFormat.value !== 'html' || !getFlight();
        syncVideo(true, true);
    }

    function openSave(format) {
        if (busy) return;
        $('saveError').textContent = '';
        $('videoProgress').hidden = true;
        const animations = getProject().timeline.tracks;
        const hasFlight = Boolean(getFlight());
        for (const option of saveFormat.options) {
            if (option.value.startsWith('flight-')) option.disabled = !hasFlight;
            if (option.value === 'animation-video') option.disabled = !animations.length;
        }
        videoTrack.replaceChildren(new Option('All animations', 'all'),
            ...animations.map(({ key }) => new Option(PARAMETERS[key].label, key)));
        if (format) saveFormat.value = format;
        if (saveFormat.selectedOptions[0]?.disabled) saveFormat.value = 'png';
        includeRecordedFlight.checked = false;
        syncFormat();
        saveModal.showModal();
    }

    $('showSaveButton').addEventListener('click', () => openSave());
    saveFormat.addEventListener('change', syncFormat);
    videoTrack.addEventListener('change', () => syncVideo(false, true));
    for (const id of ['videoSeconds', 'videoWidth', 'videoHeight', 'videoFPS']) {
        $(id).addEventListener('input', () => syncVideo());
    }
    $('cancelVideoButton').addEventListener('click', () => controller?.abort());
    saveModal.addEventListener('close', () => {
        // A delayed close event from a previous use must not cancel a reopened dialog.
        if (!saveModal.open) controller?.abort();
    });

    function setBusy(active, video) {
        busy = active;
        $('saveButton').disabled = active;
        saveFormat.disabled = active;
        $('saveFilename').disabled = active;
        $('cancelVideoButton').hidden = !active || !video;
        videoOptions.disabled = active || !video;
    }

    $('saveForm').addEventListener('submit', async event => {
        event.preventDefault();
        if (busy) return;
        const format = saveFormat.value;
        const name = $('saveFilename').value.trim().replace(/\.(png|json|html?|mp4|webm)$/i, '') || 'FuzzyGraph-Fractal';
        const video = format.endsWith('-video');
        $('saveError').textContent = '';
        $('videoProgress').hidden = true;
        setBusy(true, video);
        try {
            let filename;
            if (video) {
                const source = videoSource(format);
                const plan = readVideoPlan(format, source);
                const renderer = exportRenderer(plan.width, plan.height);
                controller = new AbortController();
                const { signal } = controller;
                $('videoProgressBar').max = plan.frames;
                $('videoProgressBar').value = 0;
                $('videoProgressText').textContent = 'Preparing video…';
                $('videoProgress').hidden = false;
                const { blob, extension } = await encodeVideo({
                    canvas: renderer.canvas,
                    plan,
                    draw: time => renderer.draw(source.at(time), signal),
                    signal,
                    onProgress(frame, total) {
                        $('videoProgressBar').value = frame;
                        $('videoProgressText').textContent = 'Rendered ' + frame.toLocaleString() + ' of ' + total.toLocaleString() + ' frames';
                    },
                });
                filename = name + '.' + extension;
                download(blob, filename);
                controller = undefined;
            } else if (format === 'html' || format === 'flight-html') {
                filename = name + '.html';
                const resumeReplay = format === 'flight-html';
                const includeFlight = resumeReplay || (!htmlFlightOption.hidden && includeRecordedFlight.checked);
                download(archiveApp(original, getAppProject({ includeFlight, resumeReplay })), filename, 'text/html');
            } else {
                const project = getStillProject();
                filename = name + '.' + format;
                if (format === 'png') download(await add_png_config(await capture(project), project), filename);
                if (format === 'json') download(JSON.stringify(project, null, 2), filename, 'application/json');
            }
            saveModal.close();
            toast('Saved ' + filename);
        } catch (error) {
            if (error.name === 'AbortError') {
                if (saveModal.open) $('saveError').textContent = 'Video export cancelled.';
            } else {
                $('saveError').textContent = error.message;
            }
        } finally {
            controller = undefined;
            $('videoProgress').hidden = true;
            setBusy(false, video);
        }
    });

    $('showOpenButton').addEventListener('click', () => {
        $('openError').textContent = '';
        $('openModal').showModal();
    });
    $('dropZone').addEventListener('click', () => $('openFile').click());
    $('openFile').addEventListener('change', () => {
        void openFile($('openFile').files[0]);
        $('openFile').value = '';
    });
    const zone = $('dropZone');
    zone.addEventListener('dragover', event => {
        event.preventDefault();
        zone.classList.add('drag-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', event => {
        event.preventDefault();
        zone.classList.remove('drag-over');
        void openFile(event.dataTransfer.files[0]);
    });
    return { openSave };
}
