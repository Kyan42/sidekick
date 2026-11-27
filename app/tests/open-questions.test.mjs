// Open questions: a task's own web searches, picked on the device, sent only
// with the person's say-so, and answered by the cloud for "catch me up".
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createResearchEngine, searchesOf, openQuestionFor, buildOpenPrompt, readOpen, normaliseSaved, OPEN_SYSTEM, DECIDE_SYSTEM, LEAVE_MS } from '../src/research.js';
import { createFakeCloud } from '../src/fake.js';
import { openQuestionsText, chatTaskText } from '../src/agent.js';

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
const T0 = 1_800_000_000_000;
const HOW_LONG = 'how long should a fellowship personal statement be';

function make({ cloud = createFakeCloud(), settings = { leaveMs: LEAVE_MS }, pick = () => [2] } = {}) {
  const w = {
    now: T0,
    episodes: [
      {
        id: 1,
        user: true,
        title: 'Fellowship application',
        about: 'Filling in the Corvale Fellowship form.',
        places: { 'Apply - Corvale Fellowship': 3, 'corvale fellowship - Google Search': 1, [`${HOW_LONG} - Google Search`]: 1, 'jane doe jane@example.com - Google Search': 1 },
      },
    ],
    front: { tabId: 9, title: 'Daily News', url: 'news.example.com/', known: true },
    lastSeen: new Map([['Apply - Corvale Fellowship', T0]]),
    asks: [],
    decisions: [],
    cloud,
  };
  const eng = createResearchEngine({
    episodes: () => w.episodes,
    presence: () => ({ focused: true, inChrome: true, front: w.front, lastSeen: w.lastSeen }),
    ask: async (req) => {
      w.asks.push(req);
      if (req.system === DECIDE_SYSTEM) return { ok: true, json: { research: false, kind: 'none', subject: '' } };
      if (req.system === OPEN_SYSTEM) return { ok: true, json: { open: pick(req.prompt) } };
      return { ok: false, error: 'unexpected' };
    },
    cloud,
    clock: () => w.now,
    settings,
    onDecision: (d) => w.decisions.push(d),
  });
  /** Ticks once a second for `secs` seconds. */
  w.pass = async (secs) => {
    for (let i = 0; i < secs; i++) {
      w.now += 1000;
      eng.tick(w.now);
      await settle();
    }
  };
  w.openAsks = () => w.asks.filter((a) => a.system === OPEN_SYSTEM);
  return { w, eng };
}

test('searches come from the titles of search result pages; ones holding personal details are never listed', () => {
  assert.deepEqual(
    searchesOf(['Apply - Corvale Fellowship', 'gravel bike sizing - Google Search', 'Gravel  bike sizing - Google Search', 'best laptop - Search', 'rust lifetimes at DuckDuckGo', 'jane@example.com - Google Search', 'call 415 555 0100 - Google Search', 'a - Google Search']),
    ['gravel bike sizing', 'best laptop', 'rust lifetimes'],
  );
  assert.equal(openQuestionFor('  gravel   bike sizing '), 'Answer this web search briefly and factually: "gravel bike sizing"');
  assert.equal(buildOpenPrompt({ title: 'Buying a bike', about: 'Comparing gravel bikes.' }, ['gravel bike sizing', 'fernhill']), 'Task: "Buying a bike". Comparing gravel bikes.\nSearches:\n1. gravel bike sizing\n2. fernhill');
  assert.deepEqual(readOpen({ open: [2, 2, 9, 0, 'x', 1, 3] }, 3), [1, 0], 'valid numbers only, each once, at most two');
  assert.deepEqual(readOpen({ nope: true }, 3), []);
});

