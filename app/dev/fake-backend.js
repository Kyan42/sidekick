// Fake core for previewing the side panel without the extension.
// Stands in for chrome.runtime.sendMessage / onMessage and LanguageModel, and
// implements every message in app/CONTRACT.md with scripted data. It sends
// exactly the contract's shapes and nothing extra.
//
// Loaded as a classic script before panel.js. Scenario from ?scenario=<name>,
// theme from ?theme=light|dark. Controls on window.fakeBackend.
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const scenarioName = params.get('scenario') || 'normal';
  if (params.get('theme') === 'light' || params.get('theme') === 'dark') {
    document.documentElement.dataset.theme = params.get('theme');
  }

  const NOW = Date.now();
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const jitter = (ms) => Math.round(ms * (0.85 + Math.random() * 0.3));

  /* ------------------------------------------------------------------ */
  /* Data                                                               */
  /* ------------------------------------------------------------------ */

  // [id, title, about, firstAgo, lastAgo, sites, pages, fields, notes[[subject, note, how]]]
  const BASE = [
    {
      id: 1,
      title: 'Applying to a founders’ programme',
      about: 'Filling in the written application for a founders’ programme: answers about the product, the team and why now. The video question and the equity section are not done yet.',
      first: 3 * DAY + 2 * HOUR,
      last: 25 * MIN,
      sites: ['apply.foundersprogramme.org', 'docs.google.com', 'mail.google.com', 'loom.com'],
      pages: ['Application – Founders Programme 2027', 'Written answers draft – Google Docs', 'FAQ – Founders Programme', 'Inbox (3) – Gmail', 'Record a video – Loom'],
      fields: ['What are you building?', 'Why now?', 'Company name', 'Team members', 'Video link'],
      notes: [
        ['Founders programme application', 'Opened the 2027 application form and read the list of questions.', 'new'],
        ['Programme FAQ', 'Read the FAQ section on equity terms and who can apply.', 'link'],
        ['Written answers draft', 'Drafted the answer to “What are you building?” in a Google Doc.', 'match'],
        ['Application form', 'Pasted the product answer into the form and trimmed it to the word limit.', 'place'],
        ['Why now answer', 'Wrote two paragraphs for “Why now?” about the new on-device models.', 'place'],
        ['Team section', 'Started the team section and added a co-founder’s name.', 'place'],
        ['Video question', 'Opened the video question and the guidance on how long it should be.', 'place'],
        ['Recording tool', 'Opened Loom to record the one-minute video but did not record yet.', 'link'],
      ],
    },
    {
      id: 3,
      title: 'Choosing a new sofa',
      about: 'Comparing two three-seat sofas on fabric, depth and delivery time; leaning towards the grey one but checking whether it fits through the door.',
      first: 2 * HOUR,
      last: 6 * MIN,
      sites: ['ikea.com', 'made.com', 'reddit.com'],
      pages: ['KIVIK 3-seat sofa – IKEA', 'Jago three seater – MADE', 'r/malelivingspace – which sofa?', 'Delivery options – MADE'],
      fields: ['Postcode', 'Search'],
      notes: [
        ['Three-seat sofas', 'Searched for three-seat sofas under £900 and opened two product pages.', 'new'],
        ['Sofa fabric', 'Compared the fabric options and cleaning advice on both pages.', 'place'],
        ['Sofa reviews', 'Read a Reddit thread comparing the two sofas.', 'match'],
        ['Delivery dates', 'Entered a postcode to check delivery dates for the grey sofa.', 'place'],
        ['Compared two sofas', 'Measured the doorway against the depth of the grey sofa.', 'place'],
      ],
    },
    {
      id: 2,
      title: 'Operating systems homework',
      about: 'Problem set 4 on page replacement and scheduling: worked through the LRU and clock questions using the lecture slides. Question 5 on multilevel feedback queues is half done.',
      first: 1 * DAY + 3 * HOUR,
      last: 2 * HOUR,
      sites: ['canvas.university.edu', 'cs.university.edu', 'stackoverflow.com'],
      pages: ['Problem Set 4 – Canvas', 'Lecture 11: Page replacement (slides)', 'Lecture 12: Scheduling (slides)', 'How does the clock algorithm work? – Stack Overflow'],
      fields: ['Answer box, question 3', 'Answer box, question 5'],
      notes: [
        ['Problem set 4', 'Opened problem set 4 and downloaded the starter file.', 'new'],
        ['Page replacement', 'Worked through the LRU question using lecture 11.', 'match'],
        ['Clock algorithm', 'Read a Stack Overflow answer on the clock algorithm.', 'link'],
        ['Question 3', 'Typed the answer to question 3 into the submission box.', 'place'],
        ['Scheduling question', 'Started question 5 on multilevel feedback queues.', 'match'],
      ],
    },
    {
      id: 4,
      title: 'Deploying the portfolio site on Vercel',
      about: 'Setting up the personal portfolio on Vercel: connected the repository, fixed a build error in the image loader, and pointed the custom domain at it.',
      first: 1 * DAY + 6 * HOUR,
      last: 1 * DAY + 2 * HOUR,
      sites: ['vercel.com', 'github.com', 'namecheap.com'],
      pages: ['New project – Vercel', 'portfolio – GitHub', 'Build logs – Vercel', 'Advanced DNS – Namecheap'],
      fields: ['Project name', 'Build command', 'Domain'],
      notes: [
        ['Vercel project', 'Imported the portfolio repository into a new Vercel project.', 'new'],
        ['Build error', 'Read the build log: the image loader failed on an old config option.', 'place'],
        ['Image loader fix', 'Edited next.config on GitHub and pushed the fix.', 'match'],
        ['Custom domain', 'Added the custom domain and copied the DNS records to Namecheap.', 'link'],
      ],
    },
    {
      id: 5,
      title: 'Hosting the side project on Manifest',
      about: 'Trying Manifest for the side project’s backend: wrote the schema file and compared the free tier limits with Supabase.',
      first: 2 * DAY + 5 * HOUR,
      last: 2 * DAY + 3 * HOUR,
      sites: ['manifest.build', 'supabase.com', 'github.com'],
      pages: ['Quick start – Manifest', 'Pricing – Supabase', 'backend.yml – GitHub'],
      fields: ['Entity name'],
      notes: [
        ['Manifest quick start', 'Followed the Manifest quick start and created a backend.yml.', 'new'],
        ['Free tier limits', 'Compared the Manifest and Supabase free tiers.', 'match'],
        ['Schema file', 'Added two entities to the schema file.', 'place'],
      ],
    },
    {
      id: 6,
      title: 'Booking train tickets to Edinburgh',
      about: 'Looking at trains for the 12th, comparing a 07:30 direct with a cheaper one changing at York. Not booked yet.',
      first: 4 * DAY + 1 * HOUR,
      last: 4 * DAY,
      sites: ['lner.co.uk', 'thetrainline.com'],
      pages: ['Journey results – LNER', 'Cheapest fares – Trainline'],
      fields: ['From', 'To', 'Date'],
      notes: [
        ['Trains to Edinburgh', 'Searched trains to Edinburgh on the 12th.', 'new'],
        ['Fare comparison', 'Compared the 07:30 direct with a cheaper train changing at York.', 'place'],
      ],
    },
  ];

  const LONG = 'Lorem-free filler is not used here; these notes are long on purpose so wrapping can be checked at narrow widths.';
  const BIG_EXTRA = [
    {
      id: 7,
      title: 'Comparing three-bedroom rental flats near the river for the move in January, including commute times and deposit rules',
      about: 'Shortlisting three-bedroom flats within twenty minutes of the station: compared rent, deposit caps, whether bills are included and how long the commute is at 8 am. Two viewings requested, one still waiting for the agent to reply about the parking space and whether pets are allowed.',
      first: 5 * DAY,
      last: 50 * MIN,
      sites: ['rightmove.co.uk', 'zoopla.co.uk', 'openrent.co.uk', 'maps.google.com'],
      pages: ['3 bed flat to rent, Riverside Quarter – Rightmove', 'Commute times – Google Maps', 'Deposit protection explained – Shelter', 'Messages – OpenRent'],
      fields: ['Max price', 'Bedrooms', 'Message to agent', 'Move-in date'],
      notes: [
        ['Rental search', 'Set up a search for three-bedroom flats under £2,100 a month within a mile of the river and saved it so new listings arrive by email. ' + LONG, 'new'],
        ['Commute check', 'Checked the 8 am commute from four listings in Google Maps; two were over thirty minutes and were dropped from the shortlist.', 'link'],
        ['Deposit rules', 'Read about the five-week deposit cap and which protection schemes landlords have to use.', 'match'],
        ['Viewing request', 'Messaged the agent for the Riverside Quarter flat asking for a Saturday viewing, whether pets are allowed and if the parking space is included in the rent.', 'place'],
      ],
    },
    {
      id: 8,
      title: 'Reading about the history of typefaces used on European railway signage and why they changed after the 1960s',
      about: 'A long reading session that started from one article about railway signs and went through several essays on the design of station typefaces.',
      first: 6 * DAY,
      last: 6 * DAY - 3 * HOUR,
      sites: ['typographica.org', 'en.wikipedia.org', 'designobserver.com'],
      pages: ['Rail Alphabet – Wikipedia', 'The signs that guide us – Design Observer'],
      fields: [],
      notes: [
        ['Railway typefaces', 'Read the Wikipedia article on Rail Alphabet and followed links to two essays about signage design in the 1960s.', 'new'],
        ['Signage essay', 'Read a long essay on how station signs changed after the 1960s, highlighting a paragraph about legibility tests at speed.', 'link'],
      ],
    },
    {
      id: 9,
      title: 'Expense report for the November conference trip',
      about: 'Collecting receipts for the conference trip: train, hotel and two dinners entered; the taxi receipt is missing.',
      first: 3 * DAY,
      last: 3 * DAY - 40 * MIN,
      sites: ['expenses.example.com', 'mail.google.com'],
      pages: ['New claim – Expenses', 'Receipts – Gmail search'],
      fields: ['Amount', 'Category', 'Description', 'Date'],
      notes: [
        ['Expense claim', 'Started a new claim for the November conference and entered the train fare.', 'new'],
        ['Receipts', 'Searched Gmail for hotel and dinner receipts and attached three of them.', 'match'],
      ],
    },
    {
      id: 10,
      title: 'Researching noise-cancelling headphones under £300 with good microphones for calls',
      about: 'Read three reviews and a comparison table; the microphone quality on calls is the deciding point.',
      first: 1 * DAY,
      last: 23 * HOUR,
      sites: ['rtings.com', 'whathifi.com', 'amazon.co.uk', 'reddit.com'],
      pages: ['Best noise cancelling headphones – RTINGS', 'Microphone tests – RTINGS'],
      fields: ['Search'],
      notes: [
        ['Headphone reviews', 'Compared three pairs of headphones on the RTINGS table, sorting by microphone score.', 'new'],
      ],
    },
    {
      id: 11,
      title: 'Grant application budget spreadsheet',
      about: 'Working on the file budget_v7_FINAL_really_final_with_overheads_and_indirect_costs_2026-11.xlsx and checking the overhead rate against the funder’s guidance.',
      first: 7 * HOUR,
      last: 5 * HOUR,
      sites: ['sharepoint.example.com', 'funder.example.org'],
      pages: ['budget_v7_FINAL_really_final_with_overheads_and_indirect_costs_2026-11.xlsx', 'Eligible costs guidance – Funder'],
      fields: ['Cell D14', 'https://sharepoint.example.com/sites/research/Shared%20Documents/grants/2026/budget_v7_FINAL.xlsx'],
      notes: [
        ['Budget overheads', 'Changed the overhead rate in budget_v7_FINAL_really_final_with_overheads_and_indirect_costs_2026-11.xlsx from 20% to 15% to match the funder’s cap.', 'new'],
        ['Eligible costs', 'Read the funder’s guidance on which indirect costs are eligible.', 'link'],
      ],
    },
    {
      id: 12,
      title: 'Learning Rust ownership and borrowing',
      about: 'Chapters 4 and 5 of the Rust book, plus the borrowing exercises.',
      first: 2 * DAY,
      last: 2 * DAY - 2 * HOUR,
      sites: ['doc.rust-lang.org', 'play.rust-lang.org'],
      pages: ['Understanding Ownership – The Rust Programming Language', 'Rust Playground'],
      fields: ['Playground editor'],
      notes: [
        ['Rust ownership', 'Read chapter 4 on ownership and ran the examples in the playground.', 'new'],
        ['Borrowing exercise', 'Fixed a borrow checker error in the exercise by cloning a string.', 'place'],
      ],
    },
  ];

  function materialise(defs) {
    return defs.map((d) => {
      const firstT = NOW - d.first;
      const lastT = NOW - d.last;
      const count = d.notes.length;
      const notes = d.notes.map(([subject, note, how], i) => ({
        t: count === 1 ? lastT : Math.round(firstT + ((lastT - firstT) * i) / (count - 1)),
        episodeId: d.id,
        episodeTitle: d.title,
        subject,
        note,
        how,
      }));
      return {
        id: d.id,
        title: d.title,
        about: d.about,
        firstT,
        lastT,
        burstCount: count,
        sites: d.sites.slice(0, 4),
        active: NOW - lastT < 30 * MIN,
        pages: d.pages.slice(0, 8),
        fields: d.fields.slice(0, 8),
        notes,
      };
    });
  }

  // Notes that arrive while the preview runs.
  const INCOMING = [
    { episodeId: 3, subject: 'Sofa dimensions', note: 'Checked the seat depth of the grey sofa against the hallway width.', how: 'place' },
    { episodeId: 1, subject: 'Video guidance', note: 'Read the tips on recording the one-minute application video.', how: 'link' },
    { episodeId: 99, subject: 'Birthday present for Sam', note: 'Searched for two-player board games and opened a review.', how: 'new' },
    { episodeId: 2, subject: 'Feedback queues', note: 'Reread the lecture slide on multilevel feedback queues.', how: 'match' },
    { episodeId: 3, subject: 'Sofa delivery', note: 'Compared delivery fees for the two sofas.', how: 'place' },
    { episodeId: 99, subject: 'Board game reviews', note: 'Compared two board games on playing time and price.', how: 'place' },
  ];

  /* ------------------------------------------------------------------ */
  /* Scenarios                                                          */
  /* ------------------------------------------------------------------ */

  const SCENARIOS = {
    normal: { label: 'Normal answer', request: 'Where did I leave off with the application?', noteEvery: 25_000 },
    followup: {
      label: 'Follow-up in one conversation',
      requests: ['Where did I leave off with the application?', 'What’s left to do on it?'],
    },
    ambiguous: { label: 'Ambiguous: asks a question', request: 'What did I decide about hosting?', force: 'ambiguous' },
    handoff: { label: 'Hand to the cloud', request: 'Draft a follow-up email to the programme team', force: 'handoff' },
    nothing: { label: 'Nothing found in memory', request: 'When is my dentist appointment?', force: 'nothing' },
    error: { label: 'Error step', request: 'Summarise what I did this morning', force: 'error' },
    slow: { label: 'Slow first answer (10 s)', request: 'Where did I leave off with the application?', slowFirst: true },
    notes: { label: 'Notes arriving (idle and busy)', request: 'What was I comparing earlier today?', noteEvery: 4500 },
    download: { label: 'Model: download → ready', model: 'downloadable' },
    checking: { label: 'Model: checking → ready', model: 'checking' },
    unavailable: {
      label: 'Model: unavailable',
      model: 'unavailable',
      detail: 'Chrome reports that this device isn’t eligible for the on-device model.',
    },
    paused: { label: 'Capture paused', paused: true },
    empty: { label: 'First run (empty memory)', empty: true, request: 'Where did I leave off yesterday?' },
    big: { label: 'Large memory (12 episodes)', big: true, request: 'Where was I with the rental flats?', force: 'big' },
    starting: { label: 'Core slow to start (7 s)', quietFor: 7000, request: 'Where did I leave off with the application?' },
  };
  const sc = SCENARIOS[scenarioName] || SCENARIOS.normal;

  let episodes = sc.empty ? [] : materialise(sc.big ? [...BASE, ...BIG_EXTRA] : BASE);
  const allNotes = () => episodes.flatMap((e) => e.notes).sort((a, b) => a.t - b.t);

  const state = {
    model: { status: sc.model || 'ready' },
    capture: { paused: !!sc.paused, eventCount: sc.empty ? 0 : sc.big ? 9120 : 3412, lastEventT: sc.empty ? null : NOW - 20_000 },
    memory: { episodeCount: 0, burstCount: 0, lastNote: null },
    work: { busy: false, doing: null, waiting: 0 },
    cloud: { configured: false },
  };
  if (sc.detail) state.model.detail = sc.detail;

  function syncMemory() {
    state.memory.episodeCount = episodes.length;
    state.memory.burstCount = episodes.reduce((n, e) => n + e.burstCount, 0);
    const notes = allNotes();
    state.memory.lastNote = notes.length ? clone(notes[notes.length - 1]) : null;
  }
  syncMemory();

  /* ------------------------------------------------------------------ */
  /* Messaging                                                          */
  /* ------------------------------------------------------------------ */

  const listeners = new Set();
  let quietUntil = sc.quietFor ? NOW + sc.quietFor : 0;
  const log = [];

  function broadcast(msg) {
    if (Date.now() < quietUntil) return;
    log.push({ dir: 'out', msg: clone(msg), t: Date.now() });
    setTimeout(() => {
      for (const fn of listeners) {
        try {
          fn(clone(msg), { id: 'fake-preview' }, () => {});
        } catch (e) {
          console.error(e);
        }
      }
    }, 0);
  }

  const emitState = () => broadcast({ to: 'panel', type: 'state', state: clone(state) });

  function summary(e) {
    const { pages, fields, notes, ...rest } = e;
    return clone({ ...rest, active: Date.now() - e.lastT < 30 * MIN });
  }

  async function handle(msg) {
    switch (msg.type) {
      case 'get-state':
        return clone(state);
      case 'list-episodes':
        return [...episodes].sort((a, b) => b.lastT - a.lastT).map(summary);
      case 'get-episode': {
        const e = episodes.find((x) => x.id === msg.id);
        if (!e) return null;
        return clone({ ...e, active: Date.now() - e.lastT < 30 * MIN });
      }
      case 'ask':
        startAgent(msg.conversationId, msg.requestId, String(msg.text || ''));
        return { ok: true };
      case 'reply': {
        const run = runs.get(msg.conversationId);
        if (!run || run.requestId !== msg.requestId || !run.onReply) return { ok: true, ignored: true };
        run.onReply(String(msg.text || ''));
        return { ok: true };
      }
      case 'cancel': {
        const run = runs.get(msg.conversationId);
        if (run) {
          run.cancelled = true;
          if (run.onCancel) run.onCancel();
        }
        return { ok: true };
      }
      case 'set-paused':
        state.capture.paused = !!msg.paused;
        emitState();
        return clone(state);
      case 'clear-memory':
        episodes = [];
        state.capture.eventCount = 0;
        state.capture.lastEventT = null;
        syncMemory();
        emitState();
        return clone(state);
      case 'recheck-model':
        await sleep(150);
        if (download.done) state.model = { status: 'ready' };
        else if (download.active) state.model = { status: 'downloading' };
        else if (state.model.status === 'unavailable' && unavailableChecks++ >= 1) state.model = { status: 'unavailable', detail: sc.detail };
        emitState();
        return clone(state);
      default:
        return undefined; // not ours
    }
  }
  let unavailableChecks = 0;

  const runtime = {
    id: 'fake-preview',
    sendMessage(msg, cb) {
      const p = (async () => {
        await sleep(30 + Math.random() * 80);
        if (Date.now() < quietUntil) throw new Error('Could not establish connection. Receiving end does not exist.');
        if (!msg || msg.to !== 'core') return undefined;
        log.push({ dir: 'in', msg: clone(msg), t: Date.now() });
        return clone(await handle(msg));
      })();
      if (typeof cb === 'function') p.then(cb, () => cb(undefined));
      return p;
    },
    onMessage: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
      hasListener: (fn) => listeners.has(fn),
    },
  };
  window.chrome = window.chrome || {};
  window.chrome.runtime = runtime;

  /* ------------------------------------------------------------------ */
  /* Model queue: one call at a time, a user's request before notes     */
  /* ------------------------------------------------------------------ */

  const jobs = [];
  let running = null;

  function enqueue(kind, fn) {
    return new Promise((resolve, reject) => {
      jobs.push({ kind, fn, resolve, reject });
      jobs.sort((a, b) => (a.kind === 'agent' ? 0 : 1) - (b.kind === 'agent' ? 0 : 1));
      setWork();
      pump();
    });
  }

  function setWork() {
    const next = { busy: !!running, doing: running ? running.kind : null, waiting: jobs.length };
    const w = state.work;
    if (w.busy !== next.busy || w.doing !== next.doing || w.waiting !== next.waiting) {
      state.work = next;
      emitState();
    }
  }

  async function pump() {
    if (running) return;
    const job = jobs.shift();
    if (!job) {
      setWork();
      return;
    }
    running = job;
    setWork();
    try {
      job.resolve(await job.fn());
    } catch (e) {
      job.reject(e);
    }
    running = null;
    setWork();
    pump();
  }

  /* ------------------------------------------------------------------ */
  /* Notes                                                              */
  /* ------------------------------------------------------------------ */

  let incomingIndex = 0;

  function fileNote() {
    if (state.capture.paused || state.model.status !== 'ready') return Promise.resolve();
    const next = INCOMING[incomingIndex++ % INCOMING.length];
    return enqueue('note', async () => {
      await sleep(jitter(1600));
      const t = Date.now();
      let ep = episodes.find((e) => e.id === next.episodeId);
      if (!ep) {
        ep = {
          id: next.episodeId,
          title: next.subject,
          about: next.note,
          firstT: t,
          lastT: t,
          burstCount: 0,
          sites: ['boardgamegeek.com'],
          active: true,
          pages: ['Best two-player games – BoardGameGeek'],
          fields: ['Search'],
          notes: [],
        };
        episodes.push(ep);
      }
      const note = { t, episodeId: ep.id, episodeTitle: ep.title, subject: next.subject, note: next.note, how: ep.notes.length ? next.how : 'new' };
      ep.notes.push(note);
      ep.lastT = t;
      ep.burstCount += 1;
      state.capture.eventCount += 7 + Math.floor(Math.random() * 20);
      state.capture.lastEventT = t;
      syncMemory();
      broadcast({ to: 'panel', type: 'note', note: clone(note) });
      emitState();
    });
  }

  if (sc.noteEvery) setInterval(fileNote, sc.noteEvery);

  /* ------------------------------------------------------------------ */
  /* Agent scripts                                                      */
  /* ------------------------------------------------------------------ */

  const runs = new Map(); // conversationId -> the running request
  const conversations = new Map(); // conversationId -> last two exchanges, as context for follow-ups
  let requestCount = 0;

  class Cancelled extends Error {}

  function startAgent(conversationId, requestId, text) {
    const old = runs.get(conversationId);
    if (old) {
      old.cancelled = true;
      if (old.onCancel) old.onCancel();
    }
    const run = { requestId, cancelled: false, onReply: null, onCancel: null, episodeId: null };
    runs.set(conversationId, run);
    const history = conversations.get(conversationId) || [];
    const ctx = { episodeId: history.length ? history[history.length - 1].episodeId : null };
    requestCount += 1;
    const first = requestCount === 1;

    const api = {
      async step(s, delay) {
        let d = jitter(delay);
        if (s.source === 'on_device') {
          if (sc.slowFirst && first && !api.slowUsed) {
            api.slowUsed = true;
            d = 10_000;
          }
          await enqueue('agent', () => sleep(d));
        } else {
          await sleep(d);
        }
        if (run.cancelled) throw new Cancelled();
        // Code steps are fast; the delay here only paces the preview.
        const step = { kind: s.kind, text: s.text, source: s.source, ms: s.source === 'on_device' ? d : Math.round(d / 20), final: !!s.final };
        if (s.detail != null) step.detail = s.detail;
        if (s.episodeId != null) {
          step.episodeId = s.episodeId;
          run.episodeId = s.episodeId;
        }
        if (s.options) step.options = s.options.slice(0, 3);
        broadcast({ to: 'panel', type: 'agent-step', conversationId, requestId, step });
      },
      async ask(question, delay, options) {
        await api.step({ kind: 'ask', text: question, source: 'on_device', final: true, options }, delay);
        return new Promise((resolve, reject) => {
          run.onReply = (t) => {
            run.onReply = null;
            resolve(t);
          };
          run.onCancel = () => reject(new Cancelled());
        });
      },
    };

    // In the slow scenario a background note is already running when the request arrives.
    if (sc.slowFirst && first) fileNoteNow();

    const script = pickScript(text, ctx);
    script(api, text, ctx)
      .then(() => {
        conversations.set(conversationId, [...history, { text, episodeId: run.episodeId }].slice(-2));
      })
      .catch((e) => {
        if (!(e instanceof Cancelled)) console.error(e);
      })
      .finally(() => {
        if (runs.get(conversationId) === run) runs.delete(conversationId);
      });
  }

  function fileNoteNow() {
    const wasPaused = state.capture.paused;
    state.capture.paused = false;
    fileNote();
    state.capture.paused = wasPaused;
  }

  function pickScript(text, ctx) {
    if (episodes.length === 0) return SCRIPTS.nothing;
    const t = text.toLowerCase();
    // A follow-up ("it", "that", "the other one") needs the conversation's context.
    if (/\b(it|that|the other|what else|left to do|more about)\b/.test(t) && !/\b(application|sofa|hosting|rental|homework)\b/.test(t)) {
      return ctx.episodeId != null ? SCRIPTS.followup : SCRIPTS.unclear;
    }
    if (sc.force) return SCRIPTS[sc.force];
    if (/draft|write|email|follow-up|reply to/.test(t)) return SCRIPTS.handoff;
    if (/hosting|deploy|decide/.test(t)) return SCRIPTS.ambiguous;
    if (/dentist|passport|birthday/.test(t)) return SCRIPTS.nothing;
    if (/compar|sofa/.test(t)) return SCRIPTS.compare;
    if (/rental|flat/.test(t) && episodes.some((e) => e.id === 7)) return SCRIPTS.big;
    if (/morning|summar/.test(t)) return SCRIPTS.summary;
    return SCRIPTS.normal;
  }

  const ep = (id) => episodes.find((e) => e.id === id) || episodes[0];

  const LEFT_TO_DO = {
    1: 'Two things are left: record the one-minute video (you opened Loom but didn’t record) and fill in the equity section. The team section has one co-founder so far.',
    3: 'You still need to check that the grey sofa fits through the door, then pick a delivery date. You haven’t ordered either sofa.',
    4: 'Check that the DNS records you added at Namecheap have taken effect; there’s no note that the custom domain loaded.',
    5: 'You hadn’t chosen between Manifest and Supabase. The schema file has two entities so far.',
  };

  const SCRIPTS = {
    async followup(api, text, ctx) {
      const e = ep(ctx.episodeId);
      await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 300);
      const last = e.notes[e.notes.length - 1];
      await api.step(
        {
          kind: 'answer',
          text: LEFT_TO_DO[e.id] || `The latest note in this episode says: ${last ? last.note : 'nothing yet.'}`,
          episodeId: e.id,
          source: 'on_device',
          final: true,
        },
        1500,
      );
    },

    async unclear(api, text) {
      await api.step({ kind: 'search', text: text.replace(/[?.!]+$/, '').toLowerCase(), detail: 'No episodes matched.', source: 'on_device' }, 700);
      await api.step(
        {
          kind: 'answer',
          text: 'I’m not sure which task you mean. Ask about it by name, for example “the application” or “the sofa”.',
          source: 'on_device',
          final: true,
        },
        1100,
      );
    },

    async normal(api) {
      await api.step(
        { kind: 'search', text: 'application, left off', detail: '2 episodes: Applying to a founders’ programme (25 min ago), Booking train tickets to Edinburgh (4 days ago)', source: 'on_device' },
        900,
      );
      const e = ep(1);
      await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 350);
      await api.step(
        {
          kind: 'answer',
          text: 'You were partway through the written answers. You finished “What are you building?” and “Why now?”, started the team section, then opened the video question and stopped there about 25 minutes ago.\n\nStill to do: record the one-minute video and fill in the equity section.',
          episodeId: e.id,
          source: 'on_device',
          final: true,
        },
        1900,
      );
    },

    async compare(api) {
      await api.step({ kind: 'search', text: 'comparing, today', detail: '1 episode: Choosing a new sofa (6 min ago)', source: 'on_device' }, 800);
      const e = ep(3);
      await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 300);
      await api.step(
        {
          kind: 'answer',
          text: 'Two three-seat sofas: the grey KIVIK from IKEA and the Jago from MADE. You compared fabric and cleaning, read a Reddit thread about both, and checked delivery for the grey one. Last thing you did was measure the doorway against its depth.',
          episodeId: e.id,
          source: 'on_device',
          final: true,
        },
        1700,
      );
    },

    async ambiguous(api) {
      await api.step(
        { kind: 'search', text: 'hosting, deploy', detail: '2 episodes: Deploying the portfolio site on Vercel (yesterday), Hosting the side project on Manifest (2 days ago)', source: 'on_device' },
        900,
      );
      const reply = await api.ask('The Vercel one or the Manifest one?', 1100, [ep(4).title, ep(5).title]);
      const manifest = /manifest|side project|second|2/.test(reply.toLowerCase());
      const e = ep(manifest ? 5 : 4);
      await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 300);
      await api.step(
        {
          kind: 'answer',
          text: manifest
            ? 'You hadn’t decided yet. You wrote the Manifest schema with two entities, then compared its free tier with Supabase’s. There’s no note of a choice after that.'
            : 'You went with Vercel for the portfolio. You fixed the image loader build error, then added the custom domain and copied the DNS records to Namecheap. It isn’t clear the DNS change finished.',
          episodeId: e.id,
          source: 'on_device',
          final: true,
        },
        1800,
      );
    },

    async handoff(api) {
      await api.step(
        { kind: 'search', text: 'founders programme, email, team', detail: '1 episode: Applying to a founders’ programme (25 min ago)', source: 'on_device' },
        800,
      );
      const e = ep(1);
      await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 300);
      await api.step(
        {
          kind: 'handoff',
          text:
            'Write a short, friendly follow-up email to the admissions team of a founders’ programme.\n\n' +
            'Context: the applicant has finished the written answers (what they are building, why now) and started the team section. The one-minute video is not recorded yet.\n\n' +
            'Ask whether the video can be sent a day after the written application. Keep it under 120 words. Do not invent names or dates.',
          episodeId: e.id,
          source: 'on_device',
          final: true,
        },
        1500,
      );
    },

    async nothing(api) {
      const empty = episodes.length === 0;
      await api.step(
        { kind: 'search', text: empty ? 'left off, yesterday' : 'dentist appointment', detail: empty ? 'Memory is empty.' : 'No episodes matched.', source: 'on_device' },
        800,
      );
      await api.step(
        {
          kind: 'answer',
          text: empty
            ? 'There’s nothing in memory yet, so I can’t tell where you left off. Notes start appearing once you’ve used Chrome for a few minutes with capture on.'
            : 'I couldn’t find anything about a dentist appointment. Memory only covers what you’ve done in Chrome since capture was turned on, so it may have been booked somewhere else.',
          source: 'on_device',
          final: true,
        },
        1200,
      );
    },

    async error(api) {
      await api.step({ kind: 'search', text: 'this morning', detail: '3 episodes: Choosing a new sofa, Applying to a founders’ programme, Operating systems homework', source: 'on_device' }, 900);
      await api.step({ kind: 'error', text: 'The on-device model stopped before it finished. Try again in a moment.', source: 'code', final: true }, 1400);
    },

    async summary(api) {
      await api.step({ kind: 'search', text: 'this morning', detail: '2 episodes: Choosing a new sofa, Operating systems homework', source: 'on_device' }, 900);
      for (const id of [3, 2]) {
        const e = ep(id);
        await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 300);
      }
      await api.step(
        { kind: 'answer', text: 'This morning you worked on the operating systems problem set (questions 1 to 4 done, 5 half done) and then compared two sofas.', source: 'on_device', final: true },
        1800,
      );
    },

    async big(api) {
      await api.step(
        {
          kind: 'search',
          text: 'rental flats, river, viewing, deposit, commute, January move',
          detail: '1 episode: Comparing three-bedroom rental flats near the river for the move in January, including commute times and deposit rules (50 min ago). Also looked at: Booking train tickets to Edinburgh, Expense report for the November conference trip.',
          source: 'on_device',
        },
        900,
      );
      const e = ep(7);
      await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 300);
      await api.step(
        {
          kind: 'answer',
          text: 'You had shortlisted flats within twenty minutes of the station and dropped two because the 8 am commute was over half an hour. You read up on the five-week deposit cap, then messaged the agent for the Riverside Quarter flat asking for a Saturday viewing, whether pets are allowed and if the parking space is included. There’s no note of a reply yet.\n\nThe saved search emails new listings as they come in, so check your inbox before the Saturday viewing.',
          episodeId: e.id,
          source: 'on_device',
          final: true,
        },
        2100,
      );
    },
  };

  /* ------------------------------------------------------------------ */
  /* Model status scenarios and the fake LanguageModel                  */
  /* ------------------------------------------------------------------ */

  const download = { active: false, done: false, progress: 0 };

  if (sc.model === 'checking') {
    setTimeout(() => {
      state.model = { status: 'ready' };
      emitState();
    }, 3500);
  }

  const AVAIL = { ready: 'available', downloadable: 'downloadable', downloading: 'downloading', unavailable: 'unavailable', checking: 'downloadable' };

  window.LanguageModel = {
    async availability() {
      return AVAIL[state.model.status] || 'unavailable';
    },
    create(options) {
      if (state.model.status === 'unavailable') return Promise.reject(new DOMException('The model is not available.', 'NotSupportedError'));
      const monitor = new EventTarget();
      try {
        options && typeof options.monitor === 'function' && options.monitor(monitor);
      } catch (e) {
        console.error(e);
      }
      download.active = true;
      return new Promise((resolve) => {
        const fire = (p) => {
          const ev = new Event('downloadprogress');
          Object.defineProperty(ev, 'loaded', { value: p });
          Object.defineProperty(ev, 'total', { value: 1 });
          monitor.dispatchEvent(ev);
        };
        setTimeout(() => {
          fire(0);
          const iv = setInterval(() => {
            download.progress = Math.min(1, download.progress + 0.03 + Math.random() * 0.035);
            fire(download.progress);
            if (download.progress >= 1) {
              clearInterval(iv);
              setTimeout(() => {
                download.active = false;
                download.done = true;
                resolve({ destroy() {}, prompt: async () => '' });
              }, 700);
            }
          }, 260);
        }, 400);
      });
    },
  };

  /* ------------------------------------------------------------------ */
  /* Controls for the preview page                                      */
  /* ------------------------------------------------------------------ */

  window.fakeBackend = {
    scenarios: Object.fromEntries(
      Object.entries(SCENARIOS).map(([k, v]) => [k, { label: v.label, requests: v.requests || (v.request ? [v.request] : []) }]),
    ),
    scenario: scenarioName,
    state,
    log,
    fileNote: fileNoteNow,
    // For checking the panel's filtering: broadcast any agent-step as if from the core.
    sendStep(conversationId, requestId, step) {
      broadcast({ to: 'panel', type: 'agent-step', conversationId, requestId, step });
    },
    lastAsk() {
      const asks = log.filter((x) => x.dir === 'in' && x.msg.type === 'ask');
      return asks.length ? asks[asks.length - 1].msg : null;
    },
    goQuiet(ms) {
      quietUntil = Date.now() + ms;
    },
    setModel(status, detail) {
      state.model = detail ? { status, detail } : { status };
      emitState();
    },
    setTheme(theme) {
      if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
      else delete document.documentElement.dataset.theme;
    },
  };
})();
