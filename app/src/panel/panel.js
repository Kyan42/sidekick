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
  more: ['M5.5 12h.01', 'M12 12h.01', 'M18.5 12h.01'],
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
  resume: ['M9.5 14.5L4.5 9.5l5-5', 'M4.5 9.5h9.5a5.5 5.5 0 0 1 0 11h-3'],
  ring: ['M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z'],
  ringdot: ['M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M12 10.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5z'],
  external: ['M13.5 5.5h5v5', 'M18.5 5.5l-7 7', 'M16.5 13.5v5h-11v-11h5'],
  close: ['M7 7l10 10M17 7L7 17'],
  calendar: ['M5 6.5h14v12.5H5z', 'M5 10.5h14', 'M9 4.5v4M15 4.5v4'],
  bell: ['M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5h-14z', 'M10.25 20.5h3.5'],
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

// "3 hours ago", "yesterday at 4:10 PM": for sentences such as "Last worked on …".
function agoLong(t) {
  if (!t) return '';
  const d = Date.now() - t;
  if (d < 60_000) return 'a moment ago';
  if (d < 60 * MIN) return `${plural(Math.round(d / MIN), 'minute')} ago`;
  if (d < 12 * 60 * MIN && startOfDay(t) === startOfDay(Date.now())) {
    const hrs = Math.round(d / (60 * MIN));
    return hrs <= 1 ? 'about an hour ago' : `${hrs} hours ago`;
  }
  return `${dayLabel(t).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())} at ${clock(t)}`;
}

// "2:40 PM" today, otherwise "Yesterday 2:40 PM" or "Mon 2:40 PM".
function dayTime(t) {
  return startOfDay(t) === startOfDay(Date.now()) ? clock(t) : `${dayLabel(t)} ${clock(t)}`;
}

// dayTime inside a sentence: "at 2:40 PM", "yesterday at 2:40 PM", "Mon at 2:40 PM".
function inText(t) {
  return startOfDay(t) === startOfDay(Date.now()) ? `at ${clock(t)}` : `${dayLabel(t).replace(/^Yesterday$/, 'yesterday')} at ${clock(t)}`;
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
  standing: 'email or calendar',
  new: 'started this episode',
};

/* ====================================================================== */
/* State                                                                  */
/* ====================================================================== */

