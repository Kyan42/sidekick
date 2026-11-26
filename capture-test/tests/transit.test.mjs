// Transit pages (inboxes, file lists, calendars, new tabs) in the two-call
// step: they never join by place; bursts on nothing else go to a followed
// link's episode or to the standing Email / Calendar episode. Also the title
// refresh schedule and which lines count for an episode's sites. Made-up data.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cutBursts } from '../extension/bursts.js';
import { tabNumbers } from '../extension/note-prompt.js';
import {
  transitKindOf,
  transitOf,
  storedTransitOf,
  createPlaceBook,
  decideJoin,
  describesAt,
  placeOf,
  normTitle,
  isHubTitle,
  siteWordsOf,
  hasIdSegment,
  HUB_WORDS,
  createTwoState,
  runTwoBurst,
} from '../extension/note-two.js';
import { newRun } from '../extension/note-run.js';
import { runAll } from '../extension/note-model.js';
import { createFakeLanguageModel } from '../extension/note-dev.js';

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
let seq = 0;
function ev(sec, tabId, kind, text, { title = `Page ${tabId}`, url = `site${tabId}.example.com/p` } = {}) {
  const defaults = { click: 'clicked button: Go', tab: 'switched to this tab', page: 'read page' };
  return { id: `x${++seq}`, t: T0 + sec * 1000, tabId, title, url, kind, text: text ?? defaults[kind] ?? kind, frame: '' };
}
const burstOf = (events, index = 0) => ({ index, startT: events[0].t, endT: events.at(-1).t, endReason: 'idle', events });

function episode(id, { title = `Task ${id}`, places = {}, transit, standing, lastT = T0 } = {}) {
  return {
    id,
    ...(standing ? { standing } : {}),
    title,
    about: '',
    firstT: lastT,
    lastT,
    siteCounts: {},
    sites: [],
    places,
    placeUrls: {},
    ...(transit ? { transit } : {}), // left out: an episode stored before transit places existed
    fields: {},
    notes: ['A note.'],
    lastNote: 'A note.',
    bursts: [0],
    descriptions: [],
  };
}

const twoState = (lmOptions = {}, writer = async () => ({ ok: true, title: 'Written title', about: 'Written about.', ms: 1 })) => {
  const LM = createFakeLanguageModel({ delayMs: 0, describeInvalidAt: 0, ...lmOptions });
  return createTwoState({ LM, writer });
};
const noMatch = () => assert.fail('no match call expected');

const INBOX = { title: 'Inbox (2) - pat@example.com - Gmail', url: 'mail.google.com/mail/u/0/#inbox' };
const CHAT = { title: 'Chat with Robin - pat@example.com - Gmail', url: 'mail.google.com/mail/u/0/#chat/dm/abc' };
const MY_DRIVE = { title: 'My Drive - Google Drive', url: 'drive.google.com/drive/my-drive' };
const DECK = { title: 'Garden club talk - Google Slides', url: 'docs.google.com/presentation/d/1abc/edit' };
const CAL = { title: 'Google Calendar - Week of 5 January 2026', url: 'calendar.google.com/calendar/u/0/r/week' };

// ---------- F1: which addresses are transit ----------

test('transit addresses: mail, file lists (not single files), calendar and new tabs', () => {
  assert.equal(transitKindOf('mail.google.com/mail/u/0/#inbox'), 'mail');
  assert.equal(transitKindOf('https://mail.google.com/mail/u/1/'), 'mail'); // a scheme is stripped
  assert.equal(transitKindOf('outlook.live.com/mail/0/'), 'mail');
  assert.equal(transitKindOf('outlook.office.com/mail/inbox'), 'mail');
  assert.equal(transitKindOf('drive.google.com/drive/my-drive'), 'files');
  assert.equal(transitKindOf('drive.google.com/drive/u/1/shared-with-me'), 'files');
  assert.equal(transitKindOf('drive.google.com/file/d/1xyz/view'), null); // one file is a real page
  assert.equal(transitKindOf('calendar.google.com/calendar/u/0/r'), 'calendar');
  assert.equal(transitKindOf('newtab/'), 'newtab');
  assert.equal(transitKindOf('chrome://newtab/'), 'newtab');
  assert.equal(transitKindOf('docs.google.com/presentation/d/1abc/edit'), null);
  assert.equal(transitKindOf('notmail.google.com.example.com/'), null);
  assert.equal(transitKindOf(''), null);
});

