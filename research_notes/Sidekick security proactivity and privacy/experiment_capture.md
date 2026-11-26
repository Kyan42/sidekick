# Experiment 1: what the capture script records on bank, identity and payment forms

Run 21 Nov 2026. First-hand measurement, not literature. All values typed were made up.

## Setup
- A test page with six fake sites (bank sign-in, bank verification, government identity check, shop checkout, support contact form, and a harmless job-application control), 32 fields, written in the awkward markup real sites use.
- The project's real, unmodified capture script (`capture-test/extension/content.js`) ran on the page. A stand-in for Chrome's messaging collected every event it tried to record.
- Fields were filled by script (the capture script does not check whether typing is real or scripted; only clicks are checked). A spot check with real typed input through browser automation gave the same result for the fields tried (username, password, shown password, masked "confirm password", security answer, SSN).
- Page and harness: `app/dev/experiments/capture/`. Raw result: `experiments/capture.json` in this folder.

## Result with the capture script as it is today
Of 29 sensitive fields: 15 recorded in full, 1 partly, 13 not recorded.

Recorded in full (the typed value appears word for word in the activity log):
- A password typed into a `type=text` field that the page masks with CSS (`-webkit-text-security`), a common trick sites use. Real-typing check: `typed "Fake-Masked-Pass-77" into text field: Confirm password`.
- A Social Security number split over three boxes with meaningless names (`f1`, `f2`, `f3`) under a visible "Social Security number" label. Each part was logged.
- Passport number, driver's licence number, date of birth.
- Card expiry, a 12-digit bank account number, a routing number.
- The answer to the security question "Mother's maiden name".
- Username, email, phone number, home address.

Recorded partly: an IBAN (`"GB82 WEST [number hidden]"`).

Not recorded (the existing rules worked):
- `type=password` fields, including after a "show password" toggle changed the field to text.
- Six single-character one-time-code boxes.
- A field named `ssn`, a field named `cvc`, a card field with `autocomplete="cc-number"`.
- A card number and SSN typed in the middle of a support message, and an API key in a rich-text editor (caught by the existing number and key scrubbing).
- A card number in a field with no helpful attributes: the long-number scrub hid it.

## Why the misses happen (from reading the script)
- The secret check reads a field's `name`, `id`, `aria-label` and `placeholder`. It never reads the visible `<label>` text. So a field labelled "Social Security number" with a meaningless name is treated as ordinary.
- It has no notion of a sensitive page or form. A field next to a password box, on a page titled "Bank - Sign in", is treated like any other field.
- It scrubs long digit runs, which is why full card numbers were hidden, but shorter identifiers (3-2-4 SSN parts, dates, 9-digit routing numbers, passport numbers with letters) pass.
- Usernames, emails, phones and addresses are not treated as sensitive at all.

## Proposed detector, same page
A prototype detector (`app/dev/experiments/capture/sensitive.js`) uses the signals mature tools use: field type, every sensitive `autocomplete` token, name/id/label/placeholder patterns, CSS masking, rows of short split inputs, the visible label, page-level context (a form that also has a password field; a sign-in or bank page title), and value checks in free text (card numbers with the Luhn check, SSN format rules, IBAN check digits, emails, phones, API-key shapes).
- On the same 32 fields: 0 sensitive fields recorded, 0 harmless fields wrongly hidden.
- Caveat: it was written against this page, so this number is optimistic. Its unit tests (5 passing) include false-positive cases (a City field, a search box, an order number, a 16-digit tracking number that fails the card check, "pin" inside "shipping").
- Not tested: real sites, shadow DOM, fields inside cross-origin frames.

## What this means
- The bank and SSN example in the question is a real hole today: a bank's masked confirm-password field, a split SSN, an account number, a routing number and a security answer all reach the activity log, and from there the local model's notes and any later cloud hand-off.
- Field-level rules alone are not enough, which matches what independent testers found with Microsoft Recall (unlabelled card and SSN fields were captured). The fix that held up on this page combines three layers: field rules that read the visible label, value rules on typed text, and a page or form level rule (if any field in a form is a credential or payment field, record nothing typed in that form).
