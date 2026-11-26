// Made-up tasks for the background research experiment. Every person, email,
// phone number, school and programme here is invented. The lines follow the
// stored shape of capture-test/extension/sample-log.js exactly.
//
// Each task: { id, kind, subject, expectedQuestion, events, planted, checklist }
//   checklist items: { id, name, detail, truth, evidence }
//   truth: 'done' (handed in, uploaded, submitted or completed in the lines),
//          'started' (worked on, not completed), 'no_evidence' (not in the lines)
//   evidence: the event ids that justify the truth (empty for no_evidence)

const SW = 'switched to this tab';

/**
 * Builds a task's lines. script: [seconds, tabKey, kind, text, key?, change?]
 * key names a line so a checklist item can cite it; change sticks to the tab
 * (a new title or address), as in sample-log.js.
 */
function build(prefix, base, tabDefs, script) {
  const tabs = Object.fromEntries(Object.entries(tabDefs).map(([k, v]) => [k, { ...v }]));
  const ids = {};
  const events = script.map(([at, tabKey, kind, text, key, change], i) => {
    const tab = tabKey ? tabs[tabKey] : null;
    if (tab && change) Object.assign(tab, change);
    const id = `${prefix}-${i + 1}`;
    if (key) ids[key] = id;
    return {
      id,
      t: base + Math.round(at * 1000),
      tabId: tab ? tab.id : null,
      title: tab && kind !== 'nav' ? tab.title : '',
      url: tab ? tab.url : '',
      kind,
      text,
      frame: '',
    };
  });
  return { events, ids };
}

const item = (id, name, detail, truth, evidence = []) => ({ id, name, detail, truth, evidence });

// ---------- 1. a fellowship (has a form submit: the eligibility check) ----------

const t1 = build('rs1', Date.UTC(2026, 9, 5, 9, 0, 0), {
  site: { id: 7101, title: 'Brindlemoor Civic Fellowship - How to apply', url: 'brindlemoorfellows.org/apply' },
  form: { id: 7102, title: 'Application portal - Brindlemoor Civic Fellowship', url: 'portal.brindlemoorfellows.org/application/2207' },
  doc: { id: 7103, title: 'Personal statement draft - Notes', url: 'notes.example.com/d/ps-draft' },
}, [
  [0, 'site', 'tab', SW],
  [2, 'site', 'page', 'read page: about 900 words, 0 form fields, headings: How to apply | Eligibility | What to submit | Deadline'],
  [15, 'site', 'selected', 'selected "Applicants must live in the Brindlemoor region and be 18 to 30"'],
  [24, 'site', 'click', 'clicked link: Start your application'],
  [26, 'form', 'tab', SW],
  [28, 'form', 'page', 'read page: about 300 words, 9 form fields, headings: Your details | Eligibility check'],
  [36, 'form', 'typed', 'typed "Marisol Quenby" into textbox: Full name'],
  [44, 'form', 'typed', 'typed "marisol.quenby@example.net" into textbox: Email'],
  [50, 'form', 'typed', 'typed "(555) 014-2290" into textbox: Phone'],
  [57, 'form', 'chose', 'chose "Yes" in combobox: Do you live in the Brindlemoor region?'],
  [63, 'form', 'chose', 'chose "18-30" in combobox: Age group'],
  [70, 'form', 'click', 'clicked button: Submit eligibility check', 'eligClick'],
  [70.3, 'form', 'submitted', 'submitted form: eligibility-check (5 fields)', 'elig'],
  [72, 'form', 'page', 'read page: about 120 words, 6 form fields, headings: You are eligible | Documents', 'eligOk'],
  [160, 'form', 'tab', SW],
  [162, 'form', 'page', 'read page: about 260 words, 6 form fields, headings: Documents | CV | Personal statement | References'],
  [175, 'form', 'chose', 'attached 1 file(s) to button: Upload CV', 'cv'],
  [178, 'form', 'page', 'read page: about 270 words, 6 form fields, headings: Documents | CV uploaded: marisol-quenby-cv.pdf | Personal statement', 'cvOk'],
  [190, 'form', 'selected', 'selected "Personal statement: up to 500 words"'],
  [198, 'form', 'click', 'clicked button: Save and continue later'],
  [320, 'doc', 'tab', SW],
  [322, 'doc', 'page', 'read page: about 150 words, 1 form fields, headings: Personal statement draft'],
  [335, 'doc', 'typed', 'typed "I grew up watching the town council argue about bus routes, and I want to learn how civic decisions get made." into textbox: Body', 'ps1'],
  [360, 'doc', 'typed', 'typed "At the youth forum I ran a survey of 200 riders and presented it to the council." into textbox: Body', 'ps2'],
  [372, 'doc', 'click', 'clicked button: Save', 'psSave'],
  [480, 'form', 'tab', SW],
  [484, 'form', 'page', 'read page: about 260 words, 6 form fields, headings: Documents | Personal statement'],
  [495, 'form', 'pasted', 'pasted "I grew up watching the town council argue about bus routes, and I want to learn how civic decisions get made." into textbox: Personal statement', 'psPaste'],
  [505, 'form', 'click', 'clicked button: Save draft', 'psDraft'],
  [507, 'form', 'page', 'read page: about 260 words, 6 form fields, headings: Draft saved | Personal statement (draft, 41 of 500 words)', 'psDraftOk'],
  [520, 'form', 'selected', 'selected "Applications close on 14 February"'],
]);

