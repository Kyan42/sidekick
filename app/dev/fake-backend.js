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
    {
      // The task the sample reminder is about: real work put in, left unfinished, not active now.
      id: 13,
      title: 'Slide deck for the December book club',
      about: 'Making the slides for December’s book club meeting: a title slide, a short author bio and discussion questions. The January reading schedule is not finished.',
      first: 1 * DAY + 2 * HOUR,
      last: 3 * HOUR,
      sites: ['slides.example.com', 'docs.example.com', 'bookclub.example.org'],
      pages: ['December book club – Slides', 'Discussion questions – Docs', 'Members and dates – Book club'],
      fields: ['Slide title', 'Speaker notes'],
      notes: [
        ['Book club slides', 'Started a slide deck for the December book club and added a title slide.', 'new'],
        ['Author bio', 'Wrote a short author bio slide from the notes on the book’s back cover.', 'place'],
        ['Discussion questions', 'Drafted five discussion questions in a doc and pasted the best three into the deck.', 'link'],
        ['Reading schedule', 'Started a slide for the January reading schedule but left the meeting dates blank.', 'place'],
      ],
    },
    {
      // A finished task: a form was submitted and nothing was typed after it.
      id: 14,
      title: 'Signing up for the charity 10k',
      about: 'Entered the charity 10k run in March: filled in the entry form, picked the 50–60 minute start wave and submitted it.',
      first: 5 * HOUR,
      last: 4 * HOUR,
      sites: ['riverside10k.example.org'],
      pages: ['Entry form – Riverside 10k', 'Entry confirmed – Riverside 10k'],
      fields: ['Name', 'Start wave', 'Emergency contact'],
      submittedAgo: 4 * HOUR + 2 * MIN,
      notes: [
        ['Charity run entry', 'Opened the entry form for the March charity 10k and read the start wave guidance.', 'new'],
        ['Entry form', 'Filled in the entry form, picked the 50–60 minute wave and submitted it.', 'place'],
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

  // Tasks for the research scenarios. Every name here is invented.
  const RESEARCH_EXTRA = [
    {
      id: 21,
      title: 'Applying to the Halden Fellowship',
      desc: 'Applying for the 2027 round.',
      about: 'Working on the Halden Fellowship application: read the eligibility page, drafted the personal statement and asked two people for references. The project proposal is half written.',
      first: 2 * DAY + 4 * HOUR,
      last: 4 * MIN,
      sites: ['haldenfellowship.example.org', 'docs.example.com', 'mail.example.com'],
      pages: ['Apply – Halden Fellowship 2027', 'Eligibility – Halden Fellowship', 'Personal statement draft – Docs', 'Inbox – Mail'],
      fields: ['Full name', 'Personal statement', 'Referee email'],
      notes: [
        ['Halden Fellowship', 'Opened the 2027 application and read the eligibility rules.', 'new'],
        ['Personal statement', 'Finished the 800-word personal statement and pasted it into the form.', 'match'],
        ['References', 'Emailed two former tutors asking them to be referees; one has replied yes.', 'link'],
        ['Project proposal', 'Started the two-page project proposal; the budget part is still empty.', 'place'],
        ['CV upload', 'Uploaded a one-page CV to the documents step.', 'place'],
      ],
    },
    {
      id: 22,
      title: 'Interview prep for Corvane Robotics',
      about: 'Getting ready for a first-round interview at Corvane Robotics: read the careers page and the job description for the junior controls engineer role.',
      first: 5 * HOUR,
      last: 3 * HOUR,
      sites: ['corvane.example.com', 'jobs.example.com'],
      pages: ['Careers – Corvane Robotics', 'Junior controls engineer – Corvane Robotics', 'Interview tips – Jobs board'],
      fields: ['Search'],
      notes: [
        ['Corvane careers', 'Read the Corvane Robotics careers page and the junior controls engineer listing.', 'new'],
        ['Interview tips', 'Read a guide on answering questions about past projects.', 'link'],
      ],
    },
    {
      id: 23,
      title: 'Reading about the Mirelle sorting method',
      about: 'Looked for explanations of the Mirelle sorting method mentioned in a lecture; found only a forum post.',
      first: 1 * DAY + 2 * HOUR,
      last: 1 * DAY + 1 * HOUR,
      sites: ['forum.example.net'],
      pages: ['Mirelle sorting method? – Forum'],
      fields: ['Search'],
      notes: [['Mirelle sorting', 'Searched for the Mirelle sorting method and read one forum thread.', 'new']],
    },
    {
      id: 24,
      title: 'Choosing a note-taking app',
      about: 'Comparing Quillpad with two other note apps on offline use, syncing and price.',
      first: 6 * HOUR,
      last: 5 * HOUR,
      sites: ['quillpad.example.com', 'reviews.example.com'],
      pages: ['Quillpad – Pricing', 'Best note apps for students – Reviews'],
      fields: ['Search'],
      notes: [
        ['Note apps', 'Read a comparison of note apps for students.', 'new'],
        ['Quillpad pricing', 'Checked the Quillpad student plan and its offline mode.', 'link'],
      ],
    },
    {
      id: 25,
      title: 'Larkspur Arts Fund grant',
      about: 'Reading the guidance for a small grant from the Larkspur Arts Fund for a community mural.',
      first: 8 * HOUR,
      last: 7 * HOUR,
      sites: ['larkspurarts.example.org'],
      pages: ['Small grants – Larkspur Arts Fund', 'How to apply – Larkspur Arts Fund'],
      fields: ['Project title'],
      notes: [['Larkspur grant', 'Read the small grants guidance and typed a project title.', 'new']],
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
        // The person's own tasks (see CONTRACT: Sidekick no longer creates visible ones).
        user: true,
        hidden: false,
        desc: d.desc ?? '',
        suggest: null,
        firstT,
        lastT,
        burstCount: count,
        sites: d.sites.slice(0, 4),
        active: NOW - lastT < 30 * MIN,
        submittedT: d.submittedAgo ? NOW - d.submittedAgo : null,
        finished: !!d.submittedAgo,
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
    'not-on-task': { label: 'Home: not on a task right now', notOnTask: true },
    empty: { label: 'First run (empty memory)', empty: true, request: 'Where did I leave off yesterday?' },
    big: { label: 'Large memory (14 episodes)', big: true, request: 'Where was I with the rental flats?', force: 'big' },
    starting: { label: 'Core slow to start (7 s)', quietFor: 7000, request: 'Where did I leave off with the application?' },
    reminder: { label: 'Reminder: back to an unfinished task', remindAfter: 3000, request: 'Where did I leave off with the application?' },
    'reminder-model': { label: 'Reminder while the model downloads', model: 'downloadable', remindAfter: 1500 },
    'old-core': { label: 'Older core (no reminder or research fields)', oldCore: true, request: 'Where did I leave off with the application?' },
    // Background research. `records`: episode id -> the seeded state; `show`: where the driver opens the panel.
    'research-offer': { label: 'Research: offer card', research: true, offer: 21 },
    'research-offer-with-reminder': { label: 'Research: offer and a reminder', research: true, offer: 21, records: { 22: 'done' }, nudgeFor: 22, remindAfter: 600 },
    'research-no-cloud': { label: 'Research: offer, no cloud in this build', research: true, offer: 21, cloud: false },
    'research-sending': { label: 'Research: looking it up', research: true, records: { 21: 'sending' }, show: 'memory:21' },
    'research-result-application': { label: 'Research: application result', research: true, records: { 21: 'done' }, show: 'memory:21' },
    'research-result-organisation': { label: 'Research: organisation result', research: true, records: { 22: 'done' }, show: 'memory:22' },
    'research-result-unknown': { label: 'Research: nothing reliable found', research: true, records: { 23: 'done' }, show: 'memory:23' },
    'research-result-not-searched': { label: 'Research: answered without a search', research: true, records: { 24: 'done' }, show: 'memory:24' },
    'research-failed': { label: 'Research: failed, try again', research: true, records: { 25: 'failed' }, show: 'memory:25' },
    'research-list': { label: 'Research: tags in the Memory list', research: true, records: { 21: 'done', 22: 'sending', 24: 'offered', 25: 'failed', 23: 'declined' }, show: 'memory' },
    'research-log': { label: 'Research: settings and sent log', research: true, records: { 21: 'done', 22: 'done', 24: 'done', 25: 'failed' }, log: true, show: 'settings' },
  };
  const sc = SCENARIOS[scenarioName] || SCENARIOS.normal;

  let episodes = sc.empty ? [] : materialise(sc.big ? [...BASE, ...BIG_EXTRA] : sc.research ? [...BASE, ...RESEARCH_EXTRA] : BASE);
  const allNotes = () => episodes.flatMap((e) => e.notes).sort((a, b) => a.t - b.t);

  const state = {
    model: { status: sc.model || 'ready' },
    capture: { paused: !!sc.paused, eventCount: sc.empty ? 0 : sc.big ? 9120 : 3412, lastEventT: sc.empty ? null : NOW - 20_000 },
    memory: { episodeCount: 0, burstCount: 0, lastNote: null },
    work: { busy: false, doing: null, waiting: 0 },
    cloud: { configured: false },
  };
  if (sc.detail) state.model.detail = sc.detail;
  // An older core build knows nothing of reminders or research and sends none of those fields.
  if (!sc.oldCore) {
    state.cloud = { configured: sc.cloud !== false };
    state.research = {
      enabled: true,
      auto: false,
      leaveMs: MIN,
      offer: null,
      running: 0,
      counts: { offered: 3, sent: 2, later: 1, never: 0, failed: 0 },
    };
    state.nudge = null;
    state.nudges = { enabled: true, awayMs: 20 * MIN, counts: { shown: 4, caughtUp: 2, later: 1, muted: 0, expired: 1 } };
  } else {
    delete state.cloud;
  }

  function syncMemory() {
    state.memory.episodeCount = episodes.length;
    state.memory.burstCount = episodes.reduce((n, e) => n + e.burstCount, 0);
    const notes = allNotes();
    state.memory.lastNote = notes.length ? clone(notes[notes.length - 1]) : null;
    if (!sc.oldCore) state.current = currentTask();
  }

  // State.current, as the core builds it: the most recently worked task, or the task a waiting
  // reminder is about (a reminder is raised when its task's page comes back in front). It is 'now'
  // (in front, the person at Chrome) unless the scenario says the person is elsewhere or capture is paused.
  function currentTask() {
    const reminded = state.nudge ? episodes.find((e) => e.id === state.nudge.episodeId) : null;
    const ep = reminded ?? [...episodes].filter((e) => !e.finished).sort((a, b) => b.lastT - a.lastT)[0];
    if (!ep) return null;
    const last = ep.notes[ep.notes.length - 1];
    const day = new Date(NOW);
    day.setHours(0, 0, 0, 0);
    const from = Math.max(ep.firstT, day.getTime());
    return {
      episodeId: ep.id,
      title: ep.title,
      // An offer comes after the person left its task, so that task is never the one in front.
      state: sc.notOnTask || sc.paused || state.research?.offer?.episodeId === ep.id ? 'last' : 'now',
      lastT: last ? last.t : ep.lastT,
      note: last ? { t: last.t, subject: last.subject, note: last.note } : null,
      todayMs: ep.lastT > from ? Math.min(ep.lastT - from, 2 * HOUR) * 0.6 : 0,
    };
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

  const emitState = () => {
    if (!sc.oldCore) state.current = currentTask();
    broadcast({ to: 'panel', type: 'state', state: clone(state) });
  };

  function summary(e) {
    const { pages, fields, notes, ...rest } = e;
    const out = { ...rest, active: Date.now() - e.lastT < 30 * MIN };
    if (!sc.oldCore) out.research = records.has(e.id) ? records.get(e.id).state : null;
    return clone(out);
  }

  // Open questions on the Halden task (research scenarios): one answered, one waiting.
  const OPEN_ANSWER = (query) => ({
    known: true,
    summary: /budget/i.test(query)
      ? 'There is no set template. Most applicants give a one-page table of costs by month, and the fellowship pays up to £18,000 for the year.'
      : 'Two pages is the limit, so most proposals spend about half a page each on the aim, the plan, and why now.',
    items: /budget/i.test(query) ? [{ name: 'Format', detail: 'A simple table: item, cost, month.' }, { name: 'Limit', detail: 'Up to £18,000 for the year.' }] : [{ name: 'Length', detail: 'Two pages at most.' }],
    caveats: '',
    searched: true,
    sources: [{ title: 'Budget and proposal guidance – Halden Fellowship', uri: 'https://haldenfellowship.example.org/guidance' }],
    model: 'gemini-2.5-flash',
    ms: 3800,
  });
  const openQs = new Map(
    sc.research
      ? [[21, [
          { query: 'halden fellowship budget template', question: 'Answer this question someone searched for: “halden fellowship budget template”', state: 'done', sentT: NOW - 50 * MIN, doneT: NOW - 49 * MIN, error: null, answer: OPEN_ANSWER('budget') },
          { query: 'how long should a fellowship project proposal be', question: 'Answer this question someone searched for: “how long should a fellowship project proposal be”', state: 'offered', sentT: null, doneT: null, error: null, answer: null },
        ]]]
      : [],
  );

  // Detours: made-up activity that fits none of the person's tasks (the "Detours" tab of All tasks).
  const detours = materialise([
    { id: 201, title: 'Watching cooking videos', about: 'Watched two videos on making fresh pasta and opened a recipe.', first: 50 * MIN, last: 40 * MIN, sites: ['vidtube.example.com', 'recipes.example.com'], pages: ['Fresh pasta in 20 minutes - VidTube', 'Egg pasta dough – Recipes'], fields: [], notes: [['Pasta videos', 'Watched two videos on making fresh pasta.', 'new'], ['Pasta recipe', 'Opened a recipe for egg pasta dough.', 'place']] },
    { id: 202, title: 'Birthday present for Sam', about: 'Compared two board games for two players on playing time and price.', first: 3 * HOUR, last: 2.5 * HOUR, sites: ['boardgames.example.com'], pages: ['Two-player board games – Reviews'], fields: ['Search'], notes: [['Board games', 'Searched for two-player board games and opened a review.', 'new'], ['Board game prices', 'Compared two board games on playing time and price.', 'place']] },
    { id: 203, title: 'Football scores', about: 'Checked last night’s results and the league table.', first: 5 * HOUR, last: 5 * HOUR, sites: ['scores.example.com'], pages: ['Results – Scores'], fields: [], notes: [['Results', 'Checked last night’s results and the league table.', 'new']] },
    { id: 204, title: 'Weekend train times', about: 'Looked up Saturday morning trains to the coast and the return fares.', first: 26 * HOUR, last: 26 * HOUR, sites: ['trains.example.com'], pages: ['Journey planner – Trains'], fields: ['From', 'To'], notes: [['Train times', 'Looked up Saturday morning trains to the coast.', 'new']] },
  ]).map((e) => ({ ...e, user: false, hidden: true }));

  async function handle(msg) {
    switch (msg.type) {
      case 'get-state':
        return clone(state);
      case 'list-episodes':
        return [...(msg.hidden ? detours : episodes)].sort((a, b) => b.lastT - a.lastT).map(summary);
      case 'get-episode': {
        const e = episodes.find((x) => x.id === msg.id) ?? detours.find((x) => x.id === msg.id);
        if (!e) return null;
        const out = { ...e, active: Date.now() - e.lastT < 30 * MIN };
        out.openQuestions = clone(openQs.get(e.id) ?? []);
        if (!sc.oldCore) {
          out.research = records.has(e.id) ? records.get(e.id).state : null;
          out.researchDetail = records.has(e.id) ? records.get(e.id) : null;
        }
        return clone(out);
      }
      case 'update-task': {
        const e = episodes.find((x) => x.id === msg.id);
        if (!e) return { ok: false };
        if (typeof msg.title === 'string' && msg.title.trim()) e.title = msg.title.trim().slice(0, 80);
        if (typeof msg.desc === 'string') e.desc = msg.desc.trim().slice(0, 300);
        emitState();
        return { ok: true };
      }
      case 'remove-task': {
        const i = episodes.findIndex((x) => x.id === msg.id);
        if (i < 0) return { ok: false };
        episodes.splice(i, 1);
        syncMemory();
        emitState();
        return { ok: true };
      }
      case 'research-action': {
        if (sc.oldCore) return undefined;
        // Open questions: the task's own searches (see CONTRACT).
        if (String(msg.action).startsWith('open-')) {
          const list = openQs.get(msg.episodeId) ?? [];
          if (msg.action === 'open-never') openQs.set(msg.episodeId, list.filter((x) => x.state !== 'offered'));
          if (msg.action === 'open-send') {
            const now = Date.now();
            for (const x of list) if (x.state === 'offered' || x.state === 'failed') Object.assign(x, { state: 'sending', sentT: now });
            setTimeout(() => {
              for (const x of list) if (x.state === 'sending') Object.assign(x, { state: 'done', doneT: Date.now(), answer: OPEN_ANSWER(x.query) });
              emitState();
            }, 1500);
          }
          emitState();
          return clone(state);
        }
        const rec = records.get(msg.episodeId);
        // No offer for that episode: ignored. A failed lookup can be sent again
        // here (the contract leaves this open; see the panel's report).
        if (!rec || (rec.state !== 'offered' && !(rec.state === 'failed' && msg.action === 'send'))) return clone(state);
        const counts = state.research.counts;
        if (msg.action === 'later') {
          hiddenOffers.add(rec.episodeId);
          counts.later += 1;
        } else if (msg.action === 'never') {
          rec.state = 'declined';
          counts.never += 1;
        } else if (msg.action === 'send') {
          if (!state.cloud.configured) return clone(state); // nothing can be sent
          let question = rec.question;
          if (typeof msg.question === 'string') {
            const q = msg.question.trim();
            // The core's checks (research.js checkQuestion), simplified.
            const refused =
              !q.toLowerCase().includes(rec.subject.toLowerCase()) ||
              q.length > 300 ||
              /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\bhttps?:\/\/|\bwww\./i.test(q) ||
              /(?:\+?\d{1,2}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b|\+\d[\d\s().-]{7,}\d/.test(q);
            if (refused) return clone(state); // unchanged: nothing sent
            question = q;
          }
          startSend(rec, question, false);
          return clone(state);
        } else return clone(state);
        refreshOffer();
        emitState();
        return clone(state);
      }
      case 'set-research-options': {
        if (sc.oldCore) return undefined;
        const r = state.research;
        if (typeof msg.enabled === 'boolean') r.enabled = msg.enabled;
        if (typeof msg.auto === 'boolean') r.auto = msg.auto;
        if (typeof msg.leaveMs === 'number' && Number.isFinite(msg.leaveMs) && msg.leaveMs > 0) r.leaveMs = msg.leaveMs;
        emitState();
        return clone(state);
      }
      case 'get-research-log':
        if (sc.oldCore) return undefined;
        return clone(researchLog);
      case 'ask':
        startAgent(msg.conversationId, msg.requestId, String(msg.text || ''), sc.oldCore ? null : msg.episodeId);
        return { ok: true };
      case 'nudge-action': {
        if (sc.oldCore) return undefined;
        const n = state.nudge;
        if (!n || msg.id !== n.id) return clone(state); // not the waiting reminder: ignored
        const counts = state.nudges.counts;
        if (msg.action === 'seen') return clone(state); // only clears the toolbar badge
        if (msg.action === 'catch-up') counts.caughtUp += 1;
        else if (msg.action === 'later') counts.later += 1;
        else if (msg.action === 'mute') {
          counts.muted += 1;
          muted.add(n.episodeId);
        } else return clone(state);
        dropNudge();
        emitState();
        return clone(state);
      }
      case 'set-nudge-options': {
        if (sc.oldCore) return undefined;
        if (typeof msg.enabled === 'boolean') state.nudges.enabled = msg.enabled;
        if (typeof msg.awayMs === 'number' && Number.isFinite(msg.awayMs) && msg.awayMs > 0) state.nudges.awayMs = msg.awayMs;
        if (!state.nudges.enabled && state.nudge) dropNudge();
        emitState();
        return clone(state);
      }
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
        records.clear();
        researchLog.length = 0;
        if (state.research) {
          state.research.running = 0;
          refreshOffer();
        }
        syncMemory();
        emitState();
        return clone(state);
      case 'export-debug': {
        await sleep(300);
        // Made-up stand-ins for the real file: a few log lines and the scripted episodes.
        const t0 = NOW - 10 * MIN;
        const events = Array.from({ length: Math.min(state.capture.eventCount, 12) }, (_, i) => ({
          id: `fake-${i}`, t: t0 + i * 20_000, type: i % 3 ? 'click' : 'navigate', tabId: 1, url: 'https://example.com/', title: 'Example page',
        }));
        return {
          exportedAt: Date.now(),
          extensionVersion: '0.0.0-preview',
          state: clone(state),
          events,
          meta: { version: 1, urlTitles: {}, tabNums: [] },
          episodes: clone(episodes),
          bursts: [],
          stats: { lateLinesMissed: 0, failed: 0, retries: 0 },
          waiting: null,
        };
      }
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

  function startAgent(conversationId, requestId, text, episodeId) {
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

    // With an episodeId (from a reminder) the agent opens that episode first and does not search.
    const known = typeof episodeId === 'number' ? episodes.find((e) => e.id === episodeId) : null;
    if (known) ctx.resumeId = known.id;
    const script = known ? SCRIPTS.resume : pickScript(text, ctx);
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

  const RESUME = {
    13: 'You last worked on the book club slides about 3 hours ago. The deck has a title slide, a short author bio and three discussion questions taken from your doc.\n\nYou stopped on the January reading schedule slide: the meeting dates are still blank. Filling those in is what’s left.',
  };

  const SCRIPTS = {
    async resume(api, text, ctx) {
      const e = ep(ctx.resumeId);
      await api.step({ kind: 'open', text: e.title, detail: e.about, episodeId: e.id, source: 'code' }, 250);
      const last = e.notes[e.notes.length - 1];
      await api.step(
        {
          kind: 'answer',
          text: RESUME[e.id] || LEFT_TO_DO[e.id] || `The last note in this task says: ${last ? last.note : 'nothing yet.'}`,
          episodeId: e.id,
          source: 'on_device',
          final: true,
        },
        1700,
      );
    },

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
  /* Reminders                                                          */
  /* ------------------------------------------------------------------ */

  const muted = new Set();
  let nudgeSeq = 0;
  let nudgeTimer = 0;
  const NUDGE_TARGET = 13;
  const NUDGE_PAGE = 'December book club – Slides';

  // Raises the sample reminder as the core would when the person comes back to
  // the book club slides. Every field is built from the episode, as in the contract.
  function raiseNudge() {
    if (sc.oldCore) return false;
    // The book club slides first; once that is muted, the most recent other
    // unfinished task that isn't active (you have to have been away from it).
    const pool = [episodes.find((x) => x.id === (sc.nudgeFor || NUDGE_TARGET)), ...[...episodes].sort((a, b) => b.lastT - a.lastT)];
    const e = pool.find((x) => x && !x.finished && !muted.has(x.id) && Date.now() - x.lastT >= 30 * MIN);
    if (!e) return false;
    if (state.nudge) dropNudge();
    nudgeSeq += 1;
    state.nudge = {
      id: `nudge-${NOW.toString(36)}-${nudgeSeq}`,
      kind: 'unfinished-return',
      episodeId: e.id,
      episodeTitle: e.title,
      t: Date.now(),
      lastT: e.lastT,
      pageTitle: e.id === NUDGE_TARGET ? NUDGE_PAGE : e.pages[0] || e.title,
      because: `You opened “${e.id === NUDGE_TARGET ? NUDGE_PAGE : e.pages[0] || e.title}” again.`,
      lastNotes: e.notes.slice(-3).reverse().map((n) => n.note),
      burstCount: e.burstCount,
    };
    state.nudges.counts.shown += 1;
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(expireNudge, 5 * MIN); // dropped after 5 minutes
    emitState();
    return true;
  }

  function dropNudge() {
    clearTimeout(nudgeTimer);
    state.nudge = null;
  }

  // As when the front tab leaves the page, or after 5 minutes.
  function expireNudge() {
    if (!state.nudge) return false;
    dropNudge();
    state.nudges.counts.expired += 1;
    emitState();
    return true;
  }

  if (sc.remindAfter) setTimeout(() => state.nudges.enabled && raiseNudge(), sc.remindAfter);

  /* ------------------------------------------------------------------ */
  /* Background research                                                */
  /* ------------------------------------------------------------------ */

  // Each kind's fixed question, as the core writes it with the subject filled in.
  const QUESTION = {
    application: (s) => `What does an application to the ${s} ask for, and when is the deadline?`,
    organisation: (s) => `What should someone know about ${s}: what it does, how big it is and any recent news?`,
    product: (s) => `What are the key facts about ${s}: what it does, what it costs and its main limits?`,
    topic: (s) => `What is ${s}? Explain the key points briefly.`,
  };

  // Stand-in for Google's search suggestions markup: self-contained, no scripts, no external files.
  function suggestions(...terms) {
    const chip = (t) => `<a class="k" href="https://www.google.com/search?q=${encodeURIComponent(t)}">${t}</a>`;
    return (
      '<style>.c{display:flex;gap:6px;align-items:center;padding:12px 10px;font:13px system-ui,sans-serif;overflow-x:auto;white-space:nowrap}' +
      '.g{font-weight:600;color:#5f6368;margin-right:4px}.k{display:inline-block;padding:5px 12px;border:1px solid #dadce0;border-radius:16px;color:#1f1f1f;background:#fff;text-decoration:none}' +
      '@media (prefers-color-scheme:dark){.g{color:#bdc1c6}.k{background:#303134;border-color:#5f6368;color:#e8eaed}}</style>' +
      `<div class="c"><span class="g">Google</span>${terms.map(chip).join('')}</div>`
    );
  }

  // The research each task gets: kind, subject, and the answer (or the failure) the cloud gives.
  const RESEARCH = {
    21: {
      kind: 'application',
      subject: 'Halden Fellowship',
      result: {
        known: true,
        summary: 'The Halden Fellowship funds one year of independent study or a self-directed project for recent graduates. There is one application round a year; shortlisted applicants are interviewed online in March.',
        items: [
          { name: 'Personal statement', detail: 'Up to 800 words on what you want to do and why now.', status: 'done' },
          { name: 'Two references', detail: 'From people who know your academic or project work.', status: 'started' },
          { name: 'Project proposal', detail: 'Two pages, including a simple budget.', status: 'started' },
          { name: 'CV', detail: 'One page.', status: 'done' },
          { name: 'Academic transcript', detail: 'An unofficial copy is fine at this stage.', status: 'no_evidence' },
          { name: 'Proof of eligibility', detail: 'You graduated within the last three years.' },
        ],
        deadline: '14 January 2027, 5 pm UK time',
        caveats: 'Requirements can change between rounds, so check the fellowship’s own page before you submit.',
        searched: true,
        sources: [
          { title: 'How to apply – Halden Fellowship', uri: 'https://haldenfellowship.example.org/apply' },
          { title: 'Eligibility – Halden Fellowship', uri: 'https://haldenfellowship.example.org/eligibility' },
          { title: 'Fellowships for recent graduates', uri: 'https://grants.example.net/fellowships' },
        ],
        suggestionsHtml: suggestions('Halden Fellowship deadline', 'Halden Fellowship references'),
        model: 'gemini-2.5-flash',
        ms: 4120,
      },
    },
    22: {
      kind: 'organisation',
      subject: 'Corvane Robotics',
      result: {
        known: true,
        summary: 'Corvane Robotics builds small autonomous carts for moving stock inside warehouses. It was founded in 2019 and has about 140 staff, most of them engineers.',
        items: [
          { name: 'What it makes', detail: 'Autonomous carts and the software that plans their routes.' },
          { name: 'Size', detail: 'About 140 people, with offices in two cities.' },
          { name: 'Recent news', detail: 'Announced a second warehouse partner in the autumn.' },
          { name: 'Interview format', detail: 'A first call, then a technical exercise on control loops.' },
        ],
        deadline: '',
        caveats: 'Staff numbers come from the company’s own careers page and may be rounded.',
        searched: true,
        sources: [
          { title: 'About us – Corvane Robotics', uri: 'https://corvane.example.com/about' },
          { title: 'Corvane adds second warehouse partner', uri: 'https://news.example.com/corvane-partner' },
        ],
        suggestionsHtml: suggestions('Corvane Robotics interview', 'Corvane Robotics carts'),
        model: 'gemini-2.5-flash',
        ms: 3380,
      },
    },
    23: {
      kind: 'topic',
      subject: 'Mirelle sorting method',
      result: {
        known: false,
        summary: '',
        items: [],
        deadline: '',
        caveats: 'The name may be spelled differently, or it may be a term used only in your course. Your lecture notes are the best place to check.',
        searched: true,
        sources: [],
        suggestionsHtml: '',
        model: 'gemini-2.5-flash',
        ms: 2950,
      },
    },
    24: {
      kind: 'product',
      subject: 'Quillpad',
      result: {
        known: true,
        summary: 'Quillpad is a note-taking app for phones and laptops that works offline and syncs when you reconnect.',
        items: [
          { name: 'Price', detail: 'A free plan, and a paid plan with a student discount.' },
          { name: 'Offline use', detail: 'Notes can be written and searched without a connection.' },
          { name: 'Limits', detail: 'The free plan syncs two devices at most.' },
        ],
        deadline: '',
        caveats: 'Prices and plan limits change often.',
        searched: false,
        sources: [],
        suggestionsHtml: '',
        model: 'gemini-2.5-flash',
        ms: 2210,
      },
    },
    25: {
      kind: 'application',
      subject: 'Larkspur Arts Fund',
      error: 'Gemini didn’t answer within 30 seconds.',
      result: {
        known: true,
        summary: 'The Larkspur Arts Fund gives small grants of up to £2,000 for community art projects. Decisions take about six weeks.',
        items: [
          { name: 'Project description', detail: 'Up to 500 words.', status: 'started' },
          { name: 'Budget', detail: 'A simple table of costs.', status: 'no_evidence' },
          { name: 'Letter of support', detail: 'From a local group or venue.', status: 'no_evidence' },
        ],
        deadline: '28 February 2027',
        caveats: '',
        searched: true,
        sources: [{ title: 'Small grants – Larkspur Arts Fund', uri: 'https://larkspurarts.example.org/grants' }],
        suggestionsHtml: '',
        model: 'gemini-2.5-flash',
        ms: 3870,
      },
    },
  };

  const records = new Map(); // episode id -> Research (the contract's shape, nothing extra)
  const hiddenOffers = new Set(); // offers hidden with 'later'
  const researchLog = []; // ResearchSent[], newest first

  function seedRecord(id, st) {
    const def = RESEARCH[id];
    const e = episodes.find((x) => x.id === id);
    if (!def || !e) return;
    const rec = { state: st, kind: def.kind, subject: def.subject, question: QUESTION[def.kind](def.subject), offeredT: e.lastT + 70_000 };
    if (rec.offeredT > Date.now()) rec.offeredT = Date.now() - 20_000;
    if (st === 'sending' || st === 'done' || st === 'failed') rec.sentT = st === 'sending' ? Date.now() - 2500 : Math.min(Date.now() - 4000, rec.offeredT + 30_000);
    if (st === 'done') {
      rec.doneT = rec.sentT + def.result.ms;
      rec.result = clone(def.result);
    }
    if (st === 'failed') {
      rec.doneT = rec.sentT + 30_000;
      rec.error = def.error || 'Gemini didn’t answer.';
    }
    records.set(id, rec);
    if (st !== 'offered' && st !== 'declined') {
      researchLog.push({ t: rec.sentT, episodeId: id, question: rec.question, model: 'gemini-2.5-flash', search: true, auto: false, ok: st !== 'failed' });
    }
  }

  function refreshOffer() {
    if (!state.research) return;
    const waiting = [...records.entries()].filter(([id, r]) => r.state === 'offered' && !hiddenOffers.has(id)).sort((a, b) => b[1].offeredT - a[1].offeredT);
    if (!waiting.length) {
      state.research.offer = null;
      return;
    }
    const [id, r] = waiting[0];
    const e = episodes.find((x) => x.id === id);
    state.research.offer = { episodeId: id, episodeTitle: e ? e.title : '', t: r.offeredT, kind: r.kind, subject: r.subject, question: r.question, search: true };
  }

  function startSend(rec, question, auto) {
    const id = [...records.entries()].find(([, r]) => r === rec)[0];
    rec.state = 'sending';
    rec.question = question;
    rec.sentT = Date.now();
    delete rec.doneT;
    delete rec.error;
    delete rec.result;
    hiddenOffers.delete(id);
    state.research.running += 1;
    state.research.counts.sent += 1;
    const entry = { t: rec.sentT, episodeId: id, question, model: 'gemini-2.5-flash', search: true, auto, ok: true };
    researchLog.unshift(entry);
    refreshOffer();
    emitState();
    setTimeout(() => finishSend(id, entry), jitter(3800));
  }

  function finishSend(id, entry) {
    const rec = records.get(id);
    if (!rec || rec.state !== 'sending') return;
    const def = RESEARCH[id];
    state.research.running = Math.max(0, state.research.running - 1);
    rec.doneT = Date.now();
    rec.result = clone(def.result);
    rec.state = 'done';
    // For an application the core then checks each item against the notes on
    // this device, one call per item. Statuses fill in with no State change.
    if (rec.kind === 'application') {
      const statuses = rec.result.items.map((x) => x.status);
      for (const x of rec.result.items) delete x.status;
      statuses.forEach((s, i) => {
        if (s) setTimeout(() => records.get(id) === rec && (rec.result.items[i].status = s), 1600 + i * 900);
      });
    }
    entry.ok = true;
    emitState();
  }

  if (sc.research && !sc.oldCore) {
    for (const [id, st] of Object.entries(sc.records || {})) seedRecord(Number(id), st);
    if (sc.offer) seedRecord(sc.offer, 'offered');
    if (sc.log) {
      researchLog.push(
        { t: NOW - 3 * HOUR - 12 * MIN, episodeId: 22, question: QUESTION.organisation('Corvane Robotics'), model: 'gemini-2.5-flash', search: true, auto: true, ok: true },
        { t: NOW - 5 * HOUR - 4 * MIN, episodeId: 24, question: QUESTION.product('Quillpad'), model: 'gemini-2.5-flash', search: false, auto: false, ok: true },
      );
    }
    researchLog.sort((a, b) => b.t - a.t);
    // Seeded entries for the same task stand for one send each.
    const seen = new Set();
    for (let i = researchLog.length - 1; i >= 0; i--) {
      const k = `${researchLog[i].episodeId}:${researchLog[i].question}`;
      if (seen.has(k)) researchLog.splice(i, 1);
      seen.add(k);
    }
    const counts = state.research.counts;
    counts.sent = Math.max(counts.sent, researchLog.length);
    counts.failed = researchLog.filter((x) => !x.ok).length;
    counts.offered = Math.max(counts.offered, records.size + 1);
    for (const [id, r] of records) {
      if (r.state === 'sending') {
        state.research.running += 1;
        setTimeout(() => finishSend(id, researchLog.find((x) => x.episodeId === id) || {}), 6000);
      }
    }
    refreshOffer();
  }

  // Opens the panel where a scenario is about (All tasks, a task, Settings), as a person would:
  // a task's row on Home if it is there, otherwise through "All tasks".
  function drive() {
    if (!sc.show) return;
    const [view, id] = sc.show.split(':');
    let clicked = false;
    const step = (n) => {
      if (view === 'settings') {
        const b = document.querySelector('button.icon-btn[aria-label="Settings"]');
        if (b && document.querySelector('.foot')) return void setTimeout(() => b.click(), 150);
      } else {
        const row = id && document.querySelector(`[data-ep="${id}"]`);
        if (row) return void row.click();
        const all = document.querySelector('[data-fk="all"]');
        if (all && !clicked) {
          all.click();
          clicked = true;
          if (!id) return;
        }
      }
      if (n < 60) setTimeout(() => step(n + 1), 100);
    };
    setTimeout(() => step(0), 250);
  }
  window.addEventListener('load', drive);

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
    raiseNudge,
    expireNudge,
    // Offers research for the Halden Fellowship task (or the first task that has a research entry), as the core would after it is left.
    offerResearch() {
      if (!state.research) return false;
      const id = [21, ...Object.keys(RESEARCH).map(Number)].find((x) => episodes.some((e) => e.id === x) && (!records.has(x) || records.get(x).state !== 'sending'));
      if (id == null) return false;
      records.delete(id);
      hiddenOffers.delete(id);
      seedRecord(id, 'offered');
      records.get(id).offeredT = Date.now();
      state.research.counts.offered += 1;
      refreshOffer();
      emitState();
      return true;
    },
    // The last requests the panel sent about reminders and research, for the preview page.
    lastRequests(n = 4) {
      return log
        .filter((x) => x.dir === 'in' && /^(nudge-action|set-nudge-options|ask|research-action|set-research-options)$/.test(x.msg.type))
        .slice(-n)
        .map((x) => x.msg);
    },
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
