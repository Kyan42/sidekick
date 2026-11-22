// Shared by the side panel, the hidden (offscreen) page and the service worker.
// Every measured call goes through the Firebase AI Logic SDK, because that is
// the only on-device path the hackathon counts.
import { initializeApp, getApps } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';

export { InferenceMode };

// ONLY_ON_DEVICE never touches the network or App Check (the SDK only checks
// that these three fields are non-empty), so a placeholder is enough until a
// real Firebase project exists.
export const PLACEHOLDER_CONFIG = {
  apiKey: 'placeholder',
  projectId: 'placeholder',
  appId: 'placeholder',
};

export const CLOUD_MODEL = 'gemini-3.5-flash-lite';

const TEXT_INPUTS = [{ type: 'text', languages: ['en'] }];
const IMAGE_INPUTS = [{ type: 'text', languages: ['en'] }, { type: 'image' }];
const TEXT_OUTPUTS = [{ type: 'text', languages: ['en'] }];

export const createOptions = (image = false) => ({
  expectedInputs: image ? IMAGE_INPUTS : TEXT_INPUTS,
  expectedOutputs: TEXT_OUTPUTS,
});

// The job the local model would do in the real product: read a short log of
// what the user has been doing and decide what a vague command refers to.
export const ROUTE_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: [
        'fill_remaining_rows',
        'close_tabs',
        'group_tabs',
        'reply_to_email',
        'navigate',
        'ask_user',
      ],
    },
    target_tab: { type: 'integer' },
    refers_to: { type: 'string' },
    sensitive: { type: 'boolean' },
    route: { type: 'string', enum: ['local', 'cloud'] },
  },
  required: ['action', 'target_tab', 'refers_to', 'sensitive', 'route'],
};
export const EXPECTED_ACTION = 'fill_remaining_rows';

// A second, much smaller job: answer with one word from a fixed list. Output
// length drives latency, so this is the shape an "instant" command would use.
export const PICK_SCHEMA = {
  type: 'string',
  enum: ['close_tabs', 'group_tabs', 'navigate', 'fill_form', 'ask_user'],
};
export const EXPECTED_PICK = 'close_tabs';

export function buildPickPrompt() {
  return [
    'Pick the action for the spoken command.',
    'OPEN TABS:',
    '1. Video - lo-fi mix (video.example/watch/1)',
    '2. Expense claim #4471 - Northwind travel portal (portal.northwind.example/expenses/4471)',
    '3. Video - keynote replay (video.example/watch/2)',
    '4. Inbox - "Receipts for Lisbon trip" (mail.example/inbox/18c2)',
    '5. Video - weeknight pasta (video.example/watch/3)',
    '',
    'COMMAND: "close the video tabs"',
  ].join('\n');
}

const TABS = [
  'Expense claim #4471 - Northwind travel portal (portal.northwind.example/expenses/4471) [active]',
  'Inbox - "Receipts for Lisbon trip" (mail.example/inbox/18c2)',
  'Lisbon offsite - itinerary (docs.example/d/itinerary)',
  'Flight confirmation XK2P9 (air.example/booking/XK2P9)',
  'Team calendar - November (calendar.example/month)',
  'Currency converter EUR to USD (rates.example/eur-usd)',
  'Expense policy 2026 (wiki.northwind.example/finance/policy)',
  'Project board - Q4 launch (board.example/q4)',
  'Search: per diem Portugal (search.example/?q=per+diem+portugal)',
  'Hotel Avenida - booking receipt (stay.example/receipt/88231)',
  'Chat - #travel-help (chat.example/c/travel-help)',
  'News - morning briefing (news.example/briefing)',
];

const FILLER = [
  'scrolled down on tab 3 (Lisbon offsite - itinerary)',
  'switched to tab 5 (Team calendar - November)',
  'clicked "Next week" on tab 5',
  'switched to tab 7 (Expense policy 2026)',
  'scrolled to section "Meals and incidentals" on tab 7',
  'selected text "receipts are required above 25 EUR" on tab 7',
  'switched to tab 9 (Search: per diem Portugal)',
  'clicked result "Per diem rates by country" on tab 9',
  'switched to tab 11 (Chat - #travel-help)',
  'typed a 14-word message on tab 11 and pressed Enter',
  'switched to tab 6 (Currency converter EUR to USD)',
  'typed "412" into "Amount" on tab 6',
  'switched to tab 8 (Project board - Q4 launch)',
  'dragged card "Launch checklist" to column "In review" on tab 8',
  'switched to tab 12 (News - morning briefing)',
  'scrolled down on tab 12',
];