test('a place is transit only when every line giving it has a transit address; switch lines do not count', () => {
  const book = createPlaceBook();
  const events = [
    ev(0, 1, 'tab', 'switched to this tab', { title: DECK.title, url: 'mail.google.com/mail/u/0/' }), // a stale switch line
    ev(1, 1, 'click', 'clicked link: A thread', INBOX),
    ev(2, 2, 'click', 'clicked button: Share', DECK),
    // the same title once on a mail address and once elsewhere: not transit
    ev(3, 3, 'click', 'clicked link: x', { title: 'Odd page', url: 'mail.google.com/mail/u/0/' }),
    ev(4, 3, 'click', 'clicked link: y', { title: 'Odd page', url: 'odd.example.com/' }),
  ];
  const b = burstOf(events);
  const places = book.placesOf(b);
  assert.deepEqual(transitOf(b, places), { [INBOX.title]: 'mail' });
});

test('an episode records which of its places are transit', async () => {
  const state = twoState({ matchAnswer: () => false });
  const eps = [];
  const rec = await runTwoBurst(state, burstOf([ev(0, 1, 'click', 'clicked button: New', MY_DRIVE), ev(2, 2, 'typed', 'typed "Intro" into textbox: Title', DECK)]), eps, new Map(), null);
  assert.equal(rec.how, 'new');
  assert.deepEqual(eps[0].transit, { [MY_DRIVE.title]: 'files' });
  assert.deepEqual(Object.keys(eps[0].places).sort(), [DECK.title, MY_DRIVE.title].sort());
  assert.deepEqual(rec.transit, { [MY_DRIVE.title]: 'files' });
});

// ---------- F2: transit places never join by place ----------

test('a deck made from the Drive file list does not join the episode that used the file list (failure 1)', async () => {
  // Episode 1 uploaded a file from "My Drive" earlier; now a new deck is created from the same list.
  const state = twoState({ matchAnswer: () => false });
  const eps = [episode(1, { title: 'Application form', places: { [MY_DRIVE.title]: 1, 'Apply - Example Co': 3 }, transit: { [MY_DRIVE.title]: 'files' } })];
  const burst = burstOf([ev(0, 1, 'click', 'clicked button: New', MY_DRIVE), ev(2, 2, 'typed', 'typed "Intro" into textbox: Title', DECK)]);
  const rec = await runTwoBurst(state, burst, eps, new Map(), null);
  assert.notEqual(rec.how, 'place');
  assert.equal(rec.how, 'new'); // the model was asked and said no
  // and the file list gave no "same page" score
  assert.ok(rec.candidates.every((c) => !c.reasons.some((r) => r.startsWith('same page'))));
  assert.ok(rec.candidates.every((c) => c.score < 3));
  assert.deepEqual(rec.places, []);
});

test('stored episodes without a transit map: obvious inbox, file-list and calendar titles count as transit', () => {
  const old = episode(1, { places: { [INBOX.title]: 4, [MY_DRIVE.title]: 1, [CAL.title]: 1, 'Shared with me - Google Drive': 1, 'Budget.xlsx - Google Drive': 1, [DECK.title]: 2 } });
  assert.equal(storedTransitOf(old, INBOX.title), 'mail');
  assert.equal(storedTransitOf(old, MY_DRIVE.title), 'files');
  assert.equal(storedTransitOf(old, 'Shared with me - Google Drive'), 'files');
  assert.equal(storedTransitOf(old, CAL.title), 'calendar');
  assert.equal(storedTransitOf(old, 'Budget.xlsx - Google Drive'), null); // a single file
  assert.equal(storedTransitOf(old, DECK.title), null);
  const book = createPlaceBook();
  assert.deepEqual(book.joinPlaces(old).sort(), ['Budget.xlsx - Google Drive', DECK.title].sort());
  // The fallback still applies once an old episode has gained a transit map for new bursts.
  old.transit = { 'Some new inbox': 'mail' };
  assert.ok(!book.joinPlaces(old).includes(INBOX.title));
});

