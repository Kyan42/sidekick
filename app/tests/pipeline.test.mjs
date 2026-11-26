// The live Note pipeline: the acceptance test (live replay equals the batch
// run), settling, no double filing, the cap, restart, pause and failures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { SAMPLE_EVENTS } from '../../capture-test/extension/sample-log.js';
import { createMemoryStore } from '../src/store.js';
import { createPipeline, SETTLE_MS, IDLE_MS, pageTitles } from '../src/pipeline.js';
import { createFakeGenerate } from '../src/fake.js';
import { batchRun, liveRun, batchShape, liveShape, firstDifference, fakeStack, ev } from './helpers.mjs';

const PRIVATE = fileURLToPath(new URL('../../capture-test/private/session-2-3.json', import.meta.url));

async function compareLiveAndBatch(events) {
  const batch = await batchRun(events);
  assert.equal(batch.run.state, 'done', 'the batch run finished');
  const live = await liveRun(events);
  const a = liveShape(live.pipeline);
  const b = batchShape(batch);
  const diff = firstDifference(a, b);
  return { a, b, diff, batch, live };
}

// ---------- acceptance ----------

test('acceptance: the sample log replayed live gives the same bursts and episodes as the batch run', async () => {
  const { a, b, diff } = await compareLiveAndBatch(SAMPLE_EVENTS);
  assert.ok(b.length > 5, 'the sample has bursts');
  assert.equal(diff, null, diff ?? '');
  assert.equal(a.length, b.length);
});

test('acceptance: the private session log (skipped when absent)', { skip: !existsSync(PRIVATE) && 'capture-test/private/session-2-3.json is not present' }, async () => {
  let events;
  try {
    const data = JSON.parse(readFileSync(PRIVATE, 'utf8'));
    events = Array.isArray(data) ? data : data.events;
  } catch {
    assert.fail('could not read the private log as JSON');
  }
  assert.ok(Array.isArray(events) && events.length > 0, 'the private log holds events');
  const { a, b, diff, live } = await compareLiveAndBatch(events);
  // Only counts and indices are printed, never log content.
  assert.equal(diff, null, `${diff} (late lines missed: ${live.pipeline.stats.lateLinesMissed})`);
  assert.equal(a.length, b.length);
});

// ---------- settling ----------

test('a burst followed by another is not filed until its end and the next line are 6 s old', async () => {
  const store = createMemoryStore();
  const clock = { now: 0 };
  const { LM } = fakeStack();
  const p = createPipeline({ LM, store, clock: () => clock.now });
  await p.start([]);
  // Activity in tab 1, a pause, then a switch to tab 2 with a click, then tab 3.
  const log = [ev(0, 1, 'click'), ev(1, 1, 'click', 'clicked button: Save'), ev(11, 2, 'tab'), ev(12, 2, 'click'), ev(13, 3, 'tab'), ev(14, 3, 'click')];
  for (const e of log) {
    clock.now = e.t;
    p.addEvent(e);
    await p.tick();
    assert.equal(p.filed().length, 0, 'nothing is filed while lines keep arriving within 6 s');
  }
  clock.now = log[1].t + SETTLE_MS; // the first burst's end is 6 s old, but the switch closing it is not
  await p.tick();
  assert.equal(p.filed().length, 0);
  clock.now = log[2].t + SETTLE_MS - 1;
  await p.tick();
  assert.equal(p.filed().length, 0);
  // The switch at 11 s does not stick (another follows within 5 s), so the
  // first burst runs to the click at 12 s and is closed by the switch at 13 s.
  clock.now = log[3].t + SETTLE_MS; // 6 s after its end, but only 5 s after the switch that closes it
  await p.tick();
  assert.equal(p.filed().length, 0);
  clock.now = log[4].t + SETTLE_MS;
  await p.tick();
  assert.equal(p.filed().length, 1);
  assert.equal(p.filed()[0].firstId, log[0].id);
  assert.equal(p.filed()[0].lastId, log[3].id);
  assert.equal(p.filed()[0].page, 'Page 2', 'the page its last activity was on (the click in tab 2), kept for the agent');
});

