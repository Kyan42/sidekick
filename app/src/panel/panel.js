// Side panel: user interface only. It talks to the core with the messages in
// app/CONTRACT.md and never reads memory storage or calls the model, except
// LanguageModel.create() on the user's click to start the model download.
//
// Everything from the core, pages or the model is untrusted: it goes into the
// page with textContent (via h() below), never as HTML.

const root = document.getElementById('app') ?? document.body.appendChild(document.createElement('div'));

/* ====================================================================== */
/* DOM helpers                                                            */
/* ====================================================================== */

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  add(el, kids);
  return el;
}

// Like replaceChildren, but skips null, false and empty strings the way h() does.
function put(el, ...kids) {
  el.replaceChildren();
  return add(el, kids);
}

function add(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === '') continue;
    el.append(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
  }
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  chip: ['M7 7h10v10H7z', 'M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5'],
  cloud: ['M7.5 18.5h9.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.6 4.5 4.5 0 0 0 7.5 18.5z'],
  code: ['M9 8l-4 4 4 4', 'M15 8l4 4-4 4'],
  search: ['M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M20 20l-4.8-4.8'],
  open: ['M3.5 6.5h6l2 2h9v10h-17z'],
  ask: ['M5 5h14v10h-8.5L6 19v-4H5z'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  alert: ['M12 4l9 16H3z', 'M12 10v4.5', 'M12 17.5v.01'],
  send: ['M12 19V5.5', 'M6.5 11L12 5.5 17.5 11'],
  plus: ['M12 5.5v13M5.5 12h13'],
  stop: ['M7 7h10v10H7z'],
  back: ['M14.5 5.5L8 12l6.5 6.5'],
  chev: ['M9.5 6l6 6-6 6'],
  sliders: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', 'M9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'],
  pause: ['M9.5 7v10M14.5 7v10'],
  play: ['M8.5 6.5l9 5.5-9 5.5z'],
  copy: ['M9 9h10v10H9z', 'M15 9V5H5v10h4'],
  download: ['M12 4v11', 'M7 10.5l5 5 5-5', 'M5 20h14'],
  notes: ['M6 4h12v16H6z', 'M9 8.5h6M9 12h6M9 15.5h3.5'],
  arrow: ['M5 12h13', 'M13 6.5l5.5 5.5-5.5 5.5'],
  spin: ['M12 4a8 8 0 1 0 8 8'],
};

function icon(name, cls = '') {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', `i ${cls}`.trim());
  for (const d of ICONS[name] ?? []) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}

/* ====================================================================== */
/* Text and time                                                          */
/* ====================================================================== */

const str = (v) => (v == null ? '' : String(v));
const MIN = 60_000;
const DAY = 86_400_000;

function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function clock(t) {
  return CLOCK.format(t);
}

function dayLabel(t) {
  const today = startOfDay(Date.now());
  const day = startOfDay(t);
  if (day === today) return 'Today';
  if (day === today - DAY) return 'Yesterday';
  if (today - day < 6 * DAY) return new Date(t).toLocaleDateString(undefined, { weekday: 'short' });
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function agoShort(t) {
  if (!t) return '';
  const d = Date.now() - t;
  if (d < 45_000) return 'now';
  if (d < 60 * MIN) return `${Math.round(d / MIN)} min`;
  if (startOfDay(t) === startOfDay(Date.now())) return clock(t);
  return dayLabel(t).toLowerCase() === 'yesterday' ? 'yesterday' : dayLabel(t);
}

function range(a, b) {
  if (!a || !b) return '';
  if (startOfDay(a) === startOfDay(b)) {
    if (clock(a) === clock(b)) return `${dayLabel(b)} ${clock(b)}`;
    const span = typeof CLOCK.formatRange === 'function' ? CLOCK.formatRange(a, b) : `${clock(a)}–${clock(b)}`;
    return `${dayLabel(b)} ${span}`;
  }
  return `${dayLabel(a)} – ${dayLabel(b)} ${clock(b)}`;
}

function duration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 100) return '<0.1 s';
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

// The contract's `ms` reads as how long the step took. If a core ever sends a
// timestamp there instead, show it as a time of day rather than a huge duration.
function stepTime(step) {
  const ms = step.ms;
  if (typeof ms !== 'number') return '';
  return ms > 1e11 ? clock(ms) : duration(ms);
}

function plural(n, one, many = `${one}s`) {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

function hostList(sites) {
  const list = (Array.isArray(sites) ? sites : []).map((s) => str(s).replace(/^www\./, '')).filter(Boolean);
  if (list.length <= 2) return list.join(', ');
  return `${list.slice(0, 2).join(', ')} +${list.length - 2}`;
}

const HOW = {
  place: 'same page',
  link: 'followed a link',
  match: 'model matched',
  new: 'started this episode',
};

/* ====================================================================== */
/* State                                                                  */
/* ====================================================================== */

const S = {
  view: 'chat', // 'chat' | 'memory' | 'settings'
  prevView: 'chat',
  state: null, // State from the core
  conn: 'connecting', // 'connecting' | 'ok' | 'waiting' | 'lost' | 'none'
  liveNote: null,
  freshNote: false,
  episodes: null, // EpisodeSummary[] | null while loading
  episodesError: false,
  filter: '',
  openId: null,
  detail: undefined, // undefined loading, null missing, EpisodeDetail
  turns: [],
  conversationId: '', // lasts until the user starts a new conversation
  byReq: new Map(), // requestId -> turn
  download: { active: false, progress: null, error: '' },
  clearArmed: false,
  clearMsg: '',
  pausing: false,
};

const model = () => S.state?.model?.status ?? 'checking';
const modelReady = () => model() === 'ready';
const activeTurn = () =>
  [...S.turns].reverse().find((t) => t.status === 'running' || t.status === 'sending' || t.status === 'asking') ?? null;

/* ====================================================================== */
/* Transport                                                              */
/* ====================================================================== */

const runtime = globalThis.chrome?.runtime;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendOnce(msg, timeoutMs) {
  let timer;
  try {
    const reply = await Promise.race([
      runtime.sendMessage(msg),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    // undefined means nobody answered (the hidden page may still be starting).
    return { ok: reply !== undefined, reply, timedOut: false };
  } catch (e) {
    return { ok: false, timedOut: e?.message === 'timeout' };
  } finally {
    clearTimeout(timer);
  }
}

let firstTrouble = 0;

// Sends a request to the core and retries calmly while it isn't answering.
// `once`: for ask and reply, a timeout may mean it arrived, so don't resend.
async function request(type, fields = {}, { patience = 30_000, once = false } = {}) {
  if (!runtime?.sendMessage) {
    setConn('none');
    throw new Error('no runtime');
  }
  const msg = { to: 'core', type, ...fields };
  const started = Date.now();
  let delay = 400;
  for (;;) {
    const r = await sendOnce(msg, 8000);
    if (r.ok) {
      setConn('ok');
      return r.reply;
    }
    if (once && r.timedOut) return undefined;
    if (!firstTrouble) firstTrouble = Date.now();
    setConn(Date.now() - firstTrouble > 15_000 ? 'lost' : 'waiting');
    if (Date.now() - started + delay > patience) throw new Error('not answering');
    await nap(delay);
    delay = Math.min(delay * 1.7, 4000);
  }
}

// Backoff sleeps that "Try now" can cut short.
const wakers = new Set();
function nap(ms) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      wakers.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    wakers.add(done);
  });
}

function retryNow() {
  for (const wake of [...wakers]) wake();
  if (!booting) boot();
}

function setConn(c) {
  if (c === 'ok') firstTrouble = 0;
  if (S.conn === c) return;
  const wasDown = S.conn === 'waiting' || S.conn === 'lost';
  S.conn = c;
  renderBanner();
  // Back after a gap: anything broadcast meanwhile was missed, so fetch again.
  if (c === 'ok' && wasDown && S.state) setTimeout(resync, 0);
  if (c === 'waiting' || c === 'lost') probe();
}

