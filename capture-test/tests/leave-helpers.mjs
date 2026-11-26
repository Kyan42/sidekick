// Test helper for the leave-and-return rule: a copy of a log where every
// absence from Chrome lasts `awayMs` (the "came back" line, and everything
// after it, moves earlier). Lines logged while away are left out. Used by
// bursts.test.mjs and by the one-off script that wrote
// fixtures/before-leave.json with the cutter as it was before leaveMs.
export function shrinkAbsences(events, awayMs) {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  const out = [];
  let shift = 0;
  let leftT = null; // original time of the open "left Chrome" line
  for (const e of sorted) {
    const isLeave = e.kind === 'focus' && /^left Chrome/.test(e.text);
    const isBack = e.kind === 'focus' && /^came back/.test(e.text);
    if (leftT != null && !isBack) continue;
    if (isBack && leftT != null) {
      shift += Math.max(0, e.t - leftT - awayMs);
      leftT = null;
    }
    if (isLeave) leftT = e.t;
    out.push({ ...e, t: e.t - shift });
  }
  return out;
}
