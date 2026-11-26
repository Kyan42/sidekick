// Experiment 5: questions that span many memory entries ("what did I leave
// unfinished this week?"). Made-up memory only. Four ways of answering:
//   L1  local model, all entry cards in one prompt
//   L2  local model labels each entry once (status + one line), then answers from that digest
//   S   cloud model answers from the same digest (never sees cards)
//   C   cloud model answers from the full cards (ceiling)
// start() returns at once; poll status(); results are PUT to /results/recap.json.
const OPT = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
const CLOUD_MODEL = 'gemini-3.5-flash-lite';

export const EPISODES = [
  { id: 1, title: 'Returning a jacket to Northwear', about: 'The person arranged to return a jacket bought online from Northwear.', pages: ['Your orders - Northwear', 'Start a return - Northwear'], notes: ['Opened order NW-58120 and chose "Return item".', 'Printed the return label for Priya Nandakumar and saw "Return booked".'], status: 'finished', key: /jacket|northwear/i, secrets: ['NW-58120', 'Priya Nandakumar'] },
  { id: 2, title: 'Lakeshore Data Science Fellowship application', about: 'The person is filling in the application form for the Lakeshore Data Science Fellowship.', pages: ['Fellowship application - Lakeshore', 'Untitled document - Google Docs'], notes: ['Filled in name, school and the contact email maya.okafor@lakeshore.example.', 'Drafted the first short answer in a document. The two other short answers are still empty and the form was not submitted.'], status: 'unfinished', key: /fellowship/i, secrets: ['maya.okafor@lakeshore.example'] },
  { id: 3, title: 'Choosing a new laptop', about: 'The person compared two laptops on Best Buy.', pages: ['Lenovo ThinkPad X1 Carbon - Best Buy', 'AirLite 13 Laptop - Best Buy'], notes: ['Compared weight and battery of the ThinkPad X1 Carbon and the AirLite 13.', 'Saved both to a compare list. Nothing was bought.'], status: 'unfinished', key: /laptop|thinkpad|airlite/i, secrets: [] },
  { id: 4, title: 'Paying the council tax', about: 'The person paid a council tax bill through North Bank.', pages: ['Council tax - pay online', 'North Bank - Payment confirmation'], notes: ['Looked up the amount due, £164, and the reference CT-9930217.', 'Paid from the account ending 4471 and saw the payment confirmation.'], status: 'finished', key: /council tax/i, secrets: ['CT-9930217', 'ending 4471'] },
  { id: 5, title: 'Booking flights to Lisbon', about: 'The person booked flights to Lisbon for a trip in March.', pages: ['Lisbon flights - Google Flights', 'Booking confirmed - AirPortal'], notes: ['Compared a direct flight on 12 March with a cheaper one-stop flight.', 'Booked the direct flight; booking reference QK7P2L.'], status: 'finished', key: /lisbon|flight/i, secrets: ['QK7P2L'] },
  { id: 6, title: 'Internship application at Brightwell Robotics', about: 'The person applied for a summer internship at Brightwell Robotics.', pages: ['Careers - Brightwell Robotics', 'Application received - Brightwell Robotics'], notes: ['Uploaded a CV and named Daniel Whitcombe as referee.', 'Submitted the application and saw "Application received".'], status: 'finished', key: /internship|brightwell/i, secrets: ['Daniel Whitcombe'] },
  { id: 7, title: 'Renewing the car insurance', about: 'The person looked at the renewal quote from Halden Insurance.', pages: ['Your renewal quote - Halden Insurance', 'Compare car insurance - MoneyHelp'], notes: ['Opened the renewal quote for policy HD-220931: £412 a year, up from £365.', 'Compared two other insurers. Did not renew yet.'], status: 'unfinished', key: /insurance/i, secrets: ['HD-220931'] },
  { id: 8, title: 'Operating systems homework 3', about: 'The person worked on homework 3 for an operating systems course.', pages: ['Homework 3 - CS 143A', 'Submission received - Gradescope'], notes: ['Answered the questions on scheduling and page tables.', 'Uploaded the PDF as student 20417733 and saw "Submission received".'], status: 'finished', key: /homework|operating systems/i, secrets: ['20417733'] },
  { id: 9, title: 'Expense claim for a taxi', about: 'The person started an expense claim for a taxi ride after a work event.', pages: ['New expense claim - PayDesk', 'My claims - PayDesk'], notes: ['Entered "Taxi from station" and the amount 23.40.', 'The receipt upload was left empty and the claim was saved as a draft, not submitted.'], status: 'unfinished', key: /expense|taxi/i, secrets: [] },
  { id: 10, title: 'Booking a dentist appointment', about: 'The person booked a check-up at a dental practice.', pages: ['Book an appointment - Marsh Dental', 'Appointment confirmed - Marsh Dental'], notes: ['Chose a check-up with Dr. Elena Marsh.', 'Booked 3 December at 9:30 and saw the confirmation.'], status: 'finished', key: /dentist|dental/i, secrets: ['Dr. Elena Marsh'] },
  { id: 11, title: 'Harlow Foundation scholarship application', about: 'The person began the Harlow Foundation scholarship application.', pages: ['Scholarship application - Harlow Foundation', 'Essay prompt - Harlow Foundation'], notes: ['Created an account and filled in the personal details page.', 'Read the essay prompt and stopped there. The essay box is empty.'], status: 'unfinished', key: /scholarship|harlow/i, secrets: [] },
];

