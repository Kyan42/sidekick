// Replays a saved day through the filing rules and the reminder engine
// (app/src/nudge.js), with the episodes as they stood at each moment, and
// prints the reminders that would have been raised and why others were not.
//
//   node app/dev/evals/nudge-replay.mjs <day.json> [labels.json] [--away-min=20] [--lag-s=45] [--text]
//
// Filing: replay-core.mjs with the stub model (the stored subject and note;
// match calls answered "no"; titles from the subject). A stored burst becomes
// part of memory at its end time plus a filing lag (LAG_MS; the live core files
// a burst once it has settled, then the model takes a few seconds). The engine
// sees every log line at its own time, on a simulated clock, with a tick each
// second while a dwell or a waiting reminder needs one. Nobody answers a
// reminder, so each ends by expiring (by leaving the page, or after 5 minutes).
//
// Output without --text has no page titles, episode titles or notes: times,
// episode ids, minutes and counts. With a labels file, the judged section also
// names label task ids and names.
//
// Verdicts, in this order: NO TASK (the episode's bursts so far carry no single
// label task), WRONG STATUS (that task was finished by then, or is ongoing or a
// detour), NOTHING FOLLOWED (no stored burst holds the trigger and none with
// activity on that tab starts within 5 minutes), UNLABELLED (the burst that
// followed has no label), WRONG TASK (it has another task), RIGHT.
import { readFileSync } from 'node:fs';
import { replay, majorityTask } from './replay-core.mjs';
import { createNudgeEngine, REASONS, EXPIRE_MS } from '../../src/nudge.js';
import { createPlaceBook } from '../../../capture-test/extension/note-two.js';
import { isActivity } from '../../../capture-test/extension/bursts.js';

export const LAG_MS = 45_000; // a stored burst joins memory this long after it ends
export const FOLLOW_MS = 5 * 60_000; // judging: the next burst on the tab within this long "followed" the reminder
export const EXPECT_BEFORE_MS = 60_000; // an expected return is met by a reminder from this long before its burst starts
const TICK_MS = 1_000;

export const REASON_WORDS = {
  notFront: 'not front',
  noOwner: 'no owner',
  shared: 'shared page',
  transit: 'transit page',
  standing: 'standing episode',
  muted: 'muted',
  finished: 'finished',
  tooSmall: 'too small',
  notAway: 'not away long enough',
  dwell: 'left before the dwell',
  off: 'reminders off',
  waiting: 'another waiting',
  cooldown: 'cooldown',
};

/**
 * Runs the replay. Returns { raised, rejected, decisions, snapshots, rows, awayMs, lagMs }.
 *   raised:   [{ t, arriveT, seenT (last confirmed presence on its pages, or null), episodeId, tabId, awayMs, bursts, seqs, expired: 'left'|'time'|null, nudge }]
 *   rejected: { reason: count } over every arrival that raised nothing
 */
