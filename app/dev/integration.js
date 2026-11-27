// Runs the real core (createCore, as core.js's boot does, with the in-memory
// store and the fake model) and the real panel (in the frame) on one
// stand-in bus, plus a stand-in service worker holding the log and pause.
import { createBus } from './bus.js';
import { createCore } from '../src/core.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeGenerate, fakeAvailability, createFakeCloud } from '../src/fake.js';
import { chromeAvailability } from '../src/model.js';
import { TICK_MS } from '../src/pipeline.js';
import { NUDGE_TICK_MS } from '../src/core.js';
import { SAMPLE_EVENTS } from '../../capture-test/extension/sample-log.js';

const $ = (id) => document.getElementById(id);
const logEl = $('log');
const lines = [];
function log(text) {
  lines.push(`${new Date().toLocaleTimeString()}  ${text}`);
  if (lines.length > 400) lines.shift();
  logEl.textContent = lines.join('\n');
  logEl.scrollTop = logEl.scrollHeight;
}
const brief = (m) => {
  const { to, type, ...rest } = m || {};
  let s = JSON.stringify(rest);
  if (s.length > 220) s = `${s.slice(0, 219)}…`;
  return `${to}:${type} ${s}`;
};

// ---------- the bus (must exist before the panel frame's script runs) ----------

const bus = createBus({
  log: ({ from, msg }) => {
    if (msg.type === 'event' || (msg.to === 'core' && msg.type === 'get-state')) return; // too many to show
    log(`${from} → ${brief(msg)}`);
  },
});
window.__sidekickBus = bus;
// The panel frame reads the bus as it loads, so it is loaded only now.
$('panel').src = 'integration-frame.html';

// ---------- simulated time ----------

let sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t); // what Replay plays: the sample, or the reminder script
const sim = { base: sorted[0].t - 5_000, realStart: performance.now(), speed: 60, frozenAt: sorted[0].t - 5_000, running: false };
const now = () => (sim.running ? sim.base + (performance.now() - sim.realStart) * sim.speed : sim.frozenAt);

// ---------- stand-in service worker ----------

const swChrome = bus.endpoint('sw');
const sw = { events: [], paused: false };
swChrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.to !== 'sw') return false;
  if (msg.type === 'get-events') sendResponse({ events: sw.events });
  else if (msg.type === 'clear-events') sendResponse((sw.events = [], { ok: true }));
  else if (msg.type === 'get-paused') sendResponse({ paused: sw.paused });
  else if (msg.type === 'set-paused') sendResponse({ paused: (sw.paused = !!msg.paused) });
  else sendResponse({ ok: false, error: 'unknown' });
  return false;
});
function swLog(event) {
  if (sw.paused) return false; // the real service worker logs nothing while paused
  const e = { ...event };
  sw.events.push(e);
  if (sw.events.length > 2000) sw.events.splice(0, sw.events.length - 2000);
  swChrome.runtime.sendMessage({ to: 'core', type: 'event', event: e });
  return true;
}

// ---------- the core ----------

// ?model=real swaps the fake model for the extension's own call (firebase-gen.js,
// Chrome's on-device model, bundled into real-gen.bundle.js by
// `node app/dev/bundle-real-gen.mjs`). It needs a Chrome that offers
// LanguageModel on localhost. Use speed 1: the model's latency is real, so a
// faster simulated clock would leave bursts unfiled when the script returns.
// window.__real keeps every model call (wall-clock ms, no text) and every
// agent step the core sends, for checking a run from outside the page.
const REAL = new URLSearchParams(location.search).get('model') === 'real';
const coreChrome = bus.endpoint('core');
const availability = REAL ? chromeAvailability : fakeAvailability('available');
let delayMs = 300;
const fake = { generate: createFakeGenerate({ delayMs }) };
const real = { calls: [], steps: [] };
if (REAL) {
  const { createFirebaseGenerate } = await import('./real-gen.bundle.js');
  const generate = createFirebaseGenerate();
  fake.generate = async (req) => {
    const t0 = performance.now();
    const call = { n: real.calls.length + 1, promptChars: String(req.prompt ?? '').length, schema: !!req.schema, ms: null, source: null, error: null };
    real.calls.push(call);
    try {
      const out = await generate(req);
      call.source = out?.source ?? null;
      return out;
    } catch (e) {
      call.error = `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 160)}`;
      throw e;
    } finally {
      call.ms = Math.round(performance.now() - t0);
    }
  };
  window.__real = real;
  $('speed').value = '1';
  for (const id of ['model', 'delay']) $(id).disabled = true;
  document.querySelector('p.note').textContent = 'The real core and the real panel on a stand-in message bus, with Chrome’s on-device model (the extension’s own call) and made-up lines. Nothing is stored and nothing is sent.';
}
// The research cloud call is always the fake here (made-up answers, no network), so cloud.configured is true.
const fakeCloud = createFakeCloud({ delayMs: 1200 });
// ?all shows every episode, hidden tasks included (as before the person's own task list). The real-model
// tools (the probes and the chat eval) work on memory filed without a task list, so they always do.
const core = createCore({
  showHidden: REAL || new URLSearchParams(location.search).has('all'),
  generate: (req) => fake.generate(req),
  cloud: (req) => {
    log(`fake cloud ← ${JSON.stringify(req)}`);
    return fakeCloud(req);
  },
  availability,
  store: createMemoryStore(),
  send: (msg) => {
    if (REAL && msg?.type === 'agent-step') real.steps.push({ at: Math.round(performance.now()), requestId: msg.requestId, step: msg.step });
    return coreChrome.runtime.sendMessage(msg);
  },
  clock: now,
});
coreChrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.to !== 'core') return false;
  const reply = core.handle(msg);
  if (!reply) return false;
  reply.then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});
