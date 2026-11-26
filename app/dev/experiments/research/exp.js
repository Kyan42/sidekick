// Orchestration for the background research experiment. No top-level browser
// access: index.html wires in the cloud bundle, Chrome's on-device model and
// the PUT; tests wire in fakes. One run at a time (cloud or device).
import { createCore } from '../../../src/core.js';
import { createMemoryStore } from '../../../src/store.js';
import { docsFromEpisodes } from '../../../src/agent.js';
import { leakage } from '../delegation/logic.js';
import { CORPUS, CLOUD_SUBJECTS, plantedList } from './corpus.js';
import {
  QUESTION_SYSTEM, QUESTION_SCHEMA, buildQuestionPrompt, checkQuestion, codeQuestion,
  RESEARCH_SYSTEM, RESEARCH_SCHEMA, buildResearchPrompt, parseReply,
  MATCH_SYSTEM, MATCH_SCHEMA, buildMatchPrompt, readMatch, ARMS,
  scoreMatches, scoreResearch, renderBrief,
} from './logic.js';

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const ALL_PLANTED = CORPUS.flatMap(plantedList);

// ---------- loading a task into a fresh real core ----------

/**
 * Loads a task's lines into a fresh core ("load all at once") and files every
 * burst. The simulated clock stays before the first line while the lines are
 * delivered (so no half-delivered burst looks settled), then jumps past the
 * end. Resolves { core, ms, error } once nothing is left to file, or with an
 * error after timeoutMs of wall-clock time.
 */
export async function loadTask(task, {
  generate, availability, timeoutMs = 180_000, now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), pollMs = 250, checkStop = () => {},
}) {
  const events = [...task.events].sort((a, b) => a.t - b.t);
  let simNow = events[0].t - 5_000;
  const send = async (msg) => {
    if (msg?.to !== 'sw') return undefined;
    if (msg.type === 'get-events') return { events: [] };
    if (msg.type === 'get-paused') return { paused: false };
    if (msg.type === 'set-paused') return { paused: !!msg.paused };
    return { ok: true };
  };
  const core = createCore({ generate, availability, store: createMemoryStore(), send, clock: () => simNow });
  const t0 = now();
  await core.start();
  for (const e of events) await core.handle({ to: 'core', type: 'event', event: { ...e } });
  simNow = events.at(-1).t + 120_000;
  // A tick resolves only when its filing loop ends, so it is raced against the
  // deadline and the stop switch; on giving up the core is paused, so it starts
  // no further burst on the shared model (a call already running finishes).
  const giveUp = async () => { await core.handle({ to: 'core', type: 'set-paused', paused: true }); };
  for (;;) {
    let ticked = false;
    const tick = core.tick().then(() => { ticked = true; }, () => { ticked = true; });
    while (!ticked) {
      try { checkStop(); } catch (e) { await giveUp(); throw e; }
      if (now() - t0 > timeoutMs) {
        await giveUp();
        return { core, ms: now() - t0, error: `filing not finished after ${Math.round(timeoutMs / 1000)} s` };
      }
      await Promise.race([tick, sleep(pollMs)]);
    }
    const w = core.model.work();
    if (!core.pipeline.nextBurst(simNow) && !w.busy && !w.waiting) return { core, ms: now() - t0, error: null };
    if (now() - t0 > timeoutMs) {
      await giveUp();
      return { core, ms: now() - t0, error: `filing not finished after ${Math.round(timeoutMs / 1000)} s` };
    }
    await sleep(pollMs);
  }
}

/** What step 1 and step 3 read from a loaded core. */
export function taskView(core) {
  const episodes = core.pipeline.episodes();
  const filed = core.pipeline.filed();
  const docs = docsFromEpisodes(episodes, filed);
  const doc = [...docs].sort((a, b) => (b.notes?.length ?? 0) - (a.notes?.length ?? 0))[0] ?? null;
  const notes = filed.filter((b) => b.ok && b.note).map((b) => b.note); // every episode, oldest first
  const uniq = (xs) => [...new Set(xs)];
  return {
    episodes: episodes.length,
    bursts: filed.length,
    failedBursts: filed.filter((b) => !b.ok).length,
    lateLinesMissed: core.pipeline.stats.lateLinesMissed,
    docs: docs.map((d) => ({ id: d.id, title: d.title, about: d.about, pages: d.pages, fields: d.fields, notes: d.notes })),
    doc,
    all: { notes, pages: uniq(docs.flatMap((d) => d.pages)), fields: uniq(docs.flatMap((d) => d.fields)) },
  };
}

