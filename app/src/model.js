// The only way the core reaches the model. Every call goes through one queue
// that runs a single call at a time (two overlapping calls on one Firebase
// model object cancel each other), with user requests ahead of background
// Note calls. Right before each call, inside its queue slot, the model's
// availability is checked; only an exact 'available' lets the call run. The
// SDK's ONLY_ON_DEVICE path calls LanguageModel.create() when the model is
// merely 'downloadable', which would start a download, so this check is what
// stops that.
//
// No Firebase import here: the real call (`generate`) is injected, see
// firebase-gen.js. Tests inject a fake.

import { ModelNotReady } from '../../capture-test/extension/note-session.js';

export { ModelNotReady };

/** The options every availability check and session uses (the same as the bench and the SDK's createOptions). */
export const IO_OPTIONS = Object.freeze({
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
});

const DETAIL = {
  available: 'The on-device model is ready.',
  downloadable: 'The on-device model is not downloaded yet. Nothing runs until it is.',
  downloading: 'The on-device model is downloading. Nothing runs until it has finished.',
  unavailable: 'This device or Chrome profile cannot run the on-device model.',
  missing: 'This Chrome does not offer the on-device model here (LanguageModel is not defined).',
};

/** Raw availability -> State.model. */
export function modelState(raw, error) {
  if (raw === 'checking') return { status: 'checking' };
  if (raw === 'available') return { status: 'ready', detail: DETAIL.available };
  if (raw === 'downloadable' || raw === 'downloading') return { status: raw, detail: DETAIL[raw] };
  if (raw === 'unavailable' || raw === 'missing') return { status: 'unavailable', detail: DETAIL[raw] };
  return { status: 'unavailable', detail: error ? `Could not check the model: ${error}` : `The model reports "${String(raw).slice(0, 30)}".` };
}

/** The default availability check: Chrome's LanguageModel in this page. */
export async function chromeAvailability(options = IO_OPTIONS) {
  const LM = globalThis.LanguageModel;
  if (!LM || typeof LM.availability !== 'function') return 'missing';
  return String(await LM.availability(options));
}

function parseJson(text) {
  try {
    return JSON.parse(String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  } catch {
    return null;
  }
}

/**
 * createModel({ generate, availability, onChange, clock })
 *   generate({ system, prompt, schema }) -> { text, source }   (throws on failure)
 *   availability() -> 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'missing'
 *   onChange() is called whenever status() or work() changes.
 */
export function createModel({ generate, availability = chromeAvailability, onChange = () => {}, clock = () => Date.now() } = {}) {
  if (typeof generate !== 'function') throw new Error('createModel needs a generate function');
  let raw = 'checking';
  let rawError = null;
  const queue = []; // { priority, job, resolve }
  let running = null; // the priority of the running call, or null
  let seq = 0;

  const changed = () => {
    try {
      onChange();
    } catch {}
  };

  async function check() {
    let next;
    let err = null;
    try {
      next = String(await availability());
    } catch (e) {
      next = 'error';
      err = String(e?.message || e).slice(0, 160);
    }
    if (next !== raw || err !== rawError) {
      raw = next;
      rawError = err;
      changed();
    }
    return raw;
  }

  function pump() {
    if (running || !queue.length) return;
    // User calls first, then background, each in arrival order.
    let i = queue.findIndex((q) => q.priority === 'user');
    if (i < 0) i = 0;
    const [item] = queue.splice(i, 1);
    running = item.priority;
    changed();
    item
      .job()
      .then(item.resolve, (e) => item.resolve({ ok: false, error: `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 200)}`, ms: 0 }))
      .finally(() => {
        running = null;
        changed();
        pump();
      });
  }

  /**
   * One model call. Resolves (never rejects) to
   * { ok, text, json, ms, source } or { ok: false, error, ms, notReady?, status? }.
   */
  function ask({ system, prompt, schema, priority = 'background' }) {
    const p = priority === 'user' ? 'user' : 'background';
    return new Promise((resolve) => {
      queue.push({
        priority: p,
        seq: ++seq,
        resolve,
        job: async () => {
          const status = await check();
          if (status !== 'available') {
            return { ok: false, notReady: true, status, error: `The model is not ready (${status}).`, ms: 0 };
          }
          const t0 = clock();
          try {
            const out = await generate({ system, prompt, schema });
            const text = String(out?.text ?? '');
            return { ok: true, text, json: parseJson(text), ms: Math.max(0, Math.round(clock() - t0)), source: out?.source ?? 'on_device' };
          } catch (e) {
            return { ok: false, error: `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 200)}`, ms: Math.max(0, Math.round(clock() - t0)) };
          }
        },
      });
      changed();
      pump();
    });
  }

  return {
    ask,
    check,
    /** The raw availability last seen ('checking' before the first check). */
    raw: () => raw,
    status: () => modelState(raw, rawError),
    work: () => ({ busy: running != null, doing: running === 'user' ? 'agent' : running === 'background' ? 'note' : null, waiting: queue.length }),
  };
}

// ---------- LanguageModel-shaped adapter, so note-two.js runs unchanged ----------

const CONTEXT_WINDOW = 9216; // what Chrome 158 reported for Gemini Nano (bench README)
const estimateTokens = (text) => Math.ceil(String(text ?? '').length / 3); // deliberately on the high side

/**
 * An object shaped like Chrome's LanguageModel whose sessions prompt through
 * `model.ask` with background priority. availability() returns the raw status
 * (note-session's checkModel compares it with 'available'). A call refused
 * because the model is not ready throws ModelNotReady, which stops the Note
 * step without filing. Sessions carry an estimated context window and a rough
 * token measure (characters / 3) so note-two trims over-long bursts; the
 * Firebase path offers no token counting on device.
 */
export function languageModelAdapter(model, { priority = 'background', estimate = true } = {}) {
  function session(system) {
    const s = {
      async prompt(text, { responseConstraint } = {}) {
        const r = await model.ask({ system, prompt: String(text), schema: responseConstraint, priority });
        if (!r.ok) {
          if (r.notReady) throw new ModelNotReady(r.status);
          const e = new Error(r.error || 'The model call failed.');
          e.name = 'ModelCallError';
          throw e;
        }
        return r.text;
      },
      async clone() {
        return session(system);
      },
      destroy() {},
    };
    if (estimate) {
      s.contextWindow = CONTEXT_WINDOW;
      s.contextUsage = estimateTokens(system);
      s.measureContextUsage = async (text) => estimateTokens(text);
    }
    return s;
  }
  return {
    async availability() {
      return model.check();
    },
    async create(options = {}) {
      const system = (options.initialPrompts || []).filter((p) => p.role === 'system' || !p.role).map((p) => p.content).join('\n');
      return session(system);
    },
  };
}
