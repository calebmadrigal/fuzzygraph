// fuzzygraph_glsl.js
// Logic to draw fuzzy graphs on a canvas using GLSL fragment shading

import { create, all } from 'mathjs';
const math = create(all);

// import { evaluate_cmap } from './js-colormaps.js';
import { getMatplotlibColormap } from './ga_color.js';
import { compileEquationToGLSL, COMPLEX_GLSL } from './equation_glsl.js';
import { combineEquationValues, DEFAULT_COMBINE_MODE, RESIDUAL_LIMIT, smoothEquationField } from './equations.js';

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

export function parseMandelbrotParams(eqStr, { defaultMax = 1000, defaultThreshold = 100, onParamsParsed } = {}) {
  const maxMatch = eqStr.match(/max_iterations\s*=\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)/i);
  const thresholdMatch = eqStr.match(/threshold\s*=\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)/i);

  const parsedMax = Number(maxMatch?.[1]);
  const parsedThreshold = Number(thresholdMatch?.[1]);

  const maxVal = Number.isFinite(parsedMax) ? parsedMax : defaultMax;
  const thresholdVal = Number.isFinite(parsedThreshold) ? parsedThreshold : defaultThreshold;

  if (typeof onParamsParsed === 'function') {
    onParamsParsed({ maxVal, thresholdVal });
  }

  return { maxVal, thresholdVal };
}

export function createMandelbrotFunction(eqStr, options = {}) {
  const { maxVal, thresholdVal } = parseMandelbrotParams(eqStr, options);
  const maxIterations = Math.max(1, Math.floor(maxVal));

  return {
    _source: eqStr,
    _isPolar: false,
    _isJsFunction: false,
    _isMandelbrot: true,
    maxIterations,
    threshold: thresholdVal
  };
}

export function parseJuliaParams(
  eqStr,
  {
    defaultMax = 1000,
    defaultThreshold = 100,
    defaultCRe = -0.796,
    defaultCIm = 0.185,
    onParamsParsed
  } = {}
) {
  const maxMatch = eqStr.match(/max_iterations\s*=\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)/i);
  const thresholdMatch = eqStr.match(/threshold\s*=\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)/i);
  const cReMatch = eqStr.match(/c_re\s*=\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)/i);
  const cImMatch = eqStr.match(/c_im\s*=\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)/i);

  const parsedMax = Number(maxMatch?.[1]);
  const parsedThreshold = Number(thresholdMatch?.[1]);
  const parsedCRe = Number(cReMatch?.[1]);
  const parsedCIm = Number(cImMatch?.[1]);

  const maxVal = Number.isFinite(parsedMax) ? parsedMax : defaultMax;
  const thresholdVal = Number.isFinite(parsedThreshold) ? parsedThreshold : defaultThreshold;
  const cRe = Number.isFinite(parsedCRe) ? parsedCRe : defaultCRe;
  const cIm = Number.isFinite(parsedCIm) ? parsedCIm : defaultCIm;

  if (typeof onParamsParsed === 'function') {
    onParamsParsed({ maxVal, thresholdVal, cRe, cIm });
  }

  return { maxVal, thresholdVal, cRe, cIm };
}

