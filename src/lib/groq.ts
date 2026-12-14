import Groq from "groq-sdk";

// Shared Groq plumbing for every AI route (/api/reading, /api/reading/follow-up):
// model fallback chain, structured errors, the per-IP daily limit and CORS.
// Module-level state (rateLimitMap) is shared by every route in the same
// server instance, so readings and follow-ups draw from one daily allowance.

// --- Model configuration (env-driven) ---
// GROQ_MODELS is a comma-separated list of Groq model IDs, ordered by priority
// (first = primary, rest = fallbacks). There is deliberately NO hardcoded
// default: a missing config must fail loudly instead of silently reaching for a
// model that may not exist either.
export const MODEL_CHAIN = (process.env.GROQ_MODELS ?? "")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

/** Thrown when every model in MODEL_CHAIN reported model_not_found / 404. */
class AllModelsUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("ALL_MODELS_UNAVAILABLE");
    this.name = "AllModelsUnavailableError";
    this.cause = cause;
  }
}

/**
 * Only "model does not exist / no access" may trigger a fallback. Rate limits,
 * auth failures, oversized payloads and context-length errors must bubble up
 * untouched — cycling the whole chain would just mask the real problem.
 */
function isModelUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as {
    status?: number;
    statusCode?: number;
    code?: string;
    message?: string;
    error?: { code?: string; error?: { code?: string } };
  };
  if (e.status === 404 || e.statusCode === 404) return true;
  if (e.code === "model_not_found") return true;
  if (e.error?.code === "model_not_found") return true;
  if (e.error?.error?.code === "model_not_found") return true;
  return (
    typeof e.message === "string" &&
    /model_not_found|does not exist or you do not have access/i.test(e.message)
  );
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

interface CompletionParams {
  messages: ChatMessage[];
  temperature: number;
  max_tokens: number;
  stream: true;
}

/** A model that connected fine but produced no content at all. */
class EmptyCompletionError extends Error {
  constructor(model: string, finishReason: string | undefined) {
    super(`EMPTY_COMPLETION: ${model} (finish_reason: ${finishReason ?? "none"})`);
    this.name = "EmptyCompletionError";
  }
}

type CompletionChunk = { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[] };

/**
 * Pull chunks until the first one carrying actual content. Nothing has been
 * written to the client yet at this point, so a model that yields no content
 * (reasoning models can spend the entire token budget on reasoning tokens and
 * finish with an empty message) can still be swapped out for the next one.
 */
async function openContentStream(completion: AsyncIterable<CompletionChunk>) {
  const iterator = completion[Symbol.asyncIterator]();
  let finishReason: string | undefined;

  for (;;) {
    const { value, done } = await iterator.next();
    if (done) return { iterator, first: null, finishReason };
    finishReason = value?.choices?.[0]?.finish_reason ?? finishReason;
    const text = value?.choices?.[0]?.delta?.content;
    if (text) return { iterator, first: text, finishReason };
  }
}

/**
 * Try each configured model in order. Groq raises model_not_found from
 * create() itself — before a single chunk is streamed — and an empty
 * completion is detected before the first byte reaches the client, so both
 * can be retried here. Never move this after streaming has started: the
 * response is already on the wire by then and cannot be retried.
 */
async function createCompletionWithFallback(groq: Groq, params: CompletionParams) {
  let lastError: unknown;

  for (const model of MODEL_CHAIN) {
    try {
      const completion = await groq.chat.completions.create({ ...params, model });
      const { iterator, first, finishReason } = await openContentStream(completion);

      if (first === null) {
        console.warn(
          `[reading] model returned no content (finish_reason: ${finishReason ?? "none"}), falling back: ${model}`
        );
        lastError = new EmptyCompletionError(model, finishReason);
        continue;
      }

      if (model !== MODEL_CHAIN[0]) {
        console.log(`[reading] fallback succeeded, using model: ${model}`);
      }
      return { iterator, first, model };
    } catch (error) {
      if (!isModelUnavailable(error)) throw error;
      console.warn(`[reading] model unavailable, falling back: ${model}`);
      lastError = error;
    }
  }

  throw new AllModelsUnavailableError(lastError);
}

// --- Structured error responses ---
// Only a stable code goes to the client; upstream messages (which can leak
// model names or account state) stay in the server log.
export type ReadingErrorCode =
  | "MODEL_UNAVAILABLE"
  | "CONFIG_ERROR"
  | "SERVICE_ERROR"
  | "SERVICE_BUSY"
  | "UNKNOWN_ERROR"
  | "INVALID_REQUEST"
  | "FOLLOW_UP_LIMIT";

export function errorResponse(code: ReadingErrorCode, status: number) {
  return Response.json({ error: { code } }, { status });
}

