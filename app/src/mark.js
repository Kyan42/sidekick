// The corner mark: Sidekick's presence on the page itself (CONTRACT.md, "The
// corner mark"). A small owl in the corner of the page in front, drawn by the
// service worker. It escalates in steps, and only the first two happen
// without the person:
//   mark   always there, on every page, with two looks: in full colour on a
//          page of one of their tasks, faded on any other page. So the owl
//          itself says whether the page counts, and that Sidekick is running.
//          Nothing is asked.
//   dot    Sidekick has something to say (see the order below).
//   peek   one line beside the owl for a few seconds, once per message. Only
//          at a natural break: when the person arrives on a page (a tab or
//          page change, or coming back to Chrome), never in the middle of
//          what they are doing; at most one every PEEK_GAP_MS; none during a
//          focus session. A return reminder is itself an arrival and is not
//          held back (it has its own rate limit). Then it is the dot again.
//   card   only when the person clicks the owl: the message, in place.
// One message at a time, in this order: a return reminder, an answer that
// came back for one of their searches, an offer to look searches up. While
// the focus nudge is showing, the mark says nothing (the strip has the page).
// A message ends by itself: an answer counts as seen once its card has been
// opened and the person has moved on to another page; an offer nobody touched
// stops showing here after OFFER_SHOW_MS (the panel keeps it).
// Every card is built by code from memory; no model call is made here.
// Pure and clock-injected: no chrome APIs. Ticked every second and on events.

import { placeOf, isUserTask } from '../../capture-test/extension/note-two.js';

export const PEEK_GAP_MS = 10 * 60_000; // between unprompted peeks (reminders aside)
export const OFFER_SHOW_MS = 15 * 60_000; // an offer nobody touched leaves the mark after this long
export const MAX_LINE = 220; // characters of any one line on the card
export const ACTIONS = ['opened', 'open', 'dismiss', 'seen', 'send', 'later']; // and 'part:<task id>' on the faded owl's card
export const PART_TASKS = 3; // the faded owl's card offers at most this many tasks to place the page in

const clip = (s, n = MAX_LINE) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** "3 hours", "20 minutes": how long the person was away. */
export function awayText(ms) {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} ${m === 1 ? 'minute' : 'minutes'}`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  const d = Math.round(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'}`;
}

const OPEN = { label: 'Open in Sidekick', action: 'open', panel: true };

/**
 * The catch-up every task card shares, as three labelled sections, each marked with who produced
 * it ('device' or 'cloud'): where they left off (the latest note), a next step (one line the
 * on-device model writes once the card is opened; `pending` while it is on its way), and what
 * was looked up for their searches (the question, then a short answer).
 */
function taskSections(info, leftOff) {
  const out = [];
  const left = clip(leftOff || info?.lastNote, 170);
  if (left) out.push({ label: 'Where you left off', by: 'device', items: [{ text: left }] });
  if (info?.next) out.push({ label: 'Next', by: 'device', items: [{ text: clip(info.next, 170) }] });
  else if (info?.nextState === 'working') out.push({ label: 'Next', by: 'device', items: [{ text: 'Working out a next step…', pending: true }] });
  const answers = (info?.answers || []).slice(-2);
  if (answers.length) out.push({ label: 'Looked up for you', by: 'cloud', items: answers.map((a) => ({ q: clip(a.query, 90), text: clip(a.summary, 130) })) });
  return out;
}

/**
 * createMarkEngine({ presence, episodes, joinPlaces, nudge, answers, offer, taskInfo, busy, isPaused, clock,
 *                    onMark, nudgeAction, seenAnswers, offerAction })
 *   presence()          the reminder engine's: { focused, inChrome, front: { tabId, title, url, known } | null }
 *   episodes()          every episode (note-two objects); joinPlaces(ep) its identifying places
 *   nudge()             the reminder waiting (the contract's Nudge), or null
 *   answers()           answers not seen yet: [{ episodeId, episodeTitle, query, summary, searched }]
 *   offer()             open questions waiting for a say-so (the contract's OpenOffer), or null
 *   taskInfo(id)        { title, lastNote, next, nextState, answers: [{ query, summary }] } for a task's card
 *   prepare(taskId)     a task's card was opened: work out its next step
 *   openTask(taskId)    "Open in Sidekick" on a task's card: the panel should open on that task
 *   tasks()             the person's tasks, most recently worked first: [{ id, title }]
 *   claim(taskId, page) the person said the page in front is part of that task
 *   lastTask()          the id of the user task worked on last (for the card on a page that is no task's), or null
 *   busy()              true while the focus nudge has the page
 *   quiet()             true during a focus session: the dot may show, but nothing peeks
 *   onMark(msg)         { tabId, show: Mark } to draw it on a tab, { tabId, show: null } to take it away
 *   nudgeAction(id, a)  'seen' | 'later' for the reminder; seenAnswers(episodeId); offerAction(episodeId, 'send' | 'later')
 */