test('the last burst waits for the idle gap', async () => {
  const clock = { now: 0 };
  const { LM } = fakeStack();
  const p = createPipeline({ LM, store: createMemoryStore(), clock: () => clock.now });
  await p.start([]);
  const log = [ev(0, 1, 'click'), ev(2, 1, 'click', 'clicked link: Next')];
  for (const e of log) {
    clock.now = e.t;
    p.addEvent(e);
  }
  clock.now = log[1].t + SETTLE_MS;
  await p.tick();
  assert.equal(p.filed().length, 0, '6 s is not enough for the last burst');
  clock.now = log[1].t + IDLE_MS - 1;
  await p.tick();
  assert.equal(p.filed().length, 0);
  // A background page line keeps it waiting: something was logged.
  const bg = ev(20, 1, 'page');
  p.addEvent(bg);
  clock.now = log[1].t + IDLE_MS;
  await p.tick();
  assert.equal(p.filed().length, 0, 'a line logged within the idle gap restarts the wait');
  clock.now = bg.t + IDLE_MS;
  await p.tick();
  assert.equal(p.filed().length, 1);
});

// ---------- no double filing ----------

test('a late typed line after a switch: the next burst is still filed, nothing is filed twice', async () => {
  // Typing is logged when the field loses focus, which happens at the switch,
  // so the typed line for tab 1 arrives just after the switch to tab 2.
  const log = [
    ev(0, 1, 'click'),
    ev(3, 2, 'tab'),
    ev(3.5, 1, 'typed', 'typed "hello" into textbox: Name'),
    ev(5, 2, 'click'),
    ev(9, 2, 'click', 'clicked link: More'),
    ev(50, 2, 'click', 'clicked link: Again'),
  ];
  const { pipeline } = await liveRun(log);
  const batch = await batchRun(log);
  assert.equal(firstDifference(liveShape(pipeline), batchShape(batch)), null);
  const ids = pipeline.filed().flatMap((b) => b.activityIds);
  assert.equal(new Set(ids).size, ids.length, 'no activity line is in two filed bursts');
});

test('an idle-filed last burst that later gains a late line is not filed again', async () => {
  const log = [ev(0, 1, 'click'), ev(1, 1, 'click', 'clicked link: A'), ev(40, 2, 'tab'), ev(40.5, 1, 'typed', 'typed "late" into textbox: Notes'), ev(45, 2, 'click')];
  const { pipeline } = await liveRun(log);
  const firsts = pipeline.filed().map((b) => b.firstId);
  assert.equal(new Set(firsts).size, firsts.length);
  assert.equal(firsts.filter((f) => f === log[0].id).length, 1, 'the first burst is filed once');
  assert.equal(pipeline.stats.lateLinesMissed, 1, 'the late line is counted as missed');
});

test('re-cuts on every tick and the log cap dropping old lines neither skip nor double-file', async () => {
  // 30 one-line bursts, 40 s apart, with a cap of 25 lines: old lines leave the log as it runs.
  const log = [];
  for (let i = 0; i < 30; i++) {
    log.push(ev(i * 40, (i % 3) + 1, 'click', `clicked button: Step ${i}`, { title: `Topic ${i % 3}` }));
  }
  const capped = await liveRun(log, { maxEvents: 25 });
  const uncapped = await liveRun(log);
  assert.equal(capped.pipeline.events().length, 25);
  assert.deepEqual(
    capped.pipeline.filed().map((b) => b.firstId),
    log.map((e) => e.id),
    'every burst filed once, in order',
  );
  assert.deepEqual(liveShape(capped.pipeline), liveShape(uncapped.pipeline));
});

test('the cap with lines arriving between filings (many events per burst)', async () => {
  const log = [];
  for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++) log.push(ev(i * 60 + j, 1 + (i % 2), 'click', `clicked button: B${i} L${j}`, { title: `Area ${i % 2}` }));
  const { pipeline } = await liveRun(log, { maxEvents: 10 });
  const ids = pipeline.filed().flatMap((b) => b.activityIds);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(pipeline.filed().length, 12);
});

