# Sidekick

Sidekick is a proactive browser agent for students juggling several things at once. You write an initial list of tasks; it keeps notes on each task as you browse, nudges you back when you drift, and catches you up when you return. Your activity never leaves your computer.

**Demo video:** [watch on YouTube](https://youtu.be/u0JMD50ErnE) (2:25)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/return-card.png" alt="The owl's card on a page: where you left off, the next step, and two answers looked up"></td>
    <td width="50%"><img src="docs/screenshots/lookup-offer.png" alt="The owl offering to look up a search, with the exact search shown"></td>
  </tr>
  <tr>
    <td><b>Catch me up.</b> Click the owl on a task's page: where you left off, the next step (written on-device), and what was looked up for you.</td>
    <td><b>Look-ups you approve.</b> The exact search is shown before anything is sent. Only that search leaves your device.</td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/screenshots/focus-nudge.png" alt="A full-page overlay reading Little detour?, with buttons to go back to the task"></td>
  </tr>
  <tr>
    <td><b>Focus mode.</b> Drift to a page that isn't part of your focused tasks and the owl asks if it's a detour.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/home.png" alt="The side panel's Home: the task in front and the other tasks"></td>
    <td width="33%"><img src="docs/screenshots/detours.png" alt="The Detours tab listing activity that fits none of the tasks"></td>
    <td width="33%"><img src="docs/screenshots/sent-log.png" alt="Settings: the research switches and the list of questions sent to the cloud"></td>
  </tr>
  <tr>
    <td><b>Your tasks.</b> The task in front, with its latest note, and the others you're juggling.</td>
    <td><b>Detours.</b> Activity that fits none of your tasks, kept out of the way.</td>
    <td><b>Nothing hidden.</b> Every question ever sent to the cloud is listed in Settings.</td>
  </tr>
</table>

Screenshots use made-up data.

## Built for the Firebase Hybrid AI Hackathon

Sidekick uses the **Firebase AI Logic SDK (`firebase/ai`)** to run a strict privacy-preserving hybrid architecture inside a Chrome Manifest V3 extension: all personal activity, memory, focus checks, and Q&A stay **100% on-device** with Gemini Nano, while **cloud Gemini with Google Search grounding** handles consented background research on a single approved question at a time.

### Firebase AI Logic Features Utilized

#### 1. On-Device Inference with Structured Outputs (`ONLY_ON_DEVICE`) — Primary Engine
*Source: [`app/src/firebase-gen.js`](app/src/firebase-gen.js) · [`app/src/model.js`](app/src/model.js)*

- **Strict local boundary:** All browsing notes, task filing, focus-mode checks, catch-up next steps, and Ask queries run through `InferenceMode.ONLY_ON_DEVICE` inside a hidden Chrome offscreen document — zero browsing data can ever fall back to a server.
- **JSON schema constraints on Nano:** Every classification and extraction call passes a JSON schema via `onDeviceParams.promptOptions.responseConstraint` so downstream code gets deterministic structured outputs.
- **Production session management:** A single-flight priority queue (`model.js`) puts user requests ahead of background note filing, checks `LanguageModel.availability() === 'available'` before every call to prevent unintended downloads, and LRU-caches up to 6 `(system, schema)` model instances with explicit session cleanup.

```javascript
// app/src/firebase-gen.js
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';

const ai = getAI(app, { backend: new GoogleAIBackend() });
const model = getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: {
    createOptions: { ...IO_OPTIONS, initialPrompts: [{ role: 'system', content: system }] },
    promptOptions: schema ? { responseConstraint: schema } : {},
  },
});

const result = await model.generateContent(prompt);
```

#### 2. Cloud Gemini + Google Search Grounding (`ONLY_IN_CLOUD`) — Consented Background Research
*Source: [`app/src/cloud-gen.js`](app/src/cloud-gen.js) · [`app/src/research.js`](app/src/research.js)*

- **Isolated cloud app & App Check:** Cloud research initializes a separate named Firebase app (`sidekick-cloud`) loaded from an optional local `firebase-config.json`, with **Firebase App Check (`CustomProvider`)** initialized before `getAI()` when configured (since MV3 extension pages cannot load remote reCAPTCHA scripts). Without a config, cloud sends are structurally impossible and all on-device features still run.
- **Two-step Search → Structured Brief:** Combining Google Search grounding and a JSON `responseSchema` in one request rarely triggered live web search in testing (1/4 vs. 6/6 with two steps). Step 1 runs Gemini with `tools: [{ googleSearch: {} }]` to gather current facts and citations; Step 2 formats those notes with `responseMimeType: 'application/json'` and `responseSchema`.
- **Grounded attribution & graceful fallback:** Extracts `groundingMetadata.groundingChunks` as clickable sources, renders Google's required `searchEntryPoint.renderedContent` inside a sandboxed `<iframe sandbox>`, and automatically falls back with a visible *"not a web search"* warning if search quota is unavailable.

```javascript
// app/src/cloud-gen.js
const ai = getAI(app, { backend: new GoogleAIBackend() });

// Step 1: Live web search via Google Search grounding (sees ONLY the approved question)
const found = await getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_IN_CLOUD,
  inCloudParams: { model: CLOUD_MODEL, tools: [{ googleSearch: {} }] },
}).generateContent(searchRequest(question).prompt);

// Step 2: Shape grounded findings into a strict JSON brief
const res = await getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_IN_CLOUD,
  inCloudParams: {
    model: CLOUD_MODEL,
    systemInstruction: req.system,
    generationConfig: { responseMimeType: 'application/json', responseSchema: req.schema },
  },
}).generateContent(structureRequest(question, found.response.text()).prompt);
```

#### 3. Local Re-Personalization of Cloud Results
*Source: [`app/src/research.js`](app/src/research.js) · [`app/src/catchup.js`](app/src/catchup.js)*

- The cloud model only ever receives a single generic, user-approved question — never notes, page content, or browsing history.
- Once the cloud brief returns to the device, Sidekick checks it locally against your private task notes (marking application requirements as `done`, `started`, or `no_evidence` in code, and generating a personalized next step on Gemini Nano).

### Why This Hybrid Architecture?

**Why `ONLY_ON_DEVICE` + `ONLY_IN_CLOUD` instead of `PREFER_ON_DEVICE`:**
- `PREFER_ON_DEVICE` automatically falls back to the cloud when Gemini Nano is unavailable — which would silently leak browsing activity off-device. Locking local inference to `ONLY_ON_DEVICE` and gating cloud calls behind a separate explicit `ONLY_IN_CLOUD` path enforces privacy **in code**, not by prompt wording.

**Why neither half works alone:**
- **Cloud-only fails on privacy and latency:** Streaming continuous browser activity, form inputs, and tab switches to a cloud API is unacceptable to users and adds token cost on every focus check.
- **On-device-only fails on world knowledge:** Gemini Nano is great at intent tracking and summarizing your activity, but lacks live web access and deep pretraining for deadlines, requirements, and open research questions.
- **Hybrid gives you both:** On-device AI owns your private memory and decides *when* help is useful; cloud Gemini with Google Search fills the knowledge gap only when you approve; on-device logic personalizes the answer back to your progress.

## The problem
As a student I have no choice but to multitask. Multiple classes, research, job hunting, and personal projects all compete for my time. I usually find myself jumping between a handful of tasks every day, but mentally "context switching" is hard. Just recently I was filling out a few applications, went to class, then came back and completely forgot where I was. My progress for each, their requirements, unanswered questions I had -- all this context was lost.

I've always wanted a personal assistant that tracks my screen activity, but the privacy concerns of using a cloud model prevented me from doing this. Chrome's built-in AI was an incredible tool for preserving privacy, but by itself, lacked the capabilities to be a truly useful agent. A hybrid approach -- on-device and cloud -- was perfect!

## What it does

At a high level, Sidekick locally processes your browser activity to track your progress towards goals. It focuses on higher-level "intent" rather than regurgitating exactly what you did, and categorizes your actions into discrete "tasks". The cloud model is used to assist the local model with research and work that it can't perform, while keeping all user information on-device.

- **Your tasks.** You can manually add the tasks you are working on, optionally with a short description. Activity that doesn't fall under tasks you add is categorized by Sidekick (see Detours).
- **Notes that write themselves.** As you work in Chrome, the on-device model writes a short note for each stretch of activity and files it into the task it belongs to.
- **Detours.** Activity that fits none of your tasks is kept out of the way in a separate list. If you were working on a task you forgot to add, you can move a page into a task, or take one out, at any time.
- **Catch me up.** When you come back to a task, Sidekick tells you where you left off, suggests a next step, and shows what it found for the things you'd searched for. While you work on one task, Sidekick uses the cloud model to research anything that will help you with your other tasks.
- **Look-ups you approve.** When you leave a task, Sidekick can offer to look something up for it: the requirements and deadline of something you're applying to, or a search you made and never resolved. You see the exact question first. Automatic checks make sure none of your personal context gets passed to the cloud model, except for searches you approve.
- **Focus mode.** Choose the tasks to focus on. If you drift to something else for 15 seconds, an overlay on that page gently nudges you back.
- **A quiet presence.** A small owl sits in the corner of every page: in colour on a page that belongs to one of your tasks, faded elsewhere. It shows a dot when it has something for you, and a card only when you click it.
- **Ask.** Ask questions about your own work in the side panel ("where was I with the fellowship form?"). This agent loop is powered by the on-device model, using the context it has built up from its notes.

## How it works: on-device first, cloud by consent

Sidekick is a hybrid system with a hard line between its two halves. A balance of privacy and capability is what decided this split.

| | On your device | In the cloud |
|---|---|---|
| **Model** | Chrome's built-in Gemini Nano | Gemini with Google Search |
| **Reached through** | Firebase AI Logic (on-device) | Firebase AI Logic |
| **Does** | Writes notes, files them into tasks, checks focus, answers questions from your memory, picks what might be worth looking up | Answers one approved question at a time, "working" in the background. |
| **Sees** | Your activity, typed text, page titles and excerpts | Only the question you approved |

What makes the split worth having:

- **The device holds your memory and decides when a proactive search is valuable.** Everything about you is processed and stored locally.
- **The cloud supplies capabilities a small local model can't:** broad knowledge from pretraining and a web search with sources.
- **The answer comes back to the device,** where it is checked against your own notes. For an application, each requirement is ticked off against what you've already done. This adds a layer of personalization to the cloud model's response.

![How Sidekick is put together: on the device, a page script feeds the service worker and the core, which calls Chrome's on-device model and owns memory; one approved question goes to Gemini in the cloud and an answer comes back](docs/architecture.svg)

### The parts

- **Page script** (`capture-test/extension/content.js`): hears clicks, typing, copies and form submits, and reads a short excerpt of each page.
- **Service worker** (`app/src/sw.js`): keeps the event log, and draws the owl and the focus note on pages.
- **Core** (`app/src/core.js` and friends, in a hidden page): the only part that calls a model and the only owner of memory.
  - `firebase-gen.js` and `model.js`: Firebase AI Logic `ONLY_ON_DEVICE` calls, session LRU cache, and single-flight priority queue.
  - `cloud-gen.js`: Firebase AI Logic `ONLY_IN_CLOUD` calls with Google Search grounding and structured JSON briefs.
  - `pipeline.js` and `note-two.js`: cut activity into batches, write a note for each, and file it.
  - `focus.js`: decides on track or off track for the page in front.
  - `research.js`: decides what to offer, sends approved questions, stores answers.
  - `mark.js`: decides what the corner owl shows.
  - `agent.js`: answers questions from memory.
- **Side panel** (`app/src/panel/`): the interface. It never calls a model for inference and never reads memory directly.

`app/CONTRACT.md` is the agreement between these parts.

## Privacy

There are two layers of privacy: what is captured in the first place, and what leaves the device.

### What is captured

- **Secrets are filtered at capture, in code:** passwords, card numbers and one-time codes are never recorded. Page excerpts hide email addresses and long numbers, and are skipped entirely on sign-in and payment pages. This is an added guard so this information is never even locally stored.
- **Capture can be paused,** and memory can be exported or cleared, at any time.

### What is sent

- **Nothing personal leaves the device.** Only questions you approve, which are guarded to not include personal context. No notes, no activity, no page content leaves.
- **You see the exact text before it goes.** A look-up from your own search always asks first, so you know what leaves your device.
- **Every question ever sent is listed** in Settings.


## Try it

Requirements: Chrome 139 or later with the built-in model available, and Node 22.

```bash
cd app
npm install
node build.mjs
```

Then open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick `app/extension`. Click the owl in the toolbar to open the side panel, and add a task.

Cloud look-ups need a Firebase project with AI Logic turned on (Gemini Developer API):

1. Register a web app in the project, copy `app/firebase-config.example.json` to `app/firebase-config.json`, and fill in the app's config.
2. For App Check, create a debug token under App Check > Apps > Manage debug tokens and put it in the same file as `appCheckDebugToken`. An extension page can't load reCAPTCHA, so Sidekick uses a debug token; every cloud request then carries an App Check token.
3. Build again.

`app/firebase-config.json` is ignored by git. Without it, everything on-device still works and nothing can be sent.

### Tests and tools

```bash
# each from the repo root
(cd app && node --test tests/)            # the extension's logic
(cd capture-test && node --test tests/)   # capture and filing
node app/dev/loop/run.mjs                 # a scripted browsing session; checks capture and that no planted secret leaks
node app/dev/serve.mjs 5191               # a preview of the real core and panel with a stand-in model
```

## Challenges
The hardest parts were designing the system around the small model. Most of the logic relies on it: summarizing activity into notes, filing notes, identifying detours, etc. For its size Nano is incredibly powerful, but it still lacks some of the deeper reasoning capabilities of a larger model.

After a few iterations, I settled on this flow:
1. **Capture**: decides which of the on-screen information and user actions get saved.
2. **Cut**: decides when to cut off these logs, and group them into a "batch".
3. **File**: decides what task this batch gets filed under, and with what note.

Tuning this was really hard!

If you capture too much information, the model's context blows up, and a small model doesn't have a huge context window to begin with. Don't capture enough, and you lose the identifying information the model needs to figure out what you are doing.

Cut off the activity too frequently, and you lose the "narrative" that a sequence of actions holds and misfiling becomes more likely. Cut it off too late, or at a bad time, and now you're mixing activity between multiple tasks and the model can't separate it.

Filing is even harder: if there are 10 tasks, and you include all those tasks into the model's context, it can't effectively pick between them. Plus, if you just throw in the raw logs and ask the model where it belongs, we run into context issues again.

Adding heuristics in plain code ended up being key to a lot of these problems. This led to another challenge: how do you measure improvement?

Evals!

I turned myself into a data labeler for a day, captured all my activity in Chrome as I worked, and assigned each log to the task I was working on while that activity was happening. Now I had a small but useful set of ground-truth labels with the input.

I couldn't separate each component perfectly; for example, if I changed something about the "Cut" step I was only measuring its downstream effects, when the "File" step adds a task label. So individual tweaks were mostly based on intuition, and the overall results were measured.

With some basic evals in place, it became much easier to iterate on this pipeline, and the final result was much stronger.

Other challenges I had to resolve:
1. **Noticing distractions took too long**. When focus mode is on, I had to add more frequent checks (code + model) on the user's activity, otherwise it could take minutes before a distraction was caught.
2. **Capturing more page text risks capturing secrets**. I made some mock web pages with sign-ins and bank information, and originally some of that info leaked into the local data store. Strict, code-enforced rules for page text fixed this.
3. **Keeping the assistant "proactive" without being distracting**. A big challenge with proactive assistants is that they can get annoying if they jump in too frequently. I kept the proactive actions focused on clear signs, like quick Google searches, and initially revealed minimal information in the task card unless the user chose to click further.
4. **The agent's presence**. Keeping Sidekick in the sidebar didn't make sense, because users don't want to remember to open that. So, I added a minimally distracting icon in the bottom right that escalates in small steps on click.

## What I'm proud of

1. **Fully local where it matters**: keeping user activity local was a big requirement for this build, which meant a lot of the features had to be done locally. I'm proud of building a system around the local model to make it effective.
2. **Cloud Features are Actual Enhancements**: I'm proud of how the cloud model is used to genuinely improve the local model's context. The cloud model's role was inspired by issues I actually ran into. When testing an early, local-only version of Sidekick, I kept having issues where it wouldn't be able to go deep on certain concepts, phrases, or titles, likely due to less general knowledge. The cloud model seemed like the natural solution, and it integrates seamlessly.
3. **Local personalization**: I'm also proud that the cloud's answer doesn't just get shown verbatim. It comes back to the device, where Sidekick checks it against its own notes on what you've done: for an application, each requirement is marked as started or not yet found, and the on-device model uses your progress to suggest a next step. The cloud never sees any of that context, but you still get an answer that's about *you*.
4. **Minimally Intrusive**: I'm happy with how Sidekick catches you up: it's an optional series of escalations the user can take to progressively show more information. I really wanted to make sure I didn't overwhelm a user who's already juggling multiple tasks.

## What I learned
1. **Evals are Everything**: When you change some part of a system, you need to know if it actually improved. In a system so heavily reliant on model calls, one or two instances isn't a large enough sample size. Building an eval suite early on was incredibly helpful as a guide. It was limited to my own usage data, so it of course isn't a perfect sample, but it was regardless a very effective guide.
2. **Balancing Code and Model Calls**: At first it was tempting to defer all judgement to model calls. But this has tradeoffs. Beyond security and privacy, sometimes a local model would have a lapse in judgement, which would end up breaking a system. Sidekick in particular had issues with "compounding error" where one mis-label early on in task activity would compound over time. Code-enforced rules, though less flexible, were also more reliable and predictable, and could be chained with model calls to get the best of both worlds.
3. **Anything done automatically should have an "undo"**: The goal was to have Sidekick independently label user actions. But even if it were 99% successful at this, there's still a 1% error rate. You want the user to be able to correct those 1% of instances. So, I added the ability for users to reclassify certain actions and merge tasks. The idea is that Sidekick should make fewer mistakes the more you use (and correct) it, because its context around each task becomes more complete.

## What's next
1. **Expand evals**: more data on more systems, so I can continue refining each component.
2. **End of Day Summaries**: show how focused you were, what you got done, and what your biggest distractions were.
3. **More proactive features**: beyond Google searches, being able to create artifacts.

## Licence

Apache 2.0. See [LICENSE](LICENSE).