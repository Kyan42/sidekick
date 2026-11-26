// PROPOSED secret detector (experiment only). Pure functions; the core
// (classifyField, scanText) runs in node. describeElement is the DOM adapter.

// ---------- field classification ----------

// camelCase / snake / kebab -> spaced lowercase words.
const words = (s) =>
  String(s ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.[\]:]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

// autocomplete tokens (HTML spec) that mark a secret or personal value.
const AUTOCOMPLETE = [
  [/^(current-password|new-password)$/, 'password'],
  [/^one-time-code$/, 'otp'],
  [/^cc-number$/, 'card-number'],
  [/^cc-csc$/, 'cvv'],
  [/^cc-exp(-month|-year)?$/, 'expiry'],
  [/^cc-(name|given-name|additional-name|family-name|type)$/, 'card-holder'],
  [/^bday(-day|-month|-year)?$/, 'dob'],
  [/^(email)$/, 'email'],
  [/^tel(-.*)?$/, 'phone'],
  [/^(street-address|address-line[123]|address-level[1-4]|postal-code)$/, 'address'],
  [/^(username)$/, 'username'],
  [/^(transaction-amount)$/, 'money'],
  [/^webauthn$/, 'password'],
];

// Hint regexes over words(name id label placeholder aria-label). Guards use
// (?<![a-z]) / (?![a-z]) rather than \b so "pin" never matches "shipping".
const L = '(?<![a-z])';
const R = '(?![a-z])';
const HINTS = [
  ['password', new RegExp(`passw|passcode|${L}pwd${R}|${L}pass${R}|kennwort|contrase|mot de passe|${L}pin${R}|${L}pin (code|number)`)],
  ['otp', new RegExp(`${L}t?otp${R}|one.?time|verification code|verify code|security code sent|auth(entication)? code|${L}2fa${R}|${L}mfa${R}|sms code|access code|${L}code${R}.*(sent|text|email)`)],
  ['cvv', new RegExp(`${L}(cvv2?|cvc2?|cid|csc)${R}|card (security|verification) (code|value)|security code`)],
  ['security-answer', /maiden|security (question|answer)|secret (question|answer)|first pet|childhood|answer to/],
  ['ssn', new RegExp(`${L}ssn${R}|social ?security|${L}(tin|itin|ein)${R}|tax ?(payer )?(id|number)|national (id|insurance|identity)|${L}nino${R}|${L}sin${R}|personal (id|identity) (code|number)`)],
  ['id-number', new RegExp(`passport|driver'?s? ?licen[cs]e|driving licen[cs]e|${L}dl (number|no)${R}|licen[cs]e (number|no)|id card|identity card`)],
  ['card-number', new RegExp(`card ?(number|num|no)${R}|${L}cc ?(num|number|no)?${R}|${L}pan${R}|credit ?card|debit ?card|${L}ccnum`)],
  ['expiry', new RegExp(`expir|${L}exp${R}|${L}(mm ?/ ?yy|mm ?yy)${R}|valid (thru|through|until)`)],
  ['iban', new RegExp(`${L}iban${R}|${L}bic${R}|${L}swift${R}`)],
  ['bank-account', new RegExp(`(account|acct) ?(number|num|no)${R}|${L}acct${R}|routing|${L}aba${R}|sort ?code|bank ?account|transit number|${L}bsb${R}`)],
  ['dob', new RegExp(`date of birth|birth ?(date|day)|${L}dob${R}|${L}bday${R}`)],
  ['api-key', new RegExp(`api ?key|secret|${L}token${R}|access key|private key|client secret`)],
  ['email', /e-?mail/],
  ['phone', new RegExp(`phone|mobile|${L}tel${R}|cell ?(number)?${R}`)],
  ['address', new RegExp(`(street|home|mailing|billing|shipping|postal) ?address|address ?line|${L}street${R}|zip ?code|post ?code|postal code`)],
  ['username', new RegExp(`user ?(name|id)|login ?(id|name)?${R}|sign.?in id|customer (id|number)|online id|member id`)],
];