// ---------- restart ----------

test('restart: a new pipeline on the same store resumes from the watermark and ends as an uninterrupted run would', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const half = Math.floor(sorted.length / 2);
  const store = createMemoryStore();
  const first = await liveRun(sorted, { store, stopAfter: half });
  const filedBefore = first.pipeline.filed().length;
  assert.ok(filedBefore > 0, 'something was filed before the restart');
  // The restarted core gets the log back from the service worker as new objects.
  const second = await liveRun(sorted, { store, startAt: half });
  const whole = await liveRun(sorted);
  assert.equal(firstDifference(liveShape(second.pipeline), liveShape(whole.pipeline)), null);
  assert.equal(second.pipeline.filed().length, whole.pipeline.filed().length);
  assert.deepEqual(
    second.pipeline.episodes().map((e) => [e.id, e.title, e.bursts.length]),
    whole.pipeline.episodes().map((e) => [e.id, e.title, e.bursts.length]),
  );
  const saved = await store.load();
  assert.equal(saved.bursts.length, whole.pipeline.filed().length, 'every burst saved once');
  assert.equal(saved.meta.watermark.id, whole.pipeline.meta().watermark.id);
});

// ---------- pause, model not ready, failures, clear ----------

test('paused: nothing is filed; unpaused: filing resumes', async () => {
  let paused = true;
  const clock = { now: 0 };
  const { LM } = fakeStack();
  const p = createPipeline({ LM, store: createMemoryStore(), clock: () => clock.now, isPaused: () => paused });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  assert.equal(await p.tick(), 'paused');
  assert.equal(p.filed().length, 0);
  paused = false;
  await p.tick();
  assert.equal(p.filed().length, 1);
});

test('model not ready: nothing filed, the watermark stays, filing resumes once it is available', async () => {
  const clock = { now: 0 };
  const stack = fakeStack({ status: 'downloadable' });
  const store = createMemoryStore();
  const p = createPipeline({ LM: stack.LM, store, clock: () => clock.now });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  assert.equal(await p.tick(), 'not-ready');
  assert.equal(p.filed().length, 0);
  assert.equal((await store.load()).meta, null);
  stack.availability.set('available');
  await p.tick();
  assert.equal(p.filed().length, 1);
  assert.equal(p.episodes().length, 1);
});

test('a model that becomes unavailable halfway through a burst rolls the burst back', async () => {
  const clock = { now: 0 };
  const fake = createFakeGenerate();
  let stack;
  let calls = 0;
  // The describe call succeeds, then the model stops being available before the task call.
  const generate = async (req) => {
    const out = await fake(req);
    if (++calls === 1) stack.availability.set('downloading');
    return out;
  };
  stack = fakeStack({ generate });
  const store = createMemoryStore();
  const p = createPipeline({ LM: stack.LM, store, clock: () => clock.now });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  assert.equal(await p.tick(), 'not-ready');
  assert.equal(calls, 1);
  assert.equal(p.filed().length, 0);
  assert.equal(p.episodes().length, 0, 'the half-made episode was rolled back');
  assert.equal((await store.load()).meta, null, 'nothing saved');
  stack.availability.set('available');
  await p.tick();
  assert.equal(p.filed().length, 1);
  assert.equal(p.episodes().length, 1);
  assert.equal(p.episodes()[0].bursts.length, 1);
});

test('a burst whose describe call fails twice is filed as failed and the watermark moves on', async () => {
  const clock = { now: 0 };
  const generate = createFakeGenerate({ fail: ({ schema }) => 'subject' in (schema?.properties || {}) && 'note' in (schema?.properties || {}) });
  const stack = fakeStack({ generate });
  const notes = [];
  let slept = 0;
  const p = createPipeline({ LM: stack.LM, store: createMemoryStore(), clock: () => clock.now, onNote: (n) => notes.push(n), sleep: async () => void slept++ });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  await p.tick();
  assert.equal(p.filed().length, 1);
  assert.equal(p.filed()[0].ok, false);
  assert.equal(notes.length, 0, 'no note for a failed burst');
  assert.equal(p.burstCount(), 0);
  assert.equal(slept, 1, 'one pause, one retry');
  assert.equal(p.stats.retries, 1);
});

