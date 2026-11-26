// Link-following in the two-call step (how: 'link'), and page reads of the
// front tab as places.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cutBursts } from '../extension/bursts.js';
import { tabNumbers } from '../extension/note-prompt.js';
import { inheritedOf, createPlaceBook, createTwoState, runTwoBurst } from '../extension/note-two.js';
import { newRun } from '../extension/note-run.js';
import { runAll } from '../extension/note-model.js';
import { createFakeLanguageModel } from '../extension/note-dev.js';
import { SAMPLE_EVENTS, SAMPLE_TASK_OF } from '../extension/sample-log.js';

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
let seq = 0;
function ev(sec, tabId, kind, text, { title = `Page ${tabId}`, url = `site${tabId}.example.com/p` } = {}) {
  const defaults = { click: 'clicked link: Next', submitted: 'submitted form: f (2 fields)', enter: 'pressed Enter in searchbox: Find', page: 'read page', nav: `went to ${url}` };
  return { id: `l${++seq}`, t: T0 + sec * 1000, tabId, title: kind === 'nav' ? '' : title, url, kind, text: text ?? defaults[kind] ?? kind, frame: '' };
}
const opened = (sec, tab, from, url = '') => ev(sec, tab, 'tab', from ? `opened a new tab from tab ${from}` : 'opened a new tab', { title: '', url });

/** A context for inheritedOf: `assign` maps lines to [burst index, episode]. */
function ctx(events, assign = [], episodes = []) {
  const byTab = new Map();
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    if (e.tabId == null) continue;
    if (!byTab.has(e.tabId)) byTab.set(e.tabId, []);
    byTab.get(e.tabId).push(e);
  }
  const burstOf = new Map();
  const assigned = new Map();
  for (const [e, index, episode] of assign) {
    burstOf.set(e, index);
    if (episode != null) assigned.set(index, episode);
  }
  return { byTab, burstOf, assigned, episodes };
}
const END = T0 + 3600_000;

// ---------- link-driven navigation ----------

test('a nav within 3 s of a click, submit or Enter in the same tab keeps the episode', () => {
  for (const kind of ['click', 'submitted', 'enter']) {
    const trigger = ev(0, 1, kind);
    const nav = ev(2, 1, 'nav');
    assert.equal(inheritedOf(ctx([trigger, nav], [[trigger, 0, 7]]), 1, END)?.episode, 7, kind);
  }
  const late = ev(0, 1, 'click');
  assert.equal(inheritedOf(ctx([late, ev(4, 1, 'nav')], [[late, 0, 7]]), 1, END), null, 'more than 3 s later');
});

test('a redirect chain stays link-driven; a nav with nothing before it breaks the chain', () => {
  const click = ev(0, 1, 'click');
  const chain = [click, ev(1, 1, 'nav'), ev(3.5, 1, 'nav'), ev(6, 1, 'nav')];
  assert.equal(inheritedOf(ctx(chain, [[click, 0, 7]]), 1, END)?.episode, 7);
  const typed = [...chain, ev(30, 1, 'nav')]; // a typed address, bookmark or omnibox search
  assert.equal(inheritedOf(ctx(typed, [[click, 0, 7]]), 1, END), null);
  // Activity after the break, once its burst is assigned, gives the tab an episode again.
  const again = ev(40, 1, 'click');
  assert.equal(inheritedOf(ctx([...typed, again], [[click, 0, 7], [again, 1, 9]]), 1, END)?.episode, 9);
});

test('a link-opened tab inherits its opener’s episode; a blank new tab does not', () => {
  const click = ev(0, 1, 'click', 'clicked button: Make a copy');
  const open = opened(0.5, 2, 1);
  const nav = ev(0.8, 2, 'nav', null, { url: 'docs.example.com/d/copy' });
  const c = ctx([click, open, nav], [[click, 0, 7]]);
  assert.deepEqual(inheritedOf(c, 2, END), { episode: 7, from: 'Page 1', via: 'opened', openerTab: 1 });

  const blankOpen = opened(10, 3, null, 'newtab/');
  const blankNav = ev(10.2, 3, 'nav', null, { url: 'newtab/' });
  assert.equal(inheritedOf(ctx([blankOpen, blankNav]), 3, END), null);
  // Opened right after a click in the opener but starting on a new-tab page: the person opened a blank tab.
  const click2 = ev(20, 1, 'click');
  const blank2 = [click2, opened(20.5, 4, 1, 'newtab/'), ev(20.7, 4, 'nav', null, { url: 'newtab/' })];
  assert.equal(inheritedOf(ctx(blank2, [[click2, 1, 7]]), 4, END), null);
  // No click in the opener within 3 s (opened with a shortcut, say): nothing inherited.
  const old = ev(30, 1, 'click');
  const noClick = [old, opened(40, 5, 1), ev(40.2, 5, 'nav', null, { url: 'x.example.com/' })];
  assert.equal(inheritedOf(ctx(noClick, [[old, 2, 7]]), 5, END), null);
});

