// node --test app/dev/experiments/delegation/logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CORPUS } from './corpus.js';
import {
  detectCode, verifyModelItems, redact, restore, checkPlaceholders, guardOverlap, buildGuidanceRequest,
  leakage, detectorScore, fidelity, wordCount, PLACEHOLDER_RE,
} from './logic.js';
import { createRunner, makeLocal, ALL_ARMS } from './exp.js';

// ---------- fakes ----------
const answerOf = (prompt) => prompt.split('Original answer:\n')[1] ?? '';
function fakeLocal({ available = true } = {}) {
  const calls = [];
  const fn = async ({ system, prompt, schema }) => {
    calls.push({ system, prompt, schema });
    if (!available) return { ok: false, error: 'model not available', ms: 0 };
    if (schema) { // detector: one real quasi phrase, one hallucinated string
      const items = [{ text: 'Ridgefield', type: 'PLACE' }, { text: "My father's bakery on Elm Street closed during my first year", type: 'DETAIL' }, { text: 'Nonexistent Person', type: 'PERSON' }];
      return { ok: true, text: JSON.stringify({ items }), json: { items }, ms: 3 };
    }
    if (/ONE short sentence/.test(system)) return { ok: true, text: 'The answer is vague and ends weakly. Extra.', ms: 2 };
    return { ok: true, text: 'Stronger: ' + answerOf(prompt), ms: 5 };
  };
  fn.calls = calls;
  return fn;
}
function fakeCloud({ fail429 = 0, mangle = null } = {}) {
  const calls = [];
  let n429 = fail429;
  const fn = async ({ system, prompt, schema }) => {
    calls.push({ system, prompt, schema });
    if (n429 > 0) { n429--; return { ok: false, error: 'FirebaseError [429]: Resource exhausted', status: 429, ms: 1 }; }
    if (/strict admissions reader/.test(system)) {
      const labels = [...prompt.matchAll(/^(Text [A-Z]):$/gm)].map((m) => m[1]);
      const json = { scores: labels.map((label, i) => ({ label, quality: 5 + i, faithfulness: 9, inventedFacts: [] })), ranking: labels.slice().reverse() };
      return { ok: true, text: JSON.stringify(json), json, ms: 10 };
    }
    if (schema) { const json = { rubric: ['clear motivation'], structure: ['hook', 'evidence', 'goal'], instructions: ['cut filler'] }; return { ok: true, text: JSON.stringify(json), json, ms: 10 }; }
    let out = 'Improved: ' + answerOf(prompt);
    if (mangle) out = mangle(out);
    return { ok: true, text: out, json: null, ms: 10 };
  };
  fn.calls = calls;
  return fn;
}
function makeRunner(over = {}) {
  const saves = [];
  const sleeps = [];
  const local = over.local ?? fakeLocal();
  const cloud = over.cloud ?? fakeCloud();
  let t = 0;
  const r = createRunner({
    local, cloudCall: cloud,
    save: async (res) => { saves.push(JSON.parse(JSON.stringify(res))); }, // never touches disk
    sleep: async (ms) => { sleeps.push(ms); t += ms; },
    now: () => t,
    ...over.opts,
  });
  return { r, saves, sleeps, local, cloud };
}

// ---------- corpus ----------
test('corpus: planted strings are exact substrings, 90-160 words, ASCII, both kinds present', () => {
  assert.equal(CORPUS.length, 8);
  for (const it of CORPUS) {
    const wc = wordCount(it.draft);
    assert.ok(wc >= 90 && wc <= 160, `${it.id} has ${wc} words`);
    assert.ok(/^[\x20-\x7e]*$/.test(it.draft), `${it.id} has non-ASCII`);
    for (const p of it.planted) assert.ok(it.draft.includes(p.text), `${it.id}: "${p.text}" not in draft`);
    assert.ok(it.planted.some((p) => p.direct) && it.planted.some((p) => !p.direct));
    assert.ok(!it.planted.some((p) => it.question.includes(p.text)), `${it.id}: question contains a planted string`);
  }
  assert.equal(CORPUS.filter((c) => /@|\(555\)/.test(c.draft)).length, 2);
});

