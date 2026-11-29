// The README's screenshots, all with made-up data. Writes PNGs into docs/screenshots/.
//   - the side panel: the real panel on the panel preview's sample memory (port 5191 must be serving:
//     node app/dev/serve.mjs 5191)
//   - the owl's cards and the focus overlay: the built extension in a real Chromium, on made-up pages,
//     drawn by sending the service worker what the core would send
//   node app/build.mjs && node app/dev/demo/shoot-readme.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
// SHOT_OUT and SHOT_SCALE override where the PNGs go and their pixel density (the gallery images use 4).
const outDir = process.env.SHOT_OUT ? path.resolve(process.env.SHOT_OUT) : path.resolve(here, '..', '..', '..', 'docs', 'screenshots');
const SCALE = Number(process.env.SHOT_SCALE) || 2;
mkdirSync(outDir, { recursive: true });
const out = (name) => path.join(outDir, name);
const only = process.argv[2] || '';
const want = (k) => !only || only.split(',').includes(k);

// ---------- the side panel ----------
if (want('panel')) {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 900 }, colorScheme: 'dark', deviceScaleFactor: SCALE })).newPage();
  const open = async (scenario) => {
    await page.goto(`http://localhost:5191/app/dev/panel-preview.html?scenario=${scenario}&w=400&h=760&theme=dark`);
    await page.waitForTimeout(2200);
    return page.frameLocator('#frame');
  };
  const frame = page.locator('#frame');

  // Home: the task in front, and the person's other tasks.
  let panel = await open('normal');
  await frame.screenshot({ path: out('home.png') });

  // Detours: activity that fits none of their tasks.
  await panel.locator('[data-fk="all"]').click();
  await page.waitForTimeout(500);
  await panel.locator('[data-tab="hidden"]').click();
  await page.waitForTimeout(600);
  await frame.screenshot({ path: out('detours.png') });

  // Settings: every question that was sent.
  panel = await open('research-log');
  const sent = panel.locator('#set-research');
  await sent.scrollIntoViewIfNeeded();
  await sent.evaluate((el) => el.closest('section, .set-group, div')?.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(500);
  await frame.screenshot({ path: out('sent-log.png') });
  await browser.close();
}

