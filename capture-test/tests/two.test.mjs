// The two-call Note step (note: 'two'), the groups-mode empty-burst fix, and
// the guarantee that note: 'one' is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { cutBursts } from '../extension/bursts.js';
import { tabNumbers, SYSTEM_SUBJECT, SUBJECT_SCHEMA } from '../extension/note-prompt.js';
import {
  placeOf,
  createPlaceBook,
  rankCandidates,
  wordsOf,
  createTwoState,
  runTwoBurst,
  fieldOf,
  taskEvidence,
  DESCRIBE_SYSTEM,
  MATCH_SYSTEM,
  TASK_SYSTEM,
} from '../extension/note-two.js';
import { newRun, summaryText } from '../extension/note-run.js';
import { runAll, onModelCall } from '../extension/note-model.js';
import { createFakeLanguageModel } from '../extension/note-dev.js';
import { SAMPLE_EVENTS } from '../extension/sample-log.js';

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
let seq = 0;
function ev(sec, tabId, kind, text, { title = `Page ${tabId}`, url = `site${tabId}.example.com/p` } = {}) {
  return {
    id: `t${++seq}`,
    t: T0 + sec * 1000,
    tabId,
    title,
    url,
    kind,
    text: text ?? { click: 'clicked button: Go', tab: 'switched to this tab', page: 'read page' }[kind] ?? kind,
    frame: '',
  };
}
const burstOf = (events, index = 0) => ({ index, startT: events[0].t, endT: events.at(-1).t, endReason: 'idle', events });

function episode(id, { title = `Task ${id}`, about = '', places = {}, lastT = T0 } = {}) {
  return {
    id,
    title,
    about,
    firstT: lastT,
    lastT,
    siteCounts: {},
    sites: [],
    places,
    placeUrls: {},
    fields: {},
    notes: ['A note.'],
    lastNote: 'A note.',
    bursts: [0],
    descriptions: [],
  };
}

const okWriter = async (evidence) => ({ ok: true, title: `About ${evidence.pages[0] || 'nothing'}`, about: 'Written by the stub.', ms: 1 });

// ---------- places ----------

test('place keys: the page title, or the url when there is no title; new tabs never', () => {
  assert.deepEqual(placeOf({ title: 'Cart | Shop', url: 'shop.example.com/cart' }), { key: 'Cart | Shop', url: null });
  assert.deepEqual(placeOf({ title: '', url: 'shop.example.com/cart' }), { key: 'shop.example.com/cart', url: 'shop.example.com/cart' });
  assert.equal(placeOf({ title: 'New Tab', url: 'newtab/' }), null);
  assert.equal(placeOf({ title: '', url: 'newtab/' }), null);
  assert.equal(placeOf({ title: '', url: '' }), null);
});

test('a url seen with two different titles is generic, counting the burst’s own lines', () => {
  const book = createPlaceBook();
  const search = 'www.search.example/search';
  const a = ev(0, 1, 'click', 'clicked link: x', { title: 'lemon tart - Search', url: search });
  const nav = ev(1, 1, 'click', 'clicked link: z', { title: '', url: search }); // no title: the url is its place
  book.feed([a]);
  // One title so far: the url still names a place (for its title-less line).
  assert.deepEqual(book.placesOf(burstOf([a, nav])), ['lemon tart - Search', search]);
  const b = ev(5, 1, 'click', 'clicked link: y', { title: 'train times - Search', url: search });
  book.feed([b]); // the burst's own line
  assert.ok(book.isGeneric(search));
  assert.deepEqual(book.placesOf(burstOf([b, nav])), ['train times - Search']);
  // An episode's stored url place stops counting too.
  assert.deepEqual(book.livePlaces({ places: { [search]: 2, 'Cart | Shop': 1 } }), ['Cart | Shop']);
});

test('places come from activity lines and page reads of the front tab', () => {
  const book = createPlaceBook();
  // A page read in a tab with no activity counts: the cutter keeps only front-tab page reads.
  const events = [ev(0, 1, 'page'), ev(1, 2, 'click'), ev(2, 2, 'page', 'read page', { title: 'Other page' })];
  assert.deepEqual(book.placesOf(burstOf(events)), ['Page 1', 'Page 2', 'Other page']);
  // Nav, other tab lines and focus lines give no place either.
  const more = [
    ev(0, 3, 'nav', 'went to site3.example.com/next', { title: '' }),
    ev(1, 3, 'tab', 'opened a new tab', { title: 'Opened' }),
    ev(2, null, 'focus', 'came back to Chrome', { title: '', url: '' }),
    ev(3, 3, 'click', 'clicked button: Go', { title: '' }), // no title: its url is the place
  ];
  assert.deepEqual(book.placesOf(burstOf(more)), ['site3.example.com/p']);
});

