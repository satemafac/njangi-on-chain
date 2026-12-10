/**
 * The callback POST names the tab it belongs to.
 *
 * ZkLoginClient.handleCallback sends this tab's pending ephemeral PUBLIC key,
 * so /api/zkLogin can refuse a session another tab started (409
 * SIGNIN_OTHER_TAB). A tab with no pending sign-in cannot finish one: it stops
 * before posting. The server's code reaches the caller, so the callback page
 * can say "You started signing in in another tab".
 */
import { ZkLoginClient } from '@/services/zkLoginClient';
import { loadPendingLogin, savePendingLogin } from '@/lib/zklogin-ephemeral-key';
import { SIGNIN_OTHER_TAB, SIGNIN_OTHER_TAB_SERVER_MESSAGE } from '@/lib/auth-callback-outcome';

jest.mock('../network-config', () => ({
  getCurrentNetwork: jest.fn(() => 'testnet'),
  getCurrentPackageId: jest.fn(() => '0xabc'),
  getNetworkConfig: jest.fn(() => ({ rpcUrl: 'https://rpc.invalid' })),
}));

jest.mock('../circle-service', () => ({
  getCircleTransactionPackageId: jest.fn(),
}));

function installBrowserGlobals(): void {
  const store = new Map<string, string>();
  (global as unknown as { window: unknown }).window = {
    location: { origin: 'https://app.example.test' },
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
}

function savePending(): void {
  savePendingLogin({
    ephemeralPrivateKey: 'private-key-this-tab',
    ephemeralPublicKey: 'public-key-this-tab',
    randomness: 'randomness-test',
    maxEpoch: 99,
    network: 'testnet',
    provider: 'Google',
  });
}

describe('ZkLoginClient.handleCallback names its tab', () => {
  beforeEach(() => {
    installBrowserGlobals();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterAll(() => {
    Reflect.deleteProperty(global as unknown as Record<string, unknown>, 'window');
  });

  it('with no pending sign-in in this tab, stops before posting', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch;

    await expect(ZkLoginClient.getInstance().handleCallback('jwt')).rejects.toThrow(
      /start again from the same tab you began in/,
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("posts this tab's public key, and never its private key", async () => {
    savePending();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ userAddr: '0xaddress-test', sub: 'person', aud: 'client', maxEpoch: 99 }),
    } as Response)) as unknown as typeof fetch;

    await ZkLoginClient.getInstance().handleCallback('jwt');

    const raw = (global.fetch as jest.Mock).mock.calls[0][1].body as string;
    const body = JSON.parse(raw);
    expect(body.action).toBe('handleCallback');
    expect(body.ephemeralPublicKey).toBe('public-key-this-tab');
    expect(raw).not.toContain('private-key-this-tab');
  });

  it("passes the server's SIGNIN_OTHER_TAB code on, and keeps this tab's pending sign-in", async () => {
    savePending();
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 409,
      json: async () => ({ error: SIGNIN_OTHER_TAB_SERVER_MESSAGE, code: SIGNIN_OTHER_TAB }),
    } as Response)) as unknown as typeof fetch;

    await expect(ZkLoginClient.getInstance().handleCallback('jwt')).rejects.toMatchObject({
      code: SIGNIN_OTHER_TAB,
      message: SIGNIN_OTHER_TAB_SERVER_MESSAGE,
    });
    // "Sign in again" reads the provider from it.
    expect(loadPendingLogin()?.provider).toBe('Google');
  });
});
