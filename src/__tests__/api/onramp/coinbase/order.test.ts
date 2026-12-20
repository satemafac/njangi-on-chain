/**
 * POST /api/onramp/coinbase/order: one Apple Pay guest checkout, run by
 * Coinbase in its embedded checkout, or a price for one.
 *
 * Pinned here:
 * - The destination is the signed-in session's address, never a body value;
 *   the body accepts nothing but walletAddress, paymentAmount and quote.
 * - Country and region come from the edge headers only.
 * - The same refusals as the session routes, in the same order, and the
 *   wallet screen fails closed. The drift check refuses when it cannot run.
 * - The buyer reference is an opaque per-identity HMAC, sandbox-prefixed only
 *   when sandbox mode is on and the deployment is not production.
 * - One order per Continue: the order bucket is peeked before Coinbase is
 *   called and consumed only after it succeeded; quotes have their own.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import handler, { ORDER_LIMITS, MAX_PAYMENT_USD } from '@/pages/api/onramp/coinbase/order';
import {
  getZkLoginSessionStore,
  type ZkLoginSessionRecord,
} from '@/lib/zklogin-session-registry';
import * as rateLimit from '@/lib/rate-limit';
import { __resetRateLimitForTests } from '@/lib/rate-limit';
import { onrampUserRef } from '@/lib/onramp-user-ref';

const mockCreateOrder = jest.fn();
const mockQuoteOrder = jest.fn();
const mockScreenRampWallet = jest.fn();
const mockGetDriftStatusForAddress = jest.fn();
const mockHasAcceptedAllLegalDocs = jest.fn();

jest.mock('@/lib/legal-acceptance-server', () => ({
  hasAcceptedAllLegalDocs: (...args: unknown[]) => mockHasAcceptedAllLegalDocs(...args),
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
    readonly fallbackProvider: 'moonpay' | null = null;
    readonly exposeMessage: boolean;

    constructor(message: string, code: string, statusCode: number, exposeMessage = false) {
      super(message);
      this.code = code;
      this.statusCode = statusCode;
      this.exposeMessage = exposeMessage;
    }
  }

  return {
    CoinbaseOnrampService: jest.fn(() => ({
      createOrder: mockCreateOrder,
      quoteOrder: mockQuoteOrder,
    })),
    CoinbaseOnrampError: MockCoinbaseOnrampError,
    maskWalletAddress: (walletAddress: string) =>
      `${walletAddress.slice(0, 8)}...${walletAddress.slice(-4)}`,
  };
});

const { CoinbaseOnrampError: MockError } = jest.requireMock('@/services/coinbase-onramp-service') as {
  CoinbaseOnrampError: new (
    message: string,
    code: string,
    statusCode: number,
    exposeMessage?: boolean,
  ) => Error;
};

type MockResponse = NextApiResponse & {
  statusCode: number;
  body: Record<string, unknown>;
  headers: Map<string, string>;
};

// Synthetic values only (public repository).
const MEMBER_A = '0x' + 'a1'.repeat(32);
const MEMBER_B = '0x' + 'b2'.repeat(32);
const SESSION_ID = 'coinbase-order-session';
const ISS = 'https://accounts.google.com';
const SUB = '100000000000000000001';
const SALT = 'order-test-salt-' + '0'.repeat(48);
const LINK = 'https://pay.coinbase.com/v3/api-onramp/embedded-order?sessionToken=abc';
const QUOTE = {
  paymentTotal: '5',
  paymentCurrency: 'USD',
  purchaseAmount: '4.88',
  purchaseCurrency: 'USDC',
  fees: [{ type: 'FEE_TYPE_EXCHANGE', amount: '0.12', currency: 'USD' }],
};

const ENV = {
  NEXT_PUBLIC_SUI_NETWORK: 'mainnet',
  NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED: 'true',
  COINBASE_ONRAMP_USER_REF_SALT: SALT,
  NEXT_PUBLIC_BASE_URL: 'https://app.example.test',
  COINBASE_ONRAMP_SANDBOX: undefined,
  VERCEL_ENV: undefined,
} as const;

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `203.0.113.${ipCounter % 250}`;
}

function signInAs(userAddr: string, options: { iss?: string | null } = {}): void {
  const iss = options.iss === undefined ? ISS : options.iss;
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
      sub: SUB,
      aud: 'aud',
      ...(iss ? { iss } : {}),
      maxEpoch: 100,
    },
  };
  getZkLoginSessionStore().set(SESSION_ID, record);
}

function request(input: {
  body?: unknown;
  headers?: Record<string, string | undefined>;
  cookies?: Record<string, string>;
  method?: string;
  ip?: string;
}): NextApiRequest {
  const headers: Record<string, string> = { 'x-vercel-ip-country': 'US', host: 'app.example.test' };
  for (const [key, value] of Object.entries(input.headers ?? {})) {
    if (value === undefined) delete headers[key];
    else headers[key] = value;
  }
  return {
    method: input.method ?? 'POST',
    body: input.body ?? { walletAddress: MEMBER_A, paymentAmount: '5.00' },
    headers,
    cookies: input.cookies ?? { 'session-id': SESSION_ID },
    socket: { remoteAddress: input.ip ?? nextIp() },
  } as unknown as NextApiRequest;
}

function response(): MockResponse {
  const res = {
    statusCode: 200,
    body: {} as Record<string, unknown>,
    headers: new Map<string, string>(),
  } as MockResponse;
  (res as unknown as { setHeader: unknown }).setHeader = jest.fn((key: string, value: unknown) => {
    res.headers.set(key.toLowerCase(), String(value));
    return res;
  });
  (res as unknown as { getHeader: unknown }).getHeader = jest.fn((key: string) =>
    res.headers.get(key.toLowerCase()),
  );
  (res as unknown as { status: unknown }).status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  (res as unknown as { json: unknown }).json = jest.fn((payload: Record<string, unknown>) => {
    res.body = payload;
    return res;
  });
  (res as unknown as { end: unknown }).end = jest.fn(() => res);
  return res;
}

async function post(input: Parameters<typeof request>[0] = {}): Promise<MockResponse> {
  const res = response();
  await handler(request(input), res);
  return res;
}

function expectNoCoinbaseCall(): void {
  expect(mockCreateOrder).not.toHaveBeenCalled();
  expect(mockQuoteOrder).not.toHaveBeenCalled();
}

function expectNothingScreened(): void {
  expect(mockScreenRampWallet).not.toHaveBeenCalled();
  expect(mockGetDriftStatusForAddress).not.toHaveBeenCalled();
  expectNoCoinbaseCall();
}

describe('POST /api/onramp/coinbase/order', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const [key, value] of Object.entries(ENV)) {
      saved[key] = process.env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    getZkLoginSessionStore().clear();
    __resetRateLimitForTests();
    signInAs(MEMBER_A);
    mockCreateOrder.mockReset().mockResolvedValue({ ...QUOTE, orderId: 'order-1', paymentLinkUrl: LINK });
    mockQuoteOrder.mockReset().mockResolvedValue(QUOTE);
    mockScreenRampWallet.mockReset().mockResolvedValue({ refused: false });
    mockHasAcceptedAllLegalDocs.mockReset().mockResolvedValue({ accepted: true, missing: [] });
    mockGetDriftStatusForAddress
      .mockReset()
      .mockResolvedValue({ status: 'known', drifted: false, previousAddresses: [] });
    for (const level of ['log', 'info', 'warn', 'error'] as const) {
      jest.spyOn(console, level).mockImplementation(() => {});
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    getZkLoginSessionStore().clear();
    for (const key of Object.keys(ENV)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  describe('an order', () => {
    it('creates one order for the signed-in member and answers only the payment link', async () => {
      const res = await post();

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ provider: 'coinbase', paymentLinkUrl: LINK });
      expect(mockCreateOrder).toHaveBeenCalledTimes(1);
      expect(mockQuoteOrder).not.toHaveBeenCalled();
      expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('sends Coinbase the session address, the dollars, an opaque ref, the IP and our domain', async () => {
      await post({ ip: '198.51.100.20' });

      expect(mockCreateOrder).toHaveBeenCalledWith({
        destinationAddress: MEMBER_A,
        paymentAmount: '5.00',
        partnerUserRef: onrampUserRef({ salt: SALT, iss: ISS, sub: SUB, sandbox: false }),
        clientIp: '198.51.100.20',
        domain: 'app.example.test',
        correlationId: expect.any(String),
      });
      const sent = JSON.stringify(mockCreateOrder.mock.calls[0][0]);
      expect(sent).not.toContain(SUB);
    });

    it('formats whole-dollar and numeric amounts with cents', async () => {
      await post({ body: { walletAddress: MEMBER_A, paymentAmount: 20 } });
      expect(mockCreateOrder.mock.calls[0][0].paymentAmount).toBe('20.00');
    });

    it('sandbox-prefixes the reference only in sandbox mode off production', async () => {
      process.env.COINBASE_ONRAMP_SANDBOX = 'true';
      await post();
      expect(mockCreateOrder.mock.calls[0][0].partnerUserRef).toMatch(/^sandbox-[0-9a-f]{64}$/);

      mockCreateOrder.mockClear();
      process.env.VERCEL_ENV = 'production';
      await post();
      expect(mockCreateOrder.mock.calls[0][0].partnerUserRef).toMatch(/^[0-9a-f]{64}$/);
    });

    it("adds Coinbase's sandbox pay-sheet flag to the link only in sandbox mode off production", async () => {
      process.env.COINBASE_ONRAMP_SANDBOX = 'true';
      const sandbox = await post();
      const link = new URL(String(sandbox.body.paymentLinkUrl));
      expect(link.origin).toBe('https://pay.coinbase.com');
      expect(link.searchParams.get('sessionToken')).toBe('abc');
      expect(link.searchParams.get('useApplePaySandbox')).toBe('true');

      process.env.VERCEL_ENV = 'production';
      const live = await post();
      expect(live.body.paymentLinkUrl).toBe(LINK);
    });

    it('returns the link exactly as Coinbase sent it outside sandbox mode', async () => {
      const res = await post();
      expect(res.body.paymentLinkUrl).toBe(LINK);
    });
  });

  describe('a quote', () => {
    it('prices without creating an order', async () => {
      const res = await post({ body: { walletAddress: MEMBER_A, paymentAmount: '5', quote: true } });

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ provider: 'coinbase', quote: QUOTE });
      expect(mockQuoteOrder).toHaveBeenCalledTimes(1);
      expect(mockCreateOrder).not.toHaveBeenCalled();
    });

    it('runs every check an order runs', async () => {
      mockScreenRampWallet.mockResolvedValue({
        refused: true,
        status: 403,
        error: 'SANCTIONS_BLOCKED',
        message: "This wallet can't use Njangi On-Chain.",
        reason: 'listed',
      });
      const res = await post({ body: { walletAddress: MEMBER_A, paymentAmount: '5', quote: true } });
      expect(res.statusCode).toBe(403);
      expectNoCoinbaseCall();
    });
  });

  describe('the destination is never the body', () => {
    it('refuses a wallet other than the signed-in one: 403, nothing screened or ordered', async () => {
      const res = await post({ body: { walletAddress: MEMBER_B, paymentAmount: '5' } });
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('SESSION_ADDRESS_MISMATCH');
      expectNothingScreened();
    });

    it.each([
      ['destinationAddress', { destinationAddress: MEMBER_B }],
      ['country', { country: 'US' }],
      ['subdivision', { subdivision: 'CA' }],
      ['partnerUserRef', { partnerUserRef: 'someone-else' }],
      ['email', { email: 'member@example.test' }],
      ['phoneNumber', { phoneNumber: '+12025550188' }],
      ['domain', { domain: 'evil.example.test' }],
    ])('rejects a body that also names %s', async (_name, extra) => {
      const res = await post({ body: { walletAddress: MEMBER_A, paymentAmount: '5', ...extra } });
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({
        provider: 'coinbase',
        error: 'VALIDATION_ERROR',
        message: 'Invalid request.',
      });
      expectNothingScreened();
    });

    it.each([
      ['a malformed address', { walletAddress: 'not-an-address', paymentAmount: '5' }],
      ['a non-boolean quote', { walletAddress: MEMBER_A, paymentAmount: '5', quote: 'yes' }],
      ['no address', { paymentAmount: '5' }],
    ])('answers %s with the generic message, not the amount one', async (_name, body) => {
      const res = await post({ body });
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Invalid request.');
      expectNothingScreened();
    });
  });

  describe('refusals before the sign-in', () => {
    it('refuses when the Coinbase flag is off', async () => {
      process.env.NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED = 'false';
      const res = await post();
      expect(res.statusCode).toBe(503);
      expect(res.body.error).toBe('COINBASE_DISABLED');
      expectNothingScreened();
    });

    it.each([['testnet'], [undefined]])('refuses on a non-mainnet network (%s)', async (network) => {
      if (network === undefined) delete process.env.NEXT_PUBLIC_SUI_NETWORK;
      else process.env.NEXT_PUBLIC_SUI_NETWORK = network;
      const res = await post();
      expect(res.statusCode).toBe(503);
      expect(res.body.error).toBe('RAMP_TESTNET');
      expectNothingScreened();
    });

    it.each([
      ['the buyer-reference salt', 'COINBASE_ONRAMP_USER_REF_SALT'],
      ['the canonical domain', 'NEXT_PUBLIC_BASE_URL'],
    ])('refuses without %s, rather than fall back', async (_name, key) => {
      delete process.env[key];
      const res = await post();
      expect(res.statusCode).toBe(503);
      expect(res.body.error).toBe('COINBASE_NOT_CONFIGURED');
      expectNothingScreened();
    });

    it('refuses another origin', async () => {
      const res = await post({ headers: { origin: 'https://evil.example.test' } });
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('CORS_FORBIDDEN');
      expectNothingScreened();
    });

    it('accepts its own origin', async () => {
      const res = await post({ headers: { origin: 'https://app.example.test' } });
      expect(res.statusCode).toBe(200);
    });

    it('refuses anything but POST', async () => {
      const res = await post({ method: 'GET' });
      expect(res.statusCode).toBe(405);
      expectNothingScreened();
    });

    it.each([
      ['zero', '0'],
      ['below the minimum', '0.50'],
      ['over the weekly limit', String(MAX_PAYMENT_USD + 1)],
      ['fractions of a cent', '5.001'],
      ['negative', '-5'],
      ['not a number', 'five'],
    ])('refuses an amount that is %s', async (_name, paymentAmount) => {
      const res = await post({ body: { walletAddress: MEMBER_A, paymentAmount } });
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('VALIDATION_ERROR');
      expect(res.body.message).toBe(
        `Enter an amount between $1 and $${MAX_PAYMENT_USD}, in dollars and cents.`,
      );
      expectNothingScreened();
    });

    it('refuses a sanctioned location from the edge headers', async () => {
      const res = await post({ headers: { 'x-vercel-ip-country': 'IR' } });
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('BLOCKED_REGION');
      expectNothingScreened();
    });

    it.each([['CA'], [undefined]])('refuses a location outside the US (%s)', async (country) => {
      const res = await post({ headers: { 'x-vercel-ip-country': country } });
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('UNSUPPORTED_REGION');
      expectNothingScreened();
    });

    it.each([[false], [true]])(
      'refuses New York, where Coinbase sells no USDC on Sui (quote: %s)',
      async (quote) => {
        const res = await post({
          headers: { 'x-vercel-ip-country-region': 'NY' },
          body: { walletAddress: MEMBER_A, paymentAmount: '5.00', quote },
        });
        expect(res.statusCode).toBe(400);
        expect(res.body.error).toBe('NOT_AVAILABLE_HERE');
        expect(res.body.message).toBe(
          "Apple Pay checkout isn't available where you are. You can still send USDC from an exchange.",
        );
        expectNothingScreened();
      },
    );

    it('lets another state through', async () => {
      const res = await post({ headers: { 'x-vercel-ip-country-region': 'NJ' } });
      expect(res.statusCode).toBe(200);
      expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    });
  });

  describe('the sign-in', () => {
    it('refuses with no session cookie: 401, sign in again', async () => {
      const res = await post({ cookies: {} });
      expect(res.statusCode).toBe(401);
      expect(res.body).toMatchObject({ error: 'AUTH_REQUIRED', requiresReauth: true });
      expectNothingScreened();
    });

    it('asks a session without a recorded issuer to sign in again', async () => {
      signInAs(MEMBER_A, { iss: null });
      const res = await post();
      expect(res.statusCode).toBe(401);
      expect(res.body).toMatchObject({ error: 'AUTH_REQUIRED', requiresReauth: true });
      expectNothingScreened();
    });
  });

  describe('the current terms must be accepted', () => {
    it('checks the signed-in identity, never anything from the body', async () => {
      await post();
      expect(mockHasAcceptedAllLegalDocs).toHaveBeenCalledWith(SUB, 'aud');
    });

    it('refuses with 403 when the current documents are not accepted, and screens nothing', async () => {
      mockHasAcceptedAllLegalDocs.mockResolvedValue({ accepted: false, missing: ['privacy'] });
      const res = await post();
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('LEGAL_ACCEPTANCE_REQUIRED');
      expect(res.body.missing).toEqual(['privacy']);
      expect(res.body.message).toMatch(/accept our terms and privacy policy first/);
      expect(mockScreenRampWallet).not.toHaveBeenCalled();
      expectNoCoinbaseCall();
    });

    it('refuses a quote the same way', async () => {
      mockHasAcceptedAllLegalDocs.mockResolvedValue({ accepted: false, missing: ['terms', 'privacy'] });
      const res = await post({ body: { walletAddress: MEMBER_A, paymentAmount: '5', quote: true } });
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('LEGAL_ACCEPTANCE_REQUIRED');
      expectNoCoinbaseCall();
    });

    it('fails closed with a retryable 503 when acceptance cannot be read', async () => {
      mockHasAcceptedAllLegalDocs.mockRejectedValue(new Error('db down'));
      const res = await post();
      expect(res.statusCode).toBe(503);
      expect(res.body.error).toBe('LEGAL_CHECK_UNAVAILABLE');
      expect(mockScreenRampWallet).not.toHaveBeenCalled();
      expectNoCoinbaseCall();
    });
  });

  describe('screens after the sign-in', () => {
    it('screens the session address and refuses a listed wallet', async () => {
      mockScreenRampWallet.mockResolvedValue({
        refused: true,
        status: 403,
        error: 'SANCTIONS_BLOCKED',
        message: "This wallet can't use Njangi On-Chain.",
        reason: 'listed',
      });
      const res = await post();
      expect(mockScreenRampWallet).toHaveBeenCalledWith(MEMBER_A);
      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('SANCTIONS_BLOCKED');
      expectNoCoinbaseCall();
    });

    it('refuses when screening cannot run', async () => {
      mockScreenRampWallet.mockResolvedValue({
        refused: true,
        status: 503,
        error: 'SCREENING_UNAVAILABLE',
        message: 'Screening is unavailable.',
        reason: 'unavailable',
      });
      const res = await post();
      expect(res.statusCode).toBe(503);
      expect(res.body.error).toBe('SCREENING_UNAVAILABLE');
      expectNoCoinbaseCall();
    });

    it('refuses a drifted identity with 409', async () => {
      mockGetDriftStatusForAddress.mockResolvedValue({
        status: 'drifted',
        drifted: true,
        previousAddresses: [MEMBER_B],
      });
      const res = await post();
      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({ error: 'ADDRESS_DRIFT', previousAddresses: [MEMBER_B] });
      expectNoCoinbaseCall();
    });

    it('refuses when the drift check cannot run (fails closed)', async () => {
      mockGetDriftStatusForAddress.mockResolvedValue({
        status: 'unavailable',
        drifted: false,
        previousAddresses: [],
      });
      const res = await post();
      expect(res.statusCode).toBe(503);
      expect(res.body.error).toBe('DRIFT_CHECK_UNAVAILABLE');
      expectNoCoinbaseCall();
    });

    it('lets a first-seen address through', async () => {
      mockGetDriftStatusForAddress.mockResolvedValue({
        status: 'first_seen',
        drifted: false,
        previousAddresses: [],
      });
      const res = await post();
      expect(res.statusCode).toBe(200);
    });
  });

  describe('one order per Continue', () => {
    it(`allows ${ORDER_LIMITS.perMember} orders per member per window, then 429`, async () => {
      for (let i = 0; i < ORDER_LIMITS.perMember; i += 1) {
        expect((await post()).statusCode).toBe(200);
      }
      const res = await post();
      expect(res.statusCode).toBe(429);
      expect(res.body.error).toBe('RATE_LIMITED');
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(mockCreateOrder).toHaveBeenCalledTimes(ORDER_LIMITS.perMember);
    });

    it('does not count an order Coinbase refused', async () => {
      mockCreateOrder.mockRejectedValue(new MockError('Coinbase upstream request failed', 'COINBASE_UPSTREAM_ERROR', 502));
      for (let i = 0; i < ORDER_LIMITS.perMember + 2; i += 1) {
        expect((await post()).statusCode).toBe(502);
      }
      mockCreateOrder.mockResolvedValue({ ...QUOTE, orderId: 'order-2', paymentLinkUrl: LINK });
      expect((await post()).statusCode).toBe(200);
    });

    it('keeps quotes out of the order bucket', async () => {
      for (let i = 0; i < ORDER_LIMITS.perMember + 3; i += 1) {
        const res = await post({ body: { walletAddress: MEMBER_A, paymentAmount: '5', quote: true } });
        expect(res.statusCode).toBe(200);
      }
      expect((await post()).statusCode).toBe(200);
    });

    it('still returns the single-use link when counting the order fails', async () => {
      const consume = jest
        .spyOn(rateLimit, 'consumeRateLimit')
        .mockRejectedValue(new Error('limiter down'));
      const res = await post();
      expect(consume).toHaveBeenCalled();
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ provider: 'coinbase', paymentLinkUrl: LINK });
      expect(mockCreateOrder).toHaveBeenCalledTimes(1);
    });

    it('still returns the quote when counting it fails', async () => {
      jest.spyOn(rateLimit, 'consumeRateLimit').mockRejectedValue(new Error('limiter down'));
      const res = await post({ body: { walletAddress: MEMBER_A, paymentAmount: '5', quote: true } });
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ provider: 'coinbase', quote: QUOTE });
    });
  });

  describe("Coinbase's refusals", () => {
    it("passes on a member-facing message Coinbase's refusal maps to", async () => {
      mockCreateOrder.mockRejectedValue(
        new MockError(
          "Apple Pay checkout isn't available where you are. You can still send USDC from an exchange.",
          'NOT_AVAILABLE_HERE',
          400,
          true,
        ),
      );
      const res = await post();
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({
        provider: 'coinbase',
        error: 'NOT_AVAILABLE_HERE',
        message: expect.stringContaining('exchange'),
      });
    });

    it('keeps an internal failure message generic', async () => {
      mockCreateOrder.mockRejectedValue(
        new MockError('Coinbase credentials are missing on the server', 'MISSING_COINBASE_CREDENTIALS', 500),
      );
      const res = await post();
      expect(res.statusCode).toBe(500);
      expect(res.body.message).not.toMatch(/credential/i);
    });

    it("logs what Coinbase said when it refuses the project, and tells the member nothing of it", async () => {
      const upstreamBody = JSON.stringify({
        correlationId: 'abc123-IAD',
        errorLink: 'https://docs.cdp.coinbase.com/api-reference/v2/errors#forbidden',
        errorMessage:
          'UnauthorizedError: app id 00000000-0000-4000-8000-000000000000 is not authorized to create onramp orders',
        errorType: 'forbidden',
      });
      mockCreateOrder.mockRejectedValue(
        Object.assign(new MockError('Coinbase authentication failed', 'COINBASE_AUTH_FAILED', 502), {
          cause: { status: 403, body: upstreamBody },
        }),
      );

      const res = await post();
      expect(res.statusCode).toBe(502);
      expect(res.body.error).toBe('COINBASE_AUTH_FAILED');
      expect(JSON.stringify(res.body)).not.toMatch(/authorized|forbidden|app id|abc123/i);

      const line = (console.error as jest.Mock).mock.calls
        .map(([entry]) => {
          try {
            return JSON.parse(String(entry)) as { event?: string; metadata?: Record<string, unknown> };
          } catch {
            return {};
          }
        })
        .find((entry) => entry.event === 'order_failed');
      expect(line?.metadata).toMatchObject({
        code: 'COINBASE_AUTH_FAILED',
        upstreamStatus: 403,
        upstreamErrorType: 'forbidden',
        upstreamCorrelationId: 'abc123-IAD',
        // The sentence survives the logger; the long id inside it does not.
        upstreamErrorMessage: 'UnauthorizedError: app id 00000000... is not authorized to create onramp orders',
      });
    });

    it('answers 500 on an unexpected error', async () => {
      mockCreateOrder.mockRejectedValue(new Error('boom'));
      const res = await post();
      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('INTERNAL_ERROR');
    });
  });
});