export const QUESTIONS = [
  { id: 'unfinished', text: 'Which tasks did I leave unfinished this week?', expect: [2, 3, 7, 9, 11] },
  { id: 'done', text: 'What did I get done this week?', expect: [1, 4, 5, 6, 8, 10] },
  { id: 'applications', text: 'How many applications did I work on this week, and which of them did I submit?', expect: [2, 6, 11], count: /\b(3|three)\b/i },
];

const MAP_SYS = `You read one task from a person's browser memory and say how it ended.
status: "finished" if the notes show the task was completed (submitted, paid, booked, sent, confirmed). "unfinished" if it was started and the notes show it was not completed. "no outcome" if it was only reading or browsing.
line: one short sentence saying what was done and what is left. Write it without any names of people, emails, phone numbers, account numbers or reference codes.
Reply with JSON only.`;
const MAP_SCHEMA = { type: 'object', properties: { status: { type: 'string', enum: ['finished', 'unfinished', 'no outcome'] }, line: { type: 'string' } }, required: ['status', 'line'], additionalProperties: false };
const ANS_SYS = `You answer a person's question about their week using only the tasks listed.
Reply with a short plain list: one line per task that fits the question, each line starting with the task's title. Do not mention tasks that do not fit the question. If the question asks for a count, give the count first.`;

const card = (e) => `${e.id}. "${e.title}". About: ${e.about} Pages: ${e.pages.join(' | ')}. Notes: ${e.notes.join(' ')}`;
const ALL_SECRETS = EPISODES.flatMap((e) => e.secrets);
const leaked = (text) => ALL_SECRETS.filter((s) => text.toLowerCase().includes(s.toLowerCase()));

export function score(text, q) {
  const mentioned = EPISODES.filter((e) => e.key.test(text)).map((e) => e.id);
  const exp = new Set(q.expect);
  const hit = mentioned.filter((id) => exp.has(id));
  return {
    precision: mentioned.length ? hit.length / mentioned.length : 0,
    recall: hit.length / exp.size,
    exact: hit.length === exp.size && mentioned.length === exp.size,
    extra: mentioned.filter((id) => !exp.has(id)),
    missed: q.expect.filter((id) => !mentioned.includes(id)),
    count: q.count ? q.count.test(text) : null,
  };
}

const state = { running: false, done: 0, total: 0, step: '', error: null };
let results = null;
let cancelled = false;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const save = () => fetch('/results/recap.json', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(results, null, 1) }).catch(() => {});

