// The raw recording's page: counts, export as JSON Lines, delete.
/* global rawStore */

const $ = (id) => document.getElementById(id);
const time = (t) => new Date(t).toLocaleString('en-GB', { hour12: false });

function fill(table, rows, head) {
  const out = [`<tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>`];
  for (const row of rows) {
    out.push(`<tr>${row.map((c, i) => `<td class="${i ? 'n' : ''}"></td>`).join('')}</tr>`);
  }
  table.innerHTML = out.join('');
  [...table.querySelectorAll('tr')].slice(1).forEach((tr, r) => {
    [...tr.children].forEach((td, c) => (td.textContent = String(rows[r][c])));
  });
}

async function summarise() {
  const tasks = new Map();
  const kinds = new Map();
  let n = 0;
  let bytes = 0;
  let first = null;
  let last = null;
  await rawStore.each((r) => {
    n++;
    bytes += (r.text?.length ?? 0) + 200;
    first ??= r.t;
    last = r.t;
    const task = r.task || '(no task)';
    const k = tasks.get(task) ?? { lines: 0, from: r.t, to: r.t };
    k.lines++;
    k.to = r.t;
    tasks.set(task, k);
    kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + 1);
  });
  $('summary').textContent = n
    ? `${n} records, about ${(bytes / 1e6).toFixed(1)} MB, from ${time(first)} to ${time(last)}.`
    : 'Nothing recorded yet. Start raw recording in the side panel.';
  fill($('tasks'), [...tasks].map(([name, k]) => [name, k.lines, time(k.from), time(k.to)]), ['Task', 'Records', 'First', 'Last']);
  fill($('kinds'), [...kinds].sort((a, b) => b[1] - a[1]), ['Kind', 'Records']);
}

$('export').addEventListener('click', async () => {
  $('status').textContent = 'Exporting…';
  const { rawTasks = [] } = await chrome.storage.local.get('rawTasks');
  const parts = [`${JSON.stringify({ type: 'header', format: 'capture-raw', version: 1, exportedAt: Date.now(), tasks: rawTasks })}\n`];
  let n = 0;
  await rawStore.each((r) => {
    parts.push(`${JSON.stringify(r)}\n`);
    n++;
  });
  const blob = new Blob(parts, { type: 'application/x-ndjson' });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `capture-raw-${stamp}.jsonl`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('status').textContent = `Exported ${n} records as ${a.download}. Move it into capture-test/private/ so it stays out of git.`;
});

let armed = 0;
$('delete').addEventListener('click', async () => {
  if (Date.now() > armed) {
    armed = Date.now() + 6000;
    $('status').textContent = 'This deletes the whole raw recording from this browser and cannot be undone. Click Delete again to confirm.';
    return;
  }
  armed = 0;
  await rawStore.clear();
  $('status').textContent = 'Deleted.';
  summarise();
});

summarise();
