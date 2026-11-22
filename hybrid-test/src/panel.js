// Side panel UI. Also runs as a plain web page on localhost, where the
// extension-only parts are switched off.
import { SDK_VERSION } from 'firebase/app';
import { initializeAppCheck, CustomProvider, getToken } from 'firebase/app-check';
import {
  CLOUD_MODEL,
  InferenceMode,
  PLACEHOLDER_CONFIG,
  fmtErr,
  getModel,
  initAi,
  probeAndCall,
  runLoop,
  runRaw,
  runSdk,
  summarize,
  summarizeLoop,
} from './lib.js';

const isExt = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const PANEL_LOOP = { intervalMs: 10_000, durationMs: 3 * 60_000 };
// Six minutes, to cross the five-minute mark where Chrome limits timers in hidden pages.
const HIDDEN_LOOP = { intervalMs: 10_000, durationMs: 6 * 60_000 };

// The Firebase config and debug token live only in this browser's storage.
// They are never written to source files and are stripped from copied results.
const store = {
  async get(key) {
    if (isExt) return (await chrome.storage.local.get(key))[key];
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return undefined;
    }
  },
  async set(key, value) {
    if (isExt) return chrome.storage.local.set({ [key]: value });
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable */
    }
    return undefined;
  },
  async remove(key) {
    if (isExt) return chrome.storage.local.remove(key);
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
    return undefined;
  },
};

let ai;
let appCheck = null;
let config = null;
let debugToken = null;
let hiddenLoop = null;
let results = { meta: {}, contexts: {}, speed: null, loops: {}, cloud: {} };

const save = () => store.set('results', results);

function ask(msg, timeoutMs = 120_000) {
  return Promise.race([
    chrome.runtime.sendMessage(msg),
    new Promise((resolve) =>
      setTimeout(() => resolve({ ok: false, error: `No reply within ${timeoutMs / 1000} s` }), timeoutMs),
    ),
  ]).catch((e) => fmtErr(e));
}

async function withBusy(buttonId, fn) {
  const b = $(buttonId);
  b.disabled = true;
  try {
    await fn();
  } catch (e) {
    showBanner(fmtErr(e).error);
  } finally {
    b.disabled = false;
  }
}

function showBanner(text) {
  $('banner').textContent = text;
  $('banner').hidden = !text;
}

// ---------- 1. Where the local model can run ----------

async function checkContexts() {
  const before = results.contexts.panel?.noClickAtOpen;
  const panel = await probeAndCall(ai);
  // The very first call after opening is the one made with no click at all.
  panel.noClickAtOpen = before ?? panel.noClick;
  results.contexts.panel = panel;
  renderContexts();
  if (isExt) {
    results.contexts.serviceWorker = await ask({ to: 'sw', type: 'probe' });
    renderContexts();
    results.contexts.hiddenPage = await ask({ to: 'sw', type: 'offscreen-probe' });
  }
  await save();
  renderContexts();
  renderSpeedGate();
}

const yesNo = (v) => (v ? '<span class="ok">yes</span>' : '<span class="bad">no</span>');

function callCell(r) {
  if (!r) return '<span class="muted">…</span>';
  if (r.ok) return `<span class="ok">works</span> <span class="muted">${r.ms} ms</span>`;
  if (r.skipped) return `<span class="muted">not tried: ${esc(r.error)}</span>`;
  return `<span class="bad">fails</span> <span class="muted">${esc(r.error)}</span>`;
}

function contextRow(label, c, callField = 'noClick') {
  if (!c) return `<tr><th>${label}</th><td colspan="3" class="muted">checking…</td></tr>`;
  if (c.error && c.exposed === undefined) {
    return `<tr><th>${label}</th><td colspan="3"><span class="bad">no reply</span> <span class="muted">${esc(c.error)}</span></td></tr>`;
  }
  const status = c.exposed ? `${esc(c.availabilityText)} / ${esc(c.availabilityImage)}` : '—';
  return `<tr><th>${label}</th><td>${yesNo(c.exposed)}</td><td>${status}</td><td>${callCell(c[callField])}</td></tr>`;
}

