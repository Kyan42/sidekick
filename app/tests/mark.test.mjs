// The corner mark: what is drawn on the page in front, and when it peeks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createMarkEngine, awayText, PEEK_GAP_MS, OFFER_SHOW_MS } from '../src/mark.js';

const T0 = 1_800_000_000_000;
const task = (id, title, places) => ({ id, user: true, title, places: Object.fromEntries(places.map((p) => [p, 1])) });

function make() {
  const w = {
    now: T0,
    front: null,
    inChrome: true,
    paused: false,
    busy: false,
    nudge: null,
    answers: [],
    offer: null,
    episodes: [task(1, 'Fellowship application', ['Apply - Corvale Fellowship']), { id: 2, title: 'Watching videos', places: { 'Cat videos - YouTube': 1 } }],
    info: { 1: { title: 'Fellowship application', lastNote: 'Saved a draft with the project title filled in.', next: 'Personal statement', answers: [] } },
    sent: [],
    calls: [],
  };
  const eng = createMarkEngine({
    presence: () => ({ focused: w.inChrome, inChrome: w.inChrome, front: w.front }),
    episodes: () => w.episodes,
    nudge: () => w.nudge,
    answers: () => w.answers,
    offer: () => w.offer,
    taskInfo: (id) => w.info[id] ?? null,
    lastTask: () => w.lastTask ?? null,
    tasks: () => w.tasks ?? [],
    claim: (...x) => w.calls.push(['claim', ...x]),
    prepare: (...x) => w.calls.push(['prepare', ...x]),
    openTask: (...x) => w.calls.push(['openTask', ...x]),
    busy: () => w.busy,
    quiet: () => !!w.quiet,
    isPaused: () => w.paused,
    clock: () => w.now,
    onMark: (m) => w.sent.push(m),
    nudgeAction: (...a) => w.calls.push(['nudge', ...a]),
    seenAnswers: (...a) => w.calls.push(['seen', ...a]),
    offerAction: (...a) => w.calls.push(['offer', ...a]),
  });
  w.go = (tabId, title, url = 'site.example.com/p') => {
    w.front = { tabId, title, url, known: true };
    eng.tick(w.now);
  };
  w.last = () => w.sent.at(-1);
  return { w, eng };
}

test('on a page of one of their tasks: just the owl, no dot, no peek; its card says where they left off', () => {
  const { w } = make();
  w.go(5, 'Apply - Corvale Fellowship');
  const { tabId, show } = w.last();
  assert.equal(tabId, 5);
  assert.deepEqual([show.kind, show.dot, show.faded, show.peek], ['task', false, false, null]);
  assert.equal(show.card.title, 'Fellowship application');
  assert.deepEqual(show.card.sections, [
    { label: 'Where you left off', by: 'device', items: [{ text: 'Saved a draft with the project title filled in.' }] },
    { label: 'Next', by: 'device', items: [{ text: 'Personal statement' }] },
  ]);
  assert.deepEqual(show.card.actions, [{ label: 'Open in Sidekick', action: 'open', panel: true, primary: true }]);
});

