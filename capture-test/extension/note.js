// The Note test page: runs the on-device model over the log burst by burst,
// shows the results and stores the user's marks. Page titles, log text and
// model output are untrusted, so the DOM is built with textContent only.

import { cutBursts, DEFAULTS } from './bursts.js';
import { tabNumbers, clock } from './note-prompt.js';
import { MARKS, newRun, runStats, summaryText, runOptions, CUT_LABELS, ANSWER_LABELS, NOTE_LABELS } from './note-run.js';
import { checkModel, runAll } from './note-model.js';
import { SAMPLE_EVENTS } from './sample-log.js';

const $ = (id) => document.getElementById(id);

const inExtension = !!globalThis.chrome?.runtime?.id;
const hasStorage = !!globalThis.chrome?.storage?.local;
const useFake = !inExtension && new URLSearchParams(location.search).get('fake') === '1';

const KEYS = { real: 'noteRunReal', sample: 'noteRunSample', snapshot: 'noteSnapshot' };

// ---------- storage ----------

function memoryStore() {
  const data = {};
  return {
    async get(keys) {
      return Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) data[k] = structuredClone(v);
    },
    async remove(keys) {
      for (const k of keys) delete data[k];
    },
  };
}

// This page only ever writes its own keys (noteRunReal, noteRunSample,
// noteSnapshot). It reads `events` to take a copy and never writes it.
const store = hasStorage
  ? {
      get: (keys) => chrome.storage.local.get(keys),
      set: (obj) => chrome.storage.local.set(obj),
      remove: (keys) => chrome.storage.local.remove(keys),
    }
  : memoryStore();

// ---------- state ----------

const state = {
  source: hasStorage ? 'real' : 'sample',
  view: 'episode',
  opts: { cut: 'groups', note: 'two', answer: 'subject' }, // chosen in the selects; a run keeps the ones it was made with
  runs: { real: null, sample: null }, // the one in-memory run object per source, shared by the run loop and marking
  snapshot: null, // { takenAt, events }
  liveCount: null, // lines in the captured log right now
  running: null, // { source, ctl }
  model: { status: 'unknown', words: '' },
  LM: null,
};

const openDetails = new Set(); // "source:index:kind" keys of opened disclosures

function chromeMajor() {
  const brands = navigator.userAgentData?.brands || [];
  const brand = brands.find((b) => /Chrome|Chromium/.test(b.brand));
  if (brand) return Number(brand.version);
  const m = navigator.userAgent.match(/Chrome\/(\d+)/);
  return m ? Number(m[1]) : null;
}

function modelLabel() {
  return useFake ? 'fake model (development)' : state.model.status;
}

// ---------- small DOM helpers ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

