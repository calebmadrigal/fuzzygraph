// fuzzygraph_glsl.js
// Logic to draw fuzzy graphs on a canvas using GLSL fragment shading

import { create, all } from 'mathjs';
const math = create(all);

// import { evaluate_cmap } from './js-colormaps.js';
import { COLOR_TABLE_SIZE, getGraphColormap } from './ga_color.js';
import { compileEquationToGLSL, COMPLEX_GLSL } from './equation_glsl.js';
import { calculateFractalCPU, createFractalFieldRenderer, fractalState, fractalView, parseFractalRow } from './fractal_rows.js';
import { normalizeTileSettings, TILE_MODES, tileSamplePixel, TILE_GLSL } from './tiles.js';
import { DITHER_MODES, ditherThresholds, FILTER_GLSL, activeFilters } from './filters.js';
import { combineEquationValues, DEFAULT_COMBINE_MODE, equationSmoothingExponent, RESIDUAL_LIMIT } from './equations.js';

export const ZOOM_RATE = 1.5;
export const MAX_FUZZY = 200;

export function isMandelbrotEquation(eqStr) {
  if (!eqStr || typeof eqStr !== 'string') return false;
  return /^mandelbrot(?:\s*\(|\s*$)/i.test(eqStr.trim());
}

export function isJuliaEquation(eqStr) {
  if (!eqStr || typeof eqStr !== 'string') return false;
  return /^julia(?:\s*\(|\s*$)/i.test(eqStr.trim());
}

export function parseMandelbrotParams(source, options = {}) {
  const { iterations: maxVal, escapeRadius: thresholdVal } = fractalState(parseFractalRow(source, new Map(), options));
  options.onParamsParsed?.({ maxVal, thresholdVal });
  return { maxVal, thresholdVal };
}

export function createMandelbrotFunction(source, options = {}) {
  const func = parseFractalRow(source, new Map(), options);
  const { iterations, escapeRadius } = fractalState(func);
  return { ...func, maxIterations: iterations, threshold: escapeRadius };
}

export function parseJuliaParams(source, options = {}) {
  const { iterations: maxVal, escapeRadius: thresholdVal, juliaR: cRe, juliaC: cIm } =
    fractalState(parseFractalRow(source, new Map(), options));
  options.onParamsParsed?.({ maxVal, thresholdVal, cRe, cIm });
  return { maxVal, thresholdVal, cRe, cIm };
}

export function createJuliaFunction(source, options = {}) {
  const func = parseFractalRow(source, new Map(), options);
  const { iterations, escapeRadius, juliaR, juliaC } = fractalState(func);
  return { ...func, maxIterations: iterations, threshold: escapeRadius, cRe: juliaR, cIm: juliaC };
}

// // // // // // // Math stuff

export function makeLinearMapper(inRange, outRange, intOut) {
  const inDelta = inRange[1] - inRange[0];
  const outDelta = outRange[1] - outRange[0];
  const m = (outDelta / inDelta);
  const b = outRange[0] - m * inRange[0];

  if (intOut) {
    var linearMapper = function(val) {
      return Math.round(m * val + b);
    }
  }
  else {
    var linearMapper = function(val) {
      return m * val + b;
    }
  }

  return linearMapper;
}

export function cartesian_to_polar(x, y) {
  const r = math.sqrt(x**2 + y**2);
  var theta = math.atan2(y, x);
  if (theta < 0) theta += 2 * Math.PI;
  return {'r': r, 't': theta};
}

const coordinateNames = new Set(['x', 'y', 'r', 't']);

export function parsePolarEquationString(source) {
  return parseMathEquation(source, new Map(), true);
}

function isJsFunction(eq_str) {
  if (typeof eq_str !== 'string') return false;

  try {
    const fn = new Function(`return (${eq_str});`)();
    return typeof fn === 'function';
  } catch {
    return false;
  }
}

function getFunctionFromCode(jsCode) {
  return eval(`(function(){ ${jsCode}; return f; })()`);
}

export function parseEquationString(source, parameterValues = new Map()) {
  if ((source.includes('=>') || /^\s*\(?\s*function\b/.test(source)) && isJsFunction(source)) {
    const fn = getFunctionFromCode(source);
    if (fn) {
      fn._source = source;
      fn._isPolar = false;
      fn._isJsFunction = true;
    }
    return fn;
  }
  return parseMathEquation(source, parameterValues);
}

function parseMathEquation(source, parameterValues, forcePolar = false) {
  // A single-letter coefficient can sit directly next to a coordinate, as in ax^2.
  const equation = source.trim().replace(/\s+/g, ' ')
    .replace(/\b([A-Za-z])([xyrt])\b(?!\s*\()/g, '$1*$2');
  const sides = equation.split(equation.includes('≈') ? '≈' : '=');
  if (sides.length !== 2) return null;

  try {
    const expressions = sides.map(side => math.parse(side));
    const symbols = new Set();
    for (const expression of expressions) {
      expression.traverse((node, path, parent) => {
        if (node.isSymbolNode && !(parent?.isFunctionNode && path === 'fn')) symbols.add(node.name);
      });
    }
    const isPolar = forcePolar || symbols.has('r') || symbols.has('t');
    const names = [...symbols].filter(name => !coordinateNames.has(name) && !Object.hasOwn(math, name));
    const [left, right] = expressions.map(expression => expression.compile());
    const scope = new Map();

    function evaluate(x, y) {
      scope.set('x', x);
      scope.set('y', y);
      if (isPolar) {
        const { r, t } = cartesian_to_polar(x, y);
        scope.set('r', r);
        scope.set('t', t);
      }
      for (const name of names) scope.set(name, parameterValues.get(name) ?? 1);
      return Math.abs(math.re(left.evaluate(scope)) - math.re(right.evaluate(scope)));
    }

    evaluate(0.01, 0.01);
    const residual = (x, y) => {
      try {
        return evaluate(x, y);
      } catch {
        return NaN;
      }
    };
    residual._source = equation;
    residual._isPolar = isPolar;
    residual._isJsFunction = false;
    residual._parameterNames = names;
    residual._parameterValues = parameterValues;
    return residual;
  } catch {
    return null;
  }
}

export function getXMin(xWidth, xCenter) {
  return -1 * xWidth / 2 + xCenter;
}

export function getXMax(xWidth, xCenter) {
  return xWidth / 2 + xCenter;
}

export function getYMin(yHeight, yCenter) {
  return -1 * yHeight / 2 + yCenter;
}

export function getYMax(yHeight, yCenter) {
  return yHeight / 2 + yCenter;
}

export function getHeightToWidthMultiplier(xWidth, yHeight) {
  return xWidth / yHeight;
}

export function getXWidth(yHeight, canvasWidth, canvasHeight) {
  return yHeight * getHeightToWidthMultiplier(canvasWidth, canvasHeight);
}

export function calcWindowBounds(xCenter, yCenter, yHeight, canvasWidth, canvasHeight) {
  var xWidth = getXWidth(yHeight, canvasWidth, canvasHeight);

  return {
    'xMin': getXMin(xWidth, xCenter),
    'xMax': getXMax(xWidth, xCenter),
    'yMin': getYMin(yHeight, yCenter),
    'yMax': getYMax(yHeight, yCenter)
  };
}

function glslNumber(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new Error(`Non-finite numeric literal: ${val}`);
  }
  if (Number.isInteger(num) && !/e/i.test(String(num))) {
    return `${num}.0`;
  }
  return `${num}`;
}

function parameterUniformName(equationIndex, parameterIndex) {
  return `uEquationParameter${equationIndex}_${parameterIndex}`;
}

function buildResidualFunction(func, index) {
  const uniforms = new Map((func._parameterNames ?? []).map((name, position) =>
    [name, parameterUniformName(index, position)]));
  const compiled = compileEquationToGLSL(func._source, uniforms);
  const declarations = [...uniforms.values()].map(name => `uniform float ${name};`).join('\n');
  const polarPrelude = func._isPolar ? `
    float r = length(vec2(x, y));
    float t = atan(y, x);
    if (t < 0.0) { t += 6.28318530718; }
  ` : '';
  return `
${declarations}
float equation${index}(float x, float y) {
${polarPrelude}
${compiled.statements}
  return ${compiled.expression};
}`;
}

function residualSmoothingGLSL(smoothing, raw, residual) {
  if (!smoothing) return '';
  const exponent = glslNumber(equationSmoothingExponent(smoothing));
  return `if (!isnan(${raw}) && !isinf(${raw})) {
    ${residual} = min(pow(${residual}, ${exponent}), ${glslNumber(RESIDUAL_LIMIT)});
  }`;
}

function buildEvalShader(equations, mode) {
  const functions = equations.map(({ func }, index) => buildResidualFunction(func, index));
  const limit = glslNumber(RESIDUAL_LIMIT);
  let combination = 'float val = equation0(point.x, point.y);';
  if (mode) {
    const initial = mode === 'overlay' ? limit : '0.0';
    const combine = {
      multiply: 'if (residual == 0.0) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; } val += weight * log(residual);',
      overlay: 'val = min(val, residual * weight);',
      intersection: 'val = max(val, residual * weight);',
      addition: 'val = val + residual * weight;',
    }[mode];
    const terms = equations.map(({ weight, rotation = 0, smoothing = 0 }, index) => {
      const cosine = glslNumber(Math.cos(rotation)), sine = glslNumber(-Math.sin(rotation));
      const rowRotation = `vec2(${cosine}, ${sine})`;
      functions.push(`
float sampleEquation${index}(vec2 point) {
  vec2 p = rotatePoint(point, ${rowRotation});
  return equation${index}(p.x, p.y);
}`);
      return `{
        float rawResidual = sampleEquation${index}(point);
        float residual = isnan(rawResidual) ? ${limit} : min(rawResidual, ${limit});
        ${residualSmoothingGLSL(smoothing, 'rawResidual', 'residual')}
        float weight = ${glslNumber(weight)};
        ${combine}
      }`;
    });
    combination = `
      float val = ${initial};
      ${terms.join('\n')}
      ${mode === 'multiply' ? `val = exp(min(val, log(${limit}))); ` : `val = min(val, ${limit});`}
    `;
  }
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uResolution;
uniform vec4 uBounds;
uniform vec2 uRotation;
${COMPLEX_GLSL}
vec2 rotatePoint(vec2 point, vec2 rotation) {
  return mat2(rotation.x, rotation.y, -rotation.y, rotation.x) * point;
}
vec2 graphPoint(vec2 frag) {
  float rawX = mix(uBounds.x, uBounds.y, frag.x / uResolution.x);
  float rawY = mix(uBounds.z, uBounds.w, (uResolution.y - frag.y) / uResolution.y);
  return rotatePoint(vec2(rawX, rawY), uRotation);
}
${functions.join('\n')}
void main() {
  vec2 point = graphPoint(gl_FragCoord.xy);
  ${combination}
  outColor = vec4(val, 0.0, 0.0, 1.0);
}`;
}

function ensureValueResources(gl, width, height) {
  const sameSize = glState.valueSize && glState.valueSize.width === width && glState.valueSize.height === height;
  const needsTex = !glState.valuesTex;
  if (!needsTex && sameSize) {
    return;
  }
  glState.lastField = null;
  if (needsTex) {
    glState.valuesTex = gl.createTexture();
    glState.valueFbo = gl.createFramebuffer();
  }
  gl.bindTexture(gl.TEXTURE_2D, glState.valuesTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, width, height, 0, gl.RED, gl.FLOAT, null);
  glState.valueSize = { width, height };

  gl.bindFramebuffer(gl.FRAMEBUFFER, glState.valueFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glState.valuesTex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error('Failed to create framebuffer for evaluation.');
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

function getEvalProgram(gl, equations, mode) {
  const key = JSON.stringify([mode, equations.map(({ func, weight, rotation, smoothing }) =>
    [func._source, func._isPolar, func._parameterNames, weight, rotation, smoothing])]);
  const programs = glState.evalPrograms;
  const cached = programs.get(key);
  if (cached) {
    programs.delete(key);
    programs.set(key, cached);
    return cached;
  }
  const program = createProgram(gl, VERT_SRC, buildEvalShader(equations, mode));
  program._parameterLocations = equations.map(({ func }, index) =>
    (func._parameterNames ?? []).map((_, position) =>
      gl.getUniformLocation(program, parameterUniformName(index, position))));
  if (programs.size >= 32) {
    const oldest = programs.keys().next().value;
    gl.deleteProgram(programs.get(oldest));
    programs.delete(oldest);
  }
  programs.set(key, program);
  return program;
}

function readValues(gl, width, height) {
  const pixelValues = new Float32Array(width * height);
  gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, pixelValues);
  let min = Infinity, max = -Infinity;
  for (const value of pixelValues) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { pixelValues, min, max, fromGPU: true };
}

function evaluateResidualsToTexture(equations, mode, windowBounds, width, height, cosTheta, sinTheta) {
  ensureGL(width, height);
  const gl = glState.gl;
  drawResiduals(equations, mode, windowBounds, width, height, cosTheta, sinTheta, glState.valueFbo);
  return readValues(gl, width, height);
}

function drawResiduals(equations, mode, windowBounds, width, height, cosTheta, sinTheta, framebuffer) {
  const gl = glState.gl;
  const program = getEvalProgram(gl, equations, mode);
  gl.useProgram(program);
  gl.bindVertexArray(glState.vao);
  gl.viewport(0, 0, width, height);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);

  gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), width, height);
  gl.uniform4f(gl.getUniformLocation(program, 'uBounds'), windowBounds.xMin, windowBounds.xMax, windowBounds.yMin, windowBounds.yMax);
  gl.uniform2f(gl.getUniformLocation(program, 'uRotation'), cosTheta, sinTheta);
  for (const [index, { func }] of equations.entries()) {
    program._parameterLocations[index].forEach((location, position) => {
      gl.uniform1f(location, func._parameterValues.get(func._parameterNames[position]) ?? 1);
    });
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function boundsCamera(bounds) {
  return { x: (bounds.xMin + bounds.xMax) / 2, y: (bounds.yMin + bounds.yMax) / 2,
    height: bounds.yMax - bounds.yMin };
}

function fractalGPU(func, view, width, height, framebuffer) {
  glState.fractalRenderer ??= createFractalFieldRenderer(glState.gl, createProgram, VERT_SRC, glState.vao);
  return glState.fractalRenderer(func, view, width, height, framebuffer);
}

function floatTarget(width, height, target) {
  const gl = glState.gl;
  target ??= { texture: gl.createTexture(), framebuffer: gl.createFramebuffer() };
  if (target.width === width && target.height === height) return target;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, width, height, 0, gl.RED, gl.FLOAT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Fractal field texture unavailable.');
  target.width = width;
  target.height = height;
  return target;
}

// Once a fractal is present, combine each equation's field on the GPU. The final
// palette pass can use the resulting texture without a full-resolution readback.
function composeFields(equations, mode, fields, width, height) {
  const gl = glState.gl;
  const key = JSON.stringify([mode, equations.map(({ weight, smoothing }) => [weight, smoothing])]);
  let program = glState.composeProgram;
  if (program?._key !== key) {
    const limit = glslNumber(RESIDUAL_LIMIT);
    const operation = {
      multiply: 'if (v == 0.0) { outColor = vec4(0.0); return; } result += weight * log(v);',
      overlay: 'result = min(result, weight * v);',
      intersection: 'result = max(result, weight * v);',
      addition: 'result += weight * v;'
    }[mode];
    const declarations = equations.map((_, index) => `uniform highp sampler2D field${index};`).join('\n');
    const terms = equations.map(({ weight, smoothing = 0 }, index) => `{
      float raw = texelFetch(field${index}, p, 0).r;
      float v = bounded(raw);
      ${residualSmoothingGLSL(smoothing, 'raw', 'v')}
      float weight = ${glslNumber(weight)};
      ${operation}
    }`).join('\n');
    const source = `#version 300 es
precision highp float;
out vec4 outColor;
${declarations}
float bounded(float v) { return isnan(v) ? ${limit} : min(abs(v), ${limit}); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float result = ${mode === 'overlay' ? limit : '0.0'};
  ${terms}
  outColor = vec4(${mode === 'multiply' ? `exp(min(result, log(${limit})))` : `min(result, ${limit})`}, 0.0, 0.0, 1.0);
}`;
    program = createProgram(gl, VERT_SRC, source);
    if (glState.composeProgram) gl.deleteProgram(glState.composeProgram);
    program._key = key;
    glState.composeProgram = program;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, glState.valueFbo);
  gl.viewport(0, 0, width, height);
  gl.useProgram(program);
  gl.bindVertexArray(glState.vao);
  for (const [index, field] of fields.entries()) {
    gl.activeTexture(gl.TEXTURE0 + index);
    gl.bindTexture(gl.TEXTURE_2D, field.texture);
    gl.uniform1i(gl.getUniformLocation(program, `field${index}`), index);
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.activeTexture(gl.TEXTURE0);
}

function sampleFieldRange(backend) {
  const gl = glState.gl;
  const size = 64;
  glState.rangeTarget = floatTarget(size, size, glState.rangeTarget);
  glState.rangeProgram ??= createProgram(gl, VERT_SRC, `#version 300 es
precision highp float;
uniform highp sampler2D source;
out vec4 color;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy / ${size}.0 * vec2(textureSize(source, 0)));
  color = vec4(texelFetch(source, p, 0).r, 0.0, 0.0, 1.0);
}`);
  const program = glState.rangeProgram;
  gl.bindFramebuffer(gl.FRAMEBUFFER, glState.rangeTarget.framebuffer);
  gl.viewport(0, 0, size, size);
  gl.useProgram(program);
  gl.bindVertexArray(glState.vao);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, glState.valuesTex);
  gl.uniform1i(gl.getUniformLocation(program, 'source'), 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const { min, max } = readValues(gl, size, size);
  const generation = glState.displayGeneration;
  const sample = new Float32Array(1);
  return { min, max, fromGPU: true, backend, pixelValues: [], sample(x, y) {
    if (generation !== glState.displayGeneration) return undefined;
    gl.bindFramebuffer(gl.FRAMEBUFFER, glState.valueFbo);
    gl.readPixels(x, y, 1, 1, gl.RED, gl.FLOAT, sample);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return sample[0];
  } };
}

function evaluateFractalLayers(equations, mode, bounds, width, height, rotation, zoom, camera, fast) {
  ensureGL(width, height);
  const gl = glState.gl;
  const combined = equations.length > 1 || equations[0].weight !== 1 || Boolean(equations[0].smoothing);
  if (combined && equations.length > gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)) return null;
  const fields = [];
  const backends = new Set();
  glState.fractalLayers ??= [];
  const layerCount = combined ? equations.length : 0;
  while (glState.fractalLayers.length > layerCount) {
    const old = glState.fractalLayers.pop();
    gl.deleteFramebuffer(old.framebuffer);
    gl.deleteTexture(old.texture);
  }
  for (const [index, row] of equations.entries()) {
    const { func } = row;
    const angle = rotation + (row.rotation ?? 0);
    let framebuffer = glState.valueFbo;
    if (combined) {
      const field = floatTarget(width, height, glState.fractalLayers[index]);
      glState.fractalLayers[index] = field;
      fields.push(field);
      framebuffer = field.framebuffer;
    }
    if (func._isFractal) {
      const view = fractalView(fractalState(func, zoom), camera, angle, width, height);
      const backend = fractalGPU(func, view, width, height, framebuffer);
      if (!backend) return null;
      backends.add(backend);
    } else {
      if (!canEvaluateEquationOnGPU(func)) return null;
      drawResiduals([{ func }], null, bounds, width, height, Math.cos(angle), -Math.sin(angle), framebuffer);
    }
  }
  if (combined) composeFields(equations, mode, fields, width, height);
  const backend = [...backends].join(' + ');
  return fast ? sampleFieldRange(backend) : { ...readValues(gl, width, height), backend };
}

export function calculateFuncForWindow(func, windowBounds, canvasWidth, canvasHeight, rotationRadians = 0, zoomLevel = 1, camera = boundsCamera(windowBounds)) {
  glState.lastField = null;
  if (func._isFractal) {
    const view = fractalView(fractalState(func, zoomLevel), camera, rotationRadians, canvasWidth, canvasHeight);
    if (typeof document !== 'undefined') {
      try {
        ensureGL(canvasWidth, canvasHeight);
        const backend = fractalGPU(func, view, canvasWidth, canvasHeight, glState.valueFbo);
        if (backend) return { ...readValues(glState.gl, canvasWidth, canvasHeight), backend };
      } catch (error) {
        console.warn('Using the CPU fractal renderer:', error);
      }
    }
    return calculateFractalCPU(view, canvasWidth, canvasHeight);
  }
  const hasRotation = Number.isFinite(rotationRadians) && rotationRadians !== 0;
  const cosTheta = hasRotation ? Math.cos(rotationRadians) : 1;
  const sinTheta = hasRotation ? -Math.sin(rotationRadians) : 0;

  if (typeof document !== 'undefined') {
    try {
      if (!canEvaluateEquationOnGPU(func)) throw new Error('Equation source unavailable for GPU evaluation.');
      return evaluateResidualsToTexture([{ func }], null, windowBounds, canvasWidth, canvasHeight, cosTheta, sinTheta);
    } catch (error) {
      console.warn('Falling back to CPU evaluation:', error);
    }
  }

  var pixelToXMapper = makeLinearMapper([0, canvasWidth], [windowBounds['xMin'], windowBounds['xMax']], false);
  var pixelToYMapper = makeLinearMapper([canvasHeight, 0], [windowBounds['yMin'], windowBounds['yMax']], false);
  let minValue = Infinity;
  let maxValue = -Infinity;
  const pixelValues = new Float32Array(canvasWidth * canvasHeight);

  for (let pixelY = 0; pixelY < canvasHeight; pixelY++) {
    const y = pixelToYMapper(pixelY + 0.5);
    for (let pixelX = 0; pixelX < canvasWidth; pixelX++) {
      const x = pixelToXMapper(pixelX + 0.5);
      const rotatedX = hasRotation ? (x * cosTheta - y * sinTheta) : x;
      const rotatedY = hasRotation ? (x * sinTheta + y * cosTheta) : y;
      const value = Math.abs(func(rotatedX, rotatedY));
      pixelValues[pixelY * canvasWidth + pixelX] = value;
      if (Number.isFinite(value)) {
        if (value > maxValue) maxValue = value;
        if (value < minValue) minValue = value;
      }
    }
  }
  return { pixelValues, max: Number.isFinite(maxValue) ? maxValue : 0,
    min: Number.isFinite(minValue) ? minValue : 0, fromGPU: false };
}

function canEvaluateEquationOnGPU(func) {
  return func?._source && !func._isJsFunction && !func._isJulia && !func._isMandelbrot &&
    (func._parameterNames ?? []).every(name => Number.isFinite(Math.fround(func._parameterValues.get(name) ?? 1)));
}

export function calculateEquationsForWindow(equations, mode, bounds, width, height, rotation = 0, zoom = 1,
    camera = boundsCamera(bounds), fastFractals = false) {
  glState.lastField = null;
  mode ??= DEFAULT_COMBINE_MODE;
  equations = equations.filter(row => row.weight !== 0);
  if (!equations.length) return { pixelValues: [], min: 0, max: 0, fromGPU: false };
  const hasFractal = equations.some(({ func }) => func._isFractal);
  if (hasFractal && typeof document !== 'undefined') {
    try {
      const layers = evaluateFractalLayers(equations, mode, bounds, width, height, rotation, zoom, camera, fastFractals);
      if (layers) return layers;
    } catch (error) {
      console.warn('Combining separately rendered fractal fields:', error);
    } finally {
      glState.gl?.bindFramebuffer(glState.gl.FRAMEBUFFER, null);
    }
  }
  if (equations.length === 1 && equations[0].weight === 1 && !equations[0].smoothing) {
    const [row] = equations;
    return calculateFuncForWindow(row.func, bounds, width, height, rotation + (row.rotation ?? 0), zoom, camera);
  }

  // Ordinary equations share a fragment shader and require only one readback.
  if (typeof document !== 'undefined' && equations.every(({ func, weight }) =>
    canEvaluateEquationOnGPU(func) && Number.isFinite(Math.fround(weight)))) {
    try {
      return evaluateResidualsToTexture(equations, mode, bounds, width, height, Math.cos(rotation), -Math.sin(rotation));
    } catch (error) {
      console.warn('Combining separately rendered equation fields:', error);
    }
  }

  // Fractal presets and CPU-only equations keep their existing evaluation paths.
  const backends = new Set();
  const fields = equations.map(row => {
    const { pixelValues, backend } = calculateFuncForWindow(row.func, bounds, width, height, rotation + (row.rotation ?? 0), zoom, camera);
    if (backend) backends.add(backend);
    return pixelValues;
  });
  const weights = equations.map(row => row.weight);
  const exponents = equations.map(row => equationSmoothingExponent(row.smoothing));
  const values = new Array(equations.length);
  const pixelValues = new Float32Array(width * height);
  let min = Infinity, max = -Infinity;
  for (let pixel = 0; pixel < pixelValues.length; pixel++) {
    for (let row = 0; row < fields.length; row++) values[row] = fields[row][pixel];
    const value = combineEquationValues(values, weights, mode, exponents);
    pixelValues[pixel] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { pixelValues, min, max, fromGPU: false, backend: [...backends].join(' + ') };
}

// Display Graph

export function drawAxes(canvas, xCenter, yCenter, xMin, xMax, yMin, yMax, options = {}) {
  const ctx = canvas.getContext('2d');

  const {
    labelBgColor = '#ffffff',
    labelBgAlpha = 1,
    labelPaddingPx = 3,
    fontPx = 12,
    gridColor = '#e3e3e3',
    axisColor = '#e3e3e3',
    labelColor = '#333'
  } = options;

  const dpr = window.devicePixelRatio || 1;

  const W = canvas.width, H = canvas.height;
  ctx.setTransform(1,0,0,1,0,0);

  const spanX = Math.max(1e-12, xMax - xMin);
  const spanY = Math.max(1e-12, yMax - yMin);

  const scale = Math.min(W / spanX, H / spanY);
  if (!Number.isFinite(scale) || Math.max(Math.abs(xCenter), Math.abs(yCenter)) * Number.EPSILON > 1 / scale) return;

  const showSpanX = W / scale;
  const showSpanY = H / scale;

  const vxMin = xCenter - showSpanX/2, vxMax = xCenter + showSpanX/2;
  const vyMin = yCenter - showSpanY/2, vyMax = yCenter + showSpanY/2;

  const toCX = x => (x - xCenter) * scale + W/2;
  const toCY = y => H/2 - (y - yCenter) * scale;

  function niceStep(raw) {
    const pow10 = 10 ** Math.floor(Math.log10(raw));
    const f = raw / pow10;
    const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return nf * pow10;
  }
  function fmtLabel(v, step) {
    const dec = Math.max(0, -Math.floor(Math.log10(step)));
    const s = v.toFixed(Math.min(10, dec));
    return Math.abs(+s) < 1e-12 ? '0' : s;
  }

  const targetPx = 80 * dpr;
  const step = niceStep(targetPx / scale);

  const firstX = Math.ceil(vxMin / step) * step;
  const firstY = Math.ceil(vyMin / step) * step;

  ctx.lineWidth = Math.max(1, Math.floor(dpr));
  ctx.strokeStyle = gridColor;
  ctx.beginPath();
  for (let x = firstX; x <= vxMax + 1e-12; x += step) {
    const cx = toCX(x);
    ctx.moveTo(cx, 0); ctx.lineTo(cx, H);
  }
  for (let y = firstY; y <= vyMax + 1e-12; y += step) {
    const cy = toCY(y);
    ctx.moveTo(0, cy); ctx.lineTo(W, cy);
  }
  ctx.stroke();

  ctx.strokeStyle = axisColor;
  ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
  if (vxMin <= 0 && 0 <= vxMax) { ctx.beginPath(); ctx.moveTo(toCX(0), 0); ctx.lineTo(toCX(0), H); ctx.stroke(); }
  if (vyMin <= 0 && 0 <= vyMax) { ctx.beginPath(); ctx.moveTo(0, toCY(0)); ctx.lineTo(W, toCY(0)); ctx.stroke(); }

  const pad = labelPaddingPx * dpr;
  ctx.font = `${Math.round(fontPx * dpr)}px sans-serif`;

  function drawLabel(text, x, y, {align='left', baseline='alphabetic'} = {}) {
    ctx.save();
    ctx.textAlign = align;
    ctx.textBaseline = baseline;

    const m = ctx.measureText(text);
    const w = m.width;
    const ascent = m.actualBoundingBoxAscent ?? Math.ceil(0.8 * fontPx * dpr);
    const descent = m.actualBoundingBoxDescent ?? Math.ceil(0.2 * fontPx * dpr);
    const h = ascent + descent;

    let rx = x, ry = y;
    if (align === 'center') rx -= w / 2;
    else if (align === 'right') rx -= w;

    if (baseline === 'middle') ry -= h / 2;
    else if (baseline === 'top' || baseline === 'hanging') ;
    else if (baseline === 'alphabetic' || baseline === 'ideographic') ry -= ascent;
    else if (baseline === 'bottom') ry -= h;

    ctx.globalAlpha = labelBgAlpha;
    ctx.fillStyle = labelBgColor;
    ctx.fillRect(rx - pad, ry - pad, w + 2*pad, h + 2*pad);

    ctx.globalAlpha = 1;
    ctx.fillStyle = labelColor;
    ctx.fillText(text, x, y);

    ctx.restore();
  }

  const pxPerTick = step * scale;
  const minLabelPx = 45 * dpr;
  const labelEvery = Math.max(1, Math.round(minLabelPx / pxPerTick));

  let k = 0;
  for (let x = firstX; x <= vxMax + 1e-12; x += step, k++) {
    if (Math.abs(x) < 1e-12) continue;
    if (k % labelEvery !== 0) continue;
    const cx = toCX(x);
    const cy = (vyMin <= 0 && 0 <= vyMax) ? toCY(0) + 4 * dpr : H - 16 * dpr;
    drawLabel(fmtLabel(x, step), cx, cy, { align: 'center', baseline: 'top' });
  }

  k = 0;
  for (let y = firstY; y <= vyMax + 1e-12; y += step, k++) {
    if (Math.abs(y) < 1e-12) continue;
    if (k % labelEvery !== 0) continue;
    const cy = toCY(y);
    const cx = (vxMin <= 0 && 0 <= vxMax) ? toCX(0) - 4 * dpr : 22 * dpr;
    drawLabel(fmtLabel(y, step), cx, cy, { align: 'right', baseline: 'middle' });
  }

  if (vxMin <= 0 && 0 <= vxMax && vyMin <= 0 && 0 <= vyMax) {
    drawLabel('0', toCX(0) + 3 * dpr, toCY(0) + 3 * dpr, { align: 'left', baseline: 'top' });
  }
}

function calculateFuzzyFactor(fuzzyValue) {
  return 0.01 * fuzzyValue;
}

function applyFuzzyTransfer(value, rawMin, rawMax, fuzzyValue, alpha = 1.0) {
  if (fuzzyValue >= 1) {
    const fuzzyFactor = calculateFuzzyFactor(fuzzyValue);
    return Math.pow((alpha * value) + 1e-6, fuzzyFactor);
  }
  return value < 0.02 ? rawMax : rawMin;
}

function createColormapLUT(colormapName, reverseColor, invertColor, colorStart = 0, colorCycles = 1, hueShiftDegrees = 0, saturationPercent = 0, luminosityPercent = 0) {
  const lut = new Uint8Array(COLOR_TABLE_SIZE * 4);
  const mapper = getGraphColormap(
    colormapName,
    reverseColor,
    invertColor,
    colorCycles,
    colorStart,
    hueShiftDegrees,
    saturationPercent,
    luminosityPercent,
  );
  for (let i = 0; i < COLOR_TABLE_SIZE; i++) {
    const normalizedValue = i / (COLOR_TABLE_SIZE - 1);
    const color = mapper(normalizedValue);
    const offset = i * 4;
    lut[offset] = color[0];
    lut[offset + 1] = color[1];
    lut[offset + 2] = color[2];
    lut[offset + 3] = 255;
  }
  return lut;
}

function ensureCanvasSize(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  // If the canvas isn't attached to the DOM (e.g. offscreen render for downloads),
  // getBoundingClientRect will return 0 for width/height. In that case, respect the
  // current intrinsic size that was already set by the caller.
  const hasSizeFromDOM = rect.width > 0 && rect.height > 0;
  const w = hasSizeFromDOM ? Math.max(1, Math.round(rect.width * dpr)) : canvas.width;
  const h = hasSizeFromDOM ? Math.max(1, Math.round(rect.height * dpr)) : canvas.height;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Could not compile shader: ${info}`);
  }
  return shader;
}

