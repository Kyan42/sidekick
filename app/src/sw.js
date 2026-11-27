// Service worker. Based on Capture test's (capture-test/extension/sw.js): it
// receives lines from the page listener, adds the tab events only Chrome can
// report, keeps the log in extension storage (last 2000 lines), re-attaches
// the listener to tabs that were already open, and holds the pause switch.
// Added here: it keeps the hidden core page open, forwards each logged line
// to the core, and answers the core's get-events, clear-events, get-paused
// and set-paused, and shows the core's badge (a reminder or a research offer is waiting) on the
// toolbar button. It relays nothing else.
// Chrome stops this script when it is idle, so nothing important lives in
// memory: every write reads the log from storage first.

const MAX_EVENTS = 2000;
const TEXT_LINE_MAX = 20000; // a page's whole text (content.js FULL_TEXT, off by default)
const OFFSCREEN_URL = 'offscreen.html';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// ---------- the toolbar badge ----------

const BADGE_COLOR = '#5b7083'; // a calm slate, not an alarm red

function setBadge(text) {
  const t = text === '1' || text === '?' ? text : ''; // '1': a reminder waits; '?': a research offer waits
  try {
    if (t) chrome.action?.setBadgeBackgroundColor?.({ color: BADGE_COLOR })?.catch?.(() => {});
    return Promise.resolve(chrome.action?.setBadgeText?.({ text: t })).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

// Chrome stops and restarts this worker every time it is idle, and the badge
// outlives it, so a restart alone must not clear a waiting reminder's badge.
// It is cleared when the browser starts or the extension is installed or
// reloaded (the core starts afresh then, holding no reminder), and the core
// sends '' itself whenever it starts.
chrome.runtime.onStartup?.addListener(() => setBadge(''));
chrome.runtime.onInstalled?.addListener(() => setBadge(''));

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
  // "Open in Sidekick" on the corner mark's card. The panel can only be opened in answer to
  // something the person did, so it is opened here, at once, while their click still counts.
  if (msg?.to === 'sw' && msg.type === 'open-panel') {
    try {
      const where = sender?.tab?.id != null ? { tabId: sender.tab.id } : null;
      if (where) Promise.resolve(chrome.sidePanel?.open?.(where)).catch(() => {});
    } catch {}
    sendResponse({ ok: true });
    return false;
  }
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
    text: String(msg.text).slice(0, msg.kind === 'text' ? TEXT_LINE_MAX : 400), // 'text': the full-text capture experiment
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
    case 'badge':
      await setBadge(msg.text);
      return { ok: true };
    case 'focus-banner':
      return focusBanner(msg.tabId, msg.show);
    case 'mark':
      return cornerMark(msg.tabId, msg.show);
    default:
      return { ok: false, error: `Unknown message: ${String(msg.type).slice(0, 40)}` };
  }
}

// ---------- the focus nudge, shown on the page itself ----------

// Put into the tab with chrome.scripting, so it also reaches tabs opened before the extension was
// (re)loaded. Pages Chrome does not let extensions into (chrome://, the Web Store) get no nudge.
async function focusBanner(tabId, show) {
  if (!Number.isInteger(tabId)) return { ok: false, error: 'no tab' };
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: show ? showFocusBanner : removeFocusBanner, args: show ? [show] : [] });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 160) };
  }
}

// Both run inside the page (Chrome serialises them), so they use nothing from this file.
function removeFocusBanner() {
  document.getElementById('sidekick-focus-nudge')?.remove();
}

