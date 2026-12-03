/**
 * Browser client for the optional /api/classify endpoint. The browser never
 * sees an API key; it only sends request text (and, on deployments, a shared
 * access token kept in memory).
 */
import type { ClassificationOutcome } from "./classification/engine";
import type { ClassificationInput } from "./classification/schema";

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
    if (!body || typeof body !== "object" || !("classification" in body)) {
      throw new LiveClassificationError("The server returned an unexpected response.");
    }
    return body as ClassificationOutcome;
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
