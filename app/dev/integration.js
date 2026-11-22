// Runs the real core (createCore, as core.js's boot does, with the in-memory
// store and the fake model) and the real panel (in the frame) on one
// stand-in bus, plus a stand-in service worker holding the log and pause.
import { createBus } from './bus.js';
import { createCore } from '../src/core.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeGenerate, fakeAvailability } from '../src/fake.js';
import { TICK_MS } from '../src/pipeline.js';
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

const sorted = [...SAMPLE_EVENTS].sort((a, b) => a.t - b.t);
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

const coreChrome = bus.endpoint('core');
const availability = fakeAvailability('available');
let delayMs = 300;
const fake = { generate: createFakeGenerate({ delayMs }) };
const core = createCore({
  generate: (req) => fake.generate(req),
  availability,
  store: createMemoryStore(),
  send: (msg) => coreChrome.runtime.sendMessage(msg),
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
core.start().then(() => log('core started'));
setInterval(() => core.tick().catch((e) => log(`tick failed: ${e}`)), 250); // ticks often; settling is decided by the simulated clock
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

$('replay').onclick = startReplay;
$('stop').onclick = () => (stopReplay(), log('replay stopped'));
$('all').onclick = loadAll;
$('model').onchange = (e) => (availability.set(e.target.value), log(`model availability now "${e.target.value}" (the panel's recheck, or the core's 30 s recheck, will notice)`));
$('delay').onchange = (e) => {
  delayMs = Number(e.target.value);
  fake.generate = createFakeGenerate({ delayMs });
};

setInterval(() => {
  const s = core.state();
  $('status').textContent =
    `sim ${new Date(now()).toLocaleTimeString()} · log ${sw.events.length} (line ${cursor}/${sorted.length})${sw.paused ? ' · PAUSED' : ''} · ` +
    `episodes ${s.memory.episodeCount} · bursts ${s.memory.burstCount} · model ${s.model.status} · queue ${s.work.busy ? s.work.doing : 'idle'} +${s.work.waiting}`;
}, 200);