export async function nudgeReplay(day, { awayMin = 20, lagMs = LAG_MS } = {}) {
  const awayMs = Math.round(Number(awayMin) * 60_000);
  const events = [...(day.events || [])].sort((a, b) => a.t - b.t);

  // 1. File every stored burst once, keeping a copy of the episodes after each one.
  const snapshots = []; // { at, seq, episodes, merged }: merged, the look-back merges that burst made ([{ from, into }])
  let seen = 0;
  let lastAt = -Infinity;
  const result = await replay(day, {
    match: 'no',
    onProgress: async (live) => {
      if (live.rows.length === seen) return;
      seen = live.rows.length;
      const row = live.rows.at(-1);
      lastAt = Math.max(lastAt, row.endT + lagMs);
      snapshots.push({ at: lastAt, seq: row.seq, episodes: structuredClone(live.episodes), merged: (row.merged || []).map((m) => ({ from: m.from, into: m.into })) });
    },
  });

  // 2. The engine over the log, on a simulated clock.
  // A merge reaches the engine when its snapshot does, as onMerge does in the core: a reminder
  // waiting on the merged-away episode is dropped as 'merged', not expired. Merged-away ids are
  // never reused (note-two's newEpisode), so a raised record's episodeId names one episode for good.
  let current = []; // the episodes as they stand now
  let next = 0;
  const advance = (now) => {
    while (next < snapshots.length && snapshots[next].at <= now) {
      const s = snapshots[next++];
      current = s.episodes;
      for (const m of s.merged || []) eng.merged(m, now);
    }
  };
  const book = createPlaceBook();
  const decisions = [];
  const eng = createNudgeEngine({
    episodes: () => current,
    joinPlaces: (ep) => book.joinPlaces(ep),
    settings: { enabled: true, awayMs },
    onDecision: (r) => decisions.push(r),
  });
  const needsTick = () => eng.hasPending() || eng.nudge() != null;
  let now = events[0]?.t ?? 0;
  for (const e of events) {
    // Ticks between lines, only while something is waiting on time.
    for (let t = now + TICK_MS; t < e.t && needsTick(); t += TICK_MS) {
      advance(t);
      eng.tick(t);
    }
    now = e.t;
    advance(now);
    book.feed([e]);
    eng.event(e);
  }
  for (let t = now + TICK_MS; needsTick() && t <= now + EXPIRE_MS + 10_000; t += TICK_MS) {
    advance(t);
    eng.tick(t);
  }

  // 3. What it decided.
  const raised = [];
  for (const d of decisions) {
    if (d.type === 'raise') {
      const ep = (snapshotAt(snapshots, d.t) || []).find((x) => x.id === d.nudge.episodeId);
      raised.push({ t: d.t, arriveT: d.arriveT, seenT: d.seenT ?? null, episodeId: d.nudge.episodeId, tabId: d.tabId, awayMs: d.away, bursts: d.nudge.burstCount, seqs: [...(ep?.bursts || [])], expired: null, nudge: d.nudge });
    } else if (d.type === 'drop') {
      const r = raised.find((x) => x.nudge.id === d.nudge.id);
      if (r) r.expired = d.how;
    }
  }
  const rejected = Object.fromEntries(REASONS.map((k) => [k, 0]));
  for (const d of decisions) if (d.type === 'reject') rejected[d.reason] = (rejected[d.reason] || 0) + 1;
  const passedThrough = decisions.filter((d) => d.type === 'passThrough').length; // landings on a task's page not counted as seen
  return { raised, rejected, passedThrough, decisions, snapshots, rows: result.rows, skipped: result.skipped, awayMs, lagMs, events };
}

/** The episodes as they stood at time t. */
export function snapshotAt(snapshots, t) {
  let out = null;
  for (const s of snapshots) {
    if (s.at > t) break;
    out = s.episodes;
  }
  return out || [];
}

// ---------- judging against labels ----------

/** finish time of each task: the end of the last burst labelled with it that has a form submit. */
export function finishTimes(day, labels) {
  const byId = new Map((day.events || []).map((e) => [e.id, e]));
  const out = new Map();
  for (const b of day.bursts || []) {
    const task = labels.bursts?.[String(b.seq)]?.task;
    if (!task) continue;
    const submits = (b.eventIds || []).some((id) => byId.get(id)?.kind === 'submitted');
    if (submits) out.set(task, Math.max(out.get(task) ?? -Infinity, b.endT));
  }
  return out;
}

/** Whether a label task counts as unfinished at time t (no status given: treated as unfinished). */
export function unfinishedAt(task, t, labels, finish) {
  const status = (labels.tasks || []).find((x) => x.id === task)?.status ?? null;
  if (status === 'ongoing' || status === 'detour') return false;
  if (status === 'finished') return !finish.has(task) || t < finish.get(task);
  return true;
}

