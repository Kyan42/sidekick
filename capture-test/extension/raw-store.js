// The raw recording's store: an append-only IndexedDB table of records, kept
// apart from the 2000-line `events` log the panel and the Note test use.
// Loaded by the service worker (importScripts) and by recorder.html.
//
// A record: { seq, t, kind, task, tabId, frame, title, url, text, ... }
//   seq    assigned here, in write order
//   task   the label the person had set when the record was written ('' = none)
//   kind   any line kind from the normal log (click, typed, page, tab, nav, ...),
//          or: view      the text visible in the window (why: load, scroll, action, ...)
//              pagetext  the page's whole rendered text, once per load or address change
//              label     the person switched task (text: the new task, '' = no task)
//              recording started or stopped

/* exported rawStore */
const rawStore = (() => {
  const DB = 'capture-raw';
  const STORE = 'records';
  let opening = null;

  function open() {
    opening ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'seq', autoIncrement: true });
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => (opening = null);
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        opening = null;
        reject(req.error);
      };
    });
    return opening;
  }

  const done = (tx) =>
    new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });

  async function add(record) {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).add(record);
    await done(tx);
  }

  async function count() {
    const db = await open();
    const req = db.transaction(STORE).objectStore(STORE).count();
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  // Calls fn(record) for every record, oldest first, without loading them all at once.
  async function each(fn) {
    const db = await open();
    const tx = db.transaction(STORE);
    const req = tx.objectStore(STORE).openCursor();
    await new Promise((resolve, reject) => {
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return resolve();
        fn(cursor.value);
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function clear() {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await done(tx);
  }

  return { add, count, each, clear };
})();
