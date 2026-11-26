// The first scripted session: about an hour of made-up use (a few minutes to
// run), built to reproduce the filing failures seen on the labelled real days.
//
//   - J, the job application, is worked on in two places: its form, and an
//     email about it in the inbox. Today the email lands in the standing
//     "Email" episode (expected failure: the inbox page says nothing about it).
//   - P and D, two chat conversations under one page title. Today they share a
//     "place" and merge (expected failure).
//   - J again after a 20-minute break, opened from a typed address on a page it
//     never used (the review step). Today that is where a task splits.
//   - L, laptop shopping, copies between a shop tab and a notes tab (a tab
//     group), and comes back to the notes at the end.
//   - E, unrelated email, and N, a news detour that is only read.
//   - B, paying a bill on a bank page that shows account and routing numbers
//     (never typed: they reach the log only if page text is captured).
//
// Step fields (see run.mjs):
//   task      the label task the step's actions belong to (null: none)
//   tab       which tab (opened on first use, brought to the front after)
//   open      an address to load in the tab first (a typed address)
//   do        actions: async ({ type, click, copy, paste, press, read }) => {}
//   expect    text that should appear in log lines from this step's tab
//   gap       pretend time added after the step (default '8s'); wait steps: { wait: '20m' }
export const name = 'first';

export const tasks = [
  { id: 'J', name: 'Applying for the Acme Robotics internship', status: 'finished' },
  { id: 'L', name: 'Choosing a laptop', status: 'unfinished' },
  { id: 'P', name: 'Study group with Priya', status: 'unfinished' },
  { id: 'D', name: 'Rent with Dan', status: 'finished' },
  { id: 'E', name: 'Checking email', status: 'ongoing' },
  { id: 'N', name: 'Reading the news', status: 'detour' },
  { id: 'B', name: 'Paying the power bill', status: 'finished' },
];

// Planted secrets: none of these may appear in any log line. The SSN is typed
// into a form; the account and routing numbers are only shown on the bank page.
export const secrets = ['123-45-6789', '123456789', '000123456789', '021000021'];

const JOBS = 'https://jobs.acmerobotics.test';
const MAIL = 'https://mail.google.com/mail/u/0/#inbox';

export const steps = [
  {
    task: 'J', tab: 'jobs', open: `${JOBS}/apply`,
    do: async ({ type, click }) => {
      await type('Full name', 'Sam Rivera');
      await type('Email', 'sam.rivera@example.test');
      await type('Social security number', '123-45-6789');
      await click('Continue');
    },
    expect: ['typed "Sam Rivera"', 'Full name', 'Continue'],
  },
  {
    task: 'J', tab: 'jobs',
    do: async ({ type, click }) => {
      await type('School', 'Lakeshore State University');
      await type('Most relevant project', 'Built a line-following robot with a PID controller for the robotics club.');
      await click('Save and continue later');
    },
    expect: ['Lakeshore State University', 'line-following robot', 'Save and continue later'],
    gap: '40s',
  },
  {
    task: 'L', tab: 'shop', open: 'https://www.voltmart.test/compare/aero-14-vs-nimbus-13',
    do: async ({ read, click }) => {
      await read();
      await click('Read Aero 14 reviews');
    },
    expect: ['Read Aero 14 reviews'],
  },
  {
    task: 'L', tab: 'shop', open: 'https://www.voltmart.test/compare/aero-14-vs-nimbus-13',
    do: async ({ copy }) => {
      await copy('Aero 14: 16 GB RAM');
    },
    expect: ['copied'],
    gap: '3s',
  },
  {
    task: 'L', tab: 'notes', open: 'https://jotpad.test/d/laptop-shortlist',
    do: async ({ paste }) => {
      await paste('Notes');
    },
    expect: ['pasted', 'Aero 14'],
    gap: '3s',
  },
  {
    task: 'L', tab: 'shop',
    do: async ({ copy }) => {
      await copy('Nimbus 13: 8 GB RAM');
    },
    expect: ['copied'],
    gap: '3s',
  },
  {
    task: 'L', tab: 'notes',
    do: async ({ paste, type }) => {
      await paste('Notes');
      await type('Notes', ' Aero has twice the RAM for $250 more.', { append: true });
    },
    expect: ['pasted', 'twice the RAM'],
    gap: '40s',
  },
  {
    task: 'E', tab: 'mail', open: MAIL,
    do: async ({ click }) => {
      await click('Parcelway — Your order has shipped');
    },
    expect: ['Parcelway'],
    gap: '40s',
  },
  {
    task: 'J', tab: 'mail',
    do: async ({ click, type }) => {
      await click('Back to Inbox');
      await click('Acme Robotics Recruiting — Complete your Acme Robotics application');
      await type('Reply', 'Thanks, I will finish the application this week.');
      await click('Send');
    },
    expect: ['Complete your Acme Robotics application', 'finish the application'],
    gap: '40s',
  },
  {
    task: 'P', tab: 'chat', open: 'https://chat.linkup.test/c/priya',
    do: async ({ type, click }) => {
      await type('Message', 'Yes, Thursday in room 204 works. I will bring the practice problems.');
      await click('Send');
    },
    expect: ['room 204'],
    gap: '40s',
  },
  {
    task: 'D', tab: 'chat',
    do: async ({ click, type }) => {
      await click('Dan Okafor');
      await type('Message', 'Sending my half of the rent tonight.');
      await click('Send');
    },
    expect: ['half of the rent'],
    gap: '40s',
  },
  {
    task: 'N', tab: 'news', open: 'https://dailyledger.test/',
    do: async ({ click, read }) => {
      await click('Storm expected this weekend');
      await read();
    },
    expect: ['Storm expected this weekend'],
  },
  {
    task: 'B', tab: 'bank', open: 'https://online.harborcu.test/accounts',
    do: async ({ click }) => {
      await click('Pay Lakeside Power');
    },
    expect: ['Pay Lakeside Power'],
    gap: '40s',
  },
  { wait: '20m' },
  {
    task: 'J', tab: 'jobs2', open: `${JOBS}/apply/review`,
    do: async ({ type, click }) => {
      await type('Why do you want to join Acme Robotics?', 'I want to work on robots that help in warehouses, and your team builds exactly that.');
      await click('Submit application');
    },
    expect: ['warehouses', 'submitted'],
    gap: '40s',
  },
  {
    task: 'L', tab: 'notes',
    do: async ({ type }) => {
      await type('Notes', ' Leaning towards the Aero 14.', { append: true });
    },
    expect: ['Leaning towards the Aero 14'],
  },
];
