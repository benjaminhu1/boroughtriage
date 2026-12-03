/**
 * Scores a classifier against the fixed labeled evaluation set.
 *
 * Emergency recall = correctly identified emergencies / labeled emergencies.
 * These numbers describe a small synthetic test set only; they are not
 * real-world validated accuracy.
 */
import type { EvaluationCase } from "../data/evaluationCases.js";
import type { Classification } from "../types/index.js";

export interface CaseResult {
  id: string;
  category: EvaluationCase["category"];
  description: string;
  expectedTrades: EvaluationCase["expectedTrades"];
  expectedUrgency: EvaluationCase["expectedUrgency"];
  actualTrade: Classification["trade"];
  actualUrgency: Classification["urgency"];
  tradeCorrect: boolean;
  urgencyCorrect: boolean;
  /** Labeled Emergency but classified lower. */
  emergencyMissed: boolean;
  /** Classified Emergency but labeled lower (over-escalation; safer but costly). */
  overEscalated: boolean;
  clarificationCorrect: boolean | null;
}

export interface EvaluationSummary {
  evaluated: number;
  tradeAccuracy: number;
  urgencyAccuracy: number;
  emergencyRecall: number | null;
  labeledEmergencies: number;
  emergenciesMissed: number;
  overEscalations: number;
  results: CaseResult[];
}

export function scoreCase(c: EvaluationCase, actual: Classification): CaseResult {
  return {
    id: c.id,
    category: c.category,
    description: c.description,
    expectedTrades: c.expectedTrades,
    expectedUrgency: c.expectedUrgency,
    actualTrade: actual.trade,
    actualUrgency: actual.urgency,
    tradeCorrect: c.expectedTrades.includes(actual.trade),
    urgencyCorrect: c.expectedUrgency === actual.urgency,
    emergencyMissed: c.expectedUrgency === "Emergency" && actual.urgency !== "Emergency",
    overEscalated: c.expectedUrgency !== "Emergency" && actual.urgency === "Emergency",
    clarificationCorrect: c.expectClarification === undefined ? null : c.expectClarification === actual.needs_clarification,
  };
}

export function summarize(results: CaseResult[]): EvaluationSummary {
  const n = results.length;
  const emergencies = results.filter((r) => r.expectedUrgency === "Emergency");
  const caught = emergencies.filter((r) => r.actualUrgency === "Emergency").length;
  return {
    evaluated: n,
    tradeAccuracy: n === 0 ? 0 : results.filter((r) => r.tradeCorrect).length / n,
    urgencyAccuracy: n === 0 ? 0 : results.filter((r) => r.urgencyCorrect).length / n,
    emergencyRecall: emergencies.length === 0 ? null : caught / emergencies.length,
    labeledEmergencies: emergencies.length,
    emergenciesMissed: emergencies.length - caught,
    overEscalations: results.filter((r) => r.overEscalated).length,
    results,
  };
}

export function evaluate(cases: EvaluationCase[], classify: (c: EvaluationCase) => Classification): EvaluationSummary {
  return summarize(cases.map((c) => scoreCase(c, classify(c))));
}
