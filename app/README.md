# Sidekick (`app/`)

The Chrome Manifest V3 extension for Sidekick. See the root [README.md](../README.md) for the full overview, Firebase AI Logic hybrid architecture, and demo, and [CONTRACT.md](CONTRACT.md) for the message contract between parts.

## Build and load

```bash
cd app
npm install        # once
node build.mjs     # writes extension/
```

In Chrome 139 or later: open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select `app/extension`. Click the owl icon in the toolbar to open the side panel.

`extension/` is build output (git-ignored). `build.mjs` bundles `src/sw.js`, `src/core.js`, and `src/panel/panel.js`, copies `static/*` (`manifest.json`, `offscreen.html`, `panel.html`, `panel.css`, icons), copies `capture-test/extension/content.js`, and optionally copies `app/firebase-config.json` (see `firebase-config.example.json`) for cloud background research and App Check.

Without `app/firebase-config.json`, all on-device features run normally and cloud sends are disabled (`cloud.configured: false`).

## Architecture

- **Service worker** (`src/sw.js`): records page and tab events to `chrome.storage.local` (last 2000 lines), manages the offscreen core document, handles pause state and toolbar badges, and injects the corner owl and focus overlay.
- **Core** (`src/core.js`, running in `offscreen.html`): the only part that calls a model and the only owner of IndexedDB memory (`src/store.js`).
  - `src/firebase-gen.js` & `src/model.js`: Firebase AI Logic `InferenceMode.ONLY_ON_DEVICE` calls (Chrome's Gemini Nano), single-flight user-prioritized queue, pre-call `LanguageModel.availability()` gate, and LRU cache of up to 6 `(system, schema)` sessions.
  - `src/cloud-gen.js`: Firebase AI Logic `InferenceMode.ONLY_IN_CLOUD` calls on a separate named app (`sidekick-cloud`) with optional Firebase App Check (`CustomProvider`), two-step Google Search grounding → structured JSON brief.
  - `src/pipeline.js`: live burst-cutting and note filing via `capture-test/extension/note-two.js`.
  - `src/focus.js`: real-time focus mode checks and off-track nudges.
  - `src/research.js`: leave detection, research/open-question offers, approval checks, and local checklist ticking against private notes.
  - `src/mark.js`, `src/nudge.js`, `src/catchup.js`: corner owl escalation, return reminders, and on-device next-step generation.
  - `src/agent.js`: two-call on-device Q&A agent over task memory.
  - `src/fake.js`: deterministic stand-in model for tests and local previews.
- **Side panel** (`src/panel/panel.js`, `static/panel.*`): UI only; never calls models for inference (only `LanguageModel.create()` on user click to trigger a first-time model download) and never reads memory storage directly.

## Local preview (without Chrome Built-in AI)

```bash
node app/dev/serve.mjs 5191
# Open http://localhost:5191/app/dev/integration.html
```

Runs the real core (`createCore` with an in-memory store and deterministic fake model) and real side panel over a `chrome.runtime` messaging stand-in (`dev/bus.js`).

## Tests

```bash
cd app && node --test tests/              # 255 unit & integration tests
cd capture-test && node --test tests/     # 139 capture, burst-cutting & filing tests
node app/dev/loop/run.mjs                 # Playwright scripted session + secret-leak checks
```

## Known limits

- Typed text is flushed when a field loses focus; a late typed line arriving after the 30 s idle gap filed the last burst is counted in `lateLinesMissed` rather than double-filed.
- The on-device Firebase path does not expose exact token counts, so `model.js` estimates conservatively (`characters / 3` against a 9,216-token context window) when trimming over-long bursts.
- A burst whose describe call fails twice (not counting `ModelNotReady`, which rolls back and retries once available) is marked failed so the watermark can move on.
