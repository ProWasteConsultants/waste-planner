'use strict';
// WMP setup assistant (voice brief, Phases 1–2: schema, completeness engine,
// text agent). The engine is supabase/functions/voice-agent/setup.mjs — the
// same file the edge function imports. The browser's three pure mappers are
// lifted out of index.html by the extraction harness.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractBlock, extractSrcdocBlock, SOURCE } = require('./extract.js');

const ROOT = path.join(__dirname, '..');
const FN = path.join(ROOT, 'supabase', 'functions', 'voice-agent');
const setup = () => import(path.join(FN, 'setup.mjs'));
const agent = () => import(path.join(FN, 'agent.mjs'));
const llm = () => import(path.join(FN, 'llm.mjs'));

const CTX = {
  councils: { VIC: [{ value: 'whittlesea', label: 'City of Whittlesea' }, { value: 'city_of_melbourne', label: 'City of Melbourne' }],
              NSW: [{ value: 'randwick', label: 'Randwick City Council' }] },
  uses: [{ code: 'cafe', label: 'Cafe', metric: 'm² (NLA)' }, { code: 'office', label: 'Office', metric: 'm² (NLA)' }],
};
const NOW = 1_800_000_000_000;

// Answer a field and confirm it when the engine asks for a read-back — what a
// staff member does by typing "84", then "yes".
function answer(S, s, field, value) {
  let r = S.wsuSetFields(s, [{ field, value, status: 'answered' }], CTX, NOW);
  assert.deepEqual(r.errors, [], `${field}: ${JSON.stringify(r.errors)}`);
  if (r.session.field_status[field].needsConfirm) r = S.wsuConfirm(r.session, [field], NOW);
  return r.session;
}
function answerAll(S, s, pairs) { for (const [k, v] of pairs) s = answer(S, s, k, v); return s; }

const COMMON = [
  ['job_no', 'PW2611'], ['address', '12 Plenty Rd, Mill Park VIC 3082'], ['state', 'VIC'], ['council', 'whittlesea'],
  ['room_location', 'Basement level 1'], ['collection_point', 'Loading bay off the laneway'],
  ['allow_hard', 'yes'], ['allow_ewaste', 'no'], ['allow_textile', false],
];

// ── 1. the schema ──────────────────────────────────────────────────────────
test('every field is complete, in a known section, and the schema is plain data', async () => {
  const S = await setup();
  const secs = new Set(S.WSU_SECTIONS.map(s => s.id));
  const keys = new Set();
  for (const f of S.WSU_FIELDS) {
    assert.ok(f.key && !keys.has(f.key), f.key); keys.add(f.key);
    assert.ok(secs.has(f.section), f.key);
    assert.ok(['number', 'enum', 'text', 'boolean', 'list'].includes(f.type), f.key);
    assert.ok(f.label && f.prompt && f.maps, f.key);
    assert.ok(!/[²%]/.test(f.prompt), `${f.key}: prompts are spoken — no symbols`);
    if (f.type === 'enum') assert.ok(f.options || f.optionsFrom, f.key);
  }
  const sc = S.wsuSchemaForClient();
  assert.deepEqual(JSON.parse(JSON.stringify(sc)), sc, 'no functions: the browser renders it as sent');
});

