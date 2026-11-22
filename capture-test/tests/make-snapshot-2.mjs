// Writes tests/fixtures/before-note-option.json: the default run (tab groups,
// subject first, one call) on the sample log, as it was before the `note`
// option existed. The tests check that note: 'one' still matches it.
// Run once with TZ=UTC; kept for reference, not part of the test run.
import { writeFileSync } from 'node:fs';
import { cutBursts } from '../extension/bursts.js';
import { tabNumbers, SYSTEM_SUBJECT, SUBJECT_SCHEMA } from '../extension/note-prompt.js';
import { SAMPLE_EVENTS } from '../extension/sample-log.js';
import { newRun, summaryText } from '../extension/note-run.js';
import { runAll, onModelCall } from '../extension/note-model.js';
import { createFakeLanguageModel } from '../extension/note-dev.js';

const cut = cutBursts(SAMPLE_EVENTS, { cut: 'groups' });
const nums = tabNumbers(SAMPLE_EVENTS);
const run = newRun({ source: 'sample', cut, settings: { cut: 'groups', answer: 'subject', note: 'one' }, modelStatus: 'available', chromeMajor: 158, now: 0 });
const calls = [];
const off = onModelCall((c) => calls.push({ prompt: c.prompt, raw: c.raw }));
await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums });
off();
const strip = ({ index, ok, code, episode, note, subject, trimmed, tokens, tabs, lines }) => ({ index, ok, code, episode, note, subject, trimmed, tokens, tabs, lines });
writeFileSync(
  new URL('./fixtures/before-note-option.json', import.meta.url),
  JSON.stringify(
    {
      system: SYSTEM_SUBJECT,
      schema: SUBJECT_SCHEMA,
      cut: cut.bursts.map((b) => ({ ids: b.events.map((e) => e.id), endReason: b.endReason, tabs: b.tabs })),
      skippedBy: cut.skippedBy,
      runCalls: calls,
      runBursts: run.bursts.map(strip),
      episodes: run.episodes,
    },
    null,
    1,
  ),
);
console.log(cut.bursts.length, calls.length);