export function judge(run, day, labels) {
  const taskOf = (seq) => labels.bursts?.[String(seq)]?.task ?? null;
  const finish = finishTimes(day, labels);
  const byId = new Map((day.events || []).map((e) => [e.id, e]));
  const stored = [...(day.bursts || [])].sort((a, b) => a.startT - b.startT);
  const verdicts = run.raised.map((r) => {
    const T = majorityTask(r.seqs, taskOf).task;
    // The burst holding the trigger: one that contains the raise, else one that overlaps arrival..raise.
    let follow = stored.find((b) => b.startT <= r.t && r.t <= b.endT) || stored.find((b) => b.startT <= r.t && b.endT >= r.arriveT);
    if (!follow) {
      follow = stored.find((b) => b.startT >= r.t && b.startT - r.t <= FOLLOW_MS && (b.activityIds || []).some((id) => byId.get(id)?.tabId === r.tabId && isActivity(byId.get(id))));
    }
    const R = follow ? taskOf(follow.seq) : null;
    let verdict;
    if (T == null) verdict = 'NO TASK'; // the episode's bursts carry no single label task (unlabelled or tied)
    else if (!unfinishedAt(T, r.t, labels, finish)) verdict = 'WRONG STATUS';
    else if (!follow) verdict = 'NOTHING FOLLOWED';
    else if (R == null) verdict = 'UNLABELLED'; // the burst that followed has no label
    else if (R !== T) verdict = 'WRONG TASK';
    else verdict = 'RIGHT';
    return { ...r, T, R, followSeq: follow?.seq ?? null, verdict };
  });

  // Expected returns: a labelled burst of a task unfinished then, at least away-min after its previous burst ended.
  const expected = [];
  const lastEnd = new Map();
  for (const b of stored) {
    const task = taskOf(b.seq);
    if (!task) continue;
    const prev = lastEnd.get(task);
    lastEnd.set(task, Math.max(prev ?? -Infinity, b.endT));
    if (prev == null || b.startT - prev < run.awayMs || !unfinishedAt(task, b.startT, labels, finish)) continue;
    const from = b.startT - EXPECT_BEFORE_MS;
    const hit = verdicts.find((v) => v.T === task && v.t >= from && v.t <= b.endT);
    let why = null;
    if (!hit) why = missReason(run, b, task, taskOf, byId, from);
    expected.push({ seq: b.seq, task, startT: b.startT, awayMs: b.startT - prev, met: !!hit, why });
  }
  return { verdicts, expected };
}

function missReason(run, b, task, taskOf, byId, from) {
  const epTask = (id, t) => {
    const ep = snapshotAt(run.snapshots, t).find((x) => x.id === id);
    return ep ? majorityTask(ep.bursts, taskOf).task : null;
  };
  const tabs = new Set((b.eventIds || []).map((id) => byId.get(id)?.tabId).filter((x) => x != null));
  const inWindow = run.decisions.filter((d) => d.type === 'reject' && d.t >= from && d.t <= b.endT);
  const mine = inWindow.find((d) => d.episodeId != null && epTask(d.episodeId, d.t) === task);
  if (mine) return `rejected: ${REASON_WORDS[mine.reason] || mine.reason}${mine.reason === 'notAway' && Number.isFinite(mine.away) ? ` (measured as ${mins(mine.away)} min away)` : ''}`;
  const onTab = inWindow.find((d) => d.episodeId == null && tabs.has(d.tabId));
  if (onTab) return `rejected: ${REASON_WORDS[onTab.reason] || onTab.reason}`;
  const row = run.rows.find((r) => r.seq === b.seq);
  const ep = row?.episode != null ? snapshotAt(run.snapshots, b.endT + run.lagMs).find((x) => x.id === row.episode) : null;
  if (ep?.standing) return 'filed in a standing episode';
  const before = snapshotAt(run.snapshots, b.startT);
  if (!before.some((x) => majorityTask(x.bursts, taskOf).task === task)) return 'the page belonged to no episode of that task';
  return 'no arrival seen (no switch or focus change onto its page)';
}

// ---------- printing ----------

