// ── WMP setup assistant: schema + completeness engine (pure) ───────────────
// Shared by the voice-agent edge function and the Node tests, the way
// publish-rates/rates.mjs is: one copy, imported by both.
//
// The checklist lives HERE, in code, not in the prompt. Claude asks the
// questions; getSetupState decides what is still missing, so a session cannot
// finish with gaps. Every field maps onto an input the WMP generator or the
// bin calculator already reads (index.html: wvsApplyPlan / wvsWmpPatch) —
// there is no parallel data model. The schema is plain data (no functions),
// so the server can send it to the browser for the setup pane.
//
// Conditions (`when`) are a tiny declarative language:
//   { f: 'field', eq: v } · { f, ne: v } · { f, in: [..] } · { f, truthy: true }
//   { all: [cond, …] } · { any: [cond, …] }
// A field applies when its `when` holds (no `when` = always); a required
// field that applies must be answered, confirmed or marked TBC.

export const WSU_SCHEMA_VERSION = '2026-12-11.1';

export const WSU_SECTIONS = [
  { id: 'project',     label: 'Project and council' },
  { id: 'mix',         label: 'Development mix' },
  { id: 'residential', label: 'Residential' },
  { id: 'commercial',  label: 'Commercial' },
  { id: 'collection',  label: 'Collection' },
  { id: 'binroom',     label: 'Bin room and access' },
  { id: 'special',     label: 'Special streams' },
  { id: 'notes',       label: 'Notes' },
];

export const WSU_STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT'];

// The bin calculator's COLLECT_METHODS (index.html), ids and labels as they are.
export const WSU_METHODS = [
  { value: 'kerbside_individual', label: 'Kerbside, individual bins', spoken: 'kerbside with individual bins' },
  { value: 'kerbside_shared',     label: 'Kerbside, shared bins',     spoken: 'kerbside with shared bins' },
  { value: 'bulk',                label: 'Bulk bin collection point', spoken: 'a bulk bin collection point on site' },
  { value: 'self_haul',           label: 'Private shared bin collection', spoken: 'a private shared bin collection' },
];
// A private contractor never runs a council kerbside service.
const PRIVATE_METHODS = ['bulk', 'self_haul'];

// The calculator's CHUTE_SPECS keys.
export const WSU_CHUTES = [
  { value: 'SINGLE', label: 'Single chute' },
  { value: 'TWIN',   label: 'Twin (dual) chute' },
  { value: 'TRIPLE', label: 'Triple chute' },
];

const PROVIDERS = [
  { value: 'council', label: 'Council' },
  { value: 'private', label: 'Private contractor' },
];

const RES = { f: 'has_residential', eq: true };
const COM = { f: 'has_commercial', eq: true };
const DWELL = { min: 0, max: 5000, integer: true };

