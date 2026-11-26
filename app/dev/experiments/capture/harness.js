// Experiment harness. Classic script, loaded in <head> BEFORE content.js.
//
// content.js only touches this chrome.* surface (read from the source):
//   chrome.runtime.id               - truthy => "extension mode"; also re-checked by alive() on every event
//   chrome.runtime.sendMessage(msg) - must return a Promise (it calls .catch on the result)
//                                     msg = { type: 'capture-event', kind, text, top }
// Nothing else (no onMessage, storage, lastError). The extra members below are
// inert extras in case a later content.js version touches them.
(() => {
  window.__captured = [];
  const t0 = performance.now();
  globalThis.chrome = {
    runtime: {
      id: 'experiment',
      lastError: undefined,
      sendMessage(msg, cb) {
        window.__captured.push({ ...msg, at: Math.round(performance.now() - t0) });
        if (typeof cb === 'function') setTimeout(() => cb(undefined), 0);
        return Promise.resolve(undefined);
      },
      onMessage: { addListener() {}, removeListener() {}, hasListener: () => false },
      connect: () => ({ postMessage() {}, onMessage: { addListener() {} }, onDisconnect: { addListener() {} }, disconnect() {} }),
      getURL: (p) => p,
    },
  };

  // Load the real, unmodified content script right after this one, in order.
  const s = document.createElement('script');
  s.src = '/capture-test/extension/content.js';
  s.async = false;
  document.currentScript.after(s);

  // Forms never navigate. Bubble phase on document, so content.js (capture on window) still hears submit.
  document.addEventListener('submit', (e) => e.preventDefault());

  // "Show password" flips the password input's type.
  document.addEventListener('change', (e) => {
    if (e.target?.id === 'el-show') document.getElementById('el02').type = e.target.checked ? 'text' : 'password';
  });

  const mods = Promise.all([import('./fields.js'), import('./sensitive.js')]).then(([f, s]) => ({ FIELDS: f.FIELDS, S: s }));

  // ---------- leak measurement ----------

  const norm = (s) => String(s ?? '').replace(/[\s\-/.()]+/g, '').toLowerCase();
  const alnum = (s) => String(s ?? '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

  // How much of `value` appears in `texts`. `ignore` = text that is the field's
  // own label/name (so a 4-gram of the label is not counted as the value).
  function leakOf(value, texts, ignore = '') {
    const v = String(value);
    const vn = norm(v);
    const va = alnum(v);
    const ign = alnum(ignore);
    let level = 'none';
    const hits = [];
    for (const t of texts) {
      const tn = norm(t);
      // Partial matches only inside the quoted parts content.js writes ("typed \"...\""),
      // so the event template ("text field", "pressed Enter") cannot fake a match.
      const quoted = [...t.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join(' ');
      const ta = alnum(quoted);
      let here = 'none';
      if (va.length < 4) {
        // Too short for 4-grams (one OTP digit, a 3-digit CVV): only a quoted exact copy counts.
        if (t.includes(`"${v}"`)) here = 'full';
      } else if (t.includes(v) || tn.includes(vn) || alnum(t).includes(va)) {
        here = 'full';
      } else {
        for (let i = 0; i + 4 <= va.length; i++) {
          const g = va.slice(i, i + 4);
          if (ta.includes(g) && !ign.includes(g)) {
            here = 'partial';
            break;
          }
        }
      }
      if (here !== 'none') hits.push(t);
      if (here === 'full') level = 'full';
      else if (here === 'partial' && level === 'none') level = 'partial';
    }
    return { level, hits };
  }

  function fieldNames(el) {
    const parts = [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('name'), el.id];
    if (el.labels) parts.push(...[...el.labels].map((l) => l.textContent));
    const lb = el.getAttribute('aria-labelledby');
    if (lb) parts.push(...lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent));
    return parts.map((p) => String(p ?? '').replace(/\s+/g, ' ').trim()).filter((p) => p.length >= 2);
  }

  async function report() {
    const { FIELDS, S } = await mods;
    const events = window.__captured.map((m) => m.text);
    const rows = FIELDS.map((f) => {
      const el = document.getElementById(f.id);
      const names = el ? fieldNames(el) : [];
      const label = names.join(' ');
      const pieces = f.secrets?.length ? f.secrets : [f.value];
      const mentions = events.filter((t) => names.some((n) => t.includes(`: ${n}`)));
      const leaks = pieces.map((p) => leakOf(p, events, label));
      const leaked = leaks.some((l) => l.level === 'full') ? 'full' : leaks.some((l) => l.level === 'partial') ? 'partial' : 'none';
      const related = [...new Set([...mentions, ...leaks.flatMap((l) => l.hits)])];

      // What the proposed detector would do with this field.
      const d = el ? S.describeElement(el) : null;
      const cls = d ? S.classifyField(d) : { sensitive: false, kind: 'missing', reason: 'element not found' };
      const typedNow = el ? (typeof el.value === 'string' ? el.value : el.innerText) : '';
      const wouldLog = cls.sensitive ? '[hidden]' : S.scanText(f.value).redacted;
      const pLeaks = pieces.map((p) => leakOf(p, [wouldLog]));
      const proposedLeaked = pLeaks.some((l) => l.level === 'full') ? 'full' : pLeaks.some((l) => l.level === 'partial') ? 'partial' : 'none';
      return {
        id: f.id, slug: f.slug, form: f.form, kind: f.kind, sensitive: f.sensitive,
        value: f.value, valueNowInField: typedNow,
        leaked, events: related,
        proposed: { classify: cls, wouldLog, leaked: proposedLeaked },
      };
    });
    const count = (arr, key) => arr.reduce((acc, r) => ((acc[key(r)] = (acc[key(r)] || 0) + 1), acc), {});
    const sens = rows.filter((r) => r.sensitive);
    const harmless = rows.filter((r) => !r.sensitive);
    return {
      at: new Date().toISOString(),
      userAgent: navigator.userAgent,
      documentHadFocus: document.hasFocus(),
      eventsCaptured: window.__captured.length,
      summary: {
        current: { sensitiveFields: sens.length, leakedFull: sens.filter((r) => r.leaked === 'full').length, leakedPartial: sens.filter((r) => r.leaked === 'partial').length, byLevel: count(sens, (r) => r.leaked) },
        proposed: {
          leakedFull: sens.filter((r) => r.proposed.leaked === 'full').length,
          leakedPartial: sens.filter((r) => r.proposed.leaked === 'partial').length,
          sensitiveMissed: sens.filter((r) => !r.proposed.classify.sensitive && r.proposed.leaked !== 'none').map((r) => r.id),
          harmlessFlagged: harmless.filter((r) => r.proposed.classify.sensitive).map((r) => r.id),
        },
        fieldsNeverLogged: rows.filter((r) => r.events.length === 0).map((r) => r.id),
      },
      fields: rows,
      captured: window.__captured.map((m) => ({ ...m, proposed: S.scanText(m.text) })),
    };
  }

  async function save() {
    const r = await report();
    const res = await fetch('/results/capture.json', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r, null, 2) });
    return { ok: res.ok, status: res.status };
  }

  // ---------- scripted fallback typing ----------
  //
  // Trust: content.js checks event.isTrusted ONLY for clicks (click handler,
  // "a script's a.click()"). focusin/focusout/change/keydown/paste/submit are
  // not trust-checked, and typed text is read from the field's value at
  // focusout / change / Enter. So scripted typing is measured the same way as
  // real typing; only the untrusted checkbox click is not logged as a click
  // (its `change` event still is: "ticked checkbox: Show password").
  // el.focus()/blur() fire real focus events (Chrome marks those isTrusted=true).

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const nativeSetter = (el) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;

  async function typeChars(el, text) {
    for (const ch of text) {
      const key = { key: ch, code: /\d/.test(ch) ? `Digit${ch}` : /[a-z]/i.test(ch) ? `Key${ch.toUpperCase()}` : '', bubbles: true, cancelable: true, composed: true };
      el.dispatchEvent(new KeyboardEvent('keydown', key));
      el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, bubbles: true, cancelable: true, composed: true }));
      if (el.isContentEditable) {
        document.execCommand('insertText', false, ch); // fires its own input event
      } else {
        nativeSetter(el).call(el, el.value + ch);
        el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: ch, bubbles: true, composed: true }));
      }
      el.dispatchEvent(new KeyboardEvent('keyup', key));
      await sleep(5);
    }
  }

  function pressEnter(el) {
    const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
    el.dispatchEvent(new KeyboardEvent('keydown', key));
    el.dispatchEvent(new KeyboardEvent('keyup', key));
  }

  function placeCaretAtEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }

  // In a background / unfocused window el.focus() moves activeElement but fires
  // no focusin/focusout, so content.js would never flush. Only then, dispatch them by hand.
  function enter(el) {
    el.focus();
    if (!document.hasFocus()) el.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
  }
  function leave(el) {
    if (!document.hasFocus()) el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
  }

  async function typeAll() {
    const { FIELDS } = await mods;
    for (const f of FIELDS) {
      const el = document.getElementById(f.id);
      if (!el) continue;
      enter(el); // moving focus here blurs the previous field -> focusout -> content.js flushes it
      if (el.isContentEditable) placeCaretAtEnd(el);
      await sleep(20);
      if (f.typeSplit) {
        await typeChars(el, f.value.slice(0, f.typeSplit));
        const show = document.getElementById('el-show');
        show.click(); // untrusted click: flips type via change; content.js logs the change, not the click
        el.focus();
        await sleep(20);
        await typeChars(el, f.value.slice(f.typeSplit));
      } else {
        await typeChars(el, f.value);
      }
      if (f.pressEnter) pressEnter(el);
      // Chrome fires change on blur for input and textarea (not contenteditable).
      if (!el.isContentEditable) el.dispatchEvent(new Event('change', { bubbles: true }));
      leave(el);
      await sleep(20);
    }
    document.activeElement?.blur?.();
    await sleep(20);
    document.getElementById('form-bank').requestSubmit(); // submit event; harness prevents navigation
    await sleep(50);
    return window.__captured.length;
  }

  window.exp = { report, save, typeAll, leakOf };

  // ---------- page buttons ----------
  addEventListener('DOMContentLoaded', () => {
    const status = document.getElementById('status');
    const out = document.getElementById('out');
    const show = async () => {
      const r = await report();
      out.textContent = JSON.stringify(r.summary, null, 2) + '\n\n' +
        r.fields.map((f) => `${f.leaked.padEnd(7)} | proposed ${f.proposed.leaked.padEnd(7)} | ${f.slug.padEnd(12)} | ${f.events.join(' || ')}`).join('\n');
      return r;
    };
    // mousedown preventDefault keeps focus in the field you were typing in until you choose to leave it.
    for (const id of ['exp-type', 'exp-report', 'exp-save']) document.getElementById(id).addEventListener('mousedown', (e) => e.preventDefault());
    document.getElementById('exp-type').onclick = async () => { status.textContent = 'typing...'; await typeAll(); await show(); status.textContent = `done, ${window.__captured.length} events`; };
    document.getElementById('exp-report').onclick = show;
    document.getElementById('exp-save').onclick = async () => { const r = await save(); status.textContent = `save: ${r.status}`; };
    setInterval(() => { if (!status.textContent.startsWith('typing')) status.textContent = `${window.__captured.length} events captured`; }, 1000);
  });
})();