test('inheritance passes through two generations of opened tabs', () => {
  const click1 = ev(0, 1, 'click');
  const open2 = opened(0.5, 2, 1);
  const nav2 = ev(0.8, 2, 'nav', null, { url: 'course.example.com/' });
  const click2 = ev(5, 2, 'click'); // not assigned yet
  const open3 = opened(5.5, 3, 2);
  const nav3 = ev(5.8, 3, 'nav', null, { url: 'docs.example.com/assignment' });
  const c = ctx([click1, open2, nav2, click2, open3, nav3], [[click1, 0, 7], [click2, 1, null]]);
  assert.equal(inheritedOf(c, 3, END)?.episode, 7);
  assert.equal(inheritedOf(c, 3, END)?.openerTab, 2);
});

test('the hub guard: a click on a page two episodes have used passes nothing on', () => {
  const click = ev(0, 1, 'click', 'clicked link: A message', { title: 'Inbox - Mail' });
  const nav = ev(1, 1, 'nav');
  const open = opened(2, 2, 1);
  const click2 = ev(1.8, 1, 'click', 'clicked link: Attachment', { title: 'Inbox - Mail' });
  const nav2 = ev(2.2, 2, 'nav', null, { url: 'files.example.com/x' });
  const hub = [{ places: { 'Inbox - Mail': 1 } }, { places: { 'Inbox - Mail': 2 } }];
  const events = [click, nav, click2, open, nav2];
  // click2 is in the burst being decided (not assigned yet).
  const assign = [[click, 0, 7], [click2, 1, null]];
  assert.equal(inheritedOf(ctx(events, assign, hub), 1, END), null);
  assert.equal(inheritedOf(ctx(events, assign, hub), 2, END), null);
  // Used by one episode only: it passes on.
  const one = [{ places: { 'Inbox - Mail': 1 } }];
  assert.equal(inheritedOf(ctx(events, assign, one), 1, END)?.episode, 7);
  assert.equal(inheritedOf(ctx(events, assign, one), 2, END)?.episode, 7);
});

// ---------- in a run ----------

const okWriter = async () => ({ ok: false, error: 'not needed' });

function runLog(events, matchAnswer = () => false) {
  const cut = cutBursts(events, { cut: 'groups' });
  const run = newRun({ source: 'sample', cut, settings: { cut: 'groups', note: 'two' }, modelStatus: 'available', chromeMajor: 158 });
  const LM = createFakeLanguageModel({ delayMs: 0, describeInvalidAt: 0, matchAnswer });
  return runAll({ LM, run, bursts: cut.bursts, nums: tabNumbers(events), events, writer: okWriter }).then(() => ({ cut, run }));
}

test('a chain of clicks across new tabs stays one episode (opener and child in one burst, then the child alone)', async () => {
  const sw = (sec, tab) => ev(sec, tab, 'tab', 'switched to this tab');
  const events = [
    // burst 1: the course dashboard
    sw(0, 1),
    ev(1, 1, 'click', 'clicked link: Week 3', { title: 'Dashboard - Course' }),
    // burst 2 (after an idle gap): open the assignment in a new tab; its page
    // read is logged before its switch line, so opener and child share the burst
    ev(40, 1, 'click', 'clicked link: Assignment 3', { title: 'Week 3 - Course' }),
    opened(40.5, 2, 1),
    ev(40.8, 2, 'nav', null, { url: 'docs.example.com/d/assignment' }),
    ev(41.5, 2, 'page', 'read page', { title: 'Assignment 3 - Docs' }),
    // burst 3: in the assignment, "Make a copy"
    ev(42, 2, 'tab', 'switched to this tab', { title: 'Assignment 3 - Docs' }),
    ev(45, 2, 'click', 'clicked button: Make a copy', { title: 'Assignment 3 - Docs' }),
    // the copy opens in a new tab right away (in the background at first)
    opened(45.5, 3, 2),
    ev(45.8, 3, 'nav', null, { url: 'docs.example.com/d/copy' }),
    // burst 4 (after an idle gap): edits in the copy, a page never seen before
    ev(80.5, 3, 'tab', 'switched to this tab', { title: '' }),
    ev(82, 3, 'page', 'read page', { title: 'Copy of Assignment 3 - Docs' }),
    ev(90, 3, 'typed', 'typed "Answer one" into textbox: Body', { title: 'Copy of Assignment 3 - Docs' }),
  ];
  const { cut, run } = await runLog(events);
  assert.equal(cut.bursts.length, 4);
  assert.ok(cut.bursts[1].events.some((e) => e.tabId === 1) && cut.bursts[1].events.some((e) => e.tabId === 2));
  assert.deepEqual(run.bursts.map((b) => b.how), ['new', 'link', 'place', 'link']);
  assert.equal(new Set(run.bursts.map((b) => b.episode)).size, 1);
  // Burst 3 is on a page burst 2 already read (a place now), and its tab's opener link agrees.
  assert.equal(run.bursts[2].linkAgreed, true);
  assert.equal(run.bursts[3].linkFrom[0].via, 'opened');
  assert.equal(run.bursts[3].calls, 1); // describe only
});

