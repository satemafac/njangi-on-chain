/**
 * NJA-4877 (part 2): the circle load's GraphQL list reads, the transaction
 * scan's pages and the per-package wallet lookups, run through a read limiter
 * instead of the page's request queue, and a rate-limited read that is still
 * refused after the limiter's waits ends as couldn't-read, never as an empty
 * answer. A reload that shows the saved list keeps the scan's notice.
 *
 * The page is too large to mount here, so the wiring is checked in its
 * source, as history-and-scan-notices.test.ts does. The limiter itself is
 * unit-tested in src/lib/__tests__/read-limiter.test.ts; the last block runs
 * it with the real scan helper. Nothing here reaches the network.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { createReadLimiter, isRateLimitedReadError, isTransientReadError } from '@/lib/read-limiter';
import { scanRecentTransactions } from '@/lib/transaction-circle-scan';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');

/** The body of a `const <name> = useCallback(` up to its `}, [` deps. */
function callbackBody(name: string): string {
  const start = SOURCE.indexOf(`const ${name} = useCallback(`);
  if (start < 0) throw new Error(`dashboard.tsx no longer declares ${name}; point this guard at its replacement`);
  const end = SOURCE.indexOf('\n  }, [', start);
  if (end < 0) throw new Error(`${name} no longer closes with a deps list; point this guard at its end`);
  return SOURCE.slice(start, end);
}

