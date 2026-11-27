// core.js: every message in CONTRACT.md, with a fake service worker and model.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createCore } from '../src/core.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeGenerate, fakeAvailability } from '../src/fake.js';
import { SAMPLE_EVENTS } from '../../capture-test/extension/sample-log.js';

const settle = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => (i % 2 ? setImmediate(r) : setTimeout(r, 0)));
};

/** A core with a fake service worker (holding the log and the pause switch) and a fake model. */
async function makeCore({ events = [], status = 'available', paused = false, store = createMemoryStore() } = {}) {
  const sw = { events: events.map((e) => ({ ...e })), paused, requests: [], badges: [] };
  const sent = [];
  const clock = { now: (events.at(-1)?.t ?? Date.UTC(2026, 0, 1)) + 1 };
  const availability = fakeAvailability(status);
  const send = async (msg) => {
    if (msg.to === 'sw') {
      sw.requests.push(msg.type);
      if (msg.type === 'get-events') return { events: sw.events };
      if (msg.type === 'get-paused') return { paused: sw.paused };
      if (msg.type === 'set-paused') return { paused: (sw.paused = !!msg.paused) };
      if (msg.type === 'clear-events') return (sw.events = []), { ok: true };
      if (msg.type === 'badge') return sw.badges.push(msg.text), { ok: true };
      throw new Error('unknown sw message');
    }
    sent.push(msg);
    return undefined;
  };
  const core = createCore({ showHidden: true, generate: createFakeGenerate(), availability, store, send, clock: () => clock.now });
  await core.start();
  return { core, sw, sent, clock, availability, ask: (msg) => core.handle({ to: 'core', ...msg }) };
}

const STATE_KEYS = ['model', 'capture', 'memory', 'work', 'cloud', 'research', 'nudge', 'nudges', 'current', 'focus', 'mark', 'attention'];

function assertState(s) {
  assert.deepEqual(Object.keys(s).sort(), [...STATE_KEYS].sort());
  assert.ok(['ready', 'downloadable', 'downloading', 'unavailable', 'checking'].includes(s.model.status));
  assert.equal(typeof s.capture.paused, 'boolean');
  assert.equal(typeof s.capture.eventCount, 'number');
  assert.ok(s.capture.lastEventT === null || typeof s.capture.lastEventT === 'number');
  assert.equal(typeof s.memory.episodeCount, 'number');
  assert.equal(typeof s.memory.burstCount, 'number');
  assert.ok(s.memory.lastNote === null || typeof s.memory.lastNote.episodeId === 'number');
  assert.deepEqual(Object.keys(s.work).sort(), ['busy', 'doing', 'waiting']);
  assert.deepEqual(s.cloud, { configured: false });
  assert.deepEqual(Object.keys(s.research).sort(), ['auto', 'counts', 'enabled', 'leaveMs', 'offer', 'open', 'running']);
  assert.deepEqual(Object.keys(s.research.counts).sort(), ['failed', 'later', 'never', 'offered', 'sent']);
  assert.ok(s.nudge === null || s.nudge.kind === 'unfinished-return');
  assert.deepEqual(Object.keys(s.nudges).sort(), ['awayMs', 'counts', 'enabled']);
  assert.deepEqual(Object.keys(s.nudges.counts).sort(), ['caughtUp', 'expired', 'later', 'muted', 'shown']);
}

test('get-state returns State; start loads the log and the pause switch from the service worker', async () => {
  const { ask, sw, sent } = await makeCore({ events: SAMPLE_EVENTS.slice(0, 10), paused: true });
  assert.deepEqual(sw.requests.slice(0, 2), ['get-paused', 'get-events']);
  const s = await ask({ type: 'get-state' });
  assertState(s);
  assert.equal(s.capture.paused, true);
  assert.equal(s.capture.eventCount, 10);
  assert.equal(s.model.status, 'ready');
  assert.ok(sent.some((m) => m.to === 'panel' && m.type === 'state'), 'a state broadcast after start');
});

test('messages for others, and unknown types, are not answered', async () => {
  const { core } = await makeCore();
  assert.equal(core.handle({ to: 'panel', type: 'get-state' }), undefined);
  assert.equal(core.handle({ to: 'sw', type: 'get-events' }), undefined);
  assert.equal(core.handle({ type: 'get-state' }), undefined);
  assert.equal(core.handle({ to: 'core', type: 'nope' }), undefined);
});

