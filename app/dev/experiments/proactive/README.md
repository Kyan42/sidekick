# proactive: when would cheap detectors offer help?
Run: `node detect.mjs <log.json> [more logs...] [--show]` (log = event array or `{ events: [...] }`); `--show` lists gated offers with host-only reasons.
Six detectors (copy-paste loop, unfinished form, repeated lookup, tab ping-pong, stalled field, absence return) then gating: 5 s input pause, 10 min cooldown, 6/hr, once per key, priority.
All thresholds are named constants at the top of `detect.mjs`. Tests: `node --test detect.test.mjs`.
`sample-log.json` is derived from `capture-test/extension/sample-log.js`; field type is not in the log, so stalled-field is a heuristic.