const S = {
  view: 'home', // 'home' | 'chat' | 'memory' | 'settings'
  prevView: 'home',
  attentionT: null, // the `State.attention` already acted on
  focusPick: null, // a Set of task ids while the person is choosing what to focus on, else null
  mergeInto: null, // { from, into }: the task picked in a hidden task's "Merge into…", until Merge is pressed
  memTab: 'mine', // All tasks: 'mine' (the person's tasks) | 'hidden'
  hiddenEpisodes: null, // the hidden tasks, loaded while that tab shows
  editTask: null, // the id of the user task whose name and description are being edited
  showDone: false, // the home card's "done this week" rows are open
  detailFrom: 'home', // where a task page was opened from, so Back returns there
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
  exporting: false,
  exportMsg: '',
  pausing: false,
  // Reminders (State.nudge). All of these are keyed by the reminder's id.
  nudgeGone: '', // acted on here: stays hidden even if a later state still carries it
  nudgeSeen: '', // 'seen' already sent
  nudgeTold: '', // arrival already announced
  nudgeMsg: '', // a short line shown after "Don't remind me"
  nudgeSaving: false, // a set-nudge-options request is on its way
  // Background research (State.research). Offer keys are `${episodeId}:${t}`.
  rs: {
    offerGone: '', // offer acted on here: stays hidden even if a later state still carries it
    offerTold: '', // arrival already announced
    front: 'nudge', // which card is shown in full when a reminder and an offer both wait
    drafts: new Map(), // episodeId -> the person's edited question
    sending: new Set(), // episodeIds with a 'send' on its way from this panel
    notSent: new Map(), // episodeId -> why the last 'send' was not sent
    sent: null, // { episodeId, title, subject, phase } for a send made in this panel
    log: null, // ResearchSent[] | null while loading
    logError: false,
    saving: false, // a set-research-options request is on its way
    focus: null, // episode id whose Research section gets focus once it opens
  },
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

// Footer, under the ask box: the capture switch, where things run, settings.
const captureBtn = h('button', { class: 'capture', type: 'button', onclick: togglePause });
const settingsBtn = h(
  'button',
  { class: 'icon-btn', type: 'button', 'aria-label': 'Settings', title: 'Settings', 'aria-pressed': 'false', onclick: () => show(S.view === 'settings' ? S.prevView : 'settings') },
  icon('sliders'),
);
const foot = h(
  'footer',
  { class: 'foot' },
  captureBtn,
  h('span', { class: 'where-note', title: 'Notes, tasks and answers stay on this computer' }, icon('chip', 'sm'), 'On this device'),
  settingsBtn,
);

const banner = h('div', { class: 'banner', role: 'status', hidden: true });

// Home view: the one task you're on (State.current) in a card with the owl
// perched on it, then a quiet list of your other tasks. The parts are built once
// and patched, so the owl's animation is never restarted by a redraw.
const homeModel = h('div', { class: 'home-model' });
const homeWait = h('p', { class: 'home-wait', hidden: true });
// The top line: a waiting reminder or research offer, otherwise the greeting.
const homeGreet = h('div', { class: 'home-greet' });
const owlPerch = h('div', { class: 'owl-perch' });
const nowBody = h('div', { class: 'now-body' });
const nowCard = h('div', { class: 'task-card now-card' }, owlPerch, nowBody);
const otherHead = h('h2', { class: 'other-head' }, 'Also on the go');
const homeRows = h('div', { class: 'task-rows' });
const homeDone = h('div', { class: 'task-rows done-rows', hidden: true });
const homeFoot = h('div', { class: 'card-foot' });
const otherList = h('section', { class: 'other', 'aria-label': 'Your other tasks' }, otherHead, homeRows, homeDone, homeFoot);
// Adding a task: the person names what they are working on (and may describe it); Sidekick
// only files notes into the tasks listed. Built once, so a redraw never loses what is typed.
const addTitle = h('input', { type: 'text', class: 'add-title', maxlength: '80', placeholder: 'Add a task you’re working on', 'aria-label': 'Task name', autocomplete: 'off' });
const addDesc = h('input', { type: 'text', class: 'add-desc', maxlength: '300', placeholder: 'Description (optional)', 'aria-label': 'Task description, optional', autocomplete: 'off' });
const addButton = h('button', { type: 'submit', class: 'primary' }, 'Add');
const addMore = h('div', { class: 'add-more', hidden: true }, addDesc, addButton);
const addMsg = h('p', { class: 'add-msg', role: 'status', hidden: true });
const addForm = h('form', { class: 'add-task', onsubmit: submitTask }, addTitle, addMore, addMsg);
addTitle.addEventListener('input', () => {
  addMore.hidden = !addTitle.value.trim() && !addDesc.value.trim();
  addMsg.hidden = true;
});

async function submitTask(ev) {
  ev.preventDefault();
  const title = addTitle.value.trim();
  if (!title || addButton.disabled) return;
  addButton.disabled = true;
  try {
    const r = await request('add-task', { title, desc: addDesc.value.trim() });
    if (!r?.ok) throw new Error('not added');
    addTitle.value = '';
    addDesc.value = '';
    addMore.hidden = true;
    addMsg.hidden = true;
    await loadEpisodes();
    addTitle.focus();
  } catch {
    addMsg.textContent = 'That task couldn’t be added yet. Try again in a moment.';
    addMsg.hidden = false;
  } finally {
    addButton.disabled = false;
  }
}
// The way back into a conversation once there is one (the chat is otherwise
// reached only by asking).
const homeConv = h('button', { type: 'button', class: 'conv-link', hidden: true, onclick: () => show('chat') });
// Focus mode: off, it is one quiet button; picking, the person ticks which tasks to focus on; on, it
// says what is in focus and whether the page in front is on track.
const focusBox = h('section', { class: 'focus-box', 'aria-label': 'Focus mode' });
// A hidden task the model thinks is part of one of the person's tasks: a pointer to where they can answer.
const homeSuggest = h('button', { type: 'button', class: 'suggest-link', hidden: true, onclick: () => (showAllTasks(), setMemTab('hidden')) });
const homeMain = h('div', { class: 'home-main' }, homeGreet, nowCard, focusBox, otherList, addForm, homeSuggest, homeConv);

const taskTitle = (id) => str(S.episodes?.find((e) => e.id === id)?.title) || 'one of your tasks';

const FOCUS_STATUS = {
  on: 'On track',
  off: 'Off track',
  checking: 'Checking this page…',
  neutral: 'In between pages',
  away: 'Away from Chrome',
};

function renderFocus() {
  const f = S.state?.focus;
  const tasks = S.episodes ?? [];
  focusBox.hidden = !f || (!f.on && tasks.length === 0);
  if (focusBox.hidden) return;
  const active = focusBox.contains(document.activeElement) ? document.activeElement?.dataset?.fk : null;
  if (f.on) {
    const names = f.taskIds.map((id) => tasks.find((e) => e.id === id)?.title).filter(Boolean).map(str);
    const snoozed = f.snoozedUntil && f.snoozedUntil > Date.now();
    const status = snoozed && f.status === 'off' ? `On a break until ${clock(f.snoozedUntil)}` : f.status === 'off' && f.offSince ? `Off track since ${clock(f.offSince)}` : (FOCUS_STATUS[f.status] ?? '');
    put(
      focusBox,
      h(
        'div',
        { class: `focus-on is-${f.status ?? 'away'}` },
        h('div', { class: 'focus-text' }, h('p', { class: 'focus-head' }, 'Focusing on ', names.length ? names.join(', ') : plural(f.taskIds.length, 'task')), h('p', { class: 'focus-status', role: 'status' }, status)),
        h('button', { type: 'button', class: 'quiet', 'data-fk': 'focus-end', onclick: () => setFocus(false) }, 'End focus'),
      ),
    );
  } else if (S.focusPick) {
    const sel = S.focusPick;
    for (const id of [...sel]) if (!tasks.some((e) => e.id === id)) sel.delete(id);
    put(
      focusBox,
      h(
        'form',
        { class: 'focus-pick', onsubmit: (ev) => (ev.preventDefault(), setFocus(true, [...sel])) },
        h('p', { class: 'focus-head' }, 'Focus on which tasks?'),
        h('p', { class: 'focus-hint' }, 'When you drift to something else for 15 seconds, a small note on that page nudges you back.'),
        tasks.map((e) =>
          h(
            'label',
            { class: 'focus-opt' },
            h('input', {
              type: 'checkbox',
              'data-fk': `focus-opt-${e.id}`,
              checked: sel.has(e.id),
              onchange: (ev) => {
                if (ev.target.checked) sel.add(e.id);
                else sel.delete(e.id);
                renderFocus();
              },
            }),
            h('span', {}, str(e.title) || 'Untitled task'),
          ),
        ),
        h(
          'div',
          { class: 'focus-acts' },
          h('button', { type: 'submit', class: 'primary', 'data-fk': 'focus-start', disabled: sel.size === 0 }, 'Start focus'),
          h('button', { type: 'button', class: 'quiet', 'data-fk': 'focus-cancel', onclick: () => ((S.focusPick = null), renderFocus()) }, 'Cancel'),
        ),
      ),
    );
  } else {
    put(
      focusBox,
      h('button', { type: 'button', class: 'focus-toggle', 'data-fk': 'focus-open', onclick: () => ((S.focusPick = new Set(tasks.map((e) => e.id))), renderFocus()) }, h('span', { class: 'focus-dot', 'aria-hidden': 'true' }), 'Focus mode'),
    );
  }
  if (active) focusBox.querySelector(`[data-fk="${CSS.escape(active)}"]`)?.focus();
}

async function setFocus(on, taskIds) {
  try {
    const st = await request('set-focus', { on, ...(taskIds ? { taskIds } : {}) });
    if (st && typeof st === 'object' && st.focus) S.state = { ...S.state, focus: st.focus };
  } catch {
    return; // the banner says the core is not answering
  }
  S.focusPick = null;
  renderFocus();
}
const viewHome = h(
  'section',
  { class: 'view', id: 'view-home', 'aria-label': 'Your tasks' },
  h('div', { class: 'scroll home-scroll' }, h('div', { class: 'home' }, homeModel, homeWait, homeMain)),
);

// Chat view
const chatEmpty = h('div', { class: 'chat-empty' });
const turnsEl = h('div', { class: 'turns' });
const modelSlot = h('div', {});
const chatScroll = h('div', { class: 'scroll chat-scroll' }, modelSlot, chatEmpty, turnsEl);
const newConvBtn = h(
  'button',
  { type: 'button', class: 'quiet new-conv', title: 'Clear this conversation and start a new one', hidden: true, onclick: () => newConversation() },
  icon('plus', 'sm'),
  'New',
);
const chatBar = h(
  'div',
  { class: 'subbar' },
  h('button', { type: 'button', class: 'quiet back', onclick: () => show('home') }, icon('back'), 'Tasks'),
  h('span', { class: 'subbar-fill' }),
  newConvBtn,
);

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
const viewChat = h('section', { class: 'view', id: 'view-chat', 'aria-label': 'Conversation', hidden: true }, chatBar, chatScroll);

// Memory view
const filterInput = h('input', {
  class: 'filter',
  type: 'search',
  placeholder: 'Filter tasks',
  'aria-label': 'Filter tasks',
  oninput: (e) => {
    S.filter = e.target.value;
    renderEpisodeList();
  },
});
const memSummary = h('span', { class: 'summary' });
const memHead = h('div', { class: 'mem-head' }, filterInput, memSummary);
const epListEl = h('div', { class: 'scroll' });
const memBar = h(
  'div',
  { class: 'subbar' },
  h('button', { type: 'button', class: 'quiet back', onclick: () => show('home') }, icon('back'), 'Tasks'),
  h('h2', {}, 'All tasks'),
);
// Two lists under All tasks: the person's own tasks, and the hidden ones (activity that fit none of them).
const memTabs = h(
  'div',
  { class: 'mem-tabs', role: 'tablist', 'aria-label': 'Which tasks to list' },
  h('button', { type: 'button', role: 'tab', 'data-tab': 'mine', onclick: () => setMemTab('mine') }, 'Your tasks'),
  h('button', { type: 'button', role: 'tab', 'data-tab': 'hidden', onclick: () => setMemTab('hidden') }, 'Detours'),
);
const memList = h('div', { class: 'view' }, memBar, memTabs, memHead, epListEl);

function setMemTab(tab) {
  if (S.memTab === tab) return;
  S.memTab = tab;
  S.filter = '';
  filterInput.value = '';
  renderMemory();
  if (tab === 'hidden') loadEpisodes();
}
const memDetail = h('div', { class: 'view', hidden: true });
const viewMemory = h('section', { class: 'view', id: 'view-memory', 'aria-label': 'All tasks', hidden: true }, memList, memDetail);

// Settings view
const viewSettings = h('section', { class: 'view', id: 'view-settings', hidden: true, 'aria-label': 'Settings' });

// The reminder card sits above the views, outside any scroll area, so it shows
// on every screen but Settings without scrolling and never covers the ask box.
const nudgeSlot = h('div', { class: 'nudge-slot', hidden: true });

// The ask box and the footer stay at the bottom; the ask box shows on Home and in the chat.
const dock = h('div', { class: 'dock' }, composer, foot);

const main = h('main', {}, viewHome, viewChat, viewMemory, viewSettings);
put(root, banner, nudgeSlot, main, dock, announcer);

/* ====================================================================== */
/* Header                                                                 */
/* ====================================================================== */

// The footer (it replaced the old header; the name stayed because many places call it).
function renderHeader() {
  const st = S.state;
  const paused = !!st?.capture?.paused;
  settingsBtn.setAttribute('aria-pressed', String(S.view === 'settings'));

  // Capture switch
  captureBtn.dataset.paused = String(paused);
  captureBtn.disabled = !st || S.pausing;
  captureBtn.setAttribute('aria-label', paused ? 'Capture paused. Resume' : 'Watching. Pause capture');
  captureBtn.title = paused ? 'Resume noticing what you do in Chrome' : 'Pause noticing what you do in Chrome';
  put(captureBtn, h('span', { class: 'dot' }), paused ? 'Paused' : 'Watching');
}

// The old status strip is gone; what it showed now lives on Home (the owl, the
// "now" dot, the model card), so a refresh of it is a refresh of Home.
function renderStrip() {
  renderHome();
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
  viewHome.hidden = view !== 'home';
  viewChat.hidden = view !== 'chat';
  viewMemory.hidden = view !== 'memory';
  viewSettings.hidden = view !== 'settings';
  if (view !== 'settings') S.clearArmed = false;
  renderHeader();
  syncComposer();
  updateComposer(); // its placeholder differs between Home and the chat
  if (view === 'home') {
    loadEpisodes();
    renderHome();
  }
  if (view === 'memory') {
    loadEpisodes();
    renderMemory();
  }
  if (view === 'settings') {
    renderSettings();
    loadResearchLog();
  }
  if (view === 'chat') renderChat();
  renderNudge();
}

/* ====================================================================== */
/* State updates                                                          */
/* ====================================================================== */

function applyState(st) {
  if (!st || typeof st !== 'object') return;
  const prev = S.state;
  S.state = st;
  // "Open in Sidekick" on the owl's card: land on that task's page (its catch-up), once.
  const att = st.attention;
  if (att && typeof att.episodeId === 'number' && att.t !== S.attentionT) {
    S.attentionT = att.t;
    setTimeout(() => {
      openEpisode(att.episodeId, 'home');
      request('ack-attention', {}, { patience: 10_000 }).catch(() => {});
    }, 0);
  }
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
  // Hidden notes are not announced: while the Hidden tab shows, look again whenever the model finishes a piece of work.
  if (S.view === 'memory' && S.memTab === 'hidden' && prev?.work?.busy && !st.work?.busy) scheduleEpisodes();
  const pauseChanged = prev?.capture?.paused !== st.capture?.paused;
  if (prev && !chatEmpty.hidden && (memoryChanged || pauseChanged || prev.research?.auto !== st.research?.auto)) renderEmptyChat();
  if (prev) onResearchChange(prev, st);
  renderNudge();
  renderHome();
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

function renderChat() {
  const ready = modelReady();
  put(modelSlot, ready || !S.state ? '' : modelCard());
  modelSlot.hidden = ready || !S.state;
  turnsEl.hidden = !ready && !!S.state;
  chatEmpty.hidden = (!ready && !!S.state) || S.turns.length > 0;
  if (!chatEmpty.hidden) renderEmptyChat();
  newConvBtn.hidden = S.turns.length === 0;
  syncComposer();
  updateComposer();
  renderHome();
}

// The ask box shows on Home and in the chat, once the model is ready.
// On a task page it asks about that task (one of the person's own; a hidden task can't be asked about).
function taskComposer() {
  return S.view === 'memory' && S.openId != null && !!S.detail && !S.detail.hidden;
}
function syncComposer() {
  composer.hidden = (!modelReady() && !!S.state) || (S.view !== 'home' && S.view !== 'chat' && !taskComposer());
}

// The chat with nothing in it, after "New": one quiet line. The examples and the
// explainer that used to live here are gone; Home is the starting point now.
function renderEmptyChat() {
  put(chatEmpty, h('p', {}, 'Ask about any of your tasks. Answers are worked out on this device from your notes.'));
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

// `episodeId`: the turn is about one known episode (from a reminder), so the
// core opens it directly instead of searching.
function startTurn(text, { episodeId = null } = {}) {
  text = str(text).trim();
  if (!text || activeTurn() || !modelReady()) return false;
  const turn = {
    id: newId('req'), // the requestId
    conv: S.conversationId,
    text,
    episodeId: typeof episodeId === 'number' ? episodeId : null,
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
  // Asking from Home (or from a reminder) opens the conversation.
  if (S.view !== 'chat') show('chat');
  chatEmpty.hidden = true;
  newConvBtn.hidden = false;
  renderTurn(turn);
  scrollToEnd(true);
  updateComposer();
  ensureTicker();

  const fields = { conversationId: turn.conv, requestId: turn.id, text };
  if (turn.episodeId != null) fields.episodeId = turn.episodeId;
  request('ask', fields, { patience: 20_000, once: true })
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
  return true;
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
  startTurn(turn.text, { episodeId: turn.episodeId });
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

function marker(source, label, title) {
  const code = source === 'code';
  const cloud = source === 'cloud';
  return h(
    'span',
    {
      class: `marker ${code ? 'code' : cloud ? 'cloud' : 'device'}`,
      title: title ?? (code ? 'Done by the extension’s own code, on this device' : cloud ? 'Goes to a cloud model' : 'Done by the model on this device'),
    },
    icon(code ? 'code' : cloud ? 'cloud' : 'chip'),
    h('span', { class: 'marker-label' }, label ?? (code ? 'code' : cloud ? 'cloud' : 'on-device')),
  );
}

function epLink(title, id, cls = '') {
  const t = str(title) || 'a task';
  if (typeof id !== 'number') return h('span', { class: cls }, t);
  // An anchor, not a button, so a long title wraps inline with the words around it.
  // The href is built from the numeric id only.
  return h(
    'a',
    {
      href: `#episode-${Number(id)}`,
      class: `link ${cls}`,
      title: 'Open this task',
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
      'This needs writing help from a cloud model. Sidekick doesn’t send writing requests anywhere, so nothing has left this device. This is exactly what would be sent:',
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
    textarea.placeholder = mode === 'running' ? 'Working on it…' : taskComposer() ? 'Ask about this task…' : S.view === 'chat' && S.turns.length ? 'Ask a follow-up…' : 'Ask about a task…';
    textarea.setAttribute('aria-label', taskComposer() ? `Ask about “${str(S.detail.title)}”` : 'Ask about your tasks');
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

  // The footer already says everything runs on this device; this line only
  // appears while an answer is being worked out, to say how to stop it.
  composerNote.hidden = mode !== 'running';
  put(composerNote, mode === 'running' && h('span', {}, 'Working on this device · Esc to stop'));
  newConvBtn.hidden = S.turns.length === 0;
  syncConvLink();
  // "Catch me up" waits while a request is running.
  patchNudge();
}

function onSubmit(e) {
  e.preventDefault();
  const text = textarea.value.trim();
  if (!text) return;
  const turn = activeTurn();
  if (turn?.status === 'asking') sendReply(turn, text);
  else if (!turn) startTurn(text, taskComposer() ? { episodeId: S.openId } : {});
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

// Esc stops a running request from the chat or Home (both show the ask box and its Stop).
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || (S.view !== 'chat' && S.view !== 'home') || composer.dataset.mode !== 'running' || e.defaultPrevented) return;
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
  patchNudge();
}, 30_000);

/* ====================================================================== */
/* Model not ready                                                        */
/* ====================================================================== */

// `pointToTasks`: add a line saying the tasks are still kept (not needed on Home,
// where they show right under the card).
function modelCard({ pointToTasks = true } = {}) {
  const m = model();
  const detail = str(S.state?.model?.detail);
  const hasMemory = pointToTasks && (S.state?.memory?.episodeCount ?? 0) > 0;
  const memNote =
    hasMemory &&
    h(
      'p',
      { class: 'model-note' },
      'Your tasks are still in ',
      h('button', { type: 'button', class: 'link', onclick: showAllTasks }, 'All tasks'),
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
  if (model() !== 'ready') renderChat();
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
/* Reminder card (State.nudge)                                            */
/* ====================================================================== */

// The core decides whether a reminder exists and words its `because`; the panel
// only shows State.nudge and reports what the user did with `nudge-action`.
// An older core sends no `nudge`, and then none of this ever shows.

function nudgeOptions(st) {
  const n = st?.nudges;
  if (!n || typeof n !== 'object') return null;
  const c = n.counts && typeof n.counts === 'object' ? n.counts : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    enabled: n.enabled !== false,
    awayMs: typeof n.awayMs === 'number' ? n.awayMs : 20 * MIN,
    counts: { shown: num(c.shown), caughtUp: num(c.caughtUp), later: num(c.later), muted: num(c.muted), expired: num(c.expired) },
  };
}

// The waiting reminder, cleaned up, or null.
function currentNudge() {
  const n = S.state?.nudge;
  if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !n.id || typeof n.episodeId !== 'number') return null;
  if (n.id === S.nudgeGone) return null;
  return {
    id: n.id,
    episodeId: n.episodeId,
    title: str(n.episodeTitle).trim() || 'Untitled task',
    lastT: typeof n.lastT === 'number' ? n.lastT : null,
    because: str(n.because).trim(),
    notes: (Array.isArray(n.lastNotes) ? n.lastNotes : []).map((x) => str(x).trim()).filter(Boolean).slice(0, 3),
  };
}

// The card in the page, keyed by the reminder's id so that the frequent state
// broadcasts patch it in place instead of rebuilding it (which would replay the
// entrance, drop focus and close the notes disclosure).
const nudgeCard = { id: '', el: null, ago: null, catchBtn: null, why: null, muteRow: null, research: null, peek: null, armed: false, armTimer: 0, n: null };
let nudgeMsgTimer = 0;
let msgEl = null;

// The slot holds at most one full card. A reminder is about the page the person
// is on now and expires within minutes; a research offer keeps until it is
// answered. So when both wait, the reminder is shown in full and the offer as a
// one-line row under it (which can swap the two), never two full cards.
function renderNudge() {
  const n = currentNudge();
  if (!n && nudgeCard.el) dropNudgeCard();
  else if (n && n.id !== nudgeCard.id) {
    if (nudgeCard.el) dropNudgeCard();
    buildNudgeCard(n);
  } else if (n) {
    nudgeCard.n = n;
    patchNudge();
  }
  syncOfferCard();
  renderSlot();
}

function renderSlot() {
  const nEl = nudgeCard.el;
  // On the offered task's own page the offer is a row of that page instead.
  const oEl = S.view === 'memory' && S.openId != null && offerCard.o?.episodeId === S.openId ? null : offerCard.el;
  const kids = [];
  if (nEl && oEl) {
    if (S.rs.front === 'offer') kids.push(oEl, nudgePeek());
    else kids.push(nEl, offerPeek());
  } else if (nEl) kids.push(nEl);
  else if (oEl) kids.push(oEl);
  const row = sentRow();
  if (row) kids.push(row);
  if (!nEl && !oEl && S.nudgeMsg) {
    if (msgEl?.dataset.msg !== S.nudgeMsg) {
      msgEl = h('p', { class: 'nudge-done', role: 'status', 'data-msg': S.nudgeMsg }, icon('check', 'sm'), h('span', {}, S.nudgeMsg));
    }
    kids.push(msgEl);
  }
  // Touch the slot's children only when they change, so a focused button keeps focus.
  const same = kids.length === nudgeSlot.childNodes.length && kids.every((k, i) => nudgeSlot.childNodes[i] === k);
  if (!same) {
    const hadFocus = nudgeSlot.contains(document.activeElement);
    put(nudgeSlot, kids);
    if (hadFocus && !nudgeSlot.contains(document.activeElement)) focusAfterNudge();
  }
  // On Home the reminder and the offer are its top line instead (renderHome).
  nudgeSlot.hidden = S.view === 'settings' || S.view === 'home' || kids.length === 0;
  noticeNudge();
  noticeOffer();
  renderHome();
}

// The one-line stand-in for the reminder while the offer is shown in full.
function nudgePeek() {
  const n = nudgeCard.n;
  if (!nudgeCard.peek) {
    nudgeCard.peek = h('button', {
      type: 'button',
      class: 'slot-peek',
      onclick: () => {
        S.rs.front = 'nudge';
        renderSlot();
        nudgeCard.el?.focus();
      },
    });
  }
  put(nudgeCard.peek, icon('resume', 'sm peek-i device'), h('span', { class: 'peek-text' }, h('b', {}, 'Pick up where you left off '), n?.title ?? ''), h('span', { class: 'peek-go' }, 'Show'));
  nudgeCard.peek.setAttribute('aria-label', `Show the reminder about “${n?.title ?? ''}”`);
  return nudgeCard.peek;
}

function dropNudgeCard() {
  const hadFocus = !!nudgeCard.el?.contains(document.activeElement) || !!nudgeCard.peek?.contains(document.activeElement);
  clearTimeout(nudgeCard.armTimer);
  nudgeCard.el.remove();
  nudgeCard.peek?.remove();
  Object.assign(nudgeCard, { id: '', el: null, ago: null, catchBtn: null, why: null, muteRow: null, research: null, peek: null, armed: false, n: null });
  if (hadFocus) focusAfterNudge();
}

// Where focus goes when the card it was in goes away: the ask box on Home and
// in the chat, otherwise the screen's Back button.
function focusAfterNudge() {
  if ((S.view === 'chat' || S.view === 'home') && !composer.hidden) textarea.focus();
  else main.querySelector('section:not([hidden]) .back')?.focus();
}

// Announce the arrival once (politely, without moving focus) and send 'seen'
// once, both only when the card can actually be seen.
function noticeNudge() {
  const n = nudgeCard.n;
  // Only the full card counts as seen, not the one-line row.
  const onHome = S.view === 'home' && !homeMain.hidden;
  if (!n || (!onHome && (nudgeSlot.hidden || nudgeCard.el?.parentNode !== nudgeSlot))) return;
  if (S.nudgeTold !== n.id) {
    S.nudgeTold = n.id;
    announce(`Reminder: pick up where you left off on “${n.title}”.`);
  }
  if (S.nudgeSeen !== n.id && document.visibilityState === 'visible') {
    S.nudgeSeen = n.id;
    request('nudge-action', { id: n.id, action: 'seen' }, { patience: 10_000 }).then(applyState, () => {});
  }
}
document.addEventListener('visibilitychange', noticeNudge);

function buildNudgeCard(n) {
  const earlier = n.notes.slice(1);
  const earlierList = h(
    'ol',
    { class: 'nudge-earlier', id: 'nudge-earlier', hidden: true },
    earlier.map((t) => h('li', {}, t)),
  );
  const moreBtn =
    earlier.length > 0 &&
    h(
      'button',
      {
        type: 'button',
        class: 'nudge-more',
        'aria-expanded': 'false',
        'aria-controls': 'nudge-earlier',
        onclick: (e) => {
          const open = earlierList.hidden;
          earlierList.hidden = !open;
          e.currentTarget.setAttribute('aria-expanded', String(open));
          nudgeCard.el?.classList.toggle('open', open);
        },
      },
      icon('chev', 'sm chev'),
      earlier.length === 1 ? '1 earlier note' : `${earlier.length} earlier notes`,
    );

  const catchBtn = h('button', { type: 'button', class: 'primary', 'aria-describedby': 'nudge-why', onclick: () => nudgeCatchUp() }, 'Catch me up');
  const ago = h('p', { class: 'nudge-ago' });
  const why = h('p', { class: 'nudge-why', id: 'nudge-why', hidden: true });
  const muteRow = h('div', { class: 'nudge-mute' });
  const research = h('p', { class: 'nudge-research', hidden: true });

  const el = h(
    'section',
    {
      class: 'nudge entering',
      tabindex: '-1',
      'aria-labelledby': 'nudge-head nudge-title',
      onanimationend: (e) => e.target === el && el.classList.remove('entering'),
    },
    h('div', { class: 'nudge-eyebrow' }, icon('resume', 'sm'), h('h2', { id: 'nudge-head' }, 'Pick up where you left off')),
    h('p', { class: 'nudge-title', id: 'nudge-title', title: n.title }, n.title),
    ago,
    // On a short panel only this middle part scrolls; the title and the actions stay put.
    (n.notes.length > 0 || n.because) &&
      h(
        'div',
        { class: 'nudge-body' },
        n.notes.length > 0 &&
          h(
            'div',
            { class: 'nudge-notes' },
            h('h3', {}, 'Where you left off', marker('on_device', 'on-device note')),
            h('p', { class: 'nudge-note' }, n.notes[0]),
            moreBtn,
            earlier.length > 0 && earlierList,
          ),
        n.because && h('p', { class: 'nudge-because' }, marker('code'), h('span', { title: n.because }, n.because)),
      ),
    research,
    h(
      'div',
      { class: 'nudge-actions' },
      catchBtn,
      h('button', { type: 'button', onclick: () => nudgeAct('later') }, 'Not now'),
    ),
    why,
    muteRow,
  );
  Object.assign(nudgeCard, { id: n.id, el, ago, catchBtn, why, muteRow, research, peek: null, armed: false, n });
  S.nudgeMsg = '';
  S.rs.front = 'nudge'; // a new reminder comes first
  clearTimeout(nudgeMsgTimer);
  patchNudge();
  renderMuteRow();
  checkNudgeResearch();
}

// Updates the parts that change while the card is up: the relative time and
// whether "Catch me up" can run now.
function patchNudge() {
  const { n, ago, catchBtn, why } = nudgeCard;
  if (!n) return;
  ago.textContent = n.lastT ? `Last worked on ${agoLong(n.lastT)}` : '';
  ago.title = n.lastT ? new Date(n.lastT).toLocaleString() : '';
  ago.hidden = !n.lastT;
  const reason = !modelReady()
    ? 'Catching up needs the on-device model, which isn’t ready yet. Your notes are still here.'
    : activeTurn()
      ? 'You can catch up once the current answer finishes.'
      : '';
  catchBtn.disabled = !!reason;
  why.hidden = !reason;
  put(why, reason && icon('chip'), reason && h('span', {}, reason));
}

// "Don't remind me about this task" asks once before muting: the core has no
// way to undo it.
function renderMuteRow() {
  const row = nudgeCard.muteRow;
  if (!row) return;
  const hadFocus = row.contains(document.activeElement);
  if (!nudgeCard.armed) {
    put(row, h('button', { type: 'button', class: 'nudge-mute-btn', onclick: armMute }, 'Don’t remind me about this task'));
    if (hadFocus) row.querySelector('button')?.focus();
    return;
  }
  const cancel = h('button', { type: 'button', class: 'nudge-mute-btn', onclick: disarmMute }, 'Cancel');
  put(
    row,
    h('span', { class: 'nudge-mute-q' }, 'Never remind me about this task again?'),
    h('button', { type: 'button', class: 'nudge-mute-btn confirm', onclick: () => nudgeAct('mute') }, 'Stop reminding me'),
    cancel,
  );
  if (hadFocus) cancel.focus();
}

function armMute() {
  nudgeCard.armed = true;
  renderMuteRow();
  clearTimeout(nudgeCard.armTimer);
  nudgeCard.armTimer = setTimeout(disarmMute, 8000);
}

function disarmMute() {
  clearTimeout(nudgeCard.armTimer);
  if (!nudgeCard.armed) return;
  nudgeCard.armed = false;
  renderMuteRow();
}

// 'later' and 'mute': hide at once, then tell the core.
function nudgeAct(action) {
  const n = nudgeCard.n;
  if (!n) return;
  S.nudgeGone = n.id;
  if (action === 'mute') {
    S.nudgeMsg = `You won’t be reminded about “${n.title}” again.`;
    announce(S.nudgeMsg);
    clearTimeout(nudgeMsgTimer);
    nudgeMsgTimer = setTimeout(() => {
      S.nudgeMsg = '';
      renderNudge();
    }, 5000);
  } else {
    announce('Okay, not now.');
  }
  renderNudge();
  request('nudge-action', { id: n.id, action }, { patience: 15_000 }).then(applyState, () => {});
}

function nudgeCatchUp() {
  const n = nudgeCard.n;
  if (!n) return;
  S.nudgeGone = n.id;
  request('nudge-action', { id: n.id, action: 'catch-up' }, { patience: 15_000 }).then(applyState, () => {});
  // The catch-up is the task's own page: where they left off, a next step, what was looked up,
  // each marked with who produced it, and a box underneath for follow-up questions. The same
  // content as the owl's card, in full, and nothing is generated a second time.
  openEpisode(n.episodeId, 'home');
  renderNudge();
}

/* ====================================================================== */
/* Background research (State.research)                                   */
/* ====================================================================== */

// The core decides whether to offer research and writes the question; the panel
// shows the offer, lets the person edit or send it, and shows the stored answer.
// An older core sends no `research`, and then none of this shows and none of
// these requests are ever sent (an unanswered request would look like a core
// that is not there).

function researchOptions(st) {
  const r = st?.research;
  if (!r || typeof r !== 'object') return null;
  const c = r.counts && typeof r.counts === 'object' ? r.counts : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    enabled: r.enabled !== false,
    auto: r.auto === true,
    leaveMs: typeof r.leaveMs === 'number' ? r.leaveMs : MIN,
    running: num(r.running),
    counts: { offered: num(c.offered), sent: num(c.sent), later: num(c.later), never: num(c.never), failed: num(c.failed) },
  };
}

const cloudReady = () => S.state?.cloud?.configured === true;

function currentOffer() {
  const o = S.state?.research?.offer;
  if (!o || typeof o !== 'object' || typeof o.episodeId !== 'number') return null;
  const subject = str(o.subject).trim();
  const question = str(o.question).trim();
  if (!subject || !question) return null;
  const key = `${o.episodeId}:${o.t}`;
  if (key === S.rs.offerGone) return null;
  return { key, episodeId: o.episodeId, title: str(o.episodeTitle).trim() || 'Untitled task', subject, question, search: o.search === true };
}

// Something about research changed in State: lists, the open task, the
// reminder's line and the log may be out of date.
function onResearchChange(prev, st) {
  const a = researchOptions(prev);
  const b = researchOptions(st);
  if (!b) return;
  if (JSON.stringify([a?.running, a?.counts]) === JSON.stringify([b.running, b.counts])) return;
  scheduleEpisodes();
  if (S.openId != null) loadDetail(S.openId, { quiet: true });
  if (S.rs.sent?.phase === 'sending') refreshSent();
  checkNudgeResearch();
  if (a?.counts.sent !== b.counts.sent && S.view === 'settings') loadResearchLog();
}

/* ----- the question ----- */

// The core sends an edited question only if it still names the subject, is at
// most 300 characters and has no email address, phone number or link. The same
// checks here (copied from the core's research.js), so the person is told
// before they press the button; the read-back after sending is what counts.
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LINK_RE = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|edu|gov|io|co|uk|info|biz|us|eu|de|fr|ca|au)\b/i;
const PHONE_RE = /(?:\+?\d{1,2}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b|\+\d[\d\s().-]{7,}\d/;
const normText = (s) => str(s).replace(/\s+/g, ' ').trim().toLowerCase();

function questionProblem(text, subject) {
  const t = str(text).trim();
  if (!t) return 'Write a question to send.';
  if (!normText(subject) || !normText(t).includes(normText(subject))) return `Keep “${subject}” in the question. Without it, nothing is sent.`;
  if (t.length > 300) return 'Keep the question under 300 characters.';
  if (EMAIL_RE.test(t) || LINK_RE.test(t.replace(EMAIL_RE, ' ')) || PHONE_RE.test(t)) return 'Leave out email addresses, phone numbers and links. A question with them isn’t sent.';
  return '';
}

function growField(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight + 2, 132)}px`;
}

// The editable question with its hint and the send button. `o`: { episodeId,
// title, subject, question, prevSentT }. `where`: 'card' or 'detail'. The draft
// lives in S.rs.drafts, so it survives the task page being rebuilt.
function questionForm(o, where) {
  const id = `rq-${where}-${o.episodeId}`;
  const ta = h('textarea', {
    id,
    class: 'rq-input',
    rows: '2',
    maxlength: '300',
    spellcheck: 'true',
    'data-fk': `rq-${where}`,
    'aria-describedby': `${id}-hint ${id}-leave`,
  });
  ta.value = S.rs.drafts.has(o.episodeId) ? S.rs.drafts.get(o.episodeId) : o.question;
  const hint = h('p', { class: 'rq-hint', id: `${id}-hint`, 'aria-live': 'polite' });
  const reset = h(
    'button',
    {
      type: 'button',
      class: 'rq-reset',
      'data-fk': `rq-reset-${where}`,
      onclick: () => {
        S.rs.drafts.delete(o.episodeId);
        S.rs.notSent.delete(o.episodeId);
        ta.value = o.question;
        growField(ta);
        sync();
        ta.focus();
      },
    },
    'Use the suggested question',
  );
  const send = h('button', {
    type: 'button',
    class: 'primary',
    'data-fk': `rq-send-${where}`,
    'aria-describedby': where === 'retry' ? null : `${id}-hint ${id}-leave`,
    onclick: () => sendResearch(o, where),
  });

  function sync() {
    const edited = ta.value.trim() !== o.question;
    const problem = edited ? questionProblem(ta.value, o.subject) : '';
    const why = problem || S.rs.notSent.get(o.episodeId) || '';
    if (hint.textContent !== why) hint.textContent = why;
    hint.hidden = !why;
    reset.hidden = !edited;
    const busy = S.rs.sending.has(o.episodeId);
    send.disabled = !cloudReady() || !!problem || busy;
    send.title = !cloudReady() ? 'The cloud isn’t set up in this build' : problem || '';
    const label = busy ? 'Sending…' : where === 'retry' ? 'Try again' : 'Look it up';
    if (send.dataset.label !== label) {
      send.dataset.label = label;
      put(send, icon(busy ? 'spin' : where === 'retry' ? 'resume' : 'search', `sm${busy ? ' spin' : ''}`), label);
    }
  }
  ta.addEventListener('input', () => {
    S.rs.drafts.set(o.episodeId, ta.value);
    S.rs.notSent.delete(o.episodeId);
    growField(ta);
    sync();
  });
  ta.addEventListener('keydown', (e) => {
    // Sending leaves the device, so plain Enter is only a new line; Ctrl/Cmd+Enter sends.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (!send.disabled) send.click();
    }
  });
  sync();
  requestAnimationFrame(() => growField(ta));

  const el = h(
    'div',
    { class: 'rq' },
    h('label', { class: 'rq-label', for: id }, 'Question to send'),
    ta,
    h('div', { class: 'rq-under' }, hint, reset),
  );
  return { el, ta, send, sync };
}

// What leaves the device, and whether a web search is used.
function leaveLines(o, id, search) {
  return h(
    'div',
    { class: 'rq-leave', id: `${id}-leave` },
    cloudReady()
      ? h('p', {}, marker('cloud', 'cloud', 'Sent to Google’s Gemini only when you choose Look it up'), h('span', {}, 'Only this question is sent to Google’s Gemini. Your notes and activity stay here.'))
      : h('p', { class: 'rq-off' }, marker('cloud', 'cloud', 'No cloud model is set up in this build'), h('span', {}, 'The cloud isn’t set up in this build, so nothing can be sent. Your notes and activity stay here.')),
    search != null &&
      cloudReady() &&
      h(
        'p',
        { class: 'rq-search' },
        icon('search', 'sm'),
        h('span', {}, search ? 'Uses a web search, so the answer can list its sources.' : 'No web search: the answer comes from the model’s memory.'),
      ),
  );
}

/* ----- the offer card ----- */

const offerCard = { key: '', el: null, o: null, form: null, peek: null };

function syncOfferCard() {
  const o = researchOptions(S.state) ? currentOffer() : null;
  if (!o && offerCard.el) dropOfferCard();
  else if (o && o.key !== offerCard.key) {
    if (offerCard.el) dropOfferCard();
    buildOfferCard(o);
  } else if (o) {
    offerCard.o = o;
    offerCard.form?.sync();
  }
}

function buildOfferCard(o) {
  const form = questionForm(o, 'card');
  const el = h(
    'section',
    {
      class: 'nudge offer entering',
      tabindex: '-1',
      'aria-labelledby': 'offer-head offer-title',
      onanimationend: (e) => e.target === el && el.classList.remove('entering'),
    },
    h('div', { class: 'nudge-eyebrow offer-eyebrow' }, icon('search', 'sm'), h('h2', { id: 'offer-head' }, 'Look this up?')),
    h('p', { class: 'nudge-title', id: 'offer-title', title: o.title }, o.title),
    h(
      'p',
      { class: 'offer-picked' },
      marker('on_device', 'on-device', 'Picked by the model on this device'),
      h('span', {}, 'Picked ', h('b', {}, `“${o.subject}”`), ' from this task’s titles, on this device. Nothing has been sent.'),
    ),
    form.el,
    leaveLines(o, `rq-card-${o.episodeId}`, o.search),
    h('div', { class: 'nudge-actions' }, form.send, h('button', { type: 'button', onclick: () => offerAct('later') }, 'Not now')),
    h('div', { class: 'nudge-mute' }, h('button', { type: 'button', class: 'nudge-mute-btn', onclick: () => offerAct('never') }, 'Don’t suggest for this task')),
  );
  Object.assign(offerCard, { key: o.key, el, o, form, peek: null });
}

function dropOfferCard() {
  const hadFocus = !!offerCard.el?.contains(document.activeElement) || !!offerCard.peek?.contains(document.activeElement);
  offerCard.el.remove();
  offerCard.peek?.remove();
  Object.assign(offerCard, { key: '', el: null, o: null, form: null, peek: null });
  S.rs.front = 'nudge';
  if (hadFocus) focusAfterNudge();
}

// The one-line stand-in for the offer while a reminder is shown in full.
function offerPeek() {
  const o = offerCard.o;
  if (!offerCard.peek) {
    offerCard.peek = h('button', {
      type: 'button',
      class: 'slot-peek',
      onclick: () => {
        S.rs.front = 'offer';
        renderSlot();
        offerCard.el?.focus();
      },
    });
  }
  put(offerCard.peek, icon('search', 'sm peek-i cloud'), h('span', { class: 'peek-text' }, h('b', {}, 'Look this up? '), o?.subject ?? ''), h('span', { class: 'peek-go' }, 'Show'));
  offerCard.peek.setAttribute('aria-label', `Show the offer to look up “${o?.subject ?? ''}”`);
  return offerCard.peek;
}

function noticeOffer() {
  const o = offerCard.o;
  if (!o || (nudgeSlot.hidden && S.view !== 'home') || S.rs.offerTold === o.key) return;
  S.rs.offerTold = o.key;
  // Announced even when it waits behind a reminder: the row is in view.
  announce(`Sidekick can look something up for “${o.title}”. Nothing is sent unless you choose Look it up.`);
}

function offerAct(action) {
  const o = offerCard.o;
  if (!o) return;
  S.rs.offerGone = o.key;
  S.nudgeMsg =
    action === 'never'
      ? `Sidekick won’t suggest research for “${o.title}” again.`
      : `Not now. You can still look it up from the page for “${o.title}”.`;
  announce(S.nudgeMsg);
  clearTimeout(nudgeMsgTimer);
  nudgeMsgTimer = setTimeout(() => {
    S.nudgeMsg = '';
    renderNudge();
  }, 5000);
  renderNudge();
  request('research-action', { episodeId: o.episodeId, action }, { patience: 15_000 }).then((st) => {
    applyState(st);
    if (S.openId === o.episodeId) loadDetail(o.episodeId, { quiet: true });
  }, () => {});
}

// 'never' from the task page (the offer was hidden with Not now earlier).
function declineFromDetail(d) {
  request('research-action', { episodeId: d.id, action: 'never' }, { patience: 15_000 }).then((st) => {
    applyState(st);
    announce(`Sidekick won’t suggest research for “${str(d.title)}” again.`);
    if (S.openId === d.id) loadDetail(d.id, { quiet: true });
  }, () => {});
}

/* ----- sending ----- */

// Sends 'send', then reads the task back: the reply's State does not say
// whether the question was sent (an edited question the core refuses leaves it
// unchanged), but the task's research state does.
async function sendResearch(o, where) {
  const id = o.episodeId;
  if (!researchOptions(S.state) || !cloudReady() || S.rs.sending.has(id)) return;
  const text = str(S.rs.drafts.has(id) ? S.rs.drafts.get(id) : o.question).trim();
  const edited = text !== o.question;
  if (edited && questionProblem(text, o.subject)) return;

  S.rs.sending.add(id);
  S.rs.notSent.delete(id);
  refreshResearchUi();

  const fields = { episodeId: id, action: 'send' };
  if (edited) fields.question = text;
  let replied = false;
  try {
    const st = await request('research-action', fields, { patience: 15_000, once: true });
    if (st) {
      replied = true;
      applyState(st);
    }
  } catch {
    /* handled below */
  }
  let d;
  try {
    d = await request('get-episode', { id }, { patience: 15_000 });
  } catch {
    d = undefined;
  }
  S.rs.sending.delete(id);
  const r = d?.researchDetail;
  const went = r && (r.state === 'sending' || r.state === 'done' || (r.state === 'failed' && r.sentT !== o.prevSentT));

  if (went) {
    S.rs.drafts.delete(id);
    // Sent from the card: the slot keeps a small "Looking it up" row for this task.
    if (where === 'card') S.rs.sent = { episodeId: id, title: o.title, subject: o.subject, phase: r.state };
    announce(r.state === 'sending' ? `Sent. Looking up “${o.subject}”.` : r.state === 'done' ? `Research ready for “${o.title}”.` : 'The lookup didn’t finish.');
    if (S.openId === id) {
      S.detail = d;
      if (S.view === 'memory') renderDetail();
    }
    scheduleEpisodes();
    watchResearch();
  } else {
    const why = !replied && d === undefined
      ? 'The extension didn’t answer, so the question may not have been sent. Check the task’s page in a moment.'
      : !cloudReady()
        ? 'Nothing was sent: the cloud isn’t set up in this build.'
        : edited
          ? `It wasn’t sent. Sidekick only sends a question that names “${o.subject}” and has no email addresses, phone numbers or links.`
          : 'It wasn’t sent. Sidekick didn’t accept the request this time; try again in a moment.';
    S.rs.notSent.set(id, why);
    announce(why);
    if (S.openId === id && d) {
      S.detail = d;
    }
  }
  refreshResearchUi();
}

function refreshResearchUi() {
  offerCard.form?.sync();
  if (S.view === 'memory' && S.openId != null) renderDetail();
  renderSlot();
}

// The small row in the slot for a send made from the offer card.
const sentRowCache = { key: '', el: null };

function sentRow() {
  const s = S.rs.sent;
  if (!s) return null;
  const key = `${s.episodeId}:${s.phase}`;
  if (sentRowCache.key === key) return sentRowCache.el;
  const dismiss = h(
    'button',
    {
      type: 'button',
      class: 'icon-btn rs-x',
      'aria-label': 'Dismiss',
      title: 'Dismiss',
      onclick: () => {
        S.rs.sent = null;
        renderSlot();
      },
    },
    icon('close', 'sm'),
  );
  const open = h(
    'button',
    {
      type: 'button',
      class: 'rs-open',
      onclick: () => {
        S.rs.sent = null;
        openResearch(s.episodeId);
        renderSlot();
      },
    },
    'Open',
  );
  let el;
  if (s.phase === 'sending') {
    el = h(
      'div',
      { class: 'rs-row' },
      icon('spin', 'sm spin rs-row-i'),
      h('span', { class: 'rs-row-text' }, 'Looking up ', h('b', {}, `“${s.subject}”`), '…'),
      marker('cloud', 'Gemini', 'Sent to Google’s Gemini'),
    );
  } else if (s.phase === 'done') {
    el = h('div', { class: 'rs-row done' }, icon('check', 'sm rs-row-i'), h('span', { class: 'rs-row-text' }, 'Research ready: ', h('b', {}, s.subject)), open, dismiss);
  } else {
    el = h('div', { class: 'rs-row failed' }, icon('alert', 'sm rs-row-i'), h('span', { class: 'rs-row-text' }, 'Couldn’t look up ', h('b', {}, `“${s.subject}”`)), open, dismiss);
  }
  Object.assign(sentRowCache, { key, el });
  return el;
}

let refreshingSent = false;
async function refreshSent() {
  const s = S.rs.sent;
  if (!s || s.phase !== 'sending' || refreshingSent) return;
  refreshingSent = true;
  try {
    const d = await request('get-episode', { id: s.episodeId }, { patience: 15_000 });
    const state = d?.researchDetail?.state;
    if (S.rs.sent === s && (state === 'done' || state === 'failed')) {
      s.phase = state;
      announce(state === 'done' ? `Research ready for “${s.title}”.` : `The lookup for “${s.title}” didn’t finish.`);
      renderSlot();
      scheduleEpisodes();
    } else if (S.rs.sent === s && !state) {
      S.rs.sent = null; // the record is gone (memory cleared or the task merged)
      renderSlot();
    }
  } catch {
    /* try again on the next tick */
  } finally {
    refreshingSent = false;
  }
}

// Per-item statuses fill in after the answer, with no State field to signal
// them, so while a lookup runs or an application's items are unchecked the
// panel reads the task again every few seconds, for at most three minutes.
let watchTimer = 0;
let watchUntil = 0;

function detailNeedsWatch(d) {
  // An open question on its way: its answer only arrives through get-episode.
  if (Array.isArray(d?.openQuestions) && d.openQuestions.some((x) => x?.state === 'sending')) return true;
  const r = d?.researchDetail;
  if (!r) return false;
  if (r.state === 'sending') return true;
  return r.state === 'done' && r.kind === 'application' && Array.isArray(r.result?.items) && r.result.items.some((x) => x && !x.status);
}

function watchResearch() {
  watchUntil = Date.now() + 3 * MIN;
  if (watchTimer) return;
  watchTimer = setInterval(() => {
    const sending = S.rs.sent?.phase === 'sending';
    const detail = S.openId != null && detailNeedsWatch(S.detail);
    if ((!sending && !detail) || Date.now() > watchUntil) {
      clearInterval(watchTimer);
      watchTimer = 0;
      return;
    }
    if (sending) refreshSent();
    if (detail) loadDetail(S.openId, { quiet: true });
  }, 2500);
}

function openResearch(id) {
  S.rs.focus = id;
  openEpisodeFrom(id);
}

/* ----- the reminder's line ----- */

// When the reminder's task has a finished lookup, the card says so.
let nudgeResearchSeq = 0;
async function checkNudgeResearch() {
  const n = nudgeCard.n;
  const row = nudgeCard.research;
  if (!n || !row || !researchOptions(S.state)) return;
  const seq = ++nudgeResearchSeq;
  let d;
  try {
    d = await request('get-episode', { id: n.episodeId }, { patience: 15_000 });
  } catch {
    return;
  }
  if (seq !== nudgeResearchSeq || nudgeCard.n?.id !== n.id) return;
  const r = d?.researchDetail;
  const subject = str(r?.subject).trim();
  if (r?.state === 'done' && subject) {
    const label = `While you were away: looked up ${subject}`;
    if (row.dataset.label !== label) {
      row.dataset.label = label;
      put(
        row,
        icon('cloud', 'sm'),
        h('span', {}, 'While you were away: looked up ', h('b', {}, subject), '. ', h('button', { type: 'button', class: 'link', onclick: () => openResearch(n.episodeId) }, 'See what it found')),
      );
    }
    row.hidden = false;
  } else {
    row.hidden = true;
  }
}

const STATUS = {
  done: ['check', 'Done in your notes'],
  started: ['ringdot', 'Started in your notes'],
  no_evidence: ['ring', 'Not found in your notes'],
};

/* ----- open questions: the task's own searches, looked up ----- */

// 'send' | 'later' | 'never' for a task's offered open questions.
async function openQuestionsAct(q, action) {
  const id = q.episodeId;
  if (action === 'send') S.rs.openSending = id;
  else S.rs.openGone = `${id}:${q.t}`;
  renderHome();
  try {
    applyState(await request('research-action', { episodeId: id, action: `open-${action}` }, { patience: 15_000 }));
  } catch {
    // the banner says the core is not answering
  }
  if (S.rs.openSending === id) S.rs.openSending = null;
  renderHome();
  if (S.openId === id) await loadDetail(id, { quiet: true });
  if (action === 'send') watchResearch();
}

// Only http(s) links become links; anything else is shown as text.
function sourceItem(s) {
  const title = str(s.title).trim();
  let url = null;
  try {
    const u = new URL(str(s.uri));
    if (u.protocol === 'https:' || u.protocol === 'http:') url = u;
  } catch {
    url = null;
  }
  const host = url ? url.hostname.replace(/^www\./, '') : '';
  if (!url) return h('li', {}, h('span', { class: 'rs-src-text' }, title || str(s.uri)));
  return h(
    'li',
    {},
    h(
      'a',
      { class: 'rs-src', href: url.href, target: '_blank', rel: 'noopener noreferrer', title: url.href },
      h('span', { class: 'rs-src-title' }, title || host),
      h('span', { class: 'rs-src-host' }, h('span', {}, host), icon('external', 'sm'), h('span', { class: 'sr-only' }, '(opens in a new tab)')),
    ),
  );
}

// Google's search suggestions: untrusted markup, so it only ever goes into a
// sandboxed frame with no permissions (no scripts, no same-origin, no popups),
// never into this document. The <base> keeps a click from navigating the frame
// itself; with no popup permission it then does nothing.
function suggestionsFrame(html) {
  const frame = h('iframe', {
    class: 'rs-frame',
    sandbox: '',
    title: 'Search suggestions from Google',
    referrerpolicy: 'no-referrer',
    loading: 'lazy',
  });
  frame.srcdoc =
    '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><base target="_blank">' +
    '<style>html,body{margin:0;padding:0;background:transparent}</style></head><body>' +
    html +
    '</body></html>';
  return h('div', { class: 'rs-suggest' }, h('h4', {}, 'Search suggestions from Google'), frame);
}

/* ----- Settings → Research ----- */

function researchSettings(st) {
  const r = researchOptions(st);
  if (!r) return null;
  const c = r.counts;
  return h(
    'div',
    { class: 'set' },
    h('h3', {}, 'Research'),
    !cloudReady() && h('p', { class: 'rs-set-off' }, marker('cloud', 'cloud', 'No cloud model is set up in this build'), h('span', {}, 'The cloud isn’t set up in this build, so nothing can be sent.')),
    h(
      'div',
      { class: 'set-row set-switch' },
      h('p', { id: 'set-research' }, 'Suggest research when I leave a task'),
      h('button', {
        type: 'button',
        class: 'switch',
        role: 'switch',
        'data-fk': 'research-switch',
        'aria-checked': String(r.enabled),
        'aria-labelledby': 'set-research',
        'aria-describedby': 'set-research-how',
        onclick: () => setResearchOptions({ enabled: !r.enabled }, r.enabled ? 'Research suggestions off.' : 'Research suggestions on.'),
      }),
    ),
    h(
      'p',
      { id: 'set-research-how' },
      'After you leave a task, the on-device model may suggest one question to look up. Suggesting sends nothing: you see the question first.',
    ),
    h(
      'div',
      { class: 'set-row set-switch' },
      h('p', { id: 'set-research-auto' }, 'Send without asking'),
      h('button', {
        type: 'button',
        class: `switch${r.auto ? ' warn' : ''}`,
        role: 'switch',
        'data-fk': 'research-auto',
        'aria-checked': String(r.auto),
        'aria-labelledby': 'set-research-auto',
        'aria-describedby': 'set-research-auto-how',
        onclick: () => setResearchOptions({ auto: !r.auto }, r.auto ? 'Questions will wait for you to approve them.' : 'Suggested questions will be sent without asking.'),
      }),
    ),
    h(
      'p',
      { id: 'set-research-auto-how', class: `rs-auto${r.auto ? ' on' : ''}` },
      r.auto && icon('alert', 'sm'),
      h('span', {}, 'Each suggested question goes to Google’s Gemini straight away, without being shown to you first. Still only the question is sent, and each one is listed below.'),
    ),
    h('p', { class: 'nudge-counts', title: 'Counted on this device' }, [`Suggested ${c.offered}`, `Sent ${c.sent}`, `Not now ${c.later}`, `Declined ${c.never}`].join(' · ')),
    h('h4', { class: 'rs-log-head' }, 'Sent to the cloud'),
    researchLogList(),
  );
}

function researchLogList() {
  const log = S.rs.log;
  if (log == null) return h('p', { class: 'rs-log-empty' }, S.rs.logError ? 'The list couldn’t be loaded yet.' : 'Loading…');
  if (log.length === 0) return h('p', { class: 'rs-log-empty' }, 'Nothing has been sent. Each question that is sent will be listed here.');
  return h(
    'ol',
    { class: 'rs-log', 'aria-label': 'Questions sent to the cloud, newest first' },
    log.map((x) =>
      h(
        'li',
        {},
        h('p', { class: 'rs-log-q' }, str(x.question)),
        h(
          'p',
          { class: 'rs-log-meta' },
          h('span', { class: 'rs-log-t', title: typeof x.t === 'number' ? new Date(x.t).toLocaleString() : '' }, typeof x.t === 'number' ? dayTime(x.t) : ''),
          h('span', {}, x.search ? 'Web search' : 'No web search'),
          h('span', { class: x.auto ? 'rs-log-auto' : '' }, x.auto ? 'Sent automatically' : 'You approved'),
          x.ok === false && h('span', { class: 'rs-log-bad' }, 'Didn’t finish'),
        ),
      ),
    ),
  );
}

let logLoading = false;
async function loadResearchLog() {
  if (!researchOptions(S.state) || logLoading) return;
  logLoading = true;
  try {
    const list = await request('get-research-log', {}, { patience: 20_000 });
    S.rs.log = (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').sort((a, b) => (b.t || 0) - (a.t || 0));
    S.rs.logError = false;
  } catch {
    S.rs.logError = S.rs.log == null;
  } finally {
    logLoading = false;
  }
  if (S.view === 'settings') renderSettings();
}

const LEAVE_CHOICES = [
  [MIN, '1 minute'],
  [10_000, '10 seconds (for demos)'],
];

function suggestAfter(st) {
  const r = researchOptions(st);
  if (!r) return null;
  const closest = LEAVE_CHOICES.reduce((a, b) => (Math.abs(b[0] - r.leaveMs) < Math.abs(a[0] - r.leaveMs) ? b : a))[0];
  return h(
    'fieldset',
    { class: 'choice' },
    h('legend', {}, 'Suggest after'),
    h('p', { class: 'choice-hint' }, 'How long after you leave a task before research is considered for it.'),
    h(
      'div',
      { class: 'choice-row' },
      LEAVE_CHOICES.map(([ms, label]) =>
        h(
          'label',
          {},
          h('input', {
            type: 'radio',
            name: 'research-leave',
            value: String(ms),
            'data-fk': `leave-${ms}`,
            checked: ms === closest,
            onchange: () => setResearchOptions({ leaveMs: ms }, `Suggest after ${label}.`),
          }),
          h('span', {}, label),
        ),
      ),
    ),
  );
}

async function setResearchOptions(fields, done) {
  if (S.rs.saving || !researchOptions(S.state)) return;
  S.rs.saving = true;
  try {
    const st = await request('set-research-options', fields, { patience: 15_000 });
    S.rs.saving = false;
    applyState(st);
    if (done) announce(done);
  } catch {
    S.rs.saving = false;
  }
  if (S.view === 'settings') renderSettings();
  if (S.view === 'chat' && !chatEmpty.hidden) renderEmptyChat();
}

/* ====================================================================== */
/* Home: your tasks                                                       */
/* ====================================================================== */

const HOME_ROWS = 5; // other unfinished tasks shown on Home before "N more"
const WEEK_MS = 7 * 24 * 3600_000;

function greeting(d = new Date()) {
  const hr = d.getHours();
  return hr < 5 ? 'Late night' : hr < 12 ? 'Morning' : hr < 17 ? 'Afternoon' : 'Evening';
}

// The one task Home leads with: State.current from the core (the task in front,
// or the one worked on last). A core older than that field sends none, so fall
// back to the most recently worked unfinished task, shown as the last one.
function currentTask(st, eps) {
  if (st?.current && typeof st.current.episodeId === 'number') return st.current;
  if (st && 'current' in st) return null;
  const e = eps?.find((x) => !x.finished);
  return e ? { episodeId: e.id, title: e.title, state: 'last', lastT: e.lastT, note: null, todayMs: 0 } : null;
}

// "32 min", "1 h 10 min": time spent on a task today.
function timeOnTask(ms) {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'Under a minute';
  if (min < 60) return `${min} min`;
  const hrs = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${hrs} h ${rest} min` : `${hrs} h`;
}

// One mark per row; the most useful one wins.
function taskStatus(e) {
  if (S.state?.nudge?.episodeId === e.id) return 'reminder';
  if (e.research === 'done') return 'research';
  if (e.research === 'sending') return 'looking';
  return null;
}

const STATUS_LABEL = {
  research: 'Research ready',
  reminder: 'Reminder waiting',
  looking: 'Looking it up',
  done: 'Done',
};

function statusMark(kind) {
  if (!kind) return null;
  const label = STATUS_LABEL[kind];
  const kids =
    kind === 'research' ? icon('cloud') : kind === 'reminder' ? icon('bell') : kind === 'done' ? icon('check') : kind === 'looking' ? [h('i'), h('i'), h('i')] : null;
  return h('span', { class: `mark mark-${kind}`, role: 'img', 'aria-label': label, title: label }, kids);
}

function taskRow(e, done = false) {
  return h(
    'button',
    { type: 'button', class: `task-row${done ? ' is-done' : ''}`, 'data-ep': String(e.id), onclick: () => openEpisode(e.id, 'home') },
    h('span', { class: 'task-name' }, str(e.title) || 'Untitled task'),
    statusMark(done ? 'done' : taskStatus(e)),
  );
}

// The card's content: "Right now" (or "Last on · 12 minutes ago"), the task's
// name, its latest note (what you're doing in it) and today's time on it.
function nowTask(cur, paused) {
  const isNow = cur.state === 'now' && !paused;
  const note = cur.note ? str(cur.note.note).trim() || str(cur.note.subject).trim() : '';
  const today = cur.todayMs >= 60_000 ? `${timeOnTask(cur.todayMs)} today` : '';
  return h(
    'button',
    {
      type: 'button',
      class: `now-task${isNow ? ' is-now' : ''}`,
      'data-ep': String(cur.episodeId),
      onclick: () => openEpisode(cur.episodeId, 'home'),
    },
    h('span', { class: 'now-label' }, isNow ? h('span', { class: 'now-dot', 'aria-hidden': 'true' }) : null, isNow ? 'Right now' : `Last on · ${agoLong(cur.lastT)}`),
    h('span', { class: 'now-title' }, str(cur.title) || 'Untitled task'),
    note && h('span', { class: 'now-note' }, note),
    today && h('span', { class: 'now-meta' }, today),
  );
}

function renderHome() {
  if (S.view !== 'home') return;
  const st = S.state;
  const eps = S.episodes;

  // While the model isn't ready its card sits above the tasks.
  const needModel = !!st && !modelReady();
  homeModel.hidden = !needModel;
  put(homeModel, needModel ? modelCard({ pointToTasks: false }) : null);
  setOwl(owlMood());

  if (!st || eps == null) {
    homeWait.hidden = false;
    homeWait.textContent = S.episodesError ? 'Your tasks couldn’t be loaded yet. Still trying.' : 'Getting your tasks…';
    homeMain.hidden = true;
    return;
  }
  homeWait.hidden = true;
  homeMain.hidden = false;

  const paused = !!st.capture?.paused;
  const now = Date.now();
  const cur = currentTask(st, eps);
  renderTopLine(cur, paused);
  renderFocus();
  const waiting = st.memory?.suggestions ?? 0;
  homeSuggest.hidden = waiting === 0;
  if (waiting) put(homeSuggest, h('span', {}, waiting === 1 ? 'A detour may belong to one of your tasks' : `${waiting} detours may belong to your tasks`), h('span', { class: 'suggest-go' }, 'Review'), icon('chev', 'sm'));

  // Keep focus on the same task or link across the redraw.
  const active = homeMain.contains(document.activeElement) ? document.activeElement : null;
  const focusEp = active?.dataset?.ep;
  const focusFk = active?.dataset?.fk;

  // The task you're on (or were on last).
  if (cur) put(nowBody, nowTask(cur, paused));
  else
    put(
      nowBody,
      h(
        'p',
        { class: 'task-empty' },
        eps.length === 0
          ? 'No tasks yet. Add what you’re working on below, and Sidekick keeps notes on it as you work in Chrome.'
          : paused
            ? 'Capture is paused. Resume it to keep notes on your tasks.'
            : 'Not on any of your tasks right now.',
      ),
    );

  // Everything else, quietly, underneath.
  const others = eps.filter((e) => !e.finished && e.id !== cur?.episodeId);
  const done = eps.filter((e) => e.finished && e.id !== cur?.episodeId && now - Number(e.submittedT ?? e.lastT) < WEEK_MS);
  otherList.hidden = others.length === 0 && done.length === 0;
  otherHead.hidden = others.length === 0;
  otherHead.textContent = cur ? 'Also on the go' : 'Your tasks';
  put(homeRows, others.slice(0, HOME_ROWS).map((e) => taskRow(e)));

  homeDone.hidden = !S.showDone || done.length === 0;
  put(homeDone, homeDone.hidden ? null : done.map((e) => taskRow(e, true)));

  const more = others.length - Math.min(others.length, HOME_ROWS);
  put(
    homeFoot,
    done.length > 0 &&
      h(
        'button',
        { type: 'button', class: 'card-link', 'data-fk': 'done', 'aria-expanded': String(S.showDone), onclick: toggleDone },
        `${done.length} done this week`,
        icon('chev', 'sm chev'),
      ),
    h('span', { class: 'card-fill' }),
    h('button', { type: 'button', class: 'card-link', 'data-fk': 'all', onclick: showAllTasks }, more > 0 ? `${more} more` : 'All tasks'),
  );
  syncConvLink();

  if (focusEp) homeMain.querySelector(`[data-ep="${CSS.escape(focusEp)}"]`)?.focus();
  else if (focusFk) homeMain.querySelector(`[data-fk="${CSS.escape(focusFk)}"]`)?.focus();
}

// "3 hours", "20 minutes": how long the person was away from a task.
function awayFor(t) {
  const m = Math.max(1, Math.round((Date.now() - Number(t)) / 60_000));
  if (m < 60) return plural(m, 'minute');
  const hrs = Math.round(m / 60);
  return hrs < 24 ? plural(hrs, 'hour') : plural(Math.round(hrs / 24), 'day');
}

// Home's top line. A waiting reminder: "Back after 3 hours. Catch me up ×". A
// research offer: the exact question, then "Send · Not now · only this question
// leaves". Otherwise the greeting. Being one line in place of the greeting,
// neither pushes the task card down when it arrives.
function renderTopLine(cur, paused) {
  const n = nudgeCard.n && S.nudgeGone !== nudgeCard.n.id ? nudgeCard.n : null;
  const o = !n && offerCard.o && S.rs.offerGone !== offerCard.o.key ? offerCard.o : null;
  if (n) {
    const same = cur?.episodeId === n.episodeId;
    put(
      homeGreet,
      h(
        'p',
        { class: 'top-line is-reminder' },
        icon('bell', 'top-ico'),
        h(
          'span',
          { class: 'top-text' },
          n.lastT ? (same ? `Back after ${awayFor(n.lastT)}.` : `Back to “${n.title}” after ${awayFor(n.lastT)}.`) : same ? 'Welcome back.' : `Back to “${n.title}”.`,
          ' ',
          h('button', { type: 'button', class: 'top-act', 'data-fk': 'top-catch', disabled: !modelReady() || !!activeTurn(), onclick: nudgeCatchUp }, 'Catch me up'),
        ),
        h('button', { type: 'button', class: 'top-x', 'data-fk': 'top-later', 'aria-label': 'Not now', title: 'Not now', onclick: () => nudgeAct('later') }, icon('close')),
      ),
    );
    return;
  }
  if (o) {
    const sending = S.rs.sending.has(o.episodeId);
    const canSend = cloudReady() && !sending;
    put(
      homeGreet,
      h(
        'div',
        { class: 'top-line is-offer' },
        icon('search', 'top-ico'),
        h(
          'div',
          { class: 'top-text' },
          h('p', {}, 'Ask Gemini: “', o.question, '”'),
          h(
            'p',
            { class: 'top-acts' },
            h('button', { type: 'button', class: 'top-act', 'data-fk': 'top-send', disabled: !canSend, title: cloudReady() ? null : 'This build has no cloud connection', onclick: () => sendResearch(o, 'line') }, sending ? 'Sending…' : 'Send'),
            h('button', { type: 'button', class: 'top-act quiet', 'data-fk': 'top-not-now', onclick: () => offerAct('later') }, 'Not now'),
            h('span', { class: 'top-note' }, '· only this question leaves'),
          ),
        ),
      ),
    );
    return;
  }
  // Open questions: the task's own searches, offered for a look-up. The person sees each one before it goes.
  const q = S.state?.research?.open;
  if (q && Array.isArray(q.searches) && q.searches.length && S.rs.openGone !== `${q.episodeId}:${q.t}`) {
    const sending = S.rs.openSending === q.episodeId;
    put(
      homeGreet,
      h(
        'div',
        { class: 'top-line is-offer' },
        icon('search', 'top-ico'),
        h(
          'div',
          { class: 'top-text' },
          h('p', {}, 'Look up what you searched for in “', str(q.episodeTitle), '”?'),
          h('ul', { class: 'top-list' }, q.searches.map((s) => h('li', {}, '“', str(s), '”'))),
          h(
            'p',
            { class: 'top-acts' },
            h('button', { type: 'button', class: 'top-act', 'data-fk': 'top-open-send', disabled: !cloudReady() || sending, title: cloudReady() ? null : 'This build has no cloud connection', onclick: () => openQuestionsAct(q, 'send') }, sending ? 'Sending…' : 'Send to Gemini'),
            h('button', { type: 'button', class: 'top-act quiet', 'data-fk': 'top-open-later', onclick: () => openQuestionsAct(q, 'later') }, 'Not now'),
            h('span', { class: 'top-note' }, q.searches.length === 1 ? '· only this search leaves' : '· only these searches leave'),
          ),
        ),
      ),
    );
    return;
  }
  if (S.nudgeMsg) {
    put(homeGreet, h('p', { class: 'top-line' }, icon('check', 'top-ico'), h('span', { class: 'top-text' }, S.nudgeMsg)));
    return;
  }
  put(homeGreet, paused ? 'Paused. Nothing new is being noticed.' : `${greeting()}.`);
}

function toggleDone() {
  S.showDone = !S.showDone;
  renderHome();
}

// Home's link back into the conversation: there once something was asked, and
// it says when an answer is still being worked out.
let convLinkText = '';
function syncConvLink() {
  homeConv.hidden = S.turns.length === 0;
  const text = activeTurn()?.status === 'asking' ? 'A question is waiting for you' : activeTurn() ? 'Answering… open the conversation' : 'Back to the conversation';
  if (homeConv.hidden || text === convLinkText) return;
  convLinkText = text;
  put(homeConv, icon('ask', 'sm'), h('span', {}, text), icon('chev', 'sm'));
}

/* ----- the owl ----- */

// 12 × 11 pixels. Each letter picks a colour; dots are empty.
const OWL_ROWS = [
  '..B......B..',
  '..BB....BB..',
  '.BBBBBBBBBB.',
  '.BEEBBBBEEB.',
  '.BEEBKKBEEB.',
  '.BBBBBBBBBB.',
  '.WBBBBBBBBW.',
  '.WBBLLLLBBW.',
  '..WBBLLBBW..',
  '...BBBBBB...',
  '...FF..FF...',
];
const OWL_COLOURS = { B: '#f2b84b', W: '#c98b2a', L: '#f8d991', E: '#fff6dc', K: '#e07b39', F: '#c98b2a' };
const OWL_LID = '#6b4710';
const OWL_PUPIL = '#141414';

function px(x, y, w, fill, cls = null, ht = 1) {
  const r = document.createElementNS(SVG, 'rect');
  r.setAttribute('x', String(x));
  r.setAttribute('y', String(y));
  r.setAttribute('width', String(w));
  r.setAttribute('height', String(ht));
  r.setAttribute('fill', fill);
  if (cls) r.setAttribute('class', cls);
  return r;
}

function pxGroup(cls, ...rects) {
  const g = document.createElementNS(SVG, 'g');
  g.setAttribute('class', cls);
  g.append(...rects);
  return g;
}

// 'watching': blinks and glances now and then. 'thinking': eyes up, dots
// (research is running). 'asleep': eyes shut, a floating z (capture paused).
function owlSvg(mood) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 -2 18 13');
  s.setAttribute('class', `owl owl-${mood}`);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('shape-rendering', 'crispEdges');
  OWL_ROWS.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const c = row[x];
      let w = 1;
      while (row[x + w] === c) w += 1;
      if (c !== '.') s.append(px(x, y, w, c === 'E' && mood === 'asleep' ? OWL_COLOURS.B : OWL_COLOURS[c]));
      x += w;
    }
  });
  if (mood === 'asleep') {
    const z = '#8f8f8f';
    s.append(px(2, 4, 2, OWL_LID), px(8, 4, 2, OWL_LID));
    s.append(pxGroup('owl-z', px(13, -1, 3, z), px(14, 0, 1, z), px(13, 1, 3, z)));
  } else if (mood === 'thinking') {
    s.append(px(3, 3, 1, OWL_PUPIL), px(9, 3, 1, OWL_PUPIL));
    s.append(px(13, 1, 1, '#b89cf5', 'owl-dot'), px(15, 1, 1, '#b89cf5', 'owl-dot d2'), px(17, 1, 1, '#b89cf5', 'owl-dot d3'));
  } else {
    s.append(px(3, 4, 1, OWL_PUPIL, 'owl-pupil-l'), px(8, 4, 1, OWL_PUPIL, 'owl-pupil-r'));
    s.append(pxGroup('owl-lids', px(2, 3, 2, OWL_COLOURS.B, null, 2), px(8, 3, 2, OWL_COLOURS.B, null, 2), px(2, 4, 2, OWL_LID), px(8, 4, 2, OWL_LID)));
  }
  return s;
}