/** Best-effort HTTP status extraction from a Groq SDK error. */
function getUpstreamStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const e = error as { status?: unknown; statusCode?: unknown };
  if (typeof e.status === "number") return e.status;
  if (typeof e.statusCode === "number") return e.statusCode;
  return undefined;
}

function handleGroqError(error: unknown): Response {
  if (error instanceof AllModelsUnavailableError) {
    console.error(
      `[reading] no usable model in chain (${MODEL_CHAIN.join(", ")}):`,
      error.cause
    );
    return errorResponse("MODEL_UNAVAILABLE", 503);
  }

  const raw = error instanceof Error ? error.message : String(error);
  console.error("[reading] Groq API error:", raw);

  const status = getUpstreamStatus(error);
  if (status === 401 || status === 403) return errorResponse("SERVICE_ERROR", 503);
  if (status === 429) return errorResponse("SERVICE_BUSY", 503);

  // Backstop for errors that arrive without a usable status property.
  if (/rate.?limit|too many requests|\b429\b/i.test(raw)) {
    return errorResponse("SERVICE_BUSY", 503);
  }
  if (/invalid.?api.?key|invalid_api_key|unauthorized/i.test(raw)) {
    return errorResponse("SERVICE_ERROR", 503);
  }

  return errorResponse("UNKNOWN_ERROR", 500);
}

// --- Rate Limiting (in-memory, resets on cold start) ---
// One allowance per IP per UTC day, shared by readings and follow-ups.
export const DAILY_LIMIT = 18;

interface RateLimitEntry {
  count: number;
  date: string; // UTC date string "YYYY-MM-DD"
}

const rateLimitMap = new Map<string, RateLimitEntry>();

function getUTCDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function checkRateLimit(ip: string): { allowed: boolean; remaining: number } {
  const today = getUTCDateString();
  const entry = rateLimitMap.get(ip);

  if (!entry || entry.date !== today) {
    rateLimitMap.set(ip, { count: 1, date: today });
    return { allowed: true, remaining: DAILY_LIMIT - 1 };
  }

  if (entry.count >= DAILY_LIMIT) {
    return { allowed: false, remaining: 0 };
  }

  entry.count += 1;
  return { allowed: true, remaining: DAILY_LIMIT - entry.count };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

export function dailyLimitResponse() {
  return Response.json(
    { error: "今日免費次數已用完，請明天再來 🙏", dailyLimit: true, code: "RATE_LIMITED" },
    {
      status: 429,
      headers: {
        "X-RateLimit-Limit": String(DAILY_LIMIT),
        "X-RateLimit-Remaining": "0",
      },
    }
  );
}

// --- CORS ---
export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  const allowed = process.env.ALLOWED_ORIGIN;
  if (allowed) {
    return origin === allowed;
  }
  // Allow same-origin requests on Vercel preview/production and localhost
  if (origin.endsWith(".vercel.app") || origin.includes("localhost") || origin.includes("127.0.0.1")) {
    return true;
  }
  // Allow custom domain if set via NEXT_PUBLIC_SITE_URL
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (siteUrl && origin === siteUrl) {
    return true;
  }
  return false;
}

/** Returns an error response when the Groq key or model chain is missing. */
export function checkGroqConfig(): Response | null {
  if (!process.env.GROQ_API_KEY) {
    console.error("[reading] GROQ_API_KEY is not configured");
    return errorResponse("CONFIG_ERROR", 500);
  }
  if (MODEL_CHAIN.length === 0) {
    console.error("[reading] GROQ_MODELS is not configured");
    return errorResponse("CONFIG_ERROR", 500);
  }
  return null;
}

/**
 * Run a completion through the model chain and stream the plain-text content
 * back to the client. Errors before the first byte become structured error
 * responses; errors mid-stream abort the stream.
 */
export async function streamCompletion(
  messages: ChatMessage[],
  opts: { maxTokens: number; temperature?: number; remaining: number }
): Promise<Response> {
  try {
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
    const { iterator, first, model: modelUsed } = await createCompletionWithFallback(groq, {
      messages,
      temperature: opts.temperature ?? 0.8,
      max_tokens: opts.maxTokens,
      stream: true,
    });

    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        try {
          controller.enqueue(encoder.encode(first));
          for (;;) {
            const { value, done } = await iterator.next();
            if (done) break;
            const text = value?.choices?.[0]?.delta?.content;
            if (text) {
              controller.enqueue(encoder.encode(text));
            }
          }
          controller.close();
        } catch (streamError) {
          console.error(`[reading] stream error (model: ${modelUsed}):`, streamError);
          controller.error(streamError);
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-RateLimit-Limit": String(DAILY_LIMIT),
        "X-RateLimit-Remaining": String(opts.remaining),
        "X-Model-Used": modelUsed,
      },
    });
  } catch (error: unknown) {
    return handleGroqError(error);
  }
}
