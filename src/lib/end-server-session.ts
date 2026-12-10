// end-server-session.ts — sign-out's call to end the server session.
//
// Sign-out clears the browser's own state first (AuthContext.logout). This
// then asks /api/zkLogin to end the server session the HttpOnly `session-id`
// cookie names and to expire that cookie, which page code cannot do itself.
//
// It never throws and never waits longer than `timeoutMs`: a server that fails,
// answers an error or does not answer must not hold up a sign-out that has
// already happened in the browser. `keepalive` lets the request finish if the
// page goes away first.

export const END_SERVER_SESSION_TIMEOUT_MS = 3000;

export type EndServerSessionOutcome = 'ended' | 'not-confirmed';

export async function endServerSession(
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<EndServerSessionOutcome> {
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) {
    return 'not-confirmed';
  }
  const timeoutMs = options.timeoutMs ?? END_SERVER_SESSION_TIMEOUT_MS;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Started inside a promise so that a fetch that throws synchronously still
  // ends in 'not-confirmed' rather than an exception.
  const request = Promise.resolve()
    .then(() =>
      fetchImpl('/api/zkLogin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
        credentials: 'same-origin',
        keepalive: true,
        signal: controller?.signal,
      }),
    )
    .then((response): EndServerSessionOutcome => (response.ok ? 'ended' : 'not-confirmed'))
    .catch((): EndServerSessionOutcome => 'not-confirmed');

  const timeout = new Promise<EndServerSessionOutcome>((resolve) => {
    timer = setTimeout(() => {
      controller?.abort();
      resolve('not-confirmed');
    }, timeoutMs);
  });

  try {
    return await Promise.race([request, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
