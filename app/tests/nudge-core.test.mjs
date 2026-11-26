// The reminder in the core: State.nudge / State.nudges, the state broadcast,
// the badge sent to the service worker, nudge-action, set-nudge-options,
// persistence across a restart, clear-memory, and ask with an episodeId.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createCore } from '../src/core.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeGenerate, fakeAvailability } from '../src/fake.js';
import { MIN_AWAY_MS } from '../src/nudge.js';
import { ev, T0 } from './helpers.mjs';

const settle = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => (i % 2 ? setImmediate(r) : setTimeout(r, 0)));
};

const SHED = { title: 'Shed plans - Notes', url: 'notes.example.com/d/shed' };
const NEWS = { title: 'Weather - News', url: 'news.example.com/weather' };

/** Two bursts of work with typing on the shed page, then a look at the news. */
function workLog() {
  return [
    ev(0, 1, 'tab', null, SHED),
    ev(2, 1, 'page', null, SHED),
    ev(10, 1, 'typed', 'typed "Six by four" into textbox: Size', SHED),
    ev(20, 1, 'click', 'clicked button: Save', SHED),
    ev(60, 1, 'click', 'clicked button: Add row', SHED),
    ev(70, 1, 'typed', 'typed "Felt roof" into textbox: Roof', SHED),
    ev(80, 1, 'click', 'clicked button: Save', SHED),
    ev(120, 3, 'tab', null, NEWS),
    ev(125, 3, 'click', 'clicked link: Tomorrow', NEWS),
  ];
}

