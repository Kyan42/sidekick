// Cloud Gemini through Firebase AI Logic for the research experiment. Bundled
// to cloud-bundle.js (IIFE). Config is fetched at run time, never inlined.
// Every outbound call is kept in cloud.sent (system, prompt, options), so the
// exact text that left the machine can be checked afterwards.
//   cloud.call({ system, prompt, schema, model, search }) ->
//     { ok, text, json, ms, error, status, grounding, usage }
//   search: true adds Google Search grounding (tools: [{ googleSearch: {} }]).
// Rebuild from app/:
//   node_modules/.bin/esbuild dev/experiments/research/cloud-src.js --bundle --format=iife --minify --outfile=dev/experiments/research/cloud-bundle.js
import { initializeApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend } from 'firebase/ai';

export const CLOUD_MODEL = 'gemini-3.5-flash-lite';
let aiPromise = null;
const sent = [];

function getAi() {
  aiPromise ??= (async () => {
    const r = await fetch('/app/firebase-config.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(`config fetch failed: HTTP ${r.status}`);
    const c = await r.json();
    const cfg = { apiKey: c.apiKey, authDomain: c.authDomain, projectId: c.projectId, storageBucket: c.storageBucket, messagingSenderId: c.messagingSenderId, appId: c.appId };
    const app = initializeApp(cfg, 'research-experiment');
    return getAI(app, { backend: new GoogleAIBackend() });
  })().catch((e) => {
    aiPromise = null;
    throw e;
  });
  return aiPromise;
}

async function call({ system, prompt, schema, model, search = false }) {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const used = model || CLOUD_MODEL;
  sent.push({ t: Date.now(), model: used, search: !!search, schema: !!schema, system: system || '', prompt: String(prompt) });
  try {
    const ai = await getAi();
    const m = getGenerativeModel(ai, {
      model: used,
      ...(system ? { systemInstruction: system } : {}),
      ...(schema ? { generationConfig: { responseMimeType: 'application/json', responseSchema: schema } } : {}),
      ...(search ? { tools: [{ googleSearch: {} }] } : {}),
    });
    const res = await m.generateContent(prompt);
    const text = res.response.text();
    let json = null;
    if (schema) {
      try {
        json = JSON.parse(text);
      } catch {
        /* left null */
      }
    }
    const g = res.response.candidates?.[0]?.groundingMetadata;
    const grounding = g
      ? {
          queries: g.webSearchQueries || [],
          sources: (g.groundingChunks || []).map((c) => ({ title: c.web?.title ?? null, uri: c.web?.uri ?? null })),
          hasSuggestions: !!g.searchEntryPoint?.renderedContent,
        }
      : null;
    return { ok: true, text, json, ms: ms(), error: null, status: null, grounding, usage: res.response.usageMetadata ?? null };
  } catch (e) {
    const status = e?.customErrorData?.status ?? null;
    // Results files are kept in the repo: the project name in the request address is left out of them.
    return { ok: false, text: null, json: null, ms: ms(), status, error: `${e?.name ?? 'Error'}${status ? ` [${status}]` : ''}: ${String(e?.message ?? e).replace(/projects\/[^/\s]+/g, 'projects/PROJECT').slice(0, 600)}`, grounding: null, usage: null };
  }
}

globalThis.cloud = { call, CLOUD_MODEL, sent };