test('on any other page, a detour’s included: the faded owl, whose card points back to the task they were last on', () => {
  const { w, eng } = make();
  w.lastTask = 1;
  w.go(6, 'Cat videos - YouTube');
  let { tabId, show } = w.last();
  assert.equal(tabId, 6);
  assert.deepEqual([show.id, show.kind, show.dot, show.faded, show.peek], ['idle', 'idle', false, true, null]);
  assert.equal(show.card.title, 'Not one of your tasks');
  assert.deepEqual(show.card.lines, [{ label: 'Last on', text: 'Fellowship application' }]);
  assert.equal(show.card.sections[0].items[0].text, 'Saved a draft with the project title filled in.');

  assert.equal(eng.action('t:1', 'part:1'), false, 'not from a card that did not offer it');
  // Moving to a task's page: taken off the old tab, drawn in full colour on the new one.
  w.go(5, 'Apply - Corvale Fellowship');
  assert.deepEqual(w.sent.at(-2), { tabId: 6, show: null });
  assert.deepEqual([w.last().tabId, w.last().show.kind, w.last().show.faded], [5, 'task', false]);
  const n = w.sent.length;
  eng.tick(w.now);
  assert.equal(w.sent.length, n, 'nothing is redrawn while nothing changes');

  // The faded card offers to place the page in one of their tasks; only an offered task is accepted.
  w.tasks = [{ id: 1, title: 'Fellowship application' }];
  w.go(6, 'Cat videos - YouTube', 'www.youtube.com/watch?v=1');
  show = w.last().show;
  assert.deepEqual(show.card.actions.map((a) => a.action), ['part:1', 'open']);
  assert.equal(show.card.actions[0].label, 'Part of “Fellowship application”');
  assert.equal(eng.action('idle', 'part:9'), false);
  assert.equal(eng.action('idle', 'part:1'), true);
  assert.deepEqual(w.calls, [['claim', 1, { title: 'Cat videos - YouTube', url: 'www.youtube.com/watch?v=1' }]]);
  w.tasks = [];
  w.calls.length = 0;

  // With no task at all, the card says how to start.
  w.lastTask = null;
  w.go(6, 'Cat videos - YouTube');
  assert.equal(w.last().show.card.title, 'Sidekick');
  assert.equal(eng.action('idle', 'open'), true);
});

test('a return reminder: a dot, one peek, and a card with left off, next and what was found', () => {
  const { w, eng } = make();
  w.info[1].answers = [{ query: 'how long should a statement be', summary: 'Usually 500 to 1,000 words.' }];
  w.nudge = { id: 'n1', episodeId: 1, episodeTitle: 'Fellowship application', lastT: T0 - 3 * 3600_000, lastNotes: ['Saved the draft.'] };
  w.go(5, 'Apply - Corvale Fellowship');
  const { show } = w.last();
  assert.deepEqual([show.id, show.kind, show.dot, show.peek], ['r:n1', 'reminder', true, 'Back after 3 hours']);
  assert.deepEqual(show.card.sections, [
    { label: 'Where you left off', by: 'device', items: [{ text: 'Saved the draft.' }] },
    { label: 'Next', by: 'device', items: [{ text: 'Personal statement' }] },
    { label: 'Looked up for you', by: 'cloud', items: [{ q: 'how long should a statement be', text: 'Usually 500 to 1,000 words.' }] },
  ]);
  // Redrawn after a reload: the same message, but it has had its peek.
  w.front = { ...w.front, known: false };
  eng.tick(w.now);
  w.go(5, 'Apply - Corvale Fellowship');
  assert.equal(w.last().show.id, 'r:n1');
  assert.equal(w.last().show.peek, null);

  // Opening the card asks for the task's next step; while it is on its way the card says so.
  assert.equal(eng.action('r:n1', 'opened'), true);
  assert.deepEqual(w.calls, [['prepare', 1], ['nudge', 'n1', 'seen']]);
  w.info[1] = { ...w.info[1], next: '', nextState: 'working' };
  eng.tick(w.now);
  assert.deepEqual(w.last().show.card.sections[1], { label: 'Next', by: 'device', items: [{ text: 'Working out a next step…', pending: true }] });
  // "Open in Sidekick" names the task for the panel to open on.
  assert.equal(eng.action('r:n1', 'open'), true);
  assert.deepEqual(w.calls.at(-1), ['openTask', 1]);
  w.calls.length = 0;
  assert.equal(eng.action('r:n1', 'dismiss'), true);
  assert.deepEqual(w.calls, [['nudge', 'n1', 'later']]);
  assert.equal(eng.action('stale', 'dismiss'), false, 'not the mark showing');
  assert.equal(eng.action('r:n1', 'explode'), false);
});

