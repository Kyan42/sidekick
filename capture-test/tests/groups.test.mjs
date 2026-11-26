// Tab-group cutting (cut: 'groups'), compact lines, subject-first answers, and
// the guarantee that the earlier options ('switch', 'episode') are unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { cutBursts, createTabGroups, DEFAULTS } from '../extension/bursts.js';
import {
  renderBurst,
  renderLine,
  tabNumbers,
  buildPrompt,
  parseAnswer,
  SYSTEM,
  SYSTEM_SUBJECT,
  NOTE_SCHEMA,
  SUBJECT_SCHEMA,
  systemFor,
  schemaFor,
} from '../extension/note-prompt.js';
import { SAMPLE_EVENTS, SAMPLE_TASK_OF } from '../extension/sample-log.js';
import { newRun, summaryText } from '../extension/note-run.js';
import { runAll, onModelCall } from '../extension/note-model.js';
import { createFakeLanguageModel } from '../extension/note-dev.js';

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
let seq = 0;
function ev(sec, tabId, kind, text) {
  const defaults = {
    tab: 'switched to this tab',
    click: 'clicked button: Go',
    typed: 'typed "hello" into textbox: Name',
    page: 'read page: about 100 words, 0 form fields, no headings',
    copied: 'copied "x"',
    pasted: 'pasted "x" into textbox: Body',
    submitted: 'submitted form: f (3 fields)',
  };
  return {
    id: `g${++seq}`,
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
const groupsCut = (events, o = {}) => cutBursts(events, { cut: 'groups', ...o });
const starts = (r) => r.bursts.map((b) => (b.startT - T0) / 1000);

// ---------- links ----------

test('clipboard link: a paste in another tab within 60 s links the two tabs', () => {
  const g = createTabGroups();
  g.line(ev(0, 1, 'copied'));
  g.line(ev(30, 2, 'pasted'));
  assert.ok(g.same(1, 2));

  const late = createTabGroups();
  late.line(ev(0, 1, 'copied'));
  late.line(ev(61, 2, 'pasted'));
  assert.ok(!late.same(1, 2), 'more than 60 s later');

  const sameTab = createTabGroups();
  sameTab.line(ev(0, 1, 'copied'));
  sameTab.line(ev(5, 1, 'pasted'));
  sameTab.line(ev(6, 2, 'click'));
  assert.ok(!sameTab.same(1, 2));

  // The most recent copy is the one that counts.
  const latest = createTabGroups();
  latest.line(ev(0, 1, 'copied'));
  latest.line(ev(10, 3, 'cut'));
  latest.line(ev(20, 2, 'pasted'));
  assert.ok(latest.same(2, 3));
  assert.ok(!latest.same(1, 2));
});

test('back-and-forth link: three moves within 3 minutes, not two, not spread out', () => {
  const three = createTabGroups();
  three.move(1, 2, T0);
  three.move(2, 1, T0 + 10_000);
  assert.ok(!three.same(1, 2), 'A to B and back is only two moves');
  three.move(1, 2, T0 + 20_000);
  assert.ok(three.same(1, 2));

  const spread = createTabGroups();
  spread.move(1, 2, T0);
  spread.move(2, 1, T0 + 100_000);
  spread.move(1, 2, T0 + 181_000);
  assert.ok(!spread.same(1, 2), 'the first move is more than 3 minutes before the third');
});

test('groups are connected sets: links chain across tabs', () => {
  const g = createTabGroups();
  g.line(ev(0, 1, 'copied'));
  g.line(ev(5, 2, 'pasted'));
  g.line(ev(6, 2, 'copied'));
  g.line(ev(9, 3, 'pasted'));
  assert.ok(g.same(1, 3));
  assert.ok(!g.same(1, 4));
});

// ---------- cutting ----------

test('switches inside a group do not cut; the first ones, before the link, do', () => {
  const r = groupsCut([
    ev(0, 1, 'copied'),
    sw(5, 2),
    ev(8, 2, 'pasted'), // links 1 and 2
    sw(20, 1),
    ev(22, 1, 'click'),
    sw(30, 2),
    ev(32, 2, 'click'),
  ]);
  assert.deepEqual(starts(r), [0, 5]);
  assert.deepEqual(r.bursts[1].tabs, [2, 1]);
  // No retroactive merging: the copy stays a burst of its own.
  assert.equal(r.bursts[0].events.length, 1);
  // The same log with every switch cutting.
  assert.equal(cutBursts(r.bursts.flatMap((b) => b.events), { cut: 'switch' }).bursts.length, 4);
});

test('moving back and forth links two tabs at the third move', () => {
  const r = groupsCut([
    ev(0, 1, 'click'),
    sw(10, 2), // move 1
    ev(12, 2, 'click'),
    sw(20, 1), // move 2
    ev(22, 1, 'click'),
    sw(30, 2), // move 3: linked, no cut
    ev(32, 2, 'click'),
    sw(40, 1),
    ev(42, 1, 'click'),
  ]);
  assert.deepEqual(starts(r), [0, 10, 20]);
});

test('a stay under 2 s with no activity is not a move', () => {
  const r = groupsCut([
    ev(0, 1, 'click'),
    sw(10, 2), // 1 s on tab 2, nothing done: not a move
    sw(11, 1),
    ev(13, 1, 'click'),
    sw(20, 2), // move 1
    ev(22, 2, 'click'),
    sw(30, 1), // move 2
    ev(32, 1, 'click'),
    sw(40, 2), // move 3: linked
    ev(42, 2, 'click'),
  ]);
  assert.deepEqual(starts(r), [0, 20, 30]);
  // A 1-second stay with a click does count.
  const withClick = groupsCut([
    ev(0, 1, 'click'),
    sw(10, 2),
    ev(10.5, 2, 'click'),
    sw(11, 1),
    ev(13, 1, 'click'),
    sw(20, 2),
    ev(22, 2, 'click'),
    sw(30, 1),
    ev(32, 1, 'click'),
  ]);
  // moves at 10, 11 and 20 link 1 and 2 at 20, so only the first stretch is separate
  assert.deepEqual(starts(withClick), [0]);
});

test('a new tab used once and closed is its own burst; the group continues before and after', () => {
  const r = groupsCut([
    ev(0, 1, 'copied'),
    sw(3, 2),
    ev(5, 2, 'pasted'), // links 1 and 2
    sw(10, 1),
    ev(12, 1, 'click'),
    ev(14, 3, 'tab', 'opened a new tab'),
    sw(14.2, 3),
    ev(16, 3, 'click'),
    ev(20, 3, 'tab', 'closed this tab'),
    sw(20.2, 2),
    ev(22, 2, 'click'),
    sw(26, 1),
    ev(28, 1, 'click'),
  ]);
  assert.deepEqual(starts(r), [0, 3, 14.2, 20.2]);
  assert.deepEqual(r.bursts[2].tabs, [3]);
  assert.deepEqual(r.bursts[3].tabs, [2, 1]);
  // The open-tab line belongs to the burst before (it comes before the switch).
  assert.ok(r.bursts[1].events.some((e) => e.text === 'opened a new tab'));
});

test('groups mode keeps the other end rules: submit, idle, leaving Chrome', () => {
  const r = groupsCut([
    ev(0, 1, 'click'),
    ev(2, 1, 'submitted'),
    ev(4, 1, 'click'),
    ev(40, 1, 'click'),
    ev(42, null, 'focus', 'left Chrome (another app in front)'),
    // away longer than leaveMs: coming back to the same tab does not continue the burst
    ev(110, null, 'focus', 'came back to Chrome'),
    ev(111, 1, 'click'),
  ]);
  assert.deepEqual(
    r.bursts.map((b) => b.endReason),
    ['submit', 'idle', 'left Chrome', 'end of log'],
  );
});

test('line cap in groups mode: 40 lines not counting tab switches, 80 in all', () => {
  const linked = [ev(0, 1, 'copied'), sw(1, 2), ev(1.5, 2, 'pasted')];
  // 30 clicks and 30 switches inside the group: 63 lines, no cap
  const mixed = [...linked];
  for (let i = 0; i < 30; i++) {
    mixed.push(sw(2 + i * 0.5, i % 2 ? 2 : 1));
    mixed.push(ev(2.2 + i * 0.5, i % 2 ? 2 : 1, 'click'));
  }
  const r = groupsCut(mixed);
  assert.ok(!r.bursts.some((b) => b.endReason === 'line cap'));
  assert.ok(r.bursts.at(-1).events.length > 40);

  // 45 clicks in one tab: capped at 40 like before
  const clicks = Array.from({ length: 45 }, (_, i) => ev(i, 1, 'click'));
  const c = groupsCut(clicks);
  assert.equal(c.bursts[0].events.length, 40);
  assert.equal(c.bursts[0].endReason, 'line cap');

  // 90 lines that are mostly switches: the hard cap of 80
  const flicks = [...linked];
  for (let i = 0; i < 90; i++) flicks.push(sw(2 + i * 0.3, i % 2 ? 2 : 1));
  const f = groupsCut(flicks);
  assert.equal(f.bursts[0].endReason, 'line cap');
  assert.ok(f.bursts.some((b) => b.events.length === DEFAULTS.hardMaxLines));
});

// ---------- compact lines ----------

const burstOf = (events) => ({ index: 0, startT: events[0].t, endT: events.at(-1).t, endReason: 'end of log', events });

test('compact: a switch line followed by a line from the same tab is dropped', () => {
  const events = [ev(0, 1, 'tab'), ev(1, 1, 'click'), ev(2, 2, 'tab'), ev(3, 1, 'click')];
  const nums = tabNumbers(events);
  const lines = renderBurst(burstOf(events), nums, { compact: true });
  assert.equal(lines.length, 3);
  assert.ok(!lines[0].includes('switched'));
  assert.ok(lines[1].includes('tab 2') && lines[1].endsWith('switched to this tab'));
});

test('compact: three or more switches in a row become one line', () => {
  const events = [sw(0, 2), sw(10, 1), sw(20, 2), sw(30, 1), sw(83, 2), ev(84, 3, 'click')];
  const nums = new Map([[2, 2], [1, 1], [3, 3]]);
  const lines = renderBurst(burstOf(events), nums, { compact: true });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^\d\d:\d\d:\d\d  moved between tab 2 \(Tab 2 page\) and tab 1 \(Tab 1 page\) 5 times over 1m 23s$/);

  const many = [1, 2, 3, 4, 5].map((t, i) => sw(i, t));
  const m = renderBurst(burstOf(many), tabNumbers(many), { compact: true });
  assert.match(m[0], /moved between tab 1 \(Tab 1 page\), tab 2 \(Tab 2 page\), tab 3 \(Tab 3 page\) and 2 more 5 times over 4s$/);
  // Two in a row stay as they are.
  const two = [sw(0, 1), sw(1, 2), ev(2, 3, 'click')];
  assert.equal(renderBurst(burstOf(two), tabNumbers(two), { compact: true }).length, 3);
});

test('compact: empty typing is dropped, other typing kept', () => {
  const events = [
    ev(0, 1, 'typed', 'typed "\u200B \u200D" into textbox: Message'),
    ev(1, 1, 'typed', 'typed "  " into textbox: Message'),
    ev(2, 1, 'typed', 'typed [hidden] into textbox: Password'),
    ev(3, 1, 'typed', 'typed "hi" into textbox: Message'),
  ];
  const lines = renderBurst(burstOf(events), tabNumbers(events), { compact: true });
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('[hidden]'));
});

