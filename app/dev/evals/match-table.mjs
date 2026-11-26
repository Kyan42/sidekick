// How right the "is this the same task?" calls of a run were, judged by the
// hand labels. No Node imports.
//
//   matchCallTable(run, labels, { ignoreTasks })  run: { bursts, episodes } as saved
//     by run.html (or a replay's rows/episodes). For every match call, truth is:
//     the candidate episode's bursts so far (those before this one in the run)
//     mostly carry this burst's label task (majorityTask: the one top task; a
//     shared top is a tie and left out). Left out of the truth: unlabelled
//     bursts, bursts of an ignored task, standing episodes (Email, Calendar),
//     episodes with no labelled bursts yet, and ties. Ignored tasks still count
//     inside an episode's make-up.
//   printMatchTable(table, { titles })  the text; seq numbers and task ids only,
//     unless titles (a Map of episode id -> title) is given.
import { majorityTask } from './replay-core.mjs';

export function matchCallTable(run, labels, { ignoreTasks = [] } = {}) {
  const ignore = new Set(ignoreTasks.map(String));
  const taskOf = (seq) => labels?.bursts?.[String(seq)]?.task ?? null;
  const standing = new Set((run.episodes || []).filter((ep) => ep.standing).map((ep) => ep.id));
  const rows = run.bursts || run.rows || [];
  const out = {
    asked: 0,
    judged: 0,
    rightYes: 0,
    wrongYes: 0,
    rightNo: 0,
    wrongNo: 0,
    failed: 0, // calls that failed (counted as no by the pipeline); also judged
    leftOut: { unlabelled: 0, ignored: 0, standing: 0, noLabels: 0, tie: 0 },
    wrong: [], // { seq, task, episodeId, epTask, said }
    missed: [], // bursts filed 'new' though an episode of their task existed: { seq, task, episodes: [{ id, asked }] }
  };
  const soFar = new Map(); // episode id -> seqs filed into it so far
  for (const r of rows) {
    const task = taskOf(r.seq);
    const counts = task == null ? null : ignore.has(String(task)) ? 'ignored' : 'ok';
    for (const c of r.candidates || []) {
      out.asked++;
      if (c.error) out.failed++;
      if (counts == null) {
        out.leftOut.unlabelled++;
        continue;
      }
      if (counts === 'ignored') {
        out.leftOut.ignored++;
        continue;
      }
      if (standing.has(c.episodeId)) {
        out.leftOut.standing++;
        continue;
      }
      const m = majorityTask(soFar.get(c.episodeId) || [], taskOf);
      if (m.tie) {
        out.leftOut.tie++;
        continue;
      }
      if (m.task == null) {
        out.leftOut.noLabels++;
        continue;
      }
      out.judged++;
      const truth = m.task === task;
      const said = !!c.same;
      if (truth && said) out.rightYes++;
      else if (!truth && said) out.wrongYes++;
      else if (!truth && !said) out.rightNo++;
      else out.wrongNo++;
      if (truth !== said) out.wrong.push({ seq: r.seq, task, episodeId: c.episodeId, epTask: m.task, said, failed: !!c.error });
    }
    if (r.how === 'new' && counts === 'ok') {
      const asked = new Set((r.candidates || []).map((c) => c.episodeId));
      const eps = [];
      for (const [id, seqs] of soFar) {
        if (standing.has(id)) continue;
        if (majorityTask(seqs, taskOf).task === task) eps.push({ id, asked: asked.has(id) });
      }
      if (eps.length) out.missed.push({ seq: r.seq, task, episodes: eps, candidates: [...asked] });
    }
    // Episodes as they stood: a row's id when it was filed (a look-back merge rewrites `episode`
    // to the final id), and a merge moves the merged-away episode's bursts at that row.
    const filedInto = r.filedEpisode !== undefined ? r.filedEpisode : r.episode;
    if (filedInto != null) {
      if (!soFar.has(filedInto)) soFar.set(filedInto, []);
      soFar.get(filedInto).push(r.seq);
    }
    for (const m of r.merged || []) {
      const moved = soFar.get(m.from) || [];
      soFar.delete(m.from);
      soFar.set(m.into, [...(soFar.get(m.into) || []), ...moved].sort((a, b) => a - b));
    }
  }
  return out;
}

export function printMatchTable(t, { titles = null } = {}) {
  const ep = (id) => (titles?.has(String(id)) ? `ep ${id} "${titles.get(String(id))}"` : `ep ${id}`);
  const lo = t.leftOut;
  const lines = [
    'MATCH CALLS (truth from the labels: the candidate episode\'s bursts so far mostly carry this burst\'s task)',
    `  Calls: ${t.asked}; judged: ${t.judged}; failed (the pipeline counts these as no): ${t.failed}.`,
    `  Left out: unlabelled burst ${lo.unlabelled}, ignored task ${lo.ignored}, standing episode ${lo.standing}, episode with no labelled bursts ${lo.noLabels}, tie ${lo.tie}.`,
    '                 said yes   said no',
    `  truly same     ${String(t.rightYes).padStart(8)}  ${String(t.wrongNo).padStart(8)}    (right yes, wrong no)`,
    `  truly other    ${String(t.wrongYes).padStart(8)}  ${String(t.rightNo).padStart(8)}    (wrong yes, right no)`,
  ];
  if (t.wrong.length) {
    lines.push('  Wrong answers:');
    for (const w of t.wrong) lines.push(`    #${w.seq} (${w.task}) asked about ${ep(w.episodeId)} (mostly ${w.epTask}): said ${w.said ? 'yes' : 'no'}${w.failed ? ' (call failed)' : ''}`);
  }
  lines.push('', `NEW ALTHOUGH AN EPISODE OF ITS TASK EXISTED: ${t.missed.length} ${t.missed.length === 1 ? 'burst' : 'bursts'}`);
  for (const m of t.missed) {
    const what = m.episodes.map((e) => `${ep(e.id)} ${e.asked ? 'asked, declined' : 'never offered'}`).join('; ');
    lines.push(`  #${m.seq} (${m.task}): ${what}${m.episodes.some((e) => !e.asked) ? ` [asked: ${m.candidates.length ? m.candidates.join(', ') : 'none'}]` : ''}`);
  }
  return lines.join('\n');
}
