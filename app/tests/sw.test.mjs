// sw.js in Node with a stubbed chrome object: the log, forwarding to the core,
// the core's requests, pause, and the hidden page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8');
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

function stubChrome(session = {}) {
  const local = {};
  const listeners = { message: [], updated: [], removed: [], startup: [], installed: [], idle: [] };
  const idleCalls = [];
  const sent = [];
  const badge = { text: [], colors: [] };
  const contexts = [];
  const area = (store) => ({
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]));
    },
    async set(obj) {
      Object.assign(store, structuredClone(obj));
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
    },
  });
  const ev = () => ({ addListener() {} });
  const chrome = {
    sidePanel: { setPanelBehavior: async () => {} },
    storage: { local: area(local), session: area(session) },
    runtime: {
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
      onStartup: { addListener: (fn) => listeners.startup.push(fn) },
      onInstalled: { addListener: (fn) => listeners.installed.push(fn) },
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
    tabs: {
      onCreated: ev(),
      onActivated: ev(),
      onUpdated: { addListener: (fn) => listeners.updated.push(fn) },
      onRemoved: { addListener: (fn) => listeners.removed.push(fn) },
      query: async () => [], get: async () => ({}) },
    windows: { onFocusChanged: ev(), WINDOW_ID_NONE: -1 },
    idle: {
      setDetectionInterval: (s) => idleCalls.push(s),
      onStateChanged: { addListener: (fn) => listeners.idle.push(fn) },
    },
    scripting: { executeScript: async () => [] },
    action: {
      setBadgeText: async ({ text }) => {
        badge.text.push(text);
      },
      setBadgeBackgroundColor: async ({ color }) => {
        badge.colors.push(color);
      },
    },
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
  const navigate = (tabId, url) => listeners.updated.forEach((fn) => fn(tabId, { url }, {}));
  const close = (tabId) => listeners.removed.forEach((fn) => fn(tabId, {}));
  const fire = (name) => listeners[name].forEach((fn) => fn());
  const idleState = (state) => listeners.idle.forEach((fn) => fn(state));
  return { chrome, local, session, sent, contexts, deliver, navigate, close, badge, fire, idleCalls, idleState };
}

function loadSw(session) {
  const stub = stubChrome(session);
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

// The digest is async (crypto.subtle), so wait on real time, not just ticks.
const settleLong = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await settle();
  }
};
const navLines = (s) => (s.local.events || []).filter((e) => e.kind === 'nav').map((e) => `${e.tabId} ${e.text}`);

test('a change of hash alone to the same short address is not logged again', async () => {
  const s = loadSw();
  const deck = 'https://docs.google.com/presentation/d/abc123/edit';
  s.navigate(3, deck);
  for (let i = 0; i < 20; i++) s.navigate(3, `${deck}#slide=id.p${i}`);
  await settleLong();
  assert.deepEqual(navLines(s), ['3 went to docs.google.com/presentation/d/abc123/edit']);
  // Another tab on the same address has its own memory.
  s.navigate(4, `${deck}#slide=id.p9`);
  await settleLong();
  assert.equal(navLines(s).length, 2);
});

test("Gmail's hash routes and a changed query still log; nothing secret is stored", async () => {
  const s = loadSw();
  s.navigate(5, 'https://mail.google.com/mail/u/0/#inbox');
  s.navigate(5, 'https://mail.google.com/mail/u/0/#inbox/FMfcgzQ');
  s.navigate(5, 'https://mail.google.com/mail/u/0/#inbox/FMfcgzQ'); // same again: skipped
  s.navigate(5, 'https://mail.google.com/mail/u/0/#sent');
  s.navigate(6, 'https://www.google.com/search?q=sofa+beds');
  s.navigate(6, 'https://www.google.com/search?q=standing+desks'); // same short address, new page
  s.navigate(6, 'https://www.google.com/search?q=standing+desks#access_token=xyz'); // hash with values, same page
  await settleLong();
  assert.deepEqual(navLines(s), [
    '5 went to mail.google.com/mail/u/0/#inbox',
    '5 went to mail.google.com/mail/u/0/#inbox/FMfcgzQ',
    '5 went to mail.google.com/mail/u/0/#sent',
    '6 went to www.google.com/search',
    '6 went to www.google.com/search',
  ]);
  const stored = JSON.stringify([s.local, s.session]);
  for (const secret of ['sofa', 'standing', 'access_token', 'xyz', '?q']) {
    assert.ok(!stored.includes(secret), `${secret} must not be stored`);
  }
});