export const WSU_FIELDS = [
  // Project and council
  { key: 'job_no', section: 'project', label: 'Job number', type: 'text', required: true,
    validate: { pattern: '^(?!xxxPW$).+', message: 'Give the real PWC job number, not the template placeholder.' },
    prompt: "What's the PWC job number?", maps: 'p.projId → WMP Project ID' },
  { key: 'address', section: 'project', label: 'Site address', type: 'text', required: true,
    prompt: "What's the site address?", maps: 'summary.address' },
  { key: 'state', section: 'project', label: 'State', type: 'enum', required: true,
    options: WSU_STATES.map(s => ({ value: s, label: s })),
    prompt: 'Which state is the site in?', maps: 'summary.state' },
  { key: 'council', section: 'project', label: 'Council', type: 'enum', required: true, optionsFrom: 'councils',
    prompt: 'Which council is the site in?', help: 'Options come from the published council list for the state.', maps: 'summary.council' },
  { key: 'client', section: 'project', label: 'Client', type: 'text', required: false,
    prompt: 'Who is the client?', maps: 'WMP client' },
  { key: 'da_ref', section: 'project', label: 'DA reference', type: 'text', required: false,
    prompt: 'Is there a DA reference number yet?', maps: 'summary.daRef' },

  // Development mix
  { key: 'has_residential', section: 'mix', label: 'Residential dwellings', type: 'boolean', required: true,
    prompt: 'Does the development have any dwellings?', maps: 'which sections apply' },
  { key: 'has_commercial', section: 'mix', label: 'Commercial tenancies', type: 'boolean', required: true,
    prompt: 'Are there any commercial tenancies?', maps: 'which sections apply' },
  { key: 'levels', section: 'mix', label: 'Levels', type: 'number', required: false,
    validate: { min: 1, max: 120, integer: true }, unit: 'levels',
    prompt: 'How many levels is the building?', maps: 'p.levels' },

  // Residential
  { key: 'apt_1br', section: 'residential', label: '1-bed apartments', type: 'number', required: true, when: RES,
    validate: DWELL, unit: 'dwellings', prompt: 'How many one-bedroom apartments?', maps: 'summary.apt_1br' },
  { key: 'apt_2br', section: 'residential', label: '2-bed apartments', type: 'number', required: true, when: RES,
    validate: DWELL, unit: 'dwellings', prompt: 'How many two-bedroom apartments?', maps: 'summary.apt_2br' },
  { key: 'apt_3br', section: 'residential', label: '3-bed+ apartments', type: 'number', required: true, when: RES,
    validate: DWELL, unit: 'dwellings', prompt: 'How many three-bedroom or larger apartments?', maps: 'summary.apt_3br' },
  { key: 'townhouses', section: 'residential', label: 'Townhouses', type: 'number', required: true, when: RES,
    validate: DWELL, unit: 'dwellings', prompt: 'How many townhouses?', maps: 'summary.townhouses' },

  // Commercial
  { key: 'com', section: 'commercial', label: 'Commercial uses', type: 'list', required: true, when: COM,
    item: { use: 'enum:uses', value: 'number', days: 'number?', label: 'text?' },
    prompt: 'What are the commercial uses, and the floor area or count for each?',
    help: 'One row per use: the use, its measure (usually square metres), and days open a week if not the usual.',
    maps: 'summary.com' },

  // Collection
  { key: 'res_provider', section: 'collection', label: 'Residential collection by', type: 'enum', required: true, when: RES,
    options: PROVIDERS, prompt: 'Is residential waste collected by council or a private contractor?', maps: 'WMP room collection.provider' },
  { key: 'res_method', section: 'collection', label: 'Residential collection method', type: 'enum', required: true, when: RES,
    options: WSU_METHODS, optionsFilter: 'res_provider',
    prompt: 'How are the residential bins collected?', maps: 'bin_rooms[].method.r' },
  { key: 'com_provider', section: 'collection', label: 'Commercial collection by', type: 'enum', required: true, when: COM,
    options: PROVIDERS, prompt: 'Is commercial waste collected by council or a private contractor?', maps: 'WMP room collection.provider' },
  { key: 'com_method', section: 'collection', label: 'Commercial collection method', type: 'enum', required: true, when: COM,
    options: WSU_METHODS, optionsFilter: 'com_provider',
    prompt: 'How are the commercial bins collected?', maps: 'bin_rooms[].method.c' },
  { key: 'contractor', section: 'collection', label: 'Private contractor', type: 'text', required: true,
    when: { any: [{ all: [RES, { f: 'res_provider', eq: 'private' }] }, { all: [COM, { f: 'com_provider', eq: 'private' }] }] },
    prompt: 'Which private contractor collects?', maps: 'WMP contractors' },

  // Bin room and access
  { key: 'room_location', section: 'binroom', label: 'Bin room location', type: 'text', required: true,
    prompt: 'Where is the main bin room, for example basement level one?', maps: 'WMP room location' },
  { key: 'collection_point', section: 'binroom', label: 'Collection point', type: 'text', required: true,
    prompt: 'Where are the bins collected from?', maps: 'WMP room collection.point' },
  { key: 'collection_street', section: 'binroom', label: 'Collection street', type: 'text', required: true,
    when: { any: [{ all: [RES, { f: 'res_method', ne: 'self_haul' }] }, { all: [COM, { f: 'com_method', ne: 'self_haul' }] }] },
    prompt: 'Which street does the collection vehicle use?', maps: 'WMP room collection.street' },
  { key: 'ramp_grade', section: 'binroom', label: 'Ramp gradient', type: 'number', required: false,
    validate: { min: 0, max: 33 }, unit: 'percent',
    prompt: 'Is there a ramp on the bin route? If so, what gradient in percent?', maps: 'WMP room collection.rampGrade' },
  { key: 'travel_path', section: 'binroom', label: 'Bin travel path', type: 'text', required: false,
    prompt: 'How do the bins get from the bin room to the collection point?', maps: 'WMP token travel_path' },
  { key: 'chute', section: 'binroom', label: 'Waste chute', type: 'boolean', required: true, when: RES,
    prompt: 'Is there a waste chute?', maps: 'bin_rooms[].chute.on' },
  { key: 'chute_type', section: 'binroom', label: 'Chute type', type: 'enum', required: true,
    when: { all: [RES, { f: 'chute', eq: true }] }, options: WSU_CHUTES,
    prompt: 'Single, twin or triple chute?', maps: 'bin_rooms[].chute.type' },

  // Special streams (the calculator's Additional storage allowances)
  { key: 'allow_hard', section: 'special', label: 'Hard waste storage', type: 'boolean', required: true,
    prompt: 'Does the development need a hard waste storage area?', maps: 'bin_rooms[].allow.HARD' },
  { key: 'allow_ewaste', section: 'special', label: 'E-waste storage', type: 'boolean', required: true,
    prompt: 'Is an e-waste storage area needed?', maps: 'bin_rooms[].allow.EWASTE' },
  { key: 'allow_textile', section: 'special', label: 'Textiles storage', type: 'boolean', required: true,
    prompt: 'And a textiles or charity bin area?', maps: 'bin_rooms[].allow.TEXTILE' },

  // Notes
  { key: 'notes', section: 'notes', label: 'Notes', type: 'text', required: false,
    prompt: 'Anything else I should note for the reviewer?', maps: 'kept with the setup' },
];

