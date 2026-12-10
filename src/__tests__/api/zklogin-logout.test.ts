/**
 * /api/zkLogin `logout`: sign-out ends the server session.
 *
 * - It deletes the session row the `session-id` cookie names, and only that
 *   one: the same account on another device keeps its session.
 * - It expires the cookie with the attributes it was set with (HttpOnly,
 *   SameSite=Lax, Path=/, Secure in production) and Max-Age=0.
 * - The cookie is expired on every answer: no cookie, a row already gone, a
 *   store that cannot delete, a store that cannot be read at all.
 * All session ids here are synthetic.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

type StoredSession = Record<string, unknown>;
const mockStore = new Map<string, StoredSession>();
const mockDeleteSession = jest.fn();
const mockHasSession = jest.fn();
const mockCountSessions = jest.fn();

jest.mock('@/lib/zklogin-session-registry', () => ({
  getZkLoginSession: async (id: string) => mockStore.get(id) ?? null,
  setZkLoginSession: async (id: string, value: StoredSession) => {
    mockStore.set(id, value);
  },
  deleteZkLoginSession: (id: string) => mockDeleteSession(id),
  hasZkLoginSession: (id: string) => mockHasSession(id),
  countZkLoginSessions: () => mockCountSessions(),
  deleteZkLoginSessionsForUser: jest.fn(),
}));
jest.mock('@/services/enokiZkLoginService', () => ({
  enokiZkLoginService: { handleCallback: jest.fn(), beginLogin: jest.fn() },
  ClientSigningRequiredError: class ClientSigningRequiredError extends Error {},
}));
jest.mock('@/services/zkLoginService', () => ({}));
jest.mock('@/services/network-config', () => ({ getCurrentNetwork: () => 'testnet' }));
jest.mock('@/lib/canonical-host', () => ({
  getCanonicalBaseOrigin: () => null,
  normalizeOrigin: (value: string) => value,
  preferCanonicalOrigin: (value: string) => value,
}));
jest.mock('@/lib/sui-epoch', () => ({
  SuiNetworkUnavailableError: class SuiNetworkUnavailableError extends Error {},
}));
jest.mock('@/lib/sanctions', () => ({
  screenAddress: jest.fn(),
  sanctionsErrorBody: jest.fn(),
}));
jest.mock('@/lib/zklogin-address-bindings', () => ({
  checkAddressDrift: jest.fn(),
  alertDrift: jest.fn(),
}));
jest.mock('@/config/feature-flags', () => ({
  disabledResponse: jest.fn(),
  isLegacyRailEnabled: () => false,
  isSwapsEnabled: () => true,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const handler = require('@/pages/api/zkLogin').default as (
  req: NextApiRequest,
  res: NextApiResponse,
) => Promise<unknown>;

const THIS_BROWSER = 'session-this-browser';
const OTHER_DEVICE = 'session-other-device';

interface FakeRes {
  statusCode: number;
  body: Record<string, unknown> | undefined;
  headers: Record<string, unknown>;
}

async function logout(cookies: Record<string, string>): Promise<FakeRes> {
  const out: FakeRes = { statusCode: 0, body: undefined, headers: {} };
  const res = {
    status(code: number) {
      out.statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      out.body = payload;
      return res;
    },
    setHeader(name: string, value: unknown) {
      out.headers[name] = value;
      return res;
    },
  };
  const req = { method: 'POST', body: { action: 'logout' }, cookies, headers: {} };
  await handler(req as unknown as NextApiRequest, res as unknown as NextApiResponse);
  return out;
}

function cookieParts(res: FakeRes): string[] {
  const header = res.headers['Set-Cookie'];
  expect(typeof header).toBe('string');
  return (header as string).split('; ');
}

function expectCookieExpired(res: FakeRes) {
  const parts = cookieParts(res);
  expect(parts[0]).toBe('session-id=');
  expect(parts).toEqual(
    expect.arrayContaining(['Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']),
  );
}

function account(sub: string): StoredSession {
  return { provider: 'Google', account: { userAddr: '0x' + 'a1'.repeat(32), sub } };
}

beforeEach(() => {
  mockStore.clear();
  mockDeleteSession.mockReset();
  mockDeleteSession.mockImplementation(async (id: string) => {
    mockStore.delete(id);
  });
  mockHasSession.mockReset();
  mockHasSession.mockImplementation(async (id: string) => mockStore.has(id));
  mockCountSessions.mockReset();
  mockCountSessions.mockImplementation(async () => mockStore.size);
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('/api/zkLogin logout', () => {
  it("ends this browser's session and expires its cookie", async () => {
    mockStore.set(THIS_BROWSER, account('sub-one'));

    const res = await logout({ 'session-id': THIS_BROWSER });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ signedOut: true });
    expect(mockDeleteSession).toHaveBeenCalledWith(THIS_BROWSER);
    expect(mockStore.has(THIS_BROWSER)).toBe(false);
    expectCookieExpired(res);
  });

  it('leaves the same account signed in on another device', async () => {
    mockStore.set(THIS_BROWSER, account('sub-one'));
    mockStore.set(OTHER_DEVICE, account('sub-one'));

    await logout({ 'session-id': THIS_BROWSER });

    expect(mockDeleteSession).toHaveBeenCalledTimes(1);
    expect(mockStore.has(OTHER_DEVICE)).toBe(true);
  });

  it('expires the cookie with Secure in production, as it was set', async () => {
    const env = process.env as Record<string, string | undefined>;
    const saved = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      mockStore.set(THIS_BROWSER, account('sub-one'));
      const res = await logout({ 'session-id': THIS_BROWSER });
      expect(cookieParts(res)).toContain('Secure');
      expectCookieExpired(res);
    } finally {
      env.NODE_ENV = saved;
    }
  });

  it('answers a browser with no session cookie without touching the store', async () => {
    const res = await logout({});

    expect(res.statusCode).toBe(200);
    expect(mockDeleteSession).not.toHaveBeenCalled();
    expectCookieExpired(res);
  });

  it('answers 200 when the session is already gone (another tab signed out first)', async () => {
    mockStore.set(THIS_BROWSER, account('sub-one'));
    const first = await logout({ 'session-id': THIS_BROWSER });
    expect(first.statusCode).toBe(200);

    // The second tab still sends the id it had; the row no longer exists.
    const second = await logout({ 'session-id': THIS_BROWSER });

    expect(second.statusCode).toBe(200);
    expect(second.body).toEqual({ signedOut: true });
    expectCookieExpired(second);
  });

  it('still expires the cookie when the store cannot delete the session', async () => {
    mockStore.set(THIS_BROWSER, account('sub-one'));
    mockDeleteSession.mockRejectedValue(new Error('connection refused'));

    const res = await logout({ 'session-id': THIS_BROWSER });

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(
      expect.objectContaining({ signedOut: true, code: 'SESSION_STORE_UNAVAILABLE' }),
    );
    expectCookieExpired(res);
  });

  it('expires the cookie even when the store cannot be read at all', async () => {
    // The route logs the session state (has + count) for every other action.
    // Sign-out is answered before that, so a dead store cannot turn it into a
    // 500 that leaves the cookie in place.
    mockHasSession.mockRejectedValue(new Error('connection refused'));
    mockCountSessions.mockRejectedValue(new Error('connection refused'));
    mockDeleteSession.mockRejectedValue(new Error('connection refused'));

    const res = await logout({ 'session-id': THIS_BROWSER });

    expect(res.statusCode).toBe(503);
    expectCookieExpired(res);
    expect(mockHasSession).not.toHaveBeenCalled();
    expect(mockCountSessions).not.toHaveBeenCalled();
  });

  it('never writes the session id to the logs', async () => {
    mockDeleteSession.mockRejectedValue(new Error('connection refused'));
    const error = console.error as jest.Mock;

    await logout({ 'session-id': THIS_BROWSER });

    expect(JSON.stringify(error.mock.calls)).not.toContain(THIS_BROWSER);
  });
});
