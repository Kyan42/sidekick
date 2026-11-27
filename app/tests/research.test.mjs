// research.js: background research over made-up log lines and episodes, with
// the reminder engine's real presence tracking, a fake on-device model and a
// fake cloud. Times are seconds after T0.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createResearchEngine,
  questionFor,
  checkDecision,
  checkQuestion,
  parseResearch,
  parseLenient,
  isSearchRefused,
  normaliseSaved,
  buildDecidePrompt,
  cloudRequest,
  DECIDE_SYSTEM,
  MATCH_SYSTEM,
  RESEARCH_SYSTEM,
  REPLY_FORMAT,
  LEAVE_MS,
  MIN_LEAVE_MS,
  MAX_LEAVE_MS,
  MAX_QUESTION,
  CONSIDER_WITHIN_MS,
  KINDS,
  searchRequest,
  structureRequest,
  PERSON_SYSTEM,
  itemMentioned,
  tickItem,
} from '../src/research.js';
import { createNudgeEngine } from '../src/nudge.js';
import { fakeDecideAnswer, fakeMatchAnswer, createFakeCloud } from '../src/fake.js';
import { ev, T0 } from './helpers.mjs';

const FELLOW = { title: 'Apply - Corvale Fellowship', url: 'corvale.example.org/apply' };
const RULES = { title: 'Rules | Corvale Fellowship', url: 'corvale.example.org/rules' };
const STUDIO = { title: 'About us - Brindle Works', url: 'brindle.example.com/about' };
const NEWS = { title: 'Weather - News', url: 'news.example.com/weather' };
const SECRET = 'Typed a secret plan about Ottoline';

const LEAVE = LEAVE_MS / 1000;

function episode(id, places, extra = {}) {
  return {
    id,
    title: `Task ${id}`,
    about: `Working on task ${id}.`,
    firstT: T0 - 3600_000,
    lastT: T0,
    places: Object.fromEntries(places.map((p) => [p, 2])),
    placeUrls: {},
    transit: {},
    notes: [SECRET],
    bursts: [0, 1],
    inputs: 2,
    ...extra,
  };
}

const fellowEp = (extra) => episode(1, [FELLOW.title, RULES.title], { title: 'Corvale Fellowship form', ...extra });
const studioEp = (extra) => episode(2, [STUDIO.title], { title: 'Looking into a studio', ...extra });

const flush = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

/** The real presence (nudge.js), a fake on-device model that answers by prompt, and an optional fake cloud. */
function harness({ episodes = [fellowEp(), studioEp()], cloud = null, settings = { leaveMs: LEAVE_MS }, paused = () => false, answer = null, notes = {}, modelIdle = () => true } = {}) {
  const joinPlaces = (ep) => Object.keys(ep.places || {});
  const nudges = createNudgeEngine({ episodes: () => episodes, joinPlaces });
  const asks = [];
  const decisions = [];
  const persisted = [];
  let changes = 0;
  const clock = { now: T0 };
  const ask = async (req) => {
    asks.push(req);
    if (answer) return answer(req);
    if (req.system === PERSON_SYSTEM) return { ok: true, text: '{"person":false}', json: { person: false } };
    const text = req.system === DECIDE_SYSTEM ? fakeDecideAnswer(req.prompt) : fakeMatchAnswer(req.prompt);
    return { ok: true, text, json: JSON.parse(text) };
  };
  const eng = createResearchEngine({
    episodes: () => episodes,
    joinPlaces,
    presence: () => nudges.presence(),
    notesFor: (id) => notes[id] || [],
    ask,
    modelIdle,
    cloud,
    isPaused: paused,
    clock: () => clock.now,
    settings,
    onChange: () => changes++,
    onPersist: (s) => persisted.push(s),
    onDecision: (d) => decisions.push(d),
  });
  const at = (sec) => (clock.now = T0 + sec * 1000);
  return {
    eng,
    nudges,
    asks,
    decisions,
    persisted,
    episodes,
    clock,
    changes: () => changes,
    at,
    feed: (...evs) => {
      for (const e of evs) {
        clock.now = e.t;
        nudges.event(e);
        eng.tick(e.t);
      }
    },
    tick: async (sec) => {
      at(sec);
      nudges.tick(clock.now);
      eng.tick(clock.now);
      await flush();
    },
    decides: () => asks.filter((a) => a.system === DECIDE_SYSTEM),
    matches: () => asks.filter((a) => a.system === MATCH_SYSTEM),
  };
}

/** Work on the fellowship pages from `from` s, then a switch to the news at `leave` s, with a click there. */
function workThenLeave(h, { from = 0, leave = 30, tab = 1 } = {}) {
  h.feed(ev(from, tab, 'tab', null, FELLOW), ev(from + 5, tab, 'click', null, FELLOW), ev(from + 20, tab, 'typed', 'typed "x" into textbox: Name', FELLOW));
  h.feed(ev(leave, 9, 'tab', null, NEWS), ev(leave + 2, 9, 'click', null, NEWS));
}

// ---------- the fixed questions and the checks ----------

