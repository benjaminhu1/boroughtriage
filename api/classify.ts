/**
 * Vercel Function: GET returns live-mode status, POST classifies with Claude.
 * All logic lives in server/classifyHandler.ts. Live mode is disabled unless the
 * server-only environment variables described in .env.example are set.
 */
import { handleClassify } from "../server/classifyHandler.js";

export function GET(request: Request): Promise<Response> {
  return handleClassify(request, process.env, { isLocalDev: false });
}

export function POST(request: Request): Promise<Response> {
  return handleClassify(request, process.env, { isLocalDev: false });
}
