// The corner mark in a real Chromium with the built extension: draws each step (mark, dot, peek,
// card) on a made-up page by sending the service worker what the core would send, checks that a
// click on the owl reaches the extension, and records a clip (mark-ladder.webm) and screenshots.
//   node app/build.mjs && node app/dev/demo/check-mark.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ext = path.resolve(here, '..', '..', 'extension');
const tmp = path.join(here, '.video');
rmSync(tmp, { recursive: true, force: true });
mkdirSync(path.join(here, 'shots'), { recursive: true });
const SIZE = { width: 1100, height: 640 };
const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: SIZE, recordVideo: { dir: tmp, size: SIZE }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const body = `<title>Apply - Corvale Fellowship</title><style>body{margin:0;font:16px system-ui;color:#1c1c1c;background:#fff}header{padding:16px 40px;border-bottom:1px solid #e6e6e6;font-weight:700}main{max-width:640px;padding:28px 40px}label{display:block;margin:18px 0 6px;font-size:14px;color:#555}input,textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font:inherit}</style><header>Corvale Fellowship (a made-up page)</header><main><h1>Application form</h1><label>Project title</label><input value="A year of tide-mill restoration"><label>Personal statement</label><textarea rows="6" placeholder="Not started"></textarea></main>`;
await ctx.route('https://corvale.example.org/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body }));
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto('https://corvale.example.org/apply');
const extPage = await ctx.newPage();
await extPage.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
await sw.evaluate(() => {
  self.__got = [];
  chrome.runtime.onMessage.addListener((m) => void ((m?.type === 'mark-action' || m?.type === 'open-panel') && self.__got.push(m)));
});
await page.bringToFront();
const draw = (show) =>
  extPage.evaluate(async (show) => {
    const [tab] = await chrome.tabs.query({ url: 'https://corvale.example.org/*' });
    return chrome.runtime.sendMessage({ to: 'sw', type: 'mark', tabId: tab.id, show });
  }, show);
const shot = (name) => page.screenshot({ path: path.join(here, 'shots', name) });
const owl = { x: SIZE.width - 16 - 17, y: SIZE.height - 16 - 15 };
const OPEN = { label: 'Open in Sidekick', action: 'open', panel: true };
const out = {};

// 0. The faded owl: a page that is no task of theirs.
await draw({ id: 'idle', kind: 'idle', dot: false, faded: true, peek: null, card: { title: 'Not one of your tasks', lines: [{ label: 'Last on', text: 'Fellowship application' }, { label: 'Left off', text: 'Saved a draft with the project title filled in.' }], note: '', actions: [{ ...OPEN, primary: true }] } });
await page.waitForTimeout(1800);
await shot('mark-0-faded.png');

// 1. The mark alone, on a task's page.
const task = { id: 't:1', kind: 'task', dot: false, faded: false, peek: null, card: { title: 'Fellowship application', lines: [{ label: 'Left off', text: 'Saved a draft with the project title filled in.' }], note: '', actions: [{ ...OPEN, primary: true }] } };
out.drawn = await draw(task);
await page.waitForTimeout(1800);
await shot('mark-1-owl.png');

// 2. A return reminder: the dot and one peek, which retracts.
const reminder = {
  id: 'r:n1',
  kind: 'reminder',
  dot: true,
  peek: 'Back after 3 hours',
  card: {
    title: 'AI Safety and Security Learning',
    lines: [],
    sections: [
      { label: 'Where you left off', by: 'device', items: [{ text: 'Reading about trust boundaries. You’d just reached the quick check on an HR bot.' }] },
      { label: 'Next', by: 'device', items: [{ text: 'Answer the quick check on the HR bot.' }] },
      {
        label: 'Looked up for you',
        by: 'cloud',
        items: [
          { q: 'what is a trust boundary in ai security', text: 'The line between what a system controls and what it doesn’t.' },
          { q: 'when is a trust boundary broken', text: 'When unchecked outside data reaches a trusted context.' },
        ],
      },
    ],
    note: '',
    actions: [{ ...OPEN, primary: true }, { label: 'Dismiss', action: 'dismiss' }],
  },
};
await draw(reminder);
await page.waitForTimeout(1500);
await shot('mark-2-peek.png');
await page.waitForTimeout(4500);
await shot('mark-3-dot.png');

// 3. The card, opened by a click on the owl.
await page.mouse.move(owl.x, owl.y, { steps: 12 });
await page.waitForTimeout(400);
await page.mouse.click(owl.x, owl.y);
await page.waitForTimeout(2500);
await shot('mark-4-card.png');
out.afterOpen = await sw.evaluate(() => self.__got.map((m) => [m.type, m.action ?? null]));
// "Open in Sidekick": the card's first button (the shadow root is closed, so it is clicked by position).
await page.mouse.click(SIZE.width - 16 - 300 + 14 + 56, SIZE.height - 16 - 31 - 8 - 12 - 14);
await page.waitForTimeout(900);
out.afterButton = await sw.evaluate(() => self.__got.map((m) => [m.type, m.action ?? null]));
out.cardClosed = await page.evaluate(() => document.getElementById('sidekick-mark')?.dataset.open === '0');

// 4. An offer to look a search up, on another kind of message.
await draw({
  id: 'o:1:1',
  kind: 'offer',
  dot: true,
  peek: 'Look something up?',
  card: { title: 'Look this up while you’re away?', lines: [{ label: 'For', text: 'Fellowship application' }, { label: '', text: '“how long should a fellowship personal statement be”' }], note: 'Only this search leaves your device.', actions: [{ label: 'Send to Gemini', action: 'send', primary: true }, { label: 'Not now', action: 'later' }] },
});
await page.waitForTimeout(2200);
await page.mouse.click(owl.x, owl.y);
await page.waitForTimeout(2500);
await shot('mark-5-offer.png');
out.host = await page.evaluate(() => !!document.getElementById('sidekick-mark'));
await draw(null);
await page.waitForTimeout(600);
out.removed = await page.evaluate(() => !document.getElementById('sidekick-mark'));
out.messages = await sw.evaluate(() => self.__got.map((m) => [m.type, m.action ?? null]));
// Sidekick must not record clicks on its own mark as the person's activity.
out.recordedClicks = (await sw.evaluate(() => chrome.storage.local.get('events'))).events?.filter((e) => e.kind === 'click').map((e) => e.text) ?? [];
console.log(JSON.stringify(out));
const video = page.video();
await ctx.close();
renameSync(await video.path(), path.join(here, 'mark-ladder.webm'));
rmSync(tmp, { recursive: true, force: true });
