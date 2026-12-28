'use strict';
// Layout generator polish — the testable maths behind the interaction work.
//
// Covers the shift-key drag constraints (B1), room edge dimensions (B5), the
// hard-waste zone predicate (B4) and the architectural door symbols (B7). The
// pointer plumbing, SVG rendering and DXF writing sit on top of these and are
// verified by the wiring guards at the bottom rather than by unit tests.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLayout, SOURCE, extractBlock } = require('./extract.js');

const ws = loadLayout();

// ── B1: shift constraints ───────────────────────────────────────────────
test('wsSnapVertexOrtho: squares the dragged corner to its nearest neighbour axis', () => {
  const prev = { x: 100, y: 0 }, next = { x: 0, y: 100 };
  // dragged just right of `prev`'s X — snapping X is the smaller move
  assert.deepEqual(ws.wsSnapVertexOrtho({ x: 105, y: 8 }, prev, next), { x: 100, y: 8 });
  // dragged just below `next`'s Y — snapping Y is the smaller move
  assert.deepEqual(ws.wsSnapVertexOrtho({ x: 40, y: 96 }, prev, next), { x: 40, y: 100 });
});

test('wsSnapVertexOrtho: the snapped point shares an axis with a neighbour', () => {
  const prev = { x: 10, y: 0 }, next = { x: 0, y: 60 };
  for (const p of [{ x: 55, y: 12 }, { x: 4, y: 51 }, { x: 30, y: 30 }, { x: -20, y: -5 }]) {
    const s = ws.wsSnapVertexOrtho(p, prev, next);
    const squared = s.x === prev.x || s.y === prev.y || s.x === next.x || s.y === next.y;
    assert.ok(squared, `snap of ${JSON.stringify(p)} -> ${JSON.stringify(s)} squares nothing`);
    // exactly one coordinate moves — the other is kept from the pointer
    assert.ok(s.x === p.x || s.y === p.y, 'a snap must not move both axes');
  }
});

test('wsSnapVertexOrtho: picks the smallest correction of the four candidates', () => {
  const prev = { x: 0, y: 0 }, next = { x: 100, y: 100 };
  const p = { x: 3, y: 62 };
  const s = ws.wsSnapVertexOrtho(p, prev, next);
  const cands = [{ x: prev.x, y: p.y }, { x: p.x, y: prev.y }, { x: next.x, y: p.y }, { x: p.x, y: next.y }];
  const best = Math.min(...cands.map(c => Math.hypot(c.x - p.x, c.y - p.y)));
  assert.ok(Math.abs(Math.hypot(s.x - p.x, s.y - p.y) - best) < 1e-9);
  assert.deepEqual(s, { x: 0, y: 62 }, 'x is only 3 px away, y is 38');
});

test('wsSnapVertexOrtho: copes with a missing neighbour', () => {
  // 5 px to square X against the neighbour, 9 px to square Y — X wins
  assert.deepEqual(ws.wsSnapVertexOrtho({ x: 5, y: 9 }, { x: 0, y: 0 }, null), { x: 0, y: 9 });
  assert.deepEqual(ws.wsSnapVertexOrtho({ x: 5, y: 9 }, null, null), { x: 5, y: 9 }, 'no neighbours, no snap');
});

test('wsSnapAxis: locks a whole-room drag to the dominant axis', () => {
  assert.deepEqual(ws.wsSnapAxis(30, -4), { dx: 30, dy: 0 });
  assert.deepEqual(ws.wsSnapAxis(3, -40), { dx: 0, dy: -40 });
  assert.deepEqual(ws.wsSnapAxis(-25, 25), { dx: -25, dy: 0 }, 'a tie goes to horizontal, deterministically');
  assert.deepEqual(ws.wsSnapAxis(0, 0), { dx: 0, dy: 0 });
});

test('wsSnapAxis: the locked axis keeps its full magnitude', () => {
  // Axis-lock must not shorten the drag — only zero the other component.
  for (const [dx, dy] of [[12, 3], [-7, 40], [0, 9], [5, -5]]) {
    const r = ws.wsSnapAxis(dx, dy);
    assert.ok((r.dx === dx && r.dy === 0) || (r.dx === 0 && r.dy === dy));
  }
});

// ── B5: room dimensions ─────────────────────────────────────────────────
test('wsDimText: metres to one decimal', () => {
  assert.equal(ws.wsDimText(200, 0.05), '10.0 m');
  assert.equal(ws.wsDimText(0, 0.05), '0.0 m');
  assert.equal(ws.wsDimText(123, 0.05), '6.2 m', 'rounds, not truncates');
  assert.equal(ws.wsDimText(1, 0.05), '0.1 m');
  assert.equal(ws.wsDimText(100, 0.02), '2.0 m', 'scale-dependent, not pixel-dependent');
});

const RECT = { id: 'A', pts: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }] };

test('wsRoomDimEdges: one dimension per edge with the right lengths', () => {
  const e = ws.wsRoomDimEdges(RECT, 0.05, { offset: 9, minPx: 26 });
  assert.equal(e.length, 4);
  assert.deepEqual(e.map(x => x.text), ['10.0 m', '5.0 m', '10.0 m', '5.0 m']);
  assert.deepEqual(e.map(x => x.edge), [0, 1, 2, 3]);
  assert.ok(Math.abs(e[0].metres - 10) < 1e-9);
});

test('wsRoomDimEdges: text sits OUTSIDE the room, never over its contents', () => {
  const e = ws.wsRoomDimEdges(RECT, 0.05, { offset: 9, minPx: 26 });
  // the polygon is the unit square scaled; a point inside would be 0<x<200, 0<y<100
  for (const d of e) {
    const inside = d.tx > 0 && d.tx < 200 && d.ty > 0 && d.ty < 100;
    assert.equal(inside, false, `edge ${d.edge} label at ${d.tx},${d.ty} is inside the room`);
  }
});

test('wsRoomDimEdges: text is never upside-down', () => {
  const poly = { id: 'P', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 140, y: 90 },
                                { x: 60, y: 140 }, { x: -30, y: 70 }] };
  for (const d of ws.wsRoomDimEdges(poly, 0.05, {}))
    assert.ok(d.deg > -90 && d.deg <= 90, `edge ${d.edge} reads at ${d.deg}°`);
});

test('wsRoomDimEdges: a reversed edge reads 0°, not 360°', () => {
  const e = ws.wsRoomDimEdges(RECT, 0.05, {});
  assert.ok(Math.abs(e[2].deg) < 1e-9, 'the right-to-left edge must normalise to 0');
});

test('wsRoomDimEdges: edges too short to letter are skipped', () => {
  const spike = { id: 'S', pts: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 202, y: 3 }, { x: 0, y: 100 }] };
  const e = ws.wsRoomDimEdges(spike, 0.05, { minPx: 26 });
  assert.equal(e.length, 3, 'the 3.6 px sliver gets no dimension string');
  assert.equal(e.some(x => x.edge === 1), false);
});

test('wsRoomDimEdges: the offset scales with the label factor', () => {
  const near = ws.wsRoomDimEdges(RECT, 0.05, { offset: 5 })[0];
  const far = ws.wsRoomDimEdges(RECT, 0.05, { offset: 20 })[0];
  const dNear = Math.hypot(near.tx - near.mx, near.ty - near.my);
  const dFar = Math.hypot(far.tx - far.mx, far.ty - far.my);
  assert.ok(Math.abs(dNear - 5) < 1e-9);
  assert.ok(Math.abs(dFar - 20) < 1e-9);
});

// ── B4: hard waste zone ─────────────────────────────────────────────────
test('wsIsHardWasteZone: matches hard waste and bulky items, nothing else', () => {
  for (const item of [{ label: 'Bulky / hard waste zone' }, { label: 'Hard Waste Area' },
                      { code: 'ALLOW_HARD', label: '' }, { label: 'bulky goods store' }])
    assert.equal(ws.wsIsHardWasteZone(item), true, JSON.stringify(item));
  for (const item of [{ label: '240L bin' }, { label: 'Aisle' }, { label: 'Compactor' },
                      { code: 'COLUMN', label: 'Column' }, {}, null])
    assert.equal(ws.wsIsHardWasteZone(item), false, JSON.stringify(item));
});

test('zones and access aisles can never share a colour', () => {
  assert.equal(ws.WS_ZONE_PURPLE, '#7B1FA2');
  // A typed zone carries its own colour, the legacy hard-waste item keeps purple,
  // and an aisle stays red — one expression decides all three.
  assert.ok(SOURCE.includes("const zHex = wsIsZone(e) ? wsZoneColour(e) : (zone ? WS_ZONE_PURPLE : '#DC4646');"),
    'the zone/aisle colour split must come from one place');
});

// ── B7: door symbols ────────────────────────────────────────────────────
test('wsDoorGeometry: single door is one leaf plus one quarter-circle swing', () => {
  const g = ws.wsDoorGeometry('SINGLE', 0.92, 0.10);
  assert.equal(g.leaves.length, 1);
  assert.equal(g.arcs.length, 1);
  assert.equal(g.panels.length, 0, 'a swing door has no panel');
  assert.equal(g.width, 0.92);
  // the leaf is exactly the door width long, drawn open at 90°
  const [p0, p1] = g.leaves[0];
  assert.ok(Math.abs(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) - 0.92) < 1e-9, 'leaf length = door width');
  assert.equal(p0[0], -0.46, 'hinged at the opening edge');
  // the arc radius equals the leaf, and sweeps a quarter turn
  assert.ok(Math.abs(g.arcs[0].r - 0.92) < 1e-9);
  assert.ok(Math.abs(Math.abs(g.arcs[0].a1 - g.arcs[0].a0) - 90) < 1e-9, 'quarter-circle swing');
  assert.equal(g.arcs[0].cx, p0[0], 'the arc is centred on the hinge');
});

test('wsDoorGeometry: double door is two mirrored leaves, each half the width', () => {
  const g = ws.wsDoorGeometry('DOUBLE', 1.84, 0.10);
  assert.equal(g.leaves.length, 2);
  assert.equal(g.arcs.length, 2);
  g.leaves.forEach(([a, b]) =>
    assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - 0.92) < 1e-9, 'each leaf is half the opening'));
  // hinged at opposite jambs and swinging opposite ways
  assert.deepEqual(g.leaves.map(l => l[0][0]).sort((x, y) => x - y), [-0.92, 0.92]);
  assert.notEqual(g.arcs[0].dir, g.arcs[1].dir, 'the leaves must mirror');
  assert.ok(Math.abs(g.arcs[0].r - g.arcs[1].r) < 1e-9);
});

test('wsDoorGeometry: roller door is a panel with no swing arc', () => {
  const g = ws.wsDoorGeometry('ROLLER', 2.40, 0.15);
  assert.equal(g.arcs.length, 0, 'a roller door does not swing');
  assert.equal(g.leaves.length, 0);
  assert.equal(g.panels.length, 1);
  assert.ok(g.rollDashed, 'the curtain roll is shown dashed');
  assert.equal(g.width, 2.40);
  // the panel spans the full opening and sits in the wall thickness
  const xs = g.panels[0].map(p => p[0]), ys = g.panels[0].map(p => p[1]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 2.40) < 1e-9);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 0.15) < 1e-9);
});

test('wsDoorGeometry: widths are editable and the geometry follows', () => {
  const wide = ws.wsDoorGeometry('SINGLE', 1.20, 0.10);
  assert.equal(wide.width, 1.20);
  assert.ok(Math.abs(wide.arcs[0].r - 1.20) < 1e-9, 'a wider leaf sweeps a wider arc');
  const roller = ws.wsDoorGeometry('ROLLER', 3.60, 0.20);
  const xs = roller.panels[0].map(p => p[0]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 3.60) < 1e-9);
});

test('wsDoorGeometry: falls back to sane defaults', () => {
  const d = ws.wsDoorGeometry('SINGLE', 0, 0);
  assert.equal(d.width, 0.92, 'default single leaf is 920 mm');
  assert.equal(d.wall, 0.10);
  assert.equal(ws.wsDoorGeometry('DOUBLE', 0, 0).width, 1.84, 'default double is 2 x 920');
  assert.equal(ws.wsDoorGeometry('ROLLER', 0, 0).width, 2.40, 'default roller is 2400 mm');
  assert.equal(ws.wsDoorGeometry('NONSENSE', 0.92, 0.1).leaves.length, 1, 'unknown kind falls back to single');
});

test('wsDoorGeometry: every door has jambs marking the opening', () => {
  for (const k of ['SINGLE', 'DOUBLE', 'ROLLER']) {
    const g = ws.wsDoorGeometry(k, 0, 0);
    assert.equal(g.jambs.length, 2, k + ' must show both reveals');
    assert.deepEqual(g.opening.map(p => p[0]), [-g.width / 2, g.width / 2]);
  }
});

test('the door kinds offered match the fixtures list', () => {
  assert.deepEqual(Object.keys(ws.WS_DOOR_KINDS).sort(), ['DOUBLE', 'ROLLER', 'SINGLE']);
  for (const code of ['DOOR', 'DOOR2', 'ROLLER'])
    assert.ok(SOURCE.includes("code: '" + code + "'"), 'fixture ' + code + ' missing from WS_FIXTURES');
  assert.match(SOURCE, /door: 'SINGLE'/);
  assert.match(SOURCE, /door: 'DOUBLE'/);
  assert.match(SOURCE, /door: 'ROLLER'/);
});

test('a drawn library shape beats the plain circle on the plan', () => {
  // The circle branch is a fallback: a hand-drawn drain or bollard must render
  // its drawn outline on plan, thumbnail and DXF alike (the DXF block writer
  // already prefers shp.outline over the round flag).
  assert.ok(SOURCE.includes("if (e.round && !(eshp && eshp.source === 'drawn'))"),
    'the round branch must yield to a drawn shape');
});

