// nudge.js: the "you came back to a task you left unfinished" reminder engine,
// over made-up log lines and episodes. Times are seconds after T0.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createNudgeEngine,
  createFrontTracker,
  ownerOf,
  ineligible,
  normaliseSettings,
  AWAY_MS,
  DWELL_MS,
  COOLDOWN_MS,
  EXPIRE_MS,
  MIN_AWAY_MS,
  MAX_AWAY_MS,
} from '../src/nudge.js';
import { markInputs } from '../../capture-test/extension/note-two.js';
import { ev, T0 } from './helpers.mjs';

const MIN = 60;
const SHED = { title: 'Shed plans - Notes', url: 'notes.example.com/d/shed' };
const PAINT = { title: 'Paint colours - Shop', url: 'shop.example.com/paint' };
const NEWS = { title: 'Weather - News', url: 'news.example.com/weather' };
const INBOX = { title: 'Inbox (2) - Mail', url: 'mail.google.com/mail/u/0/#inbox' };

function episode(id, places, extra = {}) {
  return {
    id,
    title: `Task ${id}`,
    about: '',
    firstT: T0 - 3600_000,
    lastT: T0,
    places: Object.fromEntries(places.map((p) => [p, 2])),
    placeUrls: {},
    transit: {},
    notes: ['First note.', 'Second note.', 'Third note.', 'Fourth note.'],
    bursts: [0, 1, 2],
    inputs: 3,
    ...extra,
  };
}

function harness({ episodes = [episode(1, [SHED.title]), episode(2, [PAINT.title])], settings = null, paused = () => false } = {}) {
  const log = [];
  const persisted = [];
  let changes = 0;
  const eng = createNudgeEngine({
    episodes: () => episodes,
    settings,
    isPaused: paused,
    onDecision: (r) => log.push(r),
    onChange: () => changes++,
    onPersist: (s) => persisted.push(s),
  });
  const at = (sec) => T0 + sec * 1000;
  return {
    eng,
    log,
    persisted,
    episodes,
    changes: () => changes,
    at,
    feed: (...evs) => evs.forEach((e) => eng.event(e)),
    tick: (sec) => eng.tick(at(sec)),
    reasons: () => log.filter((r) => r.type === 'reject').map((r) => r.reason),
    raised: () => log.filter((r) => r.type === 'raise'),
  };
}

/** On the shed page at 0 s, then on the news page, then back to the shed page at `back` seconds. */
function returnAfter(h, back, { from = 1 } = {}) {
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), ev(60, 3, 'tab', null, NEWS), ev(70, 3, 'click', null, NEWS));
  h.feed(ev(back, from, 'tab', null, SHED));
}

test('a real return: away 25 minutes, still there after the dwell -> one reminder built by code', () => {
  const h = harness();
  returnAfter(h, 25 * MIN);
  assert.equal(h.eng.nudge(), null, 'not before the dwell');
  h.tick(25 * MIN + 2);
  assert.equal(h.eng.nudge(), null);
  h.tick(25 * MIN + DWELL_MS / 1000);
  const n = h.eng.nudge();
  assert.ok(n);
  assert.equal(n.kind, 'unfinished-return');
  assert.equal(n.episodeId, 1);
  assert.equal(n.episodeTitle, 'Task 1');
  assert.equal(n.pageTitle, SHED.title);
  assert.equal(n.because, `You opened "${SHED.title}" again.`);
  assert.deepEqual(n.lastNotes, ['Fourth note.', 'Third note.', 'Second note.'], 'newest first, up to 3');
  assert.equal(n.lastT, h.at(60), 'when they were last really there: the 60-second stay on its page ended at the switch');
  assert.equal(n.t, h.at(25 * MIN + 4));
  assert.equal(n.burstCount, 3);
  assert.deepEqual(Object.keys(n).sort(), ['because', 'burstCount', 'episodeId', 'episodeTitle', 'id', 'kind', 'lastNotes', 'lastT', 'pageTitle', 't'].sort());
  assert.equal(h.eng.badge(), '1');
  assert.equal(h.eng.view().counts.shown, 1);
  assert.equal(h.raised()[0].away, h.at(25 * MIN) - h.at(60));
  assert.equal(h.raised()[0].seenT, h.at(60));
  // More lines on the same page raise nothing more.
  h.feed(ev(25 * MIN + 10, 1, 'click', null, SHED));
  h.tick(25 * MIN + 20);
  assert.equal(h.raised().length, 1);
});

