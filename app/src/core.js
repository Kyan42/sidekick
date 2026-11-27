// The core: runs in the hidden (offscreen) page. The only place that calls the
// model and the only owner of memory. Implements every message in
// CONTRACT.md. createCore() has no chrome or Firebase dependency, so tests
// drive it with a fake; boot() at the bottom wires the real pieces in the
// extension.

import { createModel, languageModelAdapter, chromeAvailability } from './model.js';
import { createPipeline, pageTitles, TICK_MS } from './pipeline.js';
import { isUserTask } from '../../capture-test/extension/note-two.js';
import { createAgent, docsFromEpisodes, chatTaskText } from './agent.js';
import { createIdbStore } from './store.js';
import { createNudgeEngine } from './nudge.js';
import { createResearchEngine } from './research.js';
import { createFocusEngine } from './focus.js';
import { createMarkEngine } from './mark.js';
import { createCatchUp } from './catchup.js';

const RECHECK_MS = 30_000; // how often to look at the model again while it is not ready
export const NUDGE_TICK_MS = 1_000; // how often the reminder engine checks a dwell or an expiry (pure code, cheap)
const NUDGE_KEY = 'nudge'; // the reminder settings and counts, in the store's kv
const MARK_KEY = 'mark'; // the corner mark: whether it is on
const FOCUS_KEY = 'focus'; // focus mode: whether it is on, for which tasks, since when
const RESEARCH_KEY = 'research'; // research settings, records, what was considered and the sent log, in the store's kv

/**
 * createCore({ generate, availability, store, send, clock, cloud })
 *   send(msg) -> Promise: chrome.runtime.sendMessage (broadcasts to the panel and requests to the service worker)
 *   cloud({ question, search }) -> Promise: the research cloud call (cloud-gen.js, or fake.js's createFakeCloud);
 *     null or absent means not configured, and nothing can be sent
 *   showHidden: true shows every episode, not only the tasks the person added (for the developer, and for tests of what is downstream of filing)
 */
