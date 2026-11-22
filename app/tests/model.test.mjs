// model.js: the single queue, user priority, the availability gate, and the
// LanguageModel-shaped adapter.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createModel, languageModelAdapter, modelState, ModelNotReady } from '../src/model.js';
import { createFakeGenerate, fakeAvailability, fakeAgentAnswer } from '../src/fake.js';
import { checkModel } from '../../capture-test/extension/note-session.js';

/** A generate whose calls finish only when released, recording overlap. */
function controlled() {
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const generate = ({ prompt }) =>
    new Promise((resolve) => {
      active++;
      maxActive = Math.max(maxActive, active);
      calls.push({
        prompt,
        finish: () => {
          active--;
          resolve({ text: JSON.stringify({ said: prompt }), source: 'on_device' });
        },
      });
    });
  return { generate, calls, maxActive: () => maxActive };
}

const tickOnce = () => new Promise((r) => setImmediate(r));

test('the queue runs one call at a time', async () => {
  const c = controlled();
  const model = createModel({ generate: c.generate, availability: fakeAvailability() });
  const all = [1, 2, 3].map((n) => model.ask({ system: 's', prompt: `p${n}` }));
  for (let i = 0; i < 3; i++) {
    await tickOnce();
    assert.equal(c.calls.length, i + 1, 'the next call starts only after the previous one ends');
    assert.equal(model.work().busy, true);
    c.calls[i].finish();
  }
  const out = await Promise.all(all);
  assert.equal(c.maxActive(), 1);
  assert.deepEqual(out.map((r) => r.json.said), ['p1', 'p2', 'p3']);
  assert.ok(out.every((r) => r.ok && r.source === 'on_device' && typeof r.ms === 'number'));
  assert.deepEqual(model.work(), { busy: false, doing: null, waiting: 0 });
});

test('a user call jumps ahead of waiting background calls (not the running one)', async () => {
  const c = controlled();
  const model = createModel({ generate: c.generate, availability: fakeAvailability() });
  const order = [];
  const track = (p, name) => p.then(() => order.push(name));
  const b1 = track(model.ask({ system: 's', prompt: 'b1', priority: 'background' }), 'b1');
  await tickOnce();
  const b2 = track(model.ask({ system: 's', prompt: 'b2', priority: 'background' }), 'b2');
  const b3 = track(model.ask({ system: 's', prompt: 'b3', priority: 'background' }), 'b3');
  const u1 = track(model.ask({ system: 's', prompt: 'u1', priority: 'user' }), 'u1');
  assert.deepEqual(model.work(), { busy: true, doing: 'note', waiting: 3 });
  c.calls[0].finish(); // b1, which was already running
  await tickOnce();
  assert.equal(c.calls[1].prompt, 'u1');
  assert.equal(model.work().doing, 'agent');
  c.calls[1].finish();
  await tickOnce();
  c.calls[2].finish();
  await tickOnce();
  c.calls[3].finish();
  await Promise.all([b1, b2, b3, u1]);
  assert.deepEqual(order, ['b1', 'u1', 'b2', 'b3']);
});

test('no call runs unless availability is exactly "available"', async () => {
  for (const status of ['downloadable', 'downloading', 'unavailable', 'missing', 'Available', '']) {
    let generated = 0;
    const model = createModel({ generate: async () => (generated++, { text: '{}' }), availability: fakeAvailability(status) });
    const r = await model.ask({ system: 's', prompt: 'p' });
    assert.equal(r.ok, false, status);
    assert.equal(r.notReady, true);
    assert.equal(generated, 0, `no call for "${status}"`);
  }
  const avail = fakeAvailability('available');
  let generated = 0;
  const model = createModel({ generate: async () => (generated++, { text: '{"a":1}' }), availability: avail });
  assert.equal((await model.ask({ system: 's', prompt: 'p' })).ok, true);
  avail.set('downloadable');
  assert.equal((await model.ask({ system: 's', prompt: 'p' })).ok, false);
  assert.equal(generated, 1, 'the check runs before every call');
});

test('an availability check that throws counts as not ready', async () => {
  const model = createModel({
    generate: async () => ({ text: '{}' }),
    availability: async () => {
      throw new Error('boom');
    },
  });
  const r = await model.ask({ system: 's', prompt: 'p' });
  assert.equal(r.ok, false);
  assert.equal(model.status().status, 'unavailable');
  assert.match(model.status().detail, /boom/);
});

test('status maps to State.model and onChange fires on changes', async () => {
  assert.deepEqual(modelState('checking'), { status: 'checking' });
  assert.equal(modelState('available').status, 'ready');
  assert.equal(modelState('downloadable').status, 'downloadable');
  assert.equal(modelState('downloading').status, 'downloading');
  assert.equal(modelState('unavailable').status, 'unavailable');
  assert.equal(modelState('missing').status, 'unavailable');
  let changes = 0;
  const avail = fakeAvailability('downloadable');
  const model = createModel({ generate: async () => ({ text: '' }), availability: avail, onChange: () => changes++ });
  assert.equal(model.status().status, 'checking');
  await model.check();
  assert.equal(model.status().status, 'downloadable');
  const after = changes;
  await model.check();
  assert.equal(changes, after, 'no change, no callback');
  avail.set('available');
  await model.check();
  assert.equal(model.status().status, 'ready');
});