// ---------- F3: bursts on transit pages only ----------

const live = (ep) => Object.keys(ep.places).filter((k) => !storedTransitOf(ep, k));

test('decideJoin, transit only: a link naming one episode wins; else the standing episode of the kind; else ask', () => {
  const eps = [episode(1, { places: { [INBOX.title]: 1 }, transit: { [INBOX.title]: 'mail' } }), episode(2, { places: { [DECK.title]: 1 } })];
  const places = [INBOX.title];
  const transit = { [INBOX.title]: 'mail' };
  // (a) link evidence naming exactly one episode
  assert.deepEqual(decideJoin({ places, transit, links: [{ episode: 2, onTask: false }], episodes: eps, livePlaces: live }), { how: 'link', episodeId: 2 });
  // (b) no standing mail episode yet: create one (episode 1 shares the inbox, but transit places never join)
  assert.deepEqual(decideJoin({ places, transit, links: [], episodes: eps, livePlaces: live }), { how: 'standing', kind: 'mail', episodeId: null });
  // (b) one exists: join it
  const withEmail = [...eps, episode(3, { standing: 'mail', title: 'Email' })];
  assert.deepEqual(decideJoin({ places, transit, links: [], episodes: withEmail, livePlaces: live }), { how: 'standing', kind: 'mail', episodeId: 3 });
  // calendar has its own
  assert.deepEqual(decideJoin({ places: [CAL.title], transit: { [CAL.title]: 'calendar' }, episodes: withEmail, livePlaces: live }), { how: 'standing', kind: 'calendar', episodeId: null });
  // (c) two links disagree: ask
  assert.deepEqual(decideJoin({ places, transit, links: [{ episode: 1 }, { episode: 2 }], episodes: eps, livePlaces: live }), { how: 'ask' });
  // (c) a file list alone has no standing episode: ask
  assert.deepEqual(decideJoin({ places: [MY_DRIVE.title], transit: { [MY_DRIVE.title]: 'files' }, episodes: eps, livePlaces: live }), { how: 'ask' });
  // (c) mail and calendar pages together: ask
  assert.deepEqual(
    decideJoin({ places: [INBOX.title, CAL.title], transit: { [INBOX.title]: 'mail', [CAL.title]: 'calendar' }, episodes: eps, livePlaces: live }),
    { how: 'ask' },
  );
  // No places at all is not "transit only": ask, as before
  assert.deepEqual(decideJoin({ places: [], transit: {}, episodes: eps, livePlaces: live }), { how: 'ask' });
});

test('decideJoin keeps the old rules for ordinary pages', () => {
  const eps = [episode(1, { places: { A: 1 } }), episode(2, { places: { B: 1 } })];
  assert.deepEqual(decideJoin({ places: ['A'], episodes: eps, livePlaces: live }), { how: 'place', episodeId: 1, places: ['A'], linkAgreed: false });
  assert.deepEqual(decideJoin({ places: ['A'], links: [{ episode: 1, onTask: true }], episodes: eps, livePlaces: live }).linkAgreed, true);
  assert.deepEqual(decideJoin({ places: ['A'], links: [{ episode: 2, onTask: true }], episodes: eps, livePlaces: live }), { how: 'ask' }); // link disagrees
  assert.deepEqual(decideJoin({ places: ['C'], links: [{ episode: 2, onTask: true }], episodes: eps, livePlaces: live }), { how: 'link', episodeId: 2 });
  assert.deepEqual(decideJoin({ places: ['A', 'B'], episodes: eps, livePlaces: live }), { how: 'ask' });
});

test('mail-only bursts create the standing Email episode, then join it, with no match call', async () => {
  const state = twoState({ matchAnswer: noMatch });
  const eps = [episode(1, { title: 'Old task', places: { [INBOX.title]: 2 } })]; // stored before transit: inbox by title
  const first = await runTwoBurst(state, burstOf([ev(0, 5, 'click', 'clicked link: A thread', INBOX)], 1), eps, new Map(), null);
  assert.equal(first.how, 'standing');
  const email = eps.find((e) => e.id === first.episode);
  assert.equal(email.standing, 'mail');
  assert.equal(email.title, 'Email');
  assert.equal(first.calls, 2); // describe, and the about text for the new episode
  const second = await runTwoBurst(state, burstOf([ev(100, 6, 'click', 'clicked button: Archive', { ...INBOX, title: 'Inbox (1) - pat@example.com - Gmail' })], 2), eps, new Map(), null);
  assert.equal(second.how, 'standing');
  assert.equal(second.episode, email.id);
  assert.equal(eps.length, 2);
});

