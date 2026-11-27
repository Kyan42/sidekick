# Sidekick

**Pick up where you left off.** Sidekick is a Chrome extension for students juggling several things at once. You list what you're working on; it keeps notes on each task as you browse, nudges you back when you drift, and catches you up when you return. Your activity never leaves your computer.

> TODO (you): replace the line above with your own one-sentence pitch if you have a sharper one. The pattern that worked for past winners: name the audience, name the one thing they can now do, say it's private.

<!-- TODO (you): demo video link, ideally as the first thing after the pitch -->
**Demo video:** _link_

<!-- TODO (you): 4 to 6 screenshots, each with a one-line caption naming one feature.
     Suggested set: the return card on a page · Home with your tasks · focus nudge ·
     a look-up offer ("only this search leaves") · Detours · the sent log in Settings. -->

## The problem

> TODO (you): two or three sentences, in the first person, about a real moment this happened to you. For example: coming back to a half-finished application after a class and spending ten minutes working out where you were. Judges remember a specific story, not a general claim.

## What it does

- **Your tasks, your list.** You add the tasks you're working on, with an optional description. Sidekick never invents tasks.
- **Notes that write themselves.** As you work in Chrome, the on-device model writes a short note for each stretch of activity and files it into the task it belongs to.
- **Detours.** Activity that fits none of your tasks is kept out of the way in a separate list. You can move a page into a task, or take one out, at any time.
- **Catch me up.** When you come back to a task, Sidekick tells you where you left off, suggests a next step, and shows what it found for the things you'd searched for.
- **Look-ups you approve.** When you leave a task, Sidekick can offer to look something up for it: the requirements and deadline of something you're applying to, or a search you made and never resolved. You see the exact question first. Only that question is sent.
- **Focus mode.** Choose the tasks to focus on. If you drift to something else for 15 seconds, a small note on that page offers a way back.
- **A quiet presence.** A small owl sits in the corner of every page: in colour on a page that belongs to one of your tasks, faded elsewhere. It shows a dot when it has something for you, and a card only when you click it.
- **Ask.** Ask questions about your own work in the side panel ("where was I with the fellowship form?").

## How it works: on-device first, cloud by consent

Sidekick is a hybrid system with a hard line between its two halves.

| | On your device | In the cloud |
|---|---|---|
| **Model** | Chrome's built-in Gemini Nano | Gemini with Google Search |
| **Reached through** | Firebase AI Logic (on-device) | Firebase AI Logic |
| **Does** | Writes notes, files them into tasks, checks focus, answers questions from your memory, picks what might be worth looking up | Answers one approved question at a time |
| **Sees** | Your activity, typed text, page titles and excerpts | Only the question you approved |

What makes the split worth having:

- **The device holds the memory and decides what's worth asking.** Everything about you is processed and stored locally.
- **The cloud supplies what a small local model can't:** broad knowledge and a web search with sources.
- **The answer comes back to the device,** where it is checked against your own notes. For an application, each requirement is ticked off against what you've already done.

> TODO (you): one architecture diagram here. Suggested content: page script → service worker (event log) → core (cuts activity into batches, calls the on-device model, owns memory) → side panel and the on-page owl; a single arrow from core to the cloud labelled "one approved question".

### The parts

- **Page script** (`capture-test/extension/content.js`): hears clicks, typing, copies and form submits, and reads a short excerpt of each page.
- **Service worker** (`app/src/sw.js`): keeps the event log, and draws the owl and the focus note on pages.
- **Core** (`app/src/core.js` and friends, in a hidden page): the only part that calls a model and the only owner of memory.
  - `pipeline.js` and `note-two.js`: cut activity into batches, write a note for each, and file it.
  - `focus.js`: decides on track or off track for the page in front.
  - `research.js`: decides what to offer, sends approved questions, stores answers.
  - `mark.js`: decides what the corner owl shows.
  - `agent.js`: answers questions from memory.
- **Side panel** (`app/src/panel/`): the interface. It never calls a model for inference and never reads memory directly.

`app/CONTRACT.md` is the agreement between these parts.

