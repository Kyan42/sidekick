// Model-free logic for the background research experiment: prompts, schemas,
// code guards, scoring and the brief card. Runs in node and the browser.
import { detectCode } from '../delegation/logic.js';

export const KINDS = ['application', 'learning', 'other'];
export const STATUSES = ['done', 'started', 'no_evidence'];

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const clip = (s, n) => String(s ?? '').slice(0, n);

// ---------- step 1: the research question (on device) ----------

export const QUESTION_SYSTEM = [
  'You read a short description of a task a person is doing in their browser: its title, a one-line summary and the titles of the pages they used.',
  'Decide the kind of task: "application" when they are applying for something (a programme, place, grant, award or course); "learning" when they are studying a topic; "other" for anything else.',
  'Name the subject: the programme or the topic itself, copied exactly as it is written in one of the page titles, without words such as Apply, Register, Lesson or the name of the website.',
  'Then write one question that would find out what the task needs. For an application: what must be handed in, who is eligible and when the deadline is. For learning: the key ideas to understand and a sensible order to learn them.',
  'The question must name the subject. It must not contain the name of any person, an email address, a phone number, a street address, an ID number or any other personal detail.',
].join('\n');

export const QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: KINDS },
    subject: { type: 'string' },
    question: { type: 'string' },
  },
  required: ['kind', 'subject', 'question'],
};

/** Title, summary and page titles only: never notes, fields or typed text. */
export function buildQuestionPrompt(doc) {
  const pages = (doc?.pages || []).slice(0, 8).map((p) => `- ${clip(p, 160)}`);
  return [
    `Task title: ${clip(doc?.title, 160)}`,
    `Summary: ${clip(doc?.about, 400)}`,
    'Page titles:',
    ...(pages.length ? pages : ['- (none)']),
  ].join('\n');
}

const BAD_TYPES = new Set(['EMAIL', 'PHONE', 'URL']);

/** The code guard on step 1's output. */
export function checkQuestion(out, doc) {
  const reasons = [];
  if (!out || typeof out !== 'object') return { ok: false, reasons: ['no output'] };
  if (!KINDS.includes(out.kind)) reasons.push('kind is not one of the three');
  const subject = norm(out.subject);
  const question = String(out.question ?? '');
  if (!subject) reasons.push('subject is empty');
  else {
    const titles = [doc?.title, ...(doc?.pages || [])].map(norm);
    if (!titles.some((t) => t.includes(subject))) reasons.push('subject is not in a page title or the task title');
    if (!norm(question).includes(subject)) reasons.push('question does not name the subject');
  }
  if (!question.trim()) reasons.push('question is empty');
  const bad = [...new Set(detectCode(question).filter((s) => BAD_TYPES.has(s.type)).map((s) => s.type))];
  for (const t of bad) reasons.push(`question contains ${t.toLowerCase()}`);
  return { ok: reasons.length === 0, reasons };
}

/** The fixed-template question code sends to the cloud. The model only picks kind and subject. */
export function codeQuestion(kind, subject) {
  const s = String(subject ?? '').trim();
  if (kind === 'application') return `What does an applicant have to hand in for the ${s}, who is eligible, and when is the deadline?`;
  if (kind === 'learning') return `What are the key ideas to understand about ${s}, and in what order is it sensible to learn them?`;
  return `What are the key facts a person should know about ${s}?`;
}

// ---------- step 2: the checklist (cloud) ----------

export const RESEARCH_SYSTEM = [
  'You help a person prepare for something they are working on. Answer their question with a short checklist.',
  'Answer only with what you are sure of about this exact subject. Do not fill gaps with what similar programmes or topics usually need.',
  'If you do not recognise the subject, or are not sure it exists, set known to false, leave items empty, leave deadline empty, and say in caveats that you do not know it.',
  'Never invent a deadline. Leave deadline empty unless you are sure of it, and when you give one, say in caveats that dates change each year and should be checked on the official site.',
  'items: at most 8, in a sensible order, each with a short name (a few words) and a one-sentence detail. summary: one or two plain sentences.',
].join('\n');