function createProgram(gl, vertexSrc, fragmentSrc) {
  const program = gl.createProgram();
  const vs = createShader(gl, gl.VERTEX_SHADER, vertexSrc);
  const fs = createShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Could not link program: ${info}`);
  }
  return program;
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = (aPos + 1.0) * 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uValues;
uniform sampler2D uColormap;
uniform vec2 uResolution;
uniform float uNormMin;
uniform float uNormMax;
uniform float uRawMin;
uniform float uRawMax;
uniform float uFuzzy;
uniform float uAlpha;
${TILE_GLSL}
${FILTER_GLSL}

float transfer(float value) {
  if (uFuzzy >= 1.0) {
    float fuzzyFactor = 0.01 * uFuzzy;
    return pow((uAlpha * value) + 1e-6, fuzzyFactor);
  } else {
    return value < 0.02 ? uRawMax : uRawMin;
  }
}

void main() {
  float coverage;
  vec2 samplePoint = tileSamplePoint(gl_FragCoord.xy, uResolution, coverage);
  vec2 rasterPoint = vec2(samplePoint.x, uResolution.y - samplePoint.y);
  float value;
  if (uTileMode == 0) {
    // Keep the original sampling path for continuous graphs.
    vec2 uv = vec2(gl_FragCoord.x / uResolution.x, 1.0 - (gl_FragCoord.y / uResolution.y));
    value = texture(uValues, uv).r;
  } else {
    // Clamp the sample for partly visible tiles with off-canvas centers.
    ivec2 pixel = ivec2(clamp(floor(rasterPoint), vec2(0.0), uResolution - 1.0));
    value = texelFetch(uValues, pixel, 0).r;
  }
  float modified = transfer(value);
  float t = clamp((modified - uNormMin) / max(1e-6, uNormMax - uNormMin), 0.0, 1.0);
  vec3 color = texture(uColormap, vec2(ditherValue(t), 0.5)).rgb;
  outColor = vec4(applyGrain(color) * coverage, 1.0);
}`;

const glState = {
  gl: null,
  program: null,
  evalPrograms: new Map(),
  displayGeneration: 0,
  lastField: null,
  ditherTexture: null,
  vao: null,
  valuesTex: null,
  valueFbo: null,
  valueSize: null,
  colormapTex: null,
  canvas: null,
  floatExt: null,
};

function initGL(width, height) {
  if (!glState.canvas) {
    glState.canvas = document.createElement('canvas');
  }
  glState.canvas.width = width;
  glState.canvas.height = height;
  const gl = glState.canvas.getContext('webgl2');
  if (!gl) {
    throw new Error('WebGL2 is not supported in this environment.');
  }
  const floatExt = gl.getExtension('EXT_color_buffer_float');
  if (!floatExt) {
    throw new Error('EXT_color_buffer_float is required for GPU rendering.');
  }
  glState.floatExt = floatExt;
  glState.gl = gl;
  gl.viewport(0, 0, width, height);

  const program = createProgram(gl, VERT_SRC, FRAG_SRC);
  glState.program = program;
  gl.useProgram(program);

  const quad = new Float32Array([
    -1, -1,
     1, -1,
    -1,  1,
     1,  1,
  ]);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  glState.vao = vao;

  const colormapTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, colormapTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  glState.colormapTex = colormapTex;

  ensureValueResources(gl, width, height);
}

function ensureGL(width, height) {
  if (!glState.gl) {
    initGL(width, height);
  } else if (glState.canvas.width !== width || glState.canvas.height !== height) {
    glState.canvas.width = width;
    glState.canvas.height = height;
    glState.gl.viewport(0, 0, width, height);
  }
  ensureValueResources(glState.gl, width, height);
}

function uploadValuesTexture(pixelValues, width, height) {
  if (!pixelValues) return;
  const gl = glState.gl;
  gl.bindTexture(gl.TEXTURE_2D, glState.valuesTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, width, height, 0, gl.RED, gl.FLOAT, pixelValues);
}

function uploadColormapTexture(colormapName, reverseColor, invertColor, colorStart = 0, colorCycles = 1, hueShiftDegrees = 0, saturationPercent = 0, luminosityPercent = 0) {
  const gl = glState.gl;
  const lut = createColormapLUT(
    colormapName,
    reverseColor,
    invertColor,
    colorStart,
    colorCycles,
    hueShiftDegrees,
    saturationPercent,
    luminosityPercent,
  );
  gl.bindTexture(gl.TEXTURE_2D, glState.colormapTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, COLOR_TABLE_SIZE, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
}

function bindFilters(gl, filters) {
  const mode = DITHER_MODES.indexOf(filters.ditherMode);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uGrainAmount'), filters.grainAmount * 0.004);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uGrainSize'), filters.grainSize);
  gl.uniform1i(gl.getUniformLocation(glState.program, 'uDitherMode'), mode);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uDitherSize'), filters.ditherSize);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uDitherLevels'), filters.ditherLevels);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uDitherStrength'), filters.ditherStrength / 100);
  if (mode === 0 || filters.ditherStrength === 0) return;

  gl.activeTexture(gl.TEXTURE2);
  if (!glState.ditherTexture) {
    glState.ditherTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, glState.ditherTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 64, 64, 0, gl.RG, gl.UNSIGNED_BYTE, ditherThresholds());
  } else {
    gl.bindTexture(gl.TEXTURE_2D, glState.ditherTexture);
  }
  gl.uniform1i(gl.getUniformLocation(glState.program, 'uDitherThresholds'), 2);
  gl.activeTexture(gl.TEXTURE0);
}

