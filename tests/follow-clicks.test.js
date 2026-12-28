'use strict';
// (c) Path smoothing — wsFollowClicks / wsShouldRefine (index.html).
//
// Generate re-drives a hand-driven path along ONE smooth curve through the clicked
// points, within the vehicle's lock angle and steering speed. Its contract:
//   • the result is always drivable: lock angle and steering speed are hard limits
//   • each leg passes close to its clicks and finishes at the last one
//   • legs chain, so the path is continuous through a gear change
//   • a drive that cannot be followed returns null and the raw path is used
//
// The corpus is built the way wsSweptDriveMove records a drive: a vehicle integrated
// through the bicycle model, with a commit (pose, gear, clicked point) at each click.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine, SOURCE } = require('./extract.js');
const { rng, posLength, gearRuns, checkboxEl, mppElements, pct } = require('./helpers.js');

const MPP = 0.05;
const engine = (lockLimited = true) =>
  loadEngine({ elements: { ...mppElements(), 'ws-swept-lock': checkboxEl(lockLimited) } });
const ws = engine(true);
const free = engine(false);

/** One recorded drive. `clickNoise` is how far (m) each click sits from where the truck got to. */
function drive(v, rnd, { gears = [1], clicks = 5, clickNoise = 0.2, mpp = MPP } = {}) {
  const WB = v.wb / mpp, dMax = ws.wsDeltaMax(v), step = ws.WS_STEP_M / mpp;
  const mx = 2 * dMax / (ws.wsLockToLockM(v) / mpp) * step;
  let rx = 500, ry = 500, h = (rnd() * 2 - 1) * Math.PI, d = 0;
  const state = () => ({ fx: rx + WB * Math.cos(h), fy: ry + WB * Math.sin(h), hdg: h, delta: d });
  const commits = [{ state: state(), gear: null }], pos = [];
  for (const g of gears) for (let c = 0; c < clicks; c++) {
    const target = (rnd() * 2 - 1) * 0.75 * dMax;
    for (let i = 0; i < 12; i++) {                       // 3 m between clicks
      d += Math.max(-mx, Math.min(mx, target - d));
      const dh = g * step / WB * Math.tan(d);
      rx += g * step * Math.cos(h + dh / 2); ry += g * step * Math.sin(h + dh / 2);
      h = ws.wsNormA(h + dh);
      pos.push({ ...state(), rx, ry, rev: g < 0 });
    }
    const n = () => (rnd() - 0.5) * 2 * clickNoise / mpp, s = state();
    commits.push({ state: s, gear: g, click: { x: (g > 0 ? s.fx : rx) + n(), y: (g > 0 ? s.fy : ry) + n() } });
  }
  return { v, mpp, gears, path: { vehicleId: v.id, commits, pos } };
}

const GEARS = [[1], [-1], [1, -1], [-1, 1], [1, -1, 1]];
const rnd = rng(0x0DA1);
const DRIVES = [];
for (const v of ws.WS_VEH) for (const gears of GEARS) for (let k = 0; k < 3; k++) DRIVES.push(drive(v, rnd, { gears }));
const follow = (e, d) => e.wsFollowClicks(d.path, d.v, d.mpp);
const OUT = DRIVES.map(d => follow(ws, d));
const name = i => `${DRIVES[i].v.id} ${JSON.stringify(DRIVES[i].gears)} #${i}`;

/** Steering angle between consecutive poses, from the rear axle's arc. null = no movement. */
function steerOf(a, b, WB) {
  const dh = ws.wsNormA(b.hdg - a.hdg), chord = Math.hypot(b.rx - a.rx, b.ry - a.ry);
  if (chord < 1e-6) return null;
  const arc = Math.abs(dh) > 1e-9 ? chord * (dh / 2) / Math.sin(dh / 2) : chord;
  return Math.atan((b.rev ? -1 : 1) * dh / arc * WB);
}
/** Each leg's poses, split where the gear changes. */
function legsOf(out) {
  const legs = [];
  out.forEach((p, i) => { if (!i || p.rev !== out[i - 1].rev) legs.push([]); legs[legs.length - 1].push(p); });
  return legs;
}

test('the corpus covers every built-in vehicle and both gears, and every drive is followed', () => {
  assert.equal(DRIVES.length, ws.WS_VEH.length * GEARS.length * 3);
  OUT.forEach((o, i) => assert.ok(o && o.length > 4, `${name(i)} was not followed`));
});