test('an answer that came back shows on whatever page they are on; "got it" marks it seen', () => {
  const { w, eng } = make();
  w.answers = [{ episodeId: 1, episodeTitle: 'Fellowship application', query: 'how long should a statement be', summary: 'Usually 500 to 1,000 words.', searched: true }];
  w.go(9, 'Daily News');
  const { show } = w.last();
  assert.deepEqual([show.kind, show.dot, show.peek], ['answer', true, '1 answer ready']);
  assert.equal(show.card.note, 'From a web search by Gemini.');
  assert.equal(eng.action(show.id, 'seen'), true);
  assert.deepEqual(w.calls, [['seen', 1]]);
});

test('an offer to look searches up: the card lists each search and what leaves; unprompted peeks are spaced out', () => {
  const { w, eng } = make();
  w.offer = { episodeId: 1, episodeTitle: 'Fellowship application', t: T0, searches: ['how long should a statement be'], questions: ['x'] };
  w.go(9, 'Daily News');
  let show = w.last().show;
  assert.deepEqual([show.kind, show.peek], ['offer', 'Look something up?']);
  assert.deepEqual(show.card.lines, [{ label: 'For', text: 'Fellowship application' }, { label: '', text: '“how long should a statement be”' }]);
  assert.equal(show.card.note, 'Only this search leaves your device.');
  assert.equal(eng.action(show.id, 'send'), true);
  assert.deepEqual(w.calls, [['offer', 1, 'send']]);

  // A second message soon after: the dot, but no peek yet.
  w.offer = null;
  w.answers = [{ episodeId: 1, episodeTitle: 'Fellowship application', query: 'q', summary: 's', searched: false }];
  eng.tick(w.now);
  show = w.last().show;
  assert.deepEqual([show.kind, show.dot, show.peek], ['answer', true, null]);
  assert.match(show.card.note, /not a web search/);
  // Later another one arrives while they are in the middle of a page: the dot only. It peeks when they next arrive somewhere.
  w.now += PEEK_GAP_MS;
  w.answers = [{ episodeId: 1, episodeTitle: 'Fellowship application', query: 'q2', summary: 's', searched: true }];
  eng.tick(w.now);
  assert.equal(w.last().show.peek, null, 'not in the middle of what they are doing');
  w.go(9, 'Daily News - Sport');
  assert.equal(w.last().show.peek, '1 answer ready');
});

test('messages end by themselves: an answer is seen once its card was opened and they moved on; an untouched offer leaves the mark', () => {
  const { w, eng } = make();
  w.answers = [{ episodeId: 1, episodeTitle: 'Fellowship application', query: 'q', summary: 's', searched: true }];
  w.go(9, 'Daily News');
  assert.equal(eng.action(w.last().show.id, 'opened'), true);
  eng.tick(w.now);
  assert.deepEqual(w.calls, [], 'still reading: not yet');
  w.go(9, 'Daily News - Sport');
  assert.deepEqual(w.calls, [['seen', 1]]);

  w.answers = [];
  w.offer = { episodeId: 1, episodeTitle: 'Fellowship application', t: T0, searches: ['a b c'], questions: ['x'] };
  eng.tick(w.now);
  assert.equal(w.last().show.kind, 'offer');
  w.now += OFFER_SHOW_MS;
  eng.tick(w.now);
  assert.equal(w.last().show.kind, 'idle', 'the panel keeps the offer; the page lets it go');
});

test('during a focus session the dot shows but nothing peeks', () => {
  const { w } = make();
  w.quiet = true;
  w.answers = [{ episodeId: 1, episodeTitle: 'Fellowship application', query: 'q', summary: 's', searched: true }];
  w.go(9, 'Daily News');
  assert.deepEqual([w.last().show.dot, w.last().show.peek], [true, null]);
});