function renderToCanvas(canvasElem, pixelValues, rawMin, rawMax, normMin, normMax, fuzzyValue, colormapName, reverseColor, invertColor, colorStart, colorCycles, hueShiftDegrees, saturationPercent, luminosityPercent, tileSettings, filters) {
  ensureCanvasSize(canvasElem);
  const width = canvasElem.width;
  const height = canvasElem.height;
  ensureGL(width, height);
  const gl = glState.gl;

  uploadValuesTexture(pixelValues, width, height);
  uploadColormapTexture(
    colormapName,
    reverseColor,
    invertColor,
    colorStart,
    colorCycles,
    hueShiftDegrees,
    saturationPercent,
    luminosityPercent,
  );

  gl.useProgram(glState.program);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindVertexArray(glState.vao);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, glState.valuesTex);
  gl.uniform1i(gl.getUniformLocation(glState.program, 'uValues'), 0);

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, glState.colormapTex);
  gl.uniform1i(gl.getUniformLocation(glState.program, 'uColormap'), 1);

  gl.uniform2f(gl.getUniformLocation(glState.program, 'uResolution'), width, height);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uNormMin'), normMin);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uNormMax'), normMax);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uRawMin'), rawMin);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uRawMax'), rawMax);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uFuzzy'), fuzzyValue);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uAlpha'), 1.0);
  const { renderMode, tileSize, tileGap, tileRotation, tileOffsetX, tileOffsetY } = tileSettings;
  gl.uniform1i(gl.getUniformLocation(glState.program, 'uTileMode'), TILE_MODES.indexOf(renderMode) + 1);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uTileSize'), tileSize);
  gl.uniform1f(gl.getUniformLocation(glState.program, 'uTileGap'), tileGap);
  const angle = tileRotation * Math.PI / 180;
  gl.uniform2f(gl.getUniformLocation(glState.program, 'uTileRotation'), Math.cos(angle), Math.sin(angle));
  gl.uniform2f(gl.getUniformLocation(glState.program, 'uTileOffset'), tileOffsetX, tileOffsetY);
  bindFilters(gl, filters);

  gl.viewport(0, 0, width, height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const ctx2d = canvasElem.getContext('2d');
  ctx2d.setTransform(1, 0, 0, 1, 0, 0);
  ctx2d.clearRect(0, 0, width, height);
  ctx2d.drawImage(glState.canvas, 0, 0, width, height);
}

