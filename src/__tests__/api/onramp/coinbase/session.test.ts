import type { NextApiRequest, NextApiResponse } from 'next';
import handler from '@/pages/api/onramp/coinbase/session';
import { CoinbaseOnrampError } from '@/services/coinbase-onramp-service';
import {
  getZkLoginSessionStore,
  type ZkLoginSessionRecord,
} from '@/lib/zklogin-session-registry';

const mockCreateSessionToken = jest.fn();
const mockScreenAddress = jest.fn();
const mockHasAcceptedAllLegalDocs = jest.fn();

// The route reads the member's legal acceptance before anything goes to
// Coinbase; accepted by default, refused in its own describe below.
jest.mock('@/lib/legal-acceptance-server', () => ({
  hasAcceptedAllLegalDocs: (...args: unknown[]) => mockHasAcceptedAllLegalDocs(...args),
}));

// The endpoint screens the destination wallet and fails CLOSED, so without a
// stub every test here would 503 on "Postgres not configured" rather than
// exercising the path it cares about.
jest.mock('@/lib/sanctions', () => ({
  screenAddress: (...args: unknown[]) => mockScreenAddress(...args),
}));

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
      options?: {
        fallbackProvider?: 'moonpay' | null;
        exposeMessage?: boolean;
      },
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

type MockResponse = NextApiResponse & {
  statusCode: number;
  body: unknown;
};

// The route acts only for the signed-in member's own wallet. Requests carry
// this session's cookie unless a test says otherwise; signInAs seeds the real
// session registry, which is in memory under jest (no DATABASE_URL).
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

function createMockRequest(input: {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  ip?: string;
  cookies?: Record<string, string>;
}): NextApiRequest {
  return {
    method: input.method ?? 'POST',
    body: input.body ?? {},
    // Card purchases start only from a server-detected US location.
    headers: { 'x-vercel-ip-country': 'US', ...input.headers },
    cookies: input.cookies ?? { 'session-id': SESSION_ID },
    socket: {
      remoteAddress: input.ip ?? '203.0.113.44',
    },
  } as unknown as NextApiRequest;
}

