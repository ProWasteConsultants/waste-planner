'use strict';
// Shared test utilities: deterministic RNG, geometry helpers, DOM element stubs.

/** mulberry32 — small, fast, seedable. Deterministic across runs and platforms. */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;
const normA = a => { let r = a % TAU; if (r > Math.PI) r -= TAU; if (r < -Math.PI) r += TAU; return r; };

/** Arc length of a pos[] array along the rear axle. */
const posLength = pos => pos.reduce((s, p, i) => (i ? s + Math.hypot(p.rx - pos[i - 1].rx, p.ry - pos[i - 1].ry) : 0), 0);

/**
 * Integrate Reeds-Shepp segments from a world start pose at turning radius R.
 * Mirrors the planner's internal rsIntegrate, scaled out of the unit frame.
 */
function integrateSegs(segs, sx, sy, sth, R) {
  let x = sx, y = sy, th = sth;
  for (const s of segs) {
    const v = s.v;
    if (s.t === 'S') { x += R * v * Math.cos(th); y += R * v * Math.sin(th); }
    else {
      const k = s.t === 'L' ? 1 : -1;
      x += R * k * (Math.sin(th + k * v) - Math.sin(th));
      y += -R * k * (Math.cos(th + k * v) - Math.cos(th));
      th += k * v;
    }
  }
  return { x, y, th };
}

/** The raw run-length-encoded gear sequence, including runs too short for wsGearSegments. */
function gearRuns(pos) {
  const runs = [];
  (pos || []).forEach(p => {
    const rv = !!p.rev;
    if (!runs.length || runs[runs.length - 1].rev !== rv) runs.push({ rev: rv, n: 0 });
    runs[runs.length - 1].n++;
  });
  return runs;
}

// ── DOM element stubs ──
const selectEl = value => ({ value, tagName: 'SELECT' });
const canvasEl = (width, height = 800) => ({ width, height, tagName: 'CANVAS' });
const checkboxEl = checked => ({ checked, type: 'checkbox', tagName: 'INPUT' });

/** Elements that make wsSweptMpp() return a known metres-per-pixel value. */
function mppElements({ scale = 100, paperWmm = 841, canvasWidth = 1682 } = {}) {
  return {
    'ws-scale-sel': selectEl(String(scale)),
    'ws-paper-sel': selectEl(`${paperWmm},594`),
    'ws-pdf-canvas': canvasEl(canvasWidth),
  };
}

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };

module.exports = { rng, normA, TAU, posLength, integrateSegs, gearRuns, selectEl, canvasEl, checkboxEl, mppElements, pct };
