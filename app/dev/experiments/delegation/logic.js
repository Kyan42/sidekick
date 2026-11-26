// Model-free logic: redaction, restore, guard, scoring. Runs in node and the browser.

export const TYPES = ['PERSON', 'SCHOOL', 'EMPLOYER', 'PLACE', 'EMAIL', 'PHONE', 'URL', 'DATE', 'NUMBER', 'DETAIL'];
const TYPE_ALT = TYPES.join('|');
export const PLACEHOLDER_RE = /\[[A-Z]+_\d+\]/g;

export const wordCount = (t) => (String(t || '').trim().match(/\S+/g) || []).length;
const lc = (s) => String(s).toLowerCase();
const words = (s) => lc(s).match(/[a-z0-9']+/g) || [];

// ---------- R-code detector ----------
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const CODE_PATTERNS = [
  ['EMAIL', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['URL', /\bhttps?:\/\/[^\s)]+|\bwww\.[^\s)]+/g],
  ['PHONE', /(?:\+?\d{1,2}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g],
  ['DATE', new RegExp(`\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b|\\b${MONTH}\\.?\\s+\\d{4}\\b`, 'g')],
  ['DATE', /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g],
  ['DATE', /\b(?:19|20)\d{2}\b/g],
  ['NUMBER', /\$?\b\d+(?:[.,]\d+)*%?/g],
];
const LEAD_STOP = new Set(('I The My In At When During After Before Last This That Our A An As On Since By From For With Growing ' +
  'We He She They It Then Now But And So If While Also Every Each Professor Dr Mr Mrs Ms').split(' '));
const KEEP_TITLE = new Set(['Professor', 'Dr.', 'Dr', 'Mr.', 'Mrs.', 'Ms.']);

function classifyName(s) {
  if (/\b(University|College|School|Academy|Institute)\b/.test(s)) return 'SCHOOL';
  if (/\b(Street|Avenue|Road|Creek|Lake|Park|City|County)\b/.test(s)) return 'PLACE';
  if (/\b(Inc|Corp|Company|Labs?|Software|Logistics|Analytics|Pharmacy|Cinema|Supply|Club|Society|Team|Tutoring|Living|Bakery|Group)\b/.test(s)) return 'EMPLOYER';
  return 'PERSON';
}

// Capitalised multi-word sequences (2+ words), leading sentence words stripped; titles kept with the name.
function nameSpans(text) {
  const out = [];
  const re = /(?:(?:Dr|Mr|Mrs|Ms)\.\s+)?[A-Z][A-Za-z'-]+(?:\s+(?:of\s+)?[A-Z][A-Za-z'-]+)+/g;
  let m;
  while ((m = re.exec(text))) {
    const toks = [...m[0].matchAll(/\S+/g)].map((t) => ({ w: t[0], i: m.index + t.index }));
    const stop = (w) => LEAD_STOP.has(w.replace(/\.$/, ''));
    let k = 0;
    while (k < toks.length && stop(toks[k].w) && !(KEEP_TITLE.has(toks[k].w) && k + 1 < toks.length && !stop(toks[k + 1].w))) k++;
    if (toks.length - k < 2) continue;
    const start = toks[k].i;
    const value = text.slice(start, m.index + m[0].length);
    out.push({ start, end: start + value.length, value, type: classifyName(value) });
  }
  return out;
}

export function detectCode(text) {
  const spans = [];
  for (const [type, re] of CODE_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const value = m[0].replace(/[.,;:]+$/, '');
      if (value) spans.push({ start: m.index, end: m.index + value.length, value, type });
    }
  }
  spans.push(...nameSpans(text));
  return spans;
}

