/**
 * useZkLoginSigner when this tab's signer is another account than the page shows.
 *
 * AuthContext restores the browser-wide account (Y) from localStorage while
 * this tab's own signer (X) stays in sessionStorage. The hook used to load the
 * signer whoever it was, so the header named Y while the round panel described
 * and signed as X. Now, when both are present and differ:
 * - nothing signs: isReady is false, recheckSigner gives null, and
 *   signAndExecute refuses;
 * - the reason is 'other-account';
 * - `userAddress` is the SHOWN account, so the panel's status names the person
 *   the header names. `signerAddress` keeps X for the banner's sentence.
 * With no signer the hook behaves as before (#254): reason 'no-signer'.
 *
 * Same stand-in for React's hooks as use-zklogin-signer-recheck.test.ts.
 * Addresses are synthetic.
 */
import { publishShownAccount, SIGNER_OTHER_ACCOUNT_MESSAGE } from '@/lib/signer-account';
import type { ClientSignerSession } from '@/lib/zklogin-client-signer';

const mockHookState: unknown[] = [];
let mockCursor = 0;
let mockEffectsDone = false;
const mockCleanups: Array<() => void> = [];
const mockSponsoredFirst = jest.fn(async () => ({ digest: 'synthetic-digest', sponsored: false }));

jest.mock('react', () => ({
  useState: (init: unknown) => {
    const index = mockCursor++;
    if (!(index in mockHookState)) {
      mockHookState[index] = typeof init === 'function' ? (init as () => unknown)() : init;
    }
    const set = (update: unknown) => {
      mockHookState[index] =
        typeof update === 'function' ? (update as (previous: unknown) => unknown)(mockHookState[index]) : update;
    };
    return [mockHookState[index], set];
  },
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: (effect: () => void | (() => void)) => {
    if (mockEffectsDone) return;
    const cleanup = effect();
    if (typeof cleanup === 'function') mockCleanups.push(cleanup);
  },
}));
jest.mock('@/lib/sponsored-first-signer', () => ({
  signAndExecuteSponsoredFirst: (...args: unknown[]) => mockSponsoredFirst(...(args as [])),
}));
jest.mock('@/lib/signing-sui-client', () => ({ getSigningSuiClient: jest.fn(() => ({})) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { signerPauseReason, useZkLoginSigner } = require('@/hooks/useZkLoginSigner') as typeof import('@/hooks/useZkLoginSigner');

const SESSION_KEY = 'njangi.zklogin.signer';
const THIS_TAB = `0x${'aa'.repeat(32)}`;
const SHOWN = `0x${'bb'.repeat(32)}`;

function signerFor(userAddress: string): ClientSignerSession {
  return {
    ephemeralPrivateKey: 'synthetic-key',
    zkProofs: {} as ClientSignerSession['zkProofs'],
    userSalt: '1',
    userAddress,
    sub: 'synthetic-sub',
    aud: 'synthetic-aud',
    maxEpoch: 10,
    network: 'testnet',
  };
}

class FakeStorage {
  private items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

function setUpBrowser(signer: ClientSignerSession | null) {
  const win = new EventTarget() as EventTarget & { sessionStorage: FakeStorage };
  win.sessionStorage = new FakeStorage();
  if (signer) win.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signer));
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  (globalThis as unknown as { window: unknown }).window = win;
  (globalThis as unknown as { document: unknown }).document = doc;
  return win;
}

/** One "render" of the hook: a custom hook itself, so the hook rules hold. */
function useRenderedSigner() {
  mockCursor = 0;
  const result = useZkLoginSigner();
  mockEffectsDone = true;
  return result;
}

beforeEach(() => {
  mockHookState.length = 0;
  mockCursor = 0;
  mockEffectsDone = false;
  mockCleanups.splice(0).forEach((cleanup) => cleanup());
  publishShownAccount(null);
});

afterAll(() => {
  mockCleanups.splice(0).forEach((cleanup) => cleanup());
  publishShownAccount(null);
  delete (globalThis as unknown as { window?: unknown }).window;
  delete (globalThis as unknown as { document?: unknown }).document;
});

describe('useZkLoginSigner: a signer for another account than the page shows', () => {
  it('is not ready, says why, and speaks for the shown account', () => {
    setUpBrowser(signerFor(THIS_TAB));
    publishShownAccount(SHOWN);

    const signer = useRenderedSigner();
    expect(signer.isReady).toBe(false);
    expect(signer.reason).toBe('other-account');
    expect(signer.userAddress).toBe(SHOWN);
    expect(signer.signerAddress).toBe(THIS_TAB);
    expect(signer.recheckSigner()).toBeNull();
  });

  it('refuses to sign, even when a press gets past the paused buttons', async () => {
    setUpBrowser(signerFor(THIS_TAB));
    publishShownAccount(SHOWN);

    await expect(useRenderedSigner().signAndExecute({ build: jest.fn() } as never)).rejects.toThrow(
      SIGNER_OTHER_ACCOUNT_MESSAGE,
    );
    expect(mockSponsoredFirst).not.toHaveBeenCalled();
  });

  it('follows the page when the shown account changes after the first render', () => {
    setUpBrowser(signerFor(THIS_TAB));
    publishShownAccount(THIS_TAB);
    expect(useRenderedSigner().isReady).toBe(true);

    publishShownAccount(SHOWN);
    const after = useRenderedSigner();
    expect(after.isReady).toBe(false);
    expect(after.reason).toBe('other-account');

    publishShownAccount(THIS_TAB.toUpperCase().replace('0X', '0x'));
    expect(useRenderedSigner().isReady).toBe(true);
  });

  it('the same account, in any letter case, is ready as before', async () => {
    setUpBrowser(signerFor(THIS_TAB));
    publishShownAccount(THIS_TAB.toUpperCase().replace('0X', '0x'));

    const signer = useRenderedSigner();
    expect(signer.isReady).toBe(true);
    expect(signer.reason).toBeNull();
    expect(signer.userAddress).toBe(THIS_TAB);
    expect(signer.recheckSigner()).toBe(THIS_TAB);
    await signer.signAndExecute({ build: jest.fn() } as never);
    expect(mockSponsoredFirst).toHaveBeenCalledTimes(1);
  });

  it('with nobody shown (signed out), the signer alone decides, as before', () => {
    setUpBrowser(signerFor(THIS_TAB));
    expect(useRenderedSigner().isReady).toBe(true);
  });

  it('with no signer it behaves as #254 did: not ready, no address, reason no-signer', () => {
    setUpBrowser(null);
    publishShownAccount(SHOWN);

    const signer = useRenderedSigner();
    expect(signer.isReady).toBe(false);
    expect(signer.userAddress).toBeNull();
    expect(signer.reason).toBe('no-signer');
  });
});

describe('signerPauseReason', () => {
  it('reads the reason from the hook result alone', () => {
    expect(signerPauseReason({ isReady: true, userAddress: THIS_TAB })).toBeNull();
    expect(signerPauseReason({ isReady: false, userAddress: null })).toBe('no-signer');
    expect(signerPauseReason({ isReady: false, userAddress: SHOWN })).toBe('other-account');
  });
});