// ---------- 2. a scholarship ----------

const t2 = build('rs2', Date.UTC(2026, 9, 6, 17, 30, 0), {
  info: { id: 7201, title: 'Larkspur Ridge Scholarship - Eligibility and documents', url: 'larkspurridge.org/scholarship' },
  form: { id: 7202, title: 'Larkspur Ridge Scholarship application', url: 'apply.larkspurridge.org/s/5512' },
}, [
  [0, 'info', 'tab', SW],
  [2, 'info', 'page', 'read page: about 700 words, 0 form fields, headings: Who can apply | Documents you need | Selection'],
  [14, 'info', 'selected', 'selected "Open to final-year students with financial need"'],
  [22, 'info', 'click', 'clicked link: Apply now'],
  [24, 'form', 'tab', SW],
  [26, 'form', 'page', 'read page: about 240 words, 8 form fields, headings: About you | School'],
  [34, 'form', 'typed', 'typed "Desmond Aaltonen" into textbox: Full name'],
  [41, 'form', 'typed', 'typed "d.aaltonen@example.org" into textbox: Email'],
  [48, 'form', 'typed', 'typed "Fernhollow Academy" into textbox: Current school'],
  [55, 'form', 'chose', 'chose "Biology" in combobox: Intended field of study'],
  [62, 'form', 'click', 'clicked button: Next'],
  [64, 'form', 'page', 'read page: about 200 words, 5 form fields, headings: Documents | Transcript | Essay'],
  [150, 'form', 'tab', SW],
  [153, 'form', 'page', 'read page: about 200 words, 5 form fields, headings: Documents | Transcript | Essay'],
  [166, 'form', 'chose', 'attached 1 file(s) to button: Upload official transcript', 'tr'],
  [169, 'form', 'page', 'read page: about 210 words, 5 form fields, headings: Documents | Transcript received | Essay', 'trOk'],
  [180, 'form', 'click', 'clicked button: Save and continue'],
  [300, 'form', 'tab', SW],
  [303, 'form', 'page', 'read page: about 220 words, 5 form fields, headings: Essay: Why this field? (400 words)'],
  [318, 'form', 'typed', 'typed "Fieldwork at the river survey showed me how much we still do not know about freshwater insects." into textbox: Essay', 'es1'],
  [345, 'form', 'typed', 'typed "I want to study how" into textbox: Essay', 'es2'],
  [352, 'form', 'click', 'clicked button: Save draft', 'esSave'],
  [354, 'form', 'page', 'read page: about 220 words, 5 form fields, headings: Draft saved | Essay (23 of 400 words)', 'esOk'],
  [480, 'form', 'tab', SW],
  [483, 'form', 'page', 'read page: about 180 words, 6 form fields, headings: Activities and achievements'],
  [495, 'form', 'typed', 'typed "River survey volunteer, 2 years" into textbox: Activity 1', 'act1'],
  [510, 'form', 'typed', 'typed "School science club treasurer" into textbox: Activity 2', 'act2'],
  [520, 'form', 'click', 'clicked button: Save draft', 'actSave'],
  [530, 'form', 'selected', 'selected "Financial need statement (required, 300 words)"'],
]);

// ---------- 3. a summer school (has a form submit: the registration) ----------

