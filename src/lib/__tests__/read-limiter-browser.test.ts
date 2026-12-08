import {
  createReadLimiter,
  isHiddenBrowserAnswer,
  isRateLimitedReadError,
  isTransientReadError,
} from '../read-limiter';

// In a browser, Sui GraphQL's 429 arrives without CORS headers, so fetch can
// only say "Failed to fetch" (NJA-4877). These cases run with a window.
const globals = globalThis as unknown as { window?: unknown; navigator?: unknown };
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function inBrowser(onLine = true) {
  globals.window = {};
  Object.defineProperty(globalThis, 'navigator', { value: { onLine }, configurable: true, writable: true });
}

afterEach(() => {
  delete globals.window;
  if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
  else delete globals.navigator;
});

const hidden = (words: string) =>
  new Error(`[sui-graphql] https://graphql.example/graphql did not answer: ${words}`, { cause: new TypeError(words) });

describe('a read the browser could not read the answer of', () => {
  it('may be a rate limit, in Chrome, Safari and Firefox words', () => {
    inBrowser();
    for (const words of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      expect(isHiddenBrowserAnswer(hidden(words))).toBe(true);
      expect(isRateLimitedReadError(hidden(words))).toBe(true);
      expect(isTransientReadError(hidden(words))).toBe(false);
    }
  });

  it('is found through a list read that wrapped it', () => {
    inBrowser();
    const list = new Error('[sui-read] events could not be read to the end', { cause: hidden('Failed to fetch') });
    expect(isRateLimitedReadError(list)).toBe(true);
  });

  it('keeps the short waits for a timeout or an abort', () => {
    inBrowser();
    const aborted = new Error('[sui-graphql] https://graphql.example/graphql did not answer: signal is aborted without reason');
    expect(isRateLimitedReadError(aborted)).toBe(false);
    expect(isTransientReadError(aborted)).toBe(true);
  });

  it('is a plain failure in transit when the browser says it is offline', () => {
    inBrowser(false);
    expect(isRateLimitedReadError(hidden('Failed to fetch'))).toBe(false);
    expect(isTransientReadError(hidden('Failed to fetch'))).toBe(true);
  });

  it('is never a rate limit in Node, which sees every status', () => {
    expect(isRateLimitedReadError(hidden('Failed to fetch'))).toBe(false);
    expect(isRateLimitedReadError(new Error('[sui-graphql] https://graphql.example/graphql did not answer: fetch failed'))).toBe(false);
    expect(isTransientReadError(hidden('Failed to fetch'))).toBe(true);
  });

  it("gets the rate limit's waits from the limiter, then its answer", async () => {
    inBrowser();
    const waits: number[] = [];
    const limiter = createReadLimiter({
      concurrency: 4,
      backoffMs: [1000, 3000, 6000],
      isRateLimited: isRateLimitedReadError,
      isTransient: isTransientReadError,
      transientBackoffMs: [1000, 3000],
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    let attempts = 0;
    const answer = await limiter.run(async () => {
      attempts += 1;
      if (attempts < 4) throw hidden('Failed to fetch');
      return 'events';
    });
    expect(answer).toBe('events');
    expect(waits).toEqual([1000, 3000, 6000]);
    expect(limiter.stats()).toMatchObject({ rateLimited: 3, gaveUp: 0 });
  });
});
