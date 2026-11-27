// Focus mode: on track, off track, the peek, the grace window and the nudge's answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { placeOf } from '../../capture-test/extension/note-two.js';
import { createFocusEngine, isNeutralPage, buildFocusPrompt, pickBackTab, GRACE_MS, PEEK_DWELL_MS, SNOOZE_MS, RENUDGE_MS } from '../src/focus.js';

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

const task = (id, title, places = [], extra = {}) => ({ id, user: true, title, desc: '', about: '', places: Object.fromEntries(places.map((p) => [p, 1])), bursts: [], ...extra });
const hidden = (id, title, places = []) => ({ id, title, about: '', places: Object.fromEntries(places.map((p) => [p, 1])), bursts: [] });

function make({ answer = () => false, eps } = {}) {
  const w = {
    now: 1_000_000,
    front: null,
    focused: true,
    idle: false,
    paused: false,
    episodes: eps ?? [task(1, 'Fellowship application', ['Fellowship form']), task(2, 'Thesis chapter', ['Draft - Docs']), hidden(3, 'Watching videos', ['Cat videos - YouTube'])],
    banners: [],
    asks: [],
    merges: [],
    saved: null,
  };
  const engine = createFocusEngine({
    episodes: () => w.episodes,
    joinPlaces: (ep) => Object.keys(ep.places || {}),
    presence: () => ({ focused: w.focused && !w.idle, inChrome: w.focused, front: w.front }),
    ask: async (req) => {
      w.asks.push(req);
      const a = answer(req.prompt);
      return a === 'fail' ? { ok: false, error: 'no' } : { ok: true, json: { on_task: a } };
    },
    isPaused: () => w.paused,
    clock: () => w.now,
    onBanner: (b) => w.banners.push(b),
    onPersist: (s) => (w.saved = s),
    merge: (from, into) => w.merges.push([from, into]),
  });
  /** Puts a page in front (tab, title, site) and ticks. */
  w.go = (tabId, title, url = 'site.example.com/p') => {
    w.front = { tabId, title, url, known: true };
    engine.tick(w.now);
  };
  /** Lets `ms` pass with a tick every second. */
  w.pass = async (ms) => {
    for (let t = 0; t < ms; t += 1000) {
      w.now += 1000;
      engine.tick(w.now);
      await settle();
    }
  };
  w.shown = () => w.banners.filter((b) => b.show);
  return { w, engine };
}

test('neutral pages: a new tab, search results, a page with no title, a page not known yet', () => {
  assert.equal(isNeutralPage({ title: 'New Tab', url: 'chrome://newtab/' }), true);
  assert.equal(isNeutralPage({ title: 'cats - Google Search', url: 'www.google.com/search?q=cats' }), true);
  assert.equal(isNeutralPage({ title: '', url: 'site.example.com' }), true);
  assert.equal(isNeutralPage({ title: 'A page', url: 'site.example.com', known: false }), true);
  assert.equal(isNeutralPage({ title: 'Cat videos - YouTube', url: 'www.youtube.com/watch?v=1' }), false);
});

test('focus needs a task; it starts for all of the person’s tasks, or the ones named', () => {
  const { w, engine } = make();
  assert.equal(engine.view().on, false);
  assert.equal(engine.set({ on: true, taskIds: [3, 99] }), false, 'a hidden task is not something to focus on');
  assert.equal(engine.set({ on: true }), true);
  assert.deepEqual(engine.view().taskIds, [1, 2]);
  engine.set({ on: false });
  engine.set({ on: true, taskIds: [2, 2, 99] });
  assert.deepEqual(engine.view().taskIds, [2]);
  assert.deepEqual([w.saved.on, w.saved.taskIds], [true, [2]]);
});

