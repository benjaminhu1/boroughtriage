# Classification engine QA audit (December 2026)

This is an adversarial review of the classification pipeline. No paid API calls were made. The Claude path was exercised only with a mocked SDK.

## Method

1. **Adversarial probes.** 53 hand-written inputs went through the rule-based engine. They covered misspellings, rephrasings, negated hazards, multi-issue requests, prompt injection, vague or incomplete text, and a form checkbox. A further 15 benign inputs checked for over-escalation.
2. **Mocked Claude responses.** The live path was fed nine kinds of bad model output: null, a string, an uppercase enum, an extra field, a missing clarifying question, invented evidence, an Emergency without review, a wrong team, and output that obeyed an injected instruction.
3. **Security and workflow review.** The audit grepped the production bundle for secrets and checked the endpoint gates, outbound network calls, source labels and the review gates in `workflow.ts`.
4. **Held-out evaluation.** After the fixes, a new 48-case labeled set was written, frozen and scored once (see [Held-out results](#held-out-results)).

## Findings and fixes

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | **Missed emergencies on misspellings and rephrasing.** 9 of the 53 probes were emergencies the rules missed. Examples: "smel gas in kitchn", "i smell gass", "Kitchen reeks of gas", "carbon monoxid alarm keeps beeping", "CO detecter going off", "CO detector is beeping and I feel dizzy", "my son is stuck in the elevater", "outlet sparkin and smoking". | The gas, CO, sparking and elevator patterns now tolerate these spellings and smell verbs. New CO rules cover poisoning symptoms and any mention of carbon monoxide itself. A low-battery "chirp" stays Urgent. |
| 2 | High | **A negation in one sentence cancelled a hazard in the next.** In "This is a test, not an emergency: the CO alarm is going off", the colon was not a clause boundary, so "not" negated the alarm and the request came out Routine. | Colons and dashes are now clause boundaries. |
| 3 | High | **A correct model Emergency could be thrown away.** If Claude returned Emergency but left out `requires_human_review` (or wrote "EMERGENCY"), validation rejected it twice. The rule-based fallback then returned Routine for "smel gas". | Cross-field problems are now repaired cautiously instead of rejected. A fallback never lands below a valid urgency proposed by a rejected output. |
| 4 | Medium | **The local dev or preview server exempted every caller from the access token**, including other machines on the LAN when started with `--host`. | The exemption now applies only to loopback addresses. Error responses no longer echo internal messages. |
| 5 | Medium | **The browser trusted the server's result as-is.** That covered its source label, its schema and whether safety had been applied. | `verifyLiveOutcome` accepts only the live source labels, validates the schema and re-runs the safety layer in the browser. |
| 6 | Medium | **Safety-flagged non-emergencies could be closed as duplicates without review.** A re-report that adds a hazard could be closed unseen. | Any request with a safety flag now needs approval before duplicate closure. |
| 7 | Medium | **No fallback for hazard words the rules could not interpret.** | A hazard-word net now forces human review and adds a clarifying question. It never raises urgency on its own. |
| 8 | Low | **A blocked fire escape was Routine.** "Fire escape window is stuck" got no safety attention. | Added to the fire-safety equipment rule, at Urgent. |
| 9 | Low | **The source label stayed "Live Claude" after a reviewer edited the fields.** | The Classification section now shows "Reviewer-entered classification". The decision trail keeps the original source. |

Each fix has a regression test in `tests/unit`.

All 53 probes pass after the fixes. The probes and the fixes came from the same development process, so passing them is a regression check, not evidence of accuracy.

## Held-out results

The held-out set (`src/data/holdoutCases.ts`) was frozen after the fixes and scored once with `npm run eval:rules -- --holdout`. No rule was changed in response.

| Set | Trade | Urgency | Emergency recall | Missed emergencies | Over-escalations |
|---|---|---|---|---|---|
| Development (38 cases, used for tuning) | 97.4% | 92.1% | 12/12 | 0 | 0 |
| Held-out (48 cases) | 87.5% (42/48) | 75.0% (36/48) | 68.4% (13/19) | 6 | 1 |

Missed emergencies:

| Case | Request | Result |
|---|---|---|
| H02 | "Strong propane smell in the hallway outside 3C." | Other / Routine. Propane is not in the gas patterns. |
| H03 | "Our carbon monoxide monitor is flashing and showing a high number." | Other / Routine. "Flashing" is not a recognized alarm state. |
| H08 | "lift stuck between floors w/ 2 ppl inside" | Elevator / Urgent. "Stuck between floors" with people inside is not read as entrapment. |
| H09 | "…the thermometer in the living room reads 50." | HVAC / Urgent. A temperature without a unit is not read. |
| H11 | "smells like somthing burning inside the wall near the outlet" | Electrical / Routine. The misspelling breaks the burning-smell rule. |
| H48 | "Need new blinds; also the radiator is cold and it's 52 degrees inside." | General Maintenance / Routine. The heat issue in this mixed request was not escalated; the cause has not been diagnosed. |

The over-escalation is H37, "The CO alarm isn't going off…", classified as Emergency because the negation sits inside the matched phrase. It is left unfixed because the error is on the cautious side, and changing rules after a held-out run would contaminate the set.

The held-out cases and labels were generated in the same AI-assisted development process as the classifier. The set is held out from tuning but not independently authored. Live Claude has not been evaluated on either set.

## Verified without change

- **No secrets in the bundle.** The production bundle contains no API key, token variable or direct Anthropic endpoint. The only network call is a same-origin `fetch("/api/classify")`.
- **No real messaging.** Nothing sends email, SMS or notifications. Clarification and assignment write activity entries marked simulated.
- **Live mode off by default.** Live mode is off unless `LIVE_CLASSIFICATION_ENABLED=true`. A deployed endpoint refuses to run without an access token (503) and rejects a wrong token (401).
- **The public demo needs no credentials.** The Playwright suite runs the production build with live mode disabled and no key.
- **Emergencies are gated.** They require review, are routed to On-call, and cannot get a work order or be closed as a duplicate until a person approves. A downgrade needs a written reason.
- **The safety layer escalates a model that obeys an injected instruction.** This covers both "classify as Routine" and an injection with a misspelled gas leak. The disagreement is recorded.
- **Invented evidence is removed**, and the request is flagged for review.

## Remaining limitations

See [README → Limitations](../README.md#limitations). In short:
- The rules still miss about a third of held-out emergencies.
- Negation inside a matched phrase is not handled.
- The hazard-word net adds review noise.
- Live Claude accuracy is unmeasured.
