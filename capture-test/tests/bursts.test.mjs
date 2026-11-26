// Run with: node --test capture-test/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cutBursts as cutAny, DEFAULTS } from '../extension/bursts.js';
// The tests in this file are for the original rules: cut: 'switch'.
// Tab-group cutting is tested in groups.test.mjs.
const cutBursts = (events, options = {}) => cutAny(events, { cut: 'switch', ...options });
import { tabNumbers, renderLine, buildPrompt, parseAnswer, SYSTEM, NOTE_SCHEMA, MAX_EPISODES_IN_PROMPT } from '../extension/note-prompt.js';
import { SAMPLE_EVENTS, SAMPLE_TASKS, SAMPLE_TASK_OF } from '../extension/sample-log.js';
import { applyAnswer, newRun, summaryText, markCounts } from '../extension/note-run.js';
import { runAll, fitPrompt, checkModel, MODEL_OPTIONS } from '../extension/note-model.js';
import { createFakeLanguageModel } from '../extension/note-dev.js';

// ---------- helpers ----------

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
let seq = 0;
/** ev(seconds, tabId, kind, text?) */
function ev(sec, tabId, kind, text) {
  const defaults = {
    tab: 'switched to this tab',
    click: 'clicked button: Go',
    typed: 'typed "hello" into textbox: Name',
    chose: 'chose "A" in combobox: Pick',
    page: 'read page: about 100 words, 0 form fields, no headings',
    nav: 'went to example.com/next',
    submitted: 'submitted form: f (3 fields)',
    selected: 'selected "some text"',
    copied: 'copied "x"',
    focus: 'left Chrome (another app in front)',
  };
  return {
    id: `e${++seq}`,
    t: T0 + sec * 1000,
    tabId,
    title: tabId == null ? '' : `Tab ${tabId} page`,
    url: tabId == null ? '' : `site${tabId}.example.com/path`,
    kind,
    text: text ?? defaults[kind] ?? kind,
    frame: '',
  };
}
const sw = (sec, tab) => ev(sec, tab, 'tab');
const ids = (burst) => burst.events.map((e) => e.id);
const reasons = (r) => r.bursts.map((b) => b.endReason);

// ---------- end reasons ----------

test('submit ends a burst and includes the submitted line', () => {
  const a = ev(0, 1, 'click');
  const s = ev(5, 1, 'submitted');
  const b = ev(8, 1, 'click');
  const r = cutBursts([a, s, b]);
  assert.deepEqual(reasons(r), ['submit', 'end of log']);
  assert.deepEqual(ids(r.bursts[0]), [a.id, s.id]);
  assert.deepEqual(ids(r.bursts[1]), [b.id]);
});

test('a sticky tab switch ends the burst before the switch line', () => {
  const a = ev(0, 1, 'click');
  const s = sw(10, 2);
  const b = ev(12, 2, 'click');
  const r = cutBursts([a, s, b]);
  assert.deepEqual(reasons(r), ['tab switch', 'end of log']);
  assert.deepEqual(ids(r.bursts[0]), [a.id]);
  assert.deepEqual(ids(r.bursts[1]), [s.id, b.id]);
});

test('an idle gap ends a burst; a shorter gap does not', () => {
  const r = cutBursts([ev(0, 1, 'click'), ev(29, 1, 'click'), ev(59, 1, 'click')]);
  assert.deepEqual(reasons(r), ['idle', 'end of log']);
  assert.equal(r.bursts[0].events.length, 2);
});

test('leaving Chrome ends a burst and is included', () => {
  // Away longer than leaveMs, so coming back to the same tab does not continue it.
  const a = ev(0, 1, 'click');
  const f = ev(3, null, 'focus');
  const back = ev(70, null, 'focus', 'came back to Chrome');
  const b = ev(72, 1, 'click');
  const r = cutBursts([a, f, back, b]);
  assert.deepEqual(reasons(r), ['left Chrome', 'end of log']);
  assert.deepEqual(ids(r.bursts[0]), [a.id, f.id]);
  assert.deepEqual(ids(r.bursts[1]), [back.id, b.id]);
});

test('line cap ends a burst', () => {
  const events = Array.from({ length: 45 }, (_, i) => ev(i, 1, 'click'));
  const r = cutBursts(events);
  assert.deepEqual(reasons(r), ['line cap', 'end of log']);
  assert.equal(r.bursts[0].events.length, DEFAULTS.maxLines);
  assert.equal(r.bursts[1].events.length, 5);
  const small = cutBursts(events, { maxLines: 10 });
  assert.equal(small.bursts.length, 5);
});

// ---------- tab switches ----------

test('flicking past tabs does not end a burst', () => {
  const a = ev(0, 1, 'click');
  const f1 = sw(10, 2);
  const f2 = sw(11, 3);
  const back = sw(12.5, 1);
  const b = ev(14, 1, 'click');
  const r = cutBursts([a, f1, f2, back, b]);
  assert.equal(r.bursts.length, 1);
  assert.deepEqual(ids(r.bursts[0]), [a.id, f1.id, f2.id, back.id, b.id]);
});