function renderContexts() {
  const c = results.contexts;
  const rows = [contextRow(isExt ? 'Side panel' : 'This page', c.panel, 'noClickAtOpen')];
  if (isExt) {
    rows.push(contextRow('Service worker', c.serviceWorker));
    rows.push(contextRow('Hidden page', c.hiddenPage));
  }
  $('tb-contexts').innerHTML = rows.join('');
}

// ---------- 2. Speed ----------

function speedStatus(text) {
  $('speed-status').textContent = text;
}

function renderSpeedGate() {
  const p = results.contexts.panel;
  const needsDownload = p?.exposed && ['downloadable', 'downloading'].includes(p.availabilityText);
  $('b-download').hidden = !needsDownload;
  if (!p) return;
  if (!p.exposed) speedStatus('The local model API is not available in this browser or context.');
  else if (needsDownload) speedStatus('The local model is not downloaded yet. Downloading is several GB.');
  else if (p.availabilityText !== 'available') speedStatus(`The local model reports "${p.availabilityText}".`);
}

async function series(opts, n) {
  const runs = [];
  for (let i = 0; i < n; i++) runs.push(await runSdk(ai, opts));
  return summarize(runs);
}

async function runSpeed() {
  await checkContexts();
  const p = results.contexts.panel;
  if (!p.exposed || p.availabilityText !== 'available') return;
  const s = { at: new Date().toISOString() };
  speedStatus('Control call (no SDK)…');
  s.control = await runRaw('short');
  speedStatus('One-word answer, 6 calls…');
  s.pick = await series({ task: 'pick' }, 6);
  speedStatus('Short log, 6 calls…');
  s.short = await series({ size: 'short' }, 6);
  speedStatus('Realistic log, 4 calls…');
  s.realistic = await series({ size: 'realistic' }, 4);
  if (p.availabilityImage === 'available') {
    speedStatus('Short log plus screenshot, 3 calls…');
    const image = await getScreenshot();
    s.screenshot = {
      ...(await series({ size: 'short', image }, 3)),
      imageSource: image.source,
      imageKb: Math.round((image.base64.length * 0.75) / 1024),
    };
  } else {
    s.screenshot = { skipped: `image input reports "${p.availabilityImage}"` };
  }
  results.speed = s;
  await save();
  speedStatus('Done.');
  renderSpeed();
}

async function downloadModel() {
  const model = getModel(ai, InferenceMode.ONLY_ON_DEVICE, false);
  speedStatus('Starting download…');
  try {
    await model.initializeDeviceModel((p) => speedStatus(`Downloading local model: ${Math.round(p * 100)}%`));
    speedStatus('Download finished.');
  } catch (e) {
    speedStatus(fmtErr(e).error);
  }
  await checkContexts();
}

function speedRow(label, r) {
  if (!r) return '';
  if (r.skipped) return `<tr><th>${label}</th><td colspan="4" class="muted">skipped: ${esc(r.skipped)}</td></tr>`;
  if (!r.ok) {
    return `<tr><th>${label}</th><td colspan="4"><span class="bad">failed</span> <span class="muted">${esc(r.errors?.[0])}</span></td></tr>`;
  }
  return `<tr><th>${label}</th><td>${r.firstMs ?? '—'} ms</td><td>${r.warmMedianMs ?? '—'} ms</td><td>${r.valid}/${r.n}</td><td>${r.correct}/${r.n}</td></tr>`;
}

function renderSpeed() {
  const s = results.speed;
  if (!s) {
    $('tb-speed').innerHTML = '';
    return;
  }
  const c = s.control;
  const control = c?.ok
    ? `<tr><th>Control, no SDK</th><td colspan="4">${c.createMs} ms to open a session + ${c.promptMs} ms to answer</td></tr>`
    : `<tr><th>Control, no SDK</th><td colspan="4"><span class="bad">failed</span> <span class="muted">${esc(c?.error)}</span></td></tr>`;
  $('tb-speed').innerHTML =
    control +
    speedRow('One-word answer', s.pick) +
    speedRow('Short log', s.short) +
    speedRow('Realistic log', s.realistic) +
    speedRow('Short log + screenshot', s.screenshot);
}