// ── which paths are smoothed ────────────────────────────────────────────
test('wsShouldRefine: generated paths are left alone, driven paths are smoothed', () => {
  assert.equal(ws.wsShouldRefine({ label: 'AUTO' }), false, 'Reeds-Shepp auto-paths');
  assert.equal(ws.wsShouldRefine({ label: 'CAL' }), false, 'calibration circles');
  assert.equal(ws.wsShouldRefine({}), true);
  assert.equal(ws.wsShouldRefine(null), false);
});

test('wsSweptFinalize smooths through wsFollowClicks, gated on wsShouldRefine, else the raw path', () => {
  assert.match(SOURCE, /const usePos = \(smoothOn && wsShouldRefine\(path\) && wsFollowClicks\(path, v, mpp\)\) \|\| path\.pos;/);
  assert.ok(!SOURCE.includes('wsRefinePos'), 'the retired smoother is back');
});

// ── the vehicle's limits ────────────────────────────────────────────────
test('never steers past the vehicle’s lock angle', () => {
  for (const e of [ws, free]) DRIVES.forEach((d, i) => {
    const out = e === ws ? OUT[i] : follow(free, d), dMax = ws.wsDeltaMax(d.v);
    for (let j = 1; j < out.length; j++) {
      if (out[j].rev !== out[j - 1].rev) continue;
      const s = steerOf(out[j - 1], out[j], d.v.wb / d.mpp);
      if (s !== null) assert.ok(Math.abs(s) <= dMax + 1e-4, `${name(i)} pose ${j}: ${s} past ${dMax}`);
    }
  });
});

// Steering change per step. The first angle of a leg is free (wheels turned at standstill)
// and the last pose is interpolated onto the final click, so neither pair is a rate sample.
function worstRate(outs) {
  let worst = 0, at = '';
  outs.forEach((out, i) => {
    const { v, mpp } = DRIVES[i], perStep = 2 * ws.wsDeltaMax(v) / ws.wsLockToLockM(v) * ws.WS_STEP_M;
    legsOf(out).forEach(leg => {
      const s = [];
      for (let j = 1; j < leg.length - 1; j++) s.push(steerOf(leg[j - 1], leg[j], v.wb / mpp));
      for (let j = 1; j < s.length; j++) if (s[j] !== null && s[j - 1] !== null) {
        const r = Math.abs(s[j] - s[j - 1]) / perStep;
        if (r > worst) { worst = r; at = name(i); }
      }
    });
  });
  return { worst, at };
}

test('never turns the wheel faster than the vehicle’s lock-to-lock time', () => {
  const { worst, at } = worstRate(OUT);
  assert.ok(worst <= 1.001, `steering speed reached ${worst.toFixed(3)}× the limit (${at})`);
  // The check can fail: with the limit unticked the same drives exceed it.
  assert.ok(worstRate(DRIVES.map(d => follow(free, d))).worst > 1.5, 'ws-swept-lock is not being read');
});

test('a vehicle’s own lock-to-lock time overrides the 6 s default', () => {
  const v = ws.WS_VEH.find(x => x.id === 'as_mrv88');
  assert.equal(v.lockS, 4);
  assert.ok(Math.abs(ws.wsLockToLockM(v) - 5 / 3.6 * 4) < 1e-12);
  assert.equal(ws.wsLockToLockM({}), ws.WS_LOCK_TO_LOCK_M);
  assert.equal(ws.wsLockToLockM(null), ws.WS_LOCK_TO_LOCK_M);
});

// ── the path follows the clicks ─────────────────────────────────────────
test('each leg passes close to every click and finishes at the last one', () => {
  const missAll = [], missEnd = [];
  OUT.forEach((out, i) => {
    const { path, gears, mpp } = DRIVES[i];
    const legs = legsOf(out), per = (path.commits.length - 1) / gears.length;
    assert.equal(legs.length, gears.length, name(i));
    legs.forEach((leg, l) => {
      const lead = p => gears[l] > 0 ? [p.fx, p.fy] : [p.rx, p.ry];
      for (let c = 0; c < per; c++) {
        const k = path.commits[1 + l * per + c].click;
        missAll.push(Math.min(...leg.map(p => Math.hypot(lead(p)[0] - k.x, lead(p)[1] - k.y))) * mpp);
        if (c === per - 1) { const e = lead(leg[leg.length - 1]); missEnd.push(Math.hypot(e[0] - k.x, e[1] - k.y) * mpp); }
      }
    });
  });
  const say = a => `p50 ${pct(a, 0.5).toFixed(3)} m · p99 ${pct(a, 0.99).toFixed(3)} m · max ${Math.max(...a).toFixed(3)} m`;
  if (process.env.SHOW) console.log('clicks', say(missAll), '| ends', say(missEnd));
  assert.ok(Math.max(...missAll) < 0.6, `clicks: ${say(missAll)}`);
  assert.ok(pct(missAll, 0.5) < 0.15, `clicks: ${say(missAll)}`);
  assert.ok(Math.max(...missEnd) < 0.6, `ends: ${say(missEnd)}`);
});