export function createJuliaFunction(eqStr, options = {}) {
  const { maxVal, thresholdVal, cRe, cIm } = parseJuliaParams(eqStr, options);
  const maxIterations = Math.max(1, Math.floor(maxVal));

  return {
    _source: eqStr,
    _isPolar: false,
    _isJsFunction: false,
    _isJulia: true,
    maxIterations,
    threshold: thresholdVal,
    cRe,
    cIm,
  };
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

function buildMandelbrotShader(maxIterations, threshold, useSmooth) {
  const maxIterInt = Math.max(1, Math.floor(maxIterations));
  const bailoutSq = glslNumber(threshold * threshold);
  const smoothLogic = useSmooth
    ? `    float mag = sqrt(escapedMagSq);
    float smooth = float(steps) + 1.0 - log2(log(mag)) / log2(2.0);
    result = smooth;`
    : `    result = float(steps);`;
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uResolution;
uniform vec4 uBounds;
uniform vec2 uRotation;

void main() {
  vec2 frag = gl_FragCoord.xy;
  float x = mix(uBounds.x, uBounds.y, frag.x / uResolution.x);
  float y = mix(uBounds.z, uBounds.w, (uResolution.y - frag.y) / uResolution.y);
  float rotatedX = x * uRotation.x - y * uRotation.y;
  float rotatedY = x * uRotation.y + y * uRotation.x;

  float zx = rotatedX;
  float zy = rotatedY;
  float cx = rotatedX;
  float cy = rotatedY;
  int steps = 0;
  float escapedMagSq = 0.0;
  bool escaped = false;

  for (int i = 0; i < ${maxIterInt}; i++) {
    float nextZx = (zx * zx) - (zy * zy) + cx;
    float nextZy = 2.0 * zx * zy + cy;
    zx = nextZx;
    zy = nextZy;

    escapedMagSq = (zx * zx) + (zy * zy);
    if (escapedMagSq > ${bailoutSq}) {
      escaped = true;
      break;
    }

    steps++;
  }

  float result;
  if (escaped) {
${smoothLogic}
  } else {
    result = float(${maxIterInt});
  }
  outColor = vec4(result, 0.0, 0.0, 1.0);
}`;
}

function buildJuliaShader(maxIterations, threshold, cRe, cIm, useSmooth) {
  const maxIterInt = Math.max(1, Math.floor(maxIterations));
  const bailoutSq = glslNumber(threshold * threshold);
  const smoothLogic = useSmooth
    ? `    float mag = sqrt(escapedMagSq);
    float smooth = float(steps) + 1.0 - log2(log(mag)) / log2(2.0);
    result = smooth;`
    : `    result = float(steps);`;
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uResolution;
uniform vec4 uBounds;
uniform vec2 uRotation;

void main() {
  vec2 frag = gl_FragCoord.xy;
  float x = mix(uBounds.x, uBounds.y, frag.x / uResolution.x);
  float y = mix(uBounds.z, uBounds.w, (uResolution.y - frag.y) / uResolution.y);
  float rotatedX = x * uRotation.x - y * uRotation.y;
  float rotatedY = x * uRotation.y + y * uRotation.x;

  float zx = rotatedX;
  float zy = rotatedY;
  float cx = ${glslNumber(cRe)};
  float cy = ${glslNumber(cIm)};
  int steps = 0;
  float escapedMagSq = 0.0;
  bool escaped = false;

  for (int i = 0; i < ${maxIterInt}; i++) {
    float nextZx = (zx * zx) - (zy * zy) + cx;
    float nextZy = 2.0 * zx * zy + cy;
    zx = nextZx;
    zy = nextZy;

    escapedMagSq = (zx * zx) + (zy * zy);
    if (escapedMagSq > ${bailoutSq}) {
      escaped = true;
      break;
    }

    steps++;
  }

  float result;
  if (escaped) {
${smoothLogic}
  } else {
    result = float(${maxIterInt});
  }
  outColor = vec4(result, 0.0, 0.0, 1.0);
}`;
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
      const sample = position => `sampleEquation${index}(${position})`;
      functions.push(`
float sampleEquation${index}(vec2 point) {
  vec2 p = rotatePoint(point, ${rowRotation});
  return equation${index}(p.x, p.y);
}`);
      const neighbors = ['vec2(-1.0, 0.0)', 'vec2(1.0, 0.0)', 'vec2(0.0, -1.0)', 'vec2(0.0, 1.0)'];
      const smoothingCode = smoothing > 0 ? `
        if (!isnan(rawResidual) && !isinf(rawResidual)) {
          vec4 neighbors = vec4(${neighbors.map(offset =>
            `validNeighbor(${sample(`neighborPoint(frag + ${offset})`)}, residual)`).join(', ')});
          // Same five-tap blend as smoothEquationField on the CPU.
          residual = mix(residual, 0.5 * residual + dot(neighbors, vec4(0.125)), ${glslNumber(smoothing / 100)});
        }` : '';
      return `{
        float rawResidual = ${sample('point')};
        float residual = isnan(rawResidual) ? ${limit} : min(rawResidual, ${limit});
        ${smoothingCode}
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
vec2 neighborPoint(vec2 frag) {
  return graphPoint(clamp(frag, vec2(0.5), uResolution - vec2(0.5)));
}
float validNeighbor(float value, float center) {
  return isnan(value) || isinf(value) ? center : min(value, ${limit});
}
${functions.join('\n')}
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 point = graphPoint(frag);
  ${combination}
  outColor = vec4(val, 0.0, 0.0, 1.0);
}`;
}

function getMandelbrotProgram(gl, func, useSmoothColoring) {
  glState.mandelbrotPrograms = glState.mandelbrotPrograms || {};
  const key = `${func.maxIterations}|${func.threshold}|${useSmoothColoring ? 'smooth' : 'flat'}`;
  const cached = glState.mandelbrotPrograms[key];
  if (cached) {
    return cached;
  }
  const fragSrc = buildMandelbrotShader(func.maxIterations, func.threshold, useSmoothColoring);
  const program = createProgram(gl, VERT_SRC, fragSrc);
  glState.mandelbrotPrograms[key] = program;
  return program;
}

function getJuliaProgram(gl, func, useSmoothColoring) {
  glState.juliaPrograms = glState.juliaPrograms || {};
  const key = `${func.maxIterations}|${func.threshold}|${func.cRe}|${func.cIm}|${useSmoothColoring ? 'smooth' : 'flat'}`;
  const cached = glState.juliaPrograms[key];
  if (cached) {
    return cached;
  }

  const fragSrc = buildJuliaShader(func.maxIterations, func.threshold, func.cRe, func.cIm, useSmoothColoring);
  const program = createProgram(gl, VERT_SRC, fragSrc);
  glState.juliaPrograms[key] = program;
  return program;
}

function ensureValueResources(gl, width, height) {
  const sameSize = glState.valueSize && glState.valueSize.width === width && glState.valueSize.height === height;
  const needsTex = !glState.valuesTex;
  if (!needsTex && sameSize) {
    return;
  }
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
  if (glState.evalProgram?._equationsKey === key) return glState.evalProgram;
  const program = createProgram(gl, VERT_SRC, buildEvalShader(equations, mode));
  if (glState.evalProgram) gl.deleteProgram(glState.evalProgram);
  program._equationsKey = key;
  program._parameterLocations = equations.map(({ func }, index) =>
    (func._parameterNames ?? []).map((_, position) =>
      gl.getUniformLocation(program, parameterUniformName(index, position))));
  glState.evalProgram = program;
  return program;
}

function evaluateMandelbrotToTexture(func, windowBounds, canvasWidth, canvasHeight, cosTheta = 1, sinTheta = 0, useSmoothColoring = false) {
  ensureGL(canvasWidth, canvasHeight);
  const gl = glState.gl;
  ensureValueResources(gl, canvasWidth, canvasHeight);
  const program = getMandelbrotProgram(gl, func, useSmoothColoring);

  gl.useProgram(program);
  gl.bindVertexArray(glState.vao);
  gl.viewport(0, 0, canvasWidth, canvasHeight);
  gl.bindFramebuffer(gl.FRAMEBUFFER, glState.valueFbo);

  gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), canvasWidth, canvasHeight);
  gl.uniform4f(gl.getUniformLocation(program, 'uBounds'), windowBounds['xMin'], windowBounds['xMax'], windowBounds['yMin'], windowBounds['yMax']);
  gl.uniform2f(gl.getUniformLocation(program, 'uRotation'), cosTheta, sinTheta);

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const values = new Float32Array(canvasWidth * canvasHeight);
  gl.readPixels(0, 0, canvasWidth, canvasHeight, gl.RED, gl.FLOAT, values);
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < minValue) minValue = v;
    if (v > maxValue) maxValue = v;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return { pixelValues: values, min: minValue, max: maxValue, fromGPU: true };
}

