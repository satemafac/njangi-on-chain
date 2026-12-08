import {
  CIRCLE_READING_CONCURRENCY,
  CIRCLE_READING_TRANSIT_WAITS_MS,
  CIRCLE_READING_WAITS_MS,
  createCircleReadingLimiter,
  isUnansweredRead,
} from '../circle-reading-limiter';
import { SuiReadError } from '../sui-read';

// The shape a browser saw under a shared rate limit (NJA-4877): the discovery
// error wraps the read layer's "no source read", whose cause is GraphQL's
// reply, not gRPC's hidden "Failed to fetch".
const unansweredMarkerRead = () =>
  new Error('[cycle-escrow-discovery] Could not read the open-round marker of a circle', {
    cause: new SuiReadError('[sui-read] no source read an object', 'unavailable', {
      cause: new Error('[v2-read:graphql] Object not found'),
    }),
  });

describe('circle readings wait out a read no source answered (NJA-4877)', () => {
  it('counts "no source answered" as worth waiting for, here or as a cause', () => {
    expect(isUnansweredRead(new SuiReadError('no source read it', 'unavailable'))).toBe(true);
    expect(isUnansweredRead(unansweredMarkerRead())).toBe(true);
  });

  it('never waits for an answer that asking again repeats', () => {
    expect(isUnansweredRead(new SuiReadError('a coin, not a circle', 'unexpected-type'))).toBe(false);
    expect(isUnansweredRead(new SuiReadError('not served off JSON-RPC', 'unsupported'))).toBe(false);
    expect(isUnansweredRead(new SuiReadError('fields do not parse', 'unreadable'))).toBe(false);
    expect(
      isUnansweredRead(
        new SuiReadError('a coin, not a circle', 'unexpected-type', {
          cause: new SuiReadError('no source read it', 'unavailable'),
        }),
      ),
    ).toBe(false);
    expect(isUnansweredRead(new Error('Invalid circle object data received'))).toBe(false);
    expect(isUnansweredRead(undefined)).toBe(false);
  });

  it('tries an unanswered read again after 1 s, 3 s and 6 s, then fails with its error', async () => {
    const waits: number[] = [];
    const limiter = createCircleReadingLimiter(async (ms) => void waits.push(ms));
    const error = unansweredMarkerRead();
    const read = jest.fn(async () => {
      throw error;
    });
    await expect(limiter.run(read)).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(1 + CIRCLE_READING_WAITS_MS.length);
    expect(waits).toEqual([1_000, 3_000, 6_000]);
    expect(limiter.stats()).toEqual({ settled: 1, rateLimited: 4, gaveUp: 1 });
  });

  it('answers as soon as a retry lands', async () => {
    const waits: number[] = [];
    const limiter = createCircleReadingLimiter(async (ms) => void waits.push(ms));
    let calls = 0;
    const value = await limiter.run(async () => {
      calls += 1;
      if (calls < 3) throw unansweredMarkerRead();
      return 'round';
    });
    expect(value).toBe('round');
    expect(waits).toEqual([1_000, 3_000]);
  });

  it('tries a failure in transit again after 1 s and 3 s', async () => {
    const waits: number[] = [];
    const limiter = createCircleReadingLimiter(async (ms) => void waits.push(ms));
    await expect(
      limiter.run(async () => {
        throw new Error('503 Service Unavailable');
      }),
    ).rejects.toThrow('503');
    expect(waits).toEqual([...CIRCLE_READING_TRANSIT_WAITS_MS]);
  });

  it('fails at once on an answer that is not what was asked for', async () => {
    const waits: number[] = [];
    const limiter = createCircleReadingLimiter(async (ms) => void waits.push(ms));
    const read = jest.fn(async () => {
      throw new SuiReadError('a coin, not a circle', 'unexpected-type');
    });
    await expect(limiter.run(read)).rejects.toThrow('a coin, not a circle');
    expect(read).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });

  it('reads a few circles at a time', async () => {
    const limiter = createCircleReadingLimiter(async () => {});
    let inFlight = 0;
    let most = 0;
    const releases: Array<() => void> = [];
    const reads = Array.from({ length: 10 }, () =>
      limiter.run(async () => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise<void>((resolve) => releases.push(resolve));
        inFlight -= 1;
      }),
    );
    while (releases.length < CIRCLE_READING_CONCURRENCY) await Promise.resolve();
    expect(most).toBe(CIRCLE_READING_CONCURRENCY);
    while (releases.length > 0 || inFlight > 0) {
      releases.splice(0).forEach((release) => release());
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await Promise.all(reads);
    expect(most).toBe(CIRCLE_READING_CONCURRENCY);
  });
});