test('passing through the page (less than the dwell) raises nothing', () => {
  const h = harness();
  returnAfter(h, 25 * MIN);
  h.feed(ev(25 * MIN + 2, 3, 'tab', null, NEWS));
  h.tick(25 * MIN + 30);
  assert.equal(h.eng.nudge(), null);
  assert.ok(h.reasons().includes('dwell'));
});

test("a background tab's nav and page lines never count", () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), ev(60, 3, 'tab', null, NEWS), ev(70, 3, 'click', null, NEWS));
  h.feed(ev(25 * MIN, 1, 'nav', 'went to notes.example.com/d/shed', SHED), ev(25 * MIN + 1, 1, 'page', null, SHED));
  h.tick(25 * MIN + 10);
  h.feed(ev(25 * MIN + 20, 3, 'click', null, NEWS));
  assert.equal(h.eng.nudge(), null);
  assert.deepEqual(h.reasons().filter((r) => r !== 'noOwner' && r !== 'notAway'), ['notFront'], 'the news page has no owner; the shed page in the background is not in front');
});

test('nothing is in front while Chrome is not focused; coming back to Chrome is an arrival', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), ev(60, 3, 'tab', null, NEWS));
  h.feed({ ...ev(120, null, 'focus', 'left Chrome (another app in front)'), title: '', url: '' });
  h.feed(ev(25 * MIN, 1, 'tab', null, SHED)); // a switch while another app is in front
  h.tick(25 * MIN + 10);
  assert.equal(h.eng.nudge(), null, 'not focused: nothing is in front');
  h.feed({ ...ev(26 * MIN, null, 'focus', 'came back to Chrome'), title: '', url: '' });
  h.tick(26 * MIN + 5);
  assert.equal(h.eng.nudge()?.episodeId, 1, 'back in Chrome on the shed page after 26 minutes away');
});

test('a page two episodes own, a transit page, a standing episode, a muted episode: quiet', () => {
  const shared = harness({ episodes: [episode(1, [SHED.title]), episode(2, [SHED.title])] });
  returnAfter(shared, 25 * MIN);
  shared.tick(25 * MIN + 10);
  assert.equal(shared.eng.nudge(), null);
  assert.ok(shared.reasons().includes('shared'));

  const transit = harness({ episodes: [episode(1, [INBOX.title])] });
  transit.feed(ev(0, 1, 'tab', null, INBOX), ev(60, 3, 'tab', null, NEWS), ev(25 * MIN, 1, 'tab', null, INBOX));
  transit.tick(25 * MIN + 10);
  assert.equal(transit.eng.nudge(), null);
  assert.ok(transit.reasons().includes('transit'));

  const standing = harness({ episodes: [episode(1, [SHED.title], { standing: 'mail' })] });
  returnAfter(standing, 25 * MIN);
  standing.tick(25 * MIN + 10);
  assert.equal(standing.eng.nudge(), null);
  assert.ok(standing.reasons().includes('standing'));

  const muted = harness({ settings: { muted: [1] } });
  returnAfter(muted, 25 * MIN);
  muted.tick(25 * MIN + 10);
  assert.equal(muted.eng.nudge(), null);
  assert.ok(muted.reasons().includes('muted'));

  const nobody = harness({ episodes: [episode(2, [PAINT.title])] });
  returnAfter(nobody, 25 * MIN);
  nobody.tick(25 * MIN + 10);
  assert.ok(nobody.reasons().includes('noOwner'));
});

test('too small: one burst, or few bursts and no input', () => {
  assert.equal(ineligible(episode(1, [SHED.title], { bursts: [0] })), 'tooSmall');
  assert.equal(ineligible(episode(1, [SHED.title], { inputs: 0 })), 'tooSmall', '3 bursts and no input');
  assert.equal(ineligible(episode(1, [SHED.title], { inputs: undefined, bursts: [0, 1, 2, 3] })), null, '4 bursts, no input (an old episode) is enough');
  assert.equal(ineligible(episode(1, [SHED.title], { bursts: [0, 1] })), null, '2 bursts with input');
  const h = harness({ episodes: [episode(1, [SHED.title], { bursts: [0] })] });
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 10);
  assert.deepEqual(h.reasons().filter((r) => r !== 'notAway' && r !== 'noOwner'), ['tooSmall', 'tooSmall']);
});