function showFocusBanner(b) {
  const ID = 'sidekick-focus-nudge';
  document.getElementById(ID)?.remove();
  const host = document.createElement('div');
  host.id = ID;
  host.style.cssText = 'all: initial; position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; box-sizing: border-box; width: max-content; max-width: min(760px, calc(100vw - 32px)); padding: 9px 10px 9px 14px;
      border: 1px solid #363636; border-radius: 12px; background: #1a1a1a; color: #ededed;
      font: 13.5px/1.35 system-ui, -apple-system, 'Segoe UI', sans-serif; box-shadow: 0 6px 24px rgba(0, 0, 0, .35);
      opacity: 0; transform: translateY(-6px); transition: opacity .18s ease-out, transform .18s ease-out; }
    .bar.in { opacity: 1; transform: none; }
    .text { flex: 1 1 250px; min-width: 0; }
    .text b { font-weight: 600; }
    .acts { display: flex; flex: 0 1 auto; flex-wrap: wrap; gap: 6px; }
    button { all: unset; box-sizing: border-box; padding: 5px 10px; border: 1px solid #363636; border-radius: 8px; color: #cfcfcf;
      font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
    button:hover { color: #ededed; border-color: #5a5a5a; }
    button:focus-visible { outline: 2px solid #7aa7ff; outline-offset: 1px; }
    button.primary { background: #ededed; border-color: #ededed; color: #141414; font-weight: 600; }
    button.x { border-color: transparent; padding: 5px 7px; }
    @media (prefers-reduced-motion: reduce) { .bar { transition: none; } }
  `;
  const send = (action, taskId) => {
    try {
      chrome.runtime.sendMessage({ to: 'core', type: 'focus-action', id: b.id, action, ...(taskId != null ? { taskId } : {}) }).catch(() => {});
    } catch {}
    host.remove();
  };
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text; // page and task titles are shown as text, never as markup
    return n;
  };
  const button = (cls, text, title, fn) => {
    const n = el('button', cls, text);
    n.type = 'button';
    if (title) n.title = title;
    n.addEventListener('click', fn);
    return n;
  };
  const tasks = Array.isArray(b.tasks) ? b.tasks : [];
  const bar = el('div', 'bar');
  bar.setAttribute('role', 'status');
  const text = el('div', 'text');
  text.append('Off track? You’re focusing on ');
  tasks.forEach((t, i) => {
    if (i) text.append(i === tasks.length - 1 && !b.more ? ' and ' : ', ');
    text.append(el('b', '', t.title));
  });
  if (b.more) text.append(` and ${b.more} more`);
  text.append('.');
  const acts = el('div', 'acts');
  acts.append(button('primary', 'Back to it', 'Hide this and get back to your task', () => send('back')));
  if (b.canAttach) for (const t of tasks) acts.append(button('', `Part of “${t.title}”`, 'This page belongs to that task: Sidekick stops nudging about it and files it there', () => send('part', t.id)));
  acts.append(button('', `Break, ${b.snoozeMin} min`, `No nudges for ${b.snoozeMin} minutes`, () => send('snooze')));
  acts.append(button('x', '✕', 'End focus', () => send('end')));
  bar.append(text, acts);
  root.append(style, bar);
  (document.body || document.documentElement).append(host);
  requestAnimationFrame(() => bar.classList.add('in'));
}

// ---------- the corner mark: the owl on the page itself ----------

async function cornerMark(tabId, show) {
  if (!Number.isInteger(tabId)) return { ok: false, error: 'no tab' };
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: show ? showCornerMark : removeCornerMark, args: show ? [show] : [] });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 160) };
  }
}

// Both run inside the page (Chrome serialises them), so they use nothing from this file.
function removeCornerMark() {
  document.getElementById('sidekick-mark')?.remove();
}

function showCornerMark(m) {
  const ID = 'sidekick-mark';
  const old = document.getElementById(ID);
  const wasOpen = old?.dataset.open === '1' && old?.dataset.mark === m.id; // redrawn with the same message: stay open
  old?.remove();
  const host = document.createElement('div');
  host.id = ID;
  host.dataset.mark = m.id;
  host.dataset.open = '0';
  host.style.cssText = 'all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    .wrap { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; font: 13px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; color: #ededed; }
    .row { display: flex; align-items: center; gap: 8px; }
    .owl { all: unset; position: relative; width: 34px; height: 31px; cursor: pointer; opacity: .88; transition: opacity .15s, transform .15s; }
    .faded .owl { opacity: .38; filter: saturate(.3); }
    .owl:hover, .owl:focus-visible, .open .owl { opacity: 1; filter: none; transform: translateY(-1px); }
    .owl:focus-visible { outline: 2px solid #7aa7ff; outline-offset: 3px; border-radius: 6px; }
    .owl svg { width: 34px; height: 31px; display: block; shape-rendering: crispEdges; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .35)); }
    .dot { position: absolute; top: -3px; right: -3px; width: 9px; height: 9px; border-radius: 50%; background: #7aa7ff; box-shadow: 0 0 0 2px #1a1a1a; }
    .peek { padding: 6px 11px; border: 1px solid #363636; border-radius: 999px; background: #1a1a1a; white-space: nowrap; box-shadow: 0 4px 16px rgba(0, 0, 0, .3);
      opacity: 0; transform: translateX(10px); transition: opacity .25s ease-out, transform .25s ease-out; pointer-events: none; }
    .peek.in { opacity: 1; transform: none; }
    .card { box-sizing: border-box; width: 300px; max-width: calc(100vw - 32px); padding: 12px 14px; border: 1px solid #363636; border-radius: 12px; background: #1a1a1a;
      box-shadow: 0 8px 28px rgba(0, 0, 0, .38); display: none; }
    .open .card { display: block; }
    .open .peek { display: none; }
    .title { font-weight: 600; margin: 0 0 6px; overflow-wrap: anywhere; }
    .line { margin: 5px 0 0; overflow-wrap: anywhere; }
    .sec { margin: 10px 0 0; }
    .sec-h { display: flex; align-items: center; gap: 6px; margin: 0 0 2px; color: #9a9a9a; font-size: 11.5px; }
    .sec-h svg { width: 14px; height: 14px; margin-left: auto; fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .sec-h .device { stroke: #6fd3a0; }
    .sec-h .cloud { stroke: #b89cf5; }
    .item { margin: 3px 0 0; overflow-wrap: anywhere; }
    .item .q { display: block; color: #bdbdbd; }
    .item.pending { color: #8a8a8a; font-style: italic; }
    .k { color: #9a9a9a; margin-right: 6px; }
    .note { margin: 6px 0 0; color: #9a9a9a; font-size: 12px; }
    .acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    button.b { all: unset; box-sizing: border-box; padding: 5px 10px; border: 1px solid #4a4a4a; border-radius: 8px; color: #cfcfcf; font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
    button.b:hover { color: #ededed; border-color: #6a6a6a; }
    button.b:focus-visible { outline: 2px solid #7aa7ff; outline-offset: 1px; }
    button.b.p { background: #ededed; border-color: #ededed; color: #141414; font-weight: 600; }
    @media (prefers-reduced-motion: reduce) { .peek, .owl { transition: none; } }
  `;
  const send = (action) => {
    try {
      chrome.runtime.sendMessage({ to: 'core', type: 'mark-action', id: m.id, action }).catch(() => {});
    } catch {}
  };
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text; // task titles, notes and answers are shown as text, never as markup
    return n;
  };
  const wrap = el('div', m.faded ? 'wrap faded' : 'wrap'); // faded: this page is not one of their tasks

  // The card: only ever opened by the person.
  const c = m.card || {};
  const card = el('div', 'card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Sidekick');
  card.append(el('p', 'title', c.title || 'Sidekick'));
  for (const line of Array.isArray(c.lines) ? c.lines : []) {
    const p = el('p', 'line');
    if (line.label) p.append(el('span', 'k', line.label));
    p.append(String(line.text ?? ''));
    card.append(p);
  }
  // The catch-up's sections, each with the symbol for who produced it (the panel's own: a chip
  // for the model on this device, a cloud for Gemini).
  const SYMBOL = {
    device: { title: 'Done on this device', paths: ['M7 7h10v10H7z', 'M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5'] },
    cloud: { title: 'Looked up by Gemini, from a question you approved', paths: ['M7.5 18.5h9.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.6 4.5 4.5 0 0 0 7.5 18.5z'] },
  };
  const SVG = 'http://www.w3.org/2000/svg';
  for (const sec of Array.isArray(c.sections) ? c.sections : []) {
    const box = el('div', 'sec');
    const head = el('p', 'sec-h', sec.label);
    const sym = SYMBOL[sec.by];
    if (sym) {
      const g = document.createElementNS(SVG, 'svg');
      g.setAttribute('viewBox', '0 0 24 24');
      g.setAttribute('class', sec.by);
      g.setAttribute('role', 'img');
      g.setAttribute('aria-label', sym.title);
      const t = document.createElementNS(SVG, 'title');
      t.textContent = sym.title;
      g.append(t);
      for (const d of sym.paths) {
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', d);
        g.append(path);
      }
      head.append(g);
    }
    box.append(head);
    for (const it of Array.isArray(sec.items) ? sec.items : []) {
      const p = el('p', it.pending ? 'item pending' : 'item');
      if (it.q) p.append(el('span', 'q', it.q));
      p.append(String(it.text ?? ''));
      box.append(p);
    }
    card.append(box);
  }
  if (c.note) card.append(el('p', 'note', c.note));
  const acts = el('div', 'acts');
  for (const a of Array.isArray(c.actions) ? c.actions : []) {
    const b = el('button', a.primary ? 'b p' : 'b', a.label);
    b.type = 'button';
    b.addEventListener('click', () => {
      // Opening the panel must be asked for here, inside the click, or Chrome refuses it.
      if (a.panel) {
        try {
          chrome.runtime.sendMessage({ to: 'sw', type: 'open-panel' }).catch(() => {});
        } catch {}
      }
      send(a.action);
      setOpen(false);
    });
    acts.append(b);
  }
  card.append(acts);

  // The owl, 12 x 11 pixels, as in the panel.
  const ROWS = ['..B......B..', '..BB....BB..', '.BBBBBBBBBB.', '.BEEBBBBEEB.', '.BEEBKKBEEB.', '.BBBBBBBBBB.', '.WBBBBBBBBW.', '.WBBLLLLBBW.', '..WBBLLBBW..', '...BBBBBB...', '...FF..FF...'];
  const COLOURS = { B: '#f2b84b', W: '#c98b2a', L: '#f8d991', E: '#fff6dc', K: '#e07b39', F: '#c98b2a' };
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 11');
  svg.setAttribute('aria-hidden', 'true');
  ROWS.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (!COLOURS[ch]) return;
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', '1');
      r.setAttribute('height', '1');
      r.setAttribute('fill', COLOURS[ch]);
      svg.append(r);
    }),
  );
  for (const x of [3, 9]) {
    const r = document.createElementNS(NS, 'rect'); // pupils
    r.setAttribute('x', String(x));
    r.setAttribute('y', '4');
    r.setAttribute('width', '1');
    r.setAttribute('height', '1');
    r.setAttribute('fill', '#141414');
    svg.append(r);
  }
  const owl = el('button', 'owl');
  owl.type = 'button';
  owl.title = 'Sidekick';
  owl.setAttribute('aria-label', m.dot ? 'Sidekick has something for you' : m.faded ? 'Sidekick: this page is not one of your tasks' : 'Sidekick');
  owl.setAttribute('aria-expanded', 'false');
  owl.append(svg);
  if (m.dot) owl.append(el('span', 'dot'));

  const peek = el('div', 'peek', m.peek || '');
  peek.setAttribute('role', 'status');
  const row = el('div', 'row');
  row.append(peek, owl);
  wrap.append(card, row);

  let told = wasOpen; // 'opened' is sent once per message
  function setOpen(v) {
    wrap.classList.toggle('open', v);
    host.dataset.open = v ? '1' : '0';
    owl.setAttribute('aria-expanded', String(v));
    if (v && !told) {
      told = true;
      send('opened');
    }
  }
  owl.addEventListener('click', () => setOpen(!wrap.classList.contains('open')));
  // A click elsewhere on the page, or Escape, closes the card. The listeners go when the mark does.
  const outside = (e) => {
    if (!host.isConnected) return document.removeEventListener('pointerdown', outside, true);
    if (e.target !== host) setOpen(false);
  };
  const escape = (e) => {
    if (!host.isConnected) return document.removeEventListener('keydown', escape, true);
    if (e.key === 'Escape' && wrap.classList.contains('open')) setOpen(false);
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', escape, true);

  root.append(style, wrap);
  (document.body || document.documentElement).append(host);
  if (wasOpen) setOpen(true);
  else if (m.peek) {
    requestAnimationFrame(() => peek.classList.add('in'));
    setTimeout(() => peek.classList.remove('in'), 5000); // then it is just the dot again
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

// A change of hash alone that shortens to the address already logged for the
// tab is not a new place (Slides rewrites #slide=... several times a second
// while editing). Gmail's #inbox/... routes shorten to new addresses, and a
// new query string changes the page, so both still log. Per tab, session
// storage (this script is stopped when idle) keeps a digest of the address
// without its hash, never the address itself, and the short address logged.
const navKey = (tabId) => `nav:${tabId}`;

async function pageDigest(url) {
  let page = String(url);
  try {
    const u = new URL(url);
    u.hash = '';
    page = u.href;
  } catch {}
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(page));
  return [...new Uint8Array(bytes)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// One decision at a time: hash changes come in bursts.
let navChain = Promise.resolve();
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const raw = changeInfo.url;
  navChain = navChain
    .then(async () => {
      const url = shortUrl(raw);
      const page = await pageDigest(raw);
      const key = navKey(tabId);
      const { [key]: last } = await chrome.storage.session.get(key);
      if (last && last.page === page && last.url === url) return;
      const { paused = false } = await chrome.storage.local.get('paused');
      if (paused) return; // nothing is logged, so nothing to remember
      await chrome.storage.session.set({ [key]: { page, url } });
      // The title still belongs to the previous page at this point, so leave it out.
      await append({ tabId, title: '', url, kind: 'nav', text: `went to ${url || 'a new address'}` });
    })
    .catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove?.(navKey(tabId))?.catch?.(() => {});
  append((events) => {
    const last = events.findLast((e) => e.tabId === tabId && e.title);
    return { tabId, title: last?.title || '', url: last?.url || '', kind: 'tab', text: 'closed this tab' };
  });
});

// ---------- idle state ----------

// Chrome reports idle after this many seconds without input (60 is also its default and minimum is 15).
const IDLE_SECONDS = 60;
const IDLE_TEXT = { idle: 'went idle', active: 'active again', locked: 'screen locked' };
try {
  chrome.idle?.setDetectionInterval?.(IDLE_SECONDS);
} catch {}
chrome.idle?.onStateChanged?.addListener((state) => {
  const text = IDLE_TEXT[state];
  if (!text) return;
  // Only a change of state; the first "active" with no idle line before it says nothing.
  append((events) => {
    const last = events.findLast((e) => e.kind === 'idle');
    if (last ? last.text === text : state === 'active') return null;
    return { tabId: null, title: '', url: '', kind: 'idle', text };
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