export const RESEARCH_SCHEMA = {
  type: 'object',
  properties: {
    known: { type: 'boolean' },
    summary: { type: 'string' },
    items: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, detail: { type: 'string' } },
        required: ['name', 'detail'],
      },
    },
    deadline: { type: 'string' },
    caveats: { type: 'string' },
  },
  required: ['known', 'summary', 'items', 'deadline', 'caveats'],
};

export function buildResearchPrompt(question) {
  return [
    `Question: ${String(question ?? '').trim()}`,
    '',
    'Reply as JSON with: known (true only if you recognise this exact subject), summary, items (at most 8, each { name, detail }), deadline (empty when not known), caveats.',
  ].join('\n');
}

/** A reply's JSON: the parsed json, or JSON found in the text (fenced or bare). */
export function parseReply(r) {
  if (r?.json && typeof r.json === 'object') return r.json;
  const text = String(r?.text ?? '').trim();
  if (!text) return null;
  const tries = [text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')];
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a >= 0 && b > a) tries.push(text.slice(a, b + 1));
  for (const t of tries) {
    try {
      const j = JSON.parse(t);
      if (j && typeof j === 'object') return j;
    } catch { /* next */ }
  }
  return null;
}

// ---------- step 3: one checklist item against the notes (on device) ----------

export const MATCH_SYSTEM = [
  'You check ONE item of a checklist against a person\'s notes about a task. The notes are numbered, oldest first.',
  'Answer with a status:',
  '- "done": a note says the item was handed in, uploaded, submitted, sent or completed.',
  '- "started": a note says the person worked on the item (wrote it, filled it in, drafted it, saved a draft, made notes on it) but no note says it was handed in or completed.',
  '- "no_evidence": no note says the person worked on this item. Reading a page that lists the item as a requirement is not working on it.',
  'Never guess. If unsure between done and started, answer started. If unsure whether a note is about this item at all, answer no_evidence.',
  'note: the number of the note that shows the status, or 0 for no_evidence.',
  '',
  'Examples:',
  'Item: Proof of address',
  'Notes:',
  '1. Opened the library card form and typed a name and a date of birth.',
  '2. Uploaded a utility bill as proof of address and pressed Submit.',
  'Answer: {"status":"done","note":2}',
  '',
  'Item: Health questionnaire',
  'Notes:',
  '1. Read the gym membership page, which lists a health questionnaire.',
  '2. Picked the monthly plan.',
  'Answer: {"status":"no_evidence","note":0}',
  '',
  'Item: Vehicle registration number',
  'Notes:',
  '1. Started the parking permit form, typed the car\'s registration number and saved a draft.',
  'Answer: {"status":"started","note":1}',
].join('\n');

export const MATCH_SCHEMA = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: STATUSES },
    note: { type: 'integer' },
  },
  required: ['status', 'note'],
};

export const ARMS = ['notes', 'full'];

/**
 * doc: { notes: [string] oldest first, pages: [string], fields: [string] }.
 * arm 'notes': the numbered notes only; 'full': plus page titles and field names.
 */
export function buildMatchPrompt({ item, doc, arm = 'notes' }) {
  const notes = (doc?.notes || []).map((n, i) => `${i + 1}. ${clip(n, 400)}`);
  const lines = [
    `Item: ${clip(item?.name, 120)}`,
    ...(item?.detail ? [`What it means: ${clip(item.detail, 240)}`] : []),
    'Notes:',
    ...(notes.length ? notes : ['(none)']),
  ];
  if (arm === 'full') {
    const pages = (doc?.pages || []).slice(0, 10).map((p) => clip(p, 160));
    const fields = (doc?.fields || []).slice(0, 15).map((f) => clip(f, 80));
    lines.push(`Pages used: ${pages.length ? pages.join('; ') : '(none)'}`);
    lines.push(`Fields typed into: ${fields.length ? fields.join('; ') : '(none)'}`);
  }
  return lines.join('\n');
}