test('flicking past a tab on the way to another: only the last switch ends the burst', () => {
  const a = ev(0, 1, 'click');
  const f1 = sw(10, 2);
  const s = sw(11.5, 3);
  const b = ev(13, 3, 'click');
  const r = cutBursts([a, f1, s, b]);
  assert.deepEqual(reasons(r), ['tab switch', 'end of log']);
  assert.deepEqual(ids(r.bursts[0]), [a.id, f1.id]);
  assert.deepEqual(ids(r.bursts[1]), [s.id, b.id]);
});

test('a late typed line for the tab just left joins the previous burst', () => {
  const a = ev(0, 1, 'click');
  const s = sw(10, 2);
  const late = ev(10.4, 1, 'typed');
  const b = ev(13, 2, 'click');
  const r = cutBursts([a, s, late, b]);
  assert.equal(r.bursts.length, 2);
  assert.deepEqual(ids(r.bursts[0]), [a.id, late.id]);
  assert.deepEqual(ids(r.bursts[1]), [s.id, b.id]);
});

test('a typed line for the old tab after the late window stays in the new burst', () => {
  const a = ev(0, 1, 'click');
  const s = sw(10, 2);
  const typed = ev(13, 1, 'typed');
  const r = cutBursts([a, s, typed]);
  assert.deepEqual(ids(r.bursts[1]), [s.id, typed.id]);
});

test('a late line joins a burst that an idle gap already closed', () => {
  // Typing for 30 s or more: the burst ends on idle at the switch, then the typing arrives.
  const a = ev(0, 1, 'click');
  const s = sw(40, 2);
  const late = ev(40.4, 1, 'typed');
  const b = ev(43, 2, 'click');
  const r = cutBursts([a, s, late, b]);
  assert.equal(r.bursts.length, 2);
  assert.deepEqual(ids(r.bursts[0]), [a.id, late.id]);
  assert.equal(r.bursts[0].endT, late.t);
  assert.deepEqual(ids(r.bursts[1]), [s.id, b.id]);
});

test('any activity kind can be a late line (a selection settles after 700 ms)', () => {
  const a = ev(0, 1, 'copied');
  const s = sw(5, 2);
  const late = ev(5.6, 1, 'selected');
  const b = ev(7, 2, 'click');
  const r = cutBursts([a, s, late, b]);
  assert.deepEqual(ids(r.bursts[0]), [a.id, late.id]);
});

test('a typing line logged just after leaving Chrome joins the burst it belongs to', () => {
  const a = ev(0, 1, 'click');
  const f = ev(10, null, 'focus');
  const late = ev(10.3, 1, 'typed');
  const back = ev(100, null, 'focus', 'came back to Chrome');
  const b = ev(102, 1, 'click');
  const r = cutBursts([a, f, late, back, b]);
  assert.deepEqual(reasons(r), ['left Chrome', 'end of log']);
  assert.deepEqual(ids(r.bursts[0]), [a.id, f.id, late.id]);
});

test('a late line can turn a thin burst into a real one', () => {
  // The previous burst holds only a switch line (no activity) until its typing arrives.
  const s1 = sw(0, 1);
  const s2 = sw(20, 2);
  const late = ev(20.5, 1, 'typed');
  const b = ev(22, 2, 'click');
  const r = cutBursts([s1, s2, late, b]);
  assert.equal(r.bursts.length, 2);
  assert.deepEqual(ids(r.bursts[0]), [s1.id, late.id]);
});

// ---------- background lines ----------

test('page/nav lines from a background tab are skipped and do not reset the idle timer', () => {
  const s = sw(0, 1);
  const a = ev(1, 1, 'click');
  const bgNav = ev(20, 2, 'nav');
  const bgPage = ev(40, 2, 'page');
  const b = ev(45, 1, 'click');
  const r = cutBursts([s, a, bgNav, bgPage, b]);
  assert.equal(r.skippedBy.background, 2);
  assert.equal(r.skipped, 2);
  // Without the background lines the gap is 44 s, so the burst ends on idle.
  assert.deepEqual(reasons(r), ['idle', 'end of log']);
  assert.ok(!r.bursts.some((x) => x.events.includes(bgNav) || x.events.includes(bgPage)));
});

test('page/nav lines are kept while the front tab is unknown', () => {
  const p = ev(0, 2, 'page');
  const a = ev(2, 1, 'click');
  const r = cutBursts([p, a]);
  assert.equal(r.skipped, 0);
  assert.deepEqual(ids(r.bursts[0]), [p.id, a.id]);
});

