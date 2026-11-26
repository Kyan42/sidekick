// The scoring maths, on small cases you can check by hand.
//   node --test app/dev/evals/score.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { score, resolveBurst, assignmentsFromExport, report, bcubedBursts } from './score.mjs';

/** labels from { seq: taskId }, each burst with one made-up activity id "a<seq>". */
function labelsOf(map, tasks, extra = {}) {
  const bursts = {};
  for (const [seq, task] of Object.entries(map)) bursts[seq] = { task, verdict: null, comment: '', activityIds: [`a${seq}`], ...(extra[seq] || {}) };
  return { version: 1, day: 'day-test', savedAt: 0, tasks, bursts };
}
const T = (id, name, status = null) => ({ id, name, status });
/** assignments from { seq: episode }, keyed by the activity id "a<seq>". */
const byActivity = (m) => Object.fromEntries(Object.entries(m).map(([s, e]) => [`a${s}`, e]));

test('perfect agreement: every pair matches both ways', () => {
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'B', 4: 'B', 5: 'B' }, [T('A', 'Alpha'), T('B', 'Beta')]);
  const r = score({ assignments: byActivity({ 1: 10, 2: 10, 3: 20, 4: 20, 5: 20 }), labels });
  // A: 1 pair, B: 3 pairs -> 4 on both sides
  assert.deepEqual(r.pairs.owner, { total: 4, together: 4, pct: 100 });
  assert.deepEqual(r.pairs.sidekick, { total: 4, agreed: 4, pct: 100 });
  assert.equal(r.merged.length, 0);
  assert.equal(r.split.length, 0);
  assert.equal(r.misplaced, 0);
});

test('everything in one episode: merged, perfect owner share, low Sidekick share', () => {
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'B', 4: 'B' }, [T('A', 'Alpha'), T('B', 'Beta')]);
  const r = score({ assignments: byActivity({ 1: 7, 2: 7, 3: 7, 4: 7 }), labels });
  // owner pairs: 1 + 1 = 2, both kept together; Sidekick pairs: C(4,2) = 6, 2 agreed
  assert.deepEqual(r.pairs.owner, { total: 2, together: 2, pct: 100 });
  assert.deepEqual(r.pairs.sidekick, { total: 6, agreed: 2, pct: 33.3 });
  assert.equal(r.merged.length, 1);
  assert.equal(r.merged[0].episode, '7');
  assert.deepEqual(r.merged[0].tasks.map((t) => [t.name, t.count]), [['Alpha', 2], ['Beta', 2]]);
  assert.equal(r.misplaced, 2); // size 4 minus the largest share 2, whichever task "wins" the tie
});

test('every burst alone: split, Sidekick share is n/a', () => {
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'A' }, [T('A', 'Alpha')]);
  const r = score({ assignments: byActivity({ 1: 1, 2: 2, 3: 3 }), labels });
  assert.deepEqual(r.pairs.owner, { total: 3, together: 0, pct: 0 });
  assert.deepEqual(r.pairs.sidekick, { total: 0, agreed: 0, pct: null });
  assert.equal(r.split.length, 1);
  assert.equal(r.split[0].episodes.length, 3);
  assert.match(report(r), /0 of 0 \(n\/a\)/);
});

test('unfiled bursts are each alone, never one shared "not filed" episode', () => {
  const labels = labelsOf({ 1: 'A', 2: 'B', 3: 'A' }, [T('A', 'Alpha'), T('B', 'Beta')]);
  const r = score({ assignments: byActivity({ 1: null, 2: null, 3: 5 }), labels });
  assert.equal(r.pairs.sidekick.total, 0); // 1 and 2 are not "together"
  assert.deepEqual(r.pairs.owner, { total: 1, together: 0, pct: 0 });
  assert.equal(r.merged.length, 0);
  assert.equal(r.split.length, 0); // one real episode plus unfiled is not a split
  assert.deepEqual(r.unfiled.map((u) => [u.name, u.count]).sort(), [['Alpha', 1], ['Beta', 1]]);
});

test('unlabelled bursts are left out and counted', () => {
  const labels = labelsOf({ 1: 'A', 2: 'A' }, [T('A', 'Alpha')]);
  labels.bursts['3'] = { task: null, verdict: 'right', comment: '', activityIds: ['a3'] };
  const r = score({ assignments: byActivity({ 1: 1, 2: 1, 3: 1 }), labels, seqs: [1, 2, 3, 4] });
  assert.equal(r.labelled, 2);
  assert.equal(r.unlabelled, 2); // 3 has only a verdict, 4 has nothing
  assert.equal(r.pairs.sidekick.total, 1); // burst 3 does not count
  assert.equal(r.verdicts.right, 0); // verdicts only for labelled bursts
  assert.equal(r.verdictsWithoutTask, 1); // but the left-out one is counted
});

