// agent.js: legal actions, the repeat block, the step limit, ask/reply/cancel,
// search ranking and the top-one rule, the prompt.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createAgent, legal, searchMemory, buildPrompt, SYSTEM, MAX_STEPS, docsFromEpisodes } from '../src/agent.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 10, 12, 0, 0);
const DOCS = [
  { id: 1, title: 'Choosing a new sofa', about: 'Comparing a grey three-seater and a green corner sofa.', pages: ['Grey sofa - Comfy Home'], fields: ['Postcode'], notes: ['Saved the grey sofa to a wishlist.'], lastT: NOW - DAY },
  { id: 2, title: 'Planning Sunday lasagne', about: 'Finding a lasagne recipe and listing what to buy.', pages: ['Classic lasagne - Good Recipes'], fields: ['Search recipes'], notes: ['Opened a lasagne recipe.'], lastT: NOW - 2 * DAY },
  { id: 3, title: 'Finding a birthday cake recipe', about: 'Looking for a lemon cake recipe for a birthday.', pages: ['Lemon drizzle cake - Good Recipes'], fields: ['Search recipes'], notes: ['Compared two cake recipes.'], lastT: NOW - 3 * DAY },
  { id: 4, title: 'Garden fence repair', about: 'Pricing fence panels.', pages: ['Fence panels - DIY Store'], fields: [], notes: ['Added two panels to the basket.'], lastT: NOW - 4 * DAY },
];

/** An ask that answers from a script; each entry is { action, input } or a function of the request. */
function scripted(script) {
  const prompts = [];
  let i = 0;
  const ask = async (req) => {
    prompts.push(req);
    const next = script[i++];
    if (!next) return { ok: true, text: '{}', json: { action: 'answer', input: 'out of script' }, ms: 1, source: 'on_device' };
    const a = typeof next === 'function' ? next(req) : next;
    if (a.ok === false) return a;
    return { ok: true, text: JSON.stringify(a), json: a, ms: 5, source: 'on_device' };
  };
  return { ask, prompts };
}

function harness(script, { docs = DOCS, front = null } = {}) {
  const s = scripted(script);
  const steps = [];
  const agent = createAgent({ ask: s.ask, memory: () => docs, front: () => front, emit: (id, step, requestId) => steps.push({ id, ...step, ...(requestId != null ? { requestId } : {}) }) });
  return { agent, steps, prompts: s.prompts };
}

// ---------- legal() ----------

test('legal actions per state (ported from the spike)', () => {
  assert.deepEqual(legal([]), ['search_memory', 'ask_user']);
  const miss = { action: 'search_memory', input: 'x', result: 'No episode matched those words.' };
  const hit = { action: 'search_memory', input: 'sofa', result: '1. "Choosing a new sofa" (last active …)' };
  const open = { action: 'open_episode', input: '1', result: '"Choosing a new sofa". About: …' };
  const noOpen = { action: 'open_episode', input: '9', result: 'There is no episode with that number.' };
  const asked = { action: 'ask_user', input: 'Which?', result: 'The person replied: the sofa' };
  assert.deepEqual(legal([miss]), ['search_memory', 'answer', 'ask_user']);
  assert.deepEqual(legal([miss, miss]), ['answer', 'ask_user']);
  assert.deepEqual(legal([hit]), ['open_episode', 'ask_user']);
  assert.deepEqual(legal([hit, asked]), ['open_episode']);
  assert.deepEqual(legal([hit, noOpen]), ['open_episode', 'ask_user']);
  assert.deepEqual(legal([hit, open]), ['answer', 'hand_to_cloud', 'ask_user']);
  assert.deepEqual(legal([hit, asked, open]), ['answer', 'hand_to_cloud']);
});

