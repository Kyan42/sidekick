// Reminders: "you came back to a task you left unfinished". Plain code over
// the event log and memory; no model call decides or words one (CONTRACT.md,
// "Reminders"). Pure and clock-injected: no chrome APIs, so the same engine
// runs in the core and over a recorded day in Node (dev/evals/nudge-replay.mjs).
//
// The engine is fed every log line as it arrives (event) and a periodic tick.
//   1. Front page: only the front tab of the focused window counts. The front
//      tab is the last "switched to this tab" line, or the tab of an activity
//      line (switching windows logs no switch), as the cutter's keepLines does.
//      "left Chrome" focus lines, and "went idle" / "screen locked" idle lines,
//      mean nothing is in front until "came back" / "active again" or an
//      activity line. After a nav the tab's page is unknown until a line
//      with its new title arrives (nav lines carry no title).
//   2. Arrival: the front (tab, page) changed, Chrome came back into focus, or
//      the person became active again after idle or a locked screen.
//      A quiet stretch on one page is not an arrival (scrolling and reading are
//      not logged), and a page made unknown by a nav on the same tab is no
//      information: neither a departure nor an arrival.
//   3. Owner: the page is an identifying place (the place book's joinPlaces) of
//      exactly one episode; transit pages never count.
//   4. Eligible: not standing, not muted, not finished, at least MIN_BURSTS
//      bursts, and real work (MIN_INPUTS input lines, or MIN_BURSTS_NO_INPUT bursts).
//   5. Away: now - max(episode.lastT, last seen on any of its places) >= awayMs.
//      "Last seen" is kept per place and only moves on confirmed presence: an
//      activity line on the front page, or the page being the front page of the
//      focused window for at least DWELL_MS without a break (then last seen is
//      the latest line of that stay, and the moment the stay ends: another page,
//      losing focus, or going idle or locked, at that line's own time). A switch,
//      page or nav line alone, or a landing shorter than DWELL_MS (closing a tab
//      lands on the next one for a moment), does not move it; losing Chrome's
//      focus ends a stay. lastT only moves when a burst is filed, so last seen
//      is what keeps a long unbroken session from looking like a return. Ticks
//      never move it, so a rebuild from the log gives the same last seen.
//   6. Dwell: still on that page DWELL_MS after arriving (checked on the next
//      line or tick). Then the gate: enabled, not paused, none waiting, none
//      raised in the last COOLDOWN_MS.
// One reminder waits at a time; it expires after EXPIRE_MS, or when the front
// tab has been off the episode's pages for LEAVE_MS (leaving Chrome alone does
// not count: the tab is still in front of its window).

import { isActivity, isSwitch } from '../../capture-test/extension/bursts.js';
import { placeOf, transitKindOf, isFinished, storedTransitOf } from '../../capture-test/extension/note-two.js';

const MIN = 60_000;
export const AWAY_MS = 20 * MIN; // default: away from a task this long before coming back counts
export const MIN_AWAY_MS = 30_000; // the range set-nudge-options accepts
export const MAX_AWAY_MS = 24 * 60 * MIN;
export const DWELL_MS = 4_000; // stay on the page this long before a reminder is raised
export const COOLDOWN_MS = 10 * MIN; // no reminder within this long of the last one (or within the away time, when that is shorter)
export const EXPIRE_MS = 5 * MIN; // a waiting reminder is dropped after this long
export const LEAVE_MS = 2_000; // off the task's pages this long drops a waiting reminder (a link's nav line has no title yet)
export const LATE_MS = 2_000; // typing for the tab just left can be logged this long after a switch
export const MIN_BURSTS = 2; // an episode needs at least this many filed bursts
export const MIN_INPUTS = 1; // real work: at least this many typed, pasted or chose lines...
export const MIN_BURSTS_NO_INPUT = 4; // ...or, with none, at least this many bursts

export const ACTIONS = ['seen', 'catch-up', 'later', 'mute'];

/** Why an arrival raised nothing. The eval tool counts these. */
export const REASONS = ['notFront', 'noOwner', 'shared', 'transit', 'standing', 'muted', 'finished', 'tooSmall', 'notAway', 'dwell', 'off', 'waiting', 'cooldown'];
// Also decided, but not about an arrival: 'passThrough', a stay on a task's page shorter than
// DWELL_MS with no activity, which did not count as seen.