test('a mixed case worked by hand', () => {
  // owner:    A = {1,2,3}  B = {4,5}  C = {6}
  // sidekick: e1 = {1,2,4}  e2 = {3}  e3 = {5,6}
  // owner pairs: A 3 + B 1 = 4. Sidekick pairs: e1 3 + e3 1 = 4.
  // together: e1&A {1,2} = 1. That is all -> 1 of 4 both ways.
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'A', 4: 'B', 5: 'B', 6: 'C' }, [T('A', 'Alpha'), T('B', 'Beta'), T('C', 'Gamma')]);
  const r = score({ assignments: byActivity({ 1: 1, 2: 1, 3: 2, 4: 1, 5: 3, 6: 3 }), labels });
  assert.deepEqual(r.pairs.owner, { total: 4, together: 1, pct: 25 });
  assert.deepEqual(r.pairs.sidekick, { total: 4, agreed: 1, pct: 25 });
  assert.deepEqual(r.merged.map((m) => m.episode).sort(), ['1', '3']);
  assert.equal(r.misplaced, 2); // e1: 3 - 2 = 1, e3: 2 - 1 = 1
  assert.deepEqual(r.split.map((s) => s.name).sort(), ['Alpha', 'Beta']);
});

test('B-cubed on the mixed case, by hand', () => {
  // owner: A = {1,2,3}  B = {4,5}  C = {6};  sidekick: e1 = {1,2,4}  e2 = {3}  e3 = {5,6}
  // precision per burst: 1 2/3, 2 2/3, 3 1, 4 1/3, 5 1/2, 6 1/2   -> 3.667 / 6 = 61.1
  // recall per burst:    1 2/3, 2 2/3, 3 1/3, 4 1/2, 5 1/2, 6 1   -> 3.667 / 6 = 61.1
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'A', 4: 'B', 5: 'B', 6: 'C' }, [T('A', 'Alpha'), T('B', 'Beta'), T('C', 'Gamma')]);
  const r = score({ assignments: byActivity({ 1: 1, 2: 1, 3: 2, 4: 1, 5: 3, 6: 3 }), labels });
  assert.deepEqual(r.b3, { precision: 61.1, recall: 61.1, f1: 61.1 });
  const per = bcubedBursts([{ seq: 4, task: 'B', episode: 1 }, { seq: 1, task: 'A', episode: 1 }, { seq: 5, task: 'B', episode: 2 }]);
  // burst 4: precision 1/2 (itself and 1), recall 1/2 (5 is elsewhere) -> f 1/2
  assert.deepEqual(per[0], { seq: 4, task: 'B', episode: 1, p: 0.5, r: 0.5, f: 0.5 });
});

test('B-cubed: a burst not filed is alone; core leaves the side tasks out', () => {
  // A (finished) = {1,2,3}, D (detour) = {4,5}; e1 = {1,2,4}, 3 not filed, e2 = {5}
  // all:  P = (2/3 + 2/3 + 1 + 1/3 + 1) / 5 = 73.3;  R = (2/3 + 2/3 + 1/3 + 1/2 + 1/2) / 5 = 53.3
  //       F = 2PR / (P + R) = 61.8
  // core: only A; e1 holds 1 and 2. P = 100;  R = (2/3 + 2/3 + 1/3) / 3 = 55.6;  F = 71.4
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'A', 4: 'D', 5: 'D' }, [T('A', 'Alpha', 'finished'), T('D', 'Weather', 'detour')]);
  const r = score({ assignments: byActivity({ 1: 1, 2: 1, 3: null, 4: 1, 5: 2 }), labels });
  assert.deepEqual(r.b3, { precision: 73.3, recall: 53.3, f1: 61.8 });
  assert.deepEqual(r.withoutSideTasks.b3, { precision: 100, recall: 55.6, f1: 71.4 });
  assert.deepEqual(score({ assignments: {}, labels: labelsOf({}, []) }).b3, { precision: null, recall: null, f1: null });
});

