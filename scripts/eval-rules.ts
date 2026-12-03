/**
 * Rule-based evaluation. Offline, no API calls.
 *
 *   npm run eval:rules              development set (used while tuning the rules)
 *   npm run eval:rules -- --holdout held-out set (never tuned against)
 */
import { EVALUATION_CASES } from "../src/data/evaluationCases.js";
import { HOLDOUT_CASES } from "../src/data/holdoutCases.js";
import { classifyRuleBased } from "../src/lib/classification/engine.js";
import { evaluate } from "../src/lib/evaluation.js";

const holdout = process.argv.includes("--holdout");
const cases = holdout ? HOLDOUT_CASES : EVALUATION_CASES;
const s = evaluate(cases, (c) => classifyRuleBased({ description: c.description, context: c.context ?? {} }).classification);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const correct = (key: "tradeCorrect" | "urgencyCorrect") => s.results.filter((r) => r[key]).length;

console.log(`Rule-based classifier, ${holdout ? "HELD-OUT" : "development"} set (${s.evaluated} cases)`);
console.log(`  Trade accuracy:     ${pct(s.tradeAccuracy)} (${correct("tradeCorrect")}/${s.evaluated})`);
console.log(`  Urgency accuracy:   ${pct(s.urgencyAccuracy)} (${correct("urgencyCorrect")}/${s.evaluated})`);
console.log(
  `  Emergency recall:   ${s.emergencyRecall === null ? "n/a" : pct(s.emergencyRecall)} (${s.labeledEmergencies - s.emergenciesMissed}/${s.labeledEmergencies})`,
);
console.log(`  Missed emergencies: ${s.emergenciesMissed}`);
console.log(`  Over-escalations:   ${s.overEscalations}`);
console.log("Failures:");
for (const r of s.results) {
  if (!r.tradeCorrect || !r.urgencyCorrect || r.clarificationCorrect === false) {
    const tag = r.emergencyMissed ? "MISSED EMERGENCY " : r.overEscalated ? "OVER-ESCALATED " : "";
    console.log(
      `  ${r.id} [${r.category}] ${tag}expected ${r.expectedTrades[0]}/${r.expectedUrgency}, got ${r.actualTrade}/${r.actualUrgency}${r.clarificationCorrect === false ? " (clarification)" : ""} | ${r.description}`,
    );
  }
}
