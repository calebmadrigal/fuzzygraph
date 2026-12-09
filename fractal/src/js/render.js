import { complex, log } from 'mathjs';
import { compileRule, COMPLEX_GLSL } from './equation.js';
import { backgroundRGB, colorRange, createColorTable, paletteIndex } from './colors.js';
import { makeReferences, PERTURBATION_GLSL, REFERENCE_ROWS, REFERENCE_WIDTH } from './perturbation.js';
import { PARAMETERS, PRESETS, viewSpan } from './settings.js';

const vertexSource = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

function fragmentSource(rule, perturbation) {
    const quadratic = rule === PRESETS.mandelbrot.rule;
    return `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
uniform vec2 resolution, center, orientation, juliaC, colorBounds;
uniform vec2 pixelScale;
uniform float radiusSq, fuzzy, cycles, colorStart;
uniform bool julia, measure;
uniform int iterations;
uniform vec3 backgroundColor;
uniform sampler2D palette;

${COMPLEX_GLSL}
${perturbation ? '' : compileRule(rule).glsl}

vec4 interior() {
  return measure ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(backgroundColor, 1.0);
}

vec4 escapeColor(int step, float magSq) {
  float correction = 1.0 - log2(max(0.001, 0.5 * log(magSq)));
  float count = float(step) + (isnan(correction) || isinf(correction) ? 0.0 : fuzzy * correction);
  if (measure) {
    // Pack the smoothed count into RGB8 for the low-resolution range pass.
    int packedCount = 1 + int(round((count + 32.0) * 1024.0));
    return vec4(vec3(packedCount & 255, (packedCount >> 8) & 255, (packedCount >> 16) & 255) / 255.0, 1.0);
  }
  float band = clamp((count - colorBounds.x) / (colorBounds.y - colorBounds.x), 0.0, 1.0);
  int index = int(floor(colorStart + band * (256.0 * cycles - 1.0) + 0.5)) % 256;
  return texelFetch(palette, ivec2(index, 0), 0);
}

${quadratic ? `
bool mandelbrotInterior(vec2 c, float margin) {
  vec2 w = vec2(c.x - 0.25, c.y);
  vec2 bulb = c + vec2(1.0, 0.0);
  float q = dot(w, w);
  return q * (q + w.x) + margin < 0.25 * c.y * c.y || dot(bulb, bulb) + margin < 0.0625;
}
` : ''}
${perturbation ? PERTURBATION_GLSL : ''}

void main() {
  vec2 pixel = gl_FragCoord.xy - resolution * 0.5;
  vec2 offset = pixel * pixelScale;
  offset = vec2(offset.x * orientation.x - offset.y * orientation.y,
                offset.x * orientation.y + offset.y * orientation.x);
  ${quadratic ? `
  if (!julia && radiusSq >= 4.0 && mandelbrotInterior(center + offset, ${perturbation ? '4e-7' : '0.0'})) {
    outColor = interior();
    return;
  }
  ` : ''}
  ${perturbation ? `outColor = perturb(pixel);` : `
  vec2 p = center + offset;
  vec2 z = julia ? p : vec2(0.0);
  vec2 c = julia ? juliaC : p;
  for (int i = 0; i < ${PARAMETERS.iterations.max}; ++i) {
    if (i >= iterations) break;
    z = evolve(z, c, p, juliaC.x, juliaC.y);
    float magSq = dot(z, z);
    if (!(magSq <= radiusSq)) {
      outColor = escapeColor(i, magSq);
      return;
    }
  }
  outColor = interior();`}
}`;
}

function shader(gl, type, source) {
    const compiled = gl.createShader(type);
    gl.shaderSource(compiled, source);
    gl.compileShader(compiled);
    if (gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) return compiled;
    const error = gl.getShaderInfoLog(compiled);
    gl.deleteShader(compiled);
    throw new Error(error || 'Unable to compile the fractal shader.');
}

