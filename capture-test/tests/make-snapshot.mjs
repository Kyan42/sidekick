// Writes tests/fixtures/before-options.json: the prompt, schema, cut and run
// output as they were before the `cut` and `answer` options existed. The
// snapshot test checks that cut: 'switch' and answer: 'episode' still match.
// Run once with TZ=UTC; kept for reference, not part of the test run. (The
// options are spelled out now that the defaults have changed.)
import { writeFileSync } from 'node:fs';
import { cutBursts } from '../extension/bursts.js';
import { SYSTEM, NOTE_SCHEMA, buildPrompt, tabNumbers, renderLine } from '../extension/note-prompt.js';
import { SAMPLE_EVENTS } from '../extension/sample-log.js';
import { newRun } from '../extension/note-run.js';
import { runAll, onModelCall } from '../extension/note-model.js';
import { createFakeLanguageModel } from '../extension/note-dev.js';

const cut = cutBursts(SAMPLE_EVENTS, { cut: 'switch' });
const nums = tabNumbers(SAMPLE_EVENTS);
const eps = [
  { id: 1, title: 'Applying for a design job', lastT: SAMPLE_EVENTS[5].t, sites: ['careers.northwindlabs.com'], lastNote: 'Filled in the form.' },
  { id: 2, title: 'Comparing laptops', lastT: SAMPLE_EVENTS[30].t, sites: ['www.bestbuy.com', 'www.bhphotovideo.com'], lastNote: 'Looked at prices.' },
];
const run = newRun({ source: 'sample', cut, settings: { cut: 'switch', answer: 'episode', note: 'one' }, modelStatus: 'available', chromeMajor: 158 });
const calls = [];
const off = onModelCall((c) => calls.push({ prompt: c.prompt, raw: c.raw }));
await runAll({ LM: createFakeLanguageModel({ delayMs: 0 }), run, bursts: cut.bursts, nums });
off();
const out = {
  system: SYSTEM,
  schema: NOTE_SCHEMA,
  cut: cut.bursts.map((b) => ({ ids: b.events.map((e) => e.id), endReason: b.endReason, startT: b.startT, endT: b.endT })),
  skippedBy: cut.skippedBy,
  rendered: cut.bursts.map((b) => b.events.map((e) => renderLine(e, nums))),
  prompts: cut.bursts.map((b, i) => buildPrompt(b, eps, nums, null, i % 3 === 0 ? 2 : null)),
  runCalls: calls,
  runBursts: run.bursts.map(({ index, ok, code, episode, note, trimmed, tokens }) => ({ index, ok, code, episode, note, trimmed, tokens })),
};
writeFileSync(new URL('./fixtures/before-options.json', import.meta.url), JSON.stringify(out, null, 1));
console.log('bursts', cut.bursts.length, 'calls', calls.length);