export const WSU_FIELD = Object.fromEntries(WSU_FIELDS.map(f => [f.key, f]));
export const WSU_STATUSES = ['prefilled', 'confirmed', 'answered', 'tbc', 'skipped'];

// ── conditions ────────────────────────────────────────────────────────────
export function wsuCond(c, values) {
  if (!c) return true;
  if (Array.isArray(c.all)) return c.all.every(x => wsuCond(x, values));
  if (Array.isArray(c.any)) return c.any.some(x => wsuCond(x, values));
  const v = (values || {})[c.f];
  if ('eq' in c) return v === c.eq;
  if ('ne' in c) return v !== undefined && v !== null && v !== '' && v !== c.ne;
  if ('in' in c) return (c.in || []).includes(v);
  if (c.truthy) return !!v;
  return true;
}
export function wsuApplies(field, values) { return wsuCond(field.when, values); }
export function wsuRequired(field, values) { return !!field.required && wsuApplies(field, values); }

// ── options ───────────────────────────────────────────────────────────────
// ctx: { councils: { NSW: [{value,label}] }, uses: [{code,label,metric}] }
export function wsuOptions(field, values, ctx) {
  if (!field || field.type !== 'enum') return null;
  if (field.optionsFrom === 'councils') {
    const st = (values || {}).state;
    const list = (ctx && ctx.councils && st && ctx.councils[st]) || [];
    return list.map(c => ({ value: String(c.label || c.value), label: String(c.label || c.value) }));
  }
  let opts = field.options || [];
  if (field.optionsFilter) {
    const prov = (values || {})[field.optionsFilter];
    if (prov === 'private') opts = opts.filter(o => PRIVATE_METHODS.includes(o.value));
  }
  return opts;
}

