/**
 * HTTP handler for /api/classify, shared by the Vercel function (api/classify.ts)
 * and the local Vite dev/preview middleware (vite.config.ts).
 *
 * Live classification is OFF unless LIVE_CLASSIFICATION_ENABLED === "true" and an
 * API key is configured. Outside local development it additionally requires a
 * shared access token, so a public deployment never exposes an unauthenticated
 * paid inference endpoint. (A shared token is a minimal gate, not a spending
 * limit: public use would also need real rate limiting and a provider-side budget.)
 */
import { timingSafeEqual } from "node:crypto";
import { ClassificationInputSchema } from "../src/lib/classification/schema.js";
import { classifyWithClaude, createSdkParse, DEFAULT_MODEL, type ParseFunction } from "./claudeClassifier.js";

export interface ServerEnv {
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  LIVE_CLASSIFICATION_ENABLED?: string;
  LIVE_CLASSIFICATION_ACCESS_TOKEN?: string;
}

export interface HandlerOptions {
  /** True only for the local Vite server, where the access token is optional. */
  isLocalDev: boolean;
  /** Injected in tests to avoid real API calls. */
  createParse?: (apiKey: string) => ParseFunction;
}

/** True for connections from this machine. Used by the local Vite server only. */
export function isLoopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

export const MAX_BODY_BYTES = 8 * 1024;
export const ACCESS_TOKEN_HEADER = "x-boroughtriage-access-token";

export interface LiveStatus {
  liveEnabled: boolean;
  accessTokenRequired: boolean;
  model: string | null;
  message: string;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function liveStatus(env: ServerEnv, options: HandlerOptions): LiveStatus {
  const enabled = env.LIVE_CLASSIFICATION_ENABLED === "true";
  const hasKey = Boolean(env.ANTHROPIC_API_KEY);
  const hasToken = Boolean(env.LIVE_CLASSIFICATION_ACCESS_TOKEN);
  const model = env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL;
  if (!enabled) return { liveEnabled: false, accessTokenRequired: false, model: null, message: "Live Claude classification is disabled on this server." };
  if (!hasKey) return { liveEnabled: false, accessTokenRequired: false, model: null, message: "Live mode is enabled but no API key is configured on the server." };
  if (!options.isLocalDev && !hasToken) {
    return { liveEnabled: false, accessTokenRequired: true, model: null, message: "Live mode requires LIVE_CLASSIFICATION_ACCESS_TOKEN on deployed environments." };
  }
  return { liveEnabled: true, accessTokenRequired: hasToken, model, message: "Live Claude classification is available." };
}

function tokensMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handleClassify(request: Request, env: ServerEnv, options: HandlerOptions): Promise<Response> {
  const status = liveStatus(env, options);

  if (request.method === "GET") return json(200, status);
  if (request.method !== "POST") return json(405, { error: "method_not_allowed", message: "Use GET or POST." });

  if (!status.liveEnabled) return json(503, { error: "live_disabled", message: status.message });

  if (status.accessTokenRequired) {
    const provided = request.headers.get(ACCESS_TOKEN_HEADER) ?? "";
    if (!provided || !tokensMatch(provided, env.LIVE_CLASSIFICATION_ACCESS_TOKEN ?? "")) {
      return json(401, { error: "unauthorized", message: "A valid access token is required for live classification." });
    }
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return json(413, { error: "too_large", message: "Request body is too large." });

  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return json(413, { error: "too_large", message: "Request body is too large." });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "invalid_json", message: "Request body must be JSON." });
  }

  const parsed = ClassificationInputSchema.safeParse(body);
  if (!parsed.success) {
    return json(400, {
      error: "invalid_input",
      message: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
    });
  }

  const parse = (options.createParse ?? createSdkParse)(env.ANTHROPIC_API_KEY!);
  const outcome = await classifyWithClaude(parsed.data, { parse, model: status.model ?? DEFAULT_MODEL });
  return json(200, outcome);
}