// A screenshot of the active tab when running as an extension; otherwise a
// drawn stand-in, so the image path can still be timed.
async function getScreenshot() {
  if (isExt) {
    try {
      const url = await chrome.tabs.captureVisibleTab({ format: 'jpeg', quality: 70 });
      return { ...(await downscale(url, 1024)), source: 'active tab' };
    } catch {
      /* fall through to the stand-in */
    }
  }
  return { ...syntheticShot(), source: 'drawn stand-in' };
}

const splitDataUrl = (url) => ({ mimeType: 'image/jpeg', base64: url.split(',')[1] });

async function downscale(dataUrl, maxWidth) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const scale = Math.min(1, maxWidth / img.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return splitDataUrl(canvas.toDataURL('image/jpeg', 0.7));
}

function syntheticShot() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1024, 640);
  g.fillStyle = '#1a1a1a';
  g.font = 'bold 28px sans-serif';
  g.fillText('Expense claim #4471', 40, 60);
  g.font = '18px sans-serif';
  ['Vendor', 'Amount', 'Date'].forEach((h, i) => g.fillText(h, 60 + i * 300, 120));
  const rows = [
    ['Hotel Avenida', '412.00', '2026-11-03'],
    ['Taxi Aeroporto', '23.50', '2026-11-03'],
    ['', '', ''],
    ['', '', ''],
  ];
  rows.forEach((row, r) => {
    row.forEach((cell, c) => {
      g.strokeStyle = '#999';
      g.strokeRect(50 + c * 300, 140 + r * 56, 280, 44);
      g.fillText(cell, 62 + c * 300, 168 + r * 56);
    });
  });
  return splitDataUrl(canvas.toDataURL('image/jpeg', 0.8));
}

// ---------- 3. Background ----------

async function startPanelLoop() {
  const loop = { startedAt: Date.now(), ...PANEL_LOOP, done: false, ticks: [] };
  results.loops.panel = loop;
  renderLoops();
  await runLoop(ai, {
    ...PANEL_LOOP,
    extra: () => ({ visibility: document.visibilityState, focused: document.hasFocus() }),
    onTick: async (tick) => {
      loop.ticks.push(tick);
      await save();
      renderLoops();
    },
  });
  loop.done = true;
  await save();
  renderLoops();
}

async function startHiddenLoop() {
  const reply = await ask({ to: 'sw', type: 'offscreen-loop', ...HIDDEN_LOOP });
  if (reply?.ok === false) showBanner(reply.error);
}

function loopLine(loop) {
  const s = summarizeLoop(loop);
  if (!loop) return '<span class="muted">Not run yet.</span>';
  if (!s) return '<span class="muted">Started, waiting for the first call…</span>';
  const part = (label, g) => (g && g.n ? `; ${label} ${g.ok}/${g.n}` : '');
  const state = s.done ? 'finished' : 'running';
  return (
    `<strong>${s.ok}/${s.n} calls worked</strong> (${state}), typical ${s.medianMs ?? '—'} ms` +
    part('while visible', s.visible) +
    part('while hidden', s.hidden) +
    part('with panel open', s.panelOpen) +
    part('with panel closed', s.panelClosed) +
    (s.maxGapMs ? `; longest gap ${(s.maxGapMs / 1000).toFixed(1)} s` : '') +
    (s.errors.length ? `<br><span class="bad">${esc(s.errors[0])}</span>` : '')
  );
}

function renderLoops() {
  $('loop-panel-out').innerHTML = loopLine(results.loops.panel);
  $('loop-hidden-out').innerHTML = loopLine(hiddenLoop);
  $('b-loop-panel').disabled = !isExt || !!(results.loops.panel && !results.loops.panel.done);
  $('b-loop-hidden').disabled = !isExt || !!(hiddenLoop && !hiddenLoop.done && Date.now() < hiddenLoop.startedAt + hiddenLoop.durationMs + 60_000);
}

