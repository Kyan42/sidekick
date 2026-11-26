// Cuts the captured log into bursts: short stretches of activity that the
// local model reads one at a time. Pure logic, no DOM or chrome APIs, so it
// can be imported from Node for tests.

export const DEFAULTS = Object.freeze({
  idleMs: 30_000, // a gap this long between kept lines ends a burst
  stickMs: 5_000, // a tab switch "sticks" if no other switch follows within this
  lateMs: 2_000, // typing for the tab just left can arrive this long after a switch
  maxLines: 40, // line cap per burst, carried lines included
  staleMs: 5 * 60_000, // carried lines older than this (vs the next burst's first line) are dropped
  // 'groups': a tab switch ends a burst only when it leaves the group of tabs
  // being used together. 'switch': every tab switch that sticks ends it.
  cut: 'groups',
  clipLinkMs: 60_000, // groups: a paste this soon after a copy in another tab links the two tabs
  moveStayMs: 2_000, // groups: a stay this long (or with activity) makes a tab change count as a move
  movesToLink: 3, // groups: this many moves between two tabs...
  moveWindowMs: 3 * 60_000, // ...within this window link them
  hardMaxLines: 80, // groups: cap on lines of any kind (maxLines then counts lines other than tab switches)
  // Leaving Chrome does not end a burst if the person is back on the tab they
  // left within this long (0: every leave ends the burst). The time away, up
  // to the line that shows the return, is not read as an idle gap.
  leaveMs: 60_000,
});

export const CUT_MODES = ['groups', 'switch'];

export const ACTIVITY_KINDS = new Set(['click', 'typed', 'chose', 'enter', 'copied', 'cut', 'pasted', 'selected', 'submitted']);

export const END_REASONS = ['submit', 'tab switch', 'idle', 'left Chrome', 'line cap', 'end of log'];

export const isActivity = (e) => ACTIVITY_KINDS.has(e.kind);

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
/** A typed line whose quoted text is only whitespace or zero-width characters. */
export function isEmptyTyped(e) {
  if (e.kind !== 'typed') return false;
  const m = /^typed "([\s\S]*)" into /.exec(String(e.text ?? ''));
  return !!m && m[1].replace(ZERO_WIDTH, '').trim() === '';
}
// In 'groups' mode empty typing is not activity.
const groupsActivity = (e) => isActivity(e) && !isEmptyTyped(e);
const ACTIVITY = isActivity;
export const isSwitch = (e) => e.kind === 'tab' && e.text === 'switched to this tab';
/**
 * Chrome's idle state ("went idle", "active again", "screen locked"): a line
 * with no tab, title or address. It is context for reminders only: never
 * activity, never part of a burst, never shown to the model.
 */
export const isIdleLine = (e) => e?.kind === 'idle';
const isLeftChrome = (e) => e.kind === 'focus' && /^left Chrome/.test(e.text);
const isBackToChrome = (e) => e.kind === 'focus' && /^came back/.test(e.text);

/**
 * Which lines to keep. `page` and `nav` lines from a tab that is not in front
 * are background noise. The front tab comes from "switched to this tab" lines,
 * with two additions for gaps in what Chrome reports:
 * - While no switch has been seen yet (the log starts mid-session) nothing is
 *   treated as background.
 * - Switching windows logs no tab switch, so an activity line from another tab
 *   makes that tab the front one, unless it is a late line (typing for a tab
 *   just left), which must not flip the front back.
 * - Chrome logs a new tab's address change before its switch line (the switch
 *   waits for a tab lookup), so a page/nav line is kept if a switch to its tab
 *   follows within the late-line window.
 */
function keepLines(events, o, isActivity) {
  const kept = [];
  const fronts = []; // the front tab as of each kept line (null while unknown)
  let background = 0;
  let front = null;
  let lastSwitchT = -Infinity;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (isSwitch(e)) {
      front = e.tabId;
      lastSwitchT = e.t;
    } else if (isActivity(e) && e.tabId != null && e.tabId !== front && e.t - lastSwitchT > o.lateMs) {
      front = e.tabId;
    }
    if ((e.kind === 'page' || e.kind === 'nav') && front != null && e.tabId !== front) {
      let switchesSoon = false;
      for (let j = i + 1; j < events.length && events[j].t - e.t <= o.lateMs; j++) {
        if (isSwitch(events[j]) && events[j].tabId === e.tabId) switchesSoon = true;
      }
      if (!switchesSoon) {
        background++;
        continue;
      }
    }
    kept.push(e);
    fronts.push(front);
  }
  return { kept, fronts, background };
}