test('detour and ongoing tasks are included, and also reported without them', () => {
  // A = {1,2} in e1; D (detour) = {3,4} split over e1 and e2.
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'D', 4: 'D' }, [T('A', 'Alpha', 'finished'), T('D', 'Weather', 'detour')]);
  const r = score({ assignments: byActivity({ 1: 1, 2: 1, 3: 1, 4: 2 }), labels });
  // all: owner pairs 2, together 1 (1-2); Sidekick pairs C(3,2)=3, agreed 1
  assert.deepEqual(r.pairs.owner, { total: 2, together: 1, pct: 50 });
  assert.deepEqual(r.pairs.sidekick, { total: 3, agreed: 1, pct: 33.3 });
  assert.equal(r.split.length, 1);
  // without the detour: only A, perfect
  assert.deepEqual(r.withoutSideTasks.pairs.owner, { total: 1, together: 1, pct: 100 });
  assert.deepEqual(r.withoutSideTasks.pairs.sidekick, { total: 1, agreed: 1, pct: 100 });
  assert.equal(r.withoutSideTasks.split.length, 0);
  assert.equal(r.sideTasks.length, 1);
  assert.equal(r.sideTasks[0].count, 2);
});

test('activity ids vote; the seq is only a fallback; a Map works too', () => {
  const map = new Map([['x1', 4], ['x2', 4], ['x3', 9], ['7', 5]]);
  assert.deepEqual(resolveBurst(1, ['x1', 'x2', 'x3'], map), { episode: '4', how: 'activity', ambiguous: true });
  assert.deepEqual(resolveBurst(7, ['nope'], map), { episode: '5', how: 'seq', ambiguous: false });
  assert.deepEqual(resolveBurst(8, [], map), { episode: null, how: 'none', ambiguous: false });
  // a burst cut differently later: its activities land in two episodes, majority wins
  const labels = labelsOf({ 1: 'A' }, [T('A', 'Alpha')], { 1: { activityIds: ['x1', 'x2', 'x3'] } });
  const r = score({ assignments: map, labels });
  assert.equal(r.ambiguous, 1);
  assert.equal(r.unresolved, 0);
});

test('verdict counts', () => {
  const labels = labelsOf({ 1: 'A', 2: 'A', 3: 'A', 4: 'A' }, [T('A', 'Alpha')], {
    1: { verdict: 'right' }, 2: { verdict: 'right' }, 3: { verdict: 'wrong' },
  });
  const r = score({ assignments: byActivity({ 1: 1, 2: 1, 3: 1, 4: 1 }), labels });
  assert.deepEqual(r.verdicts, { right: 2, partly: 0, wrong: 1, none: 1 });
});

test('the sample day: the export grouping against a hand labelling', () => {
  const day = JSON.parse(readFileSync(new URL('./fixtures/sample-day.json', import.meta.url), 'utf8'));
  const seqTask = { 1: 'A', 2: 'A', 5: 'A', 12: 'A', 9: 'B', 10: 'B', 3: 'C', 7: 'C', 4: 'D', 6: 'D', 11: 'D', 8: 'E' };
  const bursts = {};
  for (const b of day.bursts) bursts[b.seq] = { task: seqTask[b.seq], verdict: null, comment: '', activityIds: b.activityIds };
  const labels = {
    version: 1, day: 'sample-day', savedAt: 0, bursts,
    tasks: [T('A', 'Lisbon expenses', 'unfinished'), T('B', 'Dentist', 'finished'), T('C', 'Email', 'ongoing'), T('D', 'Laptop', 'unfinished'), T('E', 'Weather', 'detour')],
  };
  const r = score({ assignments: assignmentsFromExport(day), labels, seqs: day.bursts.map((b) => b.seq) });
  // sidekick: e1 {1,2,5,9} e2 {3,7} e3 {4,6,8} e4 {11} e5 {10}; 12 not filed
  // owner pairs: A 6 + B 1 + C 1 + D 3 = 11; Sidekick pairs: 6 + 1 + 3 = 10; together: 3 + 1 + 1 = 5
  assert.deepEqual(r.pairs.owner, { total: 11, together: 5, pct: 45.5 });
  assert.deepEqual(r.pairs.sidekick, { total: 10, agreed: 5, pct: 50 });
  assert.equal(r.misplaced, 2);
  assert.deepEqual(r.split.map((s) => s.name).sort(), ['Dentist', 'Laptop']);
  // without Email and Weather: owner 6 + 1 + 3 = 10; Sidekick e1 6 + e3 {4,6} 1 = 7; together 3 + 1 = 4
  assert.deepEqual(r.withoutSideTasks.pairs.owner, { total: 10, together: 4, pct: 40 });
  assert.deepEqual(r.withoutSideTasks.pairs.sidekick, { total: 7, agreed: 4, pct: 57.1 });
  assert.equal(r.unlabelled, 0);
});
