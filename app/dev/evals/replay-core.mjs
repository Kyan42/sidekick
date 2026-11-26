// The replay of a saved day through the filing rules as they are in the code
// now. No Node imports: replay.mjs (the CLI) and run.js (the page that runs it
// with Chrome's real on-device model) both use it. In the browser the imports
// below resolve to /capture-test/extension/*.js, which serve.mjs serves
// read-only from an allow-list.
//
//   replay(day, options) -> result
//     describe  'stored' (default): the describe call returns the subject and note
//               saved that day, without the model. 'model': the real model writes them.
//     match     'no' | 'yes-top' | 'oracle' (stubs, see replay.mjs) | 'model' (the real model)
//     titles    'stub' (default unless match is 'model') | 'model': who writes episode
//               titles and descriptions. With match 'model' it must be 'model', because
//               the match prompts are built from them.
//     LM        the real LanguageModel, needed when any of the three is 'model'.
//               Sessions for a stubbed kind never reach it; every other create() is
//               passed through untouched, with the options note-two.js builds
//               (MODEL_OPTIONS plus the system prompt), and only after availability()
//               said exactly 'available' (checkModel), as in the extension.
//     labels    hand labels, for match 'oracle'
//     onCall(call)          after every model call (stub calls too, flagged stub: true)
//     onProgress(live)      after every burst (awaited: a save here pauses the run)
//     signal                stops the run between bursts
//   runAndSave({ LM, fetch, day, name, describe, ... })  the page's whole run: check,
//     load the day from serve.mjs, replay with the real model, PUT the run file.
//
// Note: the call recorder is note-session.js's global observer list, so two
// replays running at once in one JS realm would see each other's calls.
import * as two from '../../../capture-test/extension/note-two.js';
import { tabNumbers } from '../../../capture-test/extension/note-prompt.js';
import { cutBursts, isActivity } from '../../../capture-test/extension/bursts.js';
import { MODEL_OPTIONS, checkModel, ModelNotReady, onModelCall } from '../../../capture-test/extension/note-session.js';

export const MATCH_MODES = ['no', 'yes-top', 'oracle', 'model'];
export const DESCRIBE_MODES = ['stored', 'model'];
export const TITLE_MODES = ['stub', 'model'];
export const RUN_FILE_VERSION = 1; // run files may carry `code` (below) since 2026-11-25; still version 1

/**
 * A short fingerprint of the prompts a run used: the first 8 hex digits of the
 * SHA-256 of DESCRIBE_SYSTEM + MATCH_SYSTEM + TASK_SYSTEM, plus the variant's
 * system prompt and the source of its transform when a variant is used. Two runs
 * with the same fingerprint (and settings) ran the same prompts. Uses
 * globalThis.crypto.subtle (browser and Node); null when it is missing.
 */