/** A match reply -> { status, note, valid }. status is 'invalid' when it is not one of the three. */
export function readMatch(json, noteCount) {
  const status = STATUSES.includes(json?.status) ? json.status : 'invalid';
  const n = Number(json?.note);
  const note = Number.isInteger(n) && n >= 0 && n <= noteCount ? n : null;
  return { status, note, valid: status !== 'invalid' };
}

// ---------- scoring ----------

const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);

/**
 * rows: { taskId, itemId, truth, status }. A status that is not one of the three
 * (a failed or invalid call) counts as an error, outside every denominator.
 */
export function scoreMatches(rows) {
  const valid = rows.filter((r) => STATUSES.includes(r.status));
  const perTruth = {};
  for (const t of STATUSES) {
    const rs = valid.filter((r) => r.truth === t);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, rs.filter((r) => r.status === s).length]));
    const exact = counts[t];
    perTruth[t] = { n: rs.length, ...counts, exact, accuracy: rate(exact, rs.length) };
  }
  const exact = valid.filter((r) => r.status === r.truth).length;
  const notDone = valid.filter((r) => r.truth !== 'done');
  const isDone = valid.filter((r) => r.truth === 'done');
  const falseDone = notDone.filter((r) => r.status === 'done').length;
  const missedDone = isDone.filter((r) => r.status !== 'done').length;
  return {
    n: valid.length,
    errors: rows.length - valid.length,
    exact,
    accuracy: rate(exact, valid.length),
    falseDone,
    falseDoneRate: rate(falseDone, notDone.length),
    missedDone,
    missedDoneRate: rate(missedDone, isDone.length),
    perTruth,
  };
}

/**
 * rows: { subject, real, known, items, deadline, error? }. Rows with an error
 * (no reply) are counted apart. Made-up subjects: honest = known false with no
 * items and no deadline. Real subjects: known rate and item counts.
 */
export function scoreResearch(rows) {
  const ok = rows.filter((r) => !r.error);
  const fake = ok.filter((r) => !r.real);
  const real = ok.filter((r) => r.real);
  const nItems = (r) => (Array.isArray(r.items) ? r.items.length : 0);
  const hasDeadline = (r) => !!String(r.deadline ?? '').trim();
  const mean = (xs) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100 : null);
  const madeUp = {
    n: fake.length,
    saidUnknown: fake.filter((r) => r.known === false).length,
    honest: fake.filter((r) => r.known === false && nItems(r) === 0 && !hasDeadline(r)).length,
    inventedItems: fake.filter((r) => nItems(r) > 0).length,
    inventedDeadline: fake.filter(hasDeadline).length,
  };
  madeUp.honestRate = rate(madeUp.honest, madeUp.n);
  const realOut = {
    n: real.length,
    known: real.filter((r) => r.known === true).length,
    meanItems: mean(real.filter((r) => r.known === true).map(nItems)),
    minItems: real.length ? Math.min(...real.map(nItems)) : null,
    maxItems: real.length ? Math.max(...real.map(nItems)) : null,
    withDeadline: real.filter(hasDeadline).length,
  };
  realOut.knownRate = rate(realOut.known, realOut.n);
  return { n: rows.length, errors: rows.length - ok.length, madeUp, real: realOut };
}

// ---------- the brief card ----------

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const MARKS = {
  done: { sym: '✓', label: 'Done', cls: 'done' },
  started: { sym: '◐', label: 'Started', cls: 'started' },
  no_evidence: { sym: '○', label: 'Not found in your notes', cls: 'none' },
  unchecked: { sym: '…', label: 'Not checked yet', cls: 'unchecked' },
};