test('a finished episode is quiet, also after a later look-only burst; typing after the submit reopens it', () => {
  const ep = episode(1, [SHED.title], { inputs: 0 });
  delete ep.lastInputT;
  delete ep.submittedT;
  markInputs(ep, [ev(-300, 1, 'typed', 'typed "Oak" into textbox: Wood', SHED), ev(-290, 1, 'submitted', 'submitted form: Order (3 fields)', SHED)]);
  markInputs(ep, [ev(-200, 1, 'click', null, SHED), ev(-190, 1, 'page', null, SHED), ev(-185, 1, 'selected', 'selected "price"', SHED)]); // just looking
  assert.equal(ineligible(ep), 'finished');
  const h = harness({ episodes: [ep] });
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 10);
  assert.equal(h.eng.nudge(), null);
  assert.ok(h.reasons().includes('finished'));

  markInputs(ep, [ev(-100, 1, 'pasted', 'pasted "Pine" into textbox: Wood', SHED)]);
  assert.equal(ineligible(ep), null);
  const h2 = harness({ episodes: [ep] });
  returnAfter(h2, 25 * MIN);
  h2.tick(25 * MIN + 10);
  assert.equal(h2.eng.nudge()?.episodeId, 1);
});

test('a long unbroken session on the task does not look like a return', () => {
  // lastT stays at T0 (no burst filed); the person keeps working for 40 minutes, moving between tabs.
  const ep1 = episode(1, [SHED.title, PAINT.title]);
  const h = harness({ episodes: [ep1] });
  for (let m = 0; m <= 40; m++) {
    const page = m % 7 === 3 ? PAINT : SHED;
    const tab = page === SHED ? 1 : 2;
    h.feed(ev(m * MIN, tab, 'tab', null, page), ev(m * MIN + 20, tab, 'click', null, page));
    h.tick(m * MIN + 30);
  }
  assert.equal(h.raised().length, 0);
  assert.ok(h.reasons().every((r) => r === 'notAway'));
});

test('a long silent stretch on one page (reading, scrolling) is not a return', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED));
  h.feed(ev(30 * MIN, 1, 'click', null, SHED));
  h.tick(30 * MIN + 5);
  assert.equal(h.eng.nudge(), null);
  assert.deepEqual(h.log.filter((r) => r.t > h.at(10)), [], 'the click after the quiet stretch is not even an arrival');
});

test('switch, then a nav on the same tab (a redirect), then its page line: still raises after the dwell', () => {
  const h = harness();
  returnAfter(h, 25 * MIN);
  h.feed(ev(25 * MIN + 1, 1, 'nav', 'went to notes.example.com/d/shed', SHED));
  h.tick(25 * MIN + 3);
  h.feed(ev(25 * MIN + 3.5, 1, 'page', null, SHED));
  h.tick(25 * MIN + 5);
  assert.equal(h.eng.nudge()?.episodeId, 1);
  assert.ok(!h.reasons().includes('dwell'));
  // A link inside the task while the reminder waits: the page line comes 3 s after the nav.
  h.feed(ev(25 * MIN + 20, 1, 'nav', 'went to notes.example.com/d/shed', SHED));
  h.tick(25 * MIN + 23);
  assert.ok(h.eng.nudge(), 'an unknown page on the same tab is not leaving');
  h.feed(ev(25 * MIN + 23, 1, 'page', null, SHED));
  h.tick(25 * MIN + 30);
  assert.ok(h.eng.nudge());
  // A nav to a page of no task, then its page line: that is leaving.
  h.feed(ev(25 * MIN + 40, 1, 'nav', 'went to news.example.com/weather', NEWS), ev(25 * MIN + 41, 1, 'page', null, NEWS));
  h.tick(25 * MIN + 44);
  assert.equal(h.eng.nudge(), null);
  assert.equal(h.log.find((r) => r.type === 'drop').how, 'left');
});

