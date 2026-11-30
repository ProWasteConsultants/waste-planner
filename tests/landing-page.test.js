// The go.wasteplanner.au landing page — the free calculator — kept in the
// repo as landing/index.html.txt. It is stored as .txt on purpose: this repo
// IS the wasteplanner.au site (GitHub Pages), so an .html copy would be served
// live at /landing/ with the Google Ads tag on it. The deployed copy is
// Cloudflare's (Workers static assets, uploaded by hand as index.html).
//
// These tests hold the stored page to the rules WastePlanner's calculator
// follows, so a change to one is noticed in the other.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { decodeSrcdoc } = require('./extract.js');

const ROOT = path.join(__dirname, '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'landing', 'index.html.txt'), 'utf8');
const CALC = decodeSrcdoc('calc-iframe').html;
const backup = () => import(path.join(ROOT, 'scripts', 'landing-rates-backup.mjs'));

// one-line or brace-matched top-level function from a page's source
function fn(src, name) {
  const i = src.indexOf('function ' + name + '(');
  assert.ok(i >= 0, 'missing function ' + name);
  let d = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1);
  }
  throw new Error('unbalanced ' + name);
}

test('landing: every inline <script> block parses', () => {
  const blocks = [...PAGE.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(blocks.length >= 3);
  blocks.forEach(b => new vm.Script(b));
});

test('landing: reads only the PUBLIC rates file — draft councils never reach it', () => {
  assert.match(PAGE, /const RATES_URL="https:\/\/pub-[0-9a-f]+\.r2\.dev\/waste_rates\.json";/);
  assert.ok(!/waste_rates\.app\.json|RATES_APP_URL/.test(PAGE), 'the app copy (drafts included) is WastePlanner\'s only');
});

test('landing: ownComList is the calculator\'s own rule, byte for byte', () => {
  assert.strictEqual(fn(PAGE, 'ownComList'), fn(CALC, 'ownComList'));
});

test('landing: own list + state fallback, named; other states\' uses not offered', () => {
  const ctx = {
    REMOTE: {
      PROFILES: { VIC: { comRates: { cafe: { GW: { rate: 10 } }, office: { GW: { rate: 5 } } } } },
      COUNCIL_PROFILES: { 'VIC|knox': { comList: 'own', comRates: { cafe: { GW: { rate: 12 } } } } },
    },
    PROFILES: {}, COUNCIL_PROFILES: {},
  };
  vm.createContext(ctx);
  vm.runInContext(['isObj', 'deepMerge', 'profileFor', 'ownComList', 'comFallback'].map(n => fn(PAGE, n)).join('\n'), ctx);
  const p = vm.runInContext("profileFor('VIC','knox')", ctx);
  assert.strictEqual(p.comRates.cafe.GW.rate, 12, 'the council\'s own figure');
  assert.strictEqual(p.comRates.office.GW.rate, 5, 'an unrated use falls back to the state');
  assert.deepStrictEqual([...vm.runInContext("comFallback('VIC','knox')", ctx)], ['office']);
  assert.strictEqual(vm.runInContext("comFallback('VIC','').size", ctx), 0, 'no council → nothing is a fallback');
  // the picker's groups and the results note
  const opts = fn(PAGE, 'comOptions');
  assert.ok(opts.includes('`${st} state defaults — no ${cl} rate`'), 'fallback uses sit in their own named group');
  assert.ok(opts.includes("const kept=all.filter(([k])=>!has(k)&&k===keep);"), 'an unrated use is offered only as a row\'s current choice');
  assert.ok(PAGE.includes('sel.innerHTML=comOptions(cur);sel.value=cur;'), 'a refresh keeps each row\'s choice');
  assert.ok(fn(PAGE, 'compute').includes('state default rate used — '), 'the results say a use is on the state default');
});

test('landing: the backup script finds every runtime reader on the stored page', async () => {
  const { rebuildPage } = await backup();
  const rates = { version: '2026-11-30T00:00:00Z', PROFILES: {}, COUNCIL_PROFILES: {}, COUNCILS: {} };
  const { report } = rebuildPage(PAGE, rates);
  assert.deepStrictEqual(report.runtime, { applyRemoteUses: true, ownComList: true, resTableOf: true });
});
