# Private local-to-cloud delegation: letting a strong cloud LLM help without seeing personal data (state as of Nov 2026)

Scope note: research done 2026-11-21. Labels used throughout:
- **STRUCTURAL**: the cloud never receives X by construction, assuming the code is correct.
- **BEST-EFFORT**: X is probably removed, depending on a detector or rewriter's recall.
- **TRUST-BASED**: X is sent, and protection depends on the provider's contract or hardware attestation.

Items marked "(snippet-only)" were seen only in search-result summaries, not read in full, and need checking before anyone relies on the numbers.

---

## 1. Redact-then-restore (pseudonymisation)

### Takeaway
Redact-then-restore is **BEST-EFFORT**. Leakage is bounded by detector recall. On real chatbot text, small local models miss a lot: Rescriber's Llama3-8B had 0.63 recall against 0.88 for GPT-4o, and Presidio had 0.68. Gemini Nano is much smaller than Llama3-8B, so expect worse. Even perfect redaction of direct identifiers leaves quasi-identifiers and context that strong LLMs can use to infer attributes. Realistic surrogates appear to keep output quality better than bracket placeholders, but that evidence comes from thin 2026 preprints.

### Cited Findings
- **Rescriber (CHI 2025)** is a Chrome extension that detects personal information in prompts to LLM chatbots. Users choose items to replace with placeholders such as [NAME1] or to "abstract" (an LLM rewrite that generalises the item). Placeholders are mapped back to the originals in the reply. — [arXiv 2410.11876 (HTML v3)](https://arxiv.org/html/2410.11876v3); [Chrome Web Store listing (vendor text)](https://chromewebstore.google.com/detail/rescriber/oglddlncokahjddccgjnnpdlgdbijcbl?hl=en)
- Rescriber detection on 240 Ai4Privacy samples, with two authors' consensus as ground truth:
  - Rescriber-GPT-4o: precision 0.94, recall 0.88.
  - Rescriber-Llama3-8B (4-bit, run through Ollama): precision 0.94, recall 0.63.
  - Presidio baseline: precision 0.69, recall 0.68.
  
  — [arXiv 2410.11876](https://arxiv.org/html/2410.11876v3)
- Rescriber latency on an M2 with 24 GB: GPT-4o mean 1.41 s; Llama3-8B full detection mean 3.40 s (2.01 s to first streamed result); Presidio 0.73 s. Llama3-8B needed input chunking because small models "forget instructions in long prompts." It skipped GPT-4o's same-entity clustering step for speed, flagged items outside the taxonomy (weak instruction-following), and gave results that varied between runs. — [arXiv 2410.11876](https://arxiv.org/html/2410.11876v3)
- Rescriber user study (N=12): 84% of attempts (49 of 58) produced a satisfactory response. GPT-4o removed 8.0 items per example and Llama3-8B removed 4.1. Subjective ratings did not differ significantly between the two (p > 0.12). Participants said missed detections undermined trust. — [arXiv 2410.11876](https://arxiv.org/html/2410.11876v3)
- **Follow-up, "Operationalizing Data Minimization for Privacy-Preserving LLM Prompting" (ICLR 2026)**: a tree search finds the least-revealing prompt that still gets a useful answer, tested with 9 LLMs on ShareGPT, WildChat, CaseHOLD and MedQA.
  - Larger models tolerate far more minimisation: 85.7% redaction for GPT-5 versus 19.3% for Qwen2.5-0.5B.
  - LLMs asked to predict the minimal disclosure "show a bias toward abstraction that leads to oversharing."
  
  — [arXiv 2510.03662](https://arxiv.org/abs/2510.03662v1); [ICLR 2026 poster](https://iclr.cc/virtual/2026/poster/10007115)
- **Microsoft Presidio**: the docs now live at presidio.dataprivacystack.org under "Data Privacy Stack", with a linked "Project transition update" page that was not read.
  - Anonymizer operators: replace (default inserts `<ENTITY_TYPE>`), redact, mask, hash (salted SHA-256/512), encrypt, custom (lambda), keep, plus an optional `surrogate_ahds` operator.
  - Only **encrypt** is documented as reversible, via the DeanonymizeEngine's decrypt operator with the same key.
  - "Presidio does not store or maintain stateful sessions," so the app must keep its own mapping (vault).
  
  — [Presidio anonymizer docs](https://presidio.dataprivacystack.org/anonymizer/)
- **LLM Guard Anonymize/Deanonymize**:
  - A `Vault` stores the originals. The Deanonymize output scanner restores them.
  - `use_faker` substitutes fabricated values instead of placeholders such as `[REDACTED_CUSTOM_1]`.
  - Detection builds on Presidio Analyzer plus BERT-NER models (dslim/bert-base-NER by default; AI4Privacy fine-tunes of DistilBERT and DeBERTa-v3).
  - "Current entity detection functionality is English-specific."
  - The published benchmarks cover latency only, with no precision or recall.
  
  — [LLM Guard Anonymize docs](https://protectai.github.io/llm-guard/input_scanners/anonymize/)
- **Hide-and-Seek (HaS, 2023)**: a local "Hide" model anonymises the prompt and a local "Seek" model restores details in the cloud output, using the cloud output, the anonymised text and the original as inputs. It comes in a generative variant and a label-based (NER) variant. Reportedly the label-based variant protects privacy better and the generative one keeps slightly more utility. The full text was not read, so no numbers. — [arXiv 2309.03057](https://arxiv.org/abs/2309.03057)
- **Inference attacks after redaction ("Beyond Memorization", ICLR 2024)**: on real Reddit profiles, current LLMs infer personal attributes (location, income, sex and so on) at up to 85% top-1 and 95% top-3 accuracy, at about 100× lower cost and 240× less time than humans. "Common mitigations, i.e., text anonymization and model alignment, are currently ineffective." The abstract does not name the model behind the top figure. — [arXiv 2310.07298](https://arxiv.org/abs/2310.07298)
- **"Language Models are Advanced Anonymizers" (ICLR 2025)**: adversarial anonymisation, in which one LLM tries to infer attributes and another rewrites to block the inference, iterated over several rounds. Tested on 13 LLMs, it beats commercial anonymizers on both utility and privacy, and modest local models also beat commercial tools. A 50-person human study preferred the LLM-anonymised texts. — [ICLR 2025 proceedings](https://proceedings.iclr.cc/paper_files/paper/2025/hash/f478b2e8ad9ff0756bf5b79fb31c330f-Abstract-Conference.html); [arXiv 2402.13846](https://arxiv.org/abs/2402.13846v2)
- **Placeholders vs realistic surrogates (snippet-only)**: SurrogateShield (single-author 2026 preprint) reports, over 1,123 queries:
  - BERTScore retention of 94.85% with surrogates versus 81.59% with placeholder redaction.
  - In a 100-query adversarial test, value recovery of 0% under surrogates versus 1.53% under placeholders.
  
  The utility metric is BERTScore only, not end-task quality. — [arXiv 2606.29567](https://arxiv.org/abs/2606.29567)
- Additional placeholder-vs-surrogate evidence (snippet-only): a PrivateNLP 2025 paper reports that Llama 3.3 70B did best with simple masking while GPT-4o benefited from contextual cues. — [PrivateNLP 2025](https://preview.aclanthology.org/moar-dois/2025.privatenlp-main.3.pdf)
- **Browser extensions for ChatGPT**: Rescriber, Offsend, Grepture Browse, Synonymis, ZeroReveal and others offer local placeholder redaction, some with restore. Grepture has an optional cloud proxy mode for detection. All "100% local" claims are vendor self-reports. — [Chrome Web Store: Rescriber](https://chromewebstore.google.com/detail/oglddlncokahjddccgjnnpdlgdbijcbl); [Offsend (Firefox)](https://addons.mozilla.org/firefox/addon/offsend/); [Grepture Browse](https://chromewebstore.google.com/detail/mlminjjehbfemobcdkmaddceohojanha)

### Inferences
- For this extension, the restore step is simple and deterministic: keep a placeholder-to-value map in `chrome.storage.local` and substitute on return. The detection step is the weak point. Nano (roughly 2 to 3B class) will likely recall below Llama3-8B's 0.63. A practical design layers deterministic detectors first (regex for emails, phones, URLs and IDs; a known list of the user's own names, employer and addresses taken from memory; DOM field names), then Nano for free-text entities, then a user review step.
- Memory entries are structured (page titles, field names, notes the extension itself wrote). So unlike free chat text, the extension can redact by schema: drop or tokenize whole fields such as URL, title and form value. This makes much of the redaction close to structural rather than detection-based.
- Rewriting an application answer with surrogates is risky. The cloud may write content that depends on the surrogate (for example, facts about a fake company). Category-labelled placeholders such as [COMPANY_1] are safer to restore, at some cost in fluency.

### Gaps
- ProSan, PP-TS, and LangChain's reversible anonymiser were not fetched, so no verified details.
- Commercial products (Private AI, Protecto, Nightfall, Lakera) were not checked. No independent recall benchmarks were found.
- No measured recall for Gemini Nano as a PII detector was found.
- No independent large-scale PII-detector benchmark on real conversational text was fetched beyond Rescriber's n=240.
- Presidio and LLM Guard are Python. No first-party JavaScript or browser port was verified.

---

## 2. Privacy-conscious delegation, where the local model rewrites the request (PAPILLON and follow-ups)

### Takeaway
PAPILLON is **BEST-EFFORT**. With an 8B local model it keeps quality on 85.5% of queries while leaking 7.5% of PII units. At Nano-like scale (1 to 3B) quality falls to about 58–61 and leakage rises to about 25–39%. 2026 follow-ups add k-anonymity and contextual-integrity objectives but report no clear leakage improvement at small scale.

### Cited Findings
- **PAPILLON (NAACL 2025)**:
  1. A local "Prompt Creator" writes a privacy-preserving prompt q′.
  2. Only q′ goes to the cloud model.
  3. A local "Information Aggregator" combines the cloud response with the original query.
  
  Prompts are optimised with DSPy. Leakage is the share of PII units that appear in q′. — [arXiv 2410.17127 HTML v3](https://arxiv.org/html/2410.17127v3); [ACL Anthology](https://aclanthology.org/2025.naacl-long.173.pdf)
- **PUPA benchmark**: 901 WildChat turns that contain PII.
  - PUPA-TNB (237 turns, used for evaluation): 16% job, visa or application; 47% financial or corporate; 30% quoted emails; about 3.0 PII units per query.
  - PUPA-New (664 turns, used for optimisation).
  
  — [arXiv 2410.17127](https://arxiv.org/html/2410.17127v3)
- **Results on PUPA-TNB** (quality / leakage, after optimisation; the cloud model is GPT-4o-mini):

  | Local model | Quality | Leakage | Note |
  |---|---|---|---|
  | Llama-3.2-1B | 58.0 | 39.3 | Leakage *rose* from 27.8 after optimisation |
  | Llama-3.2-3B | 60.9 | 24.9 | |
  | Llama-3-8B | 79.3 | 21.2 | |
  | Llama-3.1-8B | 85.5 | 7.5 | Headline result |
  | Mistral-7B | 77.6 | 11.9 | |
  | Mistral-Small 22B | 85.3 | 27.4 | |

  Baselines:
  - Cloud model on redacted queries: quality 77.2, leakage 0.
  - Cloud model on raw queries: quality 88.2, leakage 100.
  - Local only (Llama-3.1-8B): 71.8 in one table and 81.5 in another. This mismatch was reported by the fetch summary and is unverified.
  
  — [arXiv 2410.17127](https://arxiv.org/html/2410.17127v3)
- The paper notes that generated prompts sometimes add content not in the original query. — [arXiv 2410.17127](https://arxiv.org/html/2410.17127v3)
- **"Beyond Direct Identifiers" (2026 preprint, snippet-only)**: adds k-anonymity to privacy-conscious delegation. It reports the best balance for Llama-3.2-3B after optimisation on PUPA-SD, and says "smaller models struggle to jointly optimize quality and privacy." — [arXiv 2608.09140](https://arxiv.org/html/2608.09140)
- **"Need to Know" (June 2026)**: contextual-integrity-guided reinforcement-learning query rewriter that forwards only the spans the task needs. Uses DelegateCI-Bench (3,167 samples). Claims "up to +10.1 average utility over on-device baselines." The abstract gives no leakage numbers. — [arXiv 2606.04067](https://arxiv.org/abs/2606.04067)
- **PRISM (AAAI-26)**: an edge gate scores entity sensitivity and chooses cloud, edge or collaborative mode. The collaborative mode applies two-layer local DP, the cloud returns a "sketch", and the local model refines it. — [arXiv 2511.22788](https://arxiv.org/html/2511.22788v1)

### Inferences
- I could not verify whether PAPILLON's redaction baseline (quality 77.2, leakage 0) used oracle or ground-truth PII annotations. If it did, it is an upper bound, not something achievable with a weak detector.
- Nano is roughly the 1–3B class, where PAPILLON gets about 60 quality with 25–39% leakage. A Nano-only rewriter is therefore unlikely to give a strong guarantee. It is more useful as one layer, after schema-based field stripping, than as the main protection.

### Gaps
- No public PAPILLON-style results for Gemini Nano.
- PrivacyPAD (an RL delegation method) was found by name only.
- Peer-review status of the 2026 preprints is unknown.

---

## 3. Local-executor / cloud-planner protocols (Minions, Secure Minions, cloud plans and edge executes)

### Takeaway
Minions and MinionS are **cost-reduction** protocols, not privacy protocols. The authors say "we do not address privacy concerns," and in MinionS the cloud receives local excerpts and answers. The variant that is **STRUCTURAL** has the cloud see only the task description and return a program, rubric or plan that runs locally. 2026 work (PlanTwin; "Should SLMs be in the Driver's Seat?") measures meaningful gains from that pattern.

### Cited Findings
- **Minion** (naive chat; only the local model reads the full context): 30.4× lower remote cost, 87% of frontier-model performance. **MinionS** (the cloud decomposes the task into subtasks over chunks and the local model runs them in parallel): 5.7× lower cost on average, 97.9% of remote-only performance. — [arXiv 2502.15964](https://arxiv.org/abs/2502.15964)
- **What the cloud sees in MinionS**:
  1. The query plus a decomposition prompt. It writes Python that runs locally.
  2. Then the local outputs that pass an abstain filter: answers plus supporting citations in JSON.
  
  The paper states "we do not address privacy concerns." — [arXiv 2502.15964 HTML](https://arxiv.org/html/2502.15964)
- **MinionS models**: the main local models are Llama-3.2-3B, Llama-3.1-8B and Qwen2.5-3B; the cloud model is GPT-4o.
  - 8B local model: 97.9% of performance at 18.0% of the cost.
  - 3B local model: 93.4% at 16.6% of the cost.
  
  — [arXiv 2502.15964 HTML](https://arxiv.org/html/2502.15964)
- **Secure Minions** (Hazy Research, May 2025): ephemeral key exchange with an H100 running in Confidential Computing mode, plus attestation, so messages are decrypted only inside the GPU enclave.
  - It is a "research prototype", not audited.
  - It ran on Azure ND H100 v5, so it still requires trust in Azure's closed-source VM stack.
  - It uses open-weight models the operator hosts, not Gemini.
  
  — [Hazy Research blog](https://hazyresearch.stanford.edu/blog/2025-05-12-security); [Ollama blog](https://ollama.com/blog/secureminions)
- **"Should SLMs be in the Driver's Seat?" (NeurIPS 2026)**: the cloud writes a program before seeing any data. Pure code-only agents fail when a step depends on interpreting runtime content. Letting the program send "bounded questions" about user data to a local small model improves the code-only agent on AppWorld by up to 14.9 percentage points across all six configurations, recovering a substantial part of the gap to a cloud ReAct loop. — [NeurIPS 2026 listing](https://neurips.cc/virtual/2026/171311)
- **PlanTwin (March 2026)**:
  - The cloud planner sees only a sanitised, schema-constrained abstract graph (a "digital twin") through a bounded capability interface.
  - A local gatekeeper enforces cumulative disclosure budgets, with formal goals of (k,δ)-anonymity and ε-unlinkability.
  - On 60 tasks with 4 cloud planners: sensitive-item non-disclosure of 1.0 and less than 2.2% utility loss compared with full context. Three of four planners scored PQS above 0.79.
  
  — [arXiv 2603.18377](https://arxiv.org/abs/2603.18377)
- **CoGenesis (2024)**: the cloud model gives sketches or logits and the on-device small model holds the private context. It reports "competitive performance." Large models struggle without user context, and fine-tuned small models lag. — [arXiv 2403.03129](https://arxiv.org/abs/2403.03129)
- **LSRP (snippet-only)**: the cloud produces guidelines for a query, aligned to the on-device model through small-model feedback. — [arXiv 2505.05031](https://arxiv.org/html/2505.05031v1)

### Inferences
- **"What did I get done this week"**: Nano summarises each day locally with schema-limited outputs (category, count, duration). The cloud sees at most a de-identified aggregate, or only a request for a report template it can fill. Structural if the cloud gets only the template request.
- **"Write a stronger application answer"**: the cloud receives a *description* of the task, for example "a 150-word answer to a behavioural question about leadership for a software role," and returns a rubric, structure, strong-answer patterns and a critique checklist. Nano then applies the rubric to the user's real draft locally. This is structural, but quality is capped by Nano's weak long-form writing. Sending the draft itself, with redaction, is a separate best-effort tier.
- **Multi-step action planning**: CaMeL or PlanTwin style. The cloud plans over typed references (FIELD_1, PAGE_A) and local code binds the real values.

### Gaps
- No measurement found of Gemini Nano specifically improving when given cloud-written rubrics or guidance.
- CoGenesis numbers were not retrieved.

---

## 4. Structural separation from agent security (dual LLM, CaMeL, plan-then-execute)

### Takeaway
CaMeL-style separation is **STRUCTURAL** for *data values*: the privileged planner sees only the user's query and the code it wrote, never variable contents. But the planner does see the request itself, which must therefore be free of private data or redacted. The quarantined model would be Nano. Utility on AgentDojo: 77% of tasks with CaMeL versus 84% undefended. Overhead is about 2.8× tokens.

### Cited Findings
- **CaMeL**: the Privileged LLM writes Python using tools and a Quarantined LLM (which has no tools and parses data into Pydantic schemas). "The P-LLM can only see the code it generated and not the variable's content." Exception messages that depend on untrusted data are redacted before reaching the P-LLM. — [arXiv 2503.18813v2](https://arxiv.org/html/2503.18813v2)
- **CaMeL results**: AgentDojo 77% of tasks with provable security versus 84% undefended. Capabilities block exfiltration over unauthorised flows. — [arXiv 2503.18813](https://arxiv.org/abs/2503.18813)
- **CaMeL side channels it acknowledges**:
  - Conditioning an external action on a private value (mitigated by STRICT mode).
  - A one-bit leak by triggering an exception.
  - Data-dependent control flow causing task failure.
  - Some timing channels not ruled out.
  
  The Q-LLM also cannot tell the P-LLM what it needs. Token overhead is about 2.82× input and 2.73× output compared with native tool calling. — [arXiv 2503.18813v2](https://arxiv.org/html/2503.18813v2)

### Inferences
- This maps directly onto the extension: Gemini cloud = P-LLM, Nano = Q-LLM, and memory = variables. The guarantee holds only if the user's query passed to the cloud is itself free of private data (redacted or abstracted locally), and only if Nano's outputs are never echoed back to the cloud.

### Gaps
- Simon Willison's original dual-LLM pattern and other plan-then-execute papers were not fetched.

---

## 5. Contextual-integrity data minimisation (AirGapAgent, ConfAIde, PrivacyLens, CI-Bench)

### Takeaway
Minimisation done by an LLM is **BEST-EFFORT**, and small models are not reliably good at it. AirGapAgent's idea of deciding what data to release *before* the agent sees untrusted context is the useful architectural lesson: it kept 97% protection under attack, where a baseline dropped from 94% to 45%. Agent benchmarks show 25–40% leakage even for frontier models.

### Cited Findings
- **AirGapAgent (CCS 2024)**: restricts the agent to data the task needs, chosen before exposure to third-party context. A single-query context-hijacking attack cut a Gemini Ultra agent's data protection from 94% to 45%. AirGapAgent kept 97%. Tested with Gemini, GPT and Mistral models. — [arXiv 2405.05175](https://arxiv.org/abs/2405.05175)
- **PrivacyLens**: GPT-4 and Llama-3-70B leak sensitive information in 25.68% and 38.69% of agent-trajectory cases, even with privacy-enhancing prompts. On a small ConfAIde subset, GPT-4 and Llama-3-8B both leak at 9.38% (the sample is small). — [arXiv 2409.00138](https://arxiv.org/pdf/2409.00138)
- A later study on PrivacyLens: Qwen3-8B leaks 39.76%, Qwen3-14B 37.52%, GPT-4o 33.06%. Leak rate falls with model size. — [arXiv 2509.17488](https://arxiv.org/pdf/2509.17488)
- **ConfAIde (ICLR 2024)**: GPT-4 and ChatGPT reveal secrets 22% and 93% of the time in Tier 3. — [arXiv 2310.17884](https://arxiv.org/abs/2310.17884v2)
- Frontier LLMs "struggle to predict optimal data minimization," over-sharing through abstraction. — [arXiv 2510.03662](https://arxiv.org/abs/2510.03662v1)

### Inferences
- In the extension, make the minimisation decision with rules and schema (which memory fields are allowed in which request type), with Nano as an optional extra filter rather than the decider.

### Gaps
- CI-Bench (Google) was not fetched.
- No AirGapAgent utility numbers were retrieved.
- No numbers found for Nano-class models on contextual-integrity benchmarks.

---

## 6. Hardware and cryptographic routes

### Takeaway
None of these is available to this project for Gemini through Firebase AI Logic.
- **Google Private AI Compute**: no developer access found.
- **Apple PCC**: Apple-only.
- **TEE startups** (Tinfoil, OpenPCC) serve open-weight models, not Gemini.
- **FHE/MPC**: tens of seconds to minutes per token.
- **DP text sanitisation**: big utility cost and weak empirical privacy at usable settings.
- **Embeddings**: invertible.

### Cited Findings
- **Google Private AI Compute** (Nov 11, 2025): Gemini on TPUs with "Titanium Intelligence Enclaves", remote attestation and encryption. Data "remains accessible only to you… not even Google." Used by Pixel Magic Cue and Recorder. The post does not mention any developer or third-party API. — [Google blog](https://blog.google/technology/ai/google-private-ai-compute/); [technical brief](https://services.google.com/fh/files/misc/private%5Fai%5Fcompute%5Ftechnical%5Fbrief.pdf)
- **Apple PCC**: stateless computation, enforceable guarantees, no privileged runtime access, non-targetability, and verifiable transparency (production images published for inspection). — [Apple Security Research](https://security.apple.com/blog/private-cloud-compute/)
  - Critiques: no reproducible builds and no symbols (2026 arXiv reverse-engineering paper) — [arXiv 2605.24239](https://arxiv.org/html/2605.24239); components outside the boundary such as the OHTTP relay and load balancers — [Trail of Bits](https://blog.trailofbits.com/2024/06/14/pcc-bold-step-forward-not-without-flaws/)
  - A 2026 extension of PCC onto Google Cloud hardware (snippet-only) — [Apple: Expanding PCC](https://security.apple.com/blog/expanding-pcc)
- **TEE inference offerings**:
  - Tinfoil: NVIDIA H100/H200/B200/B300 confidential computing, AMD SEV-SNP, Intel TDX, open source, isolated even from Tinfoil. — [Tinfoil overview](https://tinfoil.sh/overview)
  - OpenPCC: Confident Security's open standard (Nov 2025), not a Google product. A 2026 paper shows an Intel TDX prototype running Llama-3-8B on vLLM. — [CSA](https://cloudsecurityalliance.org/articles/introducing-openpcc); [arXiv 2606.11145](https://arxiv.org/html/2606.11145v1)
- **FHE/MPC latency (snippet-only; setups differ)**:
  - Full-FHE Llama-3-8B with 128 input tokens: 295 s on 8×H100 or 134 s on 8×B200.
  - NEXUS hybrid: about 51.8 s per token for Llama-3-8B on 4×A100.
  
  — [arXiv 2601.18511](https://arxiv.org/html/2601.18511v1)
- **DP-Prompt (LDP paraphrasing via sampling temperature)**: on IMDB with ChatGPT it keeps sentiment F1 while cutting author-ID F1 by 46% (static attacker) and 26% (adaptive attacker). — [arXiv 2310.16111](https://arxiv.org/html/2310.16111v2)
  - DP-Fusion argues DP-Prompt gives "very low empirical privacy at temperature 0.75." — [arXiv 2507.04531](https://arxiv.org/pdf/2507.04531)
- **Embedding inversion**: Vec2Text recovers about 92% of 32-token inputs exactly and can recover full names from clinical-note embeddings. — [arXiv 2310.06816](https://arxiv.org/abs/2310.06816)

### Inferences
- Sending Nano embeddings or hidden states to the cloud instead of text is not a privacy measure.
- DP paraphrasing is wrong for "improve my application answer", where the content itself is the point.

### Gaps
- Azure confidential inferencing, Phala, word-level metric DP (for example, Madlib) and other split-inference attacks were not fetched.
- No evidence found of a Google confidential or TEE Gemini endpoint reachable from Firebase AI Logic.

---

## 7. Local-only alternatives and routers

### Takeaway
Firebase AI Logic hybrid inference addresses **availability**, not privacy. Only `ONLY_ON_DEVICE` structurally prevents a cloud call; `PREFER_ON_DEVICE` silently falls back to the cloud. Sensitivity routers (PRISM, a policy-driven clinical router) are research. A rule-first router plus local-only handling for sensitive requests is the simplest structural option.

### Cited Findings
- Firebase hybrid modes:
  - `PREFER_ON_DEVICE`: "Use the on-device model if it's available; otherwise, fall back to the cloud-hosted model."
  - `ONLY_ON_DEVICE`: "...otherwise, throw an exception."
  - `PREFER_IN_CLOUD` and `ONLY_IN_CLOUD` are the cloud-first counterparts.
  
  Requirements: SDK 12.5.0 or later, desktop Chrome 139 or later, Prompt API. "Enhanced privacy" is listed as a benefit with no data-handling detail. — [Firebase hybrid on-device docs](https://firebase.google.com/docs/ai-logic/hybrid-on-device-inference)
- **PRISM** (sensitivity-gated cloud, edge or collaborative routing) — [arXiv 2511.22788](https://arxiv.org/html/2511.22788v1)
- **Policy-driven clinical privacy router**: deterministic PII and quasi-identifier detection, with a local LLM gate only for uncertain cases; routes to cloud, obfuscate or keep local. — [NeurIPS 2026 listing](https://neurips.cc/virtual/2026/179957)
- **Privacy Guard & Token Parsimony** (an on-prem SLM rewrites prompts or reroutes them): self-reported 100% redaction of personal secrets on 1,000 samples. — [arXiv 2603.28972](https://arxiv.org/abs/2603.28972)

### Inferences
- Use explicit routing in the extension code, not `PREFER_ON_DEVICE`, for any memory-bearing call.

### Gaps
- No measured utility found for retrieval plus a Nano-class answer on personal-history questions.

---

## 8. Data-handling terms (Gemini Developer API via Firebase AI Logic; Chrome built-in AI)

### Takeaway
On the **unpaid** Gemini Developer API, Google uses content to improve products, human reviewers may read it, and Google says not to submit personal information. **Paid** means accessed through a Cloud project with active billing: prompts are not used to improve products but are logged for a limited period for abuse detection. A separate policy page states 55-day abuse-monitoring retention with possible human review. Chrome says no data is sent to Google when using Gemini Nano.

### Cited Findings
- **Gemini API Additional Terms**, served at aistudio.google.com/docs/terms (ai.google.dev/gemini-api/terms redirects there), "Effective March 23, 2026". — [Gemini API terms](https://aistudio.google.com/docs/terms)
- **Unpaid Services** (same page):
  - Google uses submitted content and responses "to provide, improve, and develop" products and ML technologies.
  - "human reviewers may read, annotate, and process your API input and output." Data is disconnected from the account, API key and project before review.
  - "Do not submit sensitive, confidential, or personal information to the Unpaid Services."
- **Paid Services** (same page):
  - "Google doesn't use your prompts … or responses to improve our products." Processing follows the Data Processing Addendum.
  - "Google logs prompts and responses for a limited period of time, solely for detecting and preventing violations" of the Prohibited Use Policy and for legal or regulatory requirements.
  - Data "may be stored transiently or cached in any country in which Google or its agents maintain facilities."
- **Definition of Paid** (same page): Gemini API use counts as paid only when accessed through a Cloud project with an active billing account. In the EEA, Switzerland and the UK, paid data-use terms apply to all services, including the unpaid quota, and only Paid Services may be used when offering API clients to EEA users.
- **Grounding with Google Search**: prompts, context and output are stored for 30 days. — [Gemini API terms](https://aistudio.google.com/docs/terms)
- **Abuse monitoring** (usage-policies page; no tier distinction on the page): "Google retains the following data for fifty-five" days (prompts, contextual information, outputs). Human review is "only by authorized Google employees" for content flagged by safety filters. Not used to train models other than those for policy enforcement. — [Gemini API usage policies](https://aistudio.google.com/docs/usage-policies)
- **Firebase AI Logic data governance page**: "Any usage of the Gemini Developer API is governed by its applicable terms of service." Projects without Cloud Billing (the Spark plan) are told to review the "Unpaid Services" terms. It gives no retention or logging detail of its own. — [Firebase data governance](https://firebase.google.com/docs/ai-logic/data-governance)
- **Chrome built-in AI**: "No data is sent to Google or any third party when using the model." "Subsequent use of the model does not require a network connection." Requirements: 22 GB free disk, more than 4 GB VRAM, or 16 GB RAM with 4 cores on CPU. — [Chrome built-in AI get started](https://developer.chrome.com/docs/ai/get-started)

### Inferences
- A Spark-plan Firebase project falls under Unpaid terms, which explicitly forbid personal information. Billing should be enabled before any memory-derived text is sent.
- Whether Firebase's proxy itself logs prompt bodies was not stated on the page.

### Gaps
- The exact paid-tier "limited period", and whether the 55-day figure applies to it, are not stated together on one page.
- Whether a zero-data-retention option exists for the Developer API was not found.
- The roughly 9,000-token Nano context was not verified from a primary page in this session.

---

## 9. User-facing trust patterns

### Takeaway
Only Rescriber provides measured evidence: users valued reviewing and replacing detections themselves, and missed detections hurt trust. Patterns such as previewing the exact outbound text, per-send consent, a replacement diff and a local audit log are sensible, but no primary sources for them were fetched.

### Cited Findings
- Rescriber's user-led review gave satisfactory responses 84% of the time. Participants valued comprehensive, consistent detection, and inconsistency and misses reduced trust. — [arXiv 2410.11876](https://arxiv.org/html/2410.11876v3)

### Inferences
- Show the exact outbound payload, with placeholders highlighted and a diff against the original, and require a click to send for memory-bearing requests.
- Keep a local, user-viewable log of every cloud send.
- Display which tier applies: structural, best-effort, or billing-backed terms.

### Gaps
- No usability studies of audit logs or per-send consent for LLM delegation were fetched.

---

## 10. Comparison of approaches

### Takeaway
For this extension, the strongest practical combination has three parts:
1. **Structural**: the cloud returns plans, rubrics or templates from task descriptions only, CaMeL-style.
2. **Schema-based field stripping plus deterministic and Nano redaction**, behind a preview, for cases where content must go out.
3. **Paid-tier Gemini terms** as a contractual backstop.

Hardware and cryptographic routes are not available for Gemini through Firebase.

### Cited Findings
- See the sections above for per-row sources: PAPILLON [2410.17127](https://arxiv.org/html/2410.17127v3); Rescriber [2410.11876](https://arxiv.org/html/2410.11876v3); MinionS [2502.15964](https://arxiv.org/html/2502.15964); CaMeL [2503.18813](https://arxiv.org/abs/2503.18813); PlanTwin [2603.18377](https://arxiv.org/abs/2603.18377); AirGapAgent [2405.05175](https://arxiv.org/abs/2405.05175); Gemini terms [aistudio](https://aistudio.google.com/docs/terms).

### Inferences

| Approach | What the cloud sees | Guarantee | Measured utility | Feasible in this extension (Nano + Firebase Gemini)? |
|---|---|---|---|---|
| Redact-then-restore (placeholders or surrogates) | Text with detected PII replaced | BEST-EFFORT; detector recall 0.63 (Llama3-8B) to 0.88 (GPT-4o); context inference still possible | Rescriber: 84% satisfactory; surrogates have higher BERTScore than placeholders (preprint) | Yes. Regex, known-entity lists and Nano in JS, with a map in `chrome.storage` |
| Schema-based field stripping (drop URLs, titles, values) | Only allowed fields or aggregates | Close to STRUCTURAL for dropped fields; residual free text is best-effort | Not measured | Yes, the easiest option |
| PAPILLON-style local rewrite | A locally written prompt q′ | BEST-EFFORT; 7.5% leakage (8B), 25–39% (1–3B) | 85.5 quality (8B), about 60 (1–3B) | Yes, but Nano-scale numbers are poor |
| MinionS | Task, then local answers and citations | NONE claimed by the authors | 93–98% of cloud accuracy | Yes, but not a privacy measure |
| Cloud plans or writes a rubric from a task description only; local applies it | Abstract task description | STRUCTURAL, if the description is data-free | +14.9 pp (AppWorld, program plus local Q&A); PlanTwin less than 2.2% loss | Yes; quality capped by Nano for long writing |
| CaMeL / dual LLM | User query and code; never variable values | STRUCTURAL for values; query must be clean; side channels | 77% vs 84% (AgentDojo); about 2.8× tokens | Yes, for action planning |
| AirGapAgent-style minimisation | Pre-selected needed fields | BEST-EFFORT (LLM decides) | 97% protection under attack | Partly; prefer rule-based selection |
| DP paraphrase | Noisy paraphrase | Formal LDP but weak empirically | Large loss | Poor fit |
| TEE / PCC / Private AI Compute | Everything, inside an enclave | TRUST-BASED via attestation | No loss | Not for Gemini through Firebase; no developer access found |
| FHE / MPC | Ciphertext | Cryptographic | No loss; 50–300 s per token | No |
| Local-only (`ONLY_ON_DEVICE`) | Nothing | STRUCTURAL | Limited by Nano | Yes |
| Paid-tier contract | Everything | CONTRACTUAL: no product-improvement use; abuse logs about 55 days | No loss | Yes, requires billing |

### Gaps
- No head-to-head study runs these approaches with a Nano-class model on personal browsing-memory data. Every utility figure above is from a different benchmark and is not directly comparable.
