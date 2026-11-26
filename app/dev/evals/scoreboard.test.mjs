// The scoreboard: run groups and settings labels, --diff, --check, and the
// figures of the rules (no model) on the made-up return day, pinned.
//   node --test app/dev/evals/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { scoreDay, settingsLabel, nameStem, groupRuns, pickRuns, sharedName, summarise, diffRuns, printDiff, checkBoard, parseHistory } from './scoreboard.mjs';

const fixture = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));

test('settings labels leave the defaults out; old runs without variant or recut work', () => {
  assert.equal(settingsLabel({ describe: 'stored', match: 'model', titles: 'model' }), '');
  assert.equal(settingsLabel({ describe: 'model', match: 'model', titles: 'model', variant: 'spec3-tidy', recut: { leaveMs: 60000 } }), 'desc=model var=spec3-tidy cut=60s');
  assert.equal(settingsLabel({ describe: 'model', match: 'no', titles: 'stub', variant: 'cur' }), 'desc=model match=no var=cur');
  assert.equal(settingsLabel({ match: 'no', titles: 'model' }), 'match=no titles=model');
  assert.equal(settingsLabel(undefined), '');
});

test('repeat runs group by settings, name stem and prompts; newest groups win', () => {
  assert.equal(nameStem('v3-b'), 'v3');
  assert.equal(nameStem('h-newcut-a'), 'h-newcut');
  assert.equal(nameStem('n-spec'), 'n-spec');
  assert.equal(nameStem('n-cur-tidy'), 'n-cur-tidy');
  assert.equal(sharedName(['v3-a', 'v3-b']), 'v3');
  assert.equal(sharedName(['k-new-a', 'k-next-a']), 'k'); // whole words only
  assert.equal(sharedName(['h-newcut-a', 'h-newcut-b']), 'h-newcut');
  const old = { describe: 'stored', match: 'model', titles: 'model' };
  const cut = { describe: 'model', match: 'model', titles: 'model', variant: null, recut: { leaveMs: 60000 } };
  const runs = [
    { name: 'v3-a', savedAt: 100, settings: old },
    { name: 'v3-b', savedAt: 110, settings: old },
    { name: 'v3-c', savedAt: 120, settings: { ...old, describe: 'model' } }, // other settings: its own group
    { name: 'h-a', savedAt: 300, settings: cut },
    { name: 'i-a', savedAt: 200, settings: cut }, // same settings, other name, no fingerprint: apart
    { name: 'x-a', savedAt: 400, settings: cut, code: { prompts: 'abcd0123' } },
    { name: 'x-b', savedAt: 450, settings: cut, code: { prompts: 'abcd0123' } }, // same name stem and prompts: together
    { name: 'x-c', savedAt: 460, settings: cut, code: { prompts: 'ffff0000' } }, // same name, other prompts: apart
    { name: 'y-a', savedAt: 500, settings: cut, code: { prompts: 'abcd0123' } }, // same prompts, other name: apart (rules may differ)
    { name: 'z-a', savedAt: 50, settings: cut, finished: false },
  ];
  const groups = groupRuns(runs.filter((r) => r.finished !== false));
  assert.deepEqual(groups.map((g) => [g.name, g.runs.length]), [['v3', 2], ['v3-c', 1], ['i-a', 1], ['h-a', 1], ['x', 2], ['x-c', 1], ['y-a', 1]]);
  assert.deepEqual(pickRuns(runs).map((r) => r.name), ['x-a', 'x-b', 'x-c', 'y-a']);
  assert.deepEqual(pickRuns(runs, { prefix: 'v3' }).map((r) => r.name), ['v3-a', 'v3-b', 'v3-c']);
  assert.equal(pickRuns(runs, { all: true }).length, 9);
});

test('a group row: medians and ranges', () => {
  const s = summarise([{ wrong: 7, b3: 70.6, whole: 53 }, { wrong: 8, b3: 80, whole: 71 }]);
  assert.equal(s.n, 2);
  assert.equal(s.wrong, 7.5);
  assert.equal(s.b3, 75.3);
  assert.deepEqual(s.range.whole, { min: 53, max: 71 });
  assert.equal(summarise([{ wrong: 1 }, { wrong: 9 }, { wrong: 3 }]).wrong, 3);
});