function owlMood() {
  const st = S.state;
  if (!st || st.capture?.paused || model() === 'unavailable') return 'asleep';
  if ((st.research?.running ?? 0) > 0 || S.episodes?.some((e) => e.research === 'sending')) return 'thinking';
  return 'watching';
}

// The owl is redrawn only when its mood changes, so its animation runs undisturbed.
let owlShown = '';
function setOwl(mood) {
  if (mood === owlShown) return;
  owlShown = mood;
  put(owlPerch, owlSvg(mood));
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
    // The hidden list only while its tab is showing.
    if (S.view === 'memory' && S.memTab === 'hidden') {
      const hidden = await request('list-episodes', { hidden: true }, { patience: 60_000 });
      S.hiddenEpisodes = Array.isArray(hidden) ? hidden : [];
    }
  } catch {
    S.episodesError = S.episodes == null;
  } finally {
    episodesLoading = false;
  }
  renderHeader();
  if (S.view === 'memory') renderMemory();
  renderHome();
}

function renderMemory() {
  const inDetail = S.openId != null;
  memList.hidden = inDetail;
  memDetail.hidden = !inDetail;
  if (inDetail) renderDetail();
  else renderEpisodeList();
  syncComposer();
  updateComposer();
  renderSlot(); // the offer for an open task is a row of its page, not a card above it
}