test('questionFor: one fixed question per kind, with the subject filled in', () => {
  assert.equal(questionFor('application', 'Corvale Fellowship'), 'What does an applicant have to hand in for Corvale Fellowship, who is eligible, and when is the deadline?');
  assert.equal(questionFor('organisation', 'Brindle Works'), 'What does Brindle Works do, who is it for, and is there anything recent worth knowing about it?');
  assert.equal(questionFor('product', 'Quillpad'), 'What does Quillpad do, what does it cost, and what are the main alternatives?');
  assert.equal(questionFor('topic', 'Tidal energy'), 'What are the key ideas to understand about Tidal energy, and in what order is it sensible to learn them?');
  assert.equal(questionFor('none', 'x'), '');
  for (const k of KINDS) assert.ok(checkQuestion(questionFor(k, 'Corvale Fellowship'), 'Corvale Fellowship').ok, `${k}: the fixed question passes the edit check`);
});

test('the prompts use made-up names only, refuse as often as they offer, and never offer a person', () => {
  const texts = [DECIDE_SYSTEM, MATCH_SYSTEM, RESEARCH_SYSTEM, REPLY_FORMAT, ...KINDS.map((k) => questionFor(k, 'X'))];
  // No real organisation or product from the person's own recorded days, or common real ones.
  for (const t of texts) assert.doesNotMatch(t, /vercel|gemini|openai|linkedin|google|firebase/i);
  assert.match(DECIDE_SYSTEM, /A person is never the subject/);
  assert.match(DECIDE_SYSTEM, /The tool is never the subject/);
  for (const k of KINDS) assert.match(DECIDE_SYSTEM, new RegExp(`"kind":"${k}"`), `an example of ${k}`);
  const yes = (DECIDE_SYSTEM.match(/"research":true/g) || []).length;
  const no = (DECIDE_SYSTEM.match(/"research":false/g) || []).length;
  assert.ok(no >= yes, 'at least as many refusals as offers among the examples');
});

test('checkDecision refuses general tools, names found only on social profiles, and an application with no sign of applying', () => {
  const tool = { title: 'Planning the week', about: '', pages: ['Google Calendar - Week of 3 May'] };
  assert.equal(checkDecision({ research: true, kind: 'product', subject: 'Google Calendar' }, tool).ok, false);
  const person = { title: "Viewing Mara Ostrin's profile", about: '', pages: ['Mara Ostrin | LinkedIn', 'Messaging | LinkedIn'] };
  assert.equal(checkDecision({ research: true, kind: 'organisation', subject: 'Mara Ostrin' }, person).ok, false);
  // The same name on its own website is not refused by this rule.
  const studio = { title: 'Looking into Brindle Works', about: '', pages: ['About us - Brindle Works', 'Brindle Works | LinkedIn'] };
  assert.equal(checkDecision({ research: true, kind: 'organisation', subject: 'Brindle Works' }, studio).ok, true);
  const game = { title: 'Lantern Keep game', about: '', pages: ['Lantern Keep - Play Store'] };
  assert.equal(checkDecision({ research: true, kind: 'application', subject: 'Lantern Keep' }, game).ok, false, 'no sign of applying');
  assert.equal(checkDecision({ research: true, kind: 'product', subject: 'Lantern Keep' }, game).ok, true);
  const fellow = { title: 'Corvale Fellowship form', about: '', pages: ['Apply - Corvale Fellowship'] };
  assert.equal(checkDecision({ research: true, kind: 'application', subject: 'Corvale Fellowship' }, fellow).ok, true);
});

test('checkDecision: research wanted, a known kind, a subject of 2-80 characters found in a page title or the title', () => {
  const doc = { title: 'Corvale Fellowship form', about: '', pages: [FELLOW.title, 'Sign in - Mail'] };
  const ok = checkDecision({ research: true, kind: 'application', subject: 'corvale fellowship' }, doc);
  assert.equal(ok.ok, true, 'ignoring case');
  assert.equal(checkDecision({ research: true, kind: 'topic', subject: 'Fellowship form' }, doc).ok, true, 'in the task title');
  const blocked = [
    [{ research: false, kind: 'application', subject: 'Corvale Fellowship' }, 'no research wanted'],
    [{ research: 'yes', kind: 'application', subject: 'Corvale Fellowship' }, 'no research wanted'],
    [{ research: true, kind: 'none', subject: 'Corvale Fellowship' }, 'unknown kind'],
    [{ research: true, kind: 'person', subject: 'Corvale Fellowship' }, 'unknown kind'],
    [{ research: true, kind: 'application', subject: 'Torvane Grant' }, 'subject not in a page title or the title'],
    [{ research: true, kind: 'application', subject: 'C' }, 'subject length'],
    [{ research: true, kind: 'application', subject: 'C'.repeat(81) }, 'subject length'],
    [{ research: true, kind: 'application', subject: '' }, 'subject length'],
  ];
  for (const [out, reason] of blocked) {
    const r = checkDecision(out, doc);
    assert.equal(r.ok, false, JSON.stringify(out));
    assert.ok(r.reasons.includes(reason), `${JSON.stringify(out)}: ${r.reasons}`);
  }
  assert.equal(checkDecision(null, doc).ok, false);
  const mailDoc = { title: 'x', pages: ['Write to ada@corvale.example.org - Mail'] };
  assert.ok(checkDecision({ research: true, kind: 'organisation', subject: 'ada@corvale.example.org' }, mailDoc).reasons.includes('subject holds email'));
});