test('enum options are the app\'s own: collection methods, chute types, allowances', async () => {
  const S = await setup();
  const methods = extractSrcdocBlock('calc-iframe', /^const COLLECT_METHODS=\{/).text;
  assert.deepEqual(S.WSU_METHODS.map(m => m.value), [...methods.matchAll(/^\s*([a-z_]+):\{label:/gm)].map(m => m[1]));
  const chutes = extractSrcdocBlock('calc-iframe', /^const CHUTE_SPECS=\{/).text;
  assert.deepEqual(S.WSU_CHUTES.map(c => c.value), [...chutes.matchAll(/^\s*([A-Z]+):\s*\{label:/gm)].map(m => m[1]));
  const allow = extractSrcdocBlock('calc-iframe', /^const ALLOWANCES=\{/).text;
  const ids = [...allow.matchAll(/^\s*([A-Z]+):\s*\{id:'([A-Z]+)'/gm)].map(m => m[2]);
  assert.deepEqual(ids, ['HARD', 'EWASTE', 'TEXTILE']);
  assert.ok(S.WSU_FIELD.allow_hard && S.WSU_FIELD.allow_ewaste && S.WSU_FIELD.allow_textile);
});

test('the council name rule and the serving-document pick are pinned to index.html', async () => {
  const S = await setup();
  const gl = new Function(extractBlock(/^function glBridgeNorm\(/).text + ';return glBridgeNorm;')();
  for (const n of ['City of Whittlesea', 'Randwick City Council', 'Northern Beaches Council', 'Shire of X', ''])
    assert.equal(S.wsuCouncilNorm(n), gl(n), n);
  const plat = new Function(['wpGuideTs', 'wpGuideSlot', 'wpGuidePrimary', 'wpGuidePickServing']
    .map(n => extractBlock(new RegExp('^function ' + n + '\\(')).text).join('\n') + ';return wpGuidePickServing;')();
  const rows = [
    { id: 1, doc_slot: 'main', version: 1, created_at: '2026-01-01', superseded_at: '2026-02-01', requirements: [{ clause: 'a' }] },
    { id: 2, doc_slot: 'main', version: 2, created_at: '2026-02-01', requirements: [] },
    { id: 3, doc_slot: 'dcp', version: 1, created_at: '2026-03-01', requirements: [{ clause: 'b' }] },
  ];
  for (const set of [rows, rows.slice(0, 1), rows.slice(1), [], [rows[2]]]) {
    const a = S.wsuGuidePickServing(set), b = plat(set);
    assert.deepEqual(a && { id: a.id, f: !!a.servedFallback }, b && { id: b.id, f: !!b.servedFallback });
  }
});

// ── 2. the completeness engine: branching ─────────────────────────────────
test('residential-only, council collection: commercial never asked, complete once all is settled', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  s = answerAll(S, s, [...COMMON, ['has_residential', true], ['has_commercial', false],
    ['apt_1br', 20], ['apt_2br', 50], ['apt_3br', 14], ['townhouses', 0],
    ['res_provider', 'council'], ['res_method', 'bulk'], ['collection_street', 'Plenty Road'], ['chute', 'no']]);
  const st = S.getSetupState(s, CTX);
  assert.equal(st.isComplete, true, JSON.stringify(st.missing));
  for (const k of ['com', 'com_provider', 'com_method', 'contractor', 'chute_type']) assert.ok(!st.applies.includes(k), k);
  assert.ok(st.optional_open.includes('client'), 'optional fields are still offered');
});

test('mixed use with private commercial collection asks for the contractor; self-haul drops the street', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  s = answerAll(S, s, [...COMMON, ['has_residential', true], ['has_commercial', true],
    ['apt_1br', 10], ['apt_2br', 10], ['apt_3br', 4], ['townhouses', 0],
    ['com', [{ use: 'Cafe', value: 120 }, { use: 'office', value: 450, days: 5, label: 'L1 office' }]],
    ['res_provider', 'council'], ['res_method', 'bulk'], ['chute', true]]);
  let st = S.getSetupState(s, CTX);
  assert.deepEqual(st.missing, ['com_provider', 'com_method', 'collection_street', 'chute_type']);
  assert.deepEqual(s.values.com, [{ use: 'cafe', value: 120, days: 0 }, { use: 'office', value: 450, days: 5, label: 'L1 office' }]);
  s = answer(S, s, 'com_provider', 'private');
  // a private contractor runs no kerbside service
  const bad = S.wsuSetFields(s, [{ field: 'com_method', value: 'kerbside_shared' }], CTX, NOW);
  assert.equal(bad.errors.length, 1);
  assert.deepEqual(S.wsuOptions(S.WSU_FIELD.com_method, s.values, CTX).map(o => o.value), ['bulk', 'self_haul']);
  s = answer(S, s, 'com_method', 'private shared');
  st = S.getSetupState(s, CTX);
  assert.ok(st.missing.includes('contractor'));
  s = answerAll(S, s, [['contractor', 'Cleanaway'], ['chute_type', 'twin']]);
  st = S.getSetupState(s, CTX);
  assert.ok(st.missing.includes('collection_street'), 'residential is still council bulk: street needed');
  s = answer(S, s, 'res_method', 'self_haul');
  s = answer(S, s, 'res_provider', 'private');
  st = S.getSetupState(s, CTX);
  assert.equal(st.isComplete, true, JSON.stringify(st));
  assert.ok(!st.applies.includes('collection_street'));
});

test('council options follow the state; a value that stops fitting is asked again', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  s = answerAll(S, s, [['state', 'VIC'], ['council', 'Whittlesea']]);
  assert.equal(s.values.council, 'City of Whittlesea', 'loose answer mapped to the list');
  s = answer(S, s, 'state', 'NSW');
  const st = S.getSetupState(s, CTX);
  assert.ok(st.errors.some(e => e.field === 'council'));
  assert.ok(st.missing.includes('council'));
  // a state with no list keeps the council as said
  s = answer(S, s, 'state', 'TAS');
  s = answer(S, s, 'council', 'Hobart City Council');
  assert.equal(s.values.council, 'Hobart City Council');
});

test('council with requirements: the lookup serves its own, else the state fallback, stated', async () => {
  const S = await setup();
  const rows = [
    { council_key: 'whittlesea', council_name: 'City of Whittlesea', doc_slot: 'main', version: 1, created_at: '2026-05-01',
      requirements: [{ clause: 'cl 4.2', category: 'storage', applies_to: 'residential', requirement: 'Bin room within 10 m of the lift', quantitative: { value: 10, unit: 'm' } },
                     { clause: 'Checklist 1', checklist: true, requirement: 'Tick box' }] },
    { council_key: 'state:VIC', council_name: 'VIC — state guidelines', doc_slot: 'main', version: 1, created_at: '2026-04-01',
      requirements: [{ clause: 'SV 2', category: 'collection', requirement: 'FOGO service for 10 or more dwellings' }] },
  ];
  const own = S.wsuCouncilRequirements(rows, 'Whittlesea', 'VIC');
  assert.equal(own.scope, 'council');
  assert.equal(own.items.length, 1, 'checklists are not requirements');
  assert.equal(own.items[0].value, 10);
  const fb = S.wsuCouncilRequirements(rows, 'City of Melbourne', 'VIC');
  assert.equal(fb.scope, 'state');
  assert.match(fb.note, /State fallback/);
  assert.equal(S.wsuCouncilRequirements(rows, 'Randwick', 'NSW').scope, 'none');
});

// ── 3. the rules a session cannot get round ───────────────────────────────
test('numbers, lists and inferred answers wait for a read-back; prefilled values wait for confirmation', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX, prefill: { address: '1 Test St', has_residential: true, apt_1br: 84, levels: 'nine' } });
  assert.equal(s.field_status.address.s, 'prefilled');
  assert.ok(!('levels' in s.values), 'an invalid prefill is dropped, never stored half-right');
  let r = S.wsuSetFields(s, [{ field: 'job_no', value: 'PW1' }, { field: 'apt_2br', value: '12' }, { field: 'res_provider', value: 'council does it', inferred: true }], CTX, NOW);
  assert.deepEqual(r.errors, []);
  s = r.session;
  assert.equal(s.values.res_provider, 'council', 'a loose answer maps onto the option');
  assert.equal(s.field_status.res_provider.needsConfirm, true, 'and is read back');
  assert.equal(s.field_status.job_no.needsConfirm, undefined, 'plain text: no read-back');
  assert.equal(s.field_status.apt_2br.needsConfirm, true);
  const st = S.getSetupState(s, CTX);
  assert.ok(st.to_confirm.includes('address') && st.to_confirm.includes('apt_2br'));
  assert.ok(st.confirm_batch.length <= 4);
  assert.ok(S.wsuConfirm(s, ['job_no'], NOW).errors.length, 'nothing to confirm on a settled field');
});

test('TBC settles a required field; skipping one is refused; finish refuses until complete', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  const skip = S.wsuSetFields(s, [{ field: 'job_no', status: 'skipped' }], CTX, NOW);
  assert.match(skip.errors[0].error, /TBC/);
  assert.equal(S.wsuSetFields(s, [{ field: 'client', status: 'skipped' }], CTX, NOW).errors.length, 0);
  s = S.wsuSetFields(s, [{ field: 'job_no', status: 'tbc' }], CTX, NOW).session;
  assert.ok(!S.getSetupState(s, CTX).missing.includes('job_no'));
  assert.equal(S.wsuFinish(s, CTX, NOW).ok, false);
  s = answerAll(S, s, [...COMMON.filter(([k]) => k !== 'job_no'), ['has_residential', false], ['has_commercial', true],
    ['com', [{ use: 'office', value: 300 }]], ['com_provider', 'council'], ['com_method', 'bulk'], ['collection_street', 'High St']]);
  const fin = S.wsuFinish(s, CTX, NOW);
  assert.equal(fin.ok, true);
  assert.equal(fin.session.status, 'complete');
  assert.deepEqual(fin.summary.tbc, ['Job number']);
});