const secs = (ms) => (ms == null ? '-' : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`);
const range = (a, b) => `${clock(a)}–${clock(b)}`;
const shortRange = (a, b) => `${clock(a).slice(0, 5)}–${clock(b).slice(0, 5)}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fmt = (n) => (n == null ? '-' : n.toLocaleString('en-GB'));

function showMessage(text, kind = 'info') {
  const m = $('message');
  m.hidden = !text;
  m.textContent = text || '';
  m.dataset.kind = kind;
}

async function save(source) {
  // Nothing to save once the run was removed (by Clear in the side panel, say):
  // writing it back would restore deleted log lines.
  const run = state.runs[source];
  if (!run) return true;
  try {
    await store.set({ [KEYS[source]]: run });
    return true;
  } catch (e) {
    showMessage(
      `Could not save the results: ${String(e?.message || e).slice(0, 120)}. Storage may be full. The capture writes to the same storage, so delete test data or clear the log.`,
      'error',
    );
    state.running?.ctl.abort();
    return false;
  }
}

// ---------- model status ----------

function renderModelStatus() {
  const p = $('model-status');
  const { status, words } = state.model;
  p.dataset.state = useFake ? 'fake' : status === 'available' ? 'ready' : status === 'unknown' ? '' : 'blocked';
  $('model-words').textContent = useFake ? 'Fake model for development: answers are made up, with two deliberate failures.' : words;
}

// ---------- controls ----------

function currentRun() {
  return state.runs[state.source];
}

function optionsText(o) {
  return o.note === 'two'
    ? `cutting by ${CUT_LABELS[o.cut]}, note step ${NOTE_LABELS.two}`
    : `cutting by ${CUT_LABELS[o.cut]}, note step ${NOTE_LABELS.one}, answer ${ANSWER_LABELS[o.answer]}`;
}

/** Why a two-call burst went where it did, when code decided it. */
function whyText(rec) {
  if (rec.how === 'place' && rec.places?.length) {
    return `Same page as before: ${rec.places.slice(0, 2).join(' | ')}${rec.linkAgreed ? ' (a followed link agreed)' : ''}`;
  }
  if (rec.how === 'link' && rec.linkFrom?.length) {
    const l = rec.linkFrom[0];
    const where = l.via === 'opened' ? `tab ${l.tab ?? '?'}, opened from tab ${l.openerTab ?? '?'}` : `tab ${l.tab ?? '?'}`;
    return `Followed a link: ${where}${l.from ? `, from ${l.from}` : ''}`;
  }
  if (rec.how === 'standing') return 'Only inbox or calendar pages: the standing episode';
  return '';
}

const HOW_LABELS = { place: 'same page as before', link: 'followed a link', standing: 'email or calendar', match: 'model matched', new: 'new episode' };

function renderControls() {
  const running = !!state.running;
  $('opt-cut').value = state.opts.cut;
  $('opt-note').value = state.opts.note;
  $('opt-answer').value = state.opts.answer;
  $('opt-cut').disabled = running;
  $('opt-note').disabled = running;
  // The answer order only applies to the one-call step.
  $('opt-answer').disabled = running || state.opts.note === 'two';
  for (const [id, src] of [['src-real', 'real'], ['src-sample', 'sample']]) {
    $(id).setAttribute('aria-pressed', String(state.source === src));
    $(id).disabled = running;
  }
  $('src-real').hidden = !hasStorage;
  $('b-run').disabled = running;
  $('b-stop').disabled = !running;
  $('b-fresh').disabled = running;
  $('b-delete').disabled = running;

  if (!hasStorage) {
    $('source-info').textContent = 'Opened outside the extension, so only the sample log is offered and nothing is saved.';
  } else if (state.source === 'sample') {
    $('source-info').textContent = `A made-up log of ${SAMPLE_EVENTS.length} lines: about 25 minutes of three tasks mixed together. Its results are kept apart from yours.`;
  } else {
    $('source-info').textContent =
      'The first run takes a copy of your log, and later runs use that same copy, so a re-run sees the same input.';
  }

  const snap = state.snapshot;
  $('snapshot-row').hidden = !(hasStorage && state.source === 'real');
  if (snap) {
    const when = new Date(snap.takenAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    $('snapshot-info').textContent = `Copy taken ${when}, ${fmt(snap.events.length)} lines.${
      state.liveCount != null && state.liveCount !== snap.events.length ? ` Your log now has ${fmt(state.liveCount)}.` : ''
    }`;
    $('b-fresh').hidden = false;
  } else {
    $('snapshot-info').textContent =
      state.liveCount ? `No copy yet. Run will copy your log (${fmt(state.liveCount)} lines now).` : 'No copy yet, and nothing has been captured.';
    $('b-fresh').hidden = true;
  }
  renderProgress();
}

function renderProgress() {
  const run = currentRun();
  const bar = $('progress-bar');
  const text = $('progress');
  if (!run) {
    bar.hidden = true;
    text.textContent = '';
    return;
  }
  const total = run.cut.burstCount;
  const done = run.bursts.length;
  const live = state.running?.source === state.source;
  bar.hidden = !live;
  bar.max = Math.max(1, total);
  bar.value = done;
  if (live) text.textContent = `Burst ${Math.min(done + 1, total)} of ${total}`;
  else if (run.state === 'done') text.textContent = `Done: ${plural(total, 'burst')}`;
  else text.textContent = `Stopped after ${done} of ${total}`;
}

// ---------- summary strip ----------

function stat(label, value, sub) {
  return el('div', {}, el('dt', { text: label }), el('dd', {}, value, sub ? el('small', { text: sub }) : null));
}

function renderSummary() {
  const run = currentRun();
  $('summary').hidden = !run;
  $('toolbar').hidden = !run || !run.bursts.length;
  $('key-hint').hidden = !run || !run.bursts.some((b) => b.ok);
  if (!run) return;
  const s = runStats(run);
  const c = run.cut;
  const used = runOptions(run);
  const differs =
    used.cut !== state.opts.cut || used.note !== state.opts.note || (used.note === 'one' && used.answer !== state.opts.answer);
  $('run-settings').textContent = `These results were made with ${optionsText(used)}.${
    differs && !state.running ? ' That is not what is chosen above: Run again to use those.' : ''
  }`;
  $('run-settings').dataset.differs = String(differs && !state.running);
  const items = [
    stat('Lines', `${fmt(c.linesUsed)} used`, `${fmt(c.skipped)} skipped${c.skippedBy?.otherGroup ? `, ${fmt(c.skippedBy.otherGroup)} of them from another tab group` : ''}`),
    stat('Bursts', fmt(c.burstCount), s.done < s.total ? `${s.done} run so far` : null),
    stat('Episodes', fmt(s.episodes)),
    stat('Failed calls', fmt(s.failed), s.trimmed ? `${s.trimmed} trimmed to fit` : null),
    stat('Call time', s.medianMs == null ? '-' : `${secs(s.medianMs)} typical`, s.maxMs == null ? null : `${secs(s.maxMs)} longest`),
  ];
  if (s.two) {
    items.push(
      stat('Assigned', `${s.byHow.place} same page`, `${s.byHow.link} followed a link, ${s.byHow.match} model matched, ${s.byHow.new} new, ${s.byHow.standing} email or calendar`),
      stat(
        'Model calls',
        s.callsPerBurst == null ? '-' : `${s.callsPerBurst.toFixed(1)} per burst`,
        `${fmt(s.callCount)} in all, ${secs(s.totalModelMs)} total`,
      ),
      stat(
        'Time per call',
        `${secs(s.medianDescribeMs)} describe`,
        `match ${secs(s.medianMatchMs)}, task ${secs(s.medianTaskMs)}`,
      ),
    );
  }
  if (s.medianTokens != null) {
    items.push(stat('Prompt size', `${fmt(s.medianTokens)} tokens`, `largest ${fmt(s.maxTokens)} of ${fmt(s.quota)}`));
  }
  items.push(
    s.marked
      ? stat('Score', `${s.right} right of ${s.marked}`, `${s.unmarked} unmarked`)
      : stat('Score', 'Not marked yet', s.assigned ? `${s.assigned} to mark` : null),
  );
  $('stats').replaceChildren(...items);
  $('mini').textContent = s.assigned ? `${s.marked} of ${s.assigned} marked${state.running ? ` · burst ${Math.min(s.done + 1, s.total)} of ${s.total}` : ''}` : '';
}

// ---------- cards ----------

const cardRefs = new Map(); // burst index -> card element (current view)

function detailsFor(key, summaryText, body) {
  const d = el('details', {}, el('summary', { text: summaryText }), ...body);
  d.open = openDetails.has(key);
  d.addEventListener('toggle', () => (d.open ? openDetails.add(key) : openDetails.delete(key)));
  return d;
}

function makeCard(rec, run, withLabel) {
  const card = el('li', { class: `card${rec.ok ? '' : ' failed'}`, dataset: { index: String(rec.index) } });
  if (rec.mark) card.dataset.mark = rec.mark;

  const head = el('div', { class: 'card-head' });
  if (withLabel) {
    const ep = rec.ok ? run.episodes.find((e) => e.id === rec.episode) : null;
    head.append(el('span', { class: 'ep-label', text: ep ? `Episode ${ep.id} · ${ep.title}` : 'Could not be assigned' }));
  }
  head.append(
    el('span', { class: 'when', text: range(rec.startT, rec.endT) }),
    el('span', { text: `ended: ${rec.endReason}` }),
  );
  if (rec.ms != null) head.append(el('span', { text: secs(rec.ms) }));
  if (rec.how) head.append(el('span', { class: `tag how-${rec.how}`, text: HOW_LABELS[rec.how] || rec.how }));
  if (rec.tabs > 1) head.append(el('span', { class: 'tag', text: `${rec.tabs} tabs` }));
  if (rec.trimmed) head.append(el('span', { class: 'tag warn', text: `trimmed ${rec.trimmed}` }));
  head.append(el('span', { class: 'idx', text: `#${rec.index + 1}` }));
  card.append(head);

  if (rec.ok) {
    const why = whyText(rec, run);
    if (why) card.append(el('p', { class: 'why', text: why }));
    if (rec.subject) card.append(el('p', { class: 'subject', text: rec.subject }));
    card.append(el('p', { class: 'note', text: rec.note }));
  } else {
    card.append(el('p', { class: 'fail-reason', text: rec.error || 'Failed.' }));
    if (rec.raw) {
      card.append(detailsFor(`${run.source}:${rec.index}:raw`, "Show the model's answer", [el('pre', { text: rec.raw })]));
    }
  }

  const n = rec.lines.length;
  const body = [el('pre', { text: rec.lines.join('\n') })];
  if (rec.trimmed) {
    const dropped = rec.trimmed === 1 ? 'The oldest line was' : `The oldest ${rec.trimmed} lines were`;
    body.push(el('p', { class: 'hint', text: `${dropped} dropped to fit the model's input limit, so the model saw only these.` }));
  }
  card.append(detailsFor(`${run.source}:${rec.index}:lines`, `Show the ${plural(n, 'line')}`, body));

  if (rec.candidates?.length) {
    const list = el('ul', { class: 'questions' });
    for (const c of rec.candidates) {
      const ep = run.episodes.find((e) => e.id === c.episodeId);
      const answer = c.error ? 'no answer (counted as no)' : c.same ? 'yes' : 'no';
      list.append(
        el(
          'li',
          { class: c.same ? 'yes' : 'no' },
          el('span', { class: 'q-answer', text: answer }),
          el('span', { text: `Episode ${c.episodeId}${ep ? ` · ${ep.title}` : ''}` }),
          el('span', { class: 'q-why', text: c.reasons?.length ? c.reasons.join('; ') : 'score 0' }),
        ),
      );
    }
    card.append(detailsFor(`${run.source}:${rec.index}:questions`, `Questions asked (${rec.candidates.length})`, [list]));
  }

  if (rec.ok) {
    const group = el('div', { class: 'marks', role: 'group', 'aria-label': `Mark burst ${rec.index + 1}` });
    MARKS.forEach((m, i) => {
      group.append(
        el(
          'button',
          {
            type: 'button',
            dataset: { mark: m.id, index: String(rec.index) },
            'aria-pressed': String(rec.mark === m.id),
          },
          el('span', { class: 'key', text: String(i + 1), 'aria-hidden': 'true' }),
          m.label,
        ),
      );
    });
    card.append(group);
  }
  cardRefs.set(rec.index, card);
  return card;
}

// ---------- episode sections ----------

function episodeMetaText(run, ep) {
  const count = run.bursts.filter((b) => b.ok && b.episode === ep.id).length;
  return [shortRange(ep.firstT, ep.lastT), plural(count, 'burst'), ep.sites.length ? ep.sites.join(', ') : null]
    .filter(Boolean)
    .join(' · ');
}

function makeEpisodeSection(run, ep) {
  const sec = el(
    'section',
    { class: 'episode', dataset: { episode: String(ep.id) } },
    el(
      'header',
      { class: 'episode-head' },
      el('h2', {}, el('span', { class: 'num', text: `Episode ${ep.id}` }), el('span', { class: 'ep-title', text: ep.title })),
      el('p', { class: 'episode-about', text: ep.about || '' }),
      el('div', { class: 'episode-meta', text: episodeMetaText(run, ep) }),
    ),
    el('ol', { class: 'cards' }),
  );
  return sec;
}

function makeFailedSection() {
  return el(
    'section',
    { class: 'episode failed', dataset: { episode: 'failed' } },
    el('header', { class: 'episode-head' }, el('h2', { text: 'Could not be assigned' }), el('div', { class: 'episode-meta' })),
    el('ol', { class: 'cards' }),
  );
}

function updateFailedMeta(run) {
  const sec = $('results').querySelector('[data-episode="failed"]');
  if (!sec) return;
  const n = run.bursts.filter((b) => !b.ok).length;
  sec.querySelector('.episode-meta').textContent = `${plural(n, 'burst')} where the model's answer could not be used.`;
}

// ---------- results ----------

function noticeFor(run) {
  if (run.state === 'stopped' && !(state.running?.source === state.source)) {
    return el('p', {
      class: 'notice',
      text: `This run stopped early: ${run.bursts.length} of ${run.cut.burstCount} bursts were done. ${run.stopReason} Run starts again from the beginning.`,
    });
  }
  return null;
}

function renderResults() {
  const run = currentRun();
  const root = $('results');
  cardRefs.clear();
  if (!run) {
    root.replaceChildren(
      el('p', {
        class: 'empty',
        text: state.source === 'real' && hasStorage ? 'No results yet. Run takes a copy of your log and starts.' : 'No results yet.',
      }),
    );
    return;
  }
  const parts = [];
  const notice = noticeFor(run);
  if (notice) parts.push(notice);
  if (!run.bursts.length) {
    parts.push(el('p', { class: 'empty', text: state.running ? 'Waiting for the first answer…' : 'No bursts were run.' }));
    root.replaceChildren(...parts);
    return;
  }

  if (state.view === 'time') {
    const list = el('ol', { class: 'cards', dataset: { list: 'time' } });
    for (const rec of run.bursts) list.append(makeCard(rec, run, true));
    parts.push(list);
  } else {
    const eps = [...run.episodes].sort((a, b) => a.firstT - b.firstT || a.id - b.id);
    for (const ep of eps) {
      const sec = makeEpisodeSection(run, ep);
      const list = sec.querySelector('.cards');
      for (const rec of run.bursts) if (rec.ok && rec.episode === ep.id) list.append(makeCard(rec, run, false));
      parts.push(sec);
    }
    const failed = run.bursts.filter((b) => !b.ok);
    if (failed.length) {
      const sec = makeFailedSection();
      for (const rec of failed) sec.querySelector('.cards').append(makeCard(rec, run, false));
      parts.push(sec);
    }
  }
  root.replaceChildren(...parts);
  updateFailedMeta(run);
}

/** Adds one new record to the page without rebuilding it, so focus, open lines and scroll stay put. */
function appendRecord(run, rec) {
  const root = $('results');
  if (!root.querySelector('.cards')) {
    renderResults();
    return;
  }
  if (state.view === 'time') {
    root.querySelector('[data-list="time"]').append(makeCard(rec, run, true));
    return;
  }
  if (rec.ok) {
    let sec = root.querySelector(`[data-episode="${rec.episode}"]`);
    const ep = run.episodes.find((e) => e.id === rec.episode);
    if (!sec) {
      sec = makeEpisodeSection(run, ep);
      const failed = root.querySelector('[data-episode="failed"]');
      root.insertBefore(sec, failed);
    }
    sec.querySelector('.cards').append(makeCard(rec, run, false));
    sec.querySelector('.episode-meta').textContent = episodeMetaText(run, ep);
    // Two-call episodes are renamed as they grow.
    sec.querySelector('.ep-title').textContent = ep.title;
    sec.querySelector('.episode-about').textContent = ep.about || '';
  } else {
    let sec = root.querySelector('[data-episode="failed"]');
    if (!sec) {
      sec = makeFailedSection();
      root.append(sec);
    }
    sec.querySelector('.cards').append(makeCard(rec, run, false));
    updateFailedMeta(run);
  }
}

function renderAll() {
  renderControls();
  renderSummary();
  renderResults();
  $('view-episode').setAttribute('aria-pressed', String(state.view === 'episode'));
  $('view-time').setAttribute('aria-pressed', String(state.view === 'time'));
}

// ---------- marking ----------

async function setMark(index, markId) {
  const source = state.source;
  const run = state.runs[source];
  const rec = run?.bursts.find((b) => b.index === index);
  if (!rec || !rec.ok) return;
  rec.mark = rec.mark === markId ? null : markId;
  const card = cardRefs.get(index);
  if (card) {
    if (rec.mark) card.dataset.mark = rec.mark;
    else delete card.dataset.mark;
    for (const b of card.querySelectorAll('.marks button')) b.setAttribute('aria-pressed', String(b.dataset.mark === rec.mark));
  }
  renderSummary();
  // While a run is going the loop saves after every burst too; both write the same object.
  await save(source);
}

$('results').addEventListener('click', (event) => {
  const button = event.target.closest('.marks button');
  if (!button) return;
  setMark(Number(button.dataset.index), button.dataset.mark);
});

$('results').addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const n = Number(event.key);
  if (!Number.isInteger(n) || n < 1 || n > MARKS.length) return;
  const card = event.target.closest('.card');
  if (!card || !card.querySelector('.marks') || event.target.closest('textarea, input')) return;
  event.preventDefault();
  setMark(Number(card.dataset.index), MARKS[n - 1].id);
});

