/**
 * NJA-5392 — on a testnet deployment every card purchase is refused at the
 * session route before anything is minted, with the Coinbase flag on.
 *
 * The gate refuses every network but an explicit 'mainnet'. An unset
 * NEXT_PUBLIC_SUI_NETWORK runs as testnet (src/config/public-env.ts), so it
 * is refused too.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import {
  getZkLoginSessionStore,
  type ZkLoginSessionRecord,
} from '@/lib/zklogin-session-registry';

const mockCreateSessionToken = jest.fn();
const mockScreenAddress = jest.fn();

// Wallet screening fails CLOSED when Postgres is not configured; stub it so
// the mainnet case reaches the mint.
// The route reads legal acceptance before anything goes to Coinbase; these
// tests are about other refusals, so the member has accepted.
jest.mock('@/lib/legal-acceptance-server', () => ({
  hasAcceptedAllLegalDocs: async () => ({ accepted: true, missing: [] }),
}));

jest.mock('@/lib/sanctions', () => ({
  screenAddress: (...args: unknown[]) => mockScreenAddress(...args),
}));

// No network: the Coinbase service is replaced so nothing is ever requested
// from Coinbase. The test only asks whether the route TRIED to mint.
jest.mock('@/services/coinbase-onramp-service', () => {
  class MockCoinbaseOnrampError extends Error {
    readonly code: string;
    readonly statusCode: number;
    readonly fallbackProvider: 'moonpay' | null;
    readonly exposeMessage: boolean;

    constructor(
      message: string,
      code: string,
      statusCode: number,
      options?: { fallbackProvider?: 'moonpay' | null; exposeMessage?: boolean },
    ) {
      super(message);
      this.code = code;
      this.statusCode = statusCode;
      this.fallbackProvider = options?.fallbackProvider ?? 'moonpay';
      this.exposeMessage = options?.exposeMessage ?? false;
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

type Handler = (req: NextApiRequest, res: NextApiResponse) => Promise<unknown>;

type MockResponse = NextApiResponse & { statusCode: number; body: unknown };

const ENV_KEYS = [
  'NEXT_PUBLIC_SUI_NETWORK',
  'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED',
  'NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED',
  'COINBASE_ONRAMP_ALLOWED_ORIGINS',
] as const;

// Synthetic values only (public repository).
const MEMBER_WALLET =
  '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd';
const CLIENT_IP = '203.0.113.44';

// The route acts only for the signed-in member's own wallet. Requests carry
// this session's cookie; signInAs seeds the real session registry, which is
// in memory under jest (no DATABASE_URL) and shared with the isolated route
// module through globalThis.
const SESSION_ID = 'onramp-test-session';

function signInAs(userAddr: string): void {
  const record: ZkLoginSessionRecord = {
    provider: 'Google',
    maxEpoch: 100,
    randomness: 'rand',
    ephemeralPrivateKey: 'ephemeral-key',
    account: {
      provider: 'Google',
      userAddr,
      zkProofs: {
        proofPoints: { a: ['1'], b: [['2']], c: ['3'] },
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

/**
 * Load the route AFTER the env is stubbed. src/services/network-config.ts
 * captures the configured network at module load, so a hoisted static import
 * could read the env as it was before the test set it.
 */
function loadHandler(): Handler {
  let handler!: Handler;
  jest.isolateModules(() => {
    handler = (
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/pages/api/onramp/coinbase/session') as { default: Handler }
    ).default;
  });
  return handler;
}

function createMockRequest(body: unknown): NextApiRequest {
  return {
    method: 'POST',
    body,
    headers: { 'x-vercel-ip-country': 'US' },
    cookies: { 'session-id': SESSION_ID },
    socket: { remoteAddress: CLIENT_IP },
  } as unknown as NextApiRequest;
}

function createMockResponse(): MockResponse {
  const headers = new Map<string, string>();
  const res = { statusCode: 200, body: undefined as unknown } as MockResponse;

  (res as unknown as { setHeader: unknown }).setHeader = jest.fn(
    (key: string, value: string | number | readonly string[]) => {
      const normalized = Array.isArray(value) ? value.join(',') : String(value);
      headers.set(key.toLowerCase(), normalized);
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

function validBody() {
  return {
    walletAddress: MEMBER_WALLET,
    preferredAssetIntent: 'USDC_ON_SUI',
    country: 'US',
  };
}

describe('POST /api/onramp/coinbase/session on testnet (NJA-5392)', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    // Ramp flag ON: the refusal under test must come from the network, not
    // from a flag.
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
    process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED = 'true';
    mockScreenAddress.mockResolvedValue({ blocked: false, listVersion: '2026-12-01' });
    mockCreateSessionToken.mockResolvedValue({
      token: 'session-token',
      channelId: 'channel-1',
      assetIntent: 'USDC_ON_SUI',
    });
    getZkLoginSessionStore().clear();
    signInAs(MEMBER_WALLET);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('refuses before minting when NEXT_PUBLIC_SUI_NETWORK is explicitly testnet, even with the flag on', async () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    const handler = loadHandler();
    const res = createMockResponse();

    await handler(createMockRequest(validBody()), res);

    // The point of the gate: a testnet deployment never asks Coinbase for a
    // real-money session token.
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    // Same shape as the flag-off refusal (provider/error/message) but a
    // distinct code: the flag is ON here, so COINBASE_DISABLED would mislabel it.
    expect(res.body).toEqual(
      expect.objectContaining({
        provider: 'coinbase',
        error: expect.any(String),
        message: expect.any(String),
      }),
    );
    expect((res.body as { error: string }).error).not.toBe('COINBASE_DISABLED');
    expect(res.body).not.toHaveProperty('token');
  });

  it('refuses before minting when NEXT_PUBLIC_SUI_NETWORK is unset, which the app runs as testnet', async () => {
    expect(process.env.NEXT_PUBLIC_SUI_NETWORK).toBeUndefined();
    const res = createMockResponse();

    await loadHandler()(createMockRequest(validBody()), res);

    expect(mockCreateSessionToken).not.toHaveBeenCalled();
    expect(mockScreenAddress).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({
      provider: 'coinbase',
      error: 'RAMP_TESTNET',
      message: expect.any(String),
      fallbackProvider: null,
    });
  });

  it('still mints on mainnet with the flag on (mainnet behaviour unchanged)', async () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    const handler = loadHandler();
    const res = createMockResponse();

    await handler(createMockRequest(validBody()), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({ provider: 'coinbase', token: 'session-token' }),
    );
    expect(mockCreateSessionToken).toHaveBeenCalledTimes(1);
  });
});
