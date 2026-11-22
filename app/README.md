# Sidekick (dev)

A Chrome extension (Manifest V3) that watches what you do in Chrome, keeps an on-device memory of your tasks ("episodes"), and has a side-panel agent that answers questions from that memory. All model inference goes through the Firebase AI Logic SDK with `InferenceMode.ONLY_ON_DEVICE` (Chrome's Gemini Nano). Nothing is sent to any server.

## Build and load

```bash
cd app
npm install        # once
node build.mjs     # writes extension/
```

In Chrome 139 or later: `chrome://extensions`, Developer mode on, "Load unpacked", pick `app/extension`. Click the toolbar icon to open the side panel.

`extension/` is build output (git-ignored). The build bundles `src/sw.js`, `src/core.js` and the panel's `src/panel/panel.js` (skipped with a warning if missing), copies `static/*` (manifest, `offscreen.html`, the panel's `panel.html` and `panel.css`), and copies the bench's page listener `capture-test/extension/content.js` unchanged.

The extension never starts a model download. If the model is not downloaded, the panel can start the download on a click; then it sends `recheck-model`.

## The three parts

`CONTRACT.md` is the agreement between them.

- **Service worker** (`src/sw.js`): Capture test's service worker. It logs page lines and tab events to `chrome.storage.local` (last 2000 lines), re-attaches the listener to tabs that were already open, and holds the pause switch. It also keeps the hidden core page open, forwards each logged line to the core, and answers the core's `get-events`, `clear-events`, `get-paused` and `set-paused`. It relays nothing else.
- **Core** (`src/core.js`, in the hidden offscreen page): the only part that calls the model and the only owner of memory. It implements every message in `CONTRACT.md`.
  - `model.js`: `ask({ system, prompt, schema, priority })`. Every call goes through one queue that runs a single call at a time, with user calls ahead of waiting background calls. Inside its queue slot, right before the call, it checks `LanguageModel.availability()`, and only an exact `'available'` lets the call run. It also has a `LanguageModel`-shaped adapter so the bench's `note-two.js` runs unchanged through Firebase. `firebase-gen.js` holds the real call: one SDK model object per (system prompt, schema) pair, at most 6 kept (least recently used dropped). The SDK has no public way to free a model object's on-device session, so a dropped one's session is destroyed through the SDK's internal `chromeAdapter.oldSession` field, guarded, and nothing happens if that field is gone.
  - `pipeline.js`: the live Note pipeline (details below).
  - `store.js`: memory in IndexedDB (episodes, filed bursts with their notes, the watermark, and the note-two state needed after a restart), saved after every burst. Also an in-memory store for tests.
  - `agent.js`: the agent loop from the bench's probe (details below).
  - `fake.js`: a deterministic fake `generate` for tests and for previewing the panel. It answers describe, match, task and agent-step prompts.
- **Panel** (`src/panel/`, `static/panel.*`): built separately against `CONTRACT.md`.

### Note pipeline

The core keeps the event log (loaded from the service worker at start, then added to as lines arrive). On each new line and every 5 s it re-cuts the whole log with the bench's `cutBursts(…, { cut: 'groups' })`. It then files, in order, each burst that has settled and is not yet filed, using the bench's two-call Note step (`runTwoBurst`). After each burst it saves and broadcasts a `note`.

- **Settled:** the burst's end is at least 6 s old. If it is not the last burst, the first log line after it and the start of the next burst must also be at least 6 s old, because the cutter decides where a burst ends by looking up to 5 s past the line that closes it. If it is the last burst, nothing at all may have been logged for the idle gap (30 s).
- **Not yet filed:** the burst's last line comes after the watermark (the last line of the last filed burst, matched by id, or by time if that line has left the log), and none of its activity lines is in a filed burst. Burst indices are never used for this. The cutter renumbers bursts on every cut, so the pipeline gives each filed burst its own number.
- **Paused:** nothing is filed.
- **Model not ready:** nothing is filed and the watermark stays where it is. A burst that was half done when the model stopped being available is rolled back.
- **Describe call fails:** it is tried once more after a 1.5 s pause. If it fails again, the burst is filed as failed, the watermark moves on, and no `note` is sent. ("Model not ready" is not a describe failure: the burst is rolled back and waits.)
- **Restart:** the note-two state is rebuilt from the store (the url/title pairs the place book had seen, which bursts went where) plus the log.

### Agent

