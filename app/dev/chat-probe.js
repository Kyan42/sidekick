// Runs whole conversations through the chat (createAgent: code gathers, one
// model call) or the old step loop (createStepAgent), on the preview core's
// memory and model, so the two can be compared on the same memory. Loaded by
// integration.js only in ?model=real mode, as window.__chat; made-up lines
// only. Nothing is shown on the page: read __chat.runs from the console.
//
//   __chat.run({ key, agent: 'new' | 'timeline' | 'plan' | 'steps', turns: ['first message', 'follow-up', …], n, research })
//       queues n runs of that conversation (runs go one after another)
//       new: createAgent's defaults (code gathers, one call); timeline: the
//       same with a timeline of memory in the prompt; plan: plan: 'model'
//       (the model says what to read, two calls, with the timeline); steps:
//       the old step loop
//   __chat.runs[key]   { key, agent, turns, n, state, done, error?, runs: [[turn, …], …] }
//       each turn: { message, answer, kind, ms, calls, looked }, and for 'plan'
//         also { plan: { open, find } | null, fallback, asked } (the plan as checked
//         by code; asked: the search step's first line, what the model asked for)
//         answer: the final step's text; kind: its kind (answer, ask, handoff, error)
//         ms: wall-clock ms from start to the final step; calls: model calls it took
//         looked: the tasks looked at (the chat's search step; the step loop's opened episodes)
//   research: { episodeTitleIncludes, record } attaches that made-up Research
//       record (the contract's shape) to the first task whose title includes
//       the text (ignoring case), for these runs only; the engine is untouched.
//   __chat.episodes()  the tasks in memory: { id, title, notes, research }
import { createAgent, createStepAgent, docsFromEpisodes } from '../src/agent.js';

const FINAL_WAIT_MS = 120_000; // a turn that sends no final step in this long is recorded as timed out

export function createChatProbe({ core, clock = () => Date.now() }) {
  const runs = {};
  let chain = Promise.resolve();

  const memoryWith = (research) => () => {
    const docs = docsFromEpisodes(core.pipeline.episodes(), core.pipeline.filed()).map((d) => ({ ...d, research: core.research.detail(d.id) }));
    if (research?.episodeTitleIncludes) {
      const want = String(research.episodeTitleIncludes).toLowerCase();
      const d = docs.find((x) => String(x.title || '').toLowerCase().includes(want));
      if (d) d.research = structuredClone(research.record);
    }
    return docs;
  };

  /** One conversation, turn by turn. A step loop that is waiting for a reply gets the next turn through reply(). */
  async function conversation(agentKind, turns, research, convId) {
    let calls = 0;
    const ask = (req) => {
      calls++;
      return core.model.ask(req);
    };
    let onStep = () => {};
    const make = agentKind === 'steps' ? createStepAgent : createAgent;
    const options = agentKind === 'plan' ? { plan: 'model' } : agentKind === 'timeline' ? { timeline: true } : {};
    const agent = make({ ask, memory: memoryWith(research), front: () => core.pipeline.front(), clock, emit: (_id, step) => onStep(step), ...options });
    const out = [];
    for (const message of turns) {
      const steps = [];
      const callsBefore = calls;
      const t0 = performance.now();
      const final = new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), FINAL_WAIT_MS);
        onStep = (step) => {
          steps.push(step);
          if (step.final) {
            clearTimeout(timer);
            resolve(step);
          }
        };
      });
      if (agent.waiting(convId)) agent.reply(convId, message);
      else agent.start(convId, message, null);
      const last = await final;
      // The chat: one line per task in its search step ("Title (why)"); in plan mode its first line says what the model asked for. The step loop: the episodes it opened.
      const search = steps.find((s) => s.kind === 'search' && 'plan' in s);
      const looked =
        agentKind === 'steps'
          ? steps.filter((s) => s.kind === 'open' && s.episodeId != null).map((s) => s.text)
          : steps
              .filter((s) => s.kind === 'search' && s.text !== 'Nothing matched')
              .flatMap((s) => String(s.detail || '').split('\n').slice('plan' in s ? 1 : 0).map((l) => l.replace(/ \([^()]*\)$/, '')));
      const turn = { message, answer: last ? last.text : '(no final step: timed out)', kind: last ? last.kind : 'timeout', ms: Math.round(performance.now() - t0), calls: calls - callsBefore, looked };
      if (agentKind === 'plan') Object.assign(turn, { plan: search?.plan ?? null, fallback: search ? !!search.fallback : null, asked: search ? String(search.detail || '').split('\n')[0] : null });
      out.push(turn);
    }
    agent.cancel(convId); // a step loop still waiting for a reply would otherwise hold the run
    return out;
  }

  async function runAll(r, research) {
    r.state = 'running';
    for (let i = 0; i < r.n; i++) {
      r.runs.push(await conversation(r.agent, r.turns, research, `${r.key}-${i + 1}`));
      r.done = i + 1;
    }
    r.state = 'done';
  }

  return {
    runs,
    episodes: () => memoryWith(null)().map((d) => ({ id: d.id, title: d.title, notes: (d.notes || []).length, research: d.research?.state ?? null })),
    run({ key, agent = 'new', turns = [], n = 1, research = null }) {
      const kind = ['new', 'timeline', 'plan', 'steps'].includes(agent) ? agent : 'new';
      const r = (runs[key] = { key, agent: kind, turns: [...turns], n, state: 'queued', done: 0, runs: [] });
      chain = chain.then(() => runAll(r, research)).catch((e) => ((r.state = 'error'), (r.error = String(e?.message || e))));
      return r.state;
    },
  };
}
