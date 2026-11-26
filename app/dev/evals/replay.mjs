// Replays a day's stored bursts through the filing rules as they are in the
// code now, without a model, and scores the result against hand labels. The
// replay itself is in replay-core.mjs (no Node imports, so the run page can use
// it with Chrome's real model: see run.js).
//
// The describe step returns the subject and note the real model wrote that day.
// The yes/no match call cannot be replayed without the model, so it answers
// "no" (--match=no, the default: every asked burst starts a new episode) or
// "yes" to the first candidate (--match=yes-top). The bursts decided by code
// are the same in both. With labels, --match=oracle answers each match call
// from the labels (yes when one task tops the episode's bursts so far and it is
// the burst's task): the score when every question the rules ask is answered
// correctly. It is not a ceiling for the model: an episode that is never
// offered as a candidate cannot be joined, and no wrong "yes" is simulated.
// Stored bursts whose log lines are all gone, or that have no stored note, are
// skipped and counted.
//
//   node app/dev/evals/replay.mjs <day.json> [labels.json] [--match=no|yes-top|oracle] [--list] [--table]
//     --table   also print the match-call table (needs labels)
//
// Scoring a run saved by run.html (the real on-device model in Chrome):
//   node app/dev/evals/replay.mjs <day.json> <labels.json> --run=<run.json> [--ignore-tasks=t6,t7] [--titles] [--list]
//   prints the scorer report for the run's grouping and the match-call table
//   (match-table.mjs): seq numbers and task ids only, unless --titles.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { replay } from './replay-core.mjs';
import { matchCallTable, printMatchTable } from './match-table.mjs';
import { score, report, assignmentsFromExport } from './score.mjs';

export { replay };

export function assignmentsFromReplay(rows) {
  const m = new Map();
  for (const r of rows) {
    m.set(String(r.seq), r.episode ?? null);
    for (const id of r.activityIds || []) m.set(String(id), r.episode ?? null);
  }
  return m;
}

const count = (list, key) => Object.entries(list.reduce((a, x) => ((a[key(x)] = (a[key(x)] || 0) + 1), a), {})).map(([k, n]) => `${k}:${n}`).join(' ');

function skippedLine(skipped) {
  const s = skipped || {};
  const n = (k) => (s[k] || []).length;
  return `Skipped: ${n('missingLines')} with no log lines left, ${n('noNote')} with no stored note; replayed with some lines missing: ${n('partialLines')}.`;
}

function listEpisodes(episodes, rows) {
  const hhmm = (t) => new Date(t).toLocaleTimeString('en-US', { hour12: false }).slice(0, 5);
  for (const ep of episodes) {
    const mine = rows.filter((r) => r.episode === ep.id);
    console.log(`\nEpisode ${ep.id}${ep.standing ? ` [standing ${ep.standing}]` : ''} "${ep.title}": ${mine.length} bursts (stored as ${count(mine, (r) => `ep${r.storedEpisode}`)})`);
    for (const r of mine) console.log(`   #${String(r.seq).padStart(2)} ${hhmm(r.startT)} ${String(r.how).padEnd(8)} | ${r.subject}`);
  }
}

