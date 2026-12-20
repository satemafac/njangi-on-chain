import { createHash, createHmac } from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import {
  __resetLogCodeWarningForTests,
  createOnrampRequestLogger,
  hashForLogs,
  maskWalletAddressForLogs,
  redactSensitiveData,
  scrubFreeTextForLogs,
  upstreamErrorLogFields,
} from '@/lib/onramp-logging';

function createReq(headers?: Record<string, string>): NextApiRequest {
  return {
    method: 'GET',
    url: '/api/test',
    headers: headers ?? {},
  } as unknown as NextApiRequest;
}

function createRes(): NextApiResponse {
  return {
    setHeader: jest.fn(),
  } as unknown as NextApiResponse;
}

describe('onramp logging utilities', () => {
  it('masks wallet address to partial format', () => {
    expect(
      maskWalletAddressForLogs(
        '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd',
      ),
    ).toBe('0x123456...abcd');
  });

  it('redacts sensitive keys recursively', () => {
    const payload = {
      token: 'session-secret-token-value',
      nested: {
        apiKey: 'abc123',
      },
      walletAddress:
        '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd',
    };

    expect(redactSensitiveData(payload)).toEqual({
      token: '***',
      nested: {
        apiKey: '***',
      },
      walletAddress: '0x123456...abcd',
    });
  });

  it('propagates correlation id from request header and logs structured json', () => {
    const req = createReq({ 'x-correlation-id': 'corr-123' });
    const res = createRes();
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});

    const logger = createOnrampRequestLogger(req, res, '/api/onramp/test');
    logger.info('test_event', { token: 'super-secret-token' });

    expect(logger.correlationId).toBe('corr-123');
    expect(res.setHeader).toHaveBeenCalledWith('x-correlation-id', 'corr-123');
    expect(infoSpy).toHaveBeenCalledTimes(1);

    const logged = JSON.parse(infoSpy.mock.calls[0][0] as string) as {
      correlationId: string;
      metadata?: { token?: string };
    };
    expect(logged.correlationId).toBe('corr-123');
    expect(logged.metadata?.token).toBe('***');

    infoSpy.mockRestore();
  });
});

describe('hashForLogs', () => {
  const IP = '203.0.113.7';
  const saved = {
    RATE_LIMIT_KEY_SALT: process.env.RATE_LIMIT_KEY_SALT,
    LEGAL_ACCEPT_IP_SALT: process.env.LEGAL_ACCEPT_IP_SALT,
  };

  beforeEach(() => {
    delete process.env.RATE_LIMIT_KEY_SALT;
    delete process.env.LEGAL_ACCEPT_IP_SALT;
    __resetLogCodeWarningForTests();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    jest.restoreAllMocks();
  });

  it('is an HMAC keyed with RATE_LIMIT_KEY_SALT, not a plain digest of the IP', () => {
    process.env.RATE_LIMIT_KEY_SALT = 'salt-a';
    const code = hashForLogs(IP);

    expect(code).toBe(
      createHmac('sha256', 'salt-a').update(`onramp-log\u001f${IP}`).digest('hex').slice(0, 16),
    );
    expect(code).not.toBe(createHash('sha256').update(IP).digest('hex').slice(0, 16));
    expect(code).toMatch(/^[0-9a-f]{16}$/);
  });

  it('changes with the key, so it cannot be matched without the secret', () => {
    process.env.RATE_LIMIT_KEY_SALT = 'salt-a';
    const a = hashForLogs(IP);
    process.env.RATE_LIMIT_KEY_SALT = 'salt-b';
    expect(hashForLogs(IP)).not.toBe(a);
  });

  it('is stable for the same key, so log lines about one IP still line up', () => {
    process.env.RATE_LIMIT_KEY_SALT = 'salt-a';
    expect(hashForLogs(IP)).toBe(hashForLogs(IP));
  });

  it('falls back to LEGAL_ACCEPT_IP_SALT, the secret production sets', () => {
    process.env.LEGAL_ACCEPT_IP_SALT = 'legal-salt';
    const viaLegal = hashForLogs(IP);
    delete process.env.LEGAL_ACCEPT_IP_SALT;
    process.env.RATE_LIMIT_KEY_SALT = 'legal-salt';
    expect(viaLegal).toBe(hashForLogs(IP));
  });

  it('still returns a code without either secret, and warns once', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const first = hashForLogs(IP);
    hashForLogs('198.51.100.9');

    expect(first).toMatch(/^[0-9a-f]{16}$/);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain('RATE_LIMIT_KEY_SALT');
  });
});

// Synthetic values only (public repository).
const WALLET = '0x' + 'ab12'.repeat(16);
const BUYER_REF = 'f0'.repeat(32);
const PROJECT_REFUSAL = JSON.stringify({
  correlationId: 'abc123-IAD',
  errorLink: 'https://docs.cdp.coinbase.com/api-reference/v2/errors#forbidden',
  errorMessage:
    'UnauthorizedError: app id 00000000-0000-4000-8000-000000000000 is not authorized to create onramp orders',
  errorType: 'forbidden',
});

