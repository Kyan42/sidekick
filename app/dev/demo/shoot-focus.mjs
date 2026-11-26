// Screenshots of focus mode: the Home controls (integration preview, port 5191) and the nudge on a
// made-up page (real Chromium with the built extension). Writes PNGs into shots/.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const shot = (name) => path.join(here, 'shots', name);

// ---------- the panel ----------
{
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1180, height: 760 }, colorScheme: 'dark', deviceScaleFactor: 2 })).newPage();
  await page.goto('http://localhost:5191/app/dev/integration.html');
  await page.waitForFunction(() => window.__sidekickCore && document.querySelector('#panel')?.contentDocument?.querySelector('.add-title'));
  const panel = page.frameLocator('#panel');
  const frame = page.locator('#panel');
  for (const t of ['Laptop shopping', 'Northwind designer application']) {
    await panel.locator('.add-task .add-title').fill(t);
    await panel.locator('.add-task button[type=submit]').click();
    await page.waitForTimeout(900);
  }
  await page.evaluate(() => document.getElementById('all').click());
  await page.waitForFunction(() => window.__sidekickCore.pipeline.filed().length >= 20, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await frame.screenshot({ path: shot('1-home-focus-button.png') });
  await panel.locator('[data-fk="focus-open"]').click();
  await page.waitForTimeout(300);
  await frame.screenshot({ path: shot('2-pick-tasks.png') });
  // The page in front is a laptop page: focusing on the laptop task is on track...
  await panel.locator('.focus-opt', { hasText: 'Northwind' }).locator('input').uncheck();
  await panel.locator('[data-fk="focus-start"]').click();
  await page.waitForTimeout(900);
  await frame.screenshot({ path: shot('3-focus-on-track.png') });
  // ...and focusing on the other task is off track.
  await panel.locator('[data-fk="focus-end"]').click();
  await page.waitForTimeout(500);
  await panel.locator('[data-fk="focus-open"]').click();
  await panel.locator('.focus-opt', { hasText: 'Laptop' }).locator('input').uncheck();
  await panel.locator('[data-fk="focus-start"]').click();
  await page.waitForTimeout(900);
  await frame.screenshot({ path: shot('4-focus-off-track.png') });
  await browser.close();
}

// ---------- the nudge on a page ----------
{
  const ext = path.resolve(here, '..', '..', 'extension');
  const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1180, height: 620 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  const tiles = Array.from({ length: 8 }, (_, i) => `<div class="t"><div class="img"></div><b>Made-up video ${i + 1}</b><span>12K views</span></div>`).join('');
  const body = `<title>Funny cat videos - VidTube</title><style>body{margin:0;font:15px system-ui;background:#fff;color:#111}header{padding:14px 24px;border-bottom:1px solid #e5e5e5;font-weight:700;font-size:18px}main{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;padding:84px 24px 24px}.img{aspect-ratio:16/9;border-radius:10px;background:linear-gradient(135deg,#d9dee8,#eef1f6);margin-bottom:8px}.t b{display:block}.t span{color:#666;font-size:13px}</style><header>VidTube (a made-up site)</header><main>${tiles}</main>`;
  await ctx.route('https://vidtube.example.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body }));
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const page = await ctx.newPage();
  await page.goto('https://vidtube.example.com/cats');
  const extPage = await ctx.newPage();
  await extPage.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
  const send = (tasks, more) =>
    extPage.evaluate(async ([tasks, more]) => {
      const [tab] = await chrome.tabs.query({ url: 'https://vidtube.example.com/*' });
      return chrome.runtime.sendMessage({ to: 'sw', type: 'focus-banner', tabId: tab.id, show: { id: 'shot', pageTitle: 'Funny cat videos', tasks, more, canAttach: true, snoozeMin: 10 } });
    }, [tasks, more]);
  await send([{ id: 1, title: 'Fellowship application' }], 0);
  await page.bringToFront();
  await page.waitForTimeout(700);
  await page.screenshot({ path: shot('5-nudge-one-task.png') });
  await send([{ id: 1, title: 'Fellowship application' }, { id: 2, title: 'Thesis chapter' }], 0);
  await page.bringToFront();
  await page.waitForTimeout(700);
  await page.screenshot({ path: shot('6-nudge-two-tasks.png') });
  await ctx.close();
}
console.log('done');
