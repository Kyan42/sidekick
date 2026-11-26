// Scores Sidekick's grouping of bursts into episodes against the owner's labels.
//   node app/dev/evals/score.mjs <day.json> <labels.json> [--json]
// Another script can import score() to grade a replayed run:
//   score({ assignments, labels })  where assignments maps an activity-event id
//   (or a burst seq) to the Sidekick episode id it was filed into (null: not filed).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SIDE = new Set(['detour', 'ongoing']); // tasks where a split is harmless or expected
const VERDICTS = new Set(['right', 'partly', 'wrong']);

const pairs = (n) => (n * (n - 1)) / 2;
const pct = (num, den) => (den ? Math.round((1000 * num) / den) / 10 : null);

/** Assignments as a Map with string keys. */
function toMap(assignments) {
  const m = new Map();
  const entries = assignments instanceof Map ? assignments.entries() : Object.entries(assignments || {});
  for (const [k, v] of entries) m.set(String(k), v ?? null);
  return m;
}

/**
 * Which Sidekick episode a labelled burst ended up in. Its activity ids vote
 * (so labels still map when bursts are cut differently); the seq is the fallback.
 * Returns { episode: id|null, how: 'activity'|'seq'|'none', ambiguous }.
 */
export function resolveBurst(seq, activityIds, map) {
  const votes = new Map();
  let seen = 0;
  for (const id of activityIds || []) {
    const k = String(id);
    if (!map.has(k)) continue;
    seen++;
    const ep = map.get(k);
    if (ep == null) continue;
    votes.set(String(ep), (votes.get(String(ep)) || 0) + 1);
  }
  if (seen) {
    if (!votes.size) return { episode: null, how: 'activity', ambiguous: false };
    let best = null;
    for (const [ep, n] of votes) if (best == null || n > votes.get(best)) best = ep;
    return { episode: best, how: 'activity', ambiguous: votes.size > 1 };
  }
  if (map.has(String(seq))) {
    const ep = map.get(String(seq));
    return { episode: ep == null ? null : String(ep), how: 'seq', ambiguous: false };
  }
  return { episode: null, how: 'none', ambiguous: false };
}

const round1 = (x) => (x == null ? null : Math.round(1000 * x) / 10);

/**
 * B-cubed, per labelled burst { seq, task, episode }: precision is the share of
 * its episode-mates (itself included) that carry its task; recall the share of
 * its task's bursts that sit in its episode; f their harmonic mean. A burst
 * not filed (episode null) is alone. Fractions 0..1, in the order given.
 */
export function bcubedBursts(rows) {
  const epSize = new Map();
  const cell = new Map(); // episode \u0000 task -> count
  const taskSize = new Map();
  const key = (ep, task) => `${ep}\u0000${task}`;
  for (const r of rows) {
    taskSize.set(r.task, (taskSize.get(r.task) || 0) + 1);
    if (r.episode == null) continue;
    epSize.set(r.episode, (epSize.get(r.episode) || 0) + 1);
    cell.set(key(r.episode, r.task), (cell.get(key(r.episode, r.task)) || 0) + 1);
  }
  return rows.map((r) => {
    const mates = r.episode == null ? 1 : epSize.get(r.episode);
    const same = r.episode == null ? 1 : cell.get(key(r.episode, r.task));
    const p = same / mates;
    const rc = same / taskSize.get(r.task);
    return { seq: r.seq, task: r.task, episode: r.episode, p, r: rc, f: (2 * p * rc) / (p + rc) };
  });
}

/** B-cubed over rows, averaged over bursts, in percent with one decimal: { precision, recall, f1 }. */
export function bcubed(rows) {
  const per = bcubedBursts(rows);
  if (!per.length) return { precision: null, recall: null, f1: null };
  const p = per.reduce((a, x) => a + x.p, 0) / per.length;
  const r = per.reduce((a, x) => a + x.r, 0) / per.length;
  return { precision: round1(p), recall: round1(r), f1: round1(p + r ? (2 * p * r) / (p + r) : 0) };
}