test('neither dwellings nor tenancies, or residential with zero dwellings, is an error — never complete', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  s = answerAll(S, s, [...COMMON, ['has_residential', false], ['has_commercial', false]]);
  assert.equal(S.getSetupState(s, CTX).isComplete, false);
  s = answerAll(S, s, [['has_residential', true], ['apt_1br', 0], ['apt_2br', 0], ['apt_3br', 0], ['townhouses', 0]]);
  assert.ok(S.getSetupState(s, CTX).errors.some(e => /zero/.test(e.error)));
  assert.equal(S.wsuSetFields(s, [{ field: 'apt_1br', value: 99999 }], CTX, NOW).errors.length, 1, 'outside the sensible range');
});

test('go back re-opens the named field, or the last one answered', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  s = S.wsuSetFields(s, [{ field: 'job_no', value: 'PW1' }], CTX, NOW).session;
  s = S.wsuSetFields(s, [{ field: 'address', value: '1 Test St' }], CTX, NOW + 1).session;
  let r = S.wsuGoBack(s, null, NOW + 2);
  assert.equal(r.field, 'address');
  assert.equal(r.previous, '1 Test St');
  assert.equal(S.getSetupState(r.session, CTX).next_field.key, 'address');
  r = S.wsuGoBack(r.session, 'job_no', NOW + 3);
  assert.equal(r.field, 'job_no');
});

