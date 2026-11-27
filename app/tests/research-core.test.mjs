// Background research in the core: State.research / State.cloud, the offer
// after leaving a task, the '?' badge and its precedence under a reminder,
// research-action, set-research-options, get-research-log, the summary and
// detail fields, export-debug, clear-memory and a restart. Made-up content,
// fake model, fake cloud, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createCore } from '../src/core.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeGenerate, fakeAvailability, createFakeCloud } from '../src/fake.js';
import { MIN_LEAVE_MS, LEAVE_MS, questionFor, STATUSES } from '../src/research.js';
import { ev, T0 } from './helpers.mjs';

const settle = async (n = 60) => {
  for (let i = 0; i < n; i++) await new Promise((r) => (i % 2 ? setImmediate(r) : setTimeout(r, 0)));
};

const FELLOW = { title: 'Apply - Corvale Fellowship', url: 'corvale.example.org/apply' };
const NEWS = { title: 'Weather - News', url: 'news.example.com/weather' };

/** Two bursts of work with typing on the fellowship form, then a look at the news (left at 120 s). */
function workLog() {
  return [
    ev(0, 1, 'tab', null, FELLOW),
    ev(2, 1, 'page', null, FELLOW),
    ev(10, 1, 'typed', 'typed "Lia" into textbox: First name', FELLOW),
    ev(20, 1, 'click', 'clicked button: Save', FELLOW),
    ev(60, 1, 'click', 'clicked button: Next', FELLOW),
    ev(70, 1, 'typed', 'typed "A short case" into textbox: Statement', FELLOW),
    ev(80, 1, 'click', 'clicked button: Save', FELLOW),
    ev(120, 3, 'tab', null, NEWS),
    ev(125, 3, 'click', 'clicked link: Tomorrow', NEWS),
  ];
}

async function makeCore({ store = createMemoryStore(), events = [], cloud = null } = {}) {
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
  const core = createCore({ showHidden: true, generate: createFakeGenerate(), availability: fakeAvailability('available'), store, send, clock: () => clock.now, cloud });
  await core.start();
  const ask = (msg) => core.handle({ to: 'core', ...msg });
  const at = (sec) => (clock.now = T0 + sec * 1000);
  const feed = async (e) => {
    clock.now = e.t;
    await ask({ type: 'event', event: { ...e } });
  };
  return { core, sw, sent, clock, ask, at, feed, store };
}

/** The work filed, then the leave considered: an offer for the fellowship task. */
async function offered(opts) {
  const c = await makeCore(opts);
  for (const e of workLog()) await c.feed(e);
  c.at(300);
  await c.core.tick();
  await settle();
  c.at(301);
  c.core.nudgeTick();
  await settle();
  return c;
}

test('State: research defaults and cloud.configured follow the injected cloud', async () => {
  const off = await makeCore();
  let s = await off.ask({ type: 'get-state' });
  assert.deepEqual(s.cloud, { configured: false });
  assert.deepEqual(s.research, { enabled: true, auto: false, leaveMs: LEAVE_MS, offer: null, open: null, running: 0, counts: { offered: 0, sent: 0, later: 0, never: 0, failed: 0 } });
  const on = await makeCore({ cloud: createFakeCloud() });
  s = await on.ask({ type: 'get-state' });
  assert.deepEqual(s.cloud, { configured: true });
  assert.deepEqual(await on.ask({ type: 'get-research-log' }), []);
});

test("leaving a task raises an offer and badge '?'; a reminder wins the badge while it waits; the offer alone sends nothing", async () => {
  const cloud = createFakeCloud();
  const c = await offered({ cloud });
  const s = await c.ask({ type: 'get-state' });
  assert.ok(s.research.offer, 'an offer waits');
  const o = s.research.offer;
  assert.equal(o.kind, 'application');
  assert.equal(o.subject, 'Corvale Fellowship');
  assert.equal(o.question, questionFor('application', 'Corvale Fellowship'));
  assert.equal(o.search, true);
  assert.deepEqual(c.sw.badges, ['', '?']);
  assert.deepEqual(c.sent.filter((m) => m.type === 'state').at(-1).state.research.offer, o, 'broadcast');
  const list = await c.ask({ type: 'list-episodes' });
  assert.equal(list.find((x) => x.id === o.episodeId).research, 'offered');
  assert.ok(list.filter((x) => x.id !== o.episodeId).every((x) => x.research === null));
  const d = await c.ask({ type: 'get-episode', id: o.episodeId });
  assert.equal(d.research, 'offered');
  assert.equal(d.researchDetail.state, 'offered');
  assert.equal(d.researchDetail.question, o.question);

  // Back on the fellowship form after 25 minutes: the reminder's '1' wins, then '?' returns when it goes.
  await c.feed(ev(25 * 60, 1, 'tab', null, FELLOW));
  c.at(25 * 60 + 5);
  c.core.nudgeTick();
  const n = (await c.ask({ type: 'get-state' })).nudge;
  assert.ok(n, 'a reminder waits');
  assert.equal(c.sw.badges.at(-1), '1');
  await c.ask({ type: 'nudge-action', id: n.id, action: 'seen' });
  assert.equal(c.sw.badges.at(-1), '', 'a seen reminder still waits: no badge, not the "?"');
  await c.ask({ type: 'nudge-action', id: n.id, action: 'catch-up' });
  assert.equal(c.sw.badges.at(-1), '?');
  for (let sec = 25 * 60 + 6; sec < 40 * 60; sec += 30) {
    c.at(sec);
    c.core.nudgeTick();
    await c.core.tick();
  }
  await settle();
  assert.equal(cloud.calls.length, 0, 'nothing reached the cloud without a send');
});

