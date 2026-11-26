// The run page: re-runs a saved day through the current filing rules with
// Chrome's real on-device model and saves the run to the server.
//   http://127.0.0.1:5193/run.html?day=<day stem>&name=<run name>&describe=stored|model&auto=1
//     day       the day file stem in the data folder, e.g. day-2026-11-22
//     name      the run's name; saved as <dataDir>/run-<day>-<name>.json (overwritten)
//     describe  stored (default): the subject and note saved that day; model: written again
//     match     model (default): "same task?" calls and titles use the real model;
//               no: every such call is answered no and titles are stubbed (fast, for note-only runs)
//     variant   a note-writing variant from note-variants.mjs (needs describe=model)
//     leave     re-cut the day's log with this leaveMs for the cutter (needs describe=model)
//     auto=1    start on load (otherwise press Start)
// Match calls and episode titles always use the real model. The run is saved
// every 5 bursts and at the end. The file records the settings and `code.prompts`,
// a fingerprint of the prompts used, so scoreboard.mjs can tell repeat runs apart. Score it in Node:
//   node app/dev/evals/replay.mjs <day.json> <labels.json> --run=<run.json>
//
// window.__run = { state: 'idle'|'checking'|'running'|'saving'|'done'|'error'|'unavailable',
//                  done, total, calls, errors, message, savedAs } is kept up to date;
// window.__runStop() stops the run after the current burst (saved, state 'error').
// The page shows counts and timings only, never page text: the person's own
// Sidekick records the titles and headings of pages open in their Chrome.
import { runAndSave } from './replay-core.mjs';
import { VARIANTS } from './note-variants.mjs';

const run = { state: 'idle', done: 0, total: 0, calls: 0, errors: 0, message: '', savedAs: null };
window.__run = run;

const $ = (id) => document.getElementById(id);
const WORDS = { idle: 'Idle', checking: 'Checking the model', running: 'Running', saving: 'Saving', done: 'Done', error: 'Stopped with an error', unavailable: 'Model not available' };
let startedAt = null;
let timer = null;

const clockOf = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function render(st = {}) {
  Object.assign(run, {
    state: st.state ?? run.state,
    done: st.done ?? run.done,
    total: st.total ?? run.total,
    calls: st.calls ?? run.calls,
    errors: st.errors ?? run.errors,
    message: st.message ?? run.message,
    savedAs: st.savedAs ?? run.savedAs,
    saves: st.saves ?? run.saves ?? 0,
    elapsedMs: startedAt ? Date.now() - startedAt : 0,
  });
  $('state').textContent = WORDS[run.state] || run.state;
  $('message').textContent = run.message || '';
  $('done').textContent = run.done;
  $('total').textContent = run.total;
  $('calls').textContent = run.calls;
  $('errors').textContent = run.errors;
  $('saves').textContent = run.saves;
  $('elapsed').textContent = clockOf(run.elapsedMs);
  $('savedAs').textContent = run.savedAs || 'nothing yet';
  $('bar').style.width = run.total ? `${(100 * run.done) / run.total}%` : '0';
}

async function start() {
  if (startedAt) return;
  $('start').hidden = true;
  const q = new URLSearchParams(location.search);
  startedAt = Date.now();
  timer = setInterval(() => render(), 1000);
  // A real AbortSignal, as the extension passes (window.__runStop() stops between bursts).
  const ac = new AbortController();
  window.__runStop = () => ac.abort();
  try {
    await runAndSave({
      signal: ac.signal,
      LM: globalThis.LanguageModel,
      fetch: (...a) => fetch(...a),
      day: q.get('day') || '',
      name: q.get('name') || '',
      describe: q.get('describe') || 'stored',
      match: q.get('match') || 'model',
      variant: q.get('variant') ? (VARIANTS[q.get('variant')] ?? { id: 'unknown', system: '' }) : null,
      recut: q.get('leave') != null ? { leaveMs: Number(q.get('leave')) } : null,
      userAgent: navigator.userAgent,
      onState: render,
    });
  } catch (e) {
    render({ state: 'error', message: `The page failed: ${e?.name || 'Error'}.` });
  } finally {
    clearInterval(timer);
    render();
  }
}

render();
if (new URLSearchParams(location.search).get('auto') === '1') start();
else {
  $('start').hidden = false;
  $('start').addEventListener('click', start);
}