window.__sidekickCore = core;
if (REAL) window.__probe = (await import('./catchup-probe.js')).createProbe({ core });
if (REAL) window.__eval = (await import('./chat-eval.js')).createChatEval({ core, clock: now });
if (REAL) window.__chat = (await import('./chat-probe.js')).createChatProbe({ core, clock: now }); // the chat and the step loop on the same memory
core.start().then(() => log('core started'));
setInterval(() => core.tick().catch((e) => log(`tick failed: ${e}`)), 250); // ticks often; settling is decided by the simulated clock
setInterval(() => core.nudgeTick(), NUDGE_TICK_MS); // as boot() does: a reminder's dwell and expiry
void TICK_MS;

// ---------- replay ----------

let cursor = 0;
let timer = null;
function startReplay() {
  stopReplay();
  sim.speed = Number($('speed').value);
  const from = cursor < sorted.length ? sorted[cursor].t - 1000 : sim.frozenAt;
  sim.base = Math.max(from, sim.frozenAt);
  sim.realStart = performance.now();
  sim.running = true;
  timer = setInterval(() => {
    const t = now();
    while (cursor < sorted.length && sorted[cursor].t <= t) swLog(sorted[cursor++]);
    if (cursor >= sorted.length && t > sorted.at(-1).t + 60_000) {
      stopReplay();
      log('replay finished (simulated clock stopped 60 s after the last line)');
    }
  }, 50);
  log(`replay at ${sim.speed}x from line ${cursor + 1} of ${sorted.length}`);
}
function stopReplay() {
  if (timer) clearInterval(timer);
  timer = null;
  sim.frozenAt = now();
  sim.running = false;
}
function loadAll() {
  stopReplay();
  while (cursor < sorted.length) swLog(sorted[cursor++]);
  sim.frozenAt = Math.max(sim.frozenAt, sorted.at(-1).t + 120_000);
  log(`loaded all ${sorted.length} lines; clock set past the end`);
  core.tick();
}

// ---------- a scripted return to an unfinished task (made-up lines) ----------

/**
 * Two bursts of work with typing on a notes page, a look at another page,
 * then back to the notes page after more than 30 s (the shortest away time,
 * set through set-nudge-options). With the fake model the bursts are filed,
 * the return raises a reminder, the panel shows the card, and Catch me up
 * sends an ask with its episodeId.
 */
function reminderScript(start) {
  const shed = { tabId: 901, title: 'Garden shed plan - Notes', url: 'notes.example.com/d/garden-shed' };
  const news = { tabId: 902, title: 'Weekend weather - Daily News', url: 'news.example.com/weekend' };
  let n = 0;
  const L = (sec, page, kind, text) => ({ id: `script-${start}-${++n}`, t: start + sec * 1000, ...page, kind, text, frame: '' });
  return [
    L(0, shed, 'tab', 'switched to this tab'),
    L(2, shed, 'page', 'read page: about 180 words, 4 form fields, headings: Garden shed plan'),
    L(8, shed, 'typed', 'typed "Six by four feet" into textbox: Size'),
    L(12, shed, 'click', 'clicked button: Save'),
    L(50, shed, 'typed', 'typed "Felt roof, one window" into textbox: Notes'),
    L(56, shed, 'click', 'clicked button: Save'),
    L(100, news, 'tab', 'switched to this tab'),
    L(102, news, 'page', 'read page: about 300 words, 0 form fields, headings: Weekend weather'),
    L(110, news, 'click', 'clicked link: Saturday'),
    L(200, shed, 'tab', 'switched to this tab'),
    L(210, shed, 'page', 'read page: about 180 words, 4 form fields, headings: Garden shed plan'),
  ];
}

