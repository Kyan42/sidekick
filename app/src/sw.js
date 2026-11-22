// Service worker. Based on Capture test's (capture-test/extension/sw.js): it
// receives lines from the page listener, adds the tab events only Chrome can
// report, keeps the log in extension storage (last 2000 lines), re-attaches
// the listener to tabs that were already open, and holds the pause switch.
// Added here: it keeps the hidden core page open, forwards each logged line
// to the core, and answers the core's get-events, clear-events, get-paused
// and set-paused. It relays nothing else.
// Chrome stops this script when it is idle, so nothing important lives in
// memory: every write reads the log from storage first.

const MAX_EVENTS = 2000;
const OFFSCREEN_URL = 'offscreen.html';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// ---------- the hidden core page ----------

let creating = null;
async function ensureOffscreen() {
  if (creating) return creating;
  creating = (async () => {
    const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (existing.length) return;
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      // There is no reason for on-device AI or IndexedDB; BLOBS is the stand-in the hybrid test used.
      reasons: ['BLOBS'],
      justification: 'Runs the on-device model and keeps the memory, since the Prompt API is not available in service workers.',
    });
  })()
    .catch((e) => {
      if (!/single offscreen|only a single/i.test(String(e?.message))) console.warn('sidekick: could not open the core page', e);
    })
    .finally(() => {
      creating = null;
    });
  return creating;
}

async function toCore(msg) {
  await ensureOffscreen();
  try {
    await chrome.runtime.sendMessage({ to: 'core', ...msg });
  } catch {
    // The core page is still loading; it reads the whole log when it starts.
  }
}

ensureOffscreen();
chrome.runtime.onStartup?.addListener(() => ensureOffscreen());
chrome.runtime.onInstalled?.addListener(() => ensureOffscreen());

// ---------- the log ----------

function shortUrl(url) {
  try {
    const u = new URL(url);
    // No query string, and no hash that carries values: both are where tokens
    // travel (sign-in redirects end in #access_token=...).
    const hash = u.hash.includes('=') ? '' : u.hash;
    return `${u.host}${u.pathname}${hash}`.slice(0, 80);
  } catch {
    return '';
  }
}

// One write at a time. Two overlapping read-then-write passes would drop events.
let chain = Promise.resolve();
function update(change) {
  chain = chain
    .then(async () => {
      const { events = [], paused = false } = await chrome.storage.local.get(['events', 'paused']);
      const next = change(events, paused);
      if (next) await chrome.storage.local.set({ events: next });
    })
    .catch((error) => console.warn('sidekick: log write failed', error));
  return chain;
}

// `make` is an event, or a function of the current log that returns one (or null to skip).
function append(make) {
  let added = null;
  return update((events, paused) => {
    if (paused) return null;
    const event = typeof make === 'function' ? make(events) : make;
    if (!event) return null;
    added = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, t: Date.now(), ...event };
    events.push(added);
    return events.slice(-MAX_EVENTS);
  }).then(() => {
    if (added) toCore({ type: 'event', event: added });
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.to === 'sw') {
    handleSw(msg).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  if (msg?.to || msg?.type !== 'capture-event' || !sender.tab) return false;
  // Which tab it came from is taken from Chrome, not from the page.
  append({
    tabId: sender.tab.id,
    title: sender.tab.title || '',
    url: shortUrl(sender.tab.url),
    kind: String(msg.kind).slice(0, 20),
    text: String(msg.text).slice(0, 400),
    frame: msg.top ? '' : 'embedded frame',
  }).then(() => sendResponse({ ok: true }));
  return true; // keeps the script awake until the write lands
});

async function handleSw(msg) {
  switch (msg.type) {
    case 'get-events': {
      await chain;
      const { events = [] } = await chrome.storage.local.get('events');
      return { events };
    }
    case 'clear-events':
      await update(() => []);
      return { ok: true };
    case 'get-paused': {
      const { paused = false } = await chrome.storage.local.get('paused');
      return { paused: !!paused };
    }
    case 'set-paused': {
      await chain;
      await chrome.storage.local.set({ paused: !!msg.paused });
      return { paused: !!msg.paused };
    }
    default:
      return { ok: false, error: `Unknown message: ${String(msg.type).slice(0, 40)}` };
  }
}

// ---------- tab events ----------

chrome.tabs.onCreated.addListener((tab) => {
  append({
    tabId: tab.id,
    title: tab.title || '',
    url: shortUrl(tab.pendingUrl || tab.url),
    kind: 'tab',
    text: tab.openerTabId ? `opened a new tab from tab ${tab.openerTabId}` : 'opened a new tab',
  });
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs
    .get(tabId)
    .then((tab) => {
      ensureListener(tab); // safety net: a tab the sweep below could not reach
      return append({ tabId, title: tab.title || '', url: shortUrl(tab.url), kind: 'tab', text: 'switched to this tab' });
    })
    .catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const url = shortUrl(changeInfo.url);
  // The title still belongs to the previous page at this point, so leave it out.
  append({ tabId, title: '', url, kind: 'nav', text: `went to ${url || 'a new address'}` });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  append((events) => {
    const last = events.findLast((e) => e.tabId === tabId && e.title);
    return { tabId, title: last?.title || '', url: last?.url || '', kind: 'tab', text: 'closed this tab' };
  });
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  const away = windowId === chrome.windows.WINDOW_ID_NONE;
  const text = away ? 'left Chrome (another app in front)' : 'came back to Chrome';
  append((events) => {
    const last = events.findLast((e) => e.kind === 'focus');
    if (last ? last.text === text : !away) return null; // only log a change
    return { tabId: null, title: '', url: '', kind: 'focus', text };
  });
});

// ---------- tabs that were already open ----------

// Chrome only adds the page listener to pages that load while the extension is
// on, so pages that were already open get it by hand. Chrome's own pages refuse.

const canWatch = (tab) => /^(https?|file):/.test(tab.url || '') && !tab.discarded;

// Adds the listener to a tab unless a live copy is already there.
async function ensureListener(tab) {
  if (!tab || !canWatch(tab)) return false;
  try {
    const [top] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => Boolean(window.__captureTestOwner),
    });
    if (top?.result) return false;
  } catch {
    return false; // a page the extension may not touch
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content.js'] });
  } catch {
    // One frame refusing can fail the whole call; make sure the page itself has it.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => {});
  }
  return true;
}

// Once each time the extension starts (install, reload, switched back on,
// browser start). Session storage is emptied on each of those.
async function sweepOpenTabs() {
  const { swept } = await chrome.storage.session.get('swept');
  if (swept) return;
  await chrome.storage.session.set({ swept: true });
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => ensureListener(tab)));
}

sweepOpenTabs().catch(() => {});
