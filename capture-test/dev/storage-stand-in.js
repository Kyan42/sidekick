// An in-memory stand-in for chrome.storage.local and chrome.storage.onChanged,
// for running the Note test page from a plain localhost page (dev/run.html).
// Values are cloned on the way in and out, like the real thing, and change
// events fire asynchronously with (changes, 'local').

export function createStorageStandIn(initial = {}) {
  const data = {};
  for (const [k, v] of Object.entries(initial)) data[k] = structuredClone(v);
  const listeners = new Set();

  const fire = (changes) => {
    if (!Object.keys(changes).length) return;
    queueMicrotask(() => {
      for (const fn of listeners) {
        try {
          fn(changes, 'local');
        } catch (e) {
          console.warn('storage stand-in: listener failed', e);
        }
      }
    });
  };

  const local = {
    async get(keys = null) {
      if (keys == null) return structuredClone(data);
      if (typeof keys === 'string') keys = [keys];
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
      }
      // An object of defaults.
      return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, structuredClone(k in data ? data[k] : d)]));
    },
    async set(items) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      fire(changes);
    },
    async remove(keys) {
      const changes = {};
      for (const k of typeof keys === 'string' ? [keys] : keys) {
        if (!(k in data)) continue;
        changes[k] = { oldValue: data[k] };
        delete data[k];
      }
      fire(changes);
    },
  };

  const onChanged = {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
    hasListener: (fn) => listeners.has(fn),
  };

  return { local, onChanged, peek: (key) => data[key] };
}
