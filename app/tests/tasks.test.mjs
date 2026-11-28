// The person's own tasks: bursts are filed into the tasks they added, anything
// else into hidden tasks, and a hidden task that turns out to be one of theirs
// is merged into it when its description is rewritten.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFakeLanguageModel } from '../../capture-test/extension/note-dev.js';
import { isUserTask } from '../../capture-test/extension/note-two.js';
import { createMemoryStore } from '../src/store.js';
import { createPipeline } from '../src/pipeline.js';
import { createCore } from '../src/core.js';
import { fakeAvailability, createFakeGenerate } from '../src/fake.js';
import { fakeStack, ev, T0 } from './helpers.mjs';

/** A fake `generate` that records every prompt; matchAnswer(prompt) overrides the shared-word rule. */
function recordingGenerate({ matchAnswer = null } = {}) {
  const LM = createFakeLanguageModel({ delayMs: 0, describeInvalidAt: 0, inputQuota: 9216, matchAnswer });
  const prompts = [];
  const generate = async ({ system, prompt, schema }) => {
    prompts.push({ system, prompt });
    const session = await LM.create({ initialPrompts: [{ role: 'system', content: system }] });
    return { text: await session.prompt(prompt, { responseConstraint: schema }), source: 'on_device' };
  };
  return { generate, prompts };
}

async function makePipeline(options = {}) {
  const { generate, prompts } = recordingGenerate(options);
  const clock = { now: T0 };
  const store = createMemoryStore();
  const notes = [];
  const p = createPipeline({ LM: fakeStack({ generate }).LM, store, clock: () => clock.now, onNote: (n) => notes.push(n) });
  await p.start([]);
  /** One burst: a few clicks on one page starting at `sec`, then long enough for it to settle and be filed. */
  const burst = async (sec, tabId, title, url = `site${tabId}.example.com/p`) => {
    for (const e of [ev(sec, tabId, 'tab', undefined, { title, url }), ev(sec + 1, tabId, 'click', undefined, { title, url }), ev(sec + 2, tabId, 'click', 'clicked button: Save', { title, url })]) {
      clock.now = e.t;
      p.addEvent(e);
    }
    clock.now = T0 + (sec + 100) * 1000;
    await p.tick();
  };
  return { p, clock, store, notes, prompts, burst };
}

const task = (p, id) => p.episodes().find((e) => e.id === id);

