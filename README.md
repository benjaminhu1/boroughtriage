# BoroughTriage

BoroughTriage is a maintenance inbox for residential property management. It suggests a trade and an urgency for each resident request, screens it for safety hazards and flags likely duplicates. A person still makes every decision.

**[Live demo](https://boroughtriage.vercel.app)**. The public demo uses rule-based classification only. It needs no API key, and live Claude classification is turned off.

> All properties, residents and requests are synthetic. This is a personal project, not a product, and it is not affiliated with any property-management company or software vendor. Do not use it to report a real emergency.

![Maintenance inbox with emergencies sorted first](docs/screenshots/inbox-desktop.png)

## Motivation

Maintenance requests arrive as free text, and "the cabinet hinge squeaks" sits in the same queue as "smel gas in kitchn". Someone has to read each one, pick the right trade and decide how fast to respond. If a request is rated too low, a hazard waits. If it is rated too high, on-call time and vendor budget go to routine work. BoroughTriage tests how much of that first pass software can take on safely: it explains every suggestion, leans toward escalating, and routes nothing until a coordinator approves it.

## Features

- **Inbox.** A request queue sorted by priority, with filters and search. Each request shows its classification, quoted evidence, triggered safety rules, possible duplicates and a decision trail.
- **New request.** An intake form. The classification is shown for review and editing before anything is saved.
- **Work orders.** A table that tracks each request from review to resolution, with status changes, reassignment and history.
- **Analytics.** Volume, emergency rate, resolution time and backlog by week, urgency, trade and property.
- **Classification Lab.** Runs any text through the classifier, shows the validated JSON, and reports the evaluation results.
- **Light and dark themes.** A toggle in the sidebar picks light, dark or the system setting, and the choice is saved in the browser.
- **Human review.** Nothing gets a work order until someone approves it. Downgrading an emergency requires a written reason. Contacting residents and vendors is only simulated, so nothing is ever sent.

| Emergency detail | Classified intake |
|---|---|
| ![Emergency request detail](docs/screenshots/inbox-emergency-detail-desktop.png) | ![New request after classification](docs/screenshots/new-request-classified-desktop.png) |
| **Work orders** | **Classification Lab** |
| ![Work order table](docs/screenshots/work-orders-desktop.png) | ![Classification Lab with evaluation results](docs/screenshots/classification-lab-desktop.png) |

More views, including tablet and phone sizes, are in [`docs/screenshots`](docs/screenshots).

## How classification works

1. **Validation.** Input is checked against a strict schema, and descriptions are capped at 2,000 characters.
2. **Safety screen.** Deterministic rules look for gas, carbon monoxide, fire, sparking, flooding, water near electrical fixtures, structural collapse, elevator entrapment and loss of heat. They account for negation ("no gas smell"), hedging and common misspellings.
3. **Suggestion.** The rule-based classifier runs in the browser and is the default. An optional server-side Claude classifier returns structured output that is validated against the same schema.
4. **Safety overrides.** The safety layer can only raise urgency. Emergencies go to on-call and always require review. Evidence quotes that do not appear in the request are removed.

Every result is labeled with its source: rule-based, live Claude, rule-based fallback or reviewer-entered. Likely duplicates are found by word similarity within the same unit over 14 days. They are flagged for review and never merged automatically. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the full pipeline, endpoint safeguards and data model.

## Tech stack

React 19, TypeScript, Vite, Tailwind CSS, Zod, Recharts and React Router, with the Instrument Sans typeface (SIL Open Font License). The optional server function uses the Anthropic TypeScript SDK. Tests use Vitest and Playwright, and the site is deployed on Vercel.

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests
npm run build        # type-check and production build
npm run test:e2e     # Playwright end-to-end tests (run the build first)
npm run eval:rules   # rule-based evaluation; add -- --holdout for the held-out set
```

Live Claude classification is optional and is billed per request. It stays off unless server-only environment variables are set (see `.env.example` and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#deployment)).

## Testing and evaluation

| Check | Result |
|---|---|
| Unit tests (Vitest) | 125 passing |
| End-to-end tests (Playwright) | 18 passing on the production build locally |
| Production build | Succeeds |

The Claude integration is covered only by tests that mock the Anthropic SDK. Those tests check the request flow and the fallbacks, not model accuracy.

| Classifier | Evaluation set | Trade | Urgency | Emergency recall | Missed emergencies |
|---|---|---|---|---|---|
| Rule-based | Development (38 cases) | 97.4% | 92.1% | 12/12 | 0 |
| Rule-based | **Held-out (48 cases)** | **87.5%** | **75.0%** | **13/19** | **6** |
| Claude | — | Not evaluated | Not evaluated | Not evaluated | Not evaluated |

- **Development set.** The rules were tuned against this set, so the held-out row is the realistic one.
- **Held-out set.** These cases were written after the rules were last changed and scored once. They produced one over-escalation, where a non-emergency was classified as an emergency.
- **Same process, not independent.** Both sets are synthetic, and they came out of the same AI-assisted development process as the classifier, so they were not independently authored.
- **Claude.** It has not been evaluated, because that requires paid API calls.

[docs/QA_AUDIT.md](docs/QA_AUDIT.md) lists the missed emergencies and the audit behind these numbers.

## Limitations

- **Missed emergencies.** The rule-based screen caught 13 of 19 emergencies in the held-out set. Unfamiliar misspellings, slang, unlisted hazards such as propane, and temperatures without units can get through. It is a first pass under human review, not a safety system.
- **Negation inside a phrase.** A negation within the matched words ("the CO alarm isn't going off") is not detected, so that request is over-escalated.
- **Over-cautious review flags.** Harmless mentions such as "gas stove" are sent to review.
- **Claude accuracy is unknown.** No paid API call has been made.
- **Single-browser data.** Data lives in the browser's `localStorage`. There are no user accounts, no backend database and no real notifications.
- **Illustrative policy.** The urgency policy is not a building code or legal standard.

## Development

BoroughTriage was developed with Claude Code for AI-assisted implementation, testing, and iteration, with a focus on structured classification, input validation, and human-in-the-loop workflows.
