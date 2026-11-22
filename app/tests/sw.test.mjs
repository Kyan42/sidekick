// sw.js in Node with a stubbed chrome object: the log, forwarding to the core,
// the core's requests, pause, and the hidden page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8');
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

function stubChrome() {
  const local = {};
  const session = {};
  const listeners = { message: [] };
  const sent = [];
  const contexts = [];
  const area = (store) => ({
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]));
    },
    async set(obj) {
      Object.assign(store, structuredClone(obj));
    },
  });
  const ev = () => ({ addListener() {} });
  const chrome = {
    sidePanel: { setPanelBehavior: async () => {} },
    storage: { local: area(local), session: area(session) },
    runtime: {
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
      onStartup: ev(),
      onInstalled: ev(),
      getContexts: async () => contexts,
      sendMessage: async (msg) => {
        sent.push(msg);
      },
    },
    offscreen: {
      createDocument: async (o) => {
        contexts.push({ contextType: 'OFFSCREEN_DOCUMENT', url: o.url });
      },
    },
    tabs: { onCreated: ev(), onActivated: ev(), onUpdated: ev(), onRemoved: ev(), query: async () => [], get: async () => ({}) },
    windows: { onFocusChanged: ev(), WINDOW_ID_NONE: -1 },
    scripting: { executeScript: async () => [] },
  };
  /** Delivers a message to the service worker's listener; resolves with its reply (or undefined if it does not answer). */
  function deliver(msg, sender = {}) {
    return new Promise((resolve) => {
      let answered = false;
      const keep = listeners.message.map((fn) => fn(msg, sender, (r) => ((answered = true), resolve(r))));
      if (!keep.some((k) => k === true)) resolve(undefined);
      void answered;
    });
  }
  return { chrome, local, sent, contexts, deliver };
}

function loadSw() {
  const stub = stubChrome();
  new Function('chrome', SOURCE)(stub.chrome);
  return stub;
}

test('opens the hidden core page once at start', async () => {
  const s = loadSw();
  await settle();
  assert.equal(s.contexts.length, 1);
  assert.equal(s.contexts[0].url, 'offscreen.html');
});

test('a page line is logged, capped at 2000, and forwarded to the core', async () => {
  const s = loadSw();
  const tab = { id: 7, title: 'Sofas - Shop', url: 'https://shop.example/sofas?session=secret#a=b' };
  const r = await s.deliver({ type: 'capture-event', kind: 'click', text: 'clicked button: Compare', top: true }, { tab });
  assert.deepEqual(r, { ok: true });
  await settle();
  assert.equal(s.local.events.length, 1);
  const e = s.local.events[0];
  assert.equal(e.url, 'shop.example/sofas', 'no query string, no hash with values');
  assert.equal(e.tabId, 7);
  const fwd = s.sent.filter((m) => m.to === 'core');
  assert.equal(fwd.length, 1);
  assert.equal(fwd[0].type, 'event');
  assert.deepEqual(fwd[0].event, e);
  s.local.events = Array.from({ length: 2000 }, (_, i) => ({ id: `x${i}`, t: i }));
  await s.deliver({ type: 'capture-event', kind: 'click', text: 'clicked', top: true }, { tab });
  assert.equal(s.local.events.length, 2000);
  assert.equal(s.local.events[0].id, 'x1');
});

test("answers the core's get-events, clear-events, get-paused and set-paused; ignores other messages", async () => {
  const s = loadSw();
  const tab = { id: 1, title: 'T', url: 'https://a.example/' };
  await s.deliver({ type: 'capture-event', kind: 'click', text: 'x', top: true }, { tab });
  const got = await s.deliver({ to: 'sw', type: 'get-events' });
  assert.equal(got.events.length, 1);
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'get-paused' }), { paused: false });
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'set-paused', paused: true }), { paused: true });
  await s.deliver({ type: 'capture-event', kind: 'click', text: 'y', top: true }, { tab });
  assert.equal((await s.deliver({ to: 'sw', type: 'get-events' })).events.length, 1, 'nothing logged while paused');
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'get-paused' }), { paused: true });
  await s.deliver({ to: 'sw', type: 'set-paused', paused: false });
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'clear-events' }), { ok: true });
  assert.equal((await s.deliver({ to: 'sw', type: 'get-events' })).events.length, 0);
  // Messages for the core or the panel are not the service worker's to answer.
  assert.equal(await s.deliver({ to: 'core', type: 'get-state' }), undefined);
  assert.equal(await s.deliver({ to: 'panel', type: 'state' }), undefined);
  // A page cannot fake a line without a tab.
  assert.equal(await s.deliver({ type: 'capture-event', kind: 'click', text: 'z' }, {}), undefined);
});