const SECRET_KINDS = new Set([
  'password', 'otp', 'cvv', 'security-answer', 'ssn', 'id-number', 'card-number', 'expiry', 'iban',
  'bank-account', 'dob', 'api-key', 'card-holder', 'money',
]);
const PII_KINDS = new Set(['email', 'phone', 'address', 'username']);

const BANKISH = /\bbank|credit union|banking|brokerage|wallet|pay(ment)?s?\b|sign ?in|log ?in|secure|account access|checkout/i;

/**
 * d = { tag, type, name, id, autocomplete, placeholder, label, ariaLabel, inputmode,
 *       maxLength, pattern, formText, pageTitle, url, siblingsCount,
 *       textSecurity?, formHasPassword? }
 * -> { sensitive, kind, reason }
 */
export function classifyField(d = {}) {
  const tag = String(d.tag || '').toLowerCase();
  const type = String(d.type || '').toLowerCase();
  const isField = tag === 'textarea' || tag === 'input' || d.contentEditable === true || tag === 'select';
  if (!isField || ['button', 'submit', 'reset', 'image', 'checkbox', 'radio', 'hidden', 'file', 'range', 'color'].includes(type)) {
    return { sensitive: false, kind: 'not-a-field', reason: 'not a text field' };
  }

  // 1. Hard signals.
  if (type === 'password') return { sensitive: true, kind: 'password', reason: 'type=password' };
  const ts = String(d.textSecurity || '').toLowerCase();
  if (ts && ts !== 'none') return { sensitive: true, kind: 'password', reason: `-webkit-text-security: ${ts}` };

  for (const token of String(d.autocomplete || '').toLowerCase().split(/\s+/)) {
    for (const [re, kind] of AUTOCOMPLETE) {
      if (re.test(token)) {
        return { sensitive: SECRET_KINDS.has(kind) || PII_KINDS.has(kind), kind, reason: `autocomplete=${token}` };
      }
    }
  }

  // 2. Names, ids, labels, placeholders.
  const own = words([d.name, d.id, d.label, d.ariaLabel, d.placeholder].filter(Boolean).join(' | '));
  for (const [kind, re] of HINTS) {
    if (re.test(own)) {
      // "password" hint on a confirm/show checkbox is excluded above (not a field).
      return { sensitive: true, kind, reason: `hint "${own.match(re)[0]}" in name/id/label/placeholder` };
    }
  }

  // 3. Value-shape hints in placeholder / pattern.
  const ph = String(d.placeholder || '');
  const digitsInPh = ph.replace(/\D/g, '');
  if (/^[\d\s-]+$/.test(ph) && digitsInPh.length >= 13 && digitsInPh.length <= 19) {
    return { sensitive: true, kind: 'card-number', reason: 'placeholder shaped like a card number' };
  }
  if (/^\s*(\d{3}|x{3})-(\d{2}|x{2})-(\d{4}|x{4})\s*$/i.test(ph)) {
    return { sensitive: true, kind: 'ssn', reason: 'placeholder shaped like an SSN' };
  }
  if (/^\s*(mm|dd)\s*\/\s*(yy|yyyy)\s*$/i.test(ph)) {
    return { sensitive: true, kind: 'expiry', reason: 'placeholder MM/YY' };
  }

  // 4. Split short boxes in a row (OTP, split SSN/card).
  const max = Number(d.maxLength);
  const sibs = Number(d.siblingsCount) || 0;
  const numeric = /numeric|decimal/.test(String(d.inputmode || '')) || type === 'tel' || type === 'number' || /\\d|\[0-9\]/.test(String(d.pattern || ''));
  if (max >= 1 && max <= 4 && sibs >= 2) {
    const ctx = words(d.formText || '');
    if (/social ?security|ssn/.test(ctx)) return { sensitive: true, kind: 'ssn', reason: 'split short boxes near "social security"' };
    if (/card/.test(ctx) && max === 4) return { sensitive: true, kind: 'card-number', reason: 'split 4-digit boxes near "card"' };
    return { sensitive: true, kind: 'otp', reason: `split short boxes (maxLength ${max}, ${sibs + 1} in a row)` };
  }
  if (max === 1) return { sensitive: true, kind: 'otp', reason: 'single-character box' };
  if (numeric && max >= 4 && max <= 8 && /code|verify|pin/.test(words(d.formText || ''))) {
    return { sensitive: true, kind: 'otp', reason: 'short numeric box in a code form' };
  }

  // 5. Page / form context: only upgrades plain text boxes with no other label
  // signal (an unlabeled box on a sign-in form next to a password is a login id).
  const context = `${d.pageTitle || ''} ${d.url || ''} ${d.formText || ''}`;
  if (d.formHasPassword && tag === 'input' && (type === 'text' || type === 'email' || type === '') && !(d.label || d.placeholder || d.ariaLabel)) {
    return { sensitive: true, kind: 'username', reason: 'unlabeled text box in a form with a password field' };
  }
  if (d.formHasPassword && BANKISH.test(context) && /user|login|id|name|customer/.test(own) && !/city|town|search|first|last|full/.test(own)) {
    return { sensitive: true, kind: 'username', reason: 'login id on a sign-in form' };
  }

  return { sensitive: false, kind: 'harmless', reason: 'no secret signal' };
}