describe('upstreamErrorLogFields', () => {
  it("reads the provider's error type, message and correlation id", () => {
    expect(upstreamErrorLogFields(PROJECT_REFUSAL)).toEqual({
      upstreamErrorType: 'forbidden',
      upstreamErrorMessage:
        'UnauthorizedError: app id 00000000-0000-4000-8000-000000000000 is not authorized to create onramp orders',
      upstreamCorrelationId: 'abc123-IAD',
    });
  });

  it('reads the older snake_case and code/message shapes', () => {
    expect(
      upstreamErrorLogFields(JSON.stringify({ code: 'invalid_request', message: 'Missing country' })),
    ).toEqual({ upstreamErrorType: 'invalid_request', upstreamErrorMessage: 'Missing country' });
    expect(
      upstreamErrorLogFields(
        JSON.stringify({ error_type: 'forbidden', error_message: 'no', correlation_id: 'c-1' }),
      ),
    ).toEqual({
      upstreamErrorType: 'forbidden',
      upstreamErrorMessage: 'no',
      upstreamCorrelationId: 'c-1',
    });
  });

  it('keeps a body that is not a JSON object as the message', () => {
    expect(upstreamErrorLogFields('forbidden')).toEqual({ upstreamErrorMessage: 'forbidden' });
    expect(upstreamErrorLogFields('["a"]')).toEqual({ upstreamErrorMessage: '["a"]' });
  });

  it('leaves out what it cannot read, and says nothing for no body', () => {
    expect(upstreamErrorLogFields(JSON.stringify({ errorType: 7, errorMessage: '  ' }))).toEqual({});
    for (const nothing of [undefined, null, '', '   ', 42, { errorType: 'forbidden' }]) {
      expect(upstreamErrorLogFields(nothing)).toEqual({});
    }
  });
});

describe('scrubFreeTextForLogs', () => {
  it('keeps the words of a refusal', () => {
    expect(scrubFreeTextForLogs('UnauthorizedError: this project is not authorized to create onramp orders')).toBe(
      'UnauthorizedError: this project is not authorized to create onramp orders',
    );
  });

  it.each([
    ['a wallet address', `address ${WALLET} is not allowed`, 'address 0xab12ab...ab12 is not allowed'],
    ['a buyer reference', `partnerUserRef ${BUYER_REF} hit a limit`, 'partnerUserRef f0f0f0f0... hit a limit'],
    ['a sandbox reference', `ref sandbox-${BUYER_REF} unknown`, 'ref sandbox-... unknown'],
    ['an id', 'app id 00000000-0000-4000-8000-000000000000 refused', 'app id 00000000... refused'],
    ['an IPv4 address', 'clientIp 203.0.113.7 is not allowed', 'clientIp [ip] is not allowed'],
    ['an IPv6 address', 'clientIp 2001:db8::8a2e:370:7334 is not allowed', 'clientIp [ip] is not allowed'],
    ['an email address', 'user buyer@example.com is blocked', 'user [email] is blocked'],
    ['a phone number', 'phone +1 (301) 555-0100 is over its limit', 'phone [phone] is over its limit'],
    ['a key', 'key sk_live_abc123 rejected', 'key *** rejected'],
    ['a token', `Bearer ${'eyJhbGciOiJFUzI1NiJ9'.repeat(3)} expired`, 'Bearer eyJhbGci... expired'],
  ])('cuts out %s', (_what, text, expected) => {
    expect(scrubFreeTextForLogs(text)).toBe(expected);
  });

  it('leaves a clock time and a short number alone', () => {
    expect(scrubFreeTextForLogs('retry after 01:58:23, limit 500 per week')).toBe(
      'retry after 01:58:23, limit 500 per week',
    );
  });

  it('looks at a bounded amount of text, and never leaves half an identifier at the cut', () => {
    // The email straddles the 2,000-character cut: the part before it must go.
    const padding = 'word '.repeat(398);
    const cut = scrubFreeTextForLogs(`${padding}buyer.name@example.com and more`);
    expect(cut).not.toMatch(/buyer/);
    expect(scrubFreeTextForLogs('a'.repeat(5000))).toBe('aaaaaaaa...');
    const started = Date.now();
    scrubFreeTextForLogs('a.'.repeat(200000));
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('flattens line breaks and caps the length', () => {
    expect(scrubFreeTextForLogs('one\n  two\tthree')).toBe('one two three');
    const long = scrubFreeTextForLogs('word '.repeat(200));
    expect(long.length).toBe(243);
    expect(long.endsWith('...')).toBe(true);
  });
});

describe('the logger and a provider refusal', () => {
  it('keeps the refusal sentence readable, scrubbed, while other long text is still cut', () => {
    const fields = upstreamErrorLogFields(PROJECT_REFUSAL);
    const preview = PROJECT_REFUSAL.slice(0, 300);
    const logged = redactSensitiveData({
      ...fields,
      upstreamBodyPreview: preview,
    }) as Record<string, string>;

    expect(logged.upstreamErrorType).toBe('forbidden');
    expect(logged.upstreamCorrelationId).toBe('abc123-IAD');
    expect(logged.upstreamErrorMessage).toBe(
      'UnauthorizedError: app id 00000000... is not authorized to create onramp orders',
    );
    // Unchanged rule for every other key: a long string is cut to its ends.
    expect(preview.length).toBeGreaterThan(80);
    expect(logged.upstreamBodyPreview).toBe(`${preview.slice(0, 8)}...${preview.slice(-4)}`);
  });

  it("scrubs a member's details out of the message even when the provider echoes them", () => {
    const logged = redactSensitiveData({
      upstreamErrorMessage: `destination ${WALLET} from 203.0.113.7 (ref ${BUYER_REF}) refused`,
    }) as Record<string, string>;
    expect(logged.upstreamErrorMessage).toBe('destination 0xab12ab...ab12 from [ip] (ref f0f0f0f0...) refused');
  });

  it('does not exempt the same text under any other key', () => {
    const text = 'x'.repeat(40) + ' ' + 'y'.repeat(60);
    const logged = redactSensitiveData({ note: text, message: text }) as Record<string, string>;
    expect(logged.note).toBe(`${text.slice(0, 8)}...${text.slice(-4)}`);
    expect(logged.message).toBe(`${text.slice(0, 8)}...${text.slice(-4)}`);
  });
});
