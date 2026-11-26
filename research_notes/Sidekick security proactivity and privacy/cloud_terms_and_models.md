# Cloud terms and model names that apply to this project (fetched 21 Nov 2026)

Fetched from primary pages by a web-fetch pass. Quotes are verbatim where in quotation marks.

## The project's situation
- The Firebase project is on the no-cost Spark plan with no Cloud Billing account linked.
- Cloud calls go through Firebase AI Logic to the Gemini Developer API.

## Data terms (Gemini API Additional Terms, https://ai.google.dev/gemini-api/terms, redirects to https://aistudio.google.com/docs/terms, "Effective March 23, 2026")
- Unpaid Services definition: "Any Services that are offered free of charge like direct interactions with Google AI Studio or unpaid quota in Gemini API are unpaid Services".
- Use of content on Unpaid Services: "Google uses the content you submit to the Services and any generated responses to provide, improve, and develop" Google products and services.
- Human review on Unpaid Services: "human reviewers may read, annotate, and process your API input and output." Reviewers see data after it is disconnected from the account, API key and Cloud project.
- Explicit instruction: "Do not submit sensitive, confidential, or personal information to the Unpaid Services."
- Paid Services: "Google doesn't use your prompts" ... "or responses to improve our products". "For Paid Services, Google logs prompts and responses for a limited period of time, solely for detecting and preventing violations" (quote trimmed).
- The Gemini API counts as paid "only when accessing the API through a Cloud Project associated with an active billing account."
- EEA, Switzerland, UK: the paid data terms apply to all Services there, including unpaid quota; only Paid Services may be used when making API clients available to users in those regions.

## Firebase AI Logic data governance page (https://firebase.google.com/docs/ai-logic/data-governance)
- Does not itself describe prompt storage or training; defers to the Gemini API Additional Terms.
- Its note: "If your Firebase project is not linked to a Cloud Billing account (no-cost Spark pricing plan), then make sure to review the Gemini API Additional Terms of Service: Unpaid Services".
- Inference (not stated in those words by Firebase): a Spark project with no billing account is on the unpaid tier, so the unpaid terms above apply to anything this project sends today.

## Consequence for the design
- On the free plan, anything sent to the cloud model may be used to improve Google products and may be read by human reviewers, and the terms tell developers not to submit personal information at all. So "the cloud model should not see the user's personal information" is not only a design preference for this project: on the free plan it is what the provider's terms require.
- Moving to a billing-enabled project changes the terms (no product-improvement use; limited abuse logging) but costs money and is a decision for the project owner.

## Model names (https://firebase.google.com/docs/ai-logic/models.md.txt)
- `gemini-3.5-flash-lite`: Stable, released 21 July 2026, billing not required. Described as "ULTRA FAST" and "High-volume, cost-sensitive workhorse model". Valid current name.
- `gemini-3.8-flash`: Stable, released 2 September 2026, billing not required. The standard flash model.
- `gemini-4-hydrogen`: Stable, released 12 November 2026, billing not required.
- `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-argon`: Stable, require the Blaze (billing) plan.
- Older 2.5 names are being routed to the newer models from 1 December 2026.

## Rate limits
- The public rate-limit page gives no per-model free-tier numbers for the flash models (it points to the AI Studio dashboard). Free-tier requests per minute and per day for these models are unknown from the documentation.
