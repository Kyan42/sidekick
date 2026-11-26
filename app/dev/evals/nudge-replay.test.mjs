// nudge-replay.mjs: the reminder engine over a saved day, with episodes as
// they stood at each moment; the judged section against labels.
//   node --test app/dev/evals/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { nudgeReplay, report, judge, finishTimes, unfinishedAt } from './nudge-replay.mjs';

const load = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));

/** Every title and note the output must not show without --text. */
function privateText(day, run) {
  const out = new Set();
  for (const e of day.events) if (e.title) out.add(e.title);
  for (const s of run.snapshots) for (const ep of s.episodes) [ep.title, ...ep.notes].forEach((x) => x && out.add(x));
  return [...out];
}

test('return day: a real return raises, a pass-through, a shared page, a finished task and a background reload do not', async () => {
  const day = load('return-day.json');
  const labels = load('return-day.labels.json');
  const run = await nudgeReplay(day, { awayMin: 20 });
  assert.deepEqual(run.raised.map((r) => r.episodeId), [1, 1]);
  assert.equal(run.raised[0].expired, 'left');
  assert.equal(run.raised[0].bursts, 2, 'the episode as it stood then: two bursts');
  assert.ok(run.raised[0].awayMs >= 20 * 60_000);
  assert.equal(run.raised[1].bursts, 3);
  assert.ok(run.raised.every((r) => r.seenT != null && r.seenT < r.arriveT), 'the last confirmed presence is reported');
  assert.equal(run.passedThrough, 1, 'the 2-second landing on the quote tab did not count as seen');
  assert.equal(run.rejected.cooldown, 1, "the quote's return comes 2 minutes after the shed reminder");
  assert.equal(run.rejected.dwell, 1, 'the 2-second pass through the quote tab');
  assert.equal(run.rejected.shared, 1, 'the timber page is in two episodes');
  assert.equal(run.rejected.finished, 1, 'the quote after its form was submitted');
  assert.equal(run.rejected.notFront, 1, 'the shed page reloading in the background');
  assert.ok(run.rejected.notAway >= 1);

  const { verdicts, expected } = judge(run, day, labels);
  assert.deepEqual(verdicts.map((v) => v.verdict), ['RIGHT', 'RIGHT']);
  assert.deepEqual(verdicts.map((v) => v.T), ['S', 'S']);
  assert.deepEqual(expected.map((x) => [x.task, x.met]), [['S', true], ['Q', false], ['S', true]]);
  assert.equal(expected[1].why, 'rejected: cooldown', 'away long enough now that the pass-through is ignored; the cooldown blocks it');

  const plain = report(run, {});
  for (const s of privateText(day, run)) assert.ok(!plain.includes(s), `no titles or notes without --text: ${s}`);
  for (const t of labels.tasks) assert.ok(!plain.includes(t.name), 'no task names without labels');
  const judged = report(run, { labels, day });
  assert.match(judged, /Judged against the labels:/);
  assert.match(judged, /RIGHT: 2\n/);
  assert.match(judged, /passed through \(did not count as seen\)\s+1/);
  const before = judged.split('Judged against the labels:')[0];
  for (const t of labels.tasks) assert.ok(!before.includes(t.name), 'task names only in the judged section');
  for (const s of privateText(day, run)) assert.ok(!judged.includes(s), 'labels add task names, not titles');
  const text = report(run, { text: true });
  assert.match(text, /You opened "Shed plans - Notes" again\./);
});

test('a longer away time raises less; the filing lag keeps a burst out of memory until it has been filed', async () => {
  const day = load('return-day.json');
  const long = await nudgeReplay(day, { awayMin: 60 });
  assert.deepEqual(long.raised.map((r) => r.episodeId), [1]);
  // With a huge lag nothing has been filed yet at any return: no owner, nothing raised.
  const late = await nudgeReplay(day, { awayMin: 20, lagMs: 24 * 3600_000 });
  assert.equal(late.raised.length, 0);
  assert.ok(late.rejected.noOwner > 0);
});

test('finish times and unfinished-at follow the labels', () => {
  const day = load('return-day.json');
  const labels = load('return-day.labels.json');
  const fin = finishTimes(day, labels);
  assert.deepEqual([...fin.keys()], ['Q']);
  assert.equal(unfinishedAt('Q', fin.get('Q') - 1, labels, fin), true);
  assert.equal(unfinishedAt('Q', fin.get('Q') + 1, labels, fin), false);
  assert.equal(unfinishedAt('N', 0, labels, fin), false, 'a detour');
  assert.equal(unfinishedAt('T', 0, labels, fin), false, 'ongoing');
  assert.equal(unfinishedAt('S', 1e15, labels, fin), true);
});

test('the sample day runs and prints no titles', async () => {
  const day = load('sample-day.json');
  const run = await nudgeReplay(day, {});
  const out = report(run, {});
  assert.match(out, /Reminders raised: \d+/);
  for (const s of privateText(day, run)) assert.ok(!out.includes(s));
});

