# BoroughTriage

**Every request, the right priority.**

BoroughTriage is a portfolio demo of an AI-assisted maintenance inbox for residential property management. It classifies resident requests by trade, urgency and safety risk, flags possible duplicates, and keeps a person in charge of every decision. It is a companion to my BoroughLedger project.

> Synthetic demo. Every property, resident and request is invented. This is not a product, it is not affiliated with any property-management company or software vendor, and it must never be used to report a real emergency.

![Maintenance inbox, desktop](docs/screenshots/inbox-desktop.png)

## What it does

| View | Purpose |
|---|---|
| **Request inbox** (default) | Split-pane inbox with live KPIs (open, emergencies, awaiting review, resolved) that double as quick filters, plus search, filters by property, trade, priority and status, and sorting by priority or date. The detail pane shows every classification field, the evidence, the safety rules that fired, potential duplicates and the activity history. Actions: approve, edit, request clarification, create a work order, mark as duplicate. On phones the detail opens full screen. |
| **New request** | An intake form with six example scenarios. *Classify request* shows the suggestion for review and editing before anything is created. Descriptions must be non-empty and are capped at 2,000 characters. |
| **Work orders** | A table of every request through Awaiting Review, Approved, Assigned, In Progress and Resolved. Search, filters, sortable columns, and a drawer for status changes, reassignment and history. |
| **Analytics** | Total requests, emergency rate, average resolution time and outstanding count, plus charts by week, urgency, trade and property. Filters by property and date range. Every chart has a table view. |
| **Classification Lab** | Run any text or scenario through the rule-based classifier (and live Claude, if enabled). Inspect and copy the validated JSON, see the triggered safety rules, compare classifiers field by field, and review the evaluation results. |

A **Demo data** badge is always visible. **Reset demo data** in the sidebar restores the original dataset after a confirmation.

## Classification modes

Every result is labeled with its source.

| Mode | Label in the app | When |
|---|---|---|
| A. Rule-based | "Rule-based classification" | Default. Runs in the browser with no network call and no key. |
| B. Live Claude | "Live Claude classification (model)" | Only when the server is configured (see below). Uses structured outputs validated against a Zod schema. If the call fails, the result is labeled "Rule-based fallback" and requires human review. |
| C. Saved Claude | "Saved Claude classification — not a live API call" | Only real outputs saved by `scripts/run-claude-evaluation.ts`. **This repository ships with none.** The Lab says "Not evaluated" instead of showing invented numbers. |

All three share the same schema and pass through the same independent safety layer. That layer can only raise urgency, never lower it.

- Gas, carbon monoxide, smoke or fire, sparking, water near electrical, major flooding, collapse and elevator entrapment are Emergency.
- Negated mentions ("no smoke") are ignored.
- Hedged mentions ("might be a leak") or stopped ones ("it stopped sparking") stay Urgent and prompt a clarifying question. Gas and CO are the exception: they escalate even when hedged.
- Emergencies always require human approval before a work order can be created or the request can be closed as a duplicate.
- A reviewer can downgrade an emergency only with a written reason, and the original warning stays in the record.

Requests that may be emergencies show this notice:

> Potential emergency detected. Immediate human review is required. If there is an immediate danger, contact the appropriate emergency service. Do not rely on this demo for emergency assistance.