// Snapshot mutable parameter values as well as the compiled equation identities.
function fieldInputs(graph, width, height) {
  const inputs = [width, height, graph.xCenter, graph.yCenter, graph.yHeight,
    graph.zoom, graph.rotationRadians, graph.combineMode];
  for (const row of graph.equationFunctions ?? [{ func: graph.equationFunction }]) {
    const { func } = row;
    inputs.push(func, row.weight, row.rotation, row.smoothing);
    if (func._isFractal) {
      const defaults = func.defaults;
      inputs.push(defaults.defaultMax, defaults.defaultThreshold, defaults.defaultCRe, defaults.defaultCIm);
    }
    for (const name of func._parameterNames ?? []) inputs.push(func._parameterValues.get(name));
  }
  return inputs;
}

export function displayGraph(graphParams, canvasElem) {
  ensureCanvasSize(canvasElem);
  const canvasWidth = canvasElem.width;
  const canvasHeight = canvasElem.height;
  var windowBounds = calcWindowBounds(graphParams['xCenter'],
      graphParams['yCenter'],
      graphParams['yHeight'],
      canvasWidth,
      canvasHeight);

  const equations = graphParams.equationFunctions;
  if (equations?.length === 0) {
    glState.lastField = null;
    glState.displayGeneration++;
    delete canvasElem.dataset.fractalBackend;
    const context = canvasElem.getContext('2d');
    context.clearRect(0, 0, canvasWidth, canvasHeight);
    if (graphParams.showAxes) {
      drawAxes(canvasElem, graphParams.xCenter, graphParams.yCenter,
        windowBounds.xMin, windowBounds.xMax, windowBounds.yMin, windowBounds.yMax);
    }
    return { pixelValues: [], min: 0, max: 0, fromGPU: false };
  }
  const camera = { x: graphParams.xCenter, y: graphParams.yCenter, height: graphParams.yHeight };
  const filters = activeFilters(graphParams);
  const inputs = fieldInputs(graphParams, canvasWidth, canvasHeight);
  const previous = glState.lastField;
  // The GPU has just one value texture. A different surface or a new evaluation
  // replaces it, and a cached fractal hover sampler needs its original generation.
  const reuse = previous?.canvas === canvasElem && !glState.gl.isContextLost() &&
    inputs.length === previous.inputs.length && inputs.every((value, i) => Object.is(value, previous.inputs[i])) &&
    Object.keys(filters).some(key => filters[key] !== previous.filters[key]);
  let pixelValues;
  if (reuse) {
    pixelValues = previous.pixelValues;
  } else {
    glState.lastField = null;
    glState.displayGeneration++;
    pixelValues = equations
      ? calculateEquationsForWindow(equations, graphParams.combineMode, windowBounds, canvasWidth, canvasHeight,
        graphParams.rotationRadians, graphParams.zoom, camera, true)
      : calculateFuncForWindow(graphParams.equationFunction, windowBounds, canvasWidth, canvasHeight,
        graphParams.rotationRadians, graphParams.zoom, camera);
  }
  if (pixelValues.backend) canvasElem.dataset.fractalBackend = pixelValues.backend;
  else delete canvasElem.dataset.fractalBackend;

  var minVal = pixelValues['min'];
  var maxVal = pixelValues['max'];

  if (graphParams['minOverride'] != null && graphParams['minOverride'] !== '') {
    minVal = graphParams['minOverride'];
  }
  if (graphParams['maxOverride'] != null && graphParams['maxOverride'] !== '') {
    maxVal = graphParams['maxOverride'];
  }

  const normMin = applyFuzzyTransfer(minVal, minVal, maxVal, graphParams['fuzzyLevel'], 1.0);
  const normMax = applyFuzzyTransfer(maxVal, minVal, maxVal, graphParams['fuzzyLevel'], 1.0);

  const tileSettings = normalizeTileSettings(graphParams);
  renderToCanvas(canvasElem,
      reuse || pixelValues.fromGPU ? null : pixelValues.pixelValues,
      minVal,
      maxVal,
      normMin,
      normMax,
      graphParams['fuzzyLevel'],
      graphParams['colorMap'],
      graphParams['reverseColor'],
      graphParams['invertColor'],
      graphParams['colorStart'],
      graphParams['colorCycles'],
      graphParams['hueShiftDegrees'] ?? 0,
      graphParams['saturationPercent'] ?? 0,
      graphParams['luminosityPercent'] ?? 0,
      tileSettings, filters);
  glState.lastField = { canvas: canvasElem, inputs, filters, pixelValues };

  if (graphParams['showAxes']) {
    const windowBounds2 = calcWindowBounds(graphParams['xCenter'], graphParams['yCenter'], graphParams['yHeight'], canvasWidth, canvasHeight);
    drawAxes(canvasElem, graphParams['xCenter'], graphParams['yCenter'], windowBounds2['xMin'], windowBounds2['xMax'], windowBounds2['yMin'], windowBounds2['yMax']);
  }

  if (TILE_MODES.includes(tileSettings.renderMode)) {
    // Keep the residual shown on hover consistent with the sampled tile color.
    const sourceSample = pixelValues.sample;
    return { ...pixelValues, sample(x, y) {
      const sample = tileSamplePixel(x, y, canvasWidth, canvasHeight, tileSettings);
      if (!sample) return NaN;
      const [sx, sy] = sample;
      return sourceSample ? sourceSample(sx, sy) : pixelValues.pixelValues[sy * canvasWidth + sx];
    } };
  }
  return pixelValues;
}