function renderEpisodeList() {
  const onHidden = S.memTab === 'hidden';
  const eps = onHidden ? S.hiddenEpisodes : S.episodes;
  const st = S.state;
  for (const b of memTabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === S.memTab));
  const toReview = st?.memory?.suggestions ?? 0;
  memTabs.lastChild.textContent = toReview ? `Detours · ${toReview} to review` : 'Detours';
  memHead.hidden = !eps || eps.length === 0;
  filterInput.hidden = !eps || eps.length < 6;

  if (eps == null) {
    put(epListEl, h('p', { class: 'loading' }, S.episodesError ? 'Memory couldn’t be loaded yet. Still trying.' : 'Loading memory…'));
    return;
  }
  if (eps.length === 0 && onHidden) {
    put(epListEl, h('div', { class: 'mem-empty' }, h('h2', {}, 'No detours'), h('p', {}, 'Activity that fits none of your tasks is kept here, out of the way.')));
    return;
  }
  if (eps.length === 0) {
    const paused = !!st?.capture?.paused;
    put(epListEl, 
      h(
        'div',
        { class: 'mem-empty' },
        h('h2', {}, 'No tasks yet'),
        h(
          'p',
          {},
          paused
            ? 'Capture is paused, so nothing new is being noted.'
            : 'Add a task on Home. As you work in Chrome, the on-device model writes short notes and files them into the tasks you added.',
        ),
        paused && h('button', { type: 'button', onclick: togglePause }, 'Resume capture'),
      ),
    );
    return;
  }

  const notes = (onHidden ? null : st?.memory?.burstCount) ?? eps.reduce((n, e) => n + (e.burstCount || 0), 0);
  const q = S.filter.trim().toLowerCase();
  const shown = q
    ? eps.filter((e) => `${str(e.title)} ${str(e.about)} ${(e.sites ?? []).join(' ')}`.toLowerCase().includes(q))
    : eps;
  memSummary.textContent = q
    ? `${shown.length} of ${plural(eps.length, 'task')}`
    : onHidden
      ? `${plural(eps.length, 'detour')} · ${plural(notes, 'note')}`
      : `${plural(eps.length, 'task')} · ${plural(notes, 'note')}`;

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
          h('span', { class: 'ep-title-line' }, h('span', { class: 'ep-title' }, str(e.title) || 'Untitled task'), e.active && h('span', { class: 'active-mark' }, 'Active')),
          e.suggest && h('span', { class: 'ep-suggest' }, 'Looks like part of “', taskTitle(e.suggest.into), '”'),
          e.about && h('span', { class: 'ep-about' }, str(e.about)),
          tagLine(e, 'span', 'ep-tags', true),
          h('span', { class: 'ep-meta' }, [range(e.firstT, e.lastT), plural(e.burstCount || 0, 'note'), hostList(e.sites)].filter(Boolean).join(' · ')),
        ),
      ),
    ),
  );
  put(epListEl, shown.length ? list : h('p', { class: 'loading' }, 'No episodes match.'));
  if (focusId) epListEl.querySelector(`[data-ep="${CSS.escape(focusId)}"]`)?.focus();
}