export function freshCounts() {
  return { shown: 0, caughtUp: 0, later: 0, muted: 0, expired: 0 };
}

export function defaultSettings() {
  return { enabled: true, awayMs: AWAY_MS, muted: [], counts: freshCounts() };
}

export function clampAway(ms) {
  return Math.min(MAX_AWAY_MS, Math.max(MIN_AWAY_MS, Math.round(ms)));
}

/** Settings as saved (or anything else), made whole. */
export function normaliseSettings(saved) {
  const d = defaultSettings();
  if (!saved || typeof saved !== 'object') return d;
  const counts = freshCounts();
  for (const k of Object.keys(counts)) if (Number.isFinite(saved.counts?.[k])) counts[k] = saved.counts[k];
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : d.enabled,
    awayMs: Number.isFinite(saved.awayMs) ? clampAway(saved.awayMs) : d.awayMs,
    muted: Array.isArray(saved.muted) ? [...new Set(saved.muted.filter(Number.isFinite))] : [],
    counts,
  };
}

// ---------- the front page ----------

const isLeftChrome = (e) => e.kind === 'focus' && /^left Chrome/.test(e.text || '');
const isBackToChrome = (e) => e.kind === 'focus' && /^came back/.test(e.text || '');
const isClosed = (e) => e.kind === 'tab' && /^closed this tab/.test(e.text || '');
const isIdleOrLocked = (e) => e.kind === 'idle' && /^(went idle|screen locked)/.test(e.text || '');
const isActiveAgain = (e) => e.kind === 'idle' && /^active again/.test(e.text || '');

/**
 * Follows which tab is in front and what page each tab shows, line by line,
 * and whether the person is there at all: Chrome focused and not idle.
 * feed(e) -> { background, focusBack }: background is a page or nav line of a
 * tab that is not in front; focusBack means the person is back in front of
 * Chrome now (came back to Chrome, active again after idle or a locked screen,
 * or an activity line after either).
 */
export function createFrontTracker({ lateMs = LATE_MS } = {}) {
  let frontTab = null;
  let lastSwitchT = -Infinity;
  let focused = true; // Chrome is the focused app
  let idle = false; // Chrome reported idle or a locked screen
  let leftT = -Infinity;
  const pages = new Map(); // tabId -> { title, url }, or null while unknown (after a nav)
  const present = () => focused && !idle;
  return {
    feed(e) {
      const was = present();
      const result = (background = false) => ({ background, focusBack: !was && present() });
      if (e.kind === 'focus') {
        if (isLeftChrome(e)) {
          focused = false;
          leftT = e.t;
        } else if (isBackToChrome(e)) {
          focused = true;
        }
        return result();
      }
      if (e.kind === 'idle') {
        // The line's own time: Chrome reports idle 60 s after the last input; nothing is backdated.
        if (isActiveAgain(e)) idle = false;
        else if (isIdleOrLocked(e)) idle = true;
        return result();
      }
      if (e.tabId == null) return result();
      if (isClosed(e)) {
        pages.delete(e.tabId);
        if (frontTab === e.tabId) frontTab = null;
        return result();
      }
      if (e.kind === 'nav') pages.set(e.tabId, null);
      else pages.set(e.tabId, { title: String(e.title || ''), url: String(e.url || '') });
      if (isSwitch(e)) {
        frontTab = e.tabId;
        lastSwitchT = e.t;
      } else if (isActivity(e) && e.tabId !== frontTab && e.t - lastSwitchT > lateMs) {
        frontTab = e.tabId; // switching windows logs no switch line
      }
      if (isActivity(e)) {
        if (!focused && e.t - leftT > lateMs) focused = true; // typing or clicking proves Chrome is in front; a late line just after leaving does not
        idle = false; // and that the person is at the computer
      }
      return result((e.kind === 'page' || e.kind === 'nav') && e.tabId !== frontTab);
    },
    /** The front tab's page when Chrome is focused and the page is known: { tabId, title, url } or null. */
    current() {
      if (!present() || frontTab == null) return null;
      const p = pages.get(frontTab);
      return p ? { tabId: frontTab, ...p } : null;
    },
    /** The front tab's page whatever the focus: { tabId, title, url } (title/url empty while unknown) or null. */
    frontPage() {
      if (frontTab == null) return null;
      const p = pages.get(frontTab);
      return { tabId: frontTab, title: p?.title ?? '', url: p?.url ?? '', known: !!p };
    },
    pageOf: (tabId) => pages.get(tabId) ?? null,
    /** The person is in front of Chrome: it is focused and not idle or locked. */
    get focused() {
      return present();
    },
    get idle() {
      return idle;
    },
    /** Chrome is the focused app (idle or not). */
    get inChrome() {
      return focused;
    },
    get frontTab() {
      return frontTab;
    },
  };
}