test('link and place agree: "place", with the link recorded as agreeing', async () => {
  const events = [
    ev(0, 1, 'click', 'clicked link: Seats', { title: 'Trains - Rail' }),
    ev(40, 1, 'click', 'clicked link: More', { title: 'Trains - Rail' }),
  ];
  const { run } = await runLog(events);
  assert.equal(run.bursts[1].how, 'place');
  assert.equal(run.bursts[1].linkAgreed, true);
});

test('link and place disagree: the model is asked, with both episodes ranked first', async () => {
  const asked = [];
  const events = [
    ev(0, 1, 'click', 'clicked link: Seats', { title: 'Trains - Rail' }), // episode 1 in tab 1
    ev(40, 2, 'click', 'clicked link: Recipe', { title: 'Tarts - Recipes' }), // episode 2 in tab 2
    ev(80, 3, 'click', 'clicked link: Other', { title: 'Something else' }), // episode 3
    // tab 1 (carries episode 1) now on the recipe page episode 2 used
    ev(120, 1, 'click', 'clicked link: Steps', { title: 'Tarts - Recipes' }),
  ];
  const { run } = await runLog(events, (prompt, n) => {
    asked.push(n);
    return false;
  });
  const last = run.bursts[3];
  assert.equal(last.how, 'new');
  assert.deepEqual(last.candidates.slice(0, 2).map((c) => c.episodeId).sort(), [1, 2]);
  assert.ok(last.candidates.slice(0, 2).every((c) => c.score >= 3));
  assert.ok(last.candidates[0].reasons.length && last.candidates[1].reasons.length);
});

// ---------- page reads of the front tab ----------

test('a page read in the front tab is a place even without activity there; one in a background tab is not', () => {
  const sw = (sec, tab) => ev(sec, tab, 'tab', 'switched to this tab');
  const events = [
    sw(0, 1),
    ev(1, 1, 'click', 'clicked button: Make a copy', { title: 'Assignment - Docs' }),
    ev(1.2, 9, 'page', 'read page', { title: 'Background news' }), // tab 9 is not in front
    opened(1.5, 2, 1),
    // The new tab's page read is logged just before its switch line: it is the tab coming to the front.
    ev(2, 2, 'page', 'read page', { title: 'Copy of Assignment - Docs' }),
    sw(3, 2),
  ];
  const cut = cutBursts(events, { cut: 'groups' });
  const first = cut.bursts[0];
  assert.ok(first.events.some((e) => e.title === 'Copy of Assignment - Docs'));
  const places = createPlaceBook().placesOf(first);
  assert.ok(places.includes('Copy of Assignment - Docs'), JSON.stringify(places)); // no activity in tab 2
  assert.ok(!places.includes('Background news'));
});

// ---------- the sample's Gmail case ----------

test('the sample’s Gmail case: both Gmail bursts are on mail pages only and go to the standing Email episode', async () => {
  const cut = cutBursts(SAMPLE_EVENTS, { cut: 'groups' });
  const run = newRun({ source: 'sample', cut, settings: {}, modelStatus: 'available', chromeMajor: 158 });
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums: tabNumbers(SAMPLE_EVENTS), events: SAMPLE_EVENTS });
  const gmailJob = run.bursts.find((b) => cut.bursts[b.index].events.some((e) => /Application received/.test(e.text)));
  const gmailExpense = run.bursts.find((b) => cut.bursts[b.index].events.some((e) => /uber receipt/.test(e.text)));
  const tasks = new Set(cut.bursts[gmailJob.index].events.map((e) => SAMPLE_TASK_OF[e.id]).filter(Boolean));
  assert.deepEqual([...tasks], ['job']);
  // Before transit pages, the job email joined the expense episode by the receipt
  // page's title. Now the click on "Inbox" passes nothing on (a transit page), and
  // the burst has only mail pages: it goes to the standing episode, as does the
  // expense task's receipt search (look-ahead could give that one back; not done).
  for (const b of [gmailJob, gmailExpense]) {
    assert.equal(b.how, 'standing');
    assert.deepEqual(b.linkFrom, []);
  }
  assert.equal(gmailJob.episode, gmailExpense.episode);
  const ep = run.episodes.find((e) => e.id === gmailJob.episode);
  assert.equal(ep.standing, 'mail');
  assert.equal(ep.title, 'Email');
  // No other episode holds a mail page as a place that joins.
  for (const other of run.episodes.filter((e) => e !== ep)) assert.ok(Object.keys(other.places).every((p) => !/Gmail$/.test(p)), other.title);
});
