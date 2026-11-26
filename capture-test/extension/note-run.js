// Bookkeeping for a Note test run: episodes, marks and the shareable summary.
// Pure logic, importable from Node.

import { DEFAULTS, END_REASONS } from './bursts.js';
import { hostOf } from './note-prompt.js';

/** Settings a new run gets unless told otherwise: the cut rules plus the answer format. */
export const RUN_DEFAULTS = Object.freeze({ ...DEFAULTS, answer: 'subject', note: 'two' });

export const CUT_LABELS = { groups: 'tab groups', switch: 'every tab switch' };
export const ANSWER_LABELS = { subject: 'subject first', episode: 'episode first' };

/** Runs saved before the options existed used 'switch', 'episode' and one call. */
export const runOptions = (run) => ({
  cut: run?.settings?.cut ?? 'switch',
  answer: run?.settings?.answer ?? 'episode',
  note: run?.settings?.note ?? 'one',
});
export const NOTE_LABELS = { two: 'two calls', one: 'one call' };

export const MARKS = [
  { id: 'right', label: 'Right' },
  { id: 'episode', label: 'Wrong episode' },
  { id: 'sentence', label: 'Wrong sentence' },
  { id: 'mixed', label: 'Burst mixes tasks' },
];

export const FAILURE_CODES = {
  'invalid-json': 'not valid JSON',
  'missing-field': 'missing field',
  'bad-episode': 'episode not in the list',
  'too-long': 'too long even after trimming',
  error: 'the model call failed',
};