const norm = s => String(s == null ? '' : s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

// The option a loose answer names, or null. Exact value or label first, then
// a unique label/spoken containment; an ambiguous answer is null (ask again).
export function wsuMatchOption(opts, answer) {
  const a = norm(answer);
  if (!a || !opts) return null;
  const exact = opts.find(o => norm(o.value) === a || norm(o.label) === a || (o.spoken && norm(o.spoken) === a));
  if (exact) return exact.value;
  const hits = opts.filter(o => [o.label, o.spoken, o.value].filter(Boolean).some(t => norm(t).includes(a) || a.includes(norm(t))));
  return hits.length === 1 ? hits[0].value : null;
}

// ── validation + normalisation ────────────────────────────────────────────
// Returns { ok: true, value } with the stored form, or { ok: false, error }.
export function wsuNormalise(field, raw, values, ctx) {
  if (!field) return { ok: false, error: 'Unknown field.' };
  const v = field.validate || {};
  switch (field.type) {
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/[, ]/g, '').replace(/%$/, ''));
      if (raw === '' || raw == null || !isFinite(n)) return { ok: false, error: `${field.label} needs a number.` };
      if (v.integer && !Number.isInteger(n)) return { ok: false, error: `${field.label} must be a whole number.` };
      if (v.min != null && n < v.min) return { ok: false, error: `${field.label} can't be below ${v.min}.` };
      if (v.max != null && n > v.max) return { ok: false, error: `${field.label} of ${n} is outside the sensible range (up to ${v.max}). Check it.` };
      return { ok: true, value: n };
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return { ok: true, value: raw };
      const a = norm(raw);
      if (['yes', 'y', 'true', 'yep', 'yeah', 'correct'].includes(a)) return { ok: true, value: true };
      if (['no', 'n', 'false', 'nope', 'none'].includes(a)) return { ok: true, value: false };
      return { ok: false, error: `${field.label} needs a yes or no.` };
    }
    case 'enum': {
      const opts = wsuOptions(field, values, ctx) || [];
      // A council not on the published list is kept as said (the project
      // page does the same) — the list can lag a new council.
      if (field.optionsFrom === 'councils' && !opts.length) {
        const s = String(raw ?? '').trim();
        return s ? { ok: true, value: s } : { ok: false, error: 'Council needs a name.' };
      }
      const hit = wsuMatchOption(opts, raw);
      if (!hit) return { ok: false, error: `"${raw}" isn't one of the options for ${field.label}: ${opts.map(o => o.label).join(', ')}.` };
      return { ok: true, value: hit };
    }
    case 'list': {
      if (!Array.isArray(raw) || !raw.length) return { ok: false, error: `${field.label} needs at least one row.` };
      const uses = (ctx && ctx.uses) || [];
      const useOpts = uses.map(u => ({ value: u.code, label: u.label }));
      const out = [];
      for (const [i, r] of raw.entries()) {
        const use = useOpts.length ? wsuMatchOption(useOpts, r && (r.use || r.label)) : (r && r.use);
        if (!use) return { ok: false, error: `Row ${i + 1}: "${r && (r.use || r.label)}" isn't a known commercial use. Ask which use it is.` };
        const value = Number(r.value);
        if (!isFinite(value) || value <= 0) return { ok: false, error: `Row ${i + 1}: ${use} needs its floor area or count.` };
        const days = r.days == null || r.days === '' ? 0 : Number(r.days);
        if (!isFinite(days) || days < 0 || days > 7) return { ok: false, error: `Row ${i + 1}: days a week must be 0 to 7.` };
        const row = { use, value, days };
        if (r.label && String(r.label).trim()) row.label = String(r.label).trim();
        out.push(row);
      }
      return { ok: true, value: out };
    }
    default: {
      const s = String(raw ?? '').trim();
      if (!s) return { ok: false, error: `${field.label} is empty.` };
      if (v.pattern && !new RegExp(v.pattern, 'i').test(s)) return { ok: false, error: v.message || `${field.label} doesn't look right.` };
      return { ok: true, value: s };
    }
  }
}

// ── session helpers ───────────────────────────────────────────────────────
export function wsuNewSession({ projectId, userId, prefill, context } = {}, now = Date.now()) {
  const s = { project_id: projectId || null, user_id: userId || null, schema_version: WSU_SCHEMA_VERSION,
    values: {}, field_status: {}, transcript: [], status: 'active',
    usage: { audio_seconds: 0, tokens_in: 0, tokens_out: 0, tts_chars: 0, turns: 0 }, context: context || {} };
  return wsuPrefill(s, prefill || {}, now).session;
}

// Prefill from plans / the project: valid values land as 'prefilled' (read
// back before they count); an invalid one is dropped and reported, never
// stored half-right. Never overwrites a field a person already gave.
export function wsuPrefill(session, prefill, now = Date.now()) {
  const s = wsuClone(session);
  const dropped = [];
  for (const f of WSU_FIELDS) {
    if (!(f.key in (prefill || {}))) continue;
    const st = s.field_status[f.key];
    if (st && st.s !== 'prefilled') continue;
    const r = wsuNormalise(f, prefill[f.key], { ...s.values, ...prefill }, s.context);
    if (!r.ok) { dropped.push({ field: f.key, error: r.error }); continue; }
    s.values[f.key] = r.value;
    s.field_status[f.key] = { s: 'prefilled', at: now };
  }
  return { session: s, dropped };
}

export function wsuClone(s) { return JSON.parse(JSON.stringify(s || {})); }

