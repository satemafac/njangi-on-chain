/**
 * /api/zkLogin handleCallback refuses a callback from another tab.
 *
 * The `session-id` cookie is browser-wide and every beginLogin overwrites it,
 * while each tab keeps its own pending key. So a tab's late callback can reach
 * a session another tab started. Before this check the route returned that
 * session's stored account "immediately", without looking at the posted JWT,
 * and the tab showed the other sign-in's wallet. Now:
 * - a posted key that is not the session's key gets 409 SIGNIN_OTHER_TAB;
 * - a stored account is returned only to the same sub, aud and iss;
 * - a refusal leaves the session and its cookie alone (they are the other
 *   tab's);
 * - the tab's own callback runs as before: sanctions screen, drift check, then
 *   cleanup, in that order.
 * All identities and ids here are synthetic.
 */

import type { NextApiRequest, NextApiResponse } from 'next';
import { SIGNIN_OTHER_TAB, SIGNIN_OTHER_TAB_SERVER_MESSAGE } from '@/lib/auth-callback-outcome';

type StoredSession = Record<string, unknown>;
const mockStore = new Map<string, StoredSession>();
const mockDeleteSession = jest.fn();
const mockEnokiHandleCallback = jest.fn();
const mockScreen = jest.fn();
const mockDrift = jest.fn();
const mockCleanup = jest.fn();

