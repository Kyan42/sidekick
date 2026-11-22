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
| `list-episodes` | | `EpisodeSummary[]`, most recently active first |
| `get-episode` | `id` | `EpisodeDetail` or `null` |
| `ask` | `conversationId`, `requestId`, `text` | `{ ok: true }` at once; progress arrives as `agent-step` messages |
| `reply` | `conversationId`, `requestId`, `text` | `{ ok: true }` at once; answers a pending `ask` step (`{ ok: true, ignored: true }` when nothing is waiting) |
| `cancel` | `conversationId` | `{ ok: true }` |
| `set-paused` | `paused` (boolean) | `State` |
| `clear-memory` | | `State` (deletes episodes, bursts, notes and the event log) |
| `recheck-model` | | `State` (the panel sends this after the user starts or finishes a model download) |

## Core → panel (broadcast, no reply)

| type | fields |
|---|---|
| `state` | `state: State`, sent whenever any field changes |
| `note` | `note: NoteItem`, sent when a burst has been filed |
| `agent-step` | `conversationId`, `requestId`, `step: AgentStep` |

## Shapes

```ts
type State = {
  model: { status: 'ready' | 'downloadable' | 'downloading' | 'unavailable' | 'checking'; detail?: string };
  capture: { paused: boolean; eventCount: number; lastEventT: number | null };
  memory: { episodeCount: number; burstCount: number; lastNote: NoteItem | null };
  work: { busy: boolean; doing: 'note' | 'agent' | null; waiting: number }; // the model queue
  cloud: { configured: boolean }; // always false in this version
};

type NoteItem = {
  t: number;              // when the burst ended
  episodeId: number;
  episodeTitle: string;
  subject: string;
  note: string;
  how: 'place' | 'link' | 'match' | 'new'; // how it was filed
};

type EpisodeSummary = {
  id: number; title: string; about: string;
  firstT: number; lastT: number; burstCount: number;
  sites: string[];        // up to 4 hosts
  active: boolean;        // had activity in the last 30 minutes
};

type EpisodeDetail = EpisodeSummary & {
  pages: string[];        // page titles, most used first, up to 8
  fields: string[];       // names of fields typed into, up to 8
  notes: NoteItem[];      // oldest first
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
```

## Rules both sides rely on

- Only the core calls the model. One call runs at a time; a user's request goes ahead of background notes.
- A `conversationId` lasts for one conversation: the panel keeps it until the user starts a new conversation, and the core uses the last two exchanges on it as context for a follow-up. A `requestId` is new for every `ask`; the core echoes it on every `agent-step` for that request, and a `reply` carries the `requestId` of the request it answers. The panel ignores steps whose `requestId` is not the current one.
- `ask` steps wait for a `reply` with the same `conversationId`. A new `ask` on the same `conversationId` cancels a pending one. `cancel` sends no confirming step: the panel marks the request stopped itself.
- `ask`, `reply` and `cancel` are answered at once, before any model work, so the panel can tell a delivered message from a core that is not there yet.
- `EpisodeDetail.notes` holds every note of the episode, uncapped. `burstCount` counts filed bursts, one note each.
- A `note` broadcast means the episode list changed; the panel refetches it.
- For the model download the panel uses the same options as the core: English text in, English text out.
- `handoff` never sends anything anywhere in this version. Its `text` is what would be sent to the cloud model, shown so the user can see it.
- The panel may call `LanguageModel.availability()` and, only on the user's click, `LanguageModel.create()` to start the model download (a download needs a click in a visible page). It then sends `recheck-model`. It makes no other model calls.
- Times are millisecond timestamps. Text from pages and from the model is untrusted: the panel shows it as text, never as HTML.
