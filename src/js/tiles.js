// The tiling grid is defined in output pixels, independently of the graph camera.
export const TILE_DEFAULTS = Object.freeze({
  renderMode: 'continuous',
  tileSize: 20,
  tileGap: 0,
  tileRotation: 0,
  tileOffsetX: 0,
  tileOffsetY: 0
});

export const TILE_MODES = ['square', 'hexagon', 'triangle'];
export const RENDER_MODES = ['continuous', ...TILE_MODES, 'dither', 'grain'];
const SQRT3 = Math.sqrt(3);

function finiteNumber(value, fallback) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

// The maximum gap is twice the distance from a tile's center to its nearest edge.
export function tileGapLimit(mode, size) {
  return mode === 'triangle' ? size / SQRT3 : size;
}

export function normalizeTileSettings(config = {}) {
  const { renderMode, tileSize, tileGap, tileRotation, tileOffsetX, tileOffsetY } = TILE_DEFAULTS;
  const size = Math.max(1, Math.min(4096, finiteNumber(config.tileSize, tileSize)));
  const mode = RENDER_MODES.includes(config.renderMode) ? config.renderMode : renderMode;
  return {
    renderMode: mode,
    tileSize: size,
    tileGap: Math.max(0, Math.min(tileGapLimit(mode, size), finiteNumber(config.tileGap, tileGap))),
    tileRotation: finiteNumber(config.tileRotation, tileRotation) % 360,
    tileOffsetX: Math.max(-100000, Math.min(100000, finiteNumber(config.tileOffsetX, tileOffsetX))),
    tileOffsetY: Math.max(-100000, Math.min(100000, finiteNumber(config.tileOffsetY, tileOffsetY)))
  };
}

// Match the fragment shader for the hover readout. Inputs and outputs are
// top-left-origin raster indices; the tile grid itself uses y up and CCW rotation.
export function tileSamplePixel(x, y, width, height, settings) {
  const { renderMode, tileSize: s, tileGap, tileRotation, tileOffsetX, tileOffsetY } = normalizeTileSettings(settings);
  if (!TILE_MODES.includes(renderMode)) return [x, y];
  const theta = tileRotation * Math.PI / 180;
  const c = Math.cos(theta), n = Math.sin(theta);
  const originX = width / 2 + tileOffsetX, originY = height / 2 + tileOffsetY;
  const dx = x + 0.5 - originX, dy = height - y - 0.5 - originY;
  const px = c * dx + n * dy, py = -n * dx + c * dy;
  const nearest = (value, step) => step * Math.floor(value / step + 0.5);
  let cx, cy, down = false;
  if (renderMode === 'triangle') {
    // A rhombus contains one up and one down triangle. Center an up triangle at the origin.
    const h = s * SQRT3 / 2;
    const u = px / s - py / (2 * h) + 1 / 3, v = py / h + 1 / 3;
    const i = Math.floor(u), j = Math.floor(v);
    down = (u - i) + (v - j) >= 1;
    cx = s * (i + j / 2 + (down ? 0.5 : 0));
    cy = h * (j + (down ? 1 / 3 : 0));
  } else if (renderMode === 'hexagon') {
    const h = s * SQRT3;
    cx = nearest(px, s);
    cy = nearest(py, h);
    const bx = nearest(px - s / 2, s) + s / 2;
    const by = nearest(py - h / 2, h) + h / 2;
    if ((px - bx) ** 2 + (py - by) ** 2 < (px - cx) ** 2 + (py - cy) ** 2) {
      cx = bx;
      cy = by;
    }
  } else {
    cx = nearest(px, s);
    cy = nearest(py, s);
  }
  if (tileGap > 0) {
    const xDistance = Math.abs(px - cx), yDistance = Math.abs(py - cy);
    let edge = Math.max(xDistance, yDistance);
    if (renderMode === 'triangle') {
      const y = down ? cy - py : py - cy;
      edge = Math.max(-y, (SQRT3 * xDistance + y) / 2);
    } else if (renderMode === 'hexagon') {
      edge = Math.max(xDistance, (xDistance + SQRT3 * yDistance) / 2);
    }
    if (edge >= (tileGapLimit(renderMode, s) - tileGap) / 2) return null;
  }
  const sx = originX + c * cx - n * cy;
  const sy = height - (originY + n * cx + c * cy);
  return [Math.max(0, Math.min(width - 1, Math.floor(sx))),
    Math.max(0, Math.min(height - 1, Math.floor(sy)))];
}

// GLSL for the shared residual-to-color pass. Regular hexagons use the
// flat-to-flat width as their size, with centers on two staggered lattices.
export const TILE_GLSL = `
uniform int uTileMode;
uniform float uTileSize;
uniform float uTileGap;
uniform vec2 uTileRotation;
uniform vec2 uTileOffset;

const float TILE_SQRT3 = 1.7320508075688772;

// Compute the center directly to keep its texture coordinate identical
// for every fragment in the tile, including centers on texel boundaries.
vec2 tileCenter(vec2 p, out bool down) {
  down = false;
  if (uTileMode == 3) {
    float h = uTileSize * TILE_SQRT3 * 0.5;
    vec2 uv = vec2(p.x / uTileSize - p.y / (2.0 * h), p.y / h) + 1.0 / 3.0;
    vec2 cell = floor(uv);
    vec2 local = uv - cell;
    down = local.x + local.y >= 1.0;
    return vec2(uTileSize * (cell.x + cell.y * 0.5 + (down ? 0.5 : 0.0)),
                h * (cell.y + (down ? 1.0 / 3.0 : 0.0)));
  }
  vec2 period = uTileSize * vec2(1.0, uTileMode == 2 ? TILE_SQRT3 : 1.0);
  vec2 a = period * floor(p / period + 0.5);
  if (uTileMode == 1) return a;
  vec2 b = period * (floor((p - period * 0.5) / period + 0.5) + 0.5);
  vec2 da = p - a, db = p - b;
  return dot(da, da) <= dot(db, db) ? a : b;
}

vec2 tileSamplePoint(vec2 frag, vec2 resolution, out float coverage) {
  coverage = 1.0;
  if (uTileMode == 0) return frag;
  vec2 origin = resolution * 0.5 + uTileOffset;
  mat2 rotation = mat2(uTileRotation.x, uTileRotation.y, -uTileRotation.y, uTileRotation.x);
  vec2 p = transpose(rotation) * (frag - origin);
  bool down;
  vec2 center = tileCenter(p, down);
  if (uTileGap > 0.0) {
    // Each tile gives up half the gap along each edge. The center grid stays fixed.
    vec2 q = abs(p - center);
    float edge = max(q.x, q.y);
    float diameter = uTileSize;
    if (uTileMode == 3) {
      float y = down ? center.y - p.y : p.y - center.y;
      edge = max(-y, (TILE_SQRT3 * q.x + y) * 0.5);
      diameter = uTileSize / TILE_SQRT3;
    } else if (uTileMode == 2) {
      edge = max(q.x, dot(q, vec2(0.5, TILE_SQRT3 * 0.5)));
    }
    float width = max(0.0, diameter - uTileGap);
    // Antialias one pixel at the boundary, including subpixel gaps and tiles.
    coverage = clamp(0.5 * (width + 1.0) - edge, max(0.0, 1.0 - uTileGap), min(1.0, width));
  }
  return origin + rotation * center;
}
`;
