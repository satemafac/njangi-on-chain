/**
 * POST /api/mainnet-signup: the public mainnet waitlist. The email is the
 * only thing a caller types; the wallet address stored next to it is only
 * ever the one their sign-in session (the HttpOnly `session-id` cookie)
 * resolves to. An address in the body is ignored, signed in or not.
 */

import type { NextApiRequest, NextApiResponse } from 'next';
import handler from '@/pages/api/mainnet-signup';
import mainnetSignupDatabase from '@/services/mainnet-signup-database';
import { consumeRateLimit } from '@/lib/rate-limit';
import { getZkLoginSessionAccount } from '@/lib/zklogin-session-registry';
import type { AccountData } from '@/services/zkLoginService';

jest.mock('@/services/mainnet-signup-database', () => ({
  __esModule: true,
  default: {
    createSignup: jest.fn(),
    emailExists: jest.fn(),
    getSignupCount: jest.fn(),
  },
}));

jest.mock('@/lib/rate-limit', () => ({
  consumeRateLimit: jest.fn(),
}));

jest.mock('@/lib/zklogin-session-registry', () => ({
  getZkLoginSessionAccount: jest.fn(),
}));

const mockedDb = mainnetSignupDatabase as jest.Mocked<typeof mainnetSignupDatabase>;
const mockedRateLimit = consumeRateLimit as jest.MockedFunction<typeof consumeRateLimit>;
const mockedGetSessionAccount = getZkLoginSessionAccount as jest.MockedFunction<
  typeof getZkLoginSessionAccount
>;

// Synthetic addresses, made up for this test.
const SESSION_ADDRESS = `0x${'a'.repeat(64)}`;
const OTHER_ADDRESS = `0x${'b'.repeat(64)}`;
const SESSION_ID = 'synthetic-session-id';
const EMAIL = 'member@example.com';

type MockRes = NextApiResponse & {
  statusCode: number;
  jsonBody: { success: boolean; message?: string } | undefined;
  headers: Record<string, unknown>;
};

function createRes(): MockRes {
  const res = {
    statusCode: 0,
    jsonBody: undefined as MockRes['jsonBody'],
    headers: {} as Record<string, unknown>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: MockRes['jsonBody']) {
      this.jsonBody = body;
      return this;
    },
    setHeader(key: string, value: unknown) {
      this.headers[key] = value;
      return this;
    },
  };
  return res as unknown as MockRes;
}

function createReq(
  body: Record<string, unknown>,
  cookies: Record<string, string> = {},
): NextApiRequest {
  return {
    method: 'POST',
    body,
    headers: { 'x-forwarded-for': '203.0.113.7' },
    query: {},
    cookies,
    socket: { remoteAddress: '203.0.113.7' },
  } as unknown as NextApiRequest;
}

function sessionAccount(userAddr: string): AccountData {
  return { userAddr } as AccountData;
}

/** The address argument of the one createSignup call. */
function storedAddress(): string | undefined {
  expect(mockedDb.createSignup).toHaveBeenCalledTimes(1);
  return mockedDb.createSignup.mock.calls[0][2];
}

describe('POST /api/mainnet-signup', () => {
  let consoleLogSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedRateLimit.mockResolvedValue({ allowed: true, remaining: 4, resetMs: 60_000 });
    mockedGetSessionAccount.mockResolvedValue(null);
    mockedDb.emailExists.mockResolvedValue(false);
    mockedDb.createSignup.mockImplementation(async (email) => ({
      id: 1,
      email,
      notification_preferences: { email: true, sms: false },
      signup_source: 'homepage',
      created_at: new Date(0),
      updated_at: new Date(0),
    }));
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('stores the session address for a signed-in caller', async () => {
    mockedGetSessionAccount.mockResolvedValue(sessionAccount(SESSION_ADDRESS));
    const res = createRes();

    await handler(createReq({ email: EMAIL }, { 'session-id': SESSION_ID }), res);

    expect(res.statusCode).toBe(200);
    expect(res.jsonBody?.success).toBe(true);
    expect(mockedGetSessionAccount).toHaveBeenCalledWith(SESSION_ID);
    expect(storedAddress()).toBe(SESSION_ADDRESS);
  });

  it('stores no address for a signed-out caller who sends one in the body', async () => {
    const res = createRes();

    await handler(createReq({ email: EMAIL, userAddress: OTHER_ADDRESS }), res);

    expect(res.statusCode).toBe(200);
    expect(res.jsonBody?.success).toBe(true);
    expect(mockedGetSessionAccount).toHaveBeenCalledWith(undefined);
    expect(storedAddress()).toBeUndefined();
  });

  it('ignores a body address that differs from the session address', async () => {
    mockedGetSessionAccount.mockResolvedValue(sessionAccount(SESSION_ADDRESS));
    const res = createRes();

    await handler(
      createReq({ email: EMAIL, userAddress: OTHER_ADDRESS }, { 'session-id': SESSION_ID }),
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(storedAddress()).toBe(SESSION_ADDRESS);
  });

  it('answers 503 and stores nothing when the session store cannot be read', async () => {
    mockedGetSessionAccount.mockRejectedValue(new Error('session store unreachable'));
    const res = createRes();

    await handler(createReq({ email: EMAIL }, { 'session-id': SESSION_ID }), res);

    expect(res.statusCode).toBe(503);
    expect(res.jsonBody).toEqual({
      success: false,
      message: "We couldn't check your sign-in. Please try again.",
    });
    expect(mockedDb.emailExists).not.toHaveBeenCalled();
    expect(mockedDb.createSignup).not.toHaveBeenCalled();
  });

  it('keys the rate limit on IP + email, not on a body address', async () => {
    await handler(createReq({ email: EMAIL, userAddress: SESSION_ADDRESS }), createRes());
    await handler(createReq({ email: EMAIL, userAddress: OTHER_ADDRESS }), createRes());
    await handler(createReq({ email: EMAIL }), createRes());

    const keys = mockedRateLimit.mock.calls.map(([opts]) => opts.key);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
  });

  it('throttles before reading the session', async () => {
    mockedRateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetMs: 30_000 });
    const res = createRes();

    await handler(createReq({ email: EMAIL }, { 'session-id': SESSION_ID }), res);

    expect(res.statusCode).toBe(429);
    expect(mockedGetSessionAccount).not.toHaveBeenCalled();
    expect(mockedDb.createSignup).not.toHaveBeenCalled();
  });
});
