// Loads the built extension in a real Chromium, opens the pages given on the command line, and
// prints the page lines the page script captured for each (the excerpt lines included).
//   node app/build.mjs && node app/dev/demo/check-excerpt.mjs https://example.com/ ...
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const urls = process.argv.slice(2);
const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');
const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1200, height: 800 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
// A made-up quiz, for the "next to this field" line: https://quiz.example.com/
const quiz = `<title>Daily quiz</title><meta name="description" content="A made-up daily quiz with seven questions."><main><h1>Daily quiz</h1>
  <div class="card"><div class="q">Prompt 3 of 7: Name a river that flows through more than one country.</div>
  <form onsubmit="event.preventDefault(); document.querySelector('.q').textContent = 'Prompt 4 of 7: Name something you would find in a toolbox.'; this.a.value = ''">
  <input type="text" name="a" placeholder="Your answer"><button>Submit</button></form></div></main>`;
await ctx.route('https://quiz.example.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: quiz }));
const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
for (const url of urls) {
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
    await page.waitForTimeout(3000); // the page read runs 1.2 s after load
    // Type into the first visible text field and press Enter, to see the "next to this field" line.
    // A page that hides its field behind a start button (a quiz): press it first.
    const start = page.getByRole('button', { name: /begin|start|play/i }).first();
    if (await start.count()) {
      await start.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(1500);
    }
    const field = page.locator('input[type=text]:visible, input:not([type]):visible, textarea:visible').first();
    if (await field.count()) {
      await field.click({ timeout: 2000 }).catch(() => {});
      await field.pressSequentially('test', { delay: 30 }).catch(() => {});
      await page.keyboard.press('Enter').catch(() => {});
      await page.waitForTimeout(800);
      await field.pressSequentially('again', { delay: 30 }).catch(() => {});
      await page.keyboard.press('Enter').catch(() => {});
      await page.waitForTimeout(800);
    }
  } catch (e) {
    console.log(`${url}\n  could not load: ${String(e.message).split('\n')[0]}`);
  }
  await page.close();
}
const { events = [] } = await sw.evaluate(() => chrome.storage.local.get('events'));
let last = '';
for (const e of events) {
  if (!['page', 'enter', 'typed'].includes(e.kind)) continue;
  const where = `${e.title}  (${e.url})`;
  if (where !== last) console.log(`\n${where}`);
  last = where;
  console.log(`  [${e.kind}] ${e.text}`);
}
await ctx.close();