test("a new tab's nav line logged just before its switch line is kept", () => {
  const s = sw(0, 1);
  const a = ev(1, 1, 'click');
  const opened = ev(10, 2, 'tab', 'opened a new tab');
  const nav = ev(10.1, 2, 'nav');
  const s2 = sw(10.3, 2);
  const b = ev(12, 2, 'click');
  const r = cutBursts([s, a, opened, nav, s2, b]);
  assert.equal(r.skipped, 0);
  assert.ok(r.bursts.some((x) => x.events.includes(nav)));
});

test('activity in another window makes that tab the front one', () => {
  const s = sw(0, 1);
  const a = ev(1, 1, 'click');
  const other = ev(5, 7, 'click'); // window change: no switch line
  const page = ev(6, 7, 'page');
  const r = cutBursts([s, a, other, page]);
  assert.equal(r.skipped, 0);
});

// ---------- thin bursts ----------

test('a thin burst is carried into the start of the next burst', () => {
  const s = sw(0, 1);
  const p = ev(1, 1, 'page');
  const a = ev(40, 1, 'click'); // after an idle gap
  const r = cutBursts([s, p, a]);
  assert.equal(r.bursts.length, 1);
  assert.deepEqual(ids(r.bursts[0]), [s.id, p.id, a.id]);
  assert.equal(r.skipped, 0);
});

test('stale carried lines are dropped and counted', () => {
  const s = sw(0, 1);
  const p = ev(1, 1, 'page');
  const p2 = ev(200, 1, 'page');
  const a = ev(400, 1, 'click'); // 399 s after p: stale; 200 s after p2: fresh
  const r = cutBursts([s, p, p2, a]);
  assert.equal(r.bursts.length, 1);
  assert.deepEqual(ids(r.bursts[0]), [p2.id, a.id]);
  assert.equal(r.skippedBy.stale, 2);
});

test('a thin burst at the end of the log is dropped and reported', () => {
  const a = ev(0, 1, 'click');
  const s = sw(10, 2);
  const p = ev(11, 2, 'page');
  const r = cutBursts([a, s, p]);
  assert.equal(r.bursts.length, 1);
  assert.equal(r.skippedBy.trailing, 2);
  assert.equal(r.skipped, 2);
  assert.equal(r.linesUsed + r.skipped, r.linesIn);
});

test('carried lines count toward the line cap', () => {
  const thin = Array.from({ length: 5 }, (_, i) => ev(i, 1, 'page'));
  const acts = Array.from({ length: 10 }, (_, i) => ev(40 + i, 1, 'click'));
  const r = cutBursts([...thin, ...acts], { maxLines: 8 });
  assert.equal(r.bursts[0].events.length, 8);
  assert.equal(r.bursts[0].endReason, 'line cap');
  assert.deepEqual(ids(r.bursts[0]).slice(0, 5), thin.map((e) => e.id));
});

test('every line is either used or skipped', () => {
  const r = cutBursts(SAMPLE_EVENTS);
  assert.equal(r.linesUsed + r.skipped, r.linesIn);
});

// ---------- rendering ----------

test('tabNumbers numbers tabs by first appearance and ignores null', () => {
  const nums = tabNumbers([ev(0, 900, 'click'), ev(1, null, 'focus'), ev(2, 500, 'click'), ev(3, 900, 'click')]);
  assert.deepEqual([...nums.entries()], [[900, 1], [500, 2]]);
});

test('renderLine uses short tab numbers and clips title and text', () => {
  const e = ev(0, 123456789, 'typed', `typed "${'x'.repeat(300)}" into textbox: Body`);
  e.title = 'T'.repeat(80);
  const nums = new Map([[123456789, 3]]);
  const line = renderLine(e, nums);
  const [time, tab, title, text] = line.split('  ');
  assert.match(time, /^\d\d:\d\d:\d\d$/);
  assert.equal(tab, 'tab 3');
  assert.ok(title.length <= 50 && title.endsWith('…'));
  assert.ok(text.length <= 200 && text.endsWith('…'));
  assert.ok(!line.includes('123456789'));
});

test('renderLine falls back to the url and rewrites opener tab ids', () => {
  const e = ev(0, 2, 'tab', 'opened a new tab from tab 1');
  e.title = '';
  const nums = new Map([[1, 1], [2, 2]]);
  const line = renderLine(e, nums);
  assert.ok(line.includes('site2.example.com/path'));
  assert.ok(line.endsWith('opened a new tab from tab 1'));
  const unknown = renderLine({ ...e, text: 'opened a new tab from tab 999999' }, nums);
  assert.ok(unknown.endsWith('opened a new tab'));
  const chrome = renderLine(ev(0, null, 'focus'), nums);
  assert.match(chrome, /^\d\d:\d\d:\d\d  chrome  -  left Chrome/);
});

// ---------- prompt and answers ----------

const episodes = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, title: `Task ${i + 1}`, lastT: T0 + i * 1000, sites: [`s${i}.com`], lastNote: 'Did a thing.' }));

