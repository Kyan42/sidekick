# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: students juggling several things at once in Chrome.** Applications (fellowships, internships, scholarships), coursework and problem sets, and research, spread across many tabs and days. They leave tasks half-done, switch to something else, and lose track of where each one stands. Their job when they open Sidekick: see what's on the go, pick up where they left off, and get the facts a task needs (deadlines, requirements) without stopping to dig for them.

**Second audience, for now: hackathon judges.** They meet Sidekick through the Devpost page and demo video, and need to understand who it is for and what it does within seconds.

## Product Purpose

Sidekick is a Chrome side-panel extension that keeps a memory of the tasks you work on in Chrome, on your own computer, so you can pick up where you left off. You list the tasks you are working on (a name, and a description if you like). It notices what you do, writes short notes with Chrome's on-device model, files each note into the task it belongs to (anything that fits none of your tasks is kept out of sight), answers questions about them, reminds you when you come back to something unfinished, and, when you leave a task, can offer to research something for it with a cloud model.

Success: a student switching between tasks always knows where each one stands, and gets useful research for a task without handing over their browsing.

## Positioning

Hybrid by design, with a hard line between the two halves. Everything about the person (notes, tasks, typed text, activity, answers) is worked out and stored on the device by Chrome's built-in Gemini Nano. The cloud model (Gemini, with Google Search) does one job only: background research on a task's subject. The only thing that ever leaves the device is the research question, which the person sees, can edit, and approves (or allows ahead of time with "send without asking"). What comes back is then checked against the person's own notes on the device, for example which items of an application already look done.

## Operating Context

- Lives in Chrome's side panel (roughly 320–480 px wide), next to whatever the student is working on, and is glanced at between tasks rather than worked in for long.
- Needs Chrome 139 or later with the built-in on-device model. The first run may need a one-time model download that the person starts with a click.
- Capture can be paused. Memory can be exported or cleared from Settings. Every research question ever sent is listed in Settings.
- Cloud research runs through Firebase AI Logic on Gemini's paid tier with a small prepaid balance (since 2026-11-25), so cloud calls are kept modest.
- Built for a hybrid-AI hackathon. The Devpost submission is due **30 November 2026**, and until then the demo and its clarity set the priorities.
- Loaded unpacked from `app/extension/` (build output of `app/`). Previewed outside Chrome through `app/dev/panel-preview.html` (fake core) and `app/dev/integration.html` (real core, fake model).

## Capabilities and Constraints

**Confirmed features (built):**

- **Task memory and Ask.** Activity in Chrome is cut into bursts. The on-device model writes a note for each and files it into a task. People ask questions in plain words and the answer is worked out on the device from up to three tasks, with links back to them.
- **Reminders.** When the person comes back to a task they left unfinished after being away (20 minutes by default), a reminder shows where they stopped, with "catch me up", "not now" or "don't remind me". It is built by code from memory, and no model call decides or words it.
- **Background research.** When a task is left, one on-device call decides whether research would help and of what kind (something being applied to, an organisation, a product, a topic). Code writes a fixed question naming the subject, and the person can send, edit, decline or switch it off for that task. Results arrive with sources and show on the task.
- **Open questions in "catch me up".** When you leave a task, Sidekick looks at the web searches you made while doing it, and the on-device model picks up to two that are still real questions. You see each one and choose whether to send it; only the search itself goes to Gemini. The answers wait on the task, and "catch me up" then covers three things: where you left off, a suggested next step, and what was found for your open questions. Built 26 November 2026.
- **The corner mark.** Sidekick no longer depends on the side panel being open. A small owl sits in the corner of every page: in full colour on a page that belongs to one of your tasks, faded on any other. It gains a dot when it has something for you (a return reminder, an answer to one of your searches, an offer to look searches up), shows one line for a few seconds, then goes quiet again. A click on the owl opens a small card in place: where you left off, a next step, what was found. Built 26 November 2026.
- **Focus mode.** You turn it on from Home for some or all of your tasks. When the page in front has not been part of any of them for 15 seconds, the page dims and the owl asks "Little detour?", with "Back to [task]" (which closes the detour's tab and switches to an open tab of that task), "It's part of my task", a 10-minute break, or ending focus. It does not wait for a note to be filed: pages Sidekick has seen before are judged by code, and a new page gets one small on-device call. Built 26 November 2026; a summary of each focus session (time on track, time off, detours) is the next step, and the engine already counts them.

**Fixed constraints:**

- **Only an approved question leaves the device.** Never notes, activity, or anything about the person. A research question is written by code around a subject taken from a page title. Since 26 November 2026 there is a second kind: one of the person's own web searches, word for word, which they are shown and must approve each time ("send without asking" does not cover it). A search is text they typed, and had already sent to a search engine; nothing else they typed ever leaves.
- Safeguards are enforced in code, not by prompt wording: sensitive-field filtering at capture, fixed action lists, and output filters. The project's own experiments found that prompt-only defences failed (`reports/Sidekick security proactivity and privacy.md`).
- If published on the Chrome Web Store, its user-data policy applies even to data processed only locally. That means a prominent disclosure, affirmative consent and a privacy policy.


**Not in scope:** a cloud "writing helper" was dropped in favour of research.

**Terminology:** activity that fits none of your tasks is a **detour** in the interface (the code calls these hidden tasks).

**Terminology:** the interface says **tasks**, while the code and `app/CONTRACT.md` say **episodes**. A **note** is one filed burst of activity. A **reminder** is a "nudge" in code.

## Brand Commitments

The name **Sidekick** is in use. No visual identity is binding yet: the amber pixel owl and dark panel from the 2026-11-25 redesign are current choices, not fixed commitments (confirmed 2026-11-26).

## Evidence on Hand

- `reports/Sidekick security proactivity and privacy.md` and `research_notes/`: the project's own experiments of 21 November 2026 (sensitive-field capture, prompt injection, proactive triggers, cloud delegation), run on synthetic data and labelled by evidence type.
- `app/dev/evals/` and `app/dev/experiments/`: eval and experiment harnesses with synthetic fixtures.
- Design canvas with the task-first mockups: https://claude.ai/artifact/59w3h1MpAf8YyRAFFe6WqC (private).
- **Absent, and not to be invented:** real users, testimonials, usage numbers, accuracy claims beyond the measured experiments, or press. Demo and preview content (Corvale Fellowship, Northwind Labs, Contoso and similar) is fictional and must not be presented as real.

## Product Principles

1. **Private by construction.** The person's data stays on the device, and the cloud gets one question they approved. Guarantees come from code, not from prompts.
2. **Pick up where you left off.** Every screen serves a student coming back to a half-done task.
3. **Offer, don't act.** Sidekick suggests (research, reminders) and the person decides. Nothing is sent or done on their behalf without consent.
4. **Show where things came from.** Answers and findings say what came from the person's notes and what came from the web, and link their sources.
5. **Start simple, add detail when needed.** Lead with the minimal version, and add richer information only when it earns its place.