export function createMarkEngine({
  presence,
  episodes = () => [],
  joinPlaces = (ep) => Object.keys(ep.places || {}),
  nudge = () => null,
  answers = () => [],
  offer = () => null,
  taskInfo = () => null,
  lastTask = () => null,
  tasks = () => [],
  claim = () => {},
  prepare = () => {},
  openTask = () => {},
  busy = () => false,
  quiet = () => false,
  isPaused = () => false,
  clock = () => Date.now(),
  onMark = () => {},
  nudgeAction = () => {},
  seenAnswers = () => {},
  offerAction = () => {},
  enabled = true,
} = {}) {
  let on = !!enabled;
  let last = null; // { tabId, sig, shown }
  let lastPeekT = -Infinity;
  const peeked = new Set(); // message ids that have had their one peek
  const firstShown = new Map(); // offer id -> when the mark first carried it
  let reading = null; // { episodeId, key }: an answer whose card was opened on the page with this key
  let prevFront = null; // the page in front at the last tick, to tell an arrival
  const safe = (fn, ...a) => {
    try {
      return fn(...a);
    } catch {
      return undefined;
    }
  };

  /** The one message to deliver now, or null: { id, kind, episodeId, peek, card }. */
  function message(now) {
    const n = safe(nudge);
    if (n && n.id) {
      const info = safe(taskInfo, n.episodeId);
      return {
        id: `r:${n.id}`,
        kind: 'reminder',
        episodeId: n.episodeId,
        ref: n.id,
        peek: Number.isFinite(n.lastT) ? `Back after ${awayText(now - n.lastT)}` : 'Welcome back',
        card: { title: clip(n.episodeTitle || info?.title, 80), lines: [], sections: taskSections(info, n.lastNotes?.[0]), note: '', actions: [{ ...OPEN, primary: true }, { label: 'Dismiss', action: 'dismiss' }] },
      };
    }
    const list = safe(answers) || [];
    if (list.length) {
      const a = list[0];
      return {
        id: `a:${a.episodeId}:${a.query}`,
        kind: 'answer',
        episodeId: a.episodeId,
        peek: list.length === 1 ? '1 answer ready' : `${list.length} answers ready`,
        card: {
          title: clip(a.episodeTitle, 80),
          lines: [{ label: 'You searched', text: clip(`“${a.query}”`) }, { label: 'Answer', text: clip(a.summary, 320) }],
          note: a.searched ? 'From a web search by Gemini.' : 'From Gemini’s own knowledge, not a web search. It may be out of date.',
          actions: [{ label: 'Got it', action: 'seen', primary: true }, OPEN],
        },
      };
    }
    const o = safe(offer);
    const oid = o ? `o:${o.episodeId}:${o.t}` : '';
    if (o && Array.isArray(o.searches) && o.searches.length && now - (firstShown.get(oid) ?? now) < OFFER_SHOW_MS) {
      return {
        id: oid,
        kind: 'offer',
        episodeId: o.episodeId,
        peek: 'Look something up?',
        card: {
          title: 'Look this up while you’re away?',
          lines: [{ label: 'For', text: clip(o.episodeTitle, 80) }, ...o.searches.map((s) => ({ label: '', text: clip(`“${s}”`) }))],
          note: o.searches.length === 1 ? 'Only this search leaves your device.' : 'Only these searches leave your device.',
          actions: [{ label: 'Send to Gemini', action: 'send', primary: true }, { label: 'Not now', action: 'later' }],
        },
      };
    }
    return null;
  }

  /** The user task the page in front belongs to, when exactly one does. */
  function ownerOf(page) {
    if (!page?.known) return null;
    const key = placeOf({ title: page.title, url: page.url })?.key;
    if (!key) return null;
    const owners = (safe(episodes) || []).filter((ep) => (safe(joinPlaces, ep) || []).includes(key));
    return owners.length === 1 && isUserTask(owners[0]) ? owners[0] : null;
  }

  /** What should be on the page in front now: { tabId, key, show } (show null: nothing). */
  function wanted(now) {
    if (!on) return null;
    const p = safe(presence) || {};
    const front = (p.inChrome ?? p.focused) && !safe(isPaused) ? p.front : null;
    if (!front || front.tabId == null) return null;
    const key = front.known ? `${front.title}|${front.url}` : '?';
    // An answer whose card was opened: once the person has moved on to another page, it has been seen.
    if (reading && key !== '?' && key !== reading.key) {
      safe(seenAnswers, reading.episodeId);
      reading = null;
    }
    const msg = safe(busy) ? null : message(now);
    const owner = ownerOf(front);
    if (msg) return { tabId: front.tabId, key, msg, taskId: msg.episodeId ?? null, show: { id: msg.id, kind: msg.kind, dot: true, faded: false, peek: null, card: msg.card } };
    if (!owner) {
      // Not a page of one of their tasks: the faded owl. Its card points back to what they were last on.
      const lastId = safe(lastTask);
      const info = lastId != null ? safe(taskInfo, lastId) : null;
      // "Part of [task]": the person can place this page themselves, which is how a task whose
      // wording shares nothing with its pages gets started. Not on a page that is still loading.
      const part = front.known ? (safe(tasks) || []).slice(0, PART_TASKS).map((t) => ({ label: `Part of “${clip(t.title, 40)}”`, action: `part:${t.id}` })) : [];
      const card = info
        ? { title: 'Not one of your tasks', lines: [{ label: 'Last on', text: clip(info.title, 80) }], sections: taskSections(info, null), note: part.length ? 'If this page belongs to a task, say which.' : '', actions: [...part, OPEN] }
        : part.length
          ? { title: 'Not one of your tasks', lines: [], note: 'If this page belongs to a task, say which.', actions: [...part, OPEN] }
          : { title: 'Sidekick', lines: [{ label: '', text: 'Add a task in Sidekick, and it keeps notes on it as you work in Chrome.' }], note: '', actions: [{ ...OPEN, primary: true }] };
      return { tabId: front.tabId, key, taskId: lastId ?? null, show: { id: 'idle', kind: 'idle', dot: false, faded: true, peek: null, card } };
    }
    const info = safe(taskInfo, owner.id);
    const sections = taskSections(info, null);
    return {
      tabId: front.tabId,
      key,
      taskId: owner.id,
      show: { id: `t:${owner.id}`, kind: 'task', dot: false, faded: false, peek: null, card: { title: clip(owner.title, 80), lines: sections.length ? [] : [{ label: '', text: 'No notes yet. They land here as you work on this task.' }], sections, note: '', actions: [{ ...OPEN, primary: true }] } },
    };
  }

  /** Draws, updates or removes the mark when what should be there has changed. */
  function tick(now = clock()) {
    const w = wanted(now);
    // An arrival: another tab or page than at the last tick, or back in front of Chrome.
    const frontSig = w ? `${w.tabId}|${w.key}` : null;
    const arrived = frontSig != null && frontSig !== prevFront;
    prevFront = frontSig;
    if (w?.msg?.kind === 'offer' && !firstShown.has(w.msg.id)) firstShown.set(w.msg.id, now);
    const sig = w ? JSON.stringify([w.tabId, w.key, w.show]) : 'none';
    if (last && sig === last.sig) return;
    if (last?.shown && (!w || w.tabId !== last.tabId || !w.show)) safe(onMark, { tabId: last.tabId, show: null });
    if (w?.show) {
      const show = { ...w.show };
      // The one peek for this message, on a page that is known (a peek on a page still loading would be lost).
      if (w.msg && !peeked.has(w.msg.id) && w.key !== '?' && (w.msg.kind === 'reminder' || (arrived && !safe(quiet) && now - lastPeekT >= PEEK_GAP_MS))) {
        show.peek = w.msg.peek;
        peeked.add(w.msg.id);
        lastPeekT = now;
      }
      safe(onMark, { tabId: w.tabId, show });
    }
    last = w ? { tabId: w.tabId, sig, shown: !!w.show } : { tabId: null, sig, shown: false };
  }

  /** What the person did on the mark with this id. Returns false when it is not the mark showing. */
  function action(id, what, now = clock()) {
    const part = /^part:(\d+)$/.exec(String(what));
    if (!part && !ACTIONS.includes(what)) return false;
    const w = wanted(now);
    if (!w?.show || w.show.id !== String(id)) return false;
    if (part) {
      // Only from the faded owl, and only for a task that was offered.
      const p = safe(presence) || {};
      if (w.show.kind !== 'idle' || !p.front?.known || !w.show.card.actions.some((a) => a.action === what)) return false;
      safe(claim, Number(part[1]), { title: p.front.title, url: p.front.url });
      return true;
    }
    // The card of a task was opened: its next step is worked out now (one on-device call, kept
    // until the task gets another note). "Open in Sidekick": the panel opens on that task.
    if (what === 'opened' && w.taskId != null && ['task', 'reminder', 'idle'].includes(w.show.kind)) safe(prepare, w.taskId);
    if (what === 'open' && w.taskId != null) safe(openTask, w.taskId);
    const m = w.msg;
    if (!m) return true; // a task's own card: nothing else to record
    if (m.kind === 'reminder') {
      if (what === 'opened') safe(nudgeAction, m.ref, 'seen');
      else if (what === 'dismiss') safe(nudgeAction, m.ref, 'later');
    } else if (m.kind === 'answer') {
      if (what === 'seen' || what === 'open') safe(seenAnswers, m.episodeId);
      else if (what === 'opened') reading = { episodeId: m.episodeId, key: w.key }; // seen once they move on (see wanted)
    } else if (m.kind === 'offer') {
      if (what === 'send' || what === 'later') safe(offerAction, m.episodeId, what);
    }
    tick(now);
    return true;
  }

  return {
    tick,
    action,
    /** Turns the mark off (it is removed) or on. */
    setEnabled(v, now = clock()) {
      on = !!v;
      tick(now);
    },
    enabled: () => on,
    /** Memory was cleared: forget what was peeked. */
    clear() {
      peeked.clear();
      firstShown.clear();
      reading = null;
      lastPeekT = -Infinity;
      tick(clock());
    },
  };
}
