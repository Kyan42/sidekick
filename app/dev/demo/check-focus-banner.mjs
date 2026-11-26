// Checks the focus nudge in a real Chromium with the built extension loaded: the service worker
// puts it on a page, a click on its button sends focus-action to the extension, and it goes away.
//   node app/build.mjs && node app/dev/demo/check-focus-banner.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');
const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1100, height: 700 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
await ctx.route('https://videos.example.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Cat videos</title><h1>Cat videos</h1><p>A made-up page.</p>' }));
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
const page = await ctx.newPage();
await page.goto('https://videos.example.com/watch');

// Sent as the core sends it: a runtime message to the service worker, here from an extension page.
const extPage = await ctx.newPage();
await extPage.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
await sw.evaluate(() => {
  self.__got = [];
  chrome.runtime.onMessage.addListener((m) => void (m?.type === 'focus-action' && self.__got.push(m)));
});
const out = await extPage.evaluate(async () => {
  const [tab] = await chrome.tabs.query({ url: 'https://videos.example.com/*' });
  const show = { id: 'check-1', pageTitle: 'Cat videos', tasks: [{ id: 1, title: 'Fellowship application' }], more: 0, canAttach: true, snoozeMin: 10 };
  const shown = await chrome.runtime.sendMessage({ to: 'sw', type: 'focus-banner', tabId: tab.id, show });
  const blocked = await chrome.runtime.sendMessage({ to: 'sw', type: 'focus-banner', tabId: 999999, show }); // no such tab: reported, not thrown
  return { tabId: tab.id, shown, blocked };
});
await page.bringToFront();
await page.waitForTimeout(600);
const box = await page.evaluate(() => {
  const h = document.getElementById('sidekick-focus-nudge');
  return h ? h.getBoundingClientRect().toJSON() : null;
});
// The shadow root is closed, so click where "Back to it" sits: just right of the text, in the bar's first row.
let clicked = false;
if (box) {
  for (let x = box.x + 20; x < box.x + box.width - 10 && !clicked; x += 12) {
    await page.mouse.click(x, box.y + box.height / 2);
    await page.waitForTimeout(60);
    clicked = !(await page.evaluate(() => !!document.getElementById('sidekick-focus-nudge')));
  }
}
await page.waitForTimeout(300);
const got = await sw.evaluate(() => self.__got);
console.log(JSON.stringify({ ...out, box, removedOnClick: clicked, messages: got }, null, 1));
await ctx.close();
