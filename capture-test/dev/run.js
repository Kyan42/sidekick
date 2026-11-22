// Dev runner: shows the real Note test page (extension/note.html + note.js,
// unchanged) on a plain localhost page, on a saved log, with the real
// LanguageModel. Served by `node capture-test/serve.mjs`.
//
//   /dev/run.html?log=private/session-2.json
//       loads that same-origin JSON file (an array of events as the extension
//       stores them) as "Your log"; run and mark by hand as usual. Nothing is
//       kept after the tab closes.
//   ...&autorun=1&save=baseline-1
//       also starts the run once the page is ready and, when it ends, writes
//       the full result (prompts and raw answers included) to
//       private/runs/baseline-1.json, then sets the tab title to
//       "DONE baseline-1" or "FAILED baseline-1: <reason>".
//   ...&fake=1
//       uses the fake model from extension/note-dev.js instead (as note.js does
//       outside the extension).
//   ...&cut=groups|switch&note=two|one&answer=subject|episode
//       the run options (defaults: groups, two calls, subject; answer only
//       applies to note=one).
//
// Lines from any tab that was ever on this server's dev/ or extension/ pages
// are dropped first (this tab is captured while the extension records); the
// saved result says how many.

import { createStorageStandIn } from './storage-stand-in.js';
import { dropOwnTabs } from './own-tabs.js';
import { resultFile } from './result-file.js';

const params = new URLSearchParams(location.search);
const logParam = params.get('log');
const autorun = params.get('autorun') === '1';
const saveName = params.get('save');
const NAME = /^[a-z0-9-]{1,64}$/;
const cutOpt = params.get('cut') || 'groups';
const answerOpt = params.get('answer') || 'subject';
const noteOpt = params.get('note') || 'two';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function status(text) {
  const p = document.getElementById('runner-status');
  if (p) p.textContent = text;
}

function fail(reason) {
  document.title = saveName ? `FAILED ${saveName}: ${reason}` : `FAILED: ${reason}`;
  status(`Dev runner: ${reason}`);
  console.warn('dev runner:', reason);
}

async function loadLog() {
  if (!logParam) throw new Error('add ?log=<path to a JSON array of events>, e.g. ?log=private/session-2.json');
  const url = new URL(logParam, `${location.origin}/`);
  if (url.origin !== location.origin) throw new Error('the log must be on this server');
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`could not load ${url.pathname} (${res.status})`);
  const events = await res.json();
  if (!Array.isArray(events) || !events.every((e) => e && Number.isFinite(e.t) && typeof e.kind === 'string')) {
    throw new Error('the log is not an array of events');
  }
  return events;
}

function installStorage(events) {
  const storage = createStorageStandIn({ events });
  let chromeObj = globalThis.chrome;
  if (!chromeObj || typeof chromeObj !== 'object') {
    chromeObj = {};
    globalThis.chrome = chromeObj;
  }
  Object.defineProperty(chromeObj, 'storage', { value: storage, configurable: true, writable: true });
  return storage;
}

async function showNotePage() {
  const res = await fetch('../extension/note.html', { cache: 'no-store' });
  if (!res.ok) throw new Error('could not load extension/note.html');
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '../extension/note.css';
  document.head.append(css);
  document.title = doc.title || 'Note test';
  const nodes = [...doc.body.childNodes].filter((n) => !(n.nodeType === 1 && n.localName === 'script'));
  document.body.replaceChildren(...nodes.map((n) => document.importNode(n, true)));
}

async function waitFor(check, { timeoutMs = 30_000, everyMs = 200 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > until) return null;
    await sleep(everyMs);
  }
}

async function save(body) {
  const res = await fetch(`/private/runs/${saveName}.json`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body, null, 1),
  });
  if (!res.ok) throw new Error(`could not save (${res.status} ${await res.text()})`);
}

async function main() {
  if (autorun && saveName != null && !NAME.test(saveName)) return fail('save= must be lowercase letters, digits and dashes');
  if (autorun && saveName == null) return fail('autorun=1 needs save=<name>');
  if (!['groups', 'switch'].includes(cutOpt)) return fail('cut= must be groups or switch');
  if (!['subject', 'episode'].includes(answerOpt)) return fail('answer= must be subject or episode');
  if (!['two', 'one'].includes(noteOpt)) return fail('note= must be two or one');

  let events;
  let own;
  try {
    own = dropOwnTabs(await loadLog());
    events = own.events;
  } catch (e) {
    return fail(e.message);
  }
  const storage = installStorage(events);
  try {
    await showNotePage();
  } catch (e) {
    return fail(e.message);
  }

  // Same module instance as the one note.js imports, so this sees every call.
  const { onModelCall } = await import('../extension/note-model.js');
  // Every model call, by burst index (the two-call step makes several per burst).
  const calls = new Map();
  onModelCall((call) => {
    if (!calls.has(call.index)) calls.set(call.index, []);
    calls.get(call.index).push(call);
  });
  await import('../extension/note.js');

  // The options come from the URL, through the page's own selects.
  const choose = (id, value) => {
    const select = document.getElementById(id);
    select.value = value;
    select.dispatchEvent(new Event('change'));
  };
  choose('opt-cut', cutOpt);
  choose('opt-note', noteOpt);
  choose('opt-answer', answerOpt);

  if (!autorun) return;

  const ready = await waitFor(() => {
    const words = document.getElementById('model-words')?.textContent || '';
    return words && !words.startsWith('Checking') ? words : null;
  });
  if (!ready) return fail('the page did not finish loading');
  if (document.getElementById('src-real').hidden) return fail('"Your log" is not offered');
  document.getElementById('src-real').click();
  document.title = `RUNNING ${saveName}`;
  document.getElementById('b-run').click();

  // Either a run appears and ends, or the page says why it could not start.
  let run;
  for (;;) {
    await sleep(500);
    run = storage.peek('noteRunReal');
    if (run && run.state !== 'running') break;
    const msg = document.getElementById('message');
    if (!run && msg && !msg.hidden && msg.textContent) {
      const model = document.getElementById('model-words')?.textContent || '';
      return fail(`${msg.textContent} ${model}`.trim());
    }
  }

  try {
    await save(resultFile({ name: saveName, log: logParam, run, calls, events, own }));
  } catch (e) {
    return fail(e.message);
  }
  if (run.state === 'done') document.title = `DONE ${saveName}`;
  else fail(run.stopReason || 'stopped');
}

main().catch((e) => fail(String(e?.message || e)));