// ── 4. the agent turn, with a scripted model ──────────────────────────────
test('one turn: tools write through the server rules, the state rides the message, finish only when complete', async () => {
  const S = await setup(); const A = await agent();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  const seen = [];
  const script = [
    { content: [{ type: 'tool_use', id: 't1', name: 'set_fields', input: { writes: [{ field: 'apt_1br', value: 84, status: 'answered' }] } }] },
    { content: [{ type: 'tool_use', id: 't2', name: 'finish_setup', input: {} }] },
    { content: [{ type: 'text', text: '**84** one-bedroom apartments, correct? That is 84 m² each.' }], usage: { input_tokens: 10, output_tokens: 5 } },
  ];
  const model = async req => { seen.push(JSON.parse(JSON.stringify(req))); return script.shift(); };
  const t = await A.wsuAgentTurn(s, '84 one-beds', { ctx: CTX, llm: model, now: NOW });
  assert.match(seen[0].messages[0].content, /<setup_state>/);
  assert.equal(seen[0].tools.length, 7);
  assert.deepEqual(t.fields_changed, ['apt_1br']);
  assert.equal(t.session.field_status.apt_1br.needsConfirm, true);
  assert.equal(t.finished, null, 'finish_setup refused: setup incomplete');
  const fin = JSON.parse(seen[2].messages[seen[2].messages.length - 1].content[0].content);
  assert.equal(fin.ok, false);
  assert.equal(t.speech, '84 one-bedroom apartments, correct? That is 84 square metres each.');
  assert.equal(t.session.transcript.length, 2);
  assert.equal(t.session.usage.turns, 1);
});