/** A switch sticks if no switch to a different tab follows within stickMs. */
function sticks(kept, i, o) {
  const s = kept[i];
  for (let j = i + 1; j < kept.length && kept[j].t - s.t <= o.stickMs; j++) {
    if (isSwitch(kept[j]) && kept[j].tabId !== s.tabId) return false;
  }
  return true;
}

/**
 * Groups of tabs used together, built while the log is read in order. Two tabs
 * are linked by a paste in one soon after a copy in the other, or by moving
 * between them back and forth (movesToLink moves within moveWindowMs). Groups
 * are the connected sets of linked tabs; links are never undone.
 */
export function createTabGroups(o = DEFAULTS) {
  const parent = new Map();
  const find = (x) => {
    if (x == null) return null;
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(x) !== r) {
      const next = parent.get(x);
      parent.set(x, r);
      x = next;
    }
    return r;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra != null && rb != null && ra !== rb) parent.set(ra, rb);
  };
  let lastCopy = null; // { tabId, t }
  const moves = new Map(); // "a|b" (sorted) -> move times
  return {
    find,
    same: (a, b) => a != null && b != null && find(a) === find(b),
    /** Feed every kept line, in order. */
    line(e) {
      if ((e.kind === 'copied' || e.kind === 'cut') && e.tabId != null) lastCopy = { tabId: e.tabId, t: e.t };
      if (e.kind === 'pasted' && e.tabId != null && lastCopy && lastCopy.tabId !== e.tabId && e.t - lastCopy.t <= o.clipLinkMs) {
        union(lastCopy.tabId, e.tabId);
      }
    },
    /** A move from one tab to another at time t (the stay on the arrival tab already qualified). */
    move(from, to, t) {
      if (from == null || to == null || from === to) return;
      const key = [from, to].sort().join('|');
      const times = (moves.get(key) || []).filter((x) => t - x <= o.moveWindowMs);
      times.push(t);
      moves.set(key, times);
      if (times.length >= o.movesToLink) union(from, to);
    },
  };
}

/**
 * Does the stay that starts with the switch at kept[i] count: it lasts at
 * least moveStayMs before the front changes again, or has an activity line in
 * the arrival tab. Looks ahead at most moveStayMs.
 */
function stayCounts(kept, i, o, isActivity) {
  const s = kept[i];
  for (let j = i + 1; j < kept.length && kept[j].t - s.t < o.moveStayMs; j++) {
    const e = kept[j];
    if (isActivity(e) && e.tabId === s.tabId) return true;
    if (isSwitch(e) && e.tabId !== s.tabId) return false;
    if (isLeftChrome(e)) return false;
  }
  return true;
}

/**
 * After the "left Chrome" line at kept[i]: does the person come back to the
 * tab that was in front when they left (keepLines' front tab, so a late line
 * for a tab switched away from does not count)? The first line within leaveMs
 * that says where they are decides: a tab switch that sticks, an activity
 * line on the front tab, or (once a "came back" line was seen) a page read of
 * the front tab. Before the "came back" line, activity for the tab left within
 * lateMs is late typing, not a return. Returns { back, at } where `at` is the
 * index of the deciding line, or -1 if no line within leaveMs says where they
 * are (then back is false).
 */
function leaveReturn(kept, fronts, i, o, isActivity) {
  const leave = kept[i];
  const left = fronts[i];
  let cameBack = false;
  for (let j = i + 1; j < kept.length && kept[j].t - leave.t <= o.leaveMs; j++) {
    const e = kept[j];
    if (isBackToChrome(e)) cameBack = true;
    if (e.tabId == null) continue;
    if (isSwitch(e)) {
      if (!sticks(kept, j, o)) continue;
    } else if (isActivity(e)) {
      if (fronts[j] !== e.tabId) continue; // a late line for a tab already left
      if (!cameBack && e.tabId === left && e.t - leave.t <= o.lateMs) continue;
    } else if (!(e.kind === 'page' && cameBack && fronts[j] === e.tabId)) continue;
    return { back: left != null && e.tabId === left, at: j };
  }
  return { back: false, at: -1 };
}

/**
 * Returns { bursts, skipped, skippedBy, linesIn, linesUsed }.
 * A burst closed by leaving Chrome (with leaveMs > 0) also carries
 * `leave: { t, decidedT }`: the time of the leave line and of the line that
 * showed the person did not come back to the same tab (null if none did
 * within leaveMs). The live pipeline uses it to know when the cut is final.
 * skipped counts lines left out of every burst: background page/nav lines,
 * stale carried lines and the lines of a thin burst at the end of the log.
 */