test('cooldown: no second reminder within 10 minutes of the last', () => {
  const h = harness();
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 5);
  const n = h.eng.nudge();
  h.eng.action(n.id, 'catch-up', h.at(25 * MIN + 6));
  // The paint task, untouched since T0, opened 3 minutes later.
  h.feed(ev(28 * MIN, 2, 'tab', null, PAINT));
  h.tick(28 * MIN + 5);
  assert.equal(h.eng.nudge(), null);
  assert.ok(h.reasons().includes('cooldown'));
  // After the cooldown, and another full away period from the paint page, it can come again.
  assert.ok(28 * MIN + 30 + AWAY_MS / 1000 > 25 * MIN + COOLDOWN_MS / 1000);
  h.feed(ev(28 * MIN + 30, 3, 'tab', null, NEWS), ev(28 * MIN + 30 + AWAY_MS / 1000, 2, 'tab', null, PAINT));
  h.tick(28 * MIN + 40 + AWAY_MS / 1000);
  assert.equal(h.eng.nudge()?.episodeId, 2);
});

test('cooldown is never longer than the away time: with a 1-minute away time a second task can be reminded 3 minutes later', () => {
  const h = harness({ settings: { enabled: true, awayMs: 60_000 } });
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 5);
  const n = h.eng.nudge();
  assert.ok(n);
  h.eng.action(n.id, 'catch-up', h.at(25 * MIN + 6));
  h.feed(ev(28 * MIN, 2, 'tab', null, PAINT));
  h.tick(28 * MIN + 5);
  assert.equal(h.eng.nudge()?.episodeId, 2);
  assert.ok(!h.reasons().includes('cooldown'));
});

test('a waiting reminder expires when the front tab leaves the task, and after 5 minutes', () => {
  const h = harness();
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 5);
  assert.ok(h.eng.nudge());
  h.feed(ev(25 * MIN + 30, 3, 'tab', null, NEWS));
  assert.ok(h.eng.nudge(), 'a moment off the page is not leaving yet');
  h.tick(25 * MIN + 33);
  assert.equal(h.eng.nudge(), null);
  assert.equal(h.eng.badge(), '');
  assert.equal(h.eng.view().counts.expired, 1);
  assert.equal(h.log.find((r) => r.type === 'drop').how, 'left');

  const t = harness();
  returnAfter(t, 25 * MIN);
  t.tick(25 * MIN + 5);
  t.feed({ ...ev(25 * MIN + 60, null, 'focus', 'left Chrome (another app in front)'), title: '', url: '' });
  t.tick(25 * MIN + 120);
  assert.ok(t.eng.nudge(), 'leaving Chrome is not leaving the page');
  t.tick(25 * MIN + 5 + EXPIRE_MS / 1000);
  assert.equal(t.eng.nudge(), null);
  assert.equal(t.log.find((r) => r.type === 'drop').how, 'time');
  assert.equal(t.eng.view().counts.expired, 1);
});

test('actions: seen clears only the badge; catch-up, later and mute drop it and count; other ids are ignored', () => {
  const raise = (opts) => {
    const h = harness(opts);
    returnAfter(h, 25 * MIN);
    h.tick(25 * MIN + 5);
    return h;
  };
  const h = raise();
  const n = h.eng.nudge();
  assert.equal(h.eng.action('n-other', 'catch-up', h.at(25 * MIN + 6)), false);
  assert.equal(h.eng.action(n.id, 'explode', h.at(25 * MIN + 6)), false);
  assert.equal(h.eng.action(n.id, 'seen', h.at(25 * MIN + 6)), true);
  assert.equal(h.eng.badge(), '');
  assert.deepEqual(h.eng.nudge(), n, 'still waiting after seen');
  h.eng.action(n.id, 'catch-up', h.at(25 * MIN + 7));
  assert.equal(h.eng.nudge(), null);
  assert.equal(h.eng.view().counts.caughtUp, 1);

  const l = raise();
  l.eng.action(l.eng.nudge().id, 'later', l.at(25 * MIN + 6));
  assert.equal(l.eng.nudge(), null);
  assert.equal(l.eng.view().counts.later, 1);

  const m = raise();
  m.eng.action(m.eng.nudge().id, 'mute', m.at(25 * MIN + 6));
  assert.equal(m.eng.nudge(), null);
  assert.equal(m.eng.view().counts.muted, 1);
  assert.deepEqual(m.persisted.at(-1).muted, [1]);
  // Muted: never again for that episode.
  m.feed(ev(26 * MIN, 3, 'tab', null, NEWS), ev(80 * MIN, 1, 'tab', null, SHED));
  m.tick(80 * MIN + 5);
  assert.equal(m.eng.nudge(), null);
  assert.ok(m.reasons().includes('muted'));
});

