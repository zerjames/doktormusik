import { rateLimitError } from "@/lib/http/errors";

export interface RateLimitOptions {
  /** Namespace key for the endpoint (e.g. "playlists:generate") */
  namespace: string;
  /** Max requests allowed per window */
  limit: number;
  /** Window duration in milliseconds */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
  expiresAt: number;
}

const MAX_BUCKETS = 2000;
const store = new Map<string, BucketEntry>();

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  return "local";
}

function pruneExpired(now: number): void {
  if (store.size < MAX_BUCKETS) return;
  for (const [key, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(key);
    }
  }
}

export function checkRateLimit(
  identifier: string,
  options: RateLimitOptions,
  now = Date.now()
): RateLimitResult {
  pruneExpired(now);

  const key = `${options.namespace}:${identifier}`;
  const windowStart = now - options.windowMs;
  const existing = store.get(key);

  const activeTimestamps = existing
    ? existing.timestamps.filter((ts) => ts > windowStart)
    : [];

  if (activeTimestamps.length >= options.limit) {
    const oldest = activeTimestamps[0] ?? now;
    const resetAt = oldest + options.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    store.set(key, {
      timestamps: activeTimestamps,
      expiresAt: resetAt,
    });
    return {
      allowed: false,
      limit: options.limit,
      remaining: 0,
      resetAt,
      retryAfterSeconds,
    };
  }

  activeTimestamps.push(now);
  const resetAt = activeTimestamps[0] + options.windowMs;
  store.set(key, {
    timestamps: activeTimestamps,
    expiresAt: now + options.windowMs,
  });

  return {
    allowed: true,
    limit: options.limit,
    remaining: Math.max(0, options.limit - activeTimestamps.length),
    resetAt,
    retryAfterSeconds: 0,
  };
}

export function enforceRateLimit(
  request: Request,
  options: RateLimitOptions
): RateLimitResult {
  const ip = getClientIp(request);
  const result = checkRateLimit(ip, options);
  if (!result.allowed) {
    throw rateLimitError(
      `Terlalu banyak permintaan dari perangkatmu dalam 1 menit. Tunggu sekitar ${result.retryAfterSeconds} detik lalu coba lagi.`,
      result.retryAfterSeconds
    );
  }
  return result;
}

export function resetRateLimitStore(): void {
  store.clear();
}
