# Classification engine QA audit (December 2026)

This is an adversarial review of the classification pipeline. No paid API calls were made. The Claude path was exercised only with a mocked SDK.

## Method

1. **Adversarial probes.** 53 hand-written inputs went through the rule-based engine. They covered misspellings, rephrasings, negated hazards, multi-issue requests, prompt injection, vague or incomplete text, and a form checkbox. A further 15 benign inputs checked for over-escalation.
2. **Mocked Claude responses.** The live path was fed nine kinds of bad model output: null, a string, an uppercase enum, an extra field, a missing clarifying question, invented evidence, an Emergency without review, a wrong team, and output that obeyed an injected instruction.
3. **Security and workflow review.** The audit grepped the production bundle for secrets and checked the endpoint gates, outbound network calls, source labels and the review gates in `workflow.ts`.
4. **Held-out evaluation.** After the fixes, a new 48-case labeled set was written, frozen and scored once (see the README).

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

The 53 probes all pass after the fixes, but they were written by the same author as the fixes. Treat that as a regression check, not evidence of accuracy.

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