$('b-next').addEventListener('click', () => {
  const run = currentRun();
  if (!run) return;
  const cards = [...$('results').querySelectorAll('.card')];
  const current = document.activeElement?.closest?.('.card');
  const start = current ? cards.indexOf(current) + 1 : 0;
  const ordered = [...cards.slice(start), ...cards.slice(0, start)];
  const next = ordered.find((c) => c.querySelector('.marks') && !c.dataset.mark);
  if (!next) {
    $('mini').textContent = 'Everything is marked.';
    return;
  }
  next.scrollIntoView({ block: 'center', behavior: 'smooth' });
  next.querySelector('.marks button').focus({ preventScroll: true });
});

// ---------- running ----------

function marksIn(run) {
  return run ? run.bursts.filter((b) => b.mark).length : 0;
}

async function getEventsFor(source) {
  if (source === 'sample') return SAMPLE_EVENTS;
  if (state.snapshot) return state.snapshot.events;
  const { events = [] } = await store.get(['events']);
  if (!events.length) return null;
  state.snapshot = { takenAt: Date.now(), events };
  try {
    await store.set({ [KEYS.snapshot]: state.snapshot });
  } catch (e) {
    state.snapshot = null;
    showMessage(`Could not save the copy of your log: ${String(e?.message || e).slice(0, 120)}. Storage may be full.`, 'error');
    return null;
  }
  return events;
}