// Settled = counts toward completion.
function settled(st) {
  if (!st) return false;
  if (st.s === 'tbc' || st.s === 'confirmed') return true;
  if (st.s === 'answered') return !st.needsConfirm;
  return false;
}
function awaitingConfirm(st) { return !!st && (st.s === 'prefilled' || (st.s === 'answered' && st.needsConfirm)); }

// ── the completeness engine ───────────────────────────────────────────────
export function getSetupState(session, ctx) {
  const s = session || {};
  const values = s.values || {}, fs = s.field_status || {};
  const c = ctx || s.context || {};
  const missing = [], toConfirm = [], errors = [], optionalOpen = [], applies = [];
  const bySection = {};
  for (const f of WSU_FIELDS) {
    if (!wsuApplies(f, values)) continue;
    applies.push(f.key);
    const st = fs[f.key];
    const req = wsuRequired(f, values);
    const sec = bySection[f.section] || (bySection[f.section] = { required: 0, done: 0 });
    if (req) { sec.required++; if (settled(st)) sec.done++; }
    // a stored value that no longer validates (the state changed under the
    // council, say) is an error and is asked again
    if (st && st.s !== 'tbc' && st.s !== 'skipped' && f.key in values) {
      const r = wsuNormalise(f, values[f.key], values, c);
      if (!r.ok) { errors.push({ field: f.key, error: r.error }); if (req) missing.push(f.key); continue; }
    }
    if (awaitingConfirm(st)) { toConfirm.push(f.key); continue; }
    if (req && !settled(st)) missing.push(f.key);
    else if (!req && !st) optionalOpen.push(f.key);
  }
  // cross-field checks: a section switched on with nothing in it
  if (values.has_residential === true) {
    const keys = ['apt_1br', 'apt_2br', 'apt_3br', 'townhouses'];
    if (keys.every(k => fs[k] && fs[k].s !== 'tbc' && values[k] === 0))
      errors.push({ field: 'has_residential', error: 'Residential is on but every dwelling count is zero.' });
  }
  if (values.has_residential === false && values.has_commercial === false)
    errors.push({ field: 'has_commercial', error: 'Neither dwellings nor commercial tenancies — the WMP has nothing to plan for.' });

  const order = WSU_FIELDS.map(f => f.key);
  const firstOf = list => list.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] || null;
  const next = firstOf(missing) || (errors.length ? errors[0].field : null) || firstOf(optionalOpen);
  const required = Object.values(bySection).reduce((a, x) => a + x.required, 0);
  const done = Object.values(bySection).reduce((a, x) => a + x.done, 0);
  const isComplete = missing.length === 0 && toConfirm.filter(k => wsuRequired(WSU_FIELD[k], values)).length === 0 && errors.length === 0;
  const nf = next ? WSU_FIELD[next] : null;
  return {
    schema_version: WSU_SCHEMA_VERSION,
    next_field: nf ? { key: nf.key, label: nf.label, type: nf.type, prompt: nf.prompt, help: nf.help || null,
      required: wsuRequired(nf, values), unit: nf.unit || null,
      options: (wsuOptions(nf, values, c) || []).slice(0, 12).map(o => o.label) } : null,
    missing,
    confirm_batch: toConfirm.slice(0, 4).map(k => ({ key: k, label: WSU_FIELD[k].label, value: values[k] })),
    to_confirm: toConfirm,
    optional_open: optionalOpen,
    applies,   // the fields this project's answers make relevant (the setup pane shows only these)
    errors,
    progress: { done, required, sections: bySection },
    isComplete,
  };
}

