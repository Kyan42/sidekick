// What every model call shares: the options, the availability check, input
// measuring and the observers of calls. No DOM or chrome dependencies.
//
// Safety: create() is only ever called right after availability() returned
// exactly 'available', with the same expected inputs and outputs, so this
// code cannot start a model download.

export const MODEL_OPTIONS = Object.freeze({
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
});

export const QUOTA_SHARE = 0.8; // trim the prompt if it would use more than this share of the input quota

const STATUS_WORDS = {
  available: 'The on-device model is ready.',
  downloadable: 'The on-device model is not downloaded yet. This page will not start the download, so nothing was run.',
  downloading: 'The on-device model is still downloading. Try again when it has finished.',
  unavailable: 'This device or Chrome profile cannot run the on-device model.',
};

/** Checks the model without running it. Returns { status, words }. */
export async function checkModel(LM) {
  if (!LM || typeof LM.availability !== 'function') {
    return { status: 'missing', words: 'This Chrome does not offer the Prompt API on this page (LanguageModel is not defined).' };
  }
  try {
    const status = await LM.availability(MODEL_OPTIONS);
    return { status: String(status), words: STATUS_WORDS[status] ?? `The model reports "${String(status).slice(0, 30)}", so nothing was run.` };
  } catch (e) {
    return { status: 'error', words: `Could not check the model: ${String(e?.message || e).slice(0, 160)}` };
  }
}

export class ModelNotReady extends Error {}

export const isAbort = (e, signal) => signal?.aborted || e?.name === 'AbortError';

// The names have changed across Chrome versions: Chrome 156 has contextWindow,
// contextUsage and measureContextUsage(); earlier versions inputQuota,
// inputUsage and measureInputUsage(); older ones maxTokens, tokensLeft and
// countPromptTokens().
export function usageTools(session, schema) {
  const quota = Number(session.contextWindow ?? session.inputQuota ?? session.maxTokens);
  // What the session already holds (the system instruction).
  let base = Number(session.contextUsage ?? session.inputUsage);
  if (!Number.isFinite(base) && Number.isFinite(Number(session.maxTokens)) && Number.isFinite(Number(session.tokensLeft))) {
    base = Number(session.maxTokens) - Number(session.tokensLeft);
  }
  let measure = null;
  if (typeof session.measureContextUsage === 'function') {
    measure = async (text) => {
      try {
        return await session.measureContextUsage(text, { responseConstraint: schema });
      } catch {
        return await session.measureContextUsage(text);
      }
    };
  } else if (typeof session.measureInputUsage === 'function') {
    measure = async (text) => {
      try {
        return await session.measureInputUsage(text, { responseConstraint: schema });
      } catch {
        return await session.measureInputUsage(text);
      }
    };
  } else if (typeof session.countPromptTokens === 'function') {
    measure = (text) => session.countPromptTokens(text);
  }
  return { quota: Number.isFinite(quota) && quota > 0 ? quota : null, base: Number.isFinite(base) ? base : 0, measure };
}


// Observers of every model call: (call) => void, where call is
// { index, prompt, raw, answer, error, ms, tokens, trimmed }. Normal runs keep
// only the burst records; a tool that needs the exact prompt and raw answer of
// each call (dev/run.js) subscribes here instead of the run storing them.
const callObservers = new Set();
export function onModelCall(fn) {
  callObservers.add(fn);
  return () => callObservers.delete(fn);
}
export function notifyCall(call) {
  for (const fn of callObservers) {
    try {
      fn(call);
    } catch (e) {
      console.warn('note test: call observer failed', e);
    }
  }
}