export function createCore({ generate, availability = chromeAvailability, store, send, clock = () => Date.now(), cloud = null, showHidden = false }) {
  let paused = false;
  let started = false;
  let lastStateKey = null;
  let lastCheck = 0;
  const early = []; // events that arrive before start() has loaded the log
  let lastBadge = null;
  let saving = Promise.resolve();

  const post = (msg) => {
    try {
      return Promise.resolve(send(msg)).catch(() => undefined);
    } catch {
      return Promise.resolve(undefined);
    }
  };

  // The person's own tasks are the only ones shown, reminded about, researched or answered from.
  // Everything else is filed into hidden tasks (see note-two.js), which only the debug export shows.
  const shown = (ep) => !!ep && (showHidden || isUserTask(ep));
  const shownEpisodes = () => pipeline.episodes().filter(shown);

  // Call times are measured in real time, whatever clock the pipeline uses.
  const model = createModel({ generate, availability, onChange: () => pushState() });
  const LM = languageModelAdapter(model);
  const pipeline = createPipeline({
    LM,
    store,
    clock,
    isPaused: () => paused,
    onNote: (note) => {
      if (shown(pipeline.episodes().find((x) => x.id === note.episodeId))) post({ to: 'panel', type: 'note', note });
    },
    onChange: () => pushState(),
    onMerge: (m) => {
      nudges.merged(m, clock()); // a reminder or mute on the merged-away episode goes
      research.merged(m); // and its research record
    },
  });
  const nudges = createNudgeEngine({
    episodes: shownEpisodes,
    joinPlaces: (ep) => pipeline.joinPlaces(ep),
    isPaused: () => paused,
    onChange: () => {
      syncBadge();
      pushState();
    },
    onPersist: (settings) => {
      // One write at a time, in order; a failed write is not fatal (the counts are local and best effort).
      saving = saving.then(() => store.setKv?.(NUDGE_KEY, settings)).catch((e) => console.warn('sidekick: saving reminder settings failed', e));
    },
  });
  // Background research: leave detection reads the reminder engine's presence, so the two agree on where the person is.
  const research = createResearchEngine({
    episodes: shownEpisodes,
    joinPlaces: (ep) => pipeline.joinPlaces(ep),
    presence: () => nudges.presence(),
    docFor: (ep) => ({ title: ep.title ?? '', about: ep.about ?? '', pages: pageTitles(ep, 8) }),
    notesFor: (id) => pipeline.filed().filter((b) => b.ok && b.episodeId === id).map((b) => b.note ?? ''),
    ask: (req) => model.ask(req),
    // A decide call starts only when the model is ready and idle: it never waits ahead of notes, and a model that is not ready is not asked every second.
    modelIdle: () => {
      const w = model.work();
      return model.raw() === 'available' && !w.busy && w.waiting === 0;
    },
    cloud: typeof cloud === 'function' ? cloud : null,
    isPaused: () => paused,
    clock,
    onChange: () => {
      syncBadge();
      pushState();
    },
    onPersist: (saved) => {
      saving = saving.then(() => store.setKv?.(RESEARCH_KEY, saved)).catch((e) => console.warn('sidekick: saving research failed', e));
    },
  });

  // Focus mode reads every episode (a page a hidden task owns is a known detour) and the same presence as reminders.
  const focus = createFocusEngine({
    episodes: () => pipeline.episodes(),
    joinPlaces: (ep) => pipeline.joinPlaces(ep),
    presence: () => nudges.presence(),
    ask: (req) => model.ask(req),
    isPaused: () => paused,
    clock,
    onChange: () => pushState(),
    onPersist: (saved) => {
      saving = saving.then(() => store.setKv?.(FOCUS_KEY, saved)).catch((e) => console.warn('sidekick: saving focus failed', e));
    },
    // The nudge is shown on the page itself: the service worker puts it there (and takes it away).
    onBanner: ({ tabId, show }) => void showBanner(tabId, show),
    merge: (from, into) => void pipeline.mergeTask(from, into).catch(() => {}),
  });

  // The nudge's "Back to it" closes the page it is on and switches to an open tab of a focus
  // task. Which tab is decided when the nudge is shown, so its button can name the task.
  let back = null; // { id, from, to }: the nudge showing, its tab, and the tab to go back to
  let bannerSeq = 0;
  async function showBanner(tabId, show) {
    const seq = ++bannerSeq;
    if (!show) return post({ to: 'sw', type: 'focus-banner', tabId, show: null });
    const r = await post({ to: 'sw', type: 'list-tabs' });
    if (seq !== bannerSeq || focus.view().nudge?.id !== show.id) return; // taken away or moved on meanwhile
    const target = focus.backTarget(Array.isArray(r?.tabs) ? r.tabs : [], tabId);
    back = target ? { id: show.id, from: tabId, to: target.tabId } : null;
    return post({ to: 'sw', type: 'focus-banner', tabId, show: { ...show, back: target ? { taskId: target.taskId, title: target.title } : null } }); // title null: a tab judged part of a focus task, no task named
  }

  // A catch-up's next step: one on-device call per task, shared by the owl's card and the task's page.
  const catchUp = createCatchUp({
    ask: (req) => model.ask(req),
    textFor: (id) => {
      const d = docsFromEpisodes(shownEpisodes(), pipeline.filed()).find((x) => x.id === id);
      return d && (d.notes?.length || d.recent?.length) ? chatTaskText({ ...d, research: research.detail(id), open: research.openDetail(id) }) : null;
    },
    stampOf: (id) => pipeline.episodes().find((x) => x.id === id)?.bursts?.length ?? -1,
    onChange: () => {
      mark.tick(clock());
      pushState();
    },
  });
  let attention = null; // { episodeId, t }: "Open in Sidekick" was pressed on that task's card

  // The corner mark: the owl on the page in front, with a dot, a one-line peek and a card (mark.js).
  // Everything on its card is built here by code from memory; it makes no model call.
  const mark = createMarkEngine({
    presence: () => nudges.presence(),
    episodes: () => pipeline.episodes(),
    joinPlaces: (ep) => pipeline.joinPlaces(ep),
    nudge: () => nudges.nudge(),
    answers: () => research.openUnseen().filter((a) => shown(pipeline.episodes().find((x) => x.id === a.episodeId))),
    offer: () => research.openOffer(),
    taskInfo: (id) => {
      const ep = pipeline.episodes().find((x) => x.id === id);
      if (!ep) return null;
      const r = research.detail(id);
      // A next step code can vouch for: the first thing on a looked-up checklist that is not done.
      const todo = r?.state === 'done' && r.kind === 'application' ? (r.result?.items || []).find((it) => it?.status && it.status !== 'done') : null;
      const cu = catchUp.get(id);
      return {
        title: ep.title ?? '',
        lastNote: ep.lastNote ?? '',
        lastSubject: ep.lastSubject ?? '',
        lastT: Number.isFinite(ep.lastT) ? ep.lastT : null,
        // The model's one line once it is there; until then, an unfinished checklist item if a look-up gave one.
        next: cu?.next || (todo ? `${todo.name}${todo.status === 'started' ? ' (started)' : ''}` : ''),
        nextState: cu?.state ?? 'none',
        answers: research.openDetail(id).filter((q) => q.state === 'done' && q.answer).map((q) => ({ query: q.query, summary: q.answer.summary ?? '' })),
      };
    },
    lastTask: () => currentTask()?.episodeId ?? null,
    tasks: () => pipeline.summaries().filter((s) => !s.hidden).map((s) => ({ id: s.id, title: s.title })),
    prepare: (taskId) => catchUp.ensure(taskId),
    openTask: (taskId) => {
      attention = { episodeId: taskId, t: clock() };
      catchUp.ensure(taskId);
      pushState();
    },
    claim: (taskId, page) => void pipeline.claimPage(taskId, page).then(() => (mark.tick(clock()), pushState())).catch(() => {}),
    busy: () => !!focus.view().nudge, // the focus nudge has the page
    quiet: () => focus.view().on, // a focus session: the dot may show, nothing peeks
    isPaused: () => paused,
    clock,
    onMark: ({ tabId, show }) => post({ to: 'sw', type: 'mark', tabId, show }),
    nudgeAction: (id, action) => nudges.action(id, action, clock()),
    seenAnswers: (id) => research.openSeen(id),
    offerAction: (id, action) => research.openAction(id, action),
  });

  /** The toolbar badge, sent to the service worker only when it changes. */
  function syncBadge() {
    if (!started) return;
    // A waiting reminder wins (even one already seen, whose badge is ''); else '?' while a research offer waits.
    const text = nudges.nudge() ? nudges.badge() : research.badge();
    if (text === lastBadge) return;
    lastBadge = text;
    post({ to: 'sw', type: 'badge', text });
  }

  const agent = createAgent({
    ask: model.ask,
    clock,
    // The model plans what to read (one extra call), then answers. Chosen on the chat eval
    // (dev/evals/chat-cases.mjs, 2026-11-25): 28 of 28 against 27 for code gathering with a
    // timeline and 22 for a free tool loop, at about 5 s an answer instead of 3.
    plan: 'model',
    // Each doc also carries `research`: the research engine's public record for that episode (the contract's Research), or null.
    memory: () => docsFromEpisodes(shownEpisodes(), pipeline.filed()).map((d) => ({ ...d, research: research.detail(d.id), open: research.openDetail(d.id) })),
    front: () => pipeline.front(),
    emit: (conversationId, step, requestId) => post({ to: 'panel', type: 'agent-step', conversationId, requestId, step }),
  });

  function state() {
    const events = pipeline.events();
    return {
      model: model.status(),
      capture: { paused, eventCount: events.length, lastEventT: events.length ? events[events.length - 1].t : null },
      memory: { episodeCount: shownEpisodes().length, burstCount: pipeline.burstCount(shown), lastNote: pipeline.lastNote(shown), suggestions: pipeline.suggestions().length },
      work: model.work(),
      cloud: { configured: research.configured() },
      research: research.view(),
      nudge: nudges.nudge(),
      nudges: nudges.view(),
      current: currentTask(),
      focus: focus.view(),
      mark: { enabled: mark.enabled() },
      attention, // the task the panel should open on (the owl's "Open in Sidekick"), with when it was asked
    };
  }

  /**
   * The one task the person is on (CONTRACT.md, State.current): the task of the page in front
   * while they are at Chrome ('now'), otherwise the task they worked on last ('last'). Standing
   * episodes (Email, Calendar) are not tasks. With it: its latest note and how long its notes
   * covered today.
   */
  function currentTask() {
    const eps = pipeline.episodes();
    const filed = pipeline.filed();
    const task = (id) => {
      const ep = id == null ? null : eps.find((x) => x.id === id);
      return ep && !ep.standing && shown(ep) ? ep : null;
    };
    let ep = null;
    let state = 'last';
    const front = pipeline.front();
    if (front?.episodeId != null && nudges.presence().focused) {
      ep = task(front.episodeId);
      if (ep) state = 'now';
    }
    if (!ep) {
      for (let i = filed.length - 1; i >= 0 && !ep; i--) if (filed[i].ok) ep = task(filed[i].episodeId);
    }
    if (!ep) return null;
    const bursts = filed.filter((b) => b.ok && b.episodeId === ep.id);
    const last = bursts[bursts.length - 1];
    const day = new Date(clock());
    day.setHours(0, 0, 0, 0);
    const dayStart = day.getTime();
    let todayMs = 0;
    for (const b of bursts) if (b.endT > dayStart) todayMs += Math.max(0, b.endT - Math.max(b.startT ?? b.endT, dayStart));
    return {
      episodeId: ep.id,
      title: ep.title ?? '',
      state,
      lastT: last ? last.endT : (ep.lastT ?? null),
      note: last ? { t: last.endT, subject: last.subject ?? '', note: last.note ?? '' } : null,
      todayMs,
    };
  }

  /** Everything for the developer's debug file: the raw log and the stored memory, as plain data. */
  function exportDebug() {
    let extensionVersion = null;
    try {
      extensionVersion = globalThis.chrome?.runtime?.getManifest?.().version ?? null;
    } catch {
      extensionVersion = null;
    }
    const next = pipeline.nextBurst();
    const b = next ? next.burst || next.waiting : null;
    const { stats } = pipeline;
    const data = {
      exportedAt: clock(),
      extensionVersion,
      state: state(),
      events: pipeline.events(),
      meta: pipeline.meta(),
      episodes: pipeline.episodes(),
      bursts: pipeline.filed(),
      stats: { lateLinesMissed: stats.lateLinesMissed, failed: stats.failed, retries: stats.retries },
      waiting: b ? { settled: !!next.burst, startT: b.startT ?? null, endT: b.endT ?? null, eventCount: b.events.length } : null,
      nudge: nudges.settings(), // the reminder settings and counts as saved: { enabled, awayMs, muted, counts }
      research: research.debug(), // { enabled, auto, leaveMs, counts, records, sent }
    };
    // A copy, so the reply never shares objects with live memory.
    return structuredClone(data);
  }

  function pushState() {
    if (!started) return;
    const s = state();
    const key = JSON.stringify(s);
    if (key === lastStateKey) return;
    lastStateKey = key;
    post({ to: 'panel', type: 'state', state: s });
  }

  async function checkModel() {
    lastCheck = clock();
    await model.check();
  }

  async function start() {
    const p = await post({ to: 'sw', type: 'get-paused' });
    paused = !!p?.paused;
    try {
      const saved = await store.getKv?.(NUDGE_KEY);
      if (saved) nudges.load(saved);
    } catch (e) {
      console.warn('sidekick: loading reminder settings failed', e);
    }
    try {
      const saved = await store.getKv?.(RESEARCH_KEY);
      if (saved) research.load(saved);
    } catch (e) {
      console.warn('sidekick: loading research failed', e);
    }
    try {
      const saved = await store.getKv?.(MARK_KEY);
      if (saved && typeof saved.enabled === 'boolean') mark.setEnabled(saved.enabled, clock());
    } catch (e) {
      console.warn('sidekick: loading the mark setting failed', e);
    }
    try {
      const saved = await store.getKv?.(FOCUS_KEY);
      if (saved) focus.load(saved);
    } catch (e) {
      console.warn('sidekick: loading focus failed', e);
    }
    const r = await post({ to: 'sw', type: 'get-events' });
    await pipeline.start(Array.isArray(r?.events) ? r.events : []);
    nudges.rebuild(pipeline.events()); // what was in front and when each page was last seen
    for (const e of early.splice(0)) if (pipeline.addEvent(e)) nudges.event(e);
    started = true;
    syncBadge(); // a badge left from before the core restarted is cleared
    await checkModel();
    pushState();
    pipeline.tick();
  }

  /** The reminder engine's own check, between events (a dwell or an expiry). */
  function nudgeTick() {
    if (!started) return;
    nudges.tick(clock());
    research.tick(clock()); // leaving a task (pure code; a decide call only when one qualifies)
    focus.tick(clock()); // on or off track (pure code; a peek call only for a page nothing is known about)
    mark.tick(clock()); // the owl on the page in front (pure code)
  }

  /** Summaries and details with the task's research (decorated here; the filing code does not know about it). */
  const withResearch = (x) => (x ? { ...x, research: research.stateOf(x.id) } : x);
  const detailWithResearch = (d) => (d ? { ...withResearch(d), researchDetail: research.detail(d.id), openQuestions: research.openDetail(d.id), catchUp: catchUp.get(d.id) ?? { state: 'none', next: '' } } : null);

  /** The timer: file what has settled, and look at the model again now and then while it is not ready. */
  async function tick() {
    if (!started) return;
    nudges.tick(clock());
    research.tick(clock());
    if (model.raw() !== 'available' && clock() - lastCheck >= RECHECK_MS) await checkModel();
    await pipeline.tick();
  }

  /** Handles one message addressed to the core. Returns a promise of the reply, or undefined for messages it does not answer. */
  function handle(msg) {
    if (!msg || msg.to !== 'core') return undefined;
    switch (msg.type) {
      case 'event':
        if (!started) early.push(msg.event);
        else if (pipeline.addEvent(msg.event)) {
          nudges.event(msg.event);
          research.tick(clock());
          focus.tick(clock());
          mark.tick(clock());
          pipeline.tick();
          pushState(); // the task in front (State.current) follows tab switches and focus; unchanged state is not re-sent
        }
        return Promise.resolve({ ok: true });
      case 'get-state':
        return Promise.resolve(state());
      case 'list-episodes':
        // `hidden: true` asks for the hidden tasks instead (the panel's Hidden tab): never mixed with the person's own.
        if (msg.hidden === true) return Promise.resolve(pipeline.summaries().filter((s) => s.hidden).map(withResearch));
        return Promise.resolve(pipeline.summaries().filter((s) => showHidden || !s.hidden).map(withResearch));
      case 'add-task':
        return (async () => {
          const id = await pipeline.addTask({ title: msg.title, desc: msg.desc });
          pushState();
          return { ok: id != null, id };
        })();
      case 'update-task':
        return (async () => {
          const ok = await pipeline.updateTask(msg.id, { ...(typeof msg.title === 'string' ? { title: msg.title } : {}), ...(typeof msg.desc === 'string' ? { desc: msg.desc } : {}) });
          pushState();
          return { ok };
        })();
      case 'promote-task':
        return (async () => {
          const ok = await pipeline.promoteTask(msg.id);
          pushState();
          return { ok };
        })();
      case 'merge-task':
        return (async () => {
          const ok = await pipeline.mergeTask(msg.id, msg.into);
          pushState();
          return { ok };
        })();
      case 'detach-page':
        // "Not part of this" on a task's page: that page's notes move out to a detour.
        return (async () => {
          const id = await pipeline.detachPage(msg.id, msg.page);
          pushState();
          return { ok: id != null, id };
        })();
      case 'suggestion-action':
        // 'merge': the hidden task goes into the task it was suggested for. 'no': it is never suggested for that task again.
        return (async () => {
          const ep = pipeline.suggestions().find((e) => e.id === Number(msg.id));
          const ok = !ep ? false : msg.action === 'merge' ? await pipeline.mergeTask(ep.id, ep.suggest.into) : msg.action === 'no' ? await pipeline.declineSuggestion(ep.id) : false;
          pushState();
          return { ok };
        })();
      case 'remove-task':
        return (async () => {
          const ok = await pipeline.removeTask(msg.id);
          nudges.tick(clock()); // a reminder waiting for it has nothing to point at any more
          focus.tick(clock()); // and it leaves the focus set
          pushState();
          return { ok };
        })();
      case 'get-episode':
        research.openSeen(msg.id); // its page shows the answers to its open questions: they have been seen
        if (shown(pipeline.episodes().find((x) => x.id === Number(msg.id)))) catchUp.ensure(Number(msg.id)); // and its next step, worked out once
        return Promise.resolve(detailWithResearch(pipeline.detail(msg.id)));
      case 'export-debug':
        return Promise.resolve().then(exportDebug);
      case 'ask': {
        // Answered at once; the agent starts after the reply has gone out.
        const id = String(msg.conversationId ?? '');
        const text = String(msg.text ?? '');
        const requestId = msg.requestId ?? null;
        const episodeId = msg.episodeId == null || msg.episodeId === '' ? null : Number(msg.episodeId);
        const opts = Number.isFinite(episodeId) ? { episodeId } : {};
        if (Number.isFinite(episodeId)) research.openSeen(episodeId); // asked about this task (catch me up): its answers are in the reply
        setTimeout(() => agent.start(id, text, requestId, opts), 0);
        return Promise.resolve({ ok: true });
      }
      case 'reply': {
        const id = String(msg.conversationId ?? '');
        if (!agent.waiting(id)) return Promise.resolve({ ok: true, ignored: true });
        const text = String(msg.text ?? '');
        setTimeout(() => agent.reply(id, text), 0); // the next model call starts after the reply has gone out
        return Promise.resolve({ ok: true });
      }
      case 'cancel':
        agent.cancel(String(msg.conversationId ?? ''));
        return Promise.resolve({ ok: true });
      case 'set-paused':
        return (async () => {
          const want = !!msg.paused;
          const r = await post({ to: 'sw', type: 'set-paused', paused: want });
          paused = typeof r?.paused === 'boolean' ? r.paused : want;
          pushState();
          if (!paused) pipeline.tick();
          return state();
        })();
      case 'clear-memory':
        return (async () => {
          await pipeline.clear();
          await post({ to: 'sw', type: 'clear-events' });
          early.length = 0;
          nudges.clear(clock()); // muted episodes and counts go; enabled and awayMs are written back
          focus.clear(); // its tasks are gone
          mark.clear();
          catchUp.clear();
          attention = null;
          research.clear(); // records, the sent log and counts go; enabled, auto and leaveMs are written back
          pushState();
          return state();
        })();
      case 'nudge-action':
        nudges.action(String(msg.id ?? ''), String(msg.action ?? ''), clock());
        return Promise.resolve(state());
      case 'set-nudge-options':
        nudges.setOptions(
          {
            ...(typeof msg.enabled === 'boolean' ? { enabled: msg.enabled } : {}),
            ...(typeof msg.awayMs === 'number' && Number.isFinite(msg.awayMs) ? { awayMs: msg.awayMs } : {}),
          },
          clock(),
        );
        return Promise.resolve(state());
      case 'research-action': {
        const opts = msg.action === 'send' && typeof msg.question === 'string' ? { question: msg.question } : {};
        // 'open-send' | 'open-later' | 'open-never': the offer of open questions (the task's own searches)
        if (String(msg.action ?? '').startsWith('open-')) research.openAction(msg.episodeId, String(msg.action).slice(5));
        else research.action(msg.episodeId, String(msg.action ?? ''), opts); // 'send' starts the request and replies at once
        return Promise.resolve(state());
      }
      case 'set-research-options':
        research.setOptions({
          ...(typeof msg.enabled === 'boolean' ? { enabled: msg.enabled } : {}),
          ...(typeof msg.auto === 'boolean' ? { auto: msg.auto } : {}),
          ...(typeof msg.leaveMs === 'number' && Number.isFinite(msg.leaveMs) ? { leaveMs: msg.leaveMs } : {}),
        });
        return Promise.resolve(state());
      case 'set-focus':
        focus.set({ on: !!msg.on, ...(Array.isArray(msg.taskIds) ? { taskIds: msg.taskIds } : {}) }, clock());
        return Promise.resolve(state());
      case 'ack-attention':
        // The panel has opened on the task it was pointed at.
        attention = null;
        pushState();
        return Promise.resolve({ ok: true });
      case 'mark-action':
        // What the person did on the corner mark (sent by the mark on the page itself).
        return Promise.resolve({ ok: mark.action(String(msg.id ?? ''), String(msg.action ?? ''), clock()) });
      case 'set-mark':
        mark.setEnabled(!!msg.enabled, clock());
        saving = saving.then(() => store.setKv?.(MARK_KEY, { enabled: mark.enabled() })).catch((e) => console.warn('sidekick: saving the mark setting failed', e));
        return Promise.resolve(state());
      case 'focus-action': {
        const id = String(msg.id ?? '');
        const act = String(msg.action ?? '');
        const go = act === 'back' && !msg.stay && back?.id === id ? back : null; // stay: Esc, which only hides
        const ok = focus.action(id, act, { taskId: msg.taskId }, clock());
        if (!ok) return Promise.resolve({ ok });
        back = null;
        // Back to it: the detour's tab closes and the task's tab comes to the front.
        return (go ? post({ to: 'sw', type: 'go-tab', fromTabId: go.from, toTabId: go.to }) : Promise.resolve()).then(() => ({ ok }));
      }
      case 'get-research-log':
        return Promise.resolve(research.log());
      case 'recheck-model':
        return (async () => {
          await checkModel();
          pushState();
          pipeline.tick();
          return state();
        })();
      default:
        return undefined;
    }
  }

  return { start, handle, tick, nudgeTick, state, model, pipeline, agent, nudges, research, focus, mark, saved: () => saving };
}

// ---------- in the extension ----------

async function boot() {
  const { createFirebaseGenerate } = await import('./firebase-gen.js');
  const { createCloudResearch } = await import('./cloud-gen.js');
  let cloud = null;
  try {
    cloud = await createCloudResearch(); // null without a packaged firebase-config.json: nothing can be sent
  } catch (e) {
    console.warn('sidekick: the cloud config could not be loaded', e);
  }
  const core = createCore({
    cloud,
    generate: createFirebaseGenerate(),
    availability: chromeAvailability,
    store: createIdbStore(),
    send: (msg) => chrome.runtime.sendMessage(msg),
  });
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.to !== 'core') return false;
    const reply = core.handle(msg);
    if (!reply) return false;
    reply.then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  });
  await core.start();
  setInterval(() => core.tick().catch((e) => console.warn('sidekick: tick failed', e)), TICK_MS);
  setInterval(() => {
    try {
      core.nudgeTick();
    } catch (e) {
      console.warn('sidekick: reminder check failed', e);
    }
  }, NUDGE_TICK_MS);
}

if (typeof document !== 'undefined' && globalThis.chrome?.runtime?.id) {
  boot().catch((e) => console.error('sidekick: the core did not start', e));
}