function makeGPU() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
    if (!gl) return null;
    const programs = new Map();
    const failed = new Set();
    const sampleSide = 64;
    const samples = new Uint8Array(sampleSide * sampleSide * 4);
    let vertex, texture, colors, sampleTarget, rangeKey, sampledRange;
    let referenceTexture, referenceKey, referenceLengths;

    function uploadReferences(state) {
        const { preset, centerX, centerY, iterations, escapeRadius, juliaR, juliaC } = state;
        const key = JSON.stringify([preset, centerX, centerY, iterations, escapeRadius,
            ...(preset === 'julia' ? [juliaR, juliaC] : [])]);
        if (key === referenceKey) return referenceLengths;
        gl.activeTexture(gl.TEXTURE1);
        if (!referenceTexture) {
            referenceTexture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, referenceTexture);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, REFERENCE_WIDTH, 2 * REFERENCE_ROWS);
        }
        const references = makeReferences(state);
        for (const [row, orbit] of references.entries()) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row * REFERENCE_ROWS, REFERENCE_WIDTH, orbit.rows, gl.RGBA, gl.FLOAT, orbit.data);
        }
        gl.activeTexture(gl.TEXTURE0);
        referenceKey = key;
        referenceLengths = [references[0].count, references[1]?.count ?? 0];
        return referenceLengths;
    }

    function setScale(uniforms, x, y) {
        gl.uniform2f(uniforms.pixelScale, x, y);
        gl.uniform2f(uniforms.pixelScaleLow, x - Math.fround(x), y - Math.fround(y));
    }

    function measureRange(key, uniforms, width, height, scale) {
        if (key === rangeKey) return sampledRange;
        gl.bindFramebuffer(gl.FRAMEBUFFER, sampleTarget);
        const factor = sampleSide / Math.max(width, height);
        const sampleWidth = Math.max(1, Math.round(width * factor));
        const sampleHeight = Math.max(1, Math.round(height * factor));
        // Keep the same area and aspect ratio despite rounding the probe dimensions.
        gl.viewport(0, 0, sampleWidth, sampleHeight);
        gl.uniform2f(uniforms.resolution, sampleWidth, sampleHeight);
        setScale(uniforms, scale * width / sampleWidth, scale * height / sampleHeight);
        gl.uniform1i(uniforms.measure, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, sampleWidth, sampleHeight, gl.RGBA, gl.UNSIGNED_BYTE, samples);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        let low = Infinity, high = -Infinity;
        for (let i = 0; i < sampleWidth * sampleHeight * 4; i += 4) {
            const packed = samples[i] | (samples[i + 1] << 8) | (samples[i + 2] << 16);
            if (!packed) continue;
            const value = (packed - 1) / 1024 - 32;
            low = Math.min(low, value);
            high = Math.max(high, value);
        }
        rangeKey = key;
        sampledRange = [low, high];
        return sampledRange;
    }

    function initialize() {
        vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
        sampleTarget = gl.createFramebuffer();
        const sampleColors = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, sampleColors);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, sampleSide, sampleSide);
        gl.bindFramebuffer(gl.FRAMEBUFFER, sampleTarget);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, sampleColors);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.disable(gl.DITHER);
        gl.activeTexture(gl.TEXTURE0);
        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 1);
    }

    canvas.addEventListener('webglcontextlost', event => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
        vertex = undefined;
        programs.clear();
        failed.clear();
        colors = undefined;
        rangeKey = undefined;
        referenceTexture = undefined;
        referenceKey = undefined;
    });

    function getProgram(key, rule, perturbation) {
        if (programs.has(key)) return programs.get(key);
        const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource(rule, perturbation));
        const program = gl.createProgram();
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const error = gl.getProgramInfoLog(program);
            gl.deleteProgram(program);
            throw new Error(error || 'Unable to link the fractal shader.');
        }
        if (programs.size >= 8) {
            const oldest = programs.keys().next().value;
            gl.deleteProgram(programs.get(oldest).program);
            programs.delete(oldest);
        }
        const uniforms = Object.fromEntries([
            'resolution', 'center', 'orientation', 'juliaC', 'colorBounds', 'pixelScale', 'radiusSq',
            'fuzzy', 'cycles', 'colorStart', 'julia', 'iterations', 'backgroundColor', 'measure',
            'referenceOrbit', 'referenceLengths', 'pixelScaleLow', 'orientationLow',
        ].map(name => [name, gl.getUniformLocation(program, name)]));
        const result = { program, uniforms };
        programs.set(key, result);
        return result;
    }

    return (state, width, height, palette, key, perturbation) => {
        const programKey = perturbation ? 'perturbation' : state.rule;
        if (gl.isContextLost() || failed.has(programKey)) return null;
        let compiled;
        try {
            if (!vertex) initialize();
            compiled = getProgram(programKey, state.rule, perturbation);
        } catch (error) {
            failed.add(programKey);
            console.warn('Using the CPU fractal renderer.', error);
            return null;
        }
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        const { program, uniforms: u } = compiled;
        const angle = state.rotationDegrees * Math.PI / 180;
        gl.useProgram(program);
        if (perturbation) {
            gl.uniform1i(u.referenceOrbit, 1);
            gl.uniform2i(u.referenceLengths, ...uploadReferences(state));
        }
        if (colors !== palette) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, palette);
            colors = palette;
        }
        gl.uniform2f(u.center, state.centerX, state.centerY);
        const cosine = Math.cos(angle), sine = Math.sin(angle);
        gl.uniform2f(u.orientation, cosine, sine);
        gl.uniform2f(u.orientationLow, cosine - Math.fround(cosine), sine - Math.fround(sine));
        gl.uniform2f(u.juliaC, state.juliaR, state.juliaC);
        gl.uniform1f(u.radiusSq, state.escapeRadius ** 2);
        gl.uniform1f(u.fuzzy, state.fuzzyLevel / 100);
        gl.uniform1f(u.cycles, state.colorCycles);
        gl.uniform1f(u.colorStart, state.colorStart);
        gl.uniform1i(u.julia, Number(state.preset === 'julia'));
        gl.uniform1i(u.iterations, state.iterations);
        gl.uniform3f(u.backgroundColor, ...backgroundRGB(state.backgroundColor).map(channel => channel / 255));
        const scale = viewSpan(state, width / height) / height;
        const autoRange = state.minOverrideEnabled && state.maxOverrideEnabled ? [Infinity, -Infinity]
            : measureRange(key, u, width, height, scale);
        const limits = colorRange(state, autoRange);
        gl.viewport(0, 0, width, height);
        gl.uniform2f(u.resolution, width, height);
        setScale(u, scale, scale);
        gl.uniform1i(u.measure, 0);
        gl.uniform2f(u.colorBounds, ...limits);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return { canvas, limits, backend: perturbation ? 'WebGL perturbation' : 'WebGL' };
    };
}