test('checkQuestion: the edited question keeps the subject, is at most 300 characters, holds no email, phone or link', () => {
  const s = 'Corvale Fellowship';
  assert.equal(checkQuestion('Who can apply to the CORVALE fellowship this year?', s).ok, true);
  assert.equal(checkQuestion('Who can apply this year?', s).ok, false);
  assert.equal(checkQuestion(`Corvale Fellowship ${'x'.repeat(MAX_QUESTION)}`, s).ok, false);
  assert.equal(checkQuestion(`Corvale Fellowship ${'x'.repeat(MAX_QUESTION - 19)}`, s).ok, true, 'exactly 300');
  for (const bad of [
    'Corvale Fellowship: write to ada@corvale.example.org?',
    'Corvale Fellowship, call 555-123-4567?',
    'Corvale Fellowship, call +44 20 7946 0958?',
    'Corvale Fellowship at https://corvale.example.org?',
    'Corvale Fellowship at www.corvale.example.org?',
    'Corvale Fellowship at corvale.com/apply?',
  ]) assert.equal(checkQuestion(bad, s).ok, false, bad);
  assert.equal(checkQuestion('', s).ok, false);
});

test('parseResearch: lenient (bare, fenced, in prose), clamped to the contract shape', () => {
  const body = { known: true, summary: 'S', items: [{ name: 'A', detail: 'a' }], deadline: '1 May', caveats: 'C' };
  assert.deepEqual(parseResearch(JSON.stringify(body)), body);
  assert.deepEqual(parseResearch('```json\n' + JSON.stringify(body) + '\n```'), body);
  assert.deepEqual(parseResearch('Here it is: ' + JSON.stringify(body) + ' Hope that helps.'), body);
  const many = parseResearch(JSON.stringify({ known: true, summary: 'x'.repeat(2000), items: Array.from({ length: 12 }, (_, i) => ({ name: `Item ${i}`, detail: 'd'.repeat(900) })), deadline: '', caveats: '' }));
  assert.equal(many.items.length, 8);
  assert.ok(many.summary.length <= 600);
  assert.ok(many.items[0].detail.length <= 400);
  const unknown = parseResearch(JSON.stringify({ known: false, summary: 'Not known.', items: [{ name: 'A', detail: 'a' }], deadline: '2 May', caveats: 'No idea.' }));
  assert.deepEqual(unknown.items, [], 'known false: no items');
  assert.equal(unknown.deadline, '');
  assert.deepEqual(parseResearch(JSON.stringify({ items: ['Two references', { name: '', detail: 'x' }] })).items, [{ name: 'Two references', detail: '' }]);
  assert.equal(parseResearch(JSON.stringify({ items: [] })).known, false, 'no known field and no items');
  assert.equal(parseResearch('not json at all'), null);
  assert.equal(parseResearch(''), null);
  assert.equal(parseLenient('[1,2]'), null);
});

test('cloudRequest: the question plus fixed text; a schema only without search', () => {
  const q = questionFor('topic', 'Tidal energy');
  const r = cloudRequest(q);
  assert.equal(r.system, RESEARCH_SYSTEM);
  assert.equal(r.prompt, `Question: ${q}\n\n${REPLY_FORMAT}`);
  assert.ok(r.schema);
  assert.equal(cloudRequest(q, { search: true }).schema, null);
  assert.equal(isSearchRefused({ ok: false, status: 429, error: 'quota' }), true);
  assert.equal(isSearchRefused({ ok: false, status: null, error: 'Search grounding is not supported' }), true);
  assert.equal(isSearchRefused({ ok: false, status: 500, error: 'high demand' }), false);
  assert.equal(isSearchRefused({ ok: true }), false);
});

// ---------- when ----------

test('leaving a task: considered leaveMs after the leave, ONE decide call over title, description and page titles only; an offer with the fixed question', async () => {
  const h = harness();
  workThenLeave(h);
  await h.tick(30 + LEAVE - 1);
  assert.equal(h.decides().length, 0, 'not before leaveMs');
  await h.tick(30 + LEAVE + 1);
  assert.equal(h.decides().length, 1);
  const p = h.decides()[0];
  assert.equal(p.priority, 'background');
  assert.equal(p.prompt, buildDecidePrompt({ title: 'Corvale Fellowship form', about: 'Working on task 1.', pages: [FELLOW.title, RULES.title] }));
  assert.ok(!p.prompt.includes(SECRET), 'never the notes');
  const offer = h.eng.offer();
  assert.deepEqual(offer, {
    episodeId: 1,
    episodeTitle: 'Corvale Fellowship form',
    t: T0 + (31 + LEAVE) * 1000,
    kind: 'application',
    subject: 'Corvale Fellowship',
    question: questionFor('application', 'Corvale Fellowship'),
    search: true,
  });
  assert.equal(h.eng.badge(), '?');
  assert.equal(h.eng.stateOf(1), 'offered');
  assert.equal(h.eng.view().counts.offered, 1);
  assert.deepEqual(Object.keys(h.eng.detail(1)).sort(), ['kind', 'offeredT', 'question', 'search', 'state', 'subject']);
  await h.tick(30 + LEAVE * 5);
  assert.equal(h.decides().length, 1, 'considered once');
});

test('leaving Chrome altogether counts as leaving', async () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, FELLOW), ev(5, 1, 'click', null, FELLOW), ev(30, null, 'focus', 'left Chrome'));
  await h.tick(30 + LEAVE - 1);
  assert.equal(h.decides().length, 0);
  await h.tick(30 + LEAVE + 1);
  assert.equal(h.decides().length, 1);
});

