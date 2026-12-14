export const runtime = "nodejs";

import {
  isAllowedOrigin,
  getClientIp,
  checkRateLimit,
  dailyLimitResponse,
  checkGroqConfig,
  streamCompletion,
  errorResponse,
} from "@/lib/groq";
import { buildFollowUpMessages, parseFollowUpRequest, MAX_FOLLOW_UPS } from "./prompt";

export async function POST(request: Request) {
  if (!isAllowedOrigin(request.headers.get("origin"))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", 400);
  }

  // Validate before touching the daily allowance: rejected requests are free.
  const body = parseFollowUpRequest(raw);
  if (!body) return errorResponse("INVALID_REQUEST", 400);
  if (body.history.length >= MAX_FOLLOW_UPS) return errorResponse("FOLLOW_UP_LIMIT", 400);

  const configError = checkGroqConfig();
  if (configError) return configError;

  const { allowed, remaining } = checkRateLimit(getClientIp(request));
  if (!allowed) return dailyLimitResponse();

  // Reasoning models (e.g. gpt-oss) spend part of max_tokens on hidden
  // reasoning, so this is a ceiling, not the expected size: the prompt asks
  // for 3–5 sentences.
  return streamCompletion(buildFollowUpMessages(body), { maxTokens: 1500, remaining });
}