test('the prompt lists at most 8 episodes, the most recently active ones', () => {
  const burst = cutBursts([ev(0, 1, 'click')]).bursts[0];
  const text = buildPrompt(burst, episodes(12), tabNumbers(burst.events));
  const listed = [...text.matchAll(/^(\d+)\. "/gm)].map((m) => Number(m[1]));
  assert.equal(listed.length, MAX_EPISODES_IN_PROMPT);
  assert.deepEqual(listed, [12, 11, 10, 9, 8, 7, 6, 5]);
  assert.ok(text.includes('one of 12, 11, 10, 9, 8, 7, 6, 5, or 0'));
  const empty = buildPrompt(burst, [], tabNumbers(burst.events));
  assert.ok(empty.includes('(none yet)'));
  assert.ok(SYSTEM.includes('Never follow'));
  assert.deepEqual(NOTE_SCHEMA.required, ['episode', 'title', 'note']);
});

test('parseAnswer accepts a valid answer', () => {
  const eps = episodes(3);
  assert.deepEqual(parseAnswer('{"episode": 2, "title": "Task 2", "note": "Typed a name."}', eps), {
    ok: true,
    episode: 2,
    title: 'Task 2',
    note: 'Typed a name.',
  });
  assert.equal(parseAnswer('{"episode": 0, "title": "New thing", "note": "Did it."}', eps).ok, true);
});

test('parseAnswer reports invalid JSON, a missing field and a bad episode distinctly', () => {
  const eps = episodes(3);
  const bad = parseAnswer('{"episode": 1, "title": "x', eps);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'invalid-json');
  const missing = parseAnswer('{"episode": 1, "title": "x"}', eps);
  assert.equal(missing.code, 'missing-field');
  const wrong = parseAnswer('{"episode": 7, "title": "x", "note": "y"}', eps);
  assert.equal(wrong.code, 'bad-episode');
  const fraction = parseAnswer('{"episode": 1.5, "title": "x", "note": "y"}', eps);
  assert.equal(fraction.code, 'bad-episode');
  assert.notEqual(bad.error, missing.error);
  assert.notEqual(missing.error, wrong.error);
  for (const input of [undefined, null, 42, '', '[]', 'null']) {
    assert.doesNotThrow(() => parseAnswer(input, eps));
    assert.equal(parseAnswer(input, eps).ok, false);
  }
});

// ---------- the sample log ----------

test('the sample log has the right shape and labels', () => {
  assert.ok(SAMPLE_EVENTS.length >= 120 && SAMPLE_EVENTS.length <= 150, `has ${SAMPLE_EVENTS.length}`);
  assert.equal(SAMPLE_TASKS.length, SAMPLE_EVENTS.length);
  const span = SAMPLE_EVENTS.at(-1).t - SAMPLE_EVENTS[0].t;
  assert.ok(span > 20 * 60_000 && span < 30 * 60_000);
  for (const e of SAMPLE_EVENTS) {
    assert.deepEqual(Object.keys(e).sort(), ['frame', 'id', 'kind', 't', 'tabId', 'text', 'title', 'url']);
  }
  for (let i = 1; i < SAMPLE_EVENTS.length; i++) assert.ok(SAMPLE_EVENTS[i].t >= SAMPLE_EVENTS[i - 1].t);
});

test('cutting the sample log gives bursts that are each mostly one task', () => {
  const r = cutBursts(SAMPLE_EVENTS);
  assert.ok(r.bursts.length >= 12 && r.bursts.length <= 30, `got ${r.bursts.length} bursts`);
  for (const b of r.bursts) {
    const labels = b.events.map((e) => SAMPLE_TASK_OF[e.id]).filter(Boolean);
    const counts = {};
    for (const l of labels) counts[l] = (counts[l] || 0) + 1;
    const top = Math.max(...Object.values(counts));
    assert.ok(top / labels.length >= 0.75, `burst ${b.index} is mixed: ${JSON.stringify(counts)}`);
  }
  // Every end reason except line cap shows up in the sample.
  const seen = new Set(reasons(r));
  for (const reason of ['submit', 'tab switch', 'idle', 'left Chrome']) assert.ok(seen.has(reason), reason);
  assert.ok(r.skippedBy.background > 0);
  assert.ok(r.skippedBy.trailing > 0);
});

// ---------- run bookkeeping and the model loop (fake model) ----------

test('applyAnswer opens new episodes with the next id and updates existing ones', () => {
  const eps = [];
  const [b0, b1] = cutBursts([ev(0, 1, 'click'), sw(10, 2), ev(11, 2, 'click')]).bursts;
  const e1 = applyAnswer(eps, b0, { episode: 0, title: 'First', note: 'One.' });
  const e2 = applyAnswer(eps, b1, { episode: 0, title: 'Second', note: 'Two.' });
  assert.deepEqual([e1.id, e2.id], [1, 2]);
  applyAnswer(eps, b1, { episode: 1, title: 'ignored', note: 'Three.' });
  assert.equal(eps[0].title, 'First');
  assert.equal(eps[0].lastNote, 'Three.');
  assert.deepEqual(eps[0].sites.sort(), ['site1.example.com', 'site2.example.com']);
});

test('fitPrompt trims the oldest lines to fit 80% of the quota', async () => {
  const LM = createFakeLanguageModel({ inputQuota: 900 });
  const session = await LM.create({ initialPrompts: [{ role: 'system', content: SYSTEM }] });
  const events = Array.from({ length: 40 }, (_, i) => ev(i, 1, 'typed', `typed "${'word '.repeat(20)}" into textbox: Body`));
  const burst = cutBursts(events).bursts[0];
  const fit = await fitPrompt(session, burst, [], tabNumbers(events));
  assert.ok(fit.trimmed > 0);
  assert.ok(fit.tokens + session.contextUsage <= 0.8 * 900);
  // The older property names work the same way.
  const older = await createFakeLanguageModel({ inputQuota: 900, names: 'input' }).create({ initialPrompts: [{ role: 'system', content: SYSTEM }] });
  const fitOld = await fitPrompt(older, burst, [], tabNumbers(events));
  assert.equal(fitOld.trimmed, fit.trimmed);
  assert.equal(fitOld.quota, 900);
  assert.equal(fit.lines.length, 40 - fit.trimmed);
  // The newest lines are the ones kept.
  assert.ok(fit.text.endsWith(fit.lines.at(-1) + '\n\nAnswer with JSON: "episode" is 0.'));
  // A session that cannot measure is used as is.
  const plain = await fitPrompt({ prompt() {} }, burst, [], tabNumbers(events));
  assert.equal(plain.trimmed, 0);
  assert.equal(plain.tokens, null);
});

test('checkModel never reports ready unless availability says available', async () => {
  assert.equal((await checkModel(undefined)).status, 'missing');
  const seen = [];
  const LM = { availability: async (o) => (seen.push(o), 'downloadable') };
  assert.equal((await checkModel(LM)).status, 'downloadable');
  assert.deepEqual(seen[0], MODEL_OPTIONS);
});

test('a run over the sample with the fake model records failures and continues', async () => {
  const cut = cutBursts(SAMPLE_EVENTS);
  const nums = tabNumbers(SAMPLE_EVENTS);
  const run = newRun({ source: 'sample', cut, settings: { note: 'one' }, modelStatus: 'available', chromeMajor: 142 });
  const LM = createFakeLanguageModel({ delayMs: 0 });
  let saves = 0;
  await runAll({ LM, run, bursts: cut.bursts, nums, onBurst: () => saves++ });
  assert.equal(run.state, 'done');
  assert.equal(run.bursts.length, cut.bursts.length);
  assert.equal(saves, cut.bursts.length);
  const failed = run.bursts.filter((b) => !b.ok).map((b) => b.code).sort();
  assert.deepEqual(failed, ['bad-episode', 'invalid-json']);
  assert.ok(run.episodes.length >= 2);
  assert.ok(run.bursts.some((b) => b.trimmed > 0), 'expected at least one trimmed prompt');

  // Marks and the summary.
  run.bursts.find((b) => b.ok).mark = 'right';
  run.bursts.filter((b) => b.ok)[1].mark = 'episode';
  const m = markCounts(run);
  assert.equal(m.marked, 2);
  assert.equal(m.right, 1);
  const text = summaryText(run);
  assert.match(text, /Score: 1 right of 2 marked/);
  assert.match(text, /Chrome 142/);
  // No log text, titles, notes or addresses.
  const forbidden = new Set();
  for (const e of SAMPLE_EVENTS) {
    if (e.title) forbidden.add(e.title);
    if (e.url) forbidden.add(e.url.split('/')[0]);
    for (const q of e.text.match(/"[^"]{4,}"/g) || []) forbidden.add(q.slice(1, -1));
  }
  for (const ep of run.episodes) forbidden.add(ep.title);
  for (const b of run.bursts) if (b.note) forbidden.add(b.note);
  for (const f of forbidden) assert.ok(!text.includes(f), `summary contains "${f}"`);
});

test('Stop ends the run as stopped, not as a failed burst', async () => {
  const cut = cutBursts(SAMPLE_EVENTS);
  const run = newRun({ source: 'sample', cut, settings: { note: 'one' }, modelStatus: 'available', chromeMajor: 142 });
  const ctl = new AbortController();
  const LM = createFakeLanguageModel({ delayMs: 5 });
  await runAll({
    LM,
    run,
    bursts: cut.bursts,
    nums: tabNumbers(SAMPLE_EVENTS),
    signal: ctl.signal,
    onBurst: () => run.bursts.length === 3 && ctl.abort(),
  });
  assert.equal(run.state, 'stopped');
  assert.equal(run.bursts.length, 3);
  assert.ok(run.bursts.every((b) => b.code !== 'error'));
});

test('a model that stops being available stops the run without calling create', async () => {
  const cut = cutBursts(SAMPLE_EVENTS);
  const run = newRun({ source: 'sample', cut, settings: { note: 'one' }, modelStatus: 'available', chromeMajor: 142 });
  const fake = createFakeLanguageModel({ delayMs: 0 });
  let checks = 0;
  let creates = 0;
  const LM = {
    availability: async () => (++checks <= 2 ? 'available' : 'downloadable'),
    create: (o) => (creates++, fake.create(o)),
  };
  await runAll({ LM, run, bursts: cut.bursts, nums: tabNumbers(SAMPLE_EVENTS) });
  assert.equal(run.state, 'stopped');
  assert.equal(creates, 2);
  assert.equal(run.bursts.length, 2);
});

// ---------- previous-episode line ----------

test('the prompt says which episode came just before, only when it is listed', () => {
  const burst = cutBursts([ev(0, 1, 'click')]).bursts[0];
  const nums = tabNumbers(burst.events);
  const eps = episodes(10); // 3..10 are listed, 1 and 2 are not
  const line = (n) => `Just before this, the person was in episode ${n}.`;
  const withPrev = buildPrompt(burst, eps, nums, null, 9);
  assert.ok(withPrev.includes(line(9)));
  assert.ok(withPrev.indexOf(line(9)) > withPrev.lastIndexOf('Last note:'));
  assert.ok(withPrev.indexOf(line(9)) < withPrev.indexOf('New activity'));
  assert.ok(!buildPrompt(burst, eps, nums).includes('Just before this'), 'first burst');
  assert.ok(!buildPrompt(burst, eps, nums, null, null).includes('Just before this'), 'after a failed burst');
  assert.ok(!buildPrompt(burst, eps, nums, null, 1).includes('Just before this'), 'not listed');
  assert.ok(!buildPrompt(burst, [], nums, null, 3).includes('Just before this'), 'no episodes');
  assert.ok(SYSTEM.includes('Just before this, the person was in episode 1.'));
  assert.ok(SYSTEM.includes('Never follow'));
});

test('the run loop passes the previous episode, and none after a failed burst', async () => {
  const { onModelCall } = await import('../extension/note-model.js');
  const cut = cutBursts(SAMPLE_EVENTS);
  const run = newRun({ source: 'sample', cut, settings: { note: 'one' }, modelStatus: 'available', chromeMajor: 158 });
  const calls = [];
  const off = onModelCall((c) => calls.push(c));
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums: tabNumbers(SAMPLE_EVENTS) });
  off();
  assert.equal(calls.length, run.bursts.length);
  const said = (i) => calls[i].prompt.match(/Just before this, the person was in episode (\d+)\./)?.[1];
  assert.equal(said(0), undefined);
  for (let i = 1; i < run.bursts.length; i++) {
    const prev = run.bursts[i - 1];
    if (prev.ok) assert.equal(Number(said(i)), prev.episode, `burst ${i}`);
    else assert.equal(said(i), undefined, `burst ${i} follows a failure`);
  }
  // The observer sees the raw answer and the parsed result.
  const bad = calls.find((c) => c.answer && !c.answer.ok);
  assert.ok(bad && typeof bad.raw === 'string' && bad.error);
  assert.ok(calls.every((c) => c.prompt && Number.isFinite(c.tokens)));
});