## Run it locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev            # http://localhost:5173
```

Other commands:

```bash
npm run typecheck
npm test               # Vitest unit tests
npm run build          # type-check + production build to dist/
npm run test:e2e       # Playwright against `vite preview` (build first)
npm run eval:rules     # rule-based evaluation metrics and every miss
```

Playwright uses its bundled Chromium (`npx playwright install chromium`). To use an installed browser instead, set `PLAYWRIGHT_CHANNEL=msedge` or `PLAYWRIGHT_CHANNEL=chrome`.

## Enabling live Claude classification (optional, paid)

Live mode is **off by default** and costs money per request. The API key is only ever read on the server: it is never sent to the browser, stored in `localStorage` or logged.

1. Copy `.env.example` to `.env.local` (which git ignores) and set:
   ```
   ANTHROPIC_API_KEY=your-key
   ANTHROPIC_MODEL=claude-opus-5-5
   LIVE_CLASSIFICATION_ENABLED=true
   ```
2. Restart `npm run dev`. The top bar changes from "Rule-based mode" to "Live Claude available", and the Live Claude option becomes selectable.

On any deployed environment the endpoint also requires `LIVE_CLASSIFICATION_ACCESS_TOKEN`. Without it the endpoint refuses to run, so an unauthenticated paid endpoint is never exposed. Reviewers type the token into the app, which keeps it in memory for the tab only.

To record real Claude results for the Lab, run the following. It makes about 44 paid requests, and up to 88 if outputs need a retry.

```bash
npx tsx scripts/run-claude-evaluation.ts --confirm-paid-api-calls
```

## Testing and results

Results below are from the runs listed. Re-run the commands to reproduce.

- **Unit tests (Vitest):** 98 tests in 4 files, all passing. They cover:
  - schema validation;
  - safety rules, including negation, hedging and stopped hazards;
  - the rule-based classifier;
  - evidence checks;
  - duplicate detection;
  - workflow rules;
  - storage recovery;
  - analytics;
  - the Claude classifier and endpoint with a **mocked** SDK. These check request building, the single retry, no retry on auth or rate-limit errors, overrides and fallback. They say nothing about model accuracy.
- **End-to-end (Playwright):** 17 tests, all passing, run against the production build in Microsoft Edge (`PLAYWRIGHT_CHANNEL=msedge`) on Windows. They cover:
  - inbox KPIs and priority order;
  - search, filters and sort;
  - the detail fields;
  - emergencies being blocked from work orders and duplicate closure until approved;
  - an emergency downgrade requiring a reason;
  - simulated clarification;
  - duplicate closure;
  - New Request classification and validation;
  - work-order status, reassignment and history;
  - analytics filters;
  - Lab JSON copy and "Not evaluated";
  - live mode being unavailable;
  - persistence and reset;
  - corrupted-storage recovery;
  - the 404 page;
  - mobile navigation.

  Each test also fails on any browser console error.
- **Production build:** `npm run build` succeeds.

### Evaluation

The evaluation set has 38 synthetic, hand-labeled requests in 8 categories: normal, emergency, negated hazard, ambiguous, typos, mixed issues, prompt injection and incomplete. Twelve are labeled emergencies. None appear among the prompt's few-shot examples.

| Classifier | Trade accuracy | Urgency accuracy | Emergency recall | Over-escalations |
|---|---|---|---|---|
| Rule-based | 92.1% (35/38) | 84.2% (32/38) | 91.7% (11/12) | 0 |
| Claude | Not evaluated | Not evaluated | Not evaluated | Not evaluated |

**Caveat:** I tuned the rule-based classifier while looking at this set, which raised it from 86.8% trade, 78.9% urgency and 10/12 recall on the first run. Treat these numbers as a development check, not an independent accuracy measure. The rules still miss heavy misspellings ("smel gas in kitchn" is classified Routine), which is a key reason the safety screen is backed by human review and why live Claude classification exists. No Claude evaluation has been run, because that needs paid API calls.

## Duplicate detection

Requests are compared only with others from the **same property and unit** within **14 days**, using Jaccard similarity of normalized words. The spec's starting threshold of 0.75 caught 1 of the 3 seeded re-reports (scores 0.80, 0.67, 0.40). I lowered it to 0.5, which catches 2 of the 3, while the most similar unrelated pair from the same unit scores 0.13. Matches are flagged for a person to review and are never merged automatically.

## Screenshots

Captured from the production build at 1440×900, 768×1024 and 390×844 in `docs/screenshots/` (regenerate with `npm run screenshots -- http://localhost:4318` while `vite preview` runs on that port).

## Project structure

```
src/
  pages/                 Inbox, NewRequest, WorkOrders, Analytics, ClassificationLab
  components/            layout shell, inbox list/detail, classification views, UI primitives
  state/                 WorkspaceContext (localStorage persistence, toasts, live status)
  lib/classification/    schema, safety rules, rule-based classifier, engine, Claude prompt
  lib/                   workflow, duplicates, analytics, evaluation, storage, API client
  data/                  properties, 40 demo seeds, 38 evaluation cases, saved Claude results (empty)
server/                  live endpoint handler and Claude classifier (server-only)
api/classify.ts          Vercel function
tests/unit, tests/e2e    Vitest and Playwright
docs/ARCHITECTURE.md     design notes
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the pipeline, the endpoint gates and the data model.

## Deploying to Vercel

1. Push the repository to GitHub and import it in Vercel (framework preset: Vite). `vercel.json` handles routing.
2. Leave every live-mode variable unset for a public demo. The app then runs entirely in rule-based mode.
3. To enable live mode on a private preview, set `ANTHROPIC_API_KEY`, `LIVE_CLASSIFICATION_ENABLED=true` and a long random `LIVE_CLASSIFICATION_ACCESS_TOKEN` in the Vercel project settings. Share the token only with reviewers.

## Limitations

- All data is synthetic and lives in one browser's `localStorage`. There are no accounts, no multi-user state and no backend database.
- Assignments, clarification requests and notifications are simulated. Nothing is sent to anyone.
- The rule-based classifier is keyword-based. It handles negation and hedging but not heavy misspellings or unusual phrasing.
- The evaluation set is small, synthetic and was used during development.
- Live Claude inference has **not** been verified end to end in this repository, because no paid API call was made. The Claude integration is covered only by mocked tests.
- The urgency policy is a demo policy, not a building code or legal standard.

## How this was built

This project was built with substantial help from an AI coding assistant (Claude). I set the requirements, product direction and review criteria. The assistant wrote much of the code, tests and documentation under that direction. The commit history reflects that collaboration.
