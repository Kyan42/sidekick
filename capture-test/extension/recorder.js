// Raw recorder (capture-test only; Sidekick never loads this file). While a
// raw recording is on, it sends the service worker what is on screen:
//
//   view      the text visible in the window, with field values, laid out in
//             visual lines. Taken after the page loads, after the address
//             changes, when the tab comes to the front, when scrolling stops,
//             shortly after each click, key, paste or edit, and when the page
//             changes by itself (a new chat message), at most every few seconds.
//   pagetext  the page's whole rendered text, once per load or address change.
//
// The normal listener (content.js) still logs the actions themselves; the
// service worker copies those lines into the raw recording too.
//
// Kept out: values of password, card, code and other secret-looking fields,
// and card- or SSN-shaped numbers. Everything else is stored as shown.
(() => {
  if (!globalThis.chrome?.runtime?.id) return;
  const me = `${Date.now()}-${Math.random()}`;
  window.__captureRawOwner = me;
  const alive = () => window.__captureRawOwner === me && Boolean(chrome.runtime?.id);

  const TOP = window === window.top;
  const VIEW_MAX = 60000;
  const PAGE_MAX = 400000;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'svg', 'SVG']);

  let on = false;
  let pseq = 0;

  const scrub = (s) =>
    s.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[number hidden]').replace(/\b(?:\d[ -]?){12,18}\d\b/g, '[number hidden]');

  // The same rules as content.js, kept short: never read a secret field's value.
  const SECRET_HINT =
    /passw|passcode|(?<![a-z])pass|pwd|(?<![a-z])t?otp(?![a-z])|cvv|cvc|(?<![a-z])ssn(?![a-z])|social.?sec|secret|token|api.?key|(?:card|cc).?num|(?:security|verification|auth|sms|2fa|mfa|one.?time).?code|(?<![a-z])pin(?![a-z])/;
  const secretOnce = new WeakSet();
  function isSecret(el) {
    if (secretOnce.has(el)) return true;
    const attr = (n) => el.getAttribute?.(n) || '';
    const hints = `${attr('name')} ${el.id || ''} ${attr('aria-label')} ${attr('placeholder')}`
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase();
    const max = parseInt(attr('maxlength'), 10);
    const secret =
      (el.localName === 'input' && el.type === 'password') ||
      /(^|\s)(cc-|one-time-code|current-password|new-password)/.test(attr('autocomplete').toLowerCase()) ||
      /^(code|otp)$/i.test(attr('name')) ||
      (el.localName === 'input' && (max === 1 || (max >= 1 && max <= 8 && (el.type === 'tel' || el.type === 'number' || attr('inputmode') === 'numeric')))) ||
      SECRET_HINT.test(hints);
    if (secret) secretOnce.add(el);
    return secret;
  }

  const FIELD_SKIP = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'checkbox', 'radio', 'range', 'color']);
  function fieldLabel(el) {
    const byLabel = el.labels?.length ? [...el.labels].map((l) => l.textContent).join(' ') : '';
    return (el.getAttribute('aria-label') || byLabel || el.getAttribute('placeholder') || el.name || el.localName)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }
  function fieldText(el) {
    if (el.localName === 'select') return [...el.selectedOptions].map((o) => o.label || o.text).join(', ');
    if (el.localName === 'input' && el.type === 'checkbox') return el.checked ? 'ticked' : 'unticked';
    return el.value;
  }

  // ---------- what is visible ----------

  // Walks the page in document order (into open shadow roots) and keeps the
  // text whose boxes overlap the window. A new visual line starts when a piece
  // sits lower than the last one.
  function visibleText() {
    const vw = innerWidth;
    const vh = innerHeight;
    const hidden = new Map();
    const isHidden = (el) => {
      if (!hidden.has(el)) {
        const s = getComputedStyle(el);
        hidden.set(el, s.visibility === 'hidden' || s.visibility === 'collapse' || s.opacity === '0');
      }
      return hidden.get(el);
    };
    const pieces = [];
    const range = document.createRange();
    const onScreen = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
    let budget = 40000; // text nodes; a huge page is cut short rather than freezing

    function visit(node) {
      for (let child = node.firstChild; child && budget > 0; child = child.nextSibling) {
        if (child.nodeType === 3) {
          const text = child.data.replace(/\s+/g, ' ').trim();
          if (!text) continue;
          budget--;
          const parent = child.parentElement;
          if (!parent || isHidden(parent)) continue;
          if (parent.isContentEditable) {
            let root = parent;
            while (root.parentElement?.isContentEditable) root = root.parentElement;
            if (isSecret(root)) continue;
          }
          range.selectNodeContents(child);
          const rect = [...range.getClientRects()].find(onScreen);
          if (rect) pieces.push({ top: rect.top, bottom: rect.bottom, text });
        } else if (child.nodeType === 1) {
          if (SKIP.has(child.tagName)) continue;
          const tag = child.localName;
          if (tag === 'input' || tag === 'textarea' || tag === 'select') {
            if (tag === 'input' && FIELD_SKIP.has(child.type) && child.type !== 'checkbox') continue;
            const rect = child.getBoundingClientRect();
            if (!onScreen(rect) || isHidden(child)) continue;
            const value = isSecret(child) ? '[hidden]' : String(fieldText(child) ?? '').replace(/\s+/g, ' ').trim();
            if (value) pieces.push({ top: rect.top, bottom: rect.bottom, text: `[${fieldLabel(child)}: ${value}]` });
            continue;
          }
          if (child.shadowRoot) visit(child.shadowRoot);
          visit(child);
        }
      }
    }
    if (document.body) visit(document.body);

    let out = '';
    let lastTop = null;
    let lastBottom = null;
    for (const p of pieces) {
      if (lastTop === null) out = p.text;
      else if (p.top >= lastBottom - 2 || p.bottom <= lastTop + 2) out += `\n${p.text}`;
      else out += ` ${p.text}`;
      lastTop = p.top;
      lastBottom = p.bottom;
      if (out.length > VIEW_MAX) break;
    }
    return scrub(out.slice(0, VIEW_MAX));
  }

  // ---------- sending ----------

  function send(record) {
    if (!alive()) return;
    try {
      chrome.runtime
        .sendMessage({ type: 'capture-raw', top: TOP, t: Date.now(), pseq: ++pseq, ...record })
        .catch(() => {});
    } catch {}
  }

  // A small frame (an ad, a tracking pixel) is not worth recording.
  const worthIt = () => TOP || innerWidth * innerHeight >= 300 * 200;

  let lastView = null;
  let lastWords = null;
  const wordsOf = (s) => new Set(s.toLowerCase().split(/\W+/).filter((w) => w.length > 2));

  function snapshot(why) {
    if (!on || !alive() || !document.body || document.visibilityState !== 'visible' || !worthIt()) return;
    let text;
    try {
      text = visibleText();
    } catch {
      return;
    }
    if (!TOP && text.length < 40) return;
    const view = { why, scrollY: Math.round(scrollY), pageHeight: document.documentElement.scrollHeight, viewW: innerWidth, viewH: innerHeight };
    if (text === lastView) {
      // Unchanged. Worth a marker after an action or a tab switch (what was in
      // view then), not after the page fidgeting by itself.
      if (why !== 'change' && why !== 'scroll') send({ kind: 'view', same: true, text: '', ...view });
      return;
    }
    if (why === 'change' && lastWords) {
      // A clock or a counter ticking is not news: need a few words in or out.
      const words = wordsOf(text);
      let moved = 0;
      for (const w of words) if (!lastWords.has(w)) moved++;
      for (const w of lastWords) if (!words.has(w)) moved++;
      if (moved < 6) return;
    }
    lastView = text;
    lastWords = wordsOf(text);
    send({ kind: 'view', text, ...view });
  }

  let lastPage = null;
  function pageText() {
    if (!on || !TOP || !alive() || !document.body) return;
    const text = scrub((document.body.innerText ?? '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()).slice(0, PAGE_MAX);
    if (!text || text === lastPage) return;
    lastPage = text;
    send({ kind: 'pagetext', text, pageHeight: document.documentElement.scrollHeight });
  }

  // ---------- when to look ----------

  const timers = {};
  const soon = (key, ms, fn) => {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(() => alive() && fn(), ms);
  };

  const afterLoad = (why) =>
    soon('load', 1200, () => {
      snapshot(why);
      pageText();
    });

  const listen = (type, fn, target = window) => target.addEventListener(type, (e) => alive() && on && fn(e), true);

  listen('scroll', () => soon('scroll', 700, () => snapshot('scroll')));
  for (const type of ['click', 'keyup', 'paste', 'cut', 'change', 'focusout']) {
    listen(type, (e) => {
      if (!e.isTrusted) return;
      if (type === 'keyup' && !['Enter', 'Escape', 'Tab', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', ' '].includes(e.key)) return;
      soon('action', 800, () => snapshot('action'));
    });
  }
  // Typing: one look once a pause in typing settles, not one per key.
  listen('input', (e) => e.isTrusted && soon('typing', 2500, () => snapshot('typing')));
  listen('visibilitychange', () => document.visibilityState === 'visible' && soon('shown', 400, () => snapshot('shown')), document);

  // The page changing by itself: new messages, a panel opening after a fetch.
  let lastChange = 0;
  const observer = new MutationObserver(() => {
    if (!on || !alive()) return;
    const wait = Math.max(1500, 5000 - (Date.now() - lastChange));
    soon('change', wait, () => {
      lastChange = Date.now();
      snapshot('change');
    });
  });

  let lastHref = location.href;
  setInterval(() => {
    if (!alive() || !on || location.href === lastHref) return;
    lastHref = location.href;
    afterLoad('address');
  }, 1000);

  // ---------- on and off ----------

  function setOn(value) {
    const was = on;
    on = Boolean(value);
    if (on && !was) {
      lastView = lastPage = lastWords = null;
      const watch = () => on && document.body && observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      if (document.body) watch();
      else document.addEventListener('DOMContentLoaded', watch, { once: true });
      if (document.readyState === 'complete') afterLoad('load');
      else window.addEventListener('load', () => afterLoad('load'), { once: true });
    } else if (!on && was) {
      observer.disconnect();
    }
  }

  chrome.storage.local.get('rawOn').then(({ rawOn }) => setOn(rawOn)).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.rawOn && alive()) setOn(changes.rawOn.newValue);
  });
})();