// ---------- 4. Cloud and App Check ----------

function parseConfig(text) {
  const out = {};
  for (const m of text.matchAll(/["']?(\w+)["']?\s*:\s*["']([^"']*)["']/g)) out[m[1]] = m[2];
  const missing = ['apiKey', 'projectId', 'appId'].filter((k) => !out[k]);
  if (missing.length) throw new Error(`The config is missing: ${missing.join(', ')}`);
  return out;
}

function cloudStatus(text) {
  $('cloud-status').textContent = text;
}

async function saveConfig() {
  let parsed;
  try {
    parsed = parseConfig($('i-config').value);
  } catch (e) {
    cloudStatus(e.message);
    return;
  }
  await store.set('firebaseConfig', parsed);
  location.reload();
}

async function clearConfig() {
  await store.remove('firebaseConfig');
  await store.remove('debugToken');
  results.cloud = {};
  await save();
  location.reload();
}

async function createToken() {
  await store.set('debugToken', crypto.randomUUID());
  location.reload();
}

const cloudReady = () => {
  if (!config) return 'Save your Firebase config first.';
  if (!debugToken || !appCheck) return 'Create a debug token first.';
  return null;
};

async function runExchange() {
  const blocked = cloudReady();
  if (blocked) return cloudStatus(blocked);
  cloudStatus('Exchanging the debug token…');
  try {
    const t0 = performance.now();
    await getToken(appCheck, true);
    results.cloud.exchange = { ok: true, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    results.cloud.exchange = fmtErr(e);
  }
  await save();
  cloudStatus('');
  return renderCloud();
}

async function runCloud(field, mode) {
  const blocked = cloudReady();
  if (blocked) return cloudStatus(blocked);
  cloudStatus('Calling…');
  results.cloud[field] = await runSdk(ai, { mode, size: 'short' });
  await save();
  cloudStatus('');
  return renderCloud();
}

function cloudRow(label, r) {
  if (!r) return `<tr><th>${label}</th><td class="muted">not run</td></tr>`;
  if (!r.ok) return `<tr><th>${label}</th><td><span class="bad">failed</span> <span class="muted">${esc(r.error)}</span></td></tr>`;
  const where = r.source ? `, ran ${r.source === 'on_device' ? 'locally' : 'in the cloud'}` : '';
  return `<tr><th>${label}</th><td><span class="ok">works</span> <span class="muted">${r.ms} ms${where}</span></td></tr>`;
}

function renderCloud() {
  $('cfg-state').textContent = config
    ? `Config saved for project "${config.projectId}".`
    : 'No config saved. Local tests above use a placeholder and do not need one.';
  $('b-clear-config').hidden = !config;
  $('token-row').hidden = !config;
  $('i-token').value = debugToken ?? '';
  $('b-create-token').hidden = !!debugToken;
  $('b-copy-token').hidden = !debugToken;
  const c = results.cloud;
  $('tb-cloud').innerHTML =
    cloudRow('1. Debug token accepted', c.exchange) +
    cloudRow('2. Cloud-only call', c.cloudOnly) +
    cloudRow('3. Prefer-local call', c.preferOnDevice);
}

// ---------- Export ----------

function exportText() {
  const out = {
    meta: results.meta,
    localModelNote: $('i-model').value.trim() || null,
    contexts: results.contexts,
    speed: results.speed,
    loops: { sidePanel: summarizeLoop(results.loops.panel), hiddenPage: summarizeLoop(hiddenLoop) },
    cloud: results.cloud,
  };
  let text = JSON.stringify(out, null, 1);
  const secrets = [config?.apiKey, debugToken, config?.appId, config?.projectId, config?.appId?.split(':')[1]];
  for (const s of secrets) if (s && s.length > 3) text = text.split(s).join('[redacted]');
  return text;
}

async function copyResults() {
  const text = exportText();
  try {
    await navigator.clipboard.writeText(text);
    $('copy-status').textContent = 'Copied. Paste it into the chat.';
  } catch {
    const ta = $('export-fallback');
    ta.hidden = false;
    ta.value = text;
    ta.select();
    $('copy-status').textContent = 'Copy the text below.';
  }
}

// ---------- Boot ----------

async function chromeVersion() {
  try {
    const hi = await navigator.userAgentData.getHighEntropyValues(['fullVersionList']);
    const brand = hi.fullVersionList.find((b) => b.brand === 'Google Chrome') ?? hi.fullVersionList.find((b) => /Chrom/.test(b.brand));
    if (brand) return `${brand.brand} ${brand.version}`;
  } catch {
    /* fall through */
  }
  return navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'unknown';
}

async function boot() {
  $('mode').textContent = isExt ? 'extension' : 'web page';
  document.body.classList.toggle('not-ext', !isExt);
  config = (await store.get('firebaseConfig')) ?? null;
  debugToken = (await store.get('debugToken')) ?? null;
  const saved = await store.get('results');
  if (saved) results = { ...results, ...saved };
  // Each open of the panel starts a fresh "no click yet" measurement.
  results.contexts = {};
  // A side-panel loop cannot outlive the panel, so an unfinished one was cut short.
  if (results.loops.panel && !results.loops.panel.done) {
    results.loops.panel = { ...results.loops.panel, done: true, interrupted: true };
  }
  if (isExt) hiddenLoop = (await store.get('offscreenLoop')) ?? null;
  $('i-model').value = (await store.get('modelNote')) ?? '';

  const init = initAi(config ?? PLACEHOLDER_CONFIG, (app) => {
    if (!config || !debugToken) return null;
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
    return initializeAppCheck(app, {
      // Debug mode never calls the provider; a custom one avoids loading the
      // remote reCAPTCHA script, which extensions are not allowed to do.
      provider: new CustomProvider({
        getToken: async () => {
          throw new Error('This test build has no production App Check provider; it relies on the debug token.');
        },
      }),
      isTokenAutoRefreshEnabled: false,
    });
  });
  ai = init.ai;
  appCheck = init.extra ?? null;

  results.meta = {
    mode: isExt ? 'extension' : 'web page (localhost)',
    browser: await chromeVersion(),
    platform: navigator.userAgentData?.platform ?? navigator.platform,
    firebaseSdk: SDK_VERSION,
    cloudModel: CLOUD_MODEL,
    firebaseProject: config ? 'configured' : 'placeholder',
    at: new Date().toISOString(),
  };

  $('b-recheck').onclick = () => withBusy('b-recheck', checkContexts);
  $('b-speed').onclick = () => withBusy('b-speed', runSpeed);
  $('b-download').onclick = () => withBusy('b-download', downloadModel);
  $('b-loop-panel').onclick = () => startPanelLoop().catch((e) => showBanner(fmtErr(e).error));
  $('b-loop-hidden').onclick = () => withBusy('b-loop-hidden', startHiddenLoop);
  $('b-save-config').onclick = saveConfig;
  $('b-clear-config').onclick = clearConfig;
  $('b-create-token').onclick = createToken;
  $('b-copy-token').onclick = () => navigator.clipboard.writeText(debugToken).catch(() => $('i-token').select());
  $('b-exchange').onclick = () => withBusy('b-exchange', runExchange);
  $('b-cloud').onclick = () => withBusy('b-cloud', () => runCloud('cloudOnly', InferenceMode.ONLY_IN_CLOUD));
  $('b-hybrid').onclick = () => withBusy('b-hybrid', () => runCloud('preferOnDevice', InferenceMode.PREFER_ON_DEVICE));
  $('b-copy').onclick = copyResults;
  $('i-model').oninput = () => store.set('modelNote', $('i-model').value);

  if (isExt) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.offscreenLoop) {
        hiddenLoop = changes.offscreenLoop.newValue ?? null;
        renderLoops();
      }
    });
  }

  renderContexts();
  renderSpeed();
  renderLoops();
  renderCloud();
  await checkContexts();
}

boot().catch((e) => showBanner(`Could not start: ${fmtErr(e).error}`));
