// Records a walkthrough of the task-list flow in the integration preview (the real core and
// panel, the fake model, the bench's made-up sample log). Needs the preview server:
//   node app/dev/serve.mjs 5191      then      node app/dev/demo/record-task-flow.mjs
// Writes task-list-flow.webm next to this file.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { renameSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(here, '.video');
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
const SIZE = { width: 1180, height: 720 };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: SIZE, colorScheme: 'dark', recordVideo: { dir: tmp, size: SIZE } });
const page = await context.newPage();
await page.goto('http://localhost:5191/app/dev/integration.html');
await page.waitForFunction(() => window.__sidekickCore && document.querySelector('#panel')?.contentDocument?.querySelector('.add-title'));

// The left side becomes an explainer: a caption for each step, what Chrome is showing, and what
// Sidekick did with it (including the hidden tasks, which the panel itself never shows).
await page.evaluate(() => {
  const main = document.querySelector('main');
  for (const el of [...main.children]) el.style.display = 'none';
  const css = document.createElement('style');
  css.textContent = `
    body { background: #101012; }
    main { padding: 28px 30px; color: #e8e8e6; overflow: hidden; }
    aside { width: 400px; }
    #x-step { font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #7aa7ff; margin-bottom: 8px; min-height: 16px; }
    #x-cap { font-size: 23px; line-height: 1.3; font-weight: 600; min-height: 92px; margin-bottom: 6px; }
    #x-sub { font-size: 14.5px; line-height: 1.5; color: #a9a9a4; min-height: 66px; margin-bottom: 18px; }
    .x-h { font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: #8a8a85; margin: 16px 0 6px; }
    .x-box { border: 1px solid #2c2c30; border-radius: 10px; background: #17171a; padding: 10px 12px; font-size: 13px; }
    #x-chrome { color: #cfcfcb; min-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .x-row { display: flex; gap: 10px; align-items: baseline; padding: 3px 0; }
    .x-row .a { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #bdbdb8; }
    .x-row .b { flex: none; max-width: 52%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .x-mine { color: #6fd3a0; } .x-hid { color: #8f8f8a; font-style: italic; } .x-merge { color: #f2b84b; }
    .x-empty { color: #6f6f6a; }
    .x-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .x-n { color: #8a8a85; font-variant-numeric: tabular-nums; }
  `;
  document.head.append(css);
  const box = document.createElement('div');
  box.innerHTML = `
    <div id="x-step"></div><div id="x-cap"></div><div id="x-sub"></div>
    <div class="x-h">In Chrome right now (made-up activity)</div><div class="x-box" id="x-chrome"></div>
    <div class="x-h">What Sidekick did with each batch of activity</div><div class="x-box" id="x-filed"></div>
    <div class="x-cols">
      <div><div class="x-h">Your tasks</div><div class="x-box" id="x-mine"></div></div>
      <div><div class="x-h">Hidden tasks (never shown in the panel)</div><div class="x-box" id="x-hidden"></div></div>
    </div>`;
  main.append(box);
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const short = (s) => esc(String(s ?? '').replace(/^Work on /, ''));
  setInterval(() => {
    const p = window.__sidekickCore.pipeline;
    const eps = p.episodes();
    const mine = (ep) => ep && ep.user && !ep.removed;
    const last = p.events().findLast((e) => e.title);
    document.getElementById('x-chrome').textContent = last ? last.title : 'Nothing yet';
    const filed = p.filed().filter((b) => b.ok).slice(-6);
    document.getElementById('x-filed').innerHTML = filed.length
      ? filed.map((b) => {
          const ep = eps.find((x) => x.id === b.episodeId);
          const merged = (b.merged || []).some((m) => m.signal === 'task');
          const to = merged ? `<span class="b x-merge">merged into ${esc(ep?.title)}</span>` : mine(ep) ? `<span class="b x-mine">→ ${esc(ep.title)}</span>` : `<span class="b x-hid">→ hidden</span>`;
          return `<div class="x-row"><span class="a">${short(b.subject)}</span>${to}</div>`;
        }).join('')
      : '<span class="x-empty">Nothing filed yet</span>';
    const row = (ep) => `<div class="x-row"><span class="a">${esc(ep.title)}</span><span class="x-n">${ep.bursts.length} ${ep.bursts.length === 1 ? 'note' : 'notes'}</span></div>`;
    const m = eps.filter(mine);
    const h = eps.filter((ep) => !mine(ep));
    document.getElementById('x-mine').innerHTML = m.length ? m.map(row).join('') : '<span class="x-empty">None yet</span>';
    document.getElementById('x-hidden').innerHTML = h.length ? h.map(row).join('') : '<span class="x-empty">None yet</span>';
  }, 150);
});