test('a left task: the device picks which searches are open; nothing is sent until the person says so', async () => {
  const { w, eng } = make();
  await w.pass(LEAVE_MS / 1000 + 3);
  assert.equal(w.openAsks().length, 1);
  assert.equal(w.openAsks()[0].prompt, `Task: "Fellowship application". Filling in the Corvale Fellowship form.\nSearches:\n1. corvale fellowship\n2. ${HOW_LONG}`);
  const offer = eng.openOffer();
  assert.deepEqual([offer.episodeId, offer.searches, offer.questions], [1, [HOW_LONG], [`Answer this web search briefly and factually: "${HOW_LONG}"`]]);
  assert.deepEqual(eng.view().open, offer);
  assert.equal(eng.badge(), '?');
  assert.equal(w.cloud.calls.length, 0);
  assert.deepEqual(eng.openDetail(1).map((q) => [q.query, q.state]), [[HOW_LONG, 'offered']]);

  // Send: exactly the fixed sentence around their own search goes, and it is logged.
  assert.equal(eng.openAction(1, 'send'), true);
  await settle();
  assert.deepEqual(w.cloud.calls, [{ question: `Answer this web search briefly and factually: "${HOW_LONG}"`, search: true }]);
  assert.equal(eng.log()[0].question, w.cloud.calls[0].question);
  const [q] = eng.openDetail(1);
  assert.equal(q.state, 'done');
  assert.ok(q.answer.summary.length > 0);
  assert.equal(eng.openOffer(), null);

  // Each search is considered once: leaving again asks nothing; a new search is asked about.
  await w.pass(LEAVE_MS / 1000 + 3);
  assert.equal(w.openAsks().length, 1);
  w.episodes[0].places['what is a statement of purpose - Google Search'] = 1;
  await w.pass(3);
  assert.equal(w.openAsks().length, 2);
  assert.match(w.openAsks()[1].prompt, /Searches:\n1\. what is a statement of purpose$/);
});

test('not now hides the offer but keeps it sendable from the task; never declines it; no cloud means nothing is sent', async () => {
  const { w, eng } = make();
  await w.pass(LEAVE_MS / 1000 + 3);
  assert.equal(eng.openAction(1, 'later'), true);
  assert.equal(eng.openOffer(), null);
  assert.equal(eng.openDetail(1)[0].state, 'offered');
  assert.equal(eng.openAction(1, 'never'), true);
  assert.deepEqual(eng.openDetail(1), [], 'a declined question is not listed');
  assert.equal(eng.openAction(1, 'send'), false);
  assert.equal(w.cloud.calls.length, 0);

  const none = make({ cloud: null });
  await none.w.pass(LEAVE_MS / 1000 + 3);
  assert.ok(none.eng.openOffer());
  assert.equal(none.eng.openAction(1, 'send'), false);
});

test('the device picking none is the end of it; "send without asking" does not cover searches: they are still offered', async () => {
  const quiet = make({ pick: () => [] });
  await quiet.w.pass(LEAVE_MS / 1000 + 3);
  assert.equal(quiet.eng.openOffer(), null);
  assert.equal(quiet.w.cloud.calls.length, 0);
  await quiet.w.pass(10);
  assert.equal(quiet.w.openAsks().length, 1, 'not asked about the same searches again');

  const auto = make({ settings: { leaveMs: LEAVE_MS, auto: true } });
  await auto.w.pass(LEAVE_MS / 1000 + 3);
  assert.equal(auto.w.cloud.calls.length, 0, 'nothing goes without a say-so');
  assert.equal(auto.eng.openDetail(1)[0].state, 'offered');
  assert.ok(auto.eng.openOffer());
  assert.equal(auto.eng.openAction(1, 'send'), true);
  await settle();
  assert.equal(auto.eng.log()[0].auto, false);
});

test('saved open questions come back whole; one left sending becomes failed; a merge carries them to the absorbing task', async () => {
  const { w, eng } = make();
  await w.pass(LEAVE_MS / 1000 + 3);
  const saved = structuredClone(eng.saved());
  saved.open[1].items[0].state = 'sending';
  const back = normaliseSaved(saved);
  assert.equal(back.open[1].items[0].state, 'failed');
  assert.deepEqual(back.open[1].seen, ['corvale fellowship', HOW_LONG]);
  assert.deepEqual(normaliseSaved({ open: { x: 1, 2: { items: [{ nope: 1 }] } } }).open, { 2: { hidden: false, offeredT: null, seen: [], items: [] } });

  eng.merged({ from: 1, into: 7 });
  assert.deepEqual(eng.openDetail(1), []);
  assert.deepEqual(eng.openDetail(7).map((q) => q.query), [HOW_LONG]);
});

test('catch me up reads the answers: each open question and what was found', () => {
  const open = [
    { query: HOW_LONG, state: 'done', answer: { known: true, summary: 'Usually 500 to 1,000 words unless the form says otherwise.', searched: true } },
    { query: 'corvale deadline', state: 'offered', answer: null },
    { query: 'old one', state: 'failed', answer: null },
  ];
  assert.deepEqual(openQuestionsText(open), [
    'Open questions for this task (things they searched for earlier):',
    `- "${HOW_LONG}": Usually 500 to 1,000 words unless the form says otherwise. (from a web search)`,
    '- "corvale deadline": not looked up yet',
  ]);
  assert.deepEqual(openQuestionsText([]), []);
  assert.match(chatTaskText({ title: 'Fellowship application', about: '', notes: [], open }), /Open questions for this task/);
});
