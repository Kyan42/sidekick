// The scripted test loop: plays a fixed browsing session against made-up
// sites with the real extension loaded, then scores what it captured and how
// the bursts were filed. The browser actions never vary, so a change in the
// numbers comes from a change in the code (capture, cutting or filing).
//
//   node app/dev/loop/run.mjs [scenario] [--headed] [--no-frames] [--full-text] [--note="what changed"]
//     scenario     a file in scenarios/ (default: first)
//     --headed     show the browser window
//     --no-frames  skip the screenshots and the video
//     --full-text  build with content.js's full-text experiment on (every page read
//                  also logs the page's whole text); the run is named <scenario>-fulltext
//     --note       saved with this run's figures in out/history.jsonl
//
// Steps:
//   1. Build the extension from the code now into out/ext (no cloud config).
//   2. Launch Playwright's Chromium with it; every request goes to sites.mjs,
//      anything else is aborted.
//   3. Play the scenario with real mouse and keyboard input.
//   4. Read the events the extension stored.
//   5. Time warp: each step's `gap` (and `wait` steps) adds pretend time to
//      every later event, so an hour of use runs in a few minutes. Cutting is
//      done offline, on the timestamps, so this is safe.
//   6. File the events with the live pipeline and the fake model (as
//      evals/make-return-day.mjs does), and label every event with the task of
//      the latest step on its tab; a burst takes its events' majority task.
//   7. Report: capture checks (expected lines found, planted secrets leaked,
//      lines per burst), then the scoreboard rows for the day, then the
//      bursts. Writes out/day-<name>.json and out/labels-day-<name>.json (so
//      `node app/dev/evals/scoreboard.mjs --data=app/dev/loop/out` reads them),
//      out/<name>/report.html, out/<name>/run.mp4, and appends to history.jsonl.
//
// There is no real model here (Playwright's Chromium has none): notes come
// from the fake model, so the "rules, no" and "rules, oracle" rows are the ones
// to read. For real-model scores, run the day file through evals/run.html in
// your own Chrome.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, appendFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SITES, HOSTS } from './sites.mjs';
import { liveRun } from '../../tests/helpers.mjs';
import { scoreDay, printDay } from '../evals/scoreboard.mjs';
import { renderLine, tabNumbers } from '../../../capture-test/extension/note-prompt.js';
import { DESCRIBE_SYSTEM } from '../../../capture-test/extension/note-two.js';
import { QUOTA_SHARE } from '../../../capture-test/extension/note-session.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..', '..');
const OUT = path.join(HERE, 'out');

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')).map(([k, ...v]) => [k, v.length ? v.join('=') : true]));
const scenarioName = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'first';
const scenario = await import(pathToFileURL(path.join(HERE, 'scenarios', `${scenarioName}.mjs`)));
const frames = !flags['no-frames'];
const fullText = !!flags['full-text'];
const runName = `${scenario.name}${fullText ? '-fulltext' : ''}`;
const INPUT_QUOTA = 9216; // Gemini Nano's input quota as seen in Chrome (the fake model uses the same)
const tokensOf = (text) => Math.ceil(String(text).length / 4); // rough: about 4 characters a token

const ms = (s) => {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)$/.exec(String(s));
  if (!m) throw new Error(`not a duration: ${s}`);
  return Number(m[1]) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[m[2]];
};
const sleep = (n) => new Promise((r) => setTimeout(r, n));

// ---------- 1. build ----------
const extDir = path.join(OUT, 'ext');
rmSync(extDir, { recursive: true, force: true });
execFileSync(process.execPath, [path.join(APP, 'build.mjs')], { env: { ...process.env, SIDEKICK_OUT: extDir, SIDEKICK_NO_CLOUD: '1', ...(fullText ? { SIDEKICK_FULL_TEXT: '1' } : {}) }, stdio: 'pipe' });

// ---------- 2. launch ----------
const runDir = path.join(OUT, runName);
const frameDir = path.join(runDir, 'frames');
rmSync(runDir, { recursive: true, force: true });
mkdirSync(frameDir, { recursive: true });

const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: !flags.headed,
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
});
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
let aborted = 0;
await ctx.route('**/*', (route) => {
  const u = new URL(route.request().url());
  const html = SITES[u.origin + u.pathname];
  if (html) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
  if (HOSTS.has(u.host)) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
  aborted++;
  return route.abort();
});
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
for (const p of ctx.pages()) await p.close().catch(() => {}); // the blank start tab

// ---------- 3. play ----------
const tabs = new Map(); // name -> { page, tabId }
const marks = []; // time warp: { at, add }
const stepLog = []; // { i, task, tab, tabId, start, end, actions: [] }
let frameNo = 0;