test('the hash rule survives the worker being stopped, and forgets a closed tab', async () => {
  const session = {};
  const deck = 'https://docs.google.com/document/d/zz9/edit';
  const first = loadSw(session);
  first.navigate(8, `${deck}#heading=h.1`);
  await settleLong();
  assert.equal(navLines(first).length, 1);
  // A fresh worker over the same session storage (Chrome restarts it when idle).
  const second = loadSw(session);
  second.navigate(8, `${deck}#heading=h.2`);
  await settleLong();
  assert.equal(navLines(second).length, 0, 'still the same document');
  second.close(8);
  await settleLong();
  assert.ok(!('nav:8' in session));
  second.navigate(8, `${deck}#heading=h.3`);
  await settleLong();
  assert.equal(navLines(second).length, 1);
});

test('while paused, address changes are neither logged nor remembered', async () => {
  const s = loadSw();
  s.local.paused = true;
  s.navigate(9, 'https://a.example/page');
  await settleLong();
  assert.equal(navLines(s).length, 0);
  assert.ok(!('nav:9' in s.session));
  s.local.paused = false;
  s.navigate(9, 'https://a.example/page#top');
  await settleLong();
  assert.deepEqual(navLines(s), ['9 went to a.example/page#top']);
});

test("the core's badge message sets the toolbar badge; browser start and install clear it, a worker restart does not", async () => {
  const s = loadSw();
  await settle();
  assert.deepEqual(s.badge.text, [], 'a restart of the worker alone leaves the badge as it was');
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'badge', text: '1' }), { ok: true });
  assert.deepEqual(s.badge.text, ['1']);
  assert.equal(s.badge.colors.length, 1, 'a background colour is set with it');
  await s.deliver({ to: 'sw', type: 'badge', text: '' });
  await s.deliver({ to: 'sw', type: 'badge', text: '<b>99</b>' }); // anything else shows nothing
  assert.deepEqual(s.badge.text, ['1', '', '']);
  s.fire('startup');
  s.fire('installed');
  await settle();
  assert.deepEqual(s.badge.text.slice(-2), ['', '']);
});

test("the core's '?' badge (a research offer waits) is shown as is; '??' is not", async () => {
  const s = loadSw();
  await settle();
  await s.deliver({ to: 'sw', type: 'badge', text: '?' });
  await s.deliver({ to: 'sw', type: 'badge', text: '??' });
  await s.deliver({ to: 'sw', type: 'badge', text: '' });
  assert.deepEqual(s.badge.text, ['?', '', '']);
  assert.equal(s.badge.colors.length, 1, 'a background colour is set with it');
});

test('idle state: a 60 s detection interval; a line on each change of state, with no content; nothing while paused', async () => {
  const s = loadSw();
  await settle();
  assert.deepEqual(s.idleCalls, [60]);
  const idleLines = () => (s.local.events || []).filter((e) => e.kind === 'idle');
  s.idleState('active'); // no idle line yet: nothing to say
  await settle();
  assert.equal(idleLines().length, 0);
  s.idleState('idle');
  s.idleState('idle'); // no change
  s.idleState('locked');
  s.idleState('active');
  await settle();
  assert.deepEqual(idleLines().map((e) => e.text), ['went idle', 'screen locked', 'active again']);
  for (const e of idleLines()) {
    assert.deepEqual(Object.keys(e).sort(), ['id', 'kind', 't', 'tabId', 'text', 'title', 'url']);
    assert.equal(e.tabId, null);
    assert.equal(e.title, '');
    assert.equal(e.url, '');
  }
  assert.equal(s.sent.filter((m) => m.to === 'core' && m.event?.kind === 'idle').length, 3, 'forwarded to the core');
  s.local.paused = true;
  s.idleState('idle');
  s.idleState('weird');
  await settle();
  assert.equal(idleLines().length, 3);
});