export function cutBursts(events, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const groupsMode = o.cut === 'groups';
  const isActivity = groupsMode ? groupsActivity : ACTIVITY;
  const groups = createTabGroups(o);
  let front = null; // groups: the last tab with a stay that counted, for counting moves
  const stays = new Set(); // groups: switch lines whose stay counted
  // Idle-state lines are left out before anything else: they must not start, extend or end a burst.
  const sorted = [...(events || [])].filter((e) => e && Number.isFinite(e.t) && !isIdleLine(e)).sort((a, b) => a.t - b.t);
  const { kept, fronts, background } = keepLines(sorted, o, isActivity);
  const skippedBy = { background, stale: 0, trailing: 0 };
  if (groupsMode) {
    skippedBy.otherGroup = 0;
    skippedBy.empty = 0;
  }

  const bursts = [];
  let carry = []; // lines from thin bursts, waiting for the next real burst
  let cur = []; // own lines of the burst being built
  let curTab = null; // the tab this burst is working in
  // A burst closed by a tab switch (or by leaving Chrome) stays open to late
  // lines for a moment: { lines, reason, prevTabs, until } while it is not yet
  // known whether it is thin, or { pushed, prevTabs, until } once it is a burst.
  let pending = null;
  let awayUntil = -1; // index of the line that showed a return to the tab left; no idle cut up to it

  const hasActivity = (lines) => lines.some(isActivity);

  function pushBurst(lines, reason) {
    bursts.push({ startT: lines[0].t, endT: lines[lines.length - 1].t, endReason: reason, events: lines });
  }

  // groups: the line cap counts lines other than tab switches, with a hard cap on all lines.
  function atCap() {
    if (!groupsMode) return carry.length + cur.length >= o.maxLines;
    const all = carry.length + cur.length;
    const counted = carry.filter((x) => !isSwitch(x)).length + cur.filter((x) => !isSwitch(x)).length;
    return counted >= o.maxLines || all >= o.hardMaxLines;
  }

  // A closed burst becomes a burst only if it holds activity; otherwise its
  // lines wait at the start of the next one.
  // groups: a burst the model would see no line of is not produced. Compact
  // rendering keeps every line except empty typing, a switch followed by a
  // line of its own tab, and repeats, so that happens exactly when every line
  // is empty typing.
  const isEmptyBurst = (lines) => groupsMode && lines.length > 0 && lines.every(isEmptyTyped);

  function finish(lines, reason) {
    if (!lines.length) return;
    if (isEmptyBurst(lines)) {
      skippedBy.empty += lines.length;
      return;
    }
    if (hasActivity(lines)) pushBurst(lines, reason);
    else carry = lines;
  }

  function settlePending() {
    if (!pending) return;
    const p = pending;
    pending = null;
    if (p.pushed) return;
    // Lines carried into the burst that was closed: if it turns out thin,
    // they and its own lines are carried again, ahead of the current burst.
    if (hasActivity(p.lines)) {
      pushBurst(p.lines, p.reason);
    } else {
      carry = [...p.lines, ...carry];
      applyStale();
    }
  }

  function applyStale() {
    if (!cur.length || !carry.length) return;
    const limit = cur[0].t - o.staleMs;
    const fresh = carry.filter((e) => e.t >= limit);
    skippedBy.stale += carry.length - fresh.length;
    carry = fresh;
    if (groupsMode) {
      // Held lines go into the next burst only if they belong with it: their
      // tab is the one it starts in, or in that tab's group right now. Lines
      // with no tab (leaving and coming back to Chrome) go only along with a
      // held tab line that is kept.
      const start = cur[0].tabId ?? curTab;
      if (start != null) {
        const belongs = carry.filter((x) => x.tabId != null && (x.tabId === start || groups.same(x.tabId, start)));
        const kept = belongs.length ? carry.filter((x) => x.tabId == null || belongs.includes(x)) : [];
        skippedBy.otherGroup += carry.length - kept.length;
        carry = kept;
      }
    }
    // Leave room for at least one own line under the cap.
    if (carry.length > o.maxLines - 1) {
      skippedBy.stale += carry.length - (o.maxLines - 1);
      carry = carry.slice(carry.length - (o.maxLines - 1));
    }
  }

  function close(reason) {
    settlePending();
    const lines = [...carry, ...cur];
    carry = [];
    cur = [];
    finish(lines, reason);
  }

  function add(e) {
    if (!cur.length && curTab == null) curTab = e.tabId;
    cur.push(e);
    if (cur.length === 1) applyStale();
  }

  for (let i = 0; i < kept.length; i++) {
    const e = kept[i];

    if (pending && e.t > pending.until) settlePending();

    if (groupsMode) {
      groups.line(e);
      // A move goes from the last tab with a stay that counted, so flicking
      // past a tab on the way does not count as moving to or from it.
      if (isSwitch(e)) {
        if (e.tabId !== front && stayCounts(kept, i, o, isActivity)) {
          stays.add(e);
          groups.move(front, e.tabId, e.t);
          front = e.tabId;
        }
      } else if (isActivity(e) && e.tabId != null && front == null) {
        front = e.tabId;
      }
    }

    // A late line for the tab just left goes back to the burst it belongs to.
    if (pending && isActivity(e) && pending.prevTabs.has(e.tabId)) {
      if (pending.pushed) {
        pending.pushed.events.push(e);
        pending.pushed.endT = e.t;
      } else {
        pending.lines.push(e);
      }
      continue;
    }

    const prev = cur.length ? cur[cur.length - 1] : null;
    // curTab stays: after a pause the same tab is still in front, and a late
    // line for it must still be recognised.
    if (prev && e.t - prev.t >= o.idleMs && i > awayUntil) close('idle');

    if (isSwitch(e) && sticks(kept, i, o) && e.tabId !== curTab && !(groupsMode && groups.same(e.tabId, curTab))) {
      settlePending();
      const open = carry.length || cur.length;
      const last = bursts[bursts.length - 1];
      const prevTabs = new Set([curTab]);
      const lastActivity = (open ? cur : last?.events ?? []).findLast(isActivity);
      if (lastActivity) prevTabs.add(lastActivity.tabId);
      prevTabs.delete(e.tabId);
      prevTabs.delete(null);
      if (open) {
        // Close the current burst but keep it open to late lines for a moment.
        const lines = [...carry, ...cur];
        carry = [];
        cur = [];
        pending = { lines, reason: 'tab switch', prevTabs, until: e.t + o.lateMs };
      } else if (last) {
        // The burst was already closed (by an idle gap, say): typing in it is
        // only logged now that its tab is left.
        pending = { pushed: last, prevTabs, until: e.t + o.lateMs };
      }
      curTab = e.tabId;
      add(e);
      continue;
    }
    if (isSwitch(e) && sticks(kept, i, o)) curTab = e.tabId;

    add(e);

    if (e.kind === 'submitted') close('submit');
    else if (isLeftChrome(e)) {
      const ret = o.leaveMs > 0 ? leaveReturn(kept, fronts, i, o, isActivity) : null;
      if (ret?.back) {
        // Back on the same tab within leaveMs: the burst goes on, and the time
        // away (up to the line that shows the return) is not an idle gap.
        awayUntil = ret.at;
        if (atCap()) close('line cap');
        continue;
      }
      close('left Chrome');
      // Leaving Chrome also takes focus out of the field being typed in, and
      // that typing line can be logged just after the focus line.
      const last = bursts[bursts.length - 1];
      if (last && last.events[last.events.length - 1] === e) {
        if (ret) last.leave = { t: e.t, decidedT: ret.at >= 0 ? kept[ret.at].t : null };
        if (curTab != null) pending = { pushed: last, prevTabs: new Set([curTab]), until: e.t + o.lateMs };
      }
    }
    else if (atCap()) close('line cap');
  }

  settlePending();
  if (cur.length) {
    const lines = [...carry, ...cur];
    carry = [];
    cur = [];
    finish(lines, 'end of log');
  }
  // Whatever is still carried belongs to a thin burst at the very end.
  skippedBy.trailing += carry.length;

  bursts.sort((a, b) => a.startT - b.startT);
  bursts.forEach((b, i) => (b.index = i));
  const out = bursts.map(({ index, startT, endT, endReason, events: ev, leave }) => {
    const b = { index, startT, endT, endReason, events: ev };
    if (leave) b.leave = leave;
    if (groupsMode) {
      // Tabs with activity, or a stay that counted, in this burst.
      const tabs = [];
      for (const x of ev) if (x.tabId != null && (isActivity(x) || stays.has(x)) && !tabs.includes(x.tabId)) tabs.push(x.tabId);
      b.tabs = tabs;
    }
    return b;
  });
  const linesUsed = out.reduce((n, b) => n + b.events.length, 0);
  return {
    bursts: out,
    skipped: skippedBy.background + skippedBy.stale + skippedBy.trailing + (skippedBy.otherGroup ?? 0) + (skippedBy.empty ?? 0),
    skippedBy,
    linesIn: sorted.length,
    linesUsed,
  };
}
