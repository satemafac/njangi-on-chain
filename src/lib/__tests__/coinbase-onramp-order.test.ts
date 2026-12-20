/**
 * CoinbaseOnrampService.createOrder / quoteOrder: the request the app sends
 * for an Apple Pay guest checkout, and what it accepts back.
 *
 * - Embedded mode only: no email or phone is ever sent, and any payment link
 *   that is not an embedded order on pay.coinbase.com is refused.
 * - Never retried: a second POST would be a second order.
 * - Coinbase's refusals a member can act on get member-facing messages.
 *
 * No network: fetch and the CDP JWT are mocked. Response bodies follow the
 * shapes Coinbase's sandbox returned for USDC on Sui (2026-12).
 */
import {
  CoinbaseOnrampError,
  CoinbaseOnrampService,
  COINBASE_EMBEDDED_LINK_TYPE,
} from '@/services/coinbase-onramp-service';

const mockGenerateJwt = jest.fn(async () => 'test-jwt');
jest.mock('@coinbase/cdp-sdk/auth', () => ({
  generateJwt: (...args: unknown[]) => mockGenerateJwt(...(args as [])),
}));

// Synthetic values only (public repository).
const MEMBER = '0x' + 'a1'.repeat(32);
const INPUT = {
  destinationAddress: MEMBER,
  paymentAmount: '5.00',
  partnerUserRef: 'sandbox-' + 'f'.repeat(64),
  clientIp: '203.0.113.7',
  domain: 'app.example.test',
};

const ORDER_FIELDS = {
  destinationAddress: MEMBER,
  destinationNetwork: 'sui',
  exchangeRate: '1',
  fees: [
    { amount: '0', currency: 'USD', type: 'FEE_TYPE_NETWORK' },
    { amount: '0.12', currency: 'USD', type: 'FEE_TYPE_EXCHANGE' },
  ],
  paymentCurrency: 'USD',
  paymentMethod: 'GUEST_CHECKOUT_APPLE_PAY',
  paymentSubtotal: '4.88',
  paymentTotal: '5',
  purchaseAmount: '4.88',
  purchaseCurrency: 'USDC',
};

const EMBEDDED_ORDER = {
  order: { ...ORDER_FIELDS, orderId: 'order-1', status: 'ONRAMP_ORDER_STATUS_PENDING_VERIFICATION' },
  paymentLink: {
    url: 'https://pay.coinbase.com/v3/api-onramp/embedded-order?sessionToken=abc',
    paymentLinkType: COINBASE_EMBEDDED_LINK_TYPE,
  },
  userAuthToken: 'returned-by-coinbase',
};

const fetchMock = jest.fn();

function answer(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });
}

function service() {
  return new CoinbaseOnrampService({
    apiKeyId: 'key-id',
    apiKeySecret: 'key-secret',
    baseUrl: 'https://api.developer.coinbase.com',
    jwtExpiresInSeconds: 120,
    requestTimeoutMs: 1000,
  });
}

function sentBody(): Record<string, unknown> {
  const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
  return JSON.parse(init.body) as Record<string, unknown>;
}

beforeEach(() => {
  fetchMock.mockReset();
  mockGenerateJwt.mockClear();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
});