async function startRun() {
  if (state.running) return;
  const source = state.source;
  const old = state.runs[source];
  const marks = marksIn(old);
  if (marks && !confirm(`Run again from the beginning? This removes your ${plural(marks, 'mark')} for this log.`)) return;
  showMessage('');

  state.model = await checkModel(state.LM);
  renderModelStatus();
  if (state.model.status !== 'available') {
    showMessage('Nothing was run because the model is not ready. See the line above.');
    return;
  }

  const events = await getEventsFor(source);
  if (!events) {
    if (!$('message').textContent) showMessage('Nothing has been captured yet, so there is nothing to test. Use Chrome for a while, or try the sample log.');
    renderControls();
    return;
  }
  const settings = { ...DEFAULTS, cut: state.opts.cut, note: state.opts.note, answer: state.opts.answer };
  const cut = cutBursts(events, settings);
  if (!cut.bursts.length) {
    showMessage('The log has no bursts: no clicks, typing or copying were found.');
    renderControls();
    return;
  }

  const run = newRun({ source, cut, settings, modelStatus: modelLabel(), chromeMajor: chromeMajor() });
  state.runs[source] = run;
  for (const k of [...openDetails]) if (k.startsWith(`${source}:`)) openDetails.delete(k);
  const ctl = new AbortController();
  state.running = { source, ctl };
  if (!(await save(source))) {
    state.running = null;
    renderAll();
    return;
  }
  renderAll();

  await runAll({
    LM: state.LM,
    run,
    bursts: cut.bursts,
    nums: tabNumbers(events),
    events: [...events].sort((a, b) => a.t - b.t),
    signal: ctl.signal,
    onBurst: async (rec) => {
      if (state.runs[source] !== run) return; // removed while running
      await save(source);
      if (state.source === source) {
        appendRecord(run, rec);
        renderSummary();
        renderProgress();
      }
    },
  });
  state.running = null;
  if (state.runs[source] !== run) {
    renderAll();
    return;
  }
  await save(source);
  if (run.state === 'stopped' && run.stopReason && run.stopReason !== 'You pressed Stop.') showMessage(run.stopReason);
  renderControls();
  renderSummary();
  const notice = noticeFor(run);
  const root = $('results');
  root.querySelector('.notice')?.remove();
  if (notice && state.source === source) root.prepend(notice);
  if (!run.bursts.length && state.source === source) renderResults();
}