test('the schema sent each step allows only the legal actions', async () => {
  const h = harness([{ action: 'search_memory', input: 'sofa' }, { action: 'open_episode', input: '1' }, { action: 'answer', input: 'You saved the grey sofa.' }]);
  await h.agent.start('c1', 'What did I decide about the sofa?');
  assert.deepEqual(h.prompts.map((p) => p.schema.properties.action.enum), [
    ['search_memory', 'ask_user'],
    ['open_episode', 'ask_user'],
    ['answer', 'hand_to_cloud', 'ask_user'],
  ]);
  assert.ok(h.prompts.every((p) => p.priority === 'user' && p.system === SYSTEM));
  assert.match(h.prompts[2].prompt, /^Allowed now: answer, hand_to_cloud, ask_user$/m);
  assert.match(h.prompts[2].prompt, /^1\. search_memory\("sofa"\) -> 1\. "Choosing a new sofa"/m);
  assert.deepEqual(
    h.steps.map((s) => [s.kind, s.final]),
    [
      ['search', false],
      ['open', false],
      ['answer', true],
    ],
  );
  assert.equal(h.steps[1].text, 'Choosing a new sofa');
  assert.equal(h.steps[1].episodeId, 1);
  assert.equal(h.steps[1].detail, DOCS[0].about);
  assert.equal(h.steps[2].episodeId, 1);
  assert.ok(h.steps.every((s) => s.source === 'on_device' && s.ms === 5 && s.id === 'c1'));
});

test('an action the model was not allowed, or unusable JSON, ends with an error step', async () => {
  const h = harness([{ action: 'answer', input: 'Guessing.' }]);
  await h.agent.start('c', 'anything');
  assert.deepEqual(h.steps.map((s) => [s.kind, s.source, s.final]), [['error', 'code', true]]);
  const h2 = harness([{ ok: false, notReady: true, status: 'downloading', error: 'x', ms: 0 }]);
  await h2.agent.start('c', 'anything');
  assert.equal(h2.steps[0].kind, 'error');
  assert.match(h2.steps[0].text, /not ready \(downloading\)/);
});

// ---------- repeats and the step limit ----------

test('a repeat of the same action with the same input is blocked and does not count as found', async () => {
  const h = harness([
    { action: 'search_memory', input: 'taxes' },
    { action: 'search_memory', input: '  Taxes ' }, // the same search again
    { action: 'answer', input: 'Nothing about taxes in memory.' },
  ]);
  await h.agent.start('c', 'What did I do about my taxes?');
  assert.deepEqual(h.steps.map((s) => s.kind), ['search', 'answer'], 'the blocked repeat is not shown');
  assert.match(h.prompts[2].prompt, /^2\. search_memory\(" ?Taxes ?"\) -> You already did exactly that\. Choose something else\.$/m);
  // The blocked repeat is not fed to legal(): one failed search still allows another search.
  assert.deepEqual(h.prompts[2].schema.properties.action.enum, ['search_memory', 'answer', 'ask_user']);
});

test('opening the same episode number twice ("9" and "episode 9.") is a repeat', async () => {
  // Opening a number that does not exist leaves open_episode legal, so the second try reaches the repeat block.
  const h = harness([{ action: 'search_memory', input: 'fence' }, { action: 'open_episode', input: '9' }, { action: 'open_episode', input: 'episode 9.' }, { action: 'open_episode', input: '4' }, { action: 'answer', input: 'Two panels are in the basket.' }]);
  await h.agent.start('c', 'fence?');
  assert.deepEqual(h.steps.map((s) => s.kind), ['search', 'open', 'open', 'answer']);
  assert.equal(h.steps[1].detail, 'There is no episode with that number.');
  assert.match(h.prompts[3].prompt, /^3\. open_episode\("episode 9\."\) -> You already did exactly that/m);
  assert.equal(h.steps[3].episodeId, 4);
});

