// The server's run routes and module serving, against a temp data folder
// (never the private one) on a free port.
//   node --test app/dev/evals/*.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, copyFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let dir;
let child;
let base;

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'sidekick-evals-'));
  copyFileSync(path.join(here, 'fixtures', 'sample-day.json'), path.join(dir, 'day-sample.json'));
  child = spawn(process.execPath, [path.join(here, 'serve.mjs'), '0', dir], { stdio: ['ignore', 'pipe', 'inherit'] });
  base = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out);
      if (m) resolve(`http://127.0.0.1:${m[1]}`);
    });
    child.on('exit', () => reject(new Error('server exited')));
  });
});
after(() => {
  child?.kill();
  rmSync(dir, { recursive: true, force: true });
});

/** A raw request, so paths reach the server exactly as written (no URL clean-up by fetch). */
function raw(method, p, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}${p}`, { method, path: p }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const runBody = (day, name, extra = {}) => JSON.stringify({ version: 1, kind: 'sidekick-replay-run', day, name, state: 'running', progress: { done: 1, total: 12 }, bursts: [], episodes: [], calls: [], ...extra });

test('serves the run page, the core and the allowed extension modules as JavaScript', async () => {
  for (const p of ['/run.html', '/run.js', '/replay-core.mjs', '/capture-test/extension/note-two.js', '/capture-test/extension/note-session.js', '/capture-test/extension/note-prompt.js', '/capture-test/extension/bursts.js']) {
    const r = await raw('GET', p);
    assert.equal(r.status, 200, p);
    assert.match(r.type, p.endsWith('.html') ? /^text\/html/ : /^text\/javascript/, p);
  }
  // Not on the allow-list, or trying to leave it.
  for (const p of ['/capture-test/extension/note.js', '/capture-test/extension/sw.js', '/capture-test/extension/manifest.json', '/capture-test/extension/%2e%2e/tests/index.js', '/capture-test/extension/../extension/sw.js', '/capture-test/private/x.json', '/serve.mjs', '/match-table.mjs']) {
    assert.equal((await raw('GET', p)).status, 404, p);
  }
  assert.equal((await raw('PUT', '/capture-test/extension/note-two.js', 'x')).status, 405);
});

test('PUT and GET a run; the write is atomic and the list shows it', async () => {
  let r = await raw('PUT', '/api/run/day-sample/first', runBody('day-sample', 'first'));
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.text).file, 'run-day-sample-first.json');
  r = await raw('PUT', '/api/run/day-sample/first', runBody('day-sample', 'first', { state: 'done', finished: true }));
  assert.equal(r.status, 200); // overwrite is fine
  r = await raw('GET', '/api/run/day-sample/first');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.text).state, 'done');
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'run-day-sample-first.json'), 'utf8')).finished, true);
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('.')), [], 'no temp files left');
  const list = JSON.parse((await raw('GET', '/api/runs')).text);
  assert.deepEqual(list.runs.map((x) => [x.file, x.day, x.name, x.state]), [['run-day-sample-first.json', 'day-sample', 'first', 'done']]);
  assert.equal((await raw('GET', '/api/run/day-sample/nope')).status, 404);
  // The day list still shows only days.
  assert.deepEqual(JSON.parse((await raw('GET', '/api/days')).text).days.map((d) => d.name), ['day-sample']);
});

test('run names are cleaned; bodies must match the route', async () => {
  for (const p of ['/api/run/day-sample/..', '/api/run/day-sample/.hidden', '/api/run/day-sample/a%2Fb', '/api/run/..%2F..%2Fx/y', '/api/run/day-sample/a%00b', `/api/run/day-sample/${'x'.repeat(81)}`]) {
    // 400, or 405 when the URL parser has already folded ".." away (then no run route matches).
    const { status } = await raw('PUT', p, runBody('day-sample', 'x'));
    assert.ok(status === 400 || status === 405, `${p}: ${status}`);
  }
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('run-')), ['run-day-sample-first.json']);
  assert.equal((await raw('PUT', '/api/run/day-sample/two', runBody('day-sample', 'other'))).status, 400);
  assert.equal((await raw('PUT', '/api/run/day-sample/two', runBody('day-other', 'two'))).status, 400);
  assert.equal((await raw('PUT', '/api/run/day-sample/two', '{not json')).status, 400);
  assert.equal((await raw('PUT', '/api/run/day-sample/two', JSON.stringify({ version: 1, day: 'day-sample', name: 'two' }))).status, 400); // no kind
  assert.equal((await raw('DELETE', '/api/run/day-sample/first')).status, 405);
  // "run-day-sample-a-b.json" is day "day-sample", run "a-b" or day "day-sample-a", run "b": never mixed up.
  assert.equal((await raw('PUT', '/api/run/day-sample/a-b', runBody('day-sample', 'a-b'))).status, 200);
  assert.equal((await raw('GET', '/api/run/day-sample-a/b')).status, 404);
  assert.equal((await raw('PUT', '/api/run/day-sample-a/b', runBody('day-sample-a', 'b'))).status, 409);
  assert.ok(!readdirSync(dir).some((f) => f.includes('..') || f.includes('/')));
});

test('labels still save atomically and read back', async () => {
  const labels = { version: 1, day: 'day-sample', savedAt: 5, tasks: [], bursts: {} };
  assert.equal((await raw('PUT', '/api/labels/day-sample', JSON.stringify(labels))).status, 200);
  assert.deepEqual(JSON.parse((await raw('GET', '/api/labels/day-sample')).text), labels);
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('.')), []);
  assert.equal((await raw('PUT', '/api/labels/day-sample', JSON.stringify({ ...labels, day: 'x' }))).status, 400);
  assert.equal(JSON.parse((await raw('GET', '/api/days')).text).days[0].labelled, true);
});

test('the run file of a big run fits under the cap (several MB)', async () => {
  const calls = Array.from({ length: 3000 }, (_, i) => ({ n: i, kind: 'match', prompt: 'p'.repeat(1000) }));
  const r = await raw('PUT', '/api/run/day-sample/big', runBody('day-sample', 'big', { calls }));
  assert.equal(r.status, 200);
});