function createMockResponse(): MockResponse {
  const headers = new Map<string, string>();
  const res = {
    statusCode: 200,
    body: undefined as unknown,
  } as MockResponse;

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

describe('POST /api/onramp/coinbase/session', () => {
  let savedNetwork: string | undefined;

  beforeEach(() => {
    savedNetwork = process.env.NEXT_PUBLIC_SUI_NETWORK;
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    jest.clearAllMocks();
    mockHasAcceptedAllLegalDocs.mockReset().mockResolvedValue({ accepted: true, missing: [] });
    delete process.env.COINBASE_ONRAMP_ALLOWED_ORIGINS;
    // The provider flag now gates this endpoint server-side. It defaults OFF,
    // so every test exercising real behaviour must opt in explicitly — the
    // disabled path is covered separately below.
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
    process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED = 'true';
    mockScreenAddress.mockResolvedValue({ blocked: false, listVersion: '2026-08-01' });
    getZkLoginSessionStore().clear();
    signInAs('0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd');
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED;
    delete process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED;
    if (savedNetwork === undefined) delete process.env.NEXT_PUBLIC_SUI_NETWORK;
    else process.env.NEXT_PUBLIC_SUI_NETWORK = savedNetwork;
  });

  it('refuses when the provider flag is off, even on a valid request', async () => {
    // Regression: this endpoint used to ignore its own flag entirely. The flag
    // hid the launcher in RampPicker while the route stayed callable directly,
    // so the ramp was reachable in an environment that reported it disabled.
    delete process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED;
    mockCreateSessionToken.mockResolvedValue({
      token: 'session-token',
      channelId: 'channel-1',
      assetIntent: 'USDC_ON_SUI',
    });

    const req = createMockRequest({
      body: {
        walletAddress:
          '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd',
        preferredAssetIntent: 'USDC_ON_SUI',
        country: 'US',
      },
    });
    const res = createMockResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(
      expect.objectContaining({ error: 'COINBASE_DISABLED' }),
    );
    // The point of a server-side gate: no session token is ever minted.
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
  });

  it('refuses the hosted checkout when only the Coinbase flag is on', async () => {
    // The Coinbase flag alone is the Apple Pay checkout. This older hosted
    // route needs its own switch too, and it defaults off.
    delete process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED;
    mockCreateSessionToken.mockResolvedValue({
      token: 'session-token',
      channelId: 'channel-1',
      assetIntent: 'USDC_ON_SUI',
    });
    const req = createMockRequest({
      body: {
        walletAddress:
          '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd',
        preferredAssetIntent: 'USDC_ON_SUI',
        country: 'US',
      },
    });
    const res = createMockResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(
      expect.objectContaining({ error: 'COINBASE_HOSTED_DISABLED', fallbackProvider: null }),
    );
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
    expect(mockScreenAddress).not.toHaveBeenCalled();
  });

  it('creates session on happy path', async () => {
    mockCreateSessionToken.mockResolvedValue({
      token: 'session-token',
      channelId: 'channel-1',
      assetIntent: 'USDC_ON_SUI',
    });
    const req = createMockRequest({
      body: {
        walletAddress:
          '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd',
        preferredAssetIntent: 'USDC_ON_SUI',
        country: 'US',
      },
      headers: {
        'x-correlation-id': 'corr-abc',
      },
    });
    const res = createMockResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.getHeader('x-correlation-id')).toBe('corr-abc');
    expect(res.body).toEqual(
      expect.objectContaining({
        provider: 'coinbase',
        token: 'session-token',
        channelId: 'channel-1',
        assetIntent: 'USDC_ON_SUI',
      }),
    );
    expect(mockCreateSessionToken).toHaveBeenCalledWith(
      expect.objectContaining({
        preferredAssetIntent: 'USDC_ON_SUI',
      }),
    );
  });

  it('returns validation error for invalid wallet address', async () => {
    const req = createMockRequest({
      body: {
        walletAddress: 'bad',
        preferredAssetIntent: 'SUI',
        country: 'US',
      },
    });
    const res = createMockResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual(
      expect.objectContaining({
        error: 'VALIDATION_ERROR',
      }),
    );
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
  });

  it('returns 429 when per-minute ip limit is exceeded', async () => {
    signInAs('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const ip = '203.0.113.201';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const req = createMockRequest({
        ip,
        body: {
          walletAddress:
            '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          preferredAssetIntent: 'SUI',
          country: 'US',
        },
      });
      const res = createMockResponse();
      await handler(req, res);
      expect(res.statusCode).not.toBe(429);
    }

    const finalReq = createMockRequest({
      ip,
      body: {
        walletAddress:
          '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        preferredAssetIntent: 'SUI',
        country: 'US',
      },
    });
    const finalRes = createMockResponse();
    await handler(finalReq, finalRes);

    expect(finalRes.statusCode).toBe(429);
    expect(finalRes.body).toEqual(
      expect.objectContaining({
        error: 'RATE_LIMITED',
      }),
    );
  });

  it('returns mapped Coinbase upstream error', async () => {
    signInAs('0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    mockCreateSessionToken.mockRejectedValue(
      new CoinbaseOnrampError(
        'Coinbase request timed out',
        'COINBASE_TIMEOUT',
        504,
      ),
    );
    const req = createMockRequest({
      body: {
        walletAddress:
          '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        preferredAssetIntent: 'SUI',
        country: 'US',
      },
      ip: '203.0.113.77',
    });
    const res = createMockResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(504);
    expect(res.body).toEqual(
      expect.objectContaining({
        error: 'COINBASE_TIMEOUT',
        fallbackProvider: 'moonpay',
      }),
    );
  });

  it('uses forwarded client IP when socket address is private', async () => {
    signInAs('0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc');
    mockCreateSessionToken.mockResolvedValue({
      token: 'session-token-forwarded',
      channelId: 'channel-forwarded',
      assetIntent: 'USDC_ON_SUI',
    });

    const req = createMockRequest({
      ip: '10.0.24.9',
      headers: {
        'x-forwarded-for': '198.51.100.77, 10.0.24.9',
      },
      body: {
        walletAddress:
          '0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        preferredAssetIntent: 'USDC_ON_SUI',
        country: 'US',
      },
    });
    const res = createMockResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockCreateSessionToken).toHaveBeenCalledWith(
      expect.objectContaining({
        clientIp: '198.51.100.77',
      }),
    );
  });
});