// While the core isn't answering, keep checking quietly even if every request has given up,
// so the banner never says "still trying" when nothing is.
let probing = false;
async function probe() {
  if (probing) return;
  probing = true;
  while (S.conn === 'waiting' || S.conn === 'lost') {
    await nap(4000);
    if (S.conn !== 'waiting' && S.conn !== 'lost') break;
    const r = await sendOnce({ to: 'core', type: 'get-state' }, 8000);
    if (r.ok) {
      setConn('ok');
      applyState(r.reply);
    } else if (firstTrouble && Date.now() - firstTrouble > 15_000) {
      setConn('lost');
    }
  }
  probing = false;
}

function resync() {
  request('get-state', {}, { patience: 20_000 }).then(applyState, () => {});
  scheduleEpisodes();
}

if (runtime?.onMessage?.addListener) {
  runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object' || msg.to !== 'panel') return;
    setConn('ok');
    if (msg.type === 'state') applyState(msg.state);
    else if (msg.type === 'note') onNote(msg.note);
    else if (msg.type === 'agent-step') onStep(msg.conversationId, msg.requestId, msg.step);
    // No reply: return nothing and never call sendResponse.
  });
}

/* ====================================================================== */
/* Layout skeleton (built once)                                           */
/* ====================================================================== */

const announcer = h('div', { class: 'sr-only', 'aria-live': 'polite', 'aria-atomic': 'true' });
function announce(text) {
  announcer.textContent = '';
  setTimeout(() => (announcer.textContent = text), 50);
}

// Header
const tabChat = h('button', { class: 'tab', role: 'tab', id: 'tab-chat', 'aria-controls': 'view-chat', onclick: () => show('chat') }, 'Chat');
const memCount = h('span', { class: 'count', hidden: true });
const tabMemory = h(
  'button',
  { class: 'tab', role: 'tab', id: 'tab-memory', 'aria-controls': 'view-memory', onclick: () => show('memory') },
  'Memory',
  memCount,
);
const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Views', onkeydown: onTabKey }, tabChat, tabMemory);

const captureBtn = h('button', { class: 'capture', type: 'button', onclick: togglePause });
const settingsBtn = h(
  'button',
  { class: 'icon-btn', type: 'button', 'aria-label': 'Settings', title: 'Settings', 'aria-pressed': 'false', onclick: () => show(S.view === 'settings' ? S.prevView : 'settings') },
  icon('sliders'),
);
const strip = h('div', { class: 'strip' });
const header = h('header', { class: 'top' }, h('div', { class: 'bar' }, tablist, captureBtn, settingsBtn), strip);

const banner = h('div', { class: 'banner', role: 'status', hidden: true });

// Chat view
const chatEmpty = h('div', { class: 'chat-empty' });
const turnsEl = h('div', { class: 'turns' });
const modelSlot = h('div', {});
const chatScroll = h('div', { class: 'scroll chat-scroll' }, modelSlot, chatEmpty, turnsEl);

const textarea = h('textarea', { rows: '1', 'aria-label': 'Ask about your episodes', placeholder: 'Ask about what you’ve been doing…' });
const sendBtn = h('button', { class: 'send', type: 'submit', 'aria-label': 'Send' });
const replyTo = h('div', { class: 'reply-to', hidden: true });
const composerNote = h('div', { class: 'composer-note' });
const composer = h(
  'form',
  { class: 'composer', 'data-mode': 'idle', onsubmit: onSubmit },
  replyTo,
  h('div', { class: 'box' }, textarea, sendBtn),
  composerNote,
);
const viewChat = h('section', { class: 'view', id: 'view-chat', role: 'tabpanel', 'aria-labelledby': 'tab-chat' }, chatScroll, composer);

// Memory view
const filterInput = h('input', {
  class: 'filter',
  type: 'search',
  placeholder: 'Filter episodes',
  'aria-label': 'Filter episodes',
  oninput: (e) => {
    S.filter = e.target.value;
    renderEpisodeList();
  },
});
const memSummary = h('span', { class: 'summary' });
const memHead = h('div', { class: 'mem-head' }, filterInput, memSummary);
const epListEl = h('div', { class: 'scroll' });
const memList = h('div', { class: 'view' }, memHead, epListEl);
const memDetail = h('div', { class: 'view', hidden: true });
const viewMemory = h('section', { class: 'view', id: 'view-memory', role: 'tabpanel', 'aria-labelledby': 'tab-memory', hidden: true }, memList, memDetail);

// Settings view
const viewSettings = h('section', { class: 'view', id: 'view-settings', hidden: true, 'aria-label': 'Settings' });

const main = h('main', {}, viewChat, viewMemory, viewSettings);
put(root, header, banner, main, announcer);

/* ====================================================================== */
/* Header                                                                 */
/* ====================================================================== */

function renderHeader() {
  const st = S.state;
  const paused = !!st?.capture?.paused;

  // Tabs
  for (const [tab, v] of [
    [tabChat, 'chat'],
    [tabMemory, 'memory'],
  ]) {
    const sel = S.view === v;
    tab.setAttribute('aria-selected', String(sel));
    tab.tabIndex = sel || (S.view === 'settings' && v === 'chat') ? 0 : -1;
  }
  const n = st?.memory?.episodeCount ?? S.episodes?.length ?? 0;
  memCount.hidden = !n;
  memCount.textContent = String(n);
  settingsBtn.setAttribute('aria-pressed', String(S.view === 'settings'));

  // Capture toggle
  captureBtn.dataset.paused = String(paused);
  captureBtn.disabled = !st || S.pausing;
  captureBtn.setAttribute('aria-label', paused ? 'Capture paused. Resume' : 'Capture on. Pause');
  captureBtn.title = paused ? 'Resume noticing what you do in Chrome' : 'Pause noticing what you do in Chrome';
  put(captureBtn, h('span', { class: 'dot' }), paused ? 'Paused' : 'Watching', icon(paused ? 'play' : 'pause', 'sm'));

  renderStrip();
}

function renderStrip() {
  const st = S.state;
  const m = model();
  const work = st?.work;
  const note = S.liveNote;
  const paused = !!st?.capture?.paused;

  let whereLabel = 'On device';
  let live = [];
  let time = '';
  let clickable = false;
  let working = false;

  if (!st) {
    whereLabel = 'On device';
    live = ['Getting ready…'];
  } else if (m !== 'ready') {
    whereLabel =
      m === 'downloading'
        ? `Downloading model${S.download.progress != null ? ` ${Math.round(S.download.progress * 100)}%` : ''}`
        : m === 'downloadable'
          ? 'Model needed'
          : m === 'unavailable'
            ? 'Model unavailable'
            : 'Checking model';
    live = [paused ? 'Capture paused.' : m === 'unavailable' ? 'Notes can’t be written on this computer yet.' : 'Notes start once the model is ready.'];
  } else if (work?.busy && work.doing === 'agent') {
    working = true;
    live = ['Answering you…'];
    if (work.waiting > 0) live.push(h('span', { class: 'live-q' }, ` ${plural(work.waiting, 'note')} waiting`));
  } else if (work?.busy && work.doing === 'note') {
    working = true;
    live = ['Filing a note…'];
  } else if (paused) {
    live = ['Paused. Nothing new is being noticed.'];
  } else if (note) {
    live = [
      h('span', { class: 'live-a' }, h('span', { class: 'live-pre' }, 'Noticed: '), h('b', { text: str(note.subject) || str(note.note) })),
      note.episodeTitle && h('span', { class: 'live-b' }, `· ${str(note.episodeTitle)}`),
    ];
    time = agoShort(note.t);
    clickable = typeof note.episodeId === 'number';
  } else {
    live = ['Nothing noticed yet.'];
  }

  const el = h(
    clickable ? 'button' : 'div',
    {
      class: `strip${S.freshNote ? ' fresh' : ''}`,
      type: clickable ? 'button' : null,
      'data-model': st ? m : 'none',
      'data-working': working || null,
      title: clickable ? `Open “${str(note.episodeTitle)}”` : null,
      onclick: clickable ? () => openEpisodeFrom(note.episodeId) : null,
    },
    h('span', { class: 'where' }, icon('chip'), h('span', { class: 'where-label' }, whereLabel)),
    h('span', { class: 'live' }, live.map((x) => (typeof x === 'string' ? h('span', {}, x) : x))),
    time && h('span', { class: 'live-time' }, time),
  );
  // Keep focus if the strip was focused while it re-renders.
  const old = stripRef.current;
  const hadFocus = document.activeElement === old;
  old.replaceWith(el);
  stripRef.current = el;
  if (hadFocus && clickable) el.focus();
  S.freshNote = false;
}
const stripRef = { current: strip };