export function makeOrbit(state) {
    const julia = state.preset === 'julia';
    const radiusSq = state.escapeRadius ** 2;
    const quadratic = state.rule === PRESETS.mandelbrot.rule;
    const equation = quadratic ? null : compileRule(state.rule).cpu();
    const juliaConstant = julia && equation ? complex(state.juliaR, state.juliaC) : null;
    const scope = new Map([
        ['a', state.juliaR], ['b', state.juliaC], ['ln', log], ['PI', Math.PI], ['E', Math.E],
    ]);
    const fuzz = state.fuzzyLevel / 100;
    const escaped = (step, magnitudeSq) => {
        const correction = 1 - Math.log2(Math.max(0.001, Math.log(magnitudeSq) / 2));
        return step + (Number.isFinite(correction) ? fuzz * correction : 0);
    };

    return (x, y) => {
        if (quadratic) {
            if (!julia && radiusSq >= 4) {
                const dx = x - 0.25;
                const q = dx * dx + y * y;
                if (q * (q + dx) < 0.25 * y * y || (x + 1) ** 2 + y * y < 0.0625) return null;
            }
            const cr = julia ? state.juliaR : x;
            const ci = julia ? state.juliaC : y;
            let zr = julia ? x : 0;
            let zi = julia ? y : 0;
            for (let step = 0; step < state.iterations; step++) {
                const next = zr * zr - zi * zi + cr;
                zi = 2 * zr * zi + ci;
                zr = next;
                const magnitudeSq = zr * zr + zi * zi;
                if (!(magnitudeSq <= radiusSq)) return escaped(step, magnitudeSq);
            }
            return null;
        }
        const point = complex(x, y);
        let z = julia ? point : complex(0, 0);
        scope.set('p', point);
        scope.set('c', julia ? juliaConstant : point);
        for (let step = 0; step < state.iterations; step++) {
            scope.set('z', z);
            let value;
            try {
                value = equation.evaluate(scope);
            } catch {
                return step;
            }
            const re = typeof value === 'number' ? value : value.re;
            const im = typeof value === 'number' ? 0 : value.im;
            const magnitudeSq = re * re + im * im;
            if (!(magnitudeSq <= radiusSq)) return escaped(step, magnitudeSq);
            z = value;
        }
        return null;
    };
}

