/**
 * useZkLoginSigner keeps "is this tab signed in" current (walk 3, F15).
 *
 * It read the tab's signer once, at mount (`useMemo(..., [])`), so a tab
 * whose signer went missing or came back kept its first answer, and every
 * money button in the round panel stayed dim. It now re-reads on window
 * focus, pageshow and visibilitychange, and on every press.
 *
 * The repo has no React renderer for tests (and none may be added here),
 * so React's hooks are replaced by a small synchronous stand-in that keeps
 * state between "renders" and runs effects once. Node's EventTarget plays
 * the window and the document.
 */
import { listenForSignerChanges, sameSignerSession } from '@/lib/signer-session-watch';
import type { ClientSignerSession } from '@/lib/zklogin-client-signer';

const mockHookState: unknown[] = [];
let mockCursor = 0;
let mockEffectsDone = false;
const mockCleanups: Array<() => void> = [];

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
  signAndExecuteSponsoredFirst: jest.fn(async () => ({ digest: 'synthetic-digest', sponsored: false })),
}));
jest.mock('@/lib/signing-sui-client', () => ({ getSigningSuiClient: jest.fn(() => ({})) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useZkLoginSigner } = require('@/hooks/useZkLoginSigner') as typeof import('@/hooks/useZkLoginSigner');

const SESSION_KEY = 'njangi.zklogin.signer';
const signer: ClientSignerSession = {
  ephemeralPrivateKey: 'synthetic-key',
  zkProofs: {} as ClientSignerSession['zkProofs'],
  userSalt: '1',
  userAddress: `0x${'ab'.repeat(32)}`,
  sub: 'synthetic-sub',
  aud: 'synthetic-aud',
  maxEpoch: 10,
  network: 'testnet',
};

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

type FakeDocument = EventTarget & { visibilityState: string };

function setUpBrowser() {
  const win = new EventTarget() as EventTarget & { sessionStorage: FakeStorage };
  win.sessionStorage = new FakeStorage();
  const doc = new EventTarget() as FakeDocument;
  doc.visibilityState = 'visible';
  (globalThis as unknown as { window: unknown }).window = win;
  (globalThis as unknown as { document: unknown }).document = doc;
  return { win, doc };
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
});

afterAll(() => {
  mockCleanups.splice(0).forEach((cleanup) => cleanup());
  delete (globalThis as unknown as { window?: unknown }).window;
  delete (globalThis as unknown as { document?: unknown }).document;
});

describe('useZkLoginSigner re-reads the tab signer', () => {
  it('a missing signer, then present after the window regains focus', () => {
    const { win } = setUpBrowser();
    expect(useRenderedSigner().isReady).toBe(false);

    win.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signer));
    // Nothing has told the hook yet.
    expect(useRenderedSigner().isReady).toBe(false);

    win.dispatchEvent(new Event('focus'));
    const after = useRenderedSigner();
    expect(after.isReady).toBe(true);
    expect(after.userAddress).toBe(signer.userAddress);
  });

  it('also on pageshow and when the page becomes visible, not while hidden', () => {
    const { win, doc } = setUpBrowser();
    useRenderedSigner();
    win.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signer));

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(useRenderedSigner().isReady).toBe(false);

    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(useRenderedSigner().isReady).toBe(true);

    win.sessionStorage.removeItem(SESSION_KEY);
    win.dispatchEvent(new Event('pageshow'));
    expect(useRenderedSigner().isReady).toBe(false);
  });

  it('checks again on a press: recheckSigner gives the address now, or null', () => {
    const { win } = setUpBrowser();
    win.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signer));
    const first = useRenderedSigner();
    expect(first.isReady).toBe(true);

    win.sessionStorage.removeItem(SESSION_KEY);
    expect(first.recheckSigner()).toBeNull();
    expect(useRenderedSigner().isReady).toBe(false);

    win.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signer));
    expect(useRenderedSigner().recheckSigner()).toBe(signer.userAddress);
    expect(useRenderedSigner().isReady).toBe(true);
  });

  it('signing reads the signer at the press, and refuses with none', async () => {
    const { win } = setUpBrowser();
    win.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signer));
    const ready = useRenderedSigner();
    win.sessionStorage.removeItem(SESSION_KEY);
    await expect(ready.signAndExecute({ build: jest.fn() } as never)).rejects.toThrow(/Sign in again/);
    expect(useRenderedSigner().isReady).toBe(false);
  });
});

describe('signer-session-watch', () => {
  it('treats the same address, key, epoch and network as the same signer', () => {
    expect(sameSignerSession(signer, { ...signer })).toBe(true);
    expect(sameSignerSession(signer, { ...signer, maxEpoch: 11 })).toBe(false);
    expect(sameSignerSession(signer, null)).toBe(false);
    expect(sameSignerSession(null, null)).toBe(true);
  });

  it('stops listening after cleanup', () => {
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const recheck = jest.fn();
    const stop = listenForSignerChanges(win, doc, recheck);
    win.dispatchEvent(new Event('focus'));
    expect(recheck).toHaveBeenCalledTimes(1);
    stop();
    win.dispatchEvent(new Event('focus'));
    win.dispatchEvent(new Event('pageshow'));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(recheck).toHaveBeenCalledTimes(1);
  });
});