export function median(nums) {
  const v = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

export function newRun({ source, cut, settings, modelStatus, chromeMajor, now = Date.now() }) {
  const endReasons = Object.fromEntries(END_REASONS.map((r) => [r, 0]));
  for (const b of cut.bursts) endReasons[b.endReason]++;
  return {
    v: 1,
    source,
    state: 'running', // 'running' | 'done' | 'stopped'
    stopReason: '',
    startedAt: now,
    endedAt: null,
    settings: { ...RUN_DEFAULTS, ...settings },
    modelStatus,
    chromeMajor,
    cut: {
      linesIn: cut.linesIn,
      linesUsed: cut.linesUsed,
      skipped: cut.skipped,
      skippedBy: { ...cut.skippedBy },
      burstCount: cut.bursts.length,
      endReasons,
    },
    bursts: [],
    episodes: [],
  };
}

/**
 * Records a successful answer: a new episode gets the next id, an existing one
 * gets its last active time, sites and last note updated. Returns the episode.
 */
export function applyAnswer(episodes, burst, answer) {
  let ep;
  if (answer.episode === 0) {
    const id = episodes.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    ep = { id, title: answer.title, firstT: burst.startT, lastT: burst.endT, siteCounts: {}, sites: [], lastNote: '', bursts: [] };
    episodes.push(ep);
  } else {
    ep = episodes.find((e) => e.id === answer.episode);
    if (!ep) throw new Error('unknown episode'); // parseAnswer has already ruled this out
  }
  ep.firstT = Math.min(ep.firstT, burst.startT);
  ep.lastT = Math.max(ep.lastT, burst.endT);
  ep.lastNote = answer.note;
  ep.bursts.push(burst.index);
  for (const e of burst.events) {
    const h = hostOf(e.url);
    if (h) ep.siteCounts[h] = (ep.siteCounts[h] || 0) + 1;
  }
  ep.sites = Object.entries(ep.siteCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([h]) => h);
  return ep;
}

export function markCounts(run) {
  const counts = Object.fromEntries(MARKS.map((m) => [m.id, 0]));
  let marked = 0;
  for (const b of run?.bursts || []) {
    if (b.ok && b.mark && b.mark in counts) {
      counts[b.mark]++;
      marked++;
    }
  }
  const assigned = (run?.bursts || []).filter((b) => b.ok).length;
  return { counts, marked, unmarked: assigned - marked, right: counts.right };
}

/** Numbers shown in the summary strip and copied in the summary. */
export function runStats(run) {
  const done = run.bursts;
  const ok = done.filter((b) => b.ok);
  const failed = done.filter((b) => !b.ok);
  const failures = {};
  for (const b of failed) failures[b.code] = (failures[b.code] || 0) + 1;
  const ms = done.map((b) => b.ms).filter(Number.isFinite);
  const createMs = done.map((b) => b.createMs).filter(Number.isFinite);
  const tokens = done.map((b) => b.tokens).filter(Number.isFinite);
  const quota = done.map((b) => b.quota).find(Number.isFinite) ?? null;
  return {
    done: done.length,
    total: run.cut.burstCount,
    assigned: ok.length,
    failed: failed.length,
    failures,
    episodes: run.episodes.length,
    trimmed: done.filter((b) => b.trimmed > 0).length,
    medianMs: median(ms),
    maxMs: ms.length ? Math.max(...ms) : null,
    medianCreateMs: median(createMs),
    medianTokens: median(tokens),
    maxTokens: tokens.length ? Math.max(...tokens) : null,
    quota,
    ...markCounts(run),
    ...twoStats(run),
  };
}

/** Two-call figures: how bursts were assigned, calls per burst and time per call kind. */
export function twoStats(run) {
  const done = run.bursts;
  const two = runOptions(run).note === 'two';
  const flat = (f) => done.flatMap((b) => [].concat(f(b) ?? []).filter(Number.isFinite));
  const callCount = two ? done.reduce((n, b) => n + (b.calls || 0), 0) : done.length;
  const describeMs = two ? flat((b) => b.callMs?.describe) : flat((b) => b.ms);
  const out = {
    two,
    byHow: { place: 0, link: 0, standing: 0, match: 0, new: 0 },
    linkAgreed: done.filter((b) => b.linkAgreed).length,
    callCount,
    callsPerBurst: done.length ? callCount / done.length : null,
    medianDescribeMs: median(describeMs),
    medianMatchMs: median(flat((b) => b.callMs?.match)),
    medianTaskMs: median(flat((b) => b.callMs?.task)),
    totalModelMs: two ? done.reduce((n, b) => n + (b.modelMs || 0), 0) : describeMs.reduce((n, x) => n + x, 0),
    matchCalls: flat((b) => b.callMs?.match).length,
    matchCallsIfStopped: done.reduce((n, b) => n + (b.stopAtFirstTrue || 0), 0),
    failedMatchCalls: done.reduce((n, b) => n + (b.candidates || []).filter((c) => c.error).length, 0),
    taskCalls: flat((b) => b.callMs?.task).length,
  };
  for (const b of done) if (b.how in out.byHow) out.byHow[b.how]++;
  return out;
}

const secs = (ms) => (ms == null ? '-' : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`);

/**
 * Plain text for sharing: counts, timings, token figures, mark totals, the cut
 * settings, the model status and the Chrome major version. No log text,
 * titles, notes, addresses or error messages.
 */
export function summaryText(run) {
  const s = runStats(run);
  const c = run.cut;
  const o = run.settings;
  const state =
    run.state === 'done' ? 'finished' : run.state === 'running' ? 'in progress' : `stopped early after ${s.done} of ${s.total} bursts`;
  const reasons = END_REASONS.map((r) => `${r} ${c.endReasons[r] ?? 0}`).join(', ');
  const fails = Object.keys(FAILURE_CODES)
    .filter((k) => s.failures[k])
    .map((k) => `${FAILURE_CODES[k]} ${s.failures[k]}`)
    .join(', ');
  const marks = MARKS.map((m) => `${m.label.toLowerCase()} ${s.counts[m.id]}`).join(', ');
  const lines = [
    'Note test summary',
    `Source: ${run.source === 'real' ? 'own log (snapshot)' : 'sample log'}`,
    `Run: ${state}`,
    `Model: ${run.modelStatus || 'unknown'}; Chrome ${run.chromeMajor ?? 'unknown'}`,
    `Lines: ${c.linesIn} in the log, ${c.linesUsed} used in bursts, ${c.skipped} skipped (background ${c.skippedBy.background}, stale ${c.skippedBy.stale}, thin at end ${c.skippedBy.trailing}${
      c.skippedBy.otherGroup != null ? `, held lines from another tab group ${c.skippedBy.otherGroup}` : ''
    }${c.skippedBy.empty != null ? `, empty bursts ${c.skippedBy.empty}` : ''
    })`,
    `Bursts: ${c.burstCount} (ended by: ${reasons})`,
    `Calls: ${s.done} made, ${s.assigned} assigned, ${s.failed} failed${fails ? ` (${fails})` : ''}`,
    `Episodes: ${s.episodes}`,
    `Call time: median ${secs(s.medianMs)}, longest ${secs(s.maxMs)}; session start median ${secs(s.medianCreateMs)}`,
    ...(s.two
      ? [
          `Assigned: same page as before ${s.byHow.place} (a followed link agreed in ${s.linkAgreed}), followed a link ${s.byHow.link}, model matched ${s.byHow.match}, new episode ${s.byHow.new}, standing episode ${s.byHow.standing}`,
          `Model calls: ${s.callCount} in all, ${s.callsPerBurst == null ? '-' : s.callsPerBurst.toFixed(1)} per burst (match ${s.matchCalls}, ${s.failedMatchCalls} failed; stopping at the first true would make ${s.matchCallsIfStopped}; task ${s.taskCalls})`,
          `Time per call: describe ${secs(s.medianDescribeMs)}, match ${secs(s.medianMatchMs)}, task ${secs(s.medianTaskMs)} (medians); total model time ${secs(s.totalModelMs)}`,
        ]
      : []),
    `Tokens per prompt: median ${s.medianTokens ?? '-'}, largest ${s.maxTokens ?? '-'}; input quota ${s.quota ?? '-'}; trimmed to fit ${s.trimmed}`,
    `Marks: ${marks}; ${s.unmarked} unmarked`,
    `Score: ${s.marked ? `${s.right} right of ${s.marked} marked` : 'nothing marked yet'}`,
    runOptions(run).note === 'two'
      ? `Options: cutting by ${CUT_LABELS[runOptions(run).cut]}, note step ${NOTE_LABELS.two}`
      : `Options: cutting by ${CUT_LABELS[runOptions(run).cut]}, note step ${NOTE_LABELS.one}, answer ${ANSWER_LABELS[runOptions(run).answer]}`,
    `Cut settings: idle ${o.idleMs / 1000} s, tab switch sticks after ${o.stickMs / 1000} s, late lines ${o.lateMs / 1000} s, line cap ${o.maxLines}${
      runOptions(run).cut === 'groups' ? ` (not counting tab switches; ${o.hardMaxLines} in all)` : ''
    }, carried lines dropped after ${o.staleMs / 60000} min${
      runOptions(run).cut === 'groups'
        ? `; tabs linked by a paste within ${o.clipLinkMs / 1000} s of a copy, or ${o.movesToLink} moves within ${o.moveWindowMs / 60000} min (a stay of ${o.moveStayMs / 1000} s or with activity)`
        : ''
    }`,
  ];
  return lines.join('\n');
}
