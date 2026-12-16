import { createHash, createHmac } from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import {
  __resetLogCodeWarningForTests,
  createOnrampRequestLogger,
  hashForLogs,
  maskWalletAddressForLogs,
  redactSensitiveData,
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