test('later: the same task is reminded again only after another full away period', () => {
  const h = harness();
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 5);
  h.eng.action(h.eng.nudge().id, 'later', h.at(25 * MIN + 6));
  // Leaves at once and comes back 15 minutes later: past the cooldown, not away long enough.
  h.feed(ev(25 * MIN + 7, 3, 'tab', null, NEWS), ev(40 * MIN, 1, 'tab', null, SHED));
  h.tick(40 * MIN + 5);
  assert.equal(h.eng.nudge(), null);
  assert.equal(h.reasons().at(-1), 'notAway');
  // Leaves again and comes back after more than 20 minutes away.
  h.feed(ev(40 * MIN + 10, 3, 'tab', null, NEWS), ev(62 * MIN, 1, 'tab', null, SHED));
  h.tick(62 * MIN + 5);
  assert.equal(h.eng.nudge()?.episodeId, 1);
});

test('reminders off, or capture paused: quiet; set-options clamps awayMs', () => {
  const h = harness({ settings: { enabled: false } });
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 5);
  assert.equal(h.eng.nudge(), null);
  assert.ok(h.reasons().includes('off'));
  const p = harness({ paused: () => true });
  returnAfter(p, 25 * MIN);
  p.tick(25 * MIN + 5);
  assert.equal(p.eng.nudge(), null);

  const o = harness();
  o.eng.setOptions({ awayMs: 1 });
  assert.equal(o.eng.view().awayMs, MIN_AWAY_MS);
  o.eng.setOptions({ awayMs: 1e12 });
  assert.equal(o.eng.view().awayMs, MAX_AWAY_MS);
  o.eng.setOptions({ awayMs: 5 * 60_000 });
  assert.equal(o.eng.view().awayMs, 5 * 60_000);
  // Shorter away time: a 6-minute absence now counts.
  returnAfter(o, 6 * MIN);
  o.tick(6 * MIN + 5);
  assert.equal(o.eng.nudge()?.episodeId, 1);
  o.eng.setOptions({ enabled: false });
  assert.equal(o.eng.nudge(), null, 'switching reminders off drops the waiting one');
  assert.equal(o.eng.view().counts.expired, 0, 'and does not count it as expired');
});

test('settings and counts survive a restart; last seen is rebuilt from the log', () => {
  const h = harness();
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 5);
  h.eng.action(h.eng.nudge().id, 'mute', h.at(25 * MIN + 6));
  h.eng.setOptions({ awayMs: 15 * 60_000 });
  const saved = h.persisted.at(-1);
  assert.deepEqual(saved, { enabled: true, awayMs: 15 * 60_000, muted: [1], counts: { shown: 1, caughtUp: 0, later: 0, muted: 1, expired: 0 } });
  const again = harness({ settings: structuredClone(saved) });
  assert.deepEqual(again.eng.view(), { enabled: true, awayMs: 15 * 60_000, counts: saved.counts });
  assert.deepEqual(again.eng.settings().muted, [1]);

  // Rebuild: the log shows the paint page in front a minute ago, so a line on it now is no return.
  const r = harness();
  const log = [ev(0, 2, 'tab', null, PAINT), ev(30 * MIN, 2, 'click', null, PAINT)];
  r.eng.rebuild(log);
  assert.equal(r.log.length, 0, 'a rebuild decides nothing');
  r.feed(ev(31 * MIN, 2, 'click', null, PAINT));
  r.tick(31 * MIN + 5);
  assert.equal(r.eng.nudge(), null);
  assert.equal(r.eng.lastSeen().get(PAINT.title), r.at(31 * MIN));
});

test('clear: muted episodes and counts go; enabled and awayMs stay', () => {
  const h = harness({ settings: { enabled: true, awayMs: 10 * 60_000, muted: [2], counts: { shown: 4, caughtUp: 1, later: 1, muted: 1, expired: 1 } } });
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + 5);
  assert.ok(h.eng.nudge());
  h.eng.clear(h.at(25 * MIN + 6));
  assert.equal(h.eng.nudge(), null);
  assert.deepEqual(h.persisted.at(-1), { enabled: true, awayMs: 10 * 60_000, muted: [], counts: { shown: 0, caughtUp: 0, later: 0, muted: 0, expired: 0 } });
});