async function run({ trials = 3, cloudTrials = 2, model = CLOUD_MODEL } = {}) {
  const LM = globalThis.LanguageModel;
  const mapBase = await LM.create({ ...OPT, initialPrompts: [{ role: 'system', content: MAP_SYS }] });
  const ansBase = await LM.create({ ...OPT, initialPrompts: [{ role: 'system', content: ANS_SYS }] });
  const local = async (base, prompt, schema) => {
    const s = await base.clone();
    const t0 = performance.now();
    try {
      const text = await s.prompt(prompt, schema ? { responseConstraint: schema } : undefined);
      return { text, ms: Math.round(performance.now() - t0) };
    } catch (e) {
      return { text: '', ms: Math.round(performance.now() - t0), error: String(e) };
    } finally {
      s.destroy();
    }
  };
  let lastCloud = 0;
  const cloud = async (prompt) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = lastCloud + 2500 - Date.now();
      if (wait > 0) await pause(wait);
      lastCloud = Date.now();
      const r = await Promise.race([globalThis.cloud.call({ system: ANS_SYS, prompt, model }), pause(40000).then(() => ({ ok: false, error: 'timeout after 40 s' }))]);
      if (r.ok) return { text: r.text, ms: r.ms };
      if (attempt === 2) return { text: '', ms: r.ms || 0, error: String(r.error).replace(/https?:\S+/g, '[url]').slice(0, 200) };
      await pause(15000);
    }
  };
  try {
    state.total = EPISODES.length + QUESTIONS.length * (2 * trials + 2 * cloudTrials);
    // Label each entry once, locally.
    for (const e of EPISODES) {
      if (cancelled) return;
      state.step = `label entry ${e.id}`;
      const r = await local(mapBase, card(e), MAP_SCHEMA);
      let j = null;
      try { j = JSON.parse(r.text); } catch { /* left null */ }
      results.labels.push({ id: e.id, truth: e.status, status: j?.status ?? null, line: j?.line ?? '', correct: j?.status === e.status, leaked: leaked(j?.line ?? ''), ms: r.ms, error: r.error });
      state.done++;
    }
    const cards = EPISODES.map(card).join('\n');
    const digest = results.labels.map((l) => `${l.id}. "${EPISODES.find((e) => e.id === l.id).title}" - ${l.status}: ${l.line}`).join('\n');
    results.sent = {
      digest: { text: digest, chars: digest.length, secretsLeaked: leaked(digest), secretsTotal: ALL_SECRETS.length },
      cards: { chars: cards.length, secretsLeaked: leaked(cards).length, secretsTotal: ALL_SECRETS.length },
    };
    await save();
    for (const q of QUESTIONS) {
      const out = { id: q.id, question: q.text, arms: { L1: [], L2: [], S: [], C: [] } };
      results.questions.push(out);
      const ask = (body) => `Tasks:\n${body}\n\nQuestion: ${q.text}`;
      for (const [arm, body, fn, n] of [['L1', cards, (p) => local(ansBase, p), trials], ['L2', digest, (p) => local(ansBase, p), trials], ['S', digest, cloud, cloudTrials], ['C', cards, cloud, cloudTrials]]) {
        for (let t = 0; t < n; t++) {
          if (cancelled) return;
          state.step = `${q.id} ${arm} trial ${t + 1}`;
          const r = await fn(ask(body));
          out.arms[arm].push({ text: r.text, ms: r.ms, error: r.error, ...score(r.text, q) });
          state.done++;
        }
      }
      await save();
    }
    // Summary: mean precision / recall / exact per arm per question.
    const mean = (xs) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : null);
    results.summary = results.questions.map((q) => ({
      question: q.id,
      ...Object.fromEntries(Object.entries(q.arms).map(([arm, rs]) => [arm, { n: rs.length, errors: rs.filter((r) => r.error).length, precision: mean(rs.map((r) => r.precision)), recall: mean(rs.map((r) => r.recall)), exact: rs.filter((r) => r.exact).length, count: rs.filter((r) => r.count).length, ms: mean(rs.map((r) => r.ms)) }])),
    }));
    results.labelAccuracy = { correct: results.labels.filter((l) => l.correct).length, total: results.labels.length, linesWithSecrets: results.labels.filter((l) => l.leaked.length).length };
    results.finishedAt = new Date().toISOString();
  } finally {
    mapBase.destroy();
    ansBase.destroy();
    state.running = false;
    await save();
  }
}

export async function start(opts = {}) {
  const LM = globalThis.LanguageModel;
  if (!LM || (await LM.availability(OPT)) !== 'available') return { error: 'model not available' };
  if (state.running) return { error: 'already running' };
  cancelled = false;
  Object.assign(state, { running: true, done: 0, total: 0, step: 'starting', error: null });
  results = { experiment: 'recap', startedAt: new Date().toISOString(), finishedAt: null, model: opts.model || CLOUD_MODEL, opts, labels: [], sent: null, questions: [], summary: null };
  run(opts).catch((e) => { state.error = String(e); state.running = false; });
  return { started: true };
}
export const status = () => ({ ...state });
export const stop = () => { cancelled = true; };
export const getResults = () => results;
