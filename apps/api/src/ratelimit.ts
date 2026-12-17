export interface RateLimiter {
  /** Count one request for the source. Returns ok=false plus seconds to wait when over the limit. */
  hit(sourceId: string, limitPerMin: number, nowMs: number): { ok: true } | { ok: false; retryAfterSec: number };
}

/**
 * Fixed one-minute window per source, held in memory of the Worker isolate.
 * Best effort by design, see ADR-0012.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private windows = new Map<string, { start: number; count: number }>();

  hit(sourceId: string, limitPerMin: number, nowMs: number) {
    const windowMs = 60_000;
    if (this.windows.size > 5000) this.sweep(nowMs, windowMs);
    let w = this.windows.get(sourceId);
    if (!w || nowMs - w.start >= windowMs) {
      w = { start: nowMs, count: 0 };
      this.windows.set(sourceId, w);
    }
    if (w.count >= limitPerMin) {
      return { ok: false as const, retryAfterSec: Math.max(1, Math.ceil((w.start + windowMs - nowMs) / 1000)) };
    }
    w.count += 1;
    return { ok: true as const };
  }

  private sweep(nowMs: number, windowMs: number) {
    for (const [k, w] of this.windows) if (nowMs - w.start >= windowMs) this.windows.delete(k);
  }
}
