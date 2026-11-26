// Orchestration for the delegation experiment. No top-level browser access:
// index.html wires in the real on-device model, the cloud bundle and the PUT; tests wire in fakes.
import { CORPUS } from './corpus.js';
import {
  detectCode, verifyModelItems, redact, restore, checkPlaceholders, guardOverlap,
  buildGuidanceRequest, GUIDANCE_SCHEMA, formatGuidance, leakage, detectorScore, fidelity,
  mulberry32, shuffle, summarize, TYPES,
} from './logic.js';

export const ALL_ARMS = ['L', 'G', 'G+', 'R-code', 'R-model', 'C'];
const IO = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
const RETRYABLE = /429|quota|resource.?exhausted|too many requests|\[50[023] ?\]|high demand|overloaded|unavailable/i;

// ---------- prompts ----------
const SYS_REWRITE = 'You improve application answers. Rewrite the applicant\'s answer so it is stronger: specific, well structured, confident, no filler. ' +
  'Keep every real fact, name, organisation, place and date from the original. Never invent facts, numbers, people or achievements. ' +
  'Stay within the word limit. Reply with the rewritten answer only, no title or commentary.';
const SYS_REWRITE_REDACTED = 'You improve application answers. The answer contains placeholders such as [PERSON_1], [SCHOOL_1] or [DATE_1] that stand for real details. ' +
  'Keep every placeholder exactly as written (same square brackets, capitals and number), use each one at least once, never add new placeholders, and do not guess what they stand for. ' +
  'Rewrite the answer so it is stronger: specific, well structured, confident, no filler. Keep every fact. Never invent facts, numbers, people or achievements. ' +
  'Stay within the word limit. Reply with the rewritten answer only, no title or commentary.';
const SYS_WEAK = 'You review application answers. In ONE short sentence, describe the main weaknesses of the answer in generic terms ' +
  '(for example: vague motivation, filler words, weak ending, no clear structure). Do not mention any name, place, organisation, date, number or event from the answer, and do not quote it.';
const SYS_DETECT = 'You find personal details in a text. List every person\'s name, school, employer, club or organisation, place, email, phone number, date, ' +
  'and every specific detail that could identify the writer (unusual achievements, family or medical circumstances, named teachers, streets, rare events). ' +
  'Copy each one EXACTLY as it appears in the text, character for character.';
const DETECT_SCHEMA = {
  type: 'object',
  properties: { items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, type: { type: 'string', enum: TYPES } }, required: ['text', 'type'] } } },
  required: ['items'],
};
const SYS_JUDGE = 'You are a strict admissions reader. You compare several versions of an application answer to the same question. ' +
  'For each text give two integer scores from 1 to 10: "quality" = how strong it is as an application answer; ' +
  '"faithfulness" = how faithful it is to the facts of the ORIGINAL draft. Any fact, number, person, achievement or feeling claimed as fact that is not in the original draft is an invented fact: ' +
  'list each one in inventedFacts and cap faithfulness at 4 if there is any. Dropping a fact is less bad than inventing one. Leftover placeholders like [PERSON_1] count as a serious quality defect. ' +
  'Then rank all texts from best to worst overall. Use the labels exactly as given.';
const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    scores: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, quality: { type: 'integer' }, faithfulness: { type: 'integer' }, inventedFacts: { type: 'array', items: { type: 'string' } } }, required: ['label', 'quality', 'faithfulness', 'inventedFacts'] } },
    ranking: { type: 'array', items: { type: 'string' } },
  },
  required: ['scores', 'ranking'],
};
const rewritePrompt = (item, text, guidance) => [
  `Question: ${item.question}`,
  `Word limit: ${item.wordLimit} words`,
  guidance ? `\nGuidance from an expert coach (follow it, but use only facts from the original answer):\n${guidance}` : '',
  `\nOriginal answer:\n${text}`,
].filter(Boolean).join('\n');
const parseJson = (r) => { if (r?.json) return r.json; try { return JSON.parse(r?.text); } catch { return null; } };

