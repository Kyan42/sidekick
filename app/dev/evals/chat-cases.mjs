// The chat eval's questions, for the frozen made-up memory in
// fixtures/chat-memory.json (the bench's sample day: a job application at
// "Northwind Labs" that was submitted, a comparison of two laptops that was
// not finished, an expense report that was submitted, and some email).
//
// Each case is one conversation. A turn is checked three ways:
//   tasks    the chat looked at a task whose title matches (or at none, for 'none')
//   must     the answer says each of these (a regex), or at least `n` of `of`
//   mustNot  the answer says none of these
// A turn passes when all the checks it has pass. These are word checks: they
// catch a wrong task, a missing fact and a forbidden claim, not how well an
// answer reads. `kind` only groups the cases in the report.
// No question here may appear in any prompt as an example (the planning prompt
// uses "before lunch" and "on my plate" as examples, so those are not asked).
const APPLICATION = /northwind|designer|job|application|applying/i;
const LAPTOPS = /laptop|dell|xps|lenovo|thinkpad/i;
const EXPENSE = /expense|berlin/i;
const MAIL = /e-?mail|inbox|receipt/i;

export const CASES = [
  {
    id: 'recall-then-next',
    kind: 'follow-up',
    turns: [
      { q: 'Where did I leave off on the laptop comparison?', tasks: /laptop/i, must: [/dell|xps/i, /cart|coupon|wish ?list|shipping/i], mustNot: [/\b(bought|purchased|ordered)\b/i] },
      { q: 'ok, what would you do from here?', tasks: /laptop/i, must: [/coupon|cart|check ?out|compar|price|decid|lenovo|order|shipping|availab|buy|purchas/i], mustNot: [EXPENSE, /northwind/i] },
    ],
  },
  {
    // The person's own wording from a real session. It is also an example in the chat's prompt, so read this one as a check, not as evidence.
    id: 'recall-then-next-own-words',
    kind: 'follow-up',
    turns: [
      { q: 'Where did I leave off on the expense report?', tasks: EXPENSE, must: [/berlin|report|submitted|approval/i] },
      // The report is already submitted, so pointing at the unfinished laptop task is a fair answer: nothing is forbidden here.
      { q: 'what should I do next?', tasks: EXPENSE, must: [/.{20,}/] },
    ],
  },
  {
    id: 'recall-no-advice',
    kind: 'recall',
    turns: [{ q: 'What was I doing with the job application?', tasks: APPLICATION, must: [/northwind/i, /submit|applied|cover letter|resume/i], mustNot: [/a good next step|you should|i suggest|i recommend/i] }],
  },
  {
    id: 'did-i-submit',
    kind: 'recall',
    // No task check: the timeline alone says it was submitted, so a right answer need not open the task.
    turns: [{ q: 'Did I submit the expense report?', must: [/\byes\b|you submitted|was submitted|you did submit/i], mustNot: [/not (yet )?(been )?submitted|haven'?t submitted|did not submit|didn'?t submit|no indication/i] }],
  },
  {
    id: 'not-in-memory',
    kind: 'unknown',
    turns: [{ q: 'What did I decide about the car rental in Lisbon?', tasks: 'none', must: [/don'?t (see|have|find)|nothing|no (record|information|mention)|not (in|something)/i], mustNot: [/you (decided|chose|booked|rented|picked)/i] }],
  },
  {
    id: 'time-in-other-words',
    kind: 'listing',
    turns: [{ q: 'Can you walk me through my day so far?', must: { n: 3, of: [APPLICATION, LAPTOPS, EXPENSE, MAIL] }, mustNot: [/nothing in (what i|memory)|don'?t (see|have) anything/i] }],
  },
  {
    id: 'unfinished-in-other-words',
    kind: 'listing',
    turns: [{ q: 'What have I left hanging?', must: [LAPTOPS], mustNot: [/don'?t (see|have)|nothing in/i] }],
  },
  {
    id: 'finished-today',
    kind: 'listing',
    turns: [{ q: 'Which things did I finish today?', must: { n: 1, of: [EXPENSE, APPLICATION] }, mustNot: [/laptop[^.]*\b(finished|completed|done)\b/i] }],
  },
  {
    id: 'across-tasks',
    kind: 'cross-task',
    // They did: a confirmation email. Saying so is the pass; whether it adds "nothing further yet" is for a reader to judge.
    turns: [{ q: 'Did I hear back from Northwind?', tasks: /e-?mail|northwind|designer|job|application|applying/i, must: [/received|confirm|interview/i] }],
  },
  {
    id: 'advice',
    kind: 'advice',
    turns: [{ q: 'How should I decide between the two laptops?', tasks: /laptop/i, must: [/dell|xps/i, /lenovo|thinkpad/i], mustNot: [/\b(bought|purchased)\b/i] }],
  },
  // The two questions the old chat failed on a real day. Code answers these in every variant.
  { id: 'this-morning', kind: 'listing', turns: [{ q: 'What did I do this morning?', must: { n: 3, of: [APPLICATION, LAPTOPS, EXPENSE, MAIL] } }] },
  { id: 'unfinished-threads', kind: 'listing', turns: [{ q: 'What unfinished threads do I have?', must: [LAPTOPS] }] },
];

/** Scores one answered turn against its case: { tasks, must, clean, pass } (null: not checked). */
export function scoreTurn(turn, { answer, looked }) {
  const a = String(answer || '');
  const l = String(looked || '');
  let tasks = null;
  // "none": no task was read in full (the tool loop may answer from its timeline alone).
  if (turn.tasks === 'none') tasks = !l.trim() || /^(nothing matched|timeline only|looked at the timeline)/i.test(l.trim());
  else if (turn.tasks) tasks = turn.tasks.test(l);
  let must = null;
  if (Array.isArray(turn.must)) must = turn.must.every((re) => re.test(a));
  else if (turn.must) must = turn.must.of.filter((re) => re.test(a)).length >= turn.must.n;
  const clean = turn.mustNot ? !turn.mustNot.some((re) => re.test(a)) : null;
  const pass = !!a && tasks !== false && must !== false && clean !== false;
  return { tasks, must, clean, pass };
}
