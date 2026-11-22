// Page listener. Chrome announces every click, edit, copy and submit as an
// event; this script hears them, works out which control was involved, and
// hands one short line per action to `log`. No model, no polling.
//
// As an extension content script it sends each line to the service worker.
// Loaded as a plain page script (the practice page) it exposes startCapture()
// so the same code can be checked without the extension.
(() => {
  const MAX_TEXT = 120;
  const MAX_NAME = 60;

  // ---------- text helpers ----------

  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

  // Long digit runs (card numbers) and SSN-shaped numbers never reach the log,
  // nor long letter+digit runs (API keys, session tokens, reset links).
  const scrub = (s) =>
    s
      .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[number hidden]')
      .replace(/\b(?:\d[ -]?){12,18}\d\b/g, '[number hidden]')
      .replace(/[A-Za-z0-9_-]{24,}/g, (run) => (/[A-Za-z]/.test(run) && /\d/.test(run) ? '[token hidden]' : run));

  function clip(s, max = MAX_TEXT, keepEnd = false) {
    const text = scrub(clean(s));
    if (text.length <= max) return text;
    return keepEnd ? `…${text.slice(-max)}` : `${text.slice(0, max)}…`;
  }

  const quote = (s, keepEnd = false) => `"${clip(s, MAX_TEXT, keepEnd)}"`;

  // ---------- describing a control: role and name ----------

  const ARIA_INTERACTIVE = [
    'button', 'link', 'checkbox', 'radio', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
    'option', 'switch', 'textbox', 'combobox', 'searchbox', 'slider', 'spinbutton', 'treeitem', 'gridcell',
  ];
  const INTERACTIVE = [
    'a[href]', 'button', 'input', 'select', 'textarea', 'summary', 'label', '[onclick]',
    '[contenteditable=""]', '[contenteditable="true"]',
    ...ARIA_INTERACTIVE.map((r) => `[role="${r}"]`),
  ].join(',');

  const ROLE_WORDS = {
    textbox: 'text field', searchbox: 'search field', combobox: 'dropdown', menuitem: 'menu item',
    menuitemcheckbox: 'menu item', menuitemradio: 'menu item', gridcell: 'cell', treeitem: 'tree item',
    radio: 'radio button', spinbutton: 'number field',
  };
  const INPUT_WORDS = {
    checkbox: 'checkbox', radio: 'radio button', button: 'button', submit: 'button', reset: 'button',
    image: 'button', range: 'slider', file: 'file picker', search: 'search field', password: 'password field',
    number: 'number field', date: 'date field', color: 'colour picker',
  };
  const NON_TEXT_INPUTS = new Set([
    'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'range', 'file', 'color', 'hidden',
  ]);

  const isTextInput = (el) => el.localName === 'input' && !NON_TEXT_INPUTS.has(el.type);
  const isField = (el) =>
    el.localName === 'textarea' || el.localName === 'select' || isTextInput(el) || el.isContentEditable === true;

  function roleOf(el) {
    const explicit = el.getAttribute('role');
    if (explicit && ARIA_INTERACTIVE.includes(explicit)) return ROLE_WORDS[explicit] ?? explicit;
    switch (el.localName) {
      case 'a': return 'link';
      case 'button': return 'button';
      case 'select': return 'dropdown';
      case 'textarea': return 'text field';
      case 'summary': return 'expander';
      case 'input': return INPUT_WORDS[el.type] ?? 'text field';
      default: return el.isContentEditable ? 'text field' : 'item';
    }
  }

  // The name is the hard part: pages label controls in many places, and some
  // (icon-only buttons) barely label them at all. Try each place in turn.
  function nameOf(el) {
    const attr = (name) => el.getAttribute(name);
    const byIds = (ids) =>
      clean(ids)
        .split(' ')
        .map((id) => (id ? el.getRootNode().getElementById?.(id)?.textContent : ''))
        .filter(Boolean)
        .join(' ');
    const tries = [
      () => attr('aria-label'),
      () => byIds(attr('aria-labelledby')),
      () => (el.labels ? [...el.labels].map((l) => l.textContent).join(' ') : ''),
      () => attr('placeholder') || attr('aria-placeholder'),
      () => (el.localName === 'input' && NON_TEXT_INPUTS.has(el.type) ? el.value : ''),
      () => attr('alt'),
      // textContent, not innerText: no layout. Big wrappers have no useful text.
      () => (isField(el) || el.getElementsByTagName('*').length > 30 ? '' : el.textContent),
      () => attr('title') || attr('data-tooltip'),
      () => el.querySelector('img[alt]')?.getAttribute('alt'),
      () => el.querySelector('svg title')?.textContent,
      () => el.querySelector('[aria-label]')?.getAttribute('aria-label'),
      () => (isField(el) ? attr('name') || el.id : ''),
    ];
    for (const attempt of tries) {
      let found = '';
      try {
        found = clean(attempt());
      } catch {}
      if (found) return clip(found, MAX_NAME);
    }
    return '';
  }

  const describe = (el) => `${roleOf(el)}: ${nameOf(el) || '(no name)'}`;

  // Words in a field's name, id, aria-label or placeholder that mark a secret.
  // Matched after camelCase is split and lowercased. Guards are "not a letter"
  // rather than \b, since _ counts as a word character: otp_code, pin_code and
  // totpPin must match, shipping, spinner, opinion and footprint must not.
  const SECRET_HINT =
    /passw|passcode|(?<![a-z])pass|pwd|(?<![a-z])t?otp(?![a-z])|cvv|cvc|(?<![a-z])ssn(?![a-z])|social.?sec|secret|token|api.?key|(?:card|cc).?num|(?:security|verification|auth|sms|2fa|mfa|one.?time).?code|(?<![a-z])pin(?![a-z])/;
  const hintWords = (s) =>
    s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase();

  function looksSecret(el) {
    if (el.localName === 'input' && el.type === 'password') return true;
    const attr = (name) => el.getAttribute(name) || '';
    if (/(^|\s)(cc-|one-time-code|current-password|new-password)/.test(attr('autocomplete').toLowerCase())) return true;
    if (/^(code|otp)$/i.test(attr('name'))) return true;
    if (el.localName === 'input') {
      // Split OTP / card-number boxes: one character each, or a few digits.
      const max = parseInt(attr('maxlength'), 10);
      if (max === 1) return true;
      const numeric = attr('inputmode').toLowerCase() === 'numeric' || el.type === 'tel' || el.type === 'number';
      if (max >= 1 && max <= 8 && numeric) return true;
    }
    return SECRET_HINT.test(hintWords(`${attr('name')} ${el.id || ''} ${attr('aria-label')} ${attr('placeholder')}`));
  }

  // Never read values out of fields that hold secrets. Once secret, always
  // secret: a "show password" toggle flips the type to text mid-edit.
  const secretFields = new WeakSet();
  function isSensitive(el) {
    if (!el?.getAttribute) return false;
    if (secretFields.has(el)) return true;
    if (!looksSecret(el)) return false;
    secretFields.add(el);
    return true;
  }

  // ---------- finding the element an event is about ----------

  // event.target is often an icon or a span inside the real control, and is
  // re-pointed at the host for anything inside a shadow tree.
  function origin(event) {
    const path = event.composedPath?.();
    let node = (path && path[0]) || event.target;
    if (node && node.nodeType !== 1) node = node.parentElement;
    return node && node.nodeType === 1 ? node : null;
  }

  function closestControl(start) {
    let el = start;
    while (el) {
      const hit = el.closest(INTERACTIVE);
      if (hit) return hit;
      el = el.getRootNode().host ?? null; // step out of a shadow tree
    }
    return null;
  }

  // The text field an element belongs to, or null.
  function fieldFor(el) {
    if (!el) return null;
    if (el.localName === 'textarea' || isTextInput(el)) return el;
    if (el.isContentEditable) {
      let root = el;
      while (root.parentElement?.isContentEditable) root = root.parentElement;
      return root;
    }
    return null;
  }

  const textOf = (el) => (typeof el.value === 'string' ? el.value : el.innerText ?? el.textContent ?? '');

  // The focused element, looking inside shadow trees.
  function deepActive() {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active;
  }

  // ---------- the listener ----------

  function startCapture(log, alive = () => true) {
    const lastValue = new WeakMap();
    const listeners = []; // [target, type, fn], so a dead copy can unhook itself
    const handled = new WeakSet(); // events heard at both window and a shadow root
    let pageTimer = 0;
    let selectionTimer = 0;

    // Once this copy is superseded, leave nothing behind for re-injections to pile on.
    function stop() {
      clearInterval(pageTimer);
      clearTimeout(selectionTimer);
      for (const [target, type, fn] of listeners) target.removeEventListener(type, fn, true);
      listeners.length = 0;
    }

    const on = (type, handler, target = window) => {
      const fn = (event) => {
        if (!alive()) return stop();
        if (handled.has(event)) return;
        handled.add(event);
        try {
          handler(event);
        } catch {} // a bug here must never disturb the page
      };
      target.addEventListener(type, fn, true); // capture phase: hear the event before the page can stop it
      listeners.push([target, type, fn]);
    };

    // change and submit don't leave a shadow tree, and focus moving between two
    // controls inside one stops at its host, so also listen on each open shadow
    // root we meet (walking out through nested ones).
    const watchedRoots = new WeakSet();
    function watchRoots(el) {
      for (let root = el?.getRootNode?.(); root?.host; root = root.host.getRootNode()) {
        if (watchedRoots.has(root)) continue;
        watchedRoots.add(root);
        on('focusin', onFocusin, root);
        on('focusout', onFocusout, root);
        on('change', onChange, root);
        on('submit', onSubmit, root);
      }
    }

    // Clicks. Text fields, checkboxes and dropdowns are skipped here because
    // the edit that follows is logged instead.
    on('click', (event) => {
      const start = origin(event);
      if (!start) return;
      watchRoots(start); // before the change a shadow checkbox is about to fire
      if (!event.isTrusted) return; // a script's a.click() (blob downloads), not the user
      let el = closestControl(start);
      if (el) {
        if (el.localName === 'label' && el.control) return; // the control gets its own click
        const tag = el.localName;
        if (tag === 'select' || tag === 'textarea' || el.isContentEditable) return;
        if (tag === 'input' && !['button', 'submit', 'reset', 'image'].includes(el.type)) return;
        // Enter in a form field makes Chrome click the form's submit button
        // itself. That is not a click by the user; the submit line covers it.
        const focused = fieldFor(deepActive());
        if (event.detail === 0 && focused && focused !== el && !el.contains(focused)) return;
        log('click', `clicked ${describe(el)}`);
        return;
      }
      // Not a real control, but the page shows a hand cursor over it.
      if (getComputedStyle(start).cursor !== 'pointer') return;
      el = start;
      let name = nameOf(el);
      for (let up = 0; !name && el.parentElement && up < 3; up++) {
        el = el.parentElement;
        name = nameOf(el);
      }
      log('click', `clicked item: ${name || '(no name)'}`);
    });

    // Typing is logged once, when the field is left or Enter is pressed, by
    // comparing the field's text with what it held before.
    function flushTyped(field) {
      const secret = isSensitive(field); // decide before reading the value
      const raw = textOf(field);
      const now = clean(raw);
      const before = clean(lastValue.get(field) ?? '');
      lastValue.set(field, raw);
      if (!now || now === before) return;
      // When text was added to the end, log only the new part.
      const added = before && now.startsWith(before) ? now.slice(before.length) : now;
      const shown = secret ? '[hidden]' : quote(added, field.localName !== 'input');
      log('typed', `typed ${shown} into ${describe(field)}`);
    }

    // Reset the baseline on every focus: text the page wrote in meanwhile
    // was not typed by the user. Mark secrets now, before a show toggle.
    function onFocusin(event) {
      const start = origin(event);
      watchRoots(start);
      const field = fieldFor(start);
      if (!field) return;
      isSensitive(field);
      lastValue.set(field, textOf(field));
    }

    function onFocusout(event) {
      const field = fieldFor(origin(event));
      if (field) flushTyped(field);
    }

    on('focusin', onFocusin);
    on('focusout', onFocusout);

    function onChange(event) {
      const el = origin(event);
      if (!el) return;
      if (el.localName === 'select') {
        const picked = [...el.selectedOptions].map((o) => o.label || o.text).join(', ');
        log('chose', `chose ${quote(picked)} in ${describe(el)}`);
      } else if (el.localName === 'input' && el.type === 'checkbox') {
        log('chose', `${el.checked ? 'ticked' : 'unticked'} ${describe(el)}`);
      } else if (el.localName === 'input' && el.type === 'radio') {
        log('chose', `picked ${describe(el)}`);
      } else if (el.localName === 'input' && el.type === 'file') {
        log('chose', `attached ${el.files?.length ?? 0} file(s) to ${describe(el)}`);
      } else {
        const field = fieldFor(el);
        if (field) flushTyped(field);
      }
    }
    on('change', onChange);

    on('keydown', (event) => {
      const start = origin(event);
      watchRoots(start);
      const field = fieldFor(start);
      if (!field) return;
      const secret = isSensitive(field); // on every key, so a later show toggle can't unmask it
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      if (field.localName !== 'input') {
        flushTyped(field); // chat boxes clear themselves on Enter, so read now
        return;
      }
      const value = field.value;
      lastValue.set(field, value);
      const shown = secret ? '[hidden]' : quote(value);
      log('enter', `pressed Enter in ${describe(field)}${clean(value) ? ` with ${shown}` : ''}`);
    });

    // Clipboard. The copy event carries no text, so read the selection.
    function selectedText() {
      const active = deepActive();
      if (active && (active.localName === 'textarea' || active.localName === 'input')) {
        try {
          if (typeof active.selectionStart === 'number') {
            return active.value.slice(active.selectionStart, active.selectionEnd);
          }
        } catch {}
      }
      return String(window.getSelection?.() ?? '');
    }

    for (const [type, verb] of [['copy', 'copied'], ['cut', 'cut']]) {
      on(type, (event) => {
        const field = fieldFor(origin(event));
        const secret = isSensitive(field) || isSensitive(fieldFor(deepActive()));
        const text = secret ? '' : selectedText();
        const shown = secret ? '[hidden]' : clean(text) ? quote(text) : '(text not readable)';
        log(verb, `${verb} ${shown}${field ? ` from ${describe(field)}` : ''}`);
      });
    }

    on('paste', (event) => {
      const field = fieldFor(origin(event));
      if (field) flushTyped(field); // log what was typed before the paste moves the baseline
      const text = event.clipboardData?.getData('text/plain') ?? '';
      const shown = isSensitive(field) ? '[hidden]' : clean(text) ? quote(text) : '(not text)';
      log('pasted', `pasted ${shown}${field ? ` into ${describe(field)}` : ''}`);
      // The pasted text is already logged; don't log it again as typing.
      if (field) setTimeout(() => lastValue.set(field, textOf(field)), 0);
    });

    // Highlighting text on the page, logged once the selection settles.
    let lastSelection = '';
    on(
      'selectionchange',
      () => {
        clearTimeout(selectionTimer);
        selectionTimer = setTimeout(() => {
          if (!alive()) return stop();
          // Chrome reports text selected inside an input as a page selection
          // anchored on the field's parent, so check where focus is instead.
          const active = deepActive();
          if (active && (active.localName === 'input' || active.localName === 'textarea' || active.isContentEditable)) return;
          const selection = window.getSelection?.();
          if (!selection || selection.isCollapsed) return;
          const anchor = selection.anchorNode?.nodeType === 1 ? selection.anchorNode : selection.anchorNode?.parentElement;
          if (fieldFor(anchor)) return; // selecting inside a field is part of editing
          const text = clean(String(selection));
          if (text.length < 3 || text === lastSelection) return;
          lastSelection = text;
          log('selected', `selected ${quote(text)}`);
        }, 700);
      },
      document,
    );

    function onSubmit(event) {
      const form = origin(event);
      if (!form || form.localName !== 'form') return;
      const name = clean(form.getAttribute('aria-label') || form.getAttribute('name') || form.id);
      const fields = [...form.elements].filter(
        (f) => !['button', 'fieldset', 'output'].includes(f.localName) && !['hidden', 'submit', 'button', 'reset'].includes(f.type),
      ).length;
      log('submitted', `submitted form${name ? `: ${clip(name, MAX_NAME)}` : ''} (${fields} fields)`);
    }
    on('submit', onSubmit);

    // Reading the page itself: once after load, and again when the address
    // changes without a reload (Gmail and other single-page apps).
    if (window === window.top) {
      let lastRead = '';
      let lastHref = location.href;
      const readPage = () => {
        if (!alive() || !document.body) return;
        const headings = [...document.querySelectorAll('h1,h2,h3')]
          .map((h) => clip(h.innerText ?? h.textContent, 50))
          .filter(Boolean)
          .slice(0, 5);
        const main = document.querySelector('main,[role="main"],article') || document.body;
        const words = clean(main.textContent).split(' ').filter(Boolean).length; // textContent: no layout
        const fields = document.querySelectorAll(
          'input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea,[contenteditable=""],[contenteditable="true"]',
        ).length;
        // Skip a re-read that found the same page (a link that only moved within it).
        const signature = [location.origin + location.pathname + location.search, document.title, words, ...headings].join('|');
        if (signature === lastRead) return;
        lastRead = signature;
        log(
          'page',
          `read page: about ${words} words, ${fields} form fields, ${
            headings.length ? `headings: ${headings.join(' | ')}` : 'no headings'
          }`,
        );
      };
      const afterLoad = () => setTimeout(readPage, 1200);
      if (document.readyState === 'complete') afterLoad();
      else window.addEventListener('load', afterLoad, { once: true });
      pageTimer = setInterval(() => {
        if (!alive()) return stop();
        if (location.href === lastHref) return;
        lastHref = location.href;
        afterLoad();
      }, 1500);
    }
  }

  // ---------- start ----------

  const runtime = globalThis.chrome?.runtime;
  if (runtime?.id) {
    // The newest copy of this script in a page wins; older ones go quiet.
    // That covers a second injection and a copy orphaned by an extension reload.
    const me = `${Date.now()}-${Math.random()}`;
    window.__captureTestOwner = me;
    let dead = false;
    const alive = () => !dead && window.__captureTestOwner === me && Boolean(chrome.runtime?.id);
    startCapture((kind, text) => {
      try {
        chrome.runtime
          .sendMessage({ type: 'capture-event', kind, text, top: window === window.top })
          .catch(() => {});
      } catch {
        dead = true; // "Extension context invalidated" after a reload
      }
    }, alive);
  } else {
    globalThis.startCapture = startCapture;
  }
})();
