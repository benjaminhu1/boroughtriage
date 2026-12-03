/**
 * Browser client for the optional /api/classify endpoint. The browser never
 * sees an API key; it only sends request text (and, on deployments, a shared
 * access token kept in memory).
 */
import { type ClassificationOutcome, finalizeClassification, parseInput } from "./classification/engine.js";
import { evaluateSafety } from "./classification/safety.js";
import { type ClassificationInput, validateClassification } from "./classification/schema.js";
import { unique } from "./classification/text.js";

const LIVE_SOURCES = new Set(["claude-live", "rule-based-fallback"]);

/**
 * Never trust the server response on its own: check the source label and the
 * schema, then re-run the deterministic safety layer in the browser. Safety can
 * only escalate, so this is a no-op for a well-behaved server and a guard
 * against a misconfigured or tampered one.
 */
export function verifyLiveOutcome(body: unknown, input: ClassificationInput): ClassificationOutcome {
  if (!body || typeof body !== "object") throw new LiveClassificationError("The server returned an unexpected response.");
  const outcome = body as Partial<ClassificationOutcome>;
  if (typeof outcome.source !== "string" || !LIVE_SOURCES.has(outcome.source)) {
    throw new LiveClassificationError("The server returned a result with an unexpected source label.");
  }
  const checked = validateClassification(outcome.classification);
  if (!checked.ok) throw new LiveClassificationError("The server returned an invalid classification.");

  const parsed = parseInput(input);
  const safety = evaluateSafety(parsed);
  const final = finalizeClassification(checked.data, parsed, safety);
  const classification =
    outcome.source === "rule-based-fallback" ? { ...final.classification, requires_human_review: true } : final.classification;
  return {
    classification,
    source: outcome.source,
    safety,
    overrides: unique([...(Array.isArray(outcome.overrides) ? outcome.overrides.filter((o) => typeof o === "string") : []), ...final.overrides]),
    disagreement: (typeof outcome.disagreement === "string" ? outcome.disagreement : null) ?? final.disagreement,
    removedEvidence: unique([
      ...(Array.isArray(outcome.removedEvidence) ? outcome.removedEvidence.filter((o) => typeof o === "string") : []),
      ...final.removedEvidence,
    ]),
    signals: [],
    model: outcome.source === "claude-live" && typeof outcome.model === "string" ? outcome.model.slice(0, 80) : undefined,
    generatedAt: typeof outcome.generatedAt === "string" ? outcome.generatedAt : new Date().toISOString(),
    notice: typeof outcome.notice === "string" ? outcome.notice : undefined,
  };
}

export interface LiveStatus {
  liveEnabled: boolean;
  accessTokenRequired: boolean;
  model: string | null;
  message: string;
}

export const UNAVAILABLE_STATUS: LiveStatus = {
  liveEnabled: false,
  accessTokenRequired: false,
  model: null,
  message: "The classification server is not running (static demo). Rule-based classification still works.",
};

export async function fetchLiveStatus(signal?: AbortSignal): Promise<LiveStatus> {
  try {
    const res = await fetch("/api/classify", { method: "GET", signal });
    if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) return UNAVAILABLE_STATUS;
    const body = (await res.json()) as Partial<LiveStatus>;
    if (typeof body.liveEnabled !== "boolean") return UNAVAILABLE_STATUS;
    return {
      liveEnabled: body.liveEnabled,
      accessTokenRequired: Boolean(body.accessTokenRequired),
      model: body.model ?? null,
      message: body.message ?? "",
    };
  } catch {
    return UNAVAILABLE_STATUS;
  }
}

export class LiveClassificationError extends Error {}

const CLIENT_TIMEOUT_MS = 60_000;

export async function classifyLive(input: ClassificationInput, accessToken: string): Promise<ClassificationOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch("/api/classify", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(accessToken ? { "x-boroughtriage-access-token": accessToken } : {}),
      },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const message = body && typeof body.message === "string" ? body.message : `Server responded with ${res.status}.`;
      throw new LiveClassificationError(message);
    }
    return verifyLiveOutcome(body, input);
  } catch (error) {
    if (error instanceof LiveClassificationError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new LiveClassificationError("Live classification timed out after 60 seconds.");
    }
    throw new LiveClassificationError("Could not reach the classification server.");
  } finally {
    clearTimeout(timer);
  }
}
