#!/usr/bin/env node
// Throwaway experiment: how often would cheap code detectors offer help on a
// real capture log? Usage: node detect.mjs <log.json> [more...] [--show]
// Prints counts only; --show lists gated offers with host-only reasons.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// ---------- constants ----------
export const SEC = 1000;
export const MIN = 60 * SEC;
export const ACTIVE_GAP_MS = 2 * MIN; // gaps shorter than this count as active time

export const COPY_PASTE_MIN = 3; // transfers between the same two hosts...
export const COPY_PASTE_WINDOW_MS = 5 * MIN; // ...within this window

export const FORM_AWAY_MS = 10 * MIN; // away from a half-filled form at least this long

export const LOOKUP_MIN_GAP_MS = 2 * MIN; // same search repeated at least this far apart
export const PAGE_REOPEN_MIN = 3; // same page opened this many times...
export const PAGE_REOPEN_MIN_TABS = 2; // ...from at least this many distinct tabs...
export const PAGE_REOPEN_WINDOW_MS = 30 * MIN; // ...within this window

export const PINGPONG_MIN = 8; // switches between the same two tabs...
export const PINGPONG_WINDOW_MS = 3 * MIN; // ...within this window, with no copy/paste

export const STALL_MIN_TYPED = 3; // typed events in the same field...
export const STALL_IDLE_MS = 45 * SEC; // ...then this long with no events
export const STALL_FIELD_WINDOW_MS = 10 * MIN; // typed events older than this do not count
export const LONG_TEXT_CHARS = 80; // a typed chunk this long suggests a long text field
export const LONG_FIELD_NAME = /message|comment|description|body|letter|note|bio|reply|compose|summary|why|about|feedback|details|story|post/i;

export const ABSENCE_MS = 30 * MIN;

export const PAUSE_MS = 5 * SEC; // offer only after this long with no input events
export const INPUT_KINDS = new Set(['typed', 'enter', 'pasted']);
export const COOLDOWN_MS = 10 * MIN; // between offers
export const MAX_OFFERS_PER_HOUR = 6; // rolling 60-minute window (wall clock)
export const HOUR_MS = 60 * MIN;

// lower number wins when detections compete for the same pause
export const PRIORITY = {
  'unfinished-form': 1,
  'copy-paste-loop': 2,
  'stalled-field': 3,
  'repeated-lookup': 4,
  'tab-ping-pong': 5,
  'absence-return': 6,
};
export const DETECTORS_ORDER = Object.keys(PRIORITY);