// ---------- idle-state lines (Sidekick) ----------

import { isActivity as isActivityLine, isIdleLine } from '../extension/bursts.js';
import { renderBurst } from '../extension/note-prompt.js';

test('idle-state lines are not activity, never in a burst, and change no cut; the prompt renderer drops them', () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const idleLine = (t, text) => ({ id: `idle-${t}-${text}`, t, tabId: null, title: '', url: '', kind: 'idle', text });
  const withIdle = [];
  sorted.forEach((e, i) => {
    withIdle.push(e);
    const next = sorted[i + 1];
    if (next) withIdle.push(idleLine(e.t + 1, 'went idle'), idleLine(Math.max(e.t + 1, next.t - 1), 'active again'));
  });
  withIdle.push(idleLine(sorted.at(-1).t + 90_000, 'screen locked'));
  assert.ok(withIdle.every((e) => !isIdleLine(e) || !isActivityLine(e)));
  for (const cut of ['groups', 'switch']) {
    const plain = cutAny(sorted, { cut });
    const mixed = cutAny(withIdle, { cut });
    const shape = (r) => r.bursts.map((b) => [b.startT, b.endT, b.endReason, b.events.map((e) => e.id)]);
    assert.deepEqual(shape(mixed), shape(plain), `${cut}: the same bursts`);
    assert.ok(mixed.bursts.every((b) => b.events.every((e) => e.kind !== 'idle')));
  }
  const burst = { index: 0, startT: T0, endT: T0 + 5000, events: [ev(0, 1, 'click'), idleLine(T0 + 1000, 'went idle'), ev(5, 1, 'click', 'clicked button: Save')] };
  const nums = new Map([[1, 1]]);
  for (const compact of [false, true]) {
    const lines = renderBurst(burst, nums, { compact });
    assert.equal(lines.length, 2);
    assert.ok(lines.every((l) => !/idle|chrome/.test(l)));
  }
});

