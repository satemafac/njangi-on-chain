/**
 * NJA-5693: card ramps require a server-detected US location; a missing
 * location is refused.
 *
 * The same cases run against the Coinbase, MoonPay and Transak session
 * routes, which share src/lib/ramp-location.ts. The location is the edge
 * header (`x-vercel-ip-country`), never the body: a body that claims the US
 * from elsewhere is refused. The sanctioned-location block still answers
 * first, and the sign-in check, the wallet screen and the mint all come after.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import coinbaseHandler from '@/pages/api/onramp/coinbase/session';
import moonpayHandler from '@/pages/api/onramp/moonpay/session';
import transakHandler from '@/pages/api/onramp/transak/session';
import * as sessionRegistry from '@/lib/zklogin-session-registry';
import {
  getZkLoginSessionStore,
  type ZkLoginSessionRecord,
} from '@/lib/zklogin-session-registry';

const mockCoinbaseMint = jest.fn();
const mockMoonPayMint = jest.fn();
const mockTransakMint = jest.fn();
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

// No network: no provider is ever called; the tests only ask whether a route
// tried to mint.
jest.mock('@/services/coinbase-onramp-service', () => {
  class MockCoinbaseOnrampError extends Error {
    readonly code = 'COINBASE_ERROR';
    readonly statusCode = 502;
    readonly fallbackProvider = null;
    readonly exposeMessage = false;
  }
  return {
    CoinbaseOnrampService: jest.fn(() => ({
      createSessionToken: (...args: unknown[]) => mockCoinbaseMint(...args),
    })),
    CoinbaseOnrampError: MockCoinbaseOnrampError,
    maskWalletAddress: (walletAddress: string) =>
      `${walletAddress.slice(0, 8)}...${walletAddress.slice(-4)}`,
  };
});

jest.mock('@/services/moonpay-service', () => ({
  createMoonPaySession: (...args: unknown[]) => mockMoonPayMint(...args),
}));

jest.mock('@/services/transak-service', () => ({
  isTransakEnabled: () => true,
  createTransakSession: (...args: unknown[]) => mockTransakMint(...args),
}));

type Handler = (req: NextApiRequest, res: NextApiResponse) => Promise<unknown>;
type MockResponse = NextApiResponse & { statusCode: number; body: unknown };

// Synthetic values only (public repository).
const MEMBER = '0x' + 'd4'.repeat(32);
const SESSION_ID = 'us-location-session';
const ENV_KEYS = [
  'NEXT_PUBLIC_SUI_NETWORK',
  'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED',
  'NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED',
  'NEXT_PUBLIC_MOONPAY_ENABLED',
  'NEXT_PUBLIC_TRANSAK_ENABLED',
  'COINBASE_ONRAMP_ALLOWED_ORIGINS',
] as const;

interface Route {
  name: 'coinbase' | 'moonpay' | 'transak';
  handler: Handler;
  mint: jest.Mock;
  body: Record<string, unknown>;
  refusal: { status: number; field: 'error' | 'code' };
}

const ROUTES: Route[] = [
  {
    name: 'coinbase',
    handler: coinbaseHandler as Handler,
    mint: mockCoinbaseMint,
    body: { walletAddress: MEMBER, preferredAssetIntent: 'USDC_ON_SUI', country: 'US' },
    refusal: { status: 400, field: 'error' },
  },
  {
    name: 'moonpay',
    handler: moonpayHandler as Handler,
    mint: mockMoonPayMint,
    body: { walletAddress: MEMBER, preferredAssetIntent: 'SUI' },
    refusal: { status: 403, field: 'error' },
  },
  {
    name: 'transak',
    handler: transakHandler as Handler,
    mint: mockTransakMint,
    body: { walletAddress: MEMBER, preferredAssetIntent: 'USDC_ON_SUI', countryCode: 'US' },
    refusal: { status: 403, field: 'code' },
  },
];

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `203.0.113.${(ipCounter % 250) + 1}`;
}

function signIn(): void {
  const record: ZkLoginSessionRecord = {
    provider: 'Google',
    maxEpoch: 100,
    randomness: 'rand',
    ephemeralPrivateKey: 'ephemeral-key',
    account: {
      provider: 'Google',
      userAddr: MEMBER,
      zkProofs: {
        proofPoints: { a: ['1'], b: [['2']], c: ['3'] },
        issBase64Details: { value: 'iss', indexMod4: 0 },
        headerBase64: 'header',
      },
      ephemeralPrivateKey: 'ephemeral-key',
      userSalt: '42',
      sub: 'sub-location',
      aud: 'aud',
      maxEpoch: 100,
    },
  };
  getZkLoginSessionStore().set(SESSION_ID, record);
}

function createMockResponse(): MockResponse {
  const res = { statusCode: 200, body: undefined as unknown } as MockResponse;
  (res as unknown as { setHeader: unknown }).setHeader = jest.fn(() => res);
  (res as unknown as { getHeader: unknown }).getHeader = jest.fn();
  (res as unknown as { end: unknown }).end = jest.fn(() => res);
  (res as unknown as { status: unknown }).status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  (res as unknown as { json: unknown }).json = jest.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  return res;
}

async function post(
  route: Route,
  options: {
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
    cookies?: Record<string, string>;
  } = {},
): Promise<MockResponse> {
  const req = {
    method: 'POST',
    body: options.body ?? route.body,
    headers: options.headers ?? {},
    cookies: options.cookies ?? { 'session-id': SESSION_ID },
    socket: { remoteAddress: nextIp() },
  } as unknown as NextApiRequest;
  const res = createMockResponse();
  await route.handler(req, res);
  return res;
}

describe.each(ROUTES)('POST /api/onramp/$name/session: server-detected US location', (route) => {
  const saved: Record<string, string | undefined> = {};
  let sessionRead: jest.SpyInstance;

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
    process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED = 'true';
    process.env.NEXT_PUBLIC_MOONPAY_ENABLED = 'true';
    process.env.NEXT_PUBLIC_TRANSAK_ENABLED = 'true';
    getZkLoginSessionStore().clear();
    signIn();
    mockCoinbaseMint.mockReset().mockResolvedValue({
      token: 'session-token',
      channelId: 'channel-1',
      assetIntent: 'USDC_ON_SUI',
    });
    mockMoonPayMint.mockReset().mockReturnValue({ provider: 'moonpay', url: 'https://buy.example.invalid/' });
    mockTransakMint.mockReset().mockReturnValue({ provider: 'transak', url: 'https://global.example.invalid/' });
    mockScreenRampWallet.mockReset().mockResolvedValue({ refused: false });
    mockGetDriftStatusForAddress
      .mockReset()
      .mockResolvedValue({ drifted: false, previousAddresses: [] });
    sessionRead = jest.spyOn(sessionRegistry, 'getZkLoginSessionAccount');
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    getZkLoginSessionStore().clear();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  function expectRefusedBeforeEverything(res: MockResponse): void {
    expect(res.statusCode).toBe(route.refusal.status);
    expect(res.body).toEqual(
      expect.objectContaining({ [route.refusal.field]: 'UNSUPPORTED_REGION' }),
    );
    expect(sessionRead).not.toHaveBeenCalled();
    expect(mockScreenRampWallet).not.toHaveBeenCalled();
    expect(mockGetDriftStatusForAddress).not.toHaveBeenCalled();
    expect(route.mint).not.toHaveBeenCalled();
  }

  it('refuses a request with no detected location, and the body claiming the US does not help', async () => {
    expectRefusedBeforeEverything(await post(route));
  });

  it.each(['CM', 'FR', 'CA', 'UA'])(
    'refuses a server-detected %s location even though the body says US',
    async (country) => {
      expectRefusedBeforeEverything(await post(route, { headers: { 'x-vercel-ip-country': country } }));
    },
  );

  it.each(['', 'USA', 'U1'])('refuses a malformed location header (%p)', async (header) => {
    expectRefusedBeforeEverything(await post(route, { headers: { 'x-vercel-ip-country': header } }));
  });

  it('still answers a sanctioned location with BLOCKED_REGION, ahead of the US check', async () => {
    const res = await post(route, { headers: { 'x-vercel-ip-country': 'IR' } });

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual(expect.objectContaining({ [route.refusal.field]: 'BLOCKED_REGION' }));
    expect(route.mint).not.toHaveBeenCalled();
  });

  it('proceeds for a server-detected US location: signed in, wallet screened, then minted', async () => {
    const res = await post(route, { headers: { 'x-vercel-ip-country': 'US' } });

    expect(res.statusCode).toBe(200);
    expect(sessionRead).toHaveBeenCalledTimes(1);
    expect(mockScreenRampWallet).toHaveBeenCalledWith(MEMBER);
    expect(route.mint).toHaveBeenCalledTimes(1);
    expect(route.mint).toHaveBeenCalledWith(expect.objectContaining({ walletAddress: MEMBER }));
    expect(mockScreenRampWallet.mock.invocationCallOrder[0]).toBeLessThan(
      route.mint.mock.invocationCallOrder[0],
    );
  });

  it('keeps the sign-in check after the location: signed out in the US is asked to sign in', async () => {
    const res = await post(route, { headers: { 'x-vercel-ip-country': 'US' }, cookies: {} });

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual(expect.objectContaining({ error: 'AUTH_REQUIRED' }));
    expect(mockScreenRampWallet).not.toHaveBeenCalled();
    expect(route.mint).not.toHaveBeenCalled();
  });
});

describe('POST /api/onramp/coinbase/session: the body country has no default', () => {
  const route = ROUTES[0];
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
    signIn();
    mockCoinbaseMint.mockReset().mockResolvedValue({ token: 't', assetIntent: 'USDC_ON_SUI' });
    mockScreenRampWallet.mockReset().mockResolvedValue({ refused: false });
    mockGetDriftStatusForAddress
      .mockReset()
      .mockResolvedValue({ drifted: false, previousAddresses: [] });
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    getZkLoginSessionStore().clear();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('refuses a body that names no country, even from a US location', async () => {
    const res = await post(route, {
      headers: { 'x-vercel-ip-country': 'US' },
      body: { walletAddress: MEMBER, preferredAssetIntent: 'USDC_ON_SUI' },
    });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual(expect.objectContaining({ error: 'UNSUPPORTED_REGION' }));
    expect(mockScreenRampWallet).not.toHaveBeenCalled();
    expect(mockCoinbaseMint).not.toHaveBeenCalled();
  });

  it('refuses a body naming another country, even from a US location', async () => {
    const res = await post(route, {
      headers: { 'x-vercel-ip-country': 'US' },
      body: { walletAddress: MEMBER, preferredAssetIntent: 'USDC_ON_SUI', country: 'FR' },
    });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual(expect.objectContaining({ error: 'UNSUPPORTED_REGION' }));
    expect(mockCoinbaseMint).not.toHaveBeenCalled();
  });
});
