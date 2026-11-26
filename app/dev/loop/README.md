# Scripted test loop

Plays a fixed browsing session on made-up sites with the real extension loaded, then scores capture and filing. The actions never vary, so a change in the numbers comes from a change in the code.

```bash
node app/dev/loop/run.mjs                    # scenario "first", headless, about a minute
node app/dev/loop/run.mjs --headed           # watch it
node app/dev/loop/run.mjs --note="email body capture"   # saved with the figures in out/history.jsonl
```

- `sites.mjs`: the made-up pages, served at real-looking addresses (the inbox at mail.google.com) by Playwright's request routing. Every other request is aborted.
- `scenarios/first.mjs`: tasks, steps, the lines each step should produce, and planted secrets. Header comment says which known failures it reproduces.
- `run.mjs`: builds the extension into `out/ext` (no cloud config), drives Chromium, reads the stored events, applies the time warp (`gap` and `wait` add pretend time), files with the live pipeline and the fake model, labels each event by the latest step on its tab, and reports.

Output (in `out/`, not committed): `day-<name>.json` and `labels-day-<name>.json` (readable by `node app/dev/evals/scoreboard.mjs --data=app/dev/loop/out`), `<name>/report.html` (each step's actions, the lines it produced and where they were filed), `<name>/run.mp4` (screenshots after every action), `history.jsonl` (figures per run; each run prints the change since the last one).

No real model: read the "rules, no" and "rules, oracle" rows. For real-model scores, run the day file through `app/dev/evals/run.html` in your own Chrome.