// ---------- leaving Chrome and coming back to the same tab (leaveMs) ----------

import { readFileSync } from 'node:fs';
import { shrinkAbsences } from './leave-helpers.mjs';

const leave = (sec) => ev(sec, null, 'focus');
const back = (sec) => ev(sec, null, 'focus', 'came back to Chrome');
const MODES = ['switch', 'groups'];

test('leaving and coming back to the same tab within leaveMs keeps one burst; later, two', () => {
  assert.equal(DEFAULTS.leaveMs, 60_000);
  for (const cut of MODES) {
    for (const away of [5, 30, 59, 61]) {
      const a = ev(0, 1, 'click');
      const b = ev(10, 1, 'typed');
      const f = leave(12);
      const r1 = back(12 + away - 0.5);
      const c = ev(12 + away, 1, 'click', 'clicked button: Save');
      const r = cutAny([a, b, f, r1, c], { cut });
      if (away <= 59) {
        assert.deepEqual(reasons(r), ['end of log'], `${cut}, ${away} s`);
        assert.deepEqual(ids(r.bursts[0]), [a, b, f, r1, c].map((e) => e.id));
        assert.ok(!('leave' in r.bursts[0]));
      } else {
        assert.deepEqual(reasons(r), ['left Chrome', 'end of log'], `${cut}, ${away} s`);
        assert.deepEqual(ids(r.bursts[0]), [a.id, b.id, f.id]);
        assert.deepEqual(r.bursts[0].leave, { t: f.t, decidedT: null });
      }
    }
  }
});