describe('dashboard circle-list reads', () => {
  it('pace through a limiter that knows a GraphQL 429', () => {
    expect(SOURCE).toMatch(
      /const circleListReads = createReadLimiter\(\{[\s\S]{0,120}isRateLimited: isRateLimitedReadError,/,
    );
  });

  it('retry a read that failed in transit, twice, as the queue let one blip pass', () => {
    expect(SOURCE).toMatch(
      /isRateLimited: isRateLimitedReadError,\s*isTransient: isTransientReadError,\s*transientBackoffMs: \[1000, 3000\],\s*\}\);/,
    );
  });

  it('read the transaction scan pages through it, never answering a failed page with an empty list', () => {
    const body = callbackBody('queryUserCircleEventsFromTransactions');
    expect(body).toMatch(
      /scanRecentTransactions<any>\(\(cursor\) =>\s*circleListReads\.run\(\(\) => client\.queryTransactionBlocks\(/,
    );
    // retryApiCall's graceful mode answered a refused page with { data: [] },
    // which the scan took for the end of the history.
    expect(body).not.toMatch(/retryApiCall\(/);
  });

  it('look up wallets in every package at once through it, skipping a package that fails', () => {
    const body = callbackBody('queryWalletEventsForCircles');
    expect(body).toMatch(/await Promise\.all\(packageIdsToCheck\.map\(async \(packageId\) =>/);
    expect(body).toMatch(/circleListReads\.run\(\(\) => client\.queryEvents\(\{/);
    expect(body).not.toMatch(/retryApiCall\(/);
    expect(body).not.toMatch(/return \{ data: \[\] \}/);
  });

  it('no longer read the circles\' dynamic fields for a wallet field none of them matches', () => {
    expect(SOURCE).not.toMatch(/batchFetchDynamicFields/);
    expect(SOURCE).not.toMatch(/walletFieldRefs/);
  });

  it('read each circle config once per load', () => {
    expect(SOURCE).toMatch(
      /const readCircleConfigOnce = oncePerKey\(\s*\(configObjectId: string\) => configObjectId,/,
    );
    expect(SOURCE).toMatch(/metadata\.transactionDigest,\s*readCircleConfigOnce,\s*\);/);
  });

  it('treat a saved list used after a failed load as partial, so it is merged, not taken as the answer', () => {
    expect(SOURCE).toMatch(/initialResults = \{ \.\.\.cachedData, degraded: true \};/);
    expect(SOURCE).not.toMatch(/initialResults = cachedData;/);
  });
});

describe('a reload inside the circle list cache lifetime', () => {
  it('keeps the scan notice, from the saved scan, on both fresh-cache returns', () => {
    expect(SOURCE).toMatch(
      /const savedCircleScanCoverage = \(userAddress: string\): TransactionScanCoverage \| null =>\s*savedScanCoverage\(getCacheItem\(getCacheKey\(userAddress, 'transactionCircleScan'\),/,
    );
    const restores = SOURCE.match(
      /console\.log\('Using fresh cached data, skipping fetch'\);\s*const savedCoverage = savedCircleScanCoverage\(userAddress\);\s*if \(savedCoverage\) setCircleScanCoverage\(savedCoverage\);\s*setLoading\(false\);\s*return;/g,
    );
    expect(restores?.length).toBe(2);
    expect(SOURCE.match(/Using fresh cached data, skipping fetch/g)?.length).toBe(2);
  });
});

describe('a scan page still rate limited after the waits', () => {
  it('fails the scan instead of ending it early', async () => {
    const limiter = createReadLimiter({
      concurrency: 4,
      backoffMs: [1000, 3000],
      isRateLimited: isRateLimitedReadError,
      sleep: () => Promise.resolve(),
    });
    let reads = 0;
    const scan = scanRecentTransactions<string>((cursor) =>
      limiter.run(async () => {
        reads += 1;
        if (cursor === undefined) return { data: ['tx-1'], hasNextPage: true, nextCursor: 'page-2' };
        throw new Error('https://graphql.example.invalid/graphql answered 429');
      }),
    );
    await expect(scan).rejects.toThrow('answered 429');
    // The first page, then the second page three times: once and two retries.
    expect(reads).toBe(4);
    expect(limiter.stats()).toEqual({ settled: 2, rateLimited: 3, gaveUp: 1 });
  });
});

describe('a scan page that fails in transit', () => {
  const limiterLikeTheDashboard = () =>
    createReadLimiter({
      concurrency: 4,
      backoffMs: [1000, 3000, 6000],
      isRateLimited: isRateLimitedReadError,
      isTransient: isTransientReadError,
      transientBackoffMs: [1000, 3000],
      sleep: () => Promise.resolve(),
    });

  it('is read again, so one blip does not end the load degraded', async () => {
    const limiter = limiterLikeTheDashboard();
    let failures = 1;
    const scan = await scanRecentTransactions<string>((cursor) =>
      limiter.run(async () => {
        if (cursor === undefined) return { data: ['tx-1'], hasNextPage: true, nextCursor: 'page-2' };
        if (failures > 0) {
          failures -= 1;
          throw new Error('https://graphql.example.invalid/graphql answered 503');
        }
        return { data: ['tx-2'], hasNextPage: false, nextCursor: null };
      }),
    );
    expect(scan).toEqual({ transactions: ['tx-1', 'tx-2'], stoppedAtCap: false, transactionsChecked: 2 });
  });

  it('still fails the scan when it keeps failing after the waits', async () => {
    const limiter = limiterLikeTheDashboard();
    let reads = 0;
    const scan = scanRecentTransactions<string>((cursor) =>
      limiter.run(async () => {
        reads += 1;
        if (cursor === undefined) return { data: ['tx-1'], hasNextPage: true, nextCursor: 'page-2' };
        throw new Error('https://graphql.example.invalid/graphql did not answer: fetch failed');
      }),
    );
    await expect(scan).rejects.toThrow('did not answer');
    // The first page, then the second page three times: once and two retries.
    expect(reads).toBe(4);
    expect(limiter.stats()).toEqual({ settled: 2, rateLimited: 0, gaveUp: 1 });
  });

  it('is not retried when the service refused the request itself', async () => {
    const limiter = limiterLikeTheDashboard();
    let reads = 0;
    const scan = scanRecentTransactions<string>(() =>
      limiter.run(async () => {
        reads += 1;
        throw new Error('https://graphql.example.invalid/graphql answered 400');
      }),
    );
    await expect(scan).rejects.toThrow('answered 400');
    expect(reads).toBe(1);
  });
});