function evaluateJuliaToTexture(func, windowBounds, canvasWidth, canvasHeight, cosTheta = 1, sinTheta = 0, useSmoothColoring = false) {
  ensureGL(canvasWidth, canvasHeight);
  const gl = glState.gl;
  ensureValueResources(gl, canvasWidth, canvasHeight);
  const program = getJuliaProgram(gl, func, useSmoothColoring);

  gl.useProgram(program);
  gl.bindVertexArray(glState.vao);
  gl.viewport(0, 0, canvasWidth, canvasHeight);
  gl.bindFramebuffer(gl.FRAMEBUFFER, glState.valueFbo);

  gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), canvasWidth, canvasHeight);
  gl.uniform4f(gl.getUniformLocation(program, 'uBounds'), windowBounds['xMin'], windowBounds['xMax'], windowBounds['yMin'], windowBounds['yMax']);
  gl.uniform2f(gl.getUniformLocation(program, 'uRotation'), cosTheta, sinTheta);

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const values = new Float32Array(canvasWidth * canvasHeight);
  gl.readPixels(0, 0, canvasWidth, canvasHeight, gl.RED, gl.FLOAT, values);
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < minValue) minValue = v;
    if (v > maxValue) maxValue = v;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return { pixelValues: values, min: minValue, max: maxValue, fromGPU: true };
}

