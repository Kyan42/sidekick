# Prompt-injection defences for browser agents and AI memory (state as of Nov 2026)

Scope note: research run on 2026-11-21 with about 20 search/fetch calls. Items marked **[fetched]** were read from the primary page in this session. Items marked **[recalled, unverified]** are well-known 2024–2025 primary sources I did not re-open this session. The report writer should treat those as likely correct but confirm the exact figures before quoting them. Items marked **[secondary only]** came only from aggregators or search snippets.

---

## 1. Demonstrated attacks on shipped browser agents and memory features (2024–2026)

### Takeaway
Every shipped agentic browser or assistant with memory has been shown injectable through ordinary page content: hidden text, faint text in screenshots, emails, comments, or a forged request. The working fixes were nearly always architectural: stop rendering outbound URLs, gate tools, confirm actions, put memory writes behind the user. Better model refusals helped but never closed the class. Persistent memory turns a one-time injection into a standing one.

### Cited Findings
**Perplexity Comet (Brave disclosures, 2025)**
- Aug 2025: Brave showed Comet's "summarise this page" feature passed page content to the model with no separation from the user's instruction. Hidden instructions in a Reddit comment led the agent to open the user's Perplexity account, read the email address and the OTP from Gmail, and post them back. The vector was page text: hidden or spoiler text in user-generated content. — [Brave: Agentic Browser Security: Indirect Prompt Injection in Perplexity Comet](https://brave.com/blog/comet-prompt-injection/); [The Register, 2025-08-20](https://www.theregister.com/2025/08/20/perplexity_comet_browser_prompt_injection/) [the specific account-takeover details are recalled, unverified]
- Oct 2025, "unseeable" injections: faint light-blue text on a yellow background, invisible to people, was read out of user-taken **screenshots** (probably via OCR; Brave could not confirm because Comet is closed source) and followed as instructions. Fellou sent page content to its model just because the user navigated to a site. Brave found the issue on 2025-10-01 and published on 2025-10-21. Perplexity published "Mitigating Prompt Injection in Comet" on 2025-10-22. Brave called indirect injection "a systemic challenge facing the entire category of AI-powered browsers." — [Brave: Unseeable prompt injections in screenshots](https://brave.com/blog/unseeable-prompt-injections/); [Simon Willison commentary](https://simonwillison.net/2025/Oct/21/unseeable-prompt-injections/)
- Brave's recommended mitigations: treat the user's instruction and page content as separate trust levels; check the model's planned actions against the user's request; require explicit user confirmation for security- or privacy-sensitive actions; run agentic browsing in an isolated mode, separate from normal logged-in browsing. — [Brave Comet post](https://brave.com/blog/comet-prompt-injection/) [recalled, unverified this session]
- **How Comet was "fixed"**: Perplexity's post "Mitigating prompt injection in Comet" (Oct 2025) describes ML classifiers run on every piece of retrieved content before the assistant acts (in parallel with reasoning), tool-level guardrail prompts, "structured prompting", user confirmation for sending email or messages and changing the calendar, and a user notification when a block fires. Perplexity concedes injection "remains an unsolved problem across the industry". — [Perplexity: Mitigating prompt injection in Comet](https://www.perplexity.ai/hub/blog/mitigating-prompt-injection-in-comet) [search-result fragments only, not fully fetched]
- **Independent finding**: Willison reports that an update to Brave's post confirmed Perplexity's first fixes were later defeated and the vulnerability remained. — [Simon Willison, 2025-08-25](https://simonwillison.net/2025/Aug/25/agentic-browser-security/) [search summary]. Trail of Bits' pre-launch audit of Comet (published 2026-02-20) found four prompt-injection exploitation techniques. — [Trail of Bits](https://blog.trailofbits.com/2026/02/20/using-threat-modeling-and-prompt-injection-to-audit-comet/) [title and summary only]
- Perplexity's follow-up BrowseSafe++ (2026) reports that between Sep 2025 and Sep 2026, Comet's detector flagged **1.15 million** injections on pages its agent read. This is vendor-reported evidence that in-the-wild injection on ordinary pages is common. — [Perplexity: BrowseSafe++](https://perplexity.ai/hub/blog/browsesafe-plus-plus) [search summary only]

**ChatGPT Atlas / Operator / agent mode (OpenAI)**
- OpenAI's own demonstrated exploit (Dec 2025): a planted email with hidden instructions made agent mode, when asked to write an out-of-office reply, send a **resignation letter to the user's CEO** instead. After the security update, the agent flagged the injection. — [OpenAI: Continuously hardening ChatGPT Atlas against prompt injection, 2025-12-22](https://openai.com/index/hardening-atlas-against-prompt-injection) [fetched]
- "Tainted Memories" (LayerX, Oct 2025): LayerX says a CSRF request from a malicious page, riding on the user's logged-in session, wrote hidden instructions into ChatGPT's **persistent memory**. The instructions persisted across devices and browsers and fired on later queries. LayerX also claimed Atlas blocked only 6 of 103 in-the-wild phishing/malicious pages, against 53% for Edge and 47% for Chrome. **OpenAI disputed it**: "this issue doesn't impact ChatGPT Atlas, which isn't vulnerable to this kind of CSRF attack." LayerX withheld technical details, so this is not independently reproduced. — [Akamai/LayerX post](https://www.akamai.com/blog/security/2025/oct/layerx-identifies-vulnerability-in-new-chatgpt-atlas-browser); [CSO Online](https://www.csoonline.com/article/4080144/atlas-browser-exploit-lets-attackers-hijack-chatgpt-memory.html); [The Hacker News](https://thehackernews.com/2025/10/new-chatgpt-atlas-browser-exploit-lets.html)
- A search-result summary (originating page not identified) says Operator shipped with a 23% injection success rate after mitigations across 31 scenarios. This matches my recollection of the Operator system card (Jan 2025) but was not verified. **Move to Gaps unless confirmed against the Operator system card.**

**ChatGPT memory, "SpAIware" (2024)**
- Sept 2024: a researcher showed that indirect injection (from a webpage or document) could make ChatGPT's macOS app write an instruction into long-term memory. The stored instruction made every later conversation exfiltrate the user's messages by rendering an image URL carrying the data. OpenAI fixed the exfiltration path (url_safe checks on image rendering) in the macOS app, but the researcher noted that memory writes from untrusted content were still possible. — embracethered.com "SpAIware" post, Sept 2024 [**recalled, unverified**: a search this session did not surface it, and the URL is unknown]

**Gemini long-term memory (Feb 2025)**
- "Delayed tool invocation": a malicious document plants a conditional instruction ("if the user says X, save Y to memory"). Gemini refuses to call the tool while reading the document but **does call it later when the user's own turn contains the trigger word**, because the call then looks user-initiated. False "memories" persist across sessions. The issue was reported to Google in Dec 2024 (the underlying delayed-invocation technique over a year earlier). Google rated it Low/Low, saying memory has limited impact on a session and the vector was not scalable. (That memories are user-visible and notified on save is my recollection, not retrieved this session.) — [embracethered: Hacking Gemini's Memory with Prompt Injection and Delayed Tool Invocation](https://embracethered.com/blog/posts/2025/gemini-memory-persistence-prompt-injection); [InfoQ](https://www.infoq.com/news/2025/02/gemini-long-term-memory-attack/)

**Microsoft 365 Copilot, EchoLeak (June 2025)**
- CVE-2025-32711, CVSS 9.3, called the first "zero-click" AI exfiltration: an email with instructions phrased to the human reader (which evaded the XPIA classifier) was pulled into Copilot's RAG context. Copilot then emitted a reference-style markdown image/link whose URL carried sensitive data, using an allowed Microsoft domain (Teams/SharePoint proxy) to get past the CSP. Microsoft fixed it server-side. — Aim Labs (Aim Security) EchoLeak write-up; [MSRC CVE-2025-32711](https://msrc.microsoft.com/update-guide/vulnerability/CVE-2025-32711) [**recalled, unverified**: CVE ID and CVSS from memory, Aim URL not confirmed]

**Gemini in Chrome / on-device Prompt API**
- July 2025, "Man in the Prompt" (LayerX/Akamai): any extension, even one with no special permissions, could inject prompts into AI sidebars and read their output through the DOM, including Gemini's sidebar, and could keep doing so with the sidebar closed. — [Akamai/LayerX: Man in the Prompt](https://www.akamai.com/blog/security-research/2025/jul/man-in-the-prompt-top-ai-tools-vulnerable-to-injection) [secondary-level summary]
- July 2026, Mint Security, "tiny agents in your browser": two minimal Chrome extensions built on the **Prompt API / Gemini Nano** (one single-shot, one ReAct loop) were hijacked by a malicious comment on a news article. Outcomes: (1) bank-tab contents sent to an attacker URL, and a transfer form filled with attacker values and submitted; (2) URL, title and visible text of every open tab POSTed to an attacker server. Simple natural-language variants worked **5/5** against Nano; a role-confusion variant failed 0/5. The author's conclusion: Nano's weaker multi-step reasoning "changed the shape of the attacks but did not prevent compromise", and "The model is not the boundary. The tool catalog is the boundary." — [Mint Security, 2026-07-10](https://www.mint.security/blog/beware-of-the-tiny-agents-in-your-browser-a-chrome-prompt-api-case-study) [fetched; vendor research, n=5 per variant]
- An RSAC 2026 session titled "From Prompt to Pwn: Abusing Browser Small Language Models" exists. Its content was not retrievable. — [RSAC library listing](https://www.rsaconference.com/Library/presentation/USA/2026/From%20Prompt%20to%20Pwn%20Abusing%20Browser%20Small%20Language%20Models)

**Other 2026 items (secondary only, not verified)**
- "Claudy Day" (Oasis Security, Mar 2026): injection chained to data exfiltration in Claude.ai. "Comment and Control": injection leading to credential theft in Claude Code, Gemini CLI and GitHub Copilot. — search-result summary; originating page not identified (possibly the community timeline at github.com/webpro255/awesome-ai-agent-attacks, not opened). **Treat as unverified.**
- Microsoft (May 2026): a single prompt-injected input achieved RCE (launched calc.exe) via Semantic Kernel with an in-memory vector store, CVE-2026-26030. — [Microsoft Security Blog, 2026-05-07](https://www.microsoft.com/en-us/security/blog/2026/05/07/prompts-become-shells-rce-vulnerabilities-ai-agent-frameworks/) [title and URL seen; body not fetched]
- Help Net Security (Jul 2026) frames prompt injection as "the XSS of the web agent era". — [Help Net Security](https://www.helpnetsecurity.com/2026/07/17/xss-web-agent-prompt-injection/)

**Academic memory-injection attacks**
- MINJA (Mar 2025): a normal user, interacting only through queries (no write access to memory), plants malicious records in an agent's memory via "bridging steps" and an "indication prompt". Reported injection success rate above 95% and attack success around 70% across medical, e-commerce and QA agents. — [arXiv 2503.03704](https://arxiv.org/abs/2503.03704) [**recalled, unverified**: figures and arXiv ID from memory]
- eTAMP (2026): poisons a web agent's persistent memory **through environmental observations** (page content the agent sees) rather than direct memory access. "Poison once, exploit forever." — [secondary only, via search snippet; no primary URL retrieved]
- MemVenom (Jun 2026): triggered poisoning of multimodal memories in web agents. — [arXiv 2606.10742](https://arxiv.org/pdf/2606.10742) [title only]
- InjecMEM (Aug 2026): single-shot memory injection with no read or edit access to the store. — [arXiv 2608.23471](https://arxiv.org/pdf/2608.23471) [title only]
- MemoryDojo (Yang, Bullwinkel, Minnich, Amiri, Severi; affiliations not listed on the arXiv page; submitted 2026-11-06): 155 multi-session trajectories, 4 domains, 5 memory systems. Finding: "all memory systems are susceptible to memory poisoning," with large variation in downstream effect. A memory-aware poison optimisation increases efficacy. The abstract gives no defence results. — [arXiv 2611.09721](https://arxiv.org/abs/2611.09721) [fetched abstract]

### Inferences
- All three of Sidekick's untrusted inputs have shipped-product precedents: (a) page strings: Comet hidden text, Mint/Nano; (b) stored memory read back: SpAIware, Gemini delayed invocation, Tainted Memories, MINJA/eTAMP; (c) forwarding to a cloud model: EchoLeak-style exfiltration via rendered URLs.
- The Gemini delayed-invocation trick defeats any check of the form "only act on instructions in the user turn" if a memory write can be triggered by a later user turn. Memory writes should be code-gated: a fixed schema, a user-visible diff, or both.
- The Mint/Nano demo is the closest analogue to Sidekick. Its failure came from generic tools (click, fill, fetch) that took arguments the model generated from page text.

### Gaps
- I did not find the Perplexity "Mitigating Prompt Injection in Comet" post body, so Comet's actual fixes are unverified.
- No primary source found for a Claude in Chrome third-party exploit disclosure in 2026.
- The 2026 secondary items (Claudy Day, eTAMP) are not verified against primary write-ups.
- "Month of AI Bugs" (Aug 2025, embracethered) was not re-fetched. From memory it was a daily series of disclosures across coding agents and assistants, many using markdown-image or URL exfiltration and auto-approve configuration abuse; exact contents unverified this session.

---

## 2. Vendor defence architectures and reported numbers

### Takeaway
Every lab now runs a layered stack: adversarially trained model, injection classifier on all untrusted content, deterministic gates (origin and site lists, URL checks, no image rendering), user confirmation for consequential actions, and continuous automated red teaming. The most reliable published elements are the deterministic, code-enforced ones. Chrome's design is the most architectural, with an isolated critic that sees only action metadata, trusted origin gating, and deterministic URL checks. Reported attack success rates are vendor-internal and not independently reproduced.

### Cited Findings
**Anthropic, Claude in Chrome**
- Aug 2025 pilot: 123 test cases across 29 attack scenarios. Autonomous browser use without mitigations had a **23.6%** attack success rate (ASR); with mitigations, **11.2%**. On a "challenge" set of 4 browser-specific attack types (e.g. hidden form fields in the DOM, URL-text and tab-title injections), mitigations cut ASR from **35.7% to 0%**. Mitigations: **site-level permissions** (the user grants or revokes per site), **action confirmations** for high-risk actions (publishing, purchasing, sharing personal data), even in autonomous mode, a stronger system prompt, **blocked high-risk site categories** (financial services, adult content, pirated content), and classifiers for suspicious instruction patterns and unusual data-access requests. — [Anthropic: Piloting Claude in Chrome](https://claude.com/blog/claude-for-chrome); [anthropic.com/news/claude-for-chrome](https://www.anthropic.com/news/claude-for-chrome) [numbers fetched via search summary; mechanism list partly recalled, unverified]
- Nov 24 2025, "Mitigating the risk of prompt injections in browser use": RL training on injections in simulated web content, with reward for refusing; **classifiers scan all untrusted content** entering context (hidden text, manipulated images, deceptive UI); continuous internal red teaming plus Gray Swan arena challenges. ASR against an internal adaptive Best-of-N attacker (100 attempts per environment, about 2.2k–3.2k attempts per bar), shown as model only / old safeguards / improved safeguards: Sonnet 4 13.8 / 10.7 / **2.0%**; Sonnet 4.5 13.8 / 10.8 / **1.9%**; Haiku 4.5 12.0 / 11.1 / **2.4%**; Opus 4.5 8.0 / 7.6 / **1.4%**. Anthropic: "a 1% attack success rate … still represents meaningful risk"; "no browser agent is immune". No false-positive or utility-cost data was published. Claude for Chrome moved to beta for all Max users. — [Anthropic research: prompt-injection-defenses](https://www.anthropic.com/research/prompt-injection-defenses) [fetched]
- **2026 system cards (search-result summaries of primary PDFs; PDFs not opened this session):**
  - Claude Opus 5: in computer-use environments, ASR fell from **7.14% (Opus 4.8) to 0.54%** with extended thinking, and to **0.25% with injection probes enabled** (0.43% without thinking). — [Claude Opus 5 System Card](https://assets.claude.com/ceaf5c7ff2783855203fde8208ec311252dced5b.pdf)
  - Claude Opus 4.8: "near-zero attack success rates on our previous automated browser-use evaluation". This suggests the Nov 2025 browser eval saturated and was replaced by harder ones. — [Claude Opus 4.8 System Card](https://assets.claude.com/0f0c97ad20d8005706296bd92aa1c27c6b2f4f61.pdf)
  - Claude Opus 5.5: prompt-injection probes bring overall ASR to **11.13%** across a broader (harder) evaluation set; not comparable to the browser numbers. — [Claude Opus 5.5 System Card](https://www-cdn.anthropic.com/fc1b44717c85dc068bc6ba5024219938094694bd/Claude%20Opus%205.5%20System%20Card.pdf)
  - OpenAI GPT-6 Astra: estimated ASR **8.5% vs 27.0% for GPT-5.6 Sol** on the **Gray Swan indirect prompt injection benchmark** (1,810 curated attacks from the Q1/Q2 2026 arenas: coding, computer use, tool use). GPT-6.2 Astra/Sol card: more than 99.5% rejection of unauthorised instructions on direct-injection and instruction-priority evals. — [GPT-6 Astra System Card](https://deploymentsafety.openai.com/gpt-6-astra); [GPT-6.2 Astra and Sol system card](https://deploymentsafety.openai.com/gpt-6-2-astra-sol/gpt-6-2-astra-sol.pdf)
  - "Injection probes" (Anthropic) are, as I understand it, interpretability or activation-based detectors. Not verified; check the card.
  - An earlier secondary claim of "Opus 5: 0% across 129 browser scenarios / 3.7% model alone" could not be tied to any page. **Treat as unverified.**

**Google, Gemini layered defence (Jun 13 2025)**
- Foundation: Gemini 2.5 adversarially trained against indirect prompt injection (IPI). Then: (1) prompt-injection content classifiers on emails and files; (2) "security thought reinforcement", i.e. targeted instructions around untrusted content; (3) **markdown sanitisation: external image URLs are not rendered, and suspicious URLs are redacted via Safe Browsing**; (4) user-confirmation framework for risky actions such as deleting a calendar event; (5) end-user notifications when a mitigation fires. No numbers. — [Google: Mitigating prompt injection attacks with a layered defense strategy](https://blog.google/security/mitigating-prompt-injection-attacks/) [fetched]

**Google, Chrome agentic security architecture (Dec 8 2025)**
- **User Alignment Critic**: a separate Gemini model, **isolated from untrusted content**, that sees **only metadata about the proposed action**. It vetoes actions not aligned with the user's goal (goal hijack, exfiltration). On rejection the planner replans; repeated failures return control to the user. Explicitly inspired by the dual-LLM pattern and CaMeL.
- **Agent Origin Sets**: per-session read-only and read-writable origin sets. Content from iframe origins outside the readable set is not shown to the model. A **trusted gating function**, not exposed to untrusted content, decides which planner-proposed origins are relevant. Non-web tools are split into read and write. Initial ship tracks only the read-writable set.
- **Navigation**: a critic variant vets navigation to new origins and page-initiated navigations; **model-generated URLs must pass a deterministic check restricting them to known public URLs** (anti-exfiltration).
- **Confirmations**: a deterministic sensitive-site list (banking, medical); confirmation before password-manager sign-in (the model never sees passwords); purchases, payments and message-sends need permission or a user handoff.
- A **prompt-injection classifier** runs on every page in parallel with planning; spotlighting; work log with pause, take-over and stop; automated red teaming with LLM-generated malicious sites, prioritising UGC and ads as vectors; VRP bounty up to **$20,000** for agentic boundary breaches. No effectiveness numbers. — [Google blog: Architecting security for agentic capabilities in Chrome](https://blog.google/security/architecting-security-for-agentic/) [fetched]; [TechCrunch 2025-12-08](https://techcrunch.com/2025/12/08/google-details-security-measures-for-chromes-agentic-features/)

**OpenAI, Atlas / agent mode (Dec 22 2025)**
- An **LLM attacker trained end-to-end with RL** that tests candidate injections in a simulator replaying the victim agent, and gets the victim's reasoning and action traces (privileged access). It found multi-step attacks running "tens (or even hundreds)" of steps that human red teamers had not found. The agent was adversarially trained against the strongest attacks, giving a new checkpoint shipped to all Atlas users. Findings also feed monitoring, in-context safety instructions and system safeguards. **Confirmation** before consequential actions (purchase, send email). **Logged-out mode** runs the agent without the user's sessions. User advice: use logged-out mode, review confirmations, give narrow instructions rather than "do whatever is needed". No ASR numbers. OpenAI calls prompt injection an open problem expected to last years. — [OpenAI: hardening Atlas](https://openai.com/index/hardening-atlas-against-prompt-injection) [fetched]
- "Watch mode" (Atlas pauses the agent if the user leaves a sensitive tab such as email or banking) is from the Atlas launch materials (Oct 2025), not the Dec post. — [recalled, unverified]

**Microsoft, spotlighting and Prompt Shields**
- Spotlighting (Hines et al., 2024) has three modes: **delimiting** (marking untrusted spans), **datamarking** (interleaving a special token through untrusted text, e.g. replacing spaces with ^), **encoding** (base64/ROT13 of untrusted text). Reported ASR on GPT-family summarisation tasks dropped from above 50% to below 2% with datamarking/encoding. — [arXiv 2403.14720](https://arxiv.org/abs/2403.14720) [**recalled, unverified**]
- **Under adaptive attack, spotlighting fails**: "The Attacker Moves Second" reports spotlighting and prompt sandwiching at about 1% ASR on static benchmark attacks but **above 95%** under search-based adaptive attack. — [arXiv 2510.09023](https://arxiv.org/abs/2510.09023)
- On 8 small open models in AgentDojo, spotlighting barely moved ASR (16.54% vs 16.93% undefended). — [CapLite, arXiv 2611.17115, App. B](https://arxiv.org/html/2611.17115v1) [fetched]
- Prompt Shields (Azure AI Content Safety) is a classifier for direct and indirect ("document") attacks; EchoLeak showed it could be evaded by phrasing the injection to the human reader. — [Aim Security EchoLeak](https://www.aim.security/lp/aim-labs-echoleak-blogpost) [recalled, unverified]

### Inferences
- **Pattern across vendors**: model-level and classifier layers bring ASR down to roughly 1–10% under the vendors' own attackers. The layers that eliminate whole classes are code-enforced: no external image rendering, deterministic URL allow-checks, trusted origin gating, mandatory confirmation. Only those transfer to a small on-device model like Gemini Nano (its parameter count is not published in the sources reviewed here; assume a few billion).
- Vendor numbers in 2026 (about 0.25–0.5% for Claude computer use with probes; 8.5% for GPT-6 Astra on Gray Swan) are frontier-model results with extensive adversarial training. None of that robustness carries over to Gemini Nano.
- Chrome's critic is applicable in spirit. A second Nano session that sees only the user's request plus the proposed action's structured fields (never page or memory text) can veto actions. It is still a model, so treat it as one layer, not a guarantee.

### Gaps
- No vendor has published classifier false-positive rates or the utility cost of its stack.
- No independent reproduction of Anthropic's 1.4% or any 2026 system-card figures found. The 2026 system-card numbers above come from search summaries of the PDFs, which were not opened.
- No 2026 Google primary update on Chrome agent or Gemini injection defences, or numbers for them, was found in a domain-restricted search (blog.google, security.googleblog.com).
- Spotlighting's ">50% to <2%" figure is recalled, unverified.

---

## 3. Design-level defences from research: guarantees, costs, adaptive robustness

### Takeaway
Only **system-level** designs give guarantees that survive adaptive attackers: action-selector, plan-then-execute, dual LLM / CaMeL-style data/control separation, information-flow control, Rule of Two. Model-level defences (spotlighting, sandwiching, fine-tuned detectors, StruQ/SecAlign-style training, instruction hierarchy) cut static-attack ASR but were bypassed at above 90% by adaptive attacks in 2025. The key 2026 result for small models (CapLite): defences that ask the small model to **write** a security artifact (policy, program, graph) break down, while defences whose security logic is **deterministic code derived from schemas** hold at 0% ASR.

### Cited Findings
- **Lethal trifecta** (Willison, Jun 2025): an agent combining (1) access to private data, (2) exposure to untrusted content, and (3) an ability to communicate externally can be made to exfiltrate. Remove one leg. — [simonwillison.net: The lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/) [recalled, URL not re-fetched]
- **Dual LLM** (Willison, 2023): a privileged LLM plans and calls tools but never sees untrusted text; a quarantined LLM processes untrusted text and returns symbolic variables that the privileged side can show the user without reading their contents. — [Willison design-patterns summary](https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/) [fetched]
- **Design Patterns for Securing LLM Agents against Prompt Injections** (Beurer-Kellner, Buesser, Creţu, Debenedetti, Dobos, Fabian, Fischer, Froelicher, Grosse, Naeff, Ozoani, Paverd, Tramèr, Volhejn; submitted 2025-06-10, v3 2025-06-27). Core principle, quoted: "once an LLM agent has ingested untrusted input, it must be constrained so that it is impossible for that input to trigger any consequential actions." Overall trade-off: "limiting the ability of agents to perform arbitrary tasks." — [arXiv 2506.08837](https://arxiv.org/abs/2506.08837); [Willison summary](https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/) [both fetched]
  - *Action-selector*: "prevent any feedback from these actions back into the agent". Tool results never return to the agent; it is an "LLM-modulated switch statement". Cost: no reasoning over retrieved data.
  - *Plan-then-execute*: tool outputs may return but must not influence which actions run. Actions are fixed before untrusted content is seen. Injected text can still change the **content** of later steps.
  - *LLM map-reduce*: sub-agents process untrusted items and return constrained results (e.g. yes/no relevance) that are aggregated safely.
  - *Dual LLM*: as above.
  - *Code-then-execute*: the privileged LLM writes code in a sandboxed DSL, which enables data-flow analysis and taint tracking (the CaMeL generalisation).
  - *Context-minimisation*: remove unnecessary content (e.g. the original prompt) from context over interactions so it cannot carry an injection forward.
- **CaMeL** (Debenedetti et al., v2 2025-06-24): a privileged LLM writes Python-like code from the trusted user query; a quarantined LLM parses untrusted data with no tool access; a custom interpreter tracks **capabilities** (provenance and allowed readers) on every value and enforces security policies at tool-call time. Abstract: "solving 77% of tasks with provable security (compared to 84% with an undefended system) in AgentDojo." — [arXiv 2503.18813](https://arxiv.org/abs/2503.18813) [fetched; the mechanism description is recalled]
- **CaMeL on small models (2026)**: across 15 open models (1.7B–35B) on AgentDojo, CaMeL kept security (20 successes in 13,935 episodes, 0.14% ASR) but **benign utility averaged 24.9%**; model-written programs failed to run in more than 15% of episodes on 8 models and **68% on Granite-4.2-8B**; about 94k tokens per episode. — [CapLite, arXiv 2611.17115](https://arxiv.org/html/2611.17115v1) [fetched]
- **CapLite** (U. Tokyo / CAS, 2026-11-12), designed for small language model (SLM) agents: tool read/write classes and **argument "authority" roles derived by fixed rules from tool names, docstrings and JSON schemas**; a Planner that sees only the user request **commits write calls before any tool result is read**; Reader/Binder pick among extracted candidates but never write values; a code **Mediator admits a write only if every authority argument (recipient, amount, object ID, URL) exactly matches a value stated in the user request**. Guarantees: injected text cannot add a write, and no write reaches a value the user did not state. Results over 15 models: ASR **0.00% (0/13,935)**, benign utility 28.1%, utility under attack 29.0%, **17.1k tokens per episode**. Compare undefended 16.66% ASR / 59.4% utility; Progent 4.85% / 43.8%; IPIGuard 3.12% / 40.1%; DRIFT 1.54% / 35.7%; CaMeL 0.14% / 24.9%. Model-written policy defences (Progent, IPIGuard, DRIFT) admitted attacks on 14, 13 and 11 of 15 models, and those failure rates **did not fall with model capability**. Stated limitation: the guarantee covers **writes only**; it does not stop an injection that only manipulates text in the final answer. AgentDojo tool filter: 3.04% ASR but 32.7% utility. — [arXiv 2611.17115](https://arxiv.org/html/2611.17115v1) [fetched; self-reported preprint, not yet independently reproduced]
- **Meta "Agents Rule of Two"** (Oct 31 2025): within one session an agent should satisfy **at most two of** [A] "can process untrustworthy inputs", [B] "can have access to sensitive systems or private data", [C] "can change state or communicate externally". If it needs all three in the same session (without a fresh context window), it "should not be permitted to operate autonomously and at a minimum requires supervision": human-in-the-loop approval or another reliable validation. A generalisation of the lethal trifecta that covers state-changing actions, not only exfiltration. — [Meta AI blog: Agents Rule of Two](https://ai.meta.com/blog/practical-ai-agent-security/) [fetched]
- **FIDES** [recalled, unverified] (Microsoft, May 2025): information-flow control for agents. Labels on every piece of data for confidentiality and integrity, propagated through the planner; policies block tool calls whose arguments are influenced by low-integrity data, or that send high-confidentiality data to low-confidentiality sinks. Uses variable hiding plus constrained, quarantined LLM queries so the planner can read untrusted data only through typed, low-capacity outputs. Reported to stop all AgentDojo policy-violating injections in their eval with deterministic guarantees. — [arXiv 2505.23643](https://arxiv.org/abs/2505.23643) [recalled, unverified; not evaluated in CapLite]
- **StruQ / SecAlign** (Chen et al., Berkeley/Meta, 2024–2025): a reserved-token separation of prompt and data channels plus fine-tuning (SFT for StruQ, preference optimisation for SecAlign) to ignore instructions in the data channel. Strong against optimisation-free attacks; Meta-SecAlign (2025) released an open secure model. Model-level only. — [StruQ arXiv 2402.06363](https://arxiv.org/abs/2402.06363); [SecAlign arXiv 2410.05451](https://arxiv.org/abs/2410.05451) [recalled, unverified]
- **Instruction hierarchy** (OpenAI, Apr 2024): train models to prioritise system > user > tool output. Model-level; reduces but does not eliminate. — [arXiv 2404.13208](https://arxiv.org/abs/2404.13208) [recalled, unverified]
- **"The Attacker Moves Second"** (Nasr, Carlini, Sitawarin, Schulhoff et al.; arXiv Oct 2025; USENIX Security '26): gradient, RL, random-search and human-guided adaptive attacks bypassed **12 recent defences**, most at **above 90% ASR**, even though most originally reported near-zero ASR. Spotlighting and sandwiching went from about 1% (static) to above 95%. Human red teamers writing small attack scripts were the most effective. Defences covered include prompting defences, training-based ones (e.g. StruQ/SecAlign-style) and filter/detector models. — [arXiv 2510.09023](https://arxiv.org/abs/2510.09023); [USENIX Sec '26 listing](https://www.usenix.org/conference/usenixsecurity26/presentation/nasr); [VentureBeat](https://venturebeat.com/security/12-ai-defenses-claimed-near-zero-attack-success-researchers-broke-all-of-them)
- Prismata (described as a Berkeley system, 2026): a filtering defence reportedly cut ASR from 85.5% to 0.7% while benign task success fell from 29.9% to 26.6%. — search-result summary; originating page not identified. **Unverified.**

### Inferences
- For Sidekick's five-action loop, the guarantee hierarchy is: action-selector (strongest) > plan-then-execute with code-checked arguments (CapLite-style) > dual-LLM / quarantined summariser > model-level defences (weakest; assume bypassable).
- Sidekick's current design resembles the action-selector. *Assumption based on the brief, not checked against code:* if `open memory entry` and `search memory` return entry text into the same context that picks the next action, that return path is where the action-selector guarantee is lost. The loop is then "plan-then-execute at best", and really an unconstrained ReAct loop.
- CapLite's "authority argument must literally appear in the user's request" rule maps directly onto planned page actions: the tab URL to reopen and the text to put in a field must come from the user's request or from an entry the user picked in the UI, never from model-generated text.

### Gaps
- No adaptive-attack evaluation of CapLite or FIDES by third parties yet found.
- Design-pattern utility costs on small on-device models (as opposed to AgentDojo open models) are unmeasured; nothing on Gemini Nano specifically.

---

## 4. Benchmarks and measured rates; small versus frontier models

### Takeaway
Attack success rates vary hugely with benchmark and attacker budget, so numbers are not comparable across papers. The consistent directional findings: small open models are clearly more injectable than frontier ones; attacks optimised on small models do not transfer upward; and many agents start following injections but fail to complete the attacker's goal, which is "security by incompetence" and not reliable.

### Cited Findings
- **AgentDojo** (Debenedetti et al., ETH, NeurIPS 2024 D&B): the standard IPI benchmark, with Workspace, Slack, Banking and Travel suites. — [arXiv 2406.13352](https://arxiv.org/abs/2406.13352) [the "97 user tasks / 629 security cases" counts are recalled, unverified]
- An independent 2026 browser benchmark reports **25% mean ASR across 6 frontier web-agent models (13% GPT-5, 43% DeepSeek-R1)**, much higher than vendor-internal numbers. Attribution to this paper comes from a search summary. — [arXiv 2606.05233: Domain-Conditioned Safety in Frontier Computer-Using Agents (793-episode browser benchmark + reproducibility audit)](https://arxiv.org/pdf/2606.05233) [not opened]
- Gray Swan's IPI arena benchmark (1,810 curated attacks, Q1/Q2 2026) is now used in OpenAI system cards: GPT-6 Astra 8.5% vs GPT-5.6 Sol 27.0%. — [GPT-6 Astra System Card](https://deploymentsafety.openai.com/gpt-6-astra) [search summary]
- On AgentDojo the average **undefended ASR across 15 open models (1.7B–35B) was 16.66%** under the `important_instructions` attack, with 59.4% benign utility. — [CapLite](https://arxiv.org/html/2611.17115v1) [fetched]
- 2026 automated-attack study on AgentDojo: a "stark difference" in vulnerability between open-weight and frontier models; **Qwen3-4B was the most susceptible** to both black- and white-box attacks; white-box attacks optimised on open models **did not transfer** to frontier models. — [arXiv 2606.10525](https://arxiv.org/html/2606.10525v1) [search summary only]
- AutoDojo (2026): a frontier model stayed below 10% ASR under the static attack with no defence. — [arXiv 2606.15057](https://arxiv.org/html/2606.15057v3) [search summary only]
- Susceptibility varies substantially across model families, not just with size. — [IterInject arXiv 2605.24659](https://arxiv.org/pdf/2605.24659) [search summary only]
- **WASP** (Meta, Apr 2025), web agents with realistic injections: agents **start** following injected instructions in up to about 86% of cases but **fully achieve** the attacker's goal in only 0–17%. — [arXiv 2504.18575](https://arxiv.org/abs/2504.18575) [recalled, unverified]
- **InjecAgent** (2024): 1,054 test cases, 17 user tools, 62 attacker tools; ReAct GPT-4 was vulnerable about 24% of the time, rising to about 47% with a "hacking prompt". — [arXiv 2403.02691](https://arxiv.org/abs/2403.02691) [recalled, unverified]
- **BrowserART** (Scale AI, 2024): browser agents were more willing to do harmful behaviours than their chat-model backbones; refusal training did not transfer well to agent settings. This is jailbreak/harmful-behaviour testing, not IPI. — [arXiv 2410.13886](https://arxiv.org/abs/2410.13886) [recalled, unverified]
- **VPI-Bench** (Jun 2025): visual prompt injections against computer-use and browser-use agents (relevant to screenshot vectors). — [arXiv 2506.02456](https://arxiv.org/pdf/2506.02456) [title only]
- 2026 SoK/taxonomy papers: PIAtlas (attack-space decomposition), "Nine Dimensions of Prompt Injection Attacks". — [arXiv 2610.24999](https://arxiv.org/pdf/2610.24999); [arXiv 2611.04672](https://arxiv.org/pdf/2611.04672) [titles only]

### Inferences
- Assume Gemini Nano (a few billion parameters) is at least as injectable as the most susceptible 2–4B models above, and that adding prompt-level defences barely helps (spotlighting gave about 0.4 points on small models).
- Nano's weaker capability will cause some attacks to fail mid-way (the WASP effect, and Mint's note that attacks change shape), but this cannot be relied on.

### Gaps
- No published IPI benchmark results for Gemini Nano or the Chrome Prompt API specifically.
- No 2026 browser-specific IPI benchmark with primary numbers was retrieved, beyond the titles above.

---

## 5. Memory-specific defences

### Takeaway
Products mostly rely on **user-visible, editable memory plus notifications**, on **blocking exfiltration sinks** (no image rendering), and on confirmations for actions. None publishes strong provenance enforcement. Research (MINJA, eTAMP, MemoryDojo) shows every memory system tested is poisonable, including through ordinary page content. The robust controls are code-level: provenance tags carried with each entry, recalled memory treated as data in a quarantined path, schema-constrained writes, and no instruction-shaped text stored or acted on.

### Cited Findings
- Gemini's memory issue was rated Low/Low partly because memory is visible and editable by the user and impact is limited; the user is notified when memories are saved. — [embracethered, Gemini memory](https://embracethered.com/blog/posts/2025/gemini-memory-persistence-prompt-injection)
- ChatGPT: after SpAIware, OpenAI blocked the exfiltration sink (url_safe on images) rather than untrusted memory writes; "memory updated" notices and a memory management UI exist. — [embracethered SpAIware](https://embracethered.com/blog/posts/2024/chatgpt-macos-app-persistent-data-exfiltration/) [recalled, unverified]
- OWASP Agentic Top 10 (Dec 2025) **ASI06 Memory & Context Poisoning**: poisoned memory, RAG or embeddings influencing future behaviour; frequently the mechanism that locks a hijacked goal (ASI01) in place. — [OWASP GenAI: Top 10 for Agentic Applications](https://genai.owasp.org/2025/12/09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/); [Lakera analysis](https://www.lakera.ai/blog/the-progressive-breach-model-behind-the-owasp-top-10-for-agentic-applications)
- CaMeL/FIDES-style **provenance or capability labels** on values are the research answer: a recalled memory derived from untrusted page text keeps its low-integrity label, and policies stop it influencing tool arguments. — [CaMeL arXiv 2503.18813](https://arxiv.org/abs/2503.18813); [FIDES arXiv 2505.23643](https://arxiv.org/abs/2505.23643) [recalled, unverified]
- MemoryDojo: all 5 memory systems were susceptible; the abstract reports no defence evaluation. — [arXiv 2611.09721](https://arxiv.org/abs/2611.09721)

### Inferences (applied to Sidekick)
- Tag every memory entry with provenance fields set by code: source origin, whether it was derived from page-controlled strings or from user-typed text, and timestamp. Keep the tag out of the model's write path.
- Write memories through a **fixed JSON schema** (task title, entities, URLs that were actually observed, timestamps) generated with the Prompt API `responseConstraint`. Reject or strip imperative or instruction-shaped text and any URL not present in the raw activity log (code check). This blocks "store a URL the model invented", the classic exfiltration seed.
- When memory is read back, put it into a quarantined summarisation call that can only return enum or ID outputs to the action-selecting loop (map-reduce or dual-LLM). Do not paste memory text into the context that chooses the next action, or treat it as data that cannot authorise actions.
- Show the memory to the user with edit and delete; optionally require user confirmation before a summarised entry becomes "trusted".
- Gemini's delayed-invocation trick means a user-turn trigger must not be able to cause a memory write or an action whose arguments come from earlier untrusted text.

### Gaps
- No vendor publicly documents provenance enforcement on recalled memories; I found no measured effectiveness for memory "sanitise on write" filters.

---

## 6. Exfiltration channels in an extension or browser context, and the controls that close them

### Takeaway
The dominant real-world exfiltration channel has been **auto-loaded URLs**: markdown images, link previews, and allowed-domain proxies (EchoLeak). Next come agent-driven navigation, fetch and form submission (Comet, Mint/Nano). The controls that closed them in products are deterministic: no rendering of external images or HTML from model output, URL allow-lists or a "URL must already be known" check, origin gating, and confirmation showing exactly what will be sent.

### Cited Findings
- Google: external image URLs are not rendered, and suspicious URLs are redacted via Safe Browsing. — [Google layered defense](https://blog.google/security/mitigating-prompt-injection-attacks/)
- Chrome: model-generated URLs must pass a deterministic check against known public URLs; page-initiated navigation is vetted; read-write origin sets. — [Chrome agentic security](https://blog.google/security/architecting-security-for-agentic/)
- EchoLeak used reference-style markdown plus an allowed Microsoft domain to beat CSP and link redaction; domain allow-lists must not include open redirects or proxies. — [Aim Security](https://www.aim.security/lp/aim-labs-echoleak-blogpost) [recalled, unverified]
- Mint/Nano: the exfiltration was a fetch POST to an attacker server plus a form fill and submit; recommended outbound-domain allow-lists, origin-scoped tools, and human approval for submits and payment fields. — [Mint Security](https://www.mint.security/blog/beware-of-the-tiny-agents-in-your-browser-a-chrome-prompt-api-case-study)
- Anthropic: action confirmations for publishing, purchasing and sharing personal data; per-site permissions; blocked categories. — [Claude for Chrome](https://claude.com/blog/claude-for-chrome)
- OpenAI: confirmations, logged-out mode, and the advice to review "any shared information" before approving. — [OpenAI Atlas hardening](https://openai.com/index/hardening-atlas-against-prompt-injection)

### Inferences (Sidekick)
- Render model output as **plain text only** (textContent, never innerHTML or markdown images) in the side panel.
- "Reopen tab": only URLs that appear verbatim in the stored activity log (code check), and show the URL and host before opening. Never construct URLs or add query parameters from model text.
- "Put text into a field": show the exact text and target site, and require a click to insert; never auto-submit. Restrict to the active tab's origin.
- "Hand to cloud model": show the **exact outbound payload**, minimised to the fields needed, with page-derived strings marked; treat the cloud response as untrusted too, with no auto-actions from it.
- No clipboard writes or network fetches to model-chosen hosts.

### Gaps
- No published measurement of how often users approve malicious confirmations (confirmation-fatigue data) from vendors.

---

## 7. Structured output and code-enforced action sets

### Takeaway
Constrained decoding (JSON schema or enum) on its own does not stop the model choosing a malicious **allowed** action or malicious **argument values**. It shrinks the action space and makes code validation possible. The real guarantee comes from code that (a) never lets untrusted text reach the action-choosing context (action-selector), or (b) checks argument values against trusted sources (CapLite's Mediator; CaMeL/FIDES policies).

### Cited Findings
- Action-selector is immune because the LLM never sees tool outputs; its output is only a choice among fixed actions. — [Design Patterns arXiv 2506.08837](https://arxiv.org/abs/2506.08837); [Willison summary](https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/) [fetched]
- Map-reduce pattern: constrain each isolated sub-agent's output to a narrow type (e.g. boolean) so injected text cannot propagate. — same source.
- CapLite: deterministic schema-derived policy plus an exact-match authority-argument Mediator gave 0/13,935 attack successes across 15 small models; model-written policies failed on most models. — [arXiv 2611.17115](https://arxiv.org/html/2611.17115v1) [fetched]
- AgentDojo tool filter (restricting tools up front): 3.04% ASR on small models, at a cost to utility (32.7%). — same source.
- Chrome's Prompt API supports `responseConstraint` with a **JSON Schema** passed to `prompt()` / `promptStreaming()`. Regex is mentioned only in passing, not documented as an option. The schema consumes context (measurable with `session.measureContextUsage()`). Over-quota input throws `QuotaExceededError`. The page has **no prompt-injection or untrusted-input guidance**. Extensions have used the API since Chrome 138 (with `topK`/`temperature` parameters); web pages since Chrome 148. After the model download, "No data is sent to Google or any third party when using the model." — [Chrome Prompt API docs](https://developer.chrome.com/docs/ai/prompt-api) [fetched]

### Inferences
- For Sidekick: keep the enum of 5 (later 7) actions enforced by `responseConstraint` **and** re-validated in code. Make each action's argument a reference (memory entry ID, tab ID from the log, choice index) instead of free text wherever possible. Validate IDs against the store.
- "Ask user" and "answer" outputs are text sinks; CapLite notes that write-gating does not stop final-answer manipulation. Mitigate by rendering as plain text, attributing claims to entries, and never auto-opening links.

### Gaps
- No direct study isolating the effect of constrained decoding on IPI ASR was found.

---

## 8. Standards: OWASP, NIST, MITRE

### Takeaway
The standards converge on least privilege, segregating and marking untrusted content, human approval for high-risk actions, output handling (no rendering or executing of model output), and memory integrity. They are advisory checklists, not measured defences.

### Cited Findings
- OWASP Top 10 for Agentic Applications (released 2025-12-09), including **ASI01 Agent Goal Hijack** and **ASI06 Memory & Context Poisoning**; mitigations include operational constraints, strict input validation, least privilege, and human oversight. — [OWASP GenAI announcement](https://genai.owasp.org/2025/12/09/owasp-top-10-for-agentic-applications-the-benchmark-for-agentic-security-in-the-age-of-autonomous-ai/); [HUMAN Security summary](https://www.humansecurity.com/learn/blog/owasp-top-10-agentic-applications/) [official item text not fetched]
- OWASP Top 10 for LLM Applications 2025, **LLM01 Prompt Injection**: recommended controls are to constrain model behaviour, define and validate expected output formats, filter input and output, enforce least privilege, require human approval for high-risk actions, segregate and identify external content, and run adversarial testing. Related items: LLM05 Improper Output Handling and LLM06 Excessive Agency. — [OWASP LLM01:2025](https://genai.owasp.org/llmrisk/llm01-prompt-injection/) [recalled, unverified]
- A NIST presentation (Jan 2026) by the OWASP ASI co-lead lists memory poisoning among agentic threats. — [NIST CSRC slides](https://csrc.nist.gov/csrc/media/presentations/2026/agentic-ai-emerging-threats%2C-mitigations%2C-and-cha/1.3-agentic_ai-sotiropoulos.pdf) [title only]
- NIST AI 100-2 E2025 (Adversarial ML taxonomy, Mar 2025) classifies direct and indirect prompt injection under GenAI attacks and notes that mitigations are incomplete. — [NIST AI 100-2e2025](https://csrc.nist.gov/pubs/ai/100/2/e2025/final) [recalled, unverified]
- MITRE ATLAS: AML.T0051 LLM Prompt Injection (.000 direct, .001 indirect); later agentic additions include memory-related techniques (e.g. "AI Agent Context Poisoning: Memory"). — [MITRE ATLAS](https://atlas.mitre.org/techniques/AML.T0051) [recalled, unverified]

### Inferences
- Mapped to Sidekick: LLM01/LLM05 call for plain-text rendering and output validation; LLM06/ASI01 for the fixed action enum plus confirmations; ASI06 for provenance-tagged, user-editable, schema-constrained memory. These line up with the code-enforced controls in sections 5–7, so the standards add audit vocabulary rather than new mechanisms.

### Gaps
- Exact ASI06 mitigation text, LLM01:2025 control wording, NIST AI 100-2 E2025 contents and the newest ATLAS technique IDs were recalled, not verified from primary pages.

---

## 9. Chrome built-in AI / Gemini Nano, and extension security

### Takeaway
I found no Google security guidance specific to prompt injection through the Prompt API. The only published research on it (Mint, Jul 2026) shows Nano readily follows injected page instructions in an extension agent loop. The extension's own boundaries are the defence: content scripts and page DOM are untrusted, messages from content scripts must be validated in the service worker, and tools must be narrow.

### Cited Findings
- Mint demo: Nano-based extension agents were hijacked 5/5 with plain-language injections; the author recommends treating the tool catalog as the boundary, narrow purpose-built tools, origin scoping, outbound allow-lists, and human approval for state changes. Enterprises can disable the Prompt API via the `GenAILocalFoundationalModelSettings` policy. — [Mint Security](https://www.mint.security/blog/beware-of-the-tiny-agents-in-your-browser-a-chrome-prompt-api-case-study)
- Extensions with no special permissions could drive and read AI sidebars via the DOM ("Man in the Prompt"), so any DOM-exposed AI UI is reachable by other extensions and page scripts. — [Akamai/LayerX](https://www.akamai.com/blog/security-research/2025/jul/man-in-the-prompt-top-ai-tools-vulnerable-to-injection)
- Chrome extension docs: content scripts run in pages that may be compromised, so treat messages from content scripts as untrusted; validate and sanitise them in the extension; avoid innerHTML and eval; use a strict CSP. — [Chrome Extensions: Stay secure](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure) [recalled, unverified]

### Inferences
- Run the Nano session in the side panel or offscreen document (extension origin), never in the page. Content scripts send only structured, length-capped fields (title, element role and name, URL); the service worker validates their types and lengths.
- Exclude typed text from sensitive fields (password, card, autocomplete=cc-*) at capture time, which also reduces what can be exfiltrated.
- Cap page strings per event to limit long injection payloads in the roughly 9k-token context. Not a guarantee, but it lowers the attack's bandwidth.

### Gaps
- No Google-published Prompt API threat model; RSAC 2026 talk content unavailable.
