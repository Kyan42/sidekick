// Service worker: reports whether the local model is reachable from here,
// and manages the hidden (offscreen) page used for the background loop.
import { initAi, probeAndCall, fmtErr } from './lib.js';

const OFFSCREEN_URL = 'offscreen.html';

// Clicking the toolbar icon opens the side panel.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (existing.length) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    // No reason exists for on-device AI yet; BLOBS is a stand-in for this test.
    reasons: ['BLOBS'],
    justification:
      'Test whether the on-device model can run in a hidden extension page, since the Prompt API is not available in workers.',
  });
}

async function closeOffscreen() {
  try {
    await chrome.offscreen.closeDocument();
  } catch {
    /* already closed */
  }
}

// Storage writes are chained so two ticks can never overwrite each other.
let writes = Promise.resolve();
function updateLoop(fn) {
  writes = writes.then(async () => {
    const { offscreenLoop } = await chrome.storage.local.get('offscreenLoop');
    const next = fn(offscreenLoop ?? { ticks: [] });
    await chrome.storage.local.set({ offscreenLoop: next });
  });
  return writes;
}

async function panelIsOpen() {
  try {
    const ctx = await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] });
    return ctx.length > 0;
  } catch {
    return null;
  }
}

async function handle(msg) {
  switch (msg.type) {
    case 'probe': {
      // The service worker has no user activation by definition.
      const { ai } = initAi();
      return probeAndCall(ai);
    }
    case 'offscreen-probe': {
      await ensureOffscreen();
      const reply = await chrome.runtime.sendMessage({ to: 'offscreen', type: 'probe' });
      const loop = (await chrome.storage.local.get('offscreenLoop')).offscreenLoop;
      if (!loop || loop.done) await closeOffscreen();
      return reply;
    }
    case 'offscreen-loop': {
      const prev = (await chrome.storage.local.get('offscreenLoop')).offscreenLoop;
      const stillRunning = prev && !prev.done && Date.now() < prev.startedAt + prev.durationMs + 60_000;
      if (stillRunning) return { ok: false, error: 'A hidden-page loop is already running.' };
      await ensureOffscreen();
      await chrome.storage.local.set({
        offscreenLoop: {
          startedAt: Date.now(),
          intervalMs: msg.intervalMs,
          durationMs: msg.durationMs,
          done: false,
          ticks: [],
        },
      });
      return chrome.runtime.sendMessage({
        to: 'offscreen',
        type: 'loop',
        intervalMs: msg.intervalMs,
        durationMs: msg.durationMs,
      });
    }
    case 'tick': {
      const panelOpen = await panelIsOpen();
      await updateLoop((loop) => ({ ...loop, ticks: [...loop.ticks, { ...msg.tick, panelOpen }] }));
      return { ok: true };
    }
    case 'loop-done': {
      await updateLoop((loop) => ({ ...loop, done: true }));
      await closeOffscreen();
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown message: ${msg.type}` };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.to !== 'sw') return undefined;
  handle(msg).then(sendResponse, (e) => sendResponse(fmtErr(e)));
  return true;
});
