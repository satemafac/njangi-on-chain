/**
 * /auth/callback never takes over another account after a failed sign-in.
 *
 * localStorage is shared by every tab, so the account in it may belong to
 * another tab (or another person). The page used to treat any failure as
 * success when localStorage looked signed in, and its failure timer sent the
 * tab to /dashboard on the same test: a failed sign-in opened someone else's
 * dashboard. Now both need THIS tab's own signer for the stored account (the
 * same-tab duplicate run they were written for); otherwise the error stays on
 * screen in plain words with "Sign in again".
 *
 * The repo has no React renderer under Jest (testEnvironment is node), so the
 * page runs on a small stand-in for useState / useRef / useEffect and the JSX
 * runtime; its effects run once, as on a first render. Addresses and tokens
 * are synthetic.
 */
import {
  SIGNIN_FAILED_PAGE_MESSAGE,
  SIGNIN_OTHER_TAB,
  SIGNIN_OTHER_TAB_PAGE_MESSAGE,
} from '@/lib/auth-callback-outcome';

type Element = { type: unknown; props: Record<string, unknown> };

let mockStates: unknown[] = [];
let mockRefs: { current: unknown }[] = [];
let mockStateCursor = 0;
let mockRefCursor = 0;
let mockEffects: Array<() => unknown> = [];

jest.mock('react', () => ({
  __esModule: true,
  default: {},
  useState: (initial: unknown) => {
    const index = mockStateCursor++;
    if (!(index in mockStates)) mockStates[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    const set = (next: unknown) => {
      mockStates[index] = typeof next === 'function' ? (next as (prev: unknown) => unknown)(mockStates[index]) : next;
    };
    return [mockStates[index], set];
  },
  useRef: (initial: unknown) => {
    const index = mockRefCursor++;
    if (!mockRefs[index]) mockRefs[index] = { current: initial };
    return mockRefs[index];
  },
  useEffect: (effect: () => unknown) => {
    mockEffects.push(effect);
  },
}));
jest.mock('react/jsx-runtime', () => {
  const element = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  return { jsx: element, jsxs: element, Fragment: 'Fragment' };
});

const mockRouter = { isReady: true, replace: jest.fn() };
const mockHandleCallback = jest.fn();
let mockSigner: { userAddress: string } | null = null;
let mockPending: { provider: string } | null = null;
let mockToken = 'token-0';

jest.mock('next/head', () => ({ __esModule: true, default: 'Head' }));
jest.mock('next/link', () => ({ __esModule: true, default: 'Link' }));
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ handleCallback: mockHandleCallback, setError: () => undefined, login: async () => undefined }),
}));
jest.mock('@/components/ui/CallbackStatusShell', () => ({ CallbackStatusShell: 'CallbackStatusShell' }));
jest.mock('@/components/LoginButton', () => ({ LoginButton: 'LoginButton' }));
jest.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/lib/auth-callback-fragment', () => ({
  readAuthCallbackFragment: () => `id_token=${mockToken}`,
  clearAuthCallbackFragment: () => undefined,
}));
jest.mock('@/lib/post-login-redirect', () => ({
  isAppPath: () => true,
  takePostLoginDestination: () => null,
}));
jest.mock('@/lib/funnel-events', () => ({ trackFunnel: () => undefined }));
jest.mock('@/lib/zklogin-client-signer', () => ({ loadSignerSession: () => mockSigner }));
jest.mock('@/lib/zklogin-ephemeral-key', () => ({ loadPendingLogin: () => mockPending }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const AuthCallback = require('@/pages/auth/callback').default as () => Element;

function storage(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null };
}

/** One render of the page: a hook itself, so the hook rules hold. */
function useRenderedPage(): Element {
  mockStateCursor = 0;
  mockRefCursor = 0;
  return AuthCallback();
}

/** The status shell's props as the page renders them now. */
function useShellProps(): Record<string, unknown> {
  const tree = useRenderedPage();
  const children = tree.props.children as Element[];
  const shell = children.find((child) => child.type === 'CallbackStatusShell');
  if (!shell) throw new Error('no status shell rendered');
  return shell.props;
}

async function useFailedCallback(error: unknown, localStorage: Record<string, string>): Promise<void> {
  (global as unknown as { window: unknown }).window = {
    localStorage: storage(localStorage),
    location: { search: '', href: 'https://app.example.test/auth/callback' },
  };
  mockHandleCallback.mockImplementation(async () => {
    throw error;
  });
  useRenderedPage();
  for (const effect of mockEffects) effect();
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  jest.advanceTimersByTime(5000);
}

const ANOTHER_ACCOUNT = { isAuthenticated: 'true', account: '{}', userAddress: '0xaddress-other-tab' };
const THIS_TABS_ACCOUNT = { isAuthenticated: 'true', account: '{}', userAddress: '0xaddress-this-tab' };
const otherTabError = Object.assign(new Error('This sign-in was started in another tab. Start again here.'), {
  code: SIGNIN_OTHER_TAB,
});

let run = 0;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockStates = [];
  mockRefs = [];
  mockEffects = [];
  mockSigner = null;
  mockPending = { provider: 'Google' };
  run += 1;
  mockToken = `token-${run}`;
});

afterEach(() => {
  jest.useRealTimers();
  Reflect.deleteProperty(global as unknown as Record<string, unknown>, 'window');
});

describe('/auth/callback after a failed sign-in', () => {
  it('with another account in localStorage and no signer of its own, shows the error and stays', async () => {
    await useFailedCallback(otherTabError, ANOTHER_ACCOUNT);

    expect(mockRouter.replace).not.toHaveBeenCalled();
    const shell = useShellProps();
    expect(shell.tone).toBe('error');
    expect(shell.status).toBe('Sign-in didn’t finish');
    expect(shell.helper).toBe(SIGNIN_OTHER_TAB_PAGE_MESSAGE);
    const action = shell.action as Element;
    expect((action.type as { name?: string }).name).toBe('SignInAgain');
    expect(action.props.provider).toBe('Google');
  });

  it("a signer for a different address is not this tab's sign-in either", async () => {
    mockSigner = { userAddress: '0xaddress-this-tab' };
    await useFailedCallback(new Error('zkp service error: 400'), ANOTHER_ACCOUNT);

    expect(mockRouter.replace).not.toHaveBeenCalled();
    const shell = useShellProps();
    expect(shell.tone).toBe('error');
    expect(shell.helper).toBe(SIGNIN_FAILED_PAGE_MESSAGE);
  });

  it('with no provider on record, offers the provider buttons instead', async () => {
    mockPending = null;
    await useFailedCallback(otherTabError, ANOTHER_ACCOUNT);

    expect(((useShellProps().action as Element).props as { provider?: unknown }).provider).toBeNull();
  });

  it('with its own signer for the stored account (a duplicate run in this tab), still succeeds', async () => {
    mockSigner = { userAddress: '0xaddress-this-tab' };
    await useFailedCallback(new Error('Session not found for handleCallback'), THIS_TABS_ACCOUNT);

    expect(mockRouter.replace).toHaveBeenCalledWith('/dashboard');
    const shell = useShellProps();
    expect(shell.tone).toBe('success');
    expect(shell.status).toBe('Authentication successful! Redirecting...');
  });
});