const PATTERN = [
  'switched to tab 2 (Inbox - "Receipts for Lisbon trip")',
  'copied "Hotel Avenida, 412.00 EUR, 3 Nov"',
  'switched to tab 1 (Expense claim #4471)',
  'typed "Hotel Avenida" into "Vendor" (row 1)',
  'typed "412.00" into "Amount" (row 1)',
  'typed "2026-11-03" into "Date" (row 1)',
  'switched to tab 2',
  'copied "Taxi Aeroporto, 23.50 EUR, 3 Nov"',
  'switched to tab 1',
  'typed "Taxi Aeroporto" into "Vendor" (row 2)',
  'typed "23.50" into "Amount" (row 2)',
  'typed "2026-11-03" into "Date" (row 2)',
  'clicked empty row 3 on tab 1; the email on tab 2 lists 6 more receipts not yet entered',
];

const clock = (i) => {
  const s = 11 * 3600 + 40 * 60 + i * 7;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
};

// 'short' is about 350 tokens, 'realistic' about 2,000 (a few minutes of activity).
export function buildPrompt(size = 'short') {
  const fillerCount = size === 'realistic' ? 96 : 0;
  const tabCount = size === 'realistic' ? TABS.length : 3;
  const lines = [];
  for (let i = 0; i < fillerCount; i++) lines.push(FILLER[i % FILLER.length]);
  lines.push(...PATTERN);
  return [
    'You route spoken commands for a browser assistant. From the open tabs and the recent activity log, work out what the command refers to and choose one action.',
    '- action: what to do.',
    '- target_tab: number of the tab to act on.',
    '- refers_to: under 12 words, what the vague words in the command point at.',
    '- sensitive: true if the context needed contains personal or financial data.',
    '- route: "local" for a single simple step, "cloud" if it needs multi-step planning.',
    '',
    'OPEN TABS:',
    ...TABS.slice(0, tabCount).map((t, i) => `${i + 1}. ${t}`),
    '',
    'RECENT ACTIVITY (oldest first):',
    ...lines.map((l, i) => `${clock(i)} ${l}`),
    '',
    'COMMAND: "do the rest"',
  ].join('\n');
}

export function fmtErr(e) {
  const name = e?.name || 'Error';
  const message = String(e?.message ?? e).slice(0, 500);
  return { ok: false, error: `${name}: ${message}`, code: e?.code };
}

export function initAi(config = PLACEHOLDER_CONFIG, beforeGetAi) {
  const app = getApps()[0] ?? initializeApp(config);
  // App Check has to be initialised before getAI() for the SDK to pick it up.
  const extra = beforeGetAi ? beforeGetAi(app) : undefined;
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  return { app, ai, extra };
}

// One model instance per (mode, image) so the SDK keeps its previous session
// alive between calls, which is what stops Chrome unloading the model.
const models = new Map();
export function getModel(ai, mode, image = false, task = 'route') {
  const key = `${mode}|${image}|${task}`;
  const schema = task === 'pick' ? PICK_SCHEMA : ROUTE_SCHEMA;
  if (!models.has(key)) {
    models.set(
      key,
      getGenerativeModel(ai, {
        mode,
        inCloudParams: {
          model: CLOUD_MODEL,
          generationConfig: {
            responseMimeType: task === 'pick' ? 'text/x.enum' : 'application/json',
            responseSchema: schema,
          },
        },
        onDeviceParams: {
          createOptions: createOptions(image),
          promptOptions: { responseConstraint: schema },
        },
      }),
    );
  }
  return models.get(key);
}

// A single call through the Firebase SDK.
export async function runSdk(
  ai,
  { mode = InferenceMode.ONLY_ON_DEVICE, size = 'short', image = null, task = 'route' } = {},
) {
  try {
    const model = getModel(ai, mode, !!image, task);
    const prompt = task === 'pick' ? buildPickPrompt() : buildPrompt(size);
    const request = image
      ? [
          'A screenshot of the active tab is attached.\n\n' + prompt,
          { inlineData: { data: image.base64, mimeType: image.mimeType } },
        ]
      : prompt;
    const t0 = performance.now();
    const result = await model.generateContent(request);
    const ms = Math.round(performance.now() - t0);
    const text = result.response.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* not valid JSON */
    }
    if (task === 'pick') {
      // The local model returns the word as a JSON string; the cloud returns it bare.
      const word = typeof parsed === 'string' ? parsed : text.trim();
      return {
        ok: true,
        ms,
        source: result.response.inferenceSource,
        valid: PICK_SCHEMA.enum.includes(word),
        correct: word === EXPECTED_PICK,
        action: word,
      };
    }
    return {
      ok: true,
      ms,
      source: result.response.inferenceSource,
      valid: !!parsed,
      correct: parsed?.action === EXPECTED_ACTION,
      action: parsed?.action,
      refersTo: parsed?.refers_to,
      route: parsed?.route,
    };
  } catch (e) {
    return fmtErr(e);
  }
}