function evaluateEquationToTexture(func, windowBounds, canvasWidth, canvasHeight, cosTheta = 1, sinTheta = 0, useSmoothColoring = false) {
  if (func && func._isMandelbrot) {
    return evaluateMandelbrotToTexture(func, windowBounds, canvasWidth, canvasHeight, cosTheta, sinTheta, useSmoothColoring);
  }
  if (func && func._isJulia) {
    return evaluateJuliaToTexture(func, windowBounds, canvasWidth, canvasHeight, cosTheta, sinTheta, useSmoothColoring);
  }
  if (!canEvaluateEquationOnGPU(func)) {
    throw new Error('Equation source unavailable for GPU evaluation.');
  }
  return evaluateResidualsToTexture([{ func }], null, windowBounds, canvasWidth, canvasHeight, cosTheta, sinTheta);
}

function evaluateResidualsToTexture(equations, mode, windowBounds, canvasWidth, canvasHeight, cosTheta, sinTheta) {
  ensureGL(canvasWidth, canvasHeight);
  const gl = glState.gl;
  ensureValueResources(gl, canvasWidth, canvasHeight);
  const program = getEvalProgram(gl, equations, mode);

  gl.useProgram(program);
  gl.bindVertexArray(glState.vao);
  gl.viewport(0, 0, canvasWidth, canvasHeight);
  gl.bindFramebuffer(gl.FRAMEBUFFER, glState.valueFbo);

  gl.uniform2f(gl.getUniformLocation(program, 'uResolution'), canvasWidth, canvasHeight);
  gl.uniform4f(gl.getUniformLocation(program, 'uBounds'), windowBounds['xMin'], windowBounds['xMax'], windowBounds['yMin'], windowBounds['yMax']);
  gl.uniform2f(gl.getUniformLocation(program, 'uRotation'), cosTheta, sinTheta);

  for (const [index, { func }] of equations.entries()) {
    program._parameterLocations[index].forEach((location, position) => {
      const value = func._parameterValues.get(func._parameterNames[position]) ?? 1;
      gl.uniform1f(location, value);
    });
  }

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const values = new Float32Array(canvasWidth * canvasHeight);
  gl.readPixels(0, 0, canvasWidth, canvasHeight, gl.RED, gl.FLOAT, values);
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < minValue) minValue = v;
    if (v > maxValue) maxValue = v;
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return { pixelValues: values, min: minValue, max: maxValue, fromGPU: true };
}

