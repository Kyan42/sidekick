// A deterministic fake for model.js's `generate`, for tests and for the panel
// builder's preview. It answers the Note step's describe, match and task
// prompts (through the bench's fake LanguageModel, note-dev.js, with its
// deliberate failures switched off) and agent steps (below), telling them
// apart by the answer schema, as the bench's fake does.
//
//   import { createFakeAsk } from './fake.js';
//   const { ask } = createFakeAsk({ delayMs: 800 });   // ask({ system, prompt, schema, priority }) like model.js

import { createFakeLanguageModel } from '../../capture-test/extension/note-dev.js';
import { createModel } from './model.js';

const STOP = new Set(
  "a an and are about any at be been can could did do does for from had has have how i if in into is it its just me my of on or our so that the their them then there these this to up was we were what when where which who why will with would you your can't continue left leave off working doing done".split(
    ' ',
  ),
);
const keyWords = (s) => (String(s || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP.has(w));

/** An agent step from the prompt alone: search, open the first hit, then answer from it. */
export function fakeAgentAnswer(prompt) {
  const request = /^Request: (.*)$/m.exec(prompt)?.[1] ?? '';
  const allowed = (/^Allowed now: (.*)$/m.exec(prompt)?.[1] ?? 'answer').split(',').map((s) => s.trim()).filter(Boolean);
  const front = /^In front now: .*\(episode (\d+): "(.*)"\)$/m.exec(prompt);
  const steps = [...prompt.matchAll(/^\d+\. (\w+)\((".*?"|[^)]*)\) -> (.*)$/gm)].map((m) => ({ action: m[1], input: m[2], result: m[3] }));
  const can = (a) => allowed.includes(a);
  const pick = (action, input) => JSON.stringify({ action: can(action) ? action : allowed[0], input: String(input) });

  const opened = steps.filter((s) => s.action === 'open_episode' && s.result.startsWith('"'));
  if (opened.length) {
    const last = opened[opened.length - 1].result;
    if (/\b(write|rewrite|draft|reword)\b/i.test(request) && can('hand_to_cloud')) return pick('hand_to_cloud', `Write this for the person: ${request}`);
    const about = /About: (.*?)(?: Pages:| Fields typed into:| Recent notes|$)/.exec(last)?.[1] ?? last;
    if (can('answer')) return pick('answer', `From your memory: ${about}`);
  }
  const searches = steps.filter((s) => s.action === 'search_memory');
  const hitStep = searches.find((s) => /^\d+\. /.test(s.result));
  const hit = hitStep ? /^(\d+)\. /.exec(hitStep.result) : null;
  // Several episodes found and nothing asked yet: ask which one.
  const asked = steps.find((s) => s.action === 'ask_user');
  if (hitStep && (hitStep.result.match(/(?:^| \| )\d+\. "/g) || []).length >= 2 && !asked && can('ask_user')) return pick('ask_user', 'Which of these do you mean?');
  if (hit && can('open_episode')) {
    // After a reply, open the found episode whose title shares the most words with it.
    if (asked) {
      const said = new Set(keyWords(asked.result));
      let best = null;
      let most = 0;
      for (const m of hitStep.result.matchAll(/(\d+)\. "(.*?)"/g)) {
        const n = keyWords(m[2]).filter((w) => said.has(w)).length;
        if (n > most) [best, most] = [m[1], n];
      }
      if (best) return pick('open_episode', best);
    }
    return pick('open_episode', hit[1]);
  }
  if (!searches.length && can('search_memory')) {
    const words = keyWords(request);
    const q = /\b(this|here)\b/i.test(request) && front ? keyWords(front[2]).slice(0, 3) : words.slice(0, 3);
    return pick('search_memory', q.join(' ') || request);
  }
  if (searches.length && !hit) {
    if (searches.length === 1 && can('search_memory')) return pick('search_memory', keyWords(request).slice(-2).join(' ') || 'notes');
    if (can('answer')) return pick('answer', 'I found nothing in your memory about that.');
  }
  if (can('ask_user')) return pick('ask_user', 'Which one do you mean?');
  return pick(allowed[0], 'I could not work that out.');
}

const isAgentSchema = (schema) => Object.keys(schema?.properties || {}).includes('action');

/**
 * generate({ system, prompt, schema }) -> { text, source: 'on_device' }.
 * delayMs: how long each answer takes (0 in tests). Note calls use the bench's
 * fake with describeInvalidAt 0, so it never fails on purpose.
 */
export function createFakeGenerate({ delayMs = 0, fail = null } = {}) {
  const LM = createFakeLanguageModel({ delayMs, describeInvalidAt: 0, inputQuota: 9216 });
  const wait = () => (delayMs > 0 ? new Promise((r) => setTimeout(r, delayMs)) : Promise.resolve());
  return async function generate({ system, prompt, schema }) {
    if (fail && fail({ system, prompt, schema })) throw new Error('The fake model failed on purpose.');
    if (isAgentSchema(schema)) {
      await wait();
      return { text: fakeAgentAnswer(prompt), source: 'on_device' };
    }
    const session = await LM.create({ initialPrompts: [{ role: 'system', content: system }] });
    return { text: await session.prompt(prompt, { responseConstraint: schema }), source: 'on_device' };
  };
}

/** An availability check that returns a fixed (or changeable) status. */
export function fakeAvailability(initial = 'available') {
  let status = initial;
  const fn = async () => status;
  fn.set = (s) => {
    status = s;
  };
  return fn;
}

/**
 * A fake `ask` (model.js's interface, with the real queue and availability
 * gate over the fake generate): createFakeAsk({ delayMs, status }) returns
 * { ask, model, availability }; availability.set('downloadable') etc. changes the status.
 */
export function createFakeAsk({ delayMs = 0, status = 'available', onChange } = {}) {
  const availability = fakeAvailability(status);
  const model = createModel({ generate: createFakeGenerate({ delayMs }), availability, onChange });
  return { ask: model.ask, model, availability };
}