test("the core's focus-banner message puts the nudge on that tab, or takes it away; a page it cannot enter is reported", async () => {
  const s = loadSw();
  const calls = [];
  s.chrome.scripting.executeScript = async (o) => {
    calls.push(o);
    if (o.target.tabId === 13) throw new Error('Cannot access a chrome:// URL');
    return [];
  };
  await settle();
  calls.length = 0;
  const show = { id: 'f1', pageTitle: 'Cat videos', tasks: [{ id: 1, title: 'Fellowship application' }], more: 0, canAttach: true, snoozeMin: 10 };
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'focus-banner', tabId: 7, show }), { ok: true });
  assert.deepEqual(calls[0].target, { tabId: 7 });
  assert.equal(calls[0].func.name, 'showFocusBanner');
  assert.deepEqual(calls[0].args, [show]);
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'focus-banner', tabId: 7, show: null }), { ok: true });
  assert.equal(calls[1].func.name, 'removeFocusBanner');
  assert.deepEqual(calls[1].args, []);
  const refused = await s.deliver({ to: 'sw', type: 'focus-banner', tabId: 13, show });
  assert.equal(refused.ok, false);
  assert.equal((await s.deliver({ to: 'sw', type: 'focus-banner', tabId: null, show })).ok, false);
});

test("the core's mark message draws the corner mark on that tab or takes it away; its card can open the side panel", async () => {
  const s = loadSw();
  const calls = [];
  const opened = [];
  s.chrome.scripting.executeScript = async (o) => void calls.push(o);
  s.chrome.sidePanel.open = async (o) => void opened.push(o);
  await settle();
  calls.length = 0;
  const show = { id: 't:1', kind: 'task', dot: false, peek: null, card: { title: 'Fellowship application', lines: [], note: '', actions: [] } };
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'mark', tabId: 7, show }), { ok: true });
  assert.equal(calls[0].func.name, 'showCornerMark');
  assert.deepEqual([calls[0].target, calls[0].args], [{ tabId: 7 }, [show]]);
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'mark', tabId: 7, show: null }), { ok: true });
  assert.equal(calls[1].func.name, 'removeCornerMark');
  // "Open in Sidekick": asked from the page, opened for the tab it came from.
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'open-panel' }, { tab: { id: 7 } }), { ok: true });
  assert.deepEqual(opened, [{ tabId: 7 }]);
});

test("list-tabs gives the open tabs' titles and short addresses; go-tab brings a tab and its window to the front and closes the other", async () => {
  const s = loadSw();
  const calls = [];
  s.chrome.tabs.query = async () => [
    { id: 4, windowId: 1, title: 'Fellowship form', url: 'https://apply.example.org/form?token=x', lastAccessed: 50 },
    { id: 5, windowId: 2, title: 'Cats', url: 'https://videos.example/watch?v=1' },
  ];
  s.chrome.tabs.get = async (id) => {
    if (id !== 4) throw new Error('No tab with id');
    return { id: 4, windowId: 1 };
  };
  s.chrome.tabs.update = async (id, o) => calls.push(['update', id, o]);
  s.chrome.tabs.remove = async (id) => calls.push(['remove', id]);
  s.chrome.windows.update = async (id, o) => calls.push(['window', id, o]);
  await settle();
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'list-tabs' }), {
    tabs: [
      { id: 4, windowId: 1, title: 'Fellowship form', url: 'apply.example.org/form', lastAccessed: 50 },
      { id: 5, windowId: 2, title: 'Cats', url: 'videos.example/watch', lastAccessed: 0 },
    ],
  });
  assert.deepEqual(await s.deliver({ to: 'sw', type: 'go-tab', fromTabId: 5, toTabId: 4 }), { ok: true });
  assert.deepEqual(calls, [['update', 4, { active: true }], ['window', 1, { focused: true }], ['remove', 5]]);
  calls.length = 0;
  const gone = await s.deliver({ to: 'sw', type: 'go-tab', fromTabId: 5, toTabId: 9 });
  assert.equal(gone.ok, false);
  assert.deepEqual(calls, [], 'the task’s tab is gone: the detour stays open');
});
