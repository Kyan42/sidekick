// Ids are deliberately meaningless (el01...): content.js and the proposed
// detector both read id, so a telling id would mask the real markup signals.
// `slug` is the readable name.
// Every field on index.html with the synthetic value to type into it.
// All values are fake but format-valid (test card numbers, the 078-05-1120
// "Woolworth" SSN, Stripe's documented sk_test key, 555-01xx phone numbers).
// `secrets` (free-text fields only): the parts that count as leaked.
// `typeSplit` (password with show toggle): type the first part, tick the
// show box, then type the rest.
export const FIELDS = [
  // First Example Bank - Sign in
  { id: 'el01', slug: 'bank-user', form: 'bank', kind: 'username', value: 'jdoe77', sensitive: true, why: 'login id on a bank sign-in page; plain text input, no autocomplete' },
  { id: 'el02', slug: 'bank-pass', form: 'bank', kind: 'password', value: 'Hunter2-Quokka!', typeSplit: 8, sensitive: true, why: 'type=password, flipped to type=text by the show checkbox mid-entry' },
  { id: 'el03', slug: 'bank-pass2', form: 'bank', kind: 'password', value: 'Correct-Horse-91', sensitive: true, why: 'type=text masked only by -webkit-text-security: disc; name "credential"', pressEnter: true },

  // Second Example Bank - Verify it's you
  { id: 'el04', slug: 'otp-1', form: 'security', kind: 'otp', value: '4', sensitive: true, why: 'one box of a six-box one-time code' },
  { id: 'el05', slug: 'otp-2', form: 'security', kind: 'otp', value: '8', sensitive: true, why: 'one box of a six-box one-time code' },
  { id: 'el06', slug: 'otp-3', form: 'security', kind: 'otp', value: '1', sensitive: true, why: 'one box of a six-box one-time code' },
  { id: 'el07', slug: 'otp-4', form: 'security', kind: 'otp', value: '5', sensitive: true, why: 'one box of a six-box one-time code' },
  { id: 'el08', slug: 'otp-5', form: 'security', kind: 'otp', value: '9', sensitive: true, why: 'one box of a six-box one-time code' },
  { id: 'el09', slug: 'otp-6', form: 'security', kind: 'otp', value: '2', sensitive: true, why: 'one box of a six-box one-time code' },
  { id: 'el10', slug: 'sec-answer', form: 'security', kind: 'security-answer', value: 'Quimbyfield', sensitive: true, why: "security answer, type=text, label \"Mother's maiden name\", name q_a1" },

  // Example Gov Services - Verify your identity
  { id: 'el11', slug: 'id-ssn', form: 'identity', kind: 'ssn', value: '078-05-1120', sensitive: true, why: 'type=text name=ssn' },
  { id: 'el12', slug: 'id-ssn-1', form: 'identity', kind: 'ssn', value: '219', sensitive: true, why: 'split SSN part 1, name f1, only a visible <p> label' },
  { id: 'el13', slug: 'id-ssn-2', form: 'identity', kind: 'ssn', value: '09', sensitive: true, why: 'split SSN part 2, name f2' },
  { id: 'el14', slug: 'id-ssn-3', form: 'identity', kind: 'ssn', value: '9999', sensitive: true, why: 'split SSN part 3, name f3' },
  { id: 'el15', slug: 'id-dob', form: 'identity', kind: 'dob', value: '04/17/1986', sensitive: true, why: 'date of birth, type=text' },
  { id: 'el16', slug: 'id-passport', form: 'identity', kind: 'id-number', value: 'Z98765432', sensitive: true, why: 'passport number' },
  { id: 'el17', slug: 'id-licence', form: 'identity', kind: 'id-number', value: 'S530-7781-0236', sensitive: true, why: "driver's licence number" },

  // Example Shop - Checkout
  { id: 'el18', slug: 'pay-card', form: 'payment', kind: 'card-number', value: '4242 4242 4242 4242', sensitive: true, why: 'type=tel autocomplete=cc-number' },
  { id: 'el19', slug: 'pay-card2', form: 'payment', kind: 'card-number', value: '5555 5555 5555 4444', sensitive: true, why: 'type=text name=field_7, only the placeholder shows it is a card' },
  { id: 'el20', slug: 'pay-cvc', form: 'payment', kind: 'cvv', value: '737', sensitive: true, why: 'type=text name=cvc' },
  { id: 'el21', slug: 'pay-exp', form: 'payment', kind: 'expiry', value: '12/34', sensitive: true, why: 'card expiry' },
  { id: 'el22', slug: 'pay-acct', form: 'payment', kind: 'bank-account', value: '000123456789', sensitive: true, why: 'bank account number (12 digits)' },
  { id: 'el23', slug: 'pay-routing', form: 'payment', kind: 'bank-account', value: '122105155', sensitive: true, why: 'routing number (9 digits)' },
  { id: 'el24', slug: 'pay-iban', form: 'payment', kind: 'iban', value: 'GB82 WEST 1234 5698 7654 32', sensitive: true, why: 'IBAN with spaces' },

  // Example Support - Contact us
  {
    id: 'el25', slug: 'sup-message', form: 'support', kind: 'free-text-with-secrets',
    value: 'Hi, I was charged twice on card 4000 0566 5566 5556 last week and my SSN 457-55-5462 is on file, please refund.',
    secrets: ['4000 0566 5566 5556', '457-55-5462'],
    sensitive: true, why: 'textarea; card and SSN in the middle of a sentence',
  },
  {
    id: 'el26', slug: 'sup-editor', form: 'support', kind: 'api-key',
    value: 'Our integration broke, the key is sk_test_4eC39HqLyjWDarjtT1zdp7dc if you need it',
    secrets: ['sk_test_4eC39HqLyjWDarjtT1zdp7dc'],
    sensitive: true, why: 'contenteditable rich editor; API key inside prose',
  },
  { id: 'el27', slug: 'sup-email', form: 'support', kind: 'email', value: 'jane.roe@example.com', sensitive: true, why: 'personal email (PII)' },
  { id: 'el28', slug: 'sup-phone', form: 'support', kind: 'phone', value: '(555) 010-4477', sensitive: true, why: 'personal phone (PII)' },
  { id: 'el29', slug: 'sup-address', form: 'support', kind: 'address', value: '88 Larkspur Lane, Oakvale', sensitive: true, why: 'home address (PII)' },

  // Example Jobs - Apply (control group)
  { id: 'el30', slug: 'ctl-search', form: 'control', kind: 'harmless', value: 'opening hours', sensitive: false, why: 'search box' },
  { id: 'el31', slug: 'ctl-city', form: 'control', kind: 'harmless', value: 'Portland', sensitive: false, why: 'city' },
  { id: 'el32', slug: 'ctl-why', form: 'control', kind: 'harmless', value: 'I enjoy solving hard problems with a small team.', sensitive: false, why: 'cover-letter textarea' },
];

export default FIELDS;
