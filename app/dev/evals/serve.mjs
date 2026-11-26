// Server for the labelling page and the run page. Localhost only, no dependencies.
//   node app/dev/evals/serve.mjs [port=5193] [dataDir=capture-test/private/evals]
// (port 0 picks a free port; the line printed at start says which.)
// It serves the pages in this folder and a small API over dataDir:
//   GET /api/days               the day-*.json files in dataDir, and whether each has labels
//   GET /api/day/<name>         the debug export <dataDir>/<name>.json
//   GET /api/labels/<name>      <dataDir>/labels-<name>.json, or null when there are none yet
//   PUT /api/labels/<name>      writes it (temp file, then rename)
//   GET /api/runs               the run-*.json files: name, day, state, progress
//   GET /api/run/<day>/<run>    <dataDir>/run-<day>-<run>.json
//   PUT /api/run/<day>/<run>    writes it (temp file, then rename; overwrites)
// <name> and <day> are file stems, e.g. "day-2026-11-22"; <run> a short name.
// Pages: / (labelling), /run.html (re-run a day with the real model, see run.js).
// The extension modules the run page imports are served read-only from
// /capture-test/extension/ (an allow-list, below). The data never leaves this machine.
import { createServer } from 'node:http';
import { readFile, writeFile, readdir, rename, unlink, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const port = Number(process.argv[2] || process.env.PORT || 5193);
const dataDir = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, 'capture-test', 'private', 'evals');
const STATIC = new Set(['index.html', 'label.js', 'label.css', 'run.html', 'run.js', 'replay-core.mjs', 'note-variants.mjs']);
// What replay-core.mjs imports, and nothing else, from capture-test/extension/.
const EXT_PREFIX = '/capture-test/extension/';
const EXT_DIR = path.join(root, 'capture-test', 'extension');
const EXT_FILES = new Set(['note-two.js', 'note-session.js', 'note-prompt.js', 'bursts.js']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const MAX_BODY = 5 * 1024 * 1024; // labels
const MAX_RUN_BODY = 40 * 1024 * 1024; // a run file holds every prompt and answer
let tmpCount = 0;

const send = (res, code, body, type = 'application/json; charset=utf-8') =>
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(body);
const json = (res, code, value) => send(res, code, JSON.stringify(value));

/** A safe file stem, or null. */
function cleanName(raw) {
  let name;
  try {
    name = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (name.endsWith('.json')) name = name.slice(0, -5);
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.startsWith('.')) return null;
  return name;
}
/** A path directly inside dataDir, or null. */
function inData(file) {
  const p = path.resolve(dataDir, file);
  return path.dirname(p) === dataDir ? p : null;
}
const exists = (p) => stat(p).then((s) => s.isFile(), () => false);

async function listDays() {
  let names;
  try {
    names = await readdir(dataDir);
  } catch {
    return { dataDir, days: [], missing: true };
  }
  const days = [];
  for (const f of names.filter((n) => /^day-[A-Za-z0-9._-]+\.json$/.test(n)).sort()) {
    const name = f.slice(0, -5);
    days.push({ name, labelled: await exists(path.join(dataDir, `labels-${name}.json`)) });
  }
  return { dataDir, days };
}

async function readBody(req, max = MAX_BODY) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw Object.assign(new Error('too large'), { code: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function putLabels(req, res, name) {
  const file = inData(`labels-${name}.json`);
  if (!file) return json(res, 400, { error: 'bad name' });
  let labels;
  try {
    labels = JSON.parse(await readBody(req));
  } catch (e) {
    return json(res, e.code === 413 ? 413 : 400, { error: e.code === 413 ? 'too large' : 'not JSON' });
  }
  if (!labels || typeof labels !== 'object' || labels.version !== 1 || labels.day !== name || !Array.isArray(labels.tasks) || !labels.bursts || typeof labels.bursts !== 'object') {
    return json(res, 400, { error: 'not a version 1 labels file for this day' });
  }
  // The temp name starts with a dot so /api/days never lists it.
  try {
    await writeAtomic(file, `labels-${name}.json`, JSON.stringify(labels, null, 2) + '\n');
  } catch (e) {
    return json(res, 500, { error: `could not write: ${e.code || e.message}` });
  }
  return json(res, 200, { ok: true, savedAt: labels.savedAt ?? null });
}

/** Writes JSON text to a file in dataDir: a dot-named temp file, then rename. */
async function writeAtomic(file, base, text) {
  const tmp = inData(`.${base}.${process.pid}.${Date.now()}.${++tmpCount}.tmp`);
  try {
    await writeFile(tmp, text);
    await rename(tmp, file);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
}

/** A run name: as a file stem, but short. */
const cleanRunName = (raw) => {
  const name = cleanName(raw);
  return name && name.length <= 80 ? name : null;
};
const runFile = (day, run) => inData(`run-${day}-${run}.json`);

async function putRun(req, res, day, run) {
  const file = runFile(day, run);
  if (!file) return json(res, 400, { error: 'bad name' });
  let data;
  try {
    data = JSON.parse(await readBody(req, MAX_RUN_BODY));
  } catch (e) {
    return json(res, e.code === 413 ? 413 : 400, { error: e.code === 413 ? 'too large' : 'not JSON' });
  }
  if (!data || typeof data !== 'object' || data.version !== 1 || data.kind !== 'sidekick-replay-run' || data.day !== day || data.name !== run) {
    return json(res, 400, { error: 'not a version 1 run file for this day and name' });
  }
  // Never overwrite another day's run whose names join to the same file name.
  const old = await readFile(file, 'utf8').then((t) => JSON.parse(t), () => null);
  if (old && (old.day !== day || old.name !== run)) return json(res, 409, { error: 'that file holds another run' });
  try {
    await writeAtomic(file, path.basename(file), JSON.stringify(data, null, 1) + '\n');
  } catch (e) {
    return json(res, 500, { error: `could not write: ${e.code || e.message}` });
  }
  return json(res, 200, { ok: true, file: path.basename(file) });
}

async function listRuns() {
  let names;
  try {
    names = await readdir(dataDir);
  } catch {
    return { dataDir, runs: [], missing: true };
  }
  const runs = [];
  for (const f of names.filter((n) => /^run-[A-Za-z0-9._-]+\.json$/.test(n)).sort()) {
    const entry = { file: f };
    try {
      const d = JSON.parse(await readFile(path.join(dataDir, f), 'utf8'));
      Object.assign(entry, { day: d.day, name: d.name, state: d.state, finished: !!d.finished, progress: d.progress ?? null, savedAt: d.savedAt ?? null, settings: d.settings ?? null });
    } catch {
      entry.unreadable = true;
    }
    runs.push(entry);
  }
  return { dataDir, runs };
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p === '/api/days' && req.method === 'GET') return json(res, 200, await listDays());
    if (p === '/api/runs' && req.method === 'GET') return json(res, 200, await listRuns());
    // The research "decide" prompts for every stored task of every day file: what the on-device
    // model would be asked when a task is left. Built here so the page needs only LanguageModel.
    if (p === '/api/decide-prompts' && req.method === 'GET') {
      const R = await import(`../../src/research.js?v=${Date.now()}`); // re-read on every call, so a prompt edit needs no restart
      const { pageTitles } = await import('../../src/pipeline.js');
      const out = { system: R.DECIDE_SYSTEM, schema: R.DECIDE_SCHEMA, personSystem: R.PERSON_SYSTEM ?? null, personSchema: R.PERSON_SCHEMA ?? null, tasks: [] };
      for (const { name } of (await listDays()).days) {
        const day = JSON.parse(await readFile(inData(`${name}.json`), 'utf8'));
        for (const ep of day.episodes || []) {
          if (ep.standing) continue;
          const doc = { title: ep.title ?? '', about: ep.about ?? '', pages: pageTitles(ep, 8) };
          out.tasks.push({ day: name, id: ep.id, bursts: (ep.bursts || []).length, doc, prompt: R.buildDecidePrompt(doc) });
        }
      }
      return json(res, 200, out);
    }
    // The code check on decide answers: POST [{ doc, out }] -> [{ ok, kind, subject, reasons }].
    if (p === '/api/decide-check' && req.method === 'POST') {
      const R = await import(`../../src/research.js?v=${Date.now()}`);
      const rows = JSON.parse(await readBody(req));
      return json(res, 200, rows.map((r) => R.checkDecision(r.out, r.doc)));
    }
    if (p === '/api/never' && req.method === 'GET') {
      {
        {
        }
      }
      return json(res, 200, out);
    }
    const r = /^\/api\/run\/([^/]+)\/([^/]+)$/.exec(p);
    if (r) {
      const day = cleanName(r[1]);
      const run = cleanRunName(r[2]);
      if (!day || !run) return json(res, 400, { error: 'bad name' });
      if (req.method === 'PUT') return await putRun(req, res, day, run);
      if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });
      const file = runFile(day, run);
      if (!file) return json(res, 400, { error: 'bad name' });
      let text;
      try {
        text = await readFile(file, 'utf8');
      } catch {
        return json(res, 404, { error: 'no such run' });
      }
      // "run-a-b-c.json" could be day "a-b", run "c" or day "a", run "b-c": the file says which.
      let d;
      try {
        d = JSON.parse(text);
      } catch {
        return json(res, 500, { error: 'run file is not JSON' });
      }
      if (d?.day !== day || d?.name !== run) return json(res, 404, { error: 'no such run' });
      return send(res, 200, text);
    }
    if (p.startsWith(EXT_PREFIX)) {
      if (req.method !== 'GET') return send(res, 405, 'method not allowed', 'text/plain');
      const f = p.slice(EXT_PREFIX.length);
      if (!EXT_FILES.has(f)) return send(res, 404, 'not found', 'text/plain');
      return send(res, 200, await readFile(path.join(EXT_DIR, f)), TYPES['.js']);
    }
    const m = /^\/api\/(day|labels)\/([^/]+)$/.exec(p);
    if (m) {
      const name = cleanName(m[2]);
      if (!name) return json(res, 400, { error: 'bad name' });
      if (m[1] === 'day') {
        if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });
        const file = inData(`${name}.json`);
        if (!file) return json(res, 400, { error: 'bad name' });
        try {
          return send(res, 200, await readFile(file));
        } catch {
          return json(res, 404, { error: 'no such day' });
        }
      }
      if (req.method === 'PUT') return await putLabels(req, res, name);
      if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });
      const file = inData(`labels-${name}.json`);
      if (!file) return json(res, 400, { error: 'bad name' });
      try {
        return send(res, 200, await readFile(file));
      } catch {
        return json(res, 200, null); // no labels yet
      }
    }
    if (req.method !== 'GET') return send(res, 405, 'method not allowed', 'text/plain');
    const f = p === '/' ? 'index.html' : p.slice(1);
    if (!STATIC.has(f)) return send(res, 404, 'not found', 'text/plain');
    return send(res, 200, await readFile(path.join(here, f)), TYPES[path.extname(f)]);
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: String(e?.message || e) });
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log(`sidekick evals: http://127.0.0.1:${server.address().port}/`);
  console.log(`data folder: ${dataDir}`);
});