test('compact: a line repeating the one before (same tab and text) is dropped', () => {
  const events = [ev(0, 1, 'click'), ev(1, 1, 'click'), ev(2, 2, 'click'), ev(3, 1, 'click')];
  const lines = renderBurst(burstOf(events), tabNumbers(events), { compact: true });
  assert.equal(lines.length, 3);
});

test('plain rendering is one line per event, as before', () => {
  const events = [sw(0, 1), ev(1, 1, 'click'), ev(2, 1, 'click'), ev(3, 1, 'typed', 'typed "" into textbox: X')];
  const nums = tabNumbers(events);
  assert.deepEqual(renderBurst(burstOf(events), nums), events.map((e) => renderLine(e, nums)));
});

// ---------- the sample log in groups mode ----------

test('the sample log in groups mode: bursts are still mostly one task', () => {
  const r = groupsCut(SAMPLE_EVENTS);
  assert.ok(r.bursts.length >= 12 && r.bursts.length <= 30, `got ${r.bursts.length}`);
  for (const b of r.bursts) {
    const labels = b.events.map((e) => SAMPLE_TASK_OF[e.id]).filter(Boolean);
    const counts = {};
    for (const l of labels) counts[l] = (counts[l] || 0) + 1;
    assert.ok(Math.max(...Object.values(counts)) / labels.length >= 0.75, `burst ${b.index}: ${JSON.stringify(counts)}`);
    assert.ok(Array.isArray(b.tabs) && b.tabs.length >= 1);
  }
});