// ---------- free-text scanning ----------

export function luhn(digits) {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return digits.length > 0 && sum % 10 === 0;
}

export function ibanValid(raw) {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const c of v) rem = (rem * 10 + Number(c)) % 97;
  }
  return rem === 1;
}

export function ssnValid(area, group, serial) {
  if (area === '000' || area === '666' || area[0] === '9') return false;
  if (group === '00' || serial === '0000') return false;
  return true;
}

function entropy(s) {
  const counts = {};
  for (const c of s) counts[c] = (counts[c] || 0) + 1;
  let h = 0;
  for (const k in counts) {
    const p = counts[k] / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

// Each detector: kind, tag, regex (global), optional check(match, text, index).
const DETECTORS = [
  { kind: 'api-key', tag: '[secret]', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  {
    kind: 'api-key',
    tag: '[secret]',
    re: /\b(?:(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abposr]-[A-Za-z0-9-]{10,}|glpat-[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})/g,
  },
  { kind: 'email', tag: '[email]', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  {
    kind: 'iban',
    tag: '[iban]',
    re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{1,4}){3,8}\b/g,
    check: (m) => ibanValid(m),
  },
  {
    kind: 'card-number',
    tag: '[card number]',
    re: /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g,
    check: (m) => {
      const d = m.replace(/\D/g, '');
      if (d.length < 13 || d.length > 19 || !luhn(d)) return false;
      // Separators, if present, must be consistent card-style groups (4-4-4-4, 4-6-5).
      const groups = m.split(/[ -]/).map((g) => g.length);
      if (groups.length === 1) return true;
      const shape = groups.join('-');
      return /^(4-4-4-4(-[1-3])?|4-6-5|4-6-4|4-4-4-[1-4])$/.test(shape);
    },
  },
  {
    kind: 'ssn',
    tag: '[ssn]',
    re: /(?<![\d-])(\d{3})([- ])(\d{2})\2(\d{4})(?![\d-])/g,
    check: (m, g) => ssnValid(g[1], g[3], g[4]),
  },
  {
    // Unseparated 9 digits only right after an SSN-ish word.
    kind: 'ssn',
    tag: '[ssn]',
    re: /(?<=\b(?:ssn|social security(?: number)?|soc\.? sec\.?)\s*(?:#|no\.?|number|is|:)?\s*)(\d{3})(\d{2})(\d{4})(?!\d)/gi,
    check: (m, g) => ssnValid(g[1], g[2], g[3]),
  },
  {
    kind: 'phone',
    tag: '[phone]',
    re: /(?<![\w-])(?:\+\d{1,3}[ .-]?)?(?:\(\d{3}\)\s?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\w-])/g,
  },
  {
    // Account / routing digits: only with an account word just before them.
    kind: 'bank-account',
    tag: '[account number]',
    re: /(?<=\b(?:account|acct|a\/c|routing|aba|sort code|iban|bsb)\b[^\d\n]{0,20})\d[\d -]{4,20}\d/gi,
  },
  {
    // High-entropy long token: 24+ chars, letters and digits mixed, entropy >= 3.5 bits/char.
    kind: 'api-key',
    tag: '[secret]',
    re: /[A-Za-z0-9_\-+/=]{24,}/g,
    check: (m) => /[A-Za-z]/.test(m) && /\d/.test(m) && /[a-z]/.test(m) && /[A-Z]/.test(m) && entropy(m) >= 3.5 && !/^https?/.test(m),
  },
];

/** scanText(text) -> { redacted, found: [{ kind, start, end }] } */
export function scanText(text) {
  const s = String(text ?? '');
  const found = [];
  const overlaps = (a, b) => found.some((f) => a < f.end && b > f.start);
  for (const det of DETECTORS) {
    det.re.lastIndex = 0;
    let m;
    while ((m = det.re.exec(s))) {
      const start = m.index;
      const end = start + m[0].length;
      if (m[0].length === 0) {
        det.re.lastIndex++;
        continue;
      }
      if (overlaps(start, end)) continue;
      if (det.check && !det.check(m[0], m)) continue;
      found.push({ kind: det.kind, start, end, tag: det.tag });
    }
  }
  found.sort((a, b) => a.start - b.start);
  let redacted = '';
  let at = 0;
  for (const f of found) {
    redacted += s.slice(at, f.start) + f.tag;
    at = f.end;
  }
  redacted += s.slice(at);
  return { redacted, found: found.map(({ kind, start, end }) => ({ kind, start, end })) };
}

// ---------- DOM adapter ----------

/* global document, location, getComputedStyle */
export function describeElement(el) {
  const text = (n) => (n ? String(n.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const attr = (k) => el.getAttribute?.(k) || '';
  const root = el.getRootNode?.() || document;

  let label = '';
  if (el.labels && el.labels.length) label = [...el.labels].map(text).join(' ');
  if (!label && el.id) label = text(root.querySelector?.(`label[for="${CSS.escape(el.id)}"]`));
  if (!label) label = text(el.closest?.('label'));
  const labelledby = attr('aria-labelledby')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => text(root.getElementById?.(id)))
    .join(' ');
  if (labelledby) label = `${label} ${labelledby}`.trim();
  if (!label) {
    // Nearby text: previous sibling text, or the parent's own text nodes, or a fieldset legend.
    const prev = el.previousElementSibling;
    if (prev && !/input|select|textarea/i.test(prev.localName)) label = text(prev);
    if (!label) label = text(el.closest?.('fieldset')?.querySelector('legend'));
    if (!label && el.parentElement) {
      label = [...el.parentElement.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim();
    }
  }

  const form = el.form || el.closest?.('form, [role=form], section');
  const parent = el.parentElement;
  const isShortBox = (x) => x.localName === 'input' && x.maxLength >= 1 && x.maxLength <= 4;
  const siblingsCount = parent && isShortBox(el) ? [...parent.querySelectorAll(':scope > input, :scope > * > input')].filter((x) => x !== el && isShortBox(x)).length : 0;
  let textSecurity = '';
  try {
    const cs = getComputedStyle(el);
    textSecurity = cs.webkitTextSecurity || cs.getPropertyValue('-webkit-text-security') || '';
  } catch {}
  const formText = form
    ? [...form.querySelectorAll('h1,h2,h3,h4,legend,label,.hint,p')].map(text).join(' ').slice(0, 400)
    : '';

  return {
    tag: el.localName,
    type: el.localName === 'input' ? el.type : '',
    contentEditable: el.isContentEditable === true && el.localName !== 'input' && el.localName !== 'textarea',
    name: attr('name'),
    id: el.id || '',
    autocomplete: attr('autocomplete'),
    placeholder: attr('placeholder'),
    label,
    ariaLabel: attr('aria-label'),
    inputmode: attr('inputmode'),
    maxLength: el.maxLength > 0 ? el.maxLength : null,
    pattern: attr('pattern'),
    formText,
    pageTitle: document.title,
    url: form?.dataset?.url || location.href,
    siblingsCount,
    textSecurity: textSecurity === 'none' ? '' : textSecurity,
    formHasPassword: Boolean(form?.querySelector('input[type=password]')),
  };
}