test('the step limit: five blocked repeats end with what was found', async () => {
  const steps = [];
  let n = 0;
  const agent = createAgent({
    ask: async () => {
      n++;
      // First a search that finds the cake episode, then the same search again and again (blocked each time).
      const a = { action: n === 1 ? 'search_memory' : 'search_memory', input: 'cake' };
      return { ok: true, json: a, text: JSON.stringify(a), ms: 3, source: 'on_device' };
    },
    memory: () => DOCS,
    emit: (_id, s) => steps.push(s),
  });
  // After the first (found) search only open_episode and ask_user are legal, so a repeat search is illegal.
  await agent.start('x', 'cake');
  assert.equal(steps.at(-1).kind, 'error');

  // With searches that miss, a second search is legal and repeats of it are blocked until the limit.
  const steps2 = [];
  let m = 0;
  const agent2 = createAgent({
    ask: async (req) => {
      m++;
      const allowed = req.schema.properties.action.enum;
      const a = allowed.includes('search_memory') ? { action: 'search_memory', input: m === 1 ? 'taxes' : 'tax return' } : { action: 'ask_user', input: 'Which year?' };
      return { ok: true, json: a, text: JSON.stringify(a), ms: 3, source: 'on_device' };
    },
    memory: () => DOCS,
    emit: (_id, s) => steps2.push(s),
  });
  const run = agent2.start('y', 'What did I do about my taxes?');
  // 1 search(taxes), 2 search(tax return), 3 ask_user -> waits
  for (let i = 0; i < 5 && !agent2.waiting('y'); i++) await new Promise((r) => setImmediate(r));
  assert.equal(agent2.waiting('y'), true);
  agent2.reply('y', '2025');
  // 4 ask_user again -> blocked repeat, 5 ask_user again -> blocked, then the limit.
  await run;
  assert.equal(m, MAX_STEPS);
  const last = steps2.at(-1);
  assert.equal(last.kind, 'answer');
  assert.equal(last.source, 'code');
  assert.equal(last.final, true);
  assert.match(last.text, /could not finish this in 5 steps/);
  assert.match(last.text, /nothing in memory matched/);
});

test('the step limit answer names the episode that was opened', async () => {
  const steps = [];
  let m = 0;
  const agent = createAgent({
    ask: async (req) => {
      m++;
      const allowed = req.schema.properties.action.enum;
      let a;
      if (m === 1) a = { action: 'search_memory', input: 'cake' };
      else if (m === 2) a = { action: 'open_episode', input: '3' };
      else a = allowed.includes('ask_user') ? { action: 'ask_user', input: 'Lemon or chocolate?' } : { action: 'hand_to_cloud', input: 'x' };
      return { ok: true, json: a, text: JSON.stringify(a), ms: 3, source: 'on_device' };
    },
    memory: () => DOCS,
    emit: (_id, s) => steps.push(s),
  });
  const run = agent.start('z', 'cake?');
  for (let i = 0; i < 10 && !agent.waiting('z'); i++) await new Promise((r) => setImmediate(r));
  agent.reply('z', 'lemon');
  await run;
  // m=4: ask_user not legal any more (asked) -> hand_to_cloud, which ends the loop.
  assert.equal(steps.at(-1).kind, 'handoff');
  assert.equal(steps.at(-1).episodeId, 3);
  assert.match(steps.at(-1).text, /What needs doing: x/);
  assert.match(steps.at(-1).text, /From memory: "Finding a birthday cake recipe"/);
});

// ---------- ask, reply, cancel ----------

