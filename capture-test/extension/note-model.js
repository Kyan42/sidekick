// Calls to Chrome's on-device model (Prompt API) for the Note test.
// The model object is passed in (globalThis.LanguageModel, or the fake from
// note-dev.js), so this file has no DOM or chrome dependencies.
//
// Safety: create() is only ever called right after availability() returned
// exactly 'available', with the same expected inputs and outputs, so this
// code cannot start a model download.

import { buildPrompt, parseAnswer, openEpisodesFor, renderBurst, systemFor, schemaFor } from './note-prompt.js';
import { applyAnswer } from './note-run.js';
import { MODEL_OPTIONS, QUOTA_SHARE, checkModel, ModelNotReady, isAbort, usageTools, onModelCall, notifyCall } from './note-session.js';
import { runTwoBurst, createTwoState, closeTwoState } from './note-two.js';

// Re-exported: the page, the dev runner and the tests import these from here.
export { MODEL_OPTIONS, QUOTA_SHARE, checkModel, ModelNotReady, onModelCall };

const RAW_KEEP = 600; // characters of a failed answer kept for display

/**
 * The prompt for a burst, with the oldest lines dropped if it would use more
 * than QUOTA_SHARE of the input quota. Skips measuring when the session has no
 * way to measure. Returns { text, lines, trimmed, tokens, quota, tooLong }.
 */
export async function fitPrompt(session, burst, listed, nums, prevEpisode = null, { answer = 'episode', cut = 'switch' } = {}) {
  const all = renderBurst(burst, nums, { compact: cut === 'groups' });
  let lines = all;
  let text = buildPrompt(burst, listed, nums, lines, prevEpisode, { answer });
  const { quota, base, measure } = usageTools(session, schemaFor(answer));
  const plain = { text, lines, trimmed: 0, tokens: null, quota, tooLong: false };
  if (!measure) return plain;
  let tokens;
  try {
    tokens = Number(await measure(text));
  } catch {
    return plain;
  }
  if (!Number.isFinite(tokens)) return plain;
  if (!quota) return { ...plain, tokens };
  const budget = QUOTA_SHARE * quota - base;
  for (let round = 0; tokens > budget && lines.length > 1 && round < 10; round++) {
    const keep = Math.max(1, Math.min(lines.length - 1, Math.floor((lines.length * budget) / tokens)));
    lines = lines.slice(lines.length - keep);
    text = buildPrompt(burst, listed, nums, lines, prevEpisode, { answer });
    tokens = Number(await measure(text));
  }
  return { text, lines, trimmed: all.length - lines.length, tokens, quota, tooLong: tokens > budget };
}

/**
 * One burst: check availability, fresh session, one prompt, destroy.
 * `prevEpisode` is the episode the previous burst went to (or null).
 * Returns the burst record. Throws only for Stop (AbortError) and for a model
 * that stopped being available (ModelNotReady).
 */
export async function runOne(LM, burst, episodes, nums, signal, prevEpisode = null, { answer = 'episode', cut = 'switch' } = {}) {
  const mode = answer; // the answer format; `parsed` below is the model's answer
  const listed = openEpisodesFor(episodes);
  const record = {
    index: burst.index,
    startT: burst.startT,
    endT: burst.endT,
    endReason: burst.endReason,
    lineCount: burst.events.length,
    lines: renderBurst(burst, nums, { compact: cut === 'groups' }),
    tabs: burst.tabs ? burst.tabs.length : null,
    subject: null,
    trimmed: 0,
    tokens: null,
    quota: null,
    createMs: null,
    ms: null,
    ok: false,
    code: null,
    error: '',
    raw: '',
    episode: null,
    note: '',
    mark: null,
  };

  // Checked before every create(): if the model was removed meanwhile,
  // create() would start a download.
  const { status } = await checkModel(LM);
  if (status !== 'available') throw new ModelNotReady(status);

  let session;
  const call = { index: burst.index, prompt: null, raw: null, answer: null, error: null, ms: null, tokens: null, trimmed: 0 };
  try {
    const t0 = performance.now();
    session = await LM.create({ ...MODEL_OPTIONS, initialPrompts: [{ role: 'system', content: systemFor(answer) }], signal });
    record.createMs = Math.round(performance.now() - t0);

    const fit = await fitPrompt(session, burst, listed, nums, prevEpisode, { answer, cut });
    Object.assign(record, { lines: fit.lines, trimmed: fit.trimmed, tokens: fit.tokens, quota: fit.quota });
    Object.assign(call, { prompt: fit.text, tokens: fit.tokens, trimmed: fit.trimmed });
    if (fit.tooLong) {
      Object.assign(record, { code: 'too-long', error: 'Still too long for the model after dropping lines.' });
      return record;
    }

    const t1 = performance.now();
    const raw = await session.prompt(fit.text, { responseConstraint: schemaFor(answer), signal });
    record.ms = Math.round(performance.now() - t1);

    const parsed = parseAnswer(raw, listed, { answer: mode });
    Object.assign(call, { raw: String(raw ?? ''), answer: parsed, ms: record.ms });
    if (!parsed.ok) {
      Object.assign(record, { code: parsed.code, error: parsed.error, raw: String(raw ?? '').slice(0, RAW_KEEP) });
      return record;
    }
    const ep = applyAnswer(episodes, burst, parsed);
    Object.assign(record, { ok: true, episode: ep.id, note: parsed.note, subject: parsed.subject ?? null });
    return record;
  } catch (e) {
    if (isAbort(e, signal)) {
      call.aborted = true;
      throw e;
    }
    Object.assign(record, { code: 'error', error: `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 140)}` });
    return record;
  } finally {
    if (!call.aborted) {
      if (!record.ok && !call.error) call.error = record.error || null;
      notifyCall(call);
    }
    try {
      session?.destroy();
    } catch {}
  }
}

/**
 * Runs every burst in order, from the first. `run` is the shared run object
 * (also read and marked by the page); each record is pushed onto run.bursts and
 * onBurst is awaited after each one so the page can save and draw it.
 */
export async function runAll({ LM, run, bursts, nums, signal, onBurst, events = null, writer = null }) {
  // Runs saved before the options existed used 'switch', 'episode' and one call.
  const options = { answer: run.settings?.answer ?? 'episode', cut: run.settings?.cut ?? 'switch' };
  const two = (run.settings?.note ?? 'one') === 'two' ? createTwoState({ LM, signal, events, writer }) : null;
  try {
    for (const burst of bursts) {
      if (signal?.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
      const before = run.bursts[run.bursts.length - 1];
      const prevEpisode = before?.ok ? before.episode : null; // none after a failed burst
      const record = two
        ? await runTwoBurst(two, burst, run.episodes, nums, prevEpisode, options)
        : await runOne(LM, burst, run.episodes, nums, signal, prevEpisode, options);
      // A look-back merge: earlier records of the merged episode now name the episode that absorbed it.
      for (const m of record.merged || []) for (const r of run.bursts) if (r.episode === m.from) r.episode = m.into;
      run.bursts.push(record);
      await onBurst?.(record);
    }
    run.state = 'done';
  } catch (e) {
    run.state = 'stopped';
    if (e instanceof ModelNotReady) run.stopReason = `The model stopped being available ("${e.message}").`;
    else if (isAbort(e, signal)) run.stopReason = 'You pressed Stop.';
    else run.stopReason = 'Stopped by an unexpected error.';
    if (!(e instanceof ModelNotReady) && !isAbort(e, signal)) console.warn('note test:', e);
  }
  closeTwoState(two);
  run.endedAt = Date.now();
  return run;
}