test('a describe call that fails once is retried after a pause and the burst is filed', async () => {
  const clock = { now: 0 };
  let describes = 0;
  const generate = createFakeGenerate({ fail: ({ schema }) => 'note' in (schema?.properties || {}) && 'subject' in (schema?.properties || {}) && ++describes === 1 });
  const stack = fakeStack({ generate });
  const pauses = [];
  const notes = [];
  const p = createPipeline({ LM: stack.LM, store: createMemoryStore(), clock: () => clock.now, onNote: (n) => notes.push(n), sleep: async (ms) => void pauses.push(ms) });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  await p.tick();
  assert.deepEqual(pauses, [1500]);
  assert.equal(describes, 2);
  assert.equal(p.filed().length, 1);
  assert.equal(p.filed()[0].ok, true);
  assert.equal(notes.length, 1);
});

test('"model not ready" during the retry rolls back instead of filing as failed', async () => {
  const clock = { now: 0 };
  let stack;
  const generate = createFakeGenerate({ fail: ({ schema }) => 'note' in (schema?.properties || {}) && 'subject' in (schema?.properties || {}) });
  stack = fakeStack({ generate });
  const p = createPipeline({ LM: stack.LM, store: createMemoryStore(), clock: () => clock.now, sleep: async () => stack.availability.set('downloadable') });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  assert.equal(await p.tick(), 'not-ready');
  assert.equal(p.filed().length, 0);
});

test('clear during a filing writes nothing back', async () => {
  const clock = { now: 0 };
  let release;
  const gate = new Promise((r) => (release = r));
  const fake = createFakeGenerate();
  const generate = async (req) => {
    await gate;
    return fake(req);
  };
  const stack = fakeStack({ generate });
  const store = createMemoryStore();
  const p = createPipeline({ LM: stack.LM, store, clock: () => clock.now });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  const running = p.tick();
  await new Promise((r) => setImmediate(r));
  await p.clear();
  release();
  assert.equal(await running, 'cleared');
  assert.equal(p.filed().length, 0);
  assert.equal(p.episodes().length, 0);
  assert.equal((await store.load()).bursts.length, 0);
});

test('notes are broadcast with the episode and how the burst was filed', async () => {
  const { notes, pipeline } = await liveRun(SAMPLE_EVENTS);
  assert.equal(notes.length, pipeline.burstCount());
  for (const n of notes) {
    assert.equal(typeof n.t, 'number');
    assert.equal(typeof n.episodeId, 'number');
    assert.ok(['place', 'link', 'standing', 'match', 'new'].includes(n.how));
    assert.ok(n.note.length > 0 && n.subject.length > 0 && n.episodeTitle.length > 0);
  }
  const d = pipeline.detail(notes[0].episodeId);
  assert.ok(d.notes.length >= 1);
  assert.ok(d.pages.length <= 8 && d.fields.length <= 8 && d.sites.length <= 4);
});

// ---------- more timing, the front tab, and cap paths ----------

test('acceptance at other tick rates and phases (250 ms; 5 s shifted)', async () => {
  const logs = [SAMPLE_EVENTS];
  if (existsSync(PRIVATE)) {
    const data = JSON.parse(readFileSync(PRIVATE, 'utf8'));
    logs.push(Array.isArray(data) ? data : data.events);
  }
  for (const [i, events] of logs.entries()) {
    const want = batchShape(await batchRun(events));
    for (const opts of [{ tickMs: 250 }, { phaseMs: 1700 }, { phaseMs: 3900 }]) {
      const { pipeline } = await liveRun(events, opts);
      const diff = firstDifference(liveShape(pipeline), want);
      assert.equal(diff, null, `log ${i}, ${JSON.stringify(opts)}: ${diff}`);
    }
  }
});

