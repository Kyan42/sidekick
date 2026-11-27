# Core and panel contract

The extension has three running parts. This file is the agreement between them; change it before changing either side.

- **Service worker** (`sw.js`): records the event log (as Capture test does), keeps the hidden page alive, opens the side panel.
- **Core** (the hidden "offscreen" page): the only place that calls the model and the only owner of memory. It cuts the log into bursts, runs the Note step, stores episodes, and runs the agent loop.
- **Panel** (the side panel): user interface only. It never calls the model for inference and never reads memory storage. It talks to the core with the messages below.

All messages use `chrome.runtime.sendMessage`. Every message has `to` (`'core'`, `'panel'` or `'sw'`) and `type`. A receiver ignores messages addressed to someone else.

## Panel → core (request, with a reply)

| type | fields | reply |
|---|---|---|
| `get-state` | | `State` |
| `list-episodes` | optional `hidden` (boolean) | `EpisodeSummary[]`, most recently active first: the person's own tasks only (hidden tasks are left out). With `hidden: true`, the hidden tasks only (the panel's Hidden tab), including tasks the person removed (`user: true`) |
| `add-task` | `title`, optional `desc` | `{ ok, id }`. Adds a task the person named, with no notes yet. `ok: false`, `id: null` when the title is empty. A live task with the same title (ignoring case) is returned as it is; a removed one comes back with its notes |
| `update-task` | `id`, optional `title`, optional `desc` | `{ ok }`: changes a user task's name or description |
| `remove-task` | `id` | `{ ok }`: takes a user task off the list. Its notes are kept, as a hidden task |
| `promote-task` | `id` | `{ ok }`: makes a hidden task one of the person's tasks, with its notes, pages and title (theirs to change from then on) |
| `detach-page` | `id` (a user task), `page` (one of its `EpisodeDetail.pages`) | `{ ok, id }`. "Not part of this": the notes made on that page move out of the task into a new hidden task (`id`), which owns the page from then on and is never suggested back. It answers after any burst being filed has finished |
| `suggestion-action` | `id` (a hidden task with a `suggest`), `action`: `'merge'` \| `'no'` | `{ ok }`. `'merge'` does a `merge-task` into the task it was suggested for; `'no'` drops the suggestion, and that hidden task is never suggested for, or asked about, that task again |
| `merge-task` | `id`, `into` | `{ ok }`: moves hidden task `id`'s notes, pages and history into user task `into`. The hidden task's id is gone for good, as after a look-back merge, and this cannot be undone. It answers after any burst being filed has finished |
| `get-episode` | `id` | `EpisodeDetail` or `null` |
| `ask` | `conversationId`, `requestId`, `text`, optional `episodeId` | `{ ok: true }` at once; progress arrives as `agent-step` messages: one `search` step from `code` naming the tasks looked at, then the `answer`. With `episodeId` the chat answers about that episode |
| `reply` | `conversationId`, `requestId`, `text` | `{ ok: true, ignored: true }`: nothing waits for a reply any more (kept so an older panel still works). When the chat needs to know which task is meant it asks in its answer, and the person's reply is a new `ask` |
| `cancel` | `conversationId` | `{ ok: true }` |
| `set-paused` | `paused` (boolean) | `State` |
| `clear-memory` | | `State` (deletes episodes, bursts, notes and the event log) |
| `recheck-model` | | `State` (the panel sends this after the user starts or finishes a model download) |
| `export-debug` | | `DebugExport` (for the developer: the raw log and the stored memory, saved by the panel as a file) |
| `nudge-action` | `id`, `action`: `'seen'` \| `'catch-up'` \| `'later'` \| `'mute'` | `State`. Ignored (still replies `State`) when `id` is not the waiting reminder |
| `set-nudge-options` | optional `enabled` (boolean), optional `awayMs` (number) | `State` |
| `research-action` | `episodeId`, `action`: `'send'` \| `'later'` \| `'never'`, optional `question` (with `'send'`: the person's edited question) | `State`. `'send'` replies at once; the result arrives through `state` and `get-episode`. `'send'` is also accepted on a `'failed'` record (try again). Ignored (still replies `State`) when that episode has neither |
| `research-action` (open questions) | `episodeId`, `action`: `'open-send'` \| `'open-later'` \| `'open-never'` | `State`. The person's answer to an offer of open questions (below): send them, hide the offer (the task keeps them, sendable from its page), or decline them |
| `set-research-options` | optional `enabled` (boolean), optional `auto` (boolean), optional `leaveMs` (number) | `State` |
| `get-research-log` | | `ResearchSent[]`, newest first: everything that was ever sent to the cloud |
| `set-focus` | `on` (boolean), optional `taskIds` (number[]) | `State`. Starts focus mode for those user tasks (all of the person's tasks when `taskIds` is absent), or ends it. Unchanged when none of the ids is a user task |
| `focus-action` | `id`, `action`: `'back'` \| `'part'` \| `'snooze'` \| `'end'`, with `'part'`: `taskId`; with `'back'`: optional `stay` (Esc: hide only) | `{ ok }`. The person's answer to the focus nudge with that id (sent by the nudge on the page, see below). `ok: false` when `id` is not the nudge showing |

## Core → panel (broadcast, no reply)

| type | fields |
|---|---|
| `state` | `state: State`, sent whenever any field changes |
| `note` | `note: NoteItem`, sent when a burst has been filed |
| `agent-step` | `conversationId`, `requestId`, `step: AgentStep` |

## Core → service worker (no reply)

| type | fields |
|---|---|
| `badge` | `text`: `''`, `'1'` or `'?'`. The service worker shows it on the toolbar button; `'1'` means a reminder is waiting, `'?'` a research offer (a reminder wins when both wait) |
| `mark` | `tabId`, `show`: `Mark` or `null`. The service worker draws the corner mark on that tab's page, or takes it away (see "The corner mark") |
| `focus-banner` | `tabId`, `show`: `FocusBanner` or `null`. The service worker puts the focus nudge on that tab's page (with `chrome.scripting`), or takes it away. The nudge's buttons send `focus-action` to the core themselves |
| `list-tabs` | Replies `{ tabs: [{ id, windowId, title, url, lastAccessed }] }`: every open tab, its address shortened as in the log. Asked before a focus nudge is shown |
| `go-tab` | `fromTabId`, `toTabId`. Brings `toTabId` and its window to the front, then closes `fromTabId`; replies `{ ok }`, and closes nothing when `toTabId` is gone |

## Shapes

```ts
type State = {
  model: { status: 'ready' | 'downloadable' | 'downloading' | 'unavailable' | 'checking'; detail?: string };
  capture: { paused: boolean; eventCount: number; lastEventT: number | null };
  memory: { episodeCount: number; burstCount: number; lastNote: NoteItem | null; suggestions: number }; // suggestions: hidden tasks waiting for a merge-or-no answer
  work: { busy: boolean; doing: 'note' | 'agent' | null; waiting: number }; // the model queue
  cloud: { configured: boolean }; // true when the extension was built with a Firebase config (firebase-config.json); nothing is sent without one
  research: {
    enabled: boolean;     // the user's switch: suggest research when a task is left; default true (suggesting sends nothing)
    auto: boolean;        // send without asking; default false
    leaveMs: number;      // how long after leaving a task before it is considered; default 1 minute
    offer: ResearchOffer | null; // the offer to show now (the newest one waiting), or null
    open: OpenOffer | null;      // open questions waiting for a say-so (the newest such task), or null
    running: number;      // cloud requests in flight
    counts: { offered: number; sent: number; later: number; never: number; failed: number };
  };
  nudge: Nudge | null;    // the reminder waiting to be shown, or null. In State so a panel opened later still gets it
  nudges: {
    enabled: boolean;     // the user's switch; default true
    awayMs: number;       // how long away from a task before coming back counts; default 20 minutes
    counts: { shown: number; caughtUp: number; later: number; muted: number; expired: number }; // kept locally
  };
  current: CurrentTask | null; // the one task the person is on, or worked on last; null when memory holds no task
  attention: { episodeId: number; t: number } | null; // "Open in Sidekick" was pressed on that task's card; cleared by `ack-attention`
  focus: {
    on: boolean;
    taskIds: number[];        // the user tasks in focus ([] when off)
    startedT: number | null;
    status: 'on' | 'off' | 'checking' | 'neutral' | 'away' | null; // where the page in front stands now; null when focus is off
    offSince: number | null;  // when the off-track stretch began, while status is 'off'
    snoozedUntil: number | null;
    nudge: { id: string; t: number; pageTitle: string } | null; // the nudge showing on a page now
  };
};

// The corner mark as the service worker draws it. Every string is shown as text.
type Mark = {
  id: string;              // what it is about; `mark-action` names it
  kind: 'task' | 'reminder' | 'answer' | 'offer' | 'idle'; // 'idle': a page that is no task of theirs
  dot: boolean;            // there is something to say
  faded: boolean;          // the quiet look, for 'idle'
  peek: string | null;     // one line to show beside the owl for a few seconds, this once
  card: {
    title: string;
    lines: { label: string; text: string }[];
    // A task's catch-up, kept short (the task's page in the panel has the rest): where they left off
    // (the latest note's subject, else the note) and when, the next step (pending: "Working out…"),
    // and how many questions were looked up, shown as a link that opens the panel like "open".
    catchUp?: { left: string; leftT: number | null; next: string; pending: boolean; answers: number } | null;
    note: string;
    actions: { label: string; action: string; primary?: boolean; panel?: boolean }[];
  };
};

// The focus nudge as the service worker shows it on the page. Every string is shown as text.
type FocusBanner = {
  id: string;
  pageTitle: string;
  tasks: { id: number; title: string }[]; // the focus tasks, at most 3
  more: number;            // how many more focus tasks there are
  canAttach: boolean;      // offer "Part of [task]" (not when the page belongs to another of the person's own tasks)
  snoozeMin: number;
  back: { taskId: number | null; title: string | null } | null; // where "Back to it" goes: an open tab of that focus task (null task: a tab judged part of one); null: it only hides
};

// The one task Home leads with. 'now': the page in front belongs to this task and the person is at
// Chrome (focused, not idle). Otherwise 'last': the task of the latest filed note. Standing episodes
// (Email, Calendar) are never the current task. Built by code; no model call.
type CurrentTask = {
  episodeId: number;
  title: string;
  state: 'now' | 'last';
  lastT: number | null;   // when its latest note's burst ended
  note: { t: number; subject: string; note: string } | null; // its latest note
  todayMs: number;        // how much of today its filed bursts cover (0 if none today)
};

// A reminder. Every field is built by code from memory; no model call decides or words one.
type Nudge = {
  id: string;
  kind: 'unfinished-return';  // the person came back to a task they left unfinished
  episodeId: number;
  episodeTitle: string;
  t: number;              // when it was raised
  lastT: number;          // when the person last worked on the task before coming back
  pageTitle: string;      // the page they came back to
  because: string;        // why it appeared, e.g. 'You opened "Q3 budget - Sheets" again.'
  lastNotes: string[];    // the task's latest notes, newest first, up to 3
  burstCount: number;
};

// An offer to look something up for a task the person just left. Built by code after ONE
// on-device model call picked the kind and the subject; nothing has been sent.
type ResearchOffer = {
  episodeId: number;
  episodeTitle: string;
  t: number;              // when it was offered
  kind: 'application' | 'organisation' | 'product' | 'topic';
  subject: string;        // the thing to look up; it appears in one of the task's page titles
  question: string;       // exactly what would be sent (a fixed question for the kind, with the subject filled in)
  search: boolean;        // whether a web search will be asked for
};

// What a task holds about research. In EpisodeDetail, and (state only) in EpisodeSummary.
type Research = {
  state: 'offered' | 'sending' | 'done' | 'failed' | 'declined'; // tasks never considered, or judged not worth it, have no Research at all
  kind: ResearchOffer['kind'];
  subject: string;
  question: string;       // what was offered, or what was actually sent (the person may have edited it)
  search: boolean;        // whether a web search will be (or was) asked for
  offeredT: number;
  sentT?: number;
  doneT?: number;
  error?: string;         // for 'failed': a short reason
  result?: {
    known: boolean;       // false: the cloud model did not recognise the subject (then items is empty)
    summary: string;
    items: { name: string; detail: string; status?: 'done' | 'started' | 'no_evidence' }[]; // at most 8; status only for 'application', from the on-device check against the task's notes, absent until checked
    deadline: string;     // '' when none was given
    caveats: string;
    searched: boolean;    // true: answered with a web search; false: from the cloud model's memory only
    sources: { title: string; uri: string }[]; // for searched results
    suggestionsHtml: string; // Google's "search suggestions" markup for searched results, '' otherwise
    model: string;        // the cloud model that answered
    ms: number;
  };
};

// Open questions: web searches the person made while doing a task, offered for a look-up.
type OpenOffer = {
  episodeId: number;
  episodeTitle: string;
  t: number;
  searches: string[];     // the person's own searches, as they typed them
  questions: string[];    // exactly what would be sent for each (a fixed sentence around the search)
};

// One open question of a task. In EpisodeDetail.openQuestions; declined ones are left out.
type OpenQuestion = {
  query: string;          // the search
  question: string;       // what is (or was) sent
  state: 'offered' | 'sending' | 'done' | 'failed';
  sentT: number | null;
  doneT: number | null;
  error: string | null;
  answer: { known: boolean; summary: string; items: { name: string; detail: string }[]; caveats: string; searched: boolean; sources: { title: string; uri: string }[]; model: string; ms: number } | null;
};

type ResearchSent = { t: number; episodeId: number; question: string; model: string; search: boolean; auto: boolean; ok: boolean };

type NoteItem = {
  t: number;              // when the burst ended
  episodeId: number;
  episodeTitle: string;
  subject: string;
  note: string;
  how: 'place' | 'link' | 'standing' | 'match' | 'new'; // how it was filed ('standing': only inbox or calendar pages, filed into the standing Email or Calendar episode). Show unknown values as nothing.
};

type EpisodeSummary = {
  id: number; title: string; about: string;
  user: boolean;          // a task the person added: `title` and `desc` are theirs, never rewritten by the model (`about` still is)
  hidden: boolean;        // not one of the person's tasks. False in `list-episodes` unless it was asked for the hidden ones; `get-episode` answers for a hidden id
  desc: string;           // the person's own description of a user task, '' when none
  suggest: { into: number; t: number | null } | null; // on a hidden task: the model thinks it is part of user task `into`. Only a suggestion; see `suggestion-action`
  firstT: number; lastT: number; burstCount: number;
  sites: string[];        // up to 4 hosts
  active: boolean;        // had activity in the last 30 minutes
  submittedT: number | null; // when a form was last submitted in this task, if one was seen
  finished: boolean;      // a form was submitted and nothing was typed or pasted in the task after it. false also means "unknown"
  research: Research['state'] | null; // null: nothing offered for this task
};

type EpisodeDetail = EpisodeSummary & {
  pages: string[];        // page titles, most used first, up to 8
  fields: string[];       // names of fields typed into, up to 8
  notes: NoteItem[];      // oldest first
  researchDetail: Research | null;
  openQuestions: OpenQuestion[]; // [] when the task has none
  catchUp: { state: 'working' | 'ready' | 'none'; next: string }; // the catch-up's next step (see "Catch me up")
};

type AgentStep = {
  kind: 'search' | 'open' | 'ask' | 'answer' | 'handoff' | 'error';
  text: string;           // what to show: the search words, the episode title, the question, the answer, what would be sent, or the error
  detail?: string;        // for search: what was found; for open: the episode's about text
  episodeId?: number;     // for open, and for answer/handoff when they are about one episode
  source: 'on_device' | 'code'; // which part produced this step
  ms: number;
  final: boolean;         // true for answer, handoff and error; true for ask means "waiting for a reply"
  options?: string[];     // for ask: up to 3 short replies the user can pick (the titles of the episodes it found); free text is always allowed
};

type DebugExport = {
  exportedAt: number;
  extensionVersion: string | null;
  state: State;
  events: object[];       // the whole event log the core holds, as recorded
  meta: object;           // the pipeline's stored meta record
  episodes: object[];     // full stored episodes (not EpisodeSummary)
  bursts: object[];       // full stored burst entries, in filing order (each has `page`: the title of the page its last activity was on, '' for bursts stored before 2026-11-24; a burst that caused a look-back merge has `merged: [{ from, into, word, signal: 'site' }]`, the site name only)
  stats: { lateLinesMissed: number; failed: number; retries: number };
  waiting: { settled: boolean; startT: number; endT: number; eventCount: number } | null; // the next burst not yet filed
  nudge: { enabled: boolean; awayMs: number; muted: number[]; counts: object }; // the reminder settings, muted episode ids and counts
  research: { enabled: boolean; auto: boolean; leaveMs: number; counts: object; records: object; sent: ResearchSent[] }; // research settings, each task's record (by episode id) and the log of what was sent
};
```

## Rules both sides rely on

- **Focus mode** (`focus.js`). The person turns it on for some of their tasks. Whether the page in front is on track is decided without waiting for filing:
  - A new tab, a search results page, or a page not known yet is neutral: it neither starts nor ends an off-track stretch.
  - A page that is an identifying place of episodes (hidden ones included) is on track when all its owners are focus tasks, off track when none is.
  - Any other page is asked about once the person has stayed on it 4 seconds: ONE on-device call (user priority) sees the focus tasks' titles, descriptions and "about" texts and the page's title and site, and answers yes or no. Nothing is filed. The answer is kept for the session; a failed call is tried again after 30 seconds and never causes a nudge. During an off-track stretch, an unknown page on a site already seen off counts as off for now and is still asked about; a yes ends the stretch.
  - After 15 seconds off track (counted from arriving on the page), the nudge is shown on that page. At most one nudge every 3 minutes unless the person got back on track in between; it follows the person to the next off-track page and is put back after a reload. An on-track page, leaving Chrome or pausing capture ends the stretch and takes the nudge away. Going idle does not (watching a video is idle).
  - The nudge covers the whole page: it dims and blurs it, with the owl, "Little detour?" and the focus tasks in the middle. `'back'` hides the nudge; when an open tab shows a page of a focus task (the task worked on last first, its tab used last; failing that, a page the model said is part of one), "Back to [task]" also brings that tab to the front and closes the detour's tab (`go-tab`). Esc only hides it. `'part'` marks the page as part of that focus task for the session (checked before ownership, so a later filing cannot flip it back) and merges the hidden task that owns the page, now or once it exists, into that task. `'snooze'` stops nudges for 10 minutes. `'end'` ends focus.
  - Focus ends when its last task is removed or memory is cleared, and stays on across a restart of the core. Reminders and research offers are unchanged by it.
- **The corner mark** (`mark.js`): Sidekick's presence on the page itself, so nothing depends on the side panel being open. The core sends `mark` to the service worker, which draws a small owl in the corner of the page in front with `chrome.scripting` (or takes it away). It escalates in steps, and only the first three happen without the person:
  - **Mark.** Always there, on every page Chrome lets extensions into, with two looks: in full colour on a page that belongs to exactly one of the person's tasks, faded (`faded: true`, kind `'idle'`) on any other page. The faded owl's card names the task they were last on and where they left off.
  - **Dot.** There is one message to deliver. One at a time, in this order: a return reminder (`State.nudge`), an answer that came back for one of their searches and has not been seen, an offer of open questions (`State.research.open`). While the focus nudge is showing the mark carries no message. A message shows on whatever page is in front.
  - **Peek.** One line beside the owl for 5 seconds, once per message, on a page that is known. At most one unprompted peek every 10 minutes; a return reminder is not held back (it has its own rate limit).
  - **Card.** Only when the person clicks the owl. Built by code from memory, with no model call: where they left off (the latest note), a next step when a looked-up checklist has an item not done, and what was found for their searches. An answer's card has "Got it"; an offer's has "Send to Gemini" and "Not now"; a reminder's has "Dismiss". "Open in Sidekick" opens the side panel (the service worker's `open-panel`, asked for inside the click).
  - The mark's buttons send `mark-action` (`id`, `action`: `'opened'` \| `'open'` \| `'dismiss'` \| `'seen'` \| `'send'` \| `'later'`) to the core, which answers `{ ok }` (`false` when `id` is not the mark showing). `'opened'` on a reminder counts as seeing it; `'dismiss'` is the reminder's "not now"; `'seen'` marks the task's answers seen; `'send'` and `'later'` are the offer's. `set-mark` (`enabled`) turns the mark off or on and replies `State`; `State.mark` is `{ enabled }`. It is taken away when the person leaves Chrome, capture is paused, or it is off; pages Chrome does not let extensions into get none.
- **The person's tasks.** Sidekick does not create visible tasks. The person adds them (`add-task`: a title of up to 80 characters and an optional description of up to 300), and each burst is filed into one of them or into a hidden task. Hidden tasks are filed and joined exactly like any other episode (by page, by link, by the model's yes/no question) (the panel calls them **detours**) but are never listed with the person's tasks, counted in `memory.episodeCount`, announced with `note`, reminded about, researched, or answered from by the chat. The panel shows them only under All tasks, in a separate Detours tab (`list-episodes` with `hidden: true`), where they can be read but not asked about. How filing uses the list (all in `note-two.js`):
  - When code cannot place a burst by page or link, the model is asked about the user tasks the burst has something in common with (at most 8), then the ranked hidden tasks. Something in common means a shared page, a followed link, or a distinctive word (four letters or more, not a general site's name) shared between the burst and the task's name, description or summary; a single word counts when it is from the person's own name or description, and so does the name of the site the burst is on when their name or description mentions it ("Post on X"). Having been the previous burst's task is not enough. With nothing in common the model is not asked, and the burst goes to a hidden task. A user task that says yes wins and nothing more is asked.
  - The description goes with the title into the yes/no question. The writer of `about` is given neither: it describes only what the task's notes show, so a misfiled burst shows up as a summary that does not fit the name.
  - The person can place and remove pages themselves: `detach-page` takes a page's notes out of a task, and the corner mark's faded card offers "Part of [task]" (`mark-action` with `part:<task id>`), which makes the page in front one of that task's own and merges a hidden task that owned it.
  - A stored burst that asked the model keeps `asked`: each task asked about, its score, the reasons it was a candidate, and the answer.
  - Email and Calendar are not tasks of their own. A burst on inbox or calendar pages only is asked against the user tasks; with no yes it goes to the hidden standing Email or Calendar episode. When one does match a user task, neither the page nor its tab carries that task on, so a later inbox check is asked afresh.
  - When a hidden task's description is rewritten (at 3, 8, 16, … bursts), and once after the list of user tasks changes, it is asked against the user tasks. A yes (asked twice) is only a suggestion: the hidden task gets `suggest`, `State.memory.suggestions` counts those waiting, and the person answers with `suggestion-action`. Nothing is merged by the model. While a suggestion waits nothing more is asked for that hidden task, and a task the person said no to is never asked about again for it. A merge the person makes gives the usual look-back rules for reminders and research. A user task is never merged away. Each stored burst that ran this check keeps `checks` (the question, the hidden task's title and summary at the time, and the answers) for the debug export.
  - `State.current` is the user task in front, or the one worked on last; while the person is on a hidden task it is that last one with `state: 'last'`, and `null` when no user task has a note yet.