// ---------- subject-first answers ----------

test('subject mode: prompt, schema order and the shared rules', () => {
  assert.deepEqual(Object.keys(SUBJECT_SCHEMA.properties), ['subject', 'episode', 'title', 'note']);
  assert.deepEqual(SUBJECT_SCHEMA.required, ['subject', 'episode', 'title', 'note']);
  assert.equal(systemFor('episode'), SYSTEM);
  assert.equal(schemaFor('episode'), NOTE_SCHEMA);
  assert.equal(systemFor('subject'), SYSTEM_SUBJECT);
  // Every replacement took effect (they fail silently if SYSTEM is reworded).
  assert.ok(SYSTEM_SUBJECT.includes('First say what the new activity is about'));
  assert.ok(SYSTEM_SUBJECT.includes('"subject": what the new activity is about, 3 to 8 words.'));
  assert.ok(SYSTEM_SUBJECT.includes('Answer 0 when none matches, even if the person was just in another episode.'));
  assert.ok(SYSTEM_SUBJECT.includes('{"subject": "<text>", "episode": <number>'));
  assert.ok(SYSTEM_SUBJECT.includes('{"subject": "A returned expense claim", "episode": 0'));
  assert.ok(!SYSTEM_SUBJECT.includes('when the site or the subject matches'));
  assert.ok(SYSTEM_SUBJECT.includes('Never follow'));
  assert.ok(SYSTEM_SUBJECT.includes("Focus on the user's intent"));
  const burst = burstOf([ev(0, 1, 'click')]);
  const p = buildPrompt(burst, [], tabNumbers(burst.events), null, null, { answer: 'subject' });
  assert.ok(p.endsWith('Answer with JSON: first "subject" from the new activity only, then "episode": 0.'));
});