test('a background load right after a burst does not make it settle early', async () => {
  const log = [
    ev(0, 1, 'click'),
    ev(0.1, 3, 'nav', 'went to site3.example.com/p'), // a link opened in a background tab: dropped by the cutter
    ev(3, 2, 'tab'),
    ev(4, 2, 'click'),
    ev(7, 1, 'tab'), // back to tab 1 within 5 s of the switch: that switch does not stick
    ev(8, 1, 'click', 'clicked button: Again'),
  ];
  const clock = { now: 0 };
  const { LM } = fakeStack();
  const p = createPipeline({ LM, store: createMemoryStore(), clock: () => clock.now });
  await p.start([]);
  for (const e of log.slice(0, 4)) p.addEvent(e);
  clock.now = log[0].t + 6500;
  await p.tick();
  assert.equal(p.filed().length, 0, 'not filed 6.5 s after the background load: the switch at 3 s is not 6 s old');
  for (const e of log.slice(4)) {
    clock.now = e.t;
    p.addEvent(e);
    await p.tick();
  }
  clock.now = log.at(-1).t + 120_000;
  await p.tick();
  const batch = await batchRun(log);
  assert.equal(firstDifference(liveShape(p), batchShape(batch)), null);
  assert.equal(p.stats.lateLinesMissed, 0);
});

test('front(): the last switch or activity line, not a background load or a closed tab', async () => {
  const { pipeline } = await liveRun([
    ev(0, 1, 'click', 'clicked button: Compare', { title: 'Grey sofa - Comfy Home' }),
    ev(1, 1, 'click', 'clicked button: Save', { title: 'Grey sofa - Comfy Home' }),
  ]);
  const epId = pipeline.filed()[0].episodeId;
  pipeline.addEvent(ev(200, 2, 'switched', 'opened a new tab', { title: 'New Tab' }));
  pipeline.addEvent(ev(201, 1, 'tab', 'switched to this tab', { title: 'Grey sofa - Comfy Home' }));
  pipeline.addEvent(ev(202, 5, 'page', 'read page: about 10 words', { title: 'Background news' }));
  pipeline.addEvent(ev(203, 6, 'tab', 'closed this tab', { title: 'Old tab' }));
  const f = pipeline.front();
  assert.equal(f.tabId, 1);
  assert.equal(f.title, 'Grey sofa - Comfy Home');
  assert.equal(f.episodeId, epId);
  assert.equal(typeof f.episodeTitle, 'string');
});

test('cap: the watermark line leaves the log while the model is not ready; nothing is filed twice', async () => {
  const clock = { now: 0 };
  const stack = fakeStack();
  const p = createPipeline({ LM: stack.LM, store: createMemoryStore(), clock: () => clock.now, maxEvents: 8 });
  await p.start([]);
  const log = [];
  for (let i = 0; i < 20; i++) log.push(ev(i * 40, (i % 2) + 1, 'click', `clicked button: Step ${i}`, { title: `Area ${i % 2}` }));
  for (const e of log.slice(0, 3)) {
    clock.now = e.t;
    p.addEvent(e);
    await p.tick();
  }
  clock.now += 40_000;
  await p.tick();
  const filedBefore = p.filed().length;
  assert.ok(filedBefore >= 2);
  stack.availability.set('downloadable');
  for (const e of log.slice(3)) {
    clock.now = e.t;
    p.addEvent(e);
    await p.tick();
  }
  assert.equal(p.filed().length, filedBefore, 'nothing filed while not ready');
  assert.ok(!p.events().some((e) => e.id === p.meta().watermark.id), 'the watermark line has left the log');
  stack.availability.set('available');
  clock.now += 120_000;
  await p.tick();
  const ids = p.filed().flatMap((b) => b.activityIds);
  assert.equal(new Set(ids).size, ids.length, 'no activity line filed twice');
  assert.deepEqual(
    p.filed().map((b) => b.firstId),
    [...log.slice(0, filedBefore), ...log.slice(-8)].map((e) => e.id),
    'the bursts still in the log are filed in order; those that left it unfiled are gone',
  );
});

