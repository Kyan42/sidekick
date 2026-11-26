# How leading builders design proactive AI assistants (as of Nov 2026)

Scope note: research done 2026-11-21 with about 30 search/fetch calls. Primary sources were read for Cursor Tab RL, GitHub Copilot NES, VS Code "configurable eagerness", OpenAI Pulse, Proactive Agent (Lu et al.), Need Help? (Chen et al.), TGL "Do Proactive Agents Need an LLM to Decide When to Act?", and Coco "Deep Personalization". Everything else comes from search snippets or secondary coverage and is labelled that way. Not researched (gaps): Limitless/Rewind, Littlebird, Highlight, Screenpipe pipes, Granola, Notion/Slack digests, Jules/CC, Manus, Perplexity Comet background tasks, Meta, Project Astra.

## 1. Shipped products: how each works under the hood

### Takeaway
The one proactive pattern with published mechanisms and numbers is inline code edit prediction (Cursor Tab, GitHub Copilot NES). In both, the "should I show anything?" decision has been folded into the model and trained against accept/reject signals, and each new release shows *fewer* suggestions with *higher* acceptance. Consumer "life" assistants (Pulse, Magic Cue, Gemini Proactive Assistance, Poke) publish surfaces and data sources but not their trigger logic. Pulse avoids the timing problem altogether by batching work overnight into a finite daily set of cards.

