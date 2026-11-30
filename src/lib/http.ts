// Verified live production alias (the previous default returned 404).
const DEFAULT_SITE_URL = "https://ev-vs-ice-intelligence-lab-full-sta.vercel.app";

/**
 * Resolve the canonical public site URL. Production builds on Vercel use the
 * project's production domain, so a stale NEXT_PUBLIC_SITE_URL cannot point
 * canonicals and the sitemap at a dead alias; elsewhere the env var wins,
 * falling back to the primary production deployment origin.
 */
export function getSiteUrl(): string {
  const vercelProduction = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (process.env.VERCEL_ENV === "production" && vercelProduction) {
    return `https://${vercelProduction.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  }
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(raw);
    return parsed.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

/**
 * Clamp a numeric input into [min, max], returning fallback when non-finite.
 */
export function clampNumber(
  value: number,
  min: number,
  max: number,
  fallback: number
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

/**
 * Fetch wrapper enforcing a bounded request timeout via AbortController so
 * hung third-party government or utility APIs never stall server routes.
 */
export async function fetchWithTimeout(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

// Best-effort per-instance limiter. Serverless instances do not share memory,
// so this caps bursts against one instance; pair it with Vercel WAF rate
// limiting for a hard, deployment-wide quota.
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now()
): { allowed: boolean; retryAfterSeconds: number } {
  const recent = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    rateBuckets.set(key, recent);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000)),
    };
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  if (rateBuckets.size > 5000) {
    for (const [bucketKey, times] of rateBuckets) {
      if (times.every((t) => now - t >= windowMs)) rateBuckets.delete(bucketKey);
    }
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function clientKey(request: Request, scope: string): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  return `${scope}:${ip}`;
}

export class BodyTooLargeError extends Error {}

/**
 * Read a request body while enforcing a byte cap, so a missing or false
 * Content-Length header cannot make the route buffer an unbounded upload.
 */
export async function readBodyWithLimit(
  request: Request,
  maxBytes: number
): Promise<Buffer> {
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new BodyTooLargeError(`Body exceeds ${maxBytes} bytes.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