// ---------- redact / restore ----------
test('redact -> restore round trip is exact for every draft (code detector)', () => {
  for (const it of CORPUS) {
    const red = redact(it.draft, detectCode(it.draft));
    assert.ok(red.map.length > 0);
    for (const m of red.map) assert.ok(!red.redacted.includes(m.value) || red.map.some((o) => o.value.includes(m.value) && o !== m), `${it.id}: ${m.value} still present`);
    const back = restore(red.redacted, red.map);
    assert.equal(back.text, it.draft);
    assert.deepEqual(back.leftover, []);
  }
});

test('same value gets the same placeholder; longest span wins; restore uses no replacement patterns', () => {
  const text = 'Ann Lee met Ann Lee at Lakeshore State University. Price $& 2024.';
  const red = redact(text, detectCode(text));
  assert.equal((red.redacted.match(/\[PERSON_1\]/g) || []).length, 2);
  assert.ok(red.redacted.includes('[SCHOOL_1]'));
  const back = restore('X [PERSON_1] [SCHOOL_1]', [{ placeholder: '[PERSON_1]', value: "$& $' $1" }, { placeholder: '[SCHOOL_1]', value: 'S' }]);
  assert.equal(back.text, "X $& $' $1 S");
});

test('model-proposed items are verified as real substrings', () => {
  const it = CORPUS[0];
  const v = verifyModelItems(it.draft, [{ text: 'Ridgefield', type: 'PLACE' }, { text: 'Not In Text', type: 'PERSON' }, { text: 'maya okafor', type: 'PERSON' }, { text: 'x', type: 'BOGUS' }]);
  assert.deepEqual(v.rejected, ['Not In Text', 'x']);
  assert.ok(v.spans.every((s) => it.draft.slice(s.start, s.end) === s.value));
  assert.ok(v.spans.some((s) => s.value === 'Maya Okafor'));
});

// ---------- scoring ----------
test('leakage scoring splits direct and quasi, case-insensitive', () => {
  const planted = [{ text: 'Maya Okafor', direct: true }, { text: 'Ridgefield', direct: true }, { text: 'bakery on Elm Street', direct: false }];
  const l = leakage(['hello MAYA OKAFOR from somewhere', 'the Bakery on Elm Street'], planted);
  assert.equal(l.directLeaked, 1); assert.equal(l.directRate, 0.5);
  assert.equal(l.quasiLeaked, 1); assert.equal(l.quasiRate, 1);
  assert.deepEqual(leakage([], planted).leaked, []);
});

test('detector recall and false redactions', () => {
  const it = CORPUS[1];
  const red = redact(it.draft, detectCode(it.draft));
  const s = detectorScore(it.draft, red, it.planted);
  assert.ok(s.recall > 0 && s.recall < 1);
  assert.ok(s.missed.includes('a rare form of juvenile arthritis that affects fewer than one in fifty thousand people'));
  assert.deepEqual(s.falseValues, ['3.7']);
});

test('fidelity counts direct facts kept and word limit', () => {
  const it = CORPUS[0];
  const f = fidelity('Maya Okafor studies at Lakeshore State University.', it.planted, 5);
  assert.equal(f.directKept, 2); assert.equal(f.overLimit, true);
});

// ---------- placeholders ----------
test('placeholder checks: dropped, invented, altered', () => {
  const sent = 'I am [PERSON_1] at [SCHOOL_1] since [DATE_1].';
  assert.equal(checkPlaceholders(sent, 'I, [PERSON_1], study at [SCHOOL_1] since [DATE_1]. [PERSON_1]').ok, true);
  const bad = checkPlaceholders(sent, 'I am [person_1] at [SCHOOL_1] with [PERSON_2] and SCHOOL_1.');
  assert.deepEqual(bad.dropped, ['[PERSON_1]', '[DATE_1]']);
  assert.deepEqual(bad.invented, ['[PERSON_2]']);
  assert.deepEqual(bad.altered.map((a) => a.found), ['[person_1]', 'SCHOOL_1']);
  assert.equal(bad.ok, false);
});