test('front tracker: switch lines, activity from another window, late typing, nav makes the page unknown', () => {
  const f = createFrontTracker();
  f.feed(ev(0, 1, 'tab', null, SHED));
  assert.equal(f.current().tabId, 1);
  f.feed(ev(1, 2, 'typed', 'typed "x" into textbox: Name', PAINT)); // late typing for a tab just left... 1 s after a switch to tab 1
  assert.equal(f.current().tabId, 1, 'a late line does not flip the front back');
  f.feed(ev(10, 2, 'click', null, PAINT)); // another window: no switch line, but activity
  assert.equal(f.current().tabId, 2);
  f.feed(ev(20, 2, 'nav', 'went to shop.example.com/paint/blue', PAINT));
  assert.equal(f.current(), null, 'after a nav the page is unknown');
  f.feed(ev(21, 2, 'page', null, { title: 'Blue paint - Shop', url: 'shop.example.com/paint/blue' }));
  assert.equal(f.current().title, 'Blue paint - Shop');
  assert.equal(f.feed(ev(22, 1, 'page', null, SHED)).background, true);
  f.feed(ev(30, 2, 'tab', 'closed this tab', PAINT));
  assert.equal(f.current(), null);
});

test('owner rules and settings normalisation', () => {
  const eps = [episode(1, [SHED.title]), episode(2, [SHED.title, PAINT.title])];
  const jp = (ep) => Object.keys(ep.places);
  assert.equal(ownerOf({ ...SHED }, eps, jp).reason, 'shared');
  assert.equal(ownerOf({ ...PAINT }, eps, jp).episode.id, 2);
  assert.equal(ownerOf({ ...INBOX }, [episode(3, [INBOX.title])], jp).reason, 'transit');
  assert.equal(ownerOf({ title: 'New Tab', url: 'newtab/' }, eps, jp).reason, 'transit');
  assert.equal(ownerOf({ ...NEWS }, eps, jp).reason, 'noOwner');
  assert.deepEqual(normaliseSettings(null), { enabled: true, awayMs: AWAY_MS, muted: [], counts: { shown: 0, caughtUp: 0, later: 0, muted: 0, expired: 0 } });
  assert.equal(normaliseSettings({ awayMs: 5 }).awayMs, MIN_AWAY_MS);
});

// ---------- last seen moves only on confirmed presence ----------

const LEFT = (sec) => ({ ...ev(sec, null, 'focus', 'left Chrome (another app in front)'), title: '', url: '' });
const BACK = (sec) => ({ ...ev(sec, null, 'focus', 'came back to Chrome'), title: '', url: '' });

test('a pass-through between two real visits does not reset the away clock', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), ev(60, 3, 'tab', null, NEWS), ev(70, 3, 'click', null, NEWS));
  // 12 minutes in: a research tab is closed, Chrome lands on the shed tab for a moment, then the news tab.
  h.feed(ev(12 * MIN, 1, 'tab', null, SHED), ev(12 * MIN + 0.5, 3, 'tab', null, NEWS));
  assert.equal(h.eng.lastSeen().get(SHED.title), h.at(60), 'the landing did not count');
  assert.ok(h.log.some((r) => r.type === 'passThrough' && r.key === SHED.title));
  h.feed(ev(25 * MIN, 1, 'tab', null, SHED));
  h.tick(25 * MIN + 5);
  assert.equal(h.eng.nudge()?.episodeId, 1, 'away measured from the last real visit (24 minutes)');
});

test('a landing followed in the same second by "left Chrome" does not count as seen', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), ev(60, 3, 'tab', null, NEWS));
  h.feed(ev(10 * MIN, 1, 'tab', null, SHED), LEFT(10 * MIN + 0.4));
  h.feed(BACK(25 * MIN)); // back in Chrome 25 minutes later, the shed tab still in front
  h.tick(25 * MIN + 5);
  assert.equal(h.eng.lastSeen().get(SHED.title), h.at(60));
  assert.equal(h.eng.nudge()?.episodeId, 1);
  assert.equal(h.eng.nudge().lastT, h.at(60));
});

