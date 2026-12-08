// circle-read-retry.ts — whether a page's circle read is worth trying again
// before the page says it couldn't load the circle (NJA-4877).
//
// The invite page (/circle/<id>/join) read the circle once and showed "We
// couldn't load this circle just now" on the first failure. In a browser,
// Sui's rate limits arrive without CORS headers and read as "Failed to
// fetch", and people on one home connection share them: an organizer's
// dashboard load could refuse a friend's invite page a few seconds later,
// while a minute after, the same read answered at once.
//
// A read that no source answered, that was rate limited, or that failed in
// transit is tried again after CIRCLE_READ_RETRY_WAITS_MS (the limit was
// seen to outlast 4 s). A gone circle or an answer that is not a circle is
// final at once. After the last wait the page shows its honest error and
// "Try again".

import { isSuiReadError } from './sui-read';
import { isRateLimitedReadError, isTransientReadError } from './read-limiter';
import { isTransientSuiRpcError } from '@/services/sui-rpc-failover';

export const CIRCLE_READ_RETRY_WAITS_MS: readonly number[] = [1_000, 3_000, 6_000];

export function isRetryableCircleReadFailure(error: unknown): boolean {
  // Not a circle, or a read the read layer does not serve: asking again
  // gets the same answer.
  if (isSuiReadError(error) && (error.reason === 'unexpected-type' || error.reason === 'unsupported')) return false;
  // No source answered, here or in a read this one wrapped (a type layout).
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current != null; depth += 1) {
    if (isSuiReadError(current) && current.reason === 'unavailable') return true;
    current = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
  }
  return isRateLimitedReadError(error) || isTransientReadError(error) || isTransientSuiRpcError(error);
}
