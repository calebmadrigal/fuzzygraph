import { parse } from 'mathjs';
import { compileRule, COMPLEX_GLSL } from '../../fractal/src/js/equation.js';
import { makeReferences, PERTURBATION_GLSL, REFERENCE_ROWS, REFERENCE_WIDTH } from '../../fractal/src/js/perturbation.js';
import { makeOrbit } from '../../fractal/src/js/render.js';
import { PARAMETERS, PRESETS } from '../../fractal/src/js/settings.js';

const iterationLimit = PARAMETERS.iterations.max;
const quadraticRule = PRESETS.mandelbrot.rule;
const aliases = new Map([['threshold', 'escape_radius'], ['c_re', 'julia_r'], ['c_im', 'julia_c']]);
const numericKeys = ['iterations', 'max_iterations', 'escape_radius', 'julia_r', 'julia_c'];

export const isFractalRow = source => /^(?:mandelbrot|julia)(?:\s*\(|\s*$)/i.test(source.trim());

function numericArgument(node) {
  if (node.isConstantNode && typeof node.value === 'number' && Number.isFinite(node.value)) return node.value;
  if (node.isOperatorNode && node.args.length === 1 && ['-', '+'].includes(node.op)) {
    const value = numericArgument(node.args[0]);
    if (value !== undefined) return node.op === '-' ? -value : value;
  }
  return undefined;
}

export function parseFractalRow(source, variables = new Map(), defaults = {}) {
  if (!isFractalRow(source)) return null;
  const ast = parse(source.trim());
  const preset = ast.name?.toLowerCase();
  if (!['mandelbrot', 'julia'].includes(preset) || !(ast.isSymbolNode || ast.isFunctionNode)) return null;
  const argumentsByKey = new Map();
  const variableNames = new Set();
  let legacy = true;
  let rule = quadraticRule;
  for (const arg of ast.args ?? []) {
    const originalKey = arg.object?.name?.toLowerCase();
    const key = aliases.get(originalKey) ?? originalKey;
    if (!arg.isAssignmentNode || arg.index || !key ||
        (key !== 'rule' && !numericKeys.includes(key)) || argumentsByKey.has(key)) {
      throw new Error('Use named fractal parameters such as iterations=160.');
    }
    const value = arg.value;
    if (originalKey === key && key !== 'max_iterations') legacy = false;
    if (key === 'rule') {
      if (!value.isConstantNode || typeof value.value !== 'string') {
        throw new Error('Put the evolution rule in quotes.');
      }
      rule = value.value.trim().replace(/^z(?:_?next)?\s*=\s*/i, '');
      if (rule.replace(/\s+/g, '') === 'z^2+c') rule = quadraticRule;
      argumentsByKey.set(key, rule);
      continue;
    }
    const number = numericArgument(value);
    if (number !== undefined) argumentsByKey.set(key, number);
    else if (value.isSymbolNode && !['x', 'y', 'r', 't'].includes(value.name)) {
      argumentsByKey.set(key, value.name);
      variableNames.add(value.name);
    } else throw new Error(`Use a number or variable name for ${key}.`);
  }
  const compiled = compileRule(rule);
  const func = {
    _source: source, _isFractal: true, _isMandelbrot: preset === 'mandelbrot', _isJulia: preset === 'julia',
    _parameterNames: [...variableNames], _parameterValues: variables,
    preset, rule, compiled, argumentsByKey, legacy, defaults
  };
  return func;
}

export function fractalState(func, zoom = 1) {
  const { preset, rule, legacy, argumentsByKey: args, defaults } = func;
  const read = (key, fallback) => {
    const value = args.get(key);
    return typeof value === 'string' ? (func._parameterValues.get(value) ?? 1) : (value ?? fallback);
  };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const maxIterations = clamp(Math.trunc(read('max_iterations', legacy ? (defaults.defaultMax ?? 1000) : 1000)), 1, iterationLimit);
  const iterations = clamp(Math.trunc(read('iterations', legacy ? maxIterations : 160)), 1, maxIterations);
  const radius = read('escape_radius', legacy ? (defaults.defaultThreshold ?? 100) : 4);
  const escapeRadius = clamp(legacy ? Math.abs(radius) : radius, legacy ? 1e-6 : 1.01, 1000);
  const juliaR = read('julia_r', legacy ? (defaults.defaultCRe ?? -0.796) : PRESETS.julia.juliaR);
  const juliaC = read('julia_c', legacy ? (defaults.defaultCIm ?? 0.185) : PRESETS.julia.juliaC);
  return { preset, rule, iterations, maxIterations, escapeRadius, juliaR, juliaC,
    fuzzyLevel: legacy && zoom <= 5000 ? 0 : 100, legacySeed: legacy && preset === 'mandelbrot' };
}

export function fractalCall(preset, settings = {}, rule = quadraticRule) {
  const { iterations = 160, maxIterations = 1000, escapeRadius = 4,
    juliaR = PRESETS.julia.juliaR, juliaC = PRESETS.julia.juliaC } = settings;
  const fields = [`iterations=${iterations}`, `max_iterations=${maxIterations}`, `escape_radius=${escapeRadius}`];
  if (preset === 'julia') fields.push(`julia_r=${juliaR}`, `julia_c=${juliaC}`);
  if (rule !== quadraticRule) fields.push(`rule=${JSON.stringify(rule)}`);
  return `${preset}(${fields.join(', ')})`;
}

export function fractalView(state, camera, radians, width, height) {
  const cosine = Math.cos(radians), sine = -Math.sin(radians);
  const centerX = camera.x * cosine - camera.y * sine;
  const centerY = camera.x * sine + camera.y * cosine;
  const scale = camera.height / height;
  const magnitude = Math.max(Math.abs(centerX), Math.abs(centerY)) + camera.height * Math.max(1, width / height);
  return { ...state, centerX, centerY, cosine, sine, scale, perturbation: scale < magnitude * 2 ** -22 };
}

function fragmentSource(func, perturbation) {
  const quadratic = func.rule === quadraticRule;
  return `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
uniform vec2 resolution, center, orientation, juliaC, pixelScale;
uniform float radiusSq, smoothing;
uniform int iterations, budget, stepOffset;
uniform bool julia, legacySeed;
${perturbation ? '' : COMPLEX_GLSL + func.compiled.glsl}

vec4 interior() { return vec4(float(budget), 0.0, 0.0, 1.0); }
vec4 escapeColor(int step, float magSq) {
  float correction = 1.0 - log2(max(0.001, 0.5 * log(magSq)));
  float count = float(max(0, step - stepOffset));
  if (!isnan(correction) && !isinf(correction)) count += smoothing * correction;
  return vec4(max(0.0, count), 0.0, 0.0, 1.0);
}

${perturbation ? PERTURBATION_GLSL : ''}

${quadratic ? `
bool mandelbrotInterior(vec2 c) {
  vec2 w = vec2(c.x - 0.25, c.y);
  vec2 bulb = c + vec2(1.0, 0.0);
  float q = dot(w, w);
  float margin = ${perturbation ? '4e-7' : '0.0'};
  return q * (q + w.x) + margin < 0.25 * c.y * c.y || dot(bulb, bulb) + margin < 0.0625;
}` : ''}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) - resolution * 0.5;
  vec2 offset = pixel * pixelScale;
  vec2 point = center + mat2(orientation.x, orientation.y, -orientation.y, orientation.x) * offset;
  ${quadratic ? `
  if (!julia && radiusSq >= 4.0 && mandelbrotInterior(point)) {
    outColor = interior();
    return;
  }` : ''}
  ${perturbation ? 'outColor = perturb(pixel);' : `
  vec2 z = julia || legacySeed ? point : vec2(0.0);
  vec2 c = julia ? juliaC : point;
  for (int i = 0; i < ${iterationLimit}; ++i) {
    if (i >= iterations) break;
    z = evolve(z, c, point, juliaC.x, juliaC.y);
    float magSq = dot(z, z);
    if (!(magSq <= radiusSq)) {
      outColor = escapeColor(i, magSq);
      return;
    }
  }
  outColor = interior();`}
}`;
}

export function createFractalFieldRenderer(gl, createProgram, vertexSource, vao) {
  const programs = new Map();
  const references = new Map();

  function referenceTexture(view, iterations) {
    const key = JSON.stringify([view.preset, view.centerX, view.centerY, iterations, view.escapeRadius,
      ...(view.preset === 'julia' ? [view.juliaR, view.juliaC] : [])]);
    if (references.has(key)) return references.get(key);
    const texture = gl.createTexture();
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, REFERENCE_WIDTH, 2 * REFERENCE_ROWS);
      const orbits = makeReferences({ ...view, iterations });
      for (const [row, orbit] of orbits.entries()) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row * REFERENCE_ROWS, REFERENCE_WIDTH, orbit.rows, gl.RGBA, gl.FLOAT, orbit.data);
      }
      if (references.size >= 8) {
        const oldest = references.keys().next().value;
        gl.deleteTexture(references.get(oldest).texture);
        references.delete(oldest);
      }
      const result = { texture, lengths: [orbits[0].count, orbits[1]?.count ?? 0] };
      references.set(key, result);
      return result;
    } catch (error) {
      gl.deleteTexture(texture);
      throw error;
    }
  }

  return function draw(func, view, width, height, framebuffer) {
    if (view.perturbation && func.rule !== quadraticRule) return null;
    const key = view.perturbation ? 'perturbation' : func.rule;
    let entry = programs.get(key);
    if (!entry) {
      const program = createProgram(gl, vertexSource, fragmentSource(func, view.perturbation));
      const uniforms = Object.fromEntries(['resolution', 'center', 'orientation', 'juliaC', 'pixelScale',
        'radiusSq', 'smoothing', 'iterations', 'budget', 'stepOffset', 'julia', 'legacySeed',
        'referenceOrbit', 'referenceLengths', 'pixelScaleLow', 'orientationLow']
        .map(name => [name, gl.getUniformLocation(program, name)]));
      if (programs.size >= 8) {
        const oldest = programs.keys().next().value;
        gl.deleteProgram(programs.get(oldest).program);
        programs.delete(oldest);
      }
      entry = { program, uniforms };
      programs.set(key, entry);
    }
    const { program, uniforms: u } = entry;
    const stepOffset = view.legacySeed && view.perturbation ? 1 : 0;
    const iterations = Math.min(iterationLimit, view.iterations + stepOffset);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, width, height);
    if (view.perturbation) {
      gl.activeTexture(gl.TEXTURE1);
      try {
        const { texture, lengths } = referenceTexture(view, iterations);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(u.referenceOrbit, 1);
        gl.uniform2i(u.referenceLengths, ...lengths);
      } finally {
        gl.activeTexture(gl.TEXTURE0);
      }
    }
    gl.uniform2f(u.resolution, width, height);
    gl.uniform2f(u.center, view.centerX, view.centerY);
    gl.uniform2f(u.orientation, view.cosine, view.sine);
    gl.uniform2f(u.orientationLow, view.cosine - Math.fround(view.cosine), view.sine - Math.fround(view.sine));
    gl.uniform2f(u.pixelScale, view.scale, view.scale);
    const scaleLow = view.scale - Math.fround(view.scale);
    gl.uniform2f(u.pixelScaleLow, scaleLow, scaleLow);
    gl.uniform2f(u.juliaC, view.juliaR, view.juliaC);
    gl.uniform1f(u.radiusSq, view.escapeRadius ** 2);
    gl.uniform1f(u.smoothing, view.fuzzyLevel / 100);
    gl.uniform1i(u.iterations, iterations);
    gl.uniform1i(u.budget, view.iterations);
    gl.uniform1i(u.stepOffset, stepOffset);
    gl.uniform1i(u.julia, Number(view.preset === 'julia'));
    gl.uniform1i(u.legacySeed, Number(view.legacySeed));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return view.perturbation ? 'WebGL perturbation' : 'WebGL fractal';
  };
}

