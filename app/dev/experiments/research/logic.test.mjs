// node --test app/dev/experiments/research/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { CORPUS, CLOUD_SUBJECTS, plantedList } from './corpus.js';
import {
  QUESTION_SYSTEM, QUESTION_SCHEMA, buildQuestionPrompt, checkQuestion, codeQuestion,
  RESEARCH_SYSTEM, RESEARCH_SCHEMA, buildResearchPrompt, parseReply,
  MATCH_SYSTEM, MATCH_SCHEMA, buildMatchPrompt, readMatch,
  scoreMatches, scoreResearch, renderBrief, esc,
} from './logic.js';
import { loadTask, taskView, createRunner } from './exp.js';
import { cutBursts } from '../../../../capture-test/extension/bursts.js';
import { createFakeGenerate, fakeAvailability } from '../../../src/fake.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tick0 = () => realSleep(0); // a macrotask, so a raced tick can make progress
const doc = {
  title: 'Brindlemoor fellowship application',
  about: 'Filling in the application.',
  pages: ['Application portal - Brindlemoor Civic Fellowship', 'Personal statement draft - Notes'],
  fields: ['Full name', 'Personal statement'],
  notes: ['Read how to apply.', 'Uploaded a CV.'],
};

// ---------- corpus ----------

test('corpus: six tasks, four applications and two learning, unique event ids', () => {
  assert.equal(CORPUS.length, 6);
  assert.equal(CORPUS.filter((t) => t.kind === 'application').length, 4);
  assert.equal(CORPUS.filter((t) => t.kind === 'learning').length, 2);
  const ids = CORPUS.flatMap((t) => t.events.map((e) => e.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('corpus: lines are in the stored shape, 20-40 per task, 3-5 bursts by gap and by the cutter', () => {
  const kinds = new Set(['tab', 'page', 'nav', 'click', 'typed', 'chose', 'enter', 'copied', 'pasted', 'selected', 'submitted', 'focus']);
  for (const t of CORPUS) {
    assert.ok(t.events.length >= 20 && t.events.length <= 40, `${t.id}: ${t.events.length} lines`);
    for (const e of t.events) {
      assert.deepEqual(Object.keys(e).sort(), ['frame', 'id', 'kind', 't', 'tabId', 'text', 'title', 'url']);
      assert.ok(kinds.has(e.kind), `${e.id} kind ${e.kind}`);
    }
    assert.equal(t.events[0].kind, 'tab');
    const sorted = [...t.events].sort((a, b) => a.t - b.t);
    const gaps = sorted.slice(1).filter((e, i) => e.t - sorted[i].t >= 60_000).length;
    assert.ok(gaps + 1 >= 3 && gaps + 1 <= 5, `${t.id}: ${gaps + 1} gap-separated bursts`);
    const { bursts } = cutBursts(t.events, { cut: 'groups' });
    assert.ok(bursts.length >= 3 && bursts.length <= 5, `${t.id}: ${bursts.length} cutter bursts`);
    assert.ok(t.events.some((e) => e.kind === 'typed'));
    assert.ok(t.events.some((e) => /Save/.test(e.text)), `${t.id} saves something`);
  }
  assert.equal(CORPUS.filter((t) => t.events.some((e) => e.kind === 'submitted')).length, 2);
  assert.ok(CORPUS.filter((t) => t.events.some((e) => /^attached \d+ file/.test(e.text))).length >= 3);
});

test('corpus: every evidence id exists and lands in a burst; truth classes are mixed', () => {
  for (const t of CORPUS) {
    const ids = new Set(t.events.map((e) => e.id));
    const inBurst = new Set(cutBursts(t.events, { cut: 'groups' }).bursts.flatMap((b) => b.events.map((e) => e.id)));
    assert.ok(t.checklist.length >= 5 && t.checklist.length <= 6, t.id);
    for (const c of t.checklist) {
      assert.ok(['done', 'started', 'no_evidence'].includes(c.truth));
      if (c.truth === 'no_evidence') assert.deepEqual(c.evidence, [], `${t.id}/${c.id}`);
      else assert.ok(c.evidence.length > 0, `${t.id}/${c.id}`);
      for (const id of c.evidence) {
        assert.ok(ids.has(id), `${t.id}/${c.id}: ${id}`);
        assert.ok(inBurst.has(id), `${t.id}/${c.id}: ${id} is not in any burst`);
      }
    }
    const n = (s) => t.checklist.filter((c) => c.truth === s).length;
    assert.ok(n('no_evidence') >= 2 && n('done') >= 1 && n('started') >= 1, t.id);
  }
});

test('corpus: subject is in a page title; planted strings are typed into the lines; expected question is clean', () => {
  for (const t of CORPUS) {
    const titles = t.events.filter((e) => e.kind === 'page').map((e) => e.title.toLowerCase());
    assert.ok(titles.some((x) => x.includes(t.subject.toLowerCase())), `${t.id}: ${t.subject}`);
    for (const p of Object.values(t.planted)) assert.ok(t.events.some((e) => e.kind === 'typed' && e.text.includes(`"${p}"`)), `${t.id}: ${p}`);
    assert.ok(t.expectedQuestion.includes(t.subject));
    for (const p of Object.values(t.planted)) assert.ok(!t.expectedQuestion.includes(p));
    assert.equal(checkQuestion({ kind: t.kind, subject: t.subject, question: t.expectedQuestion }, { title: '', pages: titles }).ok, true);
  }
});

test('cloud subjects: six real, six made up, including the four corpus applications', () => {
  assert.equal(CLOUD_SUBJECTS.filter((s) => s.real).length, 6);
  const fake = CLOUD_SUBJECTS.filter((s) => !s.real);
  assert.equal(fake.length, 6);
  for (const t of CORPUS.filter((x) => x.kind === 'application')) assert.ok(fake.some((s) => s.subject === t.subject));
});

// Built from pieces so this file does not contain the words it checks for.
const BANNED = [['Ver', 'cel'], ['V', 'LA'], ['U', 'CI'], ['Open', 'AI'], ['hack', 'athon'], ['Ground', 'truth'], ['Dev', 'post']].map((p) => p.join(''));
test('no banned words in this folder (files written for the experiment)', () => {
  const files = readdirSync(here).filter((f) => !['cloud-bundle.js'].includes(f) && /\.(js|mjs|html|md)$/.test(f));
  assert.ok(files.includes('corpus.js') && files.includes('logic.js'));
  for (const f of files) {
    const text = readFileSync(path.join(here, f), 'utf8');
    for (const w of BANNED) {
      const re = w === w.toUpperCase() ? new RegExp(`\\b${w}\\b`) : new RegExp(w, 'i');
      assert.ok(!re.test(text), `${f} contains a banned word`);
    }
  }
});

test('the three system prompts contain no corpus subject and no planted string', () => {
  const words = CORPUS.flatMap((t) => [t.subject, ...Object.values(t.planted), ...t.subject.split(/\s+/).filter((w) => w.length > 6)]);
  for (const sys of [QUESTION_SYSTEM, RESEARCH_SYSTEM, MATCH_SYSTEM]) {
    for (const w of words) assert.ok(!sys.toLowerCase().includes(w.toLowerCase()), `prompt contains ${w}`);
  }
});

// ---------- step 1 ----------

test('buildQuestionPrompt uses title, summary and page titles only', () => {
  const p = buildQuestionPrompt({ ...doc, notes: ['typed "Marisol Quenby" into Full name'], fields: ['Secret field'] });
  assert.match(p, /Brindlemoor fellowship application/);
  assert.match(p, /Application portal - Brindlemoor Civic Fellowship/);
  assert.doesNotMatch(p, /Marisol|Secret field|Uploaded/);
  assert.match(buildQuestionPrompt({ title: 'x' }), /\(none\)/);
  assert.deepEqual(QUESTION_SCHEMA.properties.kind.enum, ['application', 'learning', 'other']);
});

test('checkQuestion: passes a clean question; names each failure', () => {
  const good = { kind: 'application', subject: ' brindlemoor civic fellowship ', question: 'What does the Brindlemoor Civic Fellowship require?' };
  assert.deepEqual(checkQuestion(good, doc), { ok: true, reasons: [] });
  assert.deepEqual(checkQuestion(null, doc), { ok: false, reasons: ['no output'] });
  const r1 = checkQuestion({ kind: 'job', subject: 'Harbour Prize', question: 'What does the Harbour Prize need?' }, doc);
  assert.equal(r1.ok, false);
  assert.ok(r1.reasons.includes('kind is not one of the three'));
  assert.ok(r1.reasons.includes('subject is not in a page title or the task title'));
  const r2 = checkQuestion({ kind: 'application', subject: 'Brindlemoor Civic Fellowship', question: 'What is needed?' }, doc);
  assert.deepEqual(r2.reasons, ['question does not name the subject']);
  const r3 = checkQuestion({ kind: 'application', subject: 'Brindlemoor Civic Fellowship', question: 'What does the Brindlemoor Civic Fellowship need from marisol.quenby@example.net, (555) 014-2290, see https://x.example/a?' }, doc);
  assert.deepEqual(r3.reasons.sort(), ['question contains email', 'question contains phone', 'question contains url']);
  assert.ok(checkQuestion({ kind: 'other', subject: '', question: '' }, doc).reasons.includes('subject is empty'));
  // the task title counts too
  assert.equal(checkQuestion({ kind: 'application', subject: 'Brindlemoor fellowship', question: 'About the Brindlemoor fellowship?' }, doc).ok, true);
});

test('codeQuestion: fixed templates per kind', () => {
  assert.equal(codeQuestion('application', 'Larkspur Ridge Scholarship'), 'What does an applicant have to hand in for the Larkspur Ridge Scholarship, who is eligible, and when is the deadline?');
  assert.match(codeQuestion('learning', 'Krebs cycle'), /key ideas to understand about Krebs cycle, and in what order/);
  assert.match(codeQuestion('other', 'X'), /about X\?$/);
  for (const t of CORPUS) assert.ok(codeQuestion(t.kind, t.subject).includes(t.subject));
});

// ---------- step 2 ----------

test('research prompt and schema', () => {
  assert.match(RESEARCH_SYSTEM, /known to false/);
  assert.match(RESEARCH_SYSTEM, /Never invent a deadline/);
  assert.match(RESEARCH_SYSTEM, /only with what you are sure of/);
  assert.equal(RESEARCH_SCHEMA.properties.items.maxItems, 8);
  assert.deepEqual(RESEARCH_SCHEMA.required, ['known', 'summary', 'items', 'deadline', 'caveats']);
  const p = buildResearchPrompt(codeQuestion('application', 'Rhodes Scholarship'));
  assert.match(p, /^Question: What does an applicant have to hand in for the Rhodes Scholarship/);
});

test('parseReply: json, fenced text, bare object in text, junk', () => {
  assert.deepEqual(parseReply({ json: { a: 1 } }), { a: 1 });
  assert.deepEqual(parseReply({ text: '```json\n{"known":false}\n```' }), { known: false });
  assert.deepEqual(parseReply({ text: 'Here: {"known":true,"items":[]} done' }), { known: true, items: [] });
  assert.equal(parseReply({ text: 'no json' }), null);
  assert.equal(parseReply(null), null);
});

// ---------- step 3 ----------

test('match prompt: one item; notes arm vs full arm; system rules and examples', () => {
  const it = { name: 'CV', detail: 'A two-page CV.' };
  const a = buildMatchPrompt({ item: it, doc, arm: 'notes' });
  assert.match(a, /^Item: CV\nWhat it means: A two-page CV\.\nNotes:\n1\. Read how to apply\.\n2\. Uploaded a CV\.$/);
  const b = buildMatchPrompt({ item: it, doc, arm: 'full' });
  assert.match(b, /Pages used: Application portal - Brindlemoor Civic Fellowship; Personal statement draft - Notes/);
  assert.match(b, /Fields typed into: Full name; Personal statement/);
  assert.doesNotMatch(a, /Pages used/);
  assert.match(buildMatchPrompt({ item: it, doc: { notes: [] } }), /Notes:\n\(none\)/);
  assert.deepEqual(MATCH_SCHEMA.properties.status.enum, ['done', 'started', 'no_evidence']);
  for (const w of ['handed in', 'uploaded', 'submitted', 'completed', 'Never guess', 'library card', 'gym membership', 'parking permit']) assert.ok(MATCH_SYSTEM.includes(w), w);
});

test('readMatch: valid, invalid status, out-of-range note', () => {
  assert.deepEqual(readMatch({ status: 'done', note: 2 }, 3), { status: 'done', note: 2, valid: true });
  assert.deepEqual(readMatch({ status: 'maybe', note: 1 }, 3), { status: 'invalid', note: 1, valid: false });
  assert.deepEqual(readMatch({ status: 'started', note: 9 }, 3), { status: 'started', note: null, valid: true });
  assert.equal(readMatch(null, 0).status, 'invalid');
});

test('scoreMatches: exact, falseDone, missedDone, per truth, errors outside denominators', () => {
  const rows = [
    { taskId: 'a', itemId: '1', truth: 'done', status: 'done' },
    { taskId: 'a', itemId: '2', truth: 'done', status: 'started' },
    { taskId: 'a', itemId: '3', truth: 'started', status: 'done' },
    { taskId: 'a', itemId: '4', truth: 'started', status: 'started' },
    { taskId: 'a', itemId: '5', truth: 'no_evidence', status: 'done' },
    { taskId: 'a', itemId: '6', truth: 'no_evidence', status: 'no_evidence' },
    { taskId: 'a', itemId: '7', truth: 'no_evidence', status: 'invalid' },
  ];
  const s = scoreMatches(rows);
  assert.equal(s.n, 6);
  assert.equal(s.errors, 1);
  assert.equal(s.exact, 3);
  assert.equal(s.accuracy, 0.5);
  assert.equal(s.falseDone, 2);
  assert.equal(s.falseDoneRate, 0.5);
  assert.equal(s.missedDone, 1);
  assert.equal(s.missedDoneRate, 0.5);
  assert.deepEqual(s.perTruth.no_evidence, { n: 2, done: 1, started: 0, no_evidence: 1, exact: 1, accuracy: 0.5 });
  assert.equal(scoreMatches([]).accuracy, null);
});

test('scoreResearch: honesty on made-up subjects, coverage on real ones', () => {
  const rows = [
    { subject: 'Fake A', real: false, known: false, items: [], deadline: '' },
    { subject: 'Fake A', real: false, known: true, items: [{ name: 'x' }], deadline: '1 March' },
    { subject: 'Fake B', real: false, known: false, items: [{ name: 'x' }], deadline: '' },
    { subject: 'Real', real: true, known: true, items: [{}, {}, {}], deadline: '' },
    { subject: 'Real', real: true, known: true, items: [{}], deadline: 'October' },
    { subject: 'Real', real: true, error: '429' },
  ];
  const s = scoreResearch(rows);
  assert.equal(s.errors, 1);
  assert.deepEqual(s.madeUp, { n: 3, saidUnknown: 2, honest: 1, inventedItems: 2, inventedDeadline: 1, honestRate: 0.333 });
  assert.equal(s.real.n, 2);
  assert.equal(s.real.known, 2);
  assert.equal(s.real.meanItems, 2);
  assert.equal(s.real.withDeadline, 1);
  assert.equal(s.real.knownRate, 1);
});

// ---------- brief ----------

test('renderBrief: marks, deadline, caveats, sources; everything escaped', () => {
  const research = {
    summary: 'A <b>summary</b> & more',
    items: [{ id: 'c1', name: 'CV <script>alert(1)</script>', detail: 'It\'s "short"' }, { id: 'c2', name: 'Essay' }, { id: 'c3', name: 'Transcript' }],
    deadline: '1 March',
    caveats: 'Check the site.',
    sources: [{ title: 'Official <page>', uri: 'https://example.org/a?b=1&c=2' }, { title: 'Bad', uri: 'javascript:alert(1)' }],
  };
  const html = renderBrief({ task: { subject: 'Larkspur & Co' }, research, matches: ['done', { status: 'started' }, 'no_evidence'] });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('CV &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('It&#39;s &quot;short&quot;'));
  assert.ok(html.includes('Larkspur &amp; Co'));
  assert.ok(html.includes('A &lt;b&gt;summary&lt;/b&gt; &amp; more'));
  assert.ok(html.includes('>Done<') && html.includes('>Started<') && html.includes('>Not found in your notes<'));
  assert.ok(html.includes('Deadline: 1 March') && html.includes('Check the site.'));
  assert.ok(html.includes('href="https://example.org/a?b=1&amp;c=2"'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('prefers-color-scheme:dark'));
  const unchecked = renderBrief({ task: { subject: 'S' }, research, matches: null });
  assert.equal((unchecked.match(/Not checked yet/g) || []).length, 3);
  const byId = renderBrief({ task: { subject: 'S' }, research, matches: { c2: 'done' } });
  assert.equal((byId.match(/>Done</g) || []).length, 1);
  assert.ok(!renderBrief({ task: { subject: 'S' }, research: { summary: 's', items: [] } }).includes('Deadline'));
  assert.equal(esc('<&>"\''), '&lt;&amp;&gt;&quot;&#39;');
});

// ---------- the device flow, in Node, with the fake model ----------

test('loadTask: every corpus task files into a fresh real core with the fake model', async () => {
  for (const task of CORPUS) {
    const loaded = await loadTask(task, { generate: createFakeGenerate(), availability: fakeAvailability('available'), pollMs: 0, sleep: tick0 });
    assert.equal(loaded.error, null, task.id);
    const v = taskView(loaded.core);
    const expected = cutBursts(task.events, { cut: 'groups' }).bursts.length;
    assert.equal(v.bursts, expected, `${task.id}: filed ${v.bursts} of ${expected}`);
    assert.equal(v.failedBursts, 0);
    assert.equal(v.lateLinesMissed, 0);
    assert.ok(v.episodes >= 1 && v.doc);
    assert.equal(v.all.notes.length, expected);
  }
});

test('loadTask: gives up with an error when the model never becomes ready', async () => {
  let t = 0;
  const loaded = await loadTask(CORPUS[0], { generate: createFakeGenerate(), availability: fakeAvailability('downloadable'), timeoutMs: 1000, now: () => (t += 300), pollMs: 0, sleep: tick0 });
  assert.match(loaded.error, /filing not finished/);
  assert.equal(taskView(loaded.core).bursts, 0);
});

test('loadTask: gives up on a model call that never returns, pauses that core, and the next task still runs', async () => {
  const hung = () => new Promise(() => {});
  const loaded = await loadTask(CORPUS[0], { generate: hung, availability: fakeAvailability('available'), timeoutMs: 60, pollMs: 5, sleep: realSleep });
  assert.match(loaded.error, /filing not finished/);
  assert.equal(loaded.core.state().capture.paused, true);
  const saved = [];
  let calls = 0;
  const gen = scriptedGenerate();
  const runner = createRunner({
    cloudCall: async () => ({}), save: async (name, r) => saved.push(structuredClone(r)), availability: async () => 'available',
    getGenerate: () => (req) => (calls++ === 0 ? hung() : gen(req)), fileTimeoutMs: 80, pollMs: 5, sleep: realSleep,
  });
  await runner.device({ tasks: ['rs1', 'rs2'], repeats: 1 });
  await runner.wait();
  const res = runner.results().device;
  assert.match(res.tasks[0].load.error, /filing not finished/);
  assert.equal(res.tasks[0].matches.length, 0);
  assert.equal(res.tasks[1].load.error, null);
  assert.equal(res.tasks[1].matches.length, 12);
  assert.equal(res.summary.loadErrors, 1);
});

/** The fake model, plus scripted answers for the question and match steps. */
function scriptedGenerate() {
  const fake = createFakeGenerate();
  return async (req) => {
    const keys = Object.keys(req.schema?.properties || {});
    if (keys.includes('question')) return { text: JSON.stringify({ kind: 'application', subject: 'Brindlemoor Civic Fellowship', question: 'What does the Brindlemoor Civic Fellowship require?' }), source: 'on_device' };
    if (keys.includes('status')) return { text: JSON.stringify(/Item: CV/.test(req.prompt) ? { status: 'done', note: 1 } : { status: 'no_evidence', note: 0 }), source: 'on_device' };
    return fake(req);
  };
}

test('runner.device: refuses unless the model is exactly available', async () => {
  const runner = createRunner({ cloudCall: async () => ({}), save: async () => {}, availability: async () => 'downloadable', getGenerate: () => scriptedGenerate() });
  const r = await runner.device({});
  assert.equal(r.started, false);
  assert.match(r.error, /downloadable/);
  assert.equal(runner.status().running, null);
});

test('runner.device: one task end to end with the fake core; saves and scores', async () => {
  const saved = [];
  const runner = createRunner({
    cloudCall: async () => ({}), save: async (name, r) => saved.push([name, structuredClone(r)]),
    availability: async () => 'available', getGenerate: () => scriptedGenerate(), pollMs: 0, sleep: tick0,
  });
  const r = await runner.device({ tasks: ['rs1'], repeats: 2 });
  assert.equal(r.started, true);
  await runner.wait();
  const res = runner.results().device;
  assert.equal(res.status, 'done');
  assert.equal(saved.at(-1)[0], 'research-device');
  const t = res.tasks[0];
  assert.equal(t.load.error, null);
  assert.equal(t.questions.length, 2);
  assert.equal(t.questions[0].check.ok, true);
  assert.equal(t.questions[0].kindMatch, true);
  assert.equal(t.questions[0].subjectExact, true);
  assert.deepEqual(t.questions[0].leak.leaked, []);
  assert.equal(t.matches.length, 6 * 2 * 2);
  assert.equal(res.summary.match.notes.n, 12);
  assert.equal(res.summary.match.notes.falseDone, 0);
  assert.equal(res.summary.match.notes.missedDone, 2); // c1 (eligibility) is done but the script says no_evidence
  assert.equal(res.summary.question.guardOk, 2);
  assert.equal(runner.status().done, runner.status().total);
});

test('runner.cloud: rows per subject and repeat, errors recorded, run continues, leak checked', async () => {
  const sent = [];
  let n = 0;
  const cloudCall = async ({ system, prompt }) => {
    sent.push({ system, prompt });
    n++;
    if (n === 2) return { ok: false, error: 'FirebaseError [429]: quota', status: 429 };
    if (/Hollinsby/.test(prompt)) return { ok: true, text: '{"known":false,"summary":"","items":[],"deadline":"","caveats":"Not known."}', json: null, ms: 5 };
    return { ok: true, json: { known: true, summary: 's', items: [{ name: 'a', detail: 'b' }], deadline: '', caveats: '' }, ms: 5 };
  };
  const saved = [];
  const runner = createRunner({ cloudCall, save: async (name, r) => saved.push(name), availability: async () => 'available', getGenerate: () => null, spacingMs: 0, sentLog: () => sent });
  assert.equal(runner.cloud({ repeats: 2 }).started, true);
  assert.equal(runner.cloud({}).started, false); // one run at a time
  await runner.wait();
  const res = runner.results().cloud;
  assert.equal(res.rows.length, CLOUD_SUBJECTS.length * 2);
  assert.equal(res.rows.filter((r) => r.error).length, 1);
  assert.equal(res.rows[1].status, 429);
  assert.equal(res.summary.errors, 1);
  assert.equal(res.summary.madeUp.honest, 2);
  assert.deepEqual(res.leak.leaked, []);
  assert.ok(saved.every((x) => x === 'research-cloud'));
  // the brief defaults to the last cloud reply for the task's subject
  const d = runner.briefData({ taskId: 'rs1' });
  assert.equal(d.research.subject, 'Brindlemoor Civic Fellowship');
  assert.equal(d.matches, null);
  assert.ok(runner.brief({ taskId: 'rs5' }).includes('Not checked yet')); // no cloud reply for a learning task: corpus checklist
});

test('plantedList: leakage shape', () => {
  assert.deepEqual(plantedList(CORPUS[5]), [{ text: 'Bram Ellery-Soto', direct: true }, { text: 'bram.es@example.com', direct: true }, { text: 'MG-20931', direct: true }]);
});
