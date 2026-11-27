# Capture test

A diagnostic Chrome extension. It logs what you do in Chrome (clicks, typing, copy and paste, tab switches) to a side panel, so you can see what a future context layer would be able to capture. No model is involved; it only listens and writes lines.

## Run it

No `npm install` or build step. In Chrome: open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick the `capture-test/extension` folder. Click the extension's toolbar icon to open the side panel, then use Chrome as usual.

The panel shows the newest line first. The log keeps the last 2000 lines and the panel shows the newest 300 of them. Pause stops logging, Copy log copies the whole log as plain text (oldest first), Copy as JSON copies it as the raw stored events (for saving to a file for the Note test's dev runner), Clear empties it, and Note test opens the Note test in a new tab (see below).

## What gets logged

One line per action, tagged with its kind, the tab and the page title. Lines from a frame inside the page are marked "embedded frame".

- `click`: a button, link or other control you clicked, with its role and name. Clicks on text fields, checkboxes and dropdowns are skipped because the edit is logged instead. Elements with a hand cursor count too.
- `typed`: what you typed into a field, logged once when you leave it (or press Enter in a multi-line box). If you added to existing text, only the new part.
- `chose`: a dropdown choice, a checkbox ticked or unticked, a radio button picked, or how many files were attached.
- `enter`: Enter pressed in a single-line field, with what it held.
- `copied`, `cut`, `pasted`: the text that moved through the clipboard, and which field it came from or went into.
- `selected`: page text you highlighted (outside fields), once the selection settles.
- `submitted`: a form was submitted, with its name and number of fields.
- `page`: a summary of the page shortly after it loads, and again when a single-page app changes address: word count, form field count, up to five headings. Since 26 November 2026 a page read is followed by a short excerpt, one line each, at most 170 characters: `page description: "…"` (the description the site wrote for itself) and `page starts: "…"` (the first sentences of its main content; menus, banners, forms, tables and hidden parts are left out). When the person types or presses Enter in a field, `next to this field: "…"` gives the text beside it (the question it answers), once per change. Excerpts hide any run of six or more digits, give nothing for text that reads like an account statement, and are not taken at all on a page with a password, one-time-code or card field, nor from a draft being written.
- `tab`: a tab opened, switched to, or closed.
- `nav`: a tab went to a new address.
- `focus`: you left Chrome for another app, or came back.
- `idle` (Sidekick only): Chrome's idle state changed: "went idle" (no input for 60 seconds), "active again" or "screen locked". No tab, title or address. Never activity, never part of a burst, never shown to the model; Sidekick's reminders use it to tell being at the computer from not.

## What stays private

The log lives only in the extension's storage in this browser. Nothing is sent anywhere.

- Password, card and one-time-code fields (and fields whose name suggests a PIN, CVC, SSN, token or secret) show `[hidden]` instead of their contents. A password field stays hidden after a "show password" button reveals it. Split code boxes (one digit each) are hidden too.
- Long digit runs, such as card numbers, and SSN-shaped numbers are replaced with `[number hidden]`. Long key-like strings (24 or more letters and digits with no spaces) are replaced with `[token hidden]`, which also catches some long IDs.
- Text selected inside a field is never logged as a selection.
- URLs are stored without their query string, and without a `#` part that carries values (such as `#access_token=...`), since both often hold tokens.
- Pause stops logging; Clear deletes the log.
- The Note test keeps a second copy of the log (and the model's sentences about it) in the same storage until you delete it there with "Delete test data", or until Clear, which deletes both after asking.

The log does include other things you type and copy: messages, searches, addresses. Look it over before sharing it.

## Raw recording (fixed inputs for evals)

A second, much fuller record, kept apart from the log above, meant to be the fixed input that eval runs replay. Turn it on with "Start raw recording" in the panel. While it is on it stores:

- every line the normal log writes (clicks, typing, tabs, pages...), with the full address (query values that look like tokens are replaced with `[hidden]`),
- `view`: the text visible in the window, in visual lines, with the values of visible fields as `[label: value]`. Taken when a page loads or changes address, when a tab comes to the front, when scrolling stops, shortly after each click, Enter, paste or edit, after a pause in typing, and when the page changes by itself (a new message), at most every few seconds. An unchanged view after an action is stored as `same: true` with no text.
- `pagetext`: the page's whole rendered text, once per load or address change.
- `label`: each time you set the task. Every record carries `task`, the task set when it was written (`''` = no task).

Labelling: type what you are working on and press Set, or click a recent task. "No task" clears it. The toolbar badge shows the first letters of the current task while recording, so a stale label is easy to spot.

Export… opens a page with counts per task and kind, Export (one `.jsonl` file in Downloads: a header line, then one record per line, oldest first) and Delete. Move exports into `capture-test/private/`, which git ignores.

Kept out: values of password, card, code and other secret-looking fields, and card- or SSN-shaped numbers. Everything else is stored as shown, including mail and messages you read. It stays in this browser (IndexedDB) until you delete it.

The listener for this is `extension/recorder.js` (capture-test only; the Sidekick build does not include it) and the store is `extension/raw-store.js`. Canvas apps such as Google Docs still show little text.

## Known gaps

- Chrome's own pages (`chrome://`) and the Chrome Web Store cannot be watched.
- Incognito windows are not logged unless you allow it in the extension's details page.
- Canvas-based apps like Google Docs and Sheets expose little: typing there mostly does not show up.
- Controls inside a closed shadow root are missed. Open shadow roots are handled.
- The hiding rules are name-based guesses. A secret typed into an ordinary field (a password pasted into a chat box, say) is logged like any other text.
- Clicks made by a page's own script are ignored, so a download a page starts for you shows only your click on its button.
- Chrome only adds the listener to pages that load while the extension is on. For pages that were already open, the service worker adds it each time the extension starts (install, reload, switched off and on, browser start) and checks each tab when you switch to it. This has not been confirmed in real Chrome; one session logged only tab switches for already-open tabs before this was added. Pages it cannot reach need a refresh.

## Practice page

```bash
node capture-test/serve.mjs
```

This serves a practice page at http://localhost:5179/practice/ that loads the same listener as a plain script, without the extension, and prints what it logs. Use it to check the listener on known controls.

## Note test

A check of one idea for a memory layer: Chrome's on-device model (Gemini Nano) reads each short stretch of activity, a "burst", and files it under a task, an "episode", with one sentence about what you did. The Note test runs that over your real log so you can judge it by hand.

Open it with the Note test button in the panel. It opens as a full tab.

1. Pick "Your log" or "Sample log". The sample is a made-up 25 minutes of three mixed tasks (a job application, comparing two laptops, an expense report). Each source keeps its own results.
2. Press Run. The first run on your log takes a copy of it, and later runs use that same copy, so changing the prompt and running again compares like with like. "Take a fresh copy" replaces it.
3. Each burst gets a card with its time, why it ended, the model's sentence and the call time. "Show the lines" shows the log lines exactly as the model saw them.
4. Mark each card: Right, Wrong episode, Wrong sentence, or Burst mixes tasks (the cut was wrong, not the model). Clicking a mark again clears it. With a card's buttons focused, keys 1 to 4 mark it.
5. "Copy summary" copies counts, timings, token figures and mark totals only, with no log text, titles, sentences or addresses, so it is safe to paste into a chat or issue.

Results are saved after every burst, so closing the tab keeps what is done; the run shows as stopped early and Run starts again from the beginning.

Three options sit next to Run. Each run keeps the options it was made with, and the page says which ones the results shown used. Copy summary includes them.

- Cutting: "tab groups" (the default) or "every tab switch" (the earlier rules, unchanged).
- Note step: "two calls" (the default, below) or "one call" (the earlier step, unchanged: the model sees the open episodes and picks one while it describes the burst).
- Answer, for the one-call step only: "subject first" (the default) or "episode first" (the earlier prompt and answer format, byte for byte). With subject first, the model's answer starts with `subject`: what the new activity is about, in 3 to 8 words, written from the new lines only. Then it picks the episode whose subject matches, and answers 0 when none does, even if the person was just in another episode. The rule that a matching site is enough to pick an episode is replaced in this mode by "a matching site alone is not enough". The subject shows on each card as a small line above the sentence; it is not in Copy summary.

How the log is cut into bursts (`extension/bursts.js`):

- Only clicks, typing, choices, Enter, copy, cut, paste, selections and submits count as activity. Page loads, address changes, tab and focus lines are context.
- Page loads and address changes in a tab that is not in front are left out and do not count as activity for the idle timer. Until the first tab switch is seen, nothing is treated as background.
- A burst ends after a form submit, before a tab switch that lasts at least 5 seconds (flicking past tabs, or away and straight back, does not end it), after 30 seconds with no lines, after leaving Chrome, or at 40 lines.
- Typing is logged when you leave a field, so an activity line for the tab you just left that arrives within 2 seconds of the switch (or of leaving Chrome) goes back to the burst it belongs to, even if an idle gap had already closed that burst.
- A stretch with no activity at all (reading only) is not a burst. Its lines are added to the start of the next burst, unless they are more than 5 minutes older than it, in which case they are dropped and counted as skipped. One at the very end of the log is dropped.
- Switching windows logs no tab switch, so activity in another tab is taken to mean that tab is now in front. A new tab's address change, logged just before its own switch line, is kept.

With "tab groups", tabs you use together count as one place:

- Two tabs are linked when you paste in one within 60 seconds of copying or cutting in the other (the most recent copy counts), or when you move between them three times within 3 minutes (A to B, back, and to B again; going to a tab and straight back is only two). A move counts when you stay at least 2 seconds or do something there; flicking past a tab is not a move to or from it.
- Linked tabs form groups (tabs linked through a third tab are in the same group). Links last for the rest of the log.
- A tab switch that lasts ends the burst only when it leaves the group of the tab the burst is in. Links are checked at the moment of the switch, so bursts already closed are never merged.
- The line cap is 40 lines not counting tab switches, and 80 lines in all.
- Lines held from a stretch with no activity go into the next burst only if they are from the tab it starts in or from that tab's group; otherwise they are dropped and counted as skipped ("from another tab group"). Leaving and coming back to Chrome go along only with a held tab line that is kept.
- Typing with nothing in it (only spaces or invisible characters) is not activity, and a burst the model would see no line of is not produced (counted as skipped, "empty bursts").
- The model sees compact lines: a tab switch directly followed by a line from that tab is dropped, three or more switches in a row become one "moved between tab 2 (…) and tab 1 (…) 10 times over 1m 23s" line, typing with nothing in it is dropped, and a line repeating the one before it is dropped. The stored log is not changed, and "Show the lines" shows what the model saw. Each card says how many tabs the burst used.

The two-call step (`extension/note-two.js`). The one-call step mostly filed a burst under the episode it was last in, whatever it was about; asked a separate yes-or-no question against a written task description, the same model told unrelated tasks apart. So, per burst:

1. Describe: the model sees only the burst (no episodes) and writes a subject and one sentence.
2. Same page: a "place" is where activity happened, as an exact page title, or the stored address when a line has no title ("New Tab" never counts). An address seen with two or more different titles anywhere in the log so far is never a place (a search results address, whose query is stripped, would match every search). Places come only from activity lines and from page reads of the tab in front (even one with no activity in the burst, such as a document opened at its end), not from tab switches (whose title can still be the page shown before), other tab lines, address changes or focus lines; the same lines give the page-title words used for ranking. If exactly one episode has used one of the burst's places, the burst joins it with no further call ("same page as before"). Sites alone never match: unrelated tasks often share a site.
   Followed links: each tab carries the episode of the last assigned burst with activity in it. It keeps that episode when its address changes within 3 seconds of a click, form submit or Enter in it (or along a quick redirect chain), and a tab opened by such a click starts with its opener's episode. A typed address, a bookmark, a search from the address bar or a blank new tab breaks the chain: the tab carries nothing until a burst in it is assigned again. A click on a page that two or more episodes have used (an inbox, say) passes nothing on. If the followed links and the same pages point to one episode (or only one of them points anywhere, to one episode), the burst joins it with no question ("followed a link" when only links point there). If they disagree, or point to more than one, the model is asked, with those episodes ranked first.
3. Questions: otherwise code ranks the episodes (+3 same page or followed link, +1 per distinctive shared word between the burst's subject and page titles and the episode's title and description, at most +3, +1 for the previous burst's episode; ties to the most recently active) and asks the model, for each of the top 5 (never fewer than the 3 best), whether the burst is part of that task. Every candidate is asked and every answer kept; the highest-ranked yes wins ("model matched"). The summary also counts how many questions stopping at the first yes would have taken. No yes means a new episode, named with the subject. A question the model fails to answer counts as no.
4. Task description: when an episode starts and again at 3 and 8 bursts, the model writes its title and a one-or-two-sentence "about" from its page titles, the fields typed into and its notes. Until the first one succeeds the title is the subject and the about is the first note; a failed later one keeps the previous text. Every version is kept. The writer is one function, so another (a cloud model, say) can be swapped in.

5. Look back: a burst filed into a non-standing episode that typed or pasted (inside the quotes, never the field label or hidden text) the site name of another small episode (at most 3 bursts, last active at most 15 minutes before, not standing) merges that episode into its own by code, with no question. The site name is the domain label (`quillstack.dev` gives `quillstack`), at least 4 letters, not a general site (`GENERAL_SITES` in `note-two.js`), and used by no third episode. This catches a quick look-up in another tab that was filed on its own before anything connected it to the task. The merged episode's pages become "side" pages of the task: they show and feed search, but never file a later burst by page; a later visit is filed as usual, and typing the name again merges it again. The burst record keeps the merge (`merged`: the site name, never the typed text), and the task description is rewritten once.

Each kind of call has its own system prompt with a made-up worked example. There is one base session per kind, cloned for each call where Chrome offers `clone()`, otherwise created per call. The cards say how each burst was assigned and list the questions asked with the model's answers; episode headers show the about text. The summary adds bursts by assignment, model calls per burst, typical time per kind of call and total model time.

The test calls Chrome's Prompt API (`LanguageModel`) directly, not through Firebase AI Logic. That is fine for a quality check: with on-device inference both reach the same local model, and this test only asks whether the answers are good, not which path the product will use. It checks that the model is already downloaded before every call and never starts a download. One fresh session per burst, so bursts do not influence each other except through the list of open episodes (up to 8, with title, last active time, sites and last note) and one line saying which episode the previous burst went to (left out for the first burst, after a failed one, or when that episode is not listed). A prompt that would use more than 80% of the model's input limit has its oldest lines dropped, and the card says so.

Known limits:

- Reading-only stretches produce no burst of their own, so a task you only read about shows up only if you later click or type.
- Gmail, Docs and other sites used for several tasks rely on the model reading the lines, since the site alone does not tell tasks apart.
- Episode titles are set by the model when the episode starts and never renamed.
- Marks belong to a run: running again, or taking a fresh copy, clears them (after asking).

For development, `node capture-test/serve.mjs` then http://localhost:5179/extension/note.html?fake=1 runs the page outside the extension with a fake model (`note-dev.js`) that answers by matching sites and fails on purpose twice. Outside the extension nothing is saved and only the sample log is offered.

### Dev runner: the real model on a saved log

To run the real model on a log saved to a file, from a plain localhost page:

1. In the panel, Copy as JSON, and save the clipboard to a file under `capture-test/private/` (for example `private/session-2.json`). `private/` holds your real activity: keep it out of git and don't share it.
2. `node capture-test/serve.mjs`, then open http://localhost:5179/dev/run.html?log=private/session-2.json in Chrome.

`dev/run.html` loads the file into an in-memory stand-in for extension storage (`dev/storage-stand-in.js`) and shows the real Note test page (`extension/note.html` and `note.js`, unchanged) with "Your log" set to that file. It uses the real `LanguageModel`, with the same availability check before every call. Marks are not kept after the tab closes. Add `&fake=1` to use the fake model instead, and `&cut=groups|switch`, `&note=two|one` and `&answer=subject|episode` to choose the options (defaults: groups, two calls, subject; answer applies to one call only). Before anything else it drops every line from any tab that was ever on this server's `dev/` or `extension/` pages, since the runner's own tab is captured while the extension records.

Add `&autorun=1&save=<name>` to start the run as soon as the page is ready and, when it ends, write the full result to `private/runs/<name>.json`: the settings (including both options), counts, how many own-tab lines were dropped, every burst (times, end reason, tabs, the lines, the exact prompt, the raw answer, the parsed result with its subject, or the failure, call time, tokens, whether it was trimmed) and the episodes. The tab title then reads `DONE <name>` or `FAILED <name>: <reason>`. A run that stopped early is still saved.

The prompt and raw answer of each call come from an observer in `extension/note-model.js` (`onModelCall`); normal runs in the extension do not store them.

Saving uses the server's one write route, `PUT /private/runs/<name>.json` (`dev/save-route.mjs`): the name must be lowercase letters, digits and dashes, the body must be JSON and at most 25 MB, the request must come from this machine with a localhost Host and Origin, and it writes only inside `private/runs/`. Everything else the server does is read-only.

Tests for the cutting rules, the prompt, answer parsing and the run loop (with the fake model):

```bash
node --test capture-test/tests/
```

(Node 22 reads a folder argument as a module path, so `tests/index.js` only imports the test files. `node --test 'capture-test/tests/*.test.mjs'` runs the same tests.)

## Verification so far

The listener logic was checked on the practice page, and the service worker was checked in Node with a stubbed `chrome` object. On the practice page, copy and cut were checked with simulated events, not real keyboard shortcuts.

Note test: the cutting rules, prompt building, answer parsing, episode bookkeeping, prompt trimming, the summary text (checked to hold no titles, text, hosts or sentences from the sample) and the run loop are covered by Node tests, the loop using the fake model. The page was viewed outside the extension with the fake model: a sample run, marking by click and by key, marking while a run is going (focus and open lines stay put), Stop, both views, copy summary (its fallback box), light and dark, and widths of about 720 and 1100 pixels. With a stand-in for extension storage on the same page: the first run copying the log, a re-run reusing the copy after the log grew, the confirmations, a run reopened after the tab closed mid-run, Take a fresh copy, Delete test data, and Clear removing the copy and results while a run was going (the run stops and does not write them back). The dev runner was checked in the built-in browser on the sample log saved as a file: with the fake model, autorun finished and saved a result with a prompt and raw answer for every burst; with the real `LanguageModel` (unavailable in that browser) it stopped before any call and set a FAILED title; a missing log file also gives a FAILED title. The save route, the storage stand-in and the previous-episode line have Node tests. Not checked: the page loaded as part of the extension with real `chrome.storage`, the panel's Note test button, Copy as JSON and Clear's second-click confirmation, and the background script re-attaching the listener to tabs that were already open.

The two-call step: covered by Node tests (places and the generic-address rule, the same-page shortcut, ranking, the highest-ranked yes, new episodes, failed questions, task descriptions at 1, 3 and 8 bursts, clone and create, the saved result, and Copy summary holding numbers only), and "one call" is checked against a snapshot of the one-call run from before the option. The page and the dev runner were checked in the built-in browser with the fake model. The two-call step has not been run on the real model.

Tab groups and subject-first answers: covered by Node tests (links, cutting, caps, compact lines, subject parsing, the saved result), and "every tab switch" with "episode first" is checked against a snapshot of the prompts, schema, cut and a fake run from before the options existed. The page was checked in the built-in browser with the fake model on a made-up four-tab log: the options, the "made with" line and its warning when the options change, subjects and tab counts on the cards, compact lines, and the runner saving with both option sets. Neither option has been run on the real model yet.

The real model: a single call has run in Chrome 158 on a localhost page (the model was available, the session reports `contextWindow` 9216, the answer schema was accepted, and the call took 1.3 s). Two full runs on a 13-minute real session (18 bursts), with "every tab switch" and "episode first", gave valid JSON for every burst at about 1.7 s per call. They showed bursts split too finely when work spans several tabs, and side trips filed under the one open episode, which is what the two options are meant to fix.

## Files

- `extension/manifest.json`: extension manifest (Manifest V3)
- `extension/content.js`: page listener, added to every page and frame
- `extension/sw.js`: service worker; adds tab events, stores the log (last 2000 lines), handles Pause and Clear
- `extension/panel.html`, `panel.css`, `panel.js`: side panel
- `extension/note.html`, `note.css`, `note.js`: the Note test page
- `extension/bursts.js`: cuts the log into bursts
- `extension/note-prompt.js`: what the model is shown and how its answer is read
- `extension/note-model.js`: the one-call step and the run loop
- `extension/note-two.js`: the two-call step: prompts, places, ranking, sessions, task descriptions
- `extension/note-session.js`: what all model calls share: options, availability check, input measuring, call observers
- `extension/note-run.js`: episodes, marks and the summary text
- `extension/sample-log.js`: the made-up sample log, with the task of each line
- `extension/note-dev.js`: fake model for development, loaded only outside the extension with `?fake=1`
- `tests/bursts.test.mjs`, `tests/groups.test.mjs`, `tests/two.test.mjs`, `tests/transit.test.mjs`, `tests/dev.test.mjs`: Node tests for the Note test, tab groups and subject answers, the two-call step (and its transit pages), and the dev runner (`tests/index.js` lets `node --test capture-test/tests/` find them)
- `tests/fixtures/before-options.json`, `tests/make-snapshot.mjs`: a snapshot of the prompt, schema, cut and fake run from before the cutting and answer options, which the tests compare "every tab switch" and "episode first" against
- `tests/fixtures/before-note-option.json`, `tests/make-snapshot-2.mjs`: the same for the one-call step with tab groups and subject first, from before the note-step option
- `dev/run.html`, `dev/run.js`: dev runner for the real model on a saved log
- `dev/storage-stand-in.js`: in-memory stand-in for extension storage, used by the dev runner
- `dev/save-route.mjs`: the server's one write route, for saving dev runner results
- `dev/own-tabs.js`, `dev/result-file.js`: the runner's own-tab filter and the shape of a saved result
- `private/`: your saved logs and run results (not for sharing)
- `practice/index.html`: practice page
- `serve.mjs`: local server for the practice page and the dev runner