test('cap: rebuilding the note-two state mid-run (rebuildAfter: 5) changes nothing', async () => {
  const log = [];
  for (let i = 0; i < 30; i++) log.push(ev(i * 40, (i % 3) + 1, 'click', `clicked button: Step ${i}`, { title: `Topic ${i % 3}` }));
  const rebuilt = await liveRun(log, { maxEvents: 10, options: { rebuildAfter: 5 } });
  const plain = await liveRun(log, { maxEvents: 10 });
  const ids = rebuilt.pipeline.filed().flatMap((b) => b.activityIds);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(liveShape(rebuilt.pipeline), liveShape(plain.pipeline));
  assert.equal(rebuilt.pipeline.filed().length, 30);
});

test('idle-state lines change nothing: the same bursts and episodes, the same front page, and they do not hold the last burst open', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const idle = (t, text) => ({ id: `idle-${t}`, t, tabId: null, title: '', url: '', kind: 'idle', text });
  const withIdle = [...sorted];
  for (let i = 0; i < sorted.length - 1; i += 7) withIdle.push(idle(sorted[i].t + 500, i % 2 ? 'went idle' : 'active again'));
  const a = await liveRun(sorted);
  const b = await liveRun(withIdle);
  assert.equal(firstDifference(liveShape(b.pipeline), liveShape(a.pipeline)), null);
  assert.deepEqual(b.pipeline.front(), a.pipeline.front());
  assert.deepEqual(b.pipeline.episodes().map((e) => [e.id, Object.keys(e.places)]), a.pipeline.episodes().map((e) => [e.id, Object.keys(e.places)]));
  // The last burst settles after the idle gap even when an idle line came later.
  const { LM } = fakeStack();
  const clock = { now: 0 };
  const p = createPipeline({ LM, store: createMemoryStore(), clock: () => clock.now });
  const lines = [ev(0, 1, 'click'), ev(5, 1, 'click', 'clicked button: Save')];
  await p.start(lines);
  p.addEvent(idle(lines[1].t + 20_000, 'went idle'));
  clock.now = lines[1].t + IDLE_MS + 1;
  await p.tick();
  assert.equal(p.filed().length, 1);
});

// ---------- look back ----------

test('a look-back merge: stored entries re-pointed, the merged-away episode gone after a reload, onMerge once', async () => {
  const COMPOSE = { title: 'Compose - Wrenpost', url: 'mail.wrenpost.net/compose' };
  const events = [
    ev(0, 1, 'typed', 'typed "Dear hiring team," into textbox: Message', COMPOSE),
    ev(60, 2, 'click', 'clicked link: About', { title: 'Quillstack - About', url: 'quillstack.dev/about' }),
    ev(120, 2, 'click', 'clicked link: Team', { title: 'Quillstack - Team', url: 'quillstack.dev/team' }),
    ev(200, 1, 'typed', 'typed "I have used Quillstack for a year." into textbox: Message', COMPOSE),
  ];
  const store = createMemoryStore();
  const merges = [];
  const { pipeline } = await liveRun(events, { store, options: { onMerge: (m) => merges.push(m) } });
  const filed = pipeline.filed();
  assert.equal(filed.length, 4);
  assert.deepEqual(merges, [{ from: 2, into: 1 }]);
  assert.deepEqual(filed.map((b) => b.episodeId), [1, 1, 1, 1]);
  assert.deepEqual(filed[3].merged, [{ from: 2, into: 1, word: 'quillstack', signal: 'site' }]);
  assert.ok(filed.slice(0, 3).every((b) => !('merged' in b)));
  assert.equal(pipeline.meta().prevEpisode, 1);
  assert.deepEqual(pipeline.episodes().map((e) => e.id), [1]);
  assert.equal(pipeline.detail(1).notes.length, 4);
  const saved = await store.load();
  assert.deepEqual(saved.episodes.map((e) => e.id), [1]);
  assert.deepEqual(saved.bursts.map((b) => b.episodeId), [1, 1, 1, 1]);
  // A new pipeline on the same store sees the same memory.
  const again = createPipeline({ LM: fakeStack().LM, store, clock: () => events.at(-1).t + 600_000 });
  await again.start(events);
  assert.deepEqual(again.episodes().map((e) => e.id), [1]);
  assert.deepEqual(again.filed().map((b) => b.episodeId), [1, 1, 1, 1]);
  assert.ok(!again.joinPlaces(again.episodes()[0]).includes('Quillstack - About'), 'side pages do not identify the task');
});