One model step is one single-turn call with the transcript re-sent, at user priority. The model has five actions: `search_memory`, `open_episode`, `ask_user`, `answer` and `hand_to_cloud`. `hand_to_cloud` only shows what would be sent.

- Code decides which actions are legal at each step (`legal()` from `capture-test/dev/spike-run.js`, unchanged), and the answer schema allows only those.
- A repeat of the same action with the same input is blocked: the model is told so, and `legal()` never sees that step.
- After 5 steps, code ends the run with an `answer` that says it could not finish and shows what it found.
- Search scores keywords over each episode's title, about text, page titles, field names and notes. Rarer words count more. It returns at most 3 results, and only the top one when it scores at least twice the second.
- Every `agent-step` carries the `requestId` of its `ask`. An `ask` step that follows a search which found two or three episodes carries their titles as `options`. `ask`, `reply` and `cancel` are answered before any model work starts.
- The prompt says what is in front right now (the front tab's title and its episode, if known), so the model can resolve "this".

## Integration preview (core and panel together, outside Chrome)

```bash
node app/dev/serve.mjs 5191     # serves only app/ and capture-test/extension/, on 127.0.0.1
# open http://localhost:5191/app/dev/integration.html
```

`dev/integration.html` runs the real core (`createCore`, as `core.js` boots it, with the in-memory store and the fake model from `fake.js`) and the real panel (`src/panel/panel.js` in a frame) on a stand-in for `chrome.runtime` messaging (`dev/bus.js`): a sender never receives its own message, the first answer wins, and a message nobody answers resolves `undefined`. A stand-in service worker holds the log and the pause switch. Buttons replay the bench's sample log at 10x, 60x or 240x on a simulated clock, or load it all at once; the model's availability and the fake's delay can be changed. Nothing is stored.

## Tests

```bash
node --test app/tests/
node --test capture-test/tests/   # the bench, unchanged
```

(Node 22 reads a folder argument as a module path, so `tests/index.js` imports the test files.)

- **Acceptance test:** the bench's sample log is replayed line by line through the live pipeline with simulated time and a deterministic fake model. The result is compared with the bench's own batch run (`runAll`) over the same fake. Bursts must match by first and last line id, and every burst must be assigned to the same episode. The same comparison runs on `capture-test/private/session-2-3.json` when that file exists; failures report only indices and counts.
- **Other pipeline tests:** settle timing, no double filing (re-cuts, late typed lines, the 2000-line cap), restart from the stored watermark, pause, model not ready, rollback, failed bursts, and Clear during a filing.
- **Model tests:** one call at a time, user calls jumping ahead, and the availability gate.
- **Agent tests:** legal actions, the repeat block, the step limit, ask/reply/cancel, search ranking and the top-one rule.
- **Core tests:** every `CONTRACT.md` message, with a fake service worker.
- **Service worker tests:** run in Node with a stubbed `chrome`.

## Verified and not verified

**Verified** (in Node, with fakes):
- The live pipeline's bursts and episode assignments equal the batch run on the sample log and on the private session log (15 bursts, 4 episodes).
- All the behaviour listed under Tests.
- The build produces a complete `extension/` folder.

**Earlier, outside this code** (`app/spike/`, Chrome 158, real model): system prompts and answer schemas reach the model through the SDK, `inferenceSource` is `'on_device'`, and two overlapping calls on one model object cancel one of them.

**Verified in a browser page with the fake model** (the integration preview): core and panel exchange every message in the contract; notes, the Memory view, an episode, questions that find one episode, ask which one (with options) and find nothing, a reply, cancel, pause and resume, Clear memory, and the model-not-ready state.

**Not verified:** none of this code has run on the real model or in Chrome. This builder could not run either. In particular, none of these has been tried yet:
- loading the extension
- the offscreen page starting and the SDK working inside it
- IndexedDB in the offscreen page (`createIdbStore` has no Node test)
- messages between the service worker, the core and the panel
- forwarding events
- the re-attach sweep
- answer quality from the real model in the agent loop with the added "In front now" line and third example

## Known limits

- A typed line is logged when its field loses focus. If it arrives after the last burst was already filed by the 30 s idle rule, it joins that burst in later cuts but is not filed (the pipeline counts it as `lateLinesMissed`).
- The on-device path through the SDK cannot count tokens. The adapter estimates (characters / 3, against a 9216-token window) so note-two trims over-long bursts.
- A model call that fails in a burst's describe step loses that burst (it is filed as failed). It is not retried.
