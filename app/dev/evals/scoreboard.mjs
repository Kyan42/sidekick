// One table for every recorded day, so a change can be read as before and after.
//
//   node app/dev/evals/scoreboard.mjs [--data=<dir>] [--save="what changed"] [--runs] [--check] [--diff=<runA>,<runB>]
//     --data   where the day-*.json, labels-*.json and run-*.json files are
//              (default: capture-test/private/evals, which is never committed)
//     --save   also append this scoreboard, with the note, to <data>/scoreboard-history.jsonl
//     --runs   list every group of saved real-model runs, each followed by its runs,
//              not just the newest three groups; --runs=<prefix> lists the runs whose
//              name starts with it, grouped the same way
//     --leave=<ms>  also score the day's log cut again with this leaveMs (rows "re-cut")
//     --diff=<runA>,<runB>  instead of the table: for each day with both runs, the
//              labelled bursts the two filed differently (their labelled episode-mates
//              differ), with each burst's B3 F in A and B
//     --check  instead of the table: compare the rows that need no model ("rules, no",
//              "rules, oracle") with the last saved scoreboard that has the day. Exits 1
//              when "wrong group" or core wrong rose, or B3 F or core B3 F fell (a figure
//              an older saved line lacks is skipped, and said so). With --save too, the
//              check is made before the new line is appended.
//
// For each day it prints counts only (no page titles):
//   grouping, against the labels when the day has them
//     as stored      what Sidekick did on the day (the build of that day)
//     rules, no      the rules in the code now, every "same task?" question answered no
//     rules, oracle  the same, every question answered from the labels
//     model <name>   saved runs with Chrome's real model (run.html); they are
//                    not re-run here, so they show the rules of when they ran.
//                    Repeat runs form one row: the same settings, the same name stem
//                    (v3-a, v3-b ... are "v3") and, for runs saved since 2026-11-25,
//                    the same prompts fingerprint. The fingerprint covers prompts only,
//                    not the filing rules, so name runs of different rules apart. The row shows the median,
//                    "n" how many runs, and a "range" row below it the lowest and
//                    highest. Groups and runs are in the order they were saved,
//                    newest last (by savedAt, not by name). The settings
//                    are shown short, defaults left out: desc=model (notes written
//                    again), match=no, var=<note variant>, cut=60s (log cut again).
//   reminders, with the rules in the code now: raised, how the labels judge
//   them, and the returns to unfinished work that got none.
//
// "wrong group" counts bursts sitting in an episode whose main task is not
// theirs; "whole" is how much of each labelled task ended up together;
// "agree" is how much of what Sidekick put together the labels also put
// together; "b3" is the B-cubed F1 of the two, per burst and averaged (a burst
// not filed counts as alone). "core" leaves out tasks labelled detour or ongoing.
import { readFileSync, readdirSync, existsSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { replay, assignmentsFromRows as fromRows } from './replay-core.mjs';
import { score, assignmentsFromExport, labelledBursts, bcubedBursts } from './score.mjs';
import { nudgeReplay, judge } from './nudge-replay.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA = path.resolve(here, '..', '..', '..', 'capture-test', 'private', 'evals');
const HISTORY = 'scoreboard-history.jsonl';

const read = (f) => JSON.parse(readFileSync(f, 'utf8'));

/* ---------------------------------------------------------------- */
/* Runs: when, how, and which repeat runs belong together            */
/* ---------------------------------------------------------------- */

/** When a run was made, for "newest": saved, else started, else 0. */
export const runTime = (run) => run?.savedAt ?? run?.startedAt ?? 0;

/** Runs oldest first: by savedAt, else startedAt, then by name. */
export const sortRuns = (runs) => [...runs].sort((a, b) => runTime(a) - runTime(b) || String(a.name).localeCompare(String(b.name)));

/** A run's settings, short, defaults left out: "desc=model var=spec3-tidy cut=60s". */
export function settingsLabel(settings = {}) {
  const s = settings || {};
  const match = s.match ?? 'model';
  const parts = [];
  if ((s.describe ?? 'stored') !== 'stored') parts.push(`desc=${s.describe}`);
  if (match !== 'model') parts.push(`match=${match}`);
  if ((s.titles ?? (match === 'model' ? 'model' : 'stub')) !== (match === 'model' ? 'model' : 'stub')) parts.push(`titles=${s.titles}`);
  if (s.variant != null) parts.push(`var=${s.variant}`);
  const recut = s.recut ?? null;
  if (recut != null) {
    const ms = recut.leaveMs;
    if (typeof ms === 'number') parts.push(`cut=${ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`}`);
    else parts.push('cut=custom');
  }
  return parts.join(' ');
}

/** The name without a one-letter repeat suffix: "v3-b" -> "v3", "h-newcut-a" -> "h-newcut". */
export const nameStem = (name) => String(name).replace(/-[a-z]$/, '');

/**
 * Repeat runs share this: the settings, the name stem, and the prompts
 * fingerprint when the run has one. The name always counts because the
 * fingerprint covers the prompts only, not the filing rules: two runs of the
 * same prompts under different rules must be named apart to stay apart.
 */
export function groupKey(run) {
  const code = run?.code?.prompts;
  return `${settingsLabel(run?.settings)}|name:${nameStem(run?.name)}${code ? `|code:${code}` : ''}`;
}

/** What a group is called: the names' shared start ("v3-a", "v3-b" -> "v3"), else the names. */
export function sharedName(names) {
  if (names.length === 1) return String(names[0]);
  let p = String(names[0]);
  for (const n of names.slice(1)) while (!String(n).startsWith(p)) p = p.slice(0, -1);
  if (!names.every((n) => String(n) === p || /[-_.]/.test(String(n)[p.length] ?? '') || /[-_.]$/.test(p))) p = p.replace(/[^-_.]*$/, ''); // whole words only
  p = p.replace(/[-_.]+$/, '');
  if (p) return p;
  const all = names.join('/'); // runs with one fingerprint but unrelated names
  return all.length <= 24 ? all : `${names[0]}/...`;
}

/** Runs in groups of repeats: [{ key, name, label, newest, runs }], oldest group first, runs oldest first. */
export function groupRuns(runs) {
  const groups = new Map();
  for (const run of sortRuns(runs)) {
    const key = groupKey(run);
    if (!groups.has(key)) groups.set(key, { key, label: settingsLabel(run.settings), runs: [] });
    groups.get(key).runs.push(run);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, name: sharedName(g.runs.map((r) => r.name)), newest: Math.max(...g.runs.map(runTime)) }))
    .sort((a, b) => a.newest - b.newest || a.name.localeCompare(b.name));
}

/** Which runs to score: those named with the prefix (all of them), or with `all`, else the newest three groups. */
export function pickRuns(runs, { all = false, prefix = null, groups = 3 } = {}) {
  let rs = runs.filter((r) => r.finished !== false);
  if (prefix != null) return sortRuns(rs.filter((r) => String(r.name).startsWith(prefix)));
  if (all) return sortRuns(rs);
  const keep = new Set(groupRuns(rs).slice(-groups).map((g) => g.key));
  return sortRuns(rs.filter((r) => keep.has(groupKey(r))));
}

/* ---------------------------------------------------------------- */
/* Scoring                                                           */
/* ---------------------------------------------------------------- */

/** The figures of one grouping against the labels. */
export function groupingLine(assignments, labels, seqs, episodes) {
  const r = score({ assignments, labels, seqs });
  const c = r.withoutSideTasks;
  return {
    episodes,
    wrong: r.misplaced,
    whole: r.pairs.owner.pct,
    agree: r.pairs.sidekick.pct,
    b3: r.b3.f1,
    coreWrong: c.misplaced,
    coreWhole: c.pairs.owner.pct,
    coreAgree: c.pairs.sidekick.pct,
    coreB3: c.b3.f1,
  };
}

export async function scoreDay({ day, labels = null, runs = [], recut = null }) {
  const assignmentsFromRows = (rows) => fromRows(rows, day);
  const seqs = (day.bursts || []).map((b) => b.seq);
  const out = { bursts: seqs.length, labelled: !!labels, grouping: [], reminders: null };
  const storedEpisodes = (day.episodes || []).length;
  if (labels) {
    out.tasks = (labels.tasks || []).length;
    out.grouping.push({ name: 'as stored', ...groupingLine(assignmentsFromExport(day), labels, seqs, storedEpisodes) });
    for (const match of ['no', 'oracle']) {
      const r = await replay(day, { match, labels });
      out.grouping.push({ name: `rules, ${match}`, ...groupingLine(assignmentsFromRows(r.rows), labels, seqs, r.episodes.length), merges: (r.merges || []).length });
    }
    if (recut) {
      for (const match of ['no', 'oracle']) {
        const r = await replay(day, { match, labels, recut });
        out.grouping.push({ name: `re-cut, ${match}`, ...groupingLine(assignmentsFromRows(r.rows), labels, seqs, r.episodes.length), merges: (r.merges || []).length, bursts: r.rows.length });
      }
    }
    const nameOf = new Map(groupRuns(runs).map((g) => [g.key, g.name]));
    for (const run of sortRuns(runs)) {
      out.grouping.push({
        name: `model ${run.name}`,
        ...groupingLine(assignmentsFromRows(run.bursts || []), labels, seqs, (run.episodes || []).length),
        saved: true,
        merges: (run.merges || []).length,
        ...(run.settings?.recut ? { bursts: (run.bursts || []).length } : {}),
        run: run.name,
        at: runTime(run),
        label: settingsLabel(run.settings),
        group: groupKey(run),
        groupName: nameOf.get(groupKey(run)),
      });
    }
  } else {
    const r = await replay(day, { match: 'no' });
    out.grouping.push({ name: 'as stored', episodes: storedEpisodes });
    out.grouping.push({ name: 'rules, no', episodes: r.episodes.length, merges: (r.merges || []).length });
  }
  const nr = await nudgeReplay(day, {});
  const rem = { raised: nr.raised.length };
  if (labels) {
    const j = judge(nr, day, labels);
    rem.verdicts = j.verdicts.reduce((a, v) => ((a[v.verdict] = (a[v.verdict] || 0) + 1), a), {});
    rem.expected = j.expected.length;
    rem.expectedMet = j.expected.filter((e) => e.met).length;
  }
  out.reminders = rem;
  return out;
}

/* ---------------------------------------------------------------- */
/* Printing                                                          */
/* ---------------------------------------------------------------- */

export const METRICS = ['episodes', 'wrong', 'whole', 'agree', 'b3', 'coreWrong', 'coreWhole', 'coreAgree', 'coreB3'];

export function median(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** One row for a group of saved runs: the median of each figure, and { min, max } of each. */
export function summarise(rows) {
  const out = { n: rows.length, range: {} };
  for (const k of METRICS) {
    const v = rows.map((r) => r[k]).filter((x) => x != null);
    out[k] = median(v);
    out.range[k] = v.length ? { min: Math.min(...v), max: Math.max(...v) } : null;
  }
  return out;
}

const KIND = { episodes: 'count', wrong: 'count', coreWrong: 'count', whole: 'pct', agree: 'pct', coreWhole: 'pct', coreAgree: 'pct', b3: 'b3', coreB3: 'b3' };
const WIDTH = { episodes: 8, wrong: 11, whole: 5, agree: 5, b3: 9, coreWrong: 11, coreWhole: 5, coreAgree: 5, coreB3: 9 };
const HEAD = { episodes: 'episodes', wrong: 'wrong group', whole: 'whole', agree: 'agree', b3: 'b3', coreWrong: 'core: wrong', coreWhole: 'whole', coreAgree: 'agree', coreB3: 'b3' };
const fmtCount = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const fmtValue = (k, v) => (v == null ? '-' : KIND[k] === 'pct' ? `${Math.round(v)}%` : KIND[k] === 'b3' ? v.toFixed(1) : fmtCount(v));
const fmtRange = (k, r) => {
  if (!r) return '-';
  const f = (x) => (KIND[k] === 'pct' ? String(Math.round(x)) : KIND[k] === 'b3' ? x.toFixed(1) : fmtCount(x));
  return f(r.min) === f(r.max) ? f(r.min) : `${f(r.min)}-${f(r.max)}`;
};
const span = (vals) => {
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return lo === hi ? String(lo) : `${lo}-${hi}`;
};

const COLS_ALL = ['episodes', 'wrong', 'whole', 'agree', 'b3'];
const COLS_CORE = ['coreWrong', 'coreWhole', 'coreAgree', 'coreB3'];

/** One aligned table line: the name, n, the figures for all tasks, then for the core ones. */
function tableRow(nameW, name, n, cells, tail = '') {
  const c = (ks) => ks.map((k) => cells(k).padStart(WIDTH[k])).join('  ');
  return `  ${name.padEnd(nameW)}${String(n ?? '').padStart(2)}  ${c(COLS_ALL)} | ${c(COLS_CORE)}${tail}`;
}

const extras = (g) => `${g.merges ? `   (${g.merges} merged by look-back)` : ''}${g.bursts ? `   (${g.bursts} bursts)` : ''}`;

/** `all`: every group followed by its runs (with --runs); otherwise one row per group. */
export function printDay(name, d, { all = false } = {}) {
  const lines = [`${name}: ${d.bursts} bursts${d.labelled ? `, ${d.tasks} labelled tasks` : ', not labelled'}`];
  if (!d.labelled) {
    for (const g of d.grouping) lines.push(`  ${g.name.padEnd(18)}${String(g.episodes).padStart(6)} episodes${g.merges ? `   (${g.merges} merged by look-back)` : ''}`);
  } else {
    const fixed = d.grouping.filter((g) => !g.saved);
    const groups = [];
    for (const g of d.grouping.filter((x) => x.saved)) {
      let grp = groups.find((x) => x.key === g.group);
      if (!grp) groups.push((grp = { key: g.group, name: g.groupName ?? g.run, label: g.label, rows: [] }));
      grp.rows.push(g);
    }
    groups.sort((x, y) => Math.max(...x.rows.map((r) => r.at || 0)) - Math.max(...y.rows.map((r) => r.at || 0))); // newest last, as groupRuns
    const names = [...fixed.map((g) => g.name), ...groups.map((g) => `model ${g.name}`), ...(all ? groups.flatMap((g) => (g.rows.length > 1 ? g.rows.map((r) => `  ${r.run}`) : [])) : [])];
    const W = Math.max(18, ...names.map((s) => s.length + 2));
    lines.push(tableRow(W, 'grouping', 'n', (k) => HEAD[k]));
    for (const g of fixed) lines.push(tableRow(W, g.name, '', (k) => fmtValue(k, g[k]), extras(g)));
    for (const grp of groups) {
      const s = summarise(grp.rows);
      const merges = grp.rows.map((r) => r.merges || 0);
      const bursts = grp.rows.filter((r) => r.bursts).map((r) => r.bursts);
      const tail = `${grp.label ? `   ${grp.label}` : ''}${merges.some(Boolean) ? `   (${span(merges)} merged by look-back)` : ''}${bursts.length ? `   (${span(bursts)} bursts)` : ''}`;
      lines.push(tableRow(W, `model ${grp.name}`, s.n, (k) => fmtValue(k, s[k]), tail));
      if (s.n > 1) lines.push(tableRow(W, '  range', '', (k) => fmtRange(k, s.range[k])));
      if (all && s.n > 1) for (const r of grp.rows) lines.push(tableRow(W, `  ${r.run}`, '', (k) => fmtValue(k, r[k]), extras(r)));
    }
  }
  const r = d.reminders;
  let rem = `  reminders (rules now): ${r.raised} raised`;
  if (r.verdicts) rem += `${r.raised ? ` (${Object.entries(r.verdicts).map(([k, n]) => `${k.toLowerCase()} ${n}`).join(', ')})` : ''}; returns to unfinished work that should get one: ${r.expectedMet} of ${r.expected} got one`;
  lines.push(rem);
  return lines.join('\n');
}

/* ---------------------------------------------------------------- */
/* --diff: the bursts two runs filed differently                     */
/* ---------------------------------------------------------------- */

/** Labelled bursts with their episode in a run: [{ seq, task, episode }]. */
function runBursts(run, day, labels) {
  return labelledBursts({ assignments: fromRows(run.bursts || [], day), labels }).map(({ seq, task, episode }) => ({ seq, task, episode }));
}

/** Each labelled burst's labelled episode-mates (itself included; a burst not filed is alone), as a sorted key. */
function mateKeys(rows) {
  const byEp = new Map();
  for (const r of rows) if (r.episode != null) byEp.set(r.episode, [...(byEp.get(r.episode) || []), r.seq]);
  return new Map(rows.map((r) => [r.seq, (r.episode == null ? [r.seq] : byEp.get(r.episode)).slice().sort((a, b) => a - b).join(',')]));
}

/**
 * The labelled bursts runs A and B filed differently: those whose labelled
 * episode-mates differ. Returns { labelled, bursts: [{ seq, task, a, b, fA, fB, better }],
 * b3A, b3B } with F in percent (one decimal) and better 'A' | 'B' | 'same'.
 */
export function diffRuns({ day, labels, a, b }) {
  const rowsA = runBursts(a, day, labels);
  const rowsB = runBursts(b, day, labels);
  const matesA = mateKeys(rowsA);
  const matesB = mateKeys(rowsB);
  const fA = new Map(bcubedBursts(rowsA).map((x) => [x.seq, x.f]));
  const fB = new Map(bcubedBursts(rowsB).map((x) => [x.seq, x.f]));
  const epB = new Map(rowsB.map((r) => [r.seq, r.episode]));
  const r1 = (x) => Math.round(1000 * x) / 10;
  const bursts = [];
  for (const r of rowsA) {
    if (matesA.get(r.seq) === matesB.get(r.seq)) continue;
    const fa = r1(fA.get(r.seq));
    const fb = r1(fB.get(r.seq));
    bursts.push({ seq: r.seq, task: r.task, a: r.episode, b: epB.get(r.seq) ?? null, fA: fa, fB: fb, better: fa > fb ? 'A' : fb > fa ? 'B' : 'same' });
  }
  bursts.sort((x, y) => x.seq - y.seq);
  const seqs = (day.bursts || []).map((x) => x.seq);
  return {
    labelled: rowsA.length,
    bursts,
    b3A: score({ assignments: fromRows(a.bursts || [], day), labels, seqs }).b3.f1,
    b3B: score({ assignments: fromRows(b.bursts || [], day), labels, seqs }).b3.f1,
  };
}

export function printDiff(dayName, nameA, nameB, d) {
  const lines = [`${dayName}: A = ${nameA}, B = ${nameB}`];
  if (d.bursts.length) lines.push('  burst  task        ep A     ep B    F A    F B  better');
  const ep = (e) => (e == null ? 'not filed' : String(e));
  for (const x of d.bursts) {
    lines.push(`  ${String(x.seq).padStart(5)}  ${String(x.task).padEnd(8)}  ${ep(x.a).padStart(7)}  ${ep(x.b).padStart(7)}  ${x.fA.toFixed(1).padStart(5)}  ${x.fB.toFixed(1).padStart(5)}  ${x.better}`);
  }
  const wins = (s) => d.bursts.filter((x) => x.better === s).length;
  lines.push(`  ${d.bursts.length} of ${d.labelled} labelled bursts filed differently (A better ${wins('A')}, B better ${wins('B')}, same F ${wins('same')}); B3 F: A ${d.b3A?.toFixed(1) ?? '-'}, B ${d.b3B?.toFixed(1) ?? '-'}`);
  return lines.join('\n');
}

/* ---------------------------------------------------------------- */
/* --check: the rows without the model against the last saved board  */
/* ---------------------------------------------------------------- */

export const CHECK_ROWS = ['rules, no', 'rules, oracle'];
const LOWER_BETTER = new Set(['wrong', 'coreWrong']);
const HIGHER_BETTER = new Set(['whole', 'agree', 'b3', 'coreWhole', 'coreAgree', 'coreB3']);
const CHECKED = new Set(['wrong', 'coreWrong', 'b3', 'coreB3']); // a worse value here fails the check
const CHECK_FIELDS = [...METRICS, 'merges'];

/** The history file's entries, skipping blank or broken lines. */
export function parseHistory(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && typeof e === 'object' && e.board) out.push(e);
    } catch {}
  }
  return out;
}

/**
 * Compares `board` (day -> scoreDay result) with the last history entry holding each labelled day.
 * Returns { failed, baselines, lines }: failed when a checked figure got worse.
 */
export function checkBoard(board, history) {
  const lines = [];
  let failed = 0;
  let baselines = 0;
  for (const [day, d] of Object.entries(board)) {
    if (!d.labelled) continue;
    const base = [...history].reverse().find((e) => e.board?.[day]?.labelled);
    if (!base) {
      lines.push(`${day}: no saved scoreboard has this day; nothing to compare`);
      continue;
    }
    baselines++;
    lines.push(`${day} (against the scoreboard saved ${base.at ?? 'at an unknown time'})`);
    for (const rowName of CHECK_ROWS) {
      const now = d.grouping.find((g) => g.name === rowName);
      const was = base.board[day].grouping?.find((g) => g.name === rowName);
      if (!now) continue;
      if (!was) {
        lines.push(`  ${rowName.padEnd(14)} not in the saved scoreboard`);
        continue;
      }
      const changes = [];
      const missing = [...CHECKED].filter((k) => now[k] != null && was[k] == null);
      for (const k of CHECK_FIELDS) {
        if (now[k] == null || was[k] == null || now[k] === was[k]) continue;
        const better = LOWER_BETTER.has(k) ? now[k] < was[k] : HIGHER_BETTER.has(k) ? now[k] > was[k] : null;
        const fail = better === false && CHECKED.has(k);
        if (fail) failed++;
        changes.push(`${k} ${was[k]} -> ${now[k]}${better == null ? '' : better ? ' (better)' : fail ? ' (WORSE)' : ' (worse)'}`);
      }
      lines.push(`  ${rowName.padEnd(14)} ${changes.length ? changes.join('; ') : 'no change'}${missing.length ? `   (not checked, not in the saved line: ${missing.join(', ')}; --save once to guard them)` : ''}`);
    }
  }
  if (!baselines) lines.push(`check: no saved scoreboard to compare with (save one with --save="..."); nothing checked`);
  else if (failed) lines.push(`check: FAILED, ${failed} checked ${failed === 1 ? 'figure' : 'figures'} got worse (wrong group, core wrong, b3, core b3)`);
  else lines.push('check: passed, no checked figure got worse');
  return { failed: failed > 0, baselines, lines };
}

/* ---------------------------------------------------------------- */
/* The command                                                       */
/* ---------------------------------------------------------------- */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')).map(([k, ...v]) => [k, v.length ? v.join('=') : true]));
  const dir = typeof flags.data === 'string' ? path.resolve(flags.data) : DEFAULT_DATA;
  if (!existsSync(dir)) {
    console.error(`no such folder: ${dir}`);
    process.exit(2);
  }
  const files = readdirSync(dir);
  const days = files.filter((f) => /^day-.*\.json$/.test(f)).map((f) => f.replace(/\.json$/, '')).sort();
  const runsOf = (name) => files.filter((f) => f.startsWith(`run-${name}-`) && f.endsWith('.json')).map((f) => read(path.join(dir, f)));
  const labelsOf = (name) => {
    const f = path.join(dir, `labels-${name}.json`);
    return existsSync(f) ? read(f) : null;
  };

  if (flags.diff != null) {
    const [nameA, nameB] = typeof flags.diff === 'string' ? flags.diff.split(',') : [];
    if (!nameA || !nameB) {
      console.error('usage: --diff=<runA>,<runB> (run names)');
      process.exit(2);
    }
    let shown = 0;
    for (const name of days) {
      const labels = labelsOf(name);
      if (!labels) continue;
      const runs = runsOf(name);
      const a = runs.find((r) => r.name === nameA && r.finished !== false);
      const b = runs.find((r) => r.name === nameB && r.finished !== false);
      if (!a || !b) continue;
      const day = read(path.join(dir, `${name}.json`));
      console.log(printDiff(name, nameA, nameB, diffRuns({ day, labels, a, b })));
      console.log('');
      shown++;
    }
    if (!shown) console.log(`no labelled day has both runs ${nameA} and ${nameB}`);
    process.exit(0);
  }

  const board = {};
  for (const name of days) {
    const day = read(path.join(dir, `${name}.json`));
    const labels = labelsOf(name);
    const runs = pickRuns(runsOf(name), { all: flags.runs === true, prefix: typeof flags.runs === 'string' ? flags.runs : null });
    board[name] = await scoreDay({ day, labels, runs, recut: flags.leave != null ? { leaveMs: Number(flags.leave) } : null });
    if (!flags.check) {
      console.log(printDay(name, board[name], { all: !!flags.runs }));
      console.log('');
    }
  }
  let failed = false;
  if (flags.check) {
    const hf = path.join(dir, HISTORY);
    const result = checkBoard(board, existsSync(hf) ? parseHistory(readFileSync(hf, 'utf8')) : []);
    console.log(result.lines.join('\n'));
    failed = result.failed;
  }
  if (typeof flags.save === 'string') {
    appendFileSync(path.join(dir, HISTORY), `${JSON.stringify({ at: new Date().toISOString(), note: flags.save, board })}\n`);
    console.log(`saved to ${HISTORY}: "${flags.save}"`);
  }
  if (failed) process.exit(1);
}