test('going idle (or a locked screen) with the task in front is not leaving it', async () => {
  const h = harness();
  const idle = (sec, text) => ({ ...ev(sec, null, 'idle', text), title: '', url: '' });
  h.feed(ev(0, 1, 'tab', null, FELLOW), ev(5, 1, 'click', null, FELLOW), idle(65, 'went idle'));
  await h.tick(65 + LEAVE * 3);
  h.feed(idle(300, 'screen locked'));
  await h.tick(300 + LEAVE);
  assert.equal(h.decides().length, 0);
  h.feed(idle(400, 'active again'), ev(402, 9, 'tab', null, NEWS));
  await h.tick(402 + LEAVE + 1);
  assert.equal(h.decides().length, 1, 'switching away after coming back is');
});

test('quick flips: coming back before leaveMs restarts the wait; staying on the task never counts as leaving', async () => {
  const h = harness();
  workThenLeave(h); // left at 30
  h.feed(ev(50, 1, 'tab', null, FELLOW), ev(52, 1, 'click', null, FELLOW)); // back at 50
  await h.tick(30 + LEAVE + 5);
  assert.equal(h.decides().length, 0, 'back on the task');
  await h.tick(1000);
  assert.equal(h.decides().length, 0, 'a long quiet stay on the page is not leaving');
  h.feed(ev(1010, 9, 'tab', null, NEWS));
  await h.tick(1010 + LEAVE - 2);
  assert.equal(h.decides().length, 0);
  await h.tick(1010 + LEAVE + 1);
  assert.equal(h.decides().length, 1, 'measured from the second leave');
});

test('a short landing with no activity is not being there; a task left long ago is not considered', async () => {
  const h = harness();
  h.feed(ev(0, 9, 'tab', null, NEWS), ev(10, 1, 'tab', null, FELLOW), ev(12, 9, 'tab', null, NEWS));
  await h.tick(12 + LEAVE * 3);
  assert.equal(h.decides().length, 0, 'never really on it');

  // A restart: the log is replayed into presence before the engine's first tick.
  const h2 = harness();
  for (const e of [ev(0, 1, 'tab', null, FELLOW), ev(5, 1, 'click', null, FELLOW), ev(30, 9, 'tab', null, NEWS)]) h2.nudges.event(e);
  await h2.tick(30 + LEAVE + CONSIDER_WITHIN_MS / 1000 + 5);
  assert.equal(h2.decides().length, 0, 'left long before this start');
  const h3 = harness();
  for (const e of [ev(0, 1, 'tab', null, FELLOW), ev(5, 1, 'click', null, FELLOW), ev(30, 9, 'tab', null, NEWS)]) h3.nudges.event(e);
  await h3.tick(30 + LEAVE + 60);
  assert.equal(h3.decides().length, 1, 'left shortly before this start');
  // Seen late for another reason (the model busy for a long time): still considered.
  let idle = false;
  const h4 = harness({ modelIdle: () => idle });
  workThenLeave(h4);
  await h4.tick(30 + LEAVE + CONSIDER_WITHIN_MS / 1000 + 300);
  idle = true;
  await h4.tick(30 + LEAVE + CONSIDER_WITHIN_MS / 1000 + 301);
  assert.equal(h4.decides().length, 1);
});

test('a send is logged and saved before the request goes out', async () => {
  let release;
  const h = harness({ cloud: () => new Promise((r) => (release = r)) });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  h.eng.action(1, 'send');
  assert.equal(h.eng.log().length, 1);
  assert.equal(h.eng.log()[0].ok, false, 'not answered yet');
  assert.equal(h.persisted.at(-1).sent.length, 1, 'already saved');
  release({ ok: true, text: '{"known":true,"summary":"s","items":[],"deadline":"","caveats":""}' });
  await flush();
  assert.equal(h.eng.log()[0].ok, true);
});

test('standing, finished, paused, disabled, or the model busy: no decide call', async () => {
  for (const [name, opts] of [
    ['standing', { episodes: [fellowEp({ standing: 'mail' })] }],
    ['finished', { episodes: [fellowEp({ submittedT: T0, lastInputT: T0 - 1000 })] }],
    ['paused', { paused: () => true }],
    ['disabled', { settings: { enabled: false } }],
    ['model busy', { modelIdle: () => false }],
  ]) {
    const h = harness(opts);
    workThenLeave(h);
    await h.tick(30 + LEAVE + 1);
    assert.equal(h.decides().length, 0, name);
    assert.equal(h.eng.offer(), null, name);
  }
});

test('decide says no, or a check blocks it: no offer, no Research, and the task is never asked about again', async () => {
  for (const answer of [
    { research: false, kind: 'none', subject: '' },
    { research: true, kind: 'none', subject: 'Corvale Fellowship' },
    { research: true, kind: 'application', subject: 'Ottoline Marsh' }, // not in a page title
    { research: true, kind: 'application', subject: 'C' },
  ]) {
    const h = harness({ answer: async () => ({ ok: true, text: JSON.stringify(answer), json: answer }) });
    workThenLeave(h);
    await h.tick(30 + LEAVE + 1);
    assert.equal(h.decides().length, 1);
    assert.equal(h.eng.offer(), null);
    assert.equal(h.eng.stateOf(1), null, 'no Research at all');
    assert.equal(h.decisions.at(-1).type, 'no-offer');
    workThenLeave(h, { from: 200, leave: 230 });
    await h.tick(230 + LEAVE + 1);
    assert.equal(h.decides().length, 1, 'once per task');
  }
});