### Cited Findings
**Cursor Tab (primary source)**
- Tab runs on every user action and shows a prediction only when it has "sufficient confidence". Cursor dropped the separate filter and trains the Tab model itself with on-policy policy gradients, so it learns when to stay silent. — [Cursor blog: Improving Cursor Tab with online RL](https://cursor.com/blog/tab-rl)
- Illustrative reward: accepted +0.75, rejected −0.25, no suggestion 0. That means a suggestion is worth showing when P(accept) > 0.25. The production reward also counts suggestion size and jumps to other locations. Cursor says it does not model accept rate explicitly; the policy "targets a particular accept rate". — [Cursor blog](https://cursor.com/blog/tab-rl)
- Volume is over 400M requests/day. A new checkpoint is rolled out and its data collected every 1.5–2 hours. — [Cursor blog](https://cursor.com/blog/tab-rl)
- Result (Sept 2025): 21% fewer suggestions and a 28% higher accept rate. — [Cursor blog](https://cursor.com/blog/tab-rl); [Cursor on X](https://x.com/cursor_ai/status/1966264815175049526)
- Prior art cited by Cursor: a 2022 reverse-engineering of GitHub Copilot found a logistic-regression "contextual filter score" with 11 features, and completions scoring below 15% were not shown. This is a cheap classifier gating an expensive generator. — [Cursor blog](https://cursor.com/blog/tab-rl)

**GitHub Copilot Next Edit Suggestions (primary source)**
- Metrics are shown rate, acceptance rate and hide rate. A/B results against production:
  - April 2025: shown +17.9%, accept +10.0%, hide −17.5%
  - May 2025 ("fewer suggestions, less eagerness"): shown −18.8%, accept +23.2%, hide −20.0%
  - November 2025: shown −24.5%, accept +26.5%, hide −25.6%
  - About 30 candidate models over the summer failed to beat May's model.
  — [GitHub blog: Evolving Copilot NES](https://github.blog/ai-and-ml/github-copilot/evolving-github-copilots-next-edit-suggestions-through-custom-model-training/)
- How it decides when to act:
  - Training adds more "no-edit" samples so the model learns when *not* to act.
  - Suggestion thresholds are tuned so it intervenes only when likely to help.
  - Adaptive aggressiveness, based on whether suggestions are accepted, dismissed or ignored, is "being explored".
  — [GitHub blog](https://github.blog/ai-and-ml/github-copilot/evolving-github-copilots-next-edit-suggestions-through-custom-model-training/)
- Data lessons:
  - PR diffs made the model overly cautious.
  - Real editing sessions from volunteers (intermediate edits, timing, abandoned changes) worked.
  - A small curated set beat a larger one.
  - RL uses a large reasoning-model grader whose criteria cover correctness *and* how easy the diff is to read in the UI.
  — [GitHub blog](https://github.blog/ai-and-ml/github-copilot/evolving-github-copilots-next-edit-suggestions-through-custom-model-training/)
- Configurable eagerness (Oct 2026). Users pick Low, Medium or High, which the model learns through a control tag.
  - Low vs Medium: 29% lower dismissal rate, 28% shorter suggestions.
  - High vs Medium: 40% more accepted and retained characters, 40% more suggestions shown; dismissal *rate* not significantly changed.
  - An offline "bad suggestions avoided" check sits at about 89% for the production baseline. High eagerness dropped it to about 66% before reward-hacking mitigations.
  — [VS Code blog: Configurable Eagerness](https://code.visualstudio.com/blogs/2026/10/27/configurable-eagerness)
- Later work splits "where" from "what": a dedicated location model predicts where the next edit should happen, and NES then generates it. — [VS Code blog: long-distance NES](https://code.visualstudio.com/blogs/2026/02/26/long-distance-nes) (search snippet only)

**OpenAI ChatGPT Pulse (primary source)**
- Launched 25 Sept 2025 as a preview for Pro users on mobile. Expansion to Plus, then everyone, was planned. Current rollout status as of Nov 2026 was not confirmed in this research. — [OpenAI: Introducing ChatGPT Pulse](https://openai.com/index/introducing-chatgpt-pulse/)
- Mechanism:
  - It researches asynchronously each night from memory, chat history and direct feedback.
  - Gmail and Google Calendar connectors are optional and off by default.
  - Results arrive in the morning as topical visual cards you can scan or expand.
  - Topics pass safety checks.
  — [OpenAI](https://openai.com/index/introducing-chatgpt-pulse/)
- Feedback and control:
  - Thumbs up/down, with a feedback history you can view and delete.
  - A "Curate" button to request topics.
  - A preview of tomorrow's planned topics.
  - Cards are only available that day unless saved or followed up. Secondary sources say cards expire after 24h.
  — [OpenAI](https://openai.com/index/introducing-chatgpt-pulse/); [The Neuron](https://www.theneuron.ai/explainer-articles/chatgpt-pulse-makes-ai-your-personal-research-assistant-while-you-sleep)
- Design rationale: a deliberately finite, once-daily experience "rather than an endless feed", so users can get back to their lives. OpenAI admits it can miss, for example by offering tips for a project already finished. — [OpenAI](https://openai.com/index/introducing-chatgpt-pulse/)

**Google Pixel Magic Cue (secondary sources)**
- Announced with Pixel 10 in Aug 2025. Google says Tensor G5 and the latest Gemini Nano run it on the phone "with your permission". It reads Gmail, Calendar, Messages, Screenshots and Photos (some sources add Keep and Contacts). It needs no wake word and responds to what is on screen at that moment. — [CNN](https://www.cnn.com/2025/08/20/tech/google-pixel-10-ai-features-magic-cue); [Android Police](https://www.androidpolice.com/pixel-10-ai-that-remembers/)
- The canonical example: a friend texts asking when your flight lands, and Magic Cue pulls the itinerary and offers to insert it into the reply. Output appears as a floating overlay or chip inside the current app. — [DeepLearning.AI The Batch](https://www.deeplearning.ai/the-batch/inside-magic-cue-googles-new-ai-assistant-for-pixel-10)
- One source says some processing uses Private AI Compute in the cloud, which contradicts the "fully on-device" framing. — [GadgetBond](https://gadgetbond.com/google-magic-cue-contextual-ai-suggestions-explained/)
- Reports say it is being renamed or folded into "Proactive Assistance". — [Gadget Hacks](https://android.gadgethacks.com/news/pixel-10-magic-cue-new-name-and-googles-ai-rebrand-explained/); [PhoneArena](https://www.phonearena.com/news/new-name-coming-for-pixel-11-feature_id181790)
- An experimental Magic Cue appeared in Chrome (restaurant recommendations), according to a hands-on report. — [Android Police](https://www.androidpolice.com/chrome-magic-cue-restaurant-recommendations/) (headline/snippet only)

**Gemini "Proactive Assistance" (APK teardown, Apr 2026, not shipped at the time)**
- Signals are on-screen content, notifications and allowed apps (Contacts and Messages at first). Google states processing happens on-device in an encrypted environment and is not used for training or human review. Controls are one on/off switch plus "Connected apps". — [Android Authority](https://www.androidauthority.com/google-gemini-proactive-assistance-3661314/)
- Google says Personal Intelligence ("proactive and context-aware assistance") is coming to Chrome "in the coming months". No confirmed ship date was found. — [Google blog: Chrome reimagined with AI](https://blog.google/products-and-platforms/products/chrome/chrome-reimagined-with-ai/)

**Microsoft Click to Do (primary support pages)**
- Click to Do is user-invoked: you select something on screen and pick an action. Text actions (Summarize, Rewrite) run on Phi Silica, an on-device small language model on the NPU (now also on GPU on non-Copilot+ PCs). A cloud check is used for prompt/response safety. — [Microsoft Support: Click to Do](https://support.microsoft.com/windows/click-to-do-do-more-with-what-s-on-your-screen-6848b7d5-7fb0-4c43-b08a-443d6d3f5955); [Phi Silica transparency note](https://learn.microsoft.com/lb-lu/windows/ai/apis/phi-silica-transparency-note)
- Locally generated "suggested prompts" under the Click to Do box are claimed only by a forum write-up and are unconfirmed. — [WindowsForum](https://windowsforum.com/windows-news.4/windows-11-click-to-do-upgrades-to-copilot-powered-micro-workflow.385841/)

**Apple Siri Suggestions (primary privacy pages)**
- On-device learning of app and device usage, plus information that apps "donate". Anything sent to Apple carries a 15-minute rotating random identifier. Personalisation syncs end-to-end encrypted. Users can stop individual apps from contributing. — [Apple: Siri, Dictation & Privacy](https://apple.com/legal/privacy/data/en/ask-siri-dictation); [Apple: Safari Search & Privacy](https://support.apple.com/en-in/HT210698)

**Poke (The Interaction Company; secondary sources)**
- iMessage/SMS agent. An "interaction agent" orchestrator hands work to "execution agents", and it monitors connected accounts in the background to send proactive alerts. Raised $15M from General Catalyst. A 2026 review says it is now part of Cognition. — [getaibook](https://getaibook.com/news/control-complex-ai-agents-via-imessage-and-sms-with-poke); [TFN](https://techfundingnews.com/poke-launches-15m-seed-imessage-ai-assistant/); [AI Agent Index](https://theaiagentindex.com/agents/poke)

**Dia (The Browser Company, acquired by Atlassian for about $610M)**
- Skills are user-created and built-in shortcuts. Memory learns preferences and tab history. Atlassian pitches a "personal work memory" that links apps, tabs and tasks and can produce status reports. No public mechanism for proactive triggering was found. — [MacRumors](https://www.macrumors.com/2025/10/09/ai-browser-dia-launches-publicly-on-mac/); [Atlassian](https://www.atlassian.com/blog/announcements/atlassian-acquires-the-browser-company); [Computerworld](https://www.computerworld.com/article/4053130/atlassian-exec-details-the-610m-browser-company-acquisition.html)

### Inferences
- *Inference:* Two architectures dominate.
  - (a) **Batch digest** (Pulse; probably Poke-style alerts): an expensive model runs off-peak and the output is a finite card list. This sidesteps interruption cost.
  - (b) **Contextual inline chip** (Magic Cue, Copilot/Cursor): a trigger fires on a concrete moment (a reply box is open, an edit just happened) and offers one insertable artifact.
  The extension's "resume form / repeated copy-paste / comparison like last week" ideas map to (b). A "since last week" recap maps to (a).
- *Inference:* Magic Cue's example triggers all share one shape: an input field is focused, and a stored fact matches the entity in the conversation. Its offer is "insert this data". That is very close to "prefill the unfinished form".

### Gaps
- Magic Cue's actual trigger logic, confidence thresholds, rate limits and acceptance numbers are not publicly documented.
- Pulse card counts, acceptance numbers and current availability were not found.
- No public mechanism was found for Copilot Vision, Copilot Actions, Edge Copilot Mode, Perplexity Comet, Limitless (reportedly acquired by Meta in late 2025; not verified here), Screenpipe, Granola, Highlight, Littlebird, Jules, Manus or Project Astra proactive mode.
- No Clippy post-mortem with data was found. Horvitz's Lumiere page says Office "committed to a character-based assistant", while the research prototypes used Bayesian control of "speculative assistance" with UI designed to minimise disruption — [Horvitz: Lumiere](https://www.erichorvitz.com/lum.htm). The common belief that Clippy shipped without the full Bayesian model is not verified here.

## 2. Research literature

### Takeaway
Horvitz's 1999 expected-utility framing (act, ask, or wait, set by thresholds on the probability of the user's goal) is still the formal backbone. Recent work makes it trainable:
- Proactive Agent / ProactiveBench (2024) trains small models on event streams.
- Chen et al. (CHI 2025) gives concrete timing rules and shows that higher frequency kills user preference even when productivity holds.
- A 2026 preprint shows a ~1M-parameter graph model gates "when to act" better and 10–800× faster than LLM gates.
- Interruption research (Iqbal & Bailey) shows deferring to task breakpoints cuts frustration.

### Cited Findings
**Horvitz, Principles of Mixed-Initiative User Interfaces (CHI 1999)**
- Act autonomously only when the expected value of acting exceeds inaction. With a dialog option there are two probability thresholds that split the space into wait / ask (dialog) / act. Agents should model user attention and weigh deferring action to a less distracting time. The Lookout testbed had manual, alerting (an icon mark showing "I would have acted") and autonomous modes. — [Microsoft Research](https://www.microsoft.com/en-us/research/publication/principles-mixed-initiative/); [Horvitz CHI99 PDF](https://www.erichorvitz.com/chi99horvitz.pdf); [UW–Madison CS639 lecture](https://wisc-hci.github.io/cs639-s26/lectures/w09-1-proactivity-timing.pdf) (secondary; equations garbled in extraction)

**Lumiere / Office Assistant**
- Lumiere used Bayesian user models to infer goals from user actions. Its prototypes became the basis for components of the Office 97 Assistant. — [MSR: Lumiere](https://www.microsoft.com/en-us/research/publication/lumiere-project-bayesian-user-modeling-inferring-goals-needs-software-users/); [arXiv 1301.7385](https://arxiv.org/pdf/1301.7385)

**Proactive Agent / ProactiveBench (Lu et al., 2024; ICLR 2025)**
- Events are collected with an ActivityWatch-based monitor (keyboard/mouse, web pages, dev tools). Raw data is merged into segments, and an LLM turns them into natural-language events. For each event the agent outputs either a predicted task or silence, with the stated goal of maximising acceptance rate. — [arXiv 2410.12361](https://arxiv.org/html/2410.12361v1)
- Data is synthetic, built with a GPT-4o "environment gym" over coding, writing and daily-life scenarios: 6,790 training events (136 scenarios), 233 test events. — [arXiv 2410.12361](https://arxiv.org/html/2410.12361v1)
- Reward model: LLaMA-3.1-8B fine-tuned on 1,760 human accept/reject annotations. It reaches F1 91.8%, precision 90.3%, accuracy 91.7%, and is used to simulate the user. — [arXiv](https://arxiv.org/html/2410.12361v1); [GitHub thunlp/ProactiveAgent](https://github.com/thunlp/ProactiveAgent)
- F1 results:
  - Fine-tuning lifts LLaMA-3.1-8B from 44.78% to 61.74%, and Qwen2-7B from 60.74% to 66.47%.
  - Baselines: GPT-4o 64.6%, Claude-3.5-Sonnet 62.0%.
  - Allowing up to 3 candidate tasks raises F1 (GPT-4o-mini 78.8%).
  - Models still have a "relatively high ratio of false alarms".
  — [arXiv](https://arxiv.org/html/2410.12361v1)

**Need Help? Designing Proactive AI Assistants for Programming (Chen et al., CHI 2025)**
- Timing rules in the main condition:
  - Never while the user is typing in chat or interacting.
  - Idle: a suggestion after 5s of inactivity, at most one per 20s; it is dropped if the user resumes before it appears.
  - Debugging: immediately after a run produces an error.
  - A manual "suggest" button is always available.
  — [arXiv 2410.04596](https://arxiv.org/html/2410.04596v2)
- Results:
  - Proactive variants raised tests passed by 12–18%.
  - Preference over the chat-only baseline: Suggest 90%, Suggest+Preview 80%, "Persistent" (5s gap, 5 suggestions) only 47%, a significant drop. Participants called it "distracting" and "annoying".
  — [arXiv](https://arxiv.org/html/2410.04596v2); [MSR page](https://www.microsoft.com/en-us/research/publication/need-help-designing-proactive-ai-assistants-for-programming/)
- Of 75 suggestion interactions, 69 were accepts. Most accepted: brainstorming and latent-bug debugging (18 each). Least accepted: code explanation and documentation pointers (1 each). "Efficiency/modularity" accounted for 5 of the 6 rejects. Users accepted *actionable* suggestions, not informational ones. — [arXiv](https://arxiv.org/html/2410.04596v2)
- Representation: suggestions were one-sentence collapsed summaries in the existing chat panel, expandable on demand. — [arXiv](https://arxiv.org/html/2410.04596v2)

**Interruption timing**
- Delivering notifications at task breakpoints reduces frustration and reaction time compared with immediate delivery. Breakpoints can be detected without task knowledge. The cost depends on breakpoint granularity, with coarse breakpoints being cheapest. — [Iqbal & Bailey, Oasis (TOCHI)](https://www.microsoft.com/en-us/research/?p=161181); [ACM DL](https://mijn.bsl.nl/doi/10.1145/1357054.1357070); [Iqbal dissertation](https://ideals.illinois.edu/items/83111)
- Annoyance at the best interruption moment was 56% lower than at the worst. — [Adamczyk & Bailey, CHI 2004](https://hci.rwth-aachen.de/materials/conferences/CHI2004/1p271.pdf)

**2025–2026 benchmarks and systems**
- ContextAgent (2025): proactive agent driven by wearable sensory context. ContextAgentBench has 1,000 samples, 9 scenarios and 20 tools; the agent is up to 8.5% more accurate on proactive predictions. — [arXiv 2505.14668](https://arxiv.org/abs/2505.14668)
- PROBE (2025): agents must find unspecified bottlenecks in workplace data and resolve them. Frontier models (GPT-5, Claude Opus 4.1) reach only about 40% end-to-end. — [arXiv 2510.19771](https://arxiv.org/html/2510.19771v1); [GitHub](https://github.com/fastino-ai/PROBE_benchmark)
- ProAgentBench (2026): real-world screen data; the agent decides whether assistance is needed now. Per the search snippet, longer context helps tell help-needed moments apart. — [arXiv 2602.04482](https://arxiv.org/pdf/2602.04482) (full text not extracted)
- Other 2026 benchmarks found but not read: ProEvent ([arXiv 2607.17701](https://arxiv.org/html/2607.17701)), ProactBench ([arXiv 2605.09228](https://arxiv.org/html/2605.09228)), HALO human-grounded granular evaluation ([arXiv 2610.39086](https://arxiv.org/pdf/2610.39086)), Anticipate and Learn on idle-time compute ([arXiv 2605.25971](https://arxiv.org/pdf/2605.25971)).

**"Do Proactive Agents Need an LLM to Decide When to Act?" (TGL, preprint 2026)**
- Design:
  - A deterministic rule-based extractor builds a graph of events and entities (files, apps, URLs, queries, plus type nodes).
  - A 3-layer graph attention model (1.16M trainable parameters plus a frozen 109M BGE embedder) has a trigger head (fires at p ≥ 0.5) and a routing head that picks up to 20 relevant entities.
  - A frozen LLM then phrases the suggestion.
  — [arXiv 2605.30152](https://arxiv.org/html/2605.30152)
- Accuracy:
  - Trigger AUC 0.738, against 0.668 for the best LLM gate (Qwen3-0.6B) and 0.644 for Qwen3-8B.
  - Mean F1 gain across 14 backbones is +16.7. Qwen3-8B goes from 15% precision at 99% recall to 57% precision at 97% recall.
  - It beats published fine-tuned proactive models (72.1 vs 66.5 F1).
  — [arXiv](https://arxiv.org/html/2605.30152)
- Cost on an M3 Pro laptop:
  - TGL: 13.99 ms per event, about 220 MiB.
  - Qwen3-0.6B gate: 162 ms, about 1.5 GB.
  - Qwen3-8B gate: 1,157 ms.
  - Generative 0.6B proactive model: about 12 s per event.
  — [arXiv](https://arxiv.org/html/2605.30152)

**Coco, "Deep Personalization: Continuous Context Observation for Local Proactive Agents" (preprint Nov 2026)**
- Design:
  - A local Observer Agent (Qwen3.5-9B and others) reads screenshots and outputs observation, intent, rationale and a binary `need_support`.
  - An Execution Agent, possibly in the cloud, produces the help using a memory graph of observations plus synthesized user propositions.
  — [arXiv 2611.13457](https://arxiv.org/html/2611.13457v1)
- Efficiency tricks:
  - Change-aware frame dropping (RGB MSE threshold) raised the KV-cache hit rate from 26.7% to 45.2%.
  - Light adaptation runs after 1 minute idle; full personalization runs in longer idle periods and can be preempted.
  — [arXiv](https://arxiv.org/html/2611.13457v1)
- Results:
  - Vanilla prompting macro-F1 is 0.12–0.19; adapted observers (LoRA or prompt evolution) reach 0.35–0.48.
  - In a 1-week, 10-person study, an F1 proxy rose from 0.199 to 0.515. The proxy counts thumbs-up as true positives, thumbs-down or dismiss as false positives, and explicit requests during silence as false negatives.
  — [arXiv](https://arxiv.org/html/2611.13457v1)

### Inferences
- *Inference:* Out of the box, even 8B models are poor at *when*: precision of 15% at near-total recall means they fire on almost everything. A small model like Gemini Nano should not be the trigger. It should phrase the offer and perhaps veto it, which matches the extension's plan and the TGL result.
- *Inference:* The Chen et al. rules (never during active input; idle ≥5s; ≥20s between suggestions; fire immediately on error-like events) transfer directly to browser events. For the browser, an "error" could be form validation failures or repeated back-navigation.

### Gaps
- No real-user, large-scale acceptance numbers were found for non-code proactive assistants in the literature. Most benchmarks use simulated users or reward models.
- HALO, ProEvent and ProactBench contents were not extracted.

## 3. Trigger design (rules, schedules, cheap gate then expensive generator, thresholds, rate limits)

### Takeaway
Production systems use either (a) a cheap gate (logistic regression or a tiny model) in front of a generator with a fixed probability cut-off (Copilot 2022: skip below 15%), or (b) the gate folded into the generator by RL with an implied accept-probability threshold (Cursor: show when P(accept) > 25%). Research shows a tiny structured model (graph or classifier over events and entities) beats LLM gating on both accuracy and latency. Rate limits are in the tens of seconds for in-flow help (Chen: one per 20s) and once a day for digests (Pulse).

### Cited Findings
- Copilot 2022: an 11-feature logistic regression "contextual filter" hid suggestions scoring below 15%. — [Cursor blog](https://cursor.com/blog/tab-rl)
- Cursor: the threshold comes from the reward ratio. With +0.75/−0.25 the break-even is P(accept) = 0.25. — [Cursor blog](https://cursor.com/blog/tab-rl)
- NES: "no-edit" training samples, tuned thresholds, user-selectable eagerness, and adaptive aggressiveness from accept/dismiss/ignore signals (in progress). — [GitHub blog](https://github.blog/ai-and-ml/github-copilot/evolving-github-copilots-next-edit-suggestions-through-custom-model-training/); [VS Code blog](https://code.visualstudio.com/blogs/2026/10/27/configurable-eagerness)
- TGL: rule-based event and entity graph, then a 1M-parameter trigger head at p ≥ 0.5, then an LLM for wording. — [arXiv 2605.30152](https://arxiv.org/html/2605.30152)
- Coco: a local observer emits a binary need_support, with no numeric thresholds or cooldowns published. Feedback adapts it through LoRA or prompt evolution, including "retrospective detection of repeated work or stuckness". — [arXiv 2611.13457](https://arxiv.org/html/2611.13457v1)
- Chen et al.: idle 5s, one per 20s, drop on resumed activity, fire on error. Persistent mode (5s gap) hurt preference. — [arXiv 2410.04596](https://arxiv.org/html/2410.04596v2)
- Pulse: a nightly scheduled batch job plus user-initiated "Curate" topics. — [OpenAI](https://openai.com/index/introducing-chatgpt-pulse/)
- Horvitz: two thresholds on goal probability split wait / ask / act, and acting can be deferred to lower-attention moments. — [Horvitz CHI99](https://www.erichorvitz.com/chi99horvitz.pdf)

### Inferences
- *Inference, suggested pipeline for the extension:*
  1. Deterministic detectors over the event log produce candidates, each with a feature vector. Examples:
     - Return to a URL with a partially filled form whose last edit was more than N hours ago.
     - The same clipboard source domain to the same target field pattern three or more times in M minutes.
     - The current tab set overlaps a past task's entities (Jaccard above a threshold) and that task was a week ago.
  2. A cheap scorer (logistic regression or hand-weighted) uses features such as detector type, repetition count, time since last offer, past accept rate for that detector, and whether the user is in active input. Show only if expected utility is above a threshold, for example score ≥ 0.25–0.5, starting conservative.
  3. Timing gate: wait for a breakpoint (tab switch, idle ≥ 3–5s, page load complete), never mid-typing, and keep at most one offer visible.
  4. Gemini Nano writes a one-line offer from a template plus memory snippets, and may veto if it cannot ground the offer.
  5. Rate limits: global cooldown (for example ≥ 2–5 min between offers, a cap of N per day), per-detector cooldown after dismissal (exponential backoff), and "don't suggest this again" as a permanent per-detector or per-site block.
- *Inference:* Use dismiss / ignore / accept counts per detector as an online bandit-style threshold adjustment. This is the hand-rolled version of NES's "adaptive aggressiveness" and Cursor's accept-rate targeting.

### Gaps
- No vendor publishes exact cooldown or daily caps for consumer proactive features (Magic Cue, Gemini, Copilot).

## 4. What to offer: taxonomy and acceptance by category

### Takeaway
Concrete, actionable, insertable help (complete this, fix this, insert this data, do the repetitive step) is accepted far more than informational help (explanations, documentation pointers, "you could refactor"). Every flagship example (Magic Cue inserting flight info, Tab or NES predicting the next edit) is a one-click insert of something the system already knows.

### Cited Findings
- Chen et al.: brainstorming and latent-bug fixes were accepted most (18 each), code explanation and docs pointers least (1 each), and efficiency or refactor suggestions drew 5 of 6 rejects. Accepted suggestions were actionable ones. — [arXiv 2410.04596](https://arxiv.org/html/2410.04596v2)
- Proactive Agent paper: false alarms are often help that is "unnecessary or too abstract". — [arXiv 2410.12361](https://arxiv.org/html/2410.12361v1)
- Magic Cue's category is surfacing personal data at the moment of need, with an insert-into-reply action. — [The Batch](https://www.deeplearning.ai/the-batch/inside-magic-cue-googles-new-ai-assistant-for-pixel-10)
- Pulse's category is daily research or briefings on ongoing interests, with a known failure of suggesting tips for an already-finished project (a stale-memory problem). — [OpenAI](https://openai.com/index/introducing-chatgpt-pulse/)
- Gemini Proactive Assistance categories per the teardown: reminders, contextual actions, quick insights. — [Android Authority](https://www.androidauthority.com/google-gemini-proactive-assistance-3661314/)

### Inferences
- *Inference, ranking for the extension's three ideas:*
  1. Resume or prefill the unfinished form: concrete and insertable, the closest to Magic Cue. Likely highest acceptance.
  2. Automate the repeated copy-paste: actionable, but needs reliable execution; offer "do the rest for these N rows" only after three or more repetitions.
  3. "Compare like last week": informational unless it offers a concrete artifact, such as reopening last week's tabs or a side-by-side table.
- *Inference:* Before showing an offer, check that the task is not already done (Pulse's stale-project failure). Mark tasks complete in memory, for example form submitted, and suppress offers on them.

### Gaps
- No cross-product data comparing acceptance by category (resume vs remind vs summarise) for consumer assistants was found.

## 5. UX: where the offer appears, intrusiveness, dismissal, autonomy

### Takeaway
Successful patterns are low-footprint and in place: ghost text or inline diffs in code, an in-app chip or overlay for Magic Cue, collapsed one-line items in an existing side panel (Chen), and a finite daily card set (Pulse). Every shipped consumer feature here is "offer, user clicks", with easy feedback (thumbs, hide) and an opt-in master toggle. Exposing frequency control (eagerness) lets power users choose more without raising dismissal rates.

### Cited Findings
- Chen: one-sentence collapsed summaries inside the existing chat panel, expandable, taking no extra screen space. Users asked for opt-in and adjustable frequency. — [arXiv 2410.04596](https://arxiv.org/html/2410.04596v2)
- Magic Cue: a floating overlay or suggestion inside the current app, one tap to insert. — [The Batch](https://www.deeplearning.ai/the-batch/inside-magic-cue-googles-new-ai-assistant-for-pixel-10)
- Pulse: cards, thumbs up/down, deletable feedback history, Curate, a preview of tomorrow's topics, ephemeral unless saved, off by default (Pro preview). — [OpenAI](https://openai.com/index/introducing-chatgpt-pulse/)
- NES metrics treat "hide" as an explicit negative signal; Low/Medium/High eagerness is user-selectable. — [GitHub blog](https://github.blog/ai-and-ml/github-copilot/evolving-github-copilots-next-edit-suggestions-through-custom-model-training/); [VS Code blog](https://code.visualstudio.com/blogs/2026/10/27/configurable-eagerness)
- Horvitz/Lookout "alerting mode": a subtle icon mark that the agent *would* have acted, which the user can click. A very low-intrusion intermediate level. — [UW–Madison lecture summarising Horvitz](https://wisc-hci.github.io/cs639-s26/lectures/w09-1-proactivity-timing.pdf)
- Gemini Proactive Assistance: a single on/off switch plus per-app data-source toggles. — [Android Authority](https://www.androidauthority.com/google-gemini-proactive-assistance-3661314/)

### Inferences
- *Inference:* For a Chrome extension, use two intensity levels.
  - Ambient: a badge dot on the extension icon or a small side-panel card when the panel is closed, like Lookout's alerting mode.
  - In-panel: one card with an accept button, a "not now" button and a "don't suggest this" menu when the panel is open.
  Avoid OS notifications or injected page overlays except for the form-prefill case, where an inline chip next to the form (Magic Cue style) is the natural home.

### Gaps
- No published comparison of chip vs side panel vs notification acceptance for consumer assistants was found.

## 6. Evaluation: how teams measure proactivity quality

### Takeaway
Industry uses shown rate, acceptance rate and hide/dismiss rate together, plus retained output (accepted and retained characters), all in online A/B tests. Research uses precision, recall, F1 and false-alarm rate against human or simulated accept labels, plus AUC for trigger ranking. Fewer shown suggestions with higher acceptance is treated as a win, not a loss.

### Cited Findings
- NES: shown / accept / hide rates in A/B tests (see section 1), plus an offline "bad suggestions avoided" score (about 89% baseline). — [GitHub blog](https://github.blog/ai-and-ml/github-copilot/evolving-github-copilots-next-edit-suggestions-through-custom-model-training/); [VS Code blog](https://code.visualstudio.com/blogs/2026/10/27/configurable-eagerness)
- Cursor: accept rate and suggestion volume; reward includes suggestion size. — [Cursor blog](https://cursor.com/blog/tab-rl)
- ProactiveBench: precision, recall, accuracy, F1 and false-alarm rate; silence counts as correct when no help was needed. — [arXiv 2410.12361](https://arxiv.org/html/2410.12361v1)
- TGL: trigger AUC split into must-fire / can-skip / must-skip, plus latency and memory. — [arXiv 2605.30152](https://arxiv.org/html/2605.30152)
- Coco field proxy: thumbs-up = TP, thumbs-down or dismiss = FP, explicit request while silent = FN (FN likely underestimated). — [arXiv 2611.13457](https://arxiv.org/html/2611.13457v1)
- Chen: task completion (+12–18%), preference, expansions, copies, manual requests. — [arXiv 2410.04596](https://arxiv.org/html/2410.04596v2)

### Inferences
- *Inference:* Instrument locally, keeping metrics on-device: per detector, count offers shown, accepted, dismissed, "never again", ignored (timed out) and manual requests. Use the Coco proxy (accept = TP, dismiss = FP, manual ask while silent = FN) as the hackathon evaluation, and report acceptance rate per detector.

### Gaps
- No public absolute acceptance rates were found (only relative changes) for Cursor or Copilot, nor any figures for Magic Cue or Pulse.

## 7. Failure modes, trust, creepiness, "why am I seeing this"

### Takeaway
Documented failures are over-firing (Clippy-style annoyance, Chen's Persistent condition at 47% preference), abstract or unneeded help (ProactiveBench false alarms), and stale memory (Pulse suggesting help on finished projects). Trust mechanisms in shipped products are opt-in toggles, per-source data controls, on-device processing claims, and visible or deletable feedback history. Proactive agents that read external content also face a new attack: indirect prompt injection by content providers.

### Cited Findings
- More frequent suggestions led to lower preference despite productivity gains. — [arXiv 2410.04596](https://arxiv.org/html/2410.04596v2)
- Pulse "can miss the mark" (tips for a finished project). Gmail and Calendar are off by default; feedback history can be deleted. — [OpenAI](https://openai.com/index/introducing-chatgpt-pulse/)
- Magic Cue: Google says some results may be inaccurate, and suggestions don't sync across devices. One source disputes "fully on-device". — [Android Police](https://www.androidpolice.com/what-is-magic-cue-on-the-pixel-10/); [GadgetBond](https://gadgetbond.com/google-magic-cue-contextual-ai-suggestions-explained/)
- Coco: the local observer keeps raw screen data on-device, but the cloud execution agent may receive retrieved context, so risk is "reduced rather than eliminated". The authors list inspect, edit and reset of learned context as needed controls. — [arXiv 2611.13457](https://arxiv.org/html/2611.13457v1)
- Provider-side indirect prompt injection against proactive agents is studied as a distinct threat (title only; not read). — [arXiv 2610.05266](https://arxiv.org/pdf/2610.05266)
- Apple: rotating 15-minute identifiers and per-app opt-out of data donation. — [Apple](https://support.apple.com/en-in/HT210698)

### Inferences
- *Inference:* Every offer card should carry a one-line "because you…" (for example "because you left this form 2 days ago at step 3") derived from the detector, not from the LLM, so the explanation is truthful. Link it to the memory entry so the user can delete it.
- *Inference:* Page text that reaches Gemini Nano should be treated as untrusted. Offers should be built from templates around detector facts, so a malicious page cannot make the assistant offer an arbitrary action.

### Gaps
- No quantitative "creepiness" survey data was found specific to proactive assistants using observed activity.

## 8. Proactive assistants on Chrome built-in AI / on-device small models: latency and constraints

### Takeaway
On-device proactive systems keep the always-on part tiny and cheap (rules or a ~1M-parameter model at about 14 ms per event) and call the LM only after a trigger. Even a 0.6B generative model takes seconds per event on a laptop. Chrome's Gemini Nano has real cold-start and storage constraints, so sessions should be pre-warmed and called sparingly. No published proactive assistant built specifically on Chrome's Prompt API was found.

### Cited Findings
- Laptop latency per event: graph gate 14 ms, Qwen3-0.6B gate 162 ms, Qwen3-8B gate 1.16 s, generative 0.6B proactive model about 12 s. — [arXiv 2605.30152](https://arxiv.org/html/2605.30152)
- Coco runs a 9B observer on an RTX 5090 or DGX Spark, uses change-aware frame dropping, defers heavy adaptation to idle time, and flags energy cost of always-on sensing as open. — [arXiv 2611.13457](https://arxiv.org/html/2611.13457v1)
- Chrome Prompt API requirements:
  - At least 22 GB free on the profile volume; the model is removed below 10 GB.
  - Desktop only (Windows, macOS, Linux, Chromebook Plus); no Android or iOS.
  - CPU inference rolled out in Chrome 140.
  - Pre-warm sessions to avoid cold start; put system instructions at session creation, not in the first prompt.
  - Extensions can set topK and temperature.
  — [Chrome Prompt API docs](https://developer.chrome.com/docs/ai/prompt-api); [Gemini Nano CPU support](https://developer.chrome.com/blog/gemini-nano-cpu-support.md.txt); [Chrome language model guide](https://developer.chrome.com/docs/modern-web-guidance/guides/built-in-ai/language-model)
  - One search summary said availability is "from Chrome 148". This conflicts with the Prompt API shipping to extensions earlier (around Chrome 138, from prior knowledge, not verified here). Treat the version number as unverified.
- Sub-second time-to-first-token across varied edge hardware is a "major engineering challenge" per Google's LiteRT-LM team. — [Google Developers Blog](https://developers.googleblog.com/en/on-device-genai-in-chrome-chromebook-plus-and-pixel-watch-with-litert-lm/)
- Magic Cue and Phi Silica show the vendor pattern: on-device small language model for proactive or selection-based help, sometimes with cloud safety or compute fallback. — [CNN](https://www.cnn.com/2025/08/20/tech/google-pixel-10-ai-features-magic-cue); [Microsoft Support](https://support.microsoft.com/windows/click-to-do-do-more-with-what-s-on-your-screen-6848b7d5-7fb0-4c43-b08a-443d6d3f5955)

### Inferences
- *Inference:* Never call Nano per event. Run detectors and scoring in plain JS on the event stream, call Nano only for candidates that pass the gate, and precompute the offer text while waiting for a breakpoint, so the card appears instantly when the timing gate opens. Keep one pre-warmed session with system instructions, and clone it per offer.
- *Inference:* Precompute heavy summaries (the "last week" comparison) in idle periods, like Coco's idle-time adaptation and Pulse's overnight batch, not at trigger time.

### Gaps
- Measured Gemini Nano tokens/sec, time-to-first-token and battery cost in Chrome were not found in official docs.
- No open-source or published proactive extension built on Chrome built-in AI was found.