function buildMandelbrotCpuEvaluator(func) {
  const maxIterations = Math.max(1, Math.floor(func.maxIterations || 0));
  const thresholdVal = func.threshold;
  return (x, y) => {
    let zx = x;
    let zy = y;
    const cx = x;
    const cy = y;
    let stepsTaken = 0;

    for (; stepsTaken < maxIterations; stepsTaken++) {
      const prevZx = zx;
      const prevZy = zy;
      const nextZx = prevZx * prevZx - prevZy * prevZy + cx;
      const nextZy = 2 * prevZx * prevZy + cy;
      zx = nextZx;
      zy = nextZy;

      if (Math.hypot(zx, zy) > thresholdVal) {
        break;
      }
    }

    return stepsTaken === maxIterations ? maxIterations - 1 : stepsTaken;
  };
}

function buildJuliaCpuEvaluator(func) {
  const maxIterations = Math.max(1, Math.floor(func.maxIterations || 0));
  const thresholdVal = func.threshold;
  const cx = func.cRe;
  const cy = func.cIm;
  return (x, y) => {
    let zx = x;
    let zy = y;
    let stepsTaken = 0;

    for (; stepsTaken < maxIterations; stepsTaken++) {
      const prevZx = zx;
      const prevZy = zy;
      const nextZx = prevZx * prevZx - prevZy * prevZy + cx;
      const nextZy = 2 * prevZx * prevZy + cy;
      zx = nextZx;
      zy = nextZy;

      if (Math.hypot(zx, zy) > thresholdVal) {
        break;
      }
    }

    return stepsTaken === maxIterations ? maxIterations - 1 : stepsTaken;
  };
}

