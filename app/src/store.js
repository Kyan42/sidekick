// Memory storage. The offscreen page cannot use chrome.storage, so memory
// lives in IndexedDB there. Shape:
//   meta      - { watermark, nextSeq, prevEpisode, tabNums, urlTitles, version }
//   episodes  - the note-two episode objects, as an array
//   bursts    - one record per filed burst, keyed by its own number `seq`
// saveBurst writes all three in one transaction, after every burst.

const DB_NAME = 'sidekick-memory';
const DB_VERSION = 1;

/** In-memory store with the same interface, for tests. Values are copied in and out like a real store. */
export function createMemoryStore() {
  let meta = null;
  let episodes = [];
  const bursts = new Map();
  const copy = (v) => (v == null ? v : structuredClone(v));
  return {
    kind: 'memory',
    async load() {
      return { meta: copy(meta), episodes: copy(episodes), bursts: [...bursts.values()].map(copy).sort((a, b) => a.seq - b.seq) };
    },
    async saveBurst({ meta: m, episodes: eps, burst }) {
      meta = copy(m);
      episodes = copy(eps);
      if (burst) bursts.set(burst.seq, copy(burst));
    },
    async clear() {
      meta = null;
      episodes = [];
      bursts.clear();
    },
  };
}

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
}

/** IndexedDB store, for the offscreen page. */
export function createIdbStore({ name = DB_NAME, indexedDB = globalThis.indexedDB } = {}) {
  let dbp = null;
  function db() {
    if (!dbp) {
      const req = indexedDB.open(name, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('bursts')) d.createObjectStore('bursts', { keyPath: 'seq' });
      };
      dbp = promisify(req);
    }
    return dbp;
  }
  return {
    kind: 'indexeddb',
    async load() {
      const d = await db();
      const tx = d.transaction(['kv', 'bursts'], 'readonly');
      const [meta, episodes, bursts] = await Promise.all([
        promisify(tx.objectStore('kv').get('meta')),
        promisify(tx.objectStore('kv').get('episodes')),
        promisify(tx.objectStore('bursts').getAll()),
      ]);
      return { meta: meta ?? null, episodes: episodes ?? [], bursts: (bursts ?? []).sort((a, b) => a.seq - b.seq) };
    },
    async saveBurst({ meta, episodes, burst }) {
      const d = await db();
      const tx = d.transaction(['kv', 'bursts'], 'readwrite');
      tx.objectStore('kv').put(meta, 'meta');
      tx.objectStore('kv').put(episodes, 'episodes');
      if (burst) tx.objectStore('bursts').put(burst);
      await done(tx);
    },
    async clear() {
      const d = await db();
      const tx = d.transaction(['kv', 'bursts'], 'readwrite');
      tx.objectStore('kv').clear();
      tx.objectStore('bursts').clear();
      await done(tx);
    },
  };
}