// A quiet tag for a task whose form was submitted and left alone since.
function submittedTag(e, tag, cls) {
  return tagLine(e, tag, cls, false);
}

function submittedChip(e) {
  if (e?.finished !== true || typeof e.submittedT !== 'number') return null;
  return h('span', { class: 'tag done-tag', title: `A form was submitted in this task ${dayTime(e.submittedT)}, and nothing was typed in it after that` }, icon('check', 'sm'), `Submitted ${dayTime(e.submittedT)}`);
}

// EpisodeSummary.research as a small tag. Nothing for 'declined', null, or an older core.
const RESEARCH_TAGS = {
  done: ['Research ready', 'check'],
  sending: ['Looking it up…', 'spin'],
  offered: ['Research suggested', 'search'],
  failed: ['Research didn’t finish', 'alert'],
};

function researchChip(e) {
  const t = RESEARCH_TAGS[e?.research];
  if (!t) return null;
  return h('span', { class: `tag rs-tag rs-${e.research}` }, icon(t[1], `sm${e.research === 'sending' ? ' spin' : ''}`), t[0]);
}

function tagLine(e, tag, cls, withResearch) {
  const kids = [submittedChip(e), withResearch && researchChip(e)].filter(Boolean);
  return kids.length ? h(tag, { class: cls }, kids) : null;
}

