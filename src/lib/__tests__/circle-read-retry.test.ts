import { SuiReadError } from '../sui-read';
import { CIRCLE_READ_RETRY_WAITS_MS, isRetryableCircleReadFailure } from '../circle-read-retry';

const globals = globalThis as unknown as { window?: unknown };

afterEach(() => {
  delete globals.window;
});

describe('isRetryableCircleReadFailure', () => {
  it('waits 1 s, 3 s, then 6 s: past the rate limit seen to outlast 4 s', () => {
    expect(CIRCLE_READ_RETRY_WAITS_MS).toEqual([1_000, 3_000, 6_000]);
  });

  it('tries again when no source answered, here or in a read it wrapped', () => {
    const layout = new SuiReadError('the Move layout of 0x1::m::Circle could not be read', 'unavailable', {
      cause: new Error('[sui-graphql] https://graphql.example/graphql did not answer: Failed to fetch'),
    });
    expect(isRetryableCircleReadFailure(layout)).toBe(true);
    const wrapped = new SuiReadError('0x2 (0x1::m::Circle) could not be read', 'unreadable', { cause: layout });
    expect(isRetryableCircleReadFailure(wrapped)).toBe(true);
  });

  it('tries again after a rate limit or a failure in transit', () => {
    expect(isRetryableCircleReadFailure(new Error('[sui-graphql] https://graphql.example/graphql answered 429'))).toBe(true);
    expect(isRetryableCircleReadFailure(new Error('[sui-graphql] https://graphql.example/graphql answered 503'))).toBe(true);
    expect(isRetryableCircleReadFailure(new Error('Join - the members table did not answer'))).toBe(true);
  });

  it("tries again when a browser could not read the answer (a hidden 429)", () => {
    globals.window = {};
    expect(
      isRetryableCircleReadFailure(new Error('[sui-graphql] https://graphql.example/graphql did not answer: Failed to fetch')),
    ).toBe(true);
  });

  it('gives a final answer at once for what asking again would repeat', () => {
    expect(isRetryableCircleReadFailure(new SuiReadError('0x2 is not a circle', 'unexpected-type'))).toBe(false);
    expect(isRetryableCircleReadFailure(new SuiReadError('not served here', 'unsupported'))).toBe(false);
    expect(isRetryableCircleReadFailure(new SuiReadError('0x2 could not be decoded', 'unreadable'))).toBe(false);
    expect(isRetryableCircleReadFailure(new Error('Invalid circle object data received'))).toBe(false);
    expect(isRetryableCircleReadFailure(new Error('[sui-graphql] https://graphql.example/graphql answered 404'))).toBe(false);
  });
});