// ---------- F4: a mixed burst ----------

test('deck tab plus a mail chat tab: joins the deck’s episode by place, even though the mail tab carries Email (failure 3)', async () => {
  const state = twoState({ matchAnswer: noMatch });
  const eps = [];
  const nums = new Map([[1, 1], [2, 2]]);
  // burst 0: working on the deck in tab 1
  const b0 = burstOf([ev(0, 1, 'typed', 'typed "Welcome" into textbox: Slide title', DECK)], 0);
  // burst 1: the inbox in tab 2 (the Email episode)
  const b1 = burstOf([ev(60, 2, 'click', 'clicked button: Archive', INBOX)], 1);
  // burst 2: share the deck, paste its link into a chat in tab 2
  const b2 = burstOf(
    [
      ev(120, 1, 'click', 'clicked button: Share', DECK),
      ev(122, 1, 'copied', 'copied "docs.google.com/presentation/d/1abc"', DECK),
      ev(125, 2, 'tab', 'switched to this tab', CHAT),
      ev(127, 2, 'pasted', 'pasted "docs.google.com/presentation/d/1abc" into textbox: Message', CHAT),
    ],
    2,
  );
  const r0 = await runTwoBurst(state, b0, eps, nums, null);
  const r1 = await runTwoBurst(state, b1, eps, nums, r0.episode);
  assert.equal(r0.how, 'new');
  assert.equal(r1.how, 'standing');
  const r2 = await runTwoBurst(state, b2, eps, nums, r1.episode);
  assert.equal(r2.how, 'place');
  assert.equal(r2.episode, r0.episode);
  assert.deepEqual(r2.places, [DECK.title]);
  // Both tabs carried an episode; only the deck tab's counted, and it agreed.
  assert.deepEqual(r2.linkFrom.map((l) => [l.episode, l.onTask]).sort(), [[r0.episode, true], [r1.episode, false]].sort());
  assert.equal(r2.linkAgreed, true);
  // The deck's title sits in one episode only.
  assert.equal(eps.filter((e) => e.places[DECK.title]).length, 1);
  assert.deepEqual(eps.find((e) => e.id === r0.episode).transit, { [CHAT.title]: 'mail' });
});

test('a page opened by a click in the inbox does not inherit the Email episode', async () => {
  const state = twoState({ matchAnswer: () => false });
  const eps = [];
  const nums = new Map([[1, 1], [2, 2]]);
  const r0 = await runTwoBurst(state, burstOf([ev(0, 1, 'click', 'clicked link: A thread', INBOX)], 0), eps, nums, null);
  assert.equal(r0.how, 'standing');
  const click = ev(60, 1, 'click', 'clicked link: docs.google.com/presentation/d/1abc', INBOX);
  const open = ev(60.5, 2, 'tab', 'opened a new tab from tab 1', { title: '', url: '' });
  const nav = { ...ev(60.8, 2, 'nav', 'went to docs.google.com/presentation/d/1abc/edit', { title: '', url: DECK.url }) };
  const page = ev(62, 2, 'page', 'read page', DECK);
  // the click is in burst 1 (mail); the deck read in burst 2
  const r1 = await runTwoBurst(state, burstOf([click], 1), eps, nums, r0.episode);
  assert.equal(r1.how, 'link'); // the mail tab still carries Email (same tab, no page change since)
  assert.equal(r1.episode, r0.episode);
  const r2 = await runTwoBurst(state, burstOf([open, nav, page], 2), eps, nums, r1.episode);
  assert.deepEqual(r2.linkFrom, []);
  assert.notEqual(r2.episode, r0.episode);
});