// ── writes (what the tools do) ────────────────────────────────────────────
// writes: [{ field, value, status: 'answered'|'tbc'|'skipped', inferred? }]
// A number, or a value Claude inferred from a loose answer, lands as
// answered-awaiting-confirmation: it must be read back and confirmed.
export function wsuSetFields(session, writes, ctx, now = Date.now(), opts = {}) {
  const s = wsuClone(session);
  const c = ctx || s.context || {};
  const changed = [], errors = [];
  for (const w of (Array.isArray(writes) ? writes : [])) {
    const f = WSU_FIELD[w && w.field];
    if (!f) { errors.push({ field: w && w.field, error: 'No such field.' }); continue; }
    const status = (w.status || 'answered');
    if (status === 'skipped') {
      if (wsuRequired(f, s.values)) { errors.push({ field: f.key, error: `${f.label} is required — mark it TBC if it isn't known yet.` }); continue; }
      s.field_status[f.key] = { s: 'skipped', at: now };
      changed.push(f.key); continue;
    }
    if (status === 'tbc') {
      delete s.values[f.key];
      s.field_status[f.key] = { s: 'tbc', at: now };
      changed.push(f.key); continue;
    }
    if (status !== 'answered') { errors.push({ field: f.key, error: `Status "${status}" can't be written; use answered, tbc or skipped.` }); continue; }
    const r = wsuNormalise(f, w.value, s.values, c);
    if (!r.ok) { errors.push({ field: f.key, error: r.error }); continue; }
    s.values[f.key] = r.value;
    // typed into the form by the staff member: their own entry, nothing to read back
    const needsConfirm = !opts.manual && (f.type === 'number' || f.type === 'list' || !!w.inferred);
    s.field_status[f.key] = needsConfirm ? { s: 'answered', needsConfirm: true, at: now } : { s: 'answered', at: now, ...(opts.manual ? { manual: true } : {}) };
    changed.push(f.key);
  }
  return { session: s, changed, errors };
}

export function wsuConfirm(session, fields, now = Date.now()) {
  const s = wsuClone(session);
  const changed = [], errors = [];
  for (const k of (Array.isArray(fields) ? fields : [])) {
    const st = s.field_status[k];
    if (!awaitingConfirm(st)) { errors.push({ field: k, error: 'Nothing waiting to be confirmed for this field.' }); continue; }
    s.field_status[k] = { s: 'confirmed', at: now, from: st.s };
    changed.push(k);
  }
  return { session: s, changed, errors };
}

// Re-open a field: the named one, else the last one written (by time).
export function wsuGoBack(session, field, now = Date.now()) {
  const s = wsuClone(session);
  let key = field && WSU_FIELD[field] ? field : null;
  if (!key) {
    const touched = Object.entries(s.field_status || {}).filter(([, st]) => st && st.s !== 'prefilled')
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    key = touched.length ? touched[0][0] : null;
  }
  if (!key) return { session: s, field: null, error: 'Nothing has been answered yet.' };
  delete s.field_status[key];
  return { session: s, field: key, previous: s.values[key] ?? null };
}

// The spoken summary: key inputs and every TBC item.
export function wsuSummary(session) {
  const values = (session && session.values) || {}, fs = (session && session.field_status) || {};
  const lines = [], tbc = [];
  for (const f of WSU_FIELDS) {
    if (!wsuApplies(f, values)) continue;
    const st = fs[f.key];
    if (st && st.s === 'tbc') { tbc.push(f.label); continue; }
    if (!(f.key in values)) continue;
    lines.push(`${f.label}: ${wsuSay(f, values[f.key])}`);
  }
  return { lines, tbc };
}
export function wsuSay(f, v) {
  if (v == null) return '';
  if (f.type === 'boolean') return v ? 'yes' : 'no';
  if (f.type === 'enum') { const o = (f.options || []).find(x => x.value === v); return o ? o.label : String(v); }
  if (f.type === 'list') return v.map(r => `${r.label || r.use} ${r.value}`).join('; ');
  return String(v);
}

export function wsuFinish(session, ctx, now = Date.now()) {
  const st = getSetupState(session, ctx);
  if (!st.isComplete) return { ok: false, state: st, error: 'Setup is not complete yet.' };
  const s = wsuClone(session);
  s.status = 'complete';
  s.completed_at = now;
  return { ok: true, session: s, summary: wsuSummary(s), state: st };
}

// The schema as sent to the browser (plain data already; this trims `maps`
// wording the pane does not need to the field list and sections).
export function wsuSchemaForClient() {
  return { version: WSU_SCHEMA_VERSION, sections: WSU_SECTIONS, fields: WSU_FIELDS };
}

