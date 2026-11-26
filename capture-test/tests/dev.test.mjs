// Tests for the dev runner's pieces: the storage stand-in and the save route.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';

import { createStorageStandIn } from '../dev/storage-stand-in.js';
import { runNameFor, allowedRequest, handleSave, MAX_BODY } from '../dev/save-route.mjs';

test('storage stand-in: get, set, remove and change events', async () => {
  const s = createStorageStandIn({ events: [{ t: 1 }] });
  assert.deepEqual(await s.local.get(['events', 'missing']), { events: [{ t: 1 }] });
  assert.deepEqual(await s.local.get('events'), { events: [{ t: 1 }] });
  assert.deepEqual(await s.local.get({ paused: false }), { paused: false });
  const seen = [];
  s.onChanged.addListener((changes, area) => seen.push([Object.keys(changes), area, changes]));
  const value = { a: 1 };
  await s.local.set({ k: value });
  value.a = 2; // stored values are copies
  assert.deepEqual(await s.local.get(['k']), { k: { a: 1 } });
  const got = await s.local.get(['k']);
  got.k.a = 3;
  assert.equal(s.peek('k').a, 1);
  await s.local.remove(['k', 'never-set']);
  assert.deepEqual(await s.local.get(['k']), {});
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0][0], ['k']);
  assert.equal(seen[0][1], 'local');
  assert.deepEqual(seen[0][2].k.newValue, { a: 1 });
  assert.ok(!('newValue' in seen[1][2].k));
});

test('save route: only private/runs/<lowercase-name>.json', () => {
  assert.equal(runNameFor('/private/runs/baseline-1.json'), 'baseline-1');
  for (const bad of [
    '/private/runs/Baseline.json',
    '/private/runs/a_b.json',
    '/private/runs/../x.json',
    '/private/runs/%2e%2e.json',
    '/private/runs/.json',
    '/private/runs/a/b.json',
    '/private/session-2.json',
    '/private/runs/a.json.bak',
    `/private/runs/${'a'.repeat(65)}.json`,
  ]) {
    assert.equal(runNameFor(bad), null, bad);
  }
});

test('save route: localhost only, matching host and origin', () => {
  const ok = { remoteAddress: '127.0.0.1', host: 'localhost:5179', origin: 'http://localhost:5179' };
  assert.ok(allowedRequest(ok, 5179));
  assert.ok(allowedRequest({ ...ok, origin: undefined }, 5179));
  assert.ok(!allowedRequest({ ...ok, remoteAddress: '10.0.0.2' }, 5179));
  assert.ok(!allowedRequest({ ...ok, host: 'evil.example:5179' }, 5179));
  assert.ok(!allowedRequest({ ...ok, origin: 'https://evil.example' }, 5179));
});

