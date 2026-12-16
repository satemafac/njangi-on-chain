/**
 * POST /api/onramp/coinbase/session: a purchase is only ever for the
 * signed-in member's own wallet.
 *
 * The body's walletAddress says which account the page shows; it must be the
 * session's address, and the route then acts on the session's address. A
 * signed-out caller reaches neither the wallet screen nor the drift lookup.
 * The stateless refusals before the sign-in check keep their order: the
 * network gate, then the region block.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import handler from '@/pages/api/onramp/coinbase/session';
import * as sessionRegistry from '@/lib/zklogin-session-registry';
import {
  getZkLoginSessionStore,
  type ZkLoginSessionRecord,
} from '@/lib/zklogin-session-registry';

const mockCreateSessionToken = jest.fn();
const mockScreenRampWallet = jest.fn();
const mockGetDriftStatusForAddress = jest.fn();

// The route reads legal acceptance before anything goes to Coinbase; these
// tests are about other refusals, so the member has accepted.
jest.mock('@/lib/legal-acceptance-server', () => ({
  hasAcceptedAllLegalDocs: async () => ({ accepted: true, missing: [] }),
}));

jest.mock('@/lib/ramp-wallet-screen', () => ({
  screenRampWallet: (...args: unknown[]) => mockScreenRampWallet(...args),
}));

jest.mock('@/lib/zklogin-address-bindings', () => ({
  getDriftStatusForAddress: (...args: unknown[]) => mockGetDriftStatusForAddress(...args),
  addressDriftErrorBody: (previousAddresses: string[]) => ({
    error: 'ADDRESS_DRIFT',
    message: 'Address drift.',
    previousAddresses,
  }),
}));

// No network: nothing is ever requested from Coinbase.
jest.mock('@/services/coinbase-onramp-service', () => {
  class MockCoinbaseOnrampError extends Error {
    readonly code: string;
    readonly statusCode: number;
    readonly fallbackProvider: 'moonpay' | null;
    readonly exposeMessage: boolean;

    constructor(message: string, code: string, statusCode: number) {
      super(message);
      this.code = code;
      this.statusCode = statusCode;
      this.fallbackProvider = 'moonpay';
      this.exposeMessage = false;
    }
  }

  return {
    CoinbaseOnrampService: jest.fn(() => ({
      createSessionToken: mockCreateSessionToken,
    })),
    CoinbaseOnrampError: MockCoinbaseOnrampError,
    maskWalletAddress: (walletAddress: string) =>
      `${walletAddress.slice(0, 8)}...${walletAddress.slice(-4)}`,
  };
});

type MockResponse = NextApiResponse & { statusCode: number; body: unknown };

// Synthetic values only (public repository).
const MEMBER_A = '0x' + 'a1'.repeat(32);
const MEMBER_B = '0x' + 'b2'.repeat(32);
const SHORT_FORM_SESSION = '0x' + '0'.repeat(60) + 'c3d4';
const SESSION_ID = 'coinbase-sign-in-session';
const ENV_KEYS = [
  'NEXT_PUBLIC_SUI_NETWORK',
  'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED',
  'NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED',
  'COINBASE_ONRAMP_ALLOWED_ORIGINS',
] as const;

// The route keeps per-IP limits in memory for the life of the module, so
// every request here comes from its own documentation-range address.
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `203.0.113.${ipCounter}`;
}

function signInAs(userAddr: string, options: { proofs?: boolean } = {}): void {
  const proofs = options.proofs ?? true;
  const record: ZkLoginSessionRecord = {
    provider: 'Google',
    maxEpoch: 100,
    randomness: 'rand',
    ephemeralPrivateKey: 'ephemeral-key',
    account: {
      provider: 'Google',
      userAddr,
      zkProofs: {
        proofPoints: proofs ? { a: ['1'], b: [['2']], c: ['3'] } : { a: [], b: [], c: [] },
        issBase64Details: { value: 'iss', indexMod4: 0 },
        headerBase64: 'header',
      },
      ephemeralPrivateKey: 'ephemeral-key',
      userSalt: '42',
      sub: 'sub-' + userAddr.slice(2, 6),
      aud: 'aud',
      maxEpoch: 100,
    },
  };
  getZkLoginSessionStore().set(SESSION_ID, record);
}

function createMockRequest(input: {
  walletAddress: string;
  cookies?: Record<string, string>;
  headers?: Record<string, string>;
}): NextApiRequest {
  return {
    method: 'POST',
    body: { walletAddress: input.walletAddress, preferredAssetIntent: 'USDC_ON_SUI', country: 'US' },
    headers: { 'x-vercel-ip-country': 'US', ...input.headers },
    cookies: input.cookies ?? { 'session-id': SESSION_ID },
    socket: { remoteAddress: nextIp() },
  } as unknown as NextApiRequest;
}

function createMockResponse(): MockResponse {
  const headers = new Map<string, string>();
  const res = { statusCode: 200, body: undefined as unknown } as MockResponse;
  (res as unknown as { setHeader: unknown }).setHeader = jest.fn(
    (key: string, value: string | number | readonly string[]) => {
      headers.set(key.toLowerCase(), Array.isArray(value) ? value.join(',') : String(value));
      return res;
    },
  );
  (res as unknown as { getHeader: unknown }).getHeader = jest.fn((key: string) =>
    headers.get(key.toLowerCase()),
  );
  (res as unknown as { status: unknown }).status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  (res as unknown as { json: unknown }).json = jest.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  (res as unknown as { end: unknown }).end = jest.fn(() => res);
  return res;
}

async function post(input: Parameters<typeof createMockRequest>[0]): Promise<MockResponse> {
  const res = createMockResponse();
  await handler(createMockRequest(input), res);
  return res;
}

function expectNothingMinted(): void {
  expect(mockScreenRampWallet).not.toHaveBeenCalled();
  expect(mockGetDriftStatusForAddress).not.toHaveBeenCalled();
  expect(mockCreateSessionToken).not.toHaveBeenCalled();
}

describe('POST /api/onramp/coinbase/session: sign-in', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
    process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED = 'true';
    getZkLoginSessionStore().clear();
    mockCreateSessionToken.mockReset().mockResolvedValue({
      token: 'session-token',
      channelId: 'channel-1',
      assetIntent: 'USDC_ON_SUI',
    });
    mockScreenRampWallet.mockReset().mockResolvedValue({ refused: false });
    mockGetDriftStatusForAddress
      .mockReset()
      .mockResolvedValue({ drifted: false, previousAddresses: [] });
    for (const level of ['log', 'info', 'warn', 'error'] as const) {
      jest.spyOn(console, level).mockImplementation(() => {});
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    getZkLoginSessionStore().clear();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('refuses a request with no session cookie: 401, sign in again, nothing screened or minted', async () => {
    const res = await post({ walletAddress: MEMBER_A, cookies: {} });

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({
      provider: 'coinbase',
      error: 'AUTH_REQUIRED',
      message: expect.any(String),
      requiresReauth: true,
      fallbackProvider: null,
    });
    expectNothingMinted();
  });

  it('refuses a cookie that names no session (unknown or expired) with 401', async () => {
    const res = await post({ walletAddress: MEMBER_A, cookies: { 'session-id': 'no-such-session' } });

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual(expect.objectContaining({ error: 'AUTH_REQUIRED', requiresReauth: true }));
    expectNothingMinted();
  });

  it('refuses a sign-in that never finished (no proof points) with 401', async () => {
    signInAs(MEMBER_A, { proofs: false });

    const res = await post({ walletAddress: MEMBER_A });

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual(expect.objectContaining({ error: 'AUTH_REQUIRED' }));
    expectNothingMinted();
  });

  it('refuses a wallet other than the signed-in one: 403, nothing screened or minted', async () => {
    signInAs(MEMBER_A);

    const res = await post({ walletAddress: MEMBER_B });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      provider: 'coinbase',
      error: 'SESSION_ADDRESS_MISMATCH',
      message: expect.any(String),
      fallbackProvider: null,
    });
    expectNothingMinted();
  });

  it('accepts the signed-in wallet in other casing or short form, and acts on the session address', async () => {
    signInAs(SHORT_FORM_SESSION);

    const res = await post({ walletAddress: '0xC3D4' });

    expect(res.statusCode).toBe(200);
    expect(mockScreenRampWallet).toHaveBeenCalledWith(SHORT_FORM_SESSION);
    expect(mockGetDriftStatusForAddress).toHaveBeenCalledWith(SHORT_FORM_SESSION);
    expect(mockCreateSessionToken).toHaveBeenCalledWith(
      expect.objectContaining({ walletAddress: SHORT_FORM_SESSION }),
    );
  });

  it('answers 503, not 401, when the session store cannot be read, and mints nothing', async () => {
    jest
      .spyOn(sessionRegistry, 'getZkLoginSessionAccount')
      .mockRejectedValue(new Error('connection refused'));

    const res = await post({ walletAddress: MEMBER_A });

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(expect.objectContaining({ error: 'SESSION_UNVERIFIED' }));
    expect(res.body).not.toHaveProperty('requiresReauth');
    expectNothingMinted();
  });

  it('still refuses a signed-out request from a blocked region with 403 BLOCKED_REGION', async () => {
    const res = await post({
      walletAddress: MEMBER_A,
      cookies: {},
      headers: { 'x-vercel-ip-country': 'IR' },
    });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual(expect.objectContaining({ error: 'BLOCKED_REGION' }));
    expectNothingMinted();
  });

  it('refuses a signed-out request on testnet with 503 RAMP_TESTNET, as the network gate comes first', async () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';

    const res = await post({ walletAddress: MEMBER_A, cookies: {} });

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(expect.objectContaining({ error: 'RAMP_TESTNET' }));
    expectNothingMinted();
  });

  it('never shows a signed-out caller the drift lookup; the signed-in owner gets 409 as before', async () => {
    mockGetDriftStatusForAddress.mockResolvedValue({ drifted: true, previousAddresses: [MEMBER_B] });

    const signedOut = await post({ walletAddress: MEMBER_A, cookies: {} });
    expect(signedOut.statusCode).toBe(401);
    expect(signedOut.body).not.toHaveProperty('previousAddresses');
    expect(mockGetDriftStatusForAddress).not.toHaveBeenCalled();

    signInAs(MEMBER_A);
    const owner = await post({ walletAddress: MEMBER_A });
    expect(owner.statusCode).toBe(409);
    expect(owner.body).toEqual(expect.objectContaining({ previousAddresses: [MEMBER_B] }));
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
  });

  it('keys the per-wallet daily limit on the session address, whatever spelling the body uses', async () => {
    const sessionAddress = '0x' + '0'.repeat(60) + 'e5f6';
    signInAs(sessionAddress);

    // 100 a day per wallet. Half the requests name the wallet in short form,
    // half in full: one bucket only if the limit follows the session address.
    for (let i = 0; i < 100; i += 1) {
      const res = await post({ walletAddress: i % 2 === 0 ? '0xE5F6' : sessionAddress });
      expect(res.statusCode).toBe(200);
    }

    const over = await post({ walletAddress: '0xe5f6' });
    expect(over.statusCode).toBe(429);
    expect(over.body).toEqual(expect.objectContaining({ error: 'RATE_LIMITED' }));
  });
});
