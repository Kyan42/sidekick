import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  copyPasteLoop, unfinishedForm, repeatedLookup, tabPingPong, stalledField, absenceReturn,
  gate, activeMs, loadEvents, SEC, MIN,
} from './detect.mjs';

const TABS = {
  doc: 'docs.google.com/document/d/1/edit',
  site: 'example.com/form',
  shop: 'shop.test/item/9',
  mail: 'mail.google.com/mail/u/0/',
  other: 'news.test/',
};
let n = 0;
const ids = { doc: 1, site: 2, shop: 3, mail: 4, other: 5 };
const ev = (s, tab, kind, text = '', url) => ({ id: `e${n++}`, t: s * SEC, tabId: ids[tab] ?? null, title: '', url: url ?? TABS[tab] ?? '', kind, text, frame: '' });
const sw = (s, tab) => ev(s, tab, 'tab', 'switched to this tab');

function transfers(count, gapS, start = 0) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const s = start + i * gapS;
    out.push(sw(s, 'doc'), ev(s + 2, 'doc', 'copied', `copied "row ${i}"`), sw(s + 4, 'site'), ev(s + 6, 'site', 'pasted', `pasted "row ${i}" into text field: Name`));
  }
  return out;
}

test('copy-paste loop: fires on 3 in 5 min, silent on 3 spread over 15 min', () => {
  const pos = copyPasteLoop(transfers(3, 30));
  assert.equal(pos.length, 1);
  assert.match(pos[0].reason, /docs\.google\.com and example\.com \(3 times/);
  assert.equal(copyPasteLoop(transfers(3, 6 * 60)).length, 0);
});

test('unfinished form: fires on return after 10+ min, silent if submitted or short absence', () => {
  const base = [ev(0, 'site', 'typed', 'typed "Sam" into text field: Name'), sw(10, 'other'), ev(20, 'other', 'click', 'clicked link: x')];
  const pos = unfinishedForm([...base, sw(11 * 60, 'site')]);
  assert.equal(pos.length, 1);
  assert.match(pos[0].reason, /example\.com after 11 min \(1 field/);
  assert.equal(unfinishedForm([...base, sw(5 * 60, 'site')]).length, 0);
  const submitted = [ev(0, 'site', 'typed', 'typed "Sam" into text field: Name'), ev(5, 'site', 'submitted', 'submitted form (3 fields)'), sw(10, 'other'), sw(11 * 60, 'site')];
  assert.equal(unfinishedForm(submitted).length, 0);
});

test('repeated lookup: same search 2+ min apart fires; 1 min apart does not; page reopened from 2 tabs fires', () => {
  const q = (s, text) => ev(s, 'mail', 'enter', `pressed Enter in searchbox: Search mail with "${text}"`);
  assert.equal(repeatedLookup([q(0, 'Uber receipt'), q(180, 'uber  receipt!')]).length, 1);
  assert.equal(repeatedLookup([q(0, 'uber receipt'), q(60, 'uber receipt')]).length, 0);
  const nav = (s, tab) => ev(s, tab, 'nav', 'went to shop.test/item/9', TABS.shop);
  assert.equal(repeatedLookup([nav(0, 'shop'), nav(60, 'other'), nav(120, 'shop')]).length, 1);
  assert.equal(repeatedLookup([nav(0, 'shop'), nav(60, 'shop'), nav(120, 'shop')]).length, 0, 'one tab only');
  assert.equal(repeatedLookup([nav(0, 'shop'), nav(20 * 60, 'other'), nav(40 * 60, 'shop')]).length, 0, 'outside 30 min');
});

test('tab ping-pong: 8 switches in 3 min fires; with a paste in between it does not', () => {
  const pp = [];
  for (let i = 0; i <= 8; i++) pp.push(sw(i * 10, i % 2 ? 'shop' : 'other'));
  const pos = tabPingPong(pp);
  assert.equal(pos.length, 1);
  assert.match(pos[0].reason, /8 times/);
  const withPaste = [...pp.slice(0, 4), ev(35, 'shop', 'pasted', 'pasted "x" into text field: q'), ...pp.slice(4)];
  assert.equal(tabPingPong(withPaste).length, 0);
});

test('stalled field: 3 typed bursts in a long field then 45 s idle fires; short field or 30 s idle does not', () => {
  const long = (s) => ev(s, 'site', 'typed', 'typed "some words" into text field: Message');
  const after = (s) => ev(s, 'site', 'click', 'clicked button: Send');
  assert.equal(stalledField([long(0), long(10), long(20), after(70)]).length, 1);
  assert.equal(stalledField([long(0), long(10), long(20), after(50)]).length, 0, '30 s idle');
  const short = (s) => ev(s, 'site', 'typed', 'typed "Sam" into text field: Name');
  assert.equal(stalledField([short(0), short(10), short(20), after(70)]).length, 0, 'short field');
  assert.equal(stalledField([long(0), long(10), long(20), ev(25, null, 'focus', 'left Chrome (another app in front)'), after(90)]).length, 0, 'left Chrome');
});

test('absence return: 30+ min gap fires once; 20 min gap does not', () => {
  assert.equal(absenceReturn([sw(0, 'doc'), sw(31 * 60, 'doc'), sw(31 * 60 + 5, 'site')]).length, 1);
  assert.equal(absenceReturn([sw(0, 'doc'), sw(20 * 60, 'doc')]).length, 0);
});

const det = (s, kind, key, tabs = [ids.site]) => ({ t: s * SEC, kind, key, tabs, reason: 'r' });

test('gating: waits for a 5 s pause, drops if the person leaves the tab group', () => {
  const evs = [ev(0, 'site', 'typed', 'typed "a" into text field: x'), ev(3, 'site', 'typed', 'typed "b" into text field: x'), ev(6, 'site', 'typed', 'typed "c" into text field: x'), ev(20, 'site', 'click', 'clicked')];
  const [o] = gate([det(0, 'copy-paste-loop', 'k')], evs);
  assert.equal(o.at, 11 * SEC);
  const leave = [ev(0, 'site', 'typed', 'x'), ev(2, 'other', 'tab', 'switched to this tab')];
  assert.equal(gate([det(0, 'copy-paste-loop', 'k')], leave).length, 0);
});

test('gating: 10 min cooldown, once per key, priority on a shared pause', () => {
  const evs = [ev(0, 'site', 'click'), ev(60 * 60, 'site', 'click')];
  const offers = gate([det(0, 'tab-ping-pong', 'a'), det(0, 'unfinished-form', 'b'), det(5 * 60, 'copy-paste-loop', 'c'), det(11 * 60, 'copy-paste-loop', 'c'), det(22 * 60, 'copy-paste-loop', 'c'), det(23 * 60, 'stalled-field', 'd')], evs);
  // c at 22 min is a repeat key (dropped); d at 23 min is 12 min after c, so allowed
  assert.deepEqual(offers.map((o) => o.key), ['b', 'c', 'd']);
  assert.equal(offers[0].kind, 'unfinished-form', 'priority 2 beats 4');
  assert.equal(offers[1].t, 11 * 60 * SEC, 'cooldown dropped the 5-min one');
});

test('activeMs and loadEvents', () => {
  assert.equal(activeMs([{ t: 0 }, { t: 60 * SEC }, { t: 10 * MIN }, { t: 10 * MIN + 30 * SEC }]), 90 * SEC);
  assert.equal(loadEvents({ events: [{ t: 2 }, { t: 1 }] })[0].t, 1);
  assert.equal(loadEvents([{ t: 5 }]).length, 1);
});
