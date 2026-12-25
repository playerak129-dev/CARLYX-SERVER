/** Small in-memory fixed-window limiter for expensive planner requests. */
export class FixedWindowRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxEntries = 10_000,
  ) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Rate limit must be a positive integer.");
    if (!Number.isSafeInteger(windowMs) || windowMs < 1) throw new Error("Rate-limit window must be a positive integer.");
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new Error("Rate-limit capacity must be a positive integer.");
  }

  /** Returns retry-after seconds when blocked, otherwise null and consumes one request. */
  consume(key: string, now = Date.now()): number | null {
    if (!key.trim()) throw new Error("Rate-limit key is required.");
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
    } else if (current.count >= this.limit) {
      return Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    } else {
      current.count += 1;
    }
    if (this.buckets.size > this.maxEntries) {
      for (const [entryKey, bucket] of this.buckets) {
        if (bucket.resetAt <= now) this.buckets.delete(entryKey);
        if (this.buckets.size <= this.maxEntries) break;
      }
      while (this.buckets.size > this.maxEntries) {
        const oldest = this.buckets.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        this.buckets.delete(oldest);
      }
    }
    return null;
  }
}