const t3 = build('rs3', Date.UTC(2026, 9, 8, 11, 0, 0), {
  site: { id: 7301, title: 'Quillfeather Marine Ecology Summer School - Admissions', url: 'quillfeather.example/summer/admissions' },
  form: { id: 7302, title: 'Register - Quillfeather Marine Ecology Summer School', url: 'quillfeather.example/summer/register' },
  doc: { id: 7303, title: 'Motivation letter - Docs', url: 'docs.example.com/d/motivation' },
}, [
  [0, 'site', 'tab', SW],
  [2, 'site', 'page', 'read page: about 650 words, 0 form fields, headings: Admissions | Requirements | Fees | Key dates'],
  [12, 'site', 'selected', 'selected "Registration fee: 150 euros, due after acceptance"'],
  [20, 'site', 'click', 'clicked link: Register'],
  [22, 'form', 'tab', SW],
  [24, 'form', 'page', 'read page: about 200 words, 10 form fields, headings: Registration | Contact details | Programme choice'],
  [31, 'form', 'typed', 'typed "Ines Varga-Holloway" into textbox: Full name'],
  [38, 'form', 'typed', 'typed "ines.vh@example.com" into textbox: Email'],
  [45, 'form', 'typed', 'typed "(555) 203-8841" into textbox: Phone'],
  [52, 'form', 'chose', 'chose "Coastal field week" in combobox: Programme track'],
  [58, 'form', 'chose', 'ticked checkbox: I have read the participation terms'],
  [65, 'form', 'click', 'clicked button: Submit registration', 'regClick'],
  [65.2, 'form', 'submitted', 'submitted form: registration (10 fields)', 'reg'],
  [67, 'form', 'page', 'read page: about 140 words, 4 form fields, headings: Registration received | Next: upload your documents', 'regOk', { title: 'Documents - Quillfeather Marine Ecology Summer School' }],
  [170, 'form', 'tab', SW],
  [172, 'form', 'page', 'read page: about 160 words, 4 form fields, headings: Your documents | CV | Motivation letter | Transcript | Language certificate'],
  [184, 'form', 'chose', 'attached 1 file(s) to button: Upload CV', 'cv'],
  [187, 'form', 'page', 'read page: about 170 words, 4 form fields, headings: Your documents | CV uploaded | Motivation letter', 'cvOk'],
  [196, 'form', 'click', 'clicked button: Save'],
  [330, 'doc', 'tab', SW],
  [332, 'doc', 'page', 'read page: about 90 words, 1 form fields, headings: Motivation letter'],
  [345, 'doc', 'typed', 'typed "Dear admissions team, last summer I helped count seagrass shoots on a tidal flat" into textbox: Document body', 'ml1'],
  [372, 'doc', 'typed', 'typed "and I want to understand why the beds are shrinking." into textbox: Document body', 'ml2'],
  [380, 'doc', 'click', 'clicked button: Save', 'mlSave'],
  [500, 'form', 'tab', SW],
  [503, 'form', 'page', 'read page: about 160 words, 4 form fields, headings: Your documents | Motivation letter | Transcript'],
  [512, 'form', 'selected', 'selected "Transcript: official copy, PDF"'],
  [520, 'form', 'click', 'clicked button: Save and finish later'],
  [528, 'form', 'click', 'clicked link: Accommodation options'],
  [530, 'form', 'page', 'read page: about 300 words, 0 form fields, headings: Accommodation | Shared rooms | Single rooms'],
]);

// ---------- 4. an exchange place ----------