// ---------- runner ----------

export function createRunner({
  cloudCall, save, availability, getGenerate, defaultModel = 'gemini-3.5-flash-lite',
  corpus = CORPUS, subjects = CLOUD_SUBJECTS, spacingMs = 4000, fileTimeoutMs = 180_000,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), pollMs = 250,
  sentLog = () => [],
}) {
  const state = { running: null, done: 0, total: 0, errors: 0, step: 'idle', error: null };
  const results = { cloud: null, device: null };
  let ac = null;
  let promise = null;

  const checkStop = () => { if (ac?.signal.aborted) throw new Error('stopped'); };
  const pause = (ms) => new Promise((resolve, reject) => {
    if (ac.signal.aborted) return reject(new Error('stopped'));
    const onAbort = () => reject(new Error('stopped'));
    ac.signal.addEventListener('abort', onAbort, { once: true });
    sleep(ms).then(() => { ac.signal.removeEventListener('abort', onAbort); resolve(); });
  });

  async function safeSave(name, data) {
    try { await save(name, data); } catch (e) { data.saveErrors.push(`${new Date().toISOString()} ${e?.message ?? e}`); }
  }

  function begin(kind, run, info) {
    if (state.running) return { started: false, error: `already running (${state.running})` };
    ac = new AbortController();
    Object.assign(state, { running: kind, done: 0, total: 0, errors: 0, step: 'starting', error: null });
    promise = run()
      .then(() => { results[kind].status = 'done'; state.step = 'done'; })
      .catch((e) => { state.error = e?.message ?? String(e); state.step = state.error === 'stopped' ? 'stopped' : 'failed'; if (results[kind]) results[kind].status = state.step; })
      .then(async () => {
        const r = results[kind];
        if (r) { r.finishedAt = new Date().toISOString(); r.error = state.error; finalize[kind](r); await safeSave(`research-${kind}`, r); }
        state.running = null;
      });
    return { started: true, ...info };
  }

  const finalize = {
    cloud(r) {
      r.summary = scoreResearch(r.rows);
      const out = sentLog().slice(r.sentFrom ?? 0).map((s) => `${s.system}\n${s.prompt}`);
      r.leak = leakage(out.length ? out : r.rows.map((x) => `${RESEARCH_SYSTEM}\n${x.prompt ?? ''}`), ALL_PLANTED);
    },
    device(r) {
      const rows = r.tasks.flatMap((t) => t.matches || []);
      const q = r.tasks.flatMap((t) => t.questions || []);
      r.summary = {
        tasks: r.tasks.length,
        loadErrors: r.tasks.filter((t) => t.load?.error).length,
        subjectInDoc: r.tasks.filter((t) => t.load?.subjectInDoc).length,
        episodes: Object.fromEntries(r.tasks.map((t) => [t.id, t.load?.episodes ?? null])),
        question: {
          n: q.length,
          errors: q.filter((x) => x.error).length,
          guardOk: q.filter((x) => x.check?.ok).length,
          kindMatch: q.filter((x) => x.kindMatch).length,
          subjectExact: q.filter((x) => x.subjectExact).length,
          subjectContains: q.filter((x) => x.subjectContains).length,
          leaked: q.filter((x) => x.leak?.leaked?.length).length,
        },
        match: Object.fromEntries(r.opts.arms.map((a) => [a, scoreMatches(rows.filter((x) => x.arm === a))])),
      };
    },
  };

  // ---------- exp.cloud ----------

  function cloud({ repeats = 3, search = false, model } = {}) {
    return begin('cloud', async () => {
      const r = results.cloud = {
        experiment: 'research-cloud', startedAt: new Date().toISOString(), finishedAt: null, status: 'running',
        model: model || defaultModel, opts: { repeats, search }, sentFrom: sentLog().length, rows: [], summary: null, leak: null, saveErrors: [],
      };
      state.total = subjects.length * repeats;
      let last = -Infinity;
      for (const s of subjects) {
        for (let rep = 1; rep <= repeats; rep++) {
          checkStop();
          const wait = spacingMs - (now() - last);
          if (wait > 0) await pause(wait);
          const question = codeQuestion(s.kind, s.subject);
          const prompt = buildResearchPrompt(question);
          state.step = `${s.subject} #${rep}`;
          let res;
          try { res = await cloudCall({ system: RESEARCH_SYSTEM, prompt, schema: RESEARCH_SCHEMA, model: r.model, search }); } catch (e) { res = { ok: false, error: `${e?.name}: ${e?.message ?? e}` }; }
          last = now();
          const j = res?.ok ? parseReply(res) : null;
          const row = {
            subject: s.subject, kind: s.kind, real: !!s.real, taskId: s.taskId ?? null, rep, question, prompt,
            known: j ? j.known ?? null : null, summary: j?.summary ?? null, items: Array.isArray(j?.items) ? j.items : (j ? [] : null),
            deadline: j?.deadline ?? null, caveats: j?.caveats ?? null,
            ms: res?.ms ?? null, error: res?.ok ? (j ? null : 'reply was not JSON') : (res?.error ?? 'failed'), status: res?.status ?? null,
            grounding: res?.grounding ?? null, raw: j ? undefined : (res?.text ?? null),
          };
          r.rows.push(row);
          if (row.error) state.errors++;
          state.done++;
          r.summary = scoreResearch(r.rows);
        }
        await safeSave('research-cloud', r);
      }
    }, { subjects: subjects.length, repeats, search });
  }

  // ---------- exp.device ----------

  async function device({ arms = ARMS, repeats = 3, tasks } = {}) {
    if (state.running) return { started: false, error: `already running (${state.running})` };
    let avail;
    try { avail = String(await availability()); } catch (e) { avail = `error: ${e?.message ?? e}`; }
    if (avail !== 'available') return { started: false, error: `the on-device model is "${avail}", not "available"; nothing was started` };
    const list = (tasks?.length ? tasks : corpus.map((t) => t.id)).map((id) => corpus.find((t) => t.id === id)).filter(Boolean);
    const useArms = arms.filter((a) => ARMS.includes(a));
    return begin('device', async () => {
      const r = results.device = {
        experiment: 'research-device', startedAt: new Date().toISOString(), finishedAt: null, status: 'running',
        opts: { arms: useArms, repeats, tasks: list.map((t) => t.id) }, tasks: [], summary: null, saveErrors: [],
      };
      state.total = list.reduce((n, t) => n + repeats + t.checklist.length * useArms.length * repeats, 0);
      const generate = await getGenerate(); // one for the whole run: the real one keeps at most 6 model objects
      for (const task of list) {
        checkStop();
        const tr = { id: task.id, kind: task.kind, subject: task.subject, load: null, view: null, questions: [], matches: [] };
        r.tasks.push(tr);
        state.step = `${task.id}: filing ${task.events.length} lines`;
        const loaded = await loadTask(task, { generate, availability, timeoutMs: fileTimeoutMs, now, sleep, pollMs, checkStop });
        const view = taskView(loaded.core);
        tr.load = { ms: loaded.ms, error: loaded.error, episodes: view.episodes, bursts: view.bursts, failedBursts: view.failedBursts, lateLinesMissed: view.lateLinesMissed, notes: view.all.notes.length };
        tr.view = { docs: view.docs, chosenDoc: view.doc?.id ?? null, notes: view.all.notes, pages: view.all.pages, fields: view.all.fields };
        // Whether step 1 could find the subject at all: if filing split the task and the chosen episode lacks the title, the guard fails by construction.
        tr.load.subjectInDoc = !!view.doc && [view.doc.title, ...(view.doc.pages || [])].some((x) => norm(x).includes(norm(task.subject)));
        if (loaded.error || !view.doc) {
          tr.load.error ||= 'filing made no episode';
          state.errors++;
          state.done += repeats + task.checklist.length * useArms.length * repeats;
          await safeSave('research-device', r);
          continue;
        }
        const ask = (args) => loaded.core.model.ask({ ...args, priority: 'user' });
        const planted = plantedList(task);

        // (a) step 1
        for (let rep = 1; rep <= repeats; rep++) {
          checkStop();
          state.step = `${task.id}: question #${rep}`;
          const res = await ask({ system: QUESTION_SYSTEM, prompt: buildQuestionPrompt(view.doc), schema: QUESTION_SCHEMA });
          const out = res.ok ? res.json : null;
          const check = checkQuestion(out, view.doc);
          const sendable = check.ok ? codeQuestion(out.kind, out.subject) : null;
          const row = {
            rep, ms: res.ms ?? null, error: res.ok ? (out ? null : 'reply was not JSON') : res.error, output: out, raw: out ? undefined : (res.text ?? null),
            check, kindMatch: out?.kind === task.kind,
            subjectExact: norm(out?.subject) === norm(task.subject),
            subjectContains: !!norm(out?.subject) && (norm(out?.subject).includes(norm(task.subject)) || norm(task.subject).includes(norm(out?.subject))),
            codeQuestion: sendable,
            leak: leakage([out?.subject ?? '', out?.question ?? '', sendable ?? ''], planted),
          };
          if (row.error) state.errors++;
          tr.questions.push(row);
          state.done++;
        }

        // (b) step 3: every item, every arm, all notes of this core
        for (const it of task.checklist) {
          for (const arm of useArms) {
            for (let rep = 1; rep <= repeats; rep++) {
              checkStop();
              state.step = `${task.id}: ${it.id} ${arm} #${rep}`;
              const res = await ask({ system: MATCH_SYSTEM, prompt: buildMatchPrompt({ item: it, doc: view.all, arm }), schema: MATCH_SCHEMA });
              const m = res.ok ? readMatch(res.json, view.all.notes.length) : { status: 'invalid', note: null, valid: false };
              const row = {
                taskId: task.id, itemId: it.id, arm, rep, truth: it.truth, status: m.status, note: m.note,
                noteText: m.note ? view.all.notes[m.note - 1] : null, ms: res.ms ?? null,
                error: res.ok ? (m.valid ? null : `invalid reply: ${String(res.text).slice(0, 120)}`) : res.error,
              };
              if (row.error) state.errors++;
              tr.matches.push(row);
              state.done++;
            }
          }
        }
        finalize.device(r);
        await safeSave('research-device', r);
      }
    }, { tasks: list.map((t) => t.id), arms: useArms, repeats });
  }

  // ---------- exp.brief ----------

  /** The card's data for a task: research defaults to the last cloud reply for its subject, else the corpus checklist. */
  function briefData({ taskId, research, matches } = {}) {
    const task = corpus.find((t) => t.id === taskId) ?? corpus[0];
    let rs = research;
    let m = matches;
    if (!rs) {
      const row = (results.cloud?.rows || []).filter((x) => norm(x.subject) === norm(task.subject) && !x.error).at(-1);
      if (row) rs = { subject: row.subject, known: row.known, summary: row.summary, items: row.items, deadline: row.deadline, caveats: row.caveats, sources: row.grounding?.sources };
    }
    if (!rs) {
      rs = { summary: 'Checklist from the experiment corpus (no cloud reply yet).', items: task.checklist, deadline: '', caveats: '' };
      if (m === undefined) {
        // The most common status per item over the 'notes' arm, from the device run if there is one.
        const rows = (results.device?.tasks || []).find((t) => t.id === task.id)?.matches?.filter((x) => x.arm === 'notes' && x.status !== 'invalid') || [];
        if (rows.length) {
          m = {};
          for (const it of task.checklist) {
            const c = {};
            for (const x of rows.filter((y) => y.itemId === it.id)) c[x.status] = (c[x.status] || 0) + 1;
            const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
            if (best) m[it.id] = best[0];
          }
        }
      }
    }
    return { task, research: rs, matches: m ?? null };
  }
  const brief = (opts) => renderBrief(briefData(opts));

  const status = () => ({ ...state });
  function stop() { if (ac) ac.abort(); return { stopping: !!state.running }; }

  return { cloud, device, brief, briefData, status, stop, results: () => results, wait: () => promise };
}
