# CLAUDE.md

Guidance for AI coding assistants working in this repository.

## Commands

- `npm run dev`: Vite dev server; also serves `/api/classify` through the `localApi` plugin in `vite.config.ts`
- `npm run typecheck`: `tsc --noEmit`
- `npm test`: Vitest unit tests (`tests/unit`)
- `npm run build && npm run test:e2e`: Playwright against `vite preview`. Set `PLAYWRIGHT_CHANNEL=msedge` (or `chrome`) to use an installed browser.
- `npm run eval:rules`: prints rule-based evaluation metrics and every miss

## Hard rules

- Never put an Anthropic API key in client code or in a `VITE_`-prefixed variable. Server-only variables: `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `LIVE_CLASSIFICATION_ENABLED`, `LIVE_CLASSIFICATION_ACCESS_TOKEN`.
- Live mode stays off by default. A deployed endpoint must require an access token (`classifyHandler.ts` enforces this; keep it).
- Do not run `scripts/run-claude-evaluation.ts` or any command that calls the Anthropic API without the repository owner's explicit approval. It costs money.
- Never hand-write Claude outputs into `src/data/saved-claude-results.json`. Only the evaluation script writes it.
- The safety layer (`src/lib/classification/safety.ts`) may only raise urgency. Do not add a path that lets a model or rule lower it.
- Contact actions stay simulated. Nothing sends email, SMS or notifications.
- All requests, residents and properties are synthetic. Do not add real tenant data.
- Do not claim tests passed or live inference worked unless you ran them.

## Conventions

- Shared modules under `src/lib`, `src/data` and `src/types` import each other with a `.js` extension, because the Vercel function loads them as native ES modules. UI files (`src/pages`, `src/components`, `src/state`) import without extensions.
- Business rules live in pure functions (`src/lib/workflow.ts`, `analytics.ts`, `duplicates.ts`). React files only wire them up. Add unit tests next to the existing ones when you change a rule.
- Colors come from the Tailwind theme tokens in `src/index.css`. Urgency colors carry meaning, so always pair them with a text label.
- Changes to the demo seeds alter the e2e expectations (KPI counts, IDs). Run both test suites.
- If you change the rule-based classifier, run `npm run eval:rules` and record the before and after numbers in the README. The development set (`evaluationCases.ts`) was used during tuning, so do not present it as independent validation.
- Never change rules in response to a held-out failure (`holdoutCases.ts`, `npm run eval:rules -- --holdout`). Add a similar case to the development set instead, and if you do tune on a held-out finding, say the held-out set is no longer held out.
