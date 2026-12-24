import type { Context, MiddlewareHandler } from "hono";

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  prefix?: string;
  now?: () => number;
  keyGenerator?: (c: Context) => string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export function getClientIp(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = c.req.header("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

/**
 * Fixed-window in-memory rate limiter with automatic expired-bucket pruning
 * and standard `X-RateLimit-*` / `Retry-After` response headers.
 */
export function createRateLimiter(options: RateLimitOptions): MiddlewareHandler {
  const store = new Map<string, BucketEntry>();
  const nowFn = options.now ?? (() => Date.now());
  const prefix = options.prefix ?? "rl";
  let opsSincePrune = 0;

  function pruneExpired(now: number) {
    for (const [k, entry] of store) {
      if (entry.resetAt <= now) {
        store.delete(k);
      }
    }
  }

  return async (c, next) => {
    const now = nowFn();
    opsSincePrune += 1;
    if (opsSincePrune >= 100 || store.size > 5000) {
      opsSincePrune = 0;
      pruneExpired(now);
    }

    const identity = options.keyGenerator ? options.keyGenerator(c) : getClientIp(c);
    const key = `${prefix}:${identity}`;

    let entry = store.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + options.windowMs };
      store.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, options.max - entry.count);
    const resetEpochSec = Math.ceil(entry.resetAt / 1000);

    c.header("X-RateLimit-Limit", String(options.max));
    c.header("X-RateLimit-Remaining", String(remaining));
    c.header("X-RateLimit-Reset", String(resetEpochSec));

    if (entry.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      c.header("Retry-After", String(retryAfterSec));
      return c.json(
        {
          error: "RATE_LIMITED",
          message: `Too many requests. Please try again in ${retryAfterSec}s.`,
        },
        429
      );
    }

    await next();
  };
}
