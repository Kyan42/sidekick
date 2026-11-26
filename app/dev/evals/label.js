// The labelling page. Everything from the export is untrusted page content:
// it only ever reaches the page through textContent, never as HTML.
'use strict';
(function () {
  const ACTIVITY = new Set(['click', 'typed', 'chose', 'enter', 'copied', 'cut', 'pasted', 'selected', 'submitted']);
  const STATUSES = ['finished', 'unfinished', 'ongoing', 'detour'];
  const VERDICTS = ['right', 'partly', 'wrong'];
  const GAP_MS = 20 * 60_000; // a new time header after this long without a burst
  const SAVE_DELAY = 400;

  const $ = (id) => document.getElementById(id);
  function el(tag, props = {}, kids = []) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'text') n.textContent = String(v);
      else if (k === 'class') n.className = v;
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k in n && typeof v !== 'string') n[k] = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of [].concat(kids)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  }
  const str = (v) => (v == null ? '' : String(v));

  /* ---------------------------------------------------------------- */
  /* Formatting                                                        */
  /* ---------------------------------------------------------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const hms = (t) => { const d = new Date(t); return `${hm(t)}:${pad(d.getSeconds())}`; };
  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const dayTitle = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  function span(ms) {
    if (!(ms >= 0)) return '';
    if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`;
    const m = Math.round(ms / 60_000);
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  }

  /* ---------------------------------------------------------------- */
  /* State                                                             */
  /* ---------------------------------------------------------------- */
  let dayName = null;
  let day = null; // the export
  let bursts = []; // in time order
  let rowsBySeq = new Map(); // seq -> { burst, li, input, ... }
  let order = []; // seqs in display order
  let labels = null;
  let current = -1; // index into order
  const selected = new Set(); // seqs
  let anchor = null; // index the shift-selection grows from
  const lastUsed = new Map(); // task id -> counter, for suggestion order
  let useTick = 0;

  const taskById = (id) => labels.tasks.find((t) => t.id === id) || null;
  const taskByName = (name) => {
    const k = name.trim().toLowerCase();
    return labels.tasks.find((t) => t.name.trim().toLowerCase() === k) || null;
  };
  const labelOf = (seq) => labels.bursts[String(seq)] || null;
  const taskOf = (seq) => { const l = labelOf(seq); return l && l.task != null ? taskById(l.task) : null; };
  function countFor(id) {
    let n = 0;
    for (const l of Object.values(labels.bursts)) if (l && l.task === id) n++;
    return n;
  }

  function ensureLabel(seq) {
    const k = String(seq);
    if (!labels.bursts[k]) labels.bursts[k] = { task: null, verdict: null, comment: '', activityIds: [] };
    const b = rowsBySeq.get(seq)?.burst;
    if (b) labels.bursts[k].activityIds = Array.isArray(b.activityIds) ? b.activityIds.slice() : [];
    return labels.bursts[k];
  }
  function tidy(seq) {
    const k = String(seq);
    const l = labels.bursts[k];
    if (l && l.task == null && !l.verdict && !str(l.comment).trim()) delete labels.bursts[k];
  }
  /** Tasks nobody uses any more go away. */
  function pruneTasks() {
    labels.tasks = labels.tasks.filter((t) => countFor(t.id) > 0);
  }
  function newTask(name) {
    const n = labels.tasks.reduce((m, t) => Math.max(m, Number(String(t.id).replace(/^t/, '')) || 0), 0) + 1;
    const t = { id: `t${n}`, name: name.trim(), status: null };
    labels.tasks.push(t);
    return t;
  }

  /* ---------------------------------------------------------------- */
  /* Saving                                                            */
  /* ---------------------------------------------------------------- */
  let dirty = false;
  let inFlight = false;
  let timer = null;
  let failures = 0;
  let lastError = '';

  function changed() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY);
    showSave();
  }
  function payload() {
    labels.savedAt = Date.now();
    return JSON.stringify(labels);
  }
  async function save() {
    clearTimeout(timer);
    if (!dirty || !labels) return;
    if (inFlight) return; // the running save calls again when it ends
    inFlight = true;
    dirty = false;
    showSave();
    let ok = false;
    try {
      const res = await fetch(`/api/labels/${encodeURIComponent(dayName)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: payload() });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `the server said ${res.status}`);
      ok = true;
      failures = 0;
      lastError = '';
    } catch (e) {
      dirty = true;
      failures++;
      lastError = e instanceof TypeError ? 'the server is not answering' : str(e.message);
    }
    inFlight = false;
    if (dirty) timer = setTimeout(save, ok ? SAVE_DELAY : Math.min(15_000, 1500 * 2 ** Math.min(failures - 1, 4)));
    showSave();
  }
  function showSave() {
    const box = $('saveState');
    box.replaceChildren();
    box.classList.toggle('bad', failures > 0);
    if (failures > 0) {
      box.append(el('span', { text: `Not saved: ${lastError}. Trying again…` }), el('button', { type: 'button', text: 'Try now', onclick: () => { clearTimeout(timer); save(); } }));
    } else if (inFlight || dirty) box.append(el('span', { text: 'saving…' }));
    else if (labels && labels.savedAt) box.append(el('span', { text: `saved ${hm(labels.savedAt)}` }));
  }
  // A reload inside the debounce window must not lose the last change.
  // keepalive bodies are capped at 64 KB, so beforeunload warns when the last change could not go that way.
  const KEEPALIVE_MAX = 60_000;
  window.addEventListener('pagehide', () => {
    if (!(dirty || inFlight) || !labels) return;
    try {
      fetch(`/api/labels/${encodeURIComponent(dayName)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: payload(), keepalive: true }).catch(() => {});
    } catch { /* the warning below covered it */ }
  });
  window.addEventListener('beforeunload', (e) => {
    const unsaved = labels && (dirty || inFlight);
    if (failures > 0 || (unsaved && new Blob([JSON.stringify(labels)]).size > KEEPALIVE_MAX)) { e.preventDefault(); e.returnValue = ''; }
  });

  /* ---------------------------------------------------------------- */
  /* Changing labels                                                   */
  /* ---------------------------------------------------------------- */
  function setTask(seqs, task) {
    for (const s of seqs) ensureLabel(s).task = task ? task.id : null;
    if (task) lastUsed.set(task.id, ++useTick);
    for (const s of seqs) tidy(s);
    pruneTasks();
    for (const s of seqs) paintRow(s);
    paintNeighbours(seqs);
    afterChange();
  }
  function setVerdict(seq, v) {
    const l = ensureLabel(seq);
    l.verdict = l.verdict === v ? null : v;
    tidy(seq);
    paintRow(seq);
    afterChange();
  }
  function setComment(seq, text) {
    ensureLabel(seq).comment = text;
    tidy(seq);
    afterChange(false);
  }
  function afterChange(panel = true) {
    paintProgress();
    if (panel) paintTasks();
    changed();
  }
  /** "same as above" buttons depend on the row before. */
  function paintNeighbours(seqs) {
    for (const s of seqs) {
      const i = order.indexOf(s);
      if (i + 1 < order.length) paintRow(order[i + 1]);
    }
  }

  function renameTask(task, name) {
    name = name.trim();
    if (!name || name === task.name) return true;
    const other = taskByName(name);
    if (other && other.id !== task.id) {
      const n = countFor(task.id);
      if (!confirm(`Merge “${task.name}” into “${other.name}”? Its ${n} ${n === 1 ? 'burst moves' : 'bursts move'} there.`)) return false;
      for (const l of Object.values(labels.bursts)) if (l && l.task === task.id) l.task = other.id;
      labels.tasks = labels.tasks.filter((t) => t.id !== task.id);
    } else {
      task.name = name;
    }
    for (const s of order) paintRow(s);
    afterChange();
    return true;
  }

  /* ---------------------------------------------------------------- */
  /* Rows                                                              */
  /* ---------------------------------------------------------------- */
  function topTitles(events) {
    const counts = new Map();
    for (const e of events) {
      const t = str(e.title).trim();
      if (t) counts.set(t, (counts.get(t) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3);
  }

  function buildRow(b, eventsById, episodesById, index) {
    const seq = b.seq;
    const evs = (Array.isArray(b.eventIds) ? b.eventIds : []).map((id) => eventsById.get(String(id))).filter(Boolean);
    const missing = (Array.isArray(b.eventIds) ? b.eventIds.length : 0) - evs.length;
    const ep = b.episodeId != null ? episodesById.get(String(b.episodeId)) : null;

    const pick = el('input', { type: 'checkbox', 'aria-label': `Select burst ${seq}`, tabIndex: -1 });
    const input = el('input', {
      class: 'task', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Task',
      role: 'combobox', 'aria-autocomplete': 'list', tabIndex: -1, 'aria-expanded': 'false', 'aria-controls': `opts-${index}`, 'aria-label': `Task for burst ${seq}`,
    });
    const options = el('ul', { class: 'options', id: `opts-${index}`, role: 'listbox', hidden: true });
    const same = el('button', { class: 'same', type: 'button', text: 'same as above', tabIndex: -1 });
    const forSel = el('span', { class: 'for', hidden: true });
    const verdictBtns = VERDICTS.map((v) => el('button', { type: 'button', class: v, text: v, 'aria-pressed': 'false', tabIndex: -1 }));
    const comment = el('input', { class: 'comment', type: 'text', placeholder: 'comment', autocomplete: 'off', 'aria-label': `Comment on the note for burst ${seq}`, tabIndex: -1 });
    const lines = el('ol', { class: 'lines' });
    const log = el('details', { class: 'log' }, [el('summary', { text: `show what happened (${evs.length} ${evs.length === 1 ? 'line' : 'lines'})`, tabIndex: -1 }), lines]);

    let noteEl;
    if (b.ok) noteEl = el('p', { class: 'note', text: str(b.note) || '(no note)' });
    else noteEl = el('p', { class: 'note fail', text: `Sidekick could not file this burst${b.error ? `: ${str(b.error)}` : '.'}` });
    let filed = null;
    if (b.ok) {
      filed = el('p', { class: 'filed' }, ['Sidekick filed it under ', el('i', { text: ep ? str(ep.title) || `episode ${b.episodeId}` : `episode ${str(b.episodeId)}, which is not in the export` }), b.how ? ` · ${str(b.how)}` : '']);
    }

    const titles = topTitles(evs);
    const li = el('section', { class: 'burst', tabIndex: -1, dataset: { seq: String(seq) }, 'aria-label': `Burst ${seq}, ${hm(b.startT)} to ${hm(b.endT)}` }, [
      el('div', { class: 'meta' }, [
        el('span', { class: 'when', text: `${hm(b.startT)}–${hm(b.endT)}` }),
        el('span', { class: 'len', text: span(b.endT - b.startT) }),
        el('span', { class: 'seqno', text: `#${seq}` }),
        el('label', { class: 'pick' }, [pick, 'select']),
      ]),
      titles.length ? el('ul', { class: 'pages', 'aria-label': 'Pages' }, titles.map(([t, n]) => el('li', { title: t }, [t, n > 1 ? el('span', { class: 'count', text: ` ×${n}` }) : null]))) : el('p', { class: 'small', text: 'No page titles.' }),
      noteEl,
      filed,
      el('div', { class: 'label' }, [
        el('div', { class: 'combo' }, [input, forSel, same, options]),
        el('div', { class: 'verdict', role: 'group', 'aria-label': 'The note is' }, [el('span', { class: 'lead', text: 'note' }), ...verdictBtns]),
        comment,
      ]),
      log,
    ]);

    const row = { seq, burst: b, li, input, options, same, forSel, verdictBtns, comment, pick, log, lines, evs, missing, combo: null };

    // log lines are built when first opened
    log.addEventListener('toggle', () => { if (log.open && !lines.childElementCount) fillLines(row); });
    li.addEventListener('focusin', () => setCurrent(order.indexOf(seq), { focus: false }));
    li.addEventListener('click', (e) => {
      if (e.target === li || e.target.closest('.meta, .pages, .note, .filed')) focusRow(order.indexOf(seq));
    });
    pick.addEventListener('click', (e) => {
      const i = order.indexOf(seq);
      if (e.shiftKey && anchor != null) selectRange(anchor, i, true);
      else { toggleSelect(seq); anchor = i; }
      setCurrent(i, { focus: false });
    });
    same.addEventListener('click', () => sameAsAbove(seq));
    verdictBtns.forEach((btn, i) => btn.addEventListener('click', () => setVerdict(seq, VERDICTS[i])));
    comment.addEventListener('input', () => setComment(seq, comment.value));
    comment.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); focusRow(order.indexOf(seq)); }
    });
    wireCombo(row);
    return row;
  }

  function fillLines(row) {
    let lastTitle = null; // a page title is shown only when it changes
    const kids = row.evs.map((e) => {
      const kind = str(e.kind);
      const title = str(e.title);
      const showTitle = title && title !== lastTitle;
      if (title) lastTitle = title;
      return el('li', { class: ACTIVITY.has(kind) ? '' : 'passive' }, [
        el('span', { class: 't', text: e.t ? hms(e.t) : '' }),
        el('span', { class: 'k', text: kind }),
        el('span', { class: 'x', text: str(e.text) + (e.frame ? ` (${str(e.frame)})` : '') }),
        showTitle ? el('span', { class: 'pt', text: `on ${title}` }) : null,
      ]);
    });
    if (row.missing > 0) kids.push(el('li', { class: 'gone', text: `${row.missing} more ${row.missing === 1 ? 'line is' : 'lines are'} no longer in the log.` }));
    if (!kids.length) kids.push(el('li', { class: 'gone', text: 'None of its lines are in the log.' }));
    row.lines.replaceChildren(...kids);
  }

  function paintRow(seq) {
    const row = rowsBySeq.get(seq);
    if (!row) return;
    const l = labelOf(seq);
    const task = taskOf(seq);
    row.li.classList.toggle('labelled', !!task);
    row.li.classList.toggle('selected', selected.has(seq));
    row.pick.checked = selected.has(seq);
    if (document.activeElement !== row.input) row.input.value = task ? task.name : '';
    row.verdictBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(!!l && l.verdict === VERDICTS[i])));
    if (document.activeElement !== row.comment) row.comment.value = l ? str(l.comment) : '';
    const i = order.indexOf(seq);
    const above = i > 0 ? taskOf(order[i - 1]) : null;
    row.same.disabled = !above || (task && above.id === task.id);
    row.same.title = above ? `Use “${above.name}”` : 'The burst above has no task yet';
  }

  function paintProgress() {
    const total = order.length;
    let n = 0;
    for (const s of order) if (taskOf(s)) n++;
    $('progress').textContent = `${n} of ${total} labelled`;
    $('bar').style.width = total ? `${(100 * n) / total}%` : '0';
    const info = $('selInfo');
    info.hidden = !selected.size;
    info.textContent = selected.size ? `${selected.size} selected · Enter gives them a task · Esc clears` : '';
  }

  /* ---------------------------------------------------------------- */
  /* The task combobox                                                 */
  /* ---------------------------------------------------------------- */
  function suggestions(query) {
    const q = query.trim().toLowerCase();
    const recent = (a, b) => (lastUsed.get(b.id) || 0) - (lastUsed.get(a.id) || 0) || countFor(b.id) - countFor(a.id) || a.name.localeCompare(b.name);
    let list = labels.tasks.slice();
    if (q) {
      list = list.filter((t) => t.name.toLowerCase().includes(q));
      list.sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) || recent(a, b));
    } else list.sort(recent);
    const items = list.slice(0, 8).map((t) => ({ kind: 'task', task: t }));
    if (q && !taskByName(query)) items.push({ kind: 'new', name: query.trim() });
    return items;
  }

  function wireCombo(row) {
    const { input, options, seq } = row;
    const st = { open: false, items: [], active: -1 };
    row.combo = st;

    function targets() {
      return selected.size && selected.has(seq) ? order.filter((s) => selected.has(s)) : [seq];
    }
    function render() {
      st.items = suggestions(input.value);
      const q = input.value.trim().toLowerCase();
      if (q) {
        const exact = st.items.findIndex((it) => it.kind === 'task' && it.task.name.toLowerCase() === q);
        st.active = exact >= 0 ? exact : 0;
      } else st.active = -1;
      const n = targets().length;
      row.forSel.hidden = n < 2;
      row.forSel.textContent = n > 1 ? `for ${n} selected` : '';
      if (!st.items.length) return close(false);
      options.replaceChildren(...st.items.map((it, i) => el('li', {
        role: 'option', id: `${options.id}-${i}`, class: `${i === st.active ? 'active' : ''} ${it.kind === 'new' ? 'new' : ''}`.trim(), 'aria-selected': String(i === st.active),
        onmousedown: (e) => { e.preventDefault(); st.active = i; accept(); },
      }, it.kind === 'task' ? [it.task.name, el('span', { class: 'small', text: String(countFor(it.task.id)) })] : [`New task “${it.name}”`])));
      const wasOpen = st.open;
      options.hidden = false;
      st.open = true;
      if (!wasOpen) options.scrollIntoView({ block: 'nearest' }); // keep the list on screen near the bottom
      input.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-activedescendant', st.active >= 0 ? `${options.id}-${st.active}` : '');
    }
    function move(d) {
      if (!st.open) return render();
      if (!st.items.length) return;
      st.active = st.active < 0 ? (d > 0 ? 0 : st.items.length - 1) : (st.active + d + st.items.length) % st.items.length;
      [...options.children].forEach((li, i) => { li.classList.toggle('active', i === st.active); li.setAttribute('aria-selected', String(i === st.active)); });
      options.children[st.active]?.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', `${options.id}-${st.active}`);
    }
    function close(revert) {
      st.open = false;
      options.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      row.forSel.hidden = true;
      if (revert) { const t = taskOf(seq); input.value = t ? t.name : ''; }
    }
    function accept({ asNew = false } = {}) {
      const text = input.value.trim();
      let task = null;
      if (asNew) task = text ? taskByName(text) || newTask(text) : null;
      else {
        const it = st.items[st.active];
        if (it?.kind === 'task') task = it.task;
        else if (it?.kind === 'new') task = taskByName(it.name) || newTask(it.name);
        else if (text) task = taskByName(text) || newTask(text);
      }
      if (!task) { close(true); focusRow(order.indexOf(seq)); return; } // nothing typed: no change
      const ts = targets();
      close(false);
      clearSelection();
      setTask(ts, task);
      input.value = task.name;
      const last = Math.max(...ts.map((s) => order.indexOf(s)));
      focusRow(Math.min(last + 1, order.length - 1));
    }
    row.openCombo = () => { input.focus(); input.select(); render(); };

    input.addEventListener('focus', () => {
      if (selected.size && !selected.has(seq)) { clearSelection(); }
      render();
    });
    // A click into the box selects its text, so typing replaces the task.
    let selectOnUp = false;
    input.addEventListener('mousedown', () => { selectOnUp = document.activeElement !== input; });
    input.addEventListener('mouseup', (e) => { if (selectOnUp) { e.preventDefault(); input.select(); selectOnUp = false; } });
    input.addEventListener('input', render);
    input.addEventListener('blur', () => close(true));
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); accept({ asNew: e.shiftKey }); }
      else if (e.key === 'Escape') { e.preventDefault(); close(true); focusRow(order.indexOf(seq)); }
    });
  }

  /* ---------------------------------------------------------------- */
  /* Moving and selecting                                              */
  /* ---------------------------------------------------------------- */
  function setCurrent(i, { focus = true } = {}) {
    if (i < 0 || i >= order.length) return;
    if (current !== i) {
      const old = rowsBySeq.get(order[current]);
      if (old) { old.li.classList.remove('current'); old.li.tabIndex = -1; }
      current = i;
    }
    const row = rowsBySeq.get(order[i]);
    row.li.classList.add('current');
    row.li.tabIndex = 0;
    if (focus) {
      row.li.focus({ preventScroll: true });
      row.li.scrollIntoView({ block: 'nearest' });
    }
  }
  const focusRow = (i) => setCurrent(i, { focus: true });

  function toggleSelect(seq) {
    if (selected.has(seq)) selected.delete(seq);
    else selected.add(seq);
    paintRow(seq);
    paintProgress();
  }
  function selectRange(a, b, on) {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    for (let i = lo; i <= hi; i++) { if (on) selected.add(order[i]); paintRow(order[i]); }
    paintProgress();
  }
  function clearSelection() {
    const was = [...selected];
    selected.clear();
    anchor = null;
    for (const s of was) paintRow(s);
    paintProgress();
  }
  function sameAsAbove(seq) {
    const ts = selected.size && selected.has(seq) ? order.filter((s) => selected.has(s)) : [seq];
    const first = Math.min(...ts.map((s) => order.indexOf(s)));
    const above = first > 0 ? taskOf(order[first - 1]) : null;
    if (!above) { flash(seq, 'The burst above has no task yet.'); return false; }
    clearSelection();
    setTask(ts, above);
    return Math.max(...ts.map((s) => order.indexOf(s)));
  }
  /** A short message in the save corner, for a key that could not do anything. */
  function flash(seq, text) {
    if (failures > 0) return;
    $('saveState').replaceChildren(el('span', { text }));
    setTimeout(showSave, 1800);
    focusRow(order.indexOf(seq));
  }

  function onKey(e) {
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type !== 'checkbox') return;
    if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    if (t.closest && t.closest('.tasks')) return;
    if (!order.length) return;
    const k = e.key;
    const seq = order[current] ?? order[0];
    if (current < 0) setCurrent(0, { focus: false });
    const row = rowsBySeq.get(seq);
    const down = k === 'j' || k === 'J' || k === 'ArrowDown';
    const up = k === 'k' || k === 'K' || k === 'ArrowUp';
    if (down || up) {
      e.preventDefault();
      const next = Math.max(0, Math.min(order.length - 1, current + (down ? 1 : -1)));
      if (e.shiftKey) {
        if (anchor == null) { anchor = current; selected.add(order[current]); }
        selected.clear();
        selectRange(anchor, next, true);
        for (const s of order) paintRow(s);
      }
      focusRow(next);
      return;
    }
    if (k === 'Escape') {
      if (selected.size) { e.preventDefault(); clearSelection(); }
      return;
    }
    if (e.shiftKey && k !== 'Enter') return;
    const isButton = t instanceof HTMLButtonElement || (t.tagName === 'SUMMARY');
    switch (k) {
      case 'Enter':
      case 't':
        if (isButton && k === 'Enter') return; // let the button work
        e.preventDefault();
        if (selected.size && !selected.has(seq)) {
          // give the selection its task from its last row
          const last = order.filter((s) => selected.has(s)).pop();
          setCurrent(order.indexOf(last), { focus: true });
          rowsBySeq.get(last).openCombo();
        } else row.openCombo();
        break;
      case 's': {
        e.preventDefault();
        const last = sameAsAbove(seq);
        if (last !== false) focusRow(Math.min(last + 1, order.length - 1));
        break;
      }
      case '1': case '2': case '3':
        e.preventDefault();
        setVerdict(seq, VERDICTS[Number(k) - 1]);
        break;
      case 'c':
        e.preventDefault();
        row.comment.focus();
        break;
      case 'o':
      case ' ':
        if (isButton && k === ' ') return;
        e.preventDefault();
        row.log.open = !row.log.open;
        break;
      case 'x':
        e.preventDefault();
        toggleSelect(seq);
        anchor = current;
        break;
      case 'n': {
        e.preventDefault();
        for (let d = 1; d <= order.length; d++) {
          const i = (current + d) % order.length;
          if (!taskOf(order[i])) { focusRow(i); return; }
        }
        flash(seq, 'Every burst has a task.');
        break;
      }
      case 'Delete':
      case 'Backspace': {
        e.preventDefault();
        const ts = selected.size ? order.filter((s) => selected.has(s)) : [seq];
        clearSelection();
        setTask(ts, null);
        break;
      }
      default:
    }
  }

  /* ---------------------------------------------------------------- */
  /* The tasks panel                                                   */
  /* ---------------------------------------------------------------- */
  const taskRows = new Map(); // id -> { row, name, count, status }
  function paintTasks() {
    const list = $('taskList');
    const tasks = labels.tasks.slice().sort((a, b) => firstUse(a.id) - firstUse(b.id));
    $('tasksHead').textContent = tasks.length ? `Your tasks (${tasks.length})` : 'Your tasks';
    for (const id of [...taskRows.keys()]) if (!tasks.some((t) => t.id === id)) { taskRows.get(id).row.remove(); taskRows.delete(id); }
    if (!tasks.length) {
      list.replaceChildren(el('p', { class: 'task-none', text: 'None yet. Type a task name on a burst to make one.' }));
      return;
    }
    list.querySelector('.task-none')?.remove();
    for (const t of tasks) {
      let r = taskRows.get(t.id);
      if (!r) r = makeTaskRow(t);
      const n = countFor(t.id);
      r.count.textContent = `${n} ${n === 1 ? 'burst' : 'bursts'}`;
      if (document.activeElement !== r.name) r.name.value = t.name;
      r.status.value = t.status || '';
      r.status.classList.toggle('unset', !t.status);
      list.append(r.row); // keeps order
    }
  }
  function firstUse(id) {
    const i = order.findIndex((s) => labelOf(s)?.task === id);
    return i < 0 ? Infinity : i;
  }
  function makeTaskRow(t) {
    const name = el('input', { class: 'name', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Task name' });
    const count = el('span', { class: 'count' });
    const status = el('select', { 'aria-label': 'Status' }, [
      el('option', { value: '', text: 'set status…' }),
      ...STATUSES.map((s) => el('option', { value: s, text: s })),
    ]);
    const row = el('div', { class: 'task-row' }, [name, count, status]);
    const commit = () => {
      const task = taskById(t.id);
      if (!task) return;
      if (!renameTask(task, name.value)) name.value = task.name;
      else name.value = taskById(t.id)?.name ?? name.value;
    };
    name.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); name.blur(); }
      if (e.key === 'Escape') { e.preventDefault(); name.value = taskById(t.id)?.name ?? ''; name.blur(); }
    });
    name.addEventListener('change', commit);
    status.addEventListener('change', () => {
      const task = taskById(t.id);
      if (!task) return;
      task.status = status.value || null;
      status.classList.toggle('unset', !task.status);
      changed();
    });
    const r = { row, name, count, status };
    taskRows.set(t.id, r);
    return r;
  }

  /* ---------------------------------------------------------------- */
  /* Loading                                                           */
  /* ---------------------------------------------------------------- */
  async function getJSON(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `${url}: ${res.status}`);
    return res.json();
  }
  function showEmpty(text) {
    $('empty').hidden = false;
    $('empty').textContent = text;
    document.querySelector('.layout').hidden = true;
    $('progress').textContent = '';
  }

  /** Checks a loaded labels file; returns a fresh one when it does not fit. */
  function cleanLabels(raw) {
    const fresh = { version: 1, day: dayName, savedAt: null, tasks: [], bursts: {} };
    if (!raw || typeof raw !== 'object' || raw.version !== 1) return fresh;
    const tasks = (Array.isArray(raw.tasks) ? raw.tasks : [])
      .filter((t) => t && t.id != null && typeof t.name === 'string')
      .map((t) => ({ id: String(t.id), name: t.name, status: STATUSES.includes(t.status) ? t.status : null }));
    const ids = new Set(tasks.map((t) => t.id));
    const bursts = {};
    for (const [k, l] of Object.entries(raw.bursts && typeof raw.bursts === 'object' ? raw.bursts : {})) {
      if (!l || typeof l !== 'object') continue;
      bursts[k] = {
        task: l.task != null && ids.has(String(l.task)) ? String(l.task) : null,
        verdict: VERDICTS.includes(l.verdict) ? l.verdict : null,
        comment: typeof l.comment === 'string' ? l.comment : '',
        activityIds: Array.isArray(l.activityIds) ? l.activityIds : [],
      };
    }
    return { version: 1, day: dayName, savedAt: raw.savedAt ?? null, tasks, bursts };
  }

  async function load() {
    let listing;
    try {
      listing = await getJSON('/api/days');
    } catch (e) {
      return showEmpty(`Could not reach the server: ${e.message}`);
    }
    const days = listing.days || [];
    if (!days.length) return showEmpty(listing.missing ? `The data folder does not exist: ${listing.dataDir}` : `No day-*.json files in ${listing.dataDir}.`);
    const want = new URLSearchParams(location.search).get('day');
    const pickDay = days.find((d) => d.name === want) || days.find((d) => d.labelled) || days[0];
    dayName = pickDay.name;
    if (days.length > 1) {
      const sel = $('daySelect');
      sel.hidden = false;
      sel.replaceChildren(...days.map((d) => el('option', { value: d.name, text: d.name, selected: d.name === dayName })));
      sel.addEventListener('change', () => { location.search = `?day=${encodeURIComponent(sel.value)}`; });
    } else $('dayName').textContent = `· ${dayName}`;
    document.title = `${dayName} · Sidekick labels`;

    let rawLabels;
    try {
      [day, rawLabels] = await Promise.all([getJSON(`/api/day/${encodeURIComponent(dayName)}`), getJSON(`/api/labels/${encodeURIComponent(dayName)}`)]);
    } catch (e) {
      return showEmpty(`Could not load ${dayName}: ${e.message}`);
    }
    labels = cleanLabels(rawLabels);
    // tasks no burst uses are dropped; label entries for bursts not in this export are kept as they are
    pruneTasks();

    const eventsById = new Map((Array.isArray(day.events) ? day.events : []).filter((e) => e && e.id != null).map((e) => [String(e.id), e]));
    const episodesById = new Map((Array.isArray(day.episodes) ? day.episodes : []).filter((e) => e && e.id != null).map((e) => [String(e.id), e]));
    bursts = (Array.isArray(day.bursts) ? day.bursts : []).filter((b) => b && b.seq != null && Number.isFinite(b.startT)).slice().sort((a, b) => a.startT - b.startT || a.seq - b.seq);
    if (!bursts.length) return showEmpty(`${dayName} has no bursts.`);

    const list = $('list');
    const kids = [];
    let prev = null;
    bursts.forEach((b, i) => {
      if (!prev || dayKey(prev.endT ?? prev.startT) !== dayKey(b.startT)) {
        kids.push(el('div', { class: 'group' }, [el('h2', { text: dayTitle(b.startT) }), el('span', { class: 'small', text: `from ${hm(b.startT)}` })]));
      } else if (b.startT - (prev.endT ?? prev.startT) >= GAP_MS) {
        kids.push(el('div', { class: 'group' }, [el('h3', { text: hm(b.startT) }), el('span', { class: 'small', text: `after ${span(b.startT - (prev.endT ?? prev.startT))} away` })]));
      }
      const row = buildRow(b, eventsById, episodesById, i);
      rowsBySeq.set(b.seq, row);
      order.push(b.seq);
      kids.push(row.li);
      prev = b;
    });
    list.replaceChildren(...kids);
    // suggestions start in order of most use
    for (const t of labels.tasks) lastUsed.set(t.id, 0);
    for (const s of order) paintRow(s);
    paintProgress();
    paintTasks();
    showSave();
    const firstOpen = order.findIndex((s) => !taskOf(s));
    setCurrent(firstOpen < 0 ? 0 : firstOpen, { focus: true });
    if (firstOpen <= 0) window.scrollTo(0, 0);
  }

  // The sticky top line's height, for scroll margins.
  const top = $('top');
  new ResizeObserver(() => document.documentElement.style.setProperty('--top', `${top.offsetHeight}px`)).observe(top);
  document.addEventListener('keydown', onKey);
  load();
})();
