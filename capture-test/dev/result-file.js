// What the dev runner saves to private/runs/<name>.json for one run. `calls`
// maps burst index to the list of calls onModelCall reported for it (exact
// prompts, raw answers): one per burst in the one-call step, several in the
// two-call step (describe, match per candidate, task).

export function resultFile({ name, log, run, calls, events, own }) {
  const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);
  return {
    name,
    savedAt: new Date().toISOString(),
    log,
    logLines: events.length,
    droppedOwnTabLines: own.dropped,
    droppedOwnTabs: own.tabs,
    state: run.state,
    stopReason: run.stopReason || null,
    modelStatus: run.modelStatus,
    chromeMajor: run.chromeMajor,
    settings: run.settings,
    counts: run.cut,
    bursts: run.bursts.map((b) => {
      const list = calls.get(b.index) || [];
      const one = list.find((c) => !c.kind) || null;
      const describe = list.find((c) => c.kind === 'describe') || null;
      const matches = list.filter((c) => c.kind === 'match');
      const main = one || describe;
      const out = {
        index: b.index,
        startT: b.startT,
        endT: b.endT,
        start: iso(b.startT),
        end: iso(b.endT),
        endReason: b.endReason,
        lineCount: b.lineCount,
        lines: b.lines, // as the model saw them (after any trimming)
        prompt: main?.prompt ?? null,
        rawAnswer: main?.raw ?? null,
        tabs: b.tabs ?? null,
        result: b.ok
          ? { subject: b.subject ?? null, episode: b.episode, title: one ? (one.answer?.title ?? null) : null, note: b.note }
          : null,
        failure: b.ok ? null : { code: b.code, error: b.error },
        callMs: b.ms,
        sessionMs: b.createMs,
        tokens: b.tokens,
        quota: b.quota,
        trimmed: b.trimmed > 0,
        linesDropped: b.trimmed,
      };
      if (b.how !== undefined) {
        Object.assign(out, {
          describe: describe ? { prompt: describe.prompt, rawAnswer: describe.raw, ms: describe.ms, error: describe.error } : null,
          how: b.how,
          matchedPlaces: b.places,
          linkFrom: b.linkFrom ?? [],
          linkAgreed: !!b.linkAgreed,
          candidates: (b.candidates || []).map((c, i) => ({
            episodeId: c.episodeId,
            score: c.score,
            reasons: c.reasons,
            prompt: matches[i]?.prompt ?? null,
            rawAnswer: matches[i]?.raw ?? null,
            same: c.same,
            ms: c.ms,
            error: c.error,
          })),
          decision: b.ok ? { how: b.how, episode: b.episode } : null,
          stopAtFirstTrue: b.stopAtFirstTrue,
          calls: b.calls,
          modelMs: b.modelMs,
          callMsByKind: b.callMs,
        });
      }
      return out;
    }),
    episodes: run.episodes.map((e) => {
      const out = {
        id: e.id,
        title: e.title,
        firstT: e.firstT,
        lastT: e.lastT,
        sites: e.sites,
        lastNote: e.lastNote,
        bursts: e.bursts,
      };
      if (e.descriptions) {
        const tasks = [...calls.values()].flat().filter((c) => c.kind === 'task' && c.episodeId === e.id);
        Object.assign(out, {
          about: e.about,
          places: e.places,
          fields: e.fields,
          notes: e.notes,
          descriptions: e.descriptions.map((d, i) => ({ ...d, prompt: tasks[i]?.prompt ?? null, rawAnswer: tasks[i]?.raw ?? null })),
        });
      }
      return out;
    }),
  };
}