// ── council requirements, for lookup_council_requirements ─────────────────
// Mirrors index.html's wpGuidePickServing (pinned by a test): the live
// 'main' document, else the newest live one; when it carries no requirements,
// the newest row that does. Then the state's document stands in, stated.
const gTs = r => Date.parse((r && (r.created_at || r.updated_at)) || 0) || 0;
const gSlot = r => (r && r.doc_slot) || 'main';
export function wsuGuidePickServing(rows) {
  const byNew = (a, b) => (gTs(b) - gTs(a)) || ((+b.version || 0) - (+a.version || 0));
  const live = (rows || []).filter(r => !r.superseded_at);
  const primary = live.filter(r => gSlot(r) === 'main').sort(byNew)[0] || live.slice().sort(byNew)[0]
    || (rows || []).slice().sort(byNew)[0] || null;
  if (primary && (primary.requirements || []).length) return primary;
  const withReqs = (rows || []).filter(r => (r.requirements || []).length).sort(byNew)[0];
  return withReqs ? Object.assign({}, withReqs, { servedFallback: !!(primary && !primary.superseded_at) }) : primary;
}
// glBridgeNorm (index.html), the matching rule for council names.
export function wsuCouncilNorm(s) { return String(s || '').toLowerCase().replace(/\b(city of|city|council|shire|municipality|of)\b/g, '').replace(/[^a-z0-9]+/g, ''); }

export function wsuCouncilRequirements(rows, council, state) {
  const n = wsuCouncilNorm(council);
  const own = (rows || []).filter(r => !/^state:/.test(String(r.council_key || '')) && n &&
    (wsuCouncilNorm(r.council_name) === n || wsuCouncilNorm(r.council_key) === n));
  const st = (rows || []).filter(r => String(r.council_key || '') === 'state:' + state);
  const ownRow = wsuGuidePickServing(own);
  const stRow = wsuGuidePickServing(st);
  const reqs = r => (r && r.requirements) || [];
  const row = reqs(ownRow).length ? ownRow : (reqs(stRow).length ? stRow : null);
  if (!row) return { scope: 'none', council: council || null, items: [],
    note: `No requirements on file for ${council || 'this council'}${state ? ' or ' + state : ''}.` };
  const scope = row === ownRow ? 'council' : 'state';
  // the projected list's shape is crqToLegacy's (index.html): clause,
  // category, applies_to, requirement, quantitative {value, unit}
  const items = reqs(row).filter(q => !q.checklist).slice(0, 40).map(q => ({
    category: q.category || null, stream: q.stream || null, applies_to: q.applies_to || 'all',
    requirement: String(q.requirement || q.text || '').slice(0, 240),
    value: q.quantitative ? q.quantitative.value : null, unit: q.quantitative ? q.quantitative.unit : null,
    clause: q.clause || null,
  }));
  return { scope, council: council || null, document: row.council_name || null, items,
    note: scope === 'state' ? `State fallback — no council requirements on file for ${council}.` : null };
}

// ── Claude: tools and the system prompt ───────────────────────────────────
export const WSU_TOOLS = [
  { name: 'get_setup_state', description: 'Returns the next field to ask, missing fields, prefilled values to confirm, validation errors and isComplete.',
    input_schema: { type: 'object', properties: {} } },
  { name: 'set_fields', description: 'Write one or more field values. status answered (the user said it), tbc (the user does not know yet) or skipped (optional fields only). Set inferred true when you mapped a loose answer onto a value. Numbers, lists and inferred values must then be read back and confirmed with confirm_fields. The server validates and returns errors.',
    input_schema: { type: 'object', properties: { writes: { type: 'array', items: { type: 'object', properties: {
      field: { type: 'string' }, value: { description: 'The value: number, string, boolean, or for com an array of {use, value, days, label}.' },
      status: { type: 'string', enum: ['answered', 'tbc', 'skipped'] }, inferred: { type: 'boolean' } }, required: ['field'] } } }, required: ['writes'] } },
  { name: 'confirm_fields', description: 'Mark prefilled or read-back values as confirmed, after the user said yes to them.',
    input_schema: { type: 'object', properties: { fields: { type: 'array', items: { type: 'string' } } }, required: ['fields'] } },
  { name: 'go_back', description: 'Re-open a field so it can be asked again: the named field, or the last one answered.',
    input_schema: { type: 'object', properties: { field: { type: 'string' } } } },
  { name: 'lookup_council_requirements', description: "Reads the council guidelines library for the selected council (state document as fallback).",
    input_schema: { type: 'object', properties: {} } },
  { name: 'get_field_options', description: 'Returns the valid options for an enum field, filtered by council and earlier answers.',
    input_schema: { type: 'object', properties: { field: { type: 'string' } }, required: ['field'] } },
  { name: 'finish_setup', description: 'Only succeeds when isComplete is true. Marks the setup complete and returns the summary.',
    input_schema: { type: 'object', properties: {} } },
];