test('a reminder comes before an answer, an answer before an offer; the focus nudge silences all three', () => {
  const { w, eng } = make();
  w.offer = { episodeId: 1, episodeTitle: 'F', t: T0, searches: ['a b c'], questions: ['x'] };
  w.answers = [{ episodeId: 1, episodeTitle: 'F', query: 'q', summary: 's', searched: true }];
  w.nudge = { id: 'n1', episodeId: 1, episodeTitle: 'F', lastT: T0 - 60_000, lastNotes: [] };
  w.go(5, 'Apply - Corvale Fellowship');
  assert.equal(w.last().show.kind, 'reminder');
  w.nudge = null;
  eng.tick(w.now);
  assert.equal(w.last().show.kind, 'answer');
  w.answers = [];
  eng.tick(w.now);
  assert.equal(w.last().show.kind, 'offer');
  w.busy = true; // the focus nudge has the page
  eng.tick(w.now);
  assert.equal(w.last().show.kind, 'task', 'on a task page the plain owl stays');
});

test('away from Chrome, paused or switched off: the mark is taken away', () => {
  const { w, eng } = make();
  w.go(5, 'Apply - Corvale Fellowship');
  w.inChrome = false;
  eng.tick(w.now);
  assert.deepEqual(w.last(), { tabId: 5, show: null });
  w.inChrome = true;
  eng.tick(w.now);
  assert.equal(w.last().show.kind, 'task');
  eng.setEnabled(false);
  assert.deepEqual(w.last(), { tabId: 5, show: null });
  assert.equal(eng.enabled(), false);
});

test('away time in words', () => {
  assert.deepEqual([awayText(20_000), awayText(60_000), awayText(45 * 60_000), awayText(3 * 3600_000), awayText(50 * 3600_000)], ['1 minute', '1 minute', '45 minutes', '3 hours', '2 days']);
});

// ---------- through the core ----------

import { createCore } from '../src/core.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeGenerate, fakeAvailability } from '../src/fake.js';
import { ev, T0 as LOG0 } from './helpers.mjs';