$('b-run').addEventListener('click', startRun);
$('b-stop').addEventListener('click', () => state.running?.ctl.abort());

// ---------- switches ----------

function setSource(source) {
  if (state.running || state.source === source) return;
  state.source = source;
  showMessage('');
  renderAll();
}
$('src-real').addEventListener('click', () => setSource('real'));
$('src-sample').addEventListener('click', () => setSource('sample'));

function setView(view) {
  if (state.view === view) return;
  state.view = view;
  renderAll();
  try {
    localStorage.setItem('noteView', view);
  } catch {}
}
$('view-episode').addEventListener('click', () => setView('episode'));

for (const [id, key] of [['opt-cut', 'cut'], ['opt-note', 'note'], ['opt-answer', 'answer']]) {
  $(id).addEventListener('change', () => {
    state.opts[key] = $(id).value;
    try {
      localStorage.setItem('noteOptions', JSON.stringify(state.opts));
    } catch {}
    renderControls();
    renderSummary();
  });
}
$('view-time').addEventListener('click', () => setView('time'));

// ---------- copy, fresh copy, delete ----------

$('b-copy').addEventListener('click', async () => {
  const run = currentRun();
  if (!run) return;
  const text = summaryText(run);
  const status = $('copy-status');
  status.hidden = false;
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copied.';
    $('copy-fallback').hidden = true;
  } catch {
    status.textContent = 'Could not copy automatically. Select the text below and copy it.';
    $('copy-fallback').value = text;
    $('copy-fallback').hidden = false;
  }
});

