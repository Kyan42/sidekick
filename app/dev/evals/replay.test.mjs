// The replay core with a fake LanguageModel, the skipped-burst counts, the
// run page's logic without the DOM, and the match-call table.
//   node --test app/dev/evals/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { replay, runAndSave, toRunFile, majorityTask, promptsFingerprint } from './replay-core.mjs';
import { matchCallTable, printMatchTable } from './match-table.mjs';
import { DESCRIBE_SYSTEM, MATCH_SYSTEM, TASK_SYSTEM } from '../../../capture-test/extension/note-two.js';
import { MODEL_OPTIONS } from '../../../capture-test/extension/note-session.js';

const loadDay = () => JSON.parse(readFileSync(new URL('./fixtures/sample-day.json', import.meta.url), 'utf8'));
const SEQ_TASK = { 1: 'A', 2: 'A', 5: 'A', 12: 'A', 9: 'B', 10: 'B', 3: 'C', 7: 'C', 4: 'D', 6: 'D', 11: 'D', 8: 'E' };
function sampleLabels(day) {
  const bursts = {};
  for (const b of day.bursts) bursts[b.seq] = { task: SEQ_TASK[b.seq], verdict: null, comment: '', activityIds: b.activityIds };
  return { version: 1, day: 'day-sample', savedAt: 0, bursts, tasks: ['A', 'B', 'C', 'D', 'E'].map((id) => ({ id, name: id, status: null })) };
}

/**
 * A fake LanguageModel. answer(kind, text, n) gives the reply; status() the availability.
 * It records every availability() and create() call.
 */
function fakeLM({ answer = null, status = () => 'available' } = {}) {
  const log = { availability: [], create: [], prompts: [] };
  let n = 0;
  const kindOf = (s) => (s === DESCRIBE_SYSTEM ? 'describe' : s === MATCH_SYSTEM ? 'match' : s === TASK_SYSTEM ? 'task' : '?');
  const session = (kind) => ({
    contextWindow: 9000,
    contextUsage: 100,
    async prompt(text) {
      n++;
      log.prompts.push({ kind, text });
      if (answer) return answer(kind, text, n);
      if (kind === 'match') return JSON.stringify({ same_task: false });
      if (kind === 'task') return JSON.stringify({ title: `Fake title ${n}`, about: `Fake about ${n}` });
      return JSON.stringify({ subject: `Fake subject ${n}`, note: `Fake note ${n}.` });
    },
    clone: () => session(kind),
    destroy() {},
  });
  return {
    log,
    async availability(o) {
      log.availability.push(o);
      return status();
    },
    async create(o) {
      log.create.push(o);
      return session(kindOf(o?.initialPrompts?.[0]?.content));
    },
  };
}

