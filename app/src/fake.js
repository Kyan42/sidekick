// A deterministic fake for model.js's `generate`, for tests and for the panel
// builder's preview. It answers the Note step's describe, match and task
// prompts (through the bench's fake LanguageModel, note-dev.js, with its
// deliberate failures switched off), the chat's one call (by agent.js's
// SYSTEM) and the step loop's steps (below), telling them apart by the system
// prompt or the answer schema, as the bench's fake does.
//
//   import { createFakeAsk } from './fake.js';
//   const { ask } = createFakeAsk({ delayMs: 800 });   // ask({ system, prompt, schema, priority }) like model.js

import { createFakeLanguageModel } from '../../capture-test/extension/note-dev.js';
import { createModel } from './model.js';
import { DECIDE_SYSTEM, MATCH_SYSTEM, PERSON_SYSTEM, CLOUD_MODEL, OPEN_SYSTEM } from './research.js';
import { SYSTEM as CHAT_SYSTEM, PLAN_SYSTEM } from './agent.js';
import { FOCUS_SYSTEM } from './focus.js';
import { NEXT_SYSTEM } from './catchup.js';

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
    const about = /About: (.*?)(?: Pages:| Fields typed into:| Latest note|$)/.exec(last)?.[1] ?? last;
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

/** Focus mode's peek: on task when the page's title shares a word of 5+ letters with the focus tasks. */
export function fakeFocusAnswer(prompt) {
  const [tasks, page = ''] = String(prompt).split('\nPage: ');
  const words = (t) => new Set((t.toLowerCase().match(/\p{L}{5,}/gu) || []).filter((w) => !['person', 'tasks', 'working', 'their'].includes(w)));
  const title = /^"(.*)" \(/.exec(page)?.[1] ?? page;
  const mine = words(tasks);
  return JSON.stringify({ on_task: [...words(title)].some((w) => mine.has(w)) });
}

/**
 * The chat's one call (agent.js's SYSTEM, plain text) from its prompt alone:
 * for "next" / "should" questions, a suggestion from the first checklist item
 * not done and the deadline, else from the latest step; otherwise where the
 * person left off; with nothing matched, the recent titles as "did you mean".
 */
export function fakeChatAnswer(prompt) {
  const p = String(prompt);
  const message = /^Their message: (.*)$/m.exec(p)?.[1] ?? '';
  const title = /^Main task: "(.*)"$/m.exec(p)?.[1];
  if (!title) {
    const recent = [...(/^Recent tasks: (.*)$/m.exec(p)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]).slice(0, 2);
    return recent.length ? `I don't see that in what I remember. Your recent tasks were ${recent.join(' and ')}. Did you mean one of those?` : 'I don\'t remember anything about that yet.';
  }
  const latest = /^What they did, newest first:\n- (?:\([^)]*\) )?(.*)$/m.exec(p)?.[1] ?? /^About: (.*)$/m.exec(p)?.[1] ?? '';
  const open = [...p.matchAll(/^- (.+?) \((started|not found in notes|not checked)\)/gm)].map((m) => ({ name: m[1], status: m[2] }));
  const deadline = /^Deadline: (.*)$/m.exec(p)?.[1];
  const notWeb = /^How: not a web search/m.test(p);
  if (/\b(next|should|suggest|now what)\b/i.test(message)) {
    const first = open.find((x) => x.status === 'started') ?? open[0];
    if (first)
      return [
        `A good next step on "${title}" would be ${first.status === 'started' ? 'to finish' : 'to start on'} the ${first.name.toLowerCase()}.`,
        deadline ? `The deadline is ${deadline}${notWeb ? ', though that was not a web search, so check it' : ''}.` : '',
        '(Fake model.)',
      ]
        .filter(Boolean)
        .join(' ');
    return `A good next step on "${title}" would be to pick up where you stopped: ${latest.replace(/\.$/, '')}. (Fake model.)`;
  }
  return `On "${title}", the last thing you did: ${latest} (Fake model.)`;
}

// ---------- background research (research.js's decide and match prompts) ----------

const NAMED = /([A-Z][\w'&-]*(?: [A-Z][\w'&-]*)* (?:Fellowship|Grant|Award|Prize|Scholarship|Residency|Bursary))/;

/** The decide call from its prompt alone: an application when a page names a fellowship, grant or award; an organisation, product or topic by a few page-title shapes; otherwise no. */
export function fakeDecideAnswer(prompt) {
  const title = /^Task title: (.*)$/m.exec(prompt)?.[1] ?? '';
  const pages = [...prompt.matchAll(/^- (.*)$/gm)].map((m) => m[1]);
  const no = JSON.stringify({ research: false, kind: 'none', subject: '' });
  const yes = (kind, subject) => JSON.stringify({ research: true, kind, subject: subject.trim() });
  for (const t of [...pages, title]) {
    const m = NAMED.exec(t);
    if (m) return yes('application', m[1]);
  }
  for (const p of pages) {
    const about = /^(?:About us|Our team|About) [-|] (.+)$/i.exec(p);
    if (about) return yes('organisation', about[1]);
    const price = /^Pricing [-|] (.+)$/i.exec(p);
    if (price) return yes('product', price[1]);
  }
  const learn = /^Learning (?:about )?(.+)$/i.exec(title);
  if (learn && pages.some((p) => p.toLowerCase().includes(learn[1].toLowerCase()))) return yes('topic', learn[1]);
  return no;
}

