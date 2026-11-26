// The made-up sites the scripted loop browses. Every page is served by
// Playwright's request routing at a real-looking address, so the filing rules
// see the hosts they key off (the inbox lives at mail.google.com, which the
// Email rule knows). Nothing reaches the network: run.mjs aborts every request
// that is not one of these pages. All names, addresses and text are invented.
//
//   SITES: { 'https://host/path': html }   looked up by origin + pathname
//   HOSTS: the hosts served here (anything else is aborted)

const STYLE = `
  body { font: 15px/1.5 -apple-system, system-ui, sans-serif; margin: 0; color: #1d1d1f; background: #fafafa; }
  header { background: var(--brand, #333); color: #fff; padding: 12px 24px; font-weight: 600; }
  main { max-width: 760px; margin: 24px auto; padding: 0 24px; }
  label { display: block; margin: 12px 0 4px; font-weight: 500; }
  input, textarea { width: 100%; box-sizing: border-box; padding: 8px; font: inherit; border: 1px solid #bbb; border-radius: 6px; }
  textarea { min-height: 90px; }
  button { margin-top: 16px; padding: 8px 16px; font: inherit; border: 0; border-radius: 6px; background: var(--brand, #333); color: #fff; cursor: pointer; }
  a { color: var(--brand, #333); }
  .card { background: #fff; border: 1px solid #e3e3e3; border-radius: 8px; padding: 16px; margin: 12px 0; }
  .row { display: flex; gap: 16px; } .row > * { flex: 1; }
  nav.side { width: 220px; border-right: 1px solid #ddd; background: #fff; padding: 12px; }
  .split { display: flex; min-height: calc(100vh - 48px); } .split main { flex: 1; margin: 0; padding: 24px; }
`;

function page({ title, brand, site, body, script = '' }) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>:root { --brand: ${brand}; } ${STYLE}</style></head>
<body><header>${site}</header>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;
}

// ---------- Acme jobs: a two-page application, and a review page reached later ----------
const JOBS = 'https://jobs.acmerobotics.test';
const jobs = (title, body) => page({ title: `${title} - Acme Robotics Careers`, brand: '#0b5cad', site: 'Acme Robotics Careers', body: `<main>${body}</main>` });

// ---------- Mail: a single-page inbox at the real Gmail host ----------
const MAILS = [
  {
    id: 'FMfcPkg', from: 'Parcelway', subject: 'Your order has shipped',
    body: 'Your order of a USB-C hub is on its way and should arrive on Thursday. Track it from your account page.',
  },
  {
    id: 'FMfcAcme', from: 'Acme Robotics Recruiting', subject: 'Complete your Acme Robotics application',
    body: 'Thanks for starting your application for the Robotics Software Intern role. Please add a short note on why you want to join, then review and submit your application by Friday.',
  },
  {
    id: 'FMfcNews', from: 'Campus Weekly', subject: 'This week on campus',
    body: 'Library hours change next week, and the robotics club meets on Wednesday evening.',
  },
];
const mailScript = `
  const MAILS = ${JSON.stringify(MAILS)};
  const main = document.querySelector('main');
  function render() {
    const id = location.hash.split('/')[1];
    const m = MAILS.find((x) => x.id === id);
    if (!m) {
      document.title = 'Inbox (3) - sam.rivera@example.test - Gmail';
      main.innerHTML = '<h2>Inbox</h2>' + MAILS.map((x) => '<div class="card"><a href="#inbox/' + x.id + '">' + x.from + ' — ' + x.subject + '</a></div>').join('');
    } else {
      document.title = m.subject + ' - sam.rivera@example.test - Gmail';
      main.innerHTML = '<p><a href="#inbox">Back to Inbox</a></p><h2>' + m.subject + '</h2><p><b>' + m.from + '</b></p><div class="card">' + m.body + '</div>' +
        '<label for="r">Reply</label><textarea id="r"></textarea><button type="button">Send</button>';
    }
  }
  addEventListener('hashchange', render);
  render();
`;

// ---------- Linkup chat: two conversations under one page title ----------
const CHATS = {
  priya: { name: 'Priya Natarajan', lines: ['Are we still doing the study group for the algorithms exam?', 'I booked room 204 for Thursday.'] },
  dan: { name: 'Dan Okafor', lines: ['Rent for December is due on the 1st.', 'Can you send your half before then?'] },
};
const chatScript = `
  const CHATS = ${JSON.stringify(CHATS)};
  const main = document.querySelector('main');
  function render() {
    const who = location.pathname.split('/')[2];
    const c = CHATS[who];
    document.title = 'Chat - Linkup'; // the same title for every conversation
    main.innerHTML = c
      ? '<h2>' + c.name + '</h2>' + c.lines.map((l) => '<div class="card">' + l + '</div>').join('') +
        '<label for="m">Message</label><input id="m"><button type="button" id="send">Send</button>'
      : '<p>Pick a conversation.</p>';
    const send = document.getElementById('send');
    if (send) send.onclick = () => { const i = document.getElementById('m'); if (i.value) { main.insertAdjacentHTML('beforeend', '<div class="card"><b>You:</b> ' + i.value.replace(/</g, '&lt;') + '</div>'); i.value = ''; } };
  }
  document.querySelectorAll('nav a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); render(); }));
  addEventListener('popstate', render);
  render();
`;
const chatPage = page({
  title: 'Chat - Linkup', brand: '#5b3cc4', site: 'Linkup',
  body: `<div class="split"><nav class="side"><p><b>Conversations</b></p>${Object.entries(CHATS)
    .map(([k, c]) => `<p><a href="/c/${k}">${c.name}</a></p>`)
    .join('')}</nav><main></main></div>`,
  script: chatScript,
});