test('events: appended, deduplicated, filed into episodes; note and state broadcasts', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const { ask, sent, clock, core } = await makeCore();
  for (const e of sorted) {
    clock.now = e.t;
    await ask({ type: 'event', event: { ...e } });
    await core.tick();
  }
  await ask({ type: 'event', event: { ...sorted[0] } }); // a duplicate (forwarded during the start-up load)
  clock.now = sorted.at(-1).t + 120_000;
  await core.tick();
  await settle();
  const s = await ask({ type: 'get-state' });
  assertState(s);
  assert.equal(s.capture.eventCount, sorted.length);
  assert.equal(s.capture.lastEventT, sorted.at(-1).t);
  assert.ok(s.memory.episodeCount >= 2);
  assert.ok(s.memory.burstCount >= 5);
  const notes = sent.filter((m) => m.type === 'note');
  assert.equal(notes.length, s.memory.burstCount);
  assert.deepEqual(Object.keys(notes[0].note).sort(), ['episodeId', 'episodeTitle', 'how', 'note', 'subject', 't']);
  assert.deepEqual(s.memory.lastNote, notes.at(-1).note);
  const states = sent.filter((m) => m.type === 'state');
  assert.ok(states.some((m) => m.state.work.busy && m.state.work.doing === 'note'), 'the queue shows up in State');
  for (let i = 1; i < states.length; i++) assert.notDeepEqual(states[i].state, states[i - 1].state, 'state is sent only when it changes');

  // list-episodes and get-episode
  const list = await ask({ type: 'list-episodes' });
  assert.equal(list.length, s.memory.episodeCount);

  // State.current: one task, with its latest note and today's time
  const cur = s.current;
  assert.ok(cur, 'a current task once memory holds tasks');
  assert.deepEqual(Object.keys(cur).sort(), ['episodeId', 'lastT', 'note', 'state', 'title', 'todayMs']);
  assert.ok(cur.state === 'now' || cur.state === 'last');
  const curEp = list.find((x) => x.id === cur.episodeId);
  assert.ok(curEp, 'the current task is in memory');
  assert.equal(cur.title, curEp.title);
  const curNotes = notes.filter((m) => m.note.episodeId === cur.episodeId);
  assert.equal(cur.note.note, curNotes.at(-1).note.note, 'its latest note');
  assert.equal(cur.lastT, curNotes.at(-1).note.t);
  assert.ok(cur.todayMs >= 0);
  // Leaving Chrome: the same task stays current, but as the one worked on last.
  clock.now += 1000;
  await ask({ type: 'event', event: { id: 'test-left', t: clock.now, tabId: null, title: '', url: '', kind: 'focus', text: 'left Chrome (another app in front)' } });
  const away = (await ask({ type: 'get-state' })).current;
  assert.equal(away.state, 'last');
  assert.equal(away.episodeId, cur.episodeId);
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].lastT >= list[i].lastT, 'most recently active first');
  assert.deepEqual(Object.keys(list[0]).sort(), ['about', 'active', 'burstCount', 'desc', 'finished', 'firstT', 'hidden', 'id', 'lastT', 'research', 'sites', 'submittedT', 'suggest', 'title', 'user']);
  for (const x of list) {
    assert.equal(typeof x.finished, 'boolean');
    assert.ok(x.submittedT === null || typeof x.submittedT === 'number');
  }
  const d = await ask({ type: 'get-episode', id: list[0].id });
  assert.deepEqual(Object.keys(d).sort(), ['about', 'active', 'burstCount', 'catchUp', 'desc', 'fields', 'finished', 'firstT', 'hidden', 'id', 'lastT', 'notes', 'openQuestions', 'pages', 'research', 'researchDetail', 'sites', 'submittedT', 'suggest', 'title', 'user']);
  assert.equal(d.notes.length, d.burstCount);
  for (let i = 1; i < d.notes.length; i++) assert.ok(d.notes[i - 1].t <= d.notes[i].t, 'notes oldest first');
  assert.equal(await ask({ type: 'get-episode', id: 999 }), null);
});

