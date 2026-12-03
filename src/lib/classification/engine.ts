/**
 * Classification pipeline shared by every mode:
 *
 *   validated input -> independent safety evaluation -> classifier suggestion
 *   -> evidence check -> deterministic safety overrides -> ClassificationOutcome
 *
 * The rule-based classifier runs fully offline. The Claude classifier (server
 * side, see /server) produces the "suggestion" step and then reuses finalize().
 */
import {
  type Classification,
  type ClassificationInput,
  type ClassificationSource,
  type ParsedClassificationInput,
  ClassificationInputSchema,
  validateClassification,
} from "./schema.js";
import { applySafetyOverrides, contextStatements, evaluateSafety, type SafetyReport } from "./safety.js";
import { classifyWithRules, type RuleSignal } from "./rules.js";
import { normalizeForComparison } from "./text.js";

export interface ClassificationOutcome {
  classification: Classification;
  source: ClassificationSource;
  safety: SafetyReport;
  /** Changes the deterministic safety layer made to the classifier's suggestion. */
  overrides: string[];
  /** Set when the safety rules disagreed with (and escalated) the classifier. */
  disagreement: string | null;
  /** Evidence quotes that did not appear in the submitted text and were removed. */
  removedEvidence: string[];
  /** Rule-based signals, for the Classification Lab. */
  signals: RuleSignal[];
  /** The model id for Claude results. */
  model?: string;
  generatedAt: string;
  /** Explanation shown with fallback results. */
  notice?: string;
}

export function parseInput(input: ClassificationInput): ParsedClassificationInput {
  return ClassificationInputSchema.parse(input);
}

/** Every string a quotation may legitimately come from. */
export function evidenceSources(input: ParsedClassificationInput): string[] {
  return [input.title ?? "", input.description, ...contextStatements(input.context)].filter(Boolean);
}

/**
 * Keep only evidence quotes that actually appear in the request (after
 * normalizing case, punctuation and whitespace). This blocks fabricated evidence.
 */
export function checkEvidence(evidence: string[], input: ParsedClassificationInput): { kept: string[]; removed: string[] } {
  const haystack = evidenceSources(input).map(normalizeForComparison).join(" | ");
  const kept: string[] = [];
  const removed: string[] = [];
  for (const quote of evidence) {
    const needle = normalizeForComparison(quote);
    if (needle.length > 0 && haystack.includes(needle)) kept.push(quote);
    else removed.push(quote);
  }
  return { kept, removed };
}

/** Apply the evidence check and safety overrides to any classifier's suggestion. */
export function finalizeClassification(
  suggestion: Classification,
  input: ParsedClassificationInput,
  safety: SafetyReport,
): Pick<ClassificationOutcome, "classification" | "overrides" | "disagreement" | "removedEvidence"> {
  const { kept, removed } = checkEvidence(suggestion.evidence, input);
  const overrides: string[] = [];
  let base: Classification = { ...suggestion, evidence: kept };
  if (removed.length > 0) {
    overrides.push(`${removed.length} evidence quote(s) did not match the submitted text and were removed.`);
    base = { ...base, requires_human_review: true };
  }
  const result = applySafetyOverrides(base, safety);
  overrides.push(...result.overrides);
  const disagreement = result.escalated
    ? `Classifier suggested ${suggestion.urgency}; deterministic safety rules require ${result.classification.urgency}. The higher priority was kept.`
    : null;
  return { classification: result.classification, overrides, disagreement, removedEvidence: removed };
}

/** Mode A: fully offline, deterministic classification. */
export function classifyRuleBased(
  rawInput: ClassificationInput,
  options: { source?: Extract<ClassificationSource, "rule-based" | "rule-based-fallback">; notice?: string; now?: Date } = {},
): ClassificationOutcome {
  const input = parseInput(rawInput);
  const safety = evaluateSafety(input);
  const { classification, signals } = classifyWithRules(input, safety);
  const final = finalizeClassification(classification, input, safety);

  // Fallback results always require manual review.
  const isFallback = options.source === "rule-based-fallback";
  const checked = validateClassification(
    isFallback ? { ...final.classification, requires_human_review: true } : final.classification,
  );
  if (!checked.ok) {
    // This would be a bug in the rules; surface it loudly in development and tests.
    throw new Error(`Rule-based classifier produced an invalid result: ${checked.errors.join("; ")}`);
  }

  return {
    ...final,
    classification: checked.data,
    source: options.source ?? "rule-based",
    safety,
    signals,
    generatedAt: (options.now ?? new Date()).toISOString(),
    notice: options.notice,
  };
}