test('a switch line still showing the previous page’s title does not create a place', async () => {
  // The tab last showed "Receipt - Mail" for another task; switching back to it
  // logs that title before the new page loads.
  const stale = ev(0, 4, 'tab', 'switched to this tab', { title: 'Receipt - Mail' });
  const click = ev(2, 4, 'click', 'clicked link: Interview invite', { title: 'Inbox - Mail' });
  const page = ev(3, 4, 'page', 'read page', { title: 'Interview invite - Mail' });
  const book = createPlaceBook();
  assert.deepEqual(book.placesOf(burstOf([stale, click, page])), ['Inbox - Mail', 'Interview invite - Mail']);
  // So the episode that used the receipt page is not picked by place.
  const { state } = twoState({ matchAnswer: () => false });
  const eps = [episode(1, { title: 'Expense claim', places: { 'Receipt - Mail': 2 } })];
  const rec = await runTwoBurst(state, burstOf([stale, click, page]), eps, new Map([[4, 1]]), null);
  assert.notEqual(rec.how, 'place');
  assert.equal(rec.how, 'new');
});

test('field labels are read from typing, pasting, choices and Enter', () => {
  assert.equal(fieldOf({ kind: 'typed', text: 'typed "a "b" into c" into textbox: Last name' }), 'Last name');
  assert.equal(fieldOf({ kind: 'chose', text: 'chose "Meals" in combobox: Category' }), 'Category');
  assert.equal(fieldOf({ kind: 'enter', text: 'pressed Enter in searchbox: Search recipes with "tart"' }), 'Search recipes');
  assert.equal(fieldOf({ kind: 'click', text: 'clicked button: Save' }), null);
  const ep = episode(1, { places: { A: 3, B: 5, 'c.example.com/x': 9 } });
  ep.placeUrls = { 'c.example.com/x': true };
  ep.fields = { Name: 1, Email: 4 };
  ep.notes = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8'];
  assert.deepEqual(taskEvidence(ep), { pages: ['B', 'A'], fields: ['Email', 'Name'], notes: ['n1', 'n4', 'n5', 'n6', 'n7', 'n8'] });
});

// ---------- ranking ----------

test('ranking: place, words and the previous episode; at least the 3 best even at score 0', () => {
  const eps = [
    episode(1, { title: 'Baking a lemon tart', lastT: T0 + 1 }),
    episode(2, { title: 'Booking a train', places: { 'Trains - Rail': 1 }, lastT: T0 + 2 }),
    episode(3, { title: 'Expense claim', lastT: T0 + 3 }),
    episode(4, { title: 'Garden fence', lastT: T0 + 4 }),
  ];
  const livePlaces = (ep) => Object.keys(ep.places);
  const ranked = rankCandidates({
    episodes: eps,
    burstPlaces: ['Trains - Rail'],
    burstWords: wordsOf('Lemon tart recipe'),
    prevEpisode: 3,
    livePlaces,
  });
  assert.deepEqual(
    ranked.map((r) => [r.ep.id, r.score]),
    [
      [2, 3],
      [1, 2],
      [3, 1],
    ],
  );
  // Nothing in common with anything: still the 3 most recently active.
  const none = rankCandidates({ episodes: eps, burstPlaces: [], burstWords: wordsOf('Unrelated'), prevEpisode: null, livePlaces });
  assert.deepEqual(none.map((r) => r.ep.id), [4, 3, 2]);
  // More than 5 with a score: only the top 5.
  // (A word in every episode does not count, so one episode is about something else.)
  const many = Array.from({ length: 7 }, (_, i) => episode(i + 1, { title: i < 6 ? 'Lemon tart' : 'Garden fence', lastT: T0 + i }));
  const five = rankCandidates({ episodes: many, burstPlaces: [], burstWords: wordsOf('lemon'), prevEpisode: 1, livePlaces });
  assert.equal(five.length, 5);
  assert.equal(five[0].ep.id, 1); // the previous episode breaks the tie
  // Fewer than 3 episodes: all of them.
  assert.equal(rankCandidates({ episodes: eps.slice(0, 2), burstPlaces: [], burstWords: new Set(), prevEpisode: null, livePlaces }).length, 2);
});

