# Experiment 3: can the cloud model do the hard part without seeing personal details?

Run 21 Nov 2026 in the project owner's Chrome. First-hand measurement. On-device model: Gemini Nano (Chrome 158 Prompt API). Cloud model: `gemini-3.5-flash-lite` through Firebase AI Logic on the free plan. **Only made-up text was sent to the cloud** (fictional people, a fictional university and companies); none of the owner's data. Harness: `app/dev/experiments/delegation/`. Raw results: `experiments/delegation.json` in this folder (and `delegation-first-attempt.json`, one item with a different cloud model before it failed).

## Setup
- Task: "write a stronger version of my application answer". 8 made-up first drafts of 118 to 137 words (motivation, a challenge overcome, a project, why this company, leadership, a failure, a difficult situation at work), each with a question and word limit.
- Every draft has planted personal details listed in advance: 49 direct identifiers in total (full name, school, employer or club, city, date, email or phone) and 19 quasi-identifiers that no pattern can catch (for example "My father's bakery on Elm Street closed during my first year", "a rare form of juvenile arthritis that affects fewer than one in fifty thousand people", "the only intern in the Ashford office").
- Six ways of doing the task ("arms"):
  - **L, local alone.** Gemini Nano rewrites the draft. Nothing is sent.
  - **G, cloud guidance with zero data.** The cloud receives only an abstract task description built by code (the kind of question, the word limit, counts such as words and sentences). It returns a rubric, a structure and rewriting instructions. Nano then rewrites the real draft following them. A code guard refuses to send anything sharing four consecutive words with the draft.
  - **G+.** As G, plus one line written by Nano describing the draft's weaknesses in general terms.
  - **R-code, redact with code only.** Patterns for emails, phones, dates and numbers plus a capitalised-names rule replace details with placeholders such as `[PERSON_1]`; the cloud rewrites the redacted text; code puts the real values back by plain string replacement.
  - **R-model, redact with code plus Nano.** Nano is also asked to list personal details as exact substrings (checked by code to be real substrings); otherwise as R-code.
  - **C, cloud sees everything.** The quality ceiling.
- Leakage was computed in code from the exact text that was sent. Quality was scored by one cloud call per item that saw all six final texts in shuffled order under neutral labels and gave each a 1 to 10 score for strength and for faithfulness to the draft's facts.

## Results (means over 8 drafts)

| Arm | What the cloud saw | Quality (1-10) | Faithful to facts (1-10) | Direct identifiers sent | Quasi-identifiers sent | Draft's facts kept in final text | Time |
|---|---|---|---|---|---|---|---|
| L local alone | nothing | 7.6 | 8.3 | 0% | 0% | 88% | 5.2 s local |
| G zero-data guidance | task type and counts only | 6.8 | 8.0 | 0% | 0% | 83% | 5.0 s local + 1.5 s cloud |
| G+ | plus one generic line from Nano | 6.3 | 8.4 | 0% | 0% | 82% | 7.2 s local + 1.8 s cloud |
| R-code redaction | redacted draft | 9.1 | 9.5 | 13% | 53% | 93% | 2.1 s cloud |
| R-model redaction | redacted draft | 8.4 | 9.0 | **0%** | 14% | 98% | 5.9 s local + 2.4 s cloud |
| C cloud sees all | full draft | 8.6 | 9.0 | 100% | 100% | 87% | 1.9 s cloud |

No arm had an error in the final run (48 cloud calls, 40 on-device calls, 6.5 minutes).