// ---------- helpers ----------
export const host = (url) => String(url || '').replace(/^[a-z]+:\/\//i, '').split(/[/#?]/)[0] || '(none)';
export const page = (url) => {
  const u = String(url || '').replace(/^[a-z]+:\/\//i, '').split(/[?#]/)[0].replace(/\/+$/, '');
  return u || '(none)';
};
const mins = (ms) => Math.max(1, Math.round(ms / MIN));
const isSwitch = (e) => e.kind === 'tab' && /^switched to this tab/.test(e.text || '');
const isTransfer = (e) => e.kind === 'copied' || e.kind === 'cut' || e.kind === 'pasted';
const USER_KINDS = new Set(['click', 'typed', 'chose', 'enter', 'copied', 'cut', 'pasted', 'selected', 'submitted']);
const isUserOn = (e) => USER_KINDS.has(e.kind) || isSwitch(e);

/** field descriptor from a typed/pasted/enter text: "role: name" after "into"/"in" */
export function fieldOf(text) {
  const m = /\b(?:into|in) ([a-z ]+: .*?)(?: with ".*)?$/i.exec(String(text || ''));
  return m ? m[1].trim() : '';
}
/** the quoted value in an event text (first quoted run) */
export function quoted(text) {
  const m = /"(.*)"/.exec(String(text || ''));
  return m ? m[1] : '';
}
export const normalise = (s) =>
  String(s || '').toLowerCase().replace(/^…|…$/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function loadEvents(json) {
  const arr = Array.isArray(json) ? json : Array.isArray(json?.events) ? json.events : [];
  return arr.filter((e) => e && Number.isFinite(e.t)).slice().sort((a, b) => a.t - b.t);
}

export function activeMs(events) {
  let sum = 0;
  for (let i = 1; i < events.length; i++) {
    const g = events[i].t - events[i - 1].t;
    if (g < ACTIVE_GAP_MS) sum += g;
  }
  return sum;
}

// ---------- detectors: (events) => [{ t, kind, reason, key, tabs }] ----------

export function copyPasteLoop(events) {
  const out = [];
  let lastCopy = null;
  const pairs = new Map(); // key -> transfer times
  for (const e of events) {
    if (e.kind === 'copied' || e.kind === 'cut') lastCopy = e;
    else if (e.kind === 'pasted' && lastCopy && lastCopy.tabId !== e.tabId) {
      const hs = [host(lastCopy.url), host(e.url)].sort();
      const key = `copy-paste-loop:${hs[0]}|${hs[1]}`;
      const times = (pairs.get(key) || []).filter((t) => e.t - t <= COPY_PASTE_WINDOW_MS);
      times.push(e.t);
      pairs.set(key, times);
      if (times.length === COPY_PASTE_MIN) {
        out.push({
          t: e.t,
          kind: 'copy-paste-loop',
          key,
          tabs: [lastCopy.tabId, e.tabId],
          reason: `copy-paste loop between ${host(lastCopy.url)} and ${host(e.url)} (${times.length} times in ${mins(e.t - times[0])} min)`,
        });
        pairs.set(key, []);
      }
    }
  }
  return out;
}

export function unfinishedForm(events) {
  const out = [];
  const forms = new Map(); // page -> { fields:Set, typedAt, offered }
  const lastSeen = new Map(); // page -> last user event time on it
  for (const e of events) {
    const p = page(e.url);
    if (!e.url) continue;
    if (e.kind === 'submitted') forms.delete(p);
    const f = forms.get(p);
    if (f && f.typed && !f.offered && isUserOn(e) && lastSeen.has(p) && e.t - lastSeen.get(p) >= FORM_AWAY_MS) {
      f.offered = true;
      out.push({
        t: e.t,
        kind: 'unfinished-form',
        key: `unfinished-form:${p}`,
        tabs: [e.tabId],
        reason: `back on unfinished form on ${host(e.url)} after ${mins(e.t - lastSeen.get(p))} min (${f.fields.size} field(s) filled, no submit)`,
      });
    }
    if (e.kind === 'typed' || e.kind === 'chose') {
      const cur = forms.get(p) || { fields: new Set(), typed: false, offered: false };
      cur.fields.add(fieldOf(e.text) || e.text);
      if (e.kind === 'typed') cur.typed = true; // a chose-only page does not qualify
      forms.set(p, cur);
    }
    if (isUserOn(e)) lastSeen.set(p, e.t);
  }
  return out;
}

export function repeatedLookup(events) {
  const out = [];
  const searches = new Map(); // norm -> first time
  const opens = new Map(); // page -> [{t, tabId}]
  for (const e of events) {
    if (e.kind === 'enter') {
      const q = normalise(quoted(e.text));
      if (q) {
        const first = searches.get(q);
        if (first === undefined) searches.set(q, e.t);
        else if (first !== null && e.t - first >= LOOKUP_MIN_GAP_MS) {
          searches.set(q, null); // once per query
          out.push({
            t: e.t,
            kind: 'repeated-lookup',
            key: `repeated-lookup:search:${q}`,
            tabs: [e.tabId],
            reason: `same search repeated on ${host(e.url)} (${mins(e.t - first)} min after the first)`,
          });
        }
      }
    }
    if (e.kind === 'nav' && e.url) {
      const p = page(e.url);
      const list = (opens.get(p) || []).filter((o) => e.t - o.t <= PAGE_REOPEN_WINDOW_MS);
      list.push({ t: e.t, tabId: e.tabId });
      opens.set(p, list);
      const tabs = new Set(list.map((o) => o.tabId));
      if (list.length >= PAGE_REOPEN_MIN && tabs.size >= PAGE_REOPEN_MIN_TABS) {
        out.push({
          t: e.t,
          kind: 'repeated-lookup',
          key: `repeated-lookup:page:${p}`,
          tabs: [e.tabId],
          reason: `same page on ${host(e.url)} opened ${list.length} times from ${tabs.size} tabs in ${mins(e.t - list[0].t)} min`,
        });
        opens.set(p, []);
      }
    }
  }
  return out;
}

export function tabPingPong(events) {
  const out = [];
  let prev = null; // previous switch target {tabId,url}
  let run = null; // { a, b, times: [] }
  for (const e of events) {
    if (isTransfer(e) && run && (e.tabId === run.a.tabId || e.tabId === run.b.tabId)) run = null;
    if (!isSwitch(e)) continue;
    if (prev && prev.tabId !== e.tabId) {
      const samePair = run && ((run.a.tabId === prev.tabId && run.b.tabId === e.tabId) || (run.b.tabId === prev.tabId && run.a.tabId === e.tabId));
      if (!samePair) run = { a: prev, b: e, times: [] };
      run.times = run.times.filter((t) => e.t - t <= PINGPONG_WINDOW_MS);
      run.times.push(e.t);
      if (run.times.length >= PINGPONG_MIN) {
        const hs = [host(run.a.url), host(run.b.url)].sort();
        out.push({
          t: e.t,
          kind: 'tab-ping-pong',
          key: `tab-ping-pong:${hs[0]}|${hs[1]}`,
          tabs: [run.a.tabId, run.b.tabId],
          reason: `switched between ${hs[0]} and ${hs[1]} ${run.times.length} times in ${mins(e.t - run.times[0])} min with no copy/paste`,
        });
        run = null;
      }
    }
    prev = e;
  }
  return out;
}

/** The log does not record field type (input vs textarea vs rich editor):
 * content.js calls all of them "text field". Heuristic: the typed chunk was
 * clipped from the start ("…", only done for non-<input> fields), or is long,
 * or the field name sounds like free text. */
export function looksLongField(e) {
  const q = quoted(e.text);
  return q.startsWith('…') || q.length >= LONG_TEXT_CHARS || LONG_FIELD_NAME.test(fieldOf(e.text));
}

export function stalledField(events) {
  const out = [];
  const typed = new Map(); // tab|field -> times
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.kind !== 'typed') continue;
    const field = fieldOf(e.text);
    if (!field) continue;
    const k = `${e.tabId}|${field}`;
    const times = (typed.get(k) || []).filter((t) => e.t - t <= STALL_FIELD_WINDOW_MS);
    times.push(e.t);
    typed.set(k, times);
    const next = events[i + 1];
    if (times.length >= STALL_MIN_TYPED && looksLongField(e) && next && next.t - e.t >= STALL_IDLE_MS) {
      // a "left Chrome" line right after means the tab was not focused
      if (next.kind === 'focus' && /^left/.test(next.text || '')) continue;
      out.push({
        t: e.t + STALL_IDLE_MS,
        kind: 'stalled-field',
        key: `stalled-field:${page(e.url)}|${field}`,
        tabs: [e.tabId],
        reason: `stalled on a long text field on ${host(e.url)} (${times.length} typed bursts, then ${Math.round((next.t - e.t) / SEC)} s idle)`,
      });
      typed.set(k, []);
    }
  }
  return out;
}

export function absenceReturn(events) {
  const out = [];
  for (let i = 1; i < events.length; i++) {
    const g = events[i].t - events[i - 1].t;
    if (g >= ABSENCE_MS) {
      const e = events[i];
      out.push({
        t: e.t,
        kind: 'absence-return',
        key: `absence-return:${e.t}`,
        tabs: e.tabId == null ? [] : [e.tabId],
        reason: `back after ${mins(g)} min away (last seen on ${host(events[i - 1].url)})`,
      });
    }
  }
  return out;
}

export const DETECTORS = {
  'copy-paste-loop': copyPasteLoop,
  'unfinished-form': unfinishedForm,
  'repeated-lookup': repeatedLookup,
  'tab-ping-pong': tabPingPong,
  'stalled-field': stalledField,
  'absence-return': absenceReturn,
};

export function detectAll(events) {
  return Object.values(DETECTORS).flatMap((fn) => fn(events)).sort((a, b) => a.t - b.t);
}

// ---------- gating ----------

/** Offer time: first moment after d.t ending PAUSE_MS without input events.
 * Returns null when the person leaves the detection's tabs before that. */
export function pauseAfter(d, events) {
  let cand = d.t;
  for (const e of events) {
    if (e.t <= d.t) continue;
    if (e.t >= cand + PAUSE_MS) break;
    if (d.tabs.length && e.tabId != null && !d.tabs.includes(e.tabId)) return null;
    if (INPUT_KINDS.has(e.kind)) cand = e.t;
  }
  return cand + PAUSE_MS;
}

export function gate(detections, events) {
  const cands = [];
  for (const d of detections) {
    const at = pauseAfter(d, events);
    if (at !== null) cands.push({ ...d, at });
  }
  cands.sort((a, b) => a.at - b.at || PRIORITY[a.kind] - PRIORITY[b.kind]);
  const offers = [];
  const usedKeys = new Set();
  const done = new Set();
  for (let i = 0; i < cands.length; i++) {
    if (done.has(i)) continue;
    // everything waiting on the same pause competes; best priority wins
    const group = [];
    for (let j = i; j < cands.length && cands[j].at - cands[i].at < PAUSE_MS; j++) if (!done.has(j)) group.push(j);
    group.sort((x, y) => PRIORITY[cands[x].kind] - PRIORITY[cands[y].kind] || cands[x].at - cands[y].at);
    for (const j of group) {
      done.add(j);
      const c = cands[j];
      const last = offers[offers.length - 1];
      if (usedKeys.has(c.key)) continue;
      if (last && c.at - last.at < COOLDOWN_MS) continue;
      if (offers.filter((o) => c.at - o.at < HOUR_MS).length >= MAX_OFFERS_PER_HOUR) continue;
      offers.push(c);
      usedKeys.add(c.key);
    }
  }
  return offers;
}

// ---------- report ----------

export function analyse(events) {
  const raw = detectAll(events);
  const offers = gate(raw, events);
  const act = activeMs(events);
  const per = {};
  for (const k of DETECTORS_ORDER) {
    per[k] = { raw: raw.filter((d) => d.kind === k).length, gated: offers.filter((d) => d.kind === k).length };
  }
  return { events: events.length, activeMs: act, raw, offers, per, start: events[0]?.t ?? 0 };
}

const fmtOffset = (ms) => {
  const s = Math.round(ms / SEC);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

function printBlock(label, r, show) {
  const hours = r.activeMs / HOUR_MS;
  console.log(`\n== ${label}: ${(r.activeMs / MIN).toFixed(1)} active min, ${r.events} events`);
  console.log(`   ${'detector'.padEnd(17)} ${'raw'.padStart(5)} ${'gated'.padStart(6)} ${'gated/act.hr'.padStart(13)}`);
  let tr = 0;
  let tg = 0;
  for (const k of DETECTORS_ORDER) {
    const { raw, gated } = r.per[k];
    tr += raw;
    tg += gated;
    console.log(`   ${k.padEnd(17)} ${String(raw).padStart(5)} ${String(gated).padStart(6)} ${(hours ? gated / hours : 0).toFixed(2).padStart(13)}`);
  }
  console.log(`   ${'all'.padEnd(17)} ${String(tr).padStart(5)} ${String(tg).padStart(6)} ${(hours ? tg / hours : 0).toFixed(2).padStart(13)}`);
  if (show && r.offers) for (const o of r.offers) console.log(`   ${fmtOffset(o.at - r.start).padStart(8)}  ${o.kind.padEnd(16)} ${o.reason}`);
}

function main(argv) {
  const show = argv.includes('--show');
  const files = argv.filter((a) => a !== '--show');
  if (!files.length) {
    console.error('usage: node detect.mjs <log.json> [more logs...] [--show]');
    process.exit(1);
  }
  console.log('note: field type (input vs textarea vs rich editor) is not in the log; stalled-field uses a long-text heuristic.');
  const total = { events: 0, activeMs: 0, per: Object.fromEntries(DETECTORS_ORDER.map((k) => [k, { raw: 0, gated: 0 }])) };
  for (const f of files) {
    const r = analyse(loadEvents(JSON.parse(readFileSync(f, 'utf8'))));
    printBlock(f, r, show);
    total.events += r.events;
    total.activeMs += r.activeMs;
    for (const k of DETECTORS_ORDER) {
      total.per[k].raw += r.per[k].raw;
      total.per[k].gated += r.per[k].gated;
    }
  }
  if (files.length > 1) printBlock('TOTAL', total, false);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