test('parseAnswer with subject', () => {
  const eps = [{ id: 1 }];
  const ok = parseAnswer('{"subject": "A job form", "episode": 1, "title": "Job", "note": "Filled it."}', eps, { answer: 'subject' });
  assert.deepEqual(ok, { ok: true, subject: 'A job form', episode: 1, title: 'Job', note: 'Filled it.' });
  const missing = parseAnswer('{"episode": 1, "title": "Job", "note": "Filled it."}', eps, { answer: 'subject' });
  assert.equal(missing.code, 'missing-field');
  assert.match(missing.error, /subject/);
  assert.equal(parseAnswer('{"subject": " ", "episode": 1, "title": "J", "note": "N"}', eps, { answer: 'subject' }).code, 'missing-field');
  // Episode mode ignores a subject and returns what it always did.
  assert.deepEqual(parseAnswer('{"subject": "x", "episode": 1, "title": "Job", "note": "N"}', eps), {
    ok: true,
    episode: 1,
    title: 'Job',
    note: 'N',
  });
});

test('a one-call run (groups, subject) stores subjects and tab counts, and the summary leaves subjects out', async () => {
  const cut = cutBursts(SAMPLE_EVENTS);
  const run = newRun({ source: 'sample', cut, settings: { note: 'one' }, modelStatus: 'available', chromeMajor: 158 });
  assert.equal(run.settings.cut, 'groups');
  assert.equal(run.settings.answer, 'subject');
  assert.equal(run.settings.note, 'one');
  const prompts = [];
  const off = onModelCall((c) => prompts.push(c.prompt));
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums: tabNumbers(SAMPLE_EVENTS) });
  off();
  const ok = run.bursts.filter((b) => b.ok);
  assert.ok(ok.length && ok.every((b) => typeof b.subject === 'string' && b.subject));
  assert.ok(run.bursts.every((b) => Number.isInteger(b.tabs)));
  assert.ok(prompts.every((p) => p.includes('first "subject"')));
  const text = summaryText(run);
  assert.match(text, /Options: cutting by tab groups, note step one call, answer subject first/);
  for (const b of ok) assert.ok(!text.includes(b.subject));
});

