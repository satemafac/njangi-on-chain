import { createReadLimiter, isRateLimitedReadError, isTransientReadError } from '../read-limiter';

class RateLimited extends Error {
  constructor() {
    super('429 Too Many Requests');
  }
}
const isRateLimited = (error: unknown) => error instanceof RateLimited;

/** A read that settles only when the test says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('createReadLimiter', () => {
  it('starts reads at once, with no spacing, up to the concurrency', async () => {
    const limiter = createReadLimiter({ concurrency: 2, backoffMs: [], isRateLimited });
    const gates = [deferred<number>(), deferred<number>(), deferred<number>()];
    const started: number[] = [];
    const results = gates.map((gate, i) => limiter.run(() => { started.push(i); return gate.promise; }));
    await flush();
    expect(started).toEqual([0, 1]);
    gates[0].resolve(10);
    await flush();
    expect(started).toEqual([0, 1, 2]);
    gates[1].resolve(11);
    gates[2].resolve(12);
    await expect(Promise.all(results)).resolves.toEqual([10, 11, 12]);
    expect(limiter.stats()).toEqual({ settled: 3, rateLimited: 0, gaveUp: 0 });
  });

  it('backs off and retries a rate-limited read, then returns its answer', async () => {
    const waits: number[] = [];
    const limiter = createReadLimiter({
      concurrency: 1,
      backoffMs: [100, 300],
      isRateLimited,
      sleep: async (ms) => { waits.push(ms); },
    });
    let calls = 0;
    const value = await limiter.run(async () => {
      calls += 1;
      if (calls < 3) throw new RateLimited();
      return 'read';
    });
    expect(value).toBe('read');
    expect(waits).toEqual([100, 300]);
    expect(limiter.stats()).toEqual({ settled: 1, rateLimited: 2, gaveUp: 0 });
  });

  it('fails a read still rate limited after the last wait, never answering empty', async () => {
    const limiter = createReadLimiter({ concurrency: 1, backoffMs: [100], isRateLimited, sleep: async () => {} });
    const read = jest.fn(async () => { throw new RateLimited(); });
    await expect(limiter.run(read)).rejects.toBeInstanceOf(RateLimited);
    expect(read).toHaveBeenCalledTimes(2);
    expect(limiter.stats()).toEqual({ settled: 1, rateLimited: 2, gaveUp: 1 });
  });

  it('fails any other error at once, without retrying', async () => {
    const limiter = createReadLimiter({ concurrency: 1, backoffMs: [100, 300], isRateLimited, sleep: async () => {} });
    const read = jest.fn(async () => { throw new Error('unreadable'); });
    await expect(limiter.run(read)).rejects.toThrow('unreadable');
    expect(read).toHaveBeenCalledTimes(1);
    expect(limiter.stats()).toEqual({ settled: 1, rateLimited: 0, gaveUp: 0 });
  });

  it('frees the slot while a rate-limited read waits, so other reads go on', async () => {
    const backoff = deferred<void>();
    const limiter = createReadLimiter({ concurrency: 1, backoffMs: [100], isRateLimited, sleep: () => backoff.promise });
    let first = 0;
    const limited = limiter.run(async () => {
      first += 1;
      if (first === 1) throw new RateLimited();
      return 'first';
    });
    await flush();
    const other = limiter.run(async () => 'other');
    await expect(other).resolves.toBe('other');
    backoff.resolve();
    await expect(limited).resolves.toBe('first');
  });

  it('turns a synchronous throw into a failed read and keeps its slot count right', async () => {
    const limiter = createReadLimiter({ concurrency: 1, backoffMs: [], isRateLimited });
    await expect(limiter.run(() => { throw new Error('sync'); })).rejects.toThrow('sync');
    await expect(limiter.run(async () => 'next')).resolves.toBe('next');
  });

  it('refuses a concurrency or a wait that cannot work', () => {
    expect(() => createReadLimiter({ concurrency: 0, backoffMs: [], isRateLimited })).toThrow(/positive integer/);
    expect(() => createReadLimiter({ concurrency: 1.5, backoffMs: [], isRateLimited })).toThrow(/positive integer/);
    expect(() => createReadLimiter({ concurrency: 1, backoffMs: [-1], isRateLimited })).toThrow(/not negative/);
  });
});

class InTransit extends Error {
  constructor() {
    super('503 Service Unavailable');
  }
}
const isTransient = (error: unknown) => error instanceof InTransit;

describe('createReadLimiter with transit failures', () => {
  it('retries a read that failed in transit, with its own waits, then returns its answer', async () => {
    const waits: number[] = [];
    const limiter = createReadLimiter({
      concurrency: 1,
      backoffMs: [100, 300, 600],
      isRateLimited,
      isTransient,
      transientBackoffMs: [10, 30],
      sleep: async (ms) => { waits.push(ms); },
    });
    let calls = 0;
    const value = await limiter.run(async () => {
      calls += 1;
      if (calls < 3) throw new InTransit();
      return 'read';
    });
    expect(value).toBe('read');
    expect(waits).toEqual([10, 30]);
    expect(limiter.stats()).toEqual({ settled: 1, rateLimited: 0, gaveUp: 0 });
  });

  it('fails a read still failing in transit after its last wait, never answering empty', async () => {
    const limiter = createReadLimiter({
      concurrency: 1,
      backoffMs: [100, 300, 600],
      isRateLimited,
      isTransient,
      transientBackoffMs: [10, 30],
      sleep: async () => {},
    });
    const read = jest.fn(async () => { throw new InTransit(); });
    await expect(limiter.run(read)).rejects.toBeInstanceOf(InTransit);
    expect(read).toHaveBeenCalledTimes(3);
    expect(limiter.stats()).toEqual({ settled: 1, rateLimited: 0, gaveUp: 1 });
  });

  it('counts rate limits and transit failures apart, each against its own waits', async () => {
    const waits: number[] = [];
    const limiter = createReadLimiter({
      concurrency: 1,
      backoffMs: [100],
      isRateLimited,
      isTransient,
      transientBackoffMs: [10],
      sleep: async (ms) => { waits.push(ms); },
    });
    const failures = [new InTransit(), new RateLimited()];
    const value = await limiter.run(async () => {
      const failure = failures.shift();
      if (failure) throw failure;
      return 'read';
    });
    expect(value).toBe('read');
    expect(waits).toEqual([10, 100]);
    expect(limiter.stats()).toEqual({ settled: 1, rateLimited: 1, gaveUp: 0 });
  });

  it('retries no transit failure unless told how', async () => {
    const limiter = createReadLimiter({ concurrency: 1, backoffMs: [100], isRateLimited, sleep: async () => {} });
    const read = jest.fn(async () => { throw new InTransit(); });
    await expect(limiter.run(read)).rejects.toBeInstanceOf(InTransit);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('refuses a transit wait that cannot work', () => {
    expect(() =>
      createReadLimiter({ concurrency: 1, backoffMs: [], isRateLimited, isTransient, transientBackoffMs: [Number.NaN] }),
    ).toThrow(/not negative/);
  });
});

describe('isTransientReadError', () => {
  it('knows a server error in each transport\'s words', () => {
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql answered 503'))).toBe(true);
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql answered 500'))).toBe(true);
    expect(isTransientReadError(new Error('Unexpected status code: 502'))).toBe(true);
    expect(isTransientReadError(new Error('504 Gateway Timeout'))).toBe(true);
    expect(isTransientReadError(new Error('UNAVAILABLE: upstream connect error'))).toBe(true);
    expect(isTransientReadError(new Error('DEADLINE_EXCEEDED: deadline exceeded'))).toBe(true);
  });

  it('knows a connection that failed, dropped or timed out', () => {
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql did not answer: fetch failed'))).toBe(true);
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql did not answer: This operation was aborted'))).toBe(true);
    expect(isTransientReadError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isTransientReadError(new Error('read ECONNRESET'))).toBe(true);
    expect(isTransientReadError(new Error('socket hang up'))).toBe(true);
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql returned errors: Request timed out'))).toBe(true);
  });

  it('finds one wrapped as the cause of a list read that failed', () => {
    const page = new Error('[sui-graphql] https://graphql.example/graphql answered 502');
    const list = new Error('events could not be read', { cause: page });
    expect(isTransientReadError(new Error('scan failed', { cause: list }))).toBe(true);
  });

  it('leaves a rate limit to its own waits', () => {
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql answered 429'))).toBe(false);
    expect(isTransientReadError(new Error('Unexpected status code: 429'))).toBe(false);
  });

  it('does not retry an answer that asking again would repeat', () => {
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql answered 400'))).toBe(false);
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql answered 404'))).toBe(false);
    expect(isTransientReadError(new Error('Unexpected status code: 403'))).toBe(false);
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql returned errors: Invalid filter'))).toBe(false);
    expect(isTransientReadError(new Error('[sui-graphql] https://graphql.example/graphql sent an unreadable body'))).toBe(false);
    expect(isTransientReadError(new Error('object 5030 not found'))).toBe(false);
    expect(isTransientReadError(null)).toBe(false);
    expect(isTransientReadError(undefined)).toBe(false);
  });
});

describe('isRateLimitedReadError', () => {
  it('knows a rate limit in each transport\'s words', () => {
    expect(isRateLimitedReadError(new Error('[sui-graphql] https://graphql.example/graphql answered 429'))).toBe(true);
    expect(isRateLimitedReadError(new Error('Unexpected status code: 429'))).toBe(true);
    expect(isRateLimitedReadError(new Error('RESOURCE_EXHAUSTED: slow down'))).toBe(true);
    expect(isRateLimitedReadError(new Error('429 Too Many Requests'))).toBe(true);
    expect(isRateLimitedReadError('rate limited')).toBe(true);
  });

  it('finds one wrapped as the cause of a list read that failed', () => {
    const page = new Error('[sui-graphql] https://graphql.example/graphql answered 429');
    const list = new Error('events could not be read', { cause: page });
    expect(isRateLimitedReadError(new Error('scan failed', { cause: list }))).toBe(true);
  });

  it('does not call other failures a rate limit', () => {
    expect(isRateLimitedReadError(new Error('[sui-graphql] https://graphql.example/graphql answered 503'))).toBe(false);
    expect(isRateLimitedReadError(new Error('Unexpected status code: 500'))).toBe(false);
    expect(isRateLimitedReadError(new Error('object 4290 not found'))).toBe(false);
    expect(isRateLimitedReadError(null)).toBe(false);
    expect(isRateLimitedReadError(undefined)).toBe(false);
  });
});
