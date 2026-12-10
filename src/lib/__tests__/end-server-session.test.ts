/**
 * endServerSession: sign-out's call to end the server session.
 *
 * Sign-out has already happened in the browser when this runs, so it must
 * never throw and never wait long: a failed call, an error answer and no
 * answer at all all resolve, and the caller's redirect follows.
 */

import { endServerSession } from '@/lib/end-server-session';

function answer(status: number): typeof fetch {
  return jest.fn(async () => ({ ok: status >= 200 && status < 300, status }) as Response);
}

describe('endServerSession', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks /api/zkLogin to sign out, with the cookie, and survives the page going away', async () => {
    const fetchImpl = answer(200);

    await expect(endServerSession({ fetchImpl })).resolves.toBe('ended');

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/zkLogin');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ action: 'logout' });
    expect(init.credentials).toBe('same-origin');
    expect(init.keepalive).toBe(true);
  });

  it('resolves when the server answers with an error', async () => {
    await expect(endServerSession({ fetchImpl: answer(503) })).resolves.toBe('not-confirmed');
  });

  it('resolves when fetch throws before it returns a promise', async () => {
    const fetchImpl = jest.fn(() => {
      throw new TypeError('Request cannot be constructed');
    }) as unknown as typeof fetch;

    await expect(endServerSession({ fetchImpl })).resolves.toBe('not-confirmed');
  });

  it('resolves when the request fails', async () => {
    const fetchImpl = jest.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    await expect(endServerSession({ fetchImpl })).resolves.toBe('not-confirmed');
  });

  it('gives up after the timeout when the server does not answer, and aborts the request', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetchImpl = jest.fn((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;

    const outcome = endServerSession({ fetchImpl, timeoutMs: 3000 });
    jest.advanceTimersByTime(3000);

    await expect(outcome).resolves.toBe('not-confirmed');
    expect(signal?.aborted).toBe(true);
  });

  it('resolves when there is no fetch to call', async () => {
    const saved = globalThis.fetch;
    // @ts-expect-error simulating an environment without fetch
    delete globalThis.fetch;
    try {
      await expect(endServerSession()).resolves.toBe('not-confirmed');
    } finally {
      globalThis.fetch = saved;
    }
  });
});