function onTabKey(e) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const next = S.view === 'memory' ? 'chat' : 'memory';
  show(next);
  (next === 'chat' ? tabChat : tabMemory).focus();
}

/* ====================================================================== */
/* Banner                                                                 */
/* ====================================================================== */

function renderBanner() {
  const c = S.conn;
  if (c === 'ok' || c === 'connecting') {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  if (c === 'none') {
    put(banner, h('p', {}, 'This page needs to be opened as the extension’s side panel.'));
  } else if (c === 'waiting') {
    put(banner, icon('spin', 'spin'), h('p', {}, 'Getting ready. This can take a few seconds after Chrome starts.'));
  } else {
    put(banner, 
      icon('alert', 'warn-i'),
      h('p', {}, 'The extension isn’t answering yet. Still trying.'),
      h('button', { type: 'button', onclick: retryNow }, 'Try now'),
    );
  }
}

/* ====================================================================== */
/* Views                                                                  */
/* ====================================================================== */

function show(view) {
  if (view !== 'settings' && S.view !== 'settings') S.prevView = view;
  if (view === 'settings' && S.view !== 'settings') S.prevView = S.view;
  S.view = view;
  viewChat.hidden = view !== 'chat';
  viewMemory.hidden = view !== 'memory';
  viewSettings.hidden = view !== 'settings';
  if (view !== 'settings') S.clearArmed = false;
  renderHeader();
  if (view === 'memory') {
    loadEpisodes();
    renderMemory();
  }
  if (view === 'settings') renderSettings();
  if (view === 'chat') renderChat();
}

/* ====================================================================== */
/* State updates                                                          */
/* ====================================================================== */

function applyState(st) {
  if (!st || typeof st !== 'object') return;
  const prev = S.state;
  S.state = st;
  const last = st.memory?.lastNote;
  if (last && (!S.liveNote || last.t >= S.liveNote.t)) S.liveNote = last;
  if (!last && st.memory && st.memory.episodeCount === 0) S.liveNote = null;
  if (model() === 'ready' && S.download.active) S.download = { active: false, progress: null, error: '' };

  renderHeader();
  if (prev && prev.model?.status !== 'ready' && st.model?.status === 'ready') announce('The on-device model is ready.');
  if (!prev || prev.model?.status !== st.model?.status) renderChat();
  else updateComposer();
  // Live wording of a waiting request depends on work.
  for (const t of S.turns) if (t.status === 'running' || t.status === 'sending') renderTurn(t);
  if (S.view === 'settings') renderSettings();
  if (prev && prev.memory?.episodeCount !== st.memory?.episodeCount) scheduleEpisodes();
  // The empty chat screen says whether memory is empty and whether capture is
  // paused, so redraw it when either changes while it is showing.
  const memoryChanged = prev?.memory?.episodeCount !== st.memory?.episodeCount;
  const pauseChanged = prev?.capture?.paused !== st.capture?.paused;
  if (prev && !chatEmpty.hidden && (memoryChanged || pauseChanged)) renderEmptyChat();
}

function onNote(note) {
  if (!note || typeof note !== 'object') return;
  S.liveNote = note;
  S.freshNote = true;
  renderStrip();
  scheduleEpisodes();
  if (S.openId != null && note.episodeId === S.openId) loadDetail(S.openId, { quiet: true });
}

/* ====================================================================== */
/* Chat                                                                   */
/* ====================================================================== */

const EXAMPLES = [
  'Where did I leave off yesterday?',
  'What was I comparing earlier today?',
  'Draft a follow-up email about my last application',
];

function renderChat() {
  const ready = modelReady();
  put(modelSlot, ready || !S.state ? '' : modelCard());
  modelSlot.hidden = ready || !S.state;
  turnsEl.hidden = !ready && !!S.state;
  chatEmpty.hidden = (!ready && !!S.state) || S.turns.length > 0;
  if (!chatEmpty.hidden) renderEmptyChat();
  composer.hidden = !ready && !!S.state;
  updateComposer();
}

function renderEmptyChat() {
  const empty = S.state?.memory?.episodeCount === 0;
  put(chatEmpty, 
    h('h2', {}, 'Ask about what you’ve been doing'),
    h('p', {}, 'Answers come from the notes this extension keeps on your computer.'),
    empty &&
      h(
        'p',
        { class: 'first-run' },
        S.state?.capture?.paused
          ? 'Memory is empty and capture is paused. Resume it to start keeping notes.'
          : 'Memory is empty so far. As you use Chrome, short notes appear in Memory, grouped into episodes. Come back after a few minutes of work.',
      ),
    h(
      'ul',
      { class: 'examples', 'aria-label': 'Example requests' },
      EXAMPLES.map((text) =>
        h('li', {}, h('button', { type: 'button', disabled: !S.state, onclick: () => startTurn(text) }, h('span', {}, text), icon('arrow', 'sm'))),
      ),
    ),
    h(
      'dl',
      { class: 'how' },
      howRow('chip', 'Notes', 'Written on this device as you browse.'),
      howRow('chip', 'Answers', 'Worked out on this device from those notes.'),
      howRow('cloud', 'Writing help', 'Would need a cloud model. You see exactly what would be sent; in this version nothing is.', 'cloud'),
    ),
  );
}

function howRow(ic, term, desc, cls = '') {
  return h('div', {}, h('span', { class: `ico ${cls}` }, icon(ic)), h('dt', {}, term), h('dd', {}, desc));
}

/* ----- turns ----- */

let idSeq = 0;
function newId(prefix) {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq}-${Math.random().toString(36).slice(2, 7)}`;
}
S.conversationId = newId('conv');

// Clears the thread and starts a fresh conversationId, so the core uses no earlier context.
function newConversation() {
  const running = activeTurn();
  if (running) cancelTurn(running);
  S.conversationId = newId('conv');
  for (const t of S.turns) t.el?.remove();
  S.turns = [];
  S.byReq.clear();
  textarea.value = '';
  autosize();
  renderChat();
  textarea.focus();
  announce('New conversation.');
}

function startTurn(text) {
  text = str(text).trim();
  if (!text || activeTurn() || !modelReady()) return;
  const turn = {
    id: newId('req'), // the requestId
    conv: S.conversationId,
    text,
    steps: [],
    status: 'sending',
    startedAt: Date.now(),
    lastAt: Date.now(),
    expanded: false,
    el: null,
    failText: '',
  };
  S.turns.push(turn);
  S.byReq.set(turn.id, turn);
  chatEmpty.hidden = true;
  renderTurn(turn);
  scrollToEnd(true);
  updateComposer();
  ensureTicker();

  request('ask', { conversationId: turn.conv, requestId: turn.id, text }, { patience: 20_000, once: true })
    .then(() => {
      if (turn.status === 'sending') {
        turn.status = 'running';
        renderTurn(turn);
      }
    })
    .catch(() => {
      if (turn.status !== 'sending' && turn.status !== 'running') return;
      turn.status = 'failed';
      turn.failText = 'The extension didn’t answer, so your request wasn’t sent.';
      renderTurn(turn);
      updateComposer();
    });
}

const KINDS = new Set(['search', 'open', 'ask', 'answer', 'handoff', 'error']);

function onStep(conversationId, requestId, step) {
  if (conversationId !== S.conversationId || !step || typeof step !== 'object') return; // another panel's, or an old conversation
  const turn = S.byReq.get(requestId);
  if (!turn || turn !== S.turns.at(-1)) return; // only the current request's steps count
  if (turn.status === 'done' || turn.status === 'cancelled' || turn.status === 'failed') return;

  const s = {
    kind: KINDS.has(step.kind) ? step.kind : 'other',
    text: str(step.text),
    detail: step.detail == null ? '' : str(step.detail),
    episodeId: typeof step.episodeId === 'number' ? step.episodeId : null,
    source: step.source === 'code' ? 'code' : 'on_device',
    ms: typeof step.ms === 'number' ? step.ms : null,
    final: !!step.final,
    options: Array.isArray(step.options) ? step.options.map(str).filter(Boolean).slice(0, 3) : null,
    at: Date.now(),
  };
  const wasNear = nearEnd();
  turn.steps.push(s);
  turn.lastAt = s.at;

  if (s.kind === 'ask' && s.final) {
    turn.status = 'asking';
    announce(`Question: ${s.text}`);
  } else if (s.final) {
    turn.status = 'done';
    turn.expanded = false;
    announce(s.kind === 'answer' ? 'Answer ready.' : s.kind === 'handoff' ? 'Ready to hand to a cloud model. Nothing was sent.' : 'Something went wrong.');
  } else {
    turn.status = 'running';
  }
  renderTurn(turn);
  updateComposer();
  if (turn.status === 'done' && wasNear) revealTurn(turn);
  else scrollToEnd(wasNear);
  if (turn.status === 'asking') textarea.focus();
}

function sendReply(turn, text) {
  text = str(text).trim();
  if (!text || turn.status !== 'asking') return;
  turn.steps.push({ kind: 'reply', text, at: Date.now(), local: true });
  turn.status = 'running';
  turn.lastAt = Date.now();
  renderTurn(turn);
  updateComposer();
  scrollToEnd(true);
  textarea.focus();
  request('reply', { conversationId: turn.conv, requestId: turn.id, text }, { patience: 20_000, once: true }).catch(() => {
    if (turn.status !== 'running') return;
    turn.status = 'failed';
    turn.failText = 'The extension didn’t answer, so your reply wasn’t sent.';
    renderTurn(turn);
    updateComposer();
  });
}

function cancelTurn(turn) {
  if (!turn) return;
  turn.status = 'cancelled';
  renderTurn(turn);
  updateComposer();
  announce('Stopped.');
  textarea.focus();
  request('cancel', { conversationId: turn.conv }, { patience: 10_000 }).catch(() => {});
}

function renderTurn(turn) {
  const el = buildTurn(turn);
  const old = turn.el;
  const focusKey = old && old.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
  if (old) old.replaceWith(el);
  else turnsEl.append(el);
  turn.el = el;
  if (focusKey) el.querySelector(`[data-fk="${focusKey}"]`)?.focus();
}

function buildTurn(turn) {
  const steps = turn.steps;
  const last = steps.at(-1);
  const finished = turn.status === 'done' && last && last.final && last.kind !== 'ask';
  const agent = h('div', { class: 'agent' });

  if (finished) {
    const before = steps.slice(0, -1);
    if (before.length) {
      const listId = `trail-${turn.id}`;
      agent.append(trailToggle(turn, before, last, listId));
      const list = stepList(before, turn);
      list.id = listId;
      list.hidden = !turn.expanded;
      agent.append(list);
    }
    agent.append(finalBlock(last, turn));
  } else if (steps.length) {
    agent.append(stepList(steps, turn));
  }

  if (turn.status === 'running' || turn.status === 'sending') agent.append(workingRow(turn));
  if (turn.status === 'cancelled') agent.append(h('p', { class: 'stopped' }, 'Stopped. Nothing more will happen for this request.'));
  if (turn.status === 'failed') {
    agent.append(
      errorBlock('Couldn’t reach the extension', turn.failText, () => retryTurn(turn), null),
    );
  }

  return h(
    'article',
    { class: 'turn', 'data-status': turn.status, 'aria-label': `Request: ${turn.text}` },
    h('div', { class: 'user-msg' }, h('p', {}, turn.text)),
    agent,
  );
}

function retryTurn(turn) {
  if (activeTurn()) return;
  startTurn(turn.text);
}

function stepList(steps, turn) {
  return h(
    'ol',
    { class: 'steps' },
    steps.map((s) => stepRow(s, turn)),
  );
}

function stepRow(s, turn) {
  if (s.kind === 'reply') return h('li', { class: 'step reply' }, h('p', { class: 'reply-bubble' }, s.text));
  if (s.kind === 'ask' && turn.status === 'asking' && s === turn.steps.at(-1)) return h('li', {}, questionBlock(s, turn));

  let ic = 'check';
  let title;
  switch (s.kind) {
    case 'search':
      ic = 'search';
      title = ['Searched memory for ', h('q', {}, s.text)];
      break;
    case 'open':
      ic = 'open';
      title = ['Opened ', epLink(s.text, s.episodeId, 'ep')];
      break;
    case 'ask':
      ic = 'ask';
      title = ['Asked you: ', s.text];
      break;
    case 'handoff':
      ic = 'cloud';
      title = ['Prepared a request for a cloud model (not sent)'];
      break;
    case 'error':
      ic = 'alert';
      title = [s.text];
      break;
    default:
      title = [s.text];
  }
  return h(
    'li',
    { class: `step ${s.kind}` },
    h('span', { class: 'step-icon' }, icon(ic)),
    h('p', { class: 'step-title' }, title),
    h('span', { class: 'step-meta', title: `At ${clock(s.at)}` }, marker(s.source), stepTime(s)),
    s.detail && s.kind !== 'ask' && h('p', { class: 'step-detail' }, s.detail),
  );
}

function marker(source, label) {
  const code = source === 'code';
  const cloud = source === 'cloud';
  return h(
    'span',
    {
      class: `marker ${code ? 'code' : cloud ? 'cloud' : 'device'}`,
      title: code ? 'Done by the extension’s own code, on this device' : cloud ? 'Would use a cloud model' : 'Done by the model on this device',
    },
    icon(code ? 'code' : cloud ? 'cloud' : 'chip'),
    h('span', { class: 'marker-label' }, label ?? (code ? 'code' : cloud ? 'cloud' : 'on-device')),
  );
}

function epLink(title, id, cls = '') {
  const t = str(title) || 'an episode';
  if (typeof id !== 'number') return h('span', { class: cls }, t);
  // An anchor, not a button, so a long title wraps inline with the words around it.
  // The href is built from the numeric id only.
  return h(
    'a',
    {
      href: `#episode-${Number(id)}`,
      class: `link ${cls}`,
      title: 'Open in Memory',
      onclick: (e) => {
        e.preventDefault();
        openEpisodeFrom(id);
      },
    },
    t,
  );
}

