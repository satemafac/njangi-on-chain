/**
 * NJA-5392 — on a testnet deployment the Transak session route refuses
 * before anything is minted, even with the provider on.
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

const mockCreateTransakSession = jest.fn();
const mockScreenRampWallet = jest.fn();
const mockGetDriftStatusForAddress = jest.fn();

// No network: the Transak URL builder is replaced, and the provider reads as
// enabled (public flag and partner secret both present). The test only asks
// whether the route TRIED to mint a widget URL.
jest.mock('@/services/transak-service', () => ({
  isTransakEnabled: () => true,
  createTransakSession: (...args: unknown[]) => mockCreateTransakSession(...args),
}));

// Screening and the drift lookup are stubbed so the mainnet case reaches the
// mint; the testnet case must refuse before either is consulted.
jest.mock('@/lib/ramp-wallet-screen', () => ({
  screenRampWallet: (...args: unknown[]) => mockScreenRampWallet(...args),
}));
jest.mock('@/lib/zklogin-address-bindings', () => ({
  getDriftStatusForAddress: (...args: unknown[]) =>
    mockGetDriftStatusForAddress(...args),
  addressDriftErrorBody: () => ({ error: 'ADDRESS_DRIFT', message: 'Address drift.' }),
}));

type Handler = (req: NextApiRequest, res: NextApiResponse) => Promise<unknown>;

type MockResponse = NextApiResponse & { statusCode: number; body: unknown };

const ENV_KEYS = ['NEXT_PUBLIC_SUI_NETWORK', 'NEXT_PUBLIC_TRANSAK_ENABLED'] as const;

// Synthetic values only (public repository).
const MEMBER_WALLET =
  '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd';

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
const SESSION = {
  provider: 'transak',
  url: 'https://global.example.invalid/?apiKey=synthetic',
};

function loadHandler(): Handler {
  let handler!: Handler;
  jest.isolateModules(() => {
    handler = (
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/pages/api/onramp/transak/session') as { default: Handler }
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
    socket: { remoteAddress: '203.0.113.44' },
  } as unknown as NextApiRequest;
}

function createMockResponse(): MockResponse {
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
  return res;
}

function validBody() {
  return { walletAddress: MEMBER_WALLET, preferredAssetIntent: 'USDC_ON_SUI' };
}

describe('POST /api/onramp/transak/session on testnet (NJA-5392)', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    // Provider ON: a refusal must come from the network, not from the flag.
    process.env.NEXT_PUBLIC_TRANSAK_ENABLED = 'true';
    mockCreateTransakSession.mockReset().mockReturnValue(SESSION);
    mockScreenRampWallet.mockReset().mockResolvedValue({ refused: false });
    mockGetDriftStatusForAddress
      .mockReset()
      .mockResolvedValue({ drifted: false, previousAddresses: [] });
    getZkLoginSessionStore().clear();
    signInAs(MEMBER_WALLET);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('refuses before minting when NEXT_PUBLIC_SUI_NETWORK is testnet, even with the provider on', async () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'testnet';
    const res = createMockResponse();

    await loadHandler()(createMockRequest(validBody()), res);

    expect(mockCreateTransakSession).not.toHaveBeenCalled();
    expect(mockScreenRampWallet).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({
      provider: 'transak',
      error: 'RAMP_TESTNET',
      message: expect.any(String),
    });
  });

  it('refuses before minting when NEXT_PUBLIC_SUI_NETWORK is unset, which the app runs as testnet', async () => {
    expect(process.env.NEXT_PUBLIC_SUI_NETWORK).toBeUndefined();
    const res = createMockResponse();

    await loadHandler()(createMockRequest(validBody()), res);

    expect(mockCreateTransakSession).not.toHaveBeenCalled();
    expect(mockScreenRampWallet).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({
      provider: 'transak',
      error: 'RAMP_TESTNET',
      message: expect.any(String),
    });
  });

  it('still mints on mainnet with the provider on (mainnet behaviour unchanged)', async () => {
    process.env.NEXT_PUBLIC_SUI_NETWORK = 'mainnet';
    const res = createMockResponse();

    await loadHandler()(createMockRequest(validBody()), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(SESSION);
    expect(mockCreateTransakSession).toHaveBeenCalledTimes(1);
  });
});