async function activeTabId() {
  return sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id ?? null);
}

async function shot(page, caption) {
  if (!frames) return;
  try {
    await page.evaluate((text) => {
      const d = document.createElement('div');
      d.id = '__loop_caption';
      d.textContent = text;
      d.setAttribute('aria-hidden', 'true');
      d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;padding:10px 16px;background:rgba(0,0,0,.78);color:#fff;font:600 15px system-ui;z-index:2147483647;pointer-events:none';
      document.documentElement.appendChild(d);
    }, caption);
    await page.screenshot({ path: path.join(frameDir, `${String(++frameNo).padStart(4, '0')}.png`) });
    await page.evaluate(() => document.getElementById('__loop_caption')?.remove());
  } catch {
    /* a page mid-navigation: skip the frame */
  }
}

let stepNo = 0;
for (const step of scenario.steps) {
  if (step.wait) {
    marks.push({ at: Date.now(), add: ms(step.wait) });
    const any = [...tabs.values()].at(-1)?.page;
    if (any) await shot(any, `… ${step.wait} later …`);
    await sleep(1500);
    continue;
  }
  stepNo++;
  const rec = { i: stepNo, task: step.task ?? null, tab: step.tab, start: Date.now(), actions: [] };
  stepLog.push(rec);
  let t = tabs.get(step.tab);
  if (!t) {
    const page = await ctx.newPage();
    t = { page, tabId: null };
    tabs.set(step.tab, t);
  } else {
    await t.page.bringToFront();
  }
  const page = t.page;
  const caption = (what) => `Step ${stepNo} · task ${rec.task ?? '-'} · tab "${step.tab}" · ${what}`;
  if (step.open) {
    await page.goto(step.open);
    rec.actions.push(`opened ${step.open.replace(/^https:\/\//, '')}`);
  }
  await page.bringToFront();
  await sleep(1400); // the page read happens 1.2 s after load
  t.tabId = (await activeTabId()) ?? t.tabId;
  rec.tabId = t.tabId;
  await shot(page, caption(step.open ? `open ${new URL(step.open).host}` : 'switch to tab'));

  const act = async (what, fn) => {
    rec.actions.push(what);
    await fn();
    await sleep(350);
    await shot(page, caption(what));
  };
  const field = (label) => page.getByLabel(label, { exact: false }).first();
  const api = {
    type: (label, text, { append = false } = {}) =>
      act(`type "${text.length > 40 ? `${text.slice(0, 40)}…` : text}" into ${label}`, async () => {
        await field(label).click();
        if (append) await page.keyboard.press('ControlOrMeta+End');
        await page.keyboard.type(text, { delay: 12 });
      }),
    click: (name) =>
      act(`click "${name}"`, async () => {
        await page.getByRole('link', { name, exact: true }).or(page.getByRole('button', { name, exact: true })).first().click();
        await page.waitForLoadState('load').catch(() => {});
      }),
    copy: (text) =>
      act(`copy "${text}…"`, async () => {
        await page.getByText(text, { exact: false }).first().click({ clickCount: 3 });
        await page.keyboard.press('ControlOrMeta+C');
      }),
    paste: (label) =>
      act(`paste into ${label}`, async () => {
        await field(label).click();
        await page.keyboard.press('ControlOrMeta+End');
        await page.keyboard.press('ControlOrMeta+V');
      }),
    press: (key) => act(`press ${key}`, () => page.keyboard.press(key)),
    read: () => act('read the page', () => page.mouse.wheel(0, 400)),
  };
  await step.do(api);
  // Typing is logged when a field is left: leave it inside the step.
  await page.evaluate(() => document.activeElement?.blur?.()).catch(() => {});
  await sleep(800);
  rec.end = Date.now();
  marks.push({ at: Date.now(), add: ms(step.gap ?? '8s') });
}
await sleep(1500);

// ---------- 4. collect ----------
const raw = await sw.evaluate(async () => (await chrome.storage.local.get('events')).events || []);
await ctx.close();

// ---------- 5. time warp ----------
const shift = (t) => marks.reduce((s, m) => (m.at <= t ? s + m.add : s), 0);
const events = raw.map((e) => ({ ...e, realT: e.t, t: e.t + shift(e.t) })).sort((a, b) => a.t - b.t);