test('path length stays close to the driven length', () => {
  OUT.forEach((out, i) => {
    const r = posLength(out) / posLength(DRIVES[i].path.pos);
    assert.ok(r > 0.85 && r < 1.15, `${name(i)}: ${r.toFixed(3)}× the driven length`);
  });
});

test('the same drive gives the same path at another plan scale', () => {
  const d = DRIVES[0], k = 4, s = x => x / k;
  const path = { ...d.path,
    pos: d.path.pos.map(p => ({ ...p, rx: s(p.rx), ry: s(p.ry), fx: s(p.fx), fy: s(p.fy) })),
    commits: d.path.commits.map(c => ({ ...c, state: { ...c.state, fx: s(c.state.fx), fy: s(c.state.fy) },
      click: c.click && { x: s(c.click.x), y: s(c.click.y) } })) };
  const out = ws.wsFollowClicks(path, d.v, d.mpp * k);
  assert.equal(out.length, OUT[0].length);
  out.forEach((p, i) => assert.ok(Math.hypot(p.rx * k - OUT[0][i].rx, p.ry * k - OUT[0][i].ry) * d.mpp < 0.01, `pose ${i} moved`));
});

// ── the poses are well formed ───────────────────────────────────────────
test('gears keep their order and the path never jumps', () => {
  OUT.forEach((out, i) => {
    assert.deepEqual(gearRuns(out).map(g => g.rev), DRIVES[i].gears.map(g => g < 0), name(i));
    for (let j = 1; j < out.length; j++) {
      const lead = Math.hypot(out[j].rx - out[j - 1].rx, out[j].ry - out[j - 1].ry) * DRIVES[i].mpp;
      assert.ok(lead <= ws.WS_STEP_M + 1e-6, `${name(i)} pose ${j} jumps ${lead.toFixed(3)} m`);
      if (out[j].rev !== out[j - 1].rev)
        assert.ok(lead < 1e-6 && Math.abs(ws.wsNormA(out[j].hdg - out[j - 1].hdg)) < 1e-9, `${name(i)}: gear change moved the truck`);
    }
  });
});

test('the front axle stays exactly one wheelbase ahead of the rear', () => {
  OUT.forEach((out, i) => out.forEach(p => {
    const { v, mpp } = DRIVES[i];
    assert.ok(Math.abs(Math.hypot(p.fx - p.rx, p.fy - p.ry) - v.wb / mpp) < 1e-6, name(i));
    assert.ok(Math.abs(ws.wsNormA(Math.atan2(p.fy - p.ry, p.fx - p.rx) - p.hdg)) < 1e-9, name(i));
    assert.equal(typeof p.rev, 'boolean');
  }));
});

test('deterministic, and the recorded drive is not changed', () => {
  for (const i of [0, 7, 14]) {
    const before = JSON.stringify(DRIVES[i].path);
    assert.deepEqual(follow(ws, DRIVES[i]), OUT[i]);
    assert.equal(JSON.stringify(DRIVES[i].path), before);
  }
});

// ── fallbacks ───────────────────────────────────────────────────────────
test('a drive without recorded clicks is not followed, so the raw path is used', () => {
  const v = ws.WS_VEH[0], { path } = DRIVES[0];
  assert.equal(ws.wsFollowClicks(null, v, MPP), null);
  assert.equal(ws.wsFollowClicks({}, v, MPP), null);
  assert.equal(ws.wsFollowClicks({ commits: path.commits.slice(0, 1), pos: path.pos }, v, MPP), null);
  const old = { ...path, commits: path.commits.map(c => ({ state: c.state })) };   // saved before gears were recorded
  assert.equal(ws.wsFollowClicks(old, v, MPP), null);
});

test('a click the truck came nowhere near does not drag the path to it', () => {
  const d = DRIVES[0], last = d.path.commits.length - 1;
  const commits = d.path.commits.map((c, i) => i === last ? { ...c, click: { x: c.click.x + 40 / MPP, y: c.click.y } } : c);
  const out = ws.wsFollowClicks({ ...d.path, commits }, d.v, MPP), e = out[out.length - 1], s = commits[last].state;
  assert.ok(Math.hypot(e.fx - s.fx, e.fy - s.fy) * MPP < 0.6, 'the path chased an unreachable click');
});
