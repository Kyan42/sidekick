// Writes fixtures/return-day.json and fixtures/return-day.labels.json: a
// made-up day for nudge-replay.mjs (a return after being away, a pass-through,
// a form submit, a page shared by two episodes, a background reload), filed by
// the live pipeline with the fake model. All content is invented.
//   node app/dev/evals/make-return-day.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { liveRun } from '../../tests/helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const T0 = Date.UTC(2026, 2, 10, 9, 0, 0);
const P = {
  1: { title: 'Shed plans - Notes', url: 'notes.example.com/d/shed-plans' },
  2: { title: 'Bike cover quote - Coverly', url: 'coverly.example.com/quote/bike' },
  3: { title: 'Weather this week - Daily News', url: 'news.example.com/weather' },
  5: { title: 'Timber prices - Oakfield Yard', url: 'oakfield.example.com/timber' },
  6: { title: 'Paint chart - Brush & Co', url: 'brushco.example.com/chart' },
};
let n = 0;
const lines = [];
function L(sec, tab, kind, text) {
  const p = P[tab] || { title: '', url: '' };
  const def = { tab: 'switched to this tab', page: 'read page: about 200 words', click: 'clicked button: Next' };
  lines.push({ id: `rd-${String(++n).padStart(3, '0')}`, t: T0 + sec * 1000, tabId: tab == null ? null : 7700 + tab, title: kind === 'nav' || tab == null ? '' : p.title, url: tab == null ? '' : p.url, kind, text: text ?? def[kind] ?? kind, frame: '' });
}
// Planning a garden shed: two bursts of real work.
L(0, 1, 'tab'); L(2, 1, 'page'); L(10, 1, 'typed', 'typed "Six by four feet" into textbox: Size'); L(20, 1, 'click', 'clicked button: Save');
L(60, 1, 'click', 'clicked button: Add row'); L(70, 1, 'typed', 'typed "Felt roof" into textbox: Roof'); L(85, 1, 'click', 'clicked button: Save');
// A bike cover quote, started.
L(150, 2, 'tab'); L(152, 2, 'page'); L(160, 2, 'typed', 'typed "Sam Fielding" into textbox: Full name'); L(175, 2, 'chose', 'chose "Road bike" in combobox: Bike type'); L(185, 2, 'click', 'clicked button: Continue');
L(220, 2, 'chose', 'chose "1200" in combobox: Bike value'); L(228, 2, 'click', 'clicked button: Continue');
// Timber prices, then a paint chart, each on its own.
L(240, 5, 'tab'); L(242, 5, 'page'); L(250, 5, 'click', 'clicked link: Treated pine'); L(258, 5, 'selected', 'selected "4.20 per metre"');
L(300, 6, 'tab'); L(302, 6, 'page'); L(310, 6, 'click', 'clicked link: Greens'); L(318, 6, 'click', 'clicked button: Order sample');
// Copying between the two: one burst on both pages, so both pages end up in two episodes.
L(400, 5, 'tab'); L(405, 5, 'copied', 'copied "Treated pine 4.20"'); L(410, 6, 'tab'); L(415, 6, 'pasted', 'pasted "Treated pine 4.20" into textbox: Notes');
L(420, 5, 'tab'); L(425, 5, 'copied', 'copied "Larch 5.10"'); L(430, 6, 'tab'); L(435, 6, 'pasted', 'pasted "Larch 5.10" into textbox: Notes');
// A look at the weather.
L(500, 3, 'tab'); L(502, 3, 'page'); L(510, 3, 'click', 'clicked link: Saturday');
// 25 min: passes through the quote tab (2 s) on the way to the news.
L(1500, 2, 'tab'); L(1502, 3, 'tab'); L(1510, 3, 'click', 'clicked link: Sunday');
// 40 min: back to the shed plans and stays.
L(2400, 1, 'tab'); L(2410, 1, 'click', 'clicked button: Edit'); L(2420, 1, 'typed', 'typed "Two windows" into textbox: Notes'); L(2440, 1, 'click', 'clicked button: Save');
// 41.5 min: finishes the quote (too soon after the pass-through to count as a return).
L(2500, 2, 'tab'); L(2510, 2, 'typed', 'typed "BN1 1AA" into textbox: Postcode'); L(2525, 2, 'click', 'clicked button: Get price'); L(2530, 2, 'submitted', 'submitted form: Quote (6 fields)');
L(2600, 3, 'tab'); L(2610, 3, 'click', 'clicked link: Next week');
// 66 min: the timber page again (shared by two episodes).
L(4000, 5, 'tab'); L(4010, 5, 'click', 'clicked link: Larch'); L(4020, 5, 'selected', 'selected "5.10 per metre"');
L(4100, 3, 'tab'); L(4110, 3, 'click', 'clicked link: Radar');
// 100 min: the shed page reloads in the background while the news is in front.
L(6000, 1, 'nav', 'went to notes.example.com/d/shed-plans'); L(6002, 1, 'page'); L(6010, 3, 'click', 'clicked link: Wind');
// 92 min: a look at the finished quote (no typing).
L(5500, 2, 'tab'); L(5502, 2, 'page'); L(5510, 2, 'click', 'clicked link: Policy summary');
L(5600, 3, 'tab'); L(5610, 3, 'click', 'clicked link: Tides');
// 116 min: back to the shed plans; leaves after a minute and a half.
L(7000, 1, 'tab'); L(7010, 1, 'click', 'clicked button: Edit'); L(7030, 1, 'typed', 'typed "Door on the left" into textbox: Notes'); L(7060, 1, 'click', 'clicked button: Save');
L(7100, 3, 'tab'); L(7110, 3, 'click', 'clicked link: Pollen');

