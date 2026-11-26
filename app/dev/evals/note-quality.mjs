// Scores notes against the log lines they were written from. No labels needed.
//
//   node app/dev/evals/note-quality.mjs <day.json> [run.json ...] [--show=<seq,seq>]
//     prints one row for the notes stored in the day file and one per run file
//     (a run made with describe=model holds the notes it wrote). Counts only,
//     unless --show names bursts to print (their notes are the person's data).
//
// Per note, from the burst's own lines:
//   named        the note or subject uses a word from a page title that is
//                specific to the page (not the site's name or a section word)
//   typed said   for bursts where something was typed: the note carries at
//                least two of the content words that were typed
//   copied       the note repeats eight or more typed words in a row (a note
//                that pastes the message is not a summary)
//   filler       the note talks about switching tabs or apps, or leaving Chrome
//   unsupported  names and numbers in the note that appear nowhere in the lines
// "good" is the share of notes that are named, say what was typed when
// something was, and have no filler, no copy and nothing unsupported.
// These are rough word checks, not a judgement of meaning: read a sample too.
import { readFileSync } from 'node:fs';

const STOP = new Set(
  'the and for with from that this then into onto were was are been have has had not but you your they their them his her its our out over under about after before while when what which who whom will would could should can may might just also very more most some any each other than then there here http https www com org net html page pages site tab tabs new open opened opens click clicked clicks typed pasted went read reads link links button item field text textbox combobox search results result user person people'.split(
    ' ',
  ),
);
// Words that name a site section or a browser thing, not what the page is about.
const SECTION = new Set('home feed inbox messaging messages notifications search dashboard explore settings account login sign signin google gmail chrome mail drive docs'.split(' '));
const FILLER = /\b(switch(?:ed|ing|es)? (?:to|back to|between|away|apps?|tabs?)|another (?:app|application|tab|window)|left (?:the )?chrome|leaving (?:the )?chrome|exit(?:ed|ing)? (?:the )?chrome|returned to (?:the )?chrome|came back to (?:the )?chrome|away from chrome|before (?:leaving|switching|exiting)|opened a new tab|new tab)\b/i;

