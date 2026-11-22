// A stand-in for chrome.runtime messaging between the parts of the extension,
// for running them in one ordinary page. As in an extension:
// - sendMessage(msg) goes to every other endpoint's onMessage listeners, never back to the sender;
// - a listener answers with sendResponse, synchronously or later after returning true;
// - the first answer wins; when no listener answers, the promise resolves undefined;
// - messages and replies are copied (structured clone), and delivered asynchronously.
export function createBus({ log = () => {} } = {}) {
  const endpoints = [];

  function deliver(from, msg) {
    const copy = structuredClone(msg);
    return new Promise((resolve) => {
      setTimeout(() => {
        let done = false;
        let waiting = 0;
        const finish = (value) => {
          if (done) return;
          done = true;
          resolve(value === undefined ? undefined : structuredClone(value));
        };
        for (const ep of endpoints) {
          if (ep === from) continue;
          for (const fn of [...ep.listeners]) {
            let answered = false;
            let keep;
            try {
              keep = fn(structuredClone(copy), { id: 'sidekick-dev', origin: from.name }, (reply) => {
                if (answered) return;
                answered = true;
                finish(reply);
              });
            } catch (e) {
              console.error(`bus: a listener in ${ep.name} threw`, e);
            }
            if (keep === true && !answered) waiting++;
          }
        }
        log({ from: from.name, msg: copy, answeredSync: done, waiting });
        if (!done && waiting === 0) finish(undefined);
        // A listener that returned true but never answers leaves the promise open, as Chrome would until the page closes.
      }, 0);
    });
  }

  return {
    /** A `chrome`-shaped object for one part (core, panel, sw). */
    endpoint(name) {
      const ep = { name, listeners: [] };
      endpoints.push(ep);
      return {
        runtime: {
          sendMessage: (msg) => deliver(ep, msg),
          onMessage: {
            addListener: (fn) => ep.listeners.push(fn),
            removeListener: (fn) => (ep.listeners = ep.listeners.filter((x) => x !== fn)),
            hasListener: (fn) => ep.listeners.includes(fn),
          },
        },
      };
    },
  };
}