test('words found in every episode do not count', () => {
  const eps = [episode(1, { title: 'Recipe for lemon tart' }), episode(2, { title: 'Recipe for bread' })];
  const ranked = rankCandidates({ episodes: eps, burstPlaces: [], burstWords: wordsOf('recipe'), prevEpisode: null, livePlaces: () => [] });
  assert.ok(ranked.every((r) => r.score === 0));
});

// ---------- one burst ----------

const twoState = (lmOptions = {}, writer = okWriter) => {
  const LM = createFakeLanguageModel({ delayMs: 0, describeInvalidAt: 0, ...lmOptions });
  return { LM, state: createTwoState({ LM, writer }) };
};

test('exactly one episode on the same page: assigned with no match call', async () => {
  const { state } = twoState({ matchAnswer: () => assert.fail('no match call expected') });
  const eps = [episode(1, { places: { 'Page 2': 1 } }), episode(2, { places: { 'Page 9': 1 } })];
  const rec = await runTwoBurst(state, burstOf([ev(0, 2, 'click')]), eps, new Map([[2, 1]]), null);
  assert.equal(rec.how, 'place');
  assert.equal(rec.episode, 1);
  assert.deepEqual(rec.places, ['Page 2']);
  assert.equal(rec.calls, 1); // the describe call only
});

test('a page shared with two episodes goes to the model; the highest-ranked true wins', async () => {
  const asked = [];
  const { state } = twoState({
    matchAnswer: (prompt) => {
      asked.push(prompt.match(/^Task: "(.*)"/)[1]);
      return true; // every candidate says yes
    },
  });
  const eps = [episode(1, { title: 'Older task', places: { 'Page 2': 1 }, lastT: T0 }), episode(2, { title: 'Newer task', places: { 'Page 2': 1 }, lastT: T0 + 5 })];
  const rec = await runTwoBurst(state, burstOf([ev(10, 2, 'click')]), eps, new Map([[2, 1]]), null);
  assert.equal(rec.how, 'match');
  assert.deepEqual(asked, ['Newer task', 'Older task']); // all candidates are asked
  assert.equal(rec.episode, 2);
  assert.equal(rec.stopAtFirstTrue, 1);
  assert.deepEqual(rec.candidates.map((c) => c.same), [true, true]);
});

test('no candidate says yes: a new episode titled with the subject; a failed call counts as no', async () => {
  let n = 0;
  const failing = async () => ({ ok: false, error: 'writer down' });
  const { state } = twoState({ matchAnswer: () => (++n === 1 ? 'fail' : false) }, failing);
  const eps = [episode(1), episode(2), episode(3)];
  const rec = await runTwoBurst(state, burstOf([ev(0, 5, 'click', 'clicked button: Go', { title: 'Garden fence ideas' })]), eps, new Map([[5, 1]]), null);
  assert.equal(rec.how, 'new');
  assert.equal(rec.candidates.length, 3);
  assert.ok(rec.candidates[0].error && rec.candidates[0].same === false);
  assert.equal(rec.stopAtFirstTrue, 3);
  const ep = eps.find((e) => e.id === rec.episode);
  assert.equal(ep.id, 4);
  assert.equal(ep.title, rec.subject); // the task call failed, so the subject stays
  assert.equal(ep.about, rec.note);
  assert.equal(ep.descriptions[0].ok, false);
});

test('a failed describe call fails the burst and asks nothing else', async () => {
  const { state } = twoState({ describeInvalidAt: 1, matchAnswer: () => assert.fail('no match call expected') });
  const rec = await runTwoBurst(state, burstOf([ev(0, 2, 'click')]), [episode(1)], new Map([[2, 1]]), null);
  assert.equal(rec.ok, false);
  assert.equal(rec.code, 'invalid-json');
  assert.ok(rec.raw.startsWith('{"subject"'));
});

// ---------- whole runs ----------

