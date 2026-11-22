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
async function makeCore({ events = [], status = 'available', paused = false } = {}) {
  const sw = { events: events.map((e) => ({ ...e })), paused, requests: [] };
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
      throw new Error('unknown sw message');
    }
    sent.push(msg);
    return undefined;
  };
  const core = createCore({ generate: createFakeGenerate(), availability, store: createMemoryStore(), send, clock: () => clock.now });
  await core.start();
  return { core, sw, sent, clock, availability, ask: (msg) => core.handle({ to: 'core', ...msg }) };
}

const STATE_KEYS = ['model', 'capture', 'memory', 'work', 'cloud'];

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
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].lastT >= list[i].lastT, 'most recently active first');
  assert.deepEqual(Object.keys(list[0]).sort(), ['about', 'active', 'burstCount', 'firstT', 'id', 'lastT', 'sites', 'title']);
  const d = await ask({ type: 'get-episode', id: list[0].id });
  assert.deepEqual(Object.keys(d).sort(), ['about', 'active', 'burstCount', 'fields', 'firstT', 'id', 'lastT', 'notes', 'pages', 'sites', 'title']);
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

test('ask -> ask step -> reply continues the same conversation; cancel stops it', async () => {
  // A fake model that asks the user first, then answers.
  let n = 0;
  const sent2 = [];
  const c2 = createCore({
    generate: async ({ prompt }) => {
      n++;
      const allowed = /^Allowed now: (.*)$/m.exec(prompt)[1].split(', ');
      const a = allowed.includes('ask_user') && !/ask_user/.test(prompt.split('Steps so far:')[1].split('Allowed now:')[0]) ? { action: 'ask_user', input: 'Which one?' } : { action: allowed.includes('answer') ? 'answer' : allowed[0], input: 'Done.' };
      return { text: JSON.stringify(a), source: 'on_device' };
    },
    availability: fakeAvailability('available'),
    store: createMemoryStore(),
    send: async (m) => (m.to === 'sw' ? (m.type === 'get-events' ? { events: [] } : { paused: false }) : (sent2.push(m), undefined)),
  });
  await c2.start();
  await c2.handle({ to: 'core', type: 'ask', conversationId: 'k', requestId: 'rk', text: 'that thing' });
  await settle(40);
  let ks = sent2.filter((m) => m.type === 'agent-step').map((m) => m.step);
  assert.deepEqual(ks.map((s) => [s.kind, s.final]), [['ask', true]]);
  assert.deepEqual(await c2.handle({ to: 'core', type: 'reply', conversationId: 'k', requestId: 'rk', text: 'the sofa' }), { ok: true });
  await settle(40);
  ks = sent2.filter((m) => m.type === 'agent-step').map((m) => m.step);
  assert.equal(ks.at(-1).final, true);
  assert.notEqual(ks.at(-1).kind, 'ask');
  assert.ok(sent2.filter((m) => m.type === 'agent-step').every((m) => m.requestId === 'rk'), 'steps after the reply keep the request id');
  // A new ask, then cancel while it waits for a reply: no more steps.
  await c2.handle({ to: 'core', type: 'ask', conversationId: 'k2', text: 'again' });
  await settle(40);
  const before = sent2.filter((m) => m.type === 'agent-step').length;
  assert.deepEqual(await c2.handle({ to: 'core', type: 'cancel', conversationId: 'k2' }), { ok: true });
  assert.deepEqual(await c2.handle({ to: 'core', type: 'reply', conversationId: 'k2', text: 'late' }), { ok: true, ignored: true });
  await settle(40);
  assert.equal(sent2.filter((m) => m.type === 'agent-step').length, before);
  assert.ok(n >= 3);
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

test('events that arrive before start finishes are kept', async () => {
  const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
  let release;
  const gate = new Promise((r) => (release = r));
  const core = createCore({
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