// Opens a task from a link outside the lists (a reminder, research, an answer
// in the chat); Back on its page returns to the screen it was opened from.
function openEpisodeFrom(id) {
  const from = S.view === 'chat' ? 'chat' : S.view !== 'memory' ? 'home' : S.openId == null ? 'memory' : S.detailFrom;
  openEpisode(id, from);
}

// The All tasks list itself, never a task page left open there earlier.
function showAllTasks() {
  S.openId = null;
  S.detail = undefined;
  show('memory');
}

// `from`: 'home', 'chat' or 'memory' (the All tasks list), where Back on the task page goes.
const BACK_LABEL = { home: 'Tasks', chat: 'Conversation', memory: 'All tasks' };
function openEpisode(id, from = 'memory') {
  S.detailFrom = from;
  if (S.view !== 'memory') show('memory');
  S.openId = id;
  S.detail = undefined;
  S.allNotes = false;
  S.taskMenu = null;
  // Opening the task shows its research, so the "ready" row has done its job.
  if (S.rs.sent?.episodeId === id && S.rs.sent.phase !== 'sending') {
    S.rs.sent = null;
    renderSlot();
  }
  renderMemory();
  loadDetail(id);
}

async function loadDetail(id, { quiet = false } = {}) {
  let changed = true;
  try {
    const d = await request('get-episode', { id }, { patience: 30_000 });
    if (S.openId !== id) return;
    const next = d && typeof d === 'object' ? d : null;
    // A quiet reload that brings nothing new leaves the page alone, so the
    // question field, its focus and the search-suggestions frame stay as they are.
    changed = !quiet || JSON.stringify(next) !== JSON.stringify(S.detail);
    S.detail = next;
  } catch {
    if (S.openId !== id || quiet) return;
    S.detail = null;
  }
  if (!quiet) watchResearch();
  // The next step is being written: look again shortly (nothing announces it).
  if (S.detail?.catchUp?.state === 'working') setTimeout(() => S.openId === id && loadDetail(id, { quiet: true }), 1500);
  if (S.view === 'memory' && changed) {
    const scroller = memDetail.querySelector('.scroll');
    const top = quiet && scroller ? scroller.scrollTop : 0;
    renderDetail();
    if (quiet) {
      const s2 = memDetail.querySelector('.scroll');
      if (s2) s2.scrollTop = top;
    } else if (S.rs.focus === id && memDetail.querySelector('#research-section')) {
      S.rs.focus = null;
      // Scroll only the task page's own scroller, never the panel itself.
      const sec = memDetail.querySelector('#research-section');
      const scroller = memDetail.querySelector('.scroll');
      if (scroller) scroller.scrollTop += sec.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
      sec.querySelector('h3')?.focus({ preventScroll: true });
    } else {
      memDetail.querySelector('.detail-title')?.focus();
    }
  }
}

function closeEpisode() {
  const id = S.openId;
  S.openId = null;
  S.detail = undefined;
  if (S.detailFrom === 'home') {
    show('home');
    homeRows.querySelector(`[data-ep="${CSS.escape(String(id))}"]`)?.focus();
    return;
  }
  if (S.detailFrom === 'chat') {
    show('chat');
    return;
  }
  renderMemory();
  epListEl.querySelector(`[data-ep="${CSS.escape(String(id))}"]`)?.focus();
}