$('script').onclick = async () => {
  stopReplay();
  await core.handle({ to: 'core', type: 'set-nudge-options', enabled: true, awayMs: 30_000 });
  sorted = reminderScript(Math.round(Math.max(now(), sw.events.at(-1)?.t ?? 0)) + 2_000);
  cursor = 0;
  log('reminder script loaded (away time set to 30 s): the reminder comes about 4 simulated seconds after the return at line 10');
  startReplay();
};

// ---------- a scripted leave from a task (made-up lines) ----------

/**
 * Work on an invented fellowship's pages (typing, two pages), then a switch to
 * a news site that stays in front. With leaveMs set to its shortest (10 s,
 * through set-research-options) the fellowship burst is filed, the leave is
 * considered, the fake model picks "application" and the subject, and the
 * offer appears in the real panel. Send goes to the fake cloud.
 */
function leaveScript(start) {
  const apply = { tabId: 911, title: 'Apply - Corvale Fellowship', url: 'corvale.example.org/apply' };
  const who = { tabId: 911, title: 'Who can apply | Corvale Fellowship', url: 'corvale.example.org/who' };
  const news = { tabId: 912, title: 'Harbour regatta - Daily News', url: 'news.example.com/regatta' };
  const search = { tabId: 911, title: 'how long should a fellowship personal statement be - Google Search', url: 'www.google.com/search' };
  let n = 0;
  const L = (sec, page, kind, text) => ({ id: `leave-${start}-${++n}`, t: start + sec * 1000, ...page, kind, text, frame: '' });
  return [
    L(0, apply, 'tab', 'switched to this tab'),
    L(2, apply, 'page', 'read page: about 400 words, 6 form fields, headings: Corvale Fellowship application form'),
    L(8, apply, 'typed', 'typed "Lia" into textbox: First name'),
    L(14, apply, 'typed', 'typed "A year of tide-mill restoration" into textbox: Project title'),
    L(20, apply, 'click', 'clicked button: Save draft'),
    // A web search made while doing the task: the open question the panel can offer to look up.
    L(22, { ...search, title: '' }, 'nav', 'went to www.google.com/search'),
    L(23, search, 'page', 'read page: about 900 words, 1 form fields, headings: Search Results'),
    L(25, search, 'click', 'clicked link: Personal statements: how long is too long?'),
    L(26, { ...who, title: '' }, 'nav', 'went to corvale.example.org/who'), // nav lines carry no title
    L(27, who, 'page', 'read page: about 250 words, 0 form fields, headings: Who can apply'),
    L(40, who, 'click', 'clicked link: Back to the form'),
    L(60, news, 'tab', 'switched to this tab'),
    L(62, news, 'page', 'read page: about 600 words, 0 form fields, headings: Harbour regatta'),
    L(75, news, 'click', 'clicked link: Results'),
    L(95, news, 'click', 'clicked link: Photos'),
  ];
}

$('leave').onclick = async () => {
  stopReplay();
  await core.handle({ to: 'core', type: 'set-research-options', enabled: true, leaveMs: 10_000 });
  sorted = leaveScript(Math.round(Math.max(now(), sw.events.at(-1)?.t ?? 0)) + 2_000);
  cursor = 0;
  log('leave script loaded (leaveMs set to 10 s): the offer comes once the fellowship work is filed and 10 simulated seconds have passed since line 9');
  startReplay();
};

$('replay').onclick = startReplay;
$('stop').onclick = () => (stopReplay(), log('replay stopped'));
$('all').onclick = loadAll;
$('model').onchange = (e) => REAL || (availability.set(e.target.value), log(`model availability now "${e.target.value}" (the panel's recheck, or the core's 30 s recheck, will notice)`));
$('delay').onchange = (e) => {
  if (REAL) return;
  delayMs = Number(e.target.value);
  fake.generate = createFakeGenerate({ delayMs });
};

setInterval(() => {
  const s = core.state();
  $('status').textContent =
    `sim ${new Date(now()).toLocaleTimeString()} · log ${sw.events.length} (line ${cursor}/${sorted.length})${sw.paused ? ' · PAUSED' : ''} · ` +
    `episodes ${s.memory.episodeCount} · bursts ${s.memory.burstCount} · model ${s.model.status} · queue ${s.work.busy ? s.work.doing : 'idle'} +${s.work.waiting} · ` +
    `cloud.configured ${s.cloud.configured} (fake) · research ${s.research.offer ? `offer: ${s.research.offer.subject}` : 'no offer'}, running ${s.research.running}`;
}, 200);