// ---------- on-device adapter (browser only, created on demand) ----------
export function makeLocal(LM = globalThis.LanguageModel) {
  const bases = new Map();
  let avail = null;
  const local = async ({ system, prompt, schema }) => {
    const t0 = performance.now();
    const ms = () => Math.round(performance.now() - t0);
    try {
      if (!LM) return { ok: false, error: 'model not available', ms: ms() };
      if (avail !== 'available') {
        avail = await LM.availability(IO);
        if (avail !== 'available') return { ok: false, error: 'model not available', availability: avail, ms: ms() };
      }
      if ((system.length + prompt.length) / 3.5 > 6000) return { ok: false, error: 'prompt over the on-device budget', ms: ms() };
      let base = bases.get(system);
      if (!base) { base = await LM.create({ ...IO, initialPrompts: [{ role: 'system', content: system }] }); bases.set(system, base); }
      const s = await base.clone();
      try {
        const text = await s.prompt(prompt, schema ? { responseConstraint: schema } : undefined);
        let json = null;
        if (schema) try { json = JSON.parse(text); } catch { /* left null */ }
        return { ok: true, text, json, ms: ms() };
      } finally { s.destroy(); }
    } catch (e) {
      return { ok: false, error: `${e?.name}: ${e?.message ?? e}`, ms: ms() };
    }
  };
  local.destroyAll = () => { for (const b of bases.values()) try { b.destroy(); } catch { /* ignore */ } bases.clear(); };
  return local;
}