test('ask: { ok: true } at once, then agent-step messages; reply and cancel', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const { ask, sent, clock, core } = await makeCore({ events: sorted });
  clock.now = sorted.at(-1).t + 120_000;
  await core.tick();
  const list = await ask({ type: 'list-episodes' });
  assert.ok(list.length > 0);
  const before = sent.length;
  const r = await ask({ type: 'ask', conversationId: 'c1', requestId: 'req-1', text: `What did I do on ${list[0].title}?` });
  assert.deepEqual(r, { ok: true });
  assert.equal(core.state().work.doing, null, 'answered before any model work');
  assert.equal(sent.slice(before).filter((m) => m.type === 'agent-step').length, 0);
  await settle(60);
  const stepMsgs = sent.filter((m) => m.type === 'agent-step' && m.conversationId === 'c1');
  assert.ok(stepMsgs.every((m) => m.requestId === 'req-1'), 'every step echoes the requestId');
  const steps = stepMsgs.map((m) => m.step);
  assert.ok(steps.length >= 1);
  for (const st of steps) {
    assert.ok(['search', 'open', 'ask', 'answer', 'handoff', 'error'].includes(st.kind));
    assert.equal(typeof st.text, 'string');
    assert.ok(['on_device', 'code'].includes(st.source));
    assert.equal(typeof st.ms, 'number');
    assert.equal(typeof st.final, 'boolean');
  }
  assert.equal(steps.at(-1).final, true);
  assert.equal(steps[0].kind, 'search');

  // reply when nothing is waiting, and cancel
  assert.equal((await ask({ type: 'reply', conversationId: 'c1', text: 'x' })).ok, true);
  assert.deepEqual(await ask({ type: 'cancel', conversationId: 'c1' }), { ok: true });
});

test('ask -> one search step from code and one answer; a reply waits for nothing; cancel drops a running answer', async () => {
  // A fake model: the planning call (with a schema) gets an empty plan, so code gathers; the answer is plain text, no schema.
  let n = 0;
  let release = null;
  const sent2 = [];
  const c2 = createCore({
    showHidden: true,
    generate: async ({ schema }) => {
      if (schema) return { text: JSON.stringify({ open: [], find: { words: '', when: 'any', status: 'any' } }), source: 'on_device' };
      n++;
      if (n === 2) await new Promise((r) => (release = r)); // the second request's call waits, so it can be cancelled
      return { text: 'Which task do you mean?', source: 'on_device' };
    },
    availability: fakeAvailability('available'),
    store: createMemoryStore(),
    send: async (m) => (m.to === 'sw' ? (m.type === 'get-events' ? { events: [] } : { paused: false }) : (sent2.push(m), undefined)),
  });
  await c2.start();
  await c2.handle({ to: 'core', type: 'ask', conversationId: 'k', requestId: 'rk', text: 'that thing' });
  await settle(40);
  let ks = sent2.filter((m) => m.type === 'agent-step').map((m) => m.step);
  assert.deepEqual(ks.map((s) => [s.kind, s.source, s.final]), [['search', 'code', false], ['answer', 'on_device', true]]);
  assert.equal(ks[1].text, 'Which task do you mean?');
  assert.ok(sent2.filter((m) => m.type === 'agent-step').every((m) => m.requestId === 'rk'));
  // The person's answer to the question is a new ask; a reply finds nothing waiting.
  assert.deepEqual(await c2.handle({ to: 'core', type: 'reply', conversationId: 'k', requestId: 'rk', text: 'the sofa' }), { ok: true, ignored: true });
  // A new ask, then cancel while its model call runs: no more steps after the search.
  await c2.handle({ to: 'core', type: 'ask', conversationId: 'k2', text: 'again' });
  await settle(40);
  const before = sent2.filter((m) => m.type === 'agent-step').length;
  assert.deepEqual(await c2.handle({ to: 'core', type: 'cancel', conversationId: 'k2' }), { ok: true });
  release?.();
  await settle(40);
  assert.equal(sent2.filter((m) => m.type === 'agent-step').length, before);
  assert.equal(n, 2);
});

test('set-paused: the service worker holds it; State follows; no filing while paused', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const { ask, sw, clock, core } = await makeCore({ events: sorted });
  const s = await ask({ type: 'set-paused', paused: true });
  await core.tick(); // a burst already being filed finishes; nothing after it
  const before = core.state().memory.burstCount;
  assertState(s);
  assert.equal(s.capture.paused, true);
  assert.equal(sw.paused, true);
  clock.now = sorted.at(-1).t + 120_000;
  await core.tick();
  assert.equal((await ask({ type: 'get-state' })).memory.burstCount, before);
  const s2 = await ask({ type: 'set-paused', paused: false });
  assert.equal(s2.capture.paused, false);
  assert.equal(sw.paused, false);
  await core.tick();
  await settle();
  assert.ok((await ask({ type: 'get-state' })).memory.burstCount > before);
});

test('clear-memory deletes episodes, bursts, notes and the event log', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const { ask, sw, clock, core } = await makeCore({ events: sorted });
  clock.now = sorted.at(-1).t + 120_000;
  await core.tick();
  assert.ok((await ask({ type: 'get-state' })).memory.episodeCount > 0);
  const s = await ask({ type: 'clear-memory' });
  assertState(s);
  assert.equal(s.memory.episodeCount, 0);
  assert.equal(s.memory.burstCount, 0);
  assert.equal(s.memory.lastNote, null);
  assert.equal(s.capture.eventCount, 0);
  assert.equal(sw.events.length, 0);
  assert.ok(sw.requests.includes('clear-events'));
  assert.deepEqual(await ask({ type: 'list-episodes' }), []);
});

