/**
 * Classification schema: the single source of truth for every enum and for the
 * structured output that both classifiers (rule-based and Claude) must produce.
 *
 * NOTE: files under src/lib/classification are also imported by the serverless
 * function in /api, so they use relative imports with explicit ".js" extensions
 * (required by Node's ESM loader at runtime; TypeScript and Vite map them to .ts).
 */
import { z } from "zod";

export const TRADES = [
  "Plumbing",
  "Electrical",
  "HVAC",
  "Appliance",
  "Locksmith",
  "Elevator",
  "Pest Control",
  "General Maintenance",
  "Structural",
  "Other",
] as const;
export type Trade = (typeof TRADES)[number];

/** Ordered from most to least severe. Index order is used for comparisons. */
export const URGENCIES = ["Emergency", "Urgent", "Routine"] as const;
export type Urgency = (typeof URGENCIES)[number];

export const ASSIGNMENT_TEAMS = [
  "On-call Maintenance",
  "Plumbing Team",
  "Electrical Team",
  "HVAC Team",
  "General Maintenance",
  "External Specialist Review",
] as const;
export type AssignmentTeam = (typeof ASSIGNMENT_TEAMS)[number];

export const ISSUE_LOCATIONS = [
  "Kitchen",
  "Bathroom",
  "Bedroom",
  "Common area",
  "Exterior",
  "Mechanical room",
  "Other",
] as const;
export type IssueLocation = (typeof ISSUE_LOCATIONS)[number];

/** Returns a negative number when `a` is more severe than `b`. */
export function compareUrgency(a: Urgency, b: Urgency): number {
  return URGENCIES.indexOf(a) - URGENCIES.indexOf(b);
}

export function mostSevere(a: Urgency, b: Urgency): Urgency {
  return compareUrgency(a, b) <= 0 ? a : b;
}

/**
 * The structured classification. Field names use snake_case because this is
 * also the JSON shape requested from Claude.
 *
 * There is deliberately no numeric "confidence" field: a model-generated
 * percentage is not a calibrated probability. Uncertainty is expressed through
 * needs_clarification, clarifying_questions, rationale and requires_human_review.
 */
export const ClassificationSchema = z
  .object({
    trade: z.enum(TRADES),
    secondary_trades: z.array(z.enum(TRADES)).max(3),
    urgency: z.enum(URGENCIES),
    safety_hazard: z.boolean(),
    hazard_types: z.array(z.string().min(1).max(80)).max(5),
    needs_clarification: z.boolean(),
    clarifying_questions: z.array(z.string().min(1).max(200)).max(4),
    rationale: z.string().min(1).max(600),
    evidence: z.array(z.string().min(1).max(240)).max(5),
    suggested_assignment: z.enum(ASSIGNMENT_TEAMS),
    requires_human_review: z.boolean(),
  })
  .strict();

export type Classification = z.infer<typeof ClassificationSchema>;

/**
 * Cross-field rules checked after the shape is valid. These are kept separate
 * from the base schema so the base schema converts cleanly to JSON Schema for
 * the API's structured-output feature.
 */
export function findConsistencyProblems(c: Classification): string[] {
  const problems: string[] = [];
  if (c.needs_clarification && c.clarifying_questions.length === 0) {
    problems.push("needs_clarification is true but no clarifying_questions were provided");
  }
  if (c.secondary_trades.includes(c.trade)) {
    problems.push("secondary_trades repeats the primary trade");
  }
  if (c.urgency === "Emergency" && !c.requires_human_review) {
    problems.push("Emergency classifications must require human review");
  }
  return problems;
}

/** Strict validation: shape + cross-field consistency. */
export function validateClassification(
  value: unknown,
): { ok: true; data: Classification } | { ok: false; errors: string[] } {
  const parsed = ClassificationSchema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  const problems = findConsistencyProblems(parsed.data);
  if (problems.length > 0) return { ok: false, errors: problems };
  return { ok: true, data: parsed.data };
}

/** Input accepted by both classifiers and by the /api/classify endpoint. */
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_TITLE_LENGTH = 120;

export const RequestContextSchema = z
  .object({
    activeLeak: z.boolean().optional(),
    noHeat: z.boolean().optional(),
    visibleSmoke: z.boolean().optional(),
    electricalSparking: z.boolean().optional(),
  })
  .strict();
export type RequestContext = z.infer<typeof RequestContextSchema>;

export const ClassificationInputSchema = z
  .object({
    title: z.string().trim().max(MAX_TITLE_LENGTH).optional().default(""),
    description: z
      .string()
      .trim()
      .min(1, "Description is required.")
      .max(MAX_DESCRIPTION_LENGTH, `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`),
    location: z.enum(ISSUE_LOCATIONS).optional(),
    duration: z.string().trim().max(80).optional(),
    context: RequestContextSchema.optional().default({}),
  })
  .strict();
export type ClassificationInput = z.input<typeof ClassificationInputSchema>;
export type ParsedClassificationInput = z.output<typeof ClassificationInputSchema>;

export const CLASSIFICATION_SOURCES = [
  "rule-based",
  "claude-live",
  "claude-saved",
  "rule-based-fallback",
  "reviewer",
] as const;
export type ClassificationSource = (typeof CLASSIFICATION_SOURCES)[number];

export const SOURCE_LABELS: Record<ClassificationSource, string> = {
  "rule-based": "Rule-based classification",
  "claude-live": "Live Claude classification",
  "claude-saved": "Saved Claude classification — not a live API call",
  "rule-based-fallback": "Rule-based fallback (Claude unavailable)",
  reviewer: "Reviewer-entered classification",
};
