/**
 * useSignInProvider: the sign-in option of the wallet the page shows, from the
 * shown account and this tab's signer (src/components/SignInProvider.tsx).
 *
 * - the shown account's audience names the option;
 * - this tab's signer counts only when it holds the shown address (a tab
 *   signed in as another account never lends its option);
 * - it only reads: sessionStorage and localStorage are never written.
 *
 * A small stand-in for React's hooks, as in the useZkLoginSigner tests.
 * Client ids and addresses are synthetic.
 */
import type { ClientSignerSession } from '@/lib/zklogin-client-signer';

const mockHookState: unknown[] = [];
let mockCursor = 0;
let mockAuth: { account: Record<string, unknown> | null; userAddress: string } = { account: null, userAddress: '' };

jest.mock('react', () => ({
  __esModule: true,
  default: {},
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
  useEffect: (effect: () => void) => {
    effect();
  },
}));
jest.mock('react/jsx-runtime', () => {
  const element = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  return { jsx: element, jsxs: element, Fragment: 'Fragment' };
});
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/components/LoginButton', () => ({ ProviderIcon: 'ProviderIcon' }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useSignInProvider } = require('@/components/SignInProvider') as typeof import('@/components/SignInProvider');

const SESSION_KEY = 'njangi.zklogin.signer';
const SHOWN = `0x${'aa'.repeat(32)}`;
const OTHER = `0x${'bb'.repeat(32)}`;
const GOOGLE = 'google-client.test';
const FACEBOOK = '000000000000001';
const APPLE = 'org.example.signin.test';

class FakeStorage {
  readonly writes: string[] = [];
  private items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.writes.push(key);
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.writes.push(key);
    this.items.delete(key);
  }
  seed(key: string, value: string) {
    this.items.set(key, value);
  }
}

function signerFor(userAddress: string, aud: string): ClientSignerSession {
  return {
    ephemeralPrivateKey: 'synthetic-key',
    zkProofs: {} as ClientSignerSession['zkProofs'],
    userSalt: '1',
    userAddress,
    sub: 'synthetic-sub',
    aud,
    maxEpoch: 10,
    network: 'testnet',
  };
}

let win: { sessionStorage: FakeStorage; localStorage: FakeStorage };
const savedEnv = { ...process.env };

beforeEach(() => {
  mockHookState.length = 0;
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = GOOGLE;
  process.env.NEXT_PUBLIC_FACEBOOK_CLIENT_ID = FACEBOOK;
  process.env.NEXT_PUBLIC_APPLE_CLIENT_ID = APPLE;
  win = { sessionStorage: new FakeStorage(), localStorage: new FakeStorage() };
  (globalThis as unknown as { window: unknown }).window = win;
});

afterEach(() => {
  process.env = { ...savedEnv };
  delete (globalThis as unknown as { window?: unknown }).window;
});

/**
 * Renders twice, as React would after the mount effect stores the signer. A
 * custom hook itself, so the hook rules hold.
 */
function useRenderedProvider() {
  mockCursor = 0;
  useSignInProvider();
  mockCursor = 0;
  return useSignInProvider();
}

describe('useSignInProvider', () => {
  it("names the shown account's option", () => {
    mockAuth = { account: { userAddr: SHOWN, aud: FACEBOOK, provider: 'Facebook' }, userAddress: SHOWN };
    expect(useRenderedProvider()).toBe('Facebook');
  });

  it("falls back to this tab's signer when it holds the shown address", () => {
    win.sessionStorage.seed(SESSION_KEY, JSON.stringify(signerFor(SHOWN, APPLE)));
    mockAuth = { account: { userAddr: SHOWN }, userAddress: SHOWN };
    expect(useRenderedProvider()).toBe('Apple');
  });

  it("ignores a tab signer that belongs to another account", () => {
    win.sessionStorage.seed(SESSION_KEY, JSON.stringify(signerFor(OTHER, GOOGLE)));
    mockAuth = { account: { userAddr: SHOWN }, userAddress: SHOWN };
    expect(useRenderedProvider()).toBeNull();
  });

  it('returns null when the account and the signer for the same address disagree', () => {
    win.sessionStorage.seed(SESSION_KEY, JSON.stringify(signerFor(SHOWN, GOOGLE)));
    mockAuth = { account: { userAddr: SHOWN, aud: APPLE }, userAddress: SHOWN };
    expect(useRenderedProvider()).toBeNull();
  });

  it('returns null when nobody is signed in', () => {
    mockAuth = { account: null, userAddress: '' };
    expect(useRenderedProvider()).toBeNull();
  });

  it('only reads: it writes neither storage', () => {
    win.sessionStorage.seed(SESSION_KEY, JSON.stringify(signerFor(SHOWN, GOOGLE)));
    mockAuth = { account: { userAddr: SHOWN, aud: GOOGLE }, userAddress: SHOWN };
    expect(useRenderedProvider()).toBe('Google');
    expect(win.sessionStorage.writes).toEqual([]);
    expect(win.localStorage.writes).toEqual([]);
  });
});