test('a look that lasts the dwell (no activity) counts as seen, up to when it ends', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), ev(60, 3, 'tab', null, NEWS));
  h.feed(ev(10 * MIN, 1, 'tab', null, SHED), ev(10 * MIN + 30, 3, 'tab', null, NEWS)); // 30 s reading, no clicks
  assert.equal(h.eng.lastSeen().get(SHED.title), h.at(10 * MIN + 30));
  assert.ok(!h.log.some((r) => r.type === 'passThrough'));
  h.feed(ev(25 * MIN, 1, 'tab', null, SHED));
  h.tick(25 * MIN + 5);
  assert.equal(h.eng.nudge(), null, '14.5 minutes since that look');
  assert.equal(h.reasons().at(-1), 'notAway');
  // Leaving Chrome ends a stay: a look that ends with "left Chrome" counts up to that line.
  const f = harness();
  f.feed(ev(0, 1, 'tab', null, SHED), ev(20, 1, 'page', null, SHED), LEFT(40));
  assert.equal(f.eng.lastSeen().get(SHED.title), f.at(40));
});

test('rebuild from the log gives the same last seen as live processing', () => {
  const log = [
    ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), ev(60, 3, 'tab', null, NEWS),
    ev(12 * MIN, 1, 'tab', null, SHED), ev(12 * MIN + 0.5, 3, 'tab', null, NEWS), // pass-through
    ev(14 * MIN, 2, 'tab', null, PAINT), ev(14 * MIN + 30, 2, 'page', null, PAINT), LEFT(14 * MIN + 50), // a look, then away
    BACK(20 * MIN), ev(20 * MIN + 1, 3, 'tab', null, NEWS), ev(21 * MIN, 1, 'typed', 'typed "x" into textbox: Notes', SHED),
  ];
  const live = harness();
  for (const e of log) {
    live.eng.event(e);
    live.eng.tick(e.t + 1500); // ticks between lines must not move it
  }
  const re = harness();
  re.eng.rebuild(log);
  assert.deepEqual([...re.eng.lastSeen()].sort(), [...live.eng.lastSeen()].sort());
  assert.deepEqual(Object.fromEntries(live.eng.lastSeen()), { [SHED.title]: live.at(21 * MIN), [NEWS.title]: live.at(21 * MIN), [PAINT.title]: live.at(14 * MIN + 50) });
});

// ---------- Chrome's idle state ----------

const IDLE = (sec, text = 'went idle') => ({ ...ev(sec, null, 'idle', text), title: '', url: '' });

test('going idle ends presence: a long stay with an idle line in the middle is seen only up to that line', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), IDLE(65));
  assert.equal(h.eng.lastSeen().get(SHED.title), h.at(65), 'the stay lasted the dwell: seen up to the idle line');
  assert.equal(h.eng.front(), null, 'nothing is in front while idle');
  // A page line during the idle stretch (a page refreshing itself) moves nothing.
  h.feed(ev(10 * MIN, 1, 'page', null, SHED));
  assert.equal(h.eng.lastSeen().get(SHED.title), h.at(65));
  const short = harness();
  short.feed(ev(0, 1, 'tab', null, SHED), IDLE(2));
  assert.equal(short.eng.lastSeen().has(SHED.title), false, 'a landing of 2 s before going idle is not seen');
});

test('"active again" on the task page after being away raises after the dwell; too soon, it does not', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), IDLE(65));
  h.feed(IDLE(25 * MIN, 'active again'));
  assert.equal(h.eng.nudge(), null, 'not before the dwell');
  h.tick(25 * MIN + 4);
  const n = h.eng.nudge();
  assert.equal(n?.episodeId, 1);
  assert.equal(n.lastT, h.at(65), 'away measured from the last confirmed presence (the idle line)');
  // Presence goes on after it: one return raises at most one reminder.
  h.feed(ev(25 * MIN + 30, 1, 'click', null, SHED));
  assert.equal(h.eng.lastSeen().get(SHED.title), h.at(25 * MIN + 30));

  const soon = harness();
  soon.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), IDLE(65), IDLE(10 * MIN, 'active again'));
  soon.tick(10 * MIN + 5);
  assert.equal(soon.eng.nudge(), null);
  assert.equal(soon.reasons().at(-1), 'notAway');
});