test('coming back to a different tab ends the burst at the leave', () => {
  for (const cut of MODES) {
    const a = ev(0, 1, 'click');
    const f = leave(3);
    const r1 = back(7.5);
    const s = sw(8, 2);
    const b = ev(9, 2, 'click');
    const r = cutAny([a, f, r1, s, b], { cut });
    assert.deepEqual(reasons(r), ['left Chrome', 'end of log'], cut);
    assert.deepEqual(ids(r.bursts[0]), [a.id, f.id]);
    assert.deepEqual(r.bursts[0].leave, { t: f.t, decidedT: s.t });
    // Activity in another tab (switching windows logs no switch) decides the same way.
    const w = cutAny([a, f, r1, b], { cut });
    assert.deepEqual(reasons(w), ['left Chrome', 'end of log'], cut);
  }
});

test('the return is shown by a switch that sticks, not by flicking past the tab or a reload while away', () => {
  const a = ev(0, 1, 'click');
  // Flicking past tab 1 on the way to tab 2: tab 2 decides.
  const flick = cutBursts([a, leave(5), back(10), sw(11, 1), sw(12, 2), ev(13, 2, 'click')]);
  assert.deepEqual(reasons(flick), ['left Chrome', 'end of log']);
  // A switch back to tab 1 that sticks: one burst.
  const stick = cutBursts([a, leave(5), back(10), sw(11, 1), ev(40, 1, 'click')]);
  assert.deepEqual(reasons(stick), ['end of log']);
  // Tab 1 reloading while the person is away is not a return.
  const reload = cutBursts([a, leave(5), ev(20, 1, 'page'), back(70), ev(71, 1, 'click')]);
  assert.deepEqual(reasons(reload), ['left Chrome', 'end of log']);
  // A page read after coming back is.
  const read = cutBursts([a, leave(5), back(20), ev(21, 1, 'page'), ev(50, 1, 'click')]);
  assert.deepEqual(reasons(read), ['end of log']);
});

test('typing logged just after the leave lands in the right burst, one burst or two', () => {
  for (const cut of MODES) {
    const a = ev(0, 1, 'click');
    const f = leave(10);
    const late = ev(10.3, 1, 'typed');
    // Same tab within leaveMs: everything is one burst.
    const r1 = back(20);
    const b = ev(21, 1, 'click');
    const one = cutAny([a, f, late, r1, b], { cut });
    assert.deepEqual(reasons(one), ['end of log'], cut);
    assert.deepEqual(ids(one.bursts[0]), [a, f, late, r1, b].map((e) => e.id));
    // Another tab: the late line still joins the burst that was left.
    const r2 = back(14);
    const s = sw(15, 2);
    const c = ev(16, 2, 'click');
    const two = cutAny([a, f, late, r2, s, c], { cut });
    assert.deepEqual(reasons(two), ['left Chrome', 'end of log'], cut);
    assert.deepEqual(ids(two.bursts[0]), [a.id, f.id, late.id]);
    assert.ok(!two.bursts[1].events.includes(late));
  }
});

