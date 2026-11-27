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
  // Experiment switch, off by default: also log the page's whole rendered text
  // (a 'text' line) with every page read. app/build.mjs turns it on with
  // SIDEKICK_FULL_TEXT=1 (the scripted loop's --full-text). Scrubbed like any
  // line, and capped at FULL_TEXT_MAX characters.
  const FULL_TEXT = false;
  const FULL_TEXT_MAX = 20000;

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

  // ---------- what a page is about: a short excerpt ----------
  //
  // A word count and headings do not say what a page is (a quiz page read
  // "about 317 words, headings: Menu"). Two short pieces do, most of the time:
  // the description the site wrote for itself, and the first sentences of its
  // main content. Menus, banners, forms and anything hidden are left out.
  // Scrubbed and clipped like every line; nothing here is read from a field.
  const EXCERPT_MAX = 170; // each piece, so the whole line stays under the prompt's 200 characters
  const NOT_CONTENT =
    'nav,header,footer,aside,form,button,select,textarea,script,style,noscript,template,svg,[hidden],[aria-hidden="true"],' +
    '[role="navigation"],[role="banner"],[role="contentinfo"],[role="dialog"],[role="menu"],[role="tablist"]';

  function pageDescription() {
    for (const sel of ['meta[name="description" i]', 'meta[property="og:description" i]', 'meta[name="twitter:description" i]']) {
      const text = clean(document.querySelector(sel)?.getAttribute('content'));
      if (text.length >= 20) return text;
    }
    return '';
  }

  // Boxes that sit in the content but are not it: tables, figures, notices.
  const NOT_PROSE = `${NOT_CONTENT},table,figure,figcaption,[role="note"],[role="alert"],[role="status"]`;

  // Page text is stricter than field text: email addresses are hidden (a profile page shows the
  // person's own), any run of six or more digits is hidden (account, routing, phone and order
  // numbers), and text that reads like an account statement
  // (an account or routing number, a balance, a card) gives no excerpt at all.
  const ACCOUNT_TEXT = /account\s*(number|no\b|#)|routing|\biban\b|sort\s*code|\bswift\b|\bbalance\b|card\s*(number|ending)|social\s*security|\bssn\b|passport\s*(number|no\b)|recovery\s*(code|key|phrase)|seed\s*phrase|\bcvv\b/i;
  function excerpt(text, max = EXCERPT_MAX) {
    const t = clean(text);
    if (!t || ACCOUNT_TEXT.test(t)) return '';
    return clip(t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email hidden]').replace(/\d(?:[ .-]?\d){5,}/g, '[number hidden]'), max);
  }

  // Text someone is writing (a draft beside the field) is not page text.
  const EDITABLE = 'textarea,[contenteditable=""],[contenteditable="true"],[role="textbox"]';

  /**
   * A page that asks for a password, a one-time code or a card: no excerpt and no near-field
   * text is taken from it. Text on such pages can be a secret shown in the open (a recovery
   * code, a revealed password), which the field guards do not cover.
   */
  const sensitivePage = () =>
    !!document.querySelector('input[type="password"],input[autocomplete*="one-time-code" i],input[autocomplete*="cc-" i],input[autocomplete*="password" i]');

  /**
   * The text of `el` without its links', controls' and editable regions' text (a row of links
   * is not a sentence). `budget.nodes` is shared by a whole walk, so a long page costs little.
   */
  function plainText(el, budget = { nodes: 400 }) {
    let text = '';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && budget.nodes > 0 && text.length <= 600; node = walker.nextNode(), budget.nodes--) {
      if (!node.parentElement?.closest(`a,button,select,script,style,${EDITABLE}`)) text += ` ${node.nodeValue}`;
    }
    return clean(text);
  }
  const letters = (s) => (s.match(/\p{L}/gu) || []).length;

  /**
   * The first `max` characters of `root`'s readable text. Paragraphs first (whole, links and
   * all); on a page built without them, its longer runs of text; failing that, any text.
   */
  function leadText(root, max) {
    const parts = [];
    let length = 0;
    for (const el of root.querySelectorAll('p,blockquote,dd')) {
      if (length >= max) break;
      const text = clean(el.textContent);
      if (text.length < 60 || el.closest(NOT_PROSE)) continue;
      parts.push(text);
      length += text.length + 1;
    }
    if (length >= 60) return parts.join(' ');
    const read = (minLength) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const parts = [];
      let length = 0;
      for (let seen = 0, node = walker.nextNode(); node && seen < 4000 && length < max; node = walker.nextNode(), seen++) {
        const text = clean(node.nodeValue);
        if (text.length < minLength) continue;
        if (node.parentElement?.closest(NOT_CONTENT)) continue;
        parts.push(text);
        length += text.length + 1;
      }
      return parts.join(' ');
    };
    const sentences = read(40);
    return sentences.length >= 60 ? sentences : read(3);
  }

  /**
   * The text next to a field: the question or prompt it answers. Walks up from
   * the field and takes the text of what sits beside it (never another control
   * or the field itself). A large region is not "next to" anything, and gives none.
   */
  function nearText(field) {
    const own = nameOf(field);
    const budget = { nodes: 600 }; // text nodes read in all: it runs while the person types
    let node = field;
    for (let up = 0; up < 5 && node.parentElement && node !== document.body && budget.nodes > 0; up++) {
      const parent = node.parentElement;
      let length = 0;
      const parts = [];
      for (const child of parent.childNodes) {
        if (child === node) continue;
        let part = '';
        if (child.nodeType === 3) part = child.nodeValue;
        else if (child.nodeType === 1 && !child.matches(`${NOT_CONTENT},${EDITABLE},input,label,a`)) part = plainText(child, budget);
        parts.push(part);
        length += part.length;
        if (length > 600 || budget.nodes <= 0) return ''; // a large region: stop reading
      }
      const text = clean(parts.join(' '));
      if (text.length > 600) return '';
      if (letters(text) >= 20 && text !== own) return text;
      node = parent;
    }
    return '';
  }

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
      for (const id of passTimers) clearTimeout(id);
      passTimers.clear();
      for (const [target, type, fn] of listeners) target.removeEventListener(type, fn, true);
      listeners.length = 0;
    }

    const on = (type, handler, target = window) => {
      const fn = (event) => {
        if (!alive()) return stop();
        if (handled.has(event)) return;
        handled.add(event);
        // Sidekick's own marks on the page (the corner owl, the focus nudge) are not the person's activity.
        const first = event.composedPath?.()[0] ?? event.target;
        if (first?.id === 'sidekick-mark' || first?.id === 'sidekick-focus-nudge') return;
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
      forgetExpect(fieldFor(deepActive())); // a click (Send) may empty the box on purpose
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

    // ---------- pass-through fields ----------
    // Google Slides and Docs take keystrokes in a hidden editable box that the
    // page empties again (back to zero-width spaces) after each one, so the box
    // never holds what was typed. For editable boxes (never inputs, textareas or
    // secret fields) also keep what the edit events themselves carry. It is used
    // only once the box has been seen dropping typed characters; in a box that
    // keeps its text, the comparison below logs exactly as it always has.
    const PASS_MAX = 300;
    const PASS_PAUSE = 4000;
    const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
    const bare = (s) => String(s ?? '').replace(ZERO_WIDTH, '').replace(/\s+/g, '');
    const passState = new WeakMap();
    const passTimers = new Set();

    const collects = (field) =>
      Boolean(field) && field.isContentEditable === true && field.localName !== 'input' && field.localName !== 'textarea' && !isSensitive(field);

    function stateFor(field) {
      let st = passState.get(field);
      if (!st) {
        // typed: what the edit events carried. passThrough: the box was seen
        // dropping a typed character. pendingKey: a key whose edit event has not come.
        st = { typed: '', passThrough: false, pendingKey: null, pendingLength: 0, sawBefore: false, expect: null, drops: 0, pause: 0 };
        passState.set(field, st);
      }
      return st;
    }

    const later = (fn, ms) => {
      const id = setTimeout(() => {
        passTimers.delete(id);
        if (!alive()) return stop();
        try {
          fn();
        } catch {}
      }, ms);
      passTimers.add(id);
      return id;
    };
    const cancel = (id) => {
      clearTimeout(id);
      passTimers.delete(id);
    };

    // Did the box keep what was typed? Its own text (zero-width characters and
    // spaces ignored) changed since focus and holds the typed text, or grew by
    // at least as much.
    function kept(field, st) {
      const now = bare(textOf(field));
      const before = bare(lastValue.get(field) ?? '');
      const typed = bare(st.typed);
      if (now === before) return false;
      return now.includes(typed) || now.length - before.length >= typed.length;
    }

    // Evidence that a box drops what is typed: a character went in, and by the
    // next key (or the pause) the box is shorter than it was with it and holds
    // no real text (one lingering character at most), twice. An editor that
    // rewrites its text as you type (markdown, mentions) never looks like that. Anything
    // else that may empty a box on purpose (a click on Send, Enter, a paste, a
    // cut, a focus change) clears the expectation first, so a chat box that is
    // emptied when a message is sent never counts.
    function expectInsert(st, data, lengthBefore) {
      const n = bare(data).length;
      if (n) st.expect = (st.expect ?? lengthBefore) + n;
    }
    function checkDrop(field, st) {
      const length = bare(textOf(field)).length;
      if (st.expect != null && length < st.expect && length <= 1) dropped(st);
      st.expect = null;
    }
    // Twice, so that one live reformat ("**bold**" becoming bold) is not enough.
    function dropped(st) {
      st.drops += 1;
      if (st.drops >= 2) st.passThrough = true;
    }
    const forgetExpect = (field) => {
      const st = field && passState.get(field);
      if (st) st.expect = null;
    };

    function logCollected(field, st, text) {
      const shown = clip(text, PASS_MAX, true);
      if (bare(shown)) log('typed', `typed "${shown}" into ${describe(field)}`);
    }

    // Logs what was collected for a box that does not keep it. With `cut`, only
    // the first PASS_MAX characters, cut at a space so that no number or token
    // is split in two (scrub could miss half of one), and the rest is kept.
    function flushCollected(field, st, cut = false) {
      cancel(st.pause);
      const chars = Array.from(st.typed);
      let text = st.typed;
      st.typed = '';
      if (cut && chars.length > PASS_MAX) {
        const head = chars.slice(0, PASS_MAX).join('');
        // Not a space between two digits: a spaced card number must stay whole.
        let end = head.length;
        for (let i = head.length - 1; i > PASS_MAX / 2; i--) {
          if (head[i] === ' ' && !(/\d/.test(head[i - 1]) && /\d/.test(head[i + 1] ?? chars[PASS_MAX] ?? ''))) {
            end = i;
            break;
          }
        }
        text = head.slice(0, end);
        st.typed = chars.join('').slice(end);
      }
      lastValue.set(field, textOf(field));
      logCollected(field, st, text);
    }

    // Pass-through boxes are rarely left, so also log after a pause in typing
    // and when the collected text gets long. Never in a box that keeps its text:
    // its own line comes when it is left, as always.
    function afterCollect(field, st) {
      cancel(st.pause);
      if (Array.from(st.typed).length > 2000) st.typed = Array.from(st.typed).slice(-1000).join('');
      if (!bare(st.typed)) return;
      if (st.passThrough && Array.from(st.typed).length >= PASS_MAX) {
        if (kept(field, st)) st.typed = '';
        else flushCollected(field, st, true);
        if (!bare(st.typed)) return;
      }
      st.pause = later(() => {
        checkDrop(field, st);
        if (!st.passThrough || !bare(st.typed) || isSensitive(field)) return;
        if (kept(field, st)) st.typed = '';
        else flushCollected(field, st);
      }, PASS_PAUSE);
    }

    function addTyped(field, st, text) {
      st.typed += text;
      afterCollect(field, st);
    }

    function removeTyped(field, st, count) {
      if (count <= 0) return;
      const chars = Array.from(st.typed);
      st.typed = chars.slice(0, Math.max(0, chars.length - count)).join('');
      afterCollect(field, st);
    }

    function removeTypedWord(field, st) {
      st.typed = st.typed.replace(/\S*\s*$/, '');
      afterCollect(field, st);
    }

    // How many characters (zero-width ones aside) a beforeinput will replace or delete.
    function targetLength(event, field) {
      let n = 0;
      for (const r of event.getTargetRanges?.() ?? []) {
        if (r.collapsed) continue;
        try {
          const range = field.ownerDocument.createRange();
          range.setStart(r.startContainer, r.startOffset);
          range.setEnd(r.endContainer, r.endOffset);
          n += Array.from(range.toString().replace(ZERO_WIDTH, '')).length;
        } catch {}
      }
      return n;
    }

    // A key whose edit event never came (the page cancelled it): use the key.
    function resolvePendingKey(field, st) {
      const key = st.pendingKey;
      if (key == null) return;
      st.pendingKey = null;
      if (key === 'Backspace') return removeTyped(field, st, 1);
      const text = key === 'Enter' ? ' ' : key;
      // A character key with no edit event that left the box unchanged: dropped.
      const length = bare(textOf(field)).length;
      if (bare(text) && length <= st.pendingLength && length <= 1) dropped(st);
      addTyped(field, st, text);
    }

    function onKeyForCollect(event, field) {
      if (!collects(field)) return;
      const st = stateFor(field);
      resolvePendingKey(field, st); // the previous key, if no edit event followed it
      checkDrop(field, st);
      st.sawBefore = false;
      if (event.isComposing) return;
      const key = event.key;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      const printable = typeof key === 'string' && Array.from(key).length === 1;
      if (!plain || !(printable || key === 'Enter' || key === 'Backspace')) return;
      st.pendingKey = key;
      st.pendingLength = bare(textOf(field)).length;
      // The edit events for a key arrive in the same task as its keydown.
      later(() => resolvePendingKey(field, st), 0);
    }

    function onEdit(event, before) {
      const field = fieldFor(origin(event));
      if (!collects(field)) return;
      const st = stateFor(field);
      st.pendingKey = null; // the key did reach the box
      // beforeinput and input both describe one edit: use beforeinput (a page
      // can cancel it, and then no input follows), and input only when alone.
      if (before) st.sawBefore = true;
      else if (st.sawBefore) {
        st.sawBefore = false;
        return;
      }
      const type = event.inputType || '';
      // Only a plain insert says how long the box should now be; any other edit
      // (a delete, an undo, a paste) can shorten it legitimately.
      if (type !== 'insertText') st.expect = null;
      // Pastes and drops are logged by the paste line; composition by compositionend.
      if (/Composition|FromPaste|FromDrop|FromYank|Replacement/.test(type)) return;
      if (type === 'historyUndo' || type === 'historyRedo') {
        st.typed = '';
        return afterCollect(field, st);
      }
      const span = before ? targetLength(event, field) : 0;
      if (type === 'insertText' || type === 'insertParagraph' || type === 'insertLineBreak') {
        const text = type === 'insertText' ? String(event.data ?? '') : ' ';
        // On input alone the box already holds the text; on beforeinput it is about to.
        const lengthNow = bare(textOf(field)).length;
        if (span) removeTyped(field, st, span);
        addTyped(field, st, text);
        if (span) st.expect = null;
        else if (before) expectInsert(st, text, lengthNow);
        else st.expect = lengthNow;
      } else if (type === 'deleteContentBackward') {
        removeTyped(field, st, Math.max(1, span));
      } else if (type === 'deleteWordBackward' || type === 'deleteSoftLineBackward' || type === 'deleteHardLineBackward') {
        if (span) removeTyped(field, st, span);
        else removeTypedWord(field, st);
      } else if (type.startsWith('delete')) {
        removeTyped(field, st, span);
      }
    }

    on('beforeinput', (event) => onEdit(event, true));
    on('input', (event) => onEdit(event, false));
    on('compositionend', (event) => {
      const field = fieldFor(origin(event));
      if (!collects(field) || !event.data) return;
      const st = stateFor(field);
      addTyped(field, st, event.data);
      st.expect = null; // the composed text may already be in the box
    });

    // Typing is logged once, when the field is left or Enter is pressed, by
    // comparing the field's text with what it held before.
    function flushTyped(field) {
      const st = passState.get(field);
      if (st) {
        cancel(st.pause);
        resolvePendingKey(field, st);
        checkDrop(field, st);
        // One drop is enough when the box is left empty: a short edit in a fresh box.
        if (!st.passThrough && st.drops >= 1 && !bare(textOf(field))) st.passThrough = true;
        if (st.passThrough && !isSensitive(field)) {
          if (bare(st.typed) && !kept(field, st)) return flushCollected(field, st);
          st.typed = '';
          // Only zero-width characters or spaces moved: nothing was typed that stayed.
          const raw = textOf(field);
          if (bare(raw) === bare(lastValue.get(field) ?? '')) {
            lastValue.set(field, raw);
            return;
          }
        }
        st.typed = '';
      }
      // An editable box holding only zero-width characters or spaces: nothing
      // to log (the empty typed lines from Slides).
      if (collects(field) && !bare(textOf(field))) {
        lastValue.set(field, textOf(field));
        return;
      }
      const secret = isSensitive(field); // decide before reading the value
      const raw = textOf(field);
      const now = clean(raw);
      const before = clean(lastValue.get(field) ?? '');
      lastValue.set(field, raw);
      if (!now || now === before) return;
      // When text was added to the end, log only the new part.
      const added = before && now.startsWith(before) ? now.slice(before.length) : now;
      const shown = secret ? '[hidden]' : quote(added, field.localName !== 'input');
      logNear(field, secret);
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
      forgetExpect(field);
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

    // What a field is answering (a quiz question, the message being replied to): one line, logged
    // only when it differs from the last one, so fifty answers to one question give one line.
    let lastNear = '';
    function logNear(field, secret) {
      if (secret || window !== window.top || sensitivePage()) return;
      let text = '';
      try {
        text = excerpt(nearText(field));
      } catch {}
      if (!text || text === lastNear) return;
      lastNear = text;
      log('page', `next to this field: "${text}"`);
    }

    on('keydown', (event) => {
      const start = origin(event);
      watchRoots(start);
      const field = fieldFor(start);
      if (!field) return;
      const secret = isSensitive(field); // on every key, so a later show toggle can't unmask it
      onKeyForCollect(event, field);
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      if (field.localName !== 'input') {
        // In a pass-through box (a slide, a document) Enter starts a new line;
        // it is collected as a space and the line is logged later.
        if (passState.get(field)?.passThrough && !secret) return;
        flushTyped(field); // chat boxes clear themselves on Enter, so read now
        return;
      }
      const value = field.value;
      lastValue.set(field, value);
      const shown = secret ? '[hidden]' : quote(value);
      logNear(field, secret);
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
        forgetExpect(field);
        const secret = isSensitive(field) || isSensitive(fieldFor(deepActive()));
        const text = secret ? '' : selectedText();
        const shown = secret ? '[hidden]' : clean(text) ? quote(text) : '(text not readable)';
        log(verb, `${verb} ${shown}${field ? ` from ${describe(field)}` : ''}`);
      });
    }

    // What a paste without plain text held: only its kind, never a file name or contents.
    function pastedKind(data) {
      try {
        const files = [...(data?.files ?? [])];
        const items = [...(data?.items ?? [])].filter((i) => i.kind === 'file');
        const types = [...(data?.types ?? [])].map((t) => String(t).toLowerCase());
        const fileTypes = files.length ? files.map((f) => String(f.type).toLowerCase()) : items.map((i) => String(i.type).toLowerCase());
        const count = fileTypes.length || (types.includes('files') ? 1 : 0);
        if (count === 1 && (fileTypes[0] ?? '').startsWith('image/')) {
          const sub = fileTypes[0].slice(6);
          return /^(png|jpeg|jpg|gif|webp|svg\+xml|bmp|tiff|heic|heif|avif)$/.test(sub) ? `an image (${sub})` : 'an image';
        }
        if (count) return `${count} file(s)`;
        if (types.some((t) => t !== 'text/plain')) return 'formatted content';
      } catch {}
      return '(not text)';
    }

    on('paste', (event) => {
      const field = fieldFor(origin(event));
      if (field) flushTyped(field); // log what was typed before the paste moves the baseline
      forgetExpect(field);
      const text = event.clipboardData?.getData('text/plain') ?? '';
      const shown = isSensitive(field) ? '[hidden]' : clean(text) ? quote(text) : pastedKind(event.clipboardData);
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
      let lastRead = null; // the last read that was logged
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
        // Skip a re-read that found the same page (a link that only moved within
        // it). After a change of hash only (Slides moves #slide=... while
        // editing), the same title and headings with a word count within about
        // 20% of the last logged read is the same page too.
        const place = [location.origin + location.pathname + location.search, document.title, ...headings].join('|');
        if (lastRead && lastRead.place === place) {
          if (words === lastRead.words) return;
          if (Math.abs(words - lastRead.words) <= 0.2 * Math.max(lastRead.words, 1)) return;
        }
        lastRead = { place, words };
        log(
          'page',
          `read page: about ${words} words, ${fields} form fields, ${
            headings.length ? `headings: ${headings.join(' | ')}` : 'no headings'
          }`,
        );
        // What the page is about, as one line each (see "a short excerpt" above).
        try {
          if (sensitivePage()) throw new Error('no excerpt on a sign-in or payment page');
          const about = excerpt(pageDescription());
          if (about) log('page', `page description: "${about}"`);
          const lead = excerpt(leadText(main, EXCERPT_MAX + 40));
          if (lead && lead !== about) log('page', `page starts: "${lead}"`);
        } catch {}
        if (FULL_TEXT) {
          const all = scrub(clean(document.body.innerText ?? document.body.textContent));
          if (all) log('text', `page text: ${all.length > FULL_TEXT_MAX ? `${all.slice(0, FULL_TEXT_MAX)}…` : all}`);
        }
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
