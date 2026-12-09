import {
    BufferTarget, CanvasSource, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat,
    Output, Quality, WebMOutputFormat, canEncodeVideo,
} from 'mediabunny';
import { advanceTrack, effectiveSettings } from './settings.js';

export function animationVideo(project, selection) {
    const snapshot = structuredClone(project);
    const tracks = snapshot.timeline.tracks.filter(track => selection === 'all' || track.key === selection);
    if (!tracks.length) throw new Error('Add an animation before exporting a video.');
    return {
        duration: Math.max(...tracks.map(track => track.steps / track.speed)),
        at(time) {
            for (const track of tracks) {
                track.position = 0;
                advanceTrack(track, time * track.speed);
            }
            return effectiveSettings(snapshot);
        },
    };
}

export function videoPlan(width, height, fps, duration, includeEndpoint = false) {
    if (![width, height].every(size => Number.isInteger(size) && size >= 64 && size <= 4096 && size % 2 === 0)) {
        throw new Error('Use even video dimensions between 64 and 4096 pixels.');
    }
    if (!Number.isInteger(fps) || fps < 1 || fps > 120) throw new Error('Choose a frame rate between 1 and 120 FPS.');
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Enter a positive video duration.');
    const frames = Math.ceil(duration * fps) + Number(includeEndpoint);
    if (!Number.isSafeInteger(frames)) throw new Error('Choose a duration with a representable frame count.');
    return { width, height, fps, frames };
}

const bitrate = plan => Math.round(Math.max(1000000, Math.min(60000000, plan.width * plan.height * plan.fps * 0.19)));

async function findEncoder(plan) {
    if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return null;
    const config = { width: plan.width, height: plan.height, bitrate: bitrate(plan), frameRate: plan.fps };
    for (const [codec, extension] of [['avc', 'mp4'], ['vp9', 'webm'], ['vp8', 'webm']]) {
        try {
            if (await canEncodeVideo(codec, config)) return { codec, extension };
        } catch {
            // Try the other containers and the software fallback.
        }
    }
    return null;
}

async function webpPacket(canvas) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.96));
    if (blob?.type !== 'image/webp') throw new Error('This browser cannot encode video at the selected dimensions.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    // A lossy WebP stores one independently decodable VP8 frame in a RIFF chunk.
    for (let offset = 12; offset + 8 <= bytes.length;) {
        const size = view.getUint32(offset + 4, true);
        const start = offset + 8;
        if (start + size > bytes.length) break;
        if (view.getUint32(offset) === 0x56503820) return bytes.subarray(start, start + size);
        offset = start + size + (size % 2);
    }
    throw new Error('This browser cannot encode VP8 video frames.');
}

export async function encodeVideo({ canvas, plan, draw, signal, onProgress }) {
    const encoder = await findEncoder(plan);
    signal.throwIfAborted();
    const extension = encoder?.extension ?? 'webm';
    const target = new BufferTarget();
    const format = extension === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat();
    const output = new Output({ format, target });
    output.setMetadataTags({ comment: 'Created with FuzzyGraph / Fractal' });
    const source = encoder ? new CanvasSource(canvas, {
        codec: encoder.codec, quality: new Quality({ bitrate: bitrate(plan) }),
    }) : new EncodedVideoPacketSource('vp8');
    output.addVideoTrack(source, { frameRate: plan.fps });
    const frameDuration = 1 / plan.fps;
    let completed = false;
    try {
        await output.start();
        for (let frame = 0; frame < plan.frames; frame++) {
            signal.throwIfAborted();
            const time = frame / plan.fps;
            await draw(time);
            signal.throwIfAborted();
            if (encoder) {
                await source.add(time, frameDuration, { keyFrame: frame % (plan.fps * 2) === 0 });
            } else {
                const packet = await webpPacket(canvas);
                signal.throwIfAborted();
                const meta = frame === 0 ? { decoderConfig: { codec: 'vp8', codedWidth: plan.width, codedHeight: plan.height } } : undefined;
                await source.add(new EncodedPacket(packet, 'key', time, frameDuration, frame), meta);
            }
            onProgress(frame + 1, plan.frames);
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        signal.throwIfAborted();
        source.close();
        await output.finalize();
        signal.throwIfAborted();
        if (!target.buffer?.byteLength) throw new Error('The browser produced an empty video.');
        completed = true;
        return { blob: new Blob([target.buffer], { type: 'video/' + extension }), extension };
    } finally {
        if (!completed) await output.cancel().catch(() => {});
    }
}