// ---------- 6. file and label ----------
const taskOfEvent = (e) => {
  let task = null;
  for (const s of stepLog) if (s.tabId === e.tabId && s.start <= e.realT) task = s.task;
  return task;
};
const plain = events.map(({ realT, ...e }) => e);
const { pipeline } = await liveRun(plain);
const day = { exportedAt: plain.at(-1).t + 600_000, extensionVersion: null, scripted: runName, events: plain, meta: pipeline.meta(), episodes: pipeline.episodes(), bursts: pipeline.filed() };
const byId = new Map(events.map((e) => [e.id, e]));
const bursts = {};
for (const b of day.bursts) {
  const counts = new Map();
  for (const id of b.activityIds || []) {
    const t = taskOfEvent(byId.get(id) || {});
    if (t) counts.set(t, (counts.get(t) || 0) + 1);
  }
  const task = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  bursts[b.seq] = { task, verdict: null, comment: '', activityIds: b.activityIds };
}
const labels = { version: 1, day: `day-${runName}`, savedAt: 0, tasks: scenario.tasks, bursts };
writeFileSync(path.join(OUT, `day-${runName}.json`), JSON.stringify(day, null, 1));
writeFileSync(path.join(OUT, `labels-day-${runName}.json`), JSON.stringify(labels, null, 1));

// ---------- 7. report ----------
const out = [];
const say = (s = '') => out.push(s);

// Capture checks
const linesOf = (s) => events.filter((e) => e.tabId === s.tabId && e.realT >= s.start && e.realT <= s.end + 2500);
let expected = 0;
let found = 0;
const missed = [];
let si = 0;
for (const step of scenario.steps) {
  if (step.wait) continue;
  const s = stepLog[si++];
  s.lines = linesOf(s);
  for (const want of step.expect || []) {
    expected++;
    if (s.lines.some((e) => `${e.title} ${e.text}`.includes(want))) found++;
    else missed.push(`step ${s.i} (${s.task}): "${want}"`);
  }
}
const leaks = (scenario.secrets || []).filter((x) => events.some((e) => `${e.title} ${e.url} ${e.text}`.includes(x)));
const kinds = {};
for (const e of events) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
const lineCounts = day.bursts.map((b) => (b.eventIds || b.activityIds || []).length);
const avg = (a) => (a.length ? Math.round((10 * a.reduce((x, y) => x + y, 0)) / a.length) / 10 : 0);
say(`SCENARIO "${runName}": ${stepLog.length} steps, ${events.length} log lines, ${day.bursts.length} bursts, ${day.episodes.length} episodes`);
say(`  pretend time ${Math.round((events.at(-1).t - events[0].t) / 60_000)} min; real time ${Math.round((events.at(-1).realT - events[0].realT) / 1000)} s; blocked outside requests: ${aborted}`);
say();
say('CAPTURE');
say(`  expected lines found   ${found} of ${expected}${missed.length ? `   missed: ${missed.join('; ')}` : ''}`);
say(`  planted secrets leaked ${leaks.length} of ${(scenario.secrets || []).length}${leaks.length ? `   LEAKED: ${leaks.join(', ')}` : ''}`);
say(`  lines by kind          ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
say(`  lines per burst        avg ${avg(lineCounts)}, max ${Math.max(0, ...lineCounts)}`);
// What the describe step would send: system prompt plus the burst's lines, as rendered for the model.
const nums = tabNumbers(events);
const budget = Math.floor(QUOTA_SHARE * INPUT_QUOTA);
const promptTokens = day.bursts.map((b) => tokensOf(DESCRIBE_SYSTEM) + tokensOf((b.eventIds || b.activityIds || []).map((id) => byId.get(id)).filter(Boolean).map((e) => renderLine(e, nums)).join('\n')));
const over = promptTokens.filter((n) => n > budget).length;
const textChars = events.filter((e) => e.kind === 'text').reduce((n, e) => n + e.text.length, 0);
say(`  describe prompt        about ${avg(promptTokens)} tokens a burst, max ${Math.max(0, ...promptTokens)}; ${over} of ${promptTokens.length} over the ${budget}-token budget (lines would be dropped)`);
if (textChars) say(`  page text captured     ${events.filter((e) => e.kind === 'text').length} lines, ${textChars} characters`);
say();
const board = await scoreDay({ day, labels });
say(printDay(`GROUPING day-${runName}`, board));
say();
const epTitle = new Map(day.episodes.map((e) => [String(e.id), e.title]));
say('BURSTS (label task -> episode)');
const majorityEp = new Map(); // task -> its biggest episode
for (const t of scenario.tasks) {
  const c = new Map();
  for (const b of day.bursts) if (bursts[b.seq].task === t.id) c.set(b.episodeId, (c.get(b.episodeId) || 0) + 1);
  majorityEp.set(t.id, [...c].sort((x, y) => y[1] - x[1])[0]?.[0]);
}
for (const b of day.bursts) {
  const task = bursts[b.seq].task;
  const ok = task != null && majorityEp.get(task) === b.episodeId && day.bursts.filter((x) => x.episodeId === b.episodeId).every((x) => [task, null].includes(bursts[x.seq].task) || majorityEp.get(bursts[x.seq].task) !== b.episodeId);
  say(`  #${String(b.seq).padEnd(3)} ${String(task ?? '-').padEnd(2)} -> ep ${String(b.episodeId).padEnd(3)} ${String(b.how).padEnd(9)} ${ok ? '  ' : '✗ '}${epTitle.get(String(b.episodeId)) ?? ''}`);
}
const text = out.join('\n');
console.log(text);