test('a deck opened by a click in the Drive file list joins neither by place nor by link the episode that used the list', async () => {
  const state = twoState({ matchAnswer: () => false });
  const eps = [];
  const nums = new Map([[1, 1], [2, 2]]);
  // burst 0: an application form uploads a file from My Drive (tab 1)
  const r0 = await runTwoBurst(
    state,
    burstOf([ev(0, 1, 'typed', 'typed "Pat" into textbox: Name', { title: 'Apply - Example Co', url: 'apply.example.com/form' }), ev(2, 1, 'click', 'clicked button: Upload', MY_DRIVE)], 0),
    eps,
    nums,
    null,
  );
  // burst 1: in the same tab, a click on the list opens a new deck in tab 2
  const click = ev(60, 1, 'click', 'clicked link: Garden club talk', MY_DRIVE);
  const open = ev(60.5, 2, 'tab', 'opened a new tab from tab 1', { title: '', url: '' });
  const nav = ev(60.8, 2, 'nav', `went to ${DECK.url}`, { title: '', url: DECK.url });
  const typed = ev(65, 2, 'typed', 'typed "Welcome" into textbox: Slide title', DECK);
  const r1 = await runTwoBurst(state, burstOf([click, open, nav, typed], 1), eps, nums, r0.episode);
  assert.ok(!r1.linkFrom.some((l) => l.tab === 2 && l.episode === r0.episode), JSON.stringify(r1.linkFrom));
  assert.notEqual(r1.how, 'place');
  assert.notEqual(r1.how, 'link');
  assert.notEqual(r1.episode, r0.episode);
});

// ---------- F5: title refresh ----------

test('descriptions at 1, 3, 8, then every 8 bursts', () => {
  const at = Array.from({ length: 40 }, (_, i) => i + 1).filter(describesAt);
  assert.deepEqual(at, [1, 3, 8, 16, 24, 32, 40]);
});

test('a whole run: 17 bursts on one page are described at 1, 3, 8 and 16', async () => {
  const events = Array.from({ length: 17 }, (_, i) => ev(i * 40, 1, 'click', `clicked button: Step ${i}`, { title: 'Lemon tart - Recipes' }));
  const cut = cutBursts(events, { cut: 'groups' });
  assert.equal(cut.bursts.length, 17);
  const run = newRun({ source: 'sample', cut, settings: { cut: 'groups', note: 'two' }, modelStatus: 'available', chromeMajor: 158 });
  const sizes = [];
  const writer = async (evidence, { episodeId }) => {
    const size = run.episodes.find((e) => e.id === episodeId).bursts.length;
    sizes.push(size);
    return { ok: true, title: `Title at ${size}`, about: `About at ${size}.` };
  };
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0, describeInvalidAt: 0 }), run, bursts: cut.bursts, nums: tabNumbers(events), events, writer });
  assert.deepEqual(sizes, [1, 3, 8, 16]);
  assert.equal(run.episodes[0].title, 'Title at 16');
});

test('a standing episode keeps its plain title; its about is rewritten on the same schedule', async () => {
  let n = 0;
  const writer = async () => ({ ok: true, title: `Model title ${++n}`, about: `Model about ${n}.`, ms: 1 });
  const state = twoState({ matchAnswer: noMatch }, writer);
  const eps = [];
  for (let i = 0; i < 3; i++) await runTwoBurst(state, burstOf([ev(i * 100, 1, 'click', 'clicked link: x', INBOX)], i), eps, new Map(), null);
  assert.equal(eps.length, 1);
  const email = eps[0];
  assert.equal(email.title, 'Email');
  assert.equal(email.about, 'Model about 2.'); // written at 1 and at 3
  assert.deepEqual(email.descriptions.map((d) => [d.size, d.title]), [[1, 'Email'], [3, 'Email']]);
  const cal = await runTwoBurst(state, burstOf([ev(400, 2, 'click', 'clicked button: Next week', CAL)], 3), eps, new Map(), null);
  assert.equal(cal.how, 'standing');
  assert.equal(eps.find((e) => e.id === cal.episode).title, 'Calendar');
});

// ---------- F6: sites ----------