test('history alternates roles and starts with the user', async () => {
  const A = await agent();
  const m = A.wsuHistoryMessages([{ role: 'assistant', text: 'hi' }, { role: 'user', text: 'a' }, { role: 'user', kind: 'form', text: '[form] x' }, { role: 'assistant', text: 'b' }]);
  assert.deepEqual(m, [{ role: 'user', content: 'a\n[form] x' }, { role: 'assistant', content: 'b' }]);
});

test('the model adapter: Anthropic today, Bedrock refuses until built, model id from env', async () => {
  const L = await llm();
  const cfg = L.llmConfig({ ANTHROPIC_API_KEY: 'k', WMP_VOICE_MODEL_ID: 'claude-sonnet-4-6' });
  assert.equal(cfg.provider, 'anthropic');
  assert.equal(cfg.model, 'claude-sonnet-4-6');
  assert.equal(L.llmConfig({}).model, L.LLM_DEFAULT_MODEL);
  let sent;
  const r = await L.llmTurn({ system: 's', messages: [], tools: [] }, cfg, async (url, init) => { sent = { url, body: JSON.parse(init.body), h: init.headers };
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }) }; });
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.body.model, 'claude-sonnet-4-6');
  assert.equal(r.content[0].text, 'ok');
  await assert.rejects(L.llmTurn({}, L.llmConfig({ WMP_VOICE_PROVIDER: 'bedrock' })), /not built yet/);
});

// ── 5. the browser's mappers ──────────────────────────────────────────────
const client = new Function(extractBlock(/^const WVS_DRAFT_POINT_DEFAULT = /).text + '\n' +
  ['wvsPrefillFromProject', 'wvsApplyPlan', 'wvsWmpPatch', 'wvsStatusChip', 'wvsBarText']
  .map(n => extractBlock(new RegExp('^function ' + n + '\\(')).text).join('\n') +
  ';return { wvsPrefillFromProject, wvsApplyPlan, wvsWmpPatch, wvsStatusChip, wvsBarText, WVS_DRAFT_POINT_DEFAULT };')();

test('prefill sends recorded facts only — never a default', async () => {
  const S = await setup();
  const p = { projId: 'xxxPW', levels: '9', address: 'x' };
  const s = { address: '12 Plenty Rd', state: 'VIC', council: 'City of Whittlesea', apt_1br: 20, apt_2br: 50, apt_3br: 14, townhouses: 0, com: [],
    bin_rooms: [{ kind: 'res', method: { r: null, c: null }, chute: { on: false, type: 'SINGLE' }, allow: { HARD: { on: true, m2: null }, EWASTE: { on: false } } }] };
  const pre = client.wvsPrefillFromProject(p, s, null);
  assert.ok(!('job_no' in pre), 'the template placeholder is not a job number');
  assert.equal(pre.levels, 9);
  assert.equal(pre.has_residential, true);
  assert.equal(pre.has_commercial, false);
  assert.ok(!('chute' in pre) && !('res_method' in pre) && !('allow_ewaste' in pre), 'off-by-default is not a fact');
  assert.equal(pre.allow_hard, true);
  // every key it sends is a schema field
  for (const k of Object.keys(pre)) assert.ok(S.WSU_FIELD[k], k);
});