$('b-fresh').addEventListener('click', async () => {
  if (state.running) return;
  const run = state.runs.real;
  const marks = marksIn(run);
  if (run && !confirm(marks
    ? `Take a fresh copy of your log? The results and your ${plural(marks, 'mark')} made on the old copy will be removed.`
    : 'Take a fresh copy of your log? The results made on the old copy will be removed.')) return;
  const { events = [] } = await store.get(['events']);
  if (!events.length) {
    showMessage('Nothing has been captured, so there is nothing to copy.');
    return;
  }
  try {
    state.snapshot = { takenAt: Date.now(), events };
    state.liveCount = events.length;
    await store.set({ [KEYS.snapshot]: state.snapshot });
    await store.remove([KEYS.real]);
    state.runs.real = null;
    showMessage(`Took a fresh copy: ${fmt(events.length)} lines.`);
  } catch (e) {
    showMessage(`Could not save the copy: ${String(e?.message || e).slice(0, 120)}.`, 'error');
  }
  renderAll();
});

$('b-delete').addEventListener('click', async () => {
  if (state.running) return;
  if (!confirm("Delete the Note test's copy of your log and the results and marks for both logs? Your captured log is not touched.")) return;
  try {
    await store.remove([KEYS.snapshot, KEYS.real, KEYS.sample]);
    state.snapshot = null;
    state.runs = { real: null, sample: null };
    openDetails.clear();
    showMessage('Test data deleted.');
  } catch (e) {
    showMessage(`Could not delete: ${String(e?.message || e).slice(0, 120)}.`, 'error');
  }
  renderAll();
});