- Only the core calls the model. One call runs at a time; a user's request goes ahead of background notes.
- The chat makes two on-device model calls for a message. The first sees the message, the conversation and a timeline of recent tasks (titles, times, status; no notes) and says what to read: up to two tasks to open, and what to look for by words, time and status. Code checks and runs that plan (falling back to its own choice when the plan is empty or finds nothing: the reminder's episode; the page in front when the message says "this"; the task the conversation was last about; a keyword search). The second call writes the answer in plain words from up to three tasks, including any research held on them. The `search` step has `source: 'on_device'` when the model's plan was used and `'code'` on a fallback. A reminder's `episodeId` skips the planning call. It may suggest a next step when asked, worded as a suggestion. `AgentStep.kind` is `search` (from `code`), `answer` or `error`; `open`, `ask` and `handoff` are no longer sent. `answer.episodeId` is the main task it answered from.
- A `conversationId` lasts for one conversation: the panel keeps it until the user starts a new conversation, and the core uses the last three exchanges on it, and the task it was last about, as context for a follow-up. A `requestId` is new for every `ask`; the core echoes it on every `agent-step` for that request, and a `reply` carries the `requestId` of the request it answers. The panel ignores steps whose `requestId` is not the current one.
- `ask` steps wait for a `reply` with the same `conversationId`. A new `ask` on the same `conversationId` cancels a pending one. `cancel` sends no confirming step: the panel marks the request stopped itself.
- `ask`, `reply` and `cancel` are answered at once, before any model work, so the panel can tell a delivered message from a core that is not there yet.
- Look-back merge: after a burst is filed into a non-standing episode, any other non-standing episode with at most 3 bursts, last active at most 15 minutes before that burst ended, whose site name (the domain label, 4+ letters, not a general site such as google or github, shared by no third episode) the burst typed or pasted as a whole word, is merged into it by code (no model call). The merged episode's id disappears from the episode list for good (it is never reused), its stored burst entries name the absorbing episode, a reminder waiting for it is dropped without counting and a mute on it is dropped. Its pages become side pages of the task: listed as its pages, but never used to file a later burst by page or to raise a reminder.
- `EpisodeDetail.notes` holds every note of the episode, uncapped. `burstCount` counts filed bursts, one note each.
- A `note` broadcast means the episode list changed; the panel refetches it.
- For the model download the panel uses the same options as the core: English text in, English text out.
- `handoff` never sends anything anywhere in this version (the only thing that reaches the cloud is a research question, see below). Its `text` is what would be sent to the cloud model, shown so the user can see it.
- The panel may call `LanguageModel.availability()` and, only on the user's click, `LanguageModel.create()` to start the model download (a download needs a click in a visible page). It then sends `recheck-model`. It makes no other model calls.
- `export-debug` is a developer tool. Its reply is a structured-clone-safe copy (no Maps, Sets or getters) and holds what the user did in Chrome; the panel only saves it to a local file on the user's click and never sends it anywhere.
- Reminders (`Nudge`) are decided by plain code from the event log and memory. The model is never asked whether to remind. A reminder is raised only when all of these hold:
  - the front tab of the focused window shows a page that exactly one episode owns (pages shared by several episodes, inbox, calendar and file-list pages never raise one);
  - that episode is not a standing one (Email, Calendar), is not muted, is not `finished`, and has had real work put into it (see `nudge.js` for the named thresholds);
  - the person was away from that episode's pages for at least `awayMs`, measured from the later of its last filed burst and the last time they were really on one of its pages (in front for a few seconds, or acting on it). Landing on a tab for a moment, as happens when another tab is closed, does not count as being there;
  - they have stayed on the page a few seconds, reminders are enabled, capture is not paused, no other reminder is waiting, and none was raised in the last 10 minutes (or in the last `awayMs`, when that is shorter).
- At most one reminder waits at a time. It is dropped (counted as `expired`) when the front tab has been off that episode's pages for a couple of seconds, or after 5 minutes. `counts.shown` goes up when a reminder is raised, whether or not the panel was open. Switching reminders off drops a waiting one without counting it. `awayMs` is kept between 30 seconds and 24 hours. `Nudge.lastT` is the moment the away time was measured from. `'later'` drops it until the next time the person comes back after being away; `'mute'` never reminds about that episode again; `'catch-up'` drops it, and the panel then sends an `ask` with that `episodeId`; `'seen'` only clears the toolbar badge.
- The panel cannot open itself. While a reminder waits the core sends `badge` `'1'` to the service worker, and `''` when it is seen, acted on or dropped.
- Questions about a time window ("this morning", "yesterday", "the last 2 hours", "this week") or about unfinished work ("unfinished", "loose ends", "still need to") are listed by plain code from memory: a `search` step with `source: 'code'`, and for a pure listing question the `answer` too has `source: 'code'` (with no model call; one `episodeId` when exactly one task is listed). Unfinished means not `finished`, not a standing episode, and real work by `nudge.js`'s thresholds. The model is only involved when the question also names a topic ("the shed plan this morning"): it then starts from the code's list as if it had searched.
- Background research. When the person leaves a task, the core may offer to look something up for it with a cloud model:
  - **When.** The front tab was really on one of the task's pages (as for reminders) and has now been off that task's pages for `leaveMs`. The task must not be a standing one, not `finished`, not offered before (a task judged not worth it is asked about again only if its title has changed since, at most three times in all), and research must be enabled and capture not paused. Leaving Chrome altogether counts as leaving.
  - **Deciding.** ONE on-device model call (background priority, after notes) sees the task's title, description and page titles, never its notes or typed text, and answers whether research would help, which kind (`application`: something being applied to; `organisation`: a company, school or group; `product`: a product or tool being considered; `topic`: something being learned), and the subject. Code then requires: research wanted, a known kind, and a subject of 2 to 80 characters that appears (ignoring case) in one of the task's page titles or its title; the subject is not a general tool or site ("Google Calendar"); for `application`, some title shows a sign of applying. People are never a subject: a name that looks like a person's and appears only on social-profile pages is refused by code, and otherwise one more small on-device call asks whether the subject is a person's name (no offer if it says yes, or fails). Anything else means no offer. While `auto` is on, the subject must appear in a page title: the task's own title does not count, since it is written from notes and nobody reads the question first.
  - **The question** is a fixed sentence per kind with the subject filled in, written by code (see `research.js`). With `'send'` the panel may pass the person's edited `question`: the core sends it only if it still contains the subject, is at most 300 characters and holds no email address, phone number or link; otherwise the reply's `State` is unchanged and nothing is sent.
  - **Sending.** Nothing is sent unless the person chose `'send'` or `auto` is on. Exactly one thing leaves the device: the question (inside fixed instructions about searching and the reply's format). Never notes, page titles other than the subject, typed text, or anything about the person. Every send is appended to the log (`get-research-log`), which is kept until memory is cleared. With no Firebase config (`cloud.configured` false) nothing can be sent and `'send'` leaves the offer as it is.
  - **Searching.** The request asks for a web search when the project allows it. With a search it goes in two steps: the first searches and answers in plain words, the second (no search) turns that answer into the brief; the second holds only the question and the cloud's own first answer. `searched` is true only when the search step came back with sources: the cloud model decides for itself whether to search. If the search is refused (the no-cost plan), the same question is asked once more without it. Whenever `searched` is false the panel must say the answer is from the model's memory and may be out of date.
  - **After the answer.** For `application`, the core ticks each item against the task's notes by plain code, from the notes' wording (see `tickItem` in `research.js`): handed in, uploaded or submitted is `done`; written, filled in or saved is `started`; only read or listed is `no_evidence`. No model call. The other kinds have no statuses.
  - **`'later'`** hides the offer (the task keeps it: `state: 'offered'`, and the panel can still send from the task's page in Memory); **`'never'`** declines it for that task.
  - `research.offer` is the newest offer that is still `'offered'` and was not hidden with `'later'`; the core sends `badge` `'?'` while one waits and no reminder does. The panel never opens itself and research never interrupts: results are shown on the task (Memory) and on the reminder card when the person comes back.
  - A look-back merge moves the research record of the episode that disappears to the one that absorbed it, unless that one has its own (then it is dropped). `clear-memory` deletes all records and the log.
- Open questions (`research.js`), for "catch me up":
  - **What.** While doing a task the person searched the web. A search is a question in their own words. Code lists a task's searches from the titles of its search result pages (Google, Bing, DuckDuckGo, Brave, Yahoo); a search holding an email address, a link or a phone number is never listed. Each search is considered once.
  - **When.** The task has been left for `leaveMs` (as for research), research is enabled, and it has searches not considered yet. A finished task counts too. A research offer for the same leave is decided first.
  - **Picking.** ONE on-device call (background priority) sees the task's title and description and the searches, and picks at most two that are real questions for the task. It only picks: code writes the question, a fixed sentence around the search word for word.
  - **Sending.** Nothing is sent unless the person chose `'open-send'`, having been shown each search. `auto` ("send without asking") does not apply to open questions. Exactly the question leaves the device, and every send is appended to the same log (`get-research-log`). The answer is kept on the task (`EpisodeDetail.openQuestions`).
  - **Catch me up** is one thing shown at two sizes, with three sections each marked by who produced it (the chip symbol for the device, the cloud symbol for Gemini): where the person left off (the latest note, by code), a next step, and what was looked up for the task. The short form is the corner mark's card (`Mark.card.catchUp`): one quiet line for where they left off (the latest note's subject, kept on the episode as `lastSubject`, and how long ago), the next step as the main line, and "N answers looked up" as a link into the panel, with no answer text. The full form is the task's page in the panel, with the box for follow-up questions underneath. The next step is ONE on-device call per task (`catchup.js`, user priority), made when the card or the page is first opened and kept until the task gets another note: `EpisodeDetail.catchUp` is `{ state: 'working' | 'ready' | 'none', next }`, and the card shows the same line (or "Working out a next step…"). "Open in Sidekick" on the card sets `State.attention` (`{ episodeId, t }`); the panel opens that task's page and sends `ack-attention`, which clears it. A reminder's "Catch me up" in the panel opens the same page. Nothing is generated a second time. The chat's main-task block still lists each open question with its answer for follow-ups. A look-back or manual merge carries a task's open questions to the absorbing task.
- `Research.result.suggestionsHtml` is markup from Google that its terms require showing with searched results. It is untrusted: the panel shows it only inside a sandboxed frame (`<iframe sandbox>` with no permissions, via `srcdoc`), never in its own document. `sources` are shown as links that open in a new tab (`rel="noopener noreferrer"`).
- Times are millisecond timestamps. Text from pages and from the models (on-device and cloud) is untrusted: the panel shows it as text, never as HTML, with the one exception above.
