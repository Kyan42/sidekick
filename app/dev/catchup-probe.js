// Samples the one model call "Catch me up" makes (the step after code has
// opened the episode), many times on the same memory, so two ways of showing an
// episode to the model can be compared on the same notes. Loaded by
// integration.js only in ?model=real mode; made-up lines only.
//
//   __probe.start({ key, episodeId, variant, n, lead, wrong })   queues a run
//   __probe.runs[key]      { state, done, n, actions, leadOk, wrongHit, texts: [[text, count]] }
//   __probe.notes(id)      the episode's notes, oldest first
//   lead: a regex source; an answer "opens with the latest step" when its
//         first sentence matches it.
//   wrong: a regex source for a known wrong pairing; counted when any one
//         sentence of an answer matches it. Read the flagged answers: it is a
//         rough count, not a judgement.
import { STEP_SYSTEM as SYSTEM, schemaFor, legal, buildPrompt, openText, docsFromEpisodes } from '../src/agent.js';

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

const head = (d) => [
  `"${clip(d.title, 80)}". About: ${clip(d.about, 400)}`,
  d.pages?.length ? `Pages: ${d.pages.slice(0, 5).map((p) => clip(p, 80)).join(' | ')}.` : '',
  d.fields?.length ? `Fields typed into: ${d.fields.slice(0, 4).map((f) => clip(f, 45)).join(' | ')}.` : '',
];
const join = (parts) => parts.filter(Boolean).join(' ');

function latestFirst(d) {
  const notes = (d.notes || []).slice(-3).map((x) => clip(x, 200));
  const latest = notes.pop();
  return join([
    ...head(d),
    latest ? `Latest note (where they stopped): ${latest}` : '',
    notes.length ? `Earlier notes, newest first: ${notes.reverse().join(' ')}` : '',
    `Last active ${when(d.lastT)}.`,
  ]);
}
// Each note with its own time and page, so the model need not guess where a step happened.
function withPlaces(d, { lists = true } = {}) {
  const recent = (d.recent || []).slice(-3);
  if (!recent.length) return latestFirst(d);
  const tag = (x) => `${when(x.t)}${x.page ? `, on "${clip(x.page, 60)}"` : ''}`;
  const latest = recent[recent.length - 1];
  const earlier = recent.slice(0, -1).reverse();
  return join([
    ...(lists ? head(d) : head(d).slice(0, 1)),
    `Latest note, where they stopped (${tag(latest)}): ${clip(latest.note, 200)}`,
    earlier.length ? `Earlier notes, newest first: ${earlier.map((x) => `(${tag(x)}) ${clip(x.note, 200)}`).join(' ')}` : '',
  ]);
}
const OLD_EXAMPLE_OPEN = '2. open_episode(4) -> About: comparing two sofas for the living room. Recent notes: Compared the grey three-seater and the green corner sofa. Saved the grey one to a wishlist.';
const NEW_EXAMPLE_OPEN = '2. open_episode(4) -> About: comparing two sofas for the living room. Latest note (where they stopped): Saved the grey sofa to a wishlist. Earlier notes, newest first: Compared the grey three-seater and the green corner sofa.';
const OLD_EXAMPLE_ANSWER = '{"action": "answer", "input": "You compared a grey three-seater and a green corner sofa and saved the grey one to your wishlist. Nothing was ordered."}';
const NEW_EXAMPLE_ANSWER = '{"action": "answer", "input": "You saved the grey three-seater to your wishlist, after comparing it with a green corner sofa. Nothing was ordered."}';

/** Ways of showing an opened episode. `now` is the code as it is; the rest are kept for comparison. */
export const VARIANTS = {
  now: { system: SYSTEM, open: openText },
  // What shipped until 2026-11-24: the last three notes run together, latest last.
  old: {
    system: SYSTEM,
    open: (d) => join([...head(d), `Recent notes, latest last: ${(d.notes || []).slice(-3).map((x) => clip(x, 200)).join(' ')}`, `Last active ${when(d.lastT)}.`]),
  },
  // Candidates tried on 2026-11-24.
  b: { system: SYSTEM, open: (d) => latestFirst(d) },
  d: { system: SYSTEM, open: (d) => withPlaces(d) },
  e: { system: SYSTEM, open: (d) => withPlaces(d, { lists: false }) },
  c: { system: SYSTEM.replace(OLD_EXAMPLE_OPEN, NEW_EXAMPLE_OPEN).replace(OLD_EXAMPLE_ANSWER, NEW_EXAMPLE_ANSWER), open: (d) => latestFirst(d) },
};

const firstSentence = (text) => String(text || '').split(/(?<=[.!?])\s+/)[0] || '';

export function createProbe({ core }) {
  const runs = {};
  let chain = Promise.resolve();
  const docs = () => docsFromEpisodes(core.pipeline.episodes(), core.pipeline.filed());

  async function run(r, { episodeId, variant, n, lead, wrong, recent, request }) {
    const v = VARIANTS[variant];
    let d = docs().find((x) => x.id === episodeId);
    if (d && recent) d = { ...d, recent }; // per-note { t, page, note }, given by hand until the core supplies it
    if (!v || !d) {
      r.state = 'error';
      r.error = !v ? `no variant "${variant}"` : `no episode ${episodeId}`;
      return;
    }
    const steps = [{ action: 'open_episode', input: String(d.id), result: v.open(d), episodeId: d.id }];
    const allowed = legal(steps);
    const prompt = buildPrompt({ request: request || `Where did I leave off on “${d.title}”?`, history: [], front: null, steps, allowed });
    r.opened = steps[0].result;
    const leadRe = lead ? new RegExp(lead, 'i') : null;
    const wrongRe = wrong ? new RegExp(wrong, 'i') : null; // tested on each sentence: a known wrong pairing
    const texts = new Map();
    r.state = 'running';
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      const out = await core.model.ask({ system: v.system, prompt, schema: schemaFor(allowed), priority: 'user' });
      const a = out.ok && out.json && typeof out.json.input === 'string' ? out.json : null;
      const action = a ? a.action : 'error';
      r.actions[action] = (r.actions[action] || 0) + 1;
      r.ms.push(Math.round(performance.now() - t0));
      if (a) {
        const text = a.input.trim();
        texts.set(text, (texts.get(text) || 0) + 1);
        if (action === 'answer' && leadRe?.test(firstSentence(text))) r.leadOk++;
        if (wrongRe && text.split(/(?<=[.!?])\s+/).some((x) => wrongRe.test(x))) r.wrongHit++;
      }
      r.done = i + 1;
      r.texts = [...texts.entries()].sort((x, y) => y[1] - x[1]);
    }
    r.state = 'done';
  }

  return {
    runs,
    variants: () => Object.keys(VARIANTS),
    notes: (id) => docs().find((x) => x.id === id)?.notes || [],
    episodes: () => docs().map((d) => ({ id: d.id, title: d.title, notes: d.notes.length })),
    /** request: another question to ask about the opened episode (default: the reminder's catch-up question). */
    start({ key, episodeId, variant = 'now', n = 30, lead = null, wrong = null, recent = null, request = null }) {
      const r = (runs[key] = { key, episodeId, variant, n, lead, wrong, state: 'queued', done: 0, actions: {}, leadOk: 0, wrongHit: 0, ms: [], texts: [] });
      chain = chain.then(() => run(r, { episodeId, variant, n, lead, wrong, recent, request })).catch((e) => ((r.state = 'error'), (r.error = String(e?.message || e))));
      return r.state;
    },
  };
}
