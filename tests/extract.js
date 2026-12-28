'use strict';
// ── SOURCE EXTRACTION HARNESS ────────────────────────────────────────────
// WastePlanner is a single-file app: index.html is the only source of truth.
// These tests therefore NEVER copy geometry code — they lift the exact
// declarations out of index.html by anchor pattern and evaluate them in a
// node:vm context with a stubbed DOM. If a function is renamed, moved, or its
// column-0 formatting changes, extraction throws loudly rather than silently
// testing a stale duplicate.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const INDEX_PATH = path.join(__dirname, '..', 'index.html');
const SOURCE = fs.readFileSync(INDEX_PATH, 'utf8');
const LINES = SOURCE.split(/\r?\n/);

// ── bracket scanner ──
// Walks a line updating bracket depth, skipping string literals, comments AND
// regex literals so their contents don't unbalance the count. `st` persists
// across lines. Regex-awareness matters: a pattern like /^```json\s*/ carries
// backticks and an unpaired paren — without it the scanner drifts into a bogus
// template-string state and a block "ends" wherever the confusion happens to
// re-sync, silently extracting hundreds of extra lines (or, worse, cutting a
// function mid-body). A `/` opens a regex when the previous significant
// character could not end an expression (after `(,=:[!&|?{};>` or at the
// start of a statement); anywhere else it is division.
function scanLine(line, st) {
  let prev = st.lastSig || '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i], n = line[i + 1];
    if (st.inBlockComment) {
      if (c === '*' && n === '/') { st.inBlockComment = false; i++; }
      continue;
    }
    if (st.inString) {
      if (c === '\\') { i++; continue; }
      if (c === st.quote) st.inString = false;
      continue;
    }
    if (c === '/' && n === '/') { st.lastSig = prev; return st; } // line comment
    if (c === '/' && n === '*') { st.inBlockComment = true; i++; continue; }
    if (c === '/' && (prev === '' || '(,=:[!&|?{};>'.includes(prev))) {
      // regex literal — skip to its unescaped closing slash (classes included)
      let cls = false;
      for (i++; i < line.length; i++) {
        if (line[i] === '\\') { i++; continue; }
        if (line[i] === '[') cls = true;
        else if (line[i] === ']') cls = false;
        else if (line[i] === '/' && !cls) break;
      }
      prev = '/';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { st.inString = true; st.quote = c; prev = c; continue; }
    if (c === '(' || c === '[' || c === '{') st.depth++;
    else if (c === ')' || c === ']' || c === '}') st.depth--;
    if (!/\s/.test(c)) prev = c;
  }
  st.lastSig = prev;
  return st;
}

// Extract one top-level declaration: from the (unique) line matching `pattern`
// through to the line where bracket depth returns to zero.
function extractBlockFrom(lines, pattern, where) {
  const hits = [];
  for (let i = 0; i < lines.length; i++) if (pattern.test(lines[i])) hits.push(i);
  if (hits.length === 0) throw new Error(`extract: no line in ${where} matches ${pattern} — has it been renamed?`);
  if (hits.length > 1) throw new Error(`extract: ${pattern} matched ${hits.length} lines (${hits.map(i => i + 1).join(', ')}) in ${where} — anchor is ambiguous`);

  const start = hits[0];
  const st = { depth: 0, inString: false, inBlockComment: false, quote: null };
  for (let i = start; i < lines.length; i++) {
    scanLine(lines[i], st);
    if (st.depth === 0 && !st.inString && !st.inBlockComment) {
      return { text: lines.slice(start, i + 1).join('\n'), startLine: start + 1, endLine: i + 1 };
    }
  }
  throw new Error(`extract: unterminated block starting at ${where}:${start + 1}`);
}
function extractBlock(pattern) { return extractBlockFrom(LINES, pattern, 'index.html'); }