test('an episode’s sites come from activity and page reads, not switches, navs or focus lines', async () => {
  const state = twoState({ matchAnswer: () => false });
  const eps = [];
  const burst = burstOf([
    ev(0, 9, 'tab', 'switched to this tab', { title: 'Passed by', url: 'passed.example.com/' }),
    ev(1, 8, 'tab', 'switched to this tab', { title: 'Passed too', url: 'also-passed.example.com/' }),
    ev(2, 1, 'nav', 'went to navved.example.com/', { title: '', url: 'navved.example.com/' }),
    ev(3, null, 'focus', 'came back to Chrome', { title: '', url: '' }),
    ev(4, 1, 'click', 'clicked button: Go', { title: 'Work', url: 'work.example.com/a' }),
    ev(5, 1, 'page', 'read page', { title: 'Work 2', url: 'work.example.com/b' }),
  ]);
  const rec = await runTwoBurst(state, burst, eps, new Map(), null);
  const ep = eps.find((e) => e.id === rec.episode);
  assert.deepEqual(ep.sites, ['work.example.com']);
  assert.deepEqual(ep.siteCounts, { 'work.example.com': 2 });
});

// ---------- F7: site hub pages and counters ----------

const FH = 'fernhill.example.com';
const hub = (title, host = FH) => isHubTitle(title, siteWordsOf(host));

test('a leading unread counter is not part of a place', () => {
  assert.equal(normTitle('(2) Maple Grove | Fernhill'), 'Maple Grove | Fernhill');
  assert.equal(normTitle('(99+) Maple Grove | Fernhill'), 'Maple Grove | Fernhill');
  assert.equal(normTitle('Maple Grove (2) | Fernhill'), 'Maple Grove (2) | Fernhill'); // only a leading one
  const url = `${FH}/groves/maple`;
  assert.deepEqual(placeOf({ title: '(2) Maple Grove | Fernhill', url }), { key: 'Maple Grove | Fernhill', url: null });
  // Two counters of one page: one place, and the address is not made generic by them.
  const book = createPlaceBook();
  const a = ev(0, 1, 'click', 'clicked link: a', { title: '(2) Maple Grove | Fernhill', url });
  const b = ev(1, 1, 'click', 'clicked link: b', { title: '(3) Maple Grove | Fernhill', url });
  const c = ev(2, 1, 'click', 'clicked link: c', { title: 'Maple Grove | Fernhill', url });
  book.feed([a, b, c]);
  assert.equal(book.isGeneric(url), false);
  assert.deepEqual(book.placesOf(burstOf([a, b, c])), ['Maple Grove | Fernhill']);
});

test('hub titles: only the site name and hub words are left', () => {
  assert.ok(HUB_WORDS.includes('feed') && HUB_WORDS.includes('new chat'));
  assert.equal(hub('Feed | Fernhill'), true);
  assert.equal(hub('(4) Messaging | Fernhill'), true);
  assert.equal(hub('Notifications | Fernhill'), true);
  assert.equal(hub('Search results | Fernhill'), true);
  assert.equal(hub('Fernhill'), true); // the site name alone
  assert.equal(hub('Fern Hill'), true); // the name written as two words
  assert.equal(hub('Larkspur', 'larkspur.example.com'), true);
  assert.equal(hub('Larkspur Chat', 'chat.larkspur.example.com'), true); // every label but the ending is a site word
  assert.equal(hub('New chat - Larkspur', 'larkspur.example.com'), true);
  assert.equal(hub('Maple Grove | Fernhill'), false);
  assert.equal(hub('Roofing felt prices - Larkspur', 'larkspur.example.com'), false);
  assert.equal(hub('roofing felt - Fernhill Search'), false); // it names what was searched
  assert.equal(hub('Home insurance quotes | Fernhill'), false); // a hub word inside a specific title
  assert.equal(hub('New | Fernhill'), false); // "new" alone is not a hub word, only "new chat"
  // Judged by the host's words: another brand's name is a word like any other.
  assert.equal(hub('Feed | Otterbrook'), false);
  assert.equal(hub('Feed | Otterbrook', 'otterbrook.example.org'), true);
  assert.equal(hub('Fernhill', 'www.fernhill.co.uk'), true);
  assert.equal(hub(''), false);
});