// ---------- owners and eligibility ----------

/** The place key of a page, or null. */
export function placeKey(page) {
  return page ? (placeOf({ title: page.title, url: page.url })?.key ?? null) : null;
}

/**
 * The episode a page belongs to, for a reminder: { episode } or { reason }.
 * reason: 'transit' | 'noOwner' | 'shared'.
 */
export function ownerOf(page, episodes, joinPlaces) {
  if (!page) return { reason: 'noOwner' };
  if (transitKindOf(page.url)) return { reason: 'transit' };
  const place = placeOf({ title: page.title, url: page.url });
  if (place?.hub) return { reason: 'transit' }; // a site's feed or message list belongs to no task
  const key = place?.key ?? null;
  if (!key) return { reason: 'noOwner' };
  const owners = episodes.filter((ep) => joinPlaces(ep).includes(key));
  if (owners.length === 0) return { reason: 'noOwner', key };
  if (owners.length > 1) return { reason: 'shared', key };
  return { episode: owners[0], key };
}

/** Real work went into it: some input, or enough bursts without any. */
export function realWork(ep) {
  return (ep.inputs || 0) >= MIN_INPUTS || (ep.bursts || []).length >= MIN_BURSTS_NO_INPUT;
}

/** Why an episode cannot be reminded about, or null: 'standing' | 'muted' | 'finished' | 'tooSmall'. */
export function ineligible(ep, muted = []) {
  if (ep.standing) return 'standing';
  if (muted.includes(ep.id)) return 'muted';
  if (isFinished(ep)) return 'finished';
  if ((ep.bursts || []).length < MIN_BURSTS || !realWork(ep)) return 'tooSmall';
  return null;
}

/** When the person last worked on an episode: its last filed burst, or the last line on one of its places. */
export function lastWorkedT(ep, lastSeen, joinPlaces) {
  let t = ep.lastT ?? -Infinity;
  for (const k of joinPlaces(ep)) t = Math.max(t, lastSeen.get(k) ?? -Infinity);
  return t;
}

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** The reminder, all built by code. */
export function buildNudge({ ep, t, lastT, pageTitle }) {
  const shown = clip(pageTitle, 100);
  return {
    id: `n-${t}-${ep.id}`,
    kind: 'unfinished-return',
    episodeId: ep.id,
    episodeTitle: ep.title ?? '',
    t,
    lastT,
    pageTitle: shown,
    because: `You opened "${shown}" again.`,
    lastNotes: (ep.notes || []).slice(-3).reverse(),
    burstCount: (ep.bursts || []).length,
  };
}

// ---------- the engine ----------

/**
 * createNudgeEngine({ episodes, joinPlaces, isPaused, settings, onChange, onPersist, onDecision })
 *   episodes()          the episodes now (note-two objects)
 *   joinPlaces(ep)      an episode's identifying places
 *   isPaused()          capture paused
 *   settings            saved settings (normaliseSettings shape), or null
 *   onChange()          the waiting reminder or the badge changed
 *   onPersist(settings) the settings or counts changed (save them)
 *   onDecision(rec)     every decision, for the eval tool and tests:
 *                       { type: 'reject', reason, t, tabId, episodeId? }
 *                       { type: 'pending', t, tabId, episodeId, away, seenT }
 *                       { type: 'raise', t, nudge, away, arriveT, tabId, seenT }   seenT: last confirmed presence on its pages, or null
 *                       { type: 'passThrough', t, since, tabId, key }             a short landing, not counted as seen
 *                       { type: 'drop', t, nudge, how: 'left'|'time'|'catch-up'|'later'|'mute'|'off'|'cleared'|'merged' }
 */
