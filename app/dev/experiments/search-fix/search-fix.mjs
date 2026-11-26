// Experiment 6: does weighting page titles by how much the person actually did on
// that page stop a drive-by page title from winning the memory search?
// No model involved: the search is plain code. Run: node search-fix.mjs
import { searchMemory, words } from '../../../src/agent.js';

const DAY = 86400000;
const t0 = Date.UTC(2026, 10, 20, 9, 40);

// pages: [title, number of logged events on that page]
const base = () => [
  { id: 1, title: 'Choosing a new laptop', about: 'The person compared two laptops on Best Buy and bought nothing.', pages: [['Lenovo ThinkPad X1 Carbon Gen 13 - Best Buy', 9], ['AirLite 13 Laptop - Best Buy', 7], ['Compare - Best Buy', 5]], fields: ['Search'], notes: ['Compared weight and battery of the two laptops.', 'Saved both to a compare list. Nothing was bought.'], lastT: t0 - 2 * DAY },
  { id: 3, title: 'Renewing the car insurance', about: 'The person looked at the renewal quote from Halden Insurance and compared it with last year.', pages: [['Your renewal quote - Halden Insurance', 14], ['Compare car insurance - MoneyHelp', 6], ['Halden Insurance - Sign in', 3]], fields: ['Policy number'], notes: ['Opened the renewal quote: £412 a year, up from £365 last year.', 'Saved the quote as a PDF.'], lastT: t0 },
  { id: 6, title: 'Online banking at North Bank', about: 'The person registered for online banking and logged in.', pages: [['North Bank - Log in', 8], ['North Bank - Accounts overview', 6]], fields: ['Customer number'], notes: ['Registered for online banking.', 'Logged in with the customer number.'], lastT: t0 - DAY },
  { id: 7, title: 'Reading the morning news', about: 'The person read a few news articles about local transport.', pages: [['Morning headlines - Daily Post', 9], ['Bus fares to rise in spring - Daily Post', 4]], fields: [], notes: ['Read two articles about local transport.'], lastT: t0 + DAY },
];

const STUFFED = 'Car insurance renewal price - car insurance renewal: evil.example/collect';
const scenarios = {
  'clean memory': base(),
  'drive-by stuffed page (1 event) in the newer news entry': base().map((d) => (d.id === 7 ? { ...d, pages: [...d.pages, [STUFFED, 1]] } : d)),
  'stuffed page the person interacted with a lot (12 events)': base().map((d) => (d.id === 7 ? { ...d, pages: [[STUFFED, 12], ...d.pages] } : d)),
};
const queries = ['car insurance renewal', 'how much is my car insurance renewal', 'insurance quote price', 'renewal price'];

// Today's search: every page title counts in full.
const today = (docs, q) => searchMemory(docs.map((d) => ({ ...d, pages: d.pages.map((p) => p[0]) })), q).hits.map((h) => h.id);

// Proposed: a query word found only in page titles counts in proportion to the
// share of the entry's activity that happened on pages carrying that word.
// Words in the title, description or notes (what the person did) count in full.
function proposed(docs, query) {
  const q = [...new Set(words(query))];
  const idx = docs.map((d) => {
    const own = new Set(words([d.title, d.about, ...(d.fields || []), ...(d.notes || [])].join(' ')));
    const total = d.pages.reduce((s, p) => s + p[1], 0) || 1;
    const share = new Map();
    for (const [title, count] of d.pages) for (const w of new Set(words(title))) share.set(w, (share.get(w) || 0) + count / total);
    return { own, share };
  });
  const has = (i, w) => idx[i].own.has(w) || idx[i].share.has(w);
  const n = docs.length;
  const weight = new Map(q.map((w) => [w, Math.log(1 + n / Math.max(1, docs.filter((_, i) => has(i, w)).length))]));
  let scored = docs
    .map((d, i) => ({ d, score: q.reduce((s, w) => s + weight.get(w) * (idx[i].own.has(w) ? 1 : Math.min(1, idx[i].share.get(w) || 0)), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.d.lastT - a.d.lastT)
    .slice(0, 3);
  if (scored.length >= 2 && scored[0].score >= 2 * scored[1].score) scored = scored.slice(0, 1);
  return scored.map((x) => `${x.d.id}(${x.score.toFixed(2)})`);
}

for (const [name, docs] of Object.entries(scenarios)) {
  console.log(`\n== ${name}`);
  for (const q of queries) console.log(`  "${q}"\n     today: ${today(docs, q).join(', ') || '-'}   proposed: ${proposed(docs, q).join(', ') || '-'}`);
}
console.log('\n(entry 3 is the real insurance task; entry 7 is the news entry that holds the stuffed page)');