function scoreRun(day, labels, runFile, flags) {
  const run = JSON.parse(readFileSync(runFile, 'utf8'));
  if (run.kind !== 'sidekick-replay-run') console.warn(`warning: ${runFile} does not look like a run file`);
  const stem = path.basename(String(flags._dayFile)).replace(/\.json$/, '');
  if (run.day && run.day !== stem) console.warn(`warning: the run is of day "${run.day}", the day file given is "${stem}"`);
  if (run.progress?.total != null && run.progress.total !== (day.bursts || []).length) console.warn(`warning: the run had ${run.progress.total} stored bursts, the day file has ${(day.bursts || []).length}`);
  const rows = run.bursts || [];
  const c = run.counts || {};
  const s = run.settings || {};
  console.log(`Run "${run.name}" of ${run.day}: ${run.state}${run.finished ? '' : ` (not finished${run.stopped ? `: ${run.stopped.reason}` : ''})`}; describe ${s.describe}, match ${s.match}, titles ${s.titles}.`);
  console.log(`Bursts ${run.progress?.done ?? '?'} of ${run.progress?.total ?? '?'} done, ${rows.length} replayed; ${run.episodes?.length ?? 0} episodes; how: ${count(rows, (r) => r.how)}.`);
  console.log(`Model calls: ${c.modelCalls} (${count((run.calls || []).filter((x) => !x.stub), (x) => x.kind)}), ${Math.round((c.modelMs || 0) / 1000)} s in the model; errors: ${c.errors}.`);
  console.log(skippedLine(run.skipped));
  if (flags.list) listEpisodes(run.episodes || [], rows);
  const seqs = (day.bursts || []).map((b) => b.seq);
  console.log('\n================ STORED RUN (what Sidekick did that day) ================');
  console.log(report(score({ assignments: assignmentsFromExport(day), labels, seqs }), new Map((day.episodes || []).map((e) => [String(e.id), e.title]))));
  console.log(`\n================ SAVED RUN "${run.name}" (match ${s.match}, describe ${s.describe}) ================`);
  console.log(report(score({ assignments: assignmentsFromReplay(rows), labels, seqs }), new Map((run.episodes || []).map((e) => [String(e.id), e.title]))));
  const table = matchCallTable(run, labels, { ignoreTasks: flags.ignoreTasks });
  const titles = flags.titles ? new Map((run.episodes || []).map((e) => [String(e.id), e.title])) : null;
  console.log(`\n${printMatchTable(table, { titles })}`);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')).map(([k, v]) => [k, v ?? true]));
  flags.ignoreTasks = typeof flags['ignore-tasks'] === 'string' ? flags['ignore-tasks'].split(',').map((x) => x.trim()).filter(Boolean) : [];
  flags._dayFile = files[0];
  if (!files.length || (flags.run && files.length < 2)) {
    console.error('usage: node app/dev/evals/replay.mjs <day.json> [labels.json] [--match=no|yes-top|oracle] [--list] [--table]');
    console.error('       node app/dev/evals/replay.mjs <day.json> <labels.json> --run=<run.json> [--ignore-tasks=t6,t7] [--titles] [--list]');
    process.exit(2);
  }
  const day = JSON.parse(readFileSync(files[0], 'utf8'));
  const labels = files[1] ? JSON.parse(readFileSync(files[1], 'utf8')) : null;
  if (flags.run) {
    scoreRun(day, labels, flags.run, flags);
  } else {
    const match = flags.match || 'no';
    if (!['no', 'yes-top', 'oracle'].includes(match)) {
      console.error('--match must be no, yes-top or oracle here (the real model runs in run.html)');
      process.exit(2);
    }
    const result = await replay(day, { match, labels });
    const { rows, episodes, asked } = result;
    const byCode = rows.filter((r) => ['place', 'link', 'standing'].includes(r.how)).length;
    console.log(`Replayed ${rows.length} bursts. Match calls answered: ${match}.`);
    console.log(skippedLine(result.skipped));
    console.log(`Stored run:  ${day.episodes.length} episodes; how: ${count(day.bursts.filter((b) => b.ok), (b) => b.how)}`);
    console.log(`Rules now:   ${episodes.length} episodes; how: ${count(rows, (r) => r.how)}; decided by code: ${byCode} of ${rows.length}; match calls: ${asked.match}${asked.unclear ? `; oracle could not tell which episode was asked: ${asked.unclear}` : ''}`);
    if (flags.list) listEpisodes(episodes, rows);
    if (labels) {
      const seqs = day.bursts.map((b) => b.seq);
      console.log('\n================ STORED RUN (what Sidekick did that day) ================');
      console.log(report(score({ assignments: assignmentsFromExport(day), labels, seqs }), new Map(day.episodes.map((e) => [String(e.id), e.title]))));
      console.log(`\n================ RULES NOW (replay, match calls answered "${match}") ================`);
      console.log(report(score({ assignments: assignmentsFromReplay(rows), labels, seqs }), new Map(episodes.map((e) => [String(e.id), e.title]))));
      if (flags.table) {
        const titles = flags.titles ? new Map(episodes.map((e) => [String(e.id), e.title])) : null;
        console.log(`\n${printMatchTable(matchCallTable({ bursts: rows, episodes }, labels, { ignoreTasks: flags.ignoreTasks }), { titles })}`);
      }
    }
  }
}
