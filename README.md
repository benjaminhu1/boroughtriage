# BoroughTriage

**Every request, the right priority.**

**Live demo: [boroughtriage.vercel.app](https://boroughtriage.vercel.app)**. The demo runs in rule-based mode with no API key; live Claude classification is disabled on the public deployment.

BoroughTriage is a maintenance-request inbox for residential property management. It suggests a trade and urgency for each request and screens it for safety hazards. It also flags likely duplicates, and it leaves every decision to a person.

It is a portfolio project. All properties, residents and requests are synthetic.

> Not a product, and not affiliated with any property-management company or software vendor. Never use it to report a real emergency.

![Maintenance inbox with emergencies sorted first](docs/screenshots/inbox-desktop.png)

## The problem

Maintenance requests arrive as free text. "The cabinet hinge squeaks" sits next to "smel gas in kitchn", and messages are often rushed, misspelled or about several problems at once. A coordinator has to read each one, pick the trade and decide how fast to respond.

Mistakes are costly in both directions:
- **Rated too low**, a hazard waits in a queue, with risks to residents, property damage and liability.
- **Rated too high**, on-call staff and vendor budgets go to routine work.

BoroughTriage tests how much of this first pass software can take on safely. It explains each suggestion, escalates conservatively, and routes nothing until a coordinator approves it.

## What it does

| View | Purpose |
|---|---|
| **Inbox** | A split-pane queue with emergencies first. KPI tiles double as filters, and there is search plus property, trade, priority and status filters. The detail pane shows the classification, quoted evidence, triggered safety rules, possible duplicates and a decision trail. Actions: approve, edit, request clarification, create a work order, mark as duplicate. |
| **New request** | An intake form that classifies a request for review and editing before anything is saved. |
| **Work orders** | A table of requests from review through resolution, with status changes, reassignment and history in a side drawer. |
| **Analytics** | Volume, emergency rate, resolution time and backlog, broken down by week, urgency, trade and property. Every chart has a table view. |
| **Classification Lab** | Runs any text through the classifiers, shows the validated JSON and the safety rules that fired, and reports evaluation results. |

| Emergency detail | Classified intake |
|---|---|
| ![Emergency request detail](docs/screenshots/inbox-emergency-detail-desktop.png) | ![New request after classification](docs/screenshots/new-request-classified-desktop.png) |
| **Work orders** | **Analytics** |
| ![Work order table](docs/screenshots/work-orders-desktop.png) | ![Analytics dashboard](docs/screenshots/analytics-desktop.png) |
| **Classification Lab** | **Phone** |
| ![Classification Lab with evaluation results](docs/screenshots/classification-lab-desktop.png) | <img src="docs/screenshots/inbox-mobile.png" alt="Inbox on a phone" width="260"> |

Tablet and phone captures of every view are in [`docs/screenshots`](docs/screenshots).

## How classification works

Every request goes through the same pipeline, whichever classifier runs:

1. **Validate the input.** The description must be non-empty and at most 2,000 characters.
2. **Run the safety screen.** Deterministic rules look for:
   - gas;
   - carbon monoxide;
   - fire or smoke;
   - sparking or exposed wiring;
   - water near electrical fixtures;
   - major flooding;
   - structural collapse;
   - elevator entrapment;
   - loss of heat in severe cold.

   The rules read negation ("no gas smell"), hedging ("might be sparking") and hazards that have stopped. They also tolerate common misspellings. If a request mentions a hazard word no rule can interpret, it is sent to human review.
3. **Get a suggestion.** It comes from one of two classifiers:
   - The **rule-based classifier** is the default. It uses weighted keyword scoring and runs in the browser with no network call or API key.
   - **Claude** is optional and server-side only. It returns structured output validated against a strict Zod schema.
4. **Finalize.** The safety layer can only **raise** urgency. It routes emergencies to on-call, requires human review for them, and removes evidence quotes that don't appear in the request. When the classifier and the safety rules disagree, the disagreement is recorded and shown.

Every result is labeled with its source:
- Rule-based;
- Live Claude;
- Rule-based fallback, used when the Claude call fails;
- Reviewer-entered;
- Saved Claude, from a real recorded run. The repository ships with no saved runs, so the Lab shows "Not evaluated" rather than invented numbers.

Human review is built into the workflow:
- Nothing gets a work order until a coordinator approves the classification.
- Emergencies and safety-flagged requests can't be closed as duplicates before review.
- Downgrading an emergency requires a written reason, and the original warning stays on the record.
- Contacting residents and assigning vendors are simulated. Nothing is ever sent.

**Duplicate detection** compares requests from the same property and unit within 14 days, using Jaccard similarity of normalized words. The threshold is 0.5. At 0.75 only 1 of the 3 seeded re-reports was caught; 0.5 catches 2 of 3, while the most similar unrelated pair scores 0.13. Matches are flagged for a person, never merged automatically.

## Architecture

```
Browser (React SPA)                              Optional server (Vercel function)
  pages, components                                api/classify.ts
  state: localStorage, validated with Zod   ──▶    server/classifyHandler.ts   gates: off by default,
  lib/classification: schema, safety rules,        server/claudeClassifier.ts  access token, size limits
    rule-based classifier, engine           ◀──    validated + safety-checked result
  lib: workflow, duplicates, analytics, evaluation
```

- **Stack:** React 19, TypeScript, Vite, Tailwind CSS, Zod, Recharts and the Anthropic TypeScript SDK on the server.
- **Shared code:** The classification code in `src/lib` is shared by the browser and the server function.
- **Pure business rules:** Workflow rules (approval, assignment, duplicates, status changes) are pure functions with unit tests.
- **Browser-side checks:** The browser re-checks any server result. It validates the schema, accepts only expected source labels, and re-runs the safety layer.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) covers the pipeline, endpoint gates and data model in more detail.

