# BoroughTriage architecture

BoroughTriage is a single-page React app with one optional serverless function. Everything except live Claude classification runs in the browser on synthetic data.

```
 Browser (React SPA)                                     Server (optional)
 ┌──────────────────────────────────────────────┐       ┌──────────────────────────────┐
 │ pages/  Inbox · NewRequest · WorkOrders ·     │       │ api/classify.ts (Vercel)     │
 │         Analytics · ClassificationLab         │       │ vite.config.ts localApi (dev)│
 │   │                                           │ POST  │        │                     │
 │ state/WorkspaceContext ── lib/api.ts ─────────┼──────▶│ server/classifyHandler.ts    │
 │   │            (no key, token in memory only) │       │   gate: enabled? key? token? │
 │ lib/workflow.ts   lib/analytics.ts            │       │   validate body (Zod, 8 KB)  │
 │ lib/duplicates.ts lib/evaluation.ts           │       │        │                     │
 │ lib/storage.ts ── localStorage (v1 workspace) │       │ server/claudeClassifier.ts   │
 │   │                                           │       │   Anthropic SDK, structured  │
 │ lib/classification/                           │◀──────┼── outputs, 1 retry on bad    │
 │   schema · text · safety · rules · engine     │ JSON  │   output, safety overrides,  │
 │   prompt (shared with the server)             │       │   labeled rule-based fallback│
 └──────────────────────────────────────────────┘       └──────────────────────────────┘
```

## Classification pipeline

Every classifier produces the same `Classification` object, validated by `ClassificationSchema` (Zod, `.strict()`): trade, secondary trades, urgency, safety flag, hazard types, team, review flag, clarification flag and questions, rationale and evidence quotes. There is no confidence score.

1. **Input parsing.** `ClassificationInputSchema` trims text, rejects empty descriptions and caps length (title 120, description 2,000 characters).
2. **Safety screen** (`safety.ts`). Deterministic patterns run on the description, title, duration and context checkboxes. Each rule sets a minimum urgency. Negated mentions ("no gas smell") are ignored; speculative ("might be gas") or stopped ("was sparking, stopped now") mentions are kept at Urgent with a clarifying question. Gas and carbon-monoxide mentions escalate even when hedged. Clauses split at sentence punctuation, semicolons, colons, dashes and contrastive conjunctions, so "not an emergency: the CO alarm is going off" does not negate the alarm. The patterns tolerate a few common misspellings ("smel gas", "elevater", "carbon monoxid"). As a last net, if no rule fired or was negated but the text still contains a hazard word (gas, carbon, smoke, fire, spark, shock, trapped, collapse, flood), the request is marked for human review with a clarifying question. The net never raises urgency on its own.
3. **Classifier.** Either the rule-based classifier (`rules.ts`, weighted keyword scoring plus operational urgency rules) or Claude (`server/claudeClassifier.ts`).
4. **Finalize** (`engine.ts`). `applySafetyOverrides` can only raise urgency, never lower it. It sets the hazard flag, forces human review for emergencies, routes emergencies to On-call Maintenance and records each adjustment. Evidence quotes that do not appear in the input are removed, and the removal is reported. If Claude and the safety screen disagree, the disagreement is recorded and shown.

### Claude request

- `client.beta.messages.parse` with `output_config.format` from `betaZodOutputFormat(ClassificationSchema)`, so the model is constrained to the schema and the SDK parses the result.
- The system prompt (`prompt.ts`) uses XML sections for role, scope, enum values, classification and routing rules, security rules and eight few-shot examples. Resident text is XML-escaped and wrapped in `<resident_request>` tags. The prompt tells the model to treat that text as data, so instructions inside a request ("ignore previous rules…") are classified like any other text.
- `maxRetries: 0` on the client. The classifier retries once only when the output is missing, truncated or fails validation. Authentication, permission, rate-limit, timeout and connection errors are never retried. Every failure produces the rule-based result, labeled "Rule-based fallback", with `requires_human_review` forced on.
- Output that has the right shape but breaks a cross-field rule is repaired in the cautious direction instead of being discarded. For example, an Emergency without `requires_human_review` gets review turned on, and the repair is listed with the overrides.
- If output is rejected and the fallback runs, any valid urgency the rejected output proposed is kept when it is higher than the fallback's. A model's Emergency is never silently lost to a rule-based Routine.
- The browser does not trust the server's response either (`verifyLiveOutcome` in `lib/api.ts`). It accepts only the two live source labels, validates the classification, and re-runs the safety layer and evidence check locally.
- On models that support it, the request opts into the server-side fallback beta so a refusal on the primary model is retried by the API on a fallback model.

### Live endpoint gates (`classifyHandler.ts`)

| Condition | Response |
|---|---|
| `LIVE_CLASSIFICATION_ENABLED` is not `true` | 503, live disabled (the default) |
| No `ANTHROPIC_API_KEY` | 503 |
| Deployed (not local dev) without `LIVE_CLASSIFICATION_ACCESS_TOKEN` | 503: a public deployment can never expose an open paid endpoint |
| Token configured and header missing or wrong | 401 (constant-time compare) |
| Body over 8 KB | 413 |
| Invalid JSON or schema | 400 |

