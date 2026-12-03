/**
 * Mode B: live Claude classification (server-side only).
 *
 * Pipeline: validated input -> independent safety evaluation -> Claude with
 * structured output -> Zod validation (+ at most one retry for malformed output)
 * -> evidence check -> deterministic safety overrides.
 *
 * If the provider fails (auth, rate limit, timeout, outage, refusal, or
 * malformed output twice) the result is a clearly labeled RULE-BASED FALLBACK
 * that requires manual review. Fallback output is never labeled as Claude output.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  type ClassificationOutcome,
  classifyRuleBased,
  finalizeClassification,
} from "../src/lib/classification/engine.js";
import { buildUserMessage, SYSTEM_PROMPT } from "../src/lib/classification/prompt.js";
import { evaluateSafety } from "../src/lib/classification/safety.js";
import {
  type Classification,
  ClassificationSchema,
  compareUrgency,
  mostSevere,
  type ParsedClassificationInput,
  URGENCIES,
  type Urgency,
  validateClassification,
} from "../src/lib/classification/schema.js";

export const DEFAULT_MODEL = "claude-opus-5-5";
export const REQUEST_TIMEOUT_MS = 45_000;
const MAX_OUTPUT_TOKENS = 8_000;

/** Models that accept the server-side refusal fallback parameter. */
const SERVER_FALLBACK_MODELS = /^claude-(?:opus-5-5|opus-5|sonnet-5-5|fable-5(?:-[12])?)$/;

/** The narrow slice of the SDK response this module reads (lets tests inject a fake). */
export interface ParsedResponse {
  parsed_output: unknown;
  stop_reason: string | null;
  model: string;
}
export type ParseFunction = (params: ReturnType<typeof buildRequestParams>) => Promise<ParsedResponse>;

export function buildRequestParams(input: ParsedClassificationInput, model: string) {
  const useServerFallback = SERVER_FALLBACK_MODELS.test(model);
  return {
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user" as const, content: buildUserMessage(input) }],
    output_config: {
      // Classification is a short task; medium effort keeps cost and latency modest.
      effort: "medium" as const,
      format: betaZodOutputFormat(ClassificationSchema),
    },
    // If a safety classifier declines the request, the API retries it on a
    // fallback model inside the same call; the served model is recorded.
    ...(useServerFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  };
}

/** Production parse function backed by the official SDK. */
export function createSdkParse(apiKey: string): ParseFunction {
  // maxRetries: 0 — retry policy is handled below (never retry auth or rate-limit errors).
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: REQUEST_TIMEOUT_MS });
  return async (params) => {
    const response = await client.beta.messages.parse(params);
    return { parsed_output: response.parsed_output, stop_reason: response.stop_reason, model: response.model };
  };
}

function fallback(input: ParsedClassificationInput, reason: string, modelUrgency?: Urgency): ClassificationOutcome {
  const outcome = classifyRuleBased(input, {
    source: "rule-based-fallback",
    notice: `Claude classification was unavailable (${reason}). This is a rule-based fallback and requires manual review.`,
  });
  // A rejected model output can still carry the only emergency signal (for
  // example a misspelled hazard the rules miss). Never let the fallback quietly
  // land lower than the urgency the model proposed: escalate only, and say so.
  if (modelUrgency && compareUrgency(modelUrgency, outcome.classification.urgency) < 0) {
    const from = outcome.classification.urgency;
    const c: Classification = { ...outcome.classification, urgency: modelUrgency, requires_human_review: true };
    if (modelUrgency === "Emergency") c.suggested_assignment = "On-call Maintenance";
    const note = `Urgency raised from ${from} to ${modelUrgency}: the rejected model output proposed ${modelUrgency}, and a fallback never lowers it.`;
    return {
      ...outcome,
      classification: c,
      overrides: [...outcome.overrides, note],
      disagreement: `Rule-based fallback suggested ${from}; the rejected model output proposed ${modelUrgency}. The higher priority was kept.`,
    };
  }
  return outcome;
}

/** Read a usable urgency from output that failed validation (case-insensitive, enum only). */
export function salvageUrgency(output: unknown): Urgency | undefined {
  if (!output || typeof output !== "object") return undefined;
  const raw = (output as Record<string, unknown>).urgency;
  if (typeof raw !== "string") return undefined;
  return URGENCIES.find((u) => u.toLowerCase() === raw.trim().toLowerCase());
}

/**
 * Fix consistency problems in a shape-valid output in the cautious direction
 * instead of discarding it: an Emergency always gets human review, a missing
 * clarifying question gets a generic one, and a repeated trade is dropped.
 */
