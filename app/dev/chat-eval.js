// The chat eval: the questions in evals/chat-cases.mjs, asked of a frozen
// made-up memory, through each chat variant on the real on-device model, and
// scored by the cases' word checks. Loaded by integration.js only in
// ?model=real mode, as window.__eval. Nothing is shown on the page.
//
//   await __eval.freeze()          saves the preview core's memory now as the frozen memory
//                                  (dev/evals/fixtures/chat-memory.json; do this once, after "Load all at once")
//   __eval.run({ key, variant, n }) queues n passes over all cases; variant is
//                                  'code' (code gathers, the default chat), 'timeline', 'plan', 'loop' (the loose tool loop) or 'steps'
//   __eval.runs[key]               { state, done, total, turns: [{ caseId, kind, q, answer, looked, ms, calls, score }] }
//   __eval.summary(key)            pass rates overall and by kind, seconds and model calls per answer
//   await __eval.saveResults()     saves the finished runs for the review page, dev/evals/chat-report.html
import { createAgent, createStepAgent, createLoopAgent, docsFromEpisodes } from '../src/agent.js';
import { CASES, scoreTurn } from './evals/chat-cases.mjs';

const MEMORY_URL = '/app/dev/evals/fixtures/chat-memory.json';
const TURN_WAIT_MS = 90_000;
const OPTIONS = { code: {}, timeline: { timeline: true }, plan: { plan: 'model' } };

export function createChatEval({ core, clock }) {
  const runs = {};
  let chain = Promise.resolve();
  let memory = null;

  async function freeze() {
    const snapshot = { savedAt: Date.now(), now: clock(), episodes: structuredClone(core.pipeline.episodes()), bursts: structuredClone(core.pipeline.filed()) };
    const res = await fetch(MEMORY_URL, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(snapshot) });
    if (!res.ok) throw new Error(`could not save the memory (HTTP ${res.status})`);
    memory = snapshot;
    return { episodes: snapshot.episodes.length, notes: snapshot.bursts.length };
  }

  async function load() {
    if (memory) return memory;
    const res = await fetch(MEMORY_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('no frozen memory yet: load the sample, then call __eval.freeze()');
    memory = await res.json();
    return memory;
  }

  async function pass(r, variant, mem) {
    const docs = docsFromEpisodes(mem.episodes, mem.bursts).map((d) => ({ ...d, research: null }));
    for (const c of CASES) {
      let calls = 0;
      const steps = [];
      const ask = async (req) => (calls++, core.model.ask(req));
      const common = { ask, memory: () => docs, front: () => null, emit: (_id, step, requestId) => steps.push({ requestId, step }), clock: () => mem.now };
      const agent = variant === 'steps' ? createStepAgent(common) : variant === 'loop' ? createLoopAgent(common) : createAgent({ ...common, ...OPTIONS[variant] });
      const conv = `eval-${r.key}-${c.id}-${r.done}`;
      for (const [i, turn] of c.turns.entries()) {
        const requestId = `${conv}-${i}`;
        calls = 0;
        const t0 = performance.now();
        let timedOut = false;
        await Promise.race([agent.start(conv, turn.q, requestId), new Promise((res) => setTimeout(() => ((timedOut = true), res()), TURN_WAIT_MS))]);
        const mine = steps.filter((s) => s.requestId === requestId).map((s) => s.step);
        const final = mine.findLast((s) => s.final) || null;
        const looked = mine.filter((s) => s.kind === 'search' || s.kind === 'open').map((s) => (s.kind === 'open' ? s.text : `${s.text} ${s.detail || ''}`)).join(' | ');
        const answer = final && (final.kind === 'answer' || final.kind === 'ask') ? final.text : '';
        r.turns.push({ caseId: c.id, kind: c.kind, turn: i, q: turn.q, answer, looked, final: timedOut ? 'timeout' : (final?.kind ?? 'none'), source: final?.source ?? null, ms: Math.round(performance.now() - t0), calls, score: scoreTurn(turn, { answer, looked }) });
        r.done++;
      }
    }
  }

  function summary(key) {
    const r = runs[key];
    if (!r) return null;
    const rate = (list) => (list.length ? `${list.filter((t) => t.score.pass).length}/${list.length}` : '-');
    const byKind = {};
    for (const t of r.turns) (byKind[t.kind] ||= []).push(t);
    const model = r.turns.filter((t) => t.calls > 0);
    const avg = (list, f) => (list.length ? Math.round(list.reduce((a, t) => a + f(t), 0) / list.length) : 0);
    return {
      key,
      variant: r.variant,
      state: r.state,
      pass: rate(r.turns),
      byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, rate(v)])),
      wrongTask: r.turns.filter((t) => t.score.tasks === false).length,
      missingFact: r.turns.filter((t) => t.score.must === false).length,
      forbidden: r.turns.filter((t) => t.score.clean === false).length,
      noAnswer: r.turns.filter((t) => !t.answer).length,
      msPerAnswer: avg(model, (t) => t.ms),
      callsPerAnswer: model.length ? Math.round((10 * model.reduce((a, t) => a + t.calls, 0)) / model.length) / 10 : 0,
    };
  }

  /** Saves every finished run for the review page (dev/evals/chat-report.html). */
  async function saveResults() {
    const mem = await load();
    // Runs saved earlier (from another page load) are kept; a run of the same key replaces the old one.
    let earlier = {};
    try {
      const prev = await fetch('/app/dev/evals/fixtures/chat-eval-results.json', { cache: 'no-store' });
      if (prev.ok) earlier = (await prev.json()).runs || {};
    } catch {}
    const body = { savedAt: Date.now(), memory: { episodes: mem.episodes.length, notes: mem.bursts.length }, runs: { ...earlier, ...Object.fromEntries(Object.entries(runs).filter(([, r]) => r.state === 'done')) } };
    const res = await fetch('/app/dev/evals/fixtures/chat-eval-results.json', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`could not save the results (HTTP ${res.status})`);
    return Object.keys(body.runs);
  }

  return {
    runs,
    freeze,
    load,
    summary,
    saveResults,
    cases: () => CASES.map((c) => ({ id: c.id, kind: c.kind, turns: c.turns.map((t) => t.q) })),
    run({ key, variant = 'code', n = 1 }) {
      const turnsPerPass = CASES.reduce((a, c) => a + c.turns.length, 0);
      const r = (runs[key] = { key, variant, n, state: 'queued', done: 0, total: n * turnsPerPass, turns: [] });
      chain = chain.then(async () => {
        r.state = 'running';
        try {
          const mem = await load();
          for (let i = 0; i < n; i++) await pass(r, variant, mem);
          r.state = 'done';
        } catch (e) {
          r.state = 'error';
          r.error = String(e?.message || e);
        }
      });
      return r.state;
    },
  };
}