test('judging: unlabelled episodes and bursts are never RIGHT; a burst ending between arrival and raise still counts', () => {
  const day = load('return-day.json');
  const labels = load('return-day.labels.json');
  const mk = (over) => ({ awayMs: 20 * 60_000, lagMs: 0, snapshots: [], decisions: [], rows: [], events: day.events, raised: [over] });
  const b = day.bursts.find((x) => x.seq === 9); // the shed burst at 40 minutes
  const base = { t: b.endT + 2000, arriveT: b.startT, episodeId: 1, tabId: 7701, awayMs: 30 * 60_000, bursts: 2, seqs: [0, 1] };
  assert.equal(judge(mk(base), day, labels).verdicts[0].verdict, 'RIGHT', 'the burst ended before the raise but after the arrival');
  assert.equal(judge(mk({ ...base, seqs: [] }), day, labels).verdicts[0].verdict, 'NO TASK');
  const blank = structuredClone(labels);
  delete blank.bursts['9'];
  assert.equal(judge(mk(base), day, blank).verdicts[0].verdict, 'UNLABELLED');
  assert.equal(judge(mk({ ...base, t: day.events.at(-1).t + 3600_000, arriveT: day.events.at(-1).t + 3600_000 }), day, labels).verdicts[0].verdict, 'NOTHING FOLLOWED');
});

test('a return missed as "not away long enough" says how far away it was measured', async () => {
  const day = load('return-day.json');
  const labels = load('return-day.labels.json');
  const run = await nudgeReplay(day, { awayMin: 38.5 });
  const { expected } = judge(run, day, labels);
  const shed = expected.find((x) => x.seq === 9);
  assert.equal(shed.met, false);
  assert.equal(shed.why, 'rejected: not away long enough (measured as 38 min away)');
});

test('an idle return added to a copy of the return day: seen up to the idle line, raised on "active again"', async () => {
  const day = load('return-day.json');
  const first = day.events[0].t;
  const shed = day.events.find((e) => e.title === 'Shed plans - Notes');
  const at = (sec) => first + sec * 1000;
  const line = (sec, extra) => ({ id: `idle-test-${sec}`, t: at(sec), frame: '', ...extra });
  day.events.push(
    line(9000, { tabId: shed.tabId, title: shed.title, url: shed.url, kind: 'tab', text: 'switched to this tab' }),
    line(9010, { tabId: shed.tabId, title: shed.title, url: shed.url, kind: 'click', text: 'clicked button: Edit' }),
    line(9070, { tabId: null, title: '', url: '', kind: 'idle', text: 'went idle' }),
    line(9070 + 25 * 60, { tabId: null, title: '', url: '', kind: 'idle', text: 'active again' }),
  );
  const run = await nudgeReplay(day, { awayMin: 20 });
  // The two reminders as before, the switch back at 9000 s (31 minutes after the last stay), then the idle return.
  assert.deepEqual(run.raised.map((r) => r.episodeId), [1, 1, 1, 1]);
  const last = run.raised.at(-1);
  assert.equal(last.arriveT, at(9070 + 25 * 60));
  assert.equal(last.seenT, at(9070), 'last seen at the idle line');
  assert.equal(last.expired, 'time', 'nobody acts on it; it stays in front until it expires');
});

test('a look-back merge reaches the engine with its snapshot; the merged-away id is not reused', async () => {
  const T = Date.UTC(2026, 0, 7, 9, 0, 0);
  const COMPOSE = { title: 'Compose - Wrenpost', url: 'mail.wrenpost.net/compose' };
  const line = (id, sec, tabId, kind, text, page) => ({ id, t: T + sec * 1000, tabId, kind, text, frame: '', ...page });
  const events = [
    line('a', 0, 1, 'typed', 'typed "Dear hiring team," into textbox: Message', COMPOSE),
    line('b', 60, 2, 'click', 'clicked link: About', { title: 'Quillstack - About', url: 'quillstack.dev/about' }),
    line('c', 120, 2, 'click', 'clicked link: Team', { title: 'Quillstack - Team', url: 'quillstack.dev/team' }),
    line('d', 200, 1, 'typed', 'typed "I have used Quillstack for a year." into textbox: Message', COMPOSE),
    line('e', 400, 3, 'click', 'clicked link: Careers', { title: 'Quillstack - About', url: 'quillstack.dev/about' }),
  ];
  const bursts = events.map((e, seq) => ({ seq, startT: e.t, endT: e.t, endReason: 'idle', eventIds: [e.id], activityIds: [e.id], ok: true, episodeId: null, how: null, subject: `Subject ${seq}`, note: `Note ${seq}.` }));
  const run = await nudgeReplay({ events, bursts }, { awayMin: 1 });
  assert.deepEqual(run.snapshots.map((s) => s.merged), [[], [], [], [{ from: 2, into: 1 }], []]);
  assert.deepEqual(run.snapshots[3].episodes.map((e) => e.id), [1]);
  assert.deepEqual(run.snapshots[4].episodes.map((e) => e.id), [1, 3], 'a later episode on the side site gets a new id');
  assert.deepEqual(run.rows.map((r) => r.episode), [1, 1, 1, 1, 3]);
  for (const r of run.raised) assert.ok(run.snapshots.some((s) => s.at <= r.t && s.episodes.some((e) => e.id === r.episodeId)));
});
