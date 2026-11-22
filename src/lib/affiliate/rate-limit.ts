import "server-only";

/**
 * A dependency-free, in-process rate limiter.
 * ----------------------------------------------------------------------------
 * WHAT THIS IS AND IS NOT
 *
 * It is a fixed-window counter held in process memory. On a single long-running
 * server it is exact. On a serverless host each instance keeps its own counter,
 * so the effective limit is `limit × instances` — which is why NOTHING THAT
 * MATTERS FINANCIALLY DEPENDS ON IT.
 *
 * The real guarantees are in the database, where they cannot be evaded by
 * landing on a different instance:
 *
 *   - one commission per payment            UNIQUE on commissions.payment_id
 *   - no withdrawal above the balance       SELECT … FOR UPDATE in a transaction
 *   - no duplicate registration             UNIQUE on affiliates.email
 *
 * This limiter exists for the things where the cost of an attack is noise
 * rather than money: brute-forcing a login, inflating a click counter,
 * hammering the registration form. For those, a per-instance counter removes
 * the bulk of the traffic for no infrastructure at all, and the brief is
 * explicit that no new external service should be introduced.
 *
 * The alternative — Redis or Upstash — would add a paid dependency and a
 * network hop to a login form. That trade is not worth making here.
 */

type Bucket = { count: number; resetAt: number };

const globalForLimiter = globalThis as typeof globalThis & {
  __altivanceAffiliateBuckets?: Map<string, Bucket>;
};

const buckets: Map<string, Bucket> =
  globalForLimiter.__altivanceAffiliateBuckets ?? new Map();

globalForLimiter.__altivanceAffiliateBuckets = buckets;

/**
 * Entries are evicted lazily, on write, rather than by a timer.
 *
 * A `setInterval` would keep a serverless instance alive past the end of a
 * request and is the standard way an in-memory cache turns into a billing
 * surprise. Sweeping when the map grows past a threshold costs nothing on the
 * ordinary path and bounds memory on the pathological one.
 */
const SWEEP_THRESHOLD = 5_000;

function sweep(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export type RateLimitResult = {
  ok: boolean;
  /** Attempts left in the current window. */
  remaining: number;
  /** Seconds until the window resets. Sent as `Retry-After`. */
  retryAfter: number;
};

/**
 * Counts one attempt against `key`.
 *
 * @param key    An identifier scoped by purpose, e.g. `login:ada@x.com`.
 *               Callers must include the purpose so a login attempt and a
 *               registration attempt from the same IP do not share a budget.
 * @param limit  Attempts permitted per window.
 * @param windowMs Window length.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();

  if (buckets.size > SWEEP_THRESHOLD) sweep(now);

  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfter: 0 };
  }

  existing.count += 1;

  if (existing.count > limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  return { ok: true, remaining: limit - existing.count, retryAfter: 0 };
}

/**
 * The client's IP, as far as it can be known.
 *
 * `x-forwarded-for` is a list, oldest hop first, and the first entry is the
 * client. It is trivially spoofable in general — but on Vercel, which is where
 * this deploys, the platform edge rewrites it, so the leftmost entry is the
 * real one. Behind an untrusted proxy this would be worth hardening; as the
 * limiter is explicitly best-effort (see the note at the top), it is not worth
 * pretending otherwise here.
 */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || null;
}

/** 429 with the headers a well-behaved client will respect. */
export function tooManyRequests(result: RateLimitResult, message: string): Response {
  return Response.json(
    { error: message },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfter),
        "Cache-Control": "no-store",
      },
    },
  );
}