test('through the core: a task’s page gets the owl with where they left off, any other page the faded one; a return reminder turns it into a dot and a peek; the card’s buttons answer the core', async () => {
  const clock = { now: LOG0 };
  const marks = [];
  const send = async (msg) => {
    if (msg.to !== 'sw') return undefined;
    if (msg.type === 'get-events') return { events: [] };
    if (msg.type === 'get-paused') return { paused: false };
    if (msg.type === 'mark') marks.push(msg);
    return { ok: true };
  };
  const core = createCore({ generate: createFakeGenerate(), availability: fakeAvailability('available'), store: createMemoryStore(), send, clock: () => clock.now });
  await core.start();
  const ask = (msg) => core.handle({ to: 'core', ...msg });
  const settle = async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  };
  const line = async (sec, tabId, kind, text, page) => {
    clock.now = LOG0 + sec * 1000;
    await ask({ type: 'event', event: ev(sec, tabId, kind, text, page) });
  };
  const pass = async (from, secs) => {
    for (let s = 1; s <= secs; s++) {
      clock.now = LOG0 + (from + s) * 1000;
      core.nudgeTick();
      await settle();
    }
  };
  const form = { title: 'Fellowship form', url: 'corvale.example.org/apply' };
  const news = { title: 'Daily News', url: 'news.example.com/' };

  const { id } = await ask({ type: 'add-task', title: 'Fellowship application' });
  await ask({ type: 'set-nudge-options', awayMs: 30_000 });
  // Work on the task's page (two bursts, with typing), then long enough for them to be filed.
  await line(0, 1, 'tab', undefined, form);
  await line(1, 1, 'typed', 'typed "Lia" into textbox: First name', form);
  await line(2, 1, 'click', 'clicked button: Save draft', form);
  await line(60, 1, 'typed', 'typed "Tide mills" into textbox: Project title', form);
  await line(61, 1, 'click', 'clicked button: Save draft', form);
  clock.now = LOG0 + 200_000;
  await core.tick();
  await settle();
  assert.ok(core.pipeline.episodes().find((e) => e.id === id).bursts.length >= 2, 'the work was filed into the task');
  await pass(200, 2);
  let last = marks.at(-1);
  assert.equal(last.tabId, 1);
  assert.deepEqual([last.show.kind, last.show.dot, last.show.card.title], ['task', false, 'Fellowship application']);
  assert.equal(last.show.card.sections[0].label, 'Where you left off');
  assert.deepEqual(await ask({ type: 'mark-action', id: 'nope', action: 'open' }), { ok: false });
  // Opening the card: the on-device model writes the next step once, and the card is redrawn with it.
  assert.deepEqual(await ask({ type: 'mark-action', id: last.show.id, action: 'opened' }), { ok: true });
  await settle();
  await pass(202, 1);
  const next = marks.at(-1).show.card.sections.find((x) => x.label === 'Next');
  assert.deepEqual([next.by, next.items[0].pending ?? false, next.items[0].text.length > 0], ['device', false, true]);
  // "Open in Sidekick": the state names the task for the panel to open on, and its page carries the same next step.
  assert.deepEqual(await ask({ type: 'mark-action', id: last.show.id, action: 'open' }), { ok: true });
  assert.equal((await ask({ type: 'get-state' })).attention.episodeId, id);
  assert.deepEqual((await ask({ type: 'get-episode', id })).catchUp, { state: 'ready', next: next.items[0].text });

  // Away on another page (no task of theirs: the owl is taken away), then back after the away time.
  await line(210, 2, 'tab', undefined, news);
  await line(211, 2, 'click', undefined, news);
  await pass(211, 2);
  assert.deepEqual(marks.at(-2), { to: 'sw', type: 'mark', tabId: 1, show: null });
  assert.deepEqual([marks.at(-1).tabId, marks.at(-1).show.kind, marks.at(-1).show.faded], [2, 'idle', true]);
  assert.deepEqual(marks.at(-1).show.card.lines[0], { label: 'Last on', text: 'Fellowship application' });
  await line(300, 1, 'tab', undefined, form);
  await pass(300, 8);
  const s = await ask({ type: 'get-state' });
  assert.ok(s.nudge, 'the reminder was raised');
  last = marks.at(-1);
  assert.deepEqual([last.show.kind, last.show.dot], ['reminder', true]);
  assert.ok(marks.some((m) => m.show?.kind === 'reminder' && /^Back after /.test(m.show.peek || '')), 'it peeked once');
  assert.deepEqual(last.show.card.actions.map((a) => a.action), ['open', 'dismiss']);

  // "Dismiss" on the card is the reminder's "not now": it goes, and the plain owl is back.
  assert.deepEqual(await ask({ type: 'mark-action', id: last.show.id, action: 'dismiss' }), { ok: true });
  await pass(308, 1);
  assert.equal((await ask({ type: 'get-state' })).nudge, null);
  assert.equal(marks.at(-1).show.kind, 'task');

  // On another page, the faded card offers "Part of [task]"; choosing it makes that page the task's own.
  await line(320, 2, 'tab', undefined, news);
  await pass(320, 2);
  last = marks.at(-1);
  assert.deepEqual([last.show.kind, last.show.card.actions.map((a) => a.action)], ['idle', [`part:${id}`, 'open']]);
  assert.deepEqual(await ask({ type: 'mark-action', id: 'idle', action: `part:${id}` }), { ok: true });
  await settle();
  await pass(322, 2);
  assert.ok(core.pipeline.episodes().find((e) => e.id === id).places['Daily News'], 'the page is now one of the task’s');
  assert.equal(marks.at(-1).show.kind, 'task', 'and the owl is in full colour on it');

  // "Not part of this" on the task's page takes it out again, into a detour.
  const out = await ask({ type: 'detach-page', id, page: 'Daily News' });
  assert.equal(out.ok, true);
  assert.equal((await ask({ type: 'list-episodes', hidden: true })).some((e) => e.id === out.id), true);
  assert.equal(core.pipeline.episodes().find((e) => e.id === id).places['Daily News'], undefined);
  await line(330, 1, 'tab', undefined, form);
  await pass(330, 2);

  // Switched off: taken away, and it stays off.
  const off = await ask({ type: 'set-mark', enabled: false });
  assert.deepEqual(off.mark, { enabled: false });
  assert.deepEqual(marks.at(-1), { to: 'sw', type: 'mark', tabId: 1, show: null });
});