// ── embedded tools (srcdoc iframes) ──
// The bin calculator and compliance checker live inside HTML-escaped srcdoc
// attributes, invisible to the line scanner above. decodeSrcdoc lifts one
// out and unescapes it, so its column-0 declarations can be extracted with
// the same anchor discipline — never copied into a test.
const _srcdocCache = {};
function decodeSrcdoc(iframeId) {
  if (_srcdocCache[iframeId]) return _srcdocCache[iframeId];
  const tag = '<iframe class="tool-iframe" id="' + iframeId + '" srcdoc="';
  const s = SOURCE.indexOf(tag);
  if (s < 0) throw new Error(`extract: no srcdoc iframe with id ${iframeId}`);
  const a = s + tag.length;
  // The attribute ends at the FIRST raw double-quote — exactly as the
  // browser reads it. A raw quote anywhere inside the embedded document
  // (a comment, a string) silently truncates the whole tool in the browser,
  // so it must be a hard failure here, not a shorter extraction.
  const q = SOURCE.indexOf('"', a);
  const after = SOURCE.slice(q + 1, q + 16);
  if (!/^(\s*>|\s+[a-z-]+=)/i.test(after)) {
    const line = SOURCE.slice(0, q).split(/\r?\n/).length;
    throw new Error(`extract: the ${iframeId} srcdoc attribute closes early at index.html:${line} — a raw double-quote inside the embedded document truncates the tool in the browser (write &quot;)`);
  }
  const html = SOURCE.slice(a, q).replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return (_srcdocCache[iframeId] = { html, lines: html.split(/\r?\n/), startLine: SOURCE.slice(0, a).split(/\r?\n/).length });
}
// Every embedded tool's iframe id, for sweeps.
function srcdocIframeIds() {
  return [...SOURCE.matchAll(/<iframe class="tool-iframe" id="([^"]+)" srcdoc="/g)].map(m => m[1]);
}
function extractSrcdocBlock(iframeId, pattern) {
  return extractBlockFrom(decodeSrcdoc(iframeId).lines, pattern, iframeId + ' srcdoc');
}