// The task page (T1, "resume first", 2026-11-26): where you left off, what's
// left (when research came back), then the notes before that. Ask is the
// composer below, scoped to this task; Edit and Remove sit under the ⋯ menu.
function renderDetail() {
  const d = S.detail;
  const mine = d && d.user && !d.hidden;
  const bar = h(
    'div',
    { class: 'subbar task-bar' },
    h('button', { type: 'button', class: 'quiet back', 'data-fk': 'back', onclick: closeEpisode }, icon('back'), BACK_LABEL[S.detailFrom] ?? 'All tasks'),
    h('span', { class: 'subbar-fill' }),
    mine && taskMenu(d),
  );
  let body;
  if (d === undefined) body = h('p', { class: 'loading' }, 'Opening task…');
  else if (d === null) body = h('div', { class: 'mem-empty' }, h('h2', {}, 'Not in memory'), h('p', {}, 'This task isn’t in memory any more. It may have been cleared.'));
  else {
    const notes = (Array.isArray(d.notes) ? d.notes : []).filter((n) => n && typeof n === 'object');
    body = h(
      'div',
      { class: 'detail t1' },
      h('h2', { class: 'detail-title', tabindex: '-1' }, str(d.title) || 'Untitled task'),
      d.user && S.editTask !== d.id && d.desc && h('p', { class: 'detail-desc' }, str(d.desc)),
      d.user && S.editTask === d.id && taskEditor(d),
      submittedTag(d, 'p', 'detail-tags'),
      d.hidden && h('p', { class: 'detail-hidden' }, d.user ? 'You removed this task. Its notes are kept here.' : 'A detour: this activity fit none of your tasks.'),
      d.hidden && d.suggest &&
        h(
          'div',
          { class: 'suggest-box' },
          h('p', {}, 'This looks like part of “', taskTitle(d.suggest.into), '”. Merge it in?'),
          h(
            'div',
            { class: 'suggest-acts' },
            h('button', { type: 'button', class: 'primary', 'data-fk': 'suggest-merge', title: 'Moves its notes and pages into that task. This can’t be undone.', onclick: () => answerSuggestion(d, 'merge') }, 'Merge'),
            h('button', { type: 'button', 'data-fk': 'suggest-no', title: 'Keeps it as a detour, and stops suggesting that task for it', onclick: () => answerSuggestion(d, 'no') }, 'No, it’s a detour'),
          ),
        ),
      d.hidden &&
        h(
          'div',
          { class: 'detail-actions' },
          d.user && h('button', { type: 'button', class: 'primary', 'data-fk': 'task-restore', onclick: () => restoreTask(d) }, 'Put back on my list'),
          !d.user && h('button', { type: 'button', class: 'primary', 'data-fk': 'task-promote', title: 'Adds it to your tasks with its notes. You can rename it afterwards.', onclick: () => promoteTask(d.id) }, 'Make this a task'),
          mergePicker(d),
        ),
      leftOff(d, notes),
      nextSection(d),
      lookupsSection(d),
      earlierNotes(notes),
      pagesSection(d),
    );
  }
  // Keep focus (and the caret in a field) across a re-render.
  const active = memDetail.contains(document.activeElement) ? document.activeElement : null;
  const fk = active?.dataset?.fk;
  const sel = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  put(memDetail, bar, h('div', { class: 'scroll' }, body));
  if (fk) {
    const again = memDetail.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (again && !again.disabled) {
      again.focus({ preventScroll: true });
      if (sel && typeof again.setSelectionRange === 'function') again.setSelectionRange(sel[0], sel[1]);
    } else {
      memDetail.querySelector('#research-head')?.focus({ preventScroll: true });
    }
  }
  for (const ta of memDetail.querySelectorAll('textarea.rq-input')) growField(ta);
  syncComposer();
  updateComposer();
}

// ⋯ on the task page: Edit and Remove, out of the way until wanted. A click elsewhere closes it.
document.addEventListener('pointerdown', (ev) => {
  if (S.taskMenu == null || ev.target.closest?.('.task-menu-wrap')) return;
  S.taskMenu = null;
  if (S.view === 'memory' && S.openId != null) renderDetail();
});
function taskMenu(d) {
  const open = S.taskMenu === d.id;
  const close = () => {
    S.taskMenu = null;
    renderDetail();
    memDetail.querySelector('[data-fk="task-menu"]')?.focus();
  };
  return h(
    'span',
    { class: 'task-menu-wrap' },
    h('button', {
      type: 'button',
      class: 'quiet task-menu-btn',
      'data-fk': 'task-menu',
      'aria-label': 'Edit or remove this task',
      'aria-haspopup': 'menu',
      'aria-expanded': String(open),
      onclick: () => {
        S.taskMenu = open ? null : d.id;
        renderDetail();
        if (!open) memDetail.querySelector('.task-menu [role="menuitem"]')?.focus();
      },
    }, icon('more')),
    open &&
      h(
        'div',
        { class: 'task-menu', role: 'menu', onkeydown: (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } } },
        h('button', { type: 'button', role: 'menuitem', 'data-fk': 'task-edit', onclick: () => { S.taskMenu = null; editTask(d.id); } }, 'Edit name and description'),
        h('button', { type: 'button', role: 'menuitem', class: 'danger-text', 'data-fk': 'task-remove', title: 'Takes it off your list. Its notes are kept, and adding the same name brings it back.', onclick: () => { S.taskMenu = null; removeTask(d.id); } }, 'Remove task'),
      ),
  );
}

// The newest note, in the same card as Home's "Right now".
function leftOff(d, notes) {
  const last = notes.at(-1);
  const cur = S.state?.current;
  const now = cur && cur.episodeId === d.id && cur.state === 'now';
  const label = now
    ? h('h3', { class: 'lbl' }, h('span', { class: 'now-dot', 'aria-hidden': 'true' }), 'Right now')
    : h('h3', { class: 'lbl' }, last?.t ? `Where you left off · ${agoLong(last.t)}` : 'Where you left off', bySymbol('device'));
  return h(
    'section',
    { class: 'tp-sec' },
    label,
    last
      ? h('div', { class: 'left-card' }, str(last.subject).trim() && h('p', { class: 'left-subject' }, str(last.subject)), h('p', { class: 'left-note' }, str(last.note)))
      : h('p', { class: 'tp-quiet' }, d.hidden ? 'No notes in it.' : 'No notes yet. They land here as you work on this task in Chrome.'),
  );
}

// Everything looked up (or ready to be looked up) for this task, one row per
// question: the task's research question first, then the person's own searches
// ("open questions"). Every row has the same shape: the question, then its state
// or a short answer, opening into the details and sources.
function lookupsSection(d) {
  if (!researchOptions(S.state)) return null;
  const r = d?.researchDetail && typeof d.researchDetail === 'object' && d.researchDetail.state !== 'declined' ? d.researchDetail : null;
  const open = (Array.isArray(d?.openQuestions) ? d.openQuestions : []).filter((x) => x && typeof x === 'object' && str(x.query).trim());
  if (!r && !open.length) return null;
  const waiting = open.filter((x) => x.state === 'offered' || x.state === 'failed');
  return h(
    'section',
    { class: 'tp-sec lookups', id: 'research-section', 'aria-labelledby': 'research-head' },
    h('h3', { class: 'lbl', id: 'research-head', tabindex: '-1', 'data-fk': 'research-head' }, 'Looked up for this task', bySymbol('cloud')),
    h('ul', { class: 'lk-list' }, r && researchRow(d, r), open.map((x, i) => openRow(d, x, i, x === waiting.at(-1) ? openActs(d, open, waiting) : null))),
    (waiting.length > 0 || r?.state === 'offered') && h('p', { class: 'tp-dev lk-note' }, icon('cloud', 'sm'), 'Only these questions go to Gemini, exactly as shown, and only when you say so.'),
  );
}

// The task's research question. Offered and failed keep their own forms (edit, send, try again).
function researchRow(d, r) {
  const res = r.state === 'done' && r.result && typeof r.result === 'object' ? r.result : null;
  const key = `${d.id}:r`;
  const head = h('p', { class: 'lk-q' }, str(r.question).trim() || `About “${str(r.subject).trim()}”`);
  if (r.state === 'offered') return researchOfferRow(d, r);
  if (r.state === 'failed') {
    const retry = questionForm({ episodeId: d.id, title: str(d.title), subject: str(r.subject).trim(), question: str(r.question).trim(), prevSentT: r.sentT }, 'retry');
    return h(
      'li',
      { class: 'lk is-failed' },
      head,
      h('p', { class: 'lk-state lk-bad' }, icon('alert', 'sm'), h('span', {}, 'The look-up didn’t finish. ', str(r.error).trim() || 'Gemini didn’t send an answer.')),
      S.rs.notSent.get(d.id) && h('p', { class: 'rq-hint', role: 'status' }, S.rs.notSent.get(d.id)),
      h('div', { class: 'lk-acts' }, retry.send),
    );
  }
  if (r.state === 'sending') return h('li', { class: 'lk is-sending' }, head, h('p', { class: 'lk-state' }, 'Looking it up…'));
  if (!res) return h('li', { class: 'lk' }, head, h('p', { class: 'lk-state' }, 'The answer was stored without its text.'));
  const app = r.kind === 'application';
  const items = (Array.isArray(res.items) ? res.items : []).filter((x) => x && typeof x === 'object' && str(x.name).trim()).slice(0, 8);
  const left = app ? items.filter((x) => x.status !== 'done').length : 0;
  const extra = app && items.length ? (left ? `${left} of ${items.length} still to do, by your notes` : `All ${items.length} done, by your notes`) : '';
  return answerRow(key, head, res, { deadline: str(res.deadline).trim(), extra, items, app, t: r.doneT, html: str(res.suggestionsHtml).trim() });
}

// The task's research question, offered: the question as the row's head (Edit
// opens it in a field), with Look it up and Don't suggest underneath.
function researchOfferRow(d, r) {
  const o = { episodeId: d.id, title: str(d.title), subject: str(r.subject).trim(), question: str(r.question).trim(), prevSentT: r.sentT };
  if (!o.subject || !o.question) return h('li', { class: 'lk is-offered' }, h('p', { class: 'lk-state' }, 'Research was suggested for this task.'));
  const editing = S.rqEdit === d.id;
  const form = questionForm(o, 'detail');
  const draft = S.rs.drafts.has(d.id) ? str(S.rs.drafts.get(d.id)).trim() : o.question;
  return h(
    'li',
    { class: 'lk is-offered' },
    editing ? form.el : h('p', { class: 'lk-q' }, draft),
    h('p', { class: 'lk-state' }, 'Not looked up yet. Picked from this task’s page titles, on this device.'),
    h(
      'div',
      { class: 'lk-acts' },
      form.send,
      !editing && h('button', { type: 'button', class: 'quiet', 'data-fk': 'rq-edit', onclick: () => { S.rqEdit = d.id; renderDetail(); memDetail.querySelector('.rq-input')?.focus(); } }, 'Edit question'),
      h('button', { type: 'button', class: 'quiet', 'data-fk': 'rq-never', onclick: () => declineFromDetail(d) }, 'Don’t suggest'),
    ),
  );
}

// Look up the waiting searches (one call sends them all), under the last of them.
function openActs(d, open, waiting) {
  const sending = S.rs.openSending === d.id;
  const q = { episodeId: d.id, t: 0 };
  return h(
    'div',
    { class: 'lk-acts' },
    h('button', { type: 'button', class: 'primary', 'data-fk': 'open-send', disabled: !cloudReady() || sending, title: cloudReady() ? null : 'This build has no cloud connection', onclick: () => openQuestionsAct(q, 'send') },
      icon(sending ? 'spin' : 'search', `sm${sending ? ' spin' : ''}`), sending ? 'Sending…' : waiting.length === 1 ? 'Look it up' : `Look up both`),
    open.some((x) => x.state === 'offered') && h('button', { type: 'button', class: 'quiet', 'data-fk': 'open-never', onclick: () => openQuestionsAct(q, 'never') }, waiting.length === 1 ? 'Don’t look it up' : 'Don’t look these up'),
  );
}

// One of the person's own searches. `acts`: the look-up buttons, on the last waiting one.
function openRow(d, x, i, acts = null) {
  const head = h('p', { class: 'lk-q' }, '“', str(x.query).trim(), '”');
  const a = x.state === 'done' && x.answer && typeof x.answer === 'object' ? x.answer : null;
  if (!a) {
    const say = { offered: 'Not looked up yet.', sending: 'Looking it up…', failed: `The look-up didn’t finish.${x.error ? ` ${str(x.error)}` : ''}` }[x.state] ?? '';
    return h('li', { class: `lk is-${str(x.state)}` }, head, say && h('p', { class: 'lk-state' }, say), acts);
  }
  const items = (Array.isArray(a.items) ? a.items : []).filter((it) => it && typeof it === 'object' && str(it.name).trim()).slice(0, 8);
  return answerRow(`${d.id}:q${i}`, head, a, { items, t: x.doneT });
}

// A finished look-up: the short answer, and "More" for the points, caveats and sources.
function answerRow(key, head, res, { deadline = '', extra = '', items = [], app = false, t = null, html = '' }) {
  const open = S.lkOpen === key;
  const summary = str(res.summary).trim();
  const caveats = str(res.caveats).trim();
  const sources = (Array.isArray(res.sources) ? res.sources : []).filter((s) => s && typeof s === 'object');
  const searched = res.searched === true;
  const from = [searched ? 'Gemini, with a web search' : 'Gemini’s memory, no web search', sources.length && plural(sources.length, 'source'), typeof t === 'number' && dayTime(t)].filter(Boolean).join(' · ');
  return h(
    'li',
    { class: `lk is-done${open ? ' is-open' : ''}` },
    head,
    res.known === false && h('p', { class: 'lk-state' }, 'Gemini found nothing reliable.'),
    deadline && h('p', { class: 'tp-due' }, icon('calendar'), h('span', {}, /^(due|by|deadline|closes)\b/i.test(deadline) ? deadline : `Due ${deadline}`)),
    summary && h('p', { class: 'lk-sum' }, summary),
    extra && h('p', { class: 'lk-extra' }, icon('chip', 'sm'), extra),
    open && items.length > 0 && h('ul', { class: 'tp-items' }, items.map((x) => leftItem(x, app))),
    open && caveats && h('p', { class: 'lk-caveats' }, h('b', {}, 'Worth knowing: '), caveats),
    open && !searched && h('p', { class: 'rs-warn' }, icon('alert', 'sm'), h('span', {}, 'This came from the model’s memory, not a web search. Dates and deadlines may be out of date.')),
    open && sources.length > 0 && h('div', { class: 'rs-sources' }, h('ul', {}, sources.map(sourceItem))),
    open && html && suggestionsFrame(html),
    open && str(res.model).trim() && h('p', { class: 'lk-model' }, `Answered by ${str(res.model).trim()}${duration(res.ms) ? ` in ${duration(res.ms)}` : ''}`),
    h(
      'button',
      { type: 'button', class: 'quiet tp-src', 'data-fk': `lk-${key}`, 'aria-expanded': String(open), onclick: () => { S.lkOpen = open ? null : key; renderDetail(); } },
      icon('cloud', 'sm'),
      h('span', {}, open ? 'Show less' : from),
      icon('chev', 'sm'),
    ),
  );
}