test('a decide call refused because the model is not ready is tried again; one that fails counts as considered', async () => {
  let ready = false;
  const h = harness({
    answer: async (req) => (ready ? { ok: true, text: fakeDecideAnswer(req.prompt), json: JSON.parse(fakeDecideAnswer(req.prompt)) } : { ok: false, notReady: true, status: 'downloadable' }),
  });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  assert.equal(h.eng.offer(), null);
  ready = true;
  await h.tick(30 + LEAVE + 2);
  assert.equal(h.decides().length, 2);
  assert.equal(h.eng.offer()?.episodeId, 1);

  const h2 = harness({ answer: async () => { throw new Error('boom'); } });
  workThenLeave(h2);
  await h2.tick(30 + LEAVE + 1);
  await h2.tick(30 + LEAVE + 2);
  assert.equal(h2.decides().length, 1, 'a failure is a judgement: never again');
  assert.equal(h2.eng.offer(), null);
});

// ---------- sending ----------

test('an offer alone never calls the cloud: ticks, later, never and a bad edit send nothing', async () => {
  const cloud = createFakeCloud();
  const h = harness({ cloud });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  assert.ok(h.eng.offer());
  for (let s = 100; s < 2000; s += 97) await h.tick(s);
  assert.equal(h.eng.action(1, 'send', { question: 'No subject here?' }), false);
  assert.equal(h.eng.action(1, 'later'), true);
  assert.equal(h.eng.action(2, 'send'), false, 'no offer for that task');
  assert.equal(h.eng.action(1, 'bogus'), false);
  await flush();
  assert.equal(cloud.calls.length, 0);
  assert.deepEqual(h.eng.log(), []);
  assert.equal(h.eng.action(1, 'never'), true);
  assert.equal(h.eng.action(1, 'send'), false, 'declined: nothing to send');
  await flush();
  assert.equal(cloud.calls.length, 0);
});

test('send: the question (as offered, or as edited) goes out once; the answer is stored; application items are ticked against the notes by code', async () => {
  const cloud = createFakeCloud();
  const notes = { 1: ['Wrote the personal statement draft.', 'Uploaded the personal statement and it was submitted.', 'Read the rules page.'] };
  const h = harness({ cloud, notes });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  const edited = 'What must I hand in for the Corvale Fellowship?';
  assert.equal(h.eng.action(1, 'send', { question: edited }), true);
  assert.equal(h.eng.stateOf(1), 'sending');
  assert.equal(h.eng.view().running, 1);
  assert.equal(h.eng.offer(), null, 'no longer an offer');
  await flush();
  assert.deepEqual(cloud.calls, [{ question: edited, search: true }]);
  const d = h.eng.detail(1);
  assert.equal(d.state, 'done');
  assert.equal(d.question, edited);
  assert.equal(d.result.searched, true);
  assert.equal(d.result.sources.length, 1);
  assert.match(d.result.suggestionsHtml, /suggestions/);
  assert.equal(d.result.model, 'gemini-3.5-flash-lite');
  // The ticks are plain code over the notes' wording: no model call at all.
  assert.equal(h.matches().length, 0, 'no on-device call for the ticks');
  assert.ok(d.result.items.every((i) => i.status), 'every item gets a status');
  assert.equal(d.result.items[0].status, 'done'); // Personal statement: "Uploaded the personal statement and it was submitted."
  assert.equal(d.result.items[1].status, 'no_evidence'); // Two references: never mentioned
  assert.equal(h.eng.view().running, 0);
  assert.equal(h.eng.view().counts.sent, 1);
  const log = h.eng.log();
  assert.equal(log.length, 1);
  assert.deepEqual(Object.keys(log[0]).sort(), ['auto', 'episodeId', 'model', 'ok', 'question', 'search', 't']);
  assert.equal(log[0].auto, false);
  assert.equal(log[0].ok, true);
  assert.equal(h.eng.action(1, 'send'), false, 'done: no second send');
});

test('items are checked only for applications', async () => {
  const cloud = createFakeCloud();
  const h = harness({ cloud, notes: { 2: ['Read the about page.'] } });
  h.feed(ev(0, 2, 'tab', null, STUDIO), ev(5, 2, 'click', null, STUDIO), ev(30, 9, 'tab', null, NEWS));
  await h.tick(30 + LEAVE + 1);
  assert.equal(h.eng.offer()?.kind, 'organisation');
  h.eng.action(2, 'send');
  await flush();
  const d = h.eng.detail(2);
  assert.equal(d.state, 'done');
  assert.ok(d.result.items.length > 0);
  assert.ok(d.result.items.every((it) => !('status' in it)));
  assert.equal(h.matches().length, 0);
});

test('auto mode sends without asking; with no cloud configured nothing is sent and the offer stays', async () => {
  const cloud = createFakeCloud();
  const h = harness({ cloud, settings: { auto: true } });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  assert.equal(cloud.calls.length, 1);
  assert.equal(h.eng.stateOf(1), 'done');
  assert.equal(h.eng.log()[0].auto, true);
  assert.deepEqual(h.eng.view().counts, { offered: 1, sent: 1, later: 0, never: 0, failed: 0 });

  const h2 = harness({ cloud: null, settings: { auto: true } });
  assert.equal(h2.eng.configured(), false);
  workThenLeave(h2);
  await h2.tick(30 + LEAVE + 1);
  assert.equal(h2.eng.stateOf(1), 'offered');
  assert.equal(h2.eng.action(1, 'send'), false);
  assert.equal(h2.eng.stateOf(1), 'offered');
  assert.deepEqual(h2.eng.log(), []);
});