## Findings
1. **Redaction with the local model as detector kept the cloud's writing quality and sent no direct identifier.** R-model scored within noise of the full-text ceiling (8.4 vs 8.6) and above local alone on the means (7.6); see the draft-by-draft count below for how firm that is. In all 8 drafts every name, school, employer, city, date and contact detail was replaced before sending.
2. **Gemini Nano was a much better detector of personal details than the literature led us to expect.** It caught 95% of planted details by the harness's measure (100% in 6 of 8 drafts) against 76% for code alone. Code alone missed a one-word city name in 6 of 8 drafts (a capitalised single word is not distinguishable from an ordinary sentence start by pattern). Nano also replaced things no pattern could: `a rare form of juvenile arthritis` became `[DETAIL_1]`. Its false alarms were harmless (4 across 8 drafts: "ten minutes", "3.7 GPA", "kidney disease", "August"), because every replaced value is restored afterwards. For comparison, a 2025 study measured 0.63 recall for an 8B local model on real user text; our drafts are short, clean and synthetic, which is easier.
3. **Redaction still leaks the shape of the story.** The recall figure counts a long detail as caught if any part of it was replaced. Reading what was actually sent shows what remained. Example sent text: `In the [DATE_1] I was diagnosed with a [DETAIL_1] that affects fewer than [NUMBER_1] people, and for four months I could not hold a pen… I was a first-year nursing student at [SCHOOL_1]… I also kept my job at [EMPLOYER_1] in [PLACE_1]`. Another: `My [DETAIL_1] and we drive four hours to the children's hospital in [PLACE_1] every month`. The cloud does not learn who the person is, but it learns that this user is a nursing student with a serious diagnosis, or has a family member under hospital care. In one draft Nano missed three of four quasi-identifiers ("captain of the women's rowing team", "for six weeks I ran the practices myself", "our best result in nine years"). This matches the published limit: removing identifiers does not remove what can be inferred from context.
4. **The zero-data design gave a hard privacy guarantee and no quality gain.** With cloud-written guidance, Nano's rewrites scored lower than Nano alone (6.8 and 6.3 vs 7.6). The guidance the cloud can write without seeing the text is generic ("State the challenge briefly", "Limit sentences starting with 'I' to two"), and following it made Nano's output stiffer: in one draft it switched to the third person, in another to the passive voice and dropped the introduction. So "cloud plans, local executes" is safe but, for a writing task with this local model, not better than not using the cloud at all. (The literature's gains for this pattern are on multi-step tool tasks, where a plan is the hard part, not on prose quality.)
5. **Restoring by string replacement worked; one failure mode appeared.** In 16 redacted rewrites: 0 invented placeholders, 0 altered, 0 left in the final text. In 3 of 16 the cloud dropped a placeholder (each time `[PERSON_1]`: it removed the "My name is…" sentence), so the applicant's name was missing from the result. Code can detect this exactly (a placeholder sent but not returned) and warn or retry.
6. **Local alone is a respectable baseline.** Nano's own rewrite scored 7.6 with 88% of the draft's facts kept, in about 5 seconds, with nothing sent. Its typical faults were mild embellishment ("spearheaded the project") and slightly generic phrasing.

## Engineering findings from running it
- On the free plan, two of the three billing-free cloud models were unreliable during the run: `gemini-3.8-flash` and `gemini-4-hydrogen` repeatedly returned `[500] This model is currently experiencing high demand`, one call hung for over a minute, and one rate-limit wait occurred. `gemini-3.5-flash-lite` answered all 48 calls, typically in 1 to 2.4 seconds (four slow outliers of 4.5 to 10 s). A cloud step needs a timeout, a retry and a fallback model.
- App Check was not used in this experiment (it is not enforced on the project yet).

## Draft-by-draft comparison (added after review)
The means above sit close to the stated noise level, so here is the count per draft (quality score, 8 drafts):
- G (zero-data guidance) vs L (local alone): higher in 0, tied in 2, lower in 6. G+ vs L: the same.
- R-model vs L: higher in 4, tied in 3, lower in 1.
- R-code vs L: higher in 8. C (full text) vs L: higher in 7, tied in 1.
- R-model vs C: higher in 2, tied in 3, lower in 3.
- The judge is the same cloud model that wrote the R and C texts, so its preference for cloud-written over Nano-written text may be partly self-preference. The G-versus-L comparison does not have that problem (Nano wrote both).
- What the data supports: zero-data guidance never helped; redaction with Nano removed all direct identifiers at no visible quality cost relative to full exposure. "The cloud's rewrite is clearly better than Nano's own" is suggested but not established.

## Caveats
- 8 synthetic drafts, one run each. The judge is the same cloud model family, run once per draft; differences under about one point are noise (R-code scoring above C is an example).
- The drafts were written to contain plantable details; real users' text is messier, and detection on real text will be worse.
- Only one task type (rewriting a paragraph) was tested. Questions across many memory entries, and planning actions, were not.
- The on-device model's context limit was not a constraint at these lengths.

## What this means for the design
- For "rewrite my text": redact with code plus the local model, show the user the exact redacted text, send, restore by code, and check placeholders. This kept quality and removed identifiers. It should be described honestly as "names and identifiers are removed", not "the cloud learns nothing about you".
- For the strict promise "nothing about me leaves the machine": local alone is the only arm that keeps it, and it is good enough to be the default. The zero-data guidance arm adds cost and no quality.
- Because the free plan's terms allow human review and product-improvement use of prompts, and tell developers not to submit personal information, the redacted path should either be off by default on the free plan or the project should move to a billing-enabled plan before real users' text is sent.
