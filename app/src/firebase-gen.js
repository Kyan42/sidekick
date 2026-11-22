// The real model call: Firebase AI Logic, ONLY_ON_DEVICE (Chrome's Gemini
// Nano). Nothing is sent to any server. Imported only by core.js in the
// extension, never by tests. Callers must go through model.js, which checks
// availability right before each call: the SDK's on-device path would call
// LanguageModel.create() on a 'downloadable' model and start a download.
import { initializeApp, getApps } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { IO_OPTIONS } from './model.js';

export const MAX_MODELS = 6;

/**
 * Frees the on-device session a dropped model object holds. The SDK has no
 * public way to do this: its ChromeAdapter keeps the last session in an
 * internal `oldSession` field (destroyed only when the next session is made).
 * This reaches in, guarded, and does nothing if the SDK changes shape. Model
 * calls run one at a time through model.js's queue, and eviction happens when
 * a new call is about to start, so no call is using the dropped session.
 */
export function release(model) {
  const adapter = model?.chromeAdapter;
  const session = adapter?.oldSession;
  if (session && typeof session.destroy === 'function') {
    try {
      session.destroy();
    } catch {}
    adapter.oldSession = undefined;
  }
}

function sdkModelMaker() {
  // ONLY_ON_DEVICE never uses the network, so placeholder values are enough.
  const app = getApps()[0] ?? initializeApp({ apiKey: 'placeholder', projectId: 'placeholder', appId: 'placeholder' });
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  return (system, schema) =>
    getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: { ...IO_OPTIONS, initialPrompts: [{ role: 'system', content: system }] },
        promptOptions: schema ? { responseConstraint: schema } : {},
      },
    });
}

/** makeModel(system, schema) -> an SDK GenerativeModel; injectable for tests. */
export function createFirebaseGenerate({ makeModel = null, maxModels = MAX_MODELS } = {}) {
  const make = makeModel ?? sdkModelMaker();

  // The SDK fixes the system prompt and the schema per model object, so keep
  // one per pair. Each object holds a live on-device session after its first
  // call, and the agent's schema changes with the allowed actions, so only the
  // MAX_MODELS most recently used are kept.
  const models = new Map(); // key -> model, least recently used first
  function modelFor(system, schema) {
    const key = `${system}\u0000${JSON.stringify(schema ?? null)}`;
    let m = models.get(key);
    if (m) {
      models.delete(key); // move to the most recent end
    } else {
      m = make(system, schema);
    }
    models.set(key, m);
    while (models.size > maxModels) {
      const [oldKey, old] = models.entries().next().value;
      models.delete(oldKey);
      release(old);
    }
    return m;
  }

  const generate = async function generate({ system, prompt, schema }) {
    const result = await modelFor(system, schema).generateContent(prompt);
    return { text: result.response.text(), source: result.response.inferenceSource ?? 'on_device' };
  };
  generate.modelCount = () => models.size;
  return generate;
}
