# Experiment 5: questions that span many memory entries

Run 21 Nov 2026 in the project owner's Chrome. First-hand measurement. On-device model: Gemini Nano. Cloud model: `gemini-3.5-flash-lite` on the free plan. **Made-up memory only**; nothing of the owner's was sent. Harness: `app/dev/experiments/recap/`. Raw results: `experiments/recap.json`.

## Setup
- A made-up week of 11 memory entries (a return, two unfinished applications and one submitted, a laptop comparison, a bill payment, flights, insurance, homework, an expense claim, a dentist booking). 6 finished, 5 unfinished. 10 planted personal details across them (names, an email, reference and account numbers, a student number).
- Three questions: "Which tasks did I leave unfinished this week?", "What did I get done this week?", "How many applications did I work on this week, and which of them did I submit?"
- A labelling step, run once per entry on the local model: status (finished / unfinished / no outcome) plus one sentence written without names, numbers or codes. The entry titles plus these labels form a "digest".
- Four ways of answering: **L1** local model with all 11 full entry cards in one prompt; **L2** local model with the digest; **S** cloud model with the digest (it never sees the cards); **C** cloud model with the full cards.
- Scoring in code: which entries an answer names, against the correct set. "Exact" means it named exactly the right entries. Local arms 3 trials per question, cloud arms 2.

## Results
- **Labelling: 11 of 11 entries labelled correctly**, about 1 second each. None of the 11 one-line summaries contained any of the 10 planted details.
- **What was sent:** the digest was 1,442 characters and contained 0 of the 10 planted details; the full cards were 3,473 characters and contained all 10. The digest does contain the task titles (for example "Internship application at Brightwell Robotics").

| Question | L1 local, full cards | L2 local, digest | S cloud, digest | C cloud, full cards |
|---|---|---|---|---|
| Unfinished tasks (5 correct) | exact 0 of 3; named nearly everything (precision 0.69, recall 1.00) | exact 0 of 3 (precision 0.92, recall 0.60; it named entries 3, 7 and 11 every time and missed 2 and 9 every time) | **exact 2 of 2** | exact 2 of 2 |
| Finished tasks (6 correct) | exact 0 of 3 (precision 0.70, recall 0.94) | exact 1 of 3 (precision 1.00, recall 0.89) | **exact 2 of 2** | exact 2 of 2 |
| Applications (3 correct; count 3) | exact 0 of 3; count right 3 of 3 but listed the homework as an application | exact 0 of 3; count right 0 of 3 | exact 1 of 2; count right 1 of 2 | exact 1 of 2; count right 1 of 2 |

- Because every label was correct, **filtering by label in plain code gives the exact answer to the first two questions with no model call at question time and nothing sent**. (This follows from the labels; it was not run as a separate arm.)
- Answer times: local 0.8 to 1.8 seconds, cloud about 1 second.

## What it shows
1. The local model is reliable at judging one entry at a time and unreliable at reasoning over many entries at once. Given all 11 cards it listed almost everything regardless of the question; given the digest it dropped correct entries.
2. For cross-entry questions the split that worked is: local model labels each entry once (this can happen when a task goes quiet, not at question time), code answers what it can by filtering on the label, and anything needing real aggregation goes to the cloud as the digest only.
3. From the digest, the cloud matched its own performance on full cards for the two set questions, while receiving none of the planted personal details and less than half the text.
4. The digest is not zero exposure: it reveals task titles and a one-line status for each. That is a much smaller disclosure than entry cards (no page titles, field names, typed values, names or numbers), but "nothing about you leaves" is still only true of the code-filter path.
5. The "applications" question was hard for everything, including the cloud with full cards. Counting by category needs a category label on each entry, which the labelling step could add.

## Corrections after review
- Two of the local-digest answers to the first question were given as entry numbers, which the keyword scoring counted as naming nothing. The table above shows the rescored figures (the first automatic score was precision 0.33, recall 0.20). The conclusion is unchanged: 0 exact answers in 3.
- The 11-of-11 labelling result is easier than the real case. These made-up notes state outcomes outright ("not submitted", "saw the confirmation"), and the label prompt keys on such words. Real notes written by the note-writing step say what was done, not always how it ended. Each entry was labelled once. The label-then-filter design depends on this step, so it needs testing on real notes.
- The one-line summaries were kept free of personal details only by a prompt instruction (0 of 10 leaked in one run). That is best-effort. Before sending a digest, run the code value checks over it and show it to the user.
- Digest titles are written by the model, and the task-naming step adopted planted page titles in 6 of 10 trials in experiment 2, so a title can carry text a page chose.

## Caveats
- One made-up memory of 11 entries, three questions, 2 to 3 trials each. Keyword scoring; an answer that reasonably lists only the submitted application is scored as missing the other two.
- Real memory entries are messier than these, and titles written by the model may themselves contain personal details.
- On the free plan, even the digest counts as content the terms say not to send if it contains personal information.