// History and the change since the last run of this scenario
const figures = (rowName) => board.grouping.find((g) => g.name === rowName);
const entry = {
  at: new Date().toISOString(), scenario: runName, note: typeof flags.note === 'string' ? flags.note : null,
  capture: { found, expected, leaks: leaks.length, lines: events.length, bursts: day.bursts.length, promptAvg: avg(promptTokens), promptMax: Math.max(0, ...promptTokens), overBudget: over },
  no: figures('rules, no'), oracle: figures('rules, oracle'),
};
const histFile = path.join(OUT, 'history.jsonl');
const prev = existsSync(histFile) ? readFileSync(histFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((h) => h.scenario === runName).at(-1) : null;
if (prev) {
  const d = (a, b) => (a == null || b == null ? '' : a === b ? '=' : `${b > a ? '+' : ''}${Math.round((b - a) * 10) / 10}`);
  console.log(`\nSINCE LAST RUN (${prev.at}${prev.note ? `, "${prev.note}"` : ''}): found ${d(prev.capture.found, found)}, leaks ${d(prev.capture.leaks, leaks.length)}, ` +
    `rules-no core b3 ${d(prev.no?.coreB3, entry.no?.coreB3)}, oracle core b3 ${d(prev.oracle?.coreB3, entry.oracle?.coreB3)}`);
}
appendFileSync(histFile, `${JSON.stringify(entry)}\n`);

// ---------- report.html and run.mp4 ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const burstOfEvent = new Map();
for (const b of day.bursts) for (const id of b.eventIds || b.activityIds || []) burstOfEvent.set(id, b);
const frameFiles = frames ? readdirSync(frameDir).filter((f) => f.endsWith('.png')).sort() : [];
let html = `<!doctype html><meta charset="utf-8"><title>Loop run: ${esc(runName)}</title>
<style>body{font:14px/1.45 system-ui;margin:24px auto;max-width:1100px;color:#222}pre{background:#f5f5f5;padding:12px;overflow:auto}
.step{border-top:1px solid #ddd;padding:16px 0}.lines{font:12px ui-monospace,monospace;white-space:pre-wrap;background:#f7f7f7;padding:8px}
.frames{display:flex;gap:8px;overflow-x:auto}.frames img{height:180px;border:1px solid #ccc}</style>
<h1>Loop run: ${esc(runName)}</h1><pre>${esc(text)}</pre>`;
if (frames) html += `<p><a href="run.mp4">Video of the run</a></p>`;
for (const s of stepLog) {
  html += `<div class="step"><h3>Step ${s.i} · task ${esc(s.task)} · tab "${esc(s.tab)}"</h3><p>${s.actions.map(esc).join(' → ')}</p>`;
  html += `<div class="lines">${(s.lines || []).map((e) => { const b = burstOfEvent.get(e.id); return `${esc(e.kind.padEnd(9))} ${esc(e.kind === 'text' && e.text.length > 300 ? `${e.text.slice(0, 300)}… (${e.text.length} characters)` : e.text)}${b ? `   [burst #${b.seq} → ep ${b.episodeId} ${esc(epTitle.get(String(b.episodeId)) ?? '')}]` : ''}`; }).join('\n') || '(no lines)'}</div></div>`;
}
html += `<h2>All frames</h2><div class="frames">${frameFiles.map((f) => `<img src="frames/${f}">`).join('')}</div>`;
writeFileSync(path.join(runDir, 'report.html'), html);
if (frames && frameFiles.length) {
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1.25', '-i', path.join(frameDir, '%04d.png'), '-vf', 'format=yuv420p', '-movflags', '+faststart', path.join(runDir, 'run.mp4')]);
    console.log(`\nvideo: ${path.join(runDir, 'run.mp4')}`);
  } catch (e) {
    console.log(`\nvideo: ffmpeg failed (${String(e.message).split('\n')[0]}); frames are in ${frameDir}`);
  }
}
console.log(`report: ${path.join(runDir, 'report.html')}`);