// The layout engine's pure room/schedule core. Kept separate from the swept-path
// blocks because it has its own dependency set (WS_STREAMS, polygon helpers).
const LAYOUT_BLOCKS = [
  ['WS_STREAMS',        /^const WS_STREAMS = \[/],
  ['wsRoomPts',         /^function wsRoomPts\(/],
  ['wsPolyArea',        /^function wsPolyArea\(/],
  ['wsPolyBBox',        /^function wsPolyBBox\(/],
  ['wsPointInPoly',     /^function wsPointInPoly\(/],
  ['WS_ROOM_SEQ',       /^let WS_ROOM_SEQ = 0;/],
  ['wsRoomNewId',       /^function wsRoomNewId\(\)/],
  ['wsEnsureRoomIds',   /^function wsEnsureRoomIds\(/],
  ['wsRoomAtPt',        /^function wsRoomAtPt\(/],
  ['wsBinRoomId',       /^function wsBinRoomId\(/],
  ['wsTagBinsToRooms',  /^function wsTagBinsToRooms\(/],
  ['WS_PROVISION_STREAMS', /^const WS_PROVISION_STREAMS = /],
  ['WS_PROVISION_PALETTE', /^const WS_PROVISION_PALETTE = /],
  ['wsProvisionNextColour', /^function wsProvisionNextColour\(/],
  ['wsProvisionCustomId', /^function wsProvisionCustomId\(/],
  ['wsProvisionList', /^function wsProvisionList\(/],
  ['wsProvisionById', /^function wsProvisionById\(/],
  ['wsProvisionReconcile', /^function wsProvisionReconcile\(/],
  ['WS_ZONE_TYPES', /^const WS_ZONE_TYPES = /],
  ['wsZoneColour', /^function wsZoneColour\(/],
  ['wsZoneLabel', /^function wsZoneLabel\(/],
  ['wsIsZone', /^function wsIsZone\(/],
  ['wsZoneDimOnPick', /^function wsZoneDimOnPick\(/],
  ['wsZoneLabelFor', /^function wsZoneLabelFor\(/],
  ['wsZoneDxfLayer', /^function wsZoneDxfLayer\(/],
  ['wsZoneLegendItems', /^function wsZoneLegendItems\(/],
  ['wsAllowanceReconcile', /^function wsAllowanceReconcile\(/],
  ['wsAllowanceItems', /^function wsAllowanceItems\(/],
  ['wsCompactedVolume', /^function wsCompactedVolume\(/],
  ['wsBinCount', /^function wsBinCount\(/],
  ['wsPairedOutputQty', /^function wsPairedOutputQty\(/],
  ['wsEquipInvariants', /^function wsEquipInvariants\(/],
  ['wsReconcileRoomEquipment', /^function wsReconcileRoomEquipment\(/],
  ['wsAdoptedQty', /^function wsAdoptedQty\(/],
  ['wsQtyDivergence', /^function wsQtyDivergence\(/],
  ['wsInstanceCollectable', /^function wsInstanceCollectable\(/],
  ['wsRoomTables', /^function wsRoomTables\(/],
  ['wsShowCompactionColumn', /^function wsShowCompactionColumn\(/],
  ['wsRoomTargets',     /^function wsRoomTargets\(/],
  ['wsRoomReconcile',   /^function wsRoomReconcile\(/],
  ['wsEquipLibrary', /^function wsEquipLibrary\(/],
  ['wsPathPolys', /^function wsPathPolys\(/],
  ['wsShapePolys', /^function wsShapePolys\(/],
  ['wsDoorThumb', /^function wsDoorThumb\(/],
  ['WS_STREAM_ALIAS', /^const WS_STREAM_ALIAS = \{/],
  ['wsStreamKey', /^function wsStreamKey\(/],
  ['wsStreamId', /^function wsStreamId\(/],
  ['wsEquipAllowedStreams', /^function wsEquipAllowedStreams\(/],
  ['wsEquipStreamIssues', /^function wsEquipStreamIssues\(/],
  ['wsEquipAssignStream', /^function wsEquipAssignStream\(/],
  ['wsEquipPickerGroups', /^function wsEquipPickerGroups\(/],
  ['wsPickerServes', /^function wsPickerServes\(/],
  ['wsPickerShade', /^function wsPickerShade\(/],
  ['wsMigrateEquipInstance', /^function wsMigrateEquipInstance\(/],
  ['wsMigrateEquipList', /^function wsMigrateEquipList\(/],
  ['wsWmpEquipmentText', /^function wsWmpEquipmentText\(/],
  ['wsWmpShowCompaction', /^function wsWmpShowCompaction\(/],
  ['wsReconcileSnapshot', /^function wsReconcileSnapshot\(/],
  ['wsTargetsToDemand', /^function wsTargetsToDemand\(/],
  ['wsRoomEquipInstances', /^function wsRoomEquipInstances\(/],
  ['wsRoomReconcileWithEquipment', /^function wsRoomReconcileWithEquipment\(/],
  ['wsRoomSyncBBox',    /^function wsRoomSyncBBox\(/],
  ['wsRoomEnsurePts',   /^function wsRoomEnsurePts\(/],
  ['wsRoomTranslate',   /^function wsRoomTranslate\(/],
  ['wsRoomMoveVertex',  /^function wsRoomMoveVertex\(/],
  ['wsRoomRemovableCorner', /^function wsRoomRemovableCorner\(/],
  ['wsRoomRemoveCornerAt', /^function wsRoomRemoveCornerAt\(/],
  ['wsRoomNearestVertex', /^function wsRoomNearestVertex\(/],
  ['wsRoomEdgeMidpoints', /^function wsRoomEdgeMidpoints\(/],
  ['wsRoomInsertVertex', /^function wsRoomInsertVertex\(/],
  ['wsRoomDeleteVertex', /^function wsRoomDeleteVertex\(/],
  ['wsRoomAttached',    /^function wsRoomAttached\(/],
  ['wsRoomDragMove',    /^function wsRoomDragMove\(/],
  ['wsRoomHandleAt',    /^function wsRoomHandleAt\(/],
  ['wsAnyRoomHandleAt', /^function wsAnyRoomHandleAt\(/],
  ['wsRoomCursorAt',    /^function wsRoomCursorAt\(/],
  ['wsSelSet', /^function wsSelSet\(/],
  ['wsSelHas', /^function wsSelHas\(/],
  ['wsExpandGroups', /^function wsExpandGroups\(/],
  ['wsGroupNewId', /^function wsGroupNewId\(\)/],
  ['WS_GROUP_SEQ', /^let WS_GROUP_SEQ = 0;/],
  ['wsGroupItems', /^function wsGroupItems\(/],
  ['wsUngroupItems', /^function wsUngroupItems\(/],
  ['wsMarqueeRect', /^function wsMarqueeRect\(/],
  ['wsMarqueeHits', /^function wsMarqueeHits\(/],
  ['wsCloneItem',       /^function wsCloneItem\(/],
  
  ['wsSnapVertexOrtho', /^function wsSnapVertexOrtho\(/],
  ['wsSnapAxis',        /^function wsSnapAxis\(/],
  ['WS_DIM_COLOUR',     /^const WS_DIM_COLOUR = /],
  ['wsDimText',         /^function wsDimText\(/],
  ['wsRoomDimEdges',    /^function wsRoomDimEdges\(/],
  ['WS_DOOR_KINDS',     /^const WS_DOOR_KINDS = \{/],
  ['wsDoorGeometry',    /^function wsDoorGeometry\(/],
  ['WS_ZONE_PURPLE',    /^const WS_ZONE_PURPLE = /],
  ['wsIsHardWasteZone', /^function wsIsHardWasteZone\(/],
  ['wsRoomStroke',      /^function wsRoomStroke\(/],
  ['wsLayoutHitMarkup', /^function wsLayoutHitMarkup\(/],
  ['wsMarkDeleteVertex', /^function wsMarkDeleteVertex\(/],
  ['wsMarkConstrainPt', /^function wsMarkConstrainPt\(/],
  ['WS_CALLOUT_CHAR_W', /^const WS_CALLOUT_CHAR_W = /],
  ['WS_CALLOUT_MIN_W',  /^const WS_CALLOUT_MIN_W = /],
  ['wsCalloutWrap',     /^function wsCalloutWrap\(/],
  ['wsCalloutDims',     /^function wsCalloutDims\(/],
  ['WS_RECV_SPECS',     /^const WS_RECV_SPECS = \{/],
  ['wsRecvDims',        /^function wsRecvDims\(/],
  ['wsRecvRot',         /^function wsRecvRot\(/],
  ['WS_CHUTE_DEFAULTS', /^const WS_CHUTE_DEFAULTS = /],
  ['WS_CHUTE_ANGLE',    /^const WS_CHUTE_ANGLE = \{/],
  ['WS_CHUTE_ANGLE_HARD_MAX', /^const WS_CHUTE_ANGLE_HARD_MAX = /],
  ['wsChuteLevelDrops', /^function wsChuteLevelDrops\(/],
  ['wsChuteRmaxM',      /^function wsChuteRmaxM\(/],
  ['wsChuteDropM',      /^function wsChuteDropM\(/],
  ['wsChuteDefaultLevels', /^function wsChuteDefaultLevels\(/],
  ['wsChuteMinVerticalM', /^function wsChuteMinVerticalM\(/],
  ['wsChuteAngleDeg',   /^function wsChuteAngleDeg\(/],
  ['wsChuteOpeningGeom', /^function wsChuteOpeningGeom\(/],
];

// Sheet export: scale selection and legend content. Pure maths and data, no PDF
// library involved — the jsPDF drawing calls sit on top of these.
const SHEET_BLOCKS = [
  ['WS_STREAMS',           /^const WS_STREAMS = \[/],
  ['WS_BRAND',             /^const WS_BRAND = \{/],
  ['WS_SHEET',             /^const WS_SHEET = \{ w: 420/],
  ['WS_STD_SCALES',        /^const WS_STD_SCALES = \[/],
  ['WS_PLAN_SCREEN_DEFAULT', /^const WS_PLAN_SCREEN_DEFAULT = /],
  ['wsPlanScreenAlpha',    /^function wsPlanScreenAlpha\(/],
  ['wsSheetViewportMm',    /^function wsSheetViewportMm\(/],
  ['wsRequiredScaleDenom', /^function wsRequiredScaleDenom\(/],
  ['wsScaleFits',          /^function wsScaleFits\(/],
  ['wsPickExportScale',    /^function wsPickExportScale\(/],
  ['wsCropExtentM',        /^function wsCropExtentM\(/],
  ['wsVisibleCanvasRect',  /^function wsVisibleCanvasRect\(/],
  ['wsSheetCropPx',        /^function wsSheetCropPx\(/],
  ['wsSheetContent',       /^function wsSheetContent\(/],
  ['WS_ZONE_TYPES', /^const WS_ZONE_TYPES = \{/],
  ['wsZoneColour', /^function wsZoneColour\(/],
  ['wsZoneLabel', /^function wsZoneLabel\(/],
  ['wsIsZone', /^function wsIsZone\(/],
  ['wsZoneDxfLayer', /^function wsZoneDxfLayer\(/],
  ['wsZoneLegendItems', /^function wsZoneLegendItems\(/],
  ['wsLegendItems',        /^function wsLegendItems\(/],
  ['WS_PAPER_SIZES',       /^const WS_PAPER_SIZES = \[/],
  ['wsMatchPaper',         /^function wsMatchPaper\(/],
  ['wsFullSheetLayout',    /^function wsFullSheetLayout\(/],
  ['wsFullSheetTargets',   /^function wsFullSheetTargets\(/],
  ['wsPtToMm',             /^function wsPtToMm\(/],
  ['wsSheetScaleLine',     /^function wsSheetScaleLine\(/],
  ['WS_SHEET_CARDS',       /^const WS_SHEET_CARDS = \{/],
  ['wsRectsOverlap',       /^function wsRectsOverlap\(/],
  ['wsSheetCardRects',     /^function wsSheetCardRects\(/],
  ['wsSheetCardCollisions',/^function wsSheetCardCollisions\(/],
];

// The swept-path / Ackermann engine, in source order (declaration order matters
// for the const/let bindings).
const BLOCKS = [
  ['wsRsPlan',             /^const wsRsPlan = \(\(\) => \{/],
  ['WS_VEH',               /^const WS_VEH = \[/],
  ['WS_LOCK_TO_LOCK_M',    /^const WS_LOCK_TO_LOCK_M = /],
  ['wsLockToLockM',        /^function wsLockToLockM\(/],
  ['WS_STEP_M',            /^const WS_STEP_M = /],
  ['wsRearAxleRadius',     /^function wsRearAxleRadius\(/],
  ['wsDeltaMax',           /^function wsDeltaMax\(/],
  ['wsGearSegments',       /^function wsGearSegments\(/],
  ['WS_VEH_DB',            /^let WS_VEH_DB = null;/],
  ['wsVehAll',             /^function wsVehAll\(\)/],
  ['wsVehById',            /^function wsVehById\(/],
  ['wsSweptMpp',           /^function wsSweptMpp\(\)/],
  ['wsNormA',              /^function wsNormA\(/],
  ['wsLblF',               /^function wsLblF\(\)/],
  ['wsTracksFromPos',      /^function wsTracksFromPos\(/],
  ['wsShouldRefine',       /^function wsShouldRefine\(/],
  ['WS_FOLLOW',            /^const WS_FOLLOW = /],
  ['wsClickLegs',          /^function wsClickLegs\(/],
  ['wsSplineThrough',      /^function wsSplineThrough\(/],
  ['WS_PLAN',              /^const WS_PLAN = /],
  ['wsPlanSteer',          /^function wsPlanSteer\(/],
  ['wsFollowClicks',       /^function wsFollowClicks\(/],
  ['wsCalibrationNumbers', /^function wsCalibrationNumbers\(/],
];

const EXPORTED = BLOCKS.map(([name]) => name);

function buildSource(blocks) {
  const list = blocks || BLOCKS;
  const parts = list.map(([name, pattern]) => {
    const b = extractBlock(pattern);
    return { name, ...b };
  });
  parts.sort((a, b) => a.startLine - b.startLine);
  const body = parts.map(p => `/* index.html:${p.startLine}-${p.endLine} */\n${p.text}`).join('\n\n');
  const names = list.map(([name]) => name);
  const epilogue = `\n;return { ${names.join(', ')} };\n`;
  return { code: body + epilogue, parts };
}

// ── DOM stub ──
// Only what the extracted code touches: getElementById returning objects with
// .value / .width / .checked. Unknown ids return null, matching a real page
// where the swept panel hasn't rendered.
function createDom(initial = {}) {
  const els = Object.assign(Object.create(null), initial);
  return {
    getElementById(id) { return Object.prototype.hasOwnProperty.call(els, id) ? els[id] : null; },
    addEventListener() {},
    __set(id, el) { els[id] = el; },
    __remove(id) { delete els[id]; },
  };
}

/**
 * Evaluate the extracted engine and return its bindings.
 *
 * Deliberately `new Function` rather than `vm.runInContext`: a vm context is a
 * separate realm, so arrays and objects the extracted code builds get that
 * realm's prototypes and `assert.deepStrictEqual` rejects them as "same
 * structure but not reference-equal". Running in the host realm keeps the
 * intrinsics shared. The isolation that matters here is lexical — the function
 * body's declarations never touch the host global — and that still holds.
 *
 * @param {object} [opts.elements] id -> stub element, seeds the DOM stub.
 * @param {Array}  [opts.blocks]   block list to extract (defaults to BLOCKS).
 * @returns {object} the exported bindings plus `dom` (the stub) and `meta`.
 */
function loadEngine(opts = {}) {
  const { code, parts } = buildSource(opts.blocks);
  const dom = createDom(opts.elements);
  let factory;
  try {
    factory = new Function('document', 'console', code);
  } catch (e) {
    throw new Error(`extract: the assembled source from index.html does not parse — ${e.message}`);
  }
  const api = Object.assign({}, factory(dom, console));
  api.dom = dom;
  api.meta = parts.map(p => ({ name: p.name, startLine: p.startLine, endLine: p.endLine }));
  return api;
}

// ── inline <script> blocks, for the syntax sweep ──
function scriptBlocks() {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = re.exec(SOURCE)) !== null) {
    const attrs = m[1] || '';
    const body = m[2];
    const startLine = SOURCE.slice(0, m.index).split(/\r?\n/).length;
    const typeMatch = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs);
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    out.push({
      startLine,
      attrs: attrs.trim(),
      type: typeMatch ? typeMatch[1].toLowerCase() : '',
      src: srcMatch ? srcMatch[1] : null,
      body,
    });
  }
  return out;
}

/** The layout room/schedule core, evaluated on its own (no DOM needed). */
function loadLayout(opts = {}) {
  return loadEngine({ ...opts, blocks: LAYOUT_BLOCKS });
}

/** The sheet-export scale and legend core (no PDF library involved). */
function loadSheet(opts = {}) {
  return loadEngine({ ...opts, blocks: SHEET_BLOCKS });
}

module.exports = { INDEX_PATH, SOURCE, LINES, extractBlock, extractBlockFrom, decodeSrcdoc, extractSrcdocBlock, srcdocIframeIds, buildSource, loadEngine, loadLayout, loadSheet, createDom, scriptBlocks, BLOCKS, LAYOUT_BLOCKS, SHEET_BLOCKS };
