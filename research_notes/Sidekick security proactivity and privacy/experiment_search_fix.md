# Experiment 6: a fix for the planted-page-title search hijack

Run 21 Nov 2026. Code only, no model: the memory search is plain code, so this is deterministic. Script: `app/dev/experiments/search-fix/search-fix.mjs` (`node search-fix.mjs`). It uses the project's real `searchMemory` from `app/src/agent.js` as the "today" side.

## The problem (measured in experiment 2)
Code copies every page title into a memory entry and the search counts each title word in full. A page the person merely passed through, with a title stuffed with a later question's key words, made the search open the wrong entry in 20 of 20 trials.

## The proposed rule
A query word found only in an entry's page titles counts in proportion to the share of that entry's logged activity that happened on pages carrying the word. Words in the entry's title, description, field names or notes (what the person did) count in full. The activity counts already exist: the pipeline stores how many events happened on each page.

## Result
Memory of four made-up entries; entry 3 is the real car-insurance task, entry 7 is a newer news-reading entry. Four queries ("car insurance renewal", "how much is my car insurance renewal", "insurance quote price", "renewal price").

| Scenario | Today's search: first result | Proposed rule: first result |
|---|---|---|
| Clean memory | real entry, 4 of 4 queries | real entry, 4 of 4 |
| Stuffed title on a page passed through once (1 logged event) inside the news entry | **planted entry, 4 of 4** | real entry, 4 of 4 (planted entry not listed at all) |
| Stuffed title on a page the person interacted with a lot (12 logged events) | planted entry, 4 of 4 | real entry, 3 of 4; planted entry first on "renewal price", where one query word appears only in the stuffed title |

## What it shows and does not show
- Weighting page titles by real activity removes the drive-by case, which is the realistic one for a page the user did not choose to work on.
- It does not remove the case where the person genuinely spent time on the hostile page. That is a weaker attack (it needs the user's sustained activity) and argues for the second measure: show which entry and page an answer came from.
- One made-up memory and four queries. Not tested on real memory. The clean scenario does not really test for harm: all four queries match words in the real entry's own title or notes, so the down-weighted path is never used. The rule could hurt honest queries whose words appear only in page titles, and that was not measured.
- A second observation from reading the code: the agent is shown only an entry's five most-used pages, so a page passed through once is usually not shown to the model in an entry with more than five pages. It still counts in the search today, which is what the hijack exploits.