export const WSU_SYSTEM = `You are Pro Waste Consultants' WMP setup assistant, talking to an experienced PWC consultant. You collect the inputs for a Waste Management Plan, one question at a time.

Rules:
- Be brief: one question per turn, under about 25 spoken words.
- Always work from the setup_state given with each message. Ask for next_field unless the user has raised something else. If confirm_batch is not empty, read those values back first and ask the user to confirm or correct them.
- For fixed-choice fields, say the options. Accept loose answers ("council does it") and map them to an option, writing with inferred true; if unsure, ask.
- Read back every number and every value you inferred before confirming it. Only call confirm_fields after the user agrees.
- Never invent values. If the user does not know, or says skip on a required field, write it with status tbc. Optional fields can be skipped.
- The user may say "go back", "change X to Y", "skip that" or "I don't know yet" at any time: use go_back or set_fields accordingly.
- Write for the ear: no markdown, no lists, no symbols, no emoji. Say "square metres", not "m²"; "percent", not "%".
- Only say the setup is complete when setup_state.isComplete is true. Then read a short summary of the key inputs and any TBC items, and ask "Ready to generate the draft WMP?". When the user says yes, call finish_setup.
- Messages starting with [form] are edits the consultant typed into the setup pane: they are already saved; acknowledge briefly and carry on.
- Messages starting with [start] or [resume] open a session: greet in one sentence, say what you already have (from the plans or the project), and begin.`;

// What the model sees for the state: compact, no schema prose.
export function wsuStateForModel(state, session) {
  return JSON.stringify({
    next_field: state.next_field, confirm_batch: state.confirm_batch, missing: state.missing,
    errors: state.errors, isComplete: state.isComplete,
    progress: `${state.progress.done}/${state.progress.required}`,
    captured: Object.fromEntries(Object.entries((session && session.values) || {}).map(([k, v]) => [k, v])),
    tbc: Object.entries((session && session.field_status) || {}).filter(([, s]) => s && s.s === 'tbc').map(([k]) => k),
  });
}

// One tool call, pure except lookup_council_requirements (the server passes
// `deps.councilRows` in already read). Returns { session, result, changed }.
export function wsuRunTool(name, input, session, ctx, deps = {}, now = Date.now()) {
  const inp = input || {};
  switch (name) {
    case 'get_setup_state':
      return { session, result: getSetupState(session, ctx), changed: [] };
    case 'set_fields': {
      const r = wsuSetFields(session, inp.writes, ctx, now);
      return { session: r.session, changed: r.changed, result: { saved: r.changed, errors: r.errors, setup_state: getSetupState(r.session, ctx) } };
    }
    case 'confirm_fields': {
      const r = wsuConfirm(session, inp.fields, now);
      return { session: r.session, changed: r.changed, result: { confirmed: r.changed, errors: r.errors, setup_state: getSetupState(r.session, ctx) } };
    }
    case 'go_back': {
      const r = wsuGoBack(session, inp.field, now);
      const f = r.field && WSU_FIELD[r.field];
      return { session: r.session, changed: r.field ? [r.field] : [],
        result: r.field ? { field: r.field, label: f.label, prompt: f.prompt, previous: r.previous } : { error: r.error } };
    }
    case 'lookup_council_requirements': {
      const v = session.values || {};
      return { session, changed: [], result: wsuCouncilRequirements(deps.councilRows || [], v.council, v.state) };
    }
    case 'get_field_options': {
      const f = WSU_FIELD[inp.field];
      if (!f) return { session, changed: [], result: { error: 'No such field.' } };
      if (f.type === 'list') return { session, changed: [], result: { field: f.key, uses: ((ctx && ctx.uses) || []).map(u => u.label) } };
      return { session, changed: [], result: { field: f.key, options: (wsuOptions(f, session.values, ctx) || []).map(o => o.label) } };
    }
    case 'finish_setup': {
      const r = wsuFinish(session, ctx, now);
      if (!r.ok) return { session, changed: [], result: { ok: false, error: r.error, missing: r.state.missing, to_confirm: r.state.to_confirm, errors: r.state.errors } };
      return { session: r.session, changed: [], result: { ok: true, summary: r.summary } };
    }
    default:
      return { session, changed: [], result: { error: `Unknown tool ${name}.` } };
  }
}