test('ask_user emits an ask step and waits for the reply, which goes into the transcript', async () => {
  const h = harness([{ action: 'search_memory', input: 'recipe' }, { action: 'ask_user', input: 'The lasagne or the cake?' }, { action: 'open_episode', input: '3' }, { action: 'answer', input: 'You compared two cake recipes.' }]);
  const run = h.agent.start('c', 'Open the recipe I was looking at');
  for (let i = 0; i < 10 && !h.agent.waiting('c'); i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(h.steps.at(-1), { id: 'c', kind: 'ask', text: 'The lasagne or the cake?', options: ['Planning Sunday lasagne', 'Finding a birthday cake recipe'], source: 'on_device', ms: 5, final: true });
  assert.equal(h.prompts.length, 2, 'no model call while waiting');
  assert.equal(h.agent.reply('other', 'x'), false, 'a reply to another conversation does nothing');
  assert.equal(h.agent.reply('c', 'the cake'), true);
  await run;
  assert.match(h.prompts[2].prompt, /^2\. ask_user\("The lasagne or the cake\?"\) -> The person replied: the cake$/m);
  assert.equal(h.steps.at(-1).kind, 'answer');
});

test('cancel stops a waiting loop; a new ask on the same conversation cancels the pending one', async () => {
  const h = harness([{ action: 'ask_user', input: 'Which one?' }, { action: 'search_memory', input: 'fence' }, { action: 'open_episode', input: '4' }, { action: 'answer', input: 'Panels in the basket.' }]);
  const first = h.agent.start('c', 'that thing');
  for (let i = 0; i < 10 && !h.agent.waiting('c'); i++) await new Promise((r) => setImmediate(r));
  h.agent.cancel('c');
  await first;
  assert.equal(h.agent.waiting('c'), false);
  assert.equal(h.agent.reply('c', 'late'), false);
  const count = h.steps.length;
  // New request on the same conversation.
  await h.agent.start('c', 'fence?');
  assert.deepEqual(h.steps.slice(count).map((s) => s.kind), ['search', 'open', 'answer']);

  const h2 = harness([{ action: 'ask_user', input: 'Which?' }, { action: 'search_memory', input: 'sofa' }, { action: 'open_episode', input: '1' }, { action: 'answer', input: 'Grey.' }]);
  const pending = h2.agent.start('d', 'that');
  for (let i = 0; i < 10 && !h2.agent.waiting('d'); i++) await new Promise((r) => setImmediate(r));
  const second = h2.agent.start('d', 'the sofa?');
  await pending;
  await second;
  assert.deepEqual(h2.steps.map((s) => s.kind), ['ask', 'search', 'open', 'answer']);
});

test('cancel while a model call is running: its result is dropped', async () => {
  let release;
  const steps = [];
  const agent = createAgent({
    ask: () => new Promise((r) => (release = () => r({ ok: true, json: { action: 'search_memory', input: 'sofa' }, text: '', ms: 1 }))),
    memory: () => DOCS,
    emit: (_id, s) => steps.push(s),
  });
  const run = agent.start('c', 'sofa?');
  await new Promise((r) => setImmediate(r));
  agent.cancel('c');
  release();
  await run;
  assert.equal(steps.length, 0);
});

// ---------- search ----------

test('search: rarer words count more; at most 3; ties go to the most recent', () => {
  const r = searchMemory(DOCS, 'recipe');
  assert.deepEqual(r.hits.map((h) => h.id), [2, 3], 'both recipe episodes, the more recent first');
  assert.match(r.text, /^2\. "Planning Sunday lasagne" \(last active .*\) \| 3\. "Finding a birthday cake recipe"/);
  // "cake" is in one episode, "recipe" in two: the cake episode scores more than the lasagne one.
  const r2 = searchMemory(DOCS, 'cake recipe');
  assert.equal(r2.hits[0].id, 3);
  assert.ok(r2.hits[0].score > r2.hits[1]?.score || r2.hits.length === 1);
  const none = searchMemory(DOCS, 'taxes');
  assert.equal(none.text, 'No episode matched those words.');
  assert.deepEqual(none.hits, []);
  const many = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, title: `Notes ${i}`, about: 'shared word', pages: [], fields: [], notes: [], lastT: i }));
  assert.equal(searchMemory(many, 'shared').hits.length, 3);
});

test('search: only the top result when it scores at least twice the second', () => {
  // "sofa" + "grey" both only in episode 1; "recipe" alone in 2 and 3.
  const top = searchMemory(DOCS, 'grey sofa recipe');
  assert.deepEqual(top.hits.map((h) => h.id), [1]);
  assert.ok(!top.text.includes('|'));
  // Close scores keep up to three.
  const close = searchMemory(DOCS, 'lasagne cake');
  assert.equal(close.hits.length, 2);
});

test('search covers title, about, page titles, field names and notes; plurals match', () => {
  assert.deepEqual(searchMemory(DOCS, 'wishlist').hits.map((h) => h.id), [1], 'notes');
  assert.deepEqual(searchMemory(DOCS, 'postcode').hits.map((h) => h.id), [1], 'fields');
  assert.deepEqual(searchMemory(DOCS, 'comfy').hits.map((h) => h.id), [1], 'page titles');
  assert.deepEqual(searchMemory(DOCS, 'panel').hits.map((h) => h.id), [4], 'plural "panels"');
});

// ---------- prompt ----------