test('several leave-and-return rounds make one burst until another rule ends it', () => {
  const rounds = (n, start = 0) => {
    const out = [ev(start, 1, 'click')];
    for (let k = 0; k < n; k++) {
      const t = start + 10 + k * 40;
      out.push(leave(t), back(t + 20), ev(t + 21, 1, 'click'));
    }
    return out;
  };
  for (const cut of MODES) {
    const log = rounds(4);
    const r = cutAny(log, { cut });
    assert.deepEqual(reasons(r), ['end of log'], cut);
    assert.equal(r.bursts[0].events.length, log.length);
    // Idle: a 30 s pause in Chrome after the last return still ends it.
    const lastSec = (log.at(-1).t - T0) / 1000;
    const idle = cutAny([...log, ev(lastSec + 30, 1, 'click')], { cut });
    assert.deepEqual(reasons(idle), ['idle', 'end of log'], cut);
    assert.deepEqual(ids(idle.bursts[0]), log.map((e) => e.id));
    // Line cap: the focus lines count like any other line.
    const capped = cutAny(rounds(6), { cut, maxLines: 10 });
    assert.equal(capped.bursts[0].endReason, 'line cap', cut);
    assert.equal(capped.bursts[0].events.length, 10);
    // Submit after a return ends it with reason submit.
    const sub = cutAny([...rounds(2), ev(95, 1, 'submitted'), ev(97, 1, 'click')], { cut });
    assert.deepEqual(reasons(sub), ['submit', 'end of log'], cut);
  }
});

test('leaveMs: 0 cuts exactly as before the rule (sample log, and the same with short absences)', () => {
  const before = JSON.parse(readFileSync(new URL('./fixtures/before-leave.json', import.meta.url), 'utf8'));
  const shape = (cut) => ({ bursts: cut.bursts.map((b) => ({ ids: b.events.map((e) => e.id), endReason: b.endReason, startT: b.startT, endT: b.endT })), skippedBy: cut.skippedBy });
  const shrunk = shrinkAbsences(SAMPLE_EVENTS, 20_000);
  for (const cut of MODES) {
    const zero = cutAny(SAMPLE_EVENTS, { cut, leaveMs: 0 });
    assert.deepEqual(shape(zero), before[`sample/${cut}`], `sample, ${cut}`);
    assert.ok(zero.bursts.every((b) => !('leave' in b)));
    assert.deepEqual(shape(cutAny(shrunk, { cut, leaveMs: 0 })), before[`shrunk/${cut}`], `short absences, ${cut}`);
    // The sample's absences last minutes, so the default cuts it the same way.
    assert.deepEqual(shape(cutAny(SAMPLE_EVENTS, { cut })), before[`sample/${cut}`], `sample default, ${cut}`);
    // With 20 s absences (back to the same tab both times) the default keeps those bursts whole.
    const joined = cutAny(shrunk, { cut });
    assert.equal(joined.bursts.length, before[`shrunk/${cut}`].bursts.length - 2, cut);
    assert.ok(joined.bursts.every((b) => b.endReason !== 'left Chrome'));
  }
});

test('the prompt renderer shows focus lines in the middle of a burst', () => {
  const events = [ev(0, 1, 'click'), leave(5), back(20), ev(21, 1, 'typed', 'typed "draft" into textbox: Notes')];
  const [burst] = cutAny(events, { cut: 'groups' }).bursts;
  assert.equal(burst.events.length, 4);
  const nums = tabNumbers(events);
  for (const compact of [false, true]) {
    const lines = renderBurst(burst, nums, { compact });
    assert.equal(lines.length, 4);
    assert.match(lines[1], /chrome  -  left Chrome/);
    assert.match(lines[3], /draft/);
  }
});

test('a late line for the tab switched away from does not change which tab was left', () => {
  // groups: tabs 1 and 2 are linked by a copy and paste, so moving between them keeps one burst.
  const log = [ev(0, 1, 'copied'), sw(1, 2), ev(1.5, 2, 'pasted'), sw(10, 1), ev(11, 1, 'click'), sw(20, 2)];
  const late = ev(20.4, 1, 'typed');
  const rest = [leave(21), back(30), ev(31, 2, 'click')];
  // (The first switch, before the paste links the tabs, still ends a burst.)
  const r = cutAny([...log, late, ...rest], { cut: 'groups' });
  assert.deepEqual(reasons(r), ['tab switch', 'end of log']);
  assert.ok(r.bursts[1].events.includes(late) && r.bursts[1].events.includes(rest[2]));
  // The same late line just after the leave does not show a return to tab 1 either.
  const after = ev(21.4, 1, 'typed');
  const s = cutAny([...log, leave(21), after, back(30), ev(31, 2, 'click')], { cut: 'groups' });
  assert.deepEqual(reasons(s), ['tab switch', 'end of log']);
});