export async function promptsFingerprint(variant = null) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const parts = [two.DESCRIBE_SYSTEM, two.MATCH_SYSTEM, two.TASK_SYSTEM];
  if (variant) parts.push(String(variant.system ?? ''), typeof variant.transform === 'function' ? String(variant.transform) : '');
  const bytes = new TextEncoder().encode(parts.join('\n\u0000\n'));
  const hash = new Uint8Array(await subtle.digest('SHA-256', bytes));
  return [...hash.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The label task most of `seqs` carry: { task, count, labelled, tie, first }.
 * task is null when none is labelled or the top count is shared (tie: true).
 * first: the first-seen of the top tasks even on a tie (the oracle's rule).
 */
export function majorityTask(seqs, taskOf) {
  const counts = new Map();
  let labelled = 0;
  for (const s of seqs) {
    const t = taskOf(s);
    if (t == null) continue;
    labelled++;
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  let task = null;
  let count = 0;
  let tie = false;
  for (const [t, n] of counts) {
    if (n > count) [task, count, tie] = [t, n, false];
    else if (n === count) tie = true;
  }
  return { task: tie ? null : task, count, labelled, tie, first: task };
}

const SYSTEM_NAMES = new Map([
  [two.DESCRIBE_SYSTEM, 'DESCRIBE_SYSTEM'],
  [two.MATCH_SYSTEM, 'MATCH_SYSTEM'],
  [two.TASK_SYSTEM, 'TASK_SYSTEM'],
]);
const kindOf = (system) => (system === two.DESCRIBE_SYSTEM ? 'describe' : system === two.MATCH_SYSTEM ? 'match' : 'task');

/** Create options as recorded: the system prompt by name, the signal left out. */
function describeOptions(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) {
    if (k === 'signal') continue;
    if (k === 'initialPrompts') {
      out.initialPrompts = (v || []).map((p) => ({ role: p.role, content: SYSTEM_NAMES.get(p.content) ?? `(${String(p.content ?? '').length} chars)` }));
    } else out[k] = v;
  }
  return JSON.parse(JSON.stringify(out));
}

const errText = (e) => `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 200)}`;

/** Replays `day`. Returns the live result (see the top of this file and toRunFile). */
export async function replay(day, options = {}) {
  const { match = 'no', describe = 'stored', labels = null, LM: realLM = null, signal = undefined, onCall = null, onProgress = null } = options;
  // A note-writing variant to try (note-variants.mjs): { id, system, transform }. Only with describe "model".
  const variant = options.variant ?? null;
  if (variant && describe !== 'model') throw new Error('a note variant needs describe "model"');
  const titles = options.titles ?? (match === 'model' ? 'model' : 'stub');
  if (!MATCH_MODES.includes(match)) throw new Error(`match must be one of ${MATCH_MODES.join(', ')}`);
  if (!DESCRIBE_MODES.includes(describe)) throw new Error(`describe must be one of ${DESCRIBE_MODES.join(', ')}`);
  if (!TITLE_MODES.includes(titles)) throw new Error(`titles must be one of ${TITLE_MODES.join(', ')}`);
  if (match === 'oracle' && !labels) throw new Error('--match=oracle needs a labels file');
  if (match === 'model' && titles !== 'model') throw new Error('match "model" needs titles "model": the match prompts are built from the titles');
  const usesModel = describe === 'model' || match === 'model' || titles === 'model';
  if (usesModel && !realLM) throw new Error('a real model (LM) is needed for describe, match or titles "model"');

  const stubKinds = new Set([...(describe === 'stored' ? ['describe'] : []), ...(match !== 'model' ? ['match'] : []), ...(titles === 'stub' ? ['task'] : [])]);
  const labelTask = (seq) => labels?.bursts?.[String(seq)]?.task ?? null;
  const events = [...(day.events || [])].sort((a, b) => a.t - b.t);
  const byId = new Map(events.map((e) => [e.id, e]));
  const asStored = [...(day.bursts || [])].sort((a, b) => a.seq - b.seq);
  // Re-cut: the day's log is cut again with these cutter options (say { leaveMs: 60000 })
  // instead of replaying the bursts stored that day. A re-cut burst borrows the subject and
  // note (for a stubbed describe) and the label task (for the oracle) of the stored burst
  // that holds most of its lines; its rows carry `eventIds` and `storedSeqs`.
  const recut = options.recut ?? null;
  const recutTask = new Map(); // re-cut index -> label task
  let stored = asStored;
  if (recut) {
    const storedOf = new Map();
    for (const b of asStored) for (const id of b.eventIds || []) storedOf.set(id, b);
    stored = cutBursts(events, { ...recut }).bursts.map((b) => {
      const votes = new Map();
      for (const e of b.events) {
        const src = storedOf.get(e.id);
        if (src) votes.set(src, (votes.get(src) || 0) + (isActivity(e) ? 3 : 1));
      }
      const ranked = [...votes].sort((x, y) => y[1] - x[1] || x[0].seq - y[0].seq);
      const src = ranked.find(([x]) => x.ok)?.[0] ?? ranked[0]?.[0] ?? null;
      const tasks = new Map();
      for (const [x, n] of votes) if (labelTask(x.seq) != null) tasks.set(labelTask(x.seq), (tasks.get(labelTask(x.seq)) || 0) + n);
      recutTask.set(b.index, [...tasks].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null);
      return {
        seq: b.index,
        startT: b.startT,
        endT: b.endT,
        endReason: b.endReason,
        eventIds: b.events.map((e) => e.id),
        activityIds: b.events.filter(isActivity).map((e) => e.id),
        ok: !!src?.ok,
        subject: src?.subject ?? null,
        note: src?.note ?? '',
        episodeId: src?.episodeId ?? null,
        how: src?.how ?? null,
        storedSeqs: ranked.map(([x]) => x.seq).sort((x, y) => x - y),
      };
    });
  }
  const taskOf = recut ? (seq) => recutTask.get(seq) ?? null : labelTask;
  let current = null; // the stored burst being replayed

  const live = {
    settings: { describe, match, titles, variant: variant?.id ?? null, recut },
    code: { prompts: await promptsFingerprint(variant) }, // which prompts ran (the run files do not hold the code)
    sessionOptions: {}, // kind -> the create options used for the real model
    total: stored.length,
    done: 0,
    rows: [],
    episodes: [],
    calls: [],
    modelCalls: 0, // calls that reached the real model
    errorCount: 0, // failed calls (stub or real) plus bursts that threw
    burstErrors: [], // { seq, error }
    skipped: { missingLines: [], partialLines: [], noNote: [] }, // seqs; partialLines were still replayed
    asked: { match: 0, unclear: 0 },
    merges: [], // look-back merges: { seq, from, into, word, signal }; earlier rows of `from` are rewritten to `into`
    stopped: null, // { reason: 'unavailable'|'aborted', status, message }
    finished: false,
  };
  const { rows, episodes, asked } = live;

  // Oracle: the episode asked about is found by its title and description in the prompt.
  const oracle = (text) => {
    const eps = episodes.filter((ep) => text.startsWith(`Task: "${ep.title}"\nWhat the task is: ${ep.about || '-'}\n`));
    const answers = eps.map((ep) => {
      const m = majorityTask(rows.filter((r) => r.episode === ep.id).map((r) => r.seq), taskOf);
      return m.first != null && m.first === taskOf(current.seq); // on a tie, the first-seen top task (as before)
    });
    if (new Set(answers).size !== 1) asked.unclear++;
    return answers[0] === true;
  };
  const stubSession = (kind) => ({
    contextWindow: 100000,
    contextUsage: 0,
    async prompt(text) {
      if (kind === 'describe') return JSON.stringify({ subject: current.subject, note: current.note });
      if (kind === 'match') return JSON.stringify({ same_task: match === 'oracle' ? oracle(String(text)) : match === 'yes-top' });
      return JSON.stringify({ title: 'x', about: 'x' });
    },
    clone: () => stubSession(kind),
    destroy() {},
  });
  // Stubbed kinds get the stub; everything else goes to the real model as is.
  const LM = {
    availability: realLM ? (o) => realLM.availability(o) : async () => 'available',
    async create(o) {
      const kind = kindOf(o?.initialPrompts?.[0]?.content);
      if (stubKinds.has(kind)) return stubSession(kind);
      if (kind === 'describe' && variant) {
        // The variant's system prompt in place of the code's, and its change to each prompt (if any).
        const o2 = { ...o, initialPrompts: [{ role: 'system', content: variant.system }, ...(o.initialPrompts || []).slice(1)] };
        live.sessionOptions[kind] ||= describeOptions(o2);
        return variantSession(await realLM.create(o2), variant);
      }
      live.sessionOptions[kind] ||= describeOptions(o);
      return realLM.create(o);
    },
  };
  // Stub titles: the subject of the burst that triggered the rewrite, so the output reads sensibly.
  const writer = titles === 'stub' ? async (evidence) => ({ ok: true, title: current.subject ?? 'x', about: evidence.notes.at(-1) || '', ms: 0 }) : null;

  if (usesModel) {
    const { status, words } = await checkModel(LM);
    if (status !== 'available') {
      live.stopped = { reason: 'unavailable', status, message: words };
      return live;
    }
  }

  const unsubscribe = onModelCall((c) => {
    const stub = stubKinds.has(c.kind);
    const rec = {
      n: live.calls.length + 1,
      kind: c.kind,
      seq: c.index ?? null,
      episodeId: c.episodeId ?? null,
      stub,
      prompt: stub ? null : c.prompt, // a stub's prompt is not kept (it was never sent anywhere)
      raw: c.raw,
      answer: c.answer,
      ms: c.ms,
      error: c.error ?? null,
      ...(c.tokens != null ? { tokens: c.tokens } : {}),
      ...(c.trimmed ? { trimmed: c.trimmed } : {}),
    };
    live.calls.push(rec);
    if (!stub) live.modelCalls++;
    if (rec.error) live.errorCount++;
    try {
      onCall?.(rec);
    } catch {}
  });

  let state = null;
  try {
    state = two.createTwoState({ LM, writer, signal });
    const nums = tabNumbers(events);
    let prev = null;
    for (const s of stored) {
      if (signal?.aborted) {
        live.stopped = { reason: 'aborted', status: null, message: 'Stopped.' };
        break;
      }
      const ids = s.eventIds || [];
      const evs = ids.map((id) => byId.get(id)).filter(Boolean);
      if (!evs.length) live.skipped.missingLines.push(s.seq); // lines gone from the log
      else if (describe === 'stored' && !s.ok) live.skipped.noNote.push(s.seq); // no stored note to replay
      if (!evs.length || (describe === 'stored' && !s.ok)) {
        live.done++;
        await onProgress?.(live);
        continue;
      }
      if (evs.length < ids.length) live.skipped.partialLines.push(s.seq);
      current = s;
      state.events = events;
      state.fedUpTo = 0;
      const callsBefore = live.calls.length;
      const base = { seq: s.seq, startT: s.startT, endT: s.endT, storedEpisode: s.episodeId ?? null, storedHow: s.how ?? null, activityIds: s.activityIds || [], ...(recut ? { eventIds: ids, storedSeqs: s.storedSeqs } : {}) };
      let r;
      try {
        r = await two.runTwoBurst(state, { index: s.seq, startT: s.startT, endT: s.endT, endReason: s.endReason, events: evs }, episodes, nums, prev, { cut: 'groups' });
      } catch (e) {
        if (e instanceof ModelNotReady) {
          live.stopped = { reason: 'unavailable', status: e.message, message: `The model is no longer available (${e.message}).` };
          break;
        }
        if (signal?.aborted || e?.name === 'AbortError') {
          live.stopped = { reason: 'aborted', status: null, message: 'Stopped.' };
          break;
        }
        // Anything else (say, creating the describe session failed): note it and go on.
        const error = errText(e);
        live.burstErrors.push({ seq: s.seq, error });
        live.errorCount++;
        rows.push({ ...base, ok: false, code: 'threw', error, episode: null, how: null, subject: null, candidates: [], matchCalls: 0, calls: live.calls.length - callsBefore, modelCalls: live.calls.slice(callsBefore).filter((c) => !c.stub).length, modelMs: 0 });
        prev = null;
        live.done++;
        await onProgress?.(live);
        continue;
      }
      prev = r.ok ? r.episode : null;
      for (const m of r.merged || []) {
        for (const row of rows) if (row.episode === m.from) row.episode = m.into;
        live.merges.push({ seq: s.seq, from: m.from, into: m.into, word: m.word, signal: m.signal });
      }
      asked.match += r.candidates.length;
      const mine = live.calls.slice(callsBefore);
      rows.push({
        ...base,
        ok: r.ok,
        code: r.code,
        error: r.error || null,
        episode: r.episode, // the final episode: rewritten when a later look-back merge removes it
        filedEpisode: r.episode, // the episode it was filed into, never rewritten
        how: r.how,
        subject: r.subject,
        note: r.note ?? null,
        places: [...(r.places || [])], // for 'place' and 'match': the burst's places the episode already had
        candidates: r.candidates.map((c) => ({ episodeId: c.episodeId, score: c.score, reasons: c.reasons, same: c.same, confirmed: c.confirmed ?? null, ms: c.ms, error: c.error })),
        matchCalls: r.candidates.length,
        ...(r.merged ? { merged: r.merged.map((m) => ({ ...m })) } : {}),
        calls: r.calls,
        modelCalls: mine.filter((c) => !c.stub).length,
        modelMs: mine.filter((c) => !c.stub).reduce((a, c) => a + (c.ms || 0), 0),
      });
      live.done++;
      await onProgress?.(live);
    }
    live.finished = !live.stopped;
  } finally {
    unsubscribe();
    two.closeTwoState(state);
  }
  return live;
}

/**
 * Assignments for the scorer from a run's rows. For a re-cut run the rows'
 * seq numbers are not the stored ones, so each stored burst is given the
 * episode of the re-cut burst holding most of its lines; activity ids vote as usual.
 */
export function assignmentsFromRows(rows, day = null) {
  const m = new Map();
  const recutRows = rows.some((r) => Array.isArray(r.eventIds));
  for (const r of rows) {
    if (!recutRows) m.set(String(r.seq), r.episode ?? null);
    for (const id of r.activityIds || []) m.set(String(id), r.episode ?? null);
  }
  if (recutRows && day) {
    const rowOf = new Map();
    for (const r of rows) for (const id of r.eventIds || []) rowOf.set(id, r);
    for (const b of day.bursts || []) {
      const votes = new Map();
      for (const id of b.eventIds || []) {
        const r = rowOf.get(id);
        if (r) votes.set(r, (votes.get(r) || 0) + 1);
      }
      const top = [...votes].sort((x, y) => y[1] - x[1])[0]?.[0];
      if (top) m.set(String(b.seq), top.episode ?? null);
    }
  }
  return m;
}

/** A describe session that sends the variant's version of each prompt. Everything else is the real session. */
function variantSession(inner, variant) {
  const change = typeof variant.transform === 'function' ? variant.transform : (t) => t;
  return new Proxy(inner, {
    get(target, prop) {
      if (prop === 'prompt') return (text, opts) => target.prompt(change(String(text)), opts);
      if (prop === 'clone') return async (...a) => variantSession(await target.clone(...a), variant);
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/** The file a run is saved as. `meta`: { day, name, startedAt, userAgent, state }. */
export function toRunFile(live, meta = {}) {
  return {
    version: RUN_FILE_VERSION,
    kind: 'sidekick-replay-run',
    day: meta.day ?? null,
    name: meta.name ?? null,
    state: meta.state ?? (live.finished ? 'done' : live.stopped ? live.stopped.reason : 'running'),
    startedAt: meta.startedAt ?? null,
    savedAt: Date.now(),
    userAgent: meta.userAgent ?? null,
    settings: live.settings,
    code: live.code ?? null,
    modelOptions: MODEL_OPTIONS,
    sessionOptions: live.sessionOptions,
    finished: live.finished,
    stopped: live.stopped,
    progress: { done: live.done, total: live.total },
    counts: {
      bursts: live.rows.length,
      modelCalls: live.modelCalls,
      calls: live.calls.length,
      errors: live.errorCount,
      modelMs: live.calls.filter((c) => !c.stub).reduce((a, c) => a + (c.ms || 0), 0),
    },
    skipped: live.skipped,
    burstErrors: live.burstErrors,
    merges: live.merges ?? [],
    bursts: live.rows,
    episodes: live.episodes.map((ep) => ({ id: ep.id, title: ep.title, about: ep.about, standing: ep.standing ?? null, bursts: [...ep.bursts] })),
    calls: live.calls,
  };
}

/**
 * The run page's whole job, without the DOM. Calls onState(st) on every change,
 * where st = { state, done, total, calls, errors, message, savedAs, saves, saveErrors, startedAt }.
 * errors counts failed model calls, bursts that threw, and failed saves.
 * Only counts and fixed messages go into st, never page text.
 */
export async function runAndSave({ LM, fetch, day, name, describe = 'stored', match = 'model', variant = null, recut = null, saveEvery = 5, userAgent = null, onState = () => {}, signal = undefined }) {
  const st = { state: 'checking', done: 0, total: 0, calls: 0, errors: 0, message: 'Checking the model.', savedAs: null, saves: 0, saveErrors: 0, startedAt: Date.now() };
  let runErrors = 0; // failed calls and bursts that threw, from the replay
  const set = (patch) => {
    Object.assign(st, patch);
    try {
      onState(st);
    } catch {}
  };
  set({});
  const okName = (s) => typeof s === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(s) && !s.startsWith('.');
  if (!okName(day) || !okName(name)) return set({ state: 'error', message: 'Give ?day=<day file name>&name=<run name> (letters, digits, . _ -).' }), st;
  if (!DESCRIBE_MODES.includes(describe)) return set({ state: 'error', message: 'describe must be stored or model.' }), st;
  if (!['model', 'no'].includes(match)) return set({ state: 'error', message: 'match must be model or no.' }), st;
  if (variant && describe !== 'model') return set({ state: 'error', message: 'A note variant needs describe=model.' }), st;
  if (variant && !(typeof variant.system === 'string' && variant.system.trim())) return set({ state: 'error', message: 'No such note variant.' }), st;
  if (recut && describe !== 'model') return set({ state: 'error', message: 'A re-cut run needs describe=model (the stored notes do not fit other bursts).' }), st;

  const { status } = await checkModel(LM);
  if (status !== 'available') return set({ state: 'unavailable', message: `Model status: ${status}. Nothing was run.` }), st;

  let dayData;
  try {
    const res = await fetch(`/api/day/${encodeURIComponent(day)}`);
    if (!res.ok) return set({ state: 'error', message: `Could not load the day (HTTP ${res.status}).` }), st;
    dayData = await res.json();
  } catch {
    return set({ state: 'error', message: 'Could not load the day.' }), st;
  }
  const meta = { day, name, startedAt: st.startedAt, userAgent };
  const save = async (live, state) => {
    const body = JSON.stringify(toRunFile(live, { ...meta, state }));
    try {
      const res = await fetch(`/api/run/${encodeURIComponent(day)}/${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const out = await res.json().catch(() => ({}));
      set({ saves: st.saves + 1, savedAs: out.file ?? `run-${day}-${name}.json` });
      return true;
    } catch (e) {
      set({ saveErrors: st.saveErrors + 1, errors: runErrors + st.saveErrors + 1, message: `A save failed (${String(e?.message || e).slice(0, 40)}).` });
      return false;
    }
  };
  set({ state: 'running', total: (dayData.bursts || []).length, message: 'Running.' });
  let last = null;
  let result;
  try {
    result = await replay(dayData, {
      describe,
      match,
      titles: match === 'model' ? 'model' : 'stub',
      variant,
      recut,
      LM,
      signal,
      onCall: (c) => {
        if (c.error) runErrors++;
        set({ calls: st.calls + (c.stub ? 0 : 1), errors: runErrors + st.saveErrors });
      },
      onProgress: async (live) => {
        last = live;
        runErrors = live.errorCount;
        set({ done: live.done, calls: live.modelCalls, errors: runErrors + st.saveErrors });
        if (live.done % saveEvery === 0 && live.done < live.total) await save(live, 'running');
      },
    });
  } catch (e) {
    set({ state: 'error', message: `The run failed: ${e?.name || 'Error'}.` });
    if (last) await save(last, 'error');
    return st;
  }
  last = result;
  runErrors = result.errorCount;
  set({ calls: result.modelCalls, errors: runErrors + st.saveErrors });
  const final = result.stopped ? (result.stopped.reason === 'unavailable' ? 'unavailable' : 'error') : 'done';
  set({ state: 'saving', message: 'Saving.' });
  const ok = await save(result, final);
  if (!ok) return set({ state: 'error', message: 'The final save failed.' }), st;
  return set({
    state: final,
    message: final === 'done' ? 'Done.' : final === 'unavailable' ? `The model stopped being available (${result.stopped.status}); the part done was saved.` : 'Stopped; the part done was saved.',
  }), st;
}