function trailSummary(steps) {
  const searches = steps.filter((s) => s.kind === 'search').length;
  const opens = steps.filter((s) => s.kind === 'open').length;
  const asks = steps.filter((s) => s.kind === 'ask').length;
  const parts = [];
  if (searches) parts.push(searches === 1 ? 'searched' : `searched ${searches} times`);
  if (asks) parts.push(asks === 1 ? 'asked you' : `asked you ${asks} times`);
  if (opens) parts.push(`opened ${plural(opens, 'episode')}`);
  const other = steps.filter((s) => !['search', 'open', 'ask', 'reply'].includes(s.kind)).length;
  if (other) parts.push(plural(other, 'other step'));
  if (parts.length === 1 && searches === 1) parts[0] = 'searched memory';
  const text = parts.join(', ') || 'steps';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function trailToggle(turn, before, last, listId) {
  const counted = before.filter((s) => s.kind !== 'reply');
  const total = [...counted, last].reduce((sum, s) => sum + (typeof s.ms === 'number' && s.ms < 1e11 ? s.ms : 0), 0);
  return h(
    'button',
    {
      type: 'button',
      class: 'trail',
      'data-fk': 'trail',
      'aria-expanded': String(turn.expanded),
      'aria-controls': listId,
      onclick: () => {
        turn.expanded = !turn.expanded;
        renderTurn(turn);
      },
    },
    icon('chev', 'sm chev'),
    h('span', { class: 'trail-text' }, trailSummary(before)),
    h('span', { class: 'sr-only' }, `, ${plural(counted.length + 1, 'step')}. Show steps`),
    total > 0 && h('span', { class: 'trail-meta', title: `${plural(counted.length + 1, 'step')}, ${duration(total)} in all` }, duration(total)),
  );
}

function workingRow(turn) {
  const w = S.state?.work;
  const queued = !!w?.busy && w.doing === 'note';
  const label = queued ? 'Finishing a background note first' : turn.steps.length ? 'Working on the next step' : 'Thinking on this device';
  const row = h(
    'div',
    { class: 'working', role: 'status' },
    h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    h('span', {}, label),
    h('span', { class: 'elapsed', 'data-since': String(turn.lastAt) }, elapsedText(turn.lastAt)),
    h('span', { class: 'working-hint', hidden: Date.now() - turn.lastAt < 6000 }, 'The first request after Chrome starts can take a little longer.'),
  );
  return row;
}

function elapsedText(since) {
  const s = Math.floor((Date.now() - since) / 1000);
  return s >= 2 ? `${s} s` : '';
}

function questionBlock(s, turn) {
  const options = s.options?.length ? s.options : quickReplies(s.text);
  return h(
    'div',
    { class: 'question', role: 'group', 'aria-label': 'Question from the assistant' },
    h('p', { class: 'question-text' }, s.text),
    options.length > 0 &&
      h(
        'div',
        { class: 'quick' },
        options.map((o, i) => h('button', { type: 'button', 'data-fk': `q${i}`, onclick: () => sendReply(turn, o) }, o)),
      ),
    h(
      'p',
      { class: 'question-foot' },
      marker(s.source),
      stepTime(s),
      h('span', {}, options.length ? '· or type a reply below' : '· type your reply below'),
    ),
  );
}

// The contract has no options on an ask step, so offer quick replies only for
// a plain "A or B?" question, and always keep free text.
function quickReplies(q) {
  const m = /^\s*(?:(?:is it|was it|do you mean|did you mean|you mean)\s+)?(.+?),?\s+or\s+(.+?)\s*\?\s*$/i.exec(str(q));
  if (!m) return [];
  let a = m[1].trim();
  const b = m[2].trim();
  if (a.includes(', ')) a = a.slice(a.lastIndexOf(', ') + 2);
  if (!a || !b || a.length > 48 || b.length > 48 || /\sor\s/i.test(b) || /[.!?:;]/.test(a + b)) return [];
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  return [cap(a), cap(b)];
}

function finalBlock(s, turn) {
  if (s.kind === 'handoff') return handoffBlock(s);
  if (s.kind === 'error') return errorBlock('Something went wrong', s.text, () => retryTurn(turn), s);
  return answerBlock(s);
}

function episodeTitleFor(turn, id) {
  const fromStep = turn?.steps.find((x) => x.kind === 'open' && x.episodeId === id);
  if (fromStep) return fromStep.text;
  return S.episodes?.find((e) => e.id === id)?.title ?? '';
}

function answerBlock(s) {
  const turn = S.turns.find((t) => t.steps.includes(s));
  const title = s.episodeId != null ? episodeTitleFor(turn, s.episodeId) : '';
  return h(
    'div',
    { class: 'answer' },
    h('p', { class: 'answer-text' }, s.text),
    h(
      'div',
      { class: 'answer-foot' },
      marker(s.source, s.source === 'code' ? 'code' : 'answered on-device'),
      stepTime(s) && h('span', {}, stepTime(s)),
      s.episodeId != null && h('span', { class: 'from' }, 'From ', epLink(title || 'this episode', s.episodeId)),
    ),
  );
}

function handoffBlock(s) {
  const pre = h('pre', { class: 'handoff-text', tabindex: '0', 'aria-label': 'Text that would be sent' }, s.text);
  const copyBtn = h('button', { type: 'button', 'data-fk': 'copy' }, icon('copy', 'sm'), 'Copy text');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(s.text);
      put(copyBtn, icon('check', 'sm'), 'Copied');
    } catch {
      // No clipboard access: select the text so the keyboard shortcut copies it.
      const range = document.createRange();
      range.selectNodeContents(pre);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      put(copyBtn, 'Selected, press Ctrl+C or ⌘C');
    }
    setTimeout(() => copyBtn.isConnected && put(copyBtn, icon('copy', 'sm'), 'Copy text'), 3000);
  });
  return h(
    'section',
    { class: 'handoff', 'aria-label': 'Would hand to a cloud model. Not sent.' },
    h('div', { class: 'handoff-head' }, icon('cloud'), h('h3', {}, 'Would hand to a cloud model'), h('span', { class: 'not-sent' }, 'Not sent')),
    h(
      'p',
      { class: 'handoff-why' },
      'This needs writing help from a cloud model, which isn’t connected in this version. Nothing has left this device. This is exactly what would be sent:',
    ),
    pre,
    h('div', { class: 'handoff-foot' }, copyBtn, marker(s.source, s.source === 'code' ? 'code' : 'prepared on-device'), stepTime(s) && h('span', {}, stepTime(s))),
  );
}