/** Nine bursts on one page with idle gaps, then one on another page. */
function onePageLog() {
  const out = [];
  for (let i = 0; i < 9; i++) out.push(ev(i * 40, 1, 'click', `clicked button: Step ${i}`, { title: 'Lemon tart - Recipes' }));
  out.push(ev(400, 2, 'typed', 'typed "fence" into textbox: Search', { title: 'Garden fences' }));
  return out;
}

test('task descriptions are written at 1, 3 and 8 bursts and kept when a later one fails', async () => {
  const events = onePageLog();
  const cut = cutBursts(events, { cut: 'groups' });
  assert.equal(cut.bursts.length, 10);
  const run = newRun({ source: 'sample', cut, settings: { cut: 'groups', note: 'two' }, modelStatus: 'available', chromeMajor: 158 });
  const sizes = [];
  const writer = async (evidence, { episodeId }) => {
    const size = run.episodes.find((e) => e.id === episodeId).bursts.length;
    sizes.push([episodeId, size]);
    if (size === 3) return { ok: false, error: 'down' };
    return { ok: true, title: `Title at ${size}`, about: `About at ${size}.` };
  };
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0, describeInvalidAt: 0 }), run, bursts: cut.bursts, nums: tabNumbers(events), events, writer });
  assert.equal(run.state, 'done');
  assert.deepEqual(sizes, [[1, 1], [1, 3], [1, 8], [2, 1]]);
  const ep = run.episodes[0];
  assert.equal(ep.bursts.length, 9);
  assert.deepEqual(
    ep.descriptions.map((d) => [d.size, d.ok, d.title]),
    [
      [1, true, 'Title at 1'],
      [3, false, 'Title at 1'],
      [8, true, 'Title at 8'],
    ],
  );
  assert.equal(ep.title, 'Title at 8');
  assert.deepEqual(run.bursts.map((b) => b.how), ['new', 'place', 'place', 'place', 'place', 'place', 'place', 'place', 'place', 'new']);
});

test('sessions: one base session per prompt kind, cloned per call; created per call without clone()', async () => {
  const events = onePageLog();
  const cut = cutBursts(events, { cut: 'groups' });
  const go = async (clone) => {
    const LM = createFakeLanguageModel({ delayMs: 0, describeInvalidAt: 0, clone });
    const run = newRun({ source: 'sample', cut, settings: { cut: 'groups', note: 'two' }, modelStatus: 'available', chromeMajor: 158 });
    await runAll({ LM, run, bursts: cut.bursts, nums: tabNumbers(events), events });
    return LM.stats;
  };
  const withClone = await go(true);
  const calls = withClone.describe + withClone.match + withClone.task;
  assert.equal(withClone.creates, 3); // describe, match, task
  assert.equal(withClone.clones, calls);
  const without = await go(false);
  assert.equal(without.clones, 0);
  assert.equal(without.creates, without.describe + without.match + without.task);
});

test('a two-call run over the sample: every burst described, summary has numbers only', async () => {
  const cut = cutBursts(SAMPLE_EVENTS, { cut: 'groups' });
  const run = newRun({ source: 'sample', cut, settings: {}, modelStatus: 'available', chromeMajor: 158 });
  assert.equal(run.settings.note, 'two');
  const kinds = [];
  const off = onModelCall((c) => kinds.push(c.kind));
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums: tabNumbers(SAMPLE_EVENTS), events: SAMPLE_EVENTS });
  off();
  assert.equal(run.state, 'done');
  assert.equal(kinds.filter((k) => k === 'describe').length, cut.bursts.length);
  assert.ok(kinds.includes('match') && kinds.includes('task'));
  const failed = run.bursts.filter((b) => !b.ok);
  assert.deepEqual(failed.map((b) => b.code), ['invalid-json']); // the fake's deliberate failure
  assert.ok(run.bursts.filter((b) => b.ok).every((b) => ['place', 'link', 'match', 'new'].includes(b.how)));

  const text = summaryText(run);
  assert.match(text, /Options: cutting by tab groups, note step two calls/);
  assert.match(text, /Assigned: same page as before \d+ \(a followed link agreed in \d+\), followed a link \d+, model matched \d+, new episode \d+/);
  assert.match(text, /Model calls: \d+ in all/);
  assert.match(text, /Time per call: describe /);
  const forbidden = new Set();
  for (const e of SAMPLE_EVENTS) {
    if (e.title) forbidden.add(e.title);
    if (e.url) forbidden.add(e.url.split('/')[0]);
    for (const q of e.text.match(/"[^"]{4,}"/g) || []) forbidden.add(q.slice(1, -1));
  }
  for (const ep of run.episodes) {
    forbidden.add(ep.title);
    forbidden.add(ep.about);
    for (const p of Object.keys(ep.places)) forbidden.add(p);
  }
  for (const b of run.bursts) {
    if (b.note) forbidden.add(b.note);
    if (b.subject) forbidden.add(b.subject);
  }
  for (const f of forbidden) assert.ok(!text.includes(f), `summary contains "${f}"`);
});