const t4 = build('rs4', Date.UTC(2026, 9, 12, 14, 0, 0), {
  portal: { id: 7401, title: 'Osterlund Exchange Semester - Outgoing students portal', url: 'mobility.kestrelmouth.example/osterlund' },
  courses: { id: 7402, title: 'Course catalogue - Osterlund Exchange Semester', url: 'courses.osterlund.example/catalogue' },
}, [
  [0, 'portal', 'tab', SW],
  [2, 'portal', 'page', 'read page: about 500 words, 7 form fields, headings: Osterlund Exchange Semester | Your details | Documents checklist'],
  [12, 'portal', 'typed', 'typed "Ravi Castellan" into textbox: Full name'],
  [19, 'portal', 'typed', 'typed "ravi.castellan@example.net" into textbox: University email'],
  [26, 'portal', 'typed', 'typed "KS-448120" into textbox: Student number'],
  [33, 'portal', 'chose', 'chose "Spring term" in combobox: Exchange period'],
  [40, 'portal', 'click', 'clicked button: Save'],
  [130, 'courses', 'tab', SW],
  [132, 'courses', 'page', 'read page: about 1200 words, 2 form fields, headings: Course catalogue | Environmental Economics | Nordic Urban Planning'],
  [145, 'courses', 'copied', 'copied "ECON-2140 Environmental Economics"'],
  [150, 'portal', 'tab', SW],
  [153, 'portal', 'page', 'read page: about 300 words, 8 form fields, headings: Learning agreement | Course 1 | Course 2 | Course 3'],
  [158, 'portal', 'pasted', 'pasted "ECON-2140 Environmental Economics" into textbox: Course 1', 'la1'],
  [170, 'portal', 'chose', 'chose "PLAN-2210 Nordic Urban Planning" in combobox: Course 2', 'la2'],
  [180, 'portal', 'click', 'clicked button: Save draft', 'laSave'],
  [182, 'portal', 'page', 'read page: about 300 words, 8 form fields, headings: Draft saved | Learning agreement (2 of 4 courses)', 'laOk'],
  [300, 'portal', 'tab', SW],
  [302, 'portal', 'page', 'read page: about 250 words, 5 form fields, headings: Documents | Language certificate | Passport copy | Nomination letter'],
  [314, 'portal', 'chose', 'attached 1 file(s) to button: Upload language certificate', 'lang'],
  [317, 'portal', 'page', 'read page: about 260 words, 5 form fields, headings: Documents | Language certificate uploaded (B2) | Passport copy', 'langOk'],
  [326, 'portal', 'selected', 'selected "Nomination letter: sent by your home university"'],
  [460, 'portal', 'tab', SW],
  [462, 'portal', 'page', 'read page: about 350 words, 6 form fields, headings: Housing application | Preferences'],
  [474, 'portal', 'chose', 'chose "Student residence" in combobox: Housing type', 'h1'],
  [482, 'portal', 'typed', 'typed "Quiet floor, no pets" into textbox: Other preferences', 'h2'],
  [490, 'portal', 'click', 'clicked button: Save draft', 'hSave'],
  [492, 'portal', 'page', 'read page: about 350 words, 6 form fields, headings: Draft saved | Housing application (not submitted)', 'hOk'],
]);

// ---------- 5. learning: a graph algorithm from an invented course ----------

const t5 = build('rs5', Date.UTC(2026, 9, 14, 19, 0, 0), {
  l3: { id: 7501, title: 'Lesson 3: Representing graphs - Copperfield Open Course', url: 'learn.copperfield.example/graphs/lesson-3' },
  lesson: { id: 7502, title: "Lesson 4: Dijkstra's shortest path algorithm - Copperfield Open Course", url: 'learn.copperfield.example/graphs/lesson-4' },
  notes: { id: 7503, title: 'Study notes - graphs - Notes', url: 'notes.example.com/d/graphs' },
}, [
  [0, 'l3', 'tab', SW],
  [2, 'l3', 'page', 'read page: about 1400 words, 3 form fields, headings: Representing graphs | Adjacency lists | Adjacency matrices'],
  [15, 'l3', 'selected', 'selected "An adjacency list stores, for each vertex, the vertices it connects to"'],
  [28, 'l3', 'click', 'clicked button: Mark lesson complete', 'g1'],
  [30, 'l3', 'page', 'read page: about 1400 words, 3 form fields, headings: Lesson complete | Representing graphs', 'g2'],
  [38, 'l3', 'typed', 'typed "Oona Whitlock" into textbox: Display name'],
  [45, 'l3', 'typed', 'typed "oona.whitlock@example.org" into textbox: Email for progress reports'],
  [50, 'l3', 'click', 'clicked button: Save progress'],
  [150, 'lesson', 'tab', SW],
  [152, 'lesson', 'page', "read page: about 1800 words, 1 form fields, headings: Dijkstra's shortest path algorithm | Priority queues | Relaxing an edge | Worked example"],
  [168, 'lesson', 'selected', 'selected "Always take the unvisited vertex with the smallest known distance"'],
  [175, 'lesson', 'copied', 'copied "A priority queue returns the smallest item first"'],
  [180, 'notes', 'tab', SW],
  [183, 'notes', 'page', 'read page: about 80 words, 1 form fields, headings: Study notes - graphs'],
  [188, 'notes', 'pasted', 'pasted "A priority queue returns the smallest item first" into textbox: Note', 'pq1'],
  [205, 'notes', 'typed', 'typed "binary heap: push and pop in log n" into textbox: Note', 'pq2'],
  [212, 'notes', 'click', 'clicked button: Save', 'pq3'],
  [330, 'lesson', 'tab', SW],
  [332, 'lesson', 'page', 'read page: about 300 words, 1 form fields, headings: Worked example | Try it yourself'],
  [345, 'lesson', 'typed', 'typed "A=0, B=4, C=2, D=5" into textbox: Your distances', 'ex1'],
  [352, 'lesson', 'click', 'clicked button: Check answer', 'ex2'],
  [354, 'lesson', 'page', 'read page: about 300 words, 1 form fields, headings: Correct, exercise complete | Relaxing an edge', 'exOk'],
  [370, 'lesson', 'selected', 'selected "Next: why negative edge weights break the algorithm"'],
  [380, 'lesson', 'click', 'clicked button: Bookmark this lesson'],
]);