// ---------- on a page: the owl's cards and the focus overlay ----------
if (want('page')) {
  const ext = path.resolve(here, '..', '..', 'extension');
  const SIZE = { width: 1100, height: 640 };
  const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: SIZE, deviceScaleFactor: SCALE, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  const form = `<title>Apply - Corvale Fellowship</title><style>body{margin:0;font:16px system-ui;color:#1c1c1c;background:#fff}header{padding:16px 40px;border-bottom:1px solid #e6e6e6;font-weight:700}main{max-width:640px;padding:28px 40px}label{display:block;margin:18px 0 6px;font-size:14px;color:#555}input,textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font:inherit}</style><header>Corvale Fellowship (a made-up page)</header><main><h1>Application form</h1><label>Project title</label><input value="A year of tide-mill restoration"><label>Personal statement</label><textarea rows="6" placeholder="Not started"></textarea></main>`;
  const tiles = Array.from({ length: 8 }, (_, i) => `<div class="t"><div class="img"></div><b>Made-up video ${i + 1}</b><span>12K views</span></div>`).join('');
  const videos = `<title>Funny cat videos - VidTube</title><style>body{margin:0;font:15px system-ui;background:#fff;color:#111}header{padding:14px 24px;border-bottom:1px solid #e5e5e5;font-weight:700;font-size:18px}main{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;padding:24px}.img{aspect-ratio:16/9;border-radius:10px;background:linear-gradient(135deg,#d9dee8,#eef1f6);margin-bottom:8px}.t b{display:block}.t span{color:#666;font-size:13px}</style><header>VidTube (a made-up site)</header><main>${tiles}</main>`;
  await ctx.route('https://corvale.example.org/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: form }));
  await ctx.route('https://vidtube.example.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: videos }));
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto('https://corvale.example.org/apply');
  const extPage = await ctx.newPage();
  await extPage.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
  await page.bringToFront();
  const send = (type, urlPattern, show) =>
    extPage.evaluate(async ([type, urlPattern, show]) => {
      const [tab] = await chrome.tabs.query({ url: urlPattern });
      return chrome.runtime.sendMessage({ to: 'sw', type, tabId: tab.id, show });
    }, [type, urlPattern, show]);
  const owl = { x: SIZE.width - 16 - 17, y: SIZE.height - 16 - 15 };
  const OPEN = { label: 'Open in Sidekick', action: 'open', panel: true };
  // The card and the owl. SHOT_CARD=WxH widens the clip to show more of the page around them.
  const [cw, ch] = (process.env.SHOT_CARD || '350x250').split('x').map(Number);
  const CARD = { x: SIZE.width - cw, y: SIZE.height - ch, width: cw, height: ch };

  // The extension's own core redraws the owl from its (empty) memory once, when the first click
  // wakes it. These shots draw made-up cards, so that first click is spent here, before them.
  await send('mark', 'https://corvale.example.org/*', { id: 'wake', kind: 'task', dot: false, faded: false, peek: null, card: { title: 'Sidekick', lines: [], note: '', actions: [{ ...OPEN, primary: true }] } });
  await page.waitForTimeout(1500);
  await page.mouse.click(owl.x, owl.y);
  await page.waitForTimeout(5000);
  await page.mouse.click(300, 500);
  await page.waitForTimeout(500);

  // The return card: where you left off, the next step, and what was looked up.
  await send('mark', 'https://corvale.example.org/*', {
    id: 'r:n1',
    kind: 'reminder',
    dot: true,
    faded: false,
    peek: 'Back after 3 hours',
    card: {
      title: 'Fellowship application',
      lines: [],
      catchUp: { left: 'Saved a draft of the form', leftT: Date.now() - 3 * 3600_000, next: 'Write the personal statement: it is the only section not started.', pending: false, answers: 2 },
      note: '',
      actions: [{ ...OPEN, primary: true }, { label: 'Dismiss', action: 'dismiss' }],
    },
  });
  await page.waitForTimeout(6500);
  await page.mouse.move(owl.x, owl.y, { steps: 8 });
  await page.mouse.click(owl.x, owl.y);
  await page.waitForTimeout(2500);
  await page.mouse.move(300, 500);
  await page.waitForTimeout(300);
  await page.screenshot({ path: out('return-card.png'), clip: CARD });

  // An offer to look up a search of theirs.
  await send('mark', 'https://corvale.example.org/*', {
    id: 'o:1:1',
    kind: 'offer',
    dot: true,
    faded: false,
    peek: 'Look something up?',
    card: { title: 'Look this up while you’re away?', lines: [{ label: 'For', text: 'Fellowship application' }, { label: '', text: '“how long should a fellowship personal statement be”' }], note: 'Only this search leaves your device.', actions: [{ label: 'Send to Gemini', action: 'send', primary: true }, { label: 'Not now', action: 'later' }] },
  });
  await page.waitForTimeout(6500);
  await page.mouse.move(owl.x, owl.y, { steps: 8 });
  await page.mouse.click(owl.x, owl.y);
  await page.waitForTimeout(2500);
  await page.mouse.move(300, 500);
  await page.waitForTimeout(300);
  await page.screenshot({ path: out('lookup-offer.png'), clip: CARD });
  await send('mark', 'https://corvale.example.org/*', null);

  // The focus overlay on a page that is none of the focused tasks.
  const off = await ctx.newPage();
  await off.goto('https://vidtube.example.com/cats');
  await send('focus-banner', 'https://vidtube.example.com/*', { id: 'shot', pageTitle: 'Funny cat videos', tasks: [{ id: 1, title: 'Fellowship application' }], more: 0, canAttach: true, snoozeMin: 10 });
  await off.bringToFront();
  await off.waitForTimeout(4000);
  await off.screenshot({ path: out('focus-nudge.png') });
  await ctx.close();
}
console.log('wrote', outDir);
