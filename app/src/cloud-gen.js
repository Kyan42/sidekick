// The cloud call for background research: Firebase AI Logic with the Gemini
// Developer API backend. Imported only by core.js's boot() in the extension,
// never by tests (they inject fake.js's createFakeCloud). The research engine
// (research.js) is the only caller, through its one send path; what is sent is
// built here from the question alone by research.js's cloudRequest().
//
// The Firebase config comes from the extension's own packaged file,
// firebase-config.json (copied in by build.mjs when app/firebase-config.json
// exists). No file means not configured: createCloudResearch() resolves null
// and nothing can be sent.
//
// App Check: when the file also holds "appCheckDebugToken" (a debug token
// registered in the Firebase console), App Check is initialised before the
// first call and every request carries its token. An extension page may not
// load the remote reCAPTCHA script, so there is no production provider: without
// a debug token the calls go out with no App Check token, which only works
// while the project does not enforce it.
import { initializeApp, getApps } from 'firebase/app';
import { initializeAppCheck, CustomProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { cloudRequest, searchRequest, structureRequest, CLOUD_MODEL } from './research.js';

export { CLOUD_MODEL };

const APP_NAME = 'sidekick-cloud'; // a named app: firebase-gen.js owns the default one (placeholder config, on-device only)
const FIELDS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];

/** The project name never goes into stored or shown error text. */
export const stripProject = (s) => String(s ?? '').replace(/projects\/[^/\s]+/g, 'projects/PROJECT');

async function loadConfig() {
  try {
    const r = await fetch(chrome.runtime.getURL('firebase-config.json'), { cache: 'no-store' });
    if (!r.ok) return null;
    const c = await r.json();
    const cfg = {};
    for (const k of FIELDS) if (typeof c?.[k] === 'string' && c[k]) cfg[k] = c[k];
    if (!(cfg.apiKey && cfg.projectId && cfg.appId)) return null;
    const token = typeof c?.appCheckDebugToken === 'string' ? c.appCheckDebugToken.trim() : '';
    return { config: cfg, debugToken: token || null };
  } catch {
    return null;
  }
}

/**
 * App Check with a debug token, before getAI so the AI service picks it up.
 * In debug mode the SDK exchanges the debug token itself and never calls the
 * provider; a custom one avoids the remote reCAPTCHA script. A failure here
 * must not stop the cloud call: it then goes out without a token.
 */
function startAppCheck(app, debugToken) {
  try {
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
    initializeAppCheck(app, {
      provider: new CustomProvider({
        getToken: async () => {
          throw new Error('No production App Check provider in an extension page; a debug token is required.');
        },
      }),
      isTokenAutoRefreshEnabled: false,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * createCloudResearch() -> Promise of cloud({ question, search }) or null.
 * cloud(...) resolves (never rejects) to
 *   { ok: true, text, sources: [{ title, uri }], suggestionsHtml, ms, model }
 *   { ok: false, status, error, ms, model }
 */
export async function createCloudResearch() {
  const loaded = await loadConfig();
  if (!loaded) return null;
  const { config, debugToken } = loaded;
  let ai = null;
  const getAi = () => {
    if (ai) return ai;
    const existing = getApps().find((a) => a.name === APP_NAME);
    const app = existing ?? initializeApp(config, APP_NAME);
    if (!existing && debugToken) startAppCheck(app, debugToken);
    ai = getAI(app, { backend: new GoogleAIBackend() });
    return ai;
  };

  return async function cloud({ question, search = false }) {
    const t0 = performance.now();
    const ms = () => Math.round(performance.now() - t0);
    const structured = (req) =>
      getGenerativeModel(getAi(), {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: {
          model: CLOUD_MODEL,
          systemInstruction: req.system,
          generationConfig: { responseMimeType: 'application/json', responseSchema: req.schema },
        },
      }).generateContent(req.prompt);
    try {
      if (!search) {
        const res = await structured(cloudRequest(question, { search: false }));
        return { ok: true, text: res.response.text(), sources: [], suggestionsHtml: '', ms: ms(), model: CLOUD_MODEL };
      }
      // Two steps (see research.js searchRequest): search in plain words, then shape the answer.
      // A response schema together with the search tool came back with no sources when tried.
      const found = await getGenerativeModel(getAi(), {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: { model: CLOUD_MODEL, tools: [{ googleSearch: {} }] },
      }).generateContent(searchRequest(question).prompt);
      const g = found.response.candidates?.[0]?.groundingMetadata;
      const sources = (g?.groundingChunks || []).map((c) => ({ title: c?.web?.title ?? '', uri: c?.web?.uri ?? '' })).filter((x) => x.uri);
      const res = await structured(structureRequest(question, found.response.text()));
      return { ok: true, text: res.response.text(), sources, suggestionsHtml: g?.searchEntryPoint?.renderedContent ?? '', ms: ms(), model: CLOUD_MODEL };
    } catch (e) {
      const status = e?.customErrorData?.status ?? null;
      return { ok: false, status, error: stripProject(`${e?.name ?? 'Error'}: ${String(e?.message ?? e)}`).slice(0, 400), ms: ms(), model: CLOUD_MODEL };
    }
  };
}
