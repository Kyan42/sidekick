// Cloud-only Gemini through Firebase AI Logic. Bundled to cloud-bundle.js (IIFE).
// Config is fetched at run time; it is never inlined into the bundle. No App Check, no on-device mode.
import { initializeApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend } from 'firebase/ai';

export const CLOUD_MODEL = 'gemini-3.5-flash-lite';
let aiPromise = null;

function getAi() {
  aiPromise ??= (async () => {
    const r = await fetch('/app/firebase-config.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(`config fetch failed: HTTP ${r.status}`);
    const c = await r.json();
    const cfg = { apiKey: c.apiKey, authDomain: c.authDomain, projectId: c.projectId, storageBucket: c.storageBucket, messagingSenderId: c.messagingSenderId, appId: c.appId };
    const app = initializeApp(cfg, 'delegation-experiment');
    return getAI(app, { backend: new GoogleAIBackend() });
  })().catch((e) => { aiPromise = null; throw e; });
  return aiPromise;
}

async function call({ system, prompt, schema, model }) {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  try {
    const ai = await getAi();
    const m = getGenerativeModel(ai, {
      model: model || CLOUD_MODEL,
      ...(system ? { systemInstruction: system } : {}),
      ...(schema ? { generationConfig: { responseMimeType: 'application/json', responseSchema: schema } } : {}),
    });
    const res = await m.generateContent(prompt);
    const text = res.response.text();
    let json = null;
    if (schema) try { json = JSON.parse(text); } catch { /* left null */ }
    return { ok: true, text, json, ms: ms(), error: null };
  } catch (e) {
    const status = e?.customErrorData?.status ?? null;
    return { ok: false, text: null, json: null, ms: ms(), status, error: `${e?.name ?? 'Error'}${status ? ` [${status}]` : ''}: ${e?.message ?? e}` };
  }
}

globalThis.cloud = { call, CLOUD_MODEL };