test("research-action send: replies at once with the request running; the answer lands on the task with item statuses; the log keeps it", async () => {
  const cloud = createFakeCloud();
  const c = await offered({ cloud });
  const id = (await c.ask({ type: 'get-state' })).research.offer.episodeId;
  let s = await c.ask({ type: 'research-action', episodeId: id, action: 'send', question: 'No subject in this one?' });
  assert.ok(s.research.offer, 'a bad edit: State unchanged');
  assert.equal(s.research.running, 0);
  s = await c.ask({ type: 'research-action', episodeId: id, action: 'send' });
  assert.equal(s.research.running, 1);
  assert.equal(s.research.offer, null);
  assert.equal(c.sw.badges.at(-1), '');
  await settle(120);
  s = await c.ask({ type: 'get-state' });
  assert.equal(s.research.running, 0);
  assert.equal(s.research.counts.sent, 1);
  assert.deepEqual(cloud.calls, [{ question: questionFor('application', 'Corvale Fellowship'), search: true }]);
  const d = await c.ask({ type: 'get-episode', id });
  assert.equal(d.research, 'done');
  assert.equal(d.researchDetail.state, 'done');
  assert.deepEqual(Object.keys(d.researchDetail.result).sort(), ['caveats', 'deadline', 'items', 'known', 'model', 'ms', 'searched', 'sources', 'suggestionsHtml', 'summary']);
  assert.ok(d.researchDetail.result.items.every((it) => STATUSES.includes(it.status)), 'every item checked on-device');
  const log = await c.ask({ type: 'get-research-log' });
  assert.equal(log.length, 1);
  assert.equal(log[0].episodeId, id);
  const dbg = await c.ask({ type: 'export-debug' });
  assert.deepEqual(Object.keys(dbg.research).sort(), ['auto', 'counts', 'enabled', 'leaveMs', 'open', 'records', 'sent']);
  assert.equal(dbg.research.records[id].state, 'done');
  assert.doesNotThrow(() => structuredClone(dbg));
  assert.deepEqual(await c.ask({ type: 'research-action', episodeId: 999, action: 'never' }), await c.ask({ type: 'get-state' }), 'no offer: ignored, still State');
});

test('with no cloud configured, send leaves the offer as it is', async () => {
  const c = await offered();
  const s0 = await c.ask({ type: 'get-state' });
  assert.ok(s0.research.offer);
  const s = await c.ask({ type: 'research-action', episodeId: s0.research.offer.episodeId, action: 'send' });
  assert.deepEqual(s.research, s0.research);
  assert.deepEqual(await c.ask({ type: 'get-research-log' }), []);
});

test('set-research-options clamps leaveMs; settings, records and the log survive a restart; clear-memory keeps only the options', async () => {
  const store = createMemoryStore();
  const cloud = createFakeCloud();
  const c = await offered({ store, cloud });
  const id = (await c.ask({ type: 'get-state' })).research.offer.episodeId;
  await c.ask({ type: 'research-action', episodeId: id, action: 'send' });
  await settle(120);
  let s = await c.ask({ type: 'set-research-options', leaveMs: 1, auto: true, enabled: 'yes' });
  assert.equal(s.research.leaveMs, MIN_LEAVE_MS);
  assert.equal(s.research.auto, true);
  assert.equal(s.research.enabled, true, 'a non-boolean is ignored');
  await c.core.saved();

  const again = await makeCore({ store, events: workLog(), cloud });
  s = await again.ask({ type: 'get-state' });
  assert.equal(s.research.leaveMs, MIN_LEAVE_MS);
  assert.equal(s.research.auto, true);
  assert.equal(s.research.counts.sent, 1);
  assert.equal((await again.ask({ type: 'get-research-log' })).length, 1);
  assert.equal((await again.ask({ type: 'get-episode', id })).research, 'done');

  s = await again.ask({ type: 'clear-memory' });
  assert.deepEqual(s.research, { enabled: true, auto: true, leaveMs: MIN_LEAVE_MS, offer: null, open: null, running: 0, counts: { offered: 0, sent: 0, later: 0, never: 0, failed: 0 } });
  assert.deepEqual(await again.ask({ type: 'get-research-log' }), []);
  await again.core.saved();
  const kept = await store.getKv('research');
  assert.deepEqual(kept.records, {});
  assert.deepEqual(kept.sent, []);
});

test("research-action later hides the offer and clears '?'; never declines it", async () => {
  const c = await offered({ cloud: createFakeCloud() });
  const id = (await c.ask({ type: 'get-state' })).research.offer.episodeId;
  let s = await c.ask({ type: 'research-action', episodeId: id, action: 'later' });
  assert.equal(s.research.offer, null);
  assert.equal(s.research.counts.later, 1);
  assert.equal(c.sw.badges.at(-1), '');
  assert.equal((await c.ask({ type: 'get-episode', id })).research, 'offered', 'the task keeps it');
  s = await c.ask({ type: 'research-action', episodeId: id, action: 'never' });
  assert.equal(s.research.counts.never, 1);
  assert.equal((await c.ask({ type: 'get-episode', id })).researchDetail.state, 'declined');
});