describe('POST /api/onramp/coinbase/session — wallet sanctions screen', () => {
  const validBody = {
    walletAddress: '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd',
    preferredAssetIntent: 'USDC_ON_SUI',
    country: 'US',
  };
  let savedNetwork: string | undefined;

  beforeEach(() => {
    savedNetwork = process.env.NEXT_PUBLIC_SUI_NETWORK;
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    jest.clearAllMocks();
    mockHasAcceptedAllLegalDocs.mockReset().mockResolvedValue({ accepted: true, missing: [] });
    delete process.env.COINBASE_ONRAMP_ALLOWED_ORIGINS;
    process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'true';
    process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED = 'true';
    mockCreateSessionToken.mockResolvedValue({
      token: 'session-token',
      channelId: 'channel-1',
      assetIntent: 'USDC_ON_SUI',
    });
    getZkLoginSessionStore().clear();
    signInAs(validBody.walletAddress);
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED;
    delete process.env.NEXT_PUBLIC_COINBASE_HOSTED_ONRAMP_ENABLED;
    if (savedNetwork === undefined) delete process.env.NEXT_PUBLIC_SUI_NETWORK;
    else process.env.NEXT_PUBLIC_SUI_NETWORK = savedNetwork;
  });

  it('refuses a listed destination wallet and mints no session token', async () => {
    // Geo-blocking alone misses this: a listed address funding itself from a
    // permitted jurisdiction. The wallet is the thing receiving funds, so the
    // wallet is what has to be screened.
    mockScreenAddress.mockResolvedValue({
      blocked: true,
      listVersion: '2026-08-01',
      reason: 'hit',
    });

    const req = createMockRequest({ body: validBody });
    const res = createMockResponse();
    await handler(req, res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual(
      expect.objectContaining({ error: 'SANCTIONS_BLOCKED' }),
    );
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
  });

  it('fails CLOSED with a retryable 503 when screening is unavailable', async () => {
    // Distinct from a match: the user is not refused, the check could not
    // run. Saying 403 here would tell an innocent user they are banned.
    mockScreenAddress.mockResolvedValue({
      blocked: true,
      listVersion: null,
      reason: 'unavailable',
    });

    const req = createMockRequest({ body: validBody });
    const res = createMockResponse();
    await handler(req, res);

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(
      expect.objectContaining({ error: 'SCREENING_UNAVAILABLE' }),
    );
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
  });

  it('screens the wallet as a new commitment (failClosed)', async () => {
    const req = createMockRequest({ body: validBody });
    const res = createMockResponse();
    await handler(req, res);

    expect(mockScreenAddress).toHaveBeenCalledWith(
      validBody.walletAddress,
      'ramp_session',
      { failClosed: true },
    );
  });

  it('checks acceptance for the signed-in identity', async () => {
    mockScreenAddress.mockResolvedValue({ blocked: false, listVersion: '2026-08-01' });
    const req = createMockRequest({ body: validBody });
    const res = createMockResponse();
    await handler(req, res);

    expect(mockHasAcceptedAllLegalDocs).toHaveBeenCalledWith('sub-1234', 'aud');
    expect(res.statusCode).toBe(200);
  });

  it('refuses a member who has not accepted the current documents, before screening', async () => {
    mockHasAcceptedAllLegalDocs.mockResolvedValue({ accepted: false, missing: ['privacy'] });
    const req = createMockRequest({ body: validBody });
    const res = createMockResponse();
    await handler(req, res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual(
      expect.objectContaining({ error: 'LEGAL_ACCEPTANCE_REQUIRED', fallbackProvider: null }),
    );
    expect(mockScreenAddress).not.toHaveBeenCalled();
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
  });

  it('fails CLOSED with a retryable 503 when acceptance cannot be read', async () => {
    mockHasAcceptedAllLegalDocs.mockRejectedValue(new Error('db down'));
    const req = createMockRequest({ body: validBody });
    const res = createMockResponse();
    await handler(req, res);

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual(expect.objectContaining({ error: 'LEGAL_CHECK_UNAVAILABLE' }));
    expect(mockScreenAddress).not.toHaveBeenCalled();
    expect(mockCreateSessionToken).not.toHaveBeenCalled();
  });
});