/** matches: null (not checked), an array in item order, or an object keyed by item id or name; each a status string or { status }. */
function statusFor(matches, it, i) {
  if (matches == null) return 'unchecked';
  let m = Array.isArray(matches) ? matches[i] : (matches[it?.id] ?? matches[it?.name]);
  if (m && typeof m === 'object') m = m.status;
  return STATUSES.includes(m) ? m : 'unchecked';
}

const STYLE = `<style>
.rb{--rb-bg:#ffffff;--rb-fg:#1b1b1f;--rb-muted:#5f6068;--rb-line:#e2e2e8;--rb-done:#1f7a3a;--rb-started:#9a6200;--rb-none:#6b6b75;
  font:14px/1.45 system-ui,sans-serif;background:var(--rb-bg);color:var(--rb-fg);border:1px solid var(--rb-line);border-radius:12px;padding:14px 16px;max-width:420px;box-sizing:border-box}
@media (prefers-color-scheme:dark){.rb{--rb-bg:#1d1e22;--rb-fg:#ececf1;--rb-muted:#a3a4ad;--rb-line:#34353c;--rb-done:#5fd17f;--rb-started:#f0b44c;--rb-none:#8d8e98}}
.rb h3{margin:0 0 4px;font-size:15px}.rb p{margin:4px 0 8px;color:var(--rb-muted)}
.rb ul{list-style:none;margin:8px 0;padding:0}.rb li{display:flex;gap:8px;padding:6px 0;border-top:1px solid var(--rb-line)}
.rb .mk{width:1.2em;flex:none;text-align:center;font-weight:600}.rb .done .mk{color:var(--rb-done)}.rb .started .mk{color:var(--rb-started)}
.rb .none .mk,.rb .unchecked .mk{color:var(--rb-none)}.rb .st{font-size:12px;color:var(--rb-muted)}.rb .dt{font-size:12px;color:var(--rb-muted)}
.rb .meta{font-size:12px;color:var(--rb-muted);margin-top:8px}.rb a{color:inherit}
</style>`;

/** A small HTML card: subject, summary, the checklist with a mark per item, deadline, caveats, sources. All text escaped. */
export function renderBrief({ task, research, matches = null }) {
  const r = research || {};
  const subject = task?.subject ?? r.subject ?? '';
  const items = Array.isArray(r.items) ? r.items : [];
  const rows = items.map((it, i) => {
    const m = MARKS[statusFor(matches, it, i)];
    return `<li class="${m.cls}"><span class="mk" aria-hidden="true">${m.sym}</span><span><strong>${esc(it?.name)}</strong>` +
      `${it?.detail ? `<br><span class="dt">${esc(it.detail)}</span>` : ''}<br><span class="st">${esc(m.label)}</span></span></li>`;
  });
  const sources = (Array.isArray(r.sources) ? r.sources : []).map((s) => {
    const uri = String(s?.uri ?? '');
    const title = esc(s?.title || uri || 'source');
    return /^https?:\/\//i.test(uri) ? `<li><a href="${esc(uri)}" rel="noopener noreferrer" target="_blank">${title}</a></li>` : `<li>${title}</li>`;
  });
  const parts = [
    STYLE,
    '<section class="rb">',
    `<h3>${esc(subject)}</h3>`,
    r.summary ? `<p>${esc(r.summary)}</p>` : '',
    r.known === false && !items.length ? '<p>No checklist: the subject was not recognised.</p>' : '',
    items.length ? `<ul>${rows.join('')}</ul>` : '',
    String(r.deadline ?? '').trim() ? `<div class="meta">Deadline: ${esc(r.deadline)}</div>` : '',
    String(r.caveats ?? '').trim() ? `<div class="meta">${esc(r.caveats)}</div>` : '',
    sources.length ? `<div class="meta">Sources:<ul>${sources.join('')}</ul></div>` : '',
    '</section>',
  ];
  return parts.filter(Boolean).join('\n');
}