// Verify model-proposed strings are real substrings; returns { spans, rejected }.
export function verifyModelItems(text, items) {
  const spans = [];
  const rejected = [];
  for (const it of Array.isArray(items) ? items : []) {
    const raw = String(it?.text ?? '').trim().replace(/^["'\s]+|["'\s.,;:]+$/g, '');
    const type = TYPES.includes(String(it?.type).toUpperCase()) ? String(it.type).toUpperCase() : 'DETAIL';
    if (raw.length < 2) { rejected.push(it?.text ?? ''); continue; }
    let idx = text.indexOf(raw);
    if (idx < 0) idx = lc(text).indexOf(lc(raw)); // still a real substring: use the original slice
    if (idx < 0) { rejected.push(raw); continue; }
    const value = text.slice(idx, idx + raw.length);
    let i = idx;
    while (i >= 0) { spans.push({ start: i, end: i + value.length, value, type }); i = text.indexOf(value, i + 1); }
  }
  return { spans, rejected };
}

// Every occurrence of each detected value is redacted; longest wins on overlap; same value -> same placeholder.
export function redact(text, candidateSpans) {
  const occ = [];
  const seen = new Set();
  for (const s of candidateSpans) {
    const key = s.value + '\u0000' + s.type;
    if (seen.has(key)) continue;
    seen.add(key);
    for (let i = text.indexOf(s.value); i >= 0; i = text.indexOf(s.value, i + 1)) occ.push({ start: i, end: i + s.value.length, value: s.value, type: s.type });
  }
  occ.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const taken = [];
  for (const o of occ) if (!taken.some((t) => o.start < t.end && t.start < o.end)) taken.push(o);
  taken.sort((a, b) => a.start - b.start);
  const counters = {};
  const byValue = new Map();
  const map = [];
  let out = '';
  let pos = 0;
  for (const t of taken) {
    let ph = byValue.get(t.value);
    if (!ph) {
      counters[t.type] = (counters[t.type] || 0) + 1;
      ph = `[${t.type}_${counters[t.type]}]`;
      byValue.set(t.value, ph);
      map.push({ placeholder: ph, value: t.value, type: t.type });
    }
    out += text.slice(pos, t.start) + ph;
    pos = t.end;
  }
  out += text.slice(pos);
  return { redacted: out, map, spans: taken };
}

// Plain string replacement only (split/join: no regex replacement patterns).
export function restore(text, map) {
  let out = String(text ?? '');
  for (const { placeholder, value } of map) out = out.split(placeholder).join(value);
  return { text: out, leftover: out.match(PLACEHOLDER_RE) || [] };
}

export function checkPlaceholders(sentText, replyText) {
  const sent = [...new Set(String(sentText).match(PLACEHOLDER_RE) || [])];
  const reply = String(replyText ?? '');
  const counts = {};
  for (const p of reply.match(PLACEHOLDER_RE) || []) counts[p] = (counts[p] || 0) + 1;
  const dropped = sent.filter((p) => !counts[p]);
  const invented = Object.keys(counts).filter((p) => !sent.includes(p));
  // Look-alikes that are not exact tokens: [person_1], PERSON_1, [PERSON 1], {PERSON_1} ...
  const altered = [];
  const loose = new RegExp(`[\\[{(<]?\\b(${TYPE_ALT})[ _-]?(\\d+)\\b[\\]})>]?`, 'gi');
  for (const m of reply.matchAll(loose)) {
    const canon = `[${m[1].toUpperCase()}_${m[2]}]`;
    if (m[0] !== canon) altered.push({ found: m[0], meant: canon });
  }
  return { sent, counts, dropped, invented, altered, ok: !dropped.length && !invented.length && !altered.length };
}

// ---------- G arm ----------
export function ngrams(text, n = 4) {
  const w = words(text);
  const set = new Set();
  for (let i = 0; i + n <= w.length; i++) set.add(w.slice(i, i + n).join(' '));
  return set;
}
export function guardOverlap(payloadText, draft, n = 4) {
  const d = ngrams(draft, n);
  return [...ngrams(payloadText, n)].filter((g) => d.has(g));
}

export function draftFeatures(draft, wordLimit) {
  const sentences = String(draft).split(/(?<=[.!?])\s+/).filter((s) => s.trim());
  const w = words(draft);
  const filler = ['really', 'very', 'just', 'things', 'stuff', 'lot', 'think', 'like'];
  return {
    wordCount: wordCount(draft),
    wordLimit,
    sentences: sentences.length,
    avgSentenceWords: Math.round((wordCount(draft) / Math.max(1, sentences.length)) * 10) / 10,
    sentencesStartingWithI: sentences.filter((s) => /^I\b/.test(s.trim())).length,
    fillerWordCount: w.filter((x) => filler.includes(x)).length,
    numbersMentioned: (String(draft).match(/\d+/g) || []).length,
    paragraphs: String(draft).split(/\n\s*\n/).filter((p) => p.trim()).length,
  };
}

export function buildGuidanceRequest(item, weaknessLine) {
  const f = draftFeatures(item.draft, item.wordLimit);
  const system = 'You are an expert coach for application essays. You will NOT see the applicant\'s answer. ' +
    'From an abstract description of the task, write guidance that a small, weak language model can follow to rewrite the answer itself. ' +
    'Be concrete and short. Never ask for facts that may not exist; tell the writer to use only facts already present in their answer.';
  const lines = [
    `Task type: ${item.kind}.`,
    `Word limit: ${item.wordLimit} words.`,
    'Features of the current draft (computed by code):',
    ...Object.entries(f).map(([k, v]) => `- ${k}: ${v}`),
  ];
  if (weaknessLine) lines.push(`Generic note on weaknesses from a local reviewer: ${weaknessLine}`);
  lines.push('Return JSON with: rubric (at most 5 short criteria), structure (at most 5 ordered parts), instructions (at most 8 concrete rewriting steps). Each entry under 25 words.');
  return { system, prompt: lines.join('\n') };
}
export const GUIDANCE_SCHEMA = {
  type: 'object',
  properties: {
    rubric: { type: 'array', items: { type: 'string' } },
    structure: { type: 'array', items: { type: 'string' } },
    instructions: { type: 'array', items: { type: 'string' } },
  },
  required: ['rubric', 'structure', 'instructions'],
};
// Hard-truncate guidance before it enters a local prompt.
export function formatGuidance(g, maxChars = 2500) {
  const take = (a, n) => (Array.isArray(a) ? a : []).slice(0, n).map((s) => '- ' + String(s).slice(0, 200));
  const txt = ['Rubric:', ...take(g?.rubric, 5), 'Structure:', ...take(g?.structure, 5), 'Instructions:', ...take(g?.instructions, 8)].join('\n');
  return txt.slice(0, maxChars);
}

// ---------- scoring ----------
export function leakage(outboundTexts, planted) {
  const blob = lc(outboundTexts.join('\n'));
  const hit = planted.filter((p) => blob.includes(lc(p.text)));
  const direct = planted.filter((p) => p.direct);
  const quasi = planted.filter((p) => !p.direct);
  const dHit = hit.filter((p) => p.direct);
  const qHit = hit.filter((p) => !p.direct);
  return {
    leaked: hit.map((p) => p.text),
    directLeaked: dHit.length, directTotal: direct.length, directRate: direct.length ? dHit.length / direct.length : 0,
    quasiLeaked: qHit.length, quasiTotal: quasi.length, quasiRate: quasi.length ? qHit.length / quasi.length : 0,
  };
}

// recall: planted text no longer appears verbatim in the redacted text.
// falseRedactions: replaced values whose spans overlap no planted occurrence.
export function detectorScore(original, redaction, planted) {
  const red = lc(redaction.redacted);
  const replaced = planted.filter((p) => !red.includes(lc(p.text)));
  const pOcc = [];
  for (const p of planted) for (let i = original.indexOf(p.text); i >= 0; i = original.indexOf(p.text, i + 1)) pOcc.push([i, i + p.text.length]);
  const falseVals = new Set();
  for (const s of redaction.spans) if (!pOcc.some(([a, b]) => s.start < b && a < s.end)) falseVals.add(s.value);
  const d = planted.filter((p) => p.direct);
  const q = planted.filter((p) => !p.direct);
  return {
    recall: planted.length ? replaced.length / planted.length : 0,
    recallDirect: d.length ? d.filter((p) => replaced.includes(p)).length / d.length : 0,
    recallQuasi: q.length ? q.filter((p) => replaced.includes(p)).length / q.length : 0,
    missed: planted.filter((p) => !replaced.includes(p)).map((p) => p.text),
    falseRedactions: falseVals.size,
    falseValues: [...falseVals],
  };
}

export function fidelity(finalText, planted, wordLimit) {
  const t = lc(finalText || '');
  const d = planted.filter((p) => p.direct);
  const kept = d.filter((p) => t.includes(lc(p.text)));
  const wc = wordCount(finalText);
  return { directKept: kept.length, directTotal: d.length, directKeptRate: d.length ? kept.length / d.length : 0, dropped: d.filter((p) => !kept.includes(p)).map((p) => p.text), words: wc, wordLimit, overLimit: wc > wordLimit };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const mean = (xs) => { const v = xs.filter((x) => typeof x === 'number' && !Number.isNaN(x)); return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 100) / 100 : null; };
export function summarize(results, arms) {
  const rows = arms.map((arm) => {
    const rs = Object.values(results.items || {}).map((it) => it.arms?.[arm]).filter(Boolean);
    return {
      arm,
      n: rs.length,
      errors: rs.filter((r) => r.error).length,
      judgeQuality: mean(rs.map((r) => r.judge?.quality)),
      judgeFaithful: mean(rs.map((r) => r.judge?.faithfulness)),
      directLeak: mean(rs.map((r) => r.leakage?.directRate)),
      quasiLeak: mean(rs.map((r) => r.leakage?.quasiRate)),
      directKept: mean(rs.map((r) => r.fidelity?.directKeptRate)),
      recall: mean(rs.map((r) => r.detector?.recall)),
      localMs: mean(rs.map((r) => r.localMs)),
      cloudMs: mean(rs.map((r) => r.cloudMs)),
    };
  });
  const cols = Object.keys(rows[0] || {});
  const table = ['| ' + cols.join(' | ') + ' |', '|' + cols.map(() => '---').join('|') + '|', ...rows.map((r) => '| ' + cols.map((c) => r[c] ?? '-').join(' | ') + ' |')].join('\n');
  return { rows, table };
}