// Control only: the same short prompt straight to Chrome's Prompt API, with
// session creation and the prompt timed separately.
export async function runRaw(size = 'short') {
  const LM = globalThis.LanguageModel;
  if (!LM) return { ok: false, error: 'LanguageModel is not defined in this context' };
  try {
    const t0 = performance.now();
    const session = await LM.create(createOptions(false));
    const t1 = performance.now();
    const text = await session.prompt(buildPrompt(size), { responseConstraint: ROUTE_SCHEMA });
    const t2 = performance.now();
    session.destroy();
    let valid = false;
    try {
      JSON.parse(text);
      valid = true;
    } catch {
      /* not valid JSON */
    }
    return { ok: true, createMs: Math.round(t1 - t0), promptMs: Math.round(t2 - t1), valid };
  } catch (e) {
    return fmtErr(e);
  }
}

// Is the Prompt API exposed here, and is the model ready? Runs nothing.
export async function probeEnv() {
  const LM = globalThis.LanguageModel;
  const out = { exposed: !!LM };
  if (!LM) return out;
  try {
    out.availabilityText = await LM.availability(createOptions(false));
  } catch (e) {
    out.availabilityText = 'error';
    out.availabilityTextError = fmtErr(e).error;
  }
  try {
    out.availabilityImage = await LM.availability(createOptions(true));
  } catch (e) {
    out.availabilityImage = 'error';
    out.availabilityImageError = fmtErr(e).error;
  }
  return out;
}

// Probe, then try one call with no user click in this context. Only attempted
// when the model is already downloaded, so it can never start a download.
export async function probeAndCall(ai) {
  const env = await probeEnv();
  if (env.exposed && env.availabilityText === 'available') {
    env.noClick = await runSdk(ai, { size: 'short' });
  } else {
    env.noClick = { ok: false, skipped: true, error: env.exposed ? `model is "${env.availabilityText}"` : 'not exposed' };
  }
  return env;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function summarize(runs) {
  const ok = runs.filter((r) => r.ok);
  const ms = ok.map((r) => r.ms);
  return {
    n: runs.length,
    ok: ok.length,
    valid: ok.filter((r) => r.valid).length,
    correct: ok.filter((r) => r.correct).length,
    firstMs: runs[0]?.ok ? runs[0].ms : null,
    warmMedianMs: median(ms.slice(1)),
    maxMs: ms.length ? Math.max(...ms) : null,
    allMs: ms,
    sources: [...new Set(ok.map((r) => r.source))],
    errors: [...new Set(runs.filter((r) => !r.ok).map((r) => r.error))],
    sample: ok[0] ? { action: ok[0].action, refersTo: ok[0].refersTo, route: ok[0].route } : null,
  };
}

// Run a fixed-interval loop and report each tick. Used by the side panel and
// the hidden page so the two are measured the same way.
export async function runLoop(ai, { intervalMs, durationMs, extra = () => ({}), onTick }) {
  const end = Date.now() + durationMs;
  let i = 0;
  while (Date.now() < end) {
    const at = Date.now();
    const r = await runSdk(ai, { size: 'short' });
    await onTick({ i: i++, at, ok: r.ok, ms: r.ms, valid: r.valid, error: r.error, ...extra() });
    const wait = intervalMs - (Date.now() - at);
    if (wait > 0) await sleep(wait);
  }
}

export function summarizeLoop(loop) {
  if (!loop?.ticks?.length) return null;
  const t = loop.ticks;
  const group = (rows) => ({
    n: rows.length,
    ok: rows.filter((r) => r.ok).length,
    medianMs: median(rows.filter((r) => r.ok).map((r) => r.ms)),
  });
  const gaps = t.slice(1).map((r, i) => r.at - t[i].at);
  return {
    intervalMs: loop.intervalMs,
    durationMs: loop.durationMs,
    done: !!loop.done,
    ...group(t),
    visible: group(t.filter((r) => r.visibility === 'visible')),
    hidden: group(t.filter((r) => r.visibility && r.visibility !== 'visible')),
    panelOpen: 'panelOpen' in t[0] ? group(t.filter((r) => r.panelOpen)) : undefined,
    panelClosed: 'panelOpen' in t[0] ? group(t.filter((r) => !r.panelOpen)) : undefined,
    // Gaps well above the interval mean Chrome throttled the timer.
    maxGapMs: gaps.length ? Math.max(...gaps) : null,
    lastGapsMs: gaps.slice(-5),
    errors: [...new Set(t.filter((r) => !r.ok).map((r) => r.error))],
  };
}