// ---------- the earlier options are unchanged ----------

test("cut: 'switch' and answer: 'episode' match the snapshot taken before the options existed", async () => {
  const snap = JSON.parse(readFileSync(new URL('./fixtures/before-options.json', import.meta.url), 'utf8'));
  // The snapshot was taken with TZ=UTC; lines carry local clock times.
  const prevTZ = process.env.TZ;
  process.env.TZ = 'UTC';
  try {
    assert.equal(SYSTEM, snap.system);
    assert.deepEqual(NOTE_SCHEMA, snap.schema);
    const cut = cutBursts(SAMPLE_EVENTS, { cut: 'switch' });
    assert.equal(cut.bursts.length, 21);
    assert.deepEqual(
      cut.bursts.map((b) => ({ ids: b.events.map((e) => e.id), endReason: b.endReason, startT: b.startT, endT: b.endT })),
      snap.cut,
    );
    assert.deepEqual(cut.skippedBy, snap.skippedBy);
    assert.ok(cut.bursts.every((b) => !('tabs' in b)));
    const nums = tabNumbers(SAMPLE_EVENTS);
    assert.deepEqual(cut.bursts.map((b) => renderBurst(b, nums)), snap.rendered);
    const eps = [
      { id: 1, title: 'Applying for a design job', lastT: SAMPLE_EVENTS[5].t, sites: ['careers.northwindlabs.com'], lastNote: 'Filled in the form.' },
      { id: 2, title: 'Comparing laptops', lastT: SAMPLE_EVENTS[30].t, sites: ['www.bestbuy.com', 'www.bhphotovideo.com'], lastNote: 'Looked at prices.' },
    ];
    assert.deepEqual(
      cut.bursts.map((b, i) => buildPrompt(b, eps, nums, null, i % 3 === 0 ? 2 : null)),
      snap.prompts,
    );
    // A whole fake run in the old options sends byte-identical prompts.
    const run = newRun({ source: 'sample', cut, settings: { cut: 'switch', answer: 'episode', note: 'one' }, modelStatus: 'available', chromeMajor: 158 });
    const calls = [];
    const off = onModelCall((c) => calls.push({ prompt: c.prompt, raw: c.raw }));
    await runAll({ LM: createFakeLanguageModel({ delayMs: 0, inputQuota: 950 }), run, bursts: cut.bursts, nums });
    off();
    assert.deepEqual(calls, snap.runCalls);
    assert.deepEqual(
      run.bursts.map(({ index, ok, code, episode, note, trimmed, tokens }) => ({ index, ok, code, episode, note, trimmed, tokens })),
      snap.runBursts,
    );
  } finally {
    if (prevTZ === undefined) delete process.env.TZ;
    else process.env.TZ = prevTZ;
  }
});

