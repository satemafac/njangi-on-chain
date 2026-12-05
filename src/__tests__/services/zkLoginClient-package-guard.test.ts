/**
 * Payment-target guard (#177): when getCircleTransactionPackageId refuses a
 * circle, the ZkLoginClient methods that pay a deposit, close, delete or
 * reorder a circle reject with the guard's message before anything is signed,
 * sponsored or sent. Getting a signer is not signing: tryClientSideSigner
 * returns a stub signer here. The signer, both sponsor functions and fetch
 * are spies and the RPC endpoint is a stub; nothing here reaches the network.
 */
import type { AccountData } from '@/services/zkLoginService';
import { ZkLoginClient } from '@/services/zkLoginClient';

jest.mock('@/services/circle-service', () => ({
  getCircleTransactionPackageId: jest.fn(),
}));

jest.mock('@/services/network-config', () => ({
  getCurrentNetwork: jest.fn(() => 'testnet'),
  getCurrentPackageId: jest.fn(() => '0xabc'),
  getNetworkConfig: jest.fn(() => ({ rpcUrl: 'https://rpc.invalid', rpcAltUrl: '' })),
}));

jest.mock('@/lib/zklogin-client-signer', () => ({
  loadSignerSession: jest.fn(),
  signAndExecuteWithZkLogin: jest.fn(),
}));

jest.mock('@/lib/sponsored-tx-client', () => ({
  trySponsoredGas: jest.fn(),
  trySponsoredExecute: jest.fn(),
}));

const { getCircleTransactionPackageId } = jest.requireMock('@/services/circle-service') as {
  getCircleTransactionPackageId: jest.Mock;
};

const { loadSignerSession, signAndExecuteWithZkLogin } = jest.requireMock(
  '@/lib/zklogin-client-signer',
) as {
  loadSignerSession: jest.Mock;
  signAndExecuteWithZkLogin: jest.Mock;
};

const { trySponsoredGas, trySponsoredExecute } = jest.requireMock('@/lib/sponsored-tx-client') as {
  trySponsoredGas: jest.Mock;
  trySponsoredExecute: jest.Mock;
};

const NOT_A_NJANGI_CIRCLE = "This circle isn't a Njangi circle.";
const CIRCLE = `0x${'c1'.repeat(32)}`;
const WALLET = `0x${'0b'.repeat(32)}`;
const USDC_COIN_TYPE = `0x${'0c'.repeat(32)}::usdc::USDC`;
const SUI_COIN_TYPE = '0x2::sui::SUI';

const account = {
  provider: 'Google',
  userAddr: `0x${'0a'.repeat(32)}`,
  zkProofs: {
    proofPoints: {},
    issBase64Details: {},
    headerBase64: 'header',
  },
  userSalt: 'salt',
  sub: 'sub',
  aud: 'aud',
  maxEpoch: 1,
} as unknown as AccountData;

/** A guarded ZkLoginClient method, called on CIRCLE for this test's account. */
type GuardedCall = [string, (client: ZkLoginClient) => Promise<unknown>];

const guardedCalls: GuardedCall[] = [
  [
    'paySecurityDeposit',
    (client) =>
      client.paySecurityDeposit(account, CIRCLE, WALLET, {
        currency: 'USDC',
        usdcCoinType: USDC_COIN_TYPE,
        suiCoinType: SUI_COIN_TYPE,
        network: 'testnet',
      }),
  ],
  [
    'completeCircle',
    (client) =>
      client.completeCircle(account, {
        circleId: CIRCLE,
        walletId: WALLET,
        stablecoinType: USDC_COIN_TYPE,
        network: 'testnet',
      } as Parameters<ZkLoginClient['completeCircle']>[1]),
  ],
  ['deleteCircle', (client) => client.deleteCircle(account, CIRCLE, WALLET)],
  ['setRotationPosition', (client) => client.setRotationPosition(account, CIRCLE, account.userAddr, 0)],
];

describe('ZkLoginClient refuses a circle the payment-target guard rejects (#177)', () => {
  const originalFetch = global.fetch;
  const globalWithWindow = global as typeof global & { window?: unknown };
  const hadWindow = 'window' in globalWithWindow;

  beforeEach(() => {
    // The suite runs under `testEnvironment: 'node'`, and tryClientSideSigner
    // returns no signer without `window`. Stub it so each method holds a
    // signer and the guard, not a missing session, is what stops it.
    globalWithWindow.window = globalWithWindow.window ?? {};
    getCircleTransactionPackageId.mockReset();
    getCircleTransactionPackageId.mockRejectedValue(new Error(NOT_A_NJANGI_CIRCLE));
    signAndExecuteWithZkLogin.mockReset();
    signAndExecuteWithZkLogin.mockResolvedValue({ digest: '0xsigned' });
    trySponsoredGas.mockReset();
    trySponsoredGas.mockResolvedValue(null);
    trySponsoredExecute.mockReset();
    trySponsoredExecute.mockResolvedValue(null);
    loadSignerSession.mockReset();
    loadSignerSession.mockReturnValue({
      ephemeralPrivateKey: 'ephemeral-private-key',
      zkProofs: {},
      userSalt: 'salt',
      userAddress: account.userAddr,
      sub: 'sub',
      aud: 'aud',
      maxEpoch: 1,
      network: 'testnet',
    });
    global.fetch = jest.fn(async () => {
      throw new Error('No request may be sent for a circle the guard refused.');
    }) as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (!hadWindow) Reflect.deleteProperty(globalWithWindow, 'window');
  });

  it.each(guardedCalls)(
    '%s rejects with the guard message and never signs, sponsors or fetches',
    async (_name, call) => {
      await expect(call(ZkLoginClient.getInstance())).rejects.toThrow(new Error(NOT_A_NJANGI_CIRCLE));

      // The guard is what refused: the method asked it about this circle.
      expect(getCircleTransactionPackageId).toHaveBeenCalledWith(CIRCLE, account.userAddr);
      expect(signAndExecuteWithZkLogin).not.toHaveBeenCalled();
      expect(trySponsoredGas).not.toHaveBeenCalled();
      expect(trySponsoredExecute).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );
});
