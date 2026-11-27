// The live Note pipeline. The core holds the event log (loaded from the
// service worker at start, appended as events arrive). On each new event and
// on a timer, the log is re-cut with the bench's cutter and every burst that
// is settled and not yet filed is filed, in order, with the bench's two-call
// Note step (note-two.js, unchanged), then saved and announced.
//
// Settled: the burst's end is at least SETTLE_MS old, and
//   - if it is not the last burst: the first log line after it and the start
//     of the next burst are also at least SETTLE_MS old (the cutter decides
//     where a burst ends by looking up to 5 s past the line that closes it,
//     not past the burst's own end);
//   - if it is the last burst: nothing at all has been logged for the idle gap;
//   - if it ended with "left Chrome": the person could still come back to the
//     same tab and continue it, so it also waits until a later line has shown
//     they did not (that line SETTLE_MS old) or the leave is LEAVE_MS old.
// Not yet filed: its last line comes after the watermark (the last line of the
// last filed burst, by id, or by time if that line has left the log), and none
// of its activity lines belongs to a filed burst. Progress is never tracked by
// burst index: the cutter renumbers on every cut and the log loses old lines
// at the cap.

import { cutBursts, DEFAULTS, isActivity, isSwitch, isIdleLine } from '../../capture-test/extension/bursts.js';
import { createTwoState, runTwoBurst, placeOf, isFinished, storedTransitOf, isUserTask, newUserTask, userTaskText, mergeEpisodes, normTitle, transitKindOf } from '../../capture-test/extension/note-two.js';
import { ModelNotReady } from '../../capture-test/extension/note-session.js';

export const SETTLE_MS = 6_000;
export const IDLE_MS = DEFAULTS.idleMs; // 30 s
export const LEAVE_MS = DEFAULTS.leaveMs; // 60 s: see settled()
export const MAX_EVENTS = 2000;
export const TICK_MS = 5_000;
export const RETRY_MS = 1_500; // pause before the one retry of a failed describe call
export const ACTIVE_MS = 30 * 60_000;
const CUT = { cut: 'groups' };

const META_VERSION = 1;

function freshMeta() {
  return { version: META_VERSION, watermark: null, nextSeq: 0, prevEpisode: null, tabNums: [], urlTitles: {} };
}

// ---------- views (the shapes in CONTRACT.md) ----------

const topKeys = (counts, n) =>
  Object.entries(counts || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k]) => k);

/** Page titles of an episode, most used first: places that are titles, not stored addresses, nor a site's hub pages. */
export function pageTitles(ep, n = 8) {
  const titled = Object.fromEntries(Object.entries(ep.places || {}).filter(([k]) => !(ep.placeUrls || {})[k] && storedTransitOf(ep, k) !== 'hub'));
  return topKeys(titled, n);
}

export function noteItem(entry, ep) {
  return {
    t: entry.endT,
    episodeId: entry.episodeId,
    episodeTitle: ep?.title ?? '',
    subject: entry.subject ?? '',
    note: entry.note ?? '',
    how: entry.how,
  };
}

export function episodeSummary(ep, now) {
  return {
    id: ep.id,
    title: ep.title,
    about: ep.about || '',
    user: !!ep.user, // a task the person added (its title and desc are theirs)
    hidden: !isUserTask(ep), // not one of the person's tasks: filed, but not shown
    desc: ep.user ? ep.desc || '' : '',
    suggest: ep.suggest && !isUserTask(ep) ? { into: ep.suggest.into, t: ep.suggest.t ?? null } : null, // a hidden task that looks like part of that user task
    firstT: ep.firstT,
    lastT: ep.lastT,
    burstCount: (ep.bursts || []).length,
    sites: (ep.sites || []).slice(0, 4),
    active: now - ep.lastT < ACTIVE_MS,
    submittedT: ep.submittedT ?? null,
    finished: isFinished(ep),
  };
}

export function episodeDetail(ep, filed, now) {
  return {
    ...episodeSummary(ep, now),
    pages: pageTitles(ep, 8),
    fields: topKeys(ep.fields, 8),
    notes: filed.filter((b) => b.ok && b.episodeId === ep.id).map((b) => noteItem(b, ep)),
  };
}

// ---------- the pipeline ----------

