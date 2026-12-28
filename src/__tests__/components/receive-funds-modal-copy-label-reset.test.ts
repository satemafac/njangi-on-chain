/**
 * The Add funds guide (ReceiveFundsModal) after Copy: the button says
 * "Address copied" for a short while and then "Copy address" again, but the
 * full address in groups of four stays on screen for the rest of that
 * opening, so it can be checked against what the exchange shows. Reopening
 * the guide clears it. A failed copy keeps the grouped address, as before.
 *
 * Runs the real modal under a stand-in for React's hooks (state, refs and
 * effects with their dependency lists, as React keeps them between renders);
 * JSX becomes plain { type, props } objects, so the Copy button's handler can
 * be called and the next render read. Timers are Jest's fake timers.
 *
 * The network is stubbed: fetch rejects, and the app's Sui network is mainnet.
 * Synthetic values only.
 */

// A module, so its names stay its own.
export {};

type TreeElement = { type: unknown; props: Record<string, unknown> };
type Effect = () => void | (() => void);

const mockHookState: unknown[] = [];
const mockEffectDeps: Array<readonly unknown[] | undefined> = [];
const mockCleanups: Array<(() => void) | undefined> = [];
let mockCursor = 0;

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
  // As React does: an effect runs on the first render and again only when a
  // dependency changed, after the previous run's cleanup.
  useEffect: (effect: Effect, deps?: readonly unknown[]) => {
    const index = mockCursor++;
    const previous = mockEffectDeps[index];
    const changed =
      previous === undefined || deps === undefined || deps.some((dep, i) => !Object.is(dep, previous[i]));
    if (!changed) return;
    mockCleanups[index]?.();
    mockEffectDeps[index] = deps;
    const cleanup = effect();
    mockCleanups[index] = typeof cleanup === 'function' ? cleanup : undefined;
  },
}));
jest.mock('react/jsx-runtime', () => {
  const element = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  return { jsx: element, jsxs: element, Fragment: 'Fragment' };
});
jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('qrcode.react', () => ({ QRCodeSVG: 'QRCodeSVG' }));
// The shared design-system parts need the whole of React (forwardRef, a
// portal), which the hook stub above is not: name them as plain element
// types, so the walk below still reaches everything the guide puts in them.
jest.mock('lucide-react', () => ({ ChevronDown: 'ChevronDown' }));
jest.mock('@/components/njangi/Sheet', () => ({ Sheet: 'Sheet' }));
jest.mock('@/components/njangi/Button', () => ({ buttonClass: () => '' }));
jest.mock('@/components/njangi/layout', () => ({ Notice: 'Notice' }));
jest.mock('@/lib/copy-to-clipboard', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/lib/copy-to-clipboard'),
  copyToClipboard: jest.fn(),
}));
jest.mock('@/services/network-config', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/services/network-config'),
  getCurrentNetwork: () => 'mainnet',
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { ReceiveFundsModal } = require('@/components/ReceiveFundsModal') as typeof import('@/components/ReceiveFundsModal');
const { copyToClipboard } = require('@/lib/copy-to-clipboard') as { copyToClipboard: jest.Mock };
/* eslint-enable @typescript-eslint/no-require-imports */

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'0123456789abcdef'.repeat(4)}`;
// The same characters in groups of four from the first one: "0x01 2345 6789 abcd …".
const GROUPED = (WALLET.match(/.{1,4}/g) as string[]).join(' ');
const COPY = 'Copy address';
const COPIED = 'Address copied';
// How long the label says "Address copied": about 2.2 s.
const LABEL_MS = 2200;

const savedFetch = (globalThis as { fetch?: unknown }).fetch;

beforeEach(() => {
  jest.useFakeTimers();
  mockHookState.length = 0;
  mockEffectDeps.length = 0;
  mockCleanups.length = 0;
  copyToClipboard.mockReset();
  Object.defineProperty(globalThis, 'fetch', {
    value: jest.fn(() => Promise.reject(new Error('network is stubbed in tests'))),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(globalThis, 'fetch', { value: savedFetch, configurable: true, writable: true });
});

/** One render of the guide; calls the component as React would. */
function renderGuide(isOpen = true): TreeElement | null {
  mockCursor = 0;
  return ReceiveFundsModal({ isOpen, onClose: () => undefined, walletAddress: WALLET }) as unknown as TreeElement | null;
}

function walk(node: unknown, visit: (element: TreeElement) => void): void {
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit));
    return;
  }
  if (node && typeof node === 'object' && 'props' in node) {
    const element = node as TreeElement;
    visit(element);
    walk(element.props.children, visit);
  }
}

/** The text a tree shows, every element boundary read as one space. */
function textOf(node: unknown): string {
  const parts: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === 'string' || typeof value === 'number') parts.push(String(value));
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object' && 'props' in value) collect((value as TreeElement).props.children);
  };
  collect(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** The Copy button: the one button whose label is "Copy address" or "Address copied". */
function copyButton(tree: TreeElement | null): TreeElement {
  const found: TreeElement[] = [];
  walk(tree, (element) => {
    if (element.type === 'button' && [COPY, COPIED].includes(textOf(element))) found.push(element);
  });
  expect(found).toHaveLength(1);
  return found[0];
}

/** The line that shows the whole address in groups of four, or null. */
function groupedLine(tree: TreeElement | null): TreeElement | null {
  let line: TreeElement | null = null;
  walk(tree, (element) => {
    if (element.type === 'p' && textOf(element) === GROUPED) line = element;
  });
  return line;
}

async function pressCopy(tree: TreeElement | null): Promise<void> {
  await (copyButton(tree).props.onClick as () => Promise<void>)();
}

describe('ReceiveFundsModal after a successful Copy', () => {
  it('keeps the grouped address after the label goes back to "Copy address"', async () => {
    copyToClipboard.mockResolvedValue('copied');
    const before = renderGuide();
    expect(groupedLine(before)).toBeNull();
    expect(textOf(copyButton(before))).toBe(COPY);

    await pressCopy(before);
    // The copied value is the exact address, no spaces.
    expect(copyToClipboard).toHaveBeenCalledTimes(1);
    expect(copyToClipboard).toHaveBeenCalledWith(WALLET);

    const copied = renderGuide();
    expect(textOf(copyButton(copied))).toBe(COPIED);
    expect(groupedLine(copied)).not.toBeNull();

    jest.advanceTimersByTime(LABEL_MS - 1);
    expect(textOf(copyButton(renderGuide()))).toBe(COPIED);

    jest.advanceTimersByTime(1);
    const afterReset = renderGuide();
    expect(textOf(copyButton(afterReset))).toBe(COPY);
    // The label reset leaves the grouped address on screen.
    expect(groupedLine(afterReset)).not.toBeNull();
    expect(textOf(groupedLine(afterReset))).toBe(GROUPED);

    // Still there long after, for the rest of this opening.
    jest.advanceTimersByTime(60_000);
    const later = renderGuide();
    expect(groupedLine(later)).not.toBeNull();
    expect(textOf(copyButton(later))).toBe(COPY);
  });

  it('clears the grouped address when the guide is closed and opened again', async () => {
    copyToClipboard.mockResolvedValue('copied');
    await pressCopy(renderGuide());
    jest.advanceTimersByTime(LABEL_MS);
    expect(groupedLine(renderGuide())).not.toBeNull();

    expect(renderGuide(false)).toBeNull();
    // The reopen effect resets the state after the render that runs it; React
    // then renders again, and that render is what shows.
    renderGuide(true);
    const reopened = renderGuide(true);
    expect(groupedLine(reopened)).toBeNull();
    expect(textOf(copyButton(reopened))).toBe(COPY);
  });

  it('starts the label over on a second copy, and still keeps the grouped address', async () => {
    copyToClipboard.mockResolvedValue('copied');
    await pressCopy(renderGuide());
    jest.advanceTimersByTime(1500);
    await pressCopy(renderGuide());

    // The first copy's timer no longer turns the label back.
    jest.advanceTimersByTime(LABEL_MS - 1500);
    expect(textOf(copyButton(renderGuide()))).toBe(COPIED);

    jest.advanceTimersByTime(1500);
    const tree = renderGuide();
    expect(textOf(copyButton(tree))).toBe(COPY);
    expect(groupedLine(tree)).not.toBeNull();
  });
});

describe('ReceiveFundsModal after a failed Copy', () => {
  it('keeps the grouped address selectable and the label on "Copy address", as before', async () => {
    copyToClipboard.mockResolvedValue('failed');
    await pressCopy(renderGuide());
    jest.advanceTimersByTime(60_000);

    const tree = renderGuide();
    expect(textOf(copyButton(tree))).toBe(COPY);
    const line = groupedLine(tree);
    expect(line).not.toBeNull();
    expect(String(line!.props.className)).toContain('select-all');
  });

  it('turns the label back at once when a copy fails right after one that worked', async () => {
    copyToClipboard.mockResolvedValueOnce('copied').mockResolvedValueOnce('failed');
    await pressCopy(renderGuide());
    expect(textOf(copyButton(renderGuide()))).toBe(COPIED);

    await pressCopy(renderGuide());
    const tree = renderGuide();
    expect(textOf(copyButton(tree))).toBe(COPY);
    expect(String(groupedLine(tree)!.props.className)).toContain('select-all');
  });
});
