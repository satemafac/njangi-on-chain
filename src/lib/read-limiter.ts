// read-limiter.ts — how the dashboard's circle load paces its list reads
// (NJA-4877 part 2).
//
// The load used to send its transaction-scan pages and its per-package wallet
// lookups through the page's request queue: two at a time, at least a second
// apart, then a 500 ms pause. That pacing was written for JSON-RPC's rate
// limits. These reads now go to Sui GraphQL, and the pacing alone was most of
// the load's time: 9 s for a 10-page scan, 15 s for 15 packages one at a time.
//
// A read limiter runs reads at once, up to `concurrency` at a time, and waits
// only when a read is rate limited (429): it backs off and tries again, once
// per entry in `backoffMs`. A read that is still rate limited after the last
// wait fails with its error. It never resolves to an empty answer, so the
// caller counts it as couldn't-read (an unreadable circle, a degraded scan),
// never as "nothing there". Any other error fails at once: the reads already
// fail over between transports below this.

export interface ReadLimiterOptions {
  /** Reads in flight at most. */
  concurrency: number;
  /** The wait before each retry of a rate-limited read; its length is the number of retries. */
  backoffMs: readonly number[];
  /** Whether an error is a rate limit (HTTP 429 or the transport's equivalent). */
  isRateLimited: (error: unknown) => boolean;
  /** For tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface ReadLimiterStats {
  /** Reads that settled, either way. */
  settled: number;
  /** Rate-limited attempts, retried or not. */
  rateLimited: number;
  /** Reads that were still rate limited after the last wait, and failed. */
  gaveUp: number;
}

export interface ReadLimiter {
  run<T>(read: () => Promise<T>): Promise<T>;
  stats(): ReadLimiterStats;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const RATE_LIMIT_PATTERNS: readonly RegExp[] = [
  // Sui GraphQL (sui-graphql-reads.ts postSuiGraphql): "<url> answered 429".
  /\banswered 429\b/,
  // JSON-RPC transport: "Unexpected status code: 429".
  /unexpected status code:\s*429\b/i,
  // gRPC's rate-limit status.
  /resource[_ ]exhausted/i,
  /too many requests/i,
  /rate[- ]limit/i,
];

/**
 * Whether a read failed on a rate limit, in any of the transports' words,
 * looking through the error's `cause` chain (a list read wraps the page that
 * failed). isRateLimitedSuiRpcError (sui-rpc-failover.ts) knows only the
 * JSON-RPC wording, so a GraphQL 429 ("answered 429") never counted as one.
 */
export function isRateLimitedReadError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current != null; depth += 1) {
    const message =
      current instanceof Error ? current.message : typeof current === 'string' ? current : '';
    if (message && RATE_LIMIT_PATTERNS.some((pattern) => pattern.test(message))) return true;
    current = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
  }
  return false;
}

export function createReadLimiter(options: ReadLimiterOptions): ReadLimiter {
  const { concurrency, backoffMs, isRateLimited } = options;
  if (!Number.isInteger(concurrency) || concurrency <= 0) {
    throw new Error(`read limiter concurrency ${String(concurrency)} is not a positive integer`);
  }
  if (backoffMs.some((ms) => !Number.isFinite(ms) || ms < 0)) {
    throw new Error('read limiter back-off waits must be finite and not negative');
  }
  const sleep = options.sleep ?? defaultSleep;
  const waiting: Array<() => void> = [];
  let active = 0;
  const stats: ReadLimiterStats = { settled: 0, rateLimited: 0, gaveUp: 0 };

  const acquire = async (): Promise<void> => {
    if (active < concurrency) {
      active += 1;
      return;
    }
    await new Promise<void>((resolve) => waiting.push(resolve));
  };
  const release = (): void => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  const run = async <T>(read: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt += 1) {
      await acquire();
      let outcome: { ok: true; value: T } | { ok: false; error: unknown };
      try {
        outcome = { ok: true, value: await read() };
      } catch (error) {
        outcome = { ok: false, error };
      } finally {
        // The slot is free while a rate-limited read waits to retry.
        release();
      }
      if (outcome.ok) {
        stats.settled += 1;
        return outcome.value;
      }
      if (!isRateLimited(outcome.error)) {
        stats.settled += 1;
        throw outcome.error;
      }
      stats.rateLimited += 1;
      if (attempt >= backoffMs.length) {
        stats.settled += 1;
        stats.gaveUp += 1;
        throw outcome.error;
      }
      await sleep(backoffMs[attempt]);
    }
  };

  return { run, stats: () => ({ ...stats }) };
}