/**
 * createPipeline({ LM, store, clock, isPaused, onNote, onChange, maxEvents, settleMs, idleMs })
 *   LM: a LanguageModel-shaped object (model.js's adapter, or a fake)
 *   store: store.js's interface
 *   onNote(NoteItem) after a burst is filed into an episode and saved
 *   onChange() after anything visible changes (events, memory)
 *   onMerge({ from, into }) after a look-back merge removed episode `from` into `into` and it was saved
 */
export function createPipeline({
  LM,
  store,
  clock = () => Date.now(),
  isPaused = () => false,
  onNote = () => {},
  onChange = () => {},
  onMerge = () => {},
  maxEvents = MAX_EVENTS,
  settleMs = SETTLE_MS,
  idleMs = IDLE_MS,
  rebuildAfter = MAX_EVENTS,
  retryMs = RETRY_MS,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  let events = []; // sorted by t, one object per id
  const byId = new Map();
  let tabNums = new Map();
  let meta = freshMeta();
  let episodes = [];
  let filed = []; // stored burst entries, in filing order
  let filedIds = new Set(); // activity event ids of filed bursts
  let two = null;
  let generation = 0;
  let dropped = 0; // events dropped by the cap since the last rebuild
  let loop = null;
  let again = false;
  let started = false;
  let edits = []; // task edits made while a burst is being filed: re-applied if that burst's changes are undone
  let unsaved = false; // a task edit made during filing, not yet written
  const missed = new Set(); // ids of late activity lines that joined a burst after it was filed
  const stats = { get lateLinesMissed() { return missed.size; }, failed: 0, retries: 0 };

  const changed = () => {
    try {
      onChange();
    } catch {}
  };

  function numberTab(e) {
    if (e?.tabId != null && !tabNums.has(e.tabId)) tabNums.set(e.tabId, tabNums.size + 1);
  }

  function insert(e) {
    if (!e || typeof e.id !== 'string' || !Number.isFinite(e.t) || byId.has(e.id)) return false;
    byId.set(e.id, e);
    if (!events.length || e.t >= events[events.length - 1].t) events.push(e);
    else {
      let i = events.length;
      while (i > 0 && events[i - 1].t > e.t) i--;
      events.splice(i, 0, e);
    }
    numberTab(e);
    return true;
  }

  function applyCap() {
    if (events.length <= maxEvents) return;
    const gone = events.splice(0, events.length - maxEvents);
    for (const e of gone) byId.delete(e.id);
    dropped += gone.length;
  }

  /** Builds the note-two state from the stored memory and the log in hand. Used at start, after the cap drops many lines, and after Clear. */
  function rebuild() {
    two = createTwoState({ LM, events: null });
    for (const [url, titles] of Object.entries(meta.urlTitles || {})) for (const title of titles) two.book.feed([{ url, title }]);
    const wmT = meta.watermark?.t ?? -Infinity;
    for (const e of events) {
      if (e.t > wmT) break;
      two.book.feed([e]);
      if (e.tabId == null) continue;
      two.fedSeen.add(e);
      if (!two.byTab.has(e.tabId)) two.byTab.set(e.tabId, []);
      two.byTab.get(e.tabId).push(e);
    }
    for (const b of filed) {
      if (b.ok) two.assigned.set(b.seq, b.episodeId);
      if (b.carry === false) two.noCarry.add(b.seq);
      for (const id of b.eventIds || []) {
        const e = byId.get(id);
        if (e) two.burstOf.set(e, b.seq);
      }
    }
    filedIds = new Set();
    for (const b of filed) for (const id of b.activityIds || []) if (byId.has(id)) filedIds.add(id);
    dropped = 0;
  }

  async function start(initialEvents = []) {
    const saved = await store.load();
    meta = saved.meta?.version === META_VERSION ? { ...freshMeta(), ...saved.meta } : freshMeta();
    episodes = saved.meta ? saved.episodes || [] : [];
    filed = saved.meta ? saved.bursts || [] : [];
    tabNums = new Map(meta.tabNums || []);
    events = [];
    byId.clear();
    for (const e of [...initialEvents].sort((a, b) => a.t - b.t)) insert(e);
    applyCap();
    rebuild();
    started = true;
    changed();
  }

  function addEvent(e) {
    if (!insert(e)) return false;
    applyCap();
    changed();
    return true;
  }

  // ---------- which burst is next ----------

  function positions() {
    const pos = new Map();
    events.forEach((e, i) => pos.set(e, i));
    return pos;
  }

  function lastPos(burst, pos) {
    let m = -1;
    for (const e of burst.events) m = Math.max(m, pos.get(e) ?? -1);
    return m;
  }

  function afterWatermark(burst, pos) {
    const wm = meta.watermark;
    if (!wm) return true;
    const w = byId.get(wm.id);
    if (w) return lastPos(burst, pos) > pos.get(w);
    return burst.events.some((e) => e.t > wm.t);
  }

  const alreadyFiled = (burst) => burst.events.some((e) => isActivity(e) && filedIds.has(e.id));

  function settled(burst, i, bursts, pos, now) {
    if (now - burst.endT < settleMs) return false;
    // A burst closed by leaving Chrome would still grow if the person came
    // back to the same tab within leaveMs. The cut is final once a line has
    // shown they did not (a sticking switch is known to stick settleMs after
    // it), or, with no such line yet, once the leave is leaveMs old.
    if (burst.endReason === 'left Chrome' && burst.leave) {
      const { t, decidedT } = burst.leave;
      if (decidedT != null ? now - decidedT < settleMs : now - t <= LEAVE_MS) return false;
    }
    if (i < bursts.length - 1) {
      // The line that closed it is a kept line at or before the next burst's
      // start; the line right after it may be a dropped background load.
      const next = events[lastPos(burst, pos) + 1];
      return now - bursts[i + 1].startT >= settleMs && (!next || now - next.t >= settleMs);
    }
    // Idle-state lines are not activity and belong to no burst: they do not hold the last burst open.
    const last = events.findLast((e) => !isIdleLine(e));
    const lastT = last ? last.t : -Infinity;
    return now - lastT >= idleMs;
  }

  /** The next burst to file: { burst } when settled, { waiting: burst } when not yet, or null. */
  function nextBurst(now = clock()) {
    const { bursts } = cutBursts(events, CUT);
    const pos = positions();
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      if (!afterWatermark(b, pos)) continue;
      if (alreadyFiled(b)) {
        // A filed burst that gained a late line after it was filed: that line is not filed.
        for (const e of b.events) if (isActivity(e) && !filedIds.has(e.id)) missed.add(e.id);
        continue;
      }
      return settled(b, i, bursts, pos, now) ? { burst: b, pos } : { waiting: b };
    }
    return null;
  }

  // ---------- filing ----------

  function recordPairs(upToT) {
    const book = meta.urlTitles;
    for (const e of events) {
      if (e.t > upToT) break;
      const url = String(e.url || '').trim();
      const title = String(e.title || '').trim();
      if (!url || !title) continue;
      const list = book[url] || (book[url] = []);
      if (list.length < 2 && !list.includes(title)) list.push(title);
    }
  }

  function serialMeta() {
    return { ...meta, tabNums: [...tabNums.entries()] };
  }

  /** Files one burst. Returns 'filed', 'not-ready' or 'cleared'. */
  async function file(burst, pos) {
    const gen = generation;
    const seq = meta.nextSeq;
    const snapshot = structuredClone(episodes);
    edits = [];
    two.events = events.slice(); // the log as it is now; feedLog reads the part up to this burst's end
    two.fedUpTo = 0;
    const b = { ...burst, index: seq };
    let record;
    try {
      record = await runTwoBurst(two, b, episodes, tabNums, meta.prevEpisode, CUT);
      // A failed describe call returns before anything is changed, so it can be
      // tried once more. ("Too long" is not a model failure; "not ready" throws.)
      if (!record.ok && record.subject == null && record.code !== 'too-long') {
        stats.retries++;
        await sleep(retryMs);
        if (gen !== generation) return 'cleared';
        two.events = events.slice();
        two.fedUpTo = 0;
        record = await runTwoBurst(two, b, episodes, tabNums, meta.prevEpisode, CUT);
      }
    } catch (e) {
      if (gen !== generation) return 'cleared';
      episodes = snapshot;
      for (const redo of edits) redo(episodes); // the person's task edits made meanwhile are kept
      two.assigned.delete(seq);
      two.noCarry.delete(seq);
      // A look-back merge re-points the merged episode's bursts before the task call, which can throw: undo that too.
      for (const f of filed) if (f.ok) two.assigned.set(f.seq, f.episodeId);
      if (e instanceof ModelNotReady) return 'not-ready';
      console.warn('sidekick: filing a burst failed', e);
      record = { ok: false, episode: null, how: null, subject: null, note: '', error: `${e?.name || 'Error'}: ${String(e?.message || e).slice(0, 160)}` };
    }
    if (gen !== generation) return 'cleared';
    let lastEvent = burst.events[0];
    for (const e of burst.events) if ((pos.get(e) ?? -1) > (pos.get(lastEvent) ?? -1)) lastEvent = e;
    recordPairs(b.endT);
    const tabIds = [];
    for (const e of burst.events) if (e.tabId != null && (isActivity(e) || e.kind === 'page') && !tabIds.includes(e.tabId)) tabIds.push(e.tabId);
    // The page the burst's last piece of activity was on: where this note happened.
    let pageLine = null;
    for (const e of burst.events) if (isActivity(e) && e.title && (!pageLine || (pos.get(e) ?? -1) > (pos.get(pageLine) ?? -1))) pageLine = e;
    const entry = {
      seq,
      firstId: burst.events[0].id,
      lastId: lastEvent.id,
      startT: burst.startT,
      endT: burst.endT,
      endReason: burst.endReason,
      eventIds: burst.events.map((e) => e.id),
      activityIds: burst.events.filter(isActivity).map((e) => e.id),
      tabIds,
      ok: !!record.ok,
      episodeId: record.ok ? record.episode : null,
      how: record.ok ? record.how : null,
      subject: record.subject ?? null,
      note: record.note ?? '',
      page: pageLine ? String(pageLine.title).slice(0, 200) : '',
      error: record.ok ? null : record.error || 'failed',
      calls: record.calls ?? 0,
      modelMs: record.modelMs ?? 0,
      ...(record.ok && record.carry === false ? { carry: false } : {}), // an inbox or calendar check matched to a user task: its tab does not carry the task on
      // Which tasks the model was asked about for this burst, and why each was a candidate: for the debug export.
      ...(record.candidates?.length ? { asked: record.candidates.map((c) => ({ episodeId: c.episodeId, score: c.score, reasons: c.reasons, same: !!c.same })) } : {}),
      ...(record.ok && record.suggested ? { suggested: record.suggested } : {}), // a hidden task was suggested as part of a user task: { episode, into }
      ...(record.taskChecks?.length ? { checks: record.taskChecks } : {}), // what the hidden-task check asked and was answered, for the debug export
      ...(record.ok && record.merged?.length ? { merged: record.merged } : {}), // look-back merges: [{ from, into, word, signal }]
    };
    // A look-back merge: the stored bursts of the merged episode now belong to the one that absorbed it.
    const repointed = [];
    for (const m of entry.merged || []) {
      for (const f of filed) {
        if (f.episodeId !== m.from) continue;
        f.episodeId = m.into;
        if (!repointed.includes(f)) repointed.push(f);
      }
      if (meta.prevEpisode === m.from) meta.prevEpisode = m.into;
    }
    meta.watermark = { id: lastEvent.id, t: lastEvent.t };
    meta.nextSeq = seq + 1;
    meta.prevEpisode = entry.ok ? entry.episodeId : null;
    filed.push(entry);
    for (const id of entry.activityIds) filedIds.add(id);
    if (!entry.ok) stats.failed++;
    await store.saveBurst({ meta: serialMeta(), episodes, burst: entry, ...(repointed.length ? { bursts: repointed } : {}) });
    if (gen !== generation) return 'cleared';
    for (const m of entry.merged || []) {
      try {
        onMerge({ from: m.from, into: m.into });
      } catch {}
    }
    if (entry.ok) {
      try {
        onNote(noteItem(entry, episodes.find((x) => x.id === entry.episodeId)));
      } catch {}
    }
    changed();
    return 'filed';
  }

  async function runLoop() {
    let result = 'idle';
    for (;;) {
      if (!started || isPaused()) return isPaused() ? 'paused' : result;
      if (dropped >= rebuildAfter) rebuild();
      const next = nextBurst();
      if (!next) return result;
      if (!next.burst) return 'waiting';
      const r = await file(next.burst, next.pos);
      if (r !== 'filed') return r;
      result = 'filed';
    }
  }

  /** Files whatever is settled. One loop at a time; a tick during a loop makes it run once more. */
  function tick() {
    if (loop) {
      again = true;
      return loop;
    }
    loop = (async () => {
      let r;
      try {
        do {
          again = false;
          r = await runLoop();
        } while (again);
      } finally {
        loop = null;
        edits = [];
        if (unsaved) await saveTasks().catch((e) => console.warn('sidekick: saving tasks failed', e));
      }
      return r;
    })();
    return loop;
  }

  // ---------- the person's own tasks ----------

  async function saveTasks() {
    unsaved = false;
    await store.saveBurst({ meta: serialMeta(), episodes });
  }

  /** Applies a task edit now; during filing it is also kept to re-apply, and written when filing ends. */
  async function editTasks(apply) {
    const result = apply(episodes);
    if (result == null) return null;
    if (loop) {
      edits.push((eps) => void apply(eps));
      unsaved = true;
    } else await saveTasks();
    changed();
    return result;
  }

  /**
   * Adds a task the person named: { title, desc? }. A removed task with the same title comes
   * back (with its log); a live one with the same title is returned as it is. Returns its id,
   * or null when the title is empty.
   */
  function addTask({ title, desc = '' } = {}, now = clock()) {
    if (!started) return Promise.resolve(null);
    const text = userTaskText({ title, desc });
    if (!text.title) return Promise.resolve(null);
    let made = null; // the task as first created, to put back if the burst being filed is undone
    return editTasks((eps) => {
      const same = eps.find((e) => e.user && (made ? e.id === made.id : e.title.toLowerCase() === text.title.toLowerCase()));
      if (same) {
        if (same.removed) {
          delete same.removed;
          if (text.desc) same.desc = text.desc;
        }
        return same.id;
      }
      // Re-applied after an undone burst: the restored episodes are from before the task was added.
      if (made) return eps.push(structuredClone(made)), made.id;
      const ep = newUserTask(eps, { ...text, t: now });
      made = structuredClone(ep);
      return ep.id;
    });
  }

  /** Changes a user task's title or description. Returns true when the task exists. */
  function updateTask(id, { title, desc } = {}) {
    if (!started) return Promise.resolve(false);
    return editTasks((eps) => {
      const ep = eps.find((e) => e.id === Number(id) && e.user);
      if (!ep) return null;
      const text = userTaskText({ title: title ?? ep.title, desc: desc ?? ep.desc });
      if (!text.title) return null;
      ep.title = text.title;
      ep.desc = text.desc;
      return true;
    }).then(Boolean);
  }

  /** Takes a user task off the list. Its log stays, as a hidden task; adding the same title brings it back. */
  function removeTask(id) {
    if (!started) return Promise.resolve(false);
    return editTasks((eps) => {
      const ep = eps.find((e) => e.id === Number(id) && e.user);
      if (!ep) return null;
      ep.removed = true;
      return true;
    }).then(Boolean);
  }

  /**
   * Makes a hidden task one of the person's: it keeps its notes, pages and (model-written) title,
   * which is theirs to change from then on. Returns true when `id` is a hidden task.
   */
  function promoteTask(id) {
    if (!started) return Promise.resolve(false);
    return editTasks((eps) => {
      const ep = eps.find((e) => e.id === Number(id));
      if (!ep || isUserTask(ep)) return null;
      ep.user = true;
      delete ep.removed;
      delete ep.standing; // no longer the Email or Calendar bucket: the next such burst starts a new one
      ep.title = userTaskText({ title: ep.title }).title || 'Untitled task';
      ep.desc ||= '';
      return true;
    }).then(Boolean);
  }

  /**
   * Moves a hidden task's notes, pages and history into one of the person's tasks, by their own
   * choice. The hidden task is gone afterwards and this cannot be undone. It waits for a burst
   * that is being filed, since that burst may be going into either. Returns true when done.
   */
  async function mergeTask(fromId, intoId) {
    if (!started) return false;
    const gen = generation;
    while (loop) await loop.catch(() => {});
    if (gen !== generation) return false;
    const from = episodes.find((e) => e.id === Number(fromId));
    const into = episodes.find((e) => e.id === Number(intoId));
    if (!from || !into || from === into || isUserTask(from) || !isUserTask(into)) return false;
    const merged = mergeEpisodes(into, from, { side: false });
    episodes[episodes.indexOf(into)] = merged;
    episodes.splice(episodes.indexOf(from), 1);
    const repointed = [];
    for (const f of filed) {
      if (f.episodeId !== from.id) continue;
      f.episodeId = merged.id;
      repointed.push(f);
      if (f.ok) two.assigned.set(f.seq, merged.id);
    }
    if (meta.prevEpisode === from.id) meta.prevEpisode = merged.id;
    await store.saveBurst({ meta: serialMeta(), episodes, bursts: repointed });
    try {
      onMerge({ from: from.id, into: merged.id });
    } catch {}
    changed();
    return true;
  }

  /** Waits for a burst that is being filed: it may be going into the task about to change. */
  async function idle() {
    const gen = generation;
    while (loop) await loop.catch(() => {});
    return gen === generation;
  }

  /**
   * "Not part of this": takes a page out of one of the person's tasks. The notes made on that
   * page (the bursts whose last activity was on it) move to a new hidden task, which owns the
   * page from then on, so later work there is filed with it and not back into the task. That
   * hidden task is never suggested for the task it came from. Returns its id, or null.
   */
  async function detachPage(taskId, pageTitle) {
    if (!started || !(await idle())) return null;
    const ep = episodes.find((e) => e.id === Number(taskId) && isUserTask(e));
    const key = normTitle(pageTitle);
    if (!ep || !key) return null;
    const moved = filed.filter((f) => f.ok && f.episodeId === ep.id && normTitle(f.page || '') === key);
    if (!moved.length && !(ep.places || {})[key]) return null;
    const seqs = new Set(moved.map((f) => f.seq));
    const keep = { notes: [], bursts: [] };
    const out = { notes: [], bursts: [] };
    (ep.bursts || []).forEach((seq, i) => {
      const to = seqs.has(seq) ? out : keep;
      to.bursts.push(seq);
      to.notes.push(ep.notes?.[i] ?? '');
    });
    const now = clock();
    const detour = {
      id: episodes.reduce((m, e) => Math.max(m, e.id, ...(e.absorbed || [])), 0) + 1,
      title: key.slice(0, 80),
      about: '',
      firstT: moved.length ? Math.min(...moved.map((f) => f.startT)) : now,
      lastT: moved.length ? Math.max(...moved.map((f) => f.endT)) : now,
      siteCounts: {},
      sites: [],
      places: { [key]: Math.max(1, moved.length) },
      placeUrls: (ep.placeUrls || {})[key] ? { [key]: true } : {},
      transit: {},
      fields: {},
      notes: out.notes,
      lastNote: out.notes.at(-1) ?? '',
      bursts: out.bursts,
      descriptions: [],
      declined: [ep.id], // the person took it out: it is not suggested back
    };
    for (const k of ['places', 'placeUrls', 'transit', 'side']) if (ep[k]) delete ep[k][key];
    ep.notes = keep.notes;
    ep.bursts = keep.bursts;
    ep.lastNote = keep.notes.at(-1) ?? '';
    const rest = filed.filter((f) => f.ok && f.episodeId === ep.id && !seqs.has(f.seq));
    if (rest.length) {
      ep.firstT = Math.min(...rest.map((f) => f.startT));
      ep.lastT = Math.max(...rest.map((f) => f.endT));
    }
    // The summary described the page that has gone: it is cleared, and written afresh from what
    // is left when the task next gets a burst. Until then matching goes by the person's own words.
    ep.about = '';
    ep.redescribe = true;
    // A form submit or typing that happened in a moved burst is no longer the task's.
    const inMoved = (t) => t != null && moved.some((f) => t >= f.startT && t <= f.endT);
    if (inMoved(ep.submittedT)) ep.submittedT = null;
    if (inMoved(ep.lastInputT)) ep.lastInputT = null;
    episodes.push(detour);
    for (const f of moved) {
      f.episodeId = detour.id;
      two.assigned.set(f.seq, detour.id);
    }
    if (meta.prevEpisode === ep.id && moved.some((f) => f.seq === filed.at(-1)?.seq)) meta.prevEpisode = detour.id;
    await store.saveBurst({ meta: serialMeta(), episodes, bursts: moved });
    changed();
    return detour.id;
  }

  /**
   * "This is part of [task]": the person places the page in front into one of their tasks. A
   * hidden task that owns the page goes into the task whole (its notes and pages); either way
   * the page becomes one of the task's own, so work on it is filed there from now on. Inboxes,
   * calendars and a site's feed pages cannot be placed (they belong to no task). Returns true when done.
   */
  async function claimPage(taskId, page) {
    if (!started || !(await idle())) return false;
    const place = placeOf({ title: page?.title, url: page?.url });
    if (!place || place.hub || transitKindOf(page?.url)) return false;
    let ep = episodes.find((e) => e.id === Number(taskId) && isUserTask(e));
    if (!ep) return false;
    const owners = episodes.filter((e) => e !== ep && !isUserTask(e) && (e.places || {})[place.key]);
    if (owners.length === 1) await mergeTask(owners[0].id, ep.id);
    ep = episodes.find((e) => e.id === Number(taskId) && isUserTask(e));
    if (!ep) return false;
    ep.places ||= {};
    ep.places[place.key] = ep.places[place.key] || 1;
    if (place.url) (ep.placeUrls ||= {})[place.key] = true;
    if (ep.side) delete ep.side[place.key];
    await store.saveBurst({ meta: serialMeta(), episodes });
    changed();
    return true;
  }

  /** The person said a suggested hidden task is not part of that task: never suggested, or asked about, again. */
  function declineSuggestion(id) {
    if (!started) return Promise.resolve(false);
    return editTasks((eps) => {
      const ep = eps.find((e) => e.id === Number(id));
      if (!ep?.suggest) return null;
      ep.declined = [...new Set([...(ep.declined || []), ep.suggest.into])];
      delete ep.suggest;
      return true;
    }).then(Boolean);
  }

  /** The suggestions waiting: hidden tasks that look like part of a user task that still exists. */
  const suggestions = () => episodes.filter((ep) => !isUserTask(ep) && ep.suggest && episodes.some((u) => u.id === ep.suggest.into && isUserTask(u)));

  async function clear() {
    generation++;
    await store.clear();
    meta = freshMeta();
    episodes = [];
    filed = [];
    events = [];
    byId.clear();
    tabNums = new Map();
    rebuild();
    changed();
  }

  /** What is in front now: the tab of the latest line, its title, and the episode it belongs to if known. */
  function front() {
    // The front tab: the last tab switch or activity line (not a background load or a closed tab).
    const last = events.findLast((e) => e.tabId != null && (isSwitch(e) || isActivity(e)));
    if (!last) return null;
    const title = events.findLast((e) => e.tabId === last.tabId && e.title)?.title || '';
    let episodeId = filed.findLast((b) => b.ok && (b.tabIds || []).includes(last.tabId))?.episodeId ?? null;
    if (episodeId == null && title) {
      const p = placeOf({ title, url: last.url });
      const hits = p && !p.hub ? episodes.filter((ep) => (ep.places || {})[p.key]) : []; // a hub page names no task
      if (hits.length === 1) episodeId = hits[0].id;
    }
    const ep = episodes.find((x) => x.id === episodeId);
    return { tabId: last.tabId, title, episodeId: ep ? ep.id : null, episodeTitle: ep ? ep.title : null };
  }

  return {
    start,
    addEvent,
    tick,
    clear,
    addTask,
    updateTask,
    removeTask,
    promoteTask,
    mergeTask,
    declineSuggestion,
    suggestions,
    detachPage,
    claimPage,
    nextBurst,
    front,
    /** An episode's places that can identify it (not generic, not transit), by the place book in use now. */
    joinPlaces: (ep) => two.book.joinPlaces(ep),
    stats,
    events: () => events,
    episodes: () => episodes,
    filed: () => filed,
    meta: () => serialMeta(),
    /** The latest note; with `show`, the latest one in an episode it accepts. */
    lastNote(show = null) {
      const ok = (b) => b.ok && (!show || show(episodes.find((x) => x.id === b.episodeId)));
      const b = filed.findLast(ok);
      return b ? noteItem(b, episodes.find((x) => x.id === b.episodeId)) : null;
    },
    summaries(now = clock()) {
      return [...episodes].sort((a, b) => b.lastT - a.lastT).map((ep) => episodeSummary(ep, now));
    },
    detail(id, now = clock()) {
      const ep = episodes.find((x) => x.id === Number(id));
      return ep ? episodeDetail(ep, filed, now) : null;
    },
    /** Filed notes; with `show`, those in an episode it accepts. */
    burstCount: (show = null) => filed.filter((b) => b.ok && (!show || show(episodes.find((x) => x.id === b.episodeId)))).length,
  };
}
