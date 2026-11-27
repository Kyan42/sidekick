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
  isFinished,
  mergeEpisodes,
  lookBackMerges,
  siteLabelOf,
  typedTextOf,
  LOOK_BACK_MS,
  DESCRIBE_SYSTEM,
  tidyLines,
  buildDescribePrompt,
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

test('ranking: place, words and the previous episode; none without a score', () => {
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
  // Nothing in common with anything: nothing to ask about.
  const none = rankCandidates({ episodes: eps, burstPlaces: [], burstWords: wordsOf('Unrelated'), prevEpisode: null, livePlaces });
  assert.deepEqual(none.map((r) => r.ep.id), []);
  // More than 5 with a score: only the top 5.
  // (A word in every episode does not count, so one episode is about something else.)
  const many = Array.from({ length: 7 }, (_, i) => episode(i + 1, { title: i < 6 ? 'Lemon tart' : 'Garden fence', lastT: T0 + i }));
  const five = rankCandidates({ episodes: many, burstPlaces: [], burstWords: wordsOf('lemon tart'), prevEpisode: 1, livePlaces });
  assert.equal(five.length, 5);
  assert.equal(five[0].ep.id, 1); // the previous episode breaks the tie
  // One shared word and nothing else is not worth a question; with the previous burst it is.
  const one = rankCandidates({ episodes: many, burstPlaces: [], burstWords: wordsOf('lemon'), prevEpisode: 1, livePlaces });
  assert.deepEqual(one.map((r) => [r.ep.id, r.score]), [[1, 2]]);
  assert.equal(rankCandidates({ episodes: many, burstPlaces: [], burstWords: wordsOf('lemon'), prevEpisode: null, livePlaces }).length, 0);
  // Few episodes and nothing in common: still none.
  assert.equal(rankCandidates({ episodes: eps.slice(0, 2), burstPlaces: [], burstWords: new Set(), prevEpisode: null, livePlaces }).length, 0);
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
  assert.deepEqual(asked, ['Newer task', 'Newer task', 'Older task', 'Older task']); // all candidates are asked; each yes is asked again
  assert.equal(rec.episode, 2);
  assert.equal(rec.stopAtFirstTrue, 1);
  assert.deepEqual(rec.candidates.map((c) => c.same), [true, true]);
});

test('an episode with nothing in common is not asked about: a new episode with no match call', async () => {
  let n = 0;
  const { state } = twoState({ matchAnswer: () => (++n, true) });
  const eps = [episode(1, { title: 'Booking a train', places: { 'Page 2': 1 }, lastT: T0 })];
  const rec = await runTwoBurst(state, burstOf([ev(10, 3, 'click', 'clicked button: Go', { title: 'Garden fence prices' })]), eps, new Map([[3, 1]]), null);
  assert.equal(rec.how, 'new');
  assert.equal(rec.candidates.length, 0);
  assert.equal(n, 0);
});

test('a yes that is not repeated when asked again counts as no', async () => {
  let n = 0;
  const { state } = twoState({ matchAnswer: () => ++n === 1 }); // yes, then no on the second ask
  const eps = [episode(1, { title: 'Garden fence', places: { 'Page 2': 1 }, lastT: T0 })];
  const rec = await runTwoBurst(state, burstOf([ev(10, 3, 'click', 'clicked button: Go', { title: 'Garden fence prices' })]), eps, new Map([[3, 1]]), null);
  assert.equal(rec.how, 'new');
  assert.deepEqual(rec.candidates.map((c) => [c.same, c.confirmed]), [[false, false]]);
  assert.equal(n, 2);
});