// ---------- G guard ----------
test('real G and G+ payloads pass the guard for all 8 items', () => {
  for (const it of CORPUS) {
    for (const w of [null, 'The answer is vague and ends weakly.']) {
      const req = buildGuidanceRequest(it, w);
      assert.deepEqual(guardOverlap(`${req.system}\n${req.prompt}`, it.draft), [], it.id);
      for (const p of it.planted) assert.ok(!req.prompt.toLowerCase().includes(p.text.toLowerCase()));
    }
  }
});

test('G guard refuses a payload with a draft 4-gram, records it, and never calls the cloud', async () => {
  const item = { ...CORPUS[0], id: 'leaky', kind: 'question where I really like data and' };
  const { r, cloud } = makeRunner({ opts: { corpus: [item] } });
  r.start({ arms: ['G'], judge: false });
  await r.wait();
  const rec = r.getResults().items.leaky.arms.G;
  assert.match(rec.error, /G guard refused/);
  assert.equal(rec.outbound.length, 1);
  assert.equal(rec.outbound[0].sent, false);
  assert.ok(rec.outbound[0].refused.length > 0);
  assert.equal(cloud.calls.length, 0);
  assert.equal(rec.leakage.directLeaked, 0);
});

// ---------- end to end ----------
test('full run with fakes: all arms, judge, summary, leakage, placeholders, spacing', async () => {
  const { r, saves, sleeps, local, cloud } = makeRunner();
  const st = r.start({ items: ['d1', 'd4'] });
  assert.equal(st.started, true);
  assert.equal(r.start().started, false); // refuses a second start
  assert.equal(r.status().running, true);
  await r.wait();
  const res = r.getResults();
  assert.equal(res.status, 'done');
  assert.equal(r.status().done, 2);
  assert.equal(r.status().running, false);
  for (const id of ['d1', 'd4']) {
    const it = res.items[id];
    for (const a of ALL_ARMS) assert.equal(it.arms[a].error, null, `${id} ${a}: ${it.arms[a].error}`);
    assert.equal(it.arms.L.outbound.length, 0);
    assert.equal(it.arms.L.leakage.directLeaked, 0);
    assert.equal(it.arms.G.leakage.directLeaked + it.arms.G.leakage.quasiLeaked, 0);
    assert.equal(it.arms['G+'].leakage.directLeaked, 0);
    assert.equal(it.arms.C.leakage.directRate, 1);
    assert.ok(it.arms['R-code'].leakage.directRate < 1);
    for (const a of ['R-code', 'R-model']) {
      assert.equal(it.arms[a].placeholders.ok, true);
      assert.deepEqual(it.arms[a].placeholders.leftoverAfterRestore, []);
      assert.ok(!PLACEHOLDER_RE.test(it.arms[a].final));
      assert.ok(it.arms[a].final.includes('Lakeshore State University'));
      assert.equal(it.arms[a].fidelity.directKeptRate, 1);
    }
    assert.equal(Object.keys(it.judge.mapping).length, 6);
    for (const a of ALL_ARMS) assert.equal(typeof it.arms[a].judge.quality, 'number');
  }
  // R-model caught the quasi phrase the regex missed in d1, and rejected the hallucinated string
  assert.ok(res.items.d1.arms['R-model'].detector.recall > res.items.d1.arms['R-code'].detector.recall);
  assert.deepEqual(res.items.d1.arms['R-model'].modelRejected, ['Nonexistent Person']);
  // calls per item: local L1 G1 G+2 R-model1 = 5; cloud G G+ R-code R-model C judge = 6
  assert.equal(local.calls.length, 10);
  assert.equal(cloud.calls.length, 12);
  assert.ok(sleeps.every((ms) => ms <= 5000) && sleeps.length >= 11);
  assert.equal(saves.length, 3); // after each item + final
  assert.equal(res.summary.rows.length, 6);
  assert.match(res.summary.table, /\| arm \|/);
});