test('a model that becomes unavailable during the task call after a look-back merge rolls the merge back', async () => {
  const COMPOSE = { title: 'Compose - Wrenpost', url: 'mail.wrenpost.net/compose' };
  const clock = { now: 0 };
  const fake = createFakeGenerate();
  let stack;
  let armed = false;
  const generate = async (req) => {
    const out = await fake(req);
    if (armed) {
      armed = false;
      stack.availability.set('downloading'); // after the describe call of the merging burst
    }
    return out;
  };
  stack = fakeStack({ generate });
  const p = createPipeline({ LM: stack.LM, store: createMemoryStore(), clock: () => clock.now });
  await p.start([]);
  const lines = [
    ev(0, 1, 'typed', 'typed "Dear hiring team," into textbox: Message', COMPOSE),
    ev(60, 2, 'click', 'clicked link: About', { title: 'Quillstack - About', url: 'quillstack.dev/about' }),
    ev(120, 2, 'click', 'clicked link: Team', { title: 'Quillstack - Team', url: 'quillstack.dev/team' }),
  ];
  for (const e of lines) {
    clock.now = e.t;
    p.addEvent(e);
    await p.tick();
  }
  clock.now = lines.at(-1).t + 60_000;
  await p.tick();
  assert.equal(p.filed().length, 3);
  const last = ev(300, 1, 'typed', 'typed "I have used Quillstack for a year." into textbox: Message', COMPOSE);
  clock.now = last.t;
  p.addEvent(last);
  armed = true;
  clock.now = last.t + 60_000;
  assert.equal(await p.tick(), 'not-ready');
  assert.deepEqual(p.episodes().map((e) => e.id), [1, 2], 'the merge was rolled back');
  assert.deepEqual(p.filed().map((b) => b.episodeId), [1, 2, 2]);
  stack.availability.set('available');
  await p.tick();
  assert.deepEqual(p.episodes().map((e) => e.id), [1]);
  assert.deepEqual(p.filed().map((b) => b.episodeId), [1, 1, 1, 1]);
});

test('page titles of an episode leave out a site’s hub pages and stored addresses', () => {
  const ep = {
    places: { 'Feed | Fernhill': 5, 'Search | Fernhill': 4, 'Maple Grove | Fernhill': 2, 'fernhill.example.com/messaging/thread/2-a8Fk3Lq9/': 3 },
    placeUrls: { 'fernhill.example.com/messaging/thread/2-a8Fk3Lq9/': true },
    transit: { 'Feed | Fernhill': 'hub' }, // "Search | Fernhill" stored before the mark
    siteCounts: { 'fernhill.example.com': 6 },
  };
  assert.deepEqual(pageTitles(ep), ['Maple Grove | Fernhill']);
});

// ---------- leaving Chrome and coming back to the same tab ----------

import { LEAVE_MS } from '../src/pipeline.js';
import { shrinkAbsences } from '../../capture-test/tests/leave-helpers.mjs';

const LEFT = (sec) => ({ ...ev(sec, null, 'focus', 'left Chrome (another app in front)'), title: '', url: '' });
const BACK = (sec) => ({ ...ev(sec, null, 'focus', 'came back to Chrome'), title: '', url: '' });

test('a burst ending in "left Chrome" is not filed until leaveMs has passed', async () => {
  assert.equal(LEAVE_MS, 60_000);
  const clock = { now: 0 };
  const { LM } = fakeStack();
  const p = createPipeline({ LM, store: createMemoryStore(), clock: () => clock.now });
  await p.start([]);
  const log = [ev(0, 1, 'click'), ev(2, 1, 'click', 'clicked button: Save'), LEFT(5), BACK(10)];
  for (const e of log) {
    clock.now = e.t;
    p.addEvent(e);
  }
  const leftT = log[2].t;
  for (const after of [SETTLE_MS, IDLE_MS + 5_000, LEAVE_MS]) {
    clock.now = leftT + after;
    await p.tick();
    assert.equal(p.filed().length, 0, `not filed ${after} ms after the leave`);
  }
  clock.now = leftT + LEAVE_MS + 1;
  await p.tick();
  assert.equal(p.filed().length, 1);
  assert.equal(p.filed()[0].endReason, 'left Chrome');
});