test('mixed mode: stored describe never reaches the model; match and titles do, with the extension options', async () => {
  const day = loadDay();
  const LM = fakeLM();
  const ac = new AbortController();
  const r = await replay(day, { describe: 'stored', match: 'model', LM, signal: ac.signal });
  assert.equal(r.settings.titles, 'model'); // the default with match 'model'
  assert.ok(r.finished);
  const kinds = LM.log.create.map((o) => o.initialPrompts[0].content);
  assert.ok(!kinds.includes(DESCRIBE_SYSTEM), 'no describe session was created on the real model');
  assert.ok(kinds.includes(MATCH_SYSTEM) && kinds.includes(TASK_SYSTEM));
  for (const o of LM.log.create) {
    assert.deepEqual(o.expectedInputs, MODEL_OPTIONS.expectedInputs);
    assert.deepEqual(o.expectedOutputs, MODEL_OPTIONS.expectedOutputs);
    assert.equal(o.signal, ac.signal);
    assert.deepEqual(Object.keys(o).sort(), ['expectedInputs', 'expectedOutputs', 'initialPrompts', 'signal']);
  }
  for (const o of LM.log.availability) assert.deepEqual(o, MODEL_OPTIONS);
  assert.deepEqual(r.sessionOptions.match, { ...JSON.parse(JSON.stringify(MODEL_OPTIONS)), initialPrompts: [{ role: 'system', content: 'MATCH_SYSTEM' }] });
  // The real titles are what the match prompts are built from.
  const matchPrompts = LM.log.prompts.filter((p) => p.kind === 'match');
  assert.ok(matchPrompts.length > 0);
  for (const p of matchPrompts) assert.match(p.text, /^Task: "(Fake title \d+|Email)"/);
  // Calls: real ones keep their prompt; stub describe calls are flagged and keep none.
  const real = r.calls.filter((c) => !c.stub);
  assert.equal(r.modelCalls, real.length);
  assert.equal(real.length, LM.log.prompts.length);
  assert.ok(real.every((c) => typeof c.prompt === 'string' && c.raw && c.answer?.ok && Number.isFinite(c.ms)));
  assert.ok(r.calls.filter((c) => c.stub).every((c) => c.kind === 'describe' && c.prompt === null));
  const m = real.find((c) => c.kind === 'match');
  assert.ok(m.seq != null && m.episodeId != null);
  // Per burst: candidates in the order asked, all "no" here, so every asked burst is new.
  for (const row of r.rows) {
    if (row.candidates.length) assert.equal(row.how, 'new');
    assert.equal(row.modelCalls, real.filter((c) => c.seq === row.seq).length);
  }
  const file = toRunFile(r, { day: 'day-sample', name: 't', userAgent: 'test' });
  assert.equal(file.episodes.length, r.episodes.length);
  assert.deepEqual(Object.keys(file.episodes[0]).sort(), ['about', 'bursts', 'id', 'standing', 'title']);
  assert.equal(file.counts.modelCalls, real.length);
});

test('describe "model" sends describe to the model too, and replays a burst with no stored note', async () => {
  const day = loadDay();
  const LM = fakeLM();
  const r = await replay(day, { describe: 'model', match: 'model', LM });
  assert.ok(LM.log.create.some((o) => o.initialPrompts[0].content === DESCRIBE_SYSTEM));
  assert.equal(r.skipped.noNote.length, 0);
  assert.equal(r.rows.length, day.bursts.length);
  assert.ok(r.rows.every((row) => /^Fake subject/.test(row.subject)));
});

test('stub-only replay needs no model, and refuses match "model" without one or with stub titles', async () => {
  const day = loadDay();
  const r = await replay(day, { match: 'no' });
  assert.ok(r.finished);
  assert.equal(r.modelCalls, 0);
  await assert.rejects(replay(day, { match: 'model' }), /real model/);
  await assert.rejects(replay(day, { match: 'model', titles: 'stub', LM: fakeLM() }), /titles/);
});

test('skipped bursts are counted, not dropped silently', async () => {
  const day = loadDay();
  const gone = new Set(day.bursts.find((b) => b.seq === 3).eventIds); // all of burst 3's lines
  const partial = day.bursts.find((b) => b.seq === 4).eventIds[0]; // one of burst 4's
  day.events = day.events.filter((e) => !gone.has(e.id) && e.id !== partial);
  const r = await replay(day, { match: 'no' });
  assert.deepEqual(r.skipped.missingLines, [3]);
  assert.deepEqual(r.skipped.noNote, [12]); // the fixture's burst 12 has no note
  assert.ok(r.skipped.partialLines.includes(4));
  assert.equal(r.rows.length, day.bursts.length - 2);
  assert.equal(r.done, day.bursts.length);
});

test('not available at the start: nothing is created, and the run says why', async () => {
  const LM = fakeLM({ status: () => 'downloadable' });
  const r = await replay(loadDay(), { match: 'model', LM });
  assert.equal(r.stopped.reason, 'unavailable');
  assert.equal(r.stopped.status, 'downloadable');
  assert.equal(LM.log.create.length, 0);
  assert.equal(r.rows.length, 0);
});