test('save route: writes inside private/runs and refuses the rest', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'note-save-'));
  const server = http.createServer(async (req, res) => {
    if (!(await handleSave(req, res, root, server.address().port))) res.writeHead(200).end('static');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const put = (p, body, headers = {}) =>
    fetch(`http://127.0.0.1:${port}${p}`, { method: 'PUT', body, headers: { host: `localhost:${port}`, ...headers } });
  try {
    const good = await put('/private/runs/baseline-1.json', '{"a":1}');
    assert.equal(good.status, 201);
    assert.equal(await readFile(path.join(root, 'private/runs/baseline-1.json'), 'utf8'), '{"a":1}');
    assert.equal((await put('/private/runs/x.json', 'not json')).status, 400);
    assert.equal((await put('/private/elsewhere.json', '{}')).status, 404);
    assert.equal((await put('/private/runs/x.json', '{}', { origin: 'https://evil.example' })).status, 403);
    assert.equal((await put('/private/runs/big.json', 'x'.repeat(MAX_BODY + 1))).status, 413);
    const get = await fetch(`http://127.0.0.1:${port}/private/runs/baseline-1.json`);
    assert.equal(await get.text(), 'static'); // other methods fall through to static serving
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("dev runner drops every line from tabs that were on this server's dev or extension pages", async () => {
  const { dropOwnTabs } = await import('../dev/own-tabs.js');
  const e = (tabId, url, kind = 'click', text = 'clicked button: Go') => ({ t: 1, tabId, url, kind, text, title: '' });
  const events = [
    e(1, 'mail.google.com/mail/u/0/'),
    e(2, 'www.example.com/'), // later goes to the runner: all its lines go
    e(2, '', 'nav', 'went to localhost:5179/dev/run.html'),
    e(2, 'localhost:5179/dev/run.html', 'page', 'read page'),
    e(3, 'localhost:5179/extension/note.html'),
    e(4, 'localhost:5179/practice/index.html'), // the practice page stays
    e(null, '', 'focus', 'left Chrome (another app in front)'),
  ];
  const out = dropOwnTabs(events);
  assert.equal(out.dropped, 4);
  assert.equal(out.tabs, 2);
  assert.deepEqual(out.events.map((x) => x.tabId), [1, 4, null]);
});

test("the dev runner's saved result has settings, subjects, prompts and raw answers, and no own-tab lines", async () => {
  const { resultFile } = await import('../dev/result-file.js');
  const { dropOwnTabs } = await import('../dev/own-tabs.js');
  const { cutBursts } = await import('../extension/bursts.js');
  const { tabNumbers } = await import('../extension/note-prompt.js');
  const { newRun } = await import('../extension/note-run.js');
  const { runAll, onModelCall } = await import('../extension/note-model.js');
  const { createFakeLanguageModel } = await import('../extension/note-dev.js');
  const { SAMPLE_EVENTS } = await import('../extension/sample-log.js');

  const own = { t: SAMPLE_EVENTS[3].t, tabId: 777, url: 'localhost:5179/dev/run.html', kind: 'click', text: 'clicked button: Run', title: '' };
  const filtered = dropOwnTabs([...SAMPLE_EVENTS, own]);
  const cut = cutBursts(filtered.events, { cut: 'groups' });
  const run = newRun({ source: 'real', cut, settings: { cut: 'groups', answer: 'subject', note: 'one' }, modelStatus: 'available', chromeMajor: 158 });
  const calls = new Map();
  const off = onModelCall((c) => calls.set(c.index, [...(calls.get(c.index) || []), c]));
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums: tabNumbers(filtered.events) });
  off();
  const out = JSON.parse(JSON.stringify(resultFile({ name: 'x', log: 'private/x.json', run, calls, events: filtered.events, own: filtered })));
  assert.equal(out.droppedOwnTabLines, 1);
  assert.equal(out.settings.cut, 'groups');
  assert.equal(out.settings.answer, 'subject');
  assert.equal(out.bursts.length, cut.bursts.length);
  for (const b of out.bursts) {
    assert.ok(typeof b.prompt === 'string' && typeof b.rawAnswer === 'string');
    assert.ok(Number.isInteger(b.tabs));
    if (b.result) assert.ok(b.result.subject && b.result.title && b.result.note);
    else assert.ok(b.failure.code);
  }
  assert.ok(out.episodes.length && out.episodes.every((e) => Array.isArray(e.bursts)));
});

test("the dev runner's saved result for the two-call step has every call's prompt and answer", async () => {
  const { resultFile } = await import('../dev/result-file.js');
  const { cutBursts } = await import('../extension/bursts.js');
  const { tabNumbers } = await import('../extension/note-prompt.js');
  const { newRun } = await import('../extension/note-run.js');
  const { runAll, onModelCall } = await import('../extension/note-model.js');
  const { createFakeLanguageModel } = await import('../extension/note-dev.js');
  const { SAMPLE_EVENTS } = await import('../extension/sample-log.js');
  const cut = cutBursts(SAMPLE_EVENTS, { cut: 'groups' });
  const run = newRun({ source: 'real', cut, settings: { cut: 'groups', note: 'two' }, modelStatus: 'available', chromeMajor: 158 });
  const calls = new Map();
  const off = onModelCall((c) => calls.set(c.index, [...(calls.get(c.index) || []), c]));
  await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums: tabNumbers(SAMPLE_EVENTS), events: SAMPLE_EVENTS });
  off();
  const own = { events: SAMPLE_EVENTS, dropped: 0, tabs: 0 };
  const out = JSON.parse(JSON.stringify(resultFile({ name: 'x', log: 'private/x.json', run, calls, events: SAMPLE_EVENTS, own })));
  assert.equal(out.settings.note, 'two');
  for (const b of out.bursts) {
    assert.ok(b.describe && b.describe.prompt.startsWith('Activity, ') && typeof b.describe.rawAnswer === 'string');
    if (!b.result) continue;
    assert.ok(['place', 'link', 'standing', 'match', 'new'].includes(b.how));
    assert.equal(b.decision.episode, b.result.episode);
    for (const c of b.candidates) assert.ok(c.prompt.startsWith('Task: "') && typeof c.rawAnswer === 'string' && typeof c.same === 'boolean');
    assert.ok(b.stopAtFirstTrue <= b.candidates.length);
  }
  assert.ok(out.bursts.some((b) => b.candidates.length));
  for (const e of out.episodes) {
    assert.ok(e.descriptions.length >= 1 && e.descriptions.every((d) => d.prompt?.startsWith('Pages:') && typeof d.rawAnswer === 'string'));
    assert.ok(e.places && Object.keys(e.places).length);
  }
});