// ---------- Laptop shopping and a notes doc ----------
const shop = page({
  title: 'Compare laptops: Aero 14 vs Nimbus 13 - Voltmart', brand: '#c4410b', site: 'Voltmart',
  body: `<main><h1>Compare laptops</h1><div class="row">
    <div class="card"><h2>Aero 14</h2><p id="aero">Aero 14: 16 GB RAM, 512 GB SSD, 1.4 kg, $1,099</p><p>Battery: up to 14 hours.</p></div>
    <div class="card"><h2>Nimbus 13</h2><p id="nimbus">Nimbus 13: 8 GB RAM, 256 GB SSD, 1.1 kg, $849</p><p>Battery: up to 11 hours.</p></div>
  </div><a href="/reviews/aero-14">Read Aero 14 reviews</a></main>`,
});
const shopReviews = page({
  title: 'Aero 14 reviews - Voltmart', brand: '#c4410b', site: 'Voltmart',
  body: `<main><h1>Aero 14 reviews</h1><div class="card">"Great keyboard, fan gets loud under load." 4 of 5</div><div class="card">"Battery lasts a full day of classes." 5 of 5</div></main>`,
});
const notes = page({
  title: 'Laptop shortlist - Jotpad', brand: '#2f7d4f', site: 'Jotpad',
  body: `<main><h1>Laptop shortlist</h1><label for="doc">Notes</label><textarea id="doc"></textarea></main>`,
});

// ---------- A news detour ----------
const news = page({
  title: 'Daily Ledger - Top stories', brand: '#222', site: 'Daily Ledger',
  body: `<main><h1>Top stories</h1><div class="card"><a href="/story/transit-fares">City council votes on transit fares</a></div><div class="card"><a href="/story/storm">Storm expected this weekend</a></div></main>`,
});
const story = page({
  title: 'Storm expected this weekend - Daily Ledger', brand: '#222', site: 'Daily Ledger',
  body: `<main><h1>Storm expected this weekend</h1><p>Heavy rain and wind are expected from Saturday morning. Officials advise securing outdoor furniture.</p></main>`,
});

// ---------- A bank: sensitive numbers in plain view, never typed ----------
const bank = page({
  title: 'Accounts - Harbor Credit Union', brand: '#0f6e6e', site: 'Harbor Credit Union',
  body: `<main><h1>Your accounts</h1>
    <div class="card"><b>Everyday Checking</b><p>Account number 000123456789 · Routing number 021000021</p><p>Available balance: $2,431.07</p></div>
    <div class="card"><b>Bills due</b><p>Lakeside Power: $86.40 due Dec 3</p><button type="button" onclick="this.textContent='Payment scheduled'">Pay Lakeside Power</button></div></main>`,
});

export const SITES = {
  'https://online.harborcu.test/accounts': bank,
  [`${JOBS}/apply`]: jobs('Apply: Robotics Software Intern', `
    <h1>Robotics Software Intern</h1><p>Step 1 of 3: About you</p>
    <form onsubmit="event.preventDefault(); location.href='/apply/experience'">
      <label for="name">Full name</label><input id="name" autocomplete="off">
      <label for="email">Email</label><input id="email" type="email" autocomplete="off">
      <label for="ssn">Social security number</label><input id="ssn" autocomplete="off">
      <button type="submit">Continue</button>
    </form>`),
  [`${JOBS}/apply/experience`]: jobs('Experience: Robotics Software Intern', `
    <h1>Robotics Software Intern</h1><p>Step 2 of 3: Experience</p>
    <label for="school">School</label><input id="school" autocomplete="off">
    <label for="proj">Most relevant project</label><textarea id="proj"></textarea>
    <button type="button" onclick="this.textContent='Saved'">Save and continue later</button>`),
  [`${JOBS}/apply/review`]: jobs('Review your application', `
    <h1>Review your application</h1><p>Step 3 of 3: Review</p>
    <form onsubmit="event.preventDefault(); document.querySelector('main').insertAdjacentHTML('beforeend', '<div class=card>Application submitted.</div>')">
      <label for="why">Why do you want to join Acme Robotics?</label><textarea id="why"></textarea>
      <button type="submit">Submit application</button>
    </form>`),
  'https://mail.google.com/mail/u/0/': page({ title: 'Inbox (3) - sam.rivera@example.test - Gmail', brand: '#c5221f', site: 'Mail', body: '<main></main>', script: mailScript }),
  'https://chat.linkup.test/c': chatPage,
  'https://chat.linkup.test/c/priya': chatPage,
  'https://chat.linkup.test/c/dan': chatPage,
  'https://www.voltmart.test/compare/aero-14-vs-nimbus-13': shop,
  'https://www.voltmart.test/reviews/aero-14': shopReviews,
  'https://jotpad.test/d/laptop-shortlist': notes,
  'https://dailyledger.test/': news,
  'https://dailyledger.test/story/storm': story,
};

export const HOSTS = new Set(Object.keys(SITES).map((u) => new URL(u).host));