test('a refused search is asked once more without it: searched false, both sends logged, later offers ask for no search', async () => {
  const cloud = createFakeCloud({ searchRefused: true });
  const h = harness({ cloud });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  h.eng.action(1, 'send');
  await flush();
  assert.deepEqual(cloud.calls.map((c) => c.search), [true, false]);
  const d = h.eng.detail(1);
  assert.equal(d.state, 'done');
  assert.equal(d.result.searched, false);
  assert.deepEqual(d.result.sources, []);
  assert.equal(d.result.suggestionsHtml, '');
  assert.deepEqual(h.eng.log().map((x) => [x.search, x.ok]), [[false, true], [true, false]], 'newest first');
  h.feed(ev(500, 2, 'tab', null, STUDIO), ev(505, 2, 'click', null, STUDIO), ev(530, 9, 'tab', null, NEWS));
  await h.tick(530 + LEAVE + 1);
  assert.equal(h.eng.offer().search, false);
});

test('a cloud failure: failed with a short error, counted; it can be sent again; a thrown error or an unreadable reply fails the same way', async () => {
  const cloud = createFakeCloud({ fail: true });
  const h = harness({ cloud });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  h.eng.action(1, 'send');
  await flush();
  assert.deepEqual(cloud.calls.length, 1, 'an outage is not retried without search');
  let d = h.eng.detail(1);
  assert.equal(d.state, 'failed');
  assert.match(d.error, /^\[500\] /);
  assert.ok(d.error.length <= 160);
  assert.equal(h.eng.view().counts.failed, 1);
  assert.equal(h.eng.log()[0].ok, false);
  assert.equal(h.eng.action(1, 'send'), true, 'a failed request can be sent again');
  await flush();
  assert.equal(cloud.calls.length, 2);

  for (const bad of [async () => { throw new Error('network down'); }, async () => ({ ok: true, text: 'Sorry, no.' })]) {
    const h2 = harness({ cloud: bad });
    workThenLeave(h2);
    await h2.tick(30 + LEAVE + 1);
    h2.eng.action(1, 'send');
    await flush();
    d = h2.eng.detail(1);
    assert.equal(d.state, 'failed');
    assert.ok(d.error);
    assert.equal(h2.eng.view().running, 0);
  }
});

test('unknown subject: known false, no items, no item checks', async () => {
  const h = harness({ cloud: createFakeCloud({ known: false }), notes: { 1: ['Wrote a statement.'] } });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  h.eng.action(1, 'send');
  await flush();
  const d = h.eng.detail(1);
  assert.equal(d.result.known, false);
  assert.deepEqual(d.result.items, []);
  assert.equal(h.matches().length, 0);
});

// ---------- offers ----------

test("later hides the offer (the task keeps it and can still send); never declines it; the newest offer wins", async () => {
  const cloud = createFakeCloud();
  const h = harness({ cloud });
  workThenLeave(h); // fellowship left at 30
  await h.tick(30 + LEAVE + 1);
  h.feed(ev(200, 2, 'tab', null, STUDIO), ev(205, 2, 'click', null, STUDIO), ev(230, 9, 'tab', null, NEWS));
  await h.tick(230 + LEAVE + 1);
  assert.equal(h.eng.offer().episodeId, 2, 'the newest');
  assert.equal(h.eng.action(2, 'later'), true);
  assert.equal(h.eng.stateOf(2), 'offered');
  assert.equal(h.eng.offer().episodeId, 1, 'the older one shows again');
  assert.equal(h.eng.action(1, 'never'), true);
  assert.equal(h.eng.stateOf(1), 'declined');
  assert.equal(h.eng.offer(), null);
  assert.equal(h.eng.badge(), '');
  assert.deepEqual(h.eng.view().counts, { offered: 2, sent: 0, later: 1, never: 1, failed: 0 });
  assert.equal(h.eng.action(2, 'send'), true, 'sent from the task page after later');
  await flush();
  assert.equal(h.eng.stateOf(2), 'done');
  h.eng.setOptions({ enabled: false });
  assert.equal(h.eng.view().enabled, false);
});

test('switching research off hides a waiting offer; set options clamps leaveMs', () => {
  const h = harness({ settings: { records: { 1: { state: 'offered', kind: 'topic', subject: 'Corvale', question: 'q Corvale', offeredT: T0 } } } });
  assert.equal(h.eng.offer().episodeId, 1);
  h.eng.setOptions({ enabled: false });
  assert.equal(h.eng.offer(), null);
  assert.equal(h.eng.badge(), '');
  h.eng.setOptions({ leaveMs: 5 });
  assert.equal(h.eng.view().leaveMs, MIN_LEAVE_MS);
  h.eng.setOptions({ leaveMs: 1e12, auto: true });
  assert.equal(h.eng.view().leaveMs, MAX_LEAVE_MS);
  assert.equal(h.eng.view().auto, true);
  assert.equal(h.persisted.at(-1).leaveMs, MAX_LEAVE_MS);
});

test('a look-back merge drops the record of the episode that disappears, and an answer still out for it', async () => {
  let release;
  const cloud = (req) => new Promise((r) => (release = () => r({ ok: true, text: JSON.stringify({ known: true, summary: 's', items: [], deadline: '', caveats: '' }) })));
  const h = harness({ cloud });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  h.eng.action(1, 'send');
  h.eng.merged({ from: 1, into: 2 });
  assert.equal(h.eng.stateOf(1), null);
  release();
  await flush();
  assert.equal(h.eng.stateOf(1), null, 'not brought back by the late answer');
  assert.equal(h.eng.view().running, 0);
  assert.equal(h.eng.debug().records[1], undefined);
});

