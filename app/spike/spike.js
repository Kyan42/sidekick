// Spike: does everything the Note step and the agent loop need work through
// Firebase AI Logic's on-device path? Bundled and loaded on a localhost page.
import { initializeApp, getApps } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';

// ONLY_ON_DEVICE never uses the network, so placeholder values are enough.
const app = getApps()[0] ?? initializeApp({ apiKey: 'placeholder', projectId: 'placeholder', appId: 'placeholder' });
const ai = getAI(app, { backend: new GoogleAIBackend() });

const IO = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

// One SDK model per (system prompt, schema): the SDK fixes both when the model is made.
const models = new Map();
function modelFor(system, schema) {
  const key = system + '\u0000' + JSON.stringify(schema);
  if (!models.has(key)) {
    models.set(
      key,
      getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: {
          createOptions: { ...IO, initialPrompts: [{ role: 'system', content: system }] },
          promptOptions: { responseConstraint: schema },
        },
      }),
    );
  }
  return models.get(key);
}

export async function call({ system, prompt, schema }) {
  const t0 = performance.now();
  try {
    const result = await modelFor(system, schema).generateContent(prompt);
    const text = result.response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* left null */ }
    return { ok: true, ms: Math.round(performance.now() - t0), source: result.response.inferenceSource, text, json };
  } catch (e) {
    return { ok: false, ms: Math.round(performance.now() - t0), error: `${e?.name}: ${String(e?.message ?? e).slice(0, 300)}` };
  }
}

globalThis.spike = { call, modelCount: () => models.size };