test('a burst is filed into the task the person added; its title and description stay theirs', async () => {
  const { p, burst, prompts } = await makePipeline();
  const id = await p.addTask({ title: '  Fellowship   application ', desc: 'The Rhodes one, due in January' });
  assert.equal(typeof id, 'number');
  assert.equal(task(p, id).title, 'Fellowship application');
  assert.equal(p.summaries().find((s) => s.id === id).burstCount, 0);

  await burst(0, 1, 'Fellowship form');
  const b = p.filed().at(-1);
  assert.equal(b.ok, true);
  assert.equal(b.how, 'match');
  assert.equal(b.episodeId, id);
  const ep = task(p, id);
  assert.equal(ep.title, 'Fellowship application', 'the model does not rename a user task');
  assert.equal(ep.desc, 'The Rhodes one, due in January');
  assert.ok(ep.about, 'the model still writes what the task is');
  assert.equal(ep.firstT, b.startT, 'its times are its first burst’s, not when it was added');

  // The description goes with the title into the match question.
  const match = prompts.find((x) => x.prompt.includes('Is the new activity part of the task?'));
  assert.match(match.prompt, /Task: "Fellowship application"\nThe person's own description: The Rhodes one, due in January\n/);
  // The summary writer is NOT told the task's name or description: it says only what the notes show.
  const writer = prompts.find((x) => x.prompt.includes('What the person did:'));
  assert.match(writer.prompt, /^Pages:\n/);
  assert.doesNotMatch(writer.prompt, /Fellowship application|Rhodes/);

  // The next burst on the same page joins by page, with no question.
  await burst(200, 1, 'Fellowship form');
  assert.equal(p.filed().at(-1).how, 'place');
  assert.equal(p.filed().at(-1).episodeId, id);
});

test('a task is only asked about with evidence: nothing in common means no question, whatever the model would say', async () => {
  // A model that says yes to everything, as the real one did for an empty task with a broad name.
  const { p, burst, prompts } = await makePipeline({ matchAnswer: () => true });
  const id = await p.addTask({ title: 'AI Safety and Security Learnings', desc: 'for microsoft AI red team recruiting' });
  // Questions about this task (a detour may be asked about on its own evidence; that is not what is tested here).
  const asked = () => prompts.filter((x) => x.prompt.includes('Task: "AI Safety and Security Learnings"')).length;

  await burst(0, 1, 'sam-rivera/side-panel-notes: Sidekick: a Chrome side-panel extension');
  assert.equal(asked(), 0, 'no shared page, link or word: the model is not asked');
  assert.equal(p.filed().at(-1).how, 'new');
  assert.notEqual(p.filed().at(-1).episodeId, id);

  // A word of the person's own name for the task is evidence, even alone.
  await burst(200, 2, 'AI Safety Fundamentals course');
  assert.equal(p.filed().at(-1).episodeId, id);
  assert.equal(p.filed().at(-1).how, 'match');
  const n = asked();
  assert.ok(n >= 1);

  // A task that names a site is asked about that site's pages, however short the name.
  const x = await p.addTask({ title: 'Post on X' });
  await burst(400, 4, 'T3 Code (@t3dotcodes) / X', 'x.com/t3dotcodes');
  assert.deepEqual([p.filed().at(-1).how, p.filed().at(-1).episodeId], ['match', x]);
  assert.match(p.filed().at(-1).asked[0].reasons.join(), /names the site: x/);
  const n2 = asked();
  void n2;

  // One word that only the model's summary shares is not evidence either, even straight after the task.
  task(p, id).about = 'The person is exploring startups and job opportunities.';
  await burst(500, 5, 'Startups directory');
  assert.equal(asked(), n2);
  assert.notEqual(p.filed().at(-1).episodeId, id);

  // Having just been on the task is not evidence: the next unrelated page is not asked about.
  await burst(700, 3, 'Startups | Lumen Portal');
  assert.equal(asked(), n2);
  assert.notEqual(p.filed().at(-1).episodeId, id);
  assert.equal(task(p, id).bursts.length, 1);
});

test('activity that fits no task goes into a hidden task, which is never one of the person’s', async () => {
  const { p, burst } = await makePipeline();
  const id = await p.addTask({ title: 'Fellowship application' });
  await burst(0, 1, 'Cat videos');
  const b = p.filed().at(-1);
  assert.equal(b.how, 'new');
  assert.notEqual(b.episodeId, id);
  const hidden = task(p, b.episodeId);
  assert.equal(isUserTask(hidden), false);
  const s = p.summaries();
  assert.deepEqual(s.map((x) => [x.id, x.user, x.hidden]).sort(), [[id, true, false], [hidden.id, false, true]].sort());
  assert.equal(task(p, id).bursts.length, 0);
});

test('a hidden task that looks like one of the person’s tasks is suggested, never merged by itself; they merge it', async () => {
  // The fake says no to every burst, and yes once the hidden task's own description is asked.
  const { p, burst, store } = await makePipeline({ matchAnswer: (text) => /\nNew activity: Task on /.test(text) });
  const id = await p.addTask({ title: 'Thesis draft' });
  await burst(0, 1, 'Draft - Docs');
  const hiddenId = p.filed()[0].episodeId;
  assert.notEqual(hiddenId, id);
  await burst(200, 1, 'Draft - Docs');
  assert.equal(p.filed()[1].episodeId, hiddenId, 'the page pulls the next burst into the hidden task');

  await burst(400, 1, 'Draft - Docs'); // its third burst: the description is rewritten, and it is asked
  const third = p.filed()[2];
  assert.equal(third.merged, undefined, 'nothing is merged by the model');
  assert.deepEqual(third.suggested, { episode: hiddenId, into: id });
  assert.equal(third.episodeId, hiddenId);
  assert.equal(p.episodes().length, 2);
  // The export keeps what was asked: the question, the hidden task's title and summary, the answer.
  assert.deepEqual(Object.keys(third.checks[0]).sort(), ['confirmed', 'episodeId', 'error', 'hidden', 'hiddenAbout', 'hiddenTitle', 'ms', 'prompt', 'same']);
  assert.match(third.checks[0].prompt, /^Task: "Thesis draft"\n/);
  assert.equal(third.checks[0].same, true);
  assert.deepEqual(p.summaries().find((x) => x.id === hiddenId).suggest, { into: id, t: third.endT });
  assert.deepEqual(p.suggestions().map((e) => e.id), [hiddenId]);

  // While it waits, later bursts ask nothing more.
  for (const sec of [600, 800, 1000, 1200, 1400]) await burst(sec, 1, 'Draft - Docs'); // up to its 8th burst
  assert.ok(p.filed().slice(3).every((b) => !b.checks && !b.suggested));

  // The person merges it.
  assert.equal(await p.mergeTask(hiddenId, id), true);
  assert.equal(p.episodes().length, 1);
  assert.equal(task(p, id).bursts.length, 8);
  assert.ok(!task(p, id).side?.['Draft - Docs'], 'its pages are the task’s own, not side pages');
  assert.deepEqual(p.suggestions(), []);
  await burst(1600, 1, 'Draft - Docs');
  assert.equal(p.filed().at(-1).how, 'place');
  assert.equal(p.filed().at(-1).episodeId, id, 'later bursts on that page are filed into the user task by page');
  assert.ok((await store.load()).bursts.every((b) => b.episodeId === id));
});

test('a "no" to a suggestion is final: that hidden task is never suggested for, or asked about, that task again', async () => {
  const { p, burst } = await makePipeline({ matchAnswer: (text) => /\nNew activity: Task on /.test(text) });
  const id = await p.addTask({ title: 'Word study' });
  for (const sec of [0, 200, 400]) await burst(sec, 1, 'Word game');
  const hiddenId = p.filed()[0].episodeId;
  assert.deepEqual(p.suggestions().map((e) => e.id), [hiddenId]);
  assert.equal(await p.declineSuggestion(hiddenId), true);
  assert.deepEqual(p.suggestions(), []);
  assert.deepEqual(task(p, hiddenId).declined, [id]);
  assert.equal(await p.declineSuggestion(hiddenId), false, 'nothing waiting any more');
  for (let i = 3; i < 16; i++) await burst(i * 200, 1, 'Word game'); // through its 8th and 16th bursts
  assert.equal(task(p, hiddenId).bursts.length, 16);
  assert.deepEqual(p.suggestions(), []);
  assert.ok(p.filed().slice(3).every((b) => !b.checks), 'the only task it could be asked about was declined');
});

test('a hidden task beside an unrelated user task stays hidden when its description is rewritten', async () => {
  const { p, burst } = await makePipeline();
  const id = await p.addTask({ title: 'Fellowship application' });
  await burst(0, 1, 'Fellowship form'); // the user task now has an "about" of its own
  for (const sec of [200, 400, 600]) await burst(sec, 2, 'Cat videos');
  const hiddenId = p.filed().at(-1).episodeId;
  assert.notEqual(hiddenId, id);
  assert.equal(task(p, hiddenId).bursts.length, 3, 'three bursts: its description was rewritten and it was asked');
  assert.ok(p.filed().every((b) => !b.merged));
  assert.equal(task(p, id).bursts.length, 1);
});

test('a task added while a burst is being filed survives that burst being undone', async () => {
  // The describe call fails, the retry waits, and during the wait the person adds a task and the
  // model stops being ready: the burst's changes are undone, the task is not.
  const clock = { now: T0 };
  const store = createMemoryStore();
  let p;
  let added;
  const generate = createFakeGenerate({ fail: ({ schema }) => 'note' in (schema?.properties || {}) && 'subject' in (schema?.properties || {}) });
  const stack = fakeStack({ generate });
  p = createPipeline({
    LM: stack.LM,
    store,
    clock: () => clock.now,
    sleep: async () => {
      added = await p.addTask({ title: 'Thesis draft', desc: 'Chapter 3' });
      stack.availability.set('downloadable');
    },
  });
  await p.start([]);
  const e = ev(0, 1, 'click');
  p.addEvent(e);
  clock.now = e.t + 60_000;
  assert.equal(await p.tick(), 'not-ready');
  assert.equal(typeof added, 'number');
  assert.deepEqual(p.episodes().map((x) => [x.id, x.title, x.desc, x.user]), [[added, 'Thesis draft', 'Chapter 3', true]]);
  assert.deepEqual((await store.load()).episodes.map((x) => x.id), [added], 'and it was written once filing ended');
});

test('a task added later: a hidden task is asked about it the next time it gets a burst, and suggested', async () => {
  const { p, burst } = await makePipeline({ matchAnswer: (text) => /Task: "Thesis draft"/.test(text) && /\nNew activity: Task on /.test(text) });
  await burst(0, 1, 'Draft - Docs'); // no user tasks yet: a hidden task, nothing asked
  await burst(200, 1, 'Draft - Docs');
  const hiddenId = p.filed()[0].episodeId;
  const id = await p.addTask({ title: 'Thesis draft' });
  await burst(400, 1, 'Draft - Docs'); // joins by page; the list of tasks changed since it was last asked
  assert.deepEqual(p.filed().at(-1).suggested, { episode: hiddenId, into: id });
  assert.equal(task(p, id).bursts.length, 0, 'not merged until the person says so');
  // Removing the task it was suggested for drops the suggestion.
  await p.removeTask(id);
  assert.deepEqual(p.suggestions(), []);
});

test('inbox and calendar pages: asked against the user tasks first, else the standing hidden episode', async () => {
  const { p, burst } = await makePipeline();
  const id = await p.addTask({ title: 'Schedule interviews' });
  await burst(0, 1, 'Interviews week - Calendar', 'calendar.google.com/calendar/u/0/r/week');
  assert.equal(p.filed().at(-1).how, 'match');
  assert.equal(p.filed().at(-1).episodeId, id, 'checking a calendar can be part of a task');

  await burst(200, 2, 'Inbox - Mail', 'mail.google.com/mail/u/0/#inbox');
  const mail = p.filed().at(-1);
  assert.equal(mail.how, 'standing');
  assert.equal(task(p, mail.episodeId).standing, 'mail');
  assert.equal(isUserTask(task(p, mail.episodeId)), false);

  // Neither the calendar page nor its tab now belongs to the task: a later, unrelated check in the
  // same tab is not pulled in, by page or by link.
  await burst(400, 1, 'Holiday plans - Diary', 'calendar.google.com/calendar/u/0/r/week');
  assert.equal(p.filed().at(-1).how, 'standing');
  assert.equal(task(p, id).bursts.length, 1);
});

test('removing a task hides it and keeps its log; adding the same title brings it back', async () => {
  const { p, burst, store } = await makePipeline();
  const id = await p.addTask({ title: 'Fellowship application' });
  await burst(0, 1, 'Fellowship form');
  assert.equal(await p.removeTask(id), true);
  assert.equal(p.summaries().find((s) => s.id === id).hidden, true);
  assert.equal(task(p, id).bursts.length, 1);
  assert.equal((await store.load()).episodes.find((e) => e.id === id).removed, true);
  assert.equal(await p.addTask({ title: 'fellowship application' }), id);
  assert.equal(p.summaries().find((s) => s.id === id).hidden, false);
  assert.equal(await p.updateTask(id, { desc: 'Rhodes' }), true);
  assert.equal(task(p, id).desc, 'Rhodes');
  assert.equal(await p.addTask({ title: '   ' }), null);
  assert.equal(await p.removeTask(999), false);
});

test('a hidden task can be made a task, or merged into one, by the person', async () => {
  const { p, burst, store } = await makePipeline();
  const id = await p.addTask({ title: 'Fellowship application' });
  await burst(0, 1, 'Fellowship form');
  await burst(200, 2, 'Cat videos');
  await burst(400, 3, 'Train timetable');
  const [cats, dogs] = p.filed().slice(1).map((b) => b.episodeId);
  assert.equal(new Set([id, cats, dogs]).size, 3);

  // Made a task: same id, notes and title; now one of theirs.
  assert.equal(await p.promoteTask(cats), true);
  const s = p.summaries().find((x) => x.id === cats);
  assert.deepEqual([s.user, s.hidden, s.burstCount], [true, false, 1]);
  assert.equal(await p.promoteTask(cats), false, 'already a task');
  assert.equal(await p.updateTask(cats, { title: 'Cat research' }), true);

  // Merged: its note and page move into the task, and it is gone.
  assert.equal(await p.mergeTask(dogs, id), true);
  assert.equal(task(p, dogs), undefined);
  assert.equal(task(p, id).bursts.length, 2);
  assert.deepEqual(p.filed().map((b) => b.episodeId), [id, cats, id]);
  assert.deepEqual((await store.load()).bursts.map((b) => b.episodeId), [id, cats, id]);
  await burst(600, 3, 'Train timetable');
  assert.equal(p.filed().at(-1).how, 'place');
  assert.equal(p.filed().at(-1).episodeId, id, 'its page now files into the task');

  assert.equal(await p.mergeTask(cats, id), false, 'only a hidden task can be merged away');
  assert.equal(await p.mergeTask(999, id), false);
});

test('the core shows only the person’s tasks; the task in front is none while on a hidden one', async () => {
  const { generate } = recordingGenerate();
  const clock = { now: T0 };
  const sent = [];
  const send = async (msg) => {
    if (msg.to === 'sw') return msg.type === 'get-events' ? { events: [] } : msg.type === 'get-paused' ? { paused: false } : { ok: true };
    sent.push(msg);
    return undefined;
  };
  const core = createCore({ generate, availability: fakeAvailability('available'), store: createMemoryStore(), send, clock: () => clock.now });
  await core.start();
  const ask = (msg) => core.handle({ to: 'core', ...msg });
  const burst = async (sec, tabId, title) => {
    for (const e of [ev(sec, tabId, 'tab', undefined, { title }), ev(sec + 1, tabId, 'click', undefined, { title }), ev(sec + 2, tabId, 'click', 'clicked button: Save', { title })]) {
      clock.now = e.t;
      await ask({ type: 'event', event: e });
    }
    clock.now = T0 + (sec + 100) * 1000;
    await core.tick();
  };

  assert.deepEqual(await ask({ type: 'add-task', title: '' }), { ok: false, id: null });
  const { ok, id } = await ask({ type: 'add-task', title: 'Fellowship application', desc: 'Rhodes' });
  assert.equal(ok, true);
  let list = await ask({ type: 'list-episodes' });
  assert.deepEqual(list.map((e) => [e.id, e.title, e.desc, e.burstCount]), [[id, 'Fellowship application', 'Rhodes', 0]]);

  await burst(0, 1, 'Cat videos');
  let s = await ask({ type: 'get-state' });
  assert.equal(s.memory.episodeCount, 1, 'hidden tasks are not counted');
  assert.equal(s.memory.lastNote, null);
  assert.equal(s.current, null, 'on nothing the person listed');
  assert.equal(sent.filter((m) => m.type === 'note').length, 0, 'a hidden note is not announced');
  assert.equal((await ask({ type: 'list-episodes' })).length, 1);
  assert.equal(s.memory.burstCount, 0, 'nor are their notes');
  const hidden = await ask({ type: 'list-episodes', hidden: true });
  assert.deepEqual(hidden.map((e) => [e.hidden, e.user, e.burstCount]), [[true, false, 1]], 'the Hidden tab lists them, and only them');
  assert.equal((await ask({ type: 'get-episode', id: hidden[0].id })).notes.length, 1);

  await burst(200, 2, 'Fellowship form');
  s = await ask({ type: 'get-state' });
  assert.equal(s.current?.episodeId, id);
  assert.equal(s.memory.lastNote?.episodeId, id);
  assert.equal(sent.filter((m) => m.type === 'note').length, 1);

  assert.equal(s.memory.suggestions, 0);
  assert.deepEqual(await ask({ type: 'suggestion-action', id: 999, action: 'merge' }), { ok: false });
  assert.deepEqual(await ask({ type: 'update-task', id, title: 'Rhodes application' }), { ok: true });
  assert.deepEqual(await ask({ type: 'remove-task', id }), { ok: true });
  list = await ask({ type: 'list-episodes' });
  assert.equal(list.length, 0);
  assert.ok((await ask({ type: 'list-episodes', hidden: true })).some((e) => e.id === id && e.user), 'a removed task is listed with the hidden ones');
  assert.equal((await ask({ type: 'get-state' })).current, null);
});

test('"not part of this": a page’s notes move out of the task to a detour that owns the page from then on', async () => {
  const { p, burst, store } = await makePipeline();
  const id = await p.addTask({ title: 'Fellowship application' });
  await burst(0, 1, 'Fellowship form');
  await burst(200, 2, 'Fellowship jobs board'); // misfiled, say: it shares a word
  await burst(400, 2, 'Fellowship jobs board');
  assert.equal(task(p, id).bursts.length, 3);

  assert.ok(task(p, id).about, 'it has a summary, written from all three');
  const detour = await p.detachPage(id, 'Fellowship jobs board');
  assert.equal(typeof detour, 'number');
  const t = task(p, id);
  assert.equal(t.about, '', 'the summary described the page that has gone: cleared until it is written afresh');
  assert.deepEqual([t.bursts.length, t.notes.length, Object.keys(t.places)], [1, 1, ['Fellowship form']]);
  const d = task(p, detour);
  assert.deepEqual([d.bursts.length, d.notes.length, Object.keys(d.places), d.declined], [2, 2, ['Fellowship jobs board'], [id]]);
  assert.equal(p.summaries().find((s) => s.id === detour).hidden, true);
  assert.deepEqual(p.filed().map((b) => b.episodeId), [id, detour, detour]);
  assert.deepEqual((await store.load()).bursts.map((b) => b.episodeId), [id, detour, detour]);

  // Later work on that page is filed with the detour, not back into the task, and it is not suggested back.
  await burst(600, 2, 'Fellowship jobs board');
  assert.equal(p.filed().at(-1).episodeId, detour);
  assert.equal(p.filed().at(-1).how, 'place');
  assert.deepEqual(p.suggestions(), []);
  await burst(800, 1, 'Fellowship form');
  assert.ok(task(p, id).about, 'and written afresh at the task’s next burst');
  assert.equal(await p.detachPage(id, 'No such page'), null);
  assert.equal(await p.detachPage(detour, 'Fellowship jobs board'), null, 'only from one of the person’s tasks');
});

test('"part of [task]": the page in front becomes the task’s own, and a detour that owned it goes into the task', async () => {
  const { p, burst } = await makePipeline();
  const id = await p.addTask({ title: 'Thesis chapter' });
  await burst(0, 1, 'Draft - Docs', 'docs.example.com/d/1'); // nothing in common with the task: a detour
  const detour = p.filed()[0].episodeId;
  assert.notEqual(detour, id);

  assert.equal(await p.claimPage(id, { title: 'Draft - Docs', url: 'docs.example.com/d/1' }), true);
  assert.equal(task(p, detour), undefined, 'the detour went into the task');
  assert.equal(task(p, id).bursts.length, 1);
  await burst(200, 1, 'Draft - Docs', 'docs.example.com/d/1');
  assert.deepEqual([p.filed().at(-1).how, p.filed().at(-1).episodeId], ['place', id]);

  // A page nothing owns yet: placed first, filed there when its burst comes.
  assert.equal(await p.claimPage(id, { title: 'Reference manager', url: 'refs.example.com/lib' }), true);
  await burst(400, 3, 'Reference manager', 'refs.example.com/lib');
  assert.deepEqual([p.filed().at(-1).how, p.filed().at(-1).episodeId], ['place', id]);

  // An inbox belongs to no task and cannot be placed.
  assert.equal(await p.claimPage(id, { title: 'Inbox - Mail', url: 'mail.google.com/mail/u/0/#inbox' }), false);
  assert.equal(await p.claimPage(999, { title: 'Draft - Docs', url: 'docs.example.com/d/1' }), false);
});
