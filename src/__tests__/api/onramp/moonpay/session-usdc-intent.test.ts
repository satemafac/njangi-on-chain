/**
 * NJA-5693: MoonPay lists no USDC on Sui, so its session route refuses the
 * USDC_ON_SUI intent with the existing validation-error shape and mints
 * nothing. The SUI intent, which MoonPay does list, still mints on mainnet
 * with the flag on.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import handler from '@/pages/api/onramp/moonpay/session';
import {
  getZkLoginSessionStore,
  type ZkLoginSessionRecord,
} from '@/lib/zklogin-session-registry';

const mockCreateMoonPaySession = jest.fn();
const mockScreenRampWallet = jest.fn();
const mockGetDriftStatusForAddress = jest.fn();

// No network: the MoonPay URL signer is replaced.
jest.mock('@/services/moonpay-service', () => ({
  createMoonPaySession: (...args: unknown[]) => mockCreateMoonPaySession(...args),
}));
jest.mock('@/lib/ramp-wallet-screen', () => ({
  screenRampWallet: (...args: unknown[]) => mockScreenRampWallet(...args),
}));
jest.mock('@/lib/zklogin-address-bindings', () => ({
  getDriftStatusForAddress: (...args: unknown[]) => mockGetDriftStatusForAddress(...args),
  addressDriftErrorBody: () => ({ error: 'ADDRESS_DRIFT', message: 'Address drift.' }),
}));

type MockResponse = NextApiResponse & { statusCode: number; body: unknown };

// Synthetic values only (public repository).
const MEMBER = '0x' + 'e5'.repeat(32);
const SESSION_ID = 'moonpay-intent-session';
const ENV_KEYS = ['NEXT_PUBLIC_SUI_NETWORK', 'NEXT_PUBLIC_MOONPAY_ENABLED'] as const;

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
      sub: 'sub-intent',
      aud: 'aud',
      maxEpoch: 100,
    },
  };
  getZkLoginSessionStore().set(SESSION_ID, record);
}

async function post(preferredAssetIntent: string): Promise<MockResponse> {
  const req = {
    method: 'POST',
    body: { walletAddress: MEMBER, preferredAssetIntent },
    headers: { 'x-vercel-ip-country': 'US' },
    cookies: { 'session-id': SESSION_ID },
  } as unknown as NextApiRequest;
  const res = { statusCode: 200, body: undefined as unknown } as MockResponse;
  (res as unknown as { setHeader: unknown }).setHeader = jest.fn(() => res);
  (res as unknown as { status: unknown }).status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  (res as unknown as { json: unknown }).json = jest.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  await handler(req, res);
  return res;
}

describe('POST /api/onramp/moonpay/session: asset intent', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    process.env.NEXT_PUBLIC_MOONPAY_ENABLED = 'true';
    getZkLoginSessionStore().clear();
    signIn();
    mockCreateMoonPaySession
      .mockReset()
      .mockReturnValue({ provider: 'moonpay', url: 'https://buy.example.invalid/' });
    mockScreenRampWallet.mockReset().mockResolvedValue({ refused: false });
    mockGetDriftStatusForAddress
      .mockReset()
      .mockResolvedValue({ drifted: false, previousAddresses: [] });
  });

  afterEach(() => {
    getZkLoginSessionStore().clear();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('refuses USDC_ON_SUI with the validation-error shape and mints nothing', async () => {
    const res = await post('USDC_ON_SUI');

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      provider: 'moonpay',
      error: 'INVALID_REQUEST',
      message: expect.any(String),
    });
    expect(mockScreenRampWallet).not.toHaveBeenCalled();
    expect(mockCreateMoonPaySession).not.toHaveBeenCalled();
  });

  it('refuses an intent it does not know, too', async () => {
    const res = await post('BTC');

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual(expect.objectContaining({ error: 'INVALID_REQUEST' }));
    expect(mockCreateMoonPaySession).not.toHaveBeenCalled();
  });

  it('control: mints for the SUI intent on mainnet with the flag on', async () => {
    const res = await post('SUI');

    expect(res.statusCode).toBe(200);
    expect(mockCreateMoonPaySession).toHaveBeenCalledWith(
      expect.objectContaining({ walletAddress: MEMBER, preferredAssetIntent: 'SUI' }),
    );
  });
});