function errorBlock(title, text, onRetry, step) {
  return h(
    'div',
    { class: 'error-block' },
    icon('alert'),
    h('div', {}, h('strong', {}, title), text && h('p', {}, text)),
    h(
      'div',
      { class: 'error-actions' },
      onRetry && h('button', { type: 'button', 'data-fk': 'retry', onclick: onRetry, disabled: !!activeTurn() }, 'Try again'),
      step && marker(step.source),
      step && stepTime(step) && h('span', {}, stepTime(step)),
    ),
  );
}

/* ----- composer ----- */

function updateComposer() {
  const turn = activeTurn();
  const mode = turn?.status === 'asking' ? 'reply' : turn ? 'running' : 'idle';
  composer.dataset.mode = mode;

  if (mode === 'reply') {
    const q = turn.steps.at(-1)?.text ?? '';
    replyTo.hidden = false;
    put(replyTo, 
      h('span', {}, 'Replying to: ', q),
      h('button', { type: 'button', onclick: () => cancelTurn(turn) }, 'Skip question'),
    );
    textarea.placeholder = 'Type your reply…';
    textarea.setAttribute('aria-label', `Reply to: ${q}`);
  } else {
    replyTo.hidden = true;
    put(replyTo);
    textarea.placeholder = mode === 'running' ? 'Working on it…' : S.turns.length ? 'Ask a follow-up…' : 'Ask about what you’ve been doing…';
    textarea.setAttribute('aria-label', 'Ask about your episodes');
  }

  if (mode === 'running') {
    sendBtn.className = 'send stop';
    sendBtn.type = 'button';
    sendBtn.setAttribute('aria-label', 'Stop');
    sendBtn.title = 'Stop (Esc)';
    sendBtn.disabled = false;
    put(sendBtn, icon('stop', 'fill'));
    sendBtn.onclick = () => cancelTurn(activeTurn());
  } else {
    sendBtn.className = 'send';
    sendBtn.type = 'submit';
    sendBtn.setAttribute('aria-label', mode === 'reply' ? 'Send reply' : 'Send');
    sendBtn.title = mode === 'reply' ? 'Send reply' : 'Send';
    sendBtn.disabled = !textarea.value.trim();
    put(sendBtn, icon('send'));
    sendBtn.onclick = null;
  }

  put(composerNote, 
    icon('chip'),
    h(
      'span',
      {},
      mode === 'running'
        ? 'Working on this device · Esc to stop'
        : mode === 'reply'
          ? 'Your reply stays on this device'
          : S.turns.length
            ? 'Answered on this device'
            : 'Answered on this device from your memory',
    ),
    S.turns.length > 0 &&
      h(
        'button',
        { type: 'button', class: 'new-conv', title: 'Clear this conversation and start a new one', onclick: newConversation },
        icon('plus', 'sm'),
        'New conversation',
      ),
  );
}