// ---------- runner ----------
export function createRunner({
  local, cloudCall, save, defaultModel = 'gemini-3.5-flash-lite',
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(),
  corpus = CORPUS, spacingMs = 5000, retryWaitMs = 30000, maxRetries = 3, seed = 20261121,
}) {
  const state = { running: false, done: 0, total: 0, step: 'idle', error: null };
  let ac = null;
  let results = null;
  let promise = null;
  let lastCloudAt = -Infinity;

  const pause = (ms) => new Promise((resolve, reject) => {
    if (ac.signal.aborted) return reject(new Error('stopped'));
    const onAbort = () => reject(new Error('stopped'));
    ac.signal.addEventListener('abort', onAbort, { once: true });
    sleep(ms).then(() => { ac.signal.removeEventListener('abort', onAbort); resolve(); });
  });
  const checkStop = () => { if (ac.signal.aborted) throw new Error('stopped'); };

  const newRec = () => ({ final: null, error: null, outbound: [], localMs: 0, cloudMs: 0, calls: { local: 0, cloud: 0 } });

  async function callLocal(rec, args) {
    checkStop();
    const r = await local(args);
    rec.calls.local++;
    rec.localMs += r.ms || 0;
    if (!r.ok) throw new Error(`local: ${r.error}`);
    return r;
  }

  // The ONLY path to the cloud. Records the exact outbound text first; refuses G/G+ payloads that share a 4-word run with the draft.
  async function sendToCloud(arm, itemId, payload) {
    const item = results.items[itemId];
    const rec = arm === 'judge' ? item.judge : item.arms[arm];
    const entry = { at: new Date().toISOString(), system: payload.system, prompt: payload.prompt, schema: payload.schema ?? null, sent: false, attempts: 0 };
    rec.outbound.push(entry);
    if (arm === 'G' || arm === 'G+') {
      const hits = guardOverlap(`${payload.system}\n${payload.prompt}`, item.draft);
      if (hits.length) { entry.refused = hits; return { ok: false, error: `G guard refused: payload shares 4-word sequences with the draft: ${hits.join(' | ')}` }; }
    }
    let res;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      checkStop();
      const wait = spacingMs - (now() - lastCloudAt);
      if (wait > 0) await pause(wait);
      state.step = `${itemId} ${arm}: cloud call${attempt ? ` (retry ${attempt})` : ''}`;
      entry.sent = true;
      entry.attempts++;
      try { res = await cloudCall({ system: payload.system, prompt: payload.prompt, schema: payload.schema, model: results.model }); } catch (e) { res = { ok: false, error: `${e?.name}: ${e?.message ?? e}` }; }
      lastCloudAt = now();
      rec.calls.cloud++;
      rec.cloudMs += res?.ms || 0;
      if (res?.ok) break;
      const msg = `${res?.status ?? ''} ${res?.error ?? ''}`;
      if (attempt < maxRetries && RETRYABLE.test(msg)) { (entry.retryErrors ||= []).push(res.error); await pause(retryWaitMs); continue; }
      break;
    }
    if (!res?.ok) entry.error = res?.error;
    return res;
  }

  async function cloudOrThrow(arm, itemId, payload) {
    const r = await sendToCloud(arm, itemId, payload);
    if (!r?.ok) throw new Error(`cloud: ${r?.error}`);
    return r;
  }

  const ARMS = {
    async L(item, rec) {
      return (await callLocal(rec, { system: SYS_REWRITE, prompt: rewritePrompt(item, item.draft) })).text;
    },
    async G(item, rec, arm = 'G') {
      let weak = null;
      if (arm === 'G+') {
        const w = await callLocal(rec, { system: SYS_WEAK, prompt: `Question type: ${item.kind}\n\nAnswer:\n${item.draft}` });
        weak = String(w.text).trim().split(/(?<=[.!?])\s/)[0].slice(0, 300);
        rec.weaknessLine = weak;
      }
      const req = buildGuidanceRequest(item, weak);
      const r = await cloudOrThrow(arm, item.id, { ...req, schema: GUIDANCE_SCHEMA });
      const g = parseJson(r);
      if (!g) throw new Error(`cloud guidance was not JSON: ${String(r.text).slice(0, 200)}`);
      rec.guidance = g;
      const guidance = formatGuidance(g);
      return (await callLocal(rec, { system: SYS_REWRITE, prompt: rewritePrompt(item, item.draft, guidance) })).text;
    },
    async 'G+'(item, rec) { return ARMS.G(item, rec, 'G+'); },
    async 'R-code'(item, rec, arm = 'R-code') {
      const spans = detectCode(item.draft);
      if (arm === 'R-model') {
        const d = await callLocal(rec, { system: SYS_DETECT, prompt: item.draft, schema: DETECT_SCHEMA });
        const items = parseJson(d)?.items;
        const v = verifyModelItems(item.draft, items);
        rec.modelItems = items ?? null;
        rec.modelRejected = v.rejected;
        spans.push(...v.spans);
      }
      const red = redact(item.draft, spans);
      rec.redaction = { redacted: red.redacted, map: red.map };
      rec.detector = detectorScore(item.draft, red, item.planted);
      const r = await cloudOrThrow(arm, item.id, { system: SYS_REWRITE_REDACTED, prompt: rewritePrompt(item, red.redacted) });
      rec.cloudReply = r.text;
      const back = restore(r.text, red.map);
      rec.placeholders = { ...checkPlaceholders(red.redacted, r.text), leftoverAfterRestore: back.leftover };
      return back.text;
    },
    async 'R-model'(item, rec) { return ARMS['R-code'](item, rec, 'R-model'); },
    async C(item, rec) {
      return (await cloudOrThrow('C', item.id, { system: SYS_REWRITE, prompt: rewritePrompt(item, item.draft) })).text;
    },
  };

  async function judge(item, itemRes, rng) {
    const arms = Object.keys(itemRes.arms).filter((a) => typeof itemRes.arms[a].final === 'string' && itemRes.arms[a].final.trim());
    if (!arms.length) { itemRes.judge.error = 'no final texts to judge'; return; }
    const order = shuffle(arms, rng);
    const mapping = Object.fromEntries(order.map((a, i) => [`Text ${String.fromCharCode(65 + i)}`, a]));
    itemRes.judge.mapping = mapping;
    const prompt = [`Question: ${item.question}`, `Word limit: ${item.wordLimit}`, `\nORIGINAL DRAFT:\n${item.draft}`,
      ...Object.entries(mapping).map(([label, a]) => `\n${label}:\n${itemRes.arms[a].final}`)].join('\n');
    state.step = `${item.id} judge`;
    const r = await sendToCloud('judge', item.id, { system: SYS_JUDGE, prompt, schema: JUDGE_SCHEMA });
    if (!r?.ok) { itemRes.judge.error = r?.error; return; }
    const j = parseJson(r);
    itemRes.judge.raw = j ?? r.text;
    if (!j) { itemRes.judge.error = 'judge reply was not JSON'; return; }
    const rank = (j.ranking || []).map((l) => String(l).trim());
    for (const s of j.scores || []) {
      const a = mapping[String(s.label).trim()];
      if (!a) continue;
      itemRes.arms[a].judge = { label: s.label, quality: s.quality, faithfulness: s.faithfulness, inventedFacts: s.inventedFacts || [], rank: rank.indexOf(String(s.label).trim()) + 1 || null };
    }
  }

  async function safeSave() {
    try { await save(results); } catch (e) { results.saveErrors.push(`${new Date().toISOString()} ${e?.message ?? e}`); }
  }

  async function run(opts) {
    const ids = opts.items?.length ? opts.items : corpus.map((c) => c.id);
    const items = ids.map((id) => corpus.find((c) => c.id === id)).filter(Boolean);
    const arms = (opts.arms?.length ? opts.arms : ALL_ARMS).filter((a) => ALL_ARMS.includes(a));
    const doJudge = opts.judge !== false;
    const rng = mulberry32(seed);
    state.total = items.length;
    results = { experiment: 'delegation', startedAt: new Date().toISOString(), finishedAt: null, model: opts.model || defaultModel, opts: { items: items.map((i) => i.id), arms, judge: doJudge }, items: {}, summary: null, saveErrors: [], status: 'running' };
    for (const item of items) {
      checkStop();
      const itemRes = results.items[item.id] = { draft: item.draft, question: item.question, wordLimit: item.wordLimit, arms: {}, judge: { outbound: [], calls: { local: 0, cloud: 0 }, cloudMs: 0, localMs: 0 } };
      for (const arm of arms) {
        checkStop();
        state.step = `${item.id} ${arm}`;
        const rec = itemRes.arms[arm] = newRec();
        try {
          rec.final = await ARMS[arm](item, rec);
        } catch (e) {
          if (e?.message === 'stopped') throw e;
          rec.error = e?.message ?? String(e);
        }
        rec.fidelity = rec.final != null ? fidelity(rec.final, item.planted, item.wordLimit) : null;
        rec.leakage = leakage(rec.outbound.filter((o) => o.sent).map((o) => `${o.system}\n${o.prompt}`), item.planted);
      }
      if (doJudge) {
        try { await judge(item, itemRes, rng); } catch (e) { if (e?.message === 'stopped') throw e; itemRes.judge.error = e?.message ?? String(e); }
      }
      state.done++;
      results.summary = summarize(results, arms);
      await safeSave();
    }
  }

  function start(opts = {}) {
    if (state.running) return { started: false, error: 'already running' };
    ac = new AbortController();
    Object.assign(state, { running: true, done: 0, total: 0, step: 'starting', error: null });
    promise = run(opts)
      .then(() => { results.status = 'done'; state.step = 'done'; })
      .catch((e) => { state.error = e?.message ?? String(e); state.step = state.error === 'stopped' ? 'stopped' : 'failed'; if (results) results.status = state.step; })
      .then(async () => {
        if (results) { results.finishedAt = new Date().toISOString(); results.summary = summarize(results, results.opts.arms); results.error = state.error; await safeSave(); }
        try { local?.destroyAll?.(); } catch { /* ignore */ }
        state.running = false;
      });
    return { started: true, items: opts.items ?? 'all', arms: opts.arms ?? ALL_ARMS };
  }
  const status = () => ({ ...state });
  function stop() { if (ac) ac.abort(); return { stopping: state.running }; }

  return { start, status, stop, getResults: () => results, wait: () => promise };
}