const panel = page.frameLocator('#panel');
const wait = (ms) => page.waitForTimeout(ms);
const press = (id) => page.evaluate((x) => document.getElementById(x).click(), id); // the preview's own controls are hidden behind the explainer
const say = async (step, cap, sub = '', ms = 4500) => {
  await page.evaluate(([a, b, c]) => {
    document.getElementById('x-step').textContent = a;
    document.getElementById('x-cap').textContent = b;
    document.getElementById('x-sub').textContent = c;
  }, [step, cap, sub]);
  await wait(ms);
};
const addTask = async (title, desc = '') => {
  await panel.locator('.add-task .add-title').pressSequentially(title, { delay: 55 });
  await wait(500);
  if (desc) {
    await panel.locator('.add-task .add-desc').pressSequentially(desc, { delay: 40 });
    await wait(500);
  }
  await panel.locator('.add-task button[type=submit]').click();
  await wait(1500);
};
const filedCount = () => page.evaluate(() => window.__sidekickCore.pipeline.filed().length);
const untilFiled = (n) => page.waitForFunction((k) => window.__sidekickCore.pipeline.filed().length >= k, n, { timeout: 120_000 });

await say('1 · Start', 'Home starts empty. Sidekick no longer makes up tasks.', 'You tell it what you are working on, like a to-do list. It only keeps notes on those.', 5000);

await say('2 · Add your tasks', 'Add a task: a name, and a description if you like.', 'The description is given to the on-device model wherever the name is, so it can tell what belongs to the task.', 2500);
await addTask('Laptop shopping', 'A 14 inch laptop for work');
await addTask('Northwind designer application');
await say('2 · Add your tasks', 'Two tasks, no notes yet.', 'Nothing has been filed. Sidekick waits for activity in Chrome.', 3500);

await page.evaluate(() => (document.getElementById('speed').value = '10'));
await say('3 · Browse as usual', 'Now you just use Chrome.', 'Each batch of activity gets a short note. The note is filed into the task it belongs to. (Sped up 10×.)', 1500);
await press('replay');
await untilFiled(6);
await say('3 · Browse as usual', 'Notes land in the task they belong to.', 'Home leads with the task you are on right now. Green on the left means "filed into one of your tasks".', 500);
await untilFiled(10);
await press('stop');
await say('4 · Activity that fits no task', 'An expense report and an inbox check fit neither task.', 'They are not dropped: they go into hidden tasks. The panel on the right never shows them; only this explainer does.', 7000);

await say('5 · Add a task later', 'Suppose that expense report was real work. Add it as a task now.', '', 2000);
await addTask('Contoso expense report');
await say('5 · Add a task later', 'The new task starts with no notes.', 'The earlier expense work is still sitting in a hidden task.', 3500);
await press('replay');
await say('6 · Hidden work is picked up', 'Next time that hidden work gets activity, Sidekick asks whether it is one of your tasks.', 'On a yes, the whole hidden task (notes and pages) is merged into yours.', 500);
await page.waitForFunction(() => window.__sidekickCore.pipeline.filed().some((b) => (b.merged || []).some((m) => m.signal === 'task')), null, { timeout: 120_000 });
await say('6 · Hidden work is picked up', 'Merged: the new task now holds the earlier notes too.', 'From here on, that page is filed straight into the task, with no question asked.', 6000);
const before = await filedCount();
await page.waitForFunction((k) => { const p = window.__sidekickCore.pipeline; return p.filed().length >= 21 || (p.filed().length > k && !p.nextBurst()); }, before, { timeout: 120_000 }).catch(() => {});
await wait(1500);
await press('stop');

await say('7 · Inside a task', 'Open a task to see its notes.', 'The name and description are yours. The model only writes the summary under them.', 1500);
const row = panel.locator('.task-row, .now-task', { hasText: 'Contoso expense report' }).first();
if (!(await row.isVisible())) {
  // The expense report was submitted in the made-up activity, so Home lists the task under "done this week".
  await say('7 · Inside a task', 'The report was submitted, so the task counts as done.', 'Done tasks fold away under "done this week".', 2500);
  await panel.locator('[data-fk="done"]').click();
  await wait(1500);
}
await row.click();
await wait(4500);
await panel.locator('[data-fk="task-edit"]').click();
await wait(800);
await panel.locator('.task-edit input[name=desc]').pressSequentially('Taxi receipts for the March trip', { delay: 40 });
await wait(600);
await panel.locator('.task-edit button[type=submit]').click();
await say('7 · Inside a task', 'You can edit the name or description at any time.', '', 3500);

await say('8 · Remove a task', 'Removing a task takes it off your list.', 'Its notes are kept out of sight, and adding the same name brings them back.', 2000);
await panel.locator('[data-fk="task-remove"]').click();
await wait(4000);

await say('That is the flow', 'You own the list. Sidekick fills in the log.', 'Tested here with a stand-in model and made-up activity; not yet measured on Chrome’s on-device model.', 6000);

const video = page.video();
await context.close();
await browser.close();
const out = path.join(here, 'task-list-flow.webm');
renameSync(await video.path(), out);
rmSync(tmp, { recursive: true, force: true });
console.log(out);