function cpuJob(state, width, height) {
    const orbit = makeOrbit(state);
    const counts = new Float32Array(width * height);
    const angle = state.rotationDegrees * Math.PI / 180;
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    const scale = viewSpan(state, width / height) / height;
    let index = 0;
    let low = Infinity, high = -Infinity;
    return {
        width, height, counts,
        get range() { return [low, high]; },
        slice(budget = 7) {
            const until = performance.now() + budget;
            do {
                const stop = Math.min(index + 32, width * height);
                for (; index < stop; index++) {
                    const dx = (index % width + 0.5 - width / 2) * scale;
                    const dy = (height / 2 - Math.floor(index / width) - 0.5) * scale;
                    const value = orbit(
                        state.centerX + (dx * cosine - dy * sine),
                        state.centerY + (dx * sine + dy * cosine),
                    );
                    counts[index] = value ?? NaN;
                    if (value !== null) {
                        if (value < low) low = value;
                        if (value > high) high = value;
                    }
                }
            } while (index < width * height && performance.now() < until);
            return index === width * height;
        },
    };
}

function paintCounts(job, ctx, state, palette, limits) {
    const { width, height, counts } = job;
    const image = ctx.createImageData(width, height);
    const rgb = backgroundRGB(state.backgroundColor);
    const { data } = image;
    for (let index = 0; index < counts.length; index++) {
        const color = Number.isNaN(counts[index]) ? -1 : 4 * paletteIndex(counts[index], limits, state);
        const pixel = index * 4;
        data[pixel] = color < 0 ? rgb[0] : palette[color];
        data[pixel + 1] = color < 0 ? rgb[1] : palette[color + 1];
        data[pixel + 2] = color < 0 ? rgb[2] : palette[color + 2];
        data[pixel + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
}

const paletteKeys = ['colorMap', 'reverseColor', 'invertColor', 'hueShiftDegrees', 'saturationPercent', 'luminosityPercent'];
const orbitKeys = ['preset', 'rule', 'iterations', 'escapeRadius', 'fuzzyLevel', 'juliaR', 'juliaC', 'centerX', 'centerY', 'zoom', 'rotationDegrees'];
const orbitKey = (state, width, height) => JSON.stringify([width, height, ...orbitKeys.map(name => state[name])]);
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

export function enoughPrecision(state, width, height) {
    // Leave several float32 ULPs between neighboring fragments, even near the frame's edges.
    const span = viewSpan(state, width / height);
    const magnitude = Math.max(Math.abs(state.centerX), Math.abs(state.centerY)) + span * Math.max(1, width / height);
    return span / height >= magnitude * 2 ** -22;
}

export function createRenderer(canvas, onRange) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const transfer = document.createElement('canvas');
    const transferCtx = transfer.getContext('2d', { alpha: false });
    const gpu = makeGPU();
    let palette, paletteKey, requested, cpuFrame, rendering = false, previous;
    let backend = 'WebGL';

    function getPalette(state) {
        const key = JSON.stringify(paletteKeys.map(name => state[name]));
        if (key !== paletteKey) {
            palette = createColorTable(state);
            paletteKey = key;
        }
        return palette;
    }

    function sizeCanvas(width, height) {
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
    }

    function presentCPU(request, job) {
        const { state, colors, width, height } = request;
        const limits = colorRange(state, job.range);
        sizeCanvas(width, height);
        if (job.width === width && job.height === height) {
            paintCounts(job, ctx, state, colors, limits);
        } else {
            transfer.width = job.width;
            transfer.height = job.height;
            paintCounts(job, transferCtx, state, colors, limits);
            ctx.drawImage(transfer, 0, 0, width, height);
        }
        onRange(limits);
    }

    async function paintCPU() {
        rendering = true;
        try {
            while (requested && requested.orbit !== cpuFrame?.key) {
                const request = requested;
                const { state, width, height, orbit } = request;
                const factor = Math.min(1, 300 / Math.max(width, height));
                const preview = cpuJob(state, Math.max(1, Math.round(width * factor)), Math.max(1, Math.round(height * factor)));
                // Finish the quick preview even while the camera is moving.
                while (requested && !preview.slice()) await nextFrame();
                if (!requested) break;
                cpuFrame = { key: orbit, best: preview };
                presentCPU(requested.orbit === orbit ? requested : request, preview);
                if (requested.orbit !== orbit || factor === 1) continue;

                // Refine at device resolution, giving newer camera positions priority.
                const detailed = cpuJob(state, width, height);
                while (requested?.orbit === orbit && !detailed.slice()) await nextFrame();
                if (requested?.orbit === orbit) {
                    cpuFrame.best = detailed;
                    presentCPU(requested, detailed);
                }
            }
        } finally {
            rendering = false;
        }
    }

    function gpuFrame(state, width, height, colors, orbit) {
        const perturbation = !enoughPrecision(state, width, height);
        if (perturbation && state.rule !== PRESETS.mandelbrot.rule) return null;
        return gpu?.(state, width, height, colors, orbit, perturbation);
    }

    function exportRenderer(width, height) {
        const output = document.createElement('canvas');
        output.width = width;
        output.height = height;
        const context = output.getContext('2d', { alpha: false });
        let cachedOrbit, cachedJob;

        return {
            canvas: output,
            async draw(state, signal) {
                signal?.throwIfAborted();
                const colors = getPalette(state);
                const orbit = orbitKey(state, width, height);
                const source = gpuFrame(state, width, height, colors, orbit);
                if (source) {
                    context.drawImage(source.canvas, 0, 0);
                    return;
                }
                if (cachedOrbit !== orbit) {
                    const live = cpuFrame?.key === orbit ? cpuFrame.best : undefined;
                    const job = live?.width === width && live.height === height ? live : cpuJob(state, width, height);
                    // Export only completed, native-resolution frames. Yield for progress and cancellation.
                    while (!job.slice(24)) {
                        await new Promise(resolve => setTimeout(resolve, 0));
                        signal?.throwIfAborted();
                    }
                    cachedOrbit = orbit;
                    cachedJob = job;
                }
                paintCounts(cachedJob, context, state, colors, colorRange(state, cachedJob.range));
            },
        };
    }

    return {
        getPalette,
        draw(state) {
            const ratio = devicePixelRatio || 1;
            const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
            const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
            const key = JSON.stringify([state, width, height]);
            if (key === previous) return backend;
            previous = key;
            const colors = getPalette(state);
            const orbit = orbitKey(state, width, height);
            const source = gpuFrame(state, width, height, colors, orbit);
            backend = source?.backend ?? 'CPU';
            if (source) {
                requested = undefined;
                cpuFrame = undefined;
                sizeCanvas(width, height);
                ctx.drawImage(source.canvas, 0, 0);
                onRange(source.limits);
            } else {
                requested = { state, width, height, colors, orbit };
                if (cpuFrame?.key === orbit) presentCPU(requested, cpuFrame.best);
                else if (!rendering) void paintCPU();
            }
            return backend;
        },
        exportRenderer,
        async capture(state) {
            const ratio = devicePixelRatio || 1;
            const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
            const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
            const output = exportRenderer(width, height);
            await output.draw(state);
            return new Promise((resolve, reject) => {
                output.canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Unable to encode the PNG.')), 'image/png');
            });
        },
    };
}