jest.mock('@/lib/zklogin-session-registry', () => ({
  getZkLoginSession: async (id: string) => mockStore.get(id) ?? null,
  setZkLoginSession: async (id: string, value: StoredSession) => {
    mockStore.set(id, value);
  },
  deleteZkLoginSession: async (id: string) => {
    mockDeleteSession(id);
    mockStore.delete(id);
  },
  hasZkLoginSession: async (id: string) => mockStore.has(id),
  countZkLoginSessions: async () => mockStore.size,
  deleteZkLoginSessionsForUser: (...args: unknown[]) => mockCleanup(...args),
}));
jest.mock('@/services/enokiZkLoginService', () => ({
  enokiZkLoginService: {
    handleCallback: (...args: unknown[]) => mockEnokiHandleCallback(...args),
    beginLogin: jest.fn(),
  },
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
  screenAddress: (...args: unknown[]) => mockScreen(...args),
  sanctionsErrorBody: () => ({ error: 'SANCTIONS_BLOCKED', code: 'SANCTIONS_BLOCKED' }),
}));
jest.mock('@/lib/zklogin-address-bindings', () => ({
  checkAddressDrift: (...args: unknown[]) => mockDrift(...args),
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

const ISSUER = 'https://accounts.example.test';
const AUDIENCE = 'client-id-test';
const PERSON_A = { iss: ISSUER, aud: AUDIENCE, sub: 'person-a' };
const PERSON_B = { iss: ISSUER, aud: AUDIENCE, sub: 'person-b' };

/** An unsigned JWT: the route decodes the claims to compare them, nothing more. */
function jwtFor(claims: Record<string, unknown>): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ ...claims, exp: 4_000_000_000 })}.signature`;
}

function accountFor(person: typeof PERSON_A, userAddr: string) {
  return {
    provider: 'Google',
    userAddr,
    zkProofs: { proofPoints: { a: [], b: [], c: [] }, issBase64Details: {}, headerBase64: 'h' },
    userSalt: '1',
    sub: person.sub,
    aud: person.aud,
    iss: person.iss,
    maxEpoch: 10,
  };
}

/** The session a beginLogin in "tab B" left behind. */
function tabBSession(extra: StoredSession = {}): StoredSession {
  return {
    provider: 'Google',
    maxEpoch: 10,
    randomness: 'randomness-test',
    ephemeralPublicKey: 'public-key-tab-b',
    protocolVersion: 2,
    network: 'testnet',
    ...extra,
  };
}

interface FakeRes {
  statusCode: number;
  body: unknown;
  headers: Record<string, unknown>;
}

async function post(sessionId: string, body: Record<string, unknown>): Promise<FakeRes> {
  const out: FakeRes = { statusCode: 0, body: undefined, headers: {} };
  const res = {
    status(code: number) {
      out.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      out.body = payload;
      return res;
    },
    setHeader(name: string, value: unknown) {
      out.headers[name] = value;
      return res;
    },
  };
  const req = { method: 'POST', body, cookies: { 'session-id': sessionId }, headers: {} };
  await handler(req as unknown as NextApiRequest, res as unknown as NextApiResponse);
  return out;
}

beforeEach(() => {
  mockStore.clear();
  mockScreen.mockImplementation(async () => ({ blocked: false }));
  mockDrift.mockImplementation(async () => ({ drifted: false }));
  mockCleanup.mockImplementation(async () => undefined);
  mockEnokiHandleCallback.mockImplementation(async (jwt: string) => {
    const claims = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
    return {
      address: claims.sub === PERSON_B.sub ? '0xaddress-b' : '0xaddress-a',
      zkProofs: { proofPoints: { a: [], b: [], c: [] }, issBase64Details: {}, headerBase64: 'h' },
      userSalt: '1',
      sub: claims.sub,
      aud: claims.aud,
      iss: claims.iss,
    };
  });
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('handleCallback: a callback from another tab', () => {
  it("answers 409 to another tab's key and leaves that tab's session and cookie alone", async () => {
    const session = tabBSession();
    mockStore.set('session-1', session);
    const before = JSON.parse(JSON.stringify(session));

    const res = await post('session-1', {
      action: 'handleCallback',
      jwt: jwtFor(PERSON_A),
      network: 'testnet',
      ephemeralPublicKey: 'public-key-tab-a',
    });

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: SIGNIN_OTHER_TAB_SERVER_MESSAGE, code: SIGNIN_OTHER_TAB });
    expect(mockStore.get('session-1')).toEqual(before);
    expect(mockDeleteSession).not.toHaveBeenCalled();
    expect(res.headers['Set-Cookie']).toBeUndefined();
    expect(mockEnokiHandleCallback).not.toHaveBeenCalled();
  });

  it("answers 409 to the same key when the session's account is another person", async () => {
    const session = tabBSession({ account: accountFor(PERSON_B, '0xaddress-b') });
    mockStore.set('session-2', session);
    const before = JSON.parse(JSON.stringify(session));

    const res = await post('session-2', {
      action: 'handleCallback',
      jwt: jwtFor(PERSON_A),
      network: 'testnet',
      ephemeralPublicKey: 'public-key-tab-b',
    });

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({ error: SIGNIN_OTHER_TAB_SERVER_MESSAGE, code: SIGNIN_OTHER_TAB });
    expect(mockStore.get('session-2')).toEqual(before);
    expect(mockDeleteSession).not.toHaveBeenCalled();
    expect(res.headers['Set-Cookie']).toBeUndefined();
  });

  it('without a posted key (a page cached from before), still never hands over another person', async () => {
    mockStore.set('session-3', tabBSession({ account: accountFor(PERSON_B, '0xaddress-b') }));

    const res = await post('session-3', {
      action: 'handleCallback',
      jwt: jwtFor(PERSON_A),
      network: 'testnet',
    });

    expect(res.statusCode).toBe(409);
    expect((res.body as { code?: string }).code).toBe(SIGNIN_OTHER_TAB);
  });

  it('gives the account back to the same tab posting the same JWT again', async () => {
    const account = accountFor(PERSON_B, '0xaddress-b');
    mockStore.set('session-4', tabBSession({ account }));

    const res = await post('session-4', {
      action: 'handleCallback',
      jwt: jwtFor(PERSON_B),
      network: 'testnet',
      ephemeralPublicKey: 'public-key-tab-b',
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(account);
    expect(mockEnokiHandleCallback).not.toHaveBeenCalled();
  });

  it("processes the tab's own callback as before: screen, drift check, then cleanup", async () => {
    mockStore.set('session-5', tabBSession());

    const res = await post('session-5', {
      action: 'handleCallback',
      jwt: jwtFor(PERSON_B),
      network: 'testnet',
      ephemeralPublicKey: 'public-key-tab-b',
    });

    expect(res.statusCode).toBe(200);
    expect((res.body as { userAddr?: string }).userAddr).toBe('0xaddress-b');
    expect(mockEnokiHandleCallback).toHaveBeenCalledTimes(1);
    const [screen] = mockScreen.mock.invocationCallOrder;
    const [drift] = mockDrift.mock.invocationCallOrder;
    const [cleanup] = mockCleanup.mock.invocationCallOrder;
    expect(screen).toBeLessThan(drift);
    expect(drift).toBeLessThan(cleanup);
    expect((mockStore.get('session-5') as { account?: { sub?: string } }).account?.sub).toBe(PERSON_B.sub);
  });

  it('without a posted key and no account yet, goes on to the sign-in service as before', async () => {
    mockStore.set('session-6', tabBSession());

    const res = await post('session-6', {
      action: 'handleCallback',
      jwt: jwtFor(PERSON_B),
      network: 'testnet',
    });

    expect(res.statusCode).toBe(200);
    expect(mockEnokiHandleCallback).toHaveBeenCalledTimes(1);
  });
});