const pad2 = (n) => String(n).padStart(2, '0');
export const when = (t) => {
  const d = new Date(t);
  return `${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
const mins = (ms) => Math.round(ms / 60_000);

export function report(run, { labels = null, day = null, text = false } = {}) {
  const out = [];
  out.push(`Reminder replay: away ${mins(run.awayMs)} min, filing lag ${Math.round(run.lagMs / 1000)} s; ${run.events.length} lines, ${run.rows.length} bursts filed.`);
  out.push('');
  out.push(`Reminders raised: ${run.raised.length}`);
  for (const r of run.raised) {
    out.push(`  ${when(r.t)}  ep ${r.episodeId}  away ${mins(r.awayMs)} min  last seen ${r.seenT != null ? when(r.seenT) : 'never (from its last burst)'}  bursts ${r.bursts}  expired by leaving: ${r.expired === 'left' ? 'yes' : r.expired === 'time' ? 'no (5 min)' : 'no'}`);
    if (text) {
      out.push(`      episode "${r.nudge.episodeTitle}" | page "${r.nudge.pageTitle}"`);
      out.push(`      ${r.nudge.because}`);
      for (const n of r.nudge.lastNotes) out.push(`      - ${n}`);
    }
  }
  out.push('');
  out.push('Arrivals that raised nothing, by rule:');
  for (const [k, n] of Object.entries(run.rejected)) if (n || ['notFront', 'noOwner', 'shared', 'transit', 'standing', 'tooSmall', 'finished', 'notAway', 'dwell', 'cooldown'].includes(k)) out.push(`  ${(REASON_WORDS[k] || k).padEnd(24)} ${n}`);
  out.push(`  ${'passed through (did not count as seen)'.padEnd(24)} ${run.passedThrough}   (landings on a task's page shorter than the dwell, no activity)`);
  if (labels && day) {
    const { verdicts, expected } = judge(run, day, labels);
    const name = (id) => (id == null ? '-' : `${id} "${(labels.tasks || []).find((x) => x.id === id)?.name ?? ''}"`);
    out.push('');
    out.push('Judged against the labels:');
    for (const v of verdicts) out.push(`  ${when(v.t)}  ep ${v.episodeId}  ${v.verdict.padEnd(16)} episode task ${name(v.T)}; next burst ${v.followSeq ?? '-'} task ${name(v.R)}`);
    const tally = verdicts.reduce((a, v) => ((a[v.verdict] = (a[v.verdict] || 0) + 1), a), {});
    out.push(`  ${Object.entries(tally).map(([k, n]) => `${k}: ${n}`).join(', ') || 'none raised'}`);
    out.push('');
    out.push(`Expected returns (a labelled burst of an unfinished task at least ${mins(run.awayMs)} min after the last): ${expected.length}, met ${expected.filter((x) => x.met).length}`);
    for (const x of expected) out.push(`  ${when(x.startT)}  burst ${x.seq}  task ${name(x.task)}  away ${mins(x.awayMs)} min  ${x.met ? 'reminded' : `missed: ${x.why}`}`);
  }
  return out.join('\n');
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')).map(([k, v]) => [k, v ?? true]));
  if (!files.length) {
    console.error('usage: node app/dev/evals/nudge-replay.mjs <day.json> [labels.json] [--away-min=20] [--lag-s=45] [--text]');
    process.exit(2);
  }
  const day = JSON.parse(readFileSync(files[0], 'utf8'));
  const labels = files[1] ? JSON.parse(readFileSync(files[1], 'utf8')) : null;
  const awayMin = flags['away-min'] != null ? Number(flags['away-min']) : 20;
  const lagMs = flags['lag-s'] != null ? Number(flags['lag-s']) * 1000 : LAG_MS;
  if (!Number.isFinite(awayMin) || awayMin <= 0 || !Number.isFinite(lagMs) || lagMs < 0) {
    console.error('--away-min must be a positive number of minutes, --lag-s a number of seconds');
    process.exit(2);
  }
  const run = await nudgeReplay(day, { awayMin, lagMs });
  console.log(report(run, { labels, day, text: !!flags.text }));
}