test('--diff lists the labelled bursts filed differently, by their episode-mates', () => {
  // X = {1,2,3}, Y = {4}. A: e1 {1,2}, e2 {3}, e3 {4}. B: e7 {1,2,3}, e8 {4}.
  // 1, 2, 3 have other mates in A and B; 4 is alone in both (other episode ids do not matter).
  const day = { bursts: [1, 2, 3, 4].map((seq) => ({ seq, activityIds: [`a${seq}`] })) };
  const labels = { version: 1, day: 'tiny', tasks: [{ id: 'X' }, { id: 'Y' }], bursts: Object.fromEntries([[1, 'X'], [2, 'X'], [3, 'X'], [4, 'Y']].map(([s, t]) => [s, { task: t, activityIds: [`a${s}`] }])) };
  const run = (eps) => ({ bursts: Object.entries(eps).map(([seq, episode]) => ({ seq: Number(seq), episode, activityIds: [`a${seq}`] })) });
  const d = diffRuns({ day, labels, a: run({ 1: 1, 2: 1, 3: 2, 4: 3 }), b: run({ 1: 7, 2: 7, 3: 7, 4: 8 }) });
  // A: bursts 1 and 2 precision 1, recall 2/3 -> F 80; burst 3 recall 1/3 -> F 50. B: all 100.
  assert.deepEqual(d.bursts, [
    { seq: 1, task: 'X', a: '1', b: '7', fA: 80, fB: 100, better: 'B' },
    { seq: 2, task: 'X', a: '1', b: '7', fA: 80, fB: 100, better: 'B' },
    { seq: 3, task: 'X', a: '2', b: '7', fA: 50, fB: 100, better: 'B' },
  ]);
  assert.equal(d.labelled, 4);
  assert.equal(d.b3A, 80); // P 1, R (2/3 + 2/3 + 1/3 + 1) / 4 = 2/3 -> F 0.8
  assert.equal(d.b3B, 100);
  const text = printDiff('tiny', 'A', 'B', d);
  assert.match(text, /3 of 4 labelled bursts filed differently \(A better 0, B better 3, same F 0\); B3 F: A 80\.0, B 100\.0/);
  // a burst not filed in one run is alone there
  const u = diffRuns({ day, labels, a: run({ 1: 1, 2: 1, 3: 1, 4: null }), b: run({ 1: 1, 2: 1, 3: 1, 4: 5 }) });
  assert.deepEqual(u.bursts, []);
});

test('--check fails when a checked figure gets worse, and skips fields an old line lacks', () => {
  const row = (name, f) => ({ name, episodes: 7, wrong: 2, whole: 90, agree: 80, b3: 85, coreWrong: 1, coreWhole: 95, coreAgree: 90, coreB3: 88, merges: 0, ...f });
  const board = (rows) => ({ 'day-x': { labelled: true, grouping: rows } });
  const history = parseHistory([
    JSON.stringify({ at: 'then', board: board([row('rules, no', { b3: undefined, coreB3: undefined }), row('rules, oracle')]) }),
    'not json',
    '',
  ].join('\n'));
  const same = checkBoard(board([row('rules, no'), row('rules, oracle')]), history);
  assert.equal(same.failed, false);
  assert.ok(same.lines.some((l) => /rules, no +no change/.test(l)));
  const worse = checkBoard(board([row('rules, no', { b3: 10, whole: 10 }), row('rules, oracle', { coreWrong: 3, whole: 99 })]), history);
  assert.equal(worse.failed, true); // b3 of "rules, no" is not in the old line: only coreWrong counts
  assert.ok(worse.lines.some((l) => /rules, oracle .*whole 90 -> 99 \(better\).*coreWrong 1 -> 3 \(WORSE\)/.test(l)));
  assert.ok(worse.lines.some((l) => /rules, no +whole 90 -> 10 \(worse\) +\(not checked, not in the saved line: b3, coreB3;/.test(l))); // reported, not failed
  const none = checkBoard(board([row('rules, no')]), []);
  assert.equal(none.failed, false);
  assert.equal(none.baselines, 0);
});

test('the rules on the return day: the figures without the model are pinned', async () => {
  const r = await scoreDay({ day: fixture('return-day.json'), labels: fixture('return-day.labels.json') });
  const pick = (name) => {
    const g = r.grouping.find((x) => x.name === name);
    return { episodes: g.episodes, wrong: g.wrong, whole: g.whole, agree: g.agree, b3: g.b3, coreWrong: g.coreWrong, coreWhole: g.coreWhole, coreAgree: g.coreAgree, coreB3: g.coreB3 };
  };
  const pinned = {
    'rules, no': { episodes: 7, wrong: 0, whole: 92.5, agree: 100, b3: 94.7, coreWrong: 0, coreWhole: 100, coreAgree: 100, coreB3: 100 },
    'rules, oracle': { episodes: 5, wrong: 0, whole: 100, agree: 100, b3: 100, coreWrong: 0, coreWhole: 100, coreAgree: 100, coreB3: 100 },
  };
  for (const [name, want] of Object.entries(pinned)) {
    assert.deepEqual(pick(name), want,
      `The filing rules changed: "${name}" on fixtures/return-day.json no longer gives the pinned figures. ` +
      'If the change is intended, check the new figures (the actual values are in the diff below) against the labels, ' +
      'then copy them into `pinned` in app/dev/evals/scoreboard.test.mjs.');
  }
});