test('recheck-model: State.model follows availability; nothing runs until ready', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const { ask, availability, clock, core, sent } = await makeCore({ events: sorted, status: 'downloadable' });
  let s = await ask({ type: 'get-state' });
  assert.equal(s.model.status, 'downloadable');
  assert.ok(s.model.detail);
  clock.now = sorted.at(-1).t + 120_000;
  await core.tick();
  assert.equal((await ask({ type: 'get-state' })).memory.burstCount, 0);
  // The agent reports the model is not ready instead of calling it.
  await ask({ type: 'ask', conversationId: 'q', text: 'anything' });
  await settle();
  const step = sent.filter((m) => m.type === 'agent-step').at(-1).step;
  assert.equal(step.kind, 'error');
  availability.set('downloading');
  s = await ask({ type: 'recheck-model' });
  assert.equal(s.model.status, 'downloading');
  availability.set('available');
  s = await ask({ type: 'recheck-model' });
  assertState(s);
  assert.equal(s.model.status, 'ready');
  await core.tick();
  await settle();
  assert.ok((await ask({ type: 'get-state' })).memory.burstCount > 0);
});

test('export-debug: the log and the stored memory as one structured-clone-safe object', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const { ask, clock, core } = await makeCore({ events: sorted });
  clock.now = sorted.at(-1).t + 120_000;
  await core.tick();
  await settle();
  const r = await ask({ type: 'export-debug' });
  assert.doesNotThrow(() => structuredClone(r));
  assert.deepEqual(Object.keys(r).sort(), ['bursts', 'episodes', 'events', 'exportedAt', 'extensionVersion', 'meta', 'nudge', 'research', 'state', 'stats', 'waiting']);
  assert.deepEqual(Object.keys(r.nudge).sort(), ['awayMs', 'counts', 'enabled', 'muted']);
  assert.equal(r.exportedAt, clock.now);
  assert.equal(r.extensionVersion, null, 'no chrome runtime in tests');
  assertState(r.state);
  assert.equal(r.events.length, sorted.length);
  assert.deepEqual(r.events[0], sorted[0]);
  assert.ok(r.episodes.length >= 1);
  assert.equal(r.episodes.length, r.state.memory.episodeCount);
  assert.ok('id' in r.episodes[0] && 'title' in r.episodes[0]);
  assert.ok(r.bursts.length >= r.state.memory.burstCount && r.state.memory.burstCount > 0);
  assert.ok(Array.isArray(r.meta.tabNums), 'meta is the serialised record');
  assert.deepEqual(Object.keys(r.stats).sort(), ['failed', 'lateLinesMissed', 'retries']);
  for (const v of Object.values(r.stats)) assert.equal(typeof v, 'number');
  assert.equal(r.waiting, null, 'everything settled has been filed');
  // A copy: changing it does not touch live memory.
  r.episodes[0].title = 'changed';
  assert.notEqual(core.pipeline.episodes()[0].title, 'changed');
});

test('export-debug: describes a burst that is still waiting', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  const { ask } = await makeCore({ events: sorted, status: 'downloadable' });
  const r = await ask({ type: 'export-debug' });
  assert.ok(r.waiting, 'nothing filed while the model is not ready');
  assert.equal(typeof r.waiting.startT, 'number');
  assert.equal(typeof r.waiting.endT, 'number');
  assert.ok(r.waiting.eventCount > 0);
  assert.equal(typeof r.waiting.settled, 'boolean');
});

test('events that arrive before start finishes are kept', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  let release;
  const gate = new Promise((r) => (release = r));
  const core = createCore({
    showHidden: true,
    generate: createFakeGenerate(),
    availability: fakeAvailability('available'),
    store: createMemoryStore(),
    send: async (m) => {
      if (m.to !== 'sw') return undefined;
      if (m.type === 'get-events') {
        await gate;
        return { events: sorted.slice(0, 5).map((e) => ({ ...e })) };
      }
      return { paused: false };
    },
  });
  const starting = core.start();
  await settle();
  await core.handle({ to: 'core', type: 'event', event: { ...sorted[5] } });
  await core.handle({ to: 'core', type: 'event', event: { ...sorted[4] } }); // also in the loaded log
  release();
  await starting;
  assert.equal(core.state().capture.eventCount, 6);
});