## Results

### Tests

| Suite | Result |
|---|---|
| Unit tests (Vitest) | 122 passing |
| End-to-end tests (Playwright, production build, Microsoft Edge on Windows) | 17 passing |
| Production build (`npm run build`) | Succeeds |

- **Unit tests** cover:
  - the schema;
  - safety rules (negation, hedging, misspellings, prompt injection);
  - the rule-based classifier;
  - evidence checks;
  - duplicates;
  - workflow rules;
  - storage recovery;
  - analytics;
  - the Claude path with a **mocked** SDK. These tests check retries, fallbacks, malformed output and model-versus-rule disagreement. They say nothing about model accuracy.
- **End-to-end tests** cover the main reviewer workflows on desktop and phone sizes. Each one fails on any browser console error.

### Classifier evaluation

There are two synthetic, hand-labeled sets:
- **Development set** (38 cases, 12 emergencies). The rules were tuned while looking at this set.
- **Held-out set** (48 cases, 19 emergencies). Written after the last rule change and scored once, with no tuning afterward.

| Classifier | Set | Trade accuracy | Urgency accuracy | Emergency recall | Missed emergencies | Over-escalations |
|---|---|---|---|---|---|---|
| Rule-based | Development | 97.4% (37/38) | 92.1% (35/38) | 100% (12/12) | 0 | 0 |
| Rule-based | **Held-out** | 87.5% (42/48) | 75.0% (36/48) | **68.4% (13/19)** | **6** | 1 |
| Claude | — | Not evaluated | Not evaluated | Not evaluated | Not evaluated | Not evaluated |

The held-out row is the realistic one. The six emergencies the rules missed were:
- a propane smell;
- a CO monitor "flashing";
- "lift stuck … w/ 2 ppl inside";
- a temperature written without a unit;
- "somthing burning";
- a cold radiator at 52°F.

Three of the six were still flagged for required review.

The one over-escalation was "The CO alarm isn't going off". The negation sits inside the matched phrase, which the rules don't handle.

Claude has not been evaluated, because that requires paid API calls.

Run the evaluation with `npm run eval:rules`, or with `npm run eval:rules -- --holdout` for the held-out set. [docs/QA_AUDIT.md](docs/QA_AUDIT.md) records the adversarial review behind these results.

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm run dev              # http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm test` | Unit tests |
| `npm run build` | Type-check and production build to `dist/` |
| `npm run test:e2e` | Playwright against `vite preview` (build first; `npx playwright install chromium`, or set `PLAYWRIGHT_CHANNEL=msedge` or `chrome`) |
| `npm run eval:rules` | Rule-based evaluation with every miss listed |
| `npm run screenshots -- http://localhost:4318` | Regenerates `docs/screenshots` while `vite preview --port 4318` is running |

### Optional: live Claude classification

Live mode is **off by default** and each request costs money. The API key is read only on the server. It never reaches the browser, `localStorage` or the logs.

To try it locally:
1. Copy `.env.example` to `.env.local`, which git ignores.
2. Set `ANTHROPIC_API_KEY` and `LIVE_CLASSIFICATION_ENABLED=true`.
3. Restart `npm run dev`.

Without a token, only requests from your own machine are served. Any other environment also needs `LIVE_CLASSIFICATION_ACCESS_TOKEN`; without it, the endpoint refuses every request.

## Deploying to Vercel

1. Import the GitHub repository in Vercel. Use the **Vite** framework preset; `vercel.json` handles client-side routing.
2. Leave every live-mode variable unset. The public demo then runs entirely in rule-based mode, and `/api/classify` returns "disabled" without calling any paid service.

Enabling live mode on a deployment needs three things:
- an API key;
- `LIVE_CLASSIFICATION_ENABLED=true`;
- a long random `LIVE_CLASSIFICATION_ACCESS_TOKEN`.

Only do that on a private preview. A shared token is not a rate limit or a spending cap.

## Limitations

- **The rule-based screen misses emergencies.** It caught 13 of 19 on the held-out set. Unseen misspellings, slang, unlisted hazards (such as propane) and temperatures without units get through. It is a first pass under human review, not a safety system.
- **Negation inside a phrase** ("the CO alarm isn't going off") is not detected.
- **The hazard-word check is cautious.** It sends harmless mentions ("gas stove", "carbon filter") to review.
- **Live Claude accuracy is unknown.** No paid API call has been made, and the Claude path is covered only by mocked tests.
- **Not production infrastructure.** There are no user accounts and no backend database. Data lives in one browser's `localStorage`, and the access token is a minimal gate.
- **Small evaluation sets.** Both are small, synthetic, and labeled by the same process that wrote the rules.
- **Demo policy.** The urgency policy is illustrative. It is not a building code or legal standard.

## How this was built

I defined the problem, requirements, safety policy and acceptance criteria, and made the product decisions. I built it with Claude (Anthropic's AI assistant) in Claude Code, which wrote most of the code, tests and documentation under my direction. The commit history reflects that collaboration. [CLAUDE.md](CLAUDE.md) holds the guidance the assistant followed.