test('a page a hidden task owns is off track at once; the nudge comes after the grace window and names the tasks', async () => {
  const { w, engine } = make();
  engine.set({ on: true, taskIds: [1] });
  w.go(7, 'Fellowship form');
  assert.equal(engine.view().status, 'on');
  w.go(8, 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  assert.equal(engine.view().status, 'off');
  assert.equal(w.asks.length, 0, 'known by code: no model call');
  await w.pass(GRACE_MS - 1000);
  assert.equal(w.shown().length, 0, 'not before the grace window is over');
  await w.pass(1000);
  assert.equal(w.shown().length, 1);
  const { tabId, show } = w.shown()[0];
  assert.equal(tabId, 8);
  assert.deepEqual(show.tasks, [{ id: 1, title: 'Fellowship application' }]);
  assert.equal(show.canAttach, true);
  assert.equal(engine.view().nudge.id, show.id);
  await w.pass(60_000);
  assert.equal(w.shown().length, 1, 'one nudge per stretch');

  // Back on a focus task: the nudge is taken away, and the next detour starts a new stretch.
  w.go(7, 'Fellowship form');
  assert.deepEqual(w.banners.at(-1), { tabId: 8, show: null });
  assert.equal(engine.view().nudge, null);
  assert.equal(engine.stats().detours, 1);
});

test('another of the person’s own tasks is off track when it is not in the focus set, with no "part of" offer', async () => {
  const { w, engine } = make();
  engine.set({ on: true, taskIds: [1] });
  w.go(9, 'Draft - Docs');
  assert.equal(engine.view().status, 'off');
  await w.pass(GRACE_MS);
  assert.equal(w.shown()[0].show.canAttach, false);
});

test('an unknown page is asked about after a short stay, once; off-track time counts from arriving', async () => {
  const { w, engine } = make({ answer: () => false });
  engine.set({ on: true, taskIds: [1] });
  w.go(5, 'Celebrity gossip - Daily News', 'news.example.com/gossip');
  assert.equal(engine.view().status, 'checking');
  await w.pass(PEEK_DWELL_MS - 1000);
  assert.equal(w.asks.length, 0, 'a tab passed through is not asked about');
  await w.pass(1000);
  assert.equal(w.asks.length, 1);
  assert.equal(w.asks[0].priority, 'user');
  assert.match(w.asks[0].prompt, /1\. "Fellowship application"\./);
  assert.match(w.asks[0].prompt, /Page: "Celebrity gossip - Daily News" \(news\.example\.com\)/);
  assert.equal(engine.view().status, 'off');
  await w.pass(GRACE_MS - PEEK_DWELL_MS);
  assert.equal(w.shown().length, 1, 'the grace window ran from the arrival, not from the answer');
  // Another page on the same site during the stretch counts as off at once (the nudge follows), and is still asked about.
  w.go(5, 'Football scores - Daily News', 'news.example.com/football');
  assert.equal(engine.view().status, 'off');
  assert.equal(w.asks.length, 1);
  assert.equal(w.shown().length, 2);
  await w.pass(PEEK_DWELL_MS);
  assert.equal(w.asks.length, 2);
  assert.equal(engine.view().status, 'off');
});

test('leaving another task’s doc for a new doc of the focus task: off for a moment, then the peek puts it right', async () => {
  const { w, engine } = make({ answer: (prompt) => /Fellowship statement/.test(prompt) });
  engine.set({ on: true, taskIds: [1] });
  w.go(3, 'Draft - Docs', 'docs.example.com/d/1'); // the other task's doc: off track
  await w.pass(GRACE_MS);
  assert.equal(w.shown().length, 1);
  w.go(4, 'Fellowship statement - Docs', 'docs.example.com/d/2'); // same site, a page nothing is known about
  assert.equal(engine.view().status, 'off');
  await w.pass(PEEK_DWELL_MS);
  assert.equal(engine.view().status, 'on', 'the model said it is part of the focus task');
  assert.equal(engine.view().nudge, null);
});

test('going idle while off track (watching a video) keeps the stretch and the nudge; a reload shows the nudge again', async () => {
  const { w, engine } = make();
  engine.set({ on: true, taskIds: [1] });
  w.go(8, 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  await w.pass(GRACE_MS);
  const id = engine.view().nudge.id;
  w.idle = true; // Chrome reports idle after a minute without input
  await w.pass(90_000);
  assert.equal(engine.view().status, 'off');
  assert.equal(engine.view().nudge.id, id, 'still the same nudge');
  w.idle = false;
  await w.pass(2000);
  assert.equal(w.shown().length, 1);
  assert.equal(engine.stats().detours, 1);

  // The page reloads: its note is gone with the old document, so it is put back.
  w.front = { ...w.front, known: false };
  await w.pass(1000);
  w.go(8, 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  assert.equal(w.shown().length, 2);
  assert.equal(w.shown()[1].show.id, id);

  // Stepping out of Chrome for a moment does not earn a fresh nudge.
  w.focused = false;
  await w.pass(2000);
  w.focused = true;
  await w.pass(GRACE_MS * 2);
  assert.equal(w.shown().length, 2);
});

test('a page the model says is part of a focus task is on track, and is not asked about again', async () => {
  const { w, engine } = make({ answer: () => true });
  engine.set({ on: true, taskIds: [1] });
  w.go(5, 'Who can apply | Corvale Fellowship', 'corvale.example.org/who');
  await w.pass(PEEK_DWELL_MS);
  assert.equal(engine.view().status, 'on');
  w.go(6, 'Fellowship form');
  w.go(5, 'Who can apply | Corvale Fellowship', 'corvale.example.org/who');
  await w.pass(PEEK_DWELL_MS + 2000);
  assert.equal(w.asks.length, 1);
  assert.equal(w.shown().length, 0);
});

test('a failed peek never nudges; neutral pages, leaving Chrome and a pause do not either', async () => {
  const { w, engine } = make({ answer: () => 'fail' });
  engine.set({ on: true, taskIds: [1] });
  w.go(5, 'Some page', 'x.example.com/a');
  await w.pass(GRACE_MS * 3);
  assert.equal(w.shown().length, 0);
  assert.equal(engine.view().status, 'checking');
  assert.ok(w.asks.length >= 1 && w.asks.length <= 2, 'tried again only after a wait');

  w.go(8, 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  await w.pass(5000);
  w.go(9, 'New Tab', 'chrome://newtab/'); // neutral: the stretch goes on
  await w.pass(5000);
  assert.equal(engine.view().status, 'neutral');
  w.go(8, 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  await w.pass(5000);
  assert.equal(w.shown().length, 1, 'a new tab in the middle did not reset the stretch');

  w.focused = false; // left Chrome: the stretch ends and the nudge goes
  await w.pass(1000);
  assert.equal(engine.view().status, 'away');
  assert.equal(engine.view().nudge, null);
  w.focused = true;
  w.paused = true; // paused: the log has stopped, so the page in front is stale
  await w.pass(GRACE_MS * 2);
  assert.equal(w.shown().length, 1);
});

test('the nudge’s answers: back, part of a task, a break, end', async () => {
  const { w, engine } = make();
  engine.set({ on: true, taskIds: [1, 2] });
  w.go(8, 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  await w.pass(GRACE_MS);
  let id = engine.view().nudge.id;
  assert.equal(engine.action('nope', 'back'), false, 'not the nudge showing');
  assert.equal(engine.action(id, 'part', { taskId: 3 }), false, 'not a focus task');

  assert.equal(engine.action(id, 'back'), true);
  assert.equal(engine.view().nudge, null);
  await w.pass(RENUDGE_MS - GRACE_MS - 1000);
  assert.equal(w.shown().length, 1, 'still off track: not nudged again straight away');
  await w.pass(GRACE_MS + 1000);
  assert.equal(w.shown().length, 2, 'once more after a few minutes');

  // "Part of Thesis chapter": on track from now on, and the hidden task that owns the page is merged into it.
  id = engine.view().nudge.id;
  assert.equal(engine.action(id, 'part', { taskId: 2 }), true);
  assert.deepEqual(w.merges, [[3, 2]]);
  assert.equal(engine.view().status, 'on');
  await w.pass(GRACE_MS * 2);
  assert.equal(w.shown().length, 2);

  // A break: no nudges for a while, then they come back.
  w.episodes.push(hidden(4, 'Shopping', ['Shoes - Shop']));
  w.go(9, 'Shoes - Shop', 'shop.example.com/shoes');
  await w.pass(GRACE_MS);
  id = engine.view().nudge.id;
  assert.equal(engine.action(id, 'snooze'), true);
  assert.equal(engine.view().snoozedUntil, w.now + SNOOZE_MS);
  await w.pass(SNOOZE_MS - 2000);
  assert.equal(w.shown().length, 3);
  await w.pass(3000);
  assert.equal(w.shown().length, 4);

  assert.equal(engine.action(engine.view().nudge.id, 'end'), true);
  assert.equal(engine.view().on, false);
  assert.deepEqual(w.banners.at(-1), { tabId: 9, show: null });
  assert.ok(engine.lastSession().offMs > 0 && engine.lastSession().detours >= 2, 'the session’s time and detours are kept for a summary');
});

test('"part of my task" outlives a later filing into a hidden task', async () => {
  const { w, engine } = make({ answer: () => false });
  engine.set({ on: true, taskIds: [1] });
  w.go(5, 'Reference manager', 'refs.example.com/lib');
  await w.pass(GRACE_MS);
  assert.equal(engine.action(engine.view().nudge.id, 'part', { taskId: 1 }), true);
  assert.deepEqual(w.merges, [], 'no hidden task owns the page yet');
  // Its burst is then filed into a new hidden task, which now owns the page.
  w.episodes.push(hidden(9, 'Task on Reference manager', ['Reference manager']));
  await w.pass(2000);
  assert.equal(engine.view().status, 'on', 'still on track');
  assert.deepEqual(w.merges, [[9, 1]], 'and that hidden task is merged into the task, once');
});

test('a focus task that is removed leaves the set; with none left focus ends', async () => {
  const { w, engine } = make();
  engine.set({ on: true, taskIds: [1, 2] });
  w.episodes[0].removed = true;
  await w.pass(1000);
  assert.deepEqual(engine.view().taskIds, [2]);
  w.episodes[1].removed = true;
  await w.pass(1000);
  assert.equal(engine.view().on, false);
});

test('the prompt gives each focus task’s title, the person’s description and what it is', () => {
  const p = buildFocusPrompt([task(1, 'Fellowship application', [], { desc: 'The Rhodes one', about: 'Filling in the form.' })], { title: 'Some page', url: 'www.example.com/x' });
  assert.equal(p, 'Tasks:\n1. "Fellowship application". What it is: The Rhodes one Filling in the form.\n\nPage: "Some page" (www.example.com)');
});

test('Back to it: a tab of the focus task worked on last, the one used last, never the nudge’s own tab', () => {
  const tasks = [task(2, 'Thesis chapter', ['Draft - Docs']), task(1, 'Fellowship application', ['Fellowship form'])];
  const places = (ep) => Object.keys(ep.places);
  const tabs = [
    { id: 5, title: 'Cat videos - YouTube', url: 'www.youtube.com/watch', lastAccessed: 900 },
    { id: 6, title: 'Fellowship form', url: 'apply.example.org/form', lastAccessed: 500 },
    { id: 7, title: 'Draft - Docs', url: 'docs.example.com/d/1', lastAccessed: 100 },
    { id: 8, title: 'Draft - Docs', url: 'docs.example.com/d/1', lastAccessed: 300 },
  ];
  assert.deepEqual(pickBackTab(tasks, tabs, places, 5), { taskId: 2, title: 'Thesis chapter', tabId: 8 }, 'the first task with an open tab; its tab used last');
  assert.deepEqual(pickBackTab(tasks, tabs.filter((t) => t.id !== 7 && t.id !== 8), places, 5), { taskId: 1, title: 'Fellowship application', tabId: 6 });
  assert.equal(pickBackTab(tasks, [tabs[0]], places, 5), null, 'none open');
  assert.equal(pickBackTab(tasks, [{ ...tabs[1], id: 5 }], places, 5), null, 'the nudge’s own tab never counts');
  assert.deepEqual(pickBackTab(tasks, [tabs[0], { id: 9, title: 'Essay tips', url: 'tips.example.org' }], places, 5, [placeOf({ title: 'Essay tips', url: 'tips.example.org' }).key]), { taskId: null, title: null, tabId: 9 }, 'a page judged part of a task, as a last resort');
});

test('the engine’s back target follows the focus tasks, newest first, and the pages said to be part of one', async () => {
  const eps = [task(1, 'Fellowship application', ['Fellowship form'], { lastT: 100 }), task(2, 'Thesis chapter', ['Draft - Docs'], { lastT: 900 }), hidden(3, 'Watching videos', ['Cat videos - YouTube'])];
  const { w, engine } = make({ eps });
  const tabs = [{ id: 6, title: 'Fellowship form', url: 'a.example/f' }, { id: 7, title: 'Draft - Docs', url: 'd.example/d' }];
  assert.equal(engine.backTarget(tabs, 5), null, 'focus is off');
  engine.set({ on: true, taskIds: [1, 2] }, w.now);
  assert.equal(engine.backTarget(tabs, 5).tabId, 7, 'the thesis was worked on last');
  engine.set({ on: false }, w.now);
  engine.set({ on: true, taskIds: [1] }, w.now);
  assert.equal(engine.backTarget(tabs, 5).tabId, 6, 'only focus tasks count');
});

// ---------- through the core ----------

import { createCore } from '../src/core.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeGenerate, fakeAvailability } from '../src/fake.js';
import { ev, T0 } from './helpers.mjs';

test('through the core: focus on a task, drift to an unknown page, and the service worker is asked to show the nudge there', async () => {
  const clock = { now: T0 };
  const toSw = [];
  const store = createMemoryStore();
  const send = async (msg) => {
    if (msg.to !== 'sw') return undefined;
    if (msg.type === 'get-events') return { events: [] };
    if (msg.type === 'get-paused') return { paused: false };
    toSw.push(msg);
    if (msg.type === 'list-tabs') return { tabs: [{ id: 1, title: 'Fellowship essay tips', url: 'advice.example.org/essay', lastAccessed: 5 }, { id: 2, title: 'Cat videos - YouTube', url: 'www.youtube.com/watch', lastAccessed: 9 }] };
    return { ok: true };
  };
  const core = createCore({ generate: createFakeGenerate(), availability: fakeAvailability('available'), store, send, clock: () => clock.now });
  await core.start();
  const ask = (msg) => core.handle({ to: 'core', ...msg });
  const line = async (sec, tabId, kind, title, url) => {
    clock.now = T0 + sec * 1000;
    await ask({ type: 'event', event: ev(sec, tabId, kind, undefined, { title, url }) });
  };
  const pass = async (from, secs) => {
    for (let s = 1; s <= secs; s++) {
      clock.now = T0 + (from + s) * 1000;
      core.nudgeTick();
      await settle();
    }
  };

  let s = await ask({ type: 'set-focus', on: true });
  assert.equal(s.focus.on, false, 'nothing to focus on yet');
  const { id } = await ask({ type: 'add-task', title: 'Fellowship application' });
  s = await ask({ type: 'set-focus', on: true, taskIds: [id] });
  assert.deepEqual([s.focus.on, s.focus.taskIds], [true, [id]]);

  await line(0, 1, 'tab', 'Fellowship essay tips', 'advice.example.org/essay');
  await pass(0, 6);
  assert.equal((await ask({ type: 'get-state' })).focus.status, 'on', 'the peek said it is part of the task');

  await line(10, 2, 'tab', 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  await pass(10, 16);
  s = await ask({ type: 'get-state' });
  assert.equal(s.focus.status, 'off');
  const banner = toSw.findLast((m) => m.type === 'focus-banner');
  assert.equal(banner.tabId, 2);
  assert.deepEqual(banner.show.tasks, [{ id, title: 'Fellowship application' }]);
  assert.equal(s.focus.nudge.id, banner.show.id);
  assert.deepEqual(banner.show.back, { taskId: null, title: null }, 'the essay tips tab, judged part of the task, is where Back to it goes');

  // The page's own button answers the core directly.
  assert.deepEqual(await ask({ type: 'focus-action', id: 'stale', action: 'back' }), { ok: false });
  assert.deepEqual(await ask({ type: 'focus-action', id: banner.show.id, action: 'snooze' }), { ok: true });
  assert.deepEqual(toSw.at(-1), { to: 'sw', type: 'focus-banner', tabId: 2, show: null });

  // Focus survives a restart of the core; removing its only task ends it.
  await core.saved();
  const again = createCore({ generate: createFakeGenerate(), availability: fakeAvailability('available'), store, send, clock: () => clock.now });
  await again.start();
  assert.equal(again.state().focus.on, true);
  await again.handle({ to: 'core', type: 'remove-task', id });
  assert.equal(again.state().focus.on, false);
});

test('through the core: Back to it closes the detour’s tab and brings the task’s tab to the front; Esc only hides', async () => {
  const clock = { now: T0 };
  const toSw = [];
  const store = createMemoryStore();
  let tabs = [];
  const send = async (msg) => {
    if (msg.to !== 'sw') return undefined;
    if (msg.type === 'get-events') return { events: [] };
    if (msg.type === 'get-paused') return { paused: false };
    toSw.push(msg);
    if (msg.type === 'list-tabs') return { tabs };
    return { ok: true };
  };
  const core = createCore({ generate: createFakeGenerate(), availability: fakeAvailability('available'), store, send, clock: () => clock.now });
  await core.start();
  const ask = (msg) => core.handle({ to: 'core', ...msg });
  const line = async (sec, tabId, kind, title, url) => {
    clock.now = T0 + sec * 1000;
    await ask({ type: 'event', event: ev(sec, tabId, kind, undefined, { title, url }) });
  };
  const pass = async (from, secs) => {
    for (let s = 1; s <= secs; s++) {
      clock.now = T0 + (from + s) * 1000;
      core.nudgeTick();
      await settle();
    }
  };
  const { id } = await ask({ type: 'add-task', title: 'Fellowship application' });
  await ask({ type: 'set-focus', on: true, taskIds: [id] });
  await line(0, 1, 'tab', 'Fellowship essay tips', 'advice.example.org/essay');
  await pass(0, 6);
  tabs = [{ id: 1, title: 'Fellowship essay tips', url: 'advice.example.org/essay', lastAccessed: 5 }];
  await line(10, 2, 'tab', 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  await pass(10, 16);
  let banner = toSw.findLast((m) => m.type === 'focus-banner');
  assert.deepEqual(banner.show.back, { taskId: null, title: null });

  // Esc: hidden, nothing closed.
  assert.deepEqual(await ask({ type: 'focus-action', id: banner.show.id, action: 'back', stay: true }), { ok: true });
  assert.equal(toSw.some((m) => m.type === 'go-tab'), false);

  // Still off track three minutes later: nudged again, and this time Back to it.
  await pass(26, 200);
  banner = toSw.findLast((m) => m.type === 'focus-banner' && m.show);
  assert.notEqual(banner, undefined);
  assert.deepEqual(await ask({ type: 'focus-action', id: banner.show.id, action: 'back' }), { ok: true });
  assert.deepEqual(toSw.findLast((m) => m.type === 'go-tab'), { to: 'sw', type: 'go-tab', fromTabId: 2, toTabId: 1 });
});