test('a full mixed-use setup by typing lands in the project, calculator rooms and generator draft', async () => {
  const S = await setup();
  let s = S.wsuNewSession({ projectId: 'p1', context: CTX });
  s = answerAll(S, s, [...COMMON, ['has_residential', true], ['has_commercial', true], ['levels', 9],
    ['apt_1br', 20], ['apt_2br', 50], ['apt_3br', 14], ['townhouses', 0],
    ['com', [{ use: 'cafe', value: 120 }]], ['res_provider', 'council'], ['res_method', 'bulk'],
    ['com_provider', 'private'], ['com_method', 'bulk'], ['contractor', 'Cleanaway'],
    ['collection_street', 'Plenty Road'], ['chute', true], ['chute_type', 'TWIN'], ['ramp_grade', 8], ['client', 'Acme Dev']]);
  const st = S.getSetupState(s, CTX);
  assert.equal(st.isComplete, true, JSON.stringify(st));
  // no project calculator rooms yet → built in the calculator's own shape
  const plan = client.wvsApplyPlan(s.values, { summary: {} });
  assert.deepEqual(plan.project, { projId: 'PW2611', levels: 9, client: 'Acme Dev' });
  assert.equal(plan.summary.council, 'City of Whittlesea');
  assert.equal(plan.summary.apt_2br, 50);
  const [r1, r2] = plan.summary.bin_rooms;
  assert.deepEqual([r1.kind, r1.method, r1.chute, r1.allow.HARD.on, r1.allow.EWASTE.on], ['res', { r: 'bulk', c: null }, { on: true, type: 'TWIN' }, true, false]);
  assert.deepEqual([r2.kind, r2.method.c, r2.com], ['com', 'bulk', [{ use: 'cafe', value: 120, days: 0 }]]);
  // existing rooms keep what the setup did not ask about
  const kept = client.wvsApplyPlan(s.values, { summary: { bin_rooms: [{ id: 'R7', kind: 'res', alloc: { apt_1br: 3 }, ov: { n: { 'r|GW': 4 } }, chute: { on: false, type: 'SINGLE', ffh_mm: 3200 } }] } });
  assert.equal(kept.summary.bin_rooms[0].id, 'R7');
  assert.deepEqual(kept.summary.bin_rooms[0].ov, { n: { 'r|GW': 4 } });
  assert.deepEqual(kept.summary.bin_rooms[0].chute, { on: true, type: 'TWIN', ffh_mm: 3200 });
  // the generator draft
  const d = client.wvsWmpPatch({ projId: 'xxxPW', contractors: [{ type: 'Bin washing', company: 'Oz' }],
    rooms: [{ kind: 'res', location: '', collection: { provider: 'council' } }, { kind: 'com', collection: { provider: 'council' } }] }, s.values);
  assert.equal(d.projId, 'PW2611');
  assert.equal(d.rooms[0].location, 'Basement level 1');
  assert.equal(d.rooms[1].collection.provider, 'private contractor');
  assert.equal(d.rooms[0].collection.street, 'Plenty Road');
  assert.equal(d.rooms[1].collection.rampGrade, 8);
  assert.equal(d.contractors[0].company, 'Cleanaway');
  assert.equal(d.contractors[1].company, 'Oz');
});

test('a TBC field writes nothing', async () => {
  const plan = client.wvsApplyPlan({ has_residential: true, apt_1br: 4 }, { summary: {} });
  assert.ok(!('address' in plan.summary) && !('projId' in plan.project));
  const d = client.wvsWmpPatch({ rooms: [{ kind: 'res', location: 'L1', collection: { point: 'kerb' } }] }, {});
  assert.equal(d.rooms[0].location, 'L1');
  assert.equal(d.rooms[0].collection.point, 'kerb');
  assert.equal(client.wvsStatusChip({ s: 'tbc' }, true).t, 'TBC');
  assert.equal(client.wvsStatusChip(null, true).t, 'missing');
});