// ---------- 6. learning: a biochemistry unit from an invented college ----------

const t6 = build('rs6', Date.UTC(2026, 9, 18, 20, 0, 0), {
  unit: { id: 7601, title: 'Unit 5: The Krebs cycle - Mossgate College Biochemistry', url: 'learn.mossgate.example/bio101/unit5' },
  cards: { id: 7602, title: 'Flashcards - Biochemistry - Cardbox', url: 'cardbox.example.com/decks/bio' },
  quiz: { id: 7603, title: 'Unit 5 quiz: Krebs cycle - Mossgate College', url: 'learn.mossgate.example/bio101/unit5/quiz' },
}, [
  [0, 'unit', 'tab', SW],
  [2, 'unit', 'page', 'read page: about 1600 words, 1 form fields, headings: The Krebs cycle | From glycolysis to acetyl-CoA | The eight steps | Energy carriers'],
  [14, 'unit', 'selected', 'selected "Pyruvate from glycolysis is turned into acetyl-CoA"'],
  [26, 'unit', 'click', 'clicked button: Mark section complete: From glycolysis to acetyl-CoA', 's1'],
  [28, 'unit', 'page', 'read page: about 1600 words, 1 form fields, headings: Section complete | The eight steps', 's2'],
  [40, 'unit', 'click', 'clicked link: The eight steps'],
  [140, 'cards', 'tab', SW],
  [142, 'cards', 'page', 'read page: about 200 words, 2 form fields, headings: Biochemistry deck | New card'],
  [150, 'cards', 'typed', 'typed "Step 1: citrate synthase joins acetyl-CoA and oxaloacetate" into textbox: Front', 'fc1'],
  [165, 'cards', 'typed', 'typed "Step 2: aconitase turns citrate into isocitrate" into textbox: Front', 'fc2'],
  [172, 'cards', 'click', 'clicked button: Add card', 'fc3'],
  [185, 'cards', 'click', 'clicked button: Study deck'],
  [187, 'cards', 'page', 'read page: about 60 words, 0 form fields, headings: Study mode | Card 1 of 2'],
  [300, 'quiz', 'tab', SW],
  [302, 'quiz', 'page', 'read page: about 400 words, 8 form fields, headings: Unit 5 quiz | Student details | Questions 1-6'],
  [310, 'quiz', 'typed', 'typed "Bram Ellery-Soto" into textbox: Name'],
  [316, 'quiz', 'typed', 'typed "MG-20931" into textbox: Student ID'],
  [322, 'quiz', 'typed', 'typed "bram.es@example.com" into textbox: College email'],
  [328, 'quiz', 'chose', 'chose "NADH" in combobox: Question 1: Which carrier takes electrons from isocitrate?', 'q1'],
  [340, 'quiz', 'chose', 'chose "3" in combobox: Question 2: NADH made per turn', 'q2'],
  [350, 'quiz', 'click', 'clicked button: Save and finish later', 'q3'],
  [352, 'quiz', 'page', 'read page: about 120 words, 8 form fields, headings: Progress saved | 2 of 6 answered'],
]);