function legacyOrbit(state) {
  const radiusSq = state.escapeRadius ** 2;
  return (x, y) => {
    let zr = x, zi = y;
    for (let step = 0; step < state.iterations; step++) {
      const next = zr * zr - zi * zi + x;
      zi = 2 * zr * zi + y;
      zr = next;
      const magSq = zr * zr + zi * zi;
      if (magSq > radiusSq) {
        const correction = 1 - Math.log2(Math.max(0.001, Math.log(magSq) / 2));
        return Math.max(0, step + (Number.isFinite(correction) ? state.fuzzyLevel / 100 * correction : 0));
      }
    }
    return state.iterations;
  };
}

export function calculateFractalCPU(view, width, height) {
  const orbit = view.legacySeed ? legacyOrbit(view) : makeOrbit(view);
  const pixelValues = new Float32Array(width * height);
  let min = Infinity, max = -Infinity;
  for (let y = 0; y < height; y++) {
    const dy = (height / 2 - y - 0.5) * view.scale;
    for (let x = 0; x < width; x++) {
      const dx = (x + 0.5 - width / 2) * view.scale;
      const value = Math.max(0, orbit(view.centerX + dx * view.cosine - dy * view.sine,
        view.centerY + dx * view.sine + dy * view.cosine) ?? view.iterations);
      pixelValues[y * width + x] = value;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  return { pixelValues, min, max, fromGPU: false, backend: 'CPU fractal' };
}