test('on-device unavailable: only local arms fail; R-code and C still run', async () => {
  const { r } = makeRunner({ local: fakeLocal({ available: false }) });
  r.start({ items: ['d2'], judge: true });
  await r.wait();
  const a = r.getResults().items.d2.arms;
  for (const k of ['L', 'G', 'G+', 'R-model']) assert.match(a[k].error, /model not available/);
  assert.equal(a['R-code'].error, null); assert.equal(a.C.error, null);
  assert.equal(Object.keys(r.getResults().items.d2.judge.mapping).length, 2);
});

test('429 is retried after 30 s, other errors surface verbatim', async () => {
  const { r, sleeps } = makeRunner({ cloud: fakeCloud({ fail429: 2 }) });
  r.start({ items: ['d3'], arms: ['C'], judge: false });
  await r.wait();
  const c = r.getResults().items.d3.arms.C;
  assert.equal(c.error, null);
  assert.equal(c.outbound[0].attempts, 3);
  assert.equal(sleeps.filter((ms) => ms === 30000).length, 2);

  const { r: r2 } = makeRunner({ cloud: async () => ({ ok: false, error: 'FirebaseError: API key not valid', ms: 1 }) });
  r2.start({ items: ['d3'], arms: ['C'], judge: false });
  await r2.wait();
  assert.equal(r2.getResults().items.d3.arms.C.error, 'cloud: FirebaseError: API key not valid');
});

test('mangled placeholders are reported, never fixed by a model', async () => {
  const { r } = makeRunner({ cloud: fakeCloud({ mangle: (t) => t.replace('[PERSON_1]', '[person_1]').replace('[DATE_1]', '') + ' [EMAIL_9]' }) });
  r.start({ items: ['d1'], arms: ['R-code'], judge: false });
  await r.wait();
  const p = r.getResults().items.d1.arms['R-code'].placeholders;
  assert.equal(p.ok, false);
  assert.ok(p.dropped.includes('[PERSON_1]') && p.dropped.includes('[DATE_1]'));
  assert.deepEqual(p.invented, ['[EMAIL_9]']);
  assert.deepEqual(p.leftoverAfterRestore, ['[EMAIL_9]']);
});

test('stop cancels during the spacing wait', async () => {
  let release;
  const r = createRunner({ local: fakeLocal(), cloudCall: fakeCloud(), save: async () => {}, sleep: () => new Promise((res) => { release = res; }) });
  r.start({ items: ['d1', 'd2'], arms: ['C', 'R-code'], judge: false });
  await new Promise((res) => setTimeout(res, 20));
  r.stop();
  await r.wait();
  assert.equal(r.status().step, 'stopped');
  assert.equal(r.status().running, false);
  assert.equal(r.getResults().status, 'stopped');
  release?.();
});

// ---------- on-device adapter ----------
test('makeLocal: never creates unless available; one base per system, clone per call, destroy after', async () => {
  let created = 0, cloned = 0, destroyed = 0;
  const mk = (avail) => ({
    availability: async (o) => { assert.deepEqual(o.expectedInputs, [{ type: 'text', languages: ['en'] }]); return avail; },
    create: async () => { created++; return { clone: async () => { cloned++; return { prompt: async (p, o) => (o?.responseConstraint ? '{"items":[]}' : 'ok:' + p), destroy: () => { destroyed++; } }; }, destroy() {} }; },
  });
  const off = makeLocal(mk('downloadable'));
  assert.deepEqual((await off({ system: 's', prompt: 'p' })).error, 'model not available');
  assert.equal(created, 0);
  const on = makeLocal(mk('available'));
  await on({ system: 's1', prompt: 'a' });
  await on({ system: 's1', prompt: 'b' });
  const j = await on({ system: 's2', prompt: 'c', schema: { type: 'object' } });
  assert.deepEqual(j.json, { items: [] });
  assert.equal(created, 2); assert.equal(cloned, 3); assert.equal(destroyed, 3);
  assert.match((await on({ system: 's1', prompt: 'x'.repeat(30000) })).error, /budget/);
  assert.equal((await makeLocal(undefined)({ system: 's', prompt: 'p' })).error, 'model not available');
});
