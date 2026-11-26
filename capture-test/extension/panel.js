// Side panel: shows the log live and offers Pause, Copy and Clear.

const $ = (id) => document.getElementById(id);

const GROUPS = {
  click: 'action', enter: 'action', submitted: 'action',
  typed: 'edit', chose: 'edit', selected: 'edit',
  copied: 'clip', cut: 'clip', pasted: 'clip',
  page: 'browser', tab: 'browser', nav: 'browser', focus: 'browser',
};

const time = (t) => new Date(t).toLocaleTimeString('en-GB', { hour12: false });

function whereOf(event) {
  const parts = [];
  if (event.tabId != null) parts.push(`tab ${event.tabId}`);
  if (event.frame) parts.push(event.frame); // before the title, which may be cut short
  if (event.title || event.url) parts.push(event.title || event.url);
  return parts.join(' · ');
}

// One plain-text line per event, oldest first: the form the local model would read.
function asText(events) {
  return events
    .map((e) => [time(e.t), e.tabId != null ? `tab ${e.tabId}` : 'chrome', e.title || e.url || '-', e.text].join('  '))
    .join('\n');
}

const MAX_ROWS = 300;

let current = [];

function render(events, paused) {
  current = events;
  $('count').textContent = String(events.length);
  $('state').hidden = !paused;
  $('b-pause').textContent = paused ? 'Resume' : 'Pause';
  $('empty').hidden = events.length > 0;

  // The log can hold 2000 lines; drawing them all on every new event is slow.
  const oldest = Math.max(0, events.length - MAX_ROWS);
  $('more').hidden = oldest === 0;
  $('more').textContent = `Showing the newest ${MAX_ROWS} of ${events.length} lines. Copy log copies all of them.`;

  const rows = document.createDocumentFragment();
  for (let i = events.length - 1; i >= oldest; i--) {
    const event = events[i];
    const row = document.createElement('li');

    const when = document.createElement('span');
    when.className = 'time';
    when.textContent = time(event.t);

    const what = document.createElement('div');
    what.className = 'what';
    const kind = document.createElement('span');
    kind.className = `kind ${GROUPS[event.kind] ?? 'browser'}`;
    kind.textContent = event.kind;
    what.append(kind, event.text);

    const where = document.createElement('div');
    where.className = 'where';
    where.textContent = whereOf(event);
    where.title = where.textContent;

    row.append(when, what, where);
    rows.append(row);
  }
  $('log').replaceChildren(rows);
}

async function refresh() {
  const { events = [], paused = false } = await chrome.storage.local.get(['events', 'paused']);
  render(events, paused);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.events || changes.paused)) refresh();
});

$('b-pause').addEventListener('click', async () => {
  const { paused = false } = await chrome.storage.local.get('paused');
  await chrome.storage.local.set({ paused: !paused });
});

let clearArmedUntil = 0;

$('b-clear').addEventListener('click', async () => {
  // The Note test keeps its own copy of the log; Clear must delete that too.
  const noteKeys = ['noteSnapshot', 'noteRunReal'];
  const found = await chrome.storage.local.get(noteKeys).catch(() => ({}));
  const hasCopy = noteKeys.some((k) => found[k]);
  const status = $('copy-status');
  if (hasCopy && Date.now() > clearArmedUntil) {
    // Asked in the panel with a second click, not confirm(): a side panel may not show dialogs.
    clearArmedUntil = Date.now() + 6000;
    status.hidden = false;
    status.textContent = "This also deletes the Note test's copy of the log and your marks. Click Clear again to confirm.";
    return;
  }
  clearArmedUntil = 0;
  status.hidden = true;
  if (hasCopy) await chrome.storage.local.remove(noteKeys).catch(() => {});
  // Cleared by the background script so it cannot collide with a write in progress.
  chrome.runtime.sendMessage({ type: 'capture-clear' }).catch(() => {});
});

$('b-note').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('note.html') });
});

async function copyText(text, what) {
  const status = $('copy-status');
  status.hidden = false;
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = `Copied ${current.length} lines${what}. Look them over before sharing: they include what you typed.`;
    $('copy-fallback').hidden = true;
  } catch {
    status.textContent = 'Could not copy automatically. Select the text below and copy it.';
    $('copy-fallback').value = text;
    $('copy-fallback').hidden = false;
  }
}

$('b-copy').addEventListener('click', () => copyText(asText(current), ''));

// The raw events array, oldest first, as stored: save it to a file for the
// Note test's dev runner (capture-test/dev/run.html?log=...).
$('b-copy-json').addEventListener('click', () => copyText(JSON.stringify(current), ' as JSON'));

// ---------- raw recording ----------

const rawSend = (msg) => chrome.runtime.sendMessage({ type: 'raw-control', ...msg }).catch(() => {});

async function rawRefresh() {
  const { rawOn = false, rawTask = '', rawTasks = [] } = await chrome.storage.local.get(['rawOn', 'rawTask', 'rawTasks']);
  $('raw').classList.toggle('on', rawOn);
  $('raw-toggle').textContent = rawOn ? 'Stop raw recording' : 'Start raw recording';
  $('raw-state').textContent = rawOn ? '● recording' : 'off';
  $('raw-task').textContent = rawTask || 'none';
  const list = document.createDocumentFragment();
  const buttons = document.createDocumentFragment();
  for (const name of rawTasks) {
    const option = document.createElement('option');
    option.value = name;
    list.append(option);
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.className = name === rawTask ? 'current' : '';
    b.addEventListener('click', () => rawSend({ action: 'label', task: name }));
    buttons.append(b);
  }
  $('raw-recent-list').replaceChildren(list);
  $('raw-recent').replaceChildren(buttons);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.rawOn || changes.rawTask || changes.rawTasks)) rawRefresh();
});

$('raw-toggle').addEventListener('click', async () => {
  const { rawOn = false } = await chrome.storage.local.get('rawOn');
  rawSend({ action: rawOn ? 'stop' : 'start' });
});

$('raw-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const task = $('raw-input').value.trim();
  if (!task) return;
  rawSend({ action: 'label', task });
  $('raw-input').value = '';
});

$('raw-none').addEventListener('click', () => rawSend({ action: 'label', task: '' }));

$('raw-open').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('recorder.html') }));

rawRefresh();
refresh();
