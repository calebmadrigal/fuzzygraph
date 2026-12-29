// Browser-local video export with frame-indexed animation and timestamps.
import { animationPeriod, animationValue } from './equation_parameters.js';
import { BufferTarget, CanvasSource, Mp4OutputFormat, WebMOutputFormat, Output, Quality, canEncodeVideo, Input, BlobSource, MP4, WEBM, EncodedPacketSink, EncodedVideoPacketSource } from 'mediabunny';

export const VIDEO_FORMATS = [
    { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm', label: 'WebM' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm', label: 'WebM' },
    { mimeType: 'video/webm', extension: 'webm', label: 'WebM' }
];

export function supported_video_formats(Recorder = globalThis.MediaRecorder) {
    if (typeof Recorder !== 'function' || typeof Recorder.isTypeSupported !== 'function') return [];
    return VIDEO_FORMATS.filter(format => { try { return Recorder.isTypeSupported(format.mimeType); } catch { return false; } });
}

function validateVideoDimensions(width, height, fps) {
    if (![width, height].every(v => Number.isInteger(v) && v >= 2 && v <= 4096 && v % 2 === 0) || width * height > 12000000) {
        throw new Error('Choose even dimensions from 2 to 4096 pixels, up to 12 megapixels.');
    }
    if (!Number.isInteger(fps) || fps < 1 || fps > 60) throw new Error('Choose an integer FPS from 1 to 60.');
}

export function flight_video_plan(recordedDuration, { width, height, fps }) {
    validateVideoDimensions(width, height, fps);
    if (!Number.isFinite(recordedDuration) || recordedDuration <= 0 || recordedDuration > 300) {
        throw new Error('Choose a recorded flight up to five minutes long.');
    }
    const totalFrames = Math.ceil(recordedDuration * fps) + 1;
    return { width, height, fps, totalFrames, framesPerCycle: 2 * fps, duration: totalFrames / fps };
}

function gcd(a, b) {
    while (b !== 0n) [a, b] = [b, a % b];
    return a;
}

function sharedLoopFrames(tracks, fps) {
    let frames = 1n;
    for (const track of tracks) {
        // Express decimal speeds exactly, including scientific notation.
        const [mantissa, exponent = '0'] = String(track.speed).split('e');
        const [whole, fraction = ''] = mantissa.split('.');
        const scale = fraction.length - Number(exponent);
        const speed = BigInt(whole + fraction) * 10n ** BigInt(Math.max(0, -scale));
        const cycle = BigInt(animationPeriod(track)) * BigInt(fps) * 10n ** BigInt(Math.max(0, scale));

        // The reduced numerator is the first whole frame at a cycle boundary.
        const trackFrames = cycle / gcd(cycle, speed);
        frames = frames / gcd(frames, trackFrames) * trackFrames;
        if (frames > BigInt(300 * fps)) {
            throw new Error('The shortest shared loop exceeds five minutes. Adjust animation steps or speeds, or select one animation.');
        }
    }
    return Number(frames);
}

export function video_plan(tracks, { width, height, fps, cycles }) {
    if (!tracks.length) throw new Error('Add an animation or equation constant to export a video.');
    validateVideoDimensions(width, height, fps);
    if (!Number.isInteger(cycles) || cycles < 1 || cycles > 300) throw new Error('Choose 1–300 cycles.');
    const framesPerCycle = tracks.length === 1
        ? Math.max(1, Math.round(fps * animationPeriod(tracks[0]) / tracks[0].speed))
        : sharedLoopFrames(tracks, fps);
    const totalFrames = framesPerCycle * cycles;
    const duration = totalFrames / fps;
    if (duration > 300) throw new Error('Choose fewer cycles or a faster animation. Exports are limited to five minutes.');
    return { width, height, fps, cycles, framesPerCycle, totalFrames, duration };
}

// Start from the same step and direction as the live animation.
export function video_animation_value(track, frame, fps) {
    const elapsedSteps = Math.floor(frame * track.speed / fps);
    if (track.step != null && elapsedSteps === 0) return track.value;
    const step = ((track.step ?? 0) + elapsedSteps) % animationPeriod(track);
    return animationValue(track, step);
}

export function even_video_dimensions(width, height) {
    return { width: Math.max(2, Math.min(4096, Math.round(width / 2) * 2)), height: Math.max(2, Math.min(4096, Math.round(height / 2) * 2)) };
}

export function video_filename(name, extension) {
    const base = (name || '').trim().replace(/\.(png|mp4|webm|html?)$/i, '') || 'FuzzyGraph';
    return `${base}.${extension}`;
}