/** The match call: done when a note naming the item's first word also says it was sent or submitted; started when a note names it; else no evidence. */
export function fakeMatchAnswer(prompt) {
  const item = /^Item: (.*)$/m.exec(prompt)?.[1] ?? '';
  const notes = [...prompt.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2].toLowerCase() }));
  const word = keyWords(item)[0];
  const about = word ? notes.filter((x) => x.text.includes(word)) : [];
  const done = about.find((x) => /\b(submitted|uploaded|sent|handed in)\b/.test(x.text));
  if (done) return JSON.stringify({ status: 'done', note: done.n });
  if (about.length) return JSON.stringify({ status: 'started', note: about.at(-1).n });
  return JSON.stringify({ status: 'no_evidence', note: 0 });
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
    if (system === PERSON_SYSTEM) {
      // A stand-in for the person check: two or three capitalised words read as a person's name.
      const name = String(prompt).replace(/^Name:\s*/, '').trim();
      const person = /^\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+){1,2}$/u.test(name) && !/works|labs|pad|studio|house|air/i.test(name);
      return { text: JSON.stringify({ person }), source: 'on_device' };
    }
    if (system === DECIDE_SYSTEM || system === MATCH_SYSTEM) {
      await wait();
      return { text: system === DECIDE_SYSTEM ? fakeDecideAnswer(prompt) : fakeMatchAnswer(prompt), source: 'on_device' };
    }
    if (system === OPEN_SYSTEM) {
      // A stand-in for picking open questions: searches of three or more words read as questions.
      await wait();
      const picks = [...String(prompt).matchAll(/^(\d+)\. (.+)$/gm)].filter((m) => m[2].trim().split(/\s+/).length >= 3).map((m) => Number(m[1])).slice(0, 2);
      return { text: JSON.stringify({ open: picks }), source: 'on_device' };
    }
    if (system === NEXT_SYSTEM) {
      // A stand-in next step: carry on from the task's latest note.
      await wait();
      const latest = /^- (?:\([^)]*\) )?(.+)$/m.exec(String(prompt))?.[1] ?? '';
      return { text: JSON.stringify({ next: latest ? `Carry on from: ${latest.slice(0, 80)}` : '' }), source: 'on_device' };
    }
    if (system === FOCUS_SYSTEM) {
      await wait();
      return { text: fakeFocusAnswer(prompt), source: 'on_device' };
    }
    if (system === PLAN_SYSTEM) {
      // The fake makes no plan of its own: an empty plan, so code gathers as it did before planning existed.
      await wait();
      return { text: JSON.stringify({ open: [], find: { words: '', when: 'any', status: 'any' } }), source: 'on_device' };
    }
    if (system === CHAT_SYSTEM) {
      await wait();
      return { text: fakeChatAnswer(prompt), source: 'on_device' };
    }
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

/**
 * A fake research cloud call (cloud-gen.js's interface), with no network:
 * createFakeCloud({ delayMs, known, searchRefused, fail }) returns
 * cloud({ question, search }); cloud.calls lists every call. A made-up answer:
 * a checklist for a question about what to hand in, key points otherwise.
 *   known: false        the subject is not recognised (known false, no items)
 *   searchRefused: true a request with search fails with a quota refusal (429)
 *   fail: true          every request fails with a "high demand" 500
 */
export function createFakeCloud({ delayMs = 0, known = true, searchRefused = false, fail = false } = {}) {
  const calls = [];
  const wait = () => (delayMs > 0 ? new Promise((r) => setTimeout(r, delayMs)) : Promise.resolve());
  async function cloud({ question, search = false }) {
    calls.push({ question, search });
    await wait();
    const base = { ms: delayMs, model: CLOUD_MODEL };
    if (fail) return { ...base, ok: false, status: 500, error: 'FirebaseError: This model is currently experiencing high demand. (fake)' };
    if (search && searchRefused) return { ...base, ok: false, status: 429, error: 'FirebaseError: You exceeded your current quota, please check your plan and billing details. (fake)' };
    const subject = /\bfor (.+?), who is eligible/.exec(question)?.[1] ?? /about (.+?), and in what order/.exec(question)?.[1] ?? /^What does (.+?) do\b/.exec(question)?.[1] ?? 'this';
    let body;
    if (!known) body = { known: false, summary: `I do not recognise ${subject}.`, items: [], deadline: '', caveats: `I do not know ${subject}; check its own site.` };
    else if (/hand in/.test(question))
      body = {
        known: true,
        summary: `${subject} asks for a short written case and two references. (Made-up answer from the fake cloud.)`,
        items: [
          { name: 'Personal statement', detail: 'About 800 words on what you would do with the place.' },
          { name: 'Two references', detail: 'From people who know your recent work.' },
          { name: 'Project outline', detail: 'One page with a plan and a rough budget.' },
          { name: 'Eligibility', detail: 'Open to people early in their field.' },
        ],
        deadline: '1 March (made up)',
        caveats: 'Dates change each year; check the official site.',
      };
    else
      body = {
        known: true,
        summary: `${subject} in brief. (Made-up answer from the fake cloud.)`,
        items: [
          { name: 'What it is', detail: `A short description of ${subject}.` },
          { name: 'Who it is for', detail: 'The people it mainly serves.' },
          { name: 'Worth knowing', detail: 'One recent change, made up for the preview.' },
        ],
        deadline: '',
        caveats: 'Made-up content.',
      };
    const text = search ? `Here is what I found:\n\`\`\`json\n${JSON.stringify(body)}\n\`\`\`` : JSON.stringify(body);
    return {
      ...base,
      ok: true,
      text,
      sources: search ? [{ title: 'example.org', uri: 'https://example.org/made-up' }] : [],
      suggestionsHtml: search ? '<div class="fake-suggestions">made-up search suggestions</div>' : '',
    };
  }
  cloud.calls = calls;
  return cloud;
}