test('an address that names one thing: an id-like path segment', () => {
  assert.equal(hasIdSegment(`${FH}/messaging/thread/2-a8Fk3Lq9/`), true);
  assert.equal(hasIdSegment(`${FH}/chat/3f2a9c1e-77b0-4d1a-9e55-0c6b1d2f8a10`), true);
  assert.equal(hasIdSegment(`${FH}/c/QmFzZVNpeHR5Rm91cg`), true); // mixed case, 12+
  assert.equal(hasIdSegment(`${FH}/notifications`), false); // a long word is not an id
  assert.equal(hasIdSegment(`${FH}/messaging/`), false);
  assert.equal(hasIdSegment(`${FH}/u/0/`), false);
  assert.equal(hasIdSegment(`${FH}/feed?item=1234567`), false); // only the path counts
  assert.equal(hasIdSegment(FH), false);
});

test('a hub title is a hub place, or the address when the address names one thread', () => {
  assert.deepEqual(placeOf({ title: 'Feed | Fernhill', url: `${FH}/feed/` }), { key: 'Feed | Fernhill', url: null, hub: true });
  assert.deepEqual(placeOf({ title: '(2) Feed | Fernhill', url: `${FH}/feed/` }), { key: 'Feed | Fernhill', url: null, hub: true });
  const thread = `${FH}/messaging/thread/2-a8Fk3Lq9/`;
  assert.deepEqual(placeOf({ title: 'Messaging | Fernhill', url: thread }), { key: thread, url: thread });
  assert.deepEqual(placeOf({ title: 'Maple Grove | Fernhill', url: `${FH}/groves/1234567` }), { key: 'Maple Grove | Fernhill', url: null });
  // An address transit page keeps its own kind and title key.
  assert.deepEqual(placeOf(INBOX), { key: INBOX.title, url: null });
  const book = createPlaceBook();
  const b = burstOf([ev(0, 1, 'click', 'clicked link: a', { title: 'Feed | Fernhill', url: `${FH}/feed/` }), ev(1, 2, 'click', 'clicked link: b', INBOX), ev(2, 3, 'click')]);
  assert.deepEqual(transitOf(b, book.placesOf(b)), { 'Feed | Fernhill': 'hub', [INBOX.title]: 'mail' });
});

test('hub places never join by place and have no standing episode', () => {
  const ep = episode(1, { places: { 'Feed | Fernhill': 2, 'Maple Grove | Fernhill': 1 }, transit: { 'Feed | Fernhill': 'hub' } });
  const book = createPlaceBook();
  assert.deepEqual(book.joinPlaces(ep), ['Maple Grove | Fernhill']);
  const d = decideJoin({ places: ['Feed | Fernhill'], transit: { 'Feed | Fernhill': 'hub' }, links: [], episodes: [ep], livePlaces: book.joinPlaces });
  assert.deepEqual(d, { how: 'ask' });
});

test('memory stored before hub pages: a hub title is a hub, judged with the episode’s own sites', () => {
  const ep = episode(1, { places: { 'Feed | Fernhill': 2, '(3) Messaging | Fernhill': 1, 'Maple Grove | Fernhill': 1 } }); // no transit map
  ep.siteCounts = { [FH]: 4 };
  ep.sites = [FH];
  assert.equal(storedTransitOf(ep, 'Feed | Fernhill'), 'hub');
  assert.equal(storedTransitOf(ep, '(3) Messaging | Fernhill'), 'hub');
  assert.equal(storedTransitOf(ep, 'Maple Grove | Fernhill'), null);
  assert.deepEqual(createPlaceBook().joinPlaces(ep), ['Maple Grove | Fernhill']);
  // Another site's name is not removed: "Fernhill" alone is a hub only for an episode on that site.
  const other = episode(2, { places: { Fernhill: 1 } });
  other.siteCounts = { 'otterbrook.example.org': 1 };
  assert.equal(storedTransitOf(other, 'Fernhill'), null);
  // A stored address place is never judged by title.
  const url = episode(3, { places: { [`${FH}/feed`]: 1 } });
  url.placeUrls = { [`${FH}/feed`]: true };
  url.siteCounts = { [FH]: 1 };
  assert.equal(storedTransitOf(url, `${FH}/feed`), null);
});