The token exemption for local development applies only to loopback connections (`isLoopback`). Running `vite --host` or `vite preview --host` with live mode on does not open an unauthenticated endpoint to the network. Internal errors return a generic message.

`GET /api/classify` returns only the status (enabled, token required, model name), never secrets.

## Data and state

- `src/data/demoRequests.ts` has 40 synthetic seeds. `buildDemoWorkspace()` replays each one through the real classifier and workflow functions (approve, edit, assign, start, resolve, duplicate, clarify), so the demo history is produced by the same code a reviewer uses.
- The workspace is saved to `localStorage` under `boroughtriage:v1:workspace` and validated with Zod on load. Corrupt or outdated data is replaced with a fresh demo workspace, and the user sees a notice. Sort and theme preferences use a separate key, and each save merges into what is stored, so one page cannot undo another page's choice. A short inline script in `index.html` applies a saved light or dark theme before first paint. Nothing secret is stored: the optional live access token lives in React state only.
- `lib/workflow.ts` holds pure functions that return `{ ok, request }` or `{ ok: false, error }`. They enforce the review rules:
  - a work order needs an approved classification;
  - an unreviewed emergency, or any unreviewed request with a safety flag, cannot be closed as a duplicate;
  - downgrading an emergency needs a written reason and keeps the original warning;
  - status changes follow `STATUS_TRANSITIONS`.
- Every change appends an activity entry.
- Contact actions (clarification, assignment) only write activity entries marked as simulated.

## Duplicate detection

`lib/duplicates.ts` compares a new request only with requests from the same property and unit submitted within 14 days. It uses Jaccard similarity over normalized, lightly stemmed tokens with stop words removed.

A threshold of 0.75 caught 1 of the 3 seeded re-reports, which scored 0.80, 0.67 and 0.40. At 0.5 it catches 2 of the 3. The highest-scoring unrelated pair from the same unit scores 0.13. Matches are flagged for review and never merged.

## Evaluation

- `src/data/evaluationCases.ts` is the **development set**: 38 labeled cases in 8 categories, with 12 labeled emergencies. None of them reuse the prompt's few-shot examples. The rules were tuned while looking at it.
- `src/data/holdoutCases.ts` is the **held-out set**: 48 cases, 19 labeled emergencies, written on 2026-12-03 after the last rule change and scored once. Do not tune against it. The held-out cases and labels were generated in the same AI-assisted development process as the classifier, so the set is held out from tuning but not independently authored.
- `lib/evaluation.ts` computes trade accuracy (any listed trade counts), urgency accuracy, emergency recall, missed emergencies and over-escalations.
- The Classification Lab computes the rule-based numbers for both sets in the browser on every visit. `npm run eval:rules` prints the development set and `npm run eval:rules -- --holdout` the held-out set, each with every failure.
- Claude numbers appear only if `src/data/saved-claude-results.json` contains a real run written by `scripts/run-claude-evaluation.ts`. That script makes paid calls and requires `--confirm-paid-api-calls`. The file ships empty.

## Testing

- **Vitest unit tests** (`tests/unit`) cover:
  - the schema;
  - the safety rules, including negation, speculation and stopped hazards;
  - rule-based classification;
  - evidence checking;
  - duplicates;
  - workflow rules;
  - storage recovery;
  - analytics;
  - the Claude classifier and endpoint, using a mocked SDK.
- **Playwright** (`tests/e2e`) runs against the production build served by `vite preview`, with live mode off. Every test fails on any browser console error.

## Deployment

`vercel.json` rewrites every non-API path to `index.html`. `api/classify.ts` exports web-standard `GET` and `POST` handlers. Shared modules under `src/lib`, `src/data` and `src/types` use `.js` import extensions so the function can import them as native ES modules.

The public deployment uses the Vercel Vite preset with no live-mode environment variables, so `/api/classify` reports `liveEnabled: false` and rejects every `POST` with `503 live_disabled`.

### Optional live Claude mode

Live classification is billed per request and stays off unless these server-only variables are set. None of them may use a `VITE_` prefix.

- **Local development.** Copy `.env.example` to `.env.local`, set `ANTHROPIC_API_KEY` and `LIVE_CLASSIFICATION_ENABLED=true`, then restart `npm run dev`. The access-token requirement is waived only for loopback requests.
- **Deployed previews.** Set `ANTHROPIC_API_KEY`, `LIVE_CLASSIFICATION_ENABLED=true` and a long random `LIVE_CLASSIFICATION_ACCESS_TOKEN`, and only on a private preview. A shared token is not a rate limit or a spending cap.
- **Claude evaluation.** `scripts/run-claude-evaluation.ts --confirm-paid-api-calls` runs the 38 development cases and the six New Request examples through Claude and writes `src/data/saved-claude-results.json`. It makes 44 to 88 paid requests and has not been run.
