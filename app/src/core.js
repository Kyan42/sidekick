// The core: runs in the hidden (offscreen) page. The only place that calls the
// model and the only owner of memory. Implements every message in
// CONTRACT.md. createCore() has no chrome or Firebase dependency, so tests
// drive it with a fake; boot() at the bottom wires the real pieces in the
// extension.

import { createModel, languageModelAdapter, chromeAvailability } from './model.js';
import { createPipeline, TICK_MS } from './pipeline.js';
import { createAgent, docsFromEpisodes } from './agent.js';
import { createIdbStore } from './store.js';

const RECHECK_MS = 30_000; // how often to look at the model again while it is not ready

/**
 * createCore({ generate, availability, store, send, clock })
 *   send(msg) -> Promise: chrome.runtime.sendMessage (broadcasts to the panel and requests to the service worker)
 */
export function createCore({ generate, availability = chromeAvailability, store, send, clock = () => Date.now() }) {
  let paused = false;
  let started = false;
  let lastStateKey = null;
  let lastCheck = 0;
  const early = []; // events that arrive before start() has loaded the log

  const post = (msg) => {
    try {
      return Promise.resolve(send(msg)).catch(() => undefined);
    } catch {
      return Promise.resolve(undefined);
    }
  };

  // Call times are measured in real time, whatever clock the pipeline uses.
  const model = createModel({ generate, availability, onChange: () => pushState() });
  const LM = languageModelAdapter(model);
  const pipeline = createPipeline({
    LM,
    store,
    clock,
    isPaused: () => paused,
    onNote: (note) => post({ to: 'panel', type: 'note', note }),
    onChange: () => pushState(),
  });
  const agent = createAgent({
    ask: model.ask,
    memory: () => docsFromEpisodes(pipeline.episodes()),
    front: () => pipeline.front(),
    emit: (conversationId, step, requestId) => post({ to: 'panel', type: 'agent-step', conversationId, requestId, step }),
  });

  function state() {
    const events = pipeline.events();
    return {
      model: model.status(),
      capture: { paused, eventCount: events.length, lastEventT: events.length ? events[events.length - 1].t : null },
      memory: { episodeCount: pipeline.episodes().length, burstCount: pipeline.burstCount(), lastNote: pipeline.lastNote() },
      work: model.work(),
      cloud: { configured: false },
    };
  }

  function pushState() {
    if (!started) return;
    const s = state();
    const key = JSON.stringify(s);
    if (key === lastStateKey) return;
    lastStateKey = key;
    post({ to: 'panel', type: 'state', state: s });
  }

  async function checkModel() {
    lastCheck = clock();
    await model.check();
  }

  async function start() {
    const p = await post({ to: 'sw', type: 'get-paused' });
    paused = !!p?.paused;
    const r = await post({ to: 'sw', type: 'get-events' });
    await pipeline.start(Array.isArray(r?.events) ? r.events : []);
    for (const e of early.splice(0)) pipeline.addEvent(e);
    started = true;
    await checkModel();
    pushState();
    pipeline.tick();
  }

  /** The timer: file what has settled, and look at the model again now and then while it is not ready. */
  async function tick() {
    if (!started) return;
    if (model.raw() !== 'available' && clock() - lastCheck >= RECHECK_MS) await checkModel();
    await pipeline.tick();
  }

  /** Handles one message addressed to the core. Returns a promise of the reply, or undefined for messages it does not answer. */
  function handle(msg) {
    if (!msg || msg.to !== 'core') return undefined;
    switch (msg.type) {
      case 'event':
        if (!started) early.push(msg.event);
        else if (pipeline.addEvent(msg.event)) pipeline.tick();
        return Promise.resolve({ ok: true });
      case 'get-state':
        return Promise.resolve(state());
      case 'list-episodes':
        return Promise.resolve(pipeline.summaries());
      case 'get-episode':
        return Promise.resolve(pipeline.detail(msg.id));
      case 'ask': {
        // Answered at once; the agent starts after the reply has gone out.
        const id = String(msg.conversationId ?? '');
        const text = String(msg.text ?? '');
        const requestId = msg.requestId ?? null;
        setTimeout(() => agent.start(id, text, requestId), 0);
        return Promise.resolve({ ok: true });
      }
      case 'reply': {
        const id = String(msg.conversationId ?? '');
        if (!agent.waiting(id)) return Promise.resolve({ ok: true, ignored: true });
        const text = String(msg.text ?? '');
        setTimeout(() => agent.reply(id, text), 0); // the next model call starts after the reply has gone out
        return Promise.resolve({ ok: true });
      }
      case 'cancel':
        agent.cancel(String(msg.conversationId ?? ''));
        return Promise.resolve({ ok: true });
      case 'set-paused':
        return (async () => {
          const want = !!msg.paused;
          const r = await post({ to: 'sw', type: 'set-paused', paused: want });
          paused = typeof r?.paused === 'boolean' ? r.paused : want;
          pushState();
          if (!paused) pipeline.tick();
          return state();
        })();
      case 'clear-memory':
        return (async () => {
          await pipeline.clear();
          await post({ to: 'sw', type: 'clear-events' });
          early.length = 0;
          pushState();
          return state();
        })();
      case 'recheck-model':
        return (async () => {
          await checkModel();
          pushState();
          pipeline.tick();
          return state();
        })();
      default:
        return undefined;
    }
  }

  return { start, handle, tick, state, model, pipeline, agent };
}

// ---------- in the extension ----------

async function boot() {
  const { createFirebaseGenerate } = await import('./firebase-gen.js');
  const core = createCore({
    generate: createFirebaseGenerate(),
    availability: chromeAvailability,
    store: createIdbStore(),
    send: (msg) => chrome.runtime.sendMessage(msg),
  });
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.to !== 'core') return false;
    const reply = core.handle(msg);
    if (!reply) return false;
    reply.then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  });
  await core.start();
  setInterval(() => core.tick().catch((e) => console.warn('sidekick: tick failed', e)), TICK_MS);
}

if (typeof document !== 'undefined' && globalThis.chrome?.runtime?.id) {
  boot().catch((e) => console.error('sidekick: the core did not start', e));
}
