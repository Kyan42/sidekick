// Shared test helpers: a fake model stack, a simulated clock, and the live and
// batch runs of one log through the same fake.
import { cutBursts } from '../../capture-test/extension/bursts.js';
import { tabNumbers } from '../../capture-test/extension/note-prompt.js';
import { newRun } from '../../capture-test/extension/note-run.js';
import { runAll } from '../../capture-test/extension/note-model.js';
import { createModel, languageModelAdapter } from '../src/model.js';
import { createFakeGenerate, fakeAvailability } from '../src/fake.js';
import { createMemoryStore } from '../src/store.js';
import { createPipeline, TICK_MS } from '../src/pipeline.js';

export function fakeStack({ status = 'available', generate = createFakeGenerate() } = {}) {
  const availability = fakeAvailability(status);
  const model = createModel({ generate, availability });
  return { model, availability, LM: languageModelAdapter(model) };
}

/** The batch run of a whole log: the bench's own runAll over the same adapter and fake. */
export async function batchRun(events) {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  const cut = cutBursts(sorted, { cut: 'groups' });
  const run = newRun({ source: 'test', cut, settings: { cut: 'groups', note: 'two' }, modelStatus: 'available', chromeMajor: 158 });
  const { LM } = fakeStack();
  await runAll({ LM, run, bursts: cut.bursts, nums: tabNumbers(sorted), events: sorted });
  return { cut, run };
}

/**
 * Replays a log event by event through a live pipeline with simulated time:
 * a tick at every event and every TICK_MS between events, then ticks past the
 * end until nothing is left. Events are copied, as the service worker's would be.
 * stopAfter: stop (without the final ticks) once this many events are in.
 */
export async function liveRun(events, { store = createMemoryStore(), maxEvents = 100_000, stopAfter = null, startAt = 0, pipeline = null, onNote, tickMs = TICK_MS, phaseMs = 0, options = {} } = {}) {
  const sorted = [...events].sort((a, b) => a.t - b.t).map((e) => ({ ...e }));
  const clock = { now: sorted[0]?.t ?? 0 };
  const { LM } = fakeStack();
  const notes = [];
  const p =
    pipeline ||
    createPipeline({
      LM,
      store,
      clock: () => clock.now,
      maxEvents,
      ...options,
      onNote: (n) => {
        notes.push(n);
        onNote?.(n, clock.now);
      },
    });
  if (!pipeline) await p.start(sorted.slice(0, startAt));
  let nextTick = (sorted[startAt]?.t ?? 0) + phaseMs + tickMs;
  const end = stopAfter ?? sorted.length;
  for (let i = startAt; i < end; i++) {
    const e = sorted[i];
    while (nextTick < e.t) {
      clock.now = nextTick;
      await p.tick();
      nextTick += tickMs;
    }
    clock.now = e.t;
    p.addEvent(e);
    await p.tick();
  }
  if (stopAfter == null) {
    const last = sorted[sorted.length - 1]?.t ?? 0;
    for (let t = nextTick; t <= last + 120_000; t += tickMs) {
      clock.now = t;
      await p.tick();
    }
  }
  return { pipeline: p, notes, clock, store, sorted };
}

/** Bursts as [firstId, lastId, episodeId] from the batch run. */
export function batchShape({ cut, run }) {
  return cut.bursts.map((b, i) => {
    const last = b.events.reduce((m, e) => (e.t >= m.t ? e : m), b.events[0]);
    return [b.events[0].id, last.id, run.bursts[i]?.ok ? run.bursts[i].episode : null];
  });
}

/** The same from a live pipeline's filed bursts. */
export function liveShape(pipeline) {
  return pipeline.filed().map((b) => [b.firstId, b.lastId, b.ok ? b.episodeId : null]);
}

/** A one-line, content-free description of where two shapes first differ (indices, counts only). */
export function firstDifference(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (!x || !y) return `burst ${i}: present in only one run (counts ${a.length} vs ${b.length})`;
    const parts = [];
    if (x[0] !== y[0]) parts.push('first line differs');
    if (x[1] !== y[1]) parts.push('last line differs');
    if (x[2] !== y[2]) parts.push(`episode ${x[2]} vs ${y[2]}`);
    if (parts.length) return `burst ${i} of ${a.length}/${b.length}: ${parts.join(', ')}`;
  }
  return null;
}

let seq = 0;
export const T0 = Date.UTC(2026, 0, 5, 9, 0, 0);
/** A log line at `sec` seconds after T0. */
export function ev(sec, tabId, kind, text, { title = `Page ${tabId}`, url = `site${tabId}.example.com/p` } = {}) {
  return {
    id: `e${++seq}`,
    t: T0 + Math.round(sec * 1000),
    tabId,
    title: kind === 'nav' ? '' : title,
    url,
    kind,
    text: text ?? { click: 'clicked button: Go', tab: 'switched to this tab', page: 'read page: about 100 words' }[kind] ?? kind,
    frame: '',
  };
}