export function repairConsistency(c: Classification): { classification: Classification; repairs: string[] } {
  const repairs: string[] = [];
  const next: Classification = { ...c, secondary_trades: [...c.secondary_trades], clarifying_questions: [...c.clarifying_questions] };
  if (next.urgency === "Emergency" && !next.requires_human_review) {
    next.requires_human_review = true;
    repairs.push("Model returned an Emergency without human review; review was required.");
  }
  if (next.needs_clarification && next.clarifying_questions.length === 0) {
    next.clarifying_questions = ["Please describe the problem in more detail."];
    next.requires_human_review = true;
    repairs.push("Model asked for clarification without a question; a generic question was added.");
  }
  if (next.secondary_trades.includes(next.trade)) {
    next.secondary_trades = next.secondary_trades.filter((t) => t !== next.trade);
    repairs.push("Model repeated the primary trade in secondary trades; the duplicate was removed.");
  }
  return { classification: next, repairs };
}

/** Describe an SDK error without echoing request content or credentials. */
export function describeProviderError(error: unknown): { reason: string; retryable: boolean } {
  if (error instanceof Anthropic.AuthenticationError) return { reason: "authentication failed", retryable: false };
  if (error instanceof Anthropic.PermissionDeniedError) return { reason: "permission denied", retryable: false };
  if (error instanceof Anthropic.RateLimitError) return { reason: "rate limited", retryable: false };
  if (error instanceof Anthropic.APIConnectionTimeoutError) return { reason: "request timed out", retryable: false };
  if (error instanceof Anthropic.APIConnectionError) return { reason: "provider unreachable", retryable: false };
  if (error instanceof Anthropic.BadRequestError) return { reason: "request rejected by provider", retryable: false };
  if (error instanceof Anthropic.APIError) return { reason: `provider error ${error.status ?? ""}`.trim(), retryable: false };
  // Anything else (e.g. the SDK failing to parse the JSON into the schema) is treated as malformed output.
  return { reason: "malformed output", retryable: true };
}

export async function classifyWithClaude(
  input: ParsedClassificationInput,
  deps: { parse: ParseFunction; model: string; now?: () => Date; log?: (message: string) => void },
): Promise<ClassificationOutcome> {
  const log = deps.log ?? ((m: string) => console.warn(`[classify] ${m}`));
  const safety = evaluateSafety(input);
  const params = buildRequestParams(input, deps.model);
  let lastProblem = "unknown";
  // The most severe urgency any rejected output proposed (escalation only).
  let rejectedUrgency: Urgency | undefined;
  const noteRejected = (output: unknown) => {
    const u = salvageUrgency(output);
    if (u) rejectedUrgency = rejectedUrgency ? mostSevere(rejectedUrgency, u) : u;
  };

  // At most two attempts, and the second only for malformed/truncated output.
  for (let attempt = 1; attempt <= 2; attempt++) {
    let response: ParsedResponse;
    try {
      response = await deps.parse(params);
    } catch (error) {
      const { reason, retryable } = describeProviderError(error);
      if (!retryable) {
        log(`provider failure: ${reason}`);
        return fallback(input, reason, rejectedUrgency);
      }
      lastProblem = reason;
      continue;
    }

    if (response.stop_reason === "refusal") {
      log("model declined the request");
      return fallback(input, "the model declined to classify this request", rejectedUrgency);
    }
    if (response.stop_reason === "max_tokens") {
      lastProblem = "output was truncated";
      noteRejected(response.parsed_output);
      continue;
    }

    // Shape first; cross-field problems are repaired cautiously rather than
    // discarded, so a correct Emergency is not lost over a missing flag.
    const shape = ClassificationSchema.safeParse(response.parsed_output);
    if (!shape.success) {
      lastProblem = `schema validation failed: ${shape.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; ")}`;
      noteRejected(response.parsed_output);
      continue;
    }
    const { classification: repaired, repairs } = repairConsistency(shape.data);
    const checked = validateClassification(repaired);
    if (!checked.ok) {
      lastProblem = `schema validation failed: ${checked.errors.slice(0, 3).join("; ")}`;
      noteRejected(response.parsed_output);
      continue;
    }

    const final = finalizeClassification(checked.data, input, safety);
    return {
      ...final,
      overrides: [...repairs, ...final.overrides],
      source: "claude-live",
      safety,
      signals: [],
      model: response.model,
      generatedAt: (deps.now?.() ?? new Date()).toISOString(),
    };
  }

  log(`malformed output after retry: ${lastProblem}`);
  return fallback(input, `malformed output after one retry: ${lastProblem}`, rejectedUrgency);
}