test('clear: records, the log, counts and what was considered go; enabled, auto and leaveMs stay; a late answer is dropped', async () => {
  let release;
  const cloud = () => new Promise((r) => (release = () => r({ ok: true, text: '{"known":true,"summary":"s","items":[],"deadline":"","caveats":""}' })));
  const h = harness({ cloud, settings: { leaveMs: 20_000, auto: false } });
  workThenLeave(h);
  await h.tick(30 + 21);
  h.eng.action(1, 'send');
  h.eng.clear();
  release();
  await flush();
  assert.deepEqual(h.eng.debug(), { enabled: true, auto: false, leaveMs: 20_000, counts: { offered: 0, sent: 0, later: 0, never: 0, failed: 0 }, records: {}, open: {}, sent: [] });
  assert.equal(h.eng.view().running, 0);
  assert.deepEqual(h.persisted.at(-1).considered, []);
});

test('saved state: made whole; a record left sending becomes failed; garbage is dropped', () => {
  const s = normaliseSaved({
    enabled: false,
    leaveMs: 1,
    counts: { sent: 3, bogus: 1 },
    records: { 4: { state: 'sending', kind: 'topic', subject: 'X', question: 'q', offeredT: 1 }, 5: { state: 'weird', kind: 'topic' }, x: { state: 'done', kind: 'topic' } },
    considered: [1, 'two', 3],
    sent: [{ t: 1 }, null],
  });
  assert.equal(s.enabled, false);
  assert.equal(s.auto, false);
  assert.equal(s.leaveMs, MIN_LEAVE_MS);
  assert.deepEqual(s.counts, { offered: 0, sent: 3, later: 0, never: 0, failed: 0 });
  assert.deepEqual(Object.keys(s.records), ['4']);
  assert.equal(s.records[4].state, 'failed');
  assert.deepEqual(s.considered, [1, 3]);
  assert.equal(s.sent.length, 1);
  assert.deepEqual(normaliseSaved(null).records, {});
});

test('never throws into the caller: broken presence, episodes or model answers', async () => {
  const eng = createResearchEngine({ presence: () => { throw new Error('x'); }, episodes: () => { throw new Error('y'); } });
  eng.tick(T0);
  assert.equal(eng.action('nope', 'send'), false);
  const h = harness({ answer: async () => ({ ok: true, text: 'not json' }) });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  assert.equal(h.eng.offer(), null);
});

test('a search that comes back with no sources is not called searched', async () => {
  // The cloud model decides for itself whether to search: an answer with no sources is from its memory.
  const answered = createFakeCloud();
  const text = (await answered({ question: 'What must I hand in for the Corvale Fellowship?', search: true })).text;
  const calls = [];
  const cloud = async (req) => {
    calls.push(req);
    return { ok: true, text, sources: [], suggestionsHtml: '<div>suggestions</div>', ms: 5, model: 'gemini-3.5-flash-lite' };
  };
  const h = harness({ cloud, notes: { 1: ['Read the rules page.'] } });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  assert.equal(h.eng.action(1, 'send'), true);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].search, true, 'a search was asked for');
  const d = h.eng.detail(1);
  assert.equal(d.state, 'done');
  assert.equal(d.search, true);
  assert.equal(d.result.searched, false, 'no sources came back');
  assert.deepEqual(d.result.sources, []);
  assert.equal(d.result.suggestionsHtml, '', 'no suggestions shown for an answer that was not searched');
});

test('the two search steps hold only the question from the device', () => {
  const q = 'What must I hand in for the Corvale Fellowship?';
  const one = searchRequest(q);
  assert.ok(one.prompt.includes(q));
  assert.equal(one.system, undefined);
  const two = structureRequest(q, 'x'.repeat(20_000));
  assert.ok(two.prompt.includes(q));
  assert.ok(two.prompt.length < q.length + 6000 + 200, 'the first answer is clipped');
  assert.ok(two.schema && two.system);
});

test('a person is never offered: the person check blocks it, and a failed check blocks it too', async () => {
  const decide = (subject) => ({ ok: true, text: '', json: { research: true, kind: 'organisation', subject } });
  const eps = () => [fellowEp({ title: 'Message to Mara Ostrin' }), studioEp()];
  for (const [personAnswer, want] of [[{ ok: true, json: { person: true } }, 'subject is a person'], [{ ok: false, error: 'down' }, 'person check failed']]) {
    const asked = [];
    const h = harness({ episodes: eps(), answer: async (req) => (asked.push(req.system), req.system === PERSON_SYSTEM ? personAnswer : decide('Mara Ostrin')) });
    workThenLeave(h);
    await h.tick(30 + LEAVE + 1);
    await flush();
    assert.equal(h.eng.offer(), null);
    assert.equal(h.eng.stateOf(1), null, 'no record: nothing was offered');
    assert.ok(asked.includes(PERSON_SYSTEM), 'the person check ran');
    assert.ok(h.decisions.some((d) => d.type === 'no-offer' && d.reasons.includes(want)), want);
  }
  // A name that says by itself it is not a person is offered without asking.
  const asked = [];
  const h = harness({ answer: async (req) => (asked.push(req.system), { ok: true, text: '', json: { research: true, kind: 'application', subject: 'Corvale Fellowship' } }) });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  await flush();
  assert.equal(h.eng.offer()?.subject, 'Corvale Fellowship');
  assert.ok(!asked.includes(PERSON_SYSTEM));
});