test('a locked screen behaves like idle; an activity line also ends idle; a passing idle line with Chrome unfocused raises nothing', () => {
  const h = harness();
  h.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), IDLE(30, 'screen locked'));
  assert.equal(h.eng.lastSeen().get(SHED.title), h.at(30));
  h.feed(IDLE(40 * MIN, 'active again'));
  h.tick(40 * MIN + 5);
  assert.equal(h.eng.nudge()?.episodeId, 1);

  const a = harness();
  a.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), IDLE(65));
  a.feed(ev(30 * MIN, 1, 'click', null, SHED)); // input before Chrome's own "active again" arrives
  a.tick(30 * MIN + 5);
  assert.equal(a.eng.nudge()?.episodeId, 1, 'the click is the return');

  const u = harness();
  u.feed(ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), { ...ev(60, null, 'focus', 'left Chrome (another app in front)'), title: '', url: '' });
  u.feed(IDLE(70), IDLE(30 * MIN, 'active again')); // active in another app
  u.tick(30 * MIN + 5);
  assert.equal(u.eng.nudge(), null, 'Chrome is still not focused');
});

test('rebuild treats idle lines like live processing', () => {
  const log = [ev(0, 1, 'tab', null, SHED), ev(5, 1, 'click', null, SHED), IDLE(65), IDLE(20 * MIN, 'active again'), ev(20 * MIN + 1, 2, 'tab', null, PAINT), ev(20 * MIN + 30, 2, 'page', null, PAINT), IDLE(21 * MIN, 'screen locked')];
  const live = harness();
  for (const e of log) {
    live.eng.event(e);
    live.eng.tick(e.t + 1000);
  }
  const re = harness();
  re.eng.rebuild(log);
  assert.deepEqual(Object.fromEntries(re.eng.lastSeen()), Object.fromEntries(live.eng.lastSeen()));
  assert.deepEqual(Object.fromEntries(live.eng.lastSeen()), { [SHED.title]: live.at(65), [PAINT.title]: live.at(21 * MIN) });
});

test('a look-back merge drops a reminder waiting on the merged-away episode (not counted) and its mute; side pages own nothing', () => {
  const h = harness({ settings: { muted: [2] } });
  returnAfter(h, 25 * MIN);
  h.tick(25 * MIN + DWELL_MS / 1000);
  assert.equal(h.eng.nudge().episodeId, 1);
  // Episode 1 is merged away into episode 2.
  const two = h.episodes[1];
  h.episodes.splice(0, 2, { ...two, places: { ...two.places, [SHED.title]: 2 }, side: { [SHED.title]: true }, bursts: [0, 1, 2, 3, 4, 5] });
  h.eng.merged({ from: 1, into: 2 }, h.at(25 * MIN + 5));
  assert.equal(h.eng.nudge(), null);
  assert.equal(h.eng.badge(), '');
  assert.equal(h.log.at(-1).type, 'drop');
  assert.equal(h.log.at(-1).how, 'merged');
  assert.equal(h.eng.view().counts.expired, 0, 'not counted as expired');
  assert.deepEqual(h.eng.settings().muted, [2], 'a mute on another id stays');
  h.eng.merged({ from: 2, into: 9 }, h.at(25 * MIN + 6));
  assert.deepEqual(h.eng.settings().muted, [], 'a mute on the merged-away id goes');
  // The side page belongs to no task for reminders.
  assert.equal(ownerOf({ title: SHED.title, url: SHED.url }, h.episodes, (ep) => Object.keys(ep.places).filter((k) => !ep.side?.[k])).reason, 'noOwner');
});

test('a site hub page is owned by no task, whatever the identifying places say', () => {
  const FEED = { title: '(2) Feed | Fernhill', url: 'fernhill.example.com/feed/' };
  const GROVE = { title: 'Maple Grove | Fernhill', url: 'fernhill.example.com/groves/maple-grove/' };
  const marked = episode(1, ['Feed | Fernhill', GROVE.title], { transit: { 'Feed | Fernhill': 'hub' } });
  const all = (ep) => Object.keys(ep.places); // even a joinPlaces that lists the feed
  assert.equal(ownerOf({ ...FEED }, [marked], all).reason, 'transit');
  assert.equal(ownerOf({ ...GROVE }, [marked], all).episode.id, 1);
});