/** Grouping figures for a set of rows { seq, task, episode } (episode null = not filed). */
function grouping(rows, taskInfo) {
  const byEp = new Map(); // episode -> Map(task -> count)
  const byTask = new Map(); // task -> { episodes: Map(ep -> count), unfiled }
  for (const r of rows) {
    if (!byTask.has(r.task)) byTask.set(r.task, { episodes: new Map(), unfiled: 0 });
    const t = byTask.get(r.task);
    if (r.episode == null) {
      t.unfiled++;
      continue;
    }
    t.episodes.set(r.episode, (t.episodes.get(r.episode) || 0) + 1);
    if (!byEp.has(r.episode)) byEp.set(r.episode, new Map());
    const cell = byEp.get(r.episode);
    cell.set(r.task, (cell.get(r.task) || 0) + 1);
  }
  const name = (task) => taskInfo.get(task)?.name ?? String(task);
  const status = (task) => taskInfo.get(task)?.status ?? null;

  let ownerPairs = 0;
  for (const t of byTask.values()) {
    const n = t.unfiled + [...t.episodes.values()].reduce((a, b) => a + b, 0);
    ownerPairs += pairs(n);
  }
  let sidekickPairs = 0;
  let together = 0;
  let misplaced = 0;
  const merged = [];
  for (const [ep, cell] of byEp) {
    const counts = [...cell.values()];
    const size = counts.reduce((a, b) => a + b, 0);
    sidekickPairs += pairs(size);
    for (const n of counts) together += pairs(n);
    const top = Math.max(...counts);
    misplaced += size - top; // ties do not matter: only the size of the largest share counts
    if (cell.size > 1) {
      const tasks = [...cell].map(([task, count]) => ({ task, name: name(task), status: status(task), count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      merged.push({ episode: ep, size, misplaced: size - top, tasks });
    }
  }
  merged.sort((a, b) => b.size - a.size || String(a.episode).localeCompare(String(b.episode)));
  const split = [];
  const unfiled = [];
  for (const [task, t] of byTask) {
    if (t.episodes.size > 1) {
      split.push({
        task, name: name(task), status: status(task),
        episodes: [...t.episodes].map(([episode, count]) => ({ episode, count })).sort((a, b) => b.count - a.count),
        unfiled: t.unfiled,
      });
    }
    if (t.unfiled) unfiled.push({ task, name: name(task), count: t.unfiled });
  }
  split.sort((a, b) => b.episodes.length - a.episodes.length || a.name.localeCompare(b.name));
  return {
    bursts: rows.length,
    merged,
    misplaced,
    split,
    unfiled,
    pairs: {
      // Of the pairs the owner put in one task, how many Sidekick also put in one episode.
      owner: { total: ownerPairs, together, pct: pct(together, ownerPairs) },
      // Of the pairs Sidekick put in one episode, how many the owner also put in one task.
      sidekick: { total: sidekickPairs, agreed: together, pct: pct(together, sidekickPairs) },
    },
    // B-cubed precision, recall and F1 over the labelled bursts (not filed = alone).
    b3: bcubed(rows),
  };
}

/**
 * Every labelled burst (one with a task) and the episode it ended up in:
 * [{ seq, task, episode, how, ambiguous }], in the labels' order.
 */
export function labelledBursts({ assignments, labels }) {
  const map = toMap(assignments);
  const out = [];
  for (const [seq, l] of Object.entries(labels?.bursts || {})) {
    if (!l || l.task == null) continue;
    const r = resolveBurst(seq, l.activityIds, map);
    out.push({ seq: Number(seq), task: l.task, episode: r.episode, how: r.how, ambiguous: r.ambiguous });
  }
  return out;
}

/**
 * @param {{ assignments: Map|object, labels: object, seqs?: number[] }} input
 *   seqs: every burst seq of the run, to count the unlabelled ones (optional).
 */
export function score({ assignments, labels, seqs = null }) {
  const map = toMap(assignments);
  const taskInfo = new Map((labels?.tasks || []).map((t) => [t.id, { name: t.name, status: t.status ?? null }]));
  const rows = [];
  const verdicts = { right: 0, partly: 0, wrong: 0, none: 0 };
  let ambiguous = 0;
  let unresolved = 0;
  const entries = Object.entries(labels?.bursts || {});
  let verdictsWithoutTask = 0; // a verdict on a burst with no task: not counted below
  for (const [seq, l] of entries) {
    if (!l || l.task == null) {
      if (l && VERDICTS.has(l.verdict)) verdictsWithoutTask++;
      continue;
    }
    if (VERDICTS.has(l.verdict)) verdicts[l.verdict]++;
    else verdicts.none++;
  }
  for (const r of labelledBursts({ assignments: map, labels })) {
    if (r.ambiguous) ambiguous++;
    if (r.how === 'none') unresolved++;
    rows.push({ seq: r.seq, task: r.task, episode: r.episode });
  }
  const labelledSeqs = new Set(rows.map((r) => String(r.seq)));
  const unlabelled = seqs ? seqs.filter((s) => !labelledSeqs.has(String(s))).length : entries.filter(([, l]) => !l || l.task == null).length;

  const all = grouping(rows, taskInfo);
  const sideRows = rows.filter((r) => SIDE.has(taskInfo.get(r.task)?.status));
  const coreRows = rows.filter((r) => !SIDE.has(taskInfo.get(r.task)?.status));
  const side = [];
  for (const [task, info] of taskInfo) {
    if (!SIDE.has(info.status)) continue;
    const mine = sideRows.filter((r) => r.task === task);
    if (!mine.length) continue;
    const eps = new Map();
    let unf = 0;
    for (const r of mine) {
      if (r.episode == null) unf++;
      else eps.set(r.episode, (eps.get(r.episode) || 0) + 1);
    }
    side.push({ task, name: info.name, status: info.status, count: mine.length, episodes: [...eps].map(([episode, count]) => ({ episode, count })), unfiled: unf });
  }

  return {
    labelled: rows.length,
    unlabelled,
    ambiguous, // labelled bursts whose activity was filed into more than one episode (the majority was used)
    unresolved, // labelled bursts the assignments say nothing about (counted as not filed)
    ...all,
    withoutSideTasks: grouping(coreRows, taskInfo), // the same figures without detour and ongoing tasks
    sideTasks: side,
    verdicts,
    verdictsWithoutTask,
  };
}

/** The grouping stored in a debug export, as assignments. */
export function assignmentsFromExport(day) {
  const m = new Map();
  for (const b of day?.bursts || []) {
    const ep = b.ok && b.episodeId != null ? b.episodeId : null;
    m.set(String(b.seq), ep);
    for (const id of b.activityIds || []) m.set(String(id), ep);
  }
  return m;
}

/* ---------------------------------------------------------------- */
/* Printing                                                          */
/* ---------------------------------------------------------------- */

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const share = (num, den) => (den ? `${num} of ${den} (${pct(num, den)}%)` : `${num} of ${den} (n/a)`);

export function report(result, episodeTitles = new Map()) {
  const epName = (id) => {
    const t = episodeTitles.get(String(id));
    return t ? `episode ${id} "${t}"` : `episode ${id} (not in the export)`;
  };
  const out = [];
  const say = (s = '') => out.push(s);
  const r = result;
  say(`Labelled bursts: ${r.labelled}. Unlabelled (left out): ${r.unlabelled}.`);
  if (r.ambiguous) say(`${plural(r.ambiguous, 'labelled burst')} had activity filed into more than one episode; the majority episode was used.`);
  if (r.unresolved) say(`${plural(r.unresolved, 'labelled burst')} could not be matched to the run and count as not filed.`);
  const unf = r.unfiled.reduce((a, u) => a + u.count, 0);
  if (unf) say(`Not filed by Sidekick: ${plural(unf, 'burst')} (${r.unfiled.map((u) => `${u.name} ${u.count}`).join(', ')}). Each counts as alone.`);
  say();

  say(`MERGED: ${plural(r.merged.length, 'Sidekick episode')} ${r.merged.length === 1 ? 'holds' : 'hold'} more than one of your tasks.`);
  for (const m of r.merged) say(`  ${epName(m.episode)}: ${m.tasks.map((t) => `${t.name} ${t.count}`).join(', ')}`);
  say(`  ${plural(r.misplaced, 'burst')} ${r.misplaced === 1 ? 'sits' : 'sit'} in an episode whose main task is not ${r.misplaced === 1 ? 'its' : 'theirs'}.`);
  say();

  say(`SPLIT: ${r.split.length === 1 ? '1 of your tasks is' : `${r.split.length} of your tasks are`} spread over more than one Sidekick episode.`);
  for (const s of r.split) {
    const tag = s.status ? ` (${s.status})` : '';
    say(`  ${s.name}${tag}: ${s.episodes.map((e) => `${epName(e.episode)} ${e.count}`).join(', ')}${s.unfiled ? `, not filed ${s.unfiled}` : ''}`);
  }
  say();

  say('PAIR SCORES');
  say(`  Pairs you put in the same task that Sidekick also put together: ${share(r.pairs.owner.together, r.pairs.owner.total)}`);
  say(`  Pairs Sidekick put together that you agree belong together:    ${share(r.pairs.sidekick.agreed, r.pairs.sidekick.total)}`);
  say();

  const w = r.withoutSideTasks;
  say(`WITHOUT DETOUR AND ONGOING TASKS (${plural(w.bursts, 'burst')})`);
  say(`  Merged episodes: ${w.merged.length}; bursts in someone else's episode: ${w.misplaced}; split tasks: ${w.split.length}.`);
  say(`  Pairs you put together that Sidekick also did: ${share(w.pairs.owner.together, w.pairs.owner.total)}`);
  say(`  Pairs Sidekick put together that you agree with: ${share(w.pairs.sidekick.agreed, w.pairs.sidekick.total)}`);
  if (r.sideTasks.length) {
    say('  Detour and ongoing tasks (splitting these is harmless):');
    for (const s of r.sideTasks) {
      const where = [...s.episodes.map((e) => `${epName(e.episode)} ${e.count}`), ...(s.unfiled ? [`not filed ${s.unfiled}`] : [])].join(', ');
      say(`    ${s.name} (${s.status}), ${plural(s.count, 'burst')}: ${where}`);
    }
  } else {
    say('  No tasks are marked detour or ongoing.');
  }
  say();

  const v = r.verdicts;
  say(`NOTES (labelled bursts): right ${v.right}, partly ${v.partly}, wrong ${v.wrong}, no verdict ${v.none}.`);
  if (r.verdictsWithoutTask) say(`  ${plural(r.verdictsWithoutTask, 'verdict')} on bursts with no task ${r.verdictsWithoutTask === 1 ? 'is' : 'are'} left out.`);
  return out.join('\n');
}

function main(argv) {
  const args = argv.filter((a) => a !== '--json');
  if (args.length !== 2) {
    console.error('usage: node app/dev/evals/score.mjs <day.json> <labels.json> [--json]');
    process.exit(2);
  }
  const day = JSON.parse(readFileSync(args[0], 'utf8'));
  const labels = JSON.parse(readFileSync(args[1], 'utf8'));
  const result = score({ assignments: assignmentsFromExport(day), labels, seqs: (day.bursts || []).map((b) => b.seq) });
  if (argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const titles = new Map((day.episodes || []).map((e) => [String(e.id), e.title]));
  console.log(report(result, titles));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