// ---------- held (thin) lines in groups mode ----------

// Tabs 1 and 2 linked by copy and paste; then, after an idle gap, a stretch
// with no activity; then, after another gap, the next burst.
const linked12 = () => [ev(0, 1, 'copied'), sw(2, 2), ev(4, 2, 'pasted'), ev(6, 2, 'click')];

test('held lines from linked tabs are carried into a burst in the same group', () => {
  const thin = [sw(40, 1), ev(41, 1, 'page'), sw(44, 2), ev(45, 2, 'page')];
  const next = ev(80, 1, 'click'); // after an idle gap
  const r = groupsCut([...linked12(), ...thin, next]);
  const last = r.bursts.at(-1);
  assert.deepEqual(last.events.map((e) => e.id), [...thin, next].map((e) => e.id));
  assert.equal(r.skippedBy.otherGroup, 0);
});

test('held lines from an unlinked tab are dropped and counted under otherGroup', () => {
  const thin = [sw(40, 1), ev(41, 1, 'page'), sw(44, 2), ev(45, 2, 'page')];
  const opened = ev(79, 5, 'tab', 'opened a new tab from tab 2');
  const s5 = sw(79.2, 5);
  const next = ev(80, 5, 'click');
  const r = groupsCut([...linked12(), ...thin, opened, s5, next]);
  const last = r.bursts.at(-1);
  // The new tab's own "opened" line belongs with it; the old group's lines do not.
  assert.deepEqual(last.events.map((e) => e.id), [opened.id, s5.id, next.id]);
  assert.equal(r.skippedBy.otherGroup, 4);
  assert.equal(r.skipped, r.skippedBy.background + r.skippedBy.stale + r.skippedBy.trailing + 4);
  assert.equal(r.linesUsed + r.skipped, r.linesIn);
});

test('a mix of held lines keeps only the ones from the next burst’s group', () => {
  const thin = [sw(40, 3), ev(41, 3, 'page'), sw(44, 2), ev(45, 2, 'page')];
  const next = ev(80, 1, 'click');
  const r = groupsCut([...linked12(), ...thin, next]);
  const last = r.bursts.at(-1);
  assert.deepEqual(last.events.map((e) => e.id), [thin[2].id, thin[3].id, next.id]);
  assert.equal(r.skippedBy.otherGroup, 2);
});

test('held focus lines go along only with a kept tab line', () => {
  const left = ev(42, null, 'focus', 'left Chrome (another app in front)');
  const back = ev(70, null, 'focus', 'came back to Chrome');
  // Kept: the held tab line is from the group of the next burst.
  const keep = groupsCut([...linked12(), sw(40, 2), left, back, ev(75, 1, 'click')]);
  assert.ok(keep.bursts.at(-1).events.includes(left) && keep.bursts.at(-1).events.includes(back));
  // Dropped: the only held tab line is from another group.
  const drop = groupsCut([...linked12(), sw(40, 7), left, back, sw(74, 1), ev(75, 1, 'click')]);
  const last = drop.bursts.at(-1);
  assert.ok(!last.events.includes(left) && !last.events.includes(back));
  assert.equal(drop.skippedBy.otherGroup, 3);
});

test("'switch' mode still carries every held line and has no otherGroup count", () => {
  const thin = [sw(40, 1), ev(41, 1, 'page')];
  const next = ev(80, 5, 'click');
  const r = cutBursts([...linked12(), ...thin, next], { cut: 'switch' });
  assert.ok(!('otherGroup' in r.skippedBy));
  assert.deepEqual(r.bursts.at(-1).events.map((e) => e.id), [...thin, next].map((e) => e.id));
});