## Privacy

- **Nothing about you leaves the device** except a question you approved. Not notes, not activity, not page content.
- **You see the exact text before it goes.** A look-up from your own search always asks first.
- **Every question ever sent is listed** in Settings.
- **Secrets are filtered at capture, in code:** passwords, card numbers and one-time codes are never recorded. Page excerpts hide email addresses and long numbers, and are skipped entirely on sign-in and payment pages.
- **Capture can be paused,** and memory can be exported or cleared.

## Try it

Requirements: Chrome 139 or later with the built-in model available, and Node 22.

```bash
cd app
npm install
node build.mjs
```

Then open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick `app/extension`. Click the owl in the toolbar to open the side panel, and add a task.

Cloud look-ups need a Firebase project. Put its web config in `app/firebase-config.json` before building. Without it, everything on-device still works and nothing can be sent.

> TODO (you): if judges need to run it, say how they get the on-device model (a download prompt appears in the panel) and whether you'll provide a test Firebase config.

### Tests and tools

```bash
cd app && node --test tests/              # the extension's logic
cd capture-test && node --test tests/     # capture and filing
node app/dev/loop/run.mjs                 # a scripted browsing session; checks capture and that no planted secret leaks
node app/dev/serve.mjs 5191               # a preview of the real core and panel with a stand-in model
```

## Challenges

> TODO (you): pick three or four and write each as problem, then fix. These are real ones from the build, in case they're useful:
>
> 1. **A small model says yes too easily.** An unrelated word game was merged into a task; later a job board was filed under "AI safety". Fix: the model is only asked when code finds something in common, and merges became suggestions you confirm.
> 2. **Noticing a distraction takes too long if you wait for a note.** A note is only written when you pause. Fix: focus mode judges the page in front directly, by code where it can and with one small model call where it can't.
> 3. **Capturing more page text risks capturing secrets.** A scripted test caught account numbers leaking into an excerpt. Fix: stricter rules for page text than for typed text, and the test now guards it.
> 4. **An assistant nobody opens is no help.** Everything lived in the side panel. Fix: the owl on the page, which escalates in small steps and only opens when you click.
> 5. **Keeping the privacy promise as features grew.** The question sent to the cloud is written by code, not by a model, so what leaves is predictable.

## What we're proud of

> TODO (you): three or four bullets. Candidates: the on-device/cloud line holding through every feature; a correction path for every model decision (move a page in, take one out, confirm a merge); a presence that stays out of the way.

## What we learned

> TODO (you): candidates: where a small on-device model is reliable (describing, picking from a short list) and where it isn't (open-ended yes/no judgements); that code should decide what a model is even asked; that every automatic action needs an undo.

## What's next

> TODO (you): candidates: measuring filing accuracy on real days; a summary at the end of a focus session; a model-written catch-up in the on-page card; a new tab page; settings for the owl.

## How this maps to the judging criteria

> TODO (you): paste the hackathon's criteria here and fill one line per criterion. I haven't seen the rules, so the left column is a guess to be replaced.

| Criterion | Where Sidekick shows it |
|---|---|
| _Use of hybrid on-device and cloud AI_ | _the table above; look-ups you approve_ |
| _Usefulness to a real audience_ | _students switching between tasks; catch me up_ |
| _Technical execution_ | _tests, the contract between parts, the regression loop_ |
| _Privacy and responsible design_ | _the Privacy section_ |
| _Presentation_ | _the demo video_ |

## Repository layout

```text
app/             the Sidekick extension: source, tests, dev tools
capture-test/    the page script, the batch cutter and the note-filing step, with their test bench
hybrid-test/     an early check of on-device and cloud models side by side
reports/         experiment write-ups (security, proactivity, privacy)
research_notes/  background research behind those experiments
PRODUCT.md       who Sidekick is for and what it must never do
```

## Status

> TODO (you): one honest line on maturity. Suggested: "A hackathon prototype. The logic is covered by automated tests using a stand-in model; behaviour on the real on-device model varies and is still being tuned."

<!-- TODO (you): licence, team, acknowledgements -->