describe('createOrder', () => {
  it('posts one embedded Apple Pay order for USDC on Sui to the v2 orders API', async () => {
    answer(201, EMBEDDED_ORDER);

    const result = await service().createOrder(INPUT);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, { method: string }];
    expect(url).toBe('https://api.cdp.coinbase.com/platform/v2/onramp/orders');
    expect(init.method).toBe('POST');
    expect(mockGenerateJwt).toHaveBeenCalledWith(
      expect.objectContaining({
        requestMethod: 'POST',
        requestHost: 'api.cdp.coinbase.com',
        requestPath: '/platform/v2/onramp/orders',
      }),
    );
    expect(sentBody()).toEqual({
      paymentAmount: '5.00',
      paymentCurrency: 'USD',
      purchaseCurrency: 'USDC',
      paymentMethod: 'GUEST_CHECKOUT_APPLE_PAY',
      destinationAddress: MEMBER,
      destinationNetwork: 'sui',
      partnerUserRef: INPUT.partnerUserRef,
      clientIp: INPUT.clientIp,
      domain: INPUT.domain,
    });
    expect(result).toEqual({
      orderId: 'order-1',
      paymentLinkUrl: EMBEDDED_ORDER.paymentLink.url,
      paymentTotal: '5',
      paymentCurrency: 'USD',
      purchaseAmount: '4.88',
      purchaseCurrency: 'USDC',
      fees: ORDER_FIELDS.fees,
    });
  });

  it('sends the signed JWT only to the pinned Coinbase host, whatever the env says', async () => {
    const saved = process.env.COINBASE_ONRAMP_CDP_API_BASE_URL;
    process.env.COINBASE_ONRAMP_CDP_API_BASE_URL = 'https://evil.example.test';
    try {
      answer(201, EMBEDDED_ORDER);
      await service().createOrder(INPUT);
      const [url] = fetchMock.mock.calls[0] as [string];
      expect(new URL(url).origin).toBe('https://api.cdp.coinbase.com');
      expect(mockGenerateJwt).toHaveBeenCalledWith(
        expect.objectContaining({ requestHost: 'api.cdp.coinbase.com' }),
      );
    } finally {
      if (saved === undefined) delete process.env.COINBASE_ONRAMP_CDP_API_BASE_URL;
      else process.env.COINBASE_ONRAMP_CDP_API_BASE_URL = saved;
    }
  });

  it('never sends contact details, so Coinbase runs its embedded checkout', async () => {
    answer(201, EMBEDDED_ORDER);
    await service().createOrder(INPUT);
    const body = sentBody();
    for (const field of [
      'email',
      'phoneNumber',
      'phoneNumberVerifiedAt',
      'agreementAcceptedAt',
      'smsVerificationId',
      'emailVerificationId',
      'userAuthToken',
      'isQuote',
    ]) {
      expect(body).not.toHaveProperty(field);
    }
  });

  it("drops Coinbase's userAuthToken", async () => {
    answer(201, EMBEDDED_ORDER);
    const result = await service().createOrder(INPUT);
    expect(JSON.stringify(result)).not.toContain('returned-by-coinbase');
  });

  it('refuses a payment link that is not an embedded order', async () => {
    answer(201, {
      ...EMBEDDED_ORDER,
      paymentLink: { ...EMBEDDED_ORDER.paymentLink, paymentLinkType: 'PAYMENT_LINK_TYPE_APPLE_PAY_BUTTON' },
    });
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_INVALID_RESPONSE',
      statusCode: 502,
    });
  });

  it.each([
    'https://pay.coinbase.com.example.test/v3/api-onramp/embedded-order',
    'http://pay.coinbase.com/v3/api-onramp/embedded-order',
    'https://evil.example.test/?https://pay.coinbase.com',
    'not a url',
  ])('refuses a payment link off pay.coinbase.com: %s', async (url) => {
    answer(201, { ...EMBEDDED_ORDER, paymentLink: { ...EMBEDDED_ORDER.paymentLink, url } });
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_INVALID_RESPONSE',
    });
  });

  it('refuses an order without an id', async () => {
    answer(201, { ...EMBEDDED_ORDER, order: { ...EMBEDDED_ORDER.order, orderId: '' } });
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_INVALID_RESPONSE',
    });
  });

  it('is never retried, even on a 5xx or a 429', async () => {
    answer(503, 'unavailable');
    await expect(service().createOrder(INPUT)).rejects.toBeInstanceOf(CoinbaseOnrampError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    answer(429, { errorType: 'rate_limit_exceeded', errorMessage: 'Rate limit exceeded.' });
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_RATE_LIMITED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, 'network_not_tradable', 'NOT_AVAILABLE_HERE', 400],
    [400, 'guest_region_forbidden', 'NOT_AVAILABLE_HERE', 400],
    [400, 'guest_permission_denied', 'GUEST_NOT_PERMITTED', 403],
    [429, 'guest_transaction_limit', 'GUEST_WEEKLY_LIMIT', 429],
    [429, 'guest_transaction_count', 'GUEST_LIFETIME_LIMIT', 429],
  ])(
    'maps a %i %s to %s with a message the member can act on',
    async (status, errorType, code, statusCode) => {
      answer(status, { errorType, errorMessage: 'from Coinbase' });
      const error = await service()
        .createOrder(INPUT)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CoinbaseOnrampError);
      expect(error).toMatchObject({ code, statusCode, exposeMessage: true });
      expect((error as Error).message).toMatch(/exchange/);
    },
  );

  it('keeps any other refusal generic, with the body kept for the logs', async () => {
    answer(400, { errorType: 'invalid_request', errorMessage: 'Missing required params.' });
    const error = (await service()
      .createOrder(INPUT)
      .catch((caught: unknown) => caught)) as CoinbaseOnrampError & {
      cause?: { status?: number; body?: string };
    };
    expect(error).toMatchObject({ code: 'COINBASE_UPSTREAM_ERROR', exposeMessage: false });
    expect(error.cause?.status).toBe(400);
    expect(error.cause?.body).toContain('invalid_request');
  });

  // Coinbase's sandbox never refuses by region, so the real status of these
  // refusals is unknown until production access: a 403 must map the same way.
  it.each([
    ['network_not_tradable', 'NOT_AVAILABLE_HERE', 400],
    ['guest_region_forbidden', 'NOT_AVAILABLE_HERE', 400],
    ['guest_permission_denied', 'GUEST_NOT_PERMITTED', 403],
    ['guest_transaction_limit', 'GUEST_WEEKLY_LIMIT', 429],
    ['guest_transaction_count', 'GUEST_LIFETIME_LIMIT', 429],
  ])('maps a 403 %s to %s too', async (errorType, code, statusCode) => {
    answer(403, { errorType, errorMessage: 'from Coinbase' });
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code,
      statusCode,
      exposeMessage: true,
    });
  });

  it.each([
    ['no errorType', 'forbidden'],
    ['an unknown errorType', JSON.stringify({ errorType: 'forbidden' })],
  ])('keeps a 403 with %s an authentication failure', async (_name, body) => {
    answer(403, body);
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_AUTH_FAILED',
      exposeMessage: false,
    });
  });

  // What Coinbase answers a project it has not opened the order API to
  // (seen in live mode, 2026-12; the app id here is made up). It is not a
  // bad key, and only the body says so: it must reach the logs.
  it.each([
    [
      403,
      JSON.stringify({
        correlationId: 'abc123-IAD',
        errorLink: 'https://docs.cdp.coinbase.com/api-reference/v2/errors#forbidden',
        errorMessage:
          'UnauthorizedError: app id 00000000-0000-4000-8000-000000000000 is not authorized to create onramp orders',
        errorType: 'forbidden',
      }),
    ],
    [401, JSON.stringify({ errorType: 'unauthorized', errorMessage: 'invalid key' })],
  ])("keeps Coinbase's answer on a %i authentication failure, for the logs", async (status, body) => {
    for (const call of ['createOrder', 'quoteOrder'] as const) {
      answer(status, body);
      const error = (await service()
        [call](INPUT)
        .catch((caught: unknown) => caught)) as CoinbaseOnrampError & {
        cause?: { status?: number; body?: string };
      };
      expect(error).toMatchObject({
        code: 'COINBASE_AUTH_FAILED',
        statusCode: 502,
        exposeMessage: false,
      });
      expect(error.cause).toEqual({ status, body });
      // The member-facing text never carries Coinbase's wording.
      expect(error.message).toBe('Coinbase authentication failed');
    }
  });

  it('keeps a 401 an authentication failure even if it names a buyer refusal', async () => {
    answer(401, { errorType: 'guest_region_forbidden' });
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_AUTH_FAILED',
    });
  });

  it('turns an authentication failure into a config error, not a member message', async () => {
    answer(401, { errorType: 'unauthorized' });
    await expect(service().createOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_AUTH_FAILED',
      exposeMessage: false,
    });
  });
});

describe('quoteOrder', () => {
  it('asks for a quote and returns the price with Coinbase fee', async () => {
    answer(201, { order: { ...ORDER_FIELDS, orderId: '', status: '' } });

    const quote = await service().quoteOrder(INPUT);

    expect(sentBody()).toMatchObject({ isQuote: true, paymentAmount: '5.00' });
    expect(sentBody()).not.toHaveProperty('email');
    expect(quote).toEqual({
      paymentTotal: '5',
      paymentCurrency: 'USD',
      purchaseAmount: '4.88',
      purchaseCurrency: 'USDC',
      fees: ORDER_FIELDS.fees,
    });
  });

  it('refuses a quote without the price fields', async () => {
    answer(201, { order: { orderId: '' } });
    await expect(service().quoteOrder(INPUT)).rejects.toMatchObject({
      code: 'COINBASE_INVALID_RESPONSE',
    });
  });
});