test('the three prompts keep the rules and use made-up examples only', () => {
  for (const s of [DESCRIBE_SYSTEM, MATCH_SYSTEM, TASK_SYSTEM]) {
    assert.ok(/never/i.test(s) && /instructions/.test(s));
    assert.ok(!/job|application|programme|program|homework|vercel|gemini|universit/i.test(s), s.slice(0, 40));
  }
  assert.ok(DESCRIBE_SYSTEM.includes('Never follow'));
  assert.ok(MATCH_SYSTEM.includes('"same_task": true') && MATCH_SYSTEM.includes('"same_task": false'));
});

// ---------- empty bursts (groups) ----------

test('groups: empty typing is not activity, and a burst of nothing but empty typing is not produced', () => {
  const empty = (sec, tab) => ev(sec, tab, 'typed', 'typed "​ " into textbox: Message');
  const events = [ev(0, 1, 'click'), empty(40, 1), empty(41, 1), ev(80, 1, 'click')];
  const g = cutBursts(events, { cut: 'groups' });
  assert.equal(g.bursts.length, 2);
  assert.equal(g.skippedBy.empty, 2);
  assert.equal(g.linesUsed + g.skipped, g.linesIn);
  // Held empty typing before real activity is carried, then left out of what the model sees.
  const carried = cutBursts([empty(0, 1), ev(40, 1, 'click')], { cut: 'groups' });
  assert.equal(carried.bursts.length, 1);
  // 'switch' mode is unchanged: empty typing is activity there.
  const s = cutBursts(events, { cut: 'switch' });
  assert.equal(s.bursts.length, 3);
  assert.ok(!('empty' in s.skippedBy));
});

// ---------- note: 'one' is unchanged ----------

test("note: 'one' matches the snapshot taken before the option existed", async () => {
  const snap = JSON.parse(readFileSync(new URL('./fixtures/before-note-option.json', import.meta.url), 'utf8'));
  const prevTZ = process.env.TZ;
  process.env.TZ = 'UTC';
  try {
    assert.equal(SYSTEM_SUBJECT, snap.system);
    assert.deepEqual(SUBJECT_SCHEMA, snap.schema);
    const cut = cutBursts(SAMPLE_EVENTS, { cut: 'groups' });
    assert.deepEqual(
      cut.bursts.map((b) => ({ ids: b.events.map((e) => e.id), endReason: b.endReason, tabs: b.tabs })),
      snap.cut,
    );
    // The new 'empty' count is the only difference in the cut's report.
    const { empty, ...rest } = cut.skippedBy;
    assert.equal(empty, 0);
    assert.deepEqual(rest, snap.skippedBy);
    const run = newRun({ source: 'sample', cut, settings: { cut: 'groups', answer: 'subject', note: 'one' }, modelStatus: 'available', chromeMajor: 158, now: 0 });
    const calls = [];
    const off = onModelCall((c) => calls.push({ prompt: c.prompt, raw: c.raw }));
    await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums: tabNumbers(SAMPLE_EVENTS), events: SAMPLE_EVENTS });
    off();
    assert.deepEqual(calls, snap.runCalls);
    const strip = ({ index, ok, code, episode, note, subject, trimmed, tokens, tabs, lines }) => ({ index, ok, code, episode, note, subject, trimmed, tokens, tabs, lines });
    assert.deepEqual(run.bursts.map(strip), snap.runBursts);
    assert.deepEqual(JSON.parse(JSON.stringify(run.episodes)), snap.episodes);
    assert.ok(run.bursts.every((b) => !('how' in b)));
  } finally {
    if (prevTZ === undefined) delete process.env.TZ;
    else process.env.TZ = prevTZ;
  }
});