// Keep the copy and results in step if the side panel's Clear removes them.
if (hasStorage) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.events) state.liveCount = changes.events.newValue?.length ?? 0;
    let redraw = false;
    const removed = (key) => changes[key] && !changes[key].newValue;
    if (removed(KEYS.snapshot)) {
      state.snapshot = null;
      redraw = true;
    }
    for (const src of ['real', 'sample']) {
      if (removed(KEYS[src])) {
        // Removed from elsewhere (Clear in the side panel): stop a run on it
        // too, or its next save would write the log lines back.
        if (state.running?.source === src) state.running.ctl.abort();
        state.runs[src] = null;
        redraw = true;
      }
    }
    if (removed(KEYS.snapshot) && state.running?.source === 'real') {
      state.running.ctl.abort();
      state.runs.real = null;
    }
    if (redraw) renderAll();
    else if (changes.events && state.source === 'real') renderControls();
  });
}

// ---------- start ----------

async function init() {
  try {
    const saved = localStorage.getItem('noteView');
    if (saved === 'time' || saved === 'episode') state.view = saved;
    const opts = JSON.parse(localStorage.getItem('noteOptions') || '{}');
    if (opts.cut === 'groups' || opts.cut === 'switch') state.opts.cut = opts.cut;
    if (opts.answer === 'subject' || opts.answer === 'episode') state.opts.answer = opts.answer;
    if (opts.note === 'two' || opts.note === 'one') state.opts.note = opts.note;
  } catch {}

  if (useFake) {
    const { createFakeLanguageModel } = await import('./note-dev.js');
    state.LM = createFakeLanguageModel();
  } else {
    state.LM = globalThis.LanguageModel;
  }

  const got = await store.get([KEYS.real, KEYS.sample, KEYS.snapshot, ...(hasStorage ? ['events'] : [])]);
  state.snapshot = got[KEYS.snapshot] || null;
  state.liveCount = hasStorage ? (got.events || []).length : null;
  for (const src of ['real', 'sample']) {
    const run = got[KEYS[src]];
    if (run && run.v === 1) {
      if (run.state === 'running') {
        // The page was closed or reloaded mid-run.
        run.state = 'stopped';
        run.stopReason = 'The page was closed during the run.';
      }
      state.runs[src] = run;
    }
  }
  renderAll();

  state.model = await checkModel(state.LM);
  renderModelStatus();
}

init();