const LEFT_WORD = { done: 'Done', started: 'Started', no_evidence: 'Not seen' };
function leftItem(x, app) {
  const st = app ? STATUS[x.status] : null;
  const detail = str(x.detail).trim();
  return h(
    'li',
    { class: 'tp-item', 'data-status': app ? (st ? x.status : 'unchecked') : 'none' },
    app ? icon(st ? st[0] : 'ring', 'tp-mark') : h('span', { class: 'tp-bullet', 'aria-hidden': 'true' }),
    h('div', { class: 'tp-item-body' }, h('p', { class: 'tp-name' }, str(x.name).trim()), detail && h('p', { class: 'tp-detail' }, detail)),
    app && h('span', { class: 'tp-state' }, LEFT_WORD[x.status] ?? 'Not checked'),
  );
}

// Every note but the newest, newest first: three at first, then all of them by day.
function earlierNotes(notes) {
  const rest = notes.slice(0, -1).reverse();
  if (!rest.length) return null;
  const all = S.allNotes;
  let list;
  if (!all) {
    list = h('ul', { class: 'tp-notes' }, rest.slice(0, 3).map((n) => h('li', {}, h('span', { class: 'tp-when' }, n.t ? dayLabel(n.t) : ''), h('span', { class: 'tp-text' }, str(n.note)))));
  } else {
    const days = [];
    for (const n of rest) {
      const key = n.t ? dayLabel(n.t) : '';
      if (days.at(-1)?.key !== key) days.push({ key, notes: [] });
      days.at(-1).notes.push(n);
    }
    list = days.map((g) =>
      h('div', { class: 'tp-day' },
        h('h4', {}, g.key),
        h('ul', { class: 'tp-notes' }, g.notes.map((n) => h('li', {}, h('span', { class: 'tp-when' }, n.t ? clock(n.t) : ''), h('div', { class: 'tp-text' }, str(n.subject).trim() && h('p', { class: 'tp-subj' }, str(n.subject)), h('p', {}, str(n.note))))))),
    );
  }
  return h(
    'section',
    { class: 'tp-sec' },
    h('h3', { class: 'lbl' }, 'Before that'),
    list,
    rest.length > 3 &&
      h('button', { type: 'button', class: 'quiet tp-link', 'data-fk': 'all-notes', 'aria-expanded': String(all), onclick: () => { S.allNotes = !all; renderDetail(); } },
        all ? 'Show fewer' : `All ${plural(notes.length, 'note')}`),
  );
}

// A task the person added: its name and description are theirs to change.
function taskEditor(d) {
  return h(
    'form',
    { class: 'task-edit', onsubmit: (ev) => saveTask(ev, d.id) },
    h('input', { type: 'text', class: 'add-title', name: 'title', 'data-fk': 'edit-title', maxlength: '80', value: str(d.title), 'aria-label': 'Task name', autocomplete: 'off' }),
    h('input', { type: 'text', class: 'add-desc', name: 'desc', 'data-fk': 'edit-desc', maxlength: '300', value: str(d.desc), placeholder: 'Description (optional)', 'aria-label': 'Task description, optional', autocomplete: 'off' }),
    h('div', { class: 'task-edit-acts' }, h('button', { type: 'submit', class: 'primary' }, 'Save'), h('button', { type: 'button', class: 'quiet', onclick: () => editTask(null) }, 'Cancel')),
  );
}

function editTask(id) {
  S.editTask = id;
  renderDetail();
  if (id != null) memDetail.querySelector('[data-fk="edit-title"]')?.focus();
}

async function saveTask(ev, id) {
  ev.preventDefault();
  const title = ev.target.elements.title.value.trim();
  if (!title) return;
  try {
    await request('update-task', { id, title, desc: ev.target.elements.desc.value.trim() });
  } catch {
    return; // the banner says the core is not answering; the form stays as typed
  }
  S.editTask = null;
  await Promise.all([loadDetail(id, { quiet: true }), loadEpisodes()]);
}

// A hidden task becomes one of the person's, and its name opens for editing (the model wrote it).
async function promoteTask(id) {
  try {
    const r = await request('promote-task', { id });
    if (!r?.ok) return;
  } catch {
    return;
  }
  S.memTab = 'mine';
  S.editTask = id;
  await Promise.all([loadDetail(id, { quiet: true }), loadEpisodes()]);
  memDetail.querySelector('[data-fk="edit-title"]')?.select();
}

// Moving a hidden task's notes and history into one of the person's tasks: pick the task, then Merge.
function mergePicker(d) {
  const tasks = (S.episodes ?? []).filter((e) => e.id !== d.id);
  if (!tasks.length) return null;
  const pick = h(
    'select',
    { class: 'merge-pick', 'data-fk': 'merge-pick', 'aria-label': 'Merge into one of your tasks', onchange: () => (go.disabled = !pick.value) },
    h('option', { value: '' }, 'Merge into…'),
    tasks.map((e) => h('option', { value: String(e.id) }, str(e.title) || 'Untitled task')),
  );
  if (S.mergeInto?.from === d.id && tasks.some((e) => e.id === S.mergeInto.into)) pick.value = String(S.mergeInto.into);
  const go = h('button', { type: 'button', 'data-fk': 'merge-go', disabled: !pick.value, title: 'Moves its notes and pages into that task. This can’t be undone.', onclick: () => mergeTask(d.id, Number(pick.value)) }, 'Merge');
  pick.addEventListener('change', () => (S.mergeInto = pick.value ? { from: d.id, into: Number(pick.value) } : null)); // kept across redraws
  return h('span', { class: 'merge-row' }, pick, go);
}

async function answerSuggestion(d, action) {
  const into = d.suggest?.into;
  try {
    const r = await request('suggestion-action', { id: d.id, action }, { patience: 90_000 });
    if (!r?.ok) return;
  } catch {
    return;
  }
  await loadEpisodes();
  if (action === 'merge' && into != null) {
    S.memTab = 'mine';
    openEpisode(into, 'memory'); // the task it went into, with the notes of both
  } else await loadDetail(d.id, { quiet: true });
}

async function mergeTask(id, into) {
  try {
    const r = await request('merge-task', { id, into }, { patience: 90_000 });
    if (!r?.ok) return;
  } catch {
    return;
  }
  S.mergeInto = null;
  S.memTab = 'mine';
  await loadEpisodes();
  openEpisode(into, 'memory'); // the task it went into, with the notes of both
}

// Who produced a section: the chip for the model on this device, the cloud for Gemini (the same
// symbols as everywhere else in the panel, and on the owl's card).
function bySymbol(by) {
  const cloud = by === 'cloud';
  return h('span', { class: `by ${cloud ? 'by-cloud' : 'by-device'}`, role: 'img', 'aria-label': cloud ? 'Looked up by Gemini' : 'Done on this device', title: cloud ? 'Looked up by Gemini, from a question you approved' : 'Done on this device' }, icon(cloud ? 'cloud' : 'chip', 'sm'));
}

// The catch-up's next step: one line the on-device model writes once for the task as it is now
// (the same line the owl's card shows). Nothing while there is none.
function nextSection(d) {
  const c = d?.catchUp;
  if (!d?.user || d.hidden || !c || (c.state !== 'ready' && c.state !== 'working')) return null;
  return h(
    'section',
    { class: 'tp-sec next-step' },
    h('h3', { class: 'lbl' }, 'Next', bySymbol('device')),
    c.state === 'ready' ? h('p', { class: 'next-text' }, str(c.next)) : h('p', { class: 'tp-quiet', role: 'status' }, 'Working out a next step…'),
  );
}

// The pages a task of the person's owns, each with a way to take it out ("not part of this"):
// the notes made on that page move to a detour, and later work there is filed with it.
function pagesSection(d) {
  const pages = (Array.isArray(d?.pages) ? d.pages : []).map(str).filter(Boolean);
  if (!d?.user || d.hidden || !pages.length) return null;
  return h(
    'section',
    { class: 'tp-sec task-pages', 'aria-labelledby': 'task-pages-head' },
    h('h3', { class: 'lbl', id: 'task-pages-head' }, 'Pages in this task'),
    h(
      'ul',
      { class: 'page-list' },
      pages.map((p) =>
        h(
          'li',
          {},
          h('span', { class: 'page-name', title: p }, p),
          h('button', { type: 'button', class: 'quiet page-out', title: 'Moves this page and the notes made on it out of the task, into Detours', onclick: () => detachPage(d.id, p) }, 'Not part of this'),
        ),
      ),
    ),
  );
}

async function detachPage(id, page) {
  try {
    await request('detach-page', { id, page }, { patience: 90_000 });
  } catch {
    return; // the banner says the core is not answering
  }
  await Promise.all([loadDetail(id, { quiet: true }), loadEpisodes()]);
}

// A removed task comes back under its own name, with its notes.
async function restoreTask(d) {
  try {
    await request('add-task', { title: d.title });
  } catch {
    return;
  }
  await Promise.all([loadDetail(d.id, { quiet: true }), loadEpisodes()]);
}

async function removeTask(id) {
  try {
    await request('remove-task', { id });
  } catch {
    return;
  }
  S.editTask = null;
  closeEpisode();
  await loadEpisodes();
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
          researchOptions(st)
            ? h('p', {}, 'All of it is stored on this computer and none of it is sent anywhere: notes and answers come from Chrome’s on-device model. The only thing that ever leaves is a research question you approved, or let send with “Send without asking”. Each one is listed under Research below.')
            : h('p', {}, 'All of it is stored on this computer. In this version nothing is sent anywhere: notes and answers come from Chrome’s on-device model, and anything that would need a cloud model is shown to you instead of sent.'),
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
        remindersSection(st),
        researchSettings(st),
        h(
          'div',
          { class: 'set' },
          h('h3', {}, 'Developer'),
          h(
            'div',
            { class: 'clear-row' },
            h('button', { type: 'button', 'data-fk': 'export', disabled: S.exporting, onclick: onExport }, 'Save debug file'),
            S.exportMsg && h('span', { class: 'checked', role: 'status' }, S.exportMsg),
          ),
          h('p', {}, 'Saves the raw activity log and Sidekick’s memory to a file on this computer. The file contains what you did in Chrome, so keep it private.'),
          remindAfter(st),
          suggestAfter(st),
        ),
      ),
    ),
  );
  const scroller = viewSettings.querySelector('.scroll');
  if (scroller) scroller.scrollTop = scrollTop;
  if (focusKey) viewSettings.querySelector(`[data-fk="${focusKey}"]`)?.focus({ preventScroll: true });
}

// Settings → Reminders. Left out entirely when the core is an older build
// that sends no `nudges`.
function remindersSection(st) {
  const n = nudgeOptions(st);
  if (!n) return null;
  const c = n.counts;
  return h(
    'div',
    { class: 'set' },
    h('h3', {}, 'Reminders'),
    h(
      'div',
      { class: 'set-row set-switch' },
      h('p', { id: 'set-nudges' }, 'Remind me when I come back to unfinished work'),
      h('button', {
        type: 'button',
        class: 'switch',
        role: 'switch',
        'data-fk': 'nudge-switch',
        'aria-checked': String(n.enabled),
        'aria-labelledby': 'set-nudges',
        'aria-describedby': 'set-nudges-how',
        onclick: () => setNudgeOptions({ enabled: !n.enabled }, n.enabled ? 'Reminders off.' : 'Reminders on.'),
      }),
    ),
    h(
      'p',
      { id: 'set-nudges-how' },
      'When you return to a task you left a while ago, a card shows where you left off. Whether to show it is decided on this device by simple rules, without the model.',
    ),
    h(
      'p',
      { class: 'nudge-counts', title: 'Counted on this device' },
      [`Shown ${c.shown}`, `Caught up ${c.caughtUp}`, `Not now ${c.later}`, `Muted ${c.muted}`].join(' · '),
    ),
  );
}

const AWAY_CHOICES = [
  [20 * MIN, '20 minutes'],
  [MIN, '1 minute (for demos)'],
];

function remindAfter(st) {
  const n = nudgeOptions(st);
  if (!n) return null;
  // The closest choice is marked, in case the core holds some other value.
  const closest = AWAY_CHOICES.reduce((a, b) => (Math.abs(b[0] - n.awayMs) < Math.abs(a[0] - n.awayMs) ? b : a))[0];
  return h(
    'fieldset',
    { class: 'choice' },
    h('legend', {}, 'Remind after'),
    h('p', { class: 'choice-hint' }, 'How long you need to be away from a task before coming back to it counts.'),
    h(
      'div',
      { class: 'choice-row' },
      AWAY_CHOICES.map(([ms, label]) =>
        h(
          'label',
          {},
          h('input', {
            type: 'radio',
            name: 'nudge-away',
            value: String(ms),
            'data-fk': `away-${ms}`,
            checked: ms === closest,
            onchange: () => setNudgeOptions({ awayMs: ms }, `Remind after ${label}.`),
          }),
          h('span', {}, label),
        ),
      ),
    ),
  );
}

async function setNudgeOptions(fields, done) {
  if (S.nudgeSaving) return;
  S.nudgeSaving = true;
  try {
    const st = await request('set-nudge-options', fields, { patience: 15_000 });
    S.nudgeSaving = false;
    applyState(st);
    if (done) announce(done);
  } catch {
    S.nudgeSaving = false;
  }
  if (S.view === 'settings') renderSettings();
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
    // clear-memory deletes every research record and the log of what was sent.
    S.rs.sent = null;
    S.rs.drafts.clear();
    S.rs.notSent.clear();
    if (S.rs.log) S.rs.log = [];
    S.clearMsg = 'Memory cleared.';
    applyState(st);
    announce('Memory cleared.');
  } catch {
    S.clearMsg = 'The extension didn’t answer, so nothing was cleared. Try again in a moment.';
  }
  renderSettings();
  renderHeader();
}

const pad2 = (n) => String(n).padStart(2, '0');

async function onExport() {
  if (S.exporting) return;
  S.exporting = true;
  S.exportMsg = 'Saving…';
  renderSettings();
  try {
    const data = await request('export-debug', {}, { patience: 30_000 });
    if (!data || data.ok === false) throw new Error(data?.error || 'The extension sent nothing back.');
    const d = new Date();
    const name = `sidekick-debug-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}.json`;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    const a = h('a', { href: url, download: name, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    S.exportMsg = `Saved to your Downloads folder (${plural(data.events?.length ?? 0, 'log line')}, ${plural(data.episodes?.length ?? 0, 'episode')})`;
  } catch (e) {
    S.exportMsg = e?.message === 'not answering' ? 'The extension didn’t answer. Try again in a moment.' : `Couldn’t save the file: ${e?.message || e}`;
  }
  S.exporting = false;
  if (S.view === 'settings') renderSettings();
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

show('home');
renderBanner();
boot();
