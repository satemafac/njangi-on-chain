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
// never as "nothing there".
//
// A read that failed in transit (a 5xx, a dropped connection, a timeout) is
// retried too, when the caller says how (`isTransient`, `transientBackoffMs`):
// the queue this replaced retried such a failure, so one blip during a load
// recovered quietly instead of ending the load degraded. Any other error (a
// 4xx other than 429, an answer that can't be read) fails at once.

export interface ReadLimiterOptions {
  /** Reads in flight at most. */
  concurrency: number;
  /** The wait before each retry of a rate-limited read; its length is the number of retries. */
  backoffMs: readonly number[];
  /** Whether an error is a rate limit (HTTP 429 or the transport's equivalent). */
  isRateLimited: (error: unknown) => boolean;
  /** Whether an error is a failure in transit worth trying again. Checked after isRateLimited. */
  isTransient?: (error: unknown) => boolean;
  /** The wait before each retry of a transient failure; its length is the number of retries. */
  transientBackoffMs?: readonly number[];
  /** For tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface ReadLimiterStats {
  /** Reads that settled, either way. */
  settled: number;
  /** Rate-limited attempts, retried or not. */
  rateLimited: number;
  /** Reads that failed after their last wait (still rate limited, or still failing in transit). */
  gaveUp: number;
}

export interface ReadLimiter {
  run<T>(read: () => Promise<T>): Promise<T>;
  stats(): ReadLimiterStats;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The messages of `error` and of each `cause` below it, outermost first. */
function messagesOf(error: unknown): string[] {
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current != null; depth += 1) {
    const message =
      current instanceof Error ? current.message : typeof current === 'string' ? current : '';
    if (message) messages.push(message);
    current = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
  }
  return messages;
}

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

// A browser's words for a fetch whose answer it could not read: Chrome,
// Safari, Firefox. Node's own is "fetch failed", and an abort or a timeout
// is an AbortError ("... aborted"), so neither matches.
const HIDDEN_ANSWER_PATTERN = /\b(?:failed to fetch|load failed|networkerror when attempting to fetch)\b/i;

function inBrowserOnline(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
  return nav?.onLine !== false;
}

/**
 * Whether, in a browser, a read failed without an answer the page could read
 * (NJA-4877). Sui GraphQL's 429 comes from Google's front end WITHOUT
 * `access-control-allow-origin`, so the browser hides it: fetch rejects with
 * "Failed to fetch" and no status. Such a failure may be a rate limit, so it
 * gets the rate limit's longer waits rather than the short in-transit ones.
 * Not when the browser says it is offline, and never in Node, which sees
 * every status.
 */
export function isHiddenBrowserAnswer(error: unknown): boolean {
  if (!inBrowserOnline()) return false;
  return messagesOf(error).some((message) => HIDDEN_ANSWER_PATTERN.test(message));
}

/**
 * Whether a read failed on a rate limit, in any of the transports' words,
 * looking through the error's `cause` chain (a list read wraps the page that
 * failed). isRateLimitedSuiRpcError (sui-rpc-failover.ts) knows only the
 * JSON-RPC wording, so a GraphQL 429 ("answered 429") never counted as one.
 * In a browser, an answer it could not read counts too (isHiddenBrowserAnswer).
 */
export function isRateLimitedReadError(error: unknown): boolean {
  const messages = messagesOf(error);
  if (messages.some((message) => RATE_LIMIT_PATTERNS.some((pattern) => pattern.test(message)))) return true;
  return isHiddenBrowserAnswer(error);
}

const TRANSIENT_PATTERNS: readonly RegExp[] = [
  // Sui GraphQL: a 5xx ("<url> answered 503"), or no answer at all: the fetch
  // failed or was aborted at the read's timeout ("<url> did not answer: ...").
  /\banswered 5\d\d\b/,
  /\bdid not answer\b/,
  // JSON-RPC transport: "Unexpected status code: 503".
  /unexpected status code:\s*5\d\d\b/i,
  /\b(?:bad gateway|service unavailable|gateway time-?out)\b/i,
  // gRPC's in-transit statuses.
  /\b(?:UNAVAILABLE|DEADLINE_EXCEEDED)\b/,
  // The connection itself.
  /failed to fetch|fetch failed|network request failed|networkerror/i,
  /\b(?:econnreset|econnrefused|etimedout|eai_again|und_err_socket|und_err_connect_timeout)\b/i,
  /socket hang up/i,
  /\btimed? ?out\b|\btimeout\b/i,
  /\baborted\b|aborterror/i,
];

/**
 * Whether a read failed in transit (a 5xx, a dropped or refused connection,
 * a timeout), in any of the transports' words, looking through the error's
 * `cause` chain. A rate limit is not one (isRateLimitedReadError), nor is any
 * other 4xx: asking again would get the same answer.
 */
export function isTransientReadError(error: unknown): boolean {
  if (isRateLimitedReadError(error)) return false;
  return messagesOf(error).some((message) => TRANSIENT_PATTERNS.some((pattern) => pattern.test(message)));
}

export function createReadLimiter(options: ReadLimiterOptions): ReadLimiter {
  const { concurrency, backoffMs, isRateLimited } = options;
  const isTransient = options.isTransient ?? (() => false);
  const transientBackoffMs = options.transientBackoffMs ?? [];
  if (!Number.isInteger(concurrency) || concurrency <= 0) {
    throw new Error(`read limiter concurrency ${String(concurrency)} is not a positive integer`);
  }
  if ([...backoffMs, ...transientBackoffMs].some((ms) => !Number.isFinite(ms) || ms < 0)) {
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
    // Each kind of failure has its own count of retries.
    let rateLimitedAttempts = 0;
    let transientAttempts = 0;
    for (;;) {
      await acquire();
      let outcome: { ok: true; value: T } | { ok: false; error: unknown };
      try {
        outcome = { ok: true, value: await read() };
      } catch (error) {
        outcome = { ok: false, error };
      } finally {
        // The slot is free while a failed read waits to retry.
        release();
      }
      if (outcome.ok) {
        stats.settled += 1;
        return outcome.value;
      }
      let wait: number | undefined;
      if (isRateLimited(outcome.error)) {
        stats.rateLimited += 1;
        wait = backoffMs[rateLimitedAttempts];
        rateLimitedAttempts += 1;
      } else if (isTransient(outcome.error)) {
        wait = transientBackoffMs[transientAttempts];
        transientAttempts += 1;
      } else {
        stats.settled += 1;
        throw outcome.error;
      }
      if (wait === undefined) {
        stats.settled += 1;
        stats.gaveUp += 1;
        throw outcome.error;
      }
      await sleep(wait);
    }
  };

  return { run, stats: () => ({ ...stats }) };
}