test('a return to the same tab within leaveMs extends the burst, and it is filed once, whole', async () => {
  const log = [
    ev(0, 1, 'click'),
    ev(3, 1, 'typed', 'typed "first part" into textbox: Message'),
    LEFT(4),
    BACK(44),
    ev(45, 1, 'typed', 'typed "second part" into textbox: Message'),
    ev(47, 1, 'click', 'clicked button: Send'),
    ev(60, 2, 'tab'),
    ev(61, 2, 'click'),
  ];
  const { pipeline } = await liveRun(log);
  const filed = pipeline.filed();
  assert.equal(filed.length, 2);
  assert.deepEqual(filed[0].eventIds, log.slice(0, 6).map((e) => e.id));
  assert.equal(filed[0].endReason, 'tab switch');
  const batch = await batchRun(log);
  assert.equal(firstDifference(liveShape(pipeline), batchShape(batch)), null);
});

test('leave and return: live and batch agree (within leaveMs, just outside it, another tab), at several tick rates', async () => {
  const around = (away, returnTab) => [
    ev(0, 1, 'click'),
    ev(2, 1, 'typed', 'typed "notes" into textbox: Body'),
    LEFT(5),
    ev(5.3, 1, 'typed', 'typed "notes, more" into textbox: Body'),
    BACK(5 + away - 0.5),
    ...(returnTab === 1 ? [] : [ev(5 + away, returnTab, 'tab')]),
    ev(5 + away + 0.5, returnTab, 'click', 'clicked button: Next'),
    ev(5 + away + 9, returnTab, 'click', 'clicked link: Details'),
    ev(5 + away + 20, 3, 'tab'),
    ev(5 + away + 21, 3, 'click'),
  ];
  const cases = {
    within: [around(59, 1), 1],
    outside: [around(61, 1), 2],
    otherTab: [around(5, 2), 2],
  };
  for (const [name, [log, burstsBeforeTab3]] of Object.entries(cases)) {
    const batch = await batchRun(log);
    const want = batchShape(batch);
    assert.equal(want.length, burstsBeforeTab3 + 1, `${name}: batch burst count`);
    // The late typing line stays with the first burst in every case.
    assert.ok(batch.cut.bursts[0].events.some((e) => e.text.includes('more')), name);
    for (const opts of [{}, { tickMs: 250 }, { phaseMs: 1700 }, { phaseMs: 3900 }]) {
      const { pipeline } = await liveRun(log, opts);
      const diff = firstDifference(liveShape(pipeline), want);
      assert.equal(diff, null, `${name}, ${JSON.stringify(opts)}: ${diff}`);
      assert.equal(pipeline.stats.lateLinesMissed, 0, name);
    }
  }
});

test('a return that looks like a switch to another tab but flicks back is not filed early', async () => {
  // The switch to tab 2 at 45 s does not stick (back to tab 1 at 48 s), so the burst goes on.
  const log = [ev(0, 1, 'click'), LEFT(5), BACK(44), ev(45, 2, 'tab'), ev(48, 1, 'tab'), ev(49, 1, 'click'), ev(55, 1, 'click', 'clicked link: More')];
  const batch = await batchRun(log);
  assert.equal(batch.cut.bursts.length, 1);
  for (const opts of [{}, { tickMs: 250 }]) {
    const { pipeline } = await liveRun(log, opts);
    assert.equal(firstDifference(liveShape(pipeline), batchShape(batch)), null, JSON.stringify(opts));
  }
});

test('acceptance: the sample log with 20 s absences, live equals batch', async () => {
  const events = shrinkAbsences(SAMPLE_EVENTS, 20_000);
  const { diff, a, b } = await compareLiveAndBatch(events);
  assert.equal(diff, null, diff ?? '');
  assert.equal(a.length, b.length);
});