function onSubmit(e) {
  e.preventDefault();
  const text = textarea.value.trim();
  if (!text) return;
  const turn = activeTurn();
  if (turn?.status === 'asking') sendReply(turn, text);
  else if (!turn) startTurn(text);
  else return; // still running: keep the draft
  textarea.value = '';
  autosize();
  updateComposer();
}

function autosize() {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, 140)}px`;
}

textarea.addEventListener('input', () => {
  autosize();
  if (composer.dataset.mode !== 'running') sendBtn.disabled = !textarea.value.trim();
});

textarea.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    if (composer.dataset.mode !== 'running') composer.requestSubmit();
  }
});

// Esc stops a running request from anywhere in the chat view.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || S.view !== 'chat' || composer.dataset.mode !== 'running' || e.defaultPrevented) return;
  e.preventDefault();
  cancelTurn(activeTurn());
});

/* ----- scrolling and ticking ----- */

function nearEnd() {
  return chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 80;
}

// When an answer lands, show the whole turn if it fits; otherwise start at the request.
function revealTurn(turn) {
  requestAnimationFrame(() => {
    if (!turn.el) return;
    if (turn.el.offsetHeight <= chatScroll.clientHeight) {
      chatScroll.scrollTop = chatScroll.scrollHeight;
      return;
    }
    chatScroll.scrollTop += turn.el.getBoundingClientRect().top - chatScroll.getBoundingClientRect().top - 4;
  });
}

function scrollToEnd(force) {
  if (force) requestAnimationFrame(() => (chatScroll.scrollTop = chatScroll.scrollHeight));
}

let ticker = 0;
function ensureTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    let any = false;
    for (const el of document.querySelectorAll('[data-since]')) {
      any = true;
      const since = Number(el.dataset.since);
      el.textContent = elapsedText(since);
      const hint = el.parentElement?.querySelector('.working-hint');
      if (hint) hint.hidden = Date.now() - since < 6000;
    }
    if (!any) {
      clearInterval(ticker);
      ticker = 0;
    }
  }, 1000);
}

// Relative times in the strip and the memory list.
setInterval(() => {
  renderStrip();
  if (S.view === 'memory' && S.openId == null) renderEpisodeList();
}, 30_000);

/* ====================================================================== */
/* Model not ready                                                        */
/* ====================================================================== */

function modelCard() {
  const m = model();
  const detail = str(S.state?.model?.detail);
  const hasMemory = (S.state?.memory?.episodeCount ?? 0) > 0;
  const memNote =
    hasMemory &&
    h(
      'p',
      { class: 'model-note' },
      'Your episodes are still in ',
      h('button', { type: 'button', class: 'link', onclick: () => show('memory') }, 'Memory'),
      '.',
    );

  if (m === 'downloadable' && !S.download.active) {
    const d = S.download;
    return h(
      'div',
      { class: 'model-card', 'data-status': m },
      h('div', { class: 'badge-icon' }, icon('download')),
      h('h2', {}, 'Download the on-device model'),
      h('p', {}, 'Chrome needs to download its built-in model once before it can write notes and answer here. After that, it all runs on this computer.'),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: 'primary', disabled: d.active, onclick: startDownload }, icon('download', 'sm'), d.active ? 'Starting…' : 'Download model'),
      ),
      d.error && h('p', { class: 'detail' }, d.error),
      h('p', { class: 'fine' }, 'Chrome fetches the model itself. It’s large, so a fast connection without data limits helps.'),
      memNote,
    );
  }

  if (m === 'downloading' || (m === 'downloadable' && S.download.active)) {
    const p = S.download.progress;
    const known = typeof p === 'number';
    return h(
      'div',
      { class: 'model-card', 'data-status': m },
      h('div', { class: 'badge-icon' }, icon('download')),
      h('h2', {}, 'Downloading the on-device model'),
      h('p', {}, 'You can keep using Chrome. This panel switches over by itself when the model is ready.'),
      h(
        'div',
        {
          class: `progress${known ? '' : ' indeterminate'}`,
          role: 'progressbar',
          'aria-label': 'Model download',
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': known ? String(Math.round(p * 100)) : null,
        },
        h('span', { style: known ? `width:${Math.max(2, Math.round(p * 100))}%` : null }),
      ),
      h('p', { class: 'progress-text' }, h('span', {}, known ? (p >= 1 ? 'Finishing up…' : 'Downloading') : 'Chrome is downloading'), known && h('span', {}, `${Math.round(p * 100)}%`)),
      memNote,
    );
  }

  if (m === 'unavailable') {
    return h(
      'div',
      { class: 'model-card', 'data-status': m },
      h('div', { class: 'badge-icon' }, icon('alert')),
      h('h2', {}, 'The on-device model isn’t available'),
      h('p', {}, 'Chrome’s on-device model isn’t available on this computer or in this Chrome version, so notes and answers are off.'),
      detail && h('p', { class: 'detail' }, detail),
      h('h3', {}, 'Things to check'),
      h(
        'ul',
        { class: 'checks' },
        h('li', {}, 'Chrome is up to date. Updating can help.'),
        h('li', {}, 'For Chrome’s own details, open ', h('code', {}, 'chrome://on-device-internals'), ' in a new tab.'),
        h('li', {}, 'On a work computer, your organisation may have turned it off.'),
      ),
      h('div', { class: 'actions' }, checkButton('recheck-card'), checkedNote()),
      memNote,
    );
  }

  return h(
    'div',
    { class: 'model-card', 'data-status': 'checking' },
    h('div', { class: 'badge-icon' }, icon('chip')),
    h('h2', {}, 'Checking the on-device model'),
    h('p', {}, 'This takes a moment.'),
    memNote,
  );
}

function recheck() {
  S.rechecking = true;
  renderChecks();
  request('recheck-model', {}, { patience: 20_000 })
    .then(applyState, () => {})
    .finally(() => {
      S.rechecking = false;
      S.checkedAt = Date.now();
      renderChecks();
    });
}

function renderChecks() {
  if (model() !== 'ready' && S.view === 'chat') renderChat();
  if (S.view === 'settings') renderSettings();
}

function checkButton(fk) {
  return h('button', { type: 'button', 'data-fk': fk, disabled: !!S.rechecking, onclick: recheck }, S.rechecking ? 'Checking…' : 'Check again');
}

function checkedNote() {
  return S.checkedAt && !S.rechecking ? h('span', { class: 'checked', role: 'status' }, `Checked at ${clock(S.checkedAt)}`) : null;
}

// Only this click may start the download: create() must be called directly in
// the click handler, with nothing awaited before it.
function startDownload() {
  const LM = globalThis.LanguageModel;
  if (!LM || typeof LM.create !== 'function') {
    S.download = { active: false, progress: null, error: 'This version of Chrome doesn’t offer the built-in model to extensions. Update Chrome and try again.' };
    renderChat();
    return;
  }
  S.download = { active: true, progress: null, error: '' };
  let told = false;
  let pending;
  try {
    pending = LM.create({
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => {
          const p = typeof e.total === 'number' && e.total > 1 ? e.loaded / e.total : e.loaded;
          S.download.progress = Math.max(0, Math.min(1, Number(p) || 0));
          if (!told) {
            told = true;
            recheck();
          }
          if (model() !== 'ready') renderChat();
          renderStrip();
        });
      },
    });
  } catch (e) {
    S.download = { active: false, progress: null, error: `The download didn’t start: ${str(e?.message || e)}` };
    renderChat();
    return;
  }
  renderChat();
  recheck();
  Promise.resolve(pending).then(
    (session) => {
      try {
        session?.destroy?.();
      } catch {
        /* nothing to clean up */
      }
      S.download = { active: false, progress: 1, error: '' };
      recheck();
    },
    (e) => {
      S.download = { active: false, progress: null, error: `The download stopped: ${str(e?.message || e)}` };
      renderChat();
      recheck();
    },
  );
}

/* ====================================================================== */
/* Memory                                                                 */
/* ====================================================================== */

let episodesTimer = 0;
let episodesLoading = false;

function scheduleEpisodes() {
  clearTimeout(episodesTimer);
  episodesTimer = setTimeout(loadEpisodes, 500);
}

async function loadEpisodes() {
  if (episodesLoading) return scheduleEpisodes();
  episodesLoading = true;
  try {
    const list = await request('list-episodes', {}, { patience: 60_000 });
    S.episodes = Array.isArray(list) ? list : [];
    S.episodesError = false;
  } catch {
    S.episodesError = S.episodes == null;
  } finally {
    episodesLoading = false;
  }
  renderHeader();
  if (S.view === 'memory') renderMemory();
}

function renderMemory() {
  const inDetail = S.openId != null;
  memList.hidden = inDetail;
  memDetail.hidden = !inDetail;
  if (inDetail) renderDetail();
  else renderEpisodeList();
}

function renderEpisodeList() {
  const eps = S.episodes;
  const st = S.state;
  memHead.hidden = !eps || eps.length === 0;
  filterInput.hidden = !eps || eps.length < 6;

  if (eps == null) {
    put(epListEl, h('p', { class: 'loading' }, S.episodesError ? 'Memory couldn’t be loaded yet. Still trying.' : 'Loading memory…'));
    return;
  }
  if (eps.length === 0) {
    const paused = !!st?.capture?.paused;
    put(epListEl, 
      h(
        'div',
        { class: 'mem-empty' },
        h('h2', {}, 'No episodes yet'),
        h(
          'p',
          {},
          paused
            ? 'Capture is paused, so nothing new is being noted.'
            : 'As you work in Chrome, the on-device model writes short notes and groups them into episodes, one per task. They’ll show up here.',
        ),
        paused && h('button', { type: 'button', onclick: togglePause }, 'Resume capture'),
      ),
    );
    return;
  }

  const notes = st?.memory?.burstCount ?? eps.reduce((n, e) => n + (e.burstCount || 0), 0);
  const q = S.filter.trim().toLowerCase();
  const shown = q
    ? eps.filter((e) => `${str(e.title)} ${str(e.about)} ${(e.sites ?? []).join(' ')}`.toLowerCase().includes(q))
    : eps;
  memSummary.textContent = q
    ? `${shown.length} of ${plural(eps.length, 'episode')}`
    : `${plural(eps.length, 'episode')} · ${plural(notes, 'note')}`;

  const focusId = document.activeElement?.dataset?.ep;
  const list = h(
    'ul',
    { class: 'ep-list' },
    shown.map((e) =>
      h(
        'li',
        {},
        h(
          'button',
          { type: 'button', class: 'ep-row', 'data-ep': String(e.id), onclick: () => openEpisode(e.id) },
          h('span', { class: 'ep-title-line' }, h('span', { class: 'ep-title' }, str(e.title) || 'Untitled episode'), e.active && h('span', { class: 'active-mark' }, 'Active')),
          e.about && h('span', { class: 'ep-about' }, str(e.about)),
          h('span', { class: 'ep-meta' }, [range(e.firstT, e.lastT), plural(e.burstCount || 0, 'note'), hostList(e.sites)].filter(Boolean).join(' · ')),
        ),
      ),
    ),
  );
  put(epListEl, shown.length ? list : h('p', { class: 'loading' }, 'No episodes match.'));
  if (focusId) epListEl.querySelector(`[data-ep="${CSS.escape(focusId)}"]`)?.focus();
}

function openEpisodeFrom(id) {
  if (S.view !== 'memory') show('memory');
  openEpisode(id);
}

function openEpisode(id) {
  S.openId = id;
  S.detail = undefined;
  renderMemory();
  loadDetail(id);
}

async function loadDetail(id, { quiet = false } = {}) {
  try {
    const d = await request('get-episode', { id }, { patience: 30_000 });
    if (S.openId !== id) return;
    S.detail = d && typeof d === 'object' ? d : null;
  } catch {
    if (S.openId !== id || quiet) return;
    S.detail = null;
  }
  if (S.view === 'memory') {
    const scroller = memDetail.querySelector('.scroll');
    const top = quiet && scroller ? scroller.scrollTop : 0;
    renderDetail();
    if (quiet) {
      const s2 = memDetail.querySelector('.scroll');
      if (s2) s2.scrollTop = top;
    } else {
      memDetail.querySelector('.detail-title')?.focus();
    }
  }
}

function closeEpisode() {
  const id = S.openId;
  S.openId = null;
  S.detail = undefined;
  renderMemory();
  epListEl.querySelector(`[data-ep="${CSS.escape(String(id))}"]`)?.focus();
}

function askAbout(title) {
  show('chat');
  textarea.value = `Where did I leave off with “${str(title)}”?`;
  autosize();
  updateComposer();
  textarea.focus();
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);
}

function renderDetail() {
  const d = S.detail;
  const bar = h(
    'div',
    { class: 'subbar' },
    h('button', { type: 'button', class: 'quiet back', onclick: closeEpisode }, icon('back'), 'Episodes'),
  );
  let body;
  if (d === undefined) body = h('p', { class: 'loading' }, 'Opening episode…');
  else if (d === null) body = h('div', { class: 'mem-empty' }, h('h2', {}, 'Not in memory'), h('p', {}, 'This episode isn’t in memory any more. It may have been cleared.'));
  else {
    const notes = Array.isArray(d.notes) ? d.notes : [];
    const pages = Array.isArray(d.pages) ? d.pages : [];
    const fields = Array.isArray(d.fields) ? d.fields : [];
    const askDisabled = !modelReady() || !!activeTurn();
    body = h(
      'div',
      { class: 'detail' },
      h('h2', { class: 'detail-title', tabindex: '-1' }, str(d.title) || 'Untitled episode'),
      d.active && h('p', { class: 'active-mark' }, 'Active in the last 30 minutes'),
      d.about && h('p', { class: 'detail-about' }, str(d.about)),
      h('p', { class: 'detail-meta' }, [range(d.firstT, d.lastT), plural(d.burstCount || notes.length, 'note'), (d.sites ?? []).map(str).join(', ')].filter(Boolean).join(' · ')),
      h(
        'div',
        { class: 'detail-actions' },
        h(
          'button',
          { type: 'button', class: 'primary', disabled: askDisabled, title: askDisabled ? (modelReady() ? 'Finish the current request first' : 'The on-device model isn’t ready') : null, onclick: () => askAbout(d.title) },
          icon('ask', 'sm'),
          'Ask about this',
        ),
      ),
      pages.length > 0 &&
        h('section', { class: 'section' }, h('h3', {}, 'Pages'), h('ul', { class: 'pages' }, pages.map((p) => h('li', {}, str(p))))),
      fields.length > 0 &&
        h('section', { class: 'section' }, h('h3', {}, 'Fields typed into'), h('ul', { class: 'chips' }, fields.map((f) => h('li', {}, str(f))))),
      h(
        'section',
        { class: 'section' },
        h('h3', {}, 'Notes', h('span', { class: 'count' }, String(notes.length))),
        notes.length
          ? h('ol', { class: 'notes' }, notes.map(noteRow))
          : h('p', { class: 'loading' }, 'No notes yet.'),
      ),
    );
  }
  put(memDetail, bar, h('div', { class: 'scroll' }, body));
}

function noteRow(n) {
  const today = startOfDay(n.t) === startOfDay(Date.now());
  return h(
    'li',
    {},
    h('span', { class: 'note-time' }, !today && h('span', { class: 'note-day' }, dayLabel(n.t)), n.t ? clock(n.t) : ''),
    h(
      'div',
      {},
      n.subject && h('p', { class: 'note-subject' }, str(n.subject)),
      h('p', { class: 'note-text' }, str(n.note)),
      HOW[n.how] && h('span', { class: `tag how-${n.how}`, title: 'How this note was filed' }, HOW[n.how]),
    ),
  );
}

/* ====================================================================== */
/* Settings                                                               */
/* ====================================================================== */

let clearTimer = 0;

function renderSettings() {
  const st = S.state;
  const paused = !!st?.capture?.paused;
  const m = model();
  const modelText = {
    ready: 'Ready, running on this computer',
    downloadable: 'Needs a one-time download',
    downloading: 'Downloading…',
    unavailable: 'Not available on this computer',
    checking: 'Checking…',
  }[m];

  const focusKey = viewSettings.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
  const scrollTop = viewSettings.querySelector('.scroll')?.scrollTop ?? 0;

  const clearBtn = h(
    'button',
    {
      type: 'button',
      class: `danger${S.clearArmed ? ' armed' : ''}`,
      'data-fk': 'clear',
      disabled: !st,
      onclick: onClear,
    },
    S.clearArmed ? 'Delete everything' : 'Clear memory…',
  );

  put(viewSettings, 
    h(
      'div',
      { class: 'subbar' },
      h('button', { type: 'button', class: 'quiet back', 'data-fk': 'back', onclick: () => show(S.prevView) }, icon('back'), 'Back'),
      h('h2', {}, 'Settings'),
    ),
    h(
      'div',
      { class: 'scroll' },
      h(
        'div',
        { class: 'settings' },
        h(
          'div',
          { class: 'set' },
          h(
            'div',
            { class: 'set-row' },
            h(
              'div',
              {},
              h('h3', { id: 'set-capture' }, 'Notice what I do in Chrome'),
              h('p', {}, paused ? 'Paused. Nothing new is recorded or noted.' : 'On. Pages, clicks and typing are recorded and turned into notes.'),
            ),
            h('button', {
              type: 'button',
              class: 'switch',
              role: 'switch',
              'data-fk': 'switch',
              'aria-checked': String(!paused),
              'aria-labelledby': 'set-capture',
              disabled: !st || S.pausing,
              onclick: togglePause,
            }),
          ),
        ),
        h(
          'div',
          { class: 'set' },
          h('h3', {}, 'On-device model'),
          h(
            'p',
            { class: 'model-line', 'data-status': m },
            h('span', { class: 'dot' }),
            modelText,
            m !== 'ready' && checkedNote(),
            m !== 'ready' && checkButton('recheck'),
          ),
        ),
        h(
          'div',
          { class: 'set' },
          h('h3', {}, 'What’s stored'),
          h('p', {}, 'A log of what you do in Chrome: pages you visit, what you click, and what you type and copy. Passwords, card numbers and one-time codes are hidden; other things you type and copy are kept. From the log, short notes about what you did, grouped into episodes.'),
          h('p', {}, 'All of it is stored on this computer. In this version nothing is sent anywhere: notes and answers come from Chrome’s on-device model, and anything that would need a cloud model is shown to you instead of sent.'),
          st &&
            h(
              'p',
              { class: 'stats' },
              h('b', {}, plural(st.memory?.episodeCount ?? 0, 'episode'), ' '),
              h('b', {}, plural(st.memory?.burstCount ?? 0, 'note'), ' '),
              h('b', {}, plural(st.capture?.eventCount ?? 0, 'event'), h('span', {}, ' in the log')),
            ),
        ),
        h(
          'div',
          { class: 'set' },
          h('h3', {}, 'Clear memory'),
          h('p', {}, S.clearArmed ? 'This deletes every episode, note and the activity log. It can’t be undone.' : 'Deletes episodes, notes and the activity log from this computer.'),
          h(
            'div',
            { class: 'clear-row' },
            clearBtn,
            S.clearArmed && h('button', { type: 'button', 'data-fk': 'clear-cancel', onclick: disarmClear }, 'Cancel'),
          ),
          S.clearMsg && h('p', { class: 'done-msg', role: 'status' }, S.clearMsg),
        ),
      ),
    ),
  );
  const scroller = viewSettings.querySelector('.scroll');
  if (scroller) scroller.scrollTop = scrollTop;
  if (focusKey) viewSettings.querySelector(`[data-fk="${focusKey}"]`)?.focus({ preventScroll: true });
}

function disarmClear() {
  clearTimeout(clearTimer);
  S.clearArmed = false;
  if (S.view === 'settings') renderSettings();
}

let armedAt = 0;

async function onClear() {
  if (!S.clearArmed) {
    S.clearArmed = true;
    armedAt = Date.now();
    S.clearMsg = '';
    renderSettings();
    clearTimeout(clearTimer);
    clearTimer = setTimeout(disarmClear, 8000);
    return;
  }
  // The confirm button appears where the first one was: ignore the second half of a double-click.
  if (Date.now() - armedAt < 600) return;
  clearTimeout(clearTimer);
  S.clearArmed = false;
  try {
    const st = await request('clear-memory', {}, { patience: 20_000 });
    S.episodes = [];
    S.openId = null;
    S.detail = undefined;
    S.liveNote = null;
    S.clearMsg = 'Memory cleared.';
    applyState(st);
    announce('Memory cleared.');
  } catch {
    S.clearMsg = 'The extension didn’t answer, so nothing was cleared. Try again in a moment.';
  }
  renderSettings();
  renderHeader();
}

async function togglePause() {
  const st = S.state;
  if (!st || S.pausing) return;
  const next = !st.capture?.paused;
  S.pausing = true;
  renderHeader();
  if (S.view === 'settings') renderSettings();
  try {
    const reply = await request('set-paused', { paused: next }, { patience: 15_000 });
    S.pausing = false;
    applyState(reply);
    announce(next ? 'Capture paused.' : 'Capture resumed.');
  } catch {
    S.pausing = false;
    renderHeader();
  }
  if (S.view === 'settings') renderSettings();
  if (S.view === 'memory') renderMemory();
  if (S.view === 'chat' && !chatEmpty.hidden) renderEmptyChat();
}

/* ====================================================================== */
/* Start                                                                  */
/* ====================================================================== */

let booting = false;
async function boot() {
  if (booting) return;
  booting = true;
  try {
    const st = await request('get-state', {}, { patience: 120_000 });
    applyState(st);
    loadEpisodes();
  } catch {
    if (S.conn !== 'none') setConn('lost');
  } finally {
    booting = false;
  }
}

show('chat');
renderBanner();
boot();