// Check actual encoder support at the requested dimensions, independently of MediaRecorder.
export async function video_export_formats(plan) {
    if (typeof globalThis.VideoEncoder === 'function' && typeof globalThis.VideoFrame === 'function') {
        const options = { width: plan.width, height: plan.height, frameRate: plan.fps, quality: new Quality({ bitrate: video_bitrate(plan) }) };
        const candidates = [
            { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4', codec: 'avc' },
            { mimeType: 'video/webm', extension: 'webm', label: 'WebM', codec: 'vp9' },
            { mimeType: 'video/webm', extension: 'webm', label: 'WebM', codec: 'vp8' }
        ];
        const supported = await Promise.all(candidates.map(async format => {
            try { return await canEncodeVideo(format.codec, options) ? format : null; } catch { return null; }
        }));
        if (supported.some(Boolean)) return supported.filter(Boolean);
    }
    return supported_video_formats().map(format => ({ ...format, live: true }));
}

function video_bitrate(plan) {
    return Math.round(Math.max(1000000, Math.min(40000000, plan.width * plan.height * plan.fps * 0.12)));
}

export async function record_video(options) {
    const { signal } = options;
    signal?.throwIfAborted();
    const formats = await video_export_formats(options.plan);
    signal?.throwIfAborted();
    if (!formats.length) throw new Error('Video export is not available in this browser. PNG and HTML saving are still available.');
    if (formats[0].live) return tag_recorded_video(await record_live_video(options), signal);
    return encode_video_frames(options, formats[0]);
}

function video_output(target, format) {
    const container = format.extension === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory', metadataFormat: 'mdta' }) : new WebMOutputFormat();
    const output = new Output({ format: container, target });
    output.setMetadataTags({ comment: 'Created with https://fuzzygraph.com', raw: { SOURCE: 'fuzzygraph.com' } });
    return output;
}

// MediaRecorder cannot set tags. Copy its compressed packets into a tagged container.
async function tag_recorded_video(result, signal) {
    const input = new Input({ source: new BlobSource(result.blob), formats: [MP4, WEBM] });
    let output, completed = false;
    try {
        signal?.throwIfAborted();
        const track = await input.getPrimaryVideoTrack();
        const codec = track && await track.getCodec();
        if (!codec) throw new Error('The browser produced a video with an unsupported codec.');
        const decoderConfig = await track.getDecoderConfig();
        if (!decoderConfig) throw new Error('The browser did not include the video codec configuration.');
        const target = new BufferTarget();
        output = video_output(target, result.format);
        const source = new EncodedVideoPacketSource(codec);
        output.addVideoTrack(source);
        await output.start();
        let count = 0;
        for await (const packet of new EncodedPacketSink(track).packets()) {
            signal?.throwIfAborted();
            await source.add(packet, { decoderConfig });
            if (++count % 128 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        }
        source.close();
        await output.finalize(); signal?.throwIfAborted();
        completed = true;
        return { ...result, blob: new Blob([target.buffer], { type: result.format.mimeType }) };
    } finally {
        input.dispose();
        if (output && !completed) await output.cancel().catch(() => {});
    }
}

async function encode_video_frames({ canvas, plan, drawFrame, signal, onProgress = () => {}, onFormat = () => {} }, format) {
    const target = new BufferTarget();
    const output = video_output(target, format);
    let cancelError, cancelPromise, bytes = 0, completed = false;
    function cancel(error) {
        if (cancelError) return;
        cancelError = error;
        cancelPromise = output.cancel().catch(() => {});
    }
    function aborted() { cancel(signal.reason || new DOMException('Video export cancelled.', 'AbortError')); }
    function visibility_changed() { if (document.hidden) cancel(new Error('Export stopped because this tab was hidden. Keep the tab visible and try again.')); }
    function check() { signal?.throwIfAborted(); if (cancelError) throw cancelError; }
    const source = new CanvasSource(canvas, {
        codec: format.codec, quality: new Quality({ bitrate: video_bitrate(plan) }),
        onEncodedPacket(packet) {
            bytes += packet.data.byteLength;
            if (bytes > 512 * 1024 * 1024) cancel(new Error('The video exceeded 512 MB. Choose fewer cycles or a lower resolution.'));
        }
    });
    output.addVideoTrack(source, { frameRate: plan.fps });
    signal?.addEventListener('abort', aborted, { once: true });
    document.addEventListener('visibilitychange', visibility_changed);
    try {
        check(); visibility_changed(); check();
        await output.start(); check(); onFormat(format);
        for (let frame = 0; frame < plan.totalFrames; frame++) {
            check(); drawFrame(frame);
            // Time belongs to the frame index, never to rendering or encoding speed.
            await source.add(frame / plan.fps, 1 / plan.fps, { keyFrame: frame % plan.framesPerCycle === 0 });
            check(); onProgress({ frame: frame + 1, total: plan.totalFrames, elapsed: (frame + 1) / plan.fps });
            // Let progress paint and cancellation run, including on slow renders.
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        source.close();
        await output.finalize(); check();
        const blob = new Blob([target.buffer], { type: format.mimeType });
        if (!blob.size) throw new Error('The browser produced an empty video. Try a smaller resolution.');
        completed = true;
        return { blob, format };
    } catch (error) { throw cancelError || error; }
    finally {
        signal?.removeEventListener('abort', aborted);
        document.removeEventListener('visibilitychange', visibility_changed);
        if (!completed) await (cancelPromise || output.cancel().catch(() => {}));
    }
}

function record_live_video({ canvas, plan, drawFrame, signal, onProgress = () => {}, onFormat = () => {} }) {
    const formats = supported_video_formats();
    if (!formats.length || typeof canvas.captureStream !== 'function') return Promise.reject(new Error('Video recording is not available in this browser. PNG and HTML saving are still available.'));
    return new Promise((resolve, reject) => {
        let stream, recorder, format, timer, startTimer, started = 0, lastFrame = -1, finished = false, settled = false, bytes = 0;
        const chunks = [], frameMilliseconds = 1000 / plan.fps;
        function cleanup() {
            clearTimeout(timer); clearTimeout(startTimer);
            signal?.removeEventListener('abort', aborted);
            document.removeEventListener('visibilitychange', visibility_changed);
            for (const track of stream?.getTracks() || []) track.stop();
        }
        function fail(error) {
            if (settled) return;
            settled = true; cleanup();
            if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch {} }
            reject(error);
        }
        function aborted() { fail(signal.reason || new DOMException('Video export cancelled.', 'AbortError')); }
        function visibility_changed() {
            if (document.hidden) fail(new Error('Recording stopped because this tab was hidden. Keep the tab visible and try again.'));
        }
        function finish() {
            if (settled || finished) return;
            finished = true;
            try {
                recorder.stop();
                timer = setTimeout(() => fail(new Error('The browser did not finish encoding. Try a smaller resolution.')), 15000);
            } catch (error) { fail(error); }
        }
        function tick() {
            if (settled) return;
            try {
                const elapsed = performance.now() - started;
                const frame = lastFrame + 1;
                if (frame >= plan.totalFrames) { finish(); return; }
                drawFrame(frame); lastFrame = frame;
                stream.getVideoTracks()[0].requestFrame?.();
                onProgress({ frame: frame + 1, total: plan.totalFrames, elapsed: Math.min(plan.duration, elapsed / 1000) });
                timer = setTimeout(tick, Math.max(frameMilliseconds, started + (frame + 1) * frameMilliseconds - performance.now()));
            } catch (error) { fail(error); }
        }
        try {
            if (signal?.aborted) { aborted(); return; }
            if (document.hidden) throw new Error('Keep this tab visible while recording.');
            drawFrame(0);
            stream = canvas.captureStream(0);
            if (typeof stream.getVideoTracks()[0]?.requestFrame !== 'function') {
                for (const track of stream.getTracks()) track.stop();
                stream = canvas.captureStream(plan.fps);
            }
            const bitrate = video_bitrate(plan);
            let startError;
            for (const candidate of formats) {
                try {
                    recorder = new MediaRecorder(stream, { mimeType: candidate.mimeType, videoBitsPerSecond: bitrate });
                    format = candidate;
                    recorder.ondataavailable = event => {
                        if (settled || !event.data.size) return;
                        chunks.push(event.data); bytes += event.data.size;
                        if (bytes > 512 * 1024 * 1024) fail(new Error('The video exceeded 512 MB. Choose fewer cycles or a lower resolution.'));
                    };
                    recorder.onerror = event => fail(new Error(event.error?.message || 'Video encoding failed. Try a smaller resolution or another browser.'));
                    recorder.onstop = () => {
                        if (settled) return;
                        if (!finished) { fail(new Error('Video recording was interrupted.')); return; }
                        const mimeType = recorder.mimeType || format.mimeType;
                        const blob = new Blob(chunks, { type: mimeType });
                        if (!blob.size) { fail(new Error('The browser produced an empty video. Try a smaller resolution.')); return; }
                        settled = true; cleanup();
                        resolve({ blob, format: { ...format, mimeType } });
                    };
                    recorder.onstart = () => {
                        if (settled) return;
                        clearTimeout(startTimer); started = performance.now(); onFormat(format); tick();
                    };
                    recorder.start(1000);
                    startError = null; break;
                } catch (error) { startError = error; recorder = null; }
            }
            if (!recorder) throw startError || new Error('No supported video encoder could be started.');
            signal?.addEventListener('abort', aborted, { once: true });
            document.addEventListener('visibilitychange', visibility_changed);
            startTimer = setTimeout(() => fail(new Error('The video encoder did not start. Try a smaller resolution.')), 15000);
        } catch (error) { fail(error); }
    });
}
