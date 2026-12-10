/**
 * The app-wide banner when this tab's signer is another account than the page shows.
 *
 * One line, under the navbar (src/pages/_app.tsx), in plain words with short
 * addresses, and "Sign in again" (a fresh sign-in in this tab with the shown
 * account's provider). No "Reload": a reload restores the same pair. It never
 * writes localStorage: in this state another tab owns it.
 *
 * Runs the real banner on the real useZkLoginSigner, under the same stand-in
 * for React's hooks as the hook tests; JSX becomes plain { type, props }
 * objects. Addresses are synthetic.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { tIn } from '@/lib/i18n';
import { publishShownAccount } from '@/lib/signer-account';

type Element = { type: unknown; props: Record<string, unknown> };

const mockHookState: unknown[] = [];
let mockCursor = 0;
let mockEffectsDone = false;
const mockCleanups: Array<() => void> = [];
const mockLogin = jest.fn(async () => undefined);
let mockProvider: string | undefined = 'Google';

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
  useRef: (initial: unknown) => {
    const index = mockCursor++;
    if (!(index in mockHookState)) mockHookState[index] = { current: initial };
    return mockHookState[index];
  },
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: (effect: () => void | (() => void)) => {
    if (mockEffectsDone) return;
    const cleanup = effect();
    if (typeof cleanup === 'function') mockCleanups.push(cleanup);
  },
}));
jest.mock('react/jsx-runtime', () => {
  const element = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  return { jsx: element, jsxs: element, Fragment: 'Fragment' };
});
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ account: mockProvider ? { provider: mockProvider } : null, login: mockLogin }),
}));
jest.mock('@/components/LoginButton', () => ({ LoginButton: 'LoginButton' }));
jest.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string | number>) =>
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('@/lib/i18n') as typeof import('@/lib/i18n')).tIn('en', key, vars),
  }),
}));
jest.mock('@/lib/sponsored-first-signer', () => ({ signAndExecuteSponsoredFirst: jest.fn() }));
jest.mock('@/lib/signing-sui-client', () => ({ getSigningSuiClient: jest.fn(() => ({})) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SignedInElsewhereBanner } = require('@/components/SignedInElsewhereBanner') as typeof import('@/components/SignedInElsewhereBanner');

const SESSION_KEY = 'njangi.zklogin.signer';
const THIS_TAB = `0x${'aa'.repeat(32)}`;
const SHOWN = `0x${'bb'.repeat(32)}`;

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
}

function setUpBrowser(signerAddress: string | null) {
  const win = new EventTarget() as EventTarget & { sessionStorage: FakeStorage; localStorage: FakeStorage };
  win.sessionStorage = new FakeStorage();
  win.localStorage = new FakeStorage();
  if (signerAddress) {
    win.sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ ephemeralPrivateKey: 'synthetic-key', userAddress: signerAddress, maxEpoch: 10, network: 'testnet' }),
    );
  }
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  (globalThis as unknown as { window: unknown }).window = win;
  (globalThis as unknown as { document: unknown }).document = doc;
  return win;
}

/** One render of the banner; calls the component as React would. */
function renderBanner(): Element | null {
  mockCursor = 0;
  const tree = SignedInElsewhereBanner() as Element | null;
  mockEffectsDone = true;
  return tree;
}

function walk(node: unknown, visit: (element: Element) => void): void {
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit));
    return;
  }
  if (node && typeof node === 'object' && 'props' in node) {
    visit(node as Element);
    walk((node as Element).props.children, visit);
  }
}

function textOf(node: unknown): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) return textOf((node as Element).props.children);
  return '';
}

function byTestId(tree: Element, id: string): Element | null {
  let found: Element | null = null;
  walk(tree, (element) => {
    if (element.props['data-testid'] === id) found = element;
  });
  return found;
}

beforeEach(() => {
  mockHookState.length = 0;
  mockCursor = 0;
  mockEffectsDone = false;
  mockCleanups.splice(0).forEach((cleanup) => cleanup());
  mockProvider = 'Google';
  publishShownAccount(null);
});

afterAll(() => {
  mockCleanups.splice(0).forEach((cleanup) => cleanup());
  publishShownAccount(null);
  delete (globalThis as unknown as { window?: unknown }).window;
  delete (globalThis as unknown as { document?: unknown }).document;
});

describe('SignedInElsewhereBanner', () => {
  it('on a mismatch, says so in plain words with short addresses, and offers Sign in again', async () => {
    const win = setUpBrowser(THIS_TAB);
    publishShownAccount(SHOWN);

    renderBanner();
    const tree = renderBanner();
    expect(tree).not.toBeNull();
    const text = textOf(tree);
    expect(text).toContain(
      'This tab is signed in as 0xaaaaaa…aaaa, but this browser now shows 0xbbbbbb…bbbb, signed in from another tab. Sign in again to act here.',
    );
    expect(text).not.toMatch(/reload/i);

    const button = byTestId(tree!, 'signed-in-elsewhere-sign-in-again');
    expect(button).not.toBeNull();
    expect(textOf(button)).toBe('Sign in again');
    (button!.props.onClick as () => void)();
    await Promise.resolve();
    expect(mockLogin).toHaveBeenCalledWith('Google');

    // Nothing on this path writes the browser-wide store another tab owns.
    expect(win.localStorage.writes).toEqual([]);
  });

  it('with no known provider, shows the usual provider buttons instead', () => {
    setUpBrowser(THIS_TAB);
    publishShownAccount(SHOWN);
    mockProvider = undefined;

    renderBanner();
    const tree = renderBanner();
    let loginButtons = 0;
    walk(tree, (element) => {
      if (element.type === 'LoginButton') loginButtons += 1;
    });
    expect(loginButtons).toBe(1);
    expect(byTestId(tree!, 'signed-in-elsewhere-sign-in-again')).toBeNull();
  });

  it('shows nothing when the signer is the account shown', () => {
    setUpBrowser(THIS_TAB);
    publishShownAccount(THIS_TAB);
    renderBanner();
    expect(renderBanner()).toBeNull();
  });

  it('shows nothing when this tab has no signer: the money buttons already say "Sign in again" (#254)', () => {
    setUpBrowser(null);
    publishShownAccount(SHOWN);
    renderBanner();
    expect(renderBanner()).toBeNull();
  });

  it('has its sentence in English and French', () => {
    expect(tIn('fr', 'auth.signedInElsewhere', { signer: 'X', shown: 'Y' })).toBe(
      'Cet onglet est connecté en tant que X, mais ce navigateur affiche maintenant Y, connecté depuis un autre onglet. Reconnectez-vous pour agir ici.',
    );
    expect(tIn('fr', 'auth.signedInElsewhere.signInAgain')).toBe('Se reconnecter');
  });

  it('is rendered once, for the whole app, under the navbar', () => {
    const app = readFileSync(join(process.cwd(), 'src/pages/_app.tsx'), 'utf8');
    expect(app.match(/<SignedInElsewhereBanner \/>/g)).toHaveLength(1);
    expect(app.indexOf('<SignedInElsewhereBanner />')).toBeGreaterThan(app.indexOf('<Navbar />'));
  });
});