export function createNudgeEngine({
  episodes = () => [],
  joinPlaces = (ep) => Object.keys(ep.places || {}).filter((k) => !ep.side?.[k] && storedTransitOf(ep, k) !== 'hub'),
  isPaused = () => false,
  settings: saved = null,
  onChange = () => {},
  onPersist = () => {},
  onDecision = () => {},
} = {}) {
  let settings = normaliseSettings(saved);
  let tracker = createFrontTracker();
  let lastSeen = new Map(); // place key -> last confirmed presence on it
  let visit = null; // { tabId, key, since, active }: the stay on the front page now
  let pending = null; // an arrival waiting out the dwell
  let waiting = null; // { nudge, seen, leftT }
  let lastRaisedT = -Infinity;
  const backgroundPlace = new Map(); // tabId -> place key of its last background page line

  const safe = (fn, ...a) => {
    try {
      fn(...a);
    } catch {}
  };
  const decide = (rec) => safe(onDecision, rec);
  const changed = () => safe(onChange);
  const persist = () => safe(onPersist, structuredClone(settings));
  const findEp = (id) => episodes().find((x) => x.id === id) || null;

  function drop(how, t) {
    if (!waiting) return;
    const { nudge } = waiting;
    waiting = null;
    if (how === 'left' || how === 'time') {
      settings.counts.expired++;
      persist();
    }
    decide({ type: 'drop', t, nudge, how });
    changed();
  }

  /** Expiry of the waiting reminder, on every line and tick. */
  function checkWaiting(now) {
    if (!waiting) return;
    if (now - waiting.nudge.t >= EXPIRE_MS) return drop('time', now);
    // Leaving Chrome does not count: the tab is still in front of its window.
    if (!tracker.focused) return;
    const fp = tracker.frontPage();
    // Just after a nav on the same tab the page is not known yet: no information either way.
    if (fp && !fp.known && fp.tabId === waiting.onTab) return;
    const ep = findEp(waiting.nudge.episodeId);
    const on = !!ep && !!fp && fp.known && joinPlaces(ep).includes(placeKey(fp));
    if (on) {
      waiting.leftT = null;
      waiting.onTab = fp.tabId;
    } else {
      waiting.leftT ??= now;
      if (now - waiting.leftT >= LEAVE_MS) drop('left', now);
    }
  }

  function evaluate(cur, t) {
    const o = ownerOf(cur, episodes(), joinPlaces);
    if (!o.episode) return decide({ type: 'reject', reason: o.reason, t, tabId: cur.tabId });
    const ep = o.episode;
    const why = ineligible(ep, settings.muted);
    if (why) return decide({ type: 'reject', reason: why, t, tabId: cur.tabId, episodeId: ep.id });
    const lastT = lastWorkedT(ep, lastSeen, joinPlaces);
    let seenT = null;
    for (const k of joinPlaces(ep)) if (lastSeen.has(k)) seenT = Math.max(seenT ?? -Infinity, lastSeen.get(k));
    const away = t - lastT;
    if (away < settings.awayMs) return decide({ type: 'reject', reason: 'notAway', t, tabId: cur.tabId, episodeId: ep.id, away, seenT });
    pending = { tabId: cur.tabId, key: o.key, arriveT: t, episodeId: ep.id, away, lastT, seenT, pageTitle: cur.title || cur.url };
    decide({ type: 'pending', t, tabId: cur.tabId, episodeId: ep.id, away, seenT });
  }

  function abandonPending(t) {
    if (!pending) return;
    decide({ type: 'reject', reason: 'dwell', t, tabId: pending.tabId, episodeId: pending.episodeId });
    pending = null;
  }

  /** The pending arrival, if it has stayed long enough: raise it or reject it at the gate. */
  function checkPending(now) {
    if (!pending) return;
    const fp = tracker.focused ? tracker.frontPage() : null;
    if (!fp || fp.tabId !== pending.tabId) return abandonPending(now);
    if (!fp.known) return; // a nav on the same tab (a redirect, a rewritten address): wait for its page
    if (placeKey(fp) !== pending.key) return abandonPending(now);
    if (now - pending.arriveT < DWELL_MS) return;
    const p = pending;
    pending = null;
    const ep = findEp(p.episodeId);
    const base = { t: now, tabId: p.tabId, episodeId: p.episodeId };
    if (!ep) return decide({ type: 'reject', reason: 'noOwner', ...base });
    if (!settings.enabled || isPaused()) return decide({ type: 'reject', reason: 'off', ...base });
    if (waiting) return decide({ type: 'reject', reason: 'waiting', ...base });
    // Never longer than the away time, so the short away time used for demos is not held up by it.
    if (now - lastRaisedT < Math.min(COOLDOWN_MS, settings.awayMs)) return decide({ type: 'reject', reason: 'cooldown', ...base });
    const nudge = buildNudge({ ep, t: now, lastT: p.lastT, pageTitle: p.pageTitle });
    waiting = { nudge, seen: false, leftT: null, onTab: p.tabId };
    lastRaisedT = now;
    settings.counts.shown++;
    persist();
    decide({ type: 'raise', t: now, nudge, away: p.away, arriveT: p.arriveT, tabId: p.tabId, seenT: p.seenT });
    changed();
  }

  /** One log line. silent: only rebuild what was in front and last seen (start-up), raise nothing. */
  function event(e, { silent = false } = {}) {
    if (!e || !Number.isFinite(e.t)) return;
    const t = e.t;
    const { background, focusBack } = tracker.feed(e);
    if (background) {
      // A page line of a tab that is not in front: never an arrival.
      if (!silent && e.kind === 'page') {
        const key = placeKey(e);
        if (key && backgroundPlace.get(e.tabId) !== key) {
          const o = ownerOf({ title: e.title, url: e.url }, episodes(), joinPlaces);
          if (o.episode) decide({ type: 'reject', reason: 'notFront', t, tabId: e.tabId, episodeId: o.episode.id });
        }
        backgroundPlace.set(e.tabId, key);
      }
      if (!silent) {
        checkPending(t);
        checkWaiting(t);
      }
      return;
    }
    if (e.tabId != null) backgroundPlace.delete(e.tabId);
    const fp = tracker.focused ? tracker.frontPage() : null;
    if (!fp) {
      endVisit(t, silent); // Chrome is not in front (or no tab is known to be): the stay ends
    } else if (!fp.known) {
      // After a nav the page is unknown until a line with its title: no information.
      // Another tab in front is a change; the same tab keeps its stay.
      if (!visit || visit.tabId !== fp.tabId) {
        endVisit(t, silent);
        visit = { tabId: fp.tabId, key: null, since: t, active: false };
      }
    } else {
      const cur = fp;
      const key = placeKey(cur);
      // A quiet stretch on the same page is not an arrival: scrolling and reading are not logged.
      const arrival = !visit || visit.tabId !== cur.tabId || visit.key !== key || focusBack;
      if (arrival) {
        endVisit(t, silent); // first, so a confirmed stay on another page of the same task counts
        if (!silent) {
          if (pending) abandonPending(t);
          if (key) evaluate(cur, t);
        }
        visit = { tabId: cur.tabId, key, since: t, active: false };
      }
      if (key) {
        if (isActivity(e) && e.tabId === cur.tabId) {
          visit.active = true;
          seen(key, t); // an activity line on the page is presence
        } else if (t - visit.since >= DWELL_MS) {
          seen(key, t); // a stay that has lasted the dwell is presence
        }
      }
    }
    if (!silent) {
      checkPending(t);
      checkWaiting(t);
    }
  }

  function seen(key, t) {
    lastSeen.set(key, Math.max(lastSeen.get(key) ?? -Infinity, t));
  }

  /** The stay on the front page ends at t: it counts as seen up to t if it lasted the dwell. */
  function endVisit(t, silent) {
    const v = visit;
    visit = null;
    if (!v?.key) return;
    if (t - v.since >= DWELL_MS) return seen(v.key, t);
    if (v.active || silent) return;
    // A short landing with no activity: ignored. Reported when the page is a task's page.
    if (episodes().some((ep) => joinPlaces(ep).includes(v.key))) decide({ type: 'passThrough', t, since: v.since, tabId: v.tabId, key: v.key });
  }

  function tick(now) {
    checkPending(now);
    checkWaiting(now);
  }

  /** A panel action on the waiting reminder. Returns true when it applied. */
  function action(id, act, now) {
    if (!waiting || waiting.nudge.id !== id || !ACTIONS.includes(act)) return false;
    const epId = waiting.nudge.episodeId;
    if (act === 'seen') {
      if (!waiting.seen) {
        waiting.seen = true;
        changed();
      }
      return true;
    }
    if (act === 'catch-up') settings.counts.caughtUp++;
    else if (act === 'later') {
      settings.counts.later++;
      // Only after another full away period: count from now.
      const ep = findEp(epId);
      if (ep) for (const k of joinPlaces(ep)) lastSeen.set(k, Math.max(lastSeen.get(k) ?? -Infinity, now));
    } else if (act === 'mute') {
      settings.counts.muted++;
      if (!settings.muted.includes(epId)) settings.muted.push(epId);
    }
    persist();
    drop(act, now);
    return true;
  }

  function setOptions({ enabled, awayMs } = {}, now = 0) {
    let any = false;
    if (typeof enabled === 'boolean' && enabled !== settings.enabled) {
      settings.enabled = enabled;
      any = true;
      if (!enabled) {
        pending = null;
        drop('off', now);
      }
    }
    if (Number.isFinite(awayMs)) {
      const v = clampAway(awayMs);
      if (v !== settings.awayMs) {
        settings.awayMs = v;
        any = true;
      }
    }
    if (any) {
      persist();
      changed();
    }
  }

  /**
   * A look-back merge removed episode `from` into `into`: a reminder waiting or
   * pending for `from` is dropped (not counted as expired), and a mute on it is
   * dropped. Nothing else is keyed by episode id (last seen is kept per page).
   */
  function merged({ from, into } = {}, now = 0) {
    if (from == null || from === into) return;
    if (pending?.episodeId === from) pending = null;
    if (waiting?.nudge.episodeId === from) drop('merged', now);
    if (settings.muted.includes(from)) {
      settings.muted = settings.muted.filter((id) => id !== from);
      persist();
      changed();
    }
  }

  /** Rebuilds what was in front and last seen from a log (start-up). Raises nothing. */
  function rebuild(events = []) {
    tracker = createFrontTracker();
    lastSeen = new Map();
    visit = null;
    pending = null;
    backgroundPlace.clear();
    for (const e of [...events].sort((a, b) => a.t - b.t)) event(e, { silent: true });
  }

  /** Clear memory: muted episodes, counts and everything seen go; enabled and awayMs stay. */
  function clear(now = 0) {
    pending = null;
    drop('cleared', now);
    settings = { ...settings, muted: [], counts: freshCounts() };
    tracker = createFrontTracker();
    lastSeen = new Map();
    visit = null;
    lastRaisedT = -Infinity;
    backgroundPlace.clear();
    persist();
    changed();
  }

  return {
    event,
    tick,
    action,
    setOptions,
    merged,
    rebuild,
    clear,
    /** Replaces the settings (a load that finished after start). */
    load(s) {
      settings = normaliseSettings(s);
      changed();
    },
    /** The waiting reminder (the contract's Nudge), or null. */
    nudge: () => (waiting ? structuredClone(waiting.nudge) : null),
    /** The toolbar badge: '1' while a reminder waits and has not been seen. */
    badge: () => (waiting && !waiting.seen ? '1' : ''),
    /** State.nudges */
    view: () => ({ enabled: settings.enabled, awayMs: settings.awayMs, counts: { ...settings.counts } }),
    settings: () => structuredClone(settings),
    hasPending: () => !!pending,
    lastSeen: () => lastSeen,
    front: () => tracker.current(),
    /**
     * The presence this engine tracks, for the research engine (research.js),
     * so the two never disagree about where the person is: whether they are in
     * front of Chrome (focused: and not idle; inChrome: Chrome is the focused
     * app, idle or not), the front tab's page (known: false right after a nav),
     * and the last confirmed presence on each place.
     */
    presence: () => ({ focused: tracker.focused, inChrome: tracker.inChrome, front: tracker.frontPage(), lastSeen }),
  };
}