test('no candidate says yes: a new episode titled with the subject; a failed call counts as no', async () => {
  let n = 0;
  const failing = async () => ({ ok: false, error: 'writer down' });
  const { state } = twoState({ matchAnswer: () => (++n === 1 ? 'fail' : false) }, failing);
  // Each shares two words with the burst (one shared word alone is not asked about).
  // (No word is in all three, since a word every episode has does not count.)
  const eps = [episode(1, { title: 'Fence paint' }), episode(2, { title: 'Garden gate' }), episode(3, { title: 'Paint ideas' })];
  const rec = await runTwoBurst(state, burstOf([ev(0, 5, 'click', 'clicked button: Go', { title: 'Fence paint ideas for the garden gate' })]), eps, new Map([[5, 1]]), null);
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
  assert.ok(run.bursts.filter((b) => b.ok).every((b) => ['place', 'link', 'standing', 'match', 'new'].includes(b.how)));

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

// ---------- episode marks: input and form submits ----------

test('addBurst marks inputs, the last typing and the last submit; finished only when nothing was typed after the submit', async () => {
  const { state } = twoState({ matchAnswer: () => assert.fail('no match call expected') });
  const eps = [episode(1, { places: { 'Page 2': 1 } })]; // an episode stored before the marks existed
  assert.equal(isFinished(eps[0]), false, 'missing marks read as unknown');
  const nums = new Map([[2, 1]]);
  await runTwoBurst(state, burstOf([ev(0, 2, 'typed', 'typed "Ada" into textbox: Name'), ev(5, 2, 'typed', 'typed "  " into textbox: Notes'), ev(8, 2, 'chose', 'chose "Small" in combobox: Size'), ev(12, 2, 'click')], 1), eps, nums, null);
  assert.equal(eps[0].inputs, 2, 'typed and chose count; empty typing does not');
  assert.equal(eps[0].lastInputT, T0 + 0);
  assert.equal(eps[0].submittedT, null);
  assert.equal(isFinished(eps[0]), false, 'no submit seen: not finished');
  await runTwoBurst(state, burstOf([ev(60, 2, 'pasted', 'pasted "12 Elm Road" into textbox: Address'), ev(70, 2, 'submitted', 'submitted form: Order (4 fields)')], 2), eps, nums, null);
  assert.equal(eps[0].inputs, 3);
  assert.equal(eps[0].lastInputT, T0 + 60_000);
  assert.equal(eps[0].submittedT, T0 + 70_000);
  assert.equal(isFinished(eps[0]), true);
  // A later look at the page (no typing or pasting) does not reopen it.
  await runTwoBurst(state, burstOf([ev(600, 2, 'page'), ev(610, 2, 'click'), ev(615, 2, 'selected', 'selected "order number"')], 3), eps, nums, null);
  assert.equal(isFinished(eps[0]), true);
  assert.equal(eps[0].submittedT, T0 + 70_000);
  // Typing after the submit does.
  await runTwoBurst(state, burstOf([ev(900, 2, 'typed', 'typed "Fix" into textbox: Notes')], 4), eps, nums, null);
  assert.equal(eps[0].lastInputT, T0 + 900_000);
  assert.equal(isFinished(eps[0]), false);
});

// ---------- look back: a side trip named later ----------

const COMPOSE = { title: 'Compose - Wrenpost', url: 'mail.wrenpost.net/compose' };
const QS_ABOUT = { title: 'Quillstack - About', url: 'quillstack.dev/about' };
const QS_TEAM = { title: 'Quillstack - Team', url: 'quillstack.dev/team' };

test('site labels and typed text for look-back', () => {
  assert.equal(siteLabelOf('quillstack.dev'), 'quillstack');
  assert.equal(siteLabelOf('www.fernhill.co.uk'), 'fernhill');
  assert.equal(siteLabelOf('docs.quillstack.dev:8080'), 'quillstack');
  assert.equal(siteLabelOf('127.0.0.1'), null);
  assert.equal(siteLabelOf('localhost'), null);
  const text = typedTextOf([
    { kind: 'typed', text: 'typed "met the "Brindle" crew" into textbox: To Oakhaven' },
    { kind: 'typed', text: 'typed [hidden] into textbox: Password' },
    { kind: 'pasted', text: 'pasted "Pell & Co"' },
    { kind: 'pasted', text: 'pasted an image (png) into textbox: Body' },
    { kind: 'click', text: 'clicked button: "Send"' },
  ]);
  assert.equal(text, 'met the "Brindle" crew\nPell & Co');
});

test('look back: a look-up filed on its own merges into the message whose text names its site', async () => {
  const describedAt = [];
  const writer = async (evidence, { episodeId, index }) => {
    describedAt.push([episodeId, index]);
    return { ok: true, title: `About ${evidence.pages[0]}`, about: 'Stub.', ms: 1 };
  };
  const { state } = twoState({ matchAnswer: () => false }, writer);
  const eps = [];
  const nums = new Map([[1, 1], [2, 2], [3, 3]]);
  const run = (events, index, prev) => runTwoBurst(state, burstOf(events, index), eps, nums, prev);
  const r0 = await run([ev(0, 1, 'typed', 'typed "Dear hiring team," into textbox: Message', COMPOSE)], 0, null);
  const r1 = await run([ev(60, 2, 'click', 'clicked link: About', QS_ABOUT)], 1, 1);
  const r2 = await run([ev(120, 2, 'typed', 'typed "pricing" into searchbox: Search', QS_TEAM), ev(122, 2, 'submitted', 'submitted form: Search (1 fields)', QS_TEAM)], 2, 2);
  assert.deepEqual([r0.how, r1.how, r2.how], ['new', 'new', 'link']);
  assert.deepEqual(eps.map((e) => [e.id, e.bursts.length]), [[1, 1], [2, 2]]);
  assert.equal(eps[1].submittedT, T0 + 122_000);
  describedAt.length = 0;
  const r3 = await run([ev(200, 1, 'typed', 'typed "I have used Quillstack for a year." into textbox: Message', COMPOSE)], 3, 2);
  assert.equal(r3.how, 'place');
  assert.deepEqual(r3.merged, [{ from: 2, into: 1, word: 'quillstack', signal: 'site' }]);
  assert.equal(eps.length, 1, 'the look-up episode is gone');
  const a = eps[0];
  assert.deepEqual(a.bursts, [0, 1, 2, 3]);
  assert.deepEqual(a.notes, [r0.note, r1.note, r2.note, r3.note], 'notes interleaved in time order');
  assert.equal(a.lastNote, r3.note);
  assert.equal(a.submittedT, null, "a submit in the side trip does not finish the message");
  assert.deepEqual(a.side, { [QS_ABOUT.title]: true, [QS_TEAM.title]: true });
  assert.ok(a.places[QS_ABOUT.title] && a.siteCounts['quillstack.dev'] === 3);
  assert.deepEqual([...state.assigned.entries()].sort(), [[0, 1], [1, 1], [2, 1], [3, 1]]);
  assert.deepEqual(describedAt, [[1, 3]], 're-described once after the merge (size 4 is not a usual size)');
  assert.equal(a.title, `About ${COMPOSE.title}`);
  assert.equal(r3.calls, 2, 'describe and one task call; no model call decided the merge');

  // A later visit to the side site in a fresh tab does not join the message by place.
  const r4 = await run([ev(400, 3, 'click', 'clicked link: Careers', QS_ABOUT)], 4, 1);
  assert.equal(r4.how, 'new');
  assert.equal(r4.episode, 3, 'the merged-away id 2 is not given out again');
  assert.ok(!state.book.joinPlaces(eps[0]).includes(QS_ABOUT.title));
  // Typing the name again merges that new small episode too.
  const r5 = await run([ev(460, 1, 'typed', 'typed " Quillstack again." into textbox: Message', COMPOSE)], 5, 3);
  assert.deepEqual(r5.merged, [{ from: 3, into: 1, word: 'quillstack', signal: 'site' }]);
  assert.deepEqual(eps.map((e) => e.id), [1]);
  assert.deepEqual(eps[0].bursts, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(eps[0].absorbed, [2, 3]);
});

/** The message episode and a small look-up episode, as stored; the trigger burst is typed into the message at 600 s. */
function lookBackCase({ typed = 'typed "Thanks to Quillstack for the demo" into textbox: Message', a = {}, b = {}, more = [] } = {}) {
  const A = { ...episode(1, { title: 'Writing to Oakhaven', places: { [COMPOSE.title]: 3 }, lastT: T0 + 500_000 }), bursts: [0, 1, 4], notes: ['n0', 'n1', 'n4'], siteCounts: { 'mail.wrenpost.net': 3 }, ...a };
  const B = { ...episode(2, { title: 'Quillstack site', places: { [QS_ABOUT.title]: 2 }, lastT: T0 + 480_000 }), bursts: [2, 3], notes: ['n2', 'n3'], siteCounts: { 'quillstack.dev': 2 }, ...b };
  return { eps: [A, B, ...more], burst: burstOf([ev(600, 1, 'typed', typed, COMPOSE)], 5) };
}

test('look back: the planted case merges by code alone; every decoy does not', async () => {
  const check = async (opts, expectMerge, why) => {
    const { eps, burst } = lookBackCase(opts);
    const { state } = twoState({ matchAnswer: () => assert.fail('no match call expected') });
    const rec = await runTwoBurst(state, burst, eps, new Map([[1, 1]]), 1);
    assert.equal(rec.how, 'place', why);
    assert.equal(!!rec.merged, expectMerge, why);
    assert.equal(eps.length, expectMerge ? 1 + (opts.more || []).length : 2 + (opts.more || []).length, why);
  };
  await check({}, true, 'planted');
  await check({ typed: 'typed "Thanks for your time" into textbox: Message' }, false, 'site name never typed');
  await check({ typed: 'typed "the quillstacker team" into textbox: Message' }, false, 'inside a longer word');
  await check({ typed: 'typed "hello" into textbox: Quillstack' }, false, 'only in the field label');
  await check({ typed: 'typed [hidden] into textbox: Quillstack' }, false, 'hidden typed text');
  await check({ a: { standing: 'mail', title: 'Email' } }, false, 'A is standing');
  await check({ b: { standing: 'calendar' } }, false, 'B is standing');
  await check({ b: { bursts: [2, 3, 6, 7], notes: ['a', 'b', 'c', 'd'] } }, false, 'B has 4 bursts');
  await check({ b: { lastT: T0 + 600_000 - 16 * 60_000 } }, false, 'B last active 16 minutes earlier');
  await check({ b: { lastT: T0 + 600_000 - LOOK_BACK_MS } }, true, 'exactly 15 minutes still counts');
  await check({ b: { siteCounts: { 'localhost.dev': 2 } }, typed: 'typed "runs on localhost now" into textbox: Message' }, false, 'a general site');
  await check({ typed: 'typed "hi" into textbox: Search "Quillstack"' }, false, 'a field label ending in a quote');
  const C = { ...episode(3, { title: 'Quillstack docs', places: { 'Docs - Quillstack': 1 } }), siteCounts: { 'docs.quillstack.dev': 1 } };
  await check({ more: [C] }, false, 'a third episode has that site name');
});

test('mergeEpisodes is pure; a page A had itself is not a side page; later normal filing clears side', async () => {
  const { eps } = lookBackCase();
  const [A, B] = eps;
  A.places[QS_ABOUT.title] = 1; // A had this page itself
  B.places['Quillstack - Pricing'] = 1;
  B.placeUrls = { 'Quillstack - Pricing': true };
  B.inputs = 2;
  B.lastInputT = T0 + 470_000;
  B.submittedT = T0 + 475_000;
  A.inputs = 1;
  A.lastInputT = T0 + 400_000;
  const before = structuredClone([A, B]);
  const m = mergeEpisodes(A, B);
  assert.deepEqual([A, B], before, 'inputs unchanged');
  assert.deepEqual(m.side, { 'Quillstack - Pricing': true });
  assert.equal(m.places[QS_ABOUT.title], 3);
  assert.deepEqual(m.bursts, [0, 1, 2, 3, 4]);
  assert.deepEqual(m.notes, ['n0', 'n1', 'n2', 'n3', 'n4']);
  assert.equal(m.lastNote, 'n4');
  assert.equal(m.inputs, 3);
  assert.equal(m.lastInputT, T0 + 470_000);
  assert.equal(m.submittedT ?? null, null);
  assert.deepEqual(m.siteCounts, { 'mail.wrenpost.net': 3, 'quillstack.dev': 2 });
  assert.ok(m.placeUrls['Quillstack - Pricing']);
  assert.equal(lookBackMerges({ into: m, episodes: [m], typed: 'Quillstack', endT: T0 + 600_000 }).length, 0);
  // A burst filed into the merged episode by place on its own page, that also used the side page, makes it its own again.
  const { state } = twoState({ matchAnswer: () => false });
  const list = [m];
  await runTwoBurst(state, burstOf([ev(700, 1, 'click', null, COMPOSE), ev(705, 1, 'click', null, { title: 'Quillstack - Pricing', url: 'quillstack.dev/pricing' })], 6), list, new Map([[1, 1]]), 1);
  assert.deepEqual(list[0].side, {});
});

// ---------- site hub pages ----------

const FH = 'fernhill.example.com';
const FEED = { title: 'Feed | Fernhill', url: `${FH}/feed/` };
const THREAD_A = { title: 'Messaging | Fernhill', url: `${FH}/messaging/thread/2-a8Fk3Lq9/` };
const THREAD_B = { title: '(1) Messaging | Fernhill', url: `${FH}/messaging/thread/2-Zp4Wm7Rt/` };
const GROVE = { title: 'Maple Grove | Fernhill', url: `${FH}/groves/maple-grove/` };

test('two message threads under one hub title are two places; a click from one thread to the other carries nothing', async () => {
  const { state } = twoState({ matchAnswer: () => false });
  const eps = [];
  const nums = new Map([[1, 1]]);
  const first = await runTwoBurst(state, burstOf([ev(0, 1, 'typed', 'typed "Thanks, Robin" into textbox: Write a message', THREAD_A)], 0), eps, nums, null);
  assert.equal(first.how, 'new');
  assert.deepEqual(Object.keys(eps[0].places), [THREAD_A.url]);
  assert.deepEqual(eps[0].transit, {});
  // Back in the same thread later: joins by place.
  const again = await runTwoBurst(state, burstOf([ev(600, 1, 'typed', 'typed "One more thing" into textbox: Write a message', THREAD_A)], 1), eps, nums, null);
  assert.equal(again.how, 'place');
  assert.equal(again.episode, eps[0].id);
  // In the same tab, a click in the thread list opens the other thread: not by place, and not by link.
  let asked = 0;
  const { state: s2 } = twoState({ matchAnswer: () => (++asked, false) });
  const eps2 = [];
  // (The click on the other conversation ends the first burst; the second burst starts with the nav it drove.)
  const a = ev(0, 1, 'typed', 'typed "Thanks, Robin" into textbox: Write a message', THREAD_A);
  const click = ev(10, 1, 'click', 'clicked link: Sam Ridge', THREAD_A);
  await runTwoBurst(s2, burstOf([a, click], 0), eps2, nums, null);
  const nav = ev(11, 1, 'nav', `went to ${THREAD_B.url}`, { title: '', url: THREAD_B.url });
  const typed = ev(15, 1, 'typed', 'typed "Hello Sam" into textbox: Write a message', THREAD_B);
  const other = await runTwoBurst(s2, burstOf([nav, typed], 1), eps2, nums, eps2[0].id);
  assert.deepEqual(other.linkFrom, []);
  assert.notEqual(other.how, 'place');
  assert.notEqual(other.how, 'link');
  assert.equal(other.how, 'new');
  assert.ok(asked > 0, 'the candidates path asked the model');
  assert.deepEqual(eps2.map((e) => e.places[THREAD_B.url] ? e.id : null).filter(Boolean), [other.episode]);
});

test('a burst only on the site feed does not join the episode that used the feed: it is asked, and no standing episode is made', async () => {
  let asked = 0;
  const { state } = twoState({ matchAnswer: () => (++asked, false) });
  const eps = [episode(1, { title: 'Maple Grove visit', places: { [FEED.title]: 2, [GROVE.title]: 3 } })];
  eps[0].transit = { [FEED.title]: 'hub' };
  const rec = await runTwoBurst(state, burstOf([ev(0, 1, 'click', 'clicked button: Like', FEED), ev(3, 1, 'page', 'read page', { ...FEED, title: '(3) Feed | Fernhill' })]), eps, new Map([[1, 1]]), 1);
  assert.notEqual(rec.how, 'place');
  assert.notEqual(rec.how, 'standing');
  assert.equal(rec.how, 'new');
  assert.ok(asked > 0, 'the candidates path asked the model');
  assert.ok(rec.candidates.every((c) => !c.reasons.some((r) => r.startsWith('same page'))));
  const ep = eps.find((e) => e.id === rec.episode);
  assert.equal(ep.standing, undefined);
  assert.deepEqual(ep.transit, { [FEED.title]: 'hub' });
  assert.deepEqual(rec.transit, { [FEED.title]: 'hub' });
});

test('a specific page on the same site still joins by place', async () => {
  const { state } = twoState({ matchAnswer: () => assert.fail('no match call expected') });
  const eps = [episode(1, { title: 'Maple Grove visit', places: { [FEED.title]: 2, [GROVE.title]: 3 } })];
  eps[0].transit = { [FEED.title]: 'hub' };
  const rec = await runTwoBurst(state, burstOf([ev(0, 1, 'click', 'clicked link: Opening times', { ...GROVE, title: `(2) ${GROVE.title}` }), ev(2, 2, 'click', 'clicked button: Like', FEED)]), eps, new Map([[1, 1]]), null);
  assert.equal(rec.how, 'place');
  assert.equal(rec.episode, 1);
  assert.deepEqual(rec.places, [GROVE.title]);
});

test('a stored episode with no transit map holding the feed does not join a new burst by it', async () => {
  let asked = 0;
  const { state } = twoState({ matchAnswer: () => (++asked, false) });
  const eps = [episode(1, { title: 'Maple Grove visit', places: { [FEED.title]: 2, [GROVE.title]: 3 } })]; // stored before hub pages
  eps[0].siteCounts = { [FH]: 5 };
  eps[0].sites = [FH];
  const rec = await runTwoBurst(state, burstOf([ev(0, 1, 'click', 'clicked button: Like', FEED)]), eps, new Map([[1, 1]]), 1);
  assert.notEqual(rec.how, 'place');
  assert.equal(rec.how, 'new');
  assert.ok(asked > 0);
});

test('the describe prompt leaves out how the person moved around', () => {
  const lines = [
    '09:00:00  chrome  -  came back to Chrome',
    '09:00:01  tab 2  New Tab  opened a new tab from tab 1',
    '09:00:01  tab 2  New Tab  switched to this tab',
    '09:00:05  tab 3  Garden shed plan - Notes  switched to this tab',
    '09:00:09  tab 3  Garden shed plan - Notes  typed "Felt roof" into textbox: Notes',
    '09:00:20  tab 2  Weekend weather  closed this tab',
    '09:00:30  chrome  -  left Chrome (another app in front)',
  ];
  assert.deepEqual(tidyLines(lines), [
    '09:00:05  tab 3  Garden shed plan - Notes  looked at this page',
    '09:00:09  tab 3  Garden shed plan - Notes  typed "Felt roof" into textbox: Notes',
  ]);
  // Nothing but moving around: the lines are kept, so the prompt is never empty.
  const only = ['09:00:00  chrome  -  came back to Chrome', '09:00:02  chrome  -  left Chrome (another app in front)'];
  assert.deepEqual(tidyLines(only), only);
  assert.deepEqual(tidyLines([]), []);
  // A page title that happens to end like a moving line is not touched: only the action is matched.
  assert.deepEqual(tidyLines(['09:00:00  tab 1  How I closed this tab  clicked button: Save']), ['09:00:00  tab 1  How I closed this tab  clicked button: Save']);
});

test('a merged episode keeps the subject of whichever note is latest', () => {
  const a = { id: 1, title: 'A', places: {}, notes: ['a1', 'a2'], bursts: [1, 5], lastNote: 'a2', lastSubject: 'A latest', firstT: 1, lastT: 5 };
  const b = { id: 2, title: 'B', places: {}, notes: ['b1'], bursts: [3], lastNote: 'b1', lastSubject: 'B latest', firstT: 3, lastT: 3 };
  assert.equal(mergeEpisodes(a, b).lastSubject, 'A latest');
  assert.equal(mergeEpisodes(a, { ...b, bursts: [9] }).lastSubject, 'B latest');
  assert.equal(mergeEpisodes({ ...a, lastSubject: undefined }, { ...b, bursts: [] , notes: [] }).lastSubject, '');
});