export function calculateFuncForWindow(func, windowBounds, canvasWidth, canvasHeight, rotationRadians = 0, zoomLevel = 1) {
  const hasRotation = Number.isFinite(rotationRadians) && rotationRadians !== 0;
  const cosTheta = hasRotation ? Math.cos(rotationRadians) : 1;
  const sinTheta = hasRotation ? -Math.sin(rotationRadians) : 0;
  const useSmoothColoring = Number.isFinite(zoomLevel) && zoomLevel > 5000;

  if (typeof document !== 'undefined') {
    try {
      return evaluateEquationToTexture(func, windowBounds, canvasWidth, canvasHeight, cosTheta, sinTheta, useSmoothColoring);
    } catch (error) {
      console.warn('Falling back to CPU evaluation:', error);
    }
  }

  var pixelToXMapper = makeLinearMapper([0, canvasWidth], [windowBounds['xMin'], windowBounds['xMax']], false);
  var pixelToYMapper = makeLinearMapper([canvasHeight, 0], [windowBounds['yMin'], windowBounds['yMax']], false);
  let minValue = Infinity;
  let maxValue = -Infinity;
  var pixelValues = new Float32Array(canvasWidth * canvasHeight);
  const fallbackFunc = func && func._isMandelbrot
    ? buildMandelbrotCpuEvaluator(func)
    : func && func._isJulia
      ? buildJuliaCpuEvaluator(func)
      : func;

  for (let pixelY = 0; pixelY < canvasHeight; pixelY++) {
    const y = pixelToYMapper(pixelY + 0.5);
    for (let pixelX = 0; pixelX < canvasWidth; pixelX++) {
      const x = pixelToXMapper(pixelX + 0.5);
      const rotatedX = hasRotation ? (x * cosTheta - y * sinTheta) : x;
      const rotatedY = hasRotation ? (x * sinTheta + y * cosTheta) : y;
      const value = Math.abs(fallbackFunc(rotatedX, rotatedY));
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

export function calculateEquationsForWindow(equations, mode, bounds, width, height, rotation = 0, zoom = 1) {
  mode ??= DEFAULT_COMBINE_MODE;
  equations = equations.filter(row => row.weight !== 0);
  if (!equations.length) return { pixelValues: [], min: 0, max: 0, fromGPU: false };
  if (equations.length === 1 && equations[0].weight === 1 && !equations[0].smoothing) {
    const [row] = equations;
    return calculateFuncForWindow(row.func, bounds, width, height, rotation + (row.rotation ?? 0), zoom);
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
  const fields = equations.map(row => {
    const { pixelValues } = calculateFuncForWindow(row.func, bounds, width, height, rotation + (row.rotation ?? 0), zoom);
    return smoothEquationField(pixelValues, width, height, row.smoothing);
  });
  const weights = equations.map(row => row.weight);
  const values = new Array(equations.length);
  const pixelValues = new Float32Array(width * height);
  let min = Infinity, max = -Infinity;
  for (let pixel = 0; pixel < pixelValues.length; pixel++) {
    for (let row = 0; row < fields.length; row++) values[row] = fields[row][pixel];
    const value = combineEquationValues(values, weights, mode);
    pixelValues[pixel] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { pixelValues, min, max, fromGPU: false };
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
  const lut = new Uint8Array(256 * 4);
  const mapper = getMatplotlibColormap(
    0,
    1,
    colormapName,
    reverseColor,
    invertColor,
    colorCycles,
    colorStart,
    1,
    hueShiftDegrees,
    saturationPercent,
    luminosityPercent,
  );
  for (let i = 0; i < 256; i++) {
    const normalizedValue = i / 255;
    // const color = evaluate_cmap(normalizedValue, colormapName, invertColor, colorStart, colorCycles);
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

float transfer(float value) {
  if (uFuzzy >= 1.0) {
    float fuzzyFactor = 0.01 * uFuzzy;
    return pow((uAlpha * value) + 1e-6, fuzzyFactor);
  } else {
    return value < 0.02 ? uRawMax : uRawMin;
  }
}

void main() {
  vec2 uv = vec2(gl_FragCoord.x / uResolution.x, 1.0 - (gl_FragCoord.y / uResolution.y));
  float value = texture(uValues, uv).r;
  float modified = transfer(value);
  float t = clamp((modified - uNormMin) / max(1e-6, uNormMax - uNormMin), 0.0, 1.0);
  vec4 cmap = texture(uColormap, vec2(t, 0.5));
  outColor = vec4(cmap.rgb, 1.0);
}`;

const glState = {
  gl: null,
  program: null,
  evalProgram: null,
  mandelbrotPrograms: null,
  juliaPrograms: null,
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
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
}

function renderToCanvas(canvasElem, pixelValues, rawMin, rawMax, normMin, normMax, fuzzyValue, colormapName, reverseColor, invertColor, colorStart, colorCycles, hueShiftDegrees, saturationPercent, luminosityPercent) {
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

  gl.viewport(0, 0, width, height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const ctx2d = canvasElem.getContext('2d');
  ctx2d.setTransform(1, 0, 0, 1, 0, 0);
  ctx2d.clearRect(0, 0, width, height);
  ctx2d.drawImage(glState.canvas, 0, 0, width, height);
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
    const context = canvasElem.getContext('2d');
    context.clearRect(0, 0, canvasWidth, canvasHeight);
    if (graphParams.showAxes) {
      drawAxes(canvasElem, graphParams.xCenter, graphParams.yCenter,
        windowBounds.xMin, windowBounds.xMax, windowBounds.yMin, windowBounds.yMax);
    }
    return { pixelValues: [], min: 0, max: 0, fromGPU: false };
  }
  const pixelValues = equations
    ? calculateEquationsForWindow(equations, graphParams.combineMode, windowBounds, canvasWidth, canvasHeight,
      graphParams.rotationRadians, graphParams.zoom)
    : calculateFuncForWindow(graphParams.equationFunction, windowBounds, canvasWidth, canvasHeight,
      graphParams.rotationRadians, graphParams.zoom);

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

  renderToCanvas(canvasElem,
      pixelValues['fromGPU'] ? null : pixelValues['pixelValues'],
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
      graphParams['luminosityPercent'] ?? 0);

  if (graphParams['showAxes']) {
    const windowBounds2 = calcWindowBounds(graphParams['xCenter'], graphParams['yCenter'], graphParams['yHeight'], canvasWidth, canvasHeight);
    drawAxes(canvasElem, graphParams['xCenter'], graphParams['yCenter'], windowBounds2['xMin'], windowBounds2['xMax'], windowBounds2['yMin'], windowBounds2['yMax']);
  }

  return pixelValues;
}