// ── door palette thumbnails ─────────────────────────────────────────────
test('door palette thumbnails are the plan door symbol, not the squashed profile', () => {
  assert.ok(SOURCE.includes('f.door ? wsDoorThumb(f.door, f.w, f.d,'),
    'door fixtures must route to wsDoorThumb');
  const svg = ws.wsDoorThumb('SINGLE', 0.92, 0.10, '#B0BEC5', 26);
  assert.match(svg, /<path d="M[\d.-]+,[\d.-]+ A/, 'the swing arc is drawn');
  assert.ok((svg.match(/<line /g) || []).length >= 3, 'both jambs and the open leaf are drawn');
  const dbl = ws.wsDoorThumb('DOUBLE', 1.84, 0.10, '#B0BEC5', 26);
  assert.equal((dbl.match(/ A[\d.]+,/g) || []).length, 2, 'a double door swings two arcs');
  const roller = ws.wsDoorThumb('ROLLER', 2.4, 0.15, '#B0BEC5', 26);
  assert.match(roller, /<polygon /, 'roller panel sits in the wall');
  assert.match(roller, /stroke-dasharray="2 2"/, 'dashed curtain line');
  assert.ok(!/ A[\d.]+,/.test(roller), 'a roller door has no swing arc');
  // the symbol must fit its box — the swing arc is the part the old profile lost
  for (const sv of [svg, dbl, roller]) {
    const nums = [...sv.matchAll(/(?:x1|y1|x2|y2)="(-?[\d.]+)"/g)].map(m => +m[1]);
    nums.forEach(v => assert.ok(v >= -0.5 && v <= 26.5, 'coordinate inside the box: ' + v));
  }
});

// ── unit-box path parsing (shared by SVG, DXF and palette thumbnails) ───
test('wsPathPolys: Z followed by M starts a clean subpath', () => {
  // The baler detail shape: a closed chamber plus a separate ejection line.
  // Z is consumed at the top of the parse loop — a second advance here used to
  // eat the following M and draw a stray diagonal through the shape.
  const polys = ws.wsPathPolys('M0.10,0.10 L0.90,0.10 L0.90,0.62 L0.10,0.62 Z M0.10,0.78 L0.90,0.78');
  assert.equal(polys.length, 2);
  assert.equal(polys[0].length, 5, 'the closed subpath ends back at its start');
  assert.deepEqual(polys[0][4], { x: 0.10, y: 0.10 });
  assert.deepEqual(polys[1], [{ x: 0.10, y: 0.78 }, { x: 0.90, y: 0.78 }],
    'the second subpath must not inherit the closed one\'s start point');
});

test('wsShapePolys: normalises the unit box to the real footprint, centred', () => {
  const polys = ws.wsShapePolys('M0,0 L1,0 L1,1 L0,1 Z', 2.0, 1.0, 0.05); // 2m × 1m at 20 px/m
  assert.equal(polys.length, 1);
  const xs = polys[0].map(p => p.x), ys = polys[0].map(p => p.y);
  assert.equal(Math.max(...xs), 20); assert.equal(Math.min(...xs), -20);
  assert.equal(Math.max(...ys), 10); assert.equal(Math.min(...ys), -10);
});

// ── wiring guards ───────────────────────────────────────────────────────
test('the tool panel has preset widths per tab, not a drag handle', () => {
  assert.ok(!SOURCE.includes('wsStartResize'), 'free drag-resize is removed');
  assert.ok(!SOURCE.includes('ws-resize-handle'), 'the resize handle element is gone');
  assert.match(SOURCE, /function wsPanelWidthFor\(tab\)/, 'widths are predefined per tab');
  assert.ok(SOURCE.includes("if (tab === 'calculator') return Math.min("),
    'the bin calculator runs wide');
  assert.ok(SOURCE.includes('return 348;   // layout + swept: one room-card-wide column'),
    'layout and swept paths get the single-column width');
  assert.ok(!SOURCE.includes('wsPanelMaxToggle'), 'the Max control is gone — collapse is the only panel verb');
  assert.ok(SOURCE.includes("window.addEventListener('resize', wsPanelApplyWidth);"),
    'the window-relative widths re-derive on resize');
});

test('the tool tabs run vertically in a side rail and fill its height', () => {
  assert.ok(SOURCE.includes('.ws-tool-tab{flex:1 1 0;'),
    'each tab stretches to share the full rail height');
  assert.ok(SOURCE.includes('writing-mode:vertical-rl;padding:13px 0;'),
    'tab labels are vertical');
  assert.ok(SOURCE.includes('.ws-tool-tabs{display:flex;flex-direction:column'),
    'the rail stacks tabs vertically');
  assert.ok(SOURCE.includes('.ws-tool-panel{width:500px;flex-shrink:0;background:#1a1a1a;border-left:1px solid #333;display:flex;flex-direction:row-reverse'),
    'row-reverse pins the tab strip to the far right; the body pops out to its LEFT');
  assert.ok(SOURCE.includes('.ws-tool-tabs{display:flex;flex-direction:column;align-items:stretch;gap:2px;width:44px;flex-shrink:0;border-left:1px solid #333;'),
    'the rail borders face the body on its left');
  assert.ok(SOURCE.includes('.ws-tool-tab.active{background:#167E7E;color:#fff;border-left:2px solid #167E7E;}'),
    'the selected tab is solid teal with white text');
});

test('Actions/Layers/Markups/Set Scale are strip tabs with independent flyouts', () => {
  for (const n of ['actions', 'layers', 'markups', 'scale'])
    assert.ok(SOURCE.includes(`id="ws-strip-${n}"`), n + ' tab exists in the tool strip');
  const fly = SOURCE.slice(SOURCE.indexOf('id="ws-fly-actions"'), SOURCE.indexOf('id="ws-fly-layers"'));
  assert.ok(fly.includes("wsLayoutDo('undo')") && fly.includes("wsLayoutDo('redo')") &&
            fly.includes('id="ws-layout-clr"') && fly.includes('wsLayoutClearPage()'),
    'Actions flyout = Undo / Redo / spacing / Clear');
  assert.ok(!fly.includes('Generate layout'), 'Generate lives ONLY in the Bin Rooms header');
  assert.ok(!SOURCE.includes('ws-gen-btn'), 'the old full-page Generate button is gone');
  assert.equal(SOURCE.split('id="ws-layout-clr"').length, 2, 'the spacing toggle has one home');
  assert.ok(SOURCE.includes('position:absolute;left:45px;'),
    'flyouts overlay the canvas — opening or closing never moves the plan');
  // the Layers/Markups cards and scale controls MOVE (same ids) into flyouts
  for (const pair of [["'ws-layer-panel', 'ws-fly-layers'"], ["'ws-markup-panel', 'ws-fly-markups'"], ["'ws-scale-wrap', 'ws-scale-slot'"]])
    assert.ok(SOURCE.includes('mv(' + pair[0] + ')'), pair[0] + ' docked into its flyout');
  assert.ok(SOURCE.includes('_wsPillDragMoved'), 'remaining pills still drag-suppress clicks');
});

// ── design-canvas UI patch (Lachy, 25 Aug) ──────────────────────────────
test('the screens nav is a thin LHS rail with vertical labels; NO top header bar', () => {
  const nav = SOURCE.slice(SOURCE.indexOf('<div class="side-nav" id="side-nav">'), SOURCE.indexOf('<!-- MAIN CONTENT'));
  assert.ok(nav.length > 0, 'the rail exists before the content column');
  for (const id of ['nav-workspace', 'nav-compliance', 'nav-costcheck', 'nav-orgqueue', 'nav-wmp-queue', 'nav-admin'])
    assert.ok(nav.includes(`id="${id}"`), id + ' lives in the rail');
  assert.ok(SOURCE.includes('.side-nav{\n  width:52px;'), 'widened for legible labels and a larger mark');
  assert.ok(SOURCE.includes('.side-nav .nav-item{\n  writing-mode:vertical-rl;'), 'vertical labels, same style');
  assert.ok(nav.includes('class="rail-account"') && nav.includes('id="user-avatar-initials"'),
    'the account chip is pinned in the rail');
  assert.ok(SOURCE.includes('.rail-account{margin-top:auto;'), 'pinned at the BOTTOM of the rail');
  assert.ok(SOURCE.includes('.side-nav .nav-item.active{background:#167E7E;color:#fff;') &&
            SOURCE.includes('.ws-strip-tab.active{background:#167E7E;color:#fff;'),
    'selected tabs on both LHS rails are solid teal with white text');
  assert.ok(SOURCE.includes('.rail-account:hover .rail-account-info{display:block;}'),
    'name and role appear on hover');
  assert.ok(!SOURCE.includes('<div class="topbar">'), 'no top header bar exists at all');
  const chip = SOURCE.slice(SOURCE.indexOf('<div class="ws-top-chip" id="ws-top-chip">'), SOURCE.indexOf('<!-- PROJECTS SCREEN -->'));
  assert.ok(chip.includes('id="breadcrumb"') && chip.includes('id="ws-pill-council"'),
    'the pill = project name + read-only council');
  assert.ok(!chip.includes('org-switcher'), 'the ORGANISATION is never in the project pill');
  assert.ok(SOURCE.includes('function wsTopChipToggle()'), 'the chip collapses out of the way');
  assert.match(SOURCE, /\.ws-top-chip\{[^}]*--text:#fff;--muted:#D7E2E2;color:#fff;/s,
    'the chip carries its own dark-theme tokens — the page :root is the light theme');
  assert.ok(SOURCE.includes('.ws-embed .side-nav{display:none!important}'), 'embed mode hides the rail too');
});

// ── design-canvas UI patch 3 (Lachy, 25 Aug) ────────────────────────────
test('rail tabs distribute over the full height and labels are legible', () => {
  assert.ok(SOURCE.includes('.side-nav .nav-item{\n  writing-mode:vertical-rl;padding:12px 0;border-radius:0;\n  flex:1 1 0;'),
    'nav tabs stretch to share the rail height');
  assert.match(SOURCE, /\.side-nav \.nav-item\{[^}]*font-size:13px/s, 'rail text enlarged for legibility');
  assert.ok(SOURCE.includes('.ws-strip-tab{\n  flex:1 1 0;min-height:0;'),
    'tool-strip tabs distribute too');
  const brand = SOURCE.slice(SOURCE.indexOf('id="topbar-brand"'), SOURCE.indexOf('id="nav-tools"'));
  assert.ok(brand.includes('src="favicon.svg"'), 'the rail-top monogram IS the favicon asset');
  assert.ok(brand.includes('title="WastePlanner"'), 'full name on hover');
});

test('tool strip flyouts open independently, each at its own tab height', () => {
  assert.equal((SOURCE.match(/<div class="ws-flyout" id="ws-fly-/g) || []).length, 4,
    'each tab owns its own flyout element');
  assert.ok(!SOURCE.includes('_wsStripOpen'), 'no shared one-at-a-time state — the four toggle independently');
  assert.ok(SOURCE.includes("const open = fly.style.display === 'none';"),
    'a click toggles just that flyout');
  assert.ok(SOURCE.includes('Math.min(tab.offsetTop, h - fly.offsetHeight - 8)'),
    "the flyout opens at its tab's height, clamped to the shell");
  assert.match(SOURCE, /\.ws-flyout\{[^}]*font-size:12px/s, 'flyout text enlarged for legibility');
  assert.match(SOURCE, /\.ws-flyout\{[^}]*width:290px/s, 'flyout panels widened');
});

test('project pill: council is a read-only project setting; organisation lives on the account chip', () => {
  const acct = SOURCE.slice(SOURCE.indexOf('<div class="rail-account"'), SOURCE.indexOf('<!-- MAIN CONTENT'));
  assert.ok(acct.includes('id="org-switcher"'), 'the org switcher moved to the account chip');
  assert.ok(SOURCE.includes('function wsUpdateProjectPill()'), 'pill follows the working project');
  assert.ok(SOURCE.includes('function wsPillCouncilOpen()') && SOURCE.includes('openProjectDetail(id)'),
    'clicking the council text opens project settings — it is never a chrome dropdown');
  assert.ok(SOURCE.includes("p && p.council"), 'the council comes from the PROJECT record');
});

test('zoom floor = fit; fullscreen keeps the layout and recalculates the floor', () => {
  assert.ok(SOURCE.includes('function wsFitScale()'), 'fit is derived once, from the available canvas');
  assert.ok(SOURCE.includes('WS.fitScale = fit;'), 'the fitted zoom is remembered as the floor');
  assert.equal((SOURCE.match(/Math\.max\(WS\.fitScale \|\| 0\.1, Math\.min\(5,/g) || []).length, 2,
    'both zoom paths (buttons + wheel) clamp at the floor');
  assert.ok(SOURCE.includes('function wsZoomFloorRecalc()'), 'the floor re-derives when the canvas changes');
  assert.ok(SOURCE.includes("window.addEventListener('resize', wsZoomFloorRecalc);"), 'on resize');
  assert.ok(SOURCE.includes("document.addEventListener('fullscreenchange'"), 'and on fullscreen toggle');
  assert.ok(SOURCE.includes('function wsFullscreenToggle()') &&
            SOURCE.includes('document.documentElement.requestFullscreen()'),
    'fullscreen = the whole app (rails and panels included), not a bare canvas');
  assert.ok(SOURCE.includes('id="ws-fs-btn"'), 'the fullscreen button exists and is wired');
});

test('panel changes never move the plan: fit is rail-to-tab, the expanded body just overlays', () => {
  assert.ok(SOURCE.includes('area.clientWidth - 46 - 24'),
    'fit is computed against rail-to-tab space — the minimised strip, never the expanded body');
  const setw = SOURCE.slice(SOURCE.indexOf('function wsPanelSetW'), SOURCE.indexOf('function wsPanelWidthFor'));
  assert.ok(!setw.includes('WS.panX') && !setw.includes('wsFitPage') && !setw.includes('WS.scale'),
    'panel width changes touch NO view state — the body overlays the sheet');
  assert.ok(!SOURCE.includes('wsPanelOccupies'), 'the panel-tracking fit is gone');
});

test('bin calculator: white headings, collapsed advisory notes, narrower panel', () => {
  assert.match(SOURCE, /\.ws-vol-title\{[^}]*color:#fff/s, 'DEV SUMMARY / DWELLING MIX headings are white');
  assert.match(SOURCE, /\.wsr-title\{font-size:12px;font-weight:700;color:#fff;/, 'RESIDENTIAL / ADDITIONAL STORAGE headings are white and larger');
  assert.ok(SOURCE.includes('id=&quot;notesToggle&quot;'), 'advisory notes sit behind a one-line toggle');
  assert.ok(SOURCE.includes('&lt;ul id=&quot;notesList&quot; style=&quot;display:none;&quot;&gt;'),
    'the bullet list starts collapsed');
  assert.ok(SOURCE.includes("ul.style.display='none';"), 'and re-collapses on every recalculation');
  assert.ok(SOURCE.includes("if (tab === 'calculator') return Math.min(Math.round(shellW * 0.55), 920);"),
    'the calculator panel is narrower — the table no longer sprawls');
  // round 2: larger type throughout, and a per-room footprint strip
  assert.ok(SOURCE.includes('.wsr-table{width:100%;border-collapse:separate;border-spacing:0;font-size:13.5px;}'),
    'result table type is 13.5px — height is abundant, use it');
  // direction (a): stream rows read as colour-edged cards, numbers right-aligned
  assert.ok(SOURCE.includes('class=&quot;wsr-srow&quot;'), 'stream rows carry the card class');
  for (const pair of [['GW','#b91c1c'],['REC','#f5b400'],['ORG','#22c55e'],['GLS','#8b5cf6'],['CARD','#2563eb'],['SOFT','#06b6d4']])
    assert.ok(SOURCE.includes(`tr[data-stream=${pair[0]}]&gt;td:first-child{border-left-color:${pair[1]};}`),
      pair[0] + ' row wears its stream colour on the leading edge');
  assert.ok(SOURCE.includes('text-align:right;font-variant-numeric:tabular-nums;'),
    'numeric columns right-align in tabular figures');
  assert.ok(SOURCE.includes('function unitHtml(v)'), 'units render small and quiet next to the value');
  assert.ok(SOURCE.includes('class=&quot;wsr-roomtotal&quot; id=&quot;roomfp_${rr.id}&quot;'),
    'every room block carries a footprint strip');
  assert.ok(SOURCE.includes('if(allowOn(room,id))aF+=Number(allowanceArea(room,id,prof).m2)||0;'),
    'room footprint = bin footprints + enabled additional-storage areas');
  assert.ok(SOURCE.includes('Total room footprint'), 'and says so in plain words');
});

test('project documents are a visual card grid with cached thumbnails', () => {
  assert.ok(SOURCE.includes('id="docs-list" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(185px,1fr));'),
    'the text list is a responsive card grid');
  assert.ok(SOURCE.includes('function docCardHtml(p, d)'), 'cards: thumb, one name line, ONE primary action');
  assert.ok(SOURCE.includes('function docMidTrunc(name, max)'), 'names truncate in the middle');
  const card = SOURCE.slice(SOURCE.indexOf('function docCardHtml'), SOURCE.indexOf('function docsRender()'));
  assert.ok(!/file size|toLocaleDateString|d\.ts/.test(card), 'no sizes or dates on the card');
  assert.ok(card.includes("{ label: 'Open in Design', fn: `docOpenInDesign('${d.id}')` }") &&
            card.includes("{ label: 'Open in Compliance Checker', fn: `docOpenInCompliance('${d.id}')` }"),
    'primary action is context-aware: plans to Design, WMPs to the checker');
  assert.ok(card.includes("p.council && !svc && (p.complianceRuns || 0) > 0"),
    'Submit is primary only in the never-submitted + council-set + checked window');
  assert.ok(card.includes("docSetKind('${d.id}'"), 'Treat as: Plan / WMP / Other lives in the ⋯ menu');
  assert.ok(SOURCE.includes('function docThumbEnsure(projectId, d)') ||
            SOURCE.includes('async function docThumbEnsure(projectId, d)'), 'thumbnails render once and cache');
  const th = SOURCE.slice(SOURCE.indexOf('async function docThumbEnsure'), SOURCE.indexOf('async function docsThumbBackfill'));
  assert.ok(th.includes("idbGetPdf(docThumbKey(projectId, d.id))") && SOURCE.includes('.thumb.png`'),
    'IDB first, bucket .thumb.png second, render only when neither exists');
  assert.ok(SOURCE.includes("cards.push(`<div class=\"doc-card doc-add\""), 'upload is a dashed tile in the grid');
  assert.ok(SOURCE.includes('function wsDxfLoadText(text)'),
    'the DXF loader is shared: file input and the grid card both use it');
  // the old Plans section is gone — the grid owns upload/open/extract now
  assert.ok(!SOURCE.includes('<div class="dc-title" style="margin-top:16px;">Plans</div>') &&
            !SOURCE.includes('detailRunExtraction'),
    'no separate Plans section or its orphaned handlers');
  assert.ok(SOURCE.includes("if (!document.getElementById('ds-pdf-none')) return;"),
    'refreshPlansUI no-ops safely for its remaining callers');
  // every PDF can reach the checker: WMPs as primary, others from the menu
  assert.ok(SOURCE.includes("docOpenInCompliance('${d.id}')") && SOURCE.includes('✓ Open in Compliance Checker'),
    'non-WMP PDFs get the checker in the overflow menu');
  assert.ok(SOURCE.includes("/wmp|waste[ _-]?management/"), 'WMP name inference widened');
  assert.ok(SOURCE.includes("<button class=\"doc-primary\" onclick=\"viewReviewResponse(currentProjectId)\">View response</button>"),
    'review responses render as tagged cards keeping their behaviour');
});

test('Open in Design loads the project into the canvas, not just the tab', () => {
  // Regression: when the old Plans section was removed, docOpenInDesign replaced
  // openCurrentProjectInPlanner but only called showScreen — the workspace opened
  // with no plan, no saved layout state and no project name. Both grid actions
  // must route through wsOpenProject, which owns plan auto-load + state restore.
  const pdfFn = SOURCE.slice(SOURCE.indexOf('async function docOpenInDesign('),
                             SOURCE.indexOf('async function docOpenInCompliance('));
  assert.ok(pdfFn.includes('wsOpenProject(p, { stage })'),
    'docOpenInDesign routes through wsOpenProject (on the stage the document was chosen for)');
  assert.ok(pdfFn.includes('await wsSetProjectPlan(currentProjectId, rec.buf, rec.name, { stage, file: false, docId })'),
    'and stores the plan through the ONE setter every plan path uses');
  assert.ok(pdfFn.includes('WS.loadedProjectPdfFor = null'),
    'and clears the session marker so a newly chosen document replaces the PDF already up');
  const dxfFn = SOURCE.slice(SOURCE.indexOf('async function docOpenInDesignDxf('),
                             SOURCE.indexOf('async function docSignedUrl('));
  assert.ok(dxfFn.includes('wsOpenProject(p)'),
    'the DXF grid action carries the project context too');
  // wsOpenProject itself must keep its auto-load path — it is what the grid relies on
  const open = SOURCE.slice(SOURCE.indexOf('function wsOpenProject(project, opts = {})'),
                            SOURCE.indexOf('let _wsPanelCollapsed'));
  assert.ok(open.includes('loadProjectPdf(project.id, st).then(rec =>') &&
            open.includes('wsLoadPdfBytes(rec.buf.slice(0), rec.name)'),
    'wsOpenProject auto-loads the stored plan into the canvas');
  assert.ok(open.includes("localStorage.getItem('ws_state_' + project.id)"),
    'and restores the saved design state for the project');
});

test('a plan saved before plans were filed as documents still gets a grid card', () => {
  // Regression: createProject stored a picked PDF in the project-plan slot only
  // ({uid}/{projectId}.pdf, p.pdf_name) with no document record, and docsRender
  // renders p.docs only — the plan was saved but had no card, so there was
  // nothing to click to open it in Design.
  const grid = SOURCE.slice(SOURCE.indexOf('function docsRender()'),
                            SOURCE.indexOf('function docMenuToggle'));
  assert.ok(grid.includes('!docs.some(d => d.name === p.pdf_name)'),
    'the plan-slot card appears only while no document record covers the stored plan');
  assert.ok(grid.includes('docOpenProjectPlan()'),
    'and its primary action opens it in Design');
  assert.ok(grid.includes("[{ id: 'plan', name: p.pdf_name }, ...docs]"),
    'the pseudo-doc rides the thumbnail backfill');
  const openFn = SOURCE.slice(SOURCE.indexOf('function docOpenProjectPlan()'),
                              SOURCE.indexOf('async function docOpenInDesign('));
  assert.ok(openFn.includes('wsOpenProject(p)'),
    'docOpenProjectPlan routes through wsOpenProject, which owns plan auto-load');
  assert.ok(SOURCE.includes("d.id === 'plan' ? await loadProjectPdf(projectId) : await docLoad(projectId, d.id)"),
    'docThumbEnsure can read the project-plan slot for the pseudo-doc');
  // and the gap stops growing: both createProject paths now file the plan as a document
  const filed = SOURCE.match(/docStore\(project\.id, NP\.buf, NP\.name, 'Plans'\)/g) || [];
  assert.equal(filed.length, 2, 'both createProject paths file the picked plan as a document');
});

test('the export dialog is isolated from the canvas pan/select handlers', () => {
  // Regression: #ws-sheet-modal is a CHILD of #ws-canvas-area, whose mousedown
  // handlers preventDefault unclaimed clicks (pan, marquee, markup hit tests) —
  // which blocked focusing the dialog's inputs, so the fields could not be
  // edited at all. Every pointer event from the dialog must stop at the modal.
  const modal = SOURCE.slice(SOURCE.indexOf('id="ws-sheet-modal"'), SOURCE.indexOf('id="ws-sheet-modal"') + 700);
  assert.ok(modal.includes('event.stopPropagation();" onmousemove="event.stopPropagation()"'),
    'mousedown and mousemove stop at the modal');
  assert.ok(modal.includes('onwheel="event.stopPropagation()"'),
    'scrolling the dialog must not zoom the plan behind it');
  assert.ok(modal.includes('if(event.target===this)wsSheetDlgClose()'),
    'clicking the backdrop still closes the dialog');
});

test('an exported sheet is never offered as a Design base plan', () => {
  // Regression: exported sheets are filed as 'Export' documents, and their
  // card's primary action was Open in Design — which silently replaced the
  // project's base plan with the flattened export. The next sheet export then
  // screened the burned-in layout at 60% like any base plan, under a crisp
  // live copy. Screening itself was never wrong; the input was.
  const card = SOURCE.slice(SOURCE.indexOf('function docCardHtml'), SOURCE.indexOf('function docsRender()'));
  assert.ok(card.includes("isPdf && kind === 'Export'"), 'Export PDFs are special-cased before the plan branch');
  const exportBranch = card.slice(card.indexOf("isPdf && kind === 'Export'"), card.indexOf('isPlan && isPdf'));
  assert.ok(exportBranch.includes("{ label: 'Download', fn: `docDownload('${d.id}')` }"),
    'their primary action is Download; Treat as → Plan is the deliberate override');
  // DXF exports keep Open in Design — a DXF loads as an underlay layer and
  // never touches the project plan slot
  assert.ok(card.includes("docOpenInDesignDxf('${d.id}')"));
});

test('compliance checker setup: upload + scan at the top, toolbar-style headings', () => {
  const panel = SOURCE.slice(SOURCE.indexOf('&lt;div class=&quot;setup-inner fade&quot;&gt;'), SOURCE.indexOf('&lt;!-- CHECKER WRAP --&gt;'));
  const order = ['&lt;!-- WMP Upload --&gt;', '&lt;!-- Scan button --&gt;',
                 '&gt;Project&lt;', 'Council &amp; Guidelines', '&lt;!-- Optional submission --&gt;']
    .map(m => panel.indexOf(m));
  assert.ok(order.every(i => i >= 0), 'all setup cards present');
  for (let i = 1; i < order.length; i++)
    assert.ok(order[i] > order[i - 1], 'document upload and scan lead; details follow');
  // de-clutter: the mode picker is OUT of the form cards — it sits above the
  // setup form and only shows for council officers, the one role with a
  // choice (setRole locks everyone else to pre-lodgement). It must NOT live
  // in the topbar: the embedded platform hides the topbar entirely, which is
  // how the pills once shipped invisible.
  assert.ok(!panel.includes('id=&quot;mode-pre&quot;') && !panel.includes('id=&quot;mode-title&quot;'),
    'no mode UI inside the setup form cards');
  const bar = SOURCE.slice(SOURCE.indexOf('&lt;div class=&quot;role-tabs&quot;&gt;'), SOURCE.indexOf('&lt;!-- SETUP PANEL --&gt;'));
  assert.ok(!bar.includes('id=&quot;mode-tabs&quot;'), 'mode pills are not in the hidden topbar');
  // pills are relocated at boot into the always-visible checker toolbar
  assert.ok(SOURCE.includes('id=&quot;mode-tabs-slot&quot;'), 'the toolbar has a slot for the mode pills');
  assert.ok(SOURCE.includes("mode-tabs-slot&#x27;).appendChild(document.getElementById(&#x27;mode-tabs&#x27;))"),
    'boot moves the pills into the toolbar');
  assert.ok(SOURCE.includes("document.getElementById(&#x27;mode-tabs&#x27;).style.display = isCouncil ? &#x27;flex&#x27; : &#x27;none&#x27;;"),
    'setRole reveals them for council officers only');
  // the platform's role message must flow through the real setRole — the old
  // handler clicked element ids from a previous page version and silently
  // left council accounts in planner mode
  const cs2 = checkerScript ? checkerScript() : '';
  assert.ok(cs2.includes('setRole(role, document.querySelectorAll(\'.role-tab\')[tabIdx])'),
    'wp-set-role applies the role through setRole');
  assert.ok(!cs2.includes("getElementById('mode-council')"), 'dead legacy role plumbing removed');
  assert.ok(panel.includes('display:grid;grid-template-columns:1fr;gap:10px;align-items:start;'),
    'setup cards stack in one column — they live in a 420px rail now');
  assert.ok(!panel.includes('privacy-badge') && panel.includes('🔒 Project data is isolated'),
    'privacy boilerplate reduced to one quiet line');
  assert.ok(SOURCE.includes('.setup-title{font-size:12px;font-weight:700;color:#00d4d4;text-transform:uppercase;'),
    'card headings match the workspace toolbar language');
  assert.ok(SOURCE.includes('.setup-card{background:#1c2222;border:1px solid #2f3a3a;border-radius:8px;'),
    'cards match the workspace group cards');
  assert.equal(SOURCE.split('id=&quot;wmp-drop-zone&quot;').length, 2, 'exactly one upload zone survived the move');
  assert.equal(SOURCE.split('id=&quot;scan-btn&quot;').length, 2, 'exactly one scan button survived the move');
});

// ── checker: guideline card + dual view + cross-references ──────────────────
function checkerScript() {
  const a = SOURCE.indexOf('id="compliance-iframe" srcdoc="');
  const b = SOURCE.indexOf('&quot; sandbox=&quot;allow-scripts', a);
  assert.ok(a >= 0 && b > a, 'checker srcdoc bounds');
  return SOURCE.slice(a, b)
    .replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function extractCheckerFn(src, name) {
  const at = src.indexOf('function ' + name);
  assert.ok(at >= 0, name + ' exists in the checker');
  let depth = 0;
  for (let j = src.indexOf('{', at); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  throw new Error('unbalanced braces for ' + name);
}

test('guideline source card: one source of truth, honest fallback states', () => {
  const cs = checkerScript();
  assert.ok(cs.includes('function guidelineSourceInfo()'), 'a single function decides what the scan runs against');
  // the scan snapshots it and every echo reads the snapshot — displayed and
  // used can never differ
  assert.ok(cs.includes('state.checkedDoc = guidelineSourceInfo();'), 'scan takes one snapshot');
  assert.ok(cs.includes("'Checked against: ' + state.checkedDoc.short"), 'toolbar echoes the snapshot');
  assert.ok(cs.includes('checked-against-line') && cs.includes('state.checkedDoc.short'),
    'the results screen names the same document');
  assert.ok(cs.includes('State fallback — no council document'), 'state fallback is tagged, not disguised');
  assert.ok(cs.includes('No guidelines loaded'), 'empty state is stated plainly');
  assert.ok(SOURCE.includes('.gl-card.gl-empty{border-style:dashed'), 'empty state renders as a dashed card');
  // card anatomy + inline viewer (scroll/zoom only)
  for (const id of ['id=&quot;gl-card&quot;', 'id=&quot;gl-thumb&quot;', 'id=&quot;gl-file&quot;', 'id=&quot;gl-viewer&quot;'])
    assert.ok(SOURCE.includes(id), id + ' present');
  assert.ok(cs.includes('function glOpenViewer()') && cs.includes('function glCloseViewer()'), 'inline viewer opens and closes');
  // gdot/gname/gmeta survive — the existing fallback hierarchy text is untouched
  for (const id of ['id=&quot;gdot&quot;', 'id=&quot;gname&quot;', 'id=&quot;gmeta&quot;'])
    assert.ok(SOURCE.includes(id), id + ' kept for the status writers');
  // thumbnail: rendered once, cached in IDB and the bucket — parent bridge
  assert.ok(cs.includes("type: 'wp-guideline-req'"), 'iframe asks the parent for the library doc');
  assert.ok(SOURCE.includes("e.data.type !== 'wp-guideline-req'"), 'parent bridge answers with a signed URL + thumb');
  assert.ok(SOURCE.includes("'guideline-thumbs/' + rid + '.png'"), 'thumb cached as PNG in storage');
  assert.ok(SOURCE.includes("'gthumb:' + rid"), 'thumb cached in IDB per device');
  assert.ok(SOURCE.includes('async function glBridgeThumb'), 'bridge renders page 1 only when neither cache has it');
  // stale replies for a council the user already left never repaint the card
  assert.ok(cs.includes('e.data.reqId !== state.glReqId'), 'only the latest request wins');
});

test('dual document view: two panes, independent controls, tabs when narrow', () => {
  for (const id of ['id=&quot;doc-panes&quot;', 'id=&quot;pane-wmp-viewer&quot;', 'id=&quot;pane-guide-viewer&quot;', 'id=&quot;doc-tabbar&quot;'])
    assert.ok(SOURCE.includes(id), id + ' present');
  const cs = checkerScript();
  assert.ok(cs.includes("paneNav('wmp'") && cs.includes("paneNav('guide'"), 'independent page controls');
  assert.ok(cs.includes("paneZoomBtn('wmp'") && cs.includes("paneZoomBtn('guide'"), 'independent zoom controls');
  assert.ok(SOURCE.includes('@media (max-width:1100px)') &&
            SOURCE.includes('.doc-panes.dual .pdf-viewer.tab-active{display:flex !important;}'),
    'panes collapse to WMP / Guideline tabs on small screens');
  assert.ok(cs.includes('IntersectionObserver'), 'pages render lazily');
  assert.ok(!cs.includes('numPages, 20'), 'the 20-page render cap is gone — every referenced page is reachable');
  // the guideline pane shows the checked-against document or nothing — never a stand-in
  assert.ok(cs.includes("panes.classList.toggle('dual', !!gdoc)"), 'no guideline PDF, no second pane');

  // ── the workspace, not a mode ──
  // no second screen: the checker wrap is always visible and nothing toggles
  // a setup panel in or out of view
  assert.ok(!SOURCE.includes('.checker-wrap.active'), 'no active-gating on the workspace');
  assert.ok(!cs.includes("setup-panel').style.display"), 'no code shows/hides a setup screen');
  // setup lives in the rail: a Setup tab whose content is the relocated form
  assert.ok(SOURCE.includes('id=&quot;tab-setup-btn&quot;') && SOURCE.includes('id=&quot;tab-content-setup&quot;'),
    'Setup is the first rail tab');
  assert.ok(SOURCE.includes("tab-content-setup&#x27;).appendChild(document.getElementById(&#x27;setup-panel&#x27;))"),
    'boot moves the setup form into the rail, ids and handlers intact');
  // panes populate the moment documents arrive, before any check
  assert.ok(cs.includes('paneLoad(PANE.wmp, state.pdfDoc)') && cs.indexOf('paneLoad(PANE.wmp, state.pdfDoc)') < cs.indexOf('// ── SCAN ──'),
    'the WMP fills its pane on upload');
  assert.ok(cs.includes('function glCardRender') && cs.includes('paneShowGuide();'),
    'the guideline pane follows the source card live');
  assert.ok(SOURCE.includes('id=&quot;pane-wmp-empty&quot;'), 'the empty WMP pane is itself a drop target');
  // running a check updates the rail in place — panes stay put
  assert.ok(cs.includes("switchTab('summary', document.getElementById('tab-summary-btn'))"),
    'a scan flips the rail to Summary, not the view');
  assert.ok(cs.includes("if (pane.doc === doc && document.getElementById(pane.prefix + '-pg-1')) return;"),
    'reloading the same document is a no-op — panes keep their scroll');
  assert.ok(SOURCE.includes('id=&quot;toolbar-scan-btn&quot;'), 'Run check sits in the workspace toolbar');
  // findings rail collapses; on narrow screens it is a bottom drawer
  assert.ok(cs.includes('function railToggle()') && SOURCE.includes('.comments-panel.collapsed{width:34px;}'),
    'the rail is collapsible');
  assert.ok(SOURCE.includes('.comments-panel{width:auto;height:44vh;'), 'narrow screens get a bottom drawer');
  // a failed scan replaces the spinner panel with error markup; every scan
  // start must restore it or the next scan dies on a null #scan-bar
  assert.ok(cs.includes('slp.innerHTML = SCAN_PANEL_HTML'), 'scan panel restored on every scan start');
});

test('equipment work lives in the equipment tab, in four distinct sections', () => {
  const eq = SOURCE.slice(SOURCE.indexOf('id="stab-equipment"'), SOURCE.indexOf('<!-- REVIEW QUEUE SCREEN -->') > 0
    ? SOURCE.indexOf('<!-- REVIEW QUEUE SCREEN -->') : SOURCE.length);
  // spec-sheet intake first, then shapes, then the library, then contractors
  const order = ['adm-group adm-setup', 'AI Spec-Sheet Import', 'id="eqb-drop"', 'Equipment proposals queue',
                 'adm-group adm-shape', 'Plan-View Shape Editor',
                 'adm-group adm-db', 'id="eql-body"',
                 'adm-group adm-ctr', 'ctlAdd()'].map(m => eq.indexOf(m));
  assert.ok(order.every(i => i >= 0), 'every equipment section is present');
  for (let i = 1; i < order.length; i++)
    assert.ok(order[i] > order[i - 1], 'intake, shapes, library, contractors — in that order');
  assert.ok(SOURCE.includes('.adm-group.adm-shape{border-left:3px solid #7C6BD6;}') &&
            SOURCE.includes('.adm-group.adm-ctr{border-left:3px solid #4E86C4;}'),
    'each section is visually distinct, like the council groups');
  // spec sheets are uploaded ONLY here — the council uploader is guidelines-only
  assert.ok(!SOURCE.includes('name="cgb-mode"'), 'no spec-sheet mode on the guidelines uploader');
  assert.ok(SOURCE.includes("onclick=\"cgbSetMode('guidelines');document.getElementById('cgb-files').click()\""),
    'the council zone locks itself to guidelines');
  assert.ok(SOURCE.includes("onclick=\"cgbSetMode('equipment');document.getElementById('eqb-files').click()\""),
    'the equipment zone locks itself to spec sheets');
  // batches render under their own uploader, never under the other one
  assert.ok(SOURCE.includes("cgbRenderInto('cgb-rows', null, r => r.mode !== 'equipment');") &&
            SOURCE.includes("cgbRenderInto('eqb-rows', 'eqb-actions', r => r.mode === 'equipment');"),
    'rows render into the host matching their own mode');
  assert.ok(!SOURCE.includes('use the bulk uploader (Rates'), 'no stale pointer to the old location');
});

test('council registry is one list: uploader, checker and rates DB all read it', () => {
  const cs = checkerScript();
  // the checker dropdown is filled from the platform registry — a hard-coded
  // list made councils added in admin (and given guidelines there) unselectable
  assert.ok(cs.includes('function applyCouncilRegistry(list)'), 'the checker accepts a council registry');
  assert.ok(cs.includes("if (e.data?.type === 'wp-councils')"), 'and listens for it');
  assert.ok(SOURCE.includes("type: 'wp-councils', list: cregistry"), 'the parent pushes it when the checker opens');
  assert.ok(SOURCE.includes("sb.from('councils').select('value,label,state')"),
    'the registry comes from the councils table, merged over the embedded list');
  assert.ok(cs.includes('GUIDELINE_DB[c.value] = { loaded: false'),
    'registry councils register so the guideline hierarchy resolves for them');
  assert.ok(cs.includes("html += '<optgroup label=\"Not listed\">"), '"not listed" survives the rebuild');
  // the guideline uploader offers every known council, not just ones that
  // already have a guideline (that was a catch-22)
  assert.ok(SOURCE.includes("sb.from('councils').select('label,state')"),
    'the uploader datalist reads the registry');
  assert.ok(SOURCE.includes('const CGB_COUNCIL_STATE = {}') && !SOURCE.includes('function cgbSetCouncil(i, el)'),
    'no council is picked per file any more — the Scope bar decides, and the state autofill map still serves the scope');
  assert.ok(!SOURCE.includes("const names = [...new Set((data || []).map(r => r.council_name).filter(Boolean))].sort();"),
    'the guidelines-only datalist source is gone');
  // admin ordering + the stored-guideline card on a council's rates
  const rates = SOURCE.slice(SOURCE.indexOf('id="stab-rates"'), SOURCE.indexOf('<!-- ANALYTICS TAB -->'));
  // two jobs live in this tab and must not read as one: setup/library first
  // (registry -> documents -> clause review), then the database that publishes
  const order = ['id="rdb-council"', 'adm-group adm-setup', 'Council Guidelines',
                 'adm-group adm-db', 'State &amp; council info', 'Residential rates']
    .map(m => rates.indexOf(m));
  assert.ok(order.every(i => i >= 0), 'every section is present');
  for (let i = 1; i < order.length; i++)
    assert.ok(order[i] > order[i - 1], 'scope, then documents, then the database — info above rates');
  // council management lives ON the Scope bar — there is no registry section
  assert.ok(!rates.includes('Council registry') && !rates.includes('id="rdb-councils-list"'), 'the standalone Council Registry section is gone');
  const scope = rates.slice(0, rates.indexOf('adm-group adm-setup'));
  assert.ok(scope.includes('id="rdb-council-actions"') && scope.includes('onclick="rdbRenameCouncil()"') && scope.includes('onclick="rdbDeleteSelectedCouncil()"'),
    'rename and delete sit next to the council dropdown, for the selected council');
  assert.ok(scope.includes('onclick="rdbAddCouncilToggle(true)"') && scope.includes('id="rdb-new-council-label"'), 'add council is an inline form on the Scope bar');
  assert.ok(!/rdb-state[^]*?(Delete|Remove) state/i.test(scope), 'states have no delete action');
  const sync = SOURCE.slice(SOURCE.indexOf('function admScopeSync()'), SOURCE.indexOf('function admScopeChanged()'));
  assert.ok(sync.includes("acts.style.display = label ? 'inline-flex' : 'none';"), 'the actions show only when a council (not State defaults) is selected');
  const ren = SOURCE.slice(SOURCE.indexOf('async function rdbRenameCouncil()'), SOURCE.indexOf('async function rdbDeleteSelectedCouncil()'));
  assert.ok(ren.includes(".update({ label }).eq('id', c.id)") && ren.includes(".update({ council_name: label }).eq('council_name', c.label)"),
    'a rename keeps the value (the rates key) and carries the guideline rows with it');
  assert.ok(SOURCE.includes("RDB._selectAfterLoad = value;   // the new council becomes the scope"), 'a new council is selected as soon as it is added');
  // State & council info is two label/value pairs wide; the free-text fields
  // span both, because a two-line textarea in a half column is unusable
  assert.ok(SOURCE.includes('.rdb-meta{display:grid;grid-template-columns:170px 1fr 170px 1fr;'),
    'the info grid is two columns');
  assert.ok(SOURCE.includes('.rdb-meta-wide{grid-column:1/-1;') &&
            SOURCE.includes('return RDB_META_LONG.has(k) ? `<div class="rdb-meta-wide">${cell}</div>` : cell;'),
    'long free-text fields span the full width');
  assert.ok(SOURCE.includes('@media (max-width:1180px){\n  .rdb-meta{grid-template-columns:170px 1fr;}'),
    'and it falls back to one pair when there is no room');
  assert.ok(SOURCE.includes('.adm-group.adm-setup{border-left:3px solid var(--teal);}') &&
            SOURCE.includes('.adm-group.adm-db{border-left:3px solid #C58B2A;}'),
    'the two groups are visually distinct, not just adjacent');
  // one state picker, and it belongs to the registry it scopes
  assert.equal(rates.split('id="rdb-state"').length, 2, 'exactly one state selector');
  assert.ok(rates.indexOf('id="rdb-state"') < rates.indexOf('adm-group adm-db'),
    'it sits with the registry at the top, above the database group');
  assert.ok(SOURCE.includes('async function rdbGuidelineCard()') && SOURCE.includes('id="rdb-guideline-card"'),
    'selecting a council shows what guideline it has on file');
  assert.ok(SOURCE.includes('rdbGuidelineCard();'), 'and it refreshes with the rates');
  assert.ok(SOURCE.includes('row = stCode ? await glBridgeStateRow(stCode) : await glBridgeServingRow(label);'),
    'the card resolves the same serving row the checker uses — one source of truth');
  assert.ok(SOURCE.includes('_glBridgeAll = null;   // re-read guidelines'),
    'a Load re-reads, so a just-uploaded guideline shows');
});

test('a device-local text extract never shadows a stored library PDF', () => {
  const cs = checkerScript();
  // "which document do we SHOW" and "which text does the CHECK use" are two
  // questions. Conflating them meant a text extract in one browser's
  // localStorage outranked a PDF properly stored in the library: the card
  // kept saying "saved on this device only" and the side-by-side pane never
  // appeared, however many times the document was uploaded in admin.
  assert.ok(cs.includes('// THE DOCUMENT TO SHOW, decided independently of which TEXT the check uses.'),
    'the document is resolved separately from the text source');
  const fn = extractCheckerFn(cs, 'guidelineSourceInfo');
  const docAt = fn.indexOf('const doc =');
  assert.ok(docAt > 0 && docAt < fn.indexOf('if (sessionUp || persisted || served)'),
    'and resolved before any branch, so every branch can carry it');
  assert.ok(fn.includes("Object.assign({ kind: 'council', tag: null, note: null, dateStr: null }, doc)"),
    'council-text branches carry the document');
  assert.ok(fn.includes("if (!info.pdf) info.note = 'Text extract saved on this device only"),
    'the device-only note appears ONLY when no document is stored');
  assert.ok(fn.includes("if (!info.pdf) info.note = reqCount + ' clause-referenced text requirements on file"),
    'same for the text-requirements-only note');
  assert.ok(fn.includes("const pendingBits = doc.pdf ? Object.assign({}, doc, {"),
    'the fallback branches carry it too');
  // session upload outranks the library copy: it is the file actually in hand
  assert.ok(fn.indexOf("pdf: 'session'") < fn.indexOf("pdf: 'url'"),
    'a session upload wins over the library entry for display');
});

test('uploading a guideline in the checker stores the PDF, not just its text', () => {
  const cs = checkerScript();
  // persistGuidelineUpload only ever wrote extracted TEXT to localStorage —
  // one browser, no document. Hence "the source PDF is not stored": no
  // thumbnail, no View, no side-by-side pane, nothing on another device.
  assert.ok(cs.includes("type: 'wp-guideline-save'") && cs.includes('bytes: state.guidelineRawBytes'),
    'the checker hands the PDF bytes to the parent');
  assert.ok(cs.includes("if (e.data?.type === 'wp-guideline-saved')"), 'and takes the answer');
  assert.ok(cs.includes('state.guidelineLib = Object.assign({ ok: true, reqCount: 0 }, e.data);'),
    'a stored document becomes the card source — thumbnail, View, pane');
  assert.ok(cs.includes('used for this scan only'),
    'a refused upload says so rather than implying the document was kept');
  // parent side: real object in the bucket + a versioned library row
  assert.ok(SOURCE.includes("if (!e.data || e.data.type !== 'wp-guideline-save') return;"), 'the parent listens');
  assert.ok(SOURCE.includes("const path = `guidelines/${key}/${Date.now()}_${safe}`;") &&
            SOURCE.includes(".upload(path, new Blob([e.data.bytes], { type: 'application/pdf' })"),
    'the PDF lands in the same prefix the admin uploader uses');
  assert.ok(SOURCE.includes("notes: 'uploaded from the compliance checker',") &&
            SOURCE.includes('requirements: [],            // clauses come from extraction + review (C3)'),
    'it creates a versioned row with no clauses — approval still gates what serves');
  assert.ok(SOURCE.includes("_glBridgeAll = null;           // the serving row changed"),
    'the cached serving row is dropped so the new version shows immediately');
});

test('the checker never fakes a loaded guideline, and always offers the upload', () => {
  const cs = checkerScript();
  // five councils shipped as loaded:true with invented document names, so the
  // checker claimed a document nobody uploaded AND hid the upload row (it
  // only appeared on the not-loaded branches) — you could not add the real one
  const seeds = cs.slice(cs.indexOf('const GUIDELINE_DB = {'), cs.indexOf('function loadPersistedGuidelines'));
  assert.ok(!/loaded: true/.test(seeds), 'no council is seeded as having guidelines');
  // (loadPersistedGuidelines may set loaded:true — that row has real uploaded
  //  text behind it, which is exactly the point)
  assert.ok(!seeds.includes('City of Melbourne WMP Guidelines') && !seeds.includes('City of Sydney WMP Guidelines 2018'),
    'no invented document names remain');
  assert.ok(cs.includes('function cgApplyStatus(g)'), 'one function owns the status row');
  assert.ok(cs.includes("up.style.display = (s.kind !== 'council' || state.role === 'council') ? 'block' : 'none';"),
    'the upload row shows whenever this council has no document on file');
  assert.ok(cs.includes('cgApplyStatus();') && cs.includes('const s = guidelineSourceInfo();'),
    'the row renders from the same source as the card, so they cannot contradict');

  // a library PDF with no approved requirements is still a real document:
  // show it, but keep the echo honest about what the CHECK uses
  assert.ok(cs.includes("      ? { pdf: 'url', url: lib.url, thumb: lib.thumb || null,"),
    'a stored council PDF is attached even before its requirements are served');
  assert.ok(cs.includes("tag: 'Requirements not extracted yet'") && cs.includes('extract and approve it in Admin'),
    'and it says why the check still falls back');
  assert.ok(cs.includes('t.textContent = src.pdfLabel || src.label'),
    'the pane names the document it is showing, not the fallback');
  assert.ok(cs.includes("short: sf.name + (sf.version ? ', ' + sf.version : '') + ' (state fallback)'"),
    'the checked-against echo still names what the check actually uses');
});

test('storing a guideline document does not depend on AI extraction', () => {
  // "Save to library" only ever existed inside cgRenderReview — the UI that
  // renders AFTER cgExtract succeeds. So a failed extraction, a PDF with no
  // enforceable requirements, or no API key meant there was no save button at
  // all and the document was never stored: the admin panel looked like it did
  // nothing, and the checker rightly said "No guidelines stored".
  assert.ok(SOURCE.includes('async function cgStoreDocument()'), 'a save action exists on its own');
  assert.ok(SOURCE.includes('onclick="cgStoreDocument()"') && SOURCE.includes('⇪ Save document'),
    'and it is the upload row\'s only action — extraction moved to the Library row');
  const fn = SOURCE.slice(SOURCE.indexOf('async function cgStoreDocument()'), SOURCE.indexOf('async function cgSave()'));
  assert.ok(!/aiFetch|api-key|cgExtract|CG\.current/.test(fn), 'it never touches extraction or its state');
  // the storing itself is the ONE upload path (cgbUploadOne): PDF to storage, then a version
  const one = SOURCE.slice(SOURCE.indexOf('async function cgbUploadOne(r)'), SOURCE.indexOf('async function cgbUploadAll()'));
  assert.ok(fn.includes('if (await cgbUploadOne(r)) ok++;') &&
            one.includes("const path = `guidelines/${folder}/${Date.now()}_${safe}`;") &&
            one.includes('await cgInsertVersion(Object.assign({'), 'it stores the PDF and creates the version through the shared path');
  assert.ok(one.includes('requirements: [],     // structured rows come from extraction + review (C3)'),
    'with no clauses — approval still gates what a scan may cite');
  assert.ok(fn.includes("_glBridgeAll = null;         // the serving row changed") &&
            fn.includes('rdbGuidelineCard();'), 'and every surface refreshes to the new version');
  assert.ok(fn.includes('sql/2026-08-30-guideline-upload-by-council-officers.sql'),
    'a permission refusal names the migration rather than failing blankly');
  // the same cache drop after an extraction-based save
  assert.ok(SOURCE.slice(SOURCE.indexOf('async function cgSave()')).includes('_glBridgeAll = null;'),
    'cgSave drops the cached serving row too');
});

test('a saved guideline carries a real PDF, or says it does not', () => {
  // the single-doc form used to record only the FILE NAME, so a guideline
  // saved that way could never produce a thumbnail, a View PDF link or the
  // checker's guideline pane — it looked saved and was half-saved
  // the PDF is stored when the DOCUMENT is saved (cgStoreDocument / bulk
  // upload); a re-saved review keeps the pointer rather than re-uploading
  assert.ok(SOURCE.includes('source_file: CG.current.source_file || null,'),
    'a re-saved review version keeps pointing at the stored PDF');
  // legacy rows carrying a bare filename must never be offered as a link
  assert.ok(SOURCE.includes('function cgStoredPdfPath(row)') &&
            SOURCE.includes("return (typeof p === 'string' && p.indexOf('guidelines/') === 0) ? p : null;"),
    'one test decides whether a row has an openable PDF');
  assert.ok(SOURCE.includes('PDF not stored for this version'),
    'and the card says so instead of offering a link to nothing');
  assert.ok(SOURCE.includes('const storedPath = cgStoredPdfPath(row);'),
    'the checker bridge applies the same test before signing a URL');
});

test('admin guidelines section is scoped to one council', () => {
  // rows are approved against a specific document; showing another council's
  // library and queue while you type a different name invites approving
  // against the wrong one
  assert.ok(SOURCE.includes("const CG_SCOPE = { name: '', state: '' };") && SOURCE.includes('function cgScopeChanged(v)'),
    'the guidelines scope state still exists');
  // the scope is now set by the ONE shared Scope bar (admScopeSync is its
  // single writer); cg-name survives only as a hidden field for the readers
  assert.ok(SOURCE.includes('function admScopeSync()') && SOURCE.includes('onchange="admScopeChanged()"'),
    'the shared Scope bar drives the guidelines scope');
  assert.ok(SOURCE.includes('<input type="hidden" id="cg-name"'),
    'the old council field is hidden, not duplicated');
  assert.ok(SOURCE.includes('function cgScopeMatches(name)') && SOURCE.includes('function cgRenderLibrary()'),
    'the library renders through the scope');
  assert.ok(SOURCE.includes('const rows = (CG_LIB.rows || []).filter(r => cgScopeMatchesRow(r));'),
    'library entries are filtered by the selected scope (a council, or a state\'s own documents)');
  assert.ok(SOURCE.includes('const rows = listed.filter(r => cgScopeMatchesRow(CRQ_L.docs[r.council_guideline_id]));'),
    'the requirements list is filtered by the selected scope');
  // with nothing selected, no content and no prompt copy
  assert.ok(SOURCE.includes("if (!cgScopeActive()) { wrap.innerHTML = ''; return; }   // nothing scoped → nothing, no prompt"),
    'unselected library / list renders nothing, never another council');
  assert.ok(!SOURCE.includes('id="cg-scope-echo"') && !SOURCE.includes('Each saved PDF becomes a NEW version'), 'the scope chip and the versioning note are gone');
  // the selected council's document card is the same renderer the rates panel uses
  assert.ok(SOURCE.includes('async function glCouncilCard(label, mountId, emptyHint, opts)'), 'one card renderer');
  assert.ok(SOURCE.includes("glCouncilCard(CG_SCOPE.name, 'cg-council-card'") &&
            SOURCE.includes("glCouncilCard(label, 'rdb-guideline-card'"),
    'both panels mount it, so they cannot describe the same document differently');
});

test('finding cross-references: verbatim schema, three-tier degrade, strict matching', () => {
  const cs = checkerScript();
  // schema: per-document page + VERBATIM snippet, and the prompt says so
  assert.ok(cs.includes('"guideline_page"') && cs.includes('"guideline_snippet"'), 'guideline refs in the result schema');
  assert.ok(cs.includes('VERBATIM'), 'the scan prompt demands exact quotes');
  assert.ok(cs.includes('Do NOT paraphrase'), 'and forbids cleanup');
  // tier 1: clicking a finding jumps both panes to their referenced pages
  assert.ok(cs.includes('paneGo(PANE.wmp, c.page, id)') &&
            cs.includes('paneGo(PANE.guide, c.guideline_page, id)'), 'page jump is the contract, in both panes');
  assert.ok(cs.includes("docTab('wmp')") && cs.includes("docTab('guide')"), 'on tabs, the jump brings the relevant tab forward');
  // tier 3: every failure path returns null silently
  assert.ok(cs.includes('catch (e) { return null; }'), 'no text layer / no match degrades silently');
  assert.ok(!cs.includes('bestScore'), 'the fuzzy best-score matcher is gone — it could paint the wrong text');

  // tier 2, functionally: the extracted matcher tolerates punctuation and
  // whitespace but never highlights anything short of the exact word sequence
  const fns = extractCheckerFn(cs, 'hlNorm') + '\n' + extractCheckerFn(cs, 'hlLocate');
  const hlLocate = new Function(fns + '\nreturn hlLocate;')();
  const vp = { width: 100, height: 200 };
  const items = [
    { str: 'The bin room shall provide', transform: [1, 0, 0, 12, 10, 150], width: 40, height: 12 },
    { str: 'a 1,500mm clear aisle', transform: [1, 0, 0, 12, 10, 130], width: 38, height: 12 },
    { str: 'unrelated text entirely', transform: [1, 0, 0, 12, 10, 110], width: 30, height: 12 },
  ];
  const hit = hlLocate(items, vp, 'shall provide a 1,500mm clear');
  assert.ok(hit && hit.length === 2, 'verbatim snippet spanning two text items matches both');
  assert.ok(Math.abs(hit[0].x - 0.1) < 1e-9, 'rect geometry derives from the item transform');
  assert.ok(hlLocate(items, vp, 'SHALL provide; a “1.500mm” clear'), 'case, punctuation and quote noise are tolerated');
  assert.equal(hlLocate(items, vp, 'bin room must provide a clear aisle'), null, 'a paraphrase never matches');
  assert.equal(hlLocate(items, vp, 'clear 1,500mm a provide'), null, 'same words, wrong order — never matches');
  assert.equal(hlLocate(items, vp, 'aisle'), null, 'too-short snippets are refused rather than guessed');
  assert.equal(hlLocate([], vp, 'shall provide a 1,500mm clear'), null, 'empty text layer degrades to null');
});

test('swept panel is sectioned with a live vehicle diagram', () => {
  const tab = SOURCE.slice(SOURCE.indexOf('id="ws-tab-swept"'), SOURCE.indexOf('<div class="screen fill" id="screen-calculator">'));
  for (const hd of ['>Vehicle<', '>Path<', '>Options<', '>Output<'])
    assert.ok(tab.includes(hd), hd + ' section exists — no more one flat button row');
  assert.ok(tab.includes('id="ws-veh-diagram"'), 'the selected vehicle renders as a diagram');
  assert.ok(tab.includes('onchange="wsSweptVehDiagram()"'), 'the diagram follows the selection');
  assert.ok(SOURCE.includes('function wsSweptVehDiagram()'), 'renderer exists');
  const fn = SOURCE.slice(SOURCE.indexOf('function wsSweptVehDiagram()'), SOURCE.indexOf('function wsSweptPopulateVehicles'));
  assert.ok(fn.includes('const L = (v.fo || 0) + (v.wb || 0) + (v.ro || 0);'),
    'drawn from the record\'s true dimensions — the same numbers the kinematics use');
  assert.ok(fn.includes("(v.rww * 2).toFixed(1) + ' m w2w'"),
    'turn diameter states wall-to-wall when present (it governs), kerb-to-kerb otherwise');
  // every path/option/output control keeps its id and handler
  for (const c of ['wsSweptDriveStart()', 'wsAutoPathStart()', 'wsSweptGenerate()', 'wsUndoLastNode()', 'wsClearSweptPath()',
                   'id="ws-swept-gear"', 'id="ws-swept-clr"', 'id="ws-swept-smooth"', 'id="ws-swept-lock"',
                   'wsCalibrationCircle()', 'id="ws-swept-dxf"', 'id="ws-swept-status"', 'id="ws-swept-metrics"'])
    assert.ok(tab.includes(c), c + ' survives the restructure');
  assert.ok(/id="ws-swept-cal"[^>]*style="display:none;/.test(tab) && SOURCE.includes("function wsCalibrationCircle(){\n  if (!(typeof wmpgIsStaff === 'function' && wmpgIsStaff())) return;"),
    'Calibrate is PWC staff only and ships hidden');
});

test('status pill is the one status home; Design uploads plans and runs AI extract', () => {
  const tab = SOURCE.slice(SOURCE.indexOf('id="ws-tab-layout"'), SOURCE.indexOf('id="ws-tab-swept"'));
  assert.ok(!tab.includes('id="ws-layout-status"'), 'no status line at the panel foot beneath Zones');
  assert.ok(SOURCE.includes('id="ws-float-status-txt"') && SOURCE.includes('<span id="ws-layout-stats"'),
    'the pill carries the message and the clash warning');
  const st = SOURCE.slice(SOURCE.indexOf('function wsLayoutUpdateStats'), SOURCE.indexOf('// C5: advisory council warnings'));
  assert.ok(st.includes('clashing with') && !st.includes('% used') && !st.includes('footprint'), 'only what needs fixing — no running totals');
  const fx = SOURCE.slice(SOURCE.indexOf('function wsFloatStatus'), SOURCE.indexOf('function wsLayoutAutosave'));
  assert.ok(!fx.includes('_wsPanelCollapsed'), 'the pill shows regardless of the panel state');
  assert.ok(/WS\._mode\)/.test(fx) && fx.includes('wsFloatClear();'), 'a message hides itself, but stays while a tool is waiting on a click');
  assert.ok(SOURCE.includes('.wsl-cta-teal{background:#00A5A5;'), 'Generate layout is bright teal');
  assert.ok(SOURCE.includes('id="ws-plan-file"') && SOURCE.includes('onchange="wsLoadPdfFile(this.files[0]);'),
    'plans upload straight from Design (attaching to the project, or starting a draft)');
  assert.ok(SOURCE.includes("if (e.data && e.data.type === 'ws-ai-extract') wsRunAiExtract();") &&
            SOURCE.includes('function wsRunAiExtract()'),
    'the calculator Dev Summary triggers AI extraction against the open plan');
  assert.ok(SOURCE.includes("parent.postMessage({type:'ws-ai-extract'},'*')"),
    'via a button in the Dev Summary pane');
  // extraction feedback must land IN the pane: the canvas pill sits under the
  // expanded panel, which made a silent success/failure look like a dead button
  assert.ok(SOURCE.includes('function wsCalcExtractSay(text, busy)'), 'one reporter for every stage');
  assert.ok(SOURCE.includes("f.contentWindow.postMessage({ type: 'ws-ai-extract-status', text, busy: !!busy }, '*')"),
    'stages post back into the calculator iframes');
  assert.ok(SOURCE.includes('id=&quot;aiExtractMsg&quot;'), 'the pane has a status line under the button');
  assert.ok(SOURCE.includes("e.data.type === 'ws-ai-extract-status'"), 'and the calc bridge renders it');
  const fn2 = SOURCE.slice(SOURCE.indexOf('async function wsRunAiExtract()'), SOURCE.indexOf('function wsPushSummaryToCalc'));
  assert.ok(!/wsFloatStatus\(/.test(fn2.replace(/wsCalcExtractSay/g, '')),
    'every wsRunAiExtract message goes through the pane reporter');
  assert.ok(!SOURCE.includes('<div class="dc-title">Project Tools</div>'),
    'the Project Tools card is gone from the project page');
});

test('Cost Check is off the nav until it ships; the queue tabs carry pending badges', () => {
  assert.match(SOURCE, /id="nav-costcheck" style="display:none;"/, 'Cost Check hidden until the feature ships');
  const list = SOURCE.slice(SOURCE.indexOf("['nav-tools', 'nav-upload'"), SOURCE.indexOf("'btn-new-project-empty']"));
  assert.ok(!list.includes('nav-costcheck'),
    'and OUT of the council-view toggle, whose un-hide branch would re-reveal it');
  assert.ok(SOURCE.includes('id="orgqueue-badge"') && SOURCE.includes('function updateOrgQueueBadge(n)'),
    'Review Queue pending badge exists and is wired');
  assert.ok(SOURCE.includes('id="wmpqueue-badge"') && SOURCE.includes('function updateWmpQueueBadge(n)'),
    'WMP Queue pending badge exists and is wired');
});

test('the Design tab runs fullscreen as its standing mode', () => {
  const ss = SOURCE.slice(SOURCE.indexOf("function showScreen(name, navEl)"), SOURCE.indexOf('function openNewProject'));
  assert.ok(ss.includes("if (name === 'workspace') {\n    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});"),
    'entering Design requests fullscreen (inside the click gesture)');
  assert.ok(ss.includes('} else if (document.fullscreenElement) {\n    document.exitFullscreen().catch(() => {});'),
    'leaving Design exits fullscreen');
  assert.ok(SOURCE.includes('id="ws-fs-btn"'), 'the ⛶ button re-enters after the browser Esc');
});

test('page filmstrip: real page previews with page numbers along the canvas bottom', () => {
  assert.ok(SOURCE.includes('function wsRenderThumbs()') || SOURCE.includes('async function wsRenderThumbs()'),
    'thumbnails render the actual page images');
  assert.ok(SOURCE.includes("thumbBar.style.display = 'none';"),
    'the filmstrip starts COLLAPSED — the Page pill expands it');
  assert.ok(SOURCE.includes('function wsThumbsToggle(force)'), 'the Page x of y pill toggles it');
  assert.ok(SOURCE.includes('onclick="wsThumbsToggle()"'), 'wired on the page label');
  assert.ok(SOURCE.includes('wsGoToPage(i); wsThumbsToggle(false);'), 'picking a page collapses it');
  assert.ok(SOURCE.includes('wsThumbsToggle(false);   // touching the canvas collapses the filmstrip'),
    'touching the canvas collapses it too');
  assert.match(SOURCE, /\.ws-page-thumb-bar\{[^}]*bottom:44px/s, 'it runs along the canvas bottom');
  assert.match(SOURCE, /\.ws-page-thumb-bar\{[^}]*flex-direction:row/s, 'as a horizontal strip');
  assert.ok(SOURCE.includes("n.className = 'ws-thumb-n'; n.textContent = i;"),
    'every preview is badged with its page number');
  assert.ok(SOURCE.includes('if (WS.pdfDoc !== doc) return;'),
    'a replaced document stops the old render loop');
  assert.ok(SOURCE.includes('Page ${pageNum} of ${WS.totalPages}'), 'the Page x of y label stays');
});

test('Bin Rooms CTA pair: Draw and Generate are twins — one white, one teal, side by side', () => {
  const row = SOURCE.slice(SOURCE.indexOf('<div class="wsl-group-hd">Bin rooms</div>'), SOURCE.indexOf('id="ws-layout-targets"'));
  assert.ok(row.includes('class="wsl-cta wsl-cta-white" onclick="wsLayoutRoomMode()"'),
    'Draw bin room is the white CTA');
  assert.ok(row.includes('class="wsl-cta wsl-cta-teal" id="ws-room-gen-btn"'),
    'Generate layout is the teal CTA');
  assert.ok(SOURCE.includes('.wsl-cta{flex:1 1 0;'), 'both share one size: flex twins in a row');
  assert.ok(!SOURCE.includes('wsl-btn-lead" onclick="wsLayoutRoomMode()"'), 'the old dashed lead button is gone');
  assert.ok(!SOURCE.includes('ws-save-btn') && !SOURCE.includes('wsSaveProject'),
    'the legacy Save button is gone — autosave (wsFlushState debounce) owns persistence');
  assert.ok(SOURCE.includes('setTimeout(wsFlushState, 30000)'), 'the autosave it relies on exists');
});

test('panning is bounded: a fitted axis is locked centred, a zoomed axis stays within the sheet', () => {
  assert.ok(SOURCE.includes('function wsClampPan()'), 'one clamp for every pan/zoom/fit path');
  const fn = SOURCE.slice(SOURCE.indexOf('function wsClampPan()'), SOURCE.indexOf('function wsApplyTransform()'));
  assert.ok(fn.includes('WS.panX = w <= availW ? Math.max(0, (availW - w) / 2)'),
    'sheet fits horizontally -> locked centred, no horizontal pan (the fit-width floor)');
  assert.ok(fn.includes('Math.min(12, Math.max(availW - w - 12, WS.panX))') &&
            fn.includes('Math.min(12, Math.max(availH - h - 12, WS.panY))'),
    'zoomed axes pan only within the sheet edges — never off into dead space');
  const at = SOURCE.slice(SOURCE.indexOf('function wsApplyTransform()'), SOURCE.indexOf('function wsSweptAction'));
  assert.ok(at.includes('wsClampPan();'), 'applied in wsApplyTransform, the single choke point');
});

test('the RHS panel starts minimised to its tab strip; a tab click expands it', () => {
  assert.ok(SOURCE.includes('// DEFAULT ON LOAD: minimised to the tab strip'), 'documented default');
  assert.ok(SOURCE.includes('wsPanelToggle();\n</script>') || /window\.addEventListener\('resize', wsPanelApplyWidth\);[\s\S]{0,200}wsPanelToggle\(\);/.test(SOURCE),
    'the panel is collapsed once at startup');
  assert.ok(!SOURCE.includes('ws-panel-expand'), 'no full-cover expand button — the tabs stay visible when minimised');
  assert.ok(SOURCE.includes("panel.style.width = '45px';"), 'minimised width = the tab strip alone');
  assert.ok(SOURCE.includes('if (_wsPanelCollapsed) wsPanelToggle();   // a tab click expands the minimised panel'),
    'clicking a tool tab expands the panel');
});

test('the tool panel OVERLAYS the plan — panel changes can never resize or shift the PDF', () => {
  assert.ok(SOURCE.includes('position:absolute;right:0;top:0;bottom:0;z-index:14;'),
    'the panel floats over the canvas instead of sharing the flex row');
  // the DEFAULT shows the whole sheet — nothing cropped at rest — and that
  // fit is the zoom-out floor; ⊡ toggles to fit-width for working
  assert.ok(SOURCE.includes('await wsRenderPage(WS.currentPage);\n  wsFitPage();'),
    'default view is the whole sheet on load');
  const fs = SOURCE.slice(SOURCE.indexOf('function wsFitScale()'), SOURCE.indexOf('function wsFitPage()'));
  assert.ok(fs.includes('Math.min(aW / canvas.width, aH / canvas.height, 1)'),
    'the floor is the whole-sheet fit — both dimensions visible');
  assert.ok(SOURCE.includes('function wsFitWidth()') && SOURCE.includes('function wsFitToggle()'),
    'fit-width stays one click away on the fit toggle');
  const fw = SOURCE.slice(SOURCE.indexOf('function wsFitWidth()'), SOURCE.indexOf('function wsFitToggle()'));
  assert.ok(fw.includes('Math.max(fit, Math.min((area.clientWidth - 46 - 24) / canvas.width, 1))'),
    'fit-width never drops below the whole-sheet floor');
});

test('section headings are enlarged teal; room cards are wide, short and minimal', () => {
  assert.ok(SOURCE.includes('.wsl-group-hd{font-size:11.5px;') && SOURCE.includes('color:#00d4d4;margin-bottom:6px'),
    'one heading style for BIN ROOMS / BINS / EQUIPMENT / OBSTACLES & FIXTURES / ZONES');
  assert.ok(SOURCE.includes('class="wsl-card-nm" style="color:#fff;'), 'room names are white');
  assert.ok(SOURCE.includes('.wsl-card:hover .wsl-card-more{display:block;}'),
    'secondary lines (area note, drag hint, extras) reveal on hover');
  assert.ok(SOURCE.includes('flex:1 1 100%;min-width:0;cursor:grab'), 'cards run full panel width');
});

test('equipment and fixture pickers are compact square labelled tiles', () => {
  assert.ok(SOURCE.includes('.wsl-fx.wsl-tile{flex-direction:column'), 'tile layout: thumb above, label below');
  assert.ok(SOURCE.includes(`'#546E7A', 36)`) && SOURCE.includes(`'#607D8B', 36)`),
    'fixture thumbs at the round-2 size — round 1 overshot');
  assert.ok(SOURCE.includes('wsShapeThumb(code, w, d, round, col, 36, solid)'), 'picker tiles too, solid in the stream colour');
  assert.ok((SOURCE.match(/minmax\(88px,1fr\)/g) || []).length >= 2,
    'tile grids give each tile room — no crowding or icon overlap');
  assert.match(SOURCE, /\.wsl-fx\.wsl-tile\{[^}]*min-height:62px;overflow:hidden;/s,
    'tiles reserve their height and clip — icons can never bleed into a neighbour');
  assert.ok(SOURCE.includes('.wsl-fx{background:#fff;'),
    'obstacle, bin/equipment and zone tiles sit on a white background');
});

test('one BINS & EQUIPMENT picker: searchable, scrollable, select-then-place', () => {
  assert.ok(SOURCE.includes('id="ws-picker-search"'), 'search box at the top of the section');
  assert.ok(SOURCE.includes('id="ws-layout-bin"') && SOURCE.includes('onchange="wsRenderBinThumb();wsPickerSyncSel();" style="display:none;"'),
    'the bins dropdown is HIDDEN — it remains the selection state holder only');
  const fn = SOURCE.slice(SOURCE.indexOf('function wsEquipPaletteMode'), SOURCE.indexOf('function wsPickerStreamVis'));
  assert.ok(!fn.includes('wsLayoutPlaceMode()'), 'a tile click SELECTS — it never arms placement by itself');
  assert.ok(SOURCE.includes('function wsPickerPlace()'), 'a double-click arms click-to-place');
  assert.ok(!SOURCE.includes('onclick="wsPickerPlace()"'), 'the Place on plan button is gone — tiles are dragged onto the plan');
  assert.ok(SOURCE.includes("ss.style.display = WS_LAYOUT._pickerKind === 'fixture' ? 'none' : '';"),
    'the stream selector shows only for stream-carrying items');
  assert.ok(SOURCE.includes('id="ws-layout-equipment" style="flex:1 1 auto;min-height:40px;'),
    'the picker scrolls internally within its flex share of the panel');
  // 2026-11-09 (Lachy): the stream FILTERS the picker and colours its tiles,
  // reversing patch 3's neutral artwork — what shows is what serves the stream.
  assert.ok(SOURCE.includes("const bins = wsLayoutBinList().filter(b => wsPickerServes(b, st.id, order));"),
    'bin tiles are filtered to the selected stream');
  assert.ok(SOURCE.includes("const items = g.items.filter(it => it.streams.indexOf(st.id) >= 0);"),
    'equipment tiles are filtered to the selected stream');
  assert.ok(SOURCE.includes("tile(b.id, 'bin', b.code || b.id, b.w, b.d, false, edge, b.label,"),
    'bin tiles draw in the stream colour');
  assert.ok(SOURCE.includes('id="ws-stream-swatch"'),
    'a small swatch beside the stream selector shows the colour the placed object will get');
  assert.ok(SOURCE.includes('sw.style.background = st.col;'), 'the swatch tracks the selected stream');
});

test('RHS section order and no-panel-scroll layout', () => {
  const tab = SOURCE.slice(SOURCE.indexOf('id="ws-tab-layout"'), SOURCE.indexOf('id="ws-tab-swept"'));
  const order = ['Bin rooms', 'Obstacles &amp; fixtures', 'Bins &amp; equipment', 'Zones']
    .map(h => tab.indexOf('>' + h));
  assert.ok(order.every(i => i >= 0), 'all four section headers present');
  for (let i = 1; i < order.length; i++)
    assert.ok(order[i] > order[i - 1], 'order is Bin Rooms → Obstacles → Bins & Equipment → Zones');
  assert.ok(tab.includes('overflow:hidden;padding:6px 10px;'),
    'the panel itself never scrolls — Zones is always reachable');
  assert.ok((tab.match(/wsl-scroll/g) || []).length >= 4, 'sections scroll internally instead');
  // patch 3 regression fix: fixed vh caps could sum past the panel height and
  // clip ZONES off the bottom — sections now share the height by flex weight,
  // which always sums to the space available.
  assert.ok(!/max-height:\d+vh/.test(tab), 'no fixed vh caps anywhere in the layout tab');
  assert.equal((tab.match(/flex:\d+ 1 0;/g) || []).length, 4, 'all four sections carry a flex weight');
  assert.ok((tab.match(/min-height:\d{2,3}px/g) || []).length >= 4,
    'each section reserves room for its header plus a row');
});

test('DXF/PDF exports live in the Layers pill', () => {
  const layers = SOURCE.slice(SOURCE.indexOf('id="ws-layer-panel"'), SOURCE.indexOf('id="ws-markup-panel"'));
  assert.ok(layers.includes('id="ws-export-btn"') && layers.includes('id="ws-exportpdf-btn"'),
    'both export actions sit with the layer controls');
  const rail = SOURCE.slice(SOURCE.indexOf('<div class="ws-tool-tabs">'), SOURCE.indexOf('<div class="ws-tool-body">'));
  assert.ok(!rail.includes('ws-export-btn'), 'and they are gone from the right rail');
});

test('Generate layout (room-scoped): gated, locked-respecting, one undo step, never auto-run', () => {
  const fn = SOURCE.slice(SOURCE.indexOf('function wsGenRoomEligible'), SOURCE.indexOf('function wsGenerateLayout()'));
  assert.ok(fn.includes("return { ok: false, why: 'Select a bin room' };"), 'disabled without a selected room');
  assert.ok(fn.includes("return { ok: false, why: 'Room has no items' };"), 'disabled for an empty room');
  assert.ok(fn.includes('slot.bins.some(inRoom) || slot.equip.some(inRoom)'),
    'eligibility counts bins, equipment and fixtures — attributed or manually placed');
  assert.equal((fn.match(/wsLayoutSnapshot\(\)/g) || []).length, 1,
    'exactly one snapshot — one click, one undo step');
  assert.ok(fn.includes('const kept = slot.bins.filter(b => b.locked || !wsPointInPoly(pts, b.x, b.y));'),
    'locked items and everything outside the room are never touched');
  assert.ok(fn.includes("WS_LAYOUT._roomGenBase"), 're-running rotates the seed for a fresh arrangement');
  // never auto-run: the only call site is the button
  assert.equal((SOURCE.match(/wsGenerateRoomLayout\(\)/g) || []).length, 2,
    'one definition-adjacent reference and one button onclick — nothing else runs it');
});

test('every canvas pill is draggable — float bar, zoom controls, room pill included', () => {
  for (const id of ['ws-float-bar', 'ws-zoom-ctrl', 'ws-room-pill'])
    assert.ok(SOURCE.includes(`wsPillDragStart(event,'${id}')`), id + ' is draggable');
  // the room pill is re-anchored by code on every render, so a drag must PIN it
  assert.ok(SOURCE.includes('if (pin && pin.key === WS_LAYOUT.sel)'),
    'a dragged room pill stays where it was put until another room is selected');
  assert.ok(SOURCE.includes("if (moved && id === 'ws-room-pill')"),
    'the pin is stored only when the drag actually moved');
  // pills must never start a canvas pan under their controls
  assert.ok(SOURCE.includes("e.target.closest('#ws-float-bar')) return;"),
    'the pan guard covers the float bar');
});


test('shift is read during both room drags', () => {
  assert.match(SOURCE, /if \(e\.shiftKey\)\s*\{\s*\r?\n\s*const lock = wsSnapAxis\(p\.x - dg\.startX, p\.y - dg\.startY\);/,
    'whole-room drag does not axis-lock on shift');
  assert.match(SOURCE, /if \(e\.shiftKey\)[\s\S]{0,220}wsSnapVertexOrtho\(/,
    'vertex drag does not square on shift');
  assert.match(SOURCE, /startX: p\.x, startY: p\.y/,
    'the axis lock must measure from the drag origin, not the previous frame');
});

test('B2: callouts stay legible at any plan scale AND any zoom', () => {
  assert.match(SOURCE, /const WS_CALLOUT_MIN_F = 0\.85;/);
  // wsLblF() alone only tracks the drawing scale — zooming out to a whole-site
  // view shrinks everything on screen regardless, so the floor is expressed in
  // screen units via wsCanvasPerScreen and clamped against runaway zoom-out.
  assert.match(SOURCE, /function wsCalloutF\(\)\s*\{[\s\S]{0,240}wsCanvasPerScreen\(\)/,
    'the callout floor must be measured on screen, not only in plan units');
  assert.match(SOURCE, /Math\.min\(4, Math\.max\(1, wsCanvasPerScreen\(\)\)\)/,
    'the on-screen floor must be clamped');
  assert.match(SOURCE, /return Math\.max\(onScreen, wsLblF\(\)\);/,
    'it is a floor, never a ceiling — a large plan scale still wins');
  // both the renderer and the hit-test must use it, or the box and its target disagree
  const uses = SOURCE.split('wsCalloutF()').length - 1;
  assert.ok(uses >= 3, 'wsCalloutF is used in only ' + uses + ' place(s)');
});

test('B3: bin outlines are drawn at 1 px, not 2', () => {
  assert.match(SOURCE, /stroke: ghost \? st\.col : wsShade\(st\.col\), 'stroke-width': ghost \? 1 : 1/);
  assert.equal(SOURCE.includes("wsShade(st.col), 'stroke-width': ghost ? 1.5 : 2"), false,
    'the heavy 2 px bin outline is still present');
});

test('B5: the Dimensions layer group is actually populated', () => {
  assert.match(SOURCE, /const gd = document\.getElementById\('ws-layer-dims'\);/);
  assert.match(SOURCE, /wsRoomDimEdges\(r, mpp, \{ offset: 9 \* WSF, minPx: 26 \}\)/,
    'dimension offsets must scale with wsLblF');
  // ...and exported to DXF only when the layer is visible
  assert.match(SOURCE, /if \(WS\.layers\.dims !== false\) slot\.rooms\.forEach/);
  assert.match(SOURCE, /'A-ANNO-DIMS'/);
});

test('B6: aisle end handles use the zoom-aware radius and show while selected', () => {
  assert.match(SOURCE, /if \(Math\.hypot\(p\.x - hx, p\.y - hy\) <= wsHandleHitR\(\)\)/,
    'the aisle grab radius is still a fixed canvas-pixel value');
  // zones are resizable too — the claimed area is the whole point of a zone
  assert.ok(SOURCE.includes('if (selected && (e.aisle || wsIsZone(e))) {'),
    'aisles AND zones must show screen-sized end handles while selected');
  assert.ok(SOURCE.includes('(x.aisle || wsIsZone(x))'),
    'the stretch drag must accept a zone, not only an aisle');
});

test('B7: the DXF door linework comes from the same geometry as the screen', () => {
  assert.match(SOURCE, /const G = wsDoorGeometry\(dk, e\.w, e\.d\);/, 'DXF must reuse wsDoorGeometry');
  assert.match(SOURCE, /'A-DOOR'/);
  assert.match(SOURCE, /'A-WASTE-ZONE'/, 'hard waste zones need their own DXF layer');
});

// ── layout UI fixes (items 1–7) ─────────────────────────────────────────
test('every placed item has a minimum SCREEN-sized grab band', () => {
  // A 100 mm door is 2 canvas px deep — about 1 px on screen at 53% zoom — so
  // its true footprint was impossible to click. That is why doors could not be
  // selected, moved, rotated or deleted: nothing else was wrong with them.
  const fn = SOURCE.slice(SOURCE.indexOf('function wsLayoutHitEquip'), SOURCE.indexOf('// ── OBB GEOMETRY'));
  assert.match(fn, /const grab = wsHandleHitR\(\) \* 0\.55;/, 'the grab band must be zoom-aware');
  assert.match(fn, /Math\.max\(e\.w \/ 2 \/ mpp, grab\)/);
  assert.match(fn, /Math\.max\(e\.d \/ 2 \/ mpp, grab\)/);
  assert.doesNotMatch(fn, /Math\.abs\(ly\) <= e\.d \/ 2 \/ mpp\) return e;/, 'the raw footprint test is still there');
});

test('doors render in black, and selection still overrides it', () => {
  const fn = SOURCE.slice(SOURCE.indexOf('const drawDoor = '), SOURCE.indexOf('// ── equipment ──'));
  assert.match(fn, /const col = sel \? '#FFD54F' : '#111111'/, 'unselected doors must be black');
  assert.doesNotMatch(fn, /'#B9C4C4'/, 'the old grey door colour is still present');
  assert.match(fn, /rgba\(17,17,17,0\.10\)/, 'the roller panel fill should follow the black linework');
});

test('dimensions are royal blue everywhere they are drawn', () => {
  assert.equal(ws.WS_DIM_COLOUR, '#4169E1');
  const dims = SOURCE.slice(SOURCE.indexOf("const gd = document.getElementById('ws-layer-dims')"),
                            SOURCE.indexOf('// polygon in progress'));
  // ticks, the dimension line and the text all key off the one constant
  assert.equal((dims.match(/WS_DIM_COLOUR/g) || []).length, 3,
    'ticks, line and text must all use the shared colour');
  assert.doesNotMatch(dims, /#9AA6A6|#C7D2D2/, 'the old grey dimension colours are still present');
});

test('the DXF dimension layer is unaffected by the screen colour change', () => {
  // DXF carries an ACI index, not a hex colour — the royal blue is screen-only.
  assert.match(SOURCE, /d \+= text\('A-ANNO-DIMS', 8,/);
  assert.doesNotMatch(SOURCE.slice(SOURCE.indexOf('function wsLayoutDXFEntities')), /#4169E1/);
});

// ── placement hand-back and clipboard ───────────────────────────────────
test('fixture placement is single-shot and hands the pointer back', () => {
  // Root cause of "doors cannot be selected/moved/rotated/deleted": placement
  // mode stayed armed, so the click meant to SELECT the door placed another one.
  const fn = extractBlock(/^function wsFixtureAt\(/).text;
  assert.match(fn, /wsLayoutEndMode\(\);/, 'placement must exit its mode');
  assert.match(fn, /WS_LAYOUT\.sel = id; WS_LAYOUT\.selKind = 'equip';/,
    'the item just placed should come back selected');
  // the first wsLayoutEndMode() is the "no fixture armed" guard — check the last
  assert.ok(fn.lastIndexOf('wsLayoutEndMode()') > fn.indexOf('equip.push('),
    'the mode must end AFTER the item is pushed');
});

test('wsCloneItem: a copy is a fresh, unlocked, untagged duplicate', () => {
  const src = { id: 'fx_1', x: 100, y: 200, rot: 90, code: 'DOOR', label: 'Door — single 920',
                w: 0.92, d: 0.1, door: 'SINGLE', locked: true, roomId: 'A', calcRoom: 'R1' };
  const c = ws.wsCloneItem(src, 7, -3, 'fx_2');
  assert.equal(c.id, 'fx_2');
  assert.deepEqual([c.x, c.y], [107, 197], 'offset applied');
  assert.equal(c.rot, 90, 'rotation carries over');
  assert.equal(c.door, 'SINGLE', 'the door kind carries over');
  assert.equal(c.w, 0.92);
  assert.equal(c.locked, undefined, 'a copy is never born locked');
  assert.equal(c.roomId, null, 'room tags are cleared until it is placed');
  assert.equal(c.calcRoom, null);
});

test('wsCloneItem: the copy is detached from the original', () => {
  const src = { id: 'a', x: 0, y: 0, openings: [{ rx: 1, ry: 2 }] };
  const c = ws.wsCloneItem(src, 0, 0, 'b');
  c.openings[0].rx = 99;
  assert.equal(src.openings[0].rx, 1, 'a deep copy, not a shared reference');
  assert.equal(ws.wsCloneItem(null, 1, 1, 'x'), null);
});

test('wsCloneItem: a missing offset is treated as zero', () => {
  const c = ws.wsCloneItem({ id: 'a', x: 5, y: 6 }, undefined, undefined, 'b');
  assert.deepEqual([c.x, c.y], [5, 6]);
});

test('copy, paste and duplicate are wired to the keyboard and to wsLayoutDo', () => {
  assert.match(SOURCE, /\(e\.key === 'c' \|\| e\.key === 'C'\)\) \{ wsLayoutDo\('copy'\)/);
  assert.match(SOURCE, /\(e\.key === 'v' \|\| e\.key === 'V'\)\) \{ wsLayoutDo\('paste'\)/);
  assert.match(SOURCE, /\(e\.key === 'd' \|\| e\.key === 'D'\)\) \{ wsLayoutDo\('duplicate'\)/);
  // ...and they must be tested BEFORE the blanket "don't hijack Ctrl" bail-out
  const kd = SOURCE.slice(SOURCE.indexOf("wsLayoutDo('copy')"));
  assert.ok(kd.indexOf("if (e.ctrlKey || e.metaKey) return;") > 0, 'the Ctrl bail-out must come after');
  // cut and grouping share the shortcut block
  assert.match(SOURCE, /\(e\.key === 'x' \|\| e\.key === 'X'\)\) \{ wsLayoutDo\('cut'\)/);
  assert.match(SOURCE, /\(e\.key === 'g' \|\| e\.key === 'G'\)\) \{ wsLayoutDo\(e\.shiftKey \? 'ungroup' : 'group'\)/);
  // copy acts on the SELECTION SET, which spans bins, equipment and chutes
  const doFn = SOURCE.slice(SOURCE.indexOf("} else if (a === 'copy'"), SOURCE.indexOf("  } else if (a === 'group'"));
  assert.match(doFn, /const rows = wsSelected\(slot\);/, 'copy must read the selection set');
  assert.doesNotMatch(doFn, /slot\.rooms/, 'rooms are drawn, not copied');
});

// ── grouping and marquee (pure) ─────────────────────────────────────────
const gi = (id, x, y, extra = {}) => ({ id, x, y, w: 1, d: 1, ...extra });

test('wsExpandGroups: selecting one member selects the whole group', () => {
  const items = [gi('a', 0, 0, { groupId: 'g1' }), gi('b', 1, 1, { groupId: 'g1' }),
                 gi('c', 2, 2), gi('d', 3, 3, { groupId: 'g2' })];
  assert.deepEqual(ws.wsExpandGroups(items, ['a']), ['a', 'b'], 'the whole group comes along');
  assert.deepEqual(ws.wsExpandGroups(items, ['c']), ['c'], 'an ungrouped item stays alone');
  assert.deepEqual(ws.wsExpandGroups(items, ['a', 'd']), ['a', 'b', 'd'], 'two groups both expand');
  assert.deepEqual(ws.wsExpandGroups(items, []), []);
  assert.deepEqual(ws.wsExpandGroups(null, ['a']), []);
});

test('wsExpandGroups: the result is unique and in item order', () => {
  const items = [gi('a', 0, 0, { groupId: 'g' }), gi('b', 1, 1, { groupId: 'g' })];
  const out = ws.wsExpandGroups(items, ['b', 'a', 'b']);
  assert.deepEqual(out, ['a', 'b'], 'no duplicates, source order');
});

test('wsGroupItems: needs two or more, and stamps one shared id', () => {
  const items = [gi('a', 0, 0), gi('b', 1, 1), gi('c', 2, 2)];
  assert.equal(ws.wsGroupItems(items, ['a']), null, 'one item is not a group');
  assert.equal(ws.wsGroupItems(items, []), null);
  const gid = ws.wsGroupItems(items, ['a', 'b']);
  assert.ok(gid, 'a group id is returned');
  assert.equal(items[0].groupId, gid);
  assert.equal(items[1].groupId, gid);
  assert.equal(items[2].groupId, undefined, 'an unselected item is untouched');
});

test('wsGroupItems: regrouping moves members to the new group', () => {
  const items = [gi('a', 0, 0, { groupId: 'old' }), gi('b', 1, 1, { groupId: 'old' }), gi('c', 2, 2)];
  const gid = ws.wsGroupItems(items, ['b', 'c']);
  assert.equal(items[1].groupId, gid);
  assert.equal(items[2].groupId, gid);
  assert.equal(items[0].groupId, 'old', 'the member left behind keeps the old group');
  assert.notEqual(gid, 'old');
});

test('wsUngroupItems: removes the tag and reports how many', () => {
  const items = [gi('a', 0, 0, { groupId: 'g' }), gi('b', 1, 1, { groupId: 'g' }), gi('c', 2, 2)];
  assert.equal(ws.wsUngroupItems(items, ['a', 'b', 'c']), 2, 'only grouped items count');
  assert.equal('groupId' in items[0], false);
  assert.equal(ws.wsUngroupItems(items, ['a']), 0, 'idempotent');
});

test('wsMarqueeRect: normalises a drag in any direction', () => {
  const want = { x1: 10, y1: 20, x2: 50, y2: 60 };
  assert.deepEqual(ws.wsMarqueeRect({ x: 10, y: 20 }, { x: 50, y: 60 }), want);
  assert.deepEqual(ws.wsMarqueeRect({ x: 50, y: 60 }, { x: 10, y: 20 }), want, 'dragged up-left');
  assert.deepEqual(ws.wsMarqueeRect({ x: 50, y: 20 }, { x: 10, y: 60 }), want);
});

test('wsMarqueeHits: catches anything the band overlaps, by footprint', () => {
  const rows = [
    { item: gi('inside', 50, 50, { w: 1, d: 1 }) },
    { item: gi('outside', 500, 500, { w: 1, d: 1 }) },
    { item: gi('edge', 105, 50, { w: 1, d: 1 }) },   // centre outside, footprint overlaps
  ];
  const rect = { x1: 0, y1: 0, x2: 100, y2: 100 };
  const hits = ws.wsMarqueeHits(rows, rect, 0.05);   // 1 m at 0.05 m/px = 10 px half-width
  assert.ok(hits.includes('inside'));
  assert.ok(hits.includes('edge'), 'a half-caught item must select — it is visibly in the band');
  assert.ok(!hits.includes('outside'));
});

test('wsMarqueeHits: a zero-size item still has a grabbable footprint', () => {
  const rows = [{ item: { id: 'dot', x: 50, y: 50 } }];
  assert.deepEqual(ws.wsMarqueeHits(rows, { x1: 0, y1: 0, x2: 100, y2: 100 }, 0.05), ['dot']);
  assert.deepEqual(ws.wsMarqueeHits(rows, { x1: 200, y1: 200, x2: 300, y2: 300 }, 0.05), []);
  assert.deepEqual(ws.wsMarqueeHits(null, { x1: 0, y1: 0, x2: 1, y2: 1 }, 0.05), []);
});

test('wsMarqueeHits: honours a caller-supplied size (bins carry theirs on the type)', () => {
  const rows = [{ item: gi('bin', 120, 50), kind: 'bins' }];
  const rect = { x1: 0, y1: 0, x2: 100, y2: 100 };
  assert.deepEqual(ws.wsMarqueeHits(rows, rect, 0.05, () => ({ w: 0.2, d: 0.2 })), [], 'small bin misses');
  assert.deepEqual(ws.wsMarqueeHits(rows, rect, 0.05, () => ({ w: 3, d: 3 })), ['bin'], 'large bin overlaps');
});

test('the black selection pill is gone from the markup', () => {
  assert.equal(SOURCE.includes('id="ws-sel-pill"'), false, 'the floating pill must be removed');
  assert.equal(SOURCE.includes('ws-pill-rotate'), false);
  assert.equal(SOURCE.includes('ws-pill-del'), false);
  // the ROOM pill is a side panel and stays
  assert.ok(SOURCE.includes('id="ws-room-pill"'));
});

test('the canvas shows a select arrow, and pans only on middle-drag or space', () => {
  assert.match(SOURCE, /\.ws-canvas-area\{[^}]*cursor:default;\}/, 'default cursor must be the arrow');
  assert.match(SOURCE, /\.ws-canvas-area\.ws-panning\{cursor:grabbing;\}/);
  assert.equal(/\.ws-canvas-area\{[^}]*cursor:grab;\}/.test(SOURCE), false, 'the always-on hand is gone');
  assert.match(SOURCE, /const panBtn = e\.button === 1 \|\| WS_SPACE_PAN/, 'left-drag must not pan');
});

test('a left-drag on empty canvas starts a marquee, not a pan', () => {
  const bind = SOURCE.slice(SOURCE.indexOf('function wsLayoutBind'), SOURCE.indexOf("area.addEventListener('mousemove'"));
  assert.match(bind, /kind: 'marquee'/);
  assert.match(bind, /!WS_SPACE_PAN && e\.button !== 1/, 'space or middle-button must fall through to pan');
  assert.match(bind, /if \(!e\.shiftKey\) wsSelSet\(\[\]\);/, 'a plain drag replaces the selection, shift extends');
});

// ── marquee inside rooms, and shift-click ───────────────────────────────
test('a marquee can be drawn INSIDE a room', () => {
  // The old rule bailed on wsRoomAt(), so rubber-band select was impossible over
  // room floor — which is where most of the plan is. Dragging a room now
  // requires it to be selected first; otherwise the drag marquee-selects.
  const bind = SOURCE.slice(SOURCE.indexOf('function wsLayoutBind'), SOURCE.indexOf("area.addEventListener('mousemove'"));
  assert.match(bind, /!\(roomUnder && wsSelHas\(roomUnder\.id\)\)/,
    'only an already-selected room should swallow the drag');
  assert.doesNotMatch(bind, /e\.button !== 1 && !wsRoomAt\(p\.x, p\.y\)\)/,
    'the blanket "not inside a room" bail-out must be gone');
  // and the room grab reuses the same lookup rather than testing again
  assert.match(bind, /const room = roomUnder;/);
});

test('a marquee that never moved leaves the selection to the click handler', () => {
  const bind = SOURCE.slice(SOURCE.indexOf('const endDrag = ()'), SOURCE.indexOf("area.addEventListener('mouseup'"));
  assert.match(bind, /if \(!dg\.moved\) \{[\s\S]{0,120}return;/,
    'a plain click must fall through to wsLayoutSelectAt, not clear the selection');
});

test('click selection honours the selection set and shift', () => {
  const fn = SOURCE.slice(SOURCE.indexOf('function wsLayoutSelectAt'), SOURCE.indexOf('function wsLayoutEvt'));
  assert.match(fn, /function wsLayoutSelectAt\(x, y, additive\)/, 'the click handler needs the shift flag');
  assert.match(fn, /const pick = \(id, kind\) =>/);
  assert.match(fn, /wsExpandGroups\(all, \[id\]\)/, 'clicking a grouped item takes the group');
  assert.match(fn, /cur\.indexOf\(id\) >= 0 \? cur\.filter/, 'shift-clicking a selected item deselects it');
  // the old single-item assignments are gone from every branch
  assert.doesNotMatch(fn, /WS_LAYOUT\.sel = hit\.id; WS_LAYOUT\.selKind = 'bin';/);
  assert.doesNotMatch(fn, /WS_LAYOUT\.sel = eq\.id; WS_LAYOUT\.selKind = 'equip';/);
  assert.doesNotMatch(fn, /WS_LAYOUT\.sel = ch\.chute\.id;/);
  // shift over bare room floor must not wipe a multi-item selection
  assert.match(fn, /if \(additive\) return;/);
  assert.match(SOURCE, /wsLayoutSelectAt\(x, y, e\.shiftKey\);/, 'the router must pass shift through');
});

// ── removing a room corner ──────────────────────────────────────────────
test('wsRoomNearestVertex: finds the corner under a point, within radius', () => {
  const r = { id: 'A', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] };
  assert.equal(ws.wsRoomNearestVertex(r, 3, 3, 14), 0);
  assert.equal(ws.wsRoomNearestVertex(r, 98, 102, 14), 2);
  assert.equal(ws.wsRoomNearestVertex(r, 50, 50, 14), -1, 'the middle is not a corner');
  assert.equal(ws.wsRoomNearestVertex(r, 20, 0, 14), -1, 'outside the radius');
});

test('wsRoomNearestVertex: picks the CLOSEST when two are in range', () => {
  const r = { id: 'A', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 40 }] };
  assert.equal(ws.wsRoomNearestVertex(r, 4, 0, 14), 0, '4 px from corner 0, 6 from corner 1');
  assert.equal(ws.wsRoomNearestVertex(r, 7, 0, 14), 1);
});

test('wsRoomNearestVertex: the radius is a parameter, so it can track zoom', () => {
  const r = { id: 'A', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 80 }] };
  assert.equal(ws.wsRoomNearestVertex(r, 18, 0, 14), -1, 'too far at a small radius');
  assert.equal(ws.wsRoomNearestVertex(r, 18, 0, 25), 0, 'caught once the radius grows');
  assert.equal(ws.wsRoomNearestVertex(r, 3, 3, undefined), 0, 'defaults to something usable');
});

test('a corner can be removed without the keyboard, and every route shares one helper', () => {
  // Alt+click alone was not enough: Windows and Chrome both claim Alt, so it
  // never reached the page. Right-click is modifier-free and is the standard
  // gesture for removing a vertex in map and CAD editors.
  const bind = SOURCE.slice(SOURCE.indexOf('function wsLayoutBind'), SOURCE.indexOf("area.addEventListener('mousemove'"));
  assert.ok(bind.includes("area.addEventListener('contextmenu'"), 'right-click must be handled');
  assert.ok(bind.includes('if (!hit) return;'), 'the browser menu must survive off a corner');
  assert.ok(bind.includes('e.altKey || e.button === 2'), 'Alt still works where it survives');
  const calls = SOURCE.split('wsRoomRemoveCornerAt(').length - 1;
  assert.ok(calls >= 3, 'each route should call the shared helper, found ' + calls);
  assert.ok(SOURCE.includes('const bi = wsRoomNearestVertex(room, hv.x, hv.y, wsHandleHitR());'));
  assert.equal(SOURCE.includes('let bi = -1, bd = 14;'), false, 'the fixed 14 px radius is gone');
  assert.ok(SOURCE.includes('right-click a corner removes it'), 'the working gesture must be advertised');
});

test('wsRoomRemovableCorner: encodes the removal rules, purely', () => {
  const quad = { id: 'Q', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] };
  assert.equal(ws.wsRoomRemovableCorner(quad, 98, 3, 14), 1, 'the corner under the point');
  assert.equal(ws.wsRoomRemovableCorner(quad, 500, 500, 14), -1, 'a miss');
  // -2 is the floor, kept distinct from a miss so the caller can explain it
  const tri = { id: 'T', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 80 }] };
  assert.equal(ws.wsRoomRemovableCorner(tri, 0, 0, 14), -2, 'a triangle is the floor');
  const locked = { id: 'L', locked: true, pts: quad.pts.slice() };
  assert.equal(ws.wsRoomRemovableCorner(locked, 0, 0, 14), -1, 'a locked room is not editable');
  assert.equal(ws.wsRoomRemovableCorner(null, 0, 0, 14), -1);
});

test('wsRoomRemovableCorner: the floor is checked before the hit test', () => {
  // Otherwise clicking nowhere near a triangle would report a miss and the user
  // would never learn why the corner will not go.
  const tri = { id: 'T', pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 80 }] };
  assert.equal(ws.wsRoomRemovableCorner(tri, 9999, 9999, 14), -2);
});

test('the shared helper reports the floor rather than failing silently', () => {
  assert.ok(SOURCE.includes("if (vi === -2) { wsLayoutStatus('A room needs at least three corners.'); return false; }"),
    'the floor must be explained to the user');
});

// ── D4/D5: WMP appendix registry, producers, signage lookup ─────────────────
// The registry is ONE list three producers feed; letters, ordering and the
// include/exclude merge are pure and extracted here. Signage filenames DERIVE
// from the canonical stream enum — a hand-named file must never be looked up.

const APX_BLOCKS = [
  ['SIGNAGE_BUCKET', /^const SIGNAGE_BUCKET = /],
  ['SIGNAGE_VER',    /^const SIGNAGE_VER = /],
  ['apxLetter',      /^function apxLetter\(/],
  ['apxSignFile',    /^function apxSignFile\(/],
  ['apxMergePrefs',  /^function apxMergePrefs\(/],
  ['apxLettering',   /^function apxLettering\(/],
];
const CANON_STREAMS = [
  { id: 'garbage' }, { id: 'recycling' }, { id: 'fogo' },
  { id: 'glass' }, { id: 'paper' }, { id: 'soft' }, { id: 'equip' },
];
const apx = (() => {
  global.window = { WS_STREAMS: CANON_STREAMS };
  try { return require('./extract.js').loadEngine({ blocks: APX_BLOCKS }); }
  finally { delete global.window; }
})();

test('apxLetter: A…Z then AA, so a long registry cannot wrap to garbage', () => {
  assert.equal(apx.apxLetter(0), 'A');
  assert.equal(apx.apxLetter(2), 'C');
  assert.equal(apx.apxLetter(25), 'Z');
  assert.equal(apx.apxLetter(26), 'AA');
  assert.equal(apx.apxLetter(27), 'AB');
});

test('apxSignFile: filenames DERIVE from the canonical stream enum, versioned', () => {
  global.window = { WS_STREAMS: CANON_STREAMS };
  try {
    for (const id of ['garbage', 'recycling', 'fogo', 'glass', 'paper', 'soft'])
      assert.equal(apx.apxSignFile(id), 'v1/' + id + '.pdf');
    // equipment is not a waste stream and must never fetch a sign
    assert.equal(apx.apxSignFile('equip'), null);
    // hand-named vocabularies are exactly the silent-miss the brief warns about
    assert.equal(apx.apxSignFile('commingled'), null);
    assert.equal(apx.apxSignFile('general-waste'), null);
    assert.equal(apx.apxSignFile(''), null);
  } finally { delete global.window; }
});

test('the sign pack is versioned under a switchable prefix, never overwritten in place', () => {
  assert.equal(apx.SIGNAGE_VER, 'v1');
  assert.equal(apx.SIGNAGE_BUCKET, 'signage');
  // issued WMPs point at v1/ files; an updated pack goes to v2/ via this constant
  assert.ok(SOURCE.includes("const SIGNAGE_VER = 'v1';"));
});

test('apxMergePrefs: saved order and include stick; new candidates append in producer order', () => {
  const cands = [
    { key: 'doc:1', role: 'main', include: true },
    { key: 'doc:2', role: 'appendix', include: true },
    { key: 'equip:eq_x', role: 'appendix', include: true },
    { key: 'signage', role: 'appendix', include: true },
  ];
  // user previously put signage first among appendices and excluded the equip doc
  const prefs = {
    'doc:1': { include: true, ord: 0 },
    'signage': { include: true, ord: 1 },
    'doc:2': { include: true, ord: 2 },
    'equip:eq_x': { include: false, ord: 3 },
  };
  const merged = apx.apxMergePrefs(cands, prefs);
  assert.deepEqual(merged.map(x => x.key), ['doc:1', 'signage', 'doc:2', 'equip:eq_x']);
  assert.equal(merged.find(x => x.key === 'equip:eq_x').include, false);
  // a brand-new export the user has never seen lands after the arranged items
  const merged2 = apx.apxMergePrefs(cands.concat([{ key: 'doc:9', role: 'appendix', include: true }]), prefs);
  assert.equal(merged2[merged2.length - 1].key, 'doc:9');
  assert.equal(merged2[merged2.length - 1].include, true, 'new items default to included');
  // no prefs at all: producer order survives untouched
  assert.deepEqual(apx.apxMergePrefs(cands, null).map(x => x.key), cands.map(x => x.key));
});

test('apxLettering: only included appendices consume letters, so deselecting reletters', () => {
  const items = [
    { role: 'main', include: true },
    { role: 'appendix', include: true },
    { role: 'appendix', include: false },
    { role: 'appendix', include: true },
  ];
  assert.deepEqual(apx.apxLettering(items), [null, 'A', null, 'B'],
    'the excluded item gets no letter and the one after it shifts up');
  items[2].include = true;
  assert.deepEqual(apx.apxLettering(items), [null, 'A', 'B', 'C']);
});

test('D4 wiring: the spec-sheet upload stores the SOURCE DOCUMENT, not just its values', () => {
  const fn = SOURCE.slice(SOURCE.indexOf('async function eqpExtractOne'), SOURCE.indexOf('let _eqpCats'));
  assert.ok(fn.includes('equipment-specs/'), 'PDF uploads under the equipment-specs/ prefix');
  assert.ok(fn.includes('source_path: sourcePath,'), 'the storage path rides on every proposal row');
  assert.ok(fn.includes('spec PDF not stored'), 'a refused upload is reported, never silent');
  assert.ok(fn.includes('2026-08-31-package-d4-equipment-spec-docs.sql'), 'the fix is named');
  const approve = SOURCE.slice(SOURCE.indexOf('async function eqpApprove'), SOURCE.indexOf('async function eqpReject'));
  assert.ok(approve.includes('spec_doc_path: p.source_path || null,'),
    'approval carries the document onto the library row');
  assert.ok(SOURCE.includes('specDocPath: r.spec_doc_path || null,'),
    'the workspace equipment mapping exposes it to the producer');
});

test('D4 wiring: the sheet export records whether swept paths printed — no filename guessing', () => {
  assert.ok(SOURCE.includes('docSetFlags(currentProjectId, id, { swept: sweptOn })'));
  assert.ok(SOURCE.includes('const sweptOn = WS.layers.swept !== false &&'),
    'the flag comes from the live layer state at export time');
  assert.ok(SOURCE.includes("label: d.swept === true ? 'Swept path drawing' : g.label,"),
    'the registry labels from the recorded fact');
});

test('D4 wiring: producers feed ONE registry and choices persist per project', () => {
  const open = SOURCE.slice(SOURCE.indexOf('function openPdfPackager'), SOURCE.indexOf('function apxSavePrefs'));
  assert.ok(open.includes('apxEquipDocs()'), 'equipment producer');
  assert.ok(open.includes('apxProjectStreams()'), 'signage producer reads the project streams');
  assert.ok(open.includes('!streams.length ? [] : [{'), 'no streams, no signage item — no blank pages');
  assert.ok(open.includes('apxMergePrefs(docItems.concat(equipItems, signItems), p.appendixPrefs)'),
    'one merged registry, reconciled with saved prefs');
  assert.ok(SOURCE.includes('p.appendixPrefs = prefs;'), 'choices persist on the project');
});

test('D5 wiring: signage is page selection from the public bucket, misses skipped and logged', () => {
  const buildStart = SOURCE.indexOf('async function pkgBuild');
  const build = SOURCE.slice(buildStart, SOURCE.indexOf('</'+'script>', buildStart));
  assert.ok(build.includes('await apxFetchSign(file)'),
    'signs come through the shared fetcher (public URL first, storage client fallback)');
  assert.ok(build.includes('is not a PDF (wrong format uploaded?)'),
    'a wrong-format upload is named, not swallowed as a parse error');
  assert.ok(build.includes('apxSignFile(id)'), 'filename comes from the derivation, nowhere else');
  assert.ok(build.includes("console.log('signage: no sign for"), 'a missing sign is logged, not errored');
  assert.ok(build.includes('2026-08-31-package-d5-signage-bucket.sql'),
    'an entirely empty pack names the bucket policy trap');
  assert.ok(build.includes("'Appendices'"), 'a contents list page is generated');
  assert.ok(build.includes("'Appendix ' + apxLetter(i)"), 'covers letter from the shared function');
});

test('D1: the manifest exists, is linked, and declares any + maskable purposes', () => {
  const fs2 = require('node:fs');
  const path2 = require('node:path');
  assert.ok(SOURCE.includes('<link rel="manifest" href="site.webmanifest">'));
  const man = JSON.parse(fs2.readFileSync(path2.join(__dirname, '..', 'site.webmanifest'), 'utf8'));
  assert.equal(man.theme_color, '#0D151B');
  const by = Object.fromEntries(man.icons.map(i => [i.src, i]));
  assert.equal(by['icon-512.png'].purpose, 'any');
  assert.equal(by['icon-maskable.svg'].purpose, 'maskable',
    'without a maskable entry Android double-crops the rounded square');
});

test('D5 pre-flight: the sign pack is verified against the bucket before a build can come out short', () => {
  // public endpoint first — works before the read-policy SQL and signed out
  assert.ok(SOURCE.includes("const SIGNAGE_PUBLIC_BASE = 'https://sgyenudbkdxdwciqylfs.supabase.co/storage/v1/object/public/' + SIGNAGE_BUCKET + '/';"));
  const fetchFn = SOURCE.slice(SOURCE.indexOf('async function apxFetchSign'), SOURCE.indexOf('async function apxSignPackCheck'));
  assert.ok(fetchFn.includes('fetch(SIGNAGE_PUBLIC_BASE + file'), 'public URL is the primary path');
  assert.ok(fetchFn.includes('sb.storage.from(SIGNAGE_BUCKET).download(file)'), 'storage client is the fallback');
  assert.ok(fetchFn.includes('apxPdfBytesOk(buf)'), 'magic bytes checked — an SVG in .pdf clothing is caught');
  // the modal runs the check on open and paints per-file truth
  assert.ok(SOURCE.includes("if (PKG.items.some(x => x.kind === 'signage')) apxSignPackCheckRun();"));
  assert.ok(SOURCE.includes('missing for this project:'), 'a missing needed sign is named in the modal');
  assert.ok(SOURCE.includes('outside the naming contract (never fetched):'),
    'hand-named bucket files are surfaced loudly — the exact silent-miss the brief warns about');
});

test('apxPdfBytesOk: magic bytes, not file extensions', () => {
  const apx2 = require('./extract.js').loadEngine({ blocks: [['apxPdfBytesOk', /^function apxPdfBytesOk\(/]] });
  const bytes = str => new TextEncoder().encode(str).buffer;
  assert.equal(apx2.apxPdfBytesOk(bytes('%PDF-1.7 blah blah')), true);
  assert.equal(apx2.apxPdfBytesOk(bytes('<?xml version="1.0"?><svg')), false, 'an SVG uploaded as .pdf is rejected');
  assert.equal(apx2.apxPdfBytesOk(bytes('<html>404</html>')), false, 'an error page is rejected');
  assert.equal(apx2.apxPdfBytesOk(bytes('%PD')), false, 'too short to be anything');
  assert.equal(apx2.apxPdfBytesOk(null), false);
});

test('the full lockup fills every slot from ONE injector; Design keeps only the rail mark', () => {
  // one source of markup — hand-copied lockups drift, so slots must be empty in the HTML
  assert.ok(SOURCE.includes("const WP_LOCKUP_HTML ="));
  assert.ok(!SOURCE.includes(`'<img src="favicon.svg" alt="">'`),
    'wordmark only — the WP mark lives on the rail and is not repeated in the lockup');
  assert.ok(SOURCE.includes("document.querySelectorAll('.wp-lockup-slot').forEach(el => {"));
  const slots = SOURCE.split('class="wp-lockup-slot"').length - 1;
  assert.equal(slots, 7, 'projects, project-detail, admin, wmp queue, org queue, profile, tools');
  assert.ok(SOURCE.split('<div class="wp-lockup-slot"').every(s => true) &&
    !/wp-lockup-slot"[^>]*>[^<]*<img/.test(SOURCE), 'slots carry no inline markup of their own');
  // the Design tab is the brief's exception — rail mark only
  const ws = SOURCE.slice(SOURCE.indexOf('id="screen-workspace"'), SOURCE.indexOf('id="screen-calculator"'));
  assert.ok(!ws.includes('wp-lockup'), 'no lockup inside the workspace screen');
  assert.ok(SOURCE.includes('<div class="topbar-brand" id="topbar-brand"'), 'the rail mark stays');
  // no repeated dashed arc under the wordmark, and Planner is legible on the dark chrome
  assert.ok(SOURCE.includes('.wp-lockup-word span{color:#F0F8FA;}'));
  assert.ok(SOURCE.includes('.topbar-actions .wp-lockup{order:-1;margin-right:auto;}'),
    'guest-mode chips must never push the lockup off the left edge');
});

// ── Background artwork: one built asset, one fixed layer, per-surface dose ──
test('regenerating build_art.js reproduces the shipped background byte-for-byte', () => {
  // the truck in the backdrop is drawn by the same inlined vehicle module as
  // the swept tool — this diff makes any drift between them loud
  const { svg } = require('../build_art.js');
  const fs2 = require('node:fs'), path2 = require('node:path');
  const shipped = fs2.readFileSync(path2.join(__dirname, '..', 'assets', 'wp-background.svg'), 'utf8');
  assert.equal(svg, shipped, 'run `node build_art.js` and commit the regenerated asset');
  assert.ok(svg.includes('aria-hidden="true"'), 'decorative to assistive tech');
  assert.ok(!/<animate|@keyframes/.test(svg), 'no animation behind data views');
  const src = fs2.readFileSync(path2.join(__dirname, '..', 'build_art.js'), 'utf8');
  assert.ok(src.includes('vehicleProfileSVG(VEHICLES.rear_lift'), 'the vehicle comes from the module, never traced');
});

test('the hand-drawn texture backs all four roomy surfaces; the built asset stays unused', () => {
  // reverted by request: the previous artwork returns, extended to the pages
  // the built backdrop briefly covered. Its opacities are baked in the URI.
  assert.ok(SOURCE.includes('#screen-projects, #screen-profile, #screen-wmpqueue, #screen-orgqueue{background:#151B1B url("data:image/svg'));
  assert.ok(!SOURCE.includes('app-backdrop'), 'the fixed-layer mechanism is fully unwired');
  assert.ok(!SOURCE.includes('data-screen'), 'no orphaned surface-keying remains');
});

test('route markups run heavier than measuring aids, and the renderer scales off the width', () => {
  // a transfer/disposal route is the FIGURE on an issued drawing — a reviewer
  // traces it — while measure/area are working aids that should stay light
  assert.ok(SOURCE.includes("disposal: { col: '#4BED12', label: 'Waste disposal route (residential)', closed: false, arrow: true,  w: 6 }"));
  assert.ok(SOURCE.includes("transferc:{ col: '#00B3B3', label: 'Waste disposal route (commercial)',  closed: false, arrow: true,  w: 6 }"));
  assert.ok(SOURCE.includes("transfer: { col: '#008080', label: 'Bin transfer route to collection point', closed: false, arrow: true,  w: 6 }"));
  assert.ok(SOURCE.includes("measure:  { col: '#00E5FF', label: 'Measure',        closed: false, arrow: false, w: 2 }"));
  const fn = SOURCE.slice(SOURCE.indexOf('function wsRenderMarkups'), SOURCE.indexOf('function wsLayoutRenderTargets'));
  assert.ok(fn.includes("'stroke-width': lw,"), 'the polyline takes the per-kind width');
  assert.ok(fn.includes('s = 11 + lw;'), 'arrowheads grow with the stroke so they never look undersized');
  assert.ok(fn.includes('r: Math.max(3, lw * 0.9)'), 'vertex dots keep pace with the line');
  assert.ok(fn.includes('`${Math.round(lw * 2.7)} ${Math.round(lw * 1.5)}`'), 'dash rhythm scales with the width');
});

// ── markup select / edit ────────────────────────────────────────────────
const mkRoute = (id, kind, pts) => ({ id, kind, pts });
const MK_PTS = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];

test('wsLayoutHitMarkup: vertices beat segment bodies, topmost markup first', () => {
  const a = mkRoute('a', 'transfer', MK_PTS.map(p => ({ ...p })));
  const b = mkRoute('b', 'disposal', [{ x: 0, y: 50 }, { x: 200, y: 50 }]);
  // vertex of the topmost markup wins even with a's segment nearby
  assert.deepEqual(ws.wsLayoutHitMarkup([a, b], 199, 51, 8, 8, null),
    { id: 'b', part: 'vertex', vi: 1 });
  // b was drawn later, so where both lines pass, b's body wins
  assert.deepEqual(ws.wsLayoutHitMarkup([a, b], 50, 52, 8, 8, null),
    { id: 'b', part: 'seg', vi: 0 });
  // clear of b, a's segment is hit within the line radius…
  assert.deepEqual(ws.wsLayoutHitMarkup([a, b], 50, 6, 8, 8, null),
    { id: 'a', part: 'seg', vi: 0 });
  // …and missed outside it
  assert.equal(ws.wsLayoutHitMarkup([a, b], 50, 20, 8, 8, null), null);
});

test('wsLayoutHitMarkup: midpoint (insert) handles exist only on the selected markup', () => {
  const a = mkRoute('a', 'transfer', MK_PTS.map(p => ({ ...p })));
  // unselected: the midpoint of the first segment reads as a body grab
  assert.equal(ws.wsLayoutHitMarkup([a], 50, 0, 8, 8, null).part, 'seg');
  // selected: the same click is the ⊕ insert handle
  assert.deepEqual(ws.wsLayoutHitMarkup([a], 50, 0, 8, 8, 'a'),
    { id: 'a', part: 'mid', vi: 0 });
  // the selected markup's handles also beat a later markup's body — same
  // convention as a selected room's corners over its contents
  const b = mkRoute('b', 'disposal', [{ x: 40, y: -2 }, { x: 60, y: -2 }]);
  assert.equal(ws.wsLayoutHitMarkup([a, b], 50, 0, 8, 8, 'a').part, 'mid');
});

test('wsLayoutHitMarkup: callouts and unfinished markups are never hit', () => {
  const t = { id: 't', kind: 'text', pts: [{ x: 0, y: 0 }, { x: 10, y: 10 }], text: 'note' };
  const stub = { id: 's', kind: 'transfer', pts: [{ x: 0, y: 0 }] };
  assert.equal(ws.wsLayoutHitMarkup([t, stub], 0, 0, 8, 8, null), null);
});

test('wsLayoutHitMarkup: a measured area tests its closing edge too', () => {
  const area = mkRoute('z', 'area', MK_PTS.map(p => ({ ...p })));
  // the closing edge runs (100,100)→(0,0); its middle is nowhere near the open-path segments
  assert.deepEqual(ws.wsLayoutHitMarkup([area], 52, 48, 4, 4, null),
    { id: 'z', part: 'seg', vi: 2 });
});

test('wsMarkDeleteVertex: splices a point but never collapses the shape', () => {
  const r = mkRoute('r', 'transfer', MK_PTS.map(p => ({ ...p })));
  assert.equal(ws.wsMarkDeleteVertex(r, 1), true);
  assert.deepEqual(r.pts, [{ x: 0, y: 0 }, { x: 100, y: 100 }]);
  // floor: an open path keeps two points
  assert.equal(ws.wsMarkDeleteVertex(r, 0), false);
  assert.equal(r.pts.length, 2);
  // floor: a measured area keeps its triangle
  const z = mkRoute('z', 'area', MK_PTS.map(p => ({ ...p })));
  assert.equal(ws.wsMarkDeleteVertex(z, 0), false);
  assert.equal(z.pts.length, 3);
  // out-of-range indexes refuse rather than splicing from the end
  const r2 = mkRoute('r2', 'transfer', [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }]);
  assert.equal(ws.wsMarkDeleteVertex(r2, -1), false);
  assert.equal(ws.wsMarkDeleteVertex(r2, 3), false);
});

test('markup editing is wired end to end: select, drag, insert, remove, delete', () => {
  const down = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousedown'"),
                            SOURCE.indexOf("area.addEventListener('contextmenu'"));
  assert.ok(down.includes("wsSelSet([m.id], 'markup')"), 'clicking a route selects it');
  assert.ok(down.includes("{ kind: 'markvert', id: m.id, vi: hm.vi, moved: false }"), 'corner handles start a vertex drag');
  assert.ok(down.includes("{ kind: 'markbody', id: m.id, lastX: p.x, lastY: p.y, moved: false }"), 'the line body drags the whole path');
  assert.ok(down.includes('m.pts.splice(hm.vi + 1, 0,'), 'the ⊕ midpoint inserts a corner');
  assert.ok(down.includes('wsMarkDeleteVertex(m, hm.vi)'), 'Alt/right-click removes a corner');
  const move = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousemove'"),
                            SOURCE.indexOf('const endDrag'));
  assert.ok(move.includes("dg.kind === 'markvert' || dg.kind === 'markbody'"), 'both markup drags are handled');
  assert.ok(move.includes('let vx = wsLayoutSnap(p.x, mpp), vy = wsLayoutSnap(p.y, mpp);'),
    'vertex drags snap like room corners');
  const del = SOURCE.slice(SOURCE.indexOf('function wsLayoutDo'), SOURCE.indexOf('function wsLayoutClearPage'));
  assert.ok(del.includes("WS_LAYOUT.selKind === 'markup' && WS_LAYOUT.sel"), 'Del deletes the selected markup');
  assert.ok(del.includes('slot.markups.splice(mi, 1)'), 'as one markup, points and all');
  // selection handles render only for the selected markup, so the export path
  // (which clears the selection before rendering) never prints editing chrome
  const rend = SOURCE.slice(SOURCE.indexOf('function wsRenderMarkups'), SOURCE.indexOf('function wpEngageNudgeUpdate'));
  assert.ok(rend.includes("WS_LAYOUT.selKind === 'markup' && WS_LAYOUT.sel === m.id"), 'sel flag comes from the live selection');
  assert.ok(rend.includes("if (sel) mk('polyline'"), 'the halo draws only when selected');
});

test('callouts select on click and delete through the same markup selection', () => {
  const down = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousedown'"),
                            SOURCE.indexOf("area.addEventListener('contextmenu'"));
  assert.ok(down.includes("wsSelSet([mh.id], 'markup')"), 'clicking a callout selects it');
  // deletion is the kind-agnostic markup branch pinned above — a selected
  // callout is just a markup with kind "text", so Del reaches it for free
  const rend = SOURCE.slice(SOURCE.indexOf('function wsRenderMarkups'), SOURCE.indexOf('function wpEngageNudgeUpdate'));
  const textBranch = rend.slice(rend.indexOf("if (kind === 'text')"), rend.indexOf('const seq = st.closed'));
  assert.ok(textBranch.includes("if (sel) {"), 'the selected callout wears a ring');
  assert.ok(textBranch.includes("stroke: '#00d4d4'"), 'in the same cyan as every other selection');
});

// ── callout wrap + resize ───────────────────────────────────────────────
test('wsCalloutWrap: greedy word wrap into the width, long words hard-break', () => {
  // 120 units − 14 padding = 106 / 7.4 ≈ 14 chars per line
  assert.deepEqual(ws.wsCalloutWrap('Dual chute termination point', 120),
    ['Dual chute', 'termination', 'point']);
  assert.deepEqual(ws.wsCalloutWrap('short', 120), ['short']);
  assert.deepEqual(ws.wsCalloutWrap('', 120), ['']);
  // a word longer than the line breaks rather than overflowing the box
  const hard = ws.wsCalloutWrap('antidisestablishmentarianism', 120);
  assert.ok(hard.length > 1 && hard.every(l => l.length <= 14), JSON.stringify(hard));
  // explicit newlines in the text are respected as paragraph breaks
  assert.deepEqual(ws.wsCalloutWrap('one\ntwo', 300), ['one', 'two']);
});

test('wsCalloutDims: auto width is capped so long notes wrap by default; a dragged width takes over', () => {
  // short text: the legacy single-line box, exact width, one line
  const short = ws.wsCalloutDims('NOTE', null);
  assert.equal(short.w, Math.max(46, 4 * 7.4 + 14));
  assert.deepEqual(short.lines, ['NOTE']);
  assert.equal(short.h, 22);
  // long text with no stored width: capped at the auto max and wrapped
  const long = ws.wsCalloutDims('Dual chute termination point: beneath-chute compactor plus 1100L garbage bin and 1100L commingled recycling bin', null);
  assert.equal(long.w, 300);
  assert.ok(long.lines.length > 1, 'wraps by default');
  assert.equal(long.h, 22 + (long.lines.length - 1) * 15);
  // a dragged width re-wraps and never drops below the floor
  const dragged = ws.wsCalloutDims('Dual chute termination point', 120);
  assert.equal(dragged.w, 120);
  assert.equal(dragged.lines.length, 3);
  assert.equal(ws.wsCalloutDims('x', 10).w, 60, 'width floor holds');
});

test('callout resize is wired: handle hit, drag re-wraps, all surfaces share wsCalloutDims', () => {
  const down = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousedown'"),
                            SOURCE.indexOf("area.addEventListener('contextmenu'"));
  assert.ok(down.includes("{ kind: 'markresize', id: selM.id, moved: false }"),
    'the selected callout has a resize grab');
  assert.ok(down.includes('boxC.x + cb.w * Fc / 2'), 'tested at the right edge, where the handle draws');
  const move = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousemove'"), SOURCE.indexOf('const endDrag'));
  assert.ok(move.includes("dg.kind === 'markresize'"), 'the drag is handled');
  assert.ok(move.includes('m.w = Math.max(WS_CALLOUT_MIN_W, (p.x - boxC.x) * 2 / wsCalloutF())'),
    'width stored in F=1 units so it scales with the text');
  // renderer, hit test and DXF writer all size the box through wsCalloutDims —
  // one computation, so the box you see is the box you grab and the box CAD gets
  for (const [name, fn] of [['wsRenderMarkups', 'function wsLayoutRenderTargets'],
                            ['wsLayoutHitCallout', 'function wsMarkLen'],
                            ['wsLayoutDXFEntities', 'function wsLayoutExportDXF']]) {
    const body = SOURCE.slice(SOURCE.indexOf('function ' + name), SOURCE.indexOf(fn));
    assert.ok(body.includes('wsCalloutDims('), name + ' sizes the callout box through wsCalloutDims');
  }
  const rend = SOURCE.slice(SOURCE.indexOf('function wsRenderMarkups'), SOURCE.indexOf('function wsLayoutRenderTargets'));
  assert.ok(rend.includes('cb.lines.forEach'), 'the renderer draws every wrapped line');
});

test('wsMarkConstrainPt: Shift locks the next route leg to 90°', () => {
  const prev = { x: 100, y: 100 };
  // dominant-axis lock, same rule as the room drag (wsSnapAxis)
  assert.deepEqual(ws.wsMarkConstrainPt(prev, 180, 120), { x: 180, y: 100 });
  assert.deepEqual(ws.wsMarkConstrainPt(prev, 120, 180), { x: 100, y: 180 });
  // a tie goes horizontal, matching wsSnapAxis's >=
  assert.deepEqual(ws.wsMarkConstrainPt(prev, 150, 150), { x: 150, y: 100 });
  // the first point of a path has nothing to square against
  assert.deepEqual(ws.wsMarkConstrainPt(null, 33, 44), { x: 33, y: 44 });
});

test('the 90° lock is wired into click, rubber-band preview and vertex drags', () => {
  assert.ok(SOURCE.includes('wsMarkClick(x, y, e.shiftKey);'), 'the click passes the Shift state');
  const click = SOURCE.slice(SOURCE.indexOf('function wsMarkClick'), SOURCE.indexOf('function wsMarkFinish'));
  assert.ok(click.includes('if (shift && m.pts.length) ({ x, y } = wsMarkConstrainPt(m.pts[m.pts.length - 1], x, y));'),
    'a shifted click commits the constrained point');
  // the preview leg must show the same lock the click will commit, or the line
  // lands somewhere other than where the rubber band pointed
  const rend = SOURCE.slice(SOURCE.indexOf('function wsRenderMarkups'), SOURCE.indexOf('function wpEngageNudgeUpdate'));
  assert.ok(rend.includes("live.kind !== 'text' && WS_LAYOUT.hoverShift"), 'preview honours Shift, callouts exempt');
  assert.ok(rend.includes('wsMarkConstrainPt(pts[pts.length - 1], WS_LAYOUT.hover.x, WS_LAYOUT.hover.y)'),
    'through the same pure constraint');
  assert.ok(SOURCE.includes('WS_LAYOUT.hoverShift = e.shiftKey;'), 'hover tracks the Shift state');
  // editing keeps the convention: Shift on a vertex drag squares to a neighbour
  const move = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousemove'"), SOURCE.indexOf('const endDrag'));
  const mv = move.slice(move.indexOf("dg.kind === 'markvert'"));
  assert.ok(mv.includes('wsSnapVertexOrtho({ x: vx, y: vy },'), 'markup vertices square like room corners');
  assert.ok(mv.includes("wrap = m.kind === 'area'"), 'a measured area wraps its neighbours around');
});

test('commercial transfer routes are a separate kind on every surface', () => {
  assert.ok(SOURCE.includes(`wsMarkMode('transferc')`), 'the markups card offers the commercial route');
  assert.ok(SOURCE.includes('id="ws-mark-btn-transferc"'), 'with its own button for wsMarkSyncButtons');
  // DXF: routes share the E-WASTE-ROUTE layer but never a colour
  assert.ok(SOURCE.includes("m.kind === 'disposal' ? 3 : m.kind === 'transfer' ? 5 : m.kind === 'transferc' ? 4 : 4"),
    'each route kind gets its own ACI colour on the route layer');
});

// ── chute placement + geometry wiring ───────────────────────────────────
test('chute placement is reachable again: card button, calc-toggle sync, room drop', () => {
  // Regression: wsLayoutChuteMode existed with NO caller — the room card lost
  // its chute entry in a panel redesign, so a chute could never be placed and
  // "toggle chute on" drew nothing. Three ways in now:
  assert.ok(SOURCE.includes("wsLayoutChuteMode('${rm.id}')"), 'the room card has the by-hand placement button');
  const targets = SOURCE.slice(SOURCE.indexOf('function wsLayoutSetTargets'), SOURCE.indexOf('function wsLayoutCalcRoomAt'));
  assert.ok(targets.includes('wsChuteSyncFromCalc()'), 'every calc update syncs chutes onto the plan');
  const drop = SOURCE.slice(SOURCE.indexOf('function wsLayoutDropRoom'), SOURCE.indexOf('function wsWireCanvasDrop'));
  assert.ok(drop.includes('wsChutePlaceFor(rm,'), 'dropping a chute-served room places its chute');
  const sync = SOURCE.slice(SOURCE.indexOf('function wsChuteSyncFromCalc'), SOURCE.indexOf('function wsLayoutEquipMode'));
  assert.ok(sync.includes('slot.chutes = slot.chutes.filter'), 'toggling OFF removes the placed chute');
  assert.ok(sync.includes('o.hM = src.hM || null'), 'same-shape updates keep dragged receiver positions');
});

test('chute linework is royal blue; circles are drag-only; breaches go red and are named', () => {
  assert.ok(SOURCE.includes("const WS_CHUTE_BLUE = '#4169E1', WS_CHUTE_RED = '#E06B4E';"));
  const rend = SOURCE.slice(SOURCE.indexOf('// ── chutes, receivers and keepouts ──'),
                            SOURCE.indexOf('// Architectural door symbol'));
  assert.ok(rend.includes("'stroke-dasharray': '4 3'"), 'connector dash per spec');
  assert.ok(rend.includes('const dragging = dg2 && dg2.id === ch.id'), 'radius circles only while dragging this chute');
  assert.ok(rend.includes("'stroke-width': 1.5, opacity: 0.4"), 'r_max solid 1.5px at 40%');
  assert.ok(rend.includes("'stroke-width': 1, opacity: 0.4, 'stroke-dasharray': '5 4'"), 'preferred circle dashed 1px');
  assert.ok(rend.includes('exceeds ? WS_CHUTE_RED : WS_CHUTE_BLUE'), 'red only past r_max');
  assert.ok(rend.includes('— exceeds ${geom.maxDeg}°'), 'the breach is named at the connector');
  assert.ok(rend.includes('exceeds preferred ${geom.prefDeg}°'), 'recycling past 22.5° is tagged even inside the override');
  // circles clear on release whether or not the pointer moved
  const end = SOURCE.slice(SOURCE.indexOf('const endDrag'), SOURCE.indexOf("area.addEventListener('mouseup'"));
  const afterNull = end.slice(end.indexOf('WS_LAYOUT.drag = null;'));
  assert.ok(afterNull.includes("dg.kind === 'chute' || dg.kind === 'recv'"), 'release re-render clears the circles');
});

test('calculator: receivers come from the library, compactors stay garbage-only, compaction flows through', () => {
  // the receiver dropdown reads chute_receiver records merged over built-ins
  assert.ok(SOURCE.includes("if(!r||r.category!=='chute_receiver'||r.active===false)return;"),
    'RECV_LIB takes active chute_receiver records only');
  assert.ok(SOURCE.includes("if(v.compactor&amp;&amp;stream!=='GW')return;"),
    'a recycling opening never lists a compactor, whatever the record claims');
  // §5: receiver-bundled compactor IS the compaction plant, footprint once
  assert.ok(SOURCE.includes("{id:'RECV_COMBO',label:recv.label,ratio:recv.ratio,fp:0,_recvCombo:true}"),
    'a bundled compactor becomes the plant with the record\'s own ratio');
  assert.ok(SOURCE.includes('if(plant&amp;&amp;!plant._recvCombo){'),
    'its footprint is never added twice');
  assert.ok(SOURCE.includes('const minBins=(!container&amp;&amp;recv&amp;&amp;(recv.bins||0)&gt;1&amp;&amp;vol&gt;0)?recv.bins:0;'),
    'carousel/index bins floor the count — those bins exist physically');
  assert.ok(SOURCE.includes('after compaction ${fmtVol(p.volAfter)}/wk (from ${fmtVol(p.vol)})'),
    'the row shows pre- and post-compaction volumes');
  assert.ok(SOURCE.includes('Compaction plant is manually overridden'),
    'overriding the chute link warns instead of silently unlinking');
  // §2 travels with the room: geometry + receiver dims reach the layout
  assert.ok(SOURCE.includes('ffh_mm:ch.ffh_mm,slab_mm:ch.slab_mm,clearance_mm:ch.clearance_mm,rec_deg:ch.rec_deg'),
    'chute geometry rides the room payload');
  assert.ok(SOURCE.includes('hM:rs&amp;&amp;rs.h_mm&gt;0?rs.h_mm/1000:null'),
    'the receiver\'s overall height reaches the chute-angle maths');
});

// ── design tab: scale persistence + any-tab canvas interaction ──────────
test('the drawing scale persists: saved in the draft, restored before the layers render', () => {
  const draft = SOURCE.slice(SOURCE.indexOf('function wsBuildDraft'), SOURCE.indexOf('function wsFlushState'));
  assert.ok(draft.includes("scale: document.getElementById('ws-scale-sel')?.value || ''"), 'scale rides the draft');
  assert.ok(draft.includes("paper: document.getElementById('ws-paper-sel')?.value || ''"), 'paper size too');
  // a change flushes immediately — the 30 s debounce loses the scale on a quick exit
  const chg = SOURCE.slice(SOURCE.indexOf('function wsOnScaleChanged'), SOURCE.indexOf('function wsApplySavedScale'));
  assert.ok(chg.includes('wsFlushState()'), 'a scale change persists immediately');
  // restore validates against the selects' own options — a corrupt save can
  // never invent a scale the app does not offer
  const app = SOURCE.slice(SOURCE.indexOf('function wsApplySavedScale'), SOURCE.indexOf('function wsPassPdfToSwept'));
  assert.ok(app.includes('[...el.options].some(o => o.value === String(v))'), 'only offered values restore');
  // both restore paths apply it BEFORE the dimensioned layers render
  const open = SOURCE.slice(SOURCE.indexOf('function wsOpenProject'), SOURCE.indexOf('let _wsPanelCollapsed'));
  assert.ok(open.indexOf('wsApplySavedScale(st)') >= 0 &&
            open.indexOf('wsApplySavedScale(st)') < open.indexOf('setTimeout(wsRenderLayoutLayer, 50)'),
    'project open restores the scale, then renders');
  const rest = SOURCE.slice(SOURCE.indexOf('function wsRestoreDraft'), SOURCE.indexOf('// Restore draft on workspace open'));
  assert.ok(rest.includes('wsApplySavedScale(draft)'), 'crash-recovery drafts restore it too');
});

test('the canvas works from every tool tab: scale control, selection, markups', () => {
  const tab = SOURCE.slice(SOURCE.indexOf('function wsShowTab'), SOURCE.indexOf('// Receive results from the bin calculator iframe'));
  assert.ok(tab.includes("if (scaleWrap) scaleWrap.style.display = 'flex';"), 'the scale selector shows in every tab');
  assert.ok(!tab.includes("scaleWrap.style.display = 'none'"), 'no tab hides it any more');
  assert.ok(tab.includes('wsLayoutBind();'), 'the layout handlers bind whichever tab opens first');
  assert.ok(!tab.includes("pointerEvents = 'none'"), 'the overlay stays interactive on every tab');
  // the mousedown guard: item grabs from any tab; marquee, room-interior and
  // unselected-corner grabs stay layout-only so a plain drag elsewhere pans
  const down = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousedown'"),
                            SOURCE.indexOf("area.addEventListener('contextmenu'"));
  assert.ok(down.includes('if (WS._mode || !WS.pdfDoc) return;'), 'no tab-active bail on the pointer');
  assert.ok(down.includes('if (!grabbed && WS_LAYOUT.tabActive && !WS_SPACE_PAN'), 'marquee is layout-tab-only');
  const move = SOURCE.slice(SOURCE.indexOf("area.addEventListener('mousemove'"), SOURCE.indexOf('const endDrag'));
  assert.ok(move.includes('if (!WS_LAYOUT.drag && !WS_LAYOUT.tabActive && !inMode) return;'),
    'a drag started from any tab keeps moving');
  // the markup right-click squelch precedes the tab bail — markup edits are any-tab
  const ctx = SOURCE.slice(SOURCE.indexOf("area.addEventListener('contextmenu'"), SOURCE.indexOf("area.addEventListener('mousemove'"));
  assert.ok(ctx.indexOf('WS_LAYOUT._markCtx') < ctx.indexOf('if (!WS_LAYOUT.tabActive || WS._mode) return;'),
    'markup menu squelch runs before the tab bail');
  // Ctrl+Z on the swept tab stays the swept tool's node-undo
  const keys = SOURCE.slice(SOURCE.indexOf('// Selection works from every tool tab now'), SOURCE.indexOf('function wsRenderLayoutLayer()'));
  assert.ok(keys.includes("if (sweptTab && sweptTab.style.display !== 'none') return;"),
    'layout undo yields to the swept node-undo on the swept tab');
});

test('the 60% screen touches the base-plan raster ONLY — markups ride over it at full strength', () => {
  // vector path: the overlay goes through doc.svg, never the screened canvas
  // (sheet-export.test.js pins that). This guards the FALLBACK: a rasterised
  // overlay must also draw at full alpha, or markups would wash out exactly
  // when svg2pdf fails and nobody is looking.
  const fb = SOURCE.slice(SOURCE.indexOf('function wsSheetRasterOverlay'), SOURCE.indexOf('function wsSheetHex'));
  assert.ok(!fb.includes('globalAlpha'), 'no alpha anywhere in the overlay fallback');
  assert.ok(!fb.includes('wsPlanScreenAlpha'), 'screening never reaches the overlay');
  // and screening itself lives in exactly one place
  const hits = SOURCE.split('globalAlpha = wsPlanScreenAlpha').length - 1;
  assert.equal(hits, 1, 'one screened draw, inside wsSheetRenderUnderlay');
});