test('the prompt tells the model what is in front, and earlier turns', async () => {
  const p = buildPrompt({ request: 'Where was I with this?', front: { title: 'Lemon drizzle cake - Good Recipes', episodeId: 3, episodeTitle: 'Finding a birthday cake recipe' }, steps: [], allowed: ['search_memory', 'ask_user'] });
  assert.equal(
    p,
    'Request: Where was I with this?\nIn front now: "Lemon drizzle cake - Good Recipes" (episode 3: "Finding a birthday cake recipe")\nSteps so far:\n(none)\nAllowed now: search_memory, ask_user',
  );
  assert.match(buildPrompt({ request: 'x', front: { title: 'A page', episodeId: null }, steps: [], allowed: ['answer'] }), /In front now: "A page" \(no episode known\)/);
  const h = harness([{ action: 'search_memory', input: 'sofa' }, { action: 'open_episode', input: '1' }, { action: 'answer', input: 'Grey.' }, { action: 'search_memory', input: 'grey sofa' }]);
  await h.agent.start('c', 'sofa?');
  h.agent.start('c', 'and the colour?');
  await new Promise((r) => setImmediate(r));
  assert.match(h.prompts[3].prompt, /^Earlier in this conversation:\n- The person asked: sofa\? You replied: Grey\.$/m);
});

test('worked examples are synthetic and every example path is legal', () => {
  assert.doesNotMatch(SYSTEM, /vercel|gemini|homework|application|internship|class/i);
  // Example 1: search -> open -> answer; Example 2: search (found) -> ask_user; Example 3: search first.
  assert.ok(legal([]).includes('search_memory'));
  const found = { action: 'search_memory', input: 'sofa', result: '4. "Choosing a new sofa"' };
  assert.ok(legal([found]).includes('open_episode') && legal([found]).includes('ask_user'));
  assert.ok(legal([found, { action: 'open_episode', input: '4', result: 'About: …' }]).includes('answer'));
});

test('docs from note-two episodes use titled pages, fields by use, and notes', () => {
  const [d] = docsFromEpisodes([
    { id: 7, title: 'T', about: 'A', places: { 'Page B': 1, 'Page A': 3, 'shop.example/x': 5 }, placeUrls: { 'shop.example/x': true }, fields: { Name: 1, Email: 2 }, notes: ['n1'], lastT: 5 },
  ]);
  assert.deepEqual(d, { id: 7, title: 'T', about: 'A', pages: ['Page A', 'Page B'], fields: ['Email', 'Name'], notes: ['n1'], lastT: 5 });
});

test('requestId is passed with every step of its request', async () => {
  const h = harness([{ action: 'search_memory', input: 'sofa' }, { action: 'open_episode', input: '1' }, { action: 'answer', input: 'Grey.' }]);
  await h.agent.start('c', 'sofa?', 'r-7');
  assert.equal(h.steps.length, 3);
  assert.ok(h.steps.every((s) => s.requestId === 'r-7'));
});

test('an ask after a search that found two or three episodes offers their titles; otherwise no options', async () => {
  const long = { id: 9, title: 'A very long episode title that goes on and on past sixty characters for sure', about: 'recipe notes', pages: [], fields: [], notes: [], lastT: NOW };
  const h = harness([{ action: 'search_memory', input: 'recipe' }, { action: 'ask_user', input: 'Which recipe?' }], { docs: [...DOCS, long] });
  h.agent.start('c', 'the recipe');
  for (let i = 0; i < 10 && !h.agent.waiting('c'); i++) await new Promise((r) => setImmediate(r));
  const ask = h.steps.at(-1);
  assert.equal(ask.kind, 'ask');
  assert.equal(ask.options.length, 3);
  assert.ok(ask.options.every((o) => o.length <= 60));
  assert.ok(ask.options.includes('Planning Sunday lasagne'));
  h.agent.cancel('c');
  const h2 = harness([{ action: 'ask_user', input: 'Which one?' }]);
  h2.agent.start('d', 'that');
  for (let i = 0; i < 10 && !h2.agent.waiting('d'); i++) await new Promise((r) => setImmediate(r));
  assert.equal('options' in h2.steps.at(-1), false, 'no search before it: no options');
  h2.agent.cancel('d');
  const h3 = harness([{ action: 'search_memory', input: 'grey sofa' }, { action: 'ask_user', input: 'This one?' }]);
  h3.agent.start('e', 'sofa');
  for (let i = 0; i < 10 && !h3.agent.waiting('e'); i++) await new Promise((r) => setImmediate(r));
  assert.equal('options' in h3.steps.at(-1), false, 'one result: no options');
  h3.agent.cancel('e');
});
