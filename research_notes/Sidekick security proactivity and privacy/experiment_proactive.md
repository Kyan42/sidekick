# Experiment 4: how often would simple "offer help now" detectors fire on real sessions

Run 21 Nov 2026. First-hand measurement on the project owner's three recorded browsing sessions (private; only counts were looked at and only counts are recorded here). No model involved.

## Setup
- Six detectors written as plain code over the activity log (`app/dev/experiments/proactive/detect.mjs`, 9 unit tests passing):
  1. copy-paste loop: 3+ copy-to-paste transfers between the same two tabs in 5 minutes
  2. return to an unfinished form: typed into a page, left 10+ minutes with no submit, came back
  3. repeated lookup: same search text entered twice 2+ minutes apart, or the same page opened 3+ times from 2+ tabs in 30 minutes
  4. tab ping-pong without transfer: 8+ switches between the same two tabs in 3 minutes with no copy or paste
  5. stalled on a long text field: several typing bursts in one field, then 45+ seconds of silence
  6. return after 30+ minutes away
- Gating rules taken from the research on interruption: offer only at a 5-second pause in typing; drop the offer if the person leaves those tabs first; at most one offer per 10 minutes; the same thing is offered at most once per session; fixed priority when two compete.

## Result
| Session | Active minutes | Events | Moments detected | Offers after gating |
|---|---|---|---|---|
| 1 (application writing with a detour) | 14.4 | 109 | 1 | 1 |
| 2 (application writing with a detour) | 13.9 | 121 | 4 | 1 |
| 3 (homework) | 5.5 | 81 | 0 | 0 |
| Total | 33.7 | 311 | 5 | 2 |

- By detector (detected / offered): tab ping-pong 2 / 2; copy-paste loop 1 / 0; repeated lookup 2 / 0; unfinished form 0; stalled field 0; return after absence 0.
- That is about 3.6 offers per active hour after gating, from 34 minutes of data. The sample is far too small to treat as a rate; it shows the pipeline runs on real logs and that gating removed 3 of 5 detections.
- The copy-paste loop in session 2 (the person moving text between an AI chat tab and an application form) was detected but lost to the gate. That is the most valuable moment in the data (the natural offer is "pull these across for you"), so the gate's priority and cooldown rules need tuning against more sessions.

## What the activity log is missing for proactive use (found while building)
- No field type: the log calls inputs, textareas and rich editors all "text field", so "stalled on a long answer" can only be guessed.
- No signal while the person is inside a field: typing is logged only when they leave the field or press Enter. Someone stuck mid-sentence produces no events at all, so the moment an offer would help most is invisible. Needed: focus and blur events and a count of keystrokes per few seconds (no text).
- No way to tell a reload from a deliberate visit (the navigation's transition type is not recorded), which inflates "opened this page again".
- No stable identity for a form across steps, and no reliable "this was sent" signal for forms submitted by script, so "unfinished form" both misses multi-step forms and can fire on forms already sent.
- No idle state (screen locked, or Chrome in front but the person away). Chrome has an idle API that would give this.

## What this means
- Code detectors are cheap enough to run on every event and fire rarely, which fits the published finding that small language models are poor at deciding when to speak (one 2026 study: an 8B model fired with 15% precision) while small non-LLM gates do better.
- Before building any offer, the capture step needs three additions that carry no text: field focus and blur, typing activity counts, and idle state.