test('a failing call resolves with ok: false and the queue moves on', async () => {
  let n = 0;
  const model = createModel({
    generate: async () => {
      if (++n === 1) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      return { text: '{"x":2}', source: 'on_device' };
    },
    availability: fakeAvailability(),
  });
  const [a, b] = await Promise.all([model.ask({ system: 's', prompt: '1' }), model.ask({ system: 's', prompt: '2' })]);
  assert.equal(a.ok, false);
  assert.match(a.error, /AbortError/);
  assert.equal(b.ok, true);
  assert.deepEqual(b.json, { x: 2 });
});

test('adapter: shaped like LanguageModel, passes system and schema, throws ModelNotReady when not ready', async () => {
  const seen = [];
  const avail = fakeAvailability('available');
  const model = createModel({ generate: async (req) => (seen.push(req), { text: '{"ok":true}' }), availability: avail });
  const LM = languageModelAdapter(model);
  assert.equal((await checkModel(LM)).status, 'available', "the bench's own check accepts it");
  const base = await LM.create({ expectedInputs: [], initialPrompts: [{ role: 'system', content: 'SYS' }] });
  const s = await base.clone();
  const schema = { type: 'object', properties: { ok: { type: 'boolean' } } };
  assert.equal(await s.prompt('hello', { responseConstraint: schema }), '{"ok":true}');
  assert.deepEqual(seen[0], { system: 'SYS', prompt: 'hello', schema });
  assert.equal(typeof s.measureContextUsage, 'function');
  s.destroy();
  avail.set('downloading');
  await assert.rejects(s.prompt('again', {}), (e) => e instanceof ModelNotReady && e.message === 'downloading');
  assert.equal((await checkModel(LM)).status, 'downloading');
});

test('fake: answers each kind of prompt with valid JSON', async () => {
  const generate = createFakeGenerate();
  const describe = await generate({
    system: 'x',
    prompt: 'Activity, 10:00:00 to 10:00:10:\n10:00:00  tab 1  Sofas - Shop  clicked button: Compare',
    schema: { type: 'object', properties: { subject: {}, note: {} } },
  });
  assert.ok(JSON.parse(describe.text).subject);
  const match = await generate({ system: 'x', prompt: 'Task: "Sofa shopping"\nWhat the task is: comparing sofas\n\nNew activity: Sofa colours. Looked at sofas.\n\nIs the new activity part of the task?', schema: { type: 'object', properties: { same_task: {} } } });
  assert.equal(typeof JSON.parse(match.text).same_task, 'boolean');
  const task = await generate({ system: 'x', prompt: 'Pages:\n- Sofas - Shop\nWhat the person did:\n- Compared sofas.', schema: { type: 'object', properties: { title: {}, about: {} } } });
  assert.ok(JSON.parse(task.text).title);
  const step = JSON.parse(fakeAgentAnswer('Request: what about the sofa?\nSteps so far:\n(none)\nAllowed now: search_memory, ask_user'));
  assert.deepEqual(step, { action: 'search_memory', input: 'sofa' });
});

test('firebase-gen: one model object per (system, schema), at most 6 kept, dropped ones release their session', async () => {
  const { createFirebaseGenerate, MAX_MODELS } = await import('../src/firebase-gen.js');
  assert.equal(MAX_MODELS, 6);
  const made = [];
  const makeModel = (system, schema) => {
    const m = {
      key: `${system}|${JSON.stringify(schema)}`,
      destroyed: 0,
      chromeAdapter: { oldSession: null },
      async generateContent() {
        this.chromeAdapter.oldSession = { destroy: () => m.destroyed++ };
        return { response: { text: () => '{"ok":true}', inferenceSource: 'on_device' } };
      },
    };
    made.push(m);
    return m;
  };
  const generate = createFirebaseGenerate({ makeModel });
  const schema = (n) => ({ type: 'object', properties: { ['f' + n]: { type: 'string' } } });
  for (let n = 0; n < 6; n++) assert.deepEqual(await generate({ system: 's', prompt: 'p', schema: schema(n) }), { text: '{"ok":true}', source: 'on_device' });
  await generate({ system: 's', prompt: 'p', schema: schema(0) }); // reuse: 0 becomes the most recent
  assert.equal(made.length, 6);
  await generate({ system: 's', prompt: 'p', schema: schema(6) }); // a 7th drops the least recent, 1
  assert.equal(made.length, 7);
  assert.equal(generate.modelCount(), 6);
  assert.deepEqual(made.map((m) => m.destroyed), [0, 1, 0, 0, 0, 0, 0]);
  assert.equal(made[1].chromeAdapter.oldSession, undefined);
  await generate({ system: 's', prompt: 'p', schema: schema(1) }); // made again
  assert.equal(made.length, 8);
  await generate({ system: 'other', prompt: 'p', schema: schema(0) });
  assert.equal(made.length, 9, 'a different system prompt is a different model object');
});