const events = lines.sort((a, b) => a.t - b.t);
const { pipeline } = await liveRun(events);
const day = { exportedAt: events.at(-1).t + 600_000, extensionVersion: null, events, meta: pipeline.meta(), episodes: pipeline.episodes(), bursts: pipeline.filed() };
const byId = new Map(events.map((e) => [e.id, e]));
const taskOfTab = { 7701: 'S', 7702: 'Q', 7703: 'N', 7705: 'T', 7706: 'P' };
const bursts = {};
for (const b of day.bursts) {
  const act = (b.activityIds || []).map((id) => byId.get(id)).filter(Boolean);
  const counts = {};
  for (const e of act) counts[taskOfTab[e.tabId]] = (counts[taskOfTab[e.tabId]] || 0) + 1;
  let task = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  if (counts.T && counts.P) task = 'T'; // the copying burst: pricing timber for the paint notes
  bursts[b.seq] = { task, verdict: null, comment: '', activityIds: b.activityIds };
}
const labels = {
  version: 1,
  day: 'return-day',
  savedAt: 0,
  tasks: [
    { id: 'S', name: 'Planning a garden shed', status: 'unfinished' },
    { id: 'Q', name: 'Bike cover quote', status: 'finished' },
    { id: 'T', name: 'Pricing timber', status: 'ongoing' },
    { id: 'P', name: 'Picking a paint colour', status: 'unfinished' },
    { id: 'N', name: 'Checking the weather', status: 'detour' },
  ],
  bursts,
};
writeFileSync(path.join(HERE, 'fixtures', 'return-day.json'), JSON.stringify(day, null, 1));
writeFileSync(path.join(HERE, 'fixtures', 'return-day.labels.json'), JSON.stringify(labels, null, 1));
console.log(day.bursts.map((b) => `${b.seq} ${new Date(b.startT).toISOString().slice(11, 19)}-${new Date(b.endT).toISOString().slice(11, 19)} ep${b.episodeId} ${b.how} task ${bursts[b.seq].task}`).join('\n'));
console.log(day.episodes.map((e) => `${e.id} ${e.title} places=${Object.keys(e.places).join(' | ')} inputs=${e.inputs} sub=${e.submittedT}`).join('\n'));