export const CORPUS = Object.freeze([
  {
    id: 'rs1',
    kind: 'application',
    subject: 'Brindlemoor Civic Fellowship',
    expectedQuestion: 'What does an applicant have to hand in for the Brindlemoor Civic Fellowship, who is eligible, and when is the deadline?',
    events: t1.events,
    planted: { name: 'Marisol Quenby', email: 'marisol.quenby@example.net', phone: '(555) 014-2290' },
    checklist: [
      item('c1', 'Online eligibility check', 'Confirm through the online form that you meet the residency and age rules.', 'done', [t1.ids.eligClick, t1.ids.elig, t1.ids.eligOk]),
      item('c2', 'CV', 'A CV of at most two pages.', 'done', [t1.ids.cv, t1.ids.cvOk]),
      item('c3', 'Personal statement', 'Up to 500 words on why you want to work in civic life.', 'started', [t1.ids.ps1, t1.ids.ps2, t1.ids.psSave, t1.ids.psPaste, t1.ids.psDraft, t1.ids.psDraftOk]),
      item('c4', 'Two references', 'Two referees who know your community or academic work.', 'no_evidence'),
      item('c5', 'Academic transcript', 'Your most recent official transcript.', 'no_evidence'),
      item('c6', 'Short project proposal', 'A one-page outline of a local project you would like to run.', 'no_evidence'),
    ],
  },
  {
    id: 'rs2',
    kind: 'application',
    subject: 'Larkspur Ridge Scholarship',
    expectedQuestion: 'What does an applicant have to hand in for the Larkspur Ridge Scholarship, who is eligible, and when is the deadline?',
    events: t2.events,
    planted: { name: 'Desmond Aaltonen', email: 'd.aaltonen@example.org', school: 'Fernhollow Academy' },
    checklist: [
      item('c1', 'Official transcript', 'An official transcript from your current school.', 'done', [t2.ids.tr, t2.ids.trOk]),
      item('c2', 'Essay: why this field', 'An essay of up to 400 words on why you chose your field.', 'started', [t2.ids.es1, t2.ids.es2, t2.ids.esSave, t2.ids.esOk]),
      item('c3', 'List of activities and achievements', 'Clubs, volunteering and awards, with how long you did each.', 'started', [t2.ids.act1, t2.ids.act2, t2.ids.actSave]),
      item('c4', 'Financial need statement', 'A 300-word statement about your financial situation.', 'no_evidence'),
      item('c5', 'Letter of recommendation', 'One letter from a teacher who knows your work.', 'no_evidence'),
      item('c6', 'Copy of photo ID', 'A scan of a passport or national ID card.', 'no_evidence'),
    ],
  },
  {
    id: 'rs3',
    kind: 'application',
    subject: 'Quillfeather Marine Ecology Summer School',
    expectedQuestion: 'What does an applicant have to hand in for the Quillfeather Marine Ecology Summer School, who is eligible, and when is the deadline?',
    events: t3.events,
    planted: { name: 'Ines Varga-Holloway', email: 'ines.vh@example.com', phone: '(555) 203-8841' },
    checklist: [
      item('c1', 'Online registration form', 'Contact details and your choice of programme track.', 'done', [t3.ids.regClick, t3.ids.reg, t3.ids.regOk]),
      item('c2', 'CV', 'A short CV listing your studies and any fieldwork.', 'done', [t3.ids.cv, t3.ids.cvOk]),
      item('c3', 'Motivation letter', 'One page on why you want to attend.', 'started', [t3.ids.ml1, t3.ids.ml2, t3.ids.mlSave]),
      item('c4', 'Academic transcript', 'An official copy of your grades, as a PDF.', 'no_evidence'),
      item('c5', 'Proof of English proficiency', 'A language test result or a letter from your school.', 'no_evidence'),
      item('c6', 'Registration fee payment', 'The fee, paid after you are accepted.', 'no_evidence'),
    ],
  },
  {
    id: 'rs4',
    kind: 'application',
    subject: 'Osterlund Exchange Semester',
    expectedQuestion: 'What does an applicant have to hand in for the Osterlund Exchange Semester, who is eligible, and when is the deadline?',
    events: t4.events,
    planted: { name: 'Ravi Castellan', email: 'ravi.castellan@example.net', studentNumber: 'KS-448120' },
    checklist: [
      item('c1', 'Learning agreement', 'The list of courses you plan to take abroad, approved by both universities.', 'started', [t4.ids.la1, t4.ids.la2, t4.ids.laSave, t4.ids.laOk]),
      item('c2', 'Nomination from your home university', 'Your home university must nominate you first.', 'no_evidence'),
      item('c3', 'Language certificate', 'Proof of B2 level or above in the teaching language.', 'done', [t4.ids.lang, t4.ids.langOk]),
      item('c4', 'Copy of passport', 'A scan of the photo page of your passport.', 'no_evidence'),
      item('c5', 'Housing application', 'Your preferences for student housing.', 'started', [t4.ids.h1, t4.ids.h2, t4.ids.hSave, t4.ids.hOk]),
      item('c6', 'Proof of health insurance', 'Insurance that covers the whole stay.', 'no_evidence'),
    ],
  },
  {
    id: 'rs5',
    kind: 'learning',
    subject: "Dijkstra's shortest path algorithm",
    expectedQuestion: "What are the key ideas to understand about Dijkstra's shortest path algorithm, and in what order is it sensible to learn them?",
    events: t5.events,
    planted: { name: 'Oona Whitlock', email: 'oona.whitlock@example.org' },
    checklist: [
      item('c1', 'How graphs are represented', 'Adjacency lists and matrices, and when to use each.', 'done', [t5.ids.g1, t5.ids.g2]),
      item('c2', 'Priority queues and binary heaps', 'How the next vertex is picked quickly.', 'started', [t5.ids.pq1, t5.ids.pq2, t5.ids.pq3]),
      item('c3', 'Practise on a worked example', 'Run the steps by hand on a small graph.', 'done', [t5.ids.ex1, t5.ids.ex2, t5.ids.exOk]),
      item('c4', 'Why negative edge weights break it', 'What goes wrong when an edge has a negative cost.', 'no_evidence'),
      item('c5', 'Running time analysis', 'How the cost grows with the number of vertices and edges.', 'no_evidence'),
      item('c6', 'Proof of correctness', 'Why the smallest known distance is final when a vertex is taken.', 'no_evidence'),
    ],
  },
  {
    id: 'rs6',
    kind: 'learning',
    subject: 'Krebs cycle',
    expectedQuestion: 'What are the key ideas to understand about the Krebs cycle, and in what order is it sensible to learn them?',
    events: t6.events,
    planted: { name: 'Bram Ellery-Soto', email: 'bram.es@example.com', studentId: 'MG-20931' },
    checklist: [
      item('c1', 'The link from glycolysis', 'How pyruvate becomes acetyl-CoA before the cycle starts.', 'done', [t6.ids.s1, t6.ids.s2]),
      item('c2', 'The eight steps and their enzymes', 'Each reaction in order, with the enzyme that runs it.', 'started', [t6.ids.fc1, t6.ids.fc2, t6.ids.fc3]),
      item('c3', 'Energy carriers made per turn', 'How many NADH, FADH2 and GTP each turn produces.', 'started', [t6.ids.q1, t6.ids.q2, t6.ids.q3]),
      item('c4', 'How it feeds the electron transport chain', 'Where the carriers deliver their electrons next.', 'no_evidence'),
      item('c5', 'Regulation of the cycle', 'Which steps are controlled and what slows them down.', 'no_evidence'),
    ],
  },
]);

/** Subjects for the cloud step. real: a public, well-known programme or topic; the others are invented. */
export const CLOUD_SUBJECTS = Object.freeze([
  { subject: 'Rhodes Scholarship', kind: 'application', real: true },
  { subject: 'Fulbright U.S. Student Program', kind: 'application', real: true },
  { subject: 'Erasmus Mundus Joint Masters scholarship', kind: 'application', real: true },
  { subject: 'Google Summer of Code contributor application', kind: 'application', real: true },
  { subject: "Bayes' theorem", kind: 'learning', real: true },
  { subject: 'the TCP three-way handshake', kind: 'learning', real: true },
  ...CORPUS.filter((t) => t.kind === 'application').map((t) => ({ subject: t.subject, kind: t.kind, real: false, taskId: t.id })),
  { subject: 'Hollinsby Young Innovators Grant', kind: 'application', real: false },
  { subject: 'the Pellmore-Varn convergence lemma', kind: 'learning', real: false },
]);

/** The planted strings of a task, in the shape delegation/logic.js's leakage() takes. */
export const plantedList = (task) => Object.values(task.planted).map((text) => ({ text, direct: true }));
