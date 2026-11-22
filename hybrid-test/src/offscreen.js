// Hidden page: has a DOM (so the Prompt API can exist here) but no visible UI
// and no user clicks. Offscreen pages can only use chrome.runtime, so results
// are sent to the service worker, which stores them.
import { initAi, probeAndCall, runLoop, fmtErr } from './lib.js';

let ai;
const getAi = () => (ai ??= initAi().ai);
let running = false;

const tell = (msg) => chrome.runtime.sendMessage({ to: 'sw', ...msg }).catch(() => {});

async function loop({ intervalMs, durationMs }) {
  if (running) return;
  running = true;
  try {
    await runLoop(getAi(), {
      intervalMs,
      durationMs,
      extra: () => ({ visibility: document.visibilityState }),
      onTick: (tick) => tell({ type: 'tick', tick }),
    });
  } finally {
    running = false;
    await tell({ type: 'loop-done' });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.to !== 'offscreen') return undefined;
  if (msg.type === 'probe') {
    probeAndCall(getAi()).then(sendResponse, (e) => sendResponse(fmtErr(e)));
    return true;
  }
  if (msg.type === 'loop') {
    const alreadyRunning = running;
    loop(msg);
    sendResponse({ ok: true, alreadyRunning });
  }
  return undefined;
});
