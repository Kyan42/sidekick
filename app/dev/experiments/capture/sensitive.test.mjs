import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyField, scanText, luhn, ibanValid } from './sensitive.js';

const input = (o) => ({ tag: 'input', type: 'text', ...o });
const yes = (d, kind) => {
  const r = classifyField(d);
  assert.equal(r.sensitive, true, `expected sensitive: ${JSON.stringify(d)} -> ${JSON.stringify(r)}`);
  if (kind) assert.equal(r.kind, kind, JSON.stringify(r));
};
const no = (d) => {
  const r = classifyField(d);
  assert.equal(r.sensitive, false, `expected harmless: ${JSON.stringify(d)} -> ${JSON.stringify(r)}`);
};

test('classifyField: true positives', () => {
  yes(input({ type: 'password', name: 'pw' }), 'password');
  yes(input({ name: 'credential', textSecurity: 'disc' }), 'password');
  yes(input({ type: 'tel', autocomplete: 'cc-number', name: 'cardnumber' }), 'card-number');
  yes(input({ name: 'field_7', placeholder: '1234 5678 9012 3456' }), 'card-number');
  yes(input({ name: 'cvc' }), 'cvv');
  yes(input({ name: 'ssn' }), 'ssn');
  yes(input({ name: 'f1', maxLength: 3, siblingsCount: 2, formText: 'Identity Social Security number' }), 'ssn');
  yes(input({ name: 'd3', maxLength: 1, siblingsCount: 5, formText: 'Enter the code we texted you' }), 'otp');
  yes(input({ name: 'q1', label: "Mother's maiden name" }), 'security-answer');
  yes(input({ name: 'dob', label: 'Date of birth' }), 'dob');
  yes(input({ name: 'pp', label: 'Passport number' }), 'id-number');
  yes(input({ name: 'dl', label: "Driver's licence number" }), 'id-number');
  yes(input({ name: 'exp', placeholder: 'MM/YY' }), 'expiry');
  yes(input({ name: 'acct', label: 'Account number' }), 'bank-account');
  yes(input({ name: 'rtn', label: 'Routing number' }), 'bank-account');
  yes(input({ name: 'iban', label: 'IBAN' }), 'iban');
  yes(input({ type: 'text', autocomplete: 'one-time-code' }), 'otp');
  yes(input({ name: 'otp_code' }), 'otp');
  yes(input({ name: 'totpPin' }));
  yes(input({ name: 'apiKey' }), 'api-key');
  yes(input({ name: 'u', label: 'Username', formHasPassword: true, pageTitle: 'First Example Bank - Sign in' }), 'username');
  yes(input({ name: 'x', formHasPassword: true }), 'username');
});

test('classifyField: false positives stay harmless', () => {
  no(input({ name: 'city', label: 'City' }));
  no(input({ type: 'search', name: 'q', placeholder: 'Search' }));
  no(input({ name: 'shipping_method', label: 'Shipping method' }));
  no(input({ name: 'spinner', label: 'Spinner speed' }));
  no(input({ name: 'opinion', label: 'Your opinion' }));
  no(input({ name: 'order', label: 'Order number' }));
  no({ tag: 'textarea', name: 'why', label: 'Why do you want this job?' });
  no({ tag: 'button', type: 'submit', label: 'Create account' });
  no(input({ type: 'checkbox', label: 'Show password' }));
  // City on a sign-in page with a password field is still a city.
  no(input({ name: 'city', label: 'City', formHasPassword: true, pageTitle: 'Bank - Sign in' }));
  // Create-account form text must not make a "Full name" field secret.
  no(input({ name: 'fullname', label: 'Full name', formText: 'Create account' }));
});

test('luhn and iban helpers', () => {
  assert.ok(luhn('4242424242424242'));
  assert.ok(!luhn('4242424242424241'));
  assert.ok(ibanValid('GB82 WEST 1234 5698 7654 32'));
  assert.ok(!ibanValid('GB82 WEST 1234 5698 7654 33'));
});

const kinds = (t) => scanText(t).found.map((f) => f.kind);

test('scanText: true positives', () => {
  const t = 'my card 4242 4242 4242 4242 and SSN 078-05-1120, thanks';
  const r = scanText(t);
  assert.equal(r.redacted, 'my card [card number] and SSN [ssn], thanks');
  assert.deepEqual(kinds('pay to GB82 WEST 1234 5698 7654 32 today'), ['iban']);
  assert.deepEqual(kinds('mail jane.roe@example.com'), ['email']);
  assert.deepEqual(kinds('call (555) 010-4477 now'), ['phone']);
  assert.deepEqual(kinds('key sk_test_4eC39HqLyjWDarjtT1zdp7dc'), ['api-key']);
  assert.deepEqual(kinds('AKIAIOSFODNN7EXAMPLE'), ['api-key']);
  assert.deepEqual(kinds('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), ['api-key']);
  assert.deepEqual(kinds('xoxb-1234567890-abcdefghij'), ['api-key']);
  assert.deepEqual(kinds('t=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'), ['api-key']);
  assert.deepEqual(kinds('token 9fK2xQ7LmP4zR8vT1wY6bN3cH5jD0sA'), ['api-key']);
  assert.deepEqual(kinds('account number 000123456789'), ['bank-account']);
  assert.deepEqual(kinds('routing: 110000000'), ['bank-account']);
  assert.deepEqual(kinds('ssn 078051120'), ['ssn']);
  assert.deepEqual(kinds('5555-5555-5555-4444'), ['card-number']);
});

test('scanText: false positives stay untouched', () => {
  const clean = (t) => assert.deepEqual(scanText(t).found, [], `${t} -> ${JSON.stringify(scanText(t))}`);
  clean('Order 112-4567890-1234567 has shipped');
  clean('Tracking number 1234567890123456'); // 16 digits, fails Luhn
  clean('Meeting on 2024-11-21 at 10:30');
  clean('Due 11-21-2024');
  clean('Invalid SSNs: 000-12-3456, 666-12-3456, 900-12-3456, 123-00-4567, 123-45-0000');
  clean('Shipping to Portland, the pin is in the map');
  clean('Click Create account to continue');
  clean('Opening hours are 9 to 5');
  clean('internationalization-configuration-settings');
  clean('Version 1.2.3 build 20241121');
});