async function makeCore({ store = createMemoryStore(), events = [] } = {}) {
  const sw = { events: events.map((e) => ({ ...e })), paused: false, badges: [] };
  const sent = [];
  const clock = { now: (events.at(-1)?.t ?? T0) + 1 };
  const send = async (msg) => {
    if (msg.to === 'sw') {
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
  const core = createCore({ showHidden: true, generate: createFakeGenerate(), availability: fakeAvailability('available'), store, send, clock: () => clock.now });
  await core.start();
  const ask = (msg) => core.handle({ to: 'core', ...msg });
  const at = (sec) => (clock.now = T0 + sec * 1000);
  const feed = async (e) => {
    clock.now = e.t;
    await ask({ type: 'event', event: { ...e } });
  };
  return { core, sw, sent, clock, ask, at, feed, store };
}

/** A core with the work filed (one episode of two bursts on the shed page), then a return to it after 25 minutes. */
async function returned(opts) {
  const c = await makeCore(opts);
  for (const e of workLog()) await c.feed(e);
  c.at(300);
  await c.core.tick();
  await settle();
  await c.feed(ev(25 * 60, 1, 'tab', null, SHED));
  c.at(25 * 60 + 5);
  c.core.nudgeTick();
  return c;
}

test('a return raises State.nudge, broadcasts state and sends badge "1"; the episode marks reach the summary', async () => {
  const c = await returned();
  const list = await c.ask({ type: 'list-episodes' });
  const shed = list.find((x) => x.burstCount === 2);
  assert.ok(shed, 'two bursts filed into one episode');
  assert.equal(shed.finished, false);
  assert.equal(shed.submittedT, null);
  const s = await c.ask({ type: 'get-state' });
  assert.ok(s.nudge, 'a reminder is waiting');
  assert.equal(s.nudge.episodeId, shed.id);
  assert.equal(s.nudge.pageTitle, SHED.title);
  assert.equal(s.nudge.burstCount, 2);
  assert.equal(s.nudge.lastNotes.length, 2);
  assert.equal(s.nudges.counts.shown, 1);
  assert.equal(s.nudges.enabled, true);
  const last = c.sent.filter((m) => m.type === 'state').at(-1);
  assert.deepEqual(last.state.nudge, s.nudge, 'the panel got a state broadcast with the reminder');
  assert.deepEqual(c.sw.badges, ['', '1'], 'cleared at start, then 1');
});

test('nudge-action: seen clears the badge only; a wrong id is ignored; catch-up drops it; then ask with its episodeId answers about it', async () => {
  const c = await returned();
  const n = (await c.ask({ type: 'get-state' })).nudge;
  let s = await c.ask({ type: 'nudge-action', id: 'n-nope', action: 'catch-up' });
  assert.deepEqual(s.nudge, n);
  s = await c.ask({ type: 'nudge-action', id: n.id, action: 'seen' });
  assert.deepEqual(s.nudge, n, 'still waiting');
  assert.equal(c.sw.badges.at(-1), '');
  s = await c.ask({ type: 'nudge-action', id: n.id, action: 'catch-up' });
  assert.equal(s.nudge, null);
  assert.equal(s.nudges.counts.caughtUp, 1);
  assert.equal(c.sent.filter((m) => m.type === 'state').at(-1).state.nudge, null);

  const before = c.sent.length;
  assert.deepEqual(await c.ask({ type: 'ask', conversationId: 'k', requestId: 'r', text: 'Where was I?', episodeId: n.episodeId }), { ok: true });
  await settle(80);
  const steps = c.sent.slice(before).filter((m) => m.type === 'agent-step').map((m) => m.step);
  // The chat gathers by code (one `search` step naming the reminder's task first), then answers about that task.
  assert.equal(steps[0].kind, 'search');
  assert.equal(steps[0].source, 'code');
  assert.match(steps[0].detail.split('\n')[0], /\(from the reminder\)$/);
  assert.equal(steps.at(-1).final, true);
  assert.equal(steps.at(-1).kind, 'answer');
  assert.equal(steps.at(-1).episodeId, n.episodeId);
});

test('set-nudge-options: clamps awayMs, switches off; settings and counts survive a restart; clear-memory keeps only enabled and awayMs', async () => {
  const store = createMemoryStore();
  const c = await returned({ store });
  const n = (await c.ask({ type: 'get-state' })).nudge;
  await c.ask({ type: 'nudge-action', id: n.id, action: 'mute' });
  let s = await c.ask({ type: 'set-nudge-options', awayMs: 5 });
  assert.equal(s.nudges.awayMs, MIN_AWAY_MS);
  s = await c.ask({ type: 'set-nudge-options', enabled: false, awayMs: 'soon' });
  assert.equal(s.nudges.enabled, false);
  assert.equal(s.nudges.awayMs, MIN_AWAY_MS, 'a non-number is ignored');
  await c.core.saved();

  const again = await makeCore({ store, events: workLog() });
  s = await again.ask({ type: 'get-state' });
  assert.deepEqual(s.nudges, { enabled: false, awayMs: MIN_AWAY_MS, counts: { shown: 1, caughtUp: 0, later: 0, muted: 1, expired: 0 } });
  assert.equal(s.nudge, null);
  const dbg = await again.ask({ type: 'export-debug' });
  assert.deepEqual(dbg.nudge.muted, [n.episodeId]);

  s = await again.ask({ type: 'clear-memory' });
  assert.deepEqual(s.nudges, { enabled: false, awayMs: MIN_AWAY_MS, counts: { shown: 0, caughtUp: 0, later: 0, muted: 0, expired: 0 } });
  await again.core.saved();
  assert.deepEqual(await store.getKv('nudge'), { enabled: false, awayMs: MIN_AWAY_MS, muted: [], counts: { shown: 0, caughtUp: 0, later: 0, muted: 0, expired: 0 } });
});

test('restart: last seen is rebuilt from the log, so work in progress is not a return', async () => {
  const store = createMemoryStore();
  const c = await makeCore({ store });
  for (const e of workLog()) await c.feed(e);
  c.at(300);
  await c.core.tick();
  await settle();
  // 30 minutes later the person is still on the shed page (no burst filed yet); the core restarts.
  const log = [...workLog(), ev(29 * 60, 1, 'tab', null, SHED), ev(30 * 60, 1, 'click', null, SHED)];
  const again = await makeCore({ store, events: log });
  await again.feed(ev(30 * 60 + 20, 1, 'click', null, SHED));
  again.at(30 * 60 + 30);
  again.core.nudgeTick();
  assert.equal((await again.ask({ type: 'get-state' })).nudge, null);
});
