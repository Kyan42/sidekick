// The dev runner's own tab (and a Note test page opened from this server) gets
// captured when the extension is recording. Drop every line from any tab that
// was ever on one of these pages, so a run never reads about itself.

export const OWN_PAGE_PREFIXES = [
  'localhost:5179/dev/',
  'localhost:5179/extension/',
  '127.0.0.1:5179/dev/',
  '127.0.0.1:5179/extension/',
];

const isOwnUrl = (url) => OWN_PAGE_PREFIXES.some((p) => String(url || '').toLowerCase().startsWith(p));

/** Returns { events, dropped, tabs }: the log without those tabs' lines, and how many lines and tabs went. */
export function dropOwnTabs(events) {
  const own = new Set();
  for (const e of events) {
    if (e?.tabId == null) continue;
    // A nav line has the new address in its url; the text repeats it.
    if (isOwnUrl(e.url) || (e.kind === 'nav' && isOwnUrl(String(e.text || '').replace(/^went to /, '')))) own.add(e.tabId);
  }
  const kept = events.filter((e) => !(e?.tabId != null && own.has(e.tabId)));
  return { events: kept, dropped: events.length - kept.length, tabs: own.size };
}
