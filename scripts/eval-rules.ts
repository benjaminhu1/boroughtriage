import { EVALUATION_CASES } from "../src/data/evaluationCases.js";
import { classifyRuleBased } from "../src/lib/classification/engine.js";
import { evaluate } from "../src/lib/evaluation.js";
const s = evaluate(EVALUATION_CASES, (c) => classifyRuleBased({ description: c.description, context: c.context ?? {} }).classification);
console.log({ n: s.evaluated, trade: s.tradeAccuracy.toFixed(3), urgency: s.urgencyAccuracy.toFixed(3), recall: s.emergencyRecall, missed: s.emergenciesMissed, over: s.overEscalations });
for (const r of s.results) if (!r.tradeCorrect || !r.urgencyCorrect || r.clarificationCorrect === false) console.log(r.id, r.category, `exp ${r.expectedTrades[0]}/${r.expectedUrgency} got ${r.actualTrade}/${r.actualUrgency}`, r.clarificationCorrect === false ? "CLAR" : "", "|", r.description);
