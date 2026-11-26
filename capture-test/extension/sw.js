// Background script. It receives lines from the page listener, adds the tab
// events only Chrome can report, and keeps the log in extension storage.
// Chrome stops this script when it is idle, so nothing important lives in
// memory: every write reads the log from storage first.

importScripts('raw-store.js');

const MAX_EVENTS = 2000;

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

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
    .catch((error) => console.warn('capture-test: log write failed', error));
  return chain;
}

// `make` is an event, or a function of the current log that returns one (or null to skip).
function append(make) {
  return update((events, paused) => {
    if (paused) return null;
    const event = typeof make === 'function' ? make(events) : make;
    if (!event) return null;
    events.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, t: Date.now(), ...event });
    return events.slice(-MAX_EVENTS);
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'capture-clear') {
    update(() => []).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'raw-control') {
    rawControl(msg).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'capture-raw' && sender.tab) {
    const { type, top, ...rest } = msg;
    rawAppend({
      ...rest,
      kind: String(msg.kind).slice(0, 20),
      tabId: sender.tab.id,
      title: sender.tab.title || '',
      url: rawUrl(sender.tab.url),
      frame: top ? '' : 'embedded frame',
      ...(top ? {} : { frameUrl: rawUrl(sender.url) }),
    }).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type !== 'capture-event' || !sender.tab) return false;
  rawAppend({
    tabId: sender.tab.id,
    title: sender.tab.title || '',
    url: rawUrl(sender.tab.url),
    kind: String(msg.kind).slice(0, 20),
    text: String(msg.text),
    frame: msg.top ? '' : 'embedded frame',
  });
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

// ---------- tab events ----------

chrome.tabs.onCreated.addListener((tab) => {
  rawAppend({
    tabId: tab.id,
    title: tab.title || '',
    url: rawUrl(tab.pendingUrl || tab.url),
    kind: 'tab',
    text: tab.openerTabId ? `opened a new tab from tab ${tab.openerTabId}` : 'opened a new tab',
  });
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
      rawAppend({ tabId, title: tab.title || '', url: rawUrl(tab.url), kind: 'tab', text: 'switched to this tab' });
      return append({ tabId, title: tab.title || '', url: shortUrl(tab.url), kind: 'tab', text: 'switched to this tab' });
    })
    .catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const url = shortUrl(changeInfo.url);
  rawAppend({ tabId, title: '', url: rawUrl(changeInfo.url), kind: 'nav', text: `went to ${rawUrl(changeInfo.url) || 'a new address'}` });
  // The title still belongs to the previous page at this point, so leave it out.
  append({ tabId, title: '', url, kind: 'nav', text: `went to ${url || 'a new address'}` });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  rawAppend({ tabId, title: '', url: '', kind: 'tab', text: 'closed this tab' });
  append((events) => {
    const last = events.findLast((e) => e.tabId === tabId && e.title);
    return { tabId, title: last?.title || '', url: last?.url || '', kind: 'tab', text: 'closed this tab' };
  });
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  const away = windowId === chrome.windows.WINDOW_ID_NONE;
  const text = away ? 'left Chrome (another app in front)' : 'came back to Chrome';
  rawAppend({ tabId: null, title: '', url: '', kind: 'focus', text });
  append((events) => {
    const last = events.findLast((e) => e.kind === 'focus');
    if (last ? last.text === text : !away) return null; // only log a change
    return { tabId: null, title: '', url: '', kind: 'focus', text };
  });
});

// ---------- tabs that were already open ----------

// Chrome only adds the page listener to pages that load while the extension is
// on. Pages that were already open have none after an install, a reload, or
// the extension being switched off and on again (which fires no install event,
// and is how a whole session once logged nothing but tab switches). So add it
// by hand. Chrome's own pages refuse, which is expected.

const canWatch = (tab) => /^(https?|file):/.test(tab.url || '') && !tab.discarded;

// Adds the listener to a tab unless a live copy is already there. A copy left
// over from before a reload lives in a separate world, so it is not seen here
// and gets replaced.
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
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content.js', 'recorder.js'] });
  } catch {
    // One frame refusing can fail the whole call; make sure the page itself has it.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js', 'recorder.js'] }).catch(() => {});
  }
  return true;
}

// Once each time the extension starts (install, reload, switched back on,
// browser start). Session storage is emptied on each of those, so the flag
// tells a fresh start from this script merely waking up.
async function sweepOpenTabs() {
  const { swept } = await chrome.storage.session.get('swept');
  if (swept) return;
  await chrome.storage.session.set({ swept: true });
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => ensureListener(tab)));
}

sweepOpenTabs().catch(() => {});

// ---------- the raw recording ----------
// Everything on screen plus every line above, labelled with the task the
// person set in the panel, in IndexedDB (raw-store.js). Its own on/off
// (`rawOn`), separate from Pause, which only stops the normal log.

// The whole address, except query values and a hash that look like secrets
// (sign-in tokens, codes, signatures). Search terms and ids stay.
const SECRET_PARAM = /token|code|auth|key|secret|sig|session|sid|password|pass|otp|ticket|nonce|state|assertion|saml|jwt/i;
function rawUrl(url) {
  try {
    const u = new URL(url);
    for (const name of [...u.searchParams.keys()]) if (SECRET_PARAM.test(name)) u.searchParams.set(name, '[hidden]');
    if (u.hash.includes('=') && SECRET_PARAM.test(u.hash)) u.hash = '';
    return u.href.slice(0, 2000);
  } catch {
    return '';
  }
}

let rawChain = Promise.resolve();
function rawAppend(record, force = false) {
  rawChain = rawChain
    .then(async () => {
      const { rawOn = false, rawTask = '' } = await chrome.storage.local.get(['rawOn', 'rawTask']);
      if (!rawOn && !force) return;
      await rawStore.add({ t: Date.now(), task: rawTask, ...record });
    })
    .catch((error) => console.warn('capture-test: raw write failed', error));
  return rawChain;
}

async function rawControl({ action, task = '' }) {
  if (action === 'start') {
    await chrome.storage.local.set({ rawOn: true });
    await rawAppend({ kind: 'recording', text: 'started recording', tabId: null, title: '', url: '' });
  } else if (action === 'stop') {
    await rawAppend({ kind: 'recording', text: 'stopped recording', tabId: null, title: '', url: '' });
    await chrome.storage.local.set({ rawOn: false });
  } else if (action === 'label') {
    const name = String(task).trim().slice(0, 120);
    const { rawTasks = [] } = await chrome.storage.local.get('rawTasks');
    const recent = name ? [name, ...rawTasks.filter((n) => n !== name)].slice(0, 12) : rawTasks;
    await chrome.storage.local.set({ rawTask: name, rawTasks: recent });
    // Written with the new task already set, so the switch belongs to it.
    await rawAppend({ kind: 'label', text: name, tabId: null, title: '', url: '' }, true);
  }
  await rawBadge();
}

// The toolbar shows the current task while recording, so a stale label is easy to spot.
async function rawBadge() {
  const { rawOn = false, rawTask = '' } = await chrome.storage.local.get(['rawOn', 'rawTask']);
  const text = !rawOn ? '' : rawTask ? rawTask.replace(/\s+/g, '').slice(0, 4) : '—';
  await chrome.action.setBadgeText({ text }).catch(() => {});
  await chrome.action.setBadgeBackgroundColor({ color: rawTask ? '#c5221f' : '#777' }).catch(() => {});
  await chrome.action.setTitle({ title: rawOn ? `Recording: ${rawTask || 'no task set'}` : 'Open Capture test' }).catch(() => {});
}
rawBadge().catch(() => {});