test('the model going away mid-run stops with the part done; a failed call is an error and the run goes on', async () => {
  let checks = 0;
  let matches = 0;
  const LM = fakeLM({
    status: () => (++checks > 12 ? 'unavailable' : 'available'),
    answer: (kind, text, n) => {
      if (kind === 'match' && ++matches === 1) throw new Error('model hiccup');
      if (kind === 'match') return JSON.stringify({ same_task: false });
      return JSON.stringify({ title: `T${n}`, about: 'A' });
    },
  });
  const r = await replay(loadDay(), { match: 'model', LM });
  assert.equal(r.stopped?.reason, 'unavailable');
  assert.ok(!r.finished);
  assert.ok(r.rows.length > 0 && r.rows.length < 11);
  const failed = r.calls.filter((c) => c.error);
  assert.equal(failed.length, 1);
  assert.match(failed[0].error, /model hiccup/);
  assert.ok(r.errorCount >= 1);
  const row = r.rows.find((x) => x.candidates.some((c) => c.error));
  assert.equal(row.candidates.find((c) => c.error).same, false); // a failed call counts as no
});

/* ---------------- the run page's logic ---------------- */

function fakeServer(day) {
  const puts = [];
  const fetch = async (url, init = {}) => {
    if (url === '/api/day/day-sample' && !init.method) return { ok: true, status: 200, json: async () => structuredClone(day) };
    if (url.startsWith('/api/run/day-sample/') && init.method === 'PUT') {
      puts.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ ok: true, file: `run-day-sample-${url.split('/').pop()}.json` }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, puts };
}