test('a merge carries the research record to the absorbing task, unless that task has its own', async () => {
  const cloud = createFakeCloud();
  const h = harness({ cloud });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  assert.equal(h.eng.stateOf(1), 'offered');
  h.eng.merged({ from: 1, into: 2 });
  assert.equal(h.eng.stateOf(1), null);
  assert.equal(h.eng.stateOf(2), 'offered', 'the offer moved with the merge');
  assert.equal(h.eng.offer()?.episodeId, 2);
  // A request that is out when the merge happens still lands on the absorbing task.
  const h2 = harness({ cloud: createFakeCloud({ delayMs: 20 }) });
  workThenLeave(h2);
  await h2.tick(30 + LEAVE + 1);
  assert.equal(h2.eng.action(1, 'send'), true);
  h2.eng.merged({ from: 1, into: 2 });
  await new Promise((r) => setTimeout(r, 60));
  await flush();
  assert.equal(h2.eng.stateOf(2), 'done');
  assert.equal(h2.eng.stateOf(1), null);
});

test('a task judged not worth it is asked about again only when its title has changed, three times at most', async () => {
  const eps = [fellowEp(), studioEp()];
  let decides = 0;
  const h = harness({ episodes: eps, answer: async (req) => (req.system === DECIDE_SYSTEM ? (decides++, { ok: true, text: '', json: { research: false, kind: 'none', subject: '' } }) : { ok: true, text: '{"person":false}', json: { person: false } }) });
  workThenLeave(h);
  await h.tick(30 + LEAVE + 1);
  await flush();
  assert.equal(decides, 1);
  await h.tick(30 + LEAVE + 30);
  await flush();
  assert.equal(decides, 1, 'same title: not asked again');
  for (const [i, title] of ['Corvale Fellowship: who can apply', 'Corvale Fellowship: the written case', 'Corvale Fellowship: references'].entries()) {
    eps[0].title = title;
    await h.tick(30 + LEAVE + 60 + i * 30);
    await flush();
  }
  assert.equal(decides, 3, 'asked again after a title change, but three times in all');
});

test('with automatic sending, the subject must come from a page title, not the task title', () => {
  const doc = { title: 'Notes about Halden Works', about: '', pages: ['Pricing - Quillpad'] };
  const out = { research: true, kind: 'organisation', subject: 'Halden Works' };
  assert.equal(checkDecision(out, doc).ok, true, 'manual: the person reads the question first');
  assert.equal(checkDecision(out, doc, { pagesOnly: true }).ok, false);
  assert.equal(checkDecision({ research: true, kind: 'product', subject: 'Quillpad' }, doc, { pagesOnly: true }).ok, true);
});

test('an item the notes never mention is no_evidence by code, with no model call', () => {
  const notes = ['Filled in a first name and a project title on the form, saved the draft and read who can take part.'];
  assert.equal(itemMentioned({ name: 'Personal statement' }, notes), false);
  assert.equal(itemMentioned({ name: 'Two references' }, notes), false);
  assert.equal(itemMentioned({ name: 'Project outline' }, notes), true, 'the word "project" is there: the model decides');
  assert.equal(itemMentioned({ name: 'Two references' }, ['Uploaded a reference letter from a tutor.']), true, 'singular and plural match');
  assert.equal(itemMentioned({ name: 'Form' }, notes), true, 'a name with no telling word goes to the model');
});

test('ticks by code: handed in is done, worked on is started, only read or listed is not found', () => {
  const listed = ['Read the fellowship page listing a personal statement, two references and a project outline.'];
  for (const name of ['Personal statement', 'Two references', 'Project outline']) assert.equal(tickItem({ name }, listed), 'no_evidence', name);
  const worked = ['Wrote a personal statement draft of about 600 words and saved it.', 'Uploaded two reference letters and submitted the form.'];
  assert.equal(tickItem({ name: 'Personal statement' }, worked), 'started');
  assert.equal(tickItem({ name: 'Two references' }, worked), 'done');
  assert.equal(tickItem({ name: 'Project outline' }, worked), 'no_evidence');
  // Every telling word of the name must be in the clause: a "project title" is not a "project outline".
  const title = ['Read the form and filled in the fields for first name and project title. Then saved the draft and went to the eligibility section.'];
  assert.equal(tickItem({ name: 'Project outline' }, title), 'no_evidence');
  assert.equal(tickItem({ name: 'Personal statement' }, title), 'no_evidence');
  // Words that mean the same item.
  assert.equal(tickItem({ name: 'CV' }, ['Attached a resume as a PDF.']), 'no_evidence', '"CV" is too short to be a telling word, so nothing is claimed');
  assert.equal(tickItem({ name: 'Resume' }, ['Attached a CV as a PDF.']), 'no_evidence', 'two-letter words are not matched');
  assert.equal(tickItem({ name: 'Two references' }, ['Typed the name and email of one referee, then saved.']), 'started');
  assert.equal(tickItem({ name: 'Personal statement' }, ['Pasted the essay into the form and submitted it.']), 'no_evidence', '"personal" is missing: nothing is claimed');
  // The verb must be in the clause that names the item.
  assert.equal(tickItem({ name: 'Two references' }, ['Looked at the references section. Then uploaded a photo.']), 'no_evidence');
  assert.equal(tickItem({ name: 'Anything' }, []), 'no_evidence');
});
