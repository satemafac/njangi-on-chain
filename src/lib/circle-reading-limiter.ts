// circle-reading-limiter.ts — how a page paces and retries its per-circle
// readings: each circle's current round, a member's deposit (NJA-4877).
//
// In a browser, Sui's rate limits arrive without CORS headers: the read
// layer sees "Failed to fetch" from gRPC and GraphQL alike and reports that
// no source answered. People on one connection share the limit, and a
// dashboard's own list load can open it. A per-circle reading used to make one
// attempt, and one more 2.5 s later (useIdKeyedReadings); both could land
// inside the limit's window, and the card said it couldn't read the round
// while the round alerts, read a moment later, showed it.
//
// Readings now run through one limiter per page load: a few circles at a
// time, and a read that was rate limited or that no source answered is tried
// again after 1 s, 3 s and 6 s, as the circle list's reads are (#216); one
// that failed in transit after 1 s and 3 s. Only then does it count as
// failed, and the card says so. An answer that is not what was asked for
// (another type, a read the layer doesn't serve, data that doesn't parse)
// fails at once.

import { createReadLimiter, isRateLimitedReadError, isTransientReadError, type ReadLimiter } from './read-limiter';
import { isSuiReadError } from './sui-read';
import { isTransientSuiRpcError } from '@/services/sui-rpc-failover';

/**
 * Runs one attempt of a read and may run it again: the limiter's `run` waits
 * out a rate limit or a failure in transit before the read counts as failed.
 * A reader that takes one runs it once by default.
 */
export type ReadAttempts = <T>(read: () => Promise<T>) => Promise<T>;

export const CIRCLE_READING_CONCURRENCY = 4;
export const CIRCLE_READING_WAITS_MS: readonly number[] = [1_000, 3_000, 6_000];
export const CIRCLE_READING_TRANSIT_WAITS_MS: readonly number[] = [1_000, 3_000];

/** No source answered: the read layer's 'unavailable', here or as a cause below. */
export function isUnansweredRead(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current != null; depth += 1) {
    if (isSuiReadError(current)) {
      if (current.reason === 'unavailable') return true;
      // Another type, or a read the layer doesn't serve: asking again gets the same answer.
      if (current.reason === 'unexpected-type' || current.reason === 'unsupported') return false;
    }
    current = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
  }
  return false;
}

export function createCircleReadingLimiter(sleep?: (ms: number) => Promise<void>): ReadLimiter {
  return createReadLimiter({
    concurrency: CIRCLE_READING_CONCURRENCY,
    backoffMs: CIRCLE_READING_WAITS_MS,
    isRateLimited: (error) => isRateLimitedReadError(error) || isUnansweredRead(error),
    isTransient: (error) => isTransientReadError(error) || isTransientSuiRpcError(error),
    transientBackoffMs: CIRCLE_READING_TRANSIT_WAITS_MS,
    sleep,
  });
}

/** The page's per-circle readings share one limiter. */
export const circleReadings: ReadLimiter = createCircleReadingLimiter();