test('a partly written WMP: the setup starts from it and only what it changes lands back', async () => {
  // the generator's filler is the same words wmpgDefaultData writes
  assert.ok(extractBlock(/^function wmpgDefaultData\(/).text.includes(`'${client.WVS_DRAFT_POINT_DEFAULT}'`));
  const draft = { projId: 'PW3001', daRef: 'DA/12', client: 'Acme', tokens: { travel_path: 'via the lift' },
    contractors: [{ type: 'Waste collection', company: 'Veolia' }],
    rooms: [{ kind: 'res', location: 'Basement 1', collection: { provider: 'council', point: client.WVS_DRAFT_POINT_DEFAULT, street: 'High St' } },
            { kind: 'res', location: 'Ground', collection: { provider: 'council', point: 'Laneway bay', street: 'Back Lane' } }] };
  const pre = client.wvsPrefillFromProject({ projId: '' }, { apt_1br: 10, apt_2br: 0, apt_3br: 0, townhouses: 0 }, draft);
  assert.equal(pre.job_no, 'PW3001', 'a Project ID typed in the generator is offered');
  assert.equal(pre.da_ref, 'DA/12');
  assert.equal(pre.room_location, 'Basement 1');
  assert.equal(pre.collection_street, 'High St');
  assert.equal(pre.travel_path, 'via the lift');
  assert.equal(pre.contractor, 'Veolia');
  assert.ok(!('collection_point' in pre), 'the generator\'s filler is not an answer');
  // confirmed as is, plus a collection point the setup asked for
  const values = { ...pre, collection_point: 'Kerb on High St' };
  const d = client.wvsWmpPatch(draft, values, pre);
  assert.equal(d.rooms[1].collection.street, 'Back Lane', 'room 2 keeps its own street — the unchanged answer is not spread');
  assert.equal(d.rooms[1].location, 'Ground');
  assert.equal(d.rooms[0].collection.point, 'Kerb on High St', 'a new answer lands');
  assert.equal(d.rooms[1].collection.point, 'Kerb on High St');
  // a changed answer lands everywhere it applies
  const d2 = client.wvsWmpPatch(draft, { ...pre, collection_street: 'Main Rd' }, pre);
  assert.deepEqual(d2.rooms.map(r => r.collection.street), ['Main Rd', 'Main Rd']);
  // no prefill given → the old behaviour, every answer written
  assert.equal(client.wvsWmpPatch(draft, values).rooms[1].collection.street, 'High St');
});

test('phone: the conversation is the screen, the inputs sit behind a bar', () => {
  const b = client.wvsBarText({ progress: { done: 3, required: 12 }, to_confirm: ['a', 'b'], next_field: { key: 'council' } }, [{ key: 'council', label: 'Council' }]);
  assert.deepEqual(b, { line: 'Inputs 3/12 · 2 to confirm · next: Council', pct: 25 });
  assert.match(client.wvsBarText({ progress: { done: 12, required: 12 }, isComplete: true }, []).line, /ready to generate/);
  const modal = extractBlock(/^function wvsEnsureModal\(/).text;
  assert.match(modal, /@media \(max-width:760px\)/);
  assert.match(modal, /id="wvs-bar"/);
  assert.match(modal, /wvs-sheet-open \.wvs-side/);
  assert.match(modal, /font-size:16px/, 'inputs at 16px so a phone does not zoom on focus');
  assert.match(extractBlock(/^function wvsSheet\(/).text, /classList\.toggle\('wvs-sheet-open'/);
});

test('voice: browser ears and mouth, Claude unchanged, swappable later', () => {
  const pick = new Function(extractBlock(/^function wvsVoicePick\(/).text + ';return wvsVoicePick;')();
  const chunks = new Function(extractBlock(/^function wvsSpeechChunks\(/).text + ';return wvsSpeechChunks;')();
  const V = (name, lang, localService) => ({ name, lang, localService: !!localService });
  // Australian first, a natural voice within it; then British; then any English
  assert.equal(pick([V('Alex', 'en-US'), V('Karen', 'en-AU', true), V('Natasha Online (Natural)', 'en-AU')]).name, 'Natasha Online (Natural)');
  assert.equal(pick([V('Alex', 'en-US'), V('Daniel', 'en_GB')]).name, 'Daniel');
  assert.equal(pick([V('Alex', 'en-US'), V('Thomas', 'fr-FR')]).name, 'Alex');
  assert.equal(pick([V('Thomas', 'fr-FR')]), null);
  assert.equal(pick([]), null);
  // long replies are read whole, in pieces, nothing dropped
  const long = 'I have 84 apartments from the plans. ' + 'Is the bin room on basement level one, next to the loading dock, with a ramp to the street? '.repeat(4);
  const parts = chunks(long, 120);
  assert.ok(parts.every(x => x.length <= 120), JSON.stringify(parts));
  assert.equal(parts.join(' '), long.trim().replace(/\s+/g, ' '));
  assert.deepEqual(chunks(''), []);
  assert.deepEqual(chunks('Short one.'), ['Short one.']);
  // wiring: a spoken turn is the same typed turn to the server
  const send = extractBlock(/^async function wvsSend\(/).text;
  assert.match(send, /action: 'turn', session_id: WVS\.session\.id, text \}/);
  assert.match(send, /j\.speech/, 'reads the server\'s speech text aloud');
  assert.match(send, /wvsMuted\(\)/);
  assert.match(extractBlock(/^function wvsEarsBrowser\(/).text, /'en-AU'/);
  assert.match(extractBlock(/^async function wvsClose\(/).text, /wvsVoiceStop\(\)/, 'closing stops the mic and the voice');
  assert.match(extractBlock(/^function wvsEnsureModal\(/).text, /id="wvs-mic"/);
  // only the two adapters know about the browser's speech APIs
  const other = SOURCE.split('\n').filter(l => /SpeechRecognition|speechSynthesis|SpeechSynthesisUtterance/.test(l));
  const allowed = extractBlock(/^function wvsEarsBrowser\(/).text + extractBlock(/^function wvsMouthBrowser\(/).text;
  for (const l of other) assert.ok(allowed.includes(l) || !/wvs/i.test(l) && !/WVS/.test(l), 'speech API outside the adapters: ' + l.trim());
});

// ── 6. the gate is on the server ──────────────────────────────────────────
test('staff only on the server: the function checks is_staff, the SQL gates every table', () => {
  const fn = fs.readFileSync(path.join(FN, 'index.ts'), 'utf8');
  assert.match(fn, /is_staff === true/);
  assert.ok(!/\/@prowaste|prowaste\\\.au\$/.test(fn), 'never the email domain alone');
  assert.match(fn, /wp_voice_allow/);
  assert.ok(!/SERVICE_ROLE/.test(fn), 'runs as the caller, so RLS applies');
  const sql = fs.readFileSync(path.join(ROOT, 'sql', '2026-12-11-wmp-voice-setup.sql'), 'utf8');
  for (const t of ['wmp_setup_sessions', 'app_flags', 'wmp_voice_usage']) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`), t);
    assert.match(sql, new RegExp(`grant [a-z, ]+ on public\\.${t} to`), `${t}: GRANTs as well as RLS`);
  }
  assert.match(sql, /'wmp_voice_setup'/);
  // the button follows the server's rule, not wmpgIsStaff's domain shortcut
  assert.match(extractBlock(/^function wvsIsStaff\(/).text, /is_staff === true/);
  assert.ok(!/prowaste/.test(extractBlock(/^function wvsIsStaff\(/).text));
  assert.match(SOURCE, /id="btn-wmp-setup"[^>]*style="display:none;/);
});