const words = (s) => (String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length >= 4 && !STOP.has(w));
const stem = (w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const stems = (s) => new Set(words(s).map(stem));

/** The quoted text of typed and pasted lines (never the field label; hidden text has no quotes). */
export function typedText(events) {
  const out = [];
  for (const e of events || []) {
    if (e.kind !== 'typed' && e.kind !== 'pasted') continue;
    const m = /^(?:typed|pasted) "([\s\S]*)" into /.exec(String(e.text ?? '')) || /^pasted "([\s\S]*)"$/.exec(String(e.text ?? ''));
    if (m && m[1].trim()) out.push(m[1]);
  }
  return out;
}

/** What a burst's lines hold that a note could be specific about. */
export function burstFacts(events) {
  const evs = (events || []).filter((e) => e.kind !== 'idle');
  const siteWords = new Set();
  for (const e of evs) for (const part of String(e.url || '').split('/')[0].split('.')) if (part.length >= 3) siteWords.add(part.toLowerCase());
  const titleWords = new Set();
  for (const e of evs) {
    if (!e.title || e.kind === 'tab' || e.kind === 'nav' || e.kind === 'focus') continue;
    for (const w of words(String(e.title).replace(/^\(\d+\+?\)\s*/, ''))) if (!siteWords.has(w) && !SECTION.has(w)) titleWords.add(stem(w));
  }
  const typed = typedText(evs);
  const typedWords = new Set(typed.flatMap((t) => words(t)).map(stem));
  const all = new Set();
  for (const e of evs) for (const w of (`${e.title || ''} ${e.text || ''} ${e.url || ''}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])) all.add(stem(w));
  return { titleWords, typedWords, typed, all };
}

const run8 = (note, typed) => {
  const n = (String(note).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ');
  for (const t of typed) {
    const tw = String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    for (let i = 0; i + 8 <= tw.length; i++) if (n.includes(tw.slice(i, i + 8).join(' '))) return true;
  }
  return false;
};

/** Names and numbers in the note that the lines do not hold. */
export function unsupportedIn(note, facts) {
  const out = [];
  const sentences = String(note || '').split(/(?<=[.!?])\s+/);
  for (const s of sentences) {
    const toks = s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
    toks.forEach((tok, i) => {
      const isNumber = /^\d[\d.,:]*$/.test(tok) && tok.replace(/\D/g, '').length >= 2;
      const isName = i > 0 && /^\p{Lu}/u.test(tok) && tok.length >= 3;
      if (!isNumber && !isName) return;
      const w = stem(tok.toLowerCase().replace(/['’]s$/, ''));
      if (['user', 'person', 'chrome', 'they', 'the'].includes(w)) return;
      if (!facts.all.has(w) && ![...facts.all].some((a) => a.length >= 4 && (a.startsWith(w) || w.startsWith(a)))) out.push(tok);
    });
  }
  return out;
}

export function scoreNote({ subject, note }, facts) {
  const text = stems(`${subject || ''} ${note || ''}`);
  const named = facts.titleWords.size ? [...facts.titleWords].some((w) => text.has(w)) : null;
  const typedHits = [...facts.typedWords].filter((w) => text.has(w)).length;
  const typedSaid = facts.typedWords.size >= 2 ? typedHits >= 2 : null;
  const copied = run8(note, facts.typed);
  const filler = FILLER.test(String(note || ''));
  const unsupported = unsupportedIn(note, facts);
  const good = named !== false && typedSaid !== false && !copied && !filler && unsupported.length === 0;
  return { named, typedSaid, copied, filler, unsupported, good, words: (String(note || '').match(/\S+/g) || []).length };
}

/** rows: [{ seq, subject, note }]; day: the debug export. */
export function scoreNotes(day, rows) {
  const byId = new Map((day.events || []).map((e) => [e.id, e]));
  const stored = new Map((day.bursts || []).map((b) => [b.seq, b]));
  const per = [];
  for (const r of rows) {
    // A row of a re-cut run carries its own lines; otherwise the stored burst of that seq has them.
    const ids = r.eventIds || stored.get(r.seq)?.eventIds;
    if (!ids || !r.note) continue;
    const facts = burstFacts(ids.map((i) => byId.get(i)).filter(Boolean));
    per.push({ seq: r.seq, ...scoreNote(r, facts) });
  }
  const share = (list, f) => {
    const on = list.filter((x) => f(x) !== null);
    return on.length ? Math.round((100 * on.filter((x) => f(x)).length) / on.length) : null;
  };
  return {
    n: per.length,
    named: share(per, (x) => x.named),
    typedSaid: share(per, (x) => x.typedSaid),
    typedN: per.filter((x) => x.typedSaid !== null).length,
    copied: share(per, (x) => x.copied),
    filler: share(per, (x) => x.filler),
    unsupported: share(per, (x) => x.unsupported.length > 0),
    good: share(per, (x) => x.good),
    words: per.length ? Math.round(per.reduce((a, x) => a + x.words, 0) / per.length) : 0,
    per,
  };
}

const cell = (v, w = 6) => (v == null ? '-' : `${v}%`).padStart(w);
export function line(name, s) {
  return `${name.padEnd(22)}${String(s.n).padStart(4)}  ${cell(s.good)} ${cell(s.named)} ${cell(s.typedSaid, 7)} (${String(s.typedN).padStart(2)}) ${cell(s.filler)} ${cell(s.unsupported, 8)} ${cell(s.copied)} ${String(s.words).padStart(6)}`;
}
export const HEADER = `${'notes'.padEnd(22)}   n    good  named   typed said   filler unsupp. copied  words`;

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  const show = (args.find((a) => a.startsWith('--show=')) || '').slice(7).split(',').filter(Boolean).map(Number);
  if (!files.length) {
    console.error('usage: node app/dev/evals/note-quality.mjs <day.json> [run.json ...] [--show=<seq,seq>]');
    process.exit(2);
  }
  const day = JSON.parse(readFileSync(files[0], 'utf8'));
  const sets = [{ name: 'as stored', rows: (day.bursts || []).filter((b) => b.ok).map((b) => ({ seq: b.seq, subject: b.subject, note: b.note })) }];
  for (const f of files.slice(1)) {
    const run = JSON.parse(readFileSync(f, 'utf8'));
    sets.push({ name: `${run.name}${run.settings?.variant ? ` (${run.settings.variant})` : ''}`, rows: (run.bursts || []).filter((r) => r.ok && r.note).map((r) => ({ seq: r.seq, subject: r.subject, note: r.note, ...(r.eventIds ? { eventIds: r.eventIds } : {}) })) });
  }
  console.log(HEADER);
  for (const set of sets) {
    const s = scoreNotes(day, set.rows);
    console.log(line(set.name, s));
    for (const seq of show) {
      const r = set.rows.find((x) => x.seq === seq);
      const p = s.per.find((x) => x.seq === seq);
      if (r && p) console.log(`    #${seq} [${p.good ? 'good' : 'not good'}${p.named === false ? ', not named' : ''}${p.typedSaid === false ? ', typed not said' : ''}${p.filler ? ', filler' : ''}${p.copied ? ', copied' : ''}${p.unsupported.length ? `, unsupported: ${p.unsupported.join(' ')}` : ''}] ${r.subject} | ${r.note}`);
    }
  }
}