test('runAndSave: checks, runs, saves every few bursts and at the end; state holds counts only', async () => {
  const day = loadDay();
  const { fetch, puts } = fakeServer(day);
  const states = [];
  const st = await runAndSave({ LM: fakeLM(), fetch, day: 'day-sample', name: 'r1', saveEvery: 3, userAgent: 'UA', onState: (s) => states.push(s.state) });
  assert.equal(st.state, 'done');
  assert.equal(st.done, 12);
  assert.equal(st.total, 12);
  assert.ok(st.calls > 0);
  assert.equal(st.savedAs, 'run-day-sample-r1.json');
  assert.deepEqual([...new Set(states)], ['checking', 'running', 'saving', 'done']);
  assert.equal(puts.length, 4); // after bursts 3, 6, 9, and the final one
  const last = puts.at(-1);
  assert.equal(last.state, 'done');
  assert.equal(last.finished, true);
  assert.equal(last.userAgent, 'UA');
  assert.equal(last.day, 'day-sample');
  assert.equal(last.settings.match, 'model');
  assert.match(last.code.prompts, /^[0-9a-f]{8}$/); // the prompts fingerprint reaches the saved file
  assert.deepEqual(last.progress, { done: 12, total: 12 });
  for (const v of Object.values(st)) assert.ok(v == null || typeof v === 'number' || /^[\w .,()'-]*$/.test(String(v)), `state value looks like page text: ${v}`);
  const allText = JSON.stringify(st);
  for (const b of day.bursts) if (b.subject) assert.ok(!allText.includes(b.subject));
});

test('runAndSave: unavailable at the start loads nothing; going away mid-run saves the part done', async () => {
  const day = loadDay();
  let s1 = fakeServer(day);
  let st = await runAndSave({ LM: fakeLM({ status: () => 'downloading' }), fetch: s1.fetch, day: 'day-sample', name: 'r2' });
  assert.equal(st.state, 'unavailable');
  assert.equal(s1.puts.length, 0);
  let checks = 0;
  const s2 = fakeServer(day);
  st = await runAndSave({ LM: fakeLM({ status: () => (++checks > 15 ? 'unavailable' : 'available') }), fetch: s2.fetch, day: 'day-sample', name: 'r3' });
  assert.equal(st.state, 'unavailable');
  assert.equal(s2.puts.at(-1).state, 'unavailable');
  assert.ok(s2.puts.at(-1).bursts.length > 0);
  st = await runAndSave({ LM: fakeLM(), fetch: s2.fetch, day: '../x', name: 'r' });
  assert.equal(st.state, 'error');
});

/* ---------------- the match-call table ---------------- */

test('majorityTask: one top task, or a tie', () => {
  const taskOf = (s) => ({ 1: 'A', 2: 'A', 3: 'B', 4: null }[s] ?? null);
  assert.deepEqual(majorityTask([1, 2, 3, 4], taskOf), { task: 'A', count: 2, labelled: 3, tie: false, first: 'A' });
  assert.deepEqual(majorityTask([3, 1], taskOf), { task: null, count: 1, labelled: 2, tie: true, first: 'B' });
  assert.equal(majorityTask([4], taskOf).task, null);
});

test('an oracle replay of the fixture has no wrong answers in the table', async () => {
  const day = loadDay();
  const labels = sampleLabels(day);
  const r = await replay(day, { match: 'oracle', labels });
  assert.equal(r.asked.unclear, 0);
  const t = matchCallTable(toRunFile(r, {}), labels);
  assert.ok(t.judged > 0);
  assert.equal(t.wrongYes, 0);
  assert.equal(t.wrongNo, 0);
  assert.equal(t.asked, r.asked.match);
  // Flip one judged answer: exactly one wrong answer appears.
  const file = toRunFile(r, {});
  const row = file.bursts.find((b) => b.candidates.some((c) => c.same) && !matchCallTable(file, labels).wrong.length);
  const cand = row.candidates.find((c) => c.same);
  cand.same = false;
  const f = matchCallTable(file, labels);
  assert.equal(f.wrongNo, 1);
  assert.equal(f.rightYes, t.rightYes - 1);
  assert.deepEqual(f.wrong.map((w) => [w.seq, w.episodeId]), [[row.seq, cand.episodeId]]);
});

test('the match-call table on a made-up run', () => {
  const T = { 1: 'A', 2: 'A', 3: 'B', 4: 'A', 5: 'B', 6: 'B', 8: 'A' }; // 7 unlabelled
  const labels = { bursts: Object.fromEntries(Object.entries(T).map(([s, task]) => [s, { task }])) };
  const c = (episodeId, same, error = null) => ({ episodeId, same, error });
  const run = {
    episodes: [{ id: 1, title: 'Alpha work' }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 9, standing: 'mail', title: 'Email' }],
    bursts: [
      { seq: 1, episode: 1, how: 'new', candidates: [] },
      { seq: 2, episode: 1, how: 'match', candidates: [c(1, true)] }, // right yes
      { seq: 3, episode: 2, how: 'new', candidates: [c(1, false)] }, // right no
      { seq: 4, episode: 3, how: 'new', candidates: [c(2, false)] }, // right no; ep 1 (A) never offered
      { seq: 5, episode: 1, how: 'match', candidates: [c(1, true)] }, // wrong yes
      { seq: 6, episode: 4, how: 'new', candidates: [c(2, false), c(9, false)] }, // wrong no; standing left out; ep 2 declined
      { seq: 7, episode: 1, how: 'match', candidates: [c(1, true)] }, // unlabelled
      { seq: 8, episode: 5, how: 'new', candidates: [c(1, false, 'failed')] }, // ep 1 = A,A,B,(7 unlabelled): wrong no, failed
    ],
  };
  const t = matchCallTable(run, labels);
  assert.deepEqual([t.asked, t.judged, t.rightYes, t.wrongYes, t.rightNo, t.wrongNo, t.failed], [8, 6, 1, 1, 2, 2, 1]);
  assert.deepEqual(t.leftOut, { unlabelled: 1, ignored: 0, standing: 1, noLabels: 0, tie: 0 });
  assert.deepEqual(t.missed.map((m) => [m.seq, m.episodes.map((e) => [e.id, e.asked])]), [
    [4, [[1, false]]],
    [6, [[2, true]]],
    [8, [[1, true], [3, false]]],
  ]);
  const text = printMatchTable(t);
  assert.ok(!text.includes('Alpha work'), 'no titles by default');
  assert.match(text, /#4 \(A\): ep 1 never offered \[asked: 2\]/);
  assert.match(printMatchTable(t, { titles: new Map([['1', 'Alpha work']]) }), /ep 1 "Alpha work"/);
  // Ignoring task B leaves out the calls of bursts 3, 5 and 6.
  const u = matchCallTable(run, labels, { ignoreTasks: ['B'] });
  assert.equal(u.leftOut.ignored, 4);
  assert.deepEqual(u.missed.map((m) => m.seq), [4, 8]);
});

test('a look-back merge in a replay: earlier rows of the merged-away episode are rewritten and the merge is reported', async () => {
  const T = Date.UTC(2026, 0, 7, 9, 0, 0);
  const COMPOSE = { title: 'Compose - Wrenpost', url: 'mail.wrenpost.net/compose' };
  const line = (id, sec, tabId, kind, text, page) => ({ id, t: T + sec * 1000, tabId, kind, text, frame: '', ...page });
  const events = [
    line('a', 0, 1, 'typed', 'typed "Dear hiring team," into textbox: Message', COMPOSE),
    line('b', 60, 2, 'click', 'clicked link: About', { title: 'Quillstack - About', url: 'quillstack.dev/about' }),
    line('c', 120, 2, 'click', 'clicked link: Team', { title: 'Quillstack - Team', url: 'quillstack.dev/team' }),
    line('d', 200, 1, 'typed', 'typed "I have used Quillstack for a year." into textbox: Message', COMPOSE),
  ];
  const bursts = events.map((e, seq) => ({ seq, startT: e.t, endT: e.t, endReason: 'idle', eventIds: [e.id], activityIds: [e.id], ok: true, episodeId: null, how: null, subject: `Subject ${seq}`, note: `Note ${seq}.` }));
  const r = await replay({ events, bursts }, { match: 'no' });
  assert.deepEqual(r.merges, [{ seq: 3, from: 2, into: 1, word: 'quillstack', signal: 'site' }]);
  assert.deepEqual(r.rows.map((x) => x.episode), [1, 1, 1, 1]);
  assert.deepEqual(r.rows.map((x) => x.filedEpisode), [1, 2, 2, 1], 'the id at filing is kept for as-of-then lookups (match table)');
  assert.deepEqual(r.episodes.map((e) => [e.id, e.bursts]), [[1, [0, 1, 2, 3]]]);
  const file = toRunFile(r);
  assert.deepEqual(file.merges, r.merges);
  assert.deepEqual(JSON.parse(JSON.stringify(file)).merges, r.merges);
});

test('a run records a fingerprint of its prompts: 8 hex digits, stable, changed by a variant', async () => {
  const day = loadDay();
  const a = await replay(day, { match: 'no' });
  const b = await replay(day, { match: 'no' });
  assert.match(a.code.prompts, /^[0-9a-f]{8}$/);
  assert.equal(a.code.prompts, b.code.prompts);
  assert.deepEqual(toRunFile(a, {}).code, a.code);
  const plain = await promptsFingerprint();
  assert.equal(plain, a.code.prompts);
  const v1 = await promptsFingerprint({ id: 'x', system: 'Write a note.' });
  const v2 = await promptsFingerprint({ id: 'x', system: 'Write a short note.' });
  const v3 = await promptsFingerprint({ id: 'x', system: 'Write a note.', transform: (t) => t.trim() });
  assert.equal(new Set([plain, v1, v2, v3]).size, 4);
  assert.equal(await promptsFingerprint({ id: 'other name', system: 'Write a note.' }), v1); // the id is in the settings, not the code
});
