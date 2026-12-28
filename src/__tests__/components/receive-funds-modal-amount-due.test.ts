/**
 * NJA-5390: the Add funds guide (ReceiveFundsModal) shows the amount a share
 * or deposit needs, and the wallet counts as funded only when its balance of
 * that coin covers it. Today the guide shows no amount, and its watcher (the
 * polling effect, through detectFundsArrival) calls any rise over the first
 * balance read an arrival: 1 USDC landing for a 25 USDC share reads as done.
 *
 * Static server render (testEnvironment node, no DOM): effects do not run,
 * so the wording is checked on the first paint and the funded rule through
 * the pure helper the effect is to use, fundsCover in
 * src/lib/funds-arrival.ts. fundsCover is read off the module object rather
 * than imported by name so this file compiles on the commit that does not
 * have it and fails by assertion there. The network is stubbed: fetch
 * rejects (the country stays unknown), the app's Sui network is mainnet,
 * and the balance getter rejects, so nothing is read from a chain.
 * Synthetic values only.
 */
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReceiveFundsModal, type ReceiveFundsModalProps } from '../../components/ReceiveFundsModal';
import * as fundsArrivalModule from '../../lib/funds-arrival';
import { detectFundsArrival, type FundingBalances } from '../../lib/funds-arrival';

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
// The shared Sheet draws through a portal, which a static server render
// leaves out: show its title, description and content in place.
jest.mock('@/components/njangi/Sheet', () => {
  const { createElement: h } = jest.requireActual<typeof import('react')>('react');
  type Node = import('react').ReactNode;
  type SheetProps = { open: boolean; title?: Node; description?: Node; children?: Node; footer?: Node };
  return {
    Sheet: ({ open, title, description, children, footer }: SheetProps) =>
      open ? h('div', { role: 'dialog' }, h('h2', null, title), description ? h('p', null, description) : null, children, footer) : null,
  };
});
jest.mock('qrcode.react', () => ({ QRCodeSVG: () => null }));
jest.mock('@/services/network-config', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/services/network-config'),
  getCurrentNetwork: () => 'mainnet',
}));

/** The amount a share or deposit asks for, in the coin's base units. */
type AmountDue = { symbol: 'USDC' | 'SUI'; baseUnits: bigint };
type FundsCover = (current: FundingBalances, amountDue: AmountDue) => boolean;

// Read off the module object: a named import of a missing export would be a
// compile error, not the assertion this test is meant to fail by.
const { fundsCover } = fundsArrivalModule as unknown as { fundsCover?: FundsCover };

// amountDue is new in NJA-5390; the cast lets this file compile on the commit
// that does not have the prop yet (it is then ignored and the wording fails).
type GuideProps = ReceiveFundsModalProps & { amountDue?: AmountDue };
const Modal = ReceiveFundsModal as unknown as ComponentType<GuideProps>;

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'ab'.repeat(32)}`;

const SHARE_25_USDC: AmountDue = { symbol: 'USDC', baseUnits: 25_000_000n };
const DEPOSIT_1_5_SUI: AmountDue = { symbol: 'SUI', baseUnits: 1_500_000_000n };

const balances = (usdc: bigint, sui: bigint = 0n): FundingBalances => ({ USDC: usdc, SUI: sui });

const savedFetch = (globalThis as { fetch?: unknown }).fetch;

beforeEach(() => {
  Object.defineProperty(globalThis, 'fetch', {
    value: jest.fn(() => Promise.reject(new Error('network is stubbed in tests'))),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', { value: savedFetch, configurable: true, writable: true });
});

// Never called in a static render; rejects rather than answering a balance.
const pollBalance = () => Promise.reject<FundingBalances>(new Error('balance read is stubbed in tests'));

function renderGuide(extra: Partial<GuideProps> = {}): string {
  return renderToStaticMarkup(
    createElement(Modal, {
      isOpen: true,
      onClose: () => undefined,
      walletAddress: WALLET,
      pollBalance,
      onArrived: () => undefined,
      ...extra,
    }),
  );
}

describe('fundsCover (NJA-5390)', () => {
  it('is a pure helper exported from src/lib/funds-arrival.ts', () => {
    expect(typeof fundsCover).toBe('function');
  });

  it('with 25 USDC due, a balance of 1 USDC is not funded and 25 USDC is', () => {
    expect(fundsCover?.(balances(1_000_000n), SHARE_25_USDC)).toBe(false);
    expect(fundsCover?.(balances(24_999_999n), SHARE_25_USDC)).toBe(false);
    expect(fundsCover?.(balances(25_000_000n), SHARE_25_USDC)).toBe(true);
    expect(fundsCover?.(balances(40_000_000n), SHARE_25_USDC)).toBe(true);
  });

  it('reads the coin that is due, not the other one', () => {
    expect(fundsCover?.(balances(0n, 100_000_000_000n), SHARE_25_USDC)).toBe(false);
    expect(fundsCover?.(balances(0n, 1_499_999_999n), DEPOSIT_1_5_SUI)).toBe(false);
    expect(fundsCover?.(balances(0n, 1_500_000_000n), DEPOSIT_1_5_SUI)).toBe(true);
  });

  it('compares the live balance with the amount, with no first read to rise over', () => {
    // The funds may have landed while the member was in the exchange app, or
    // before the page reloaded: the first poll after that must already say
    // funded, where the rise detection would only make it the new baseline.
    expect(fundsCover?.(balances(25_000_000n), SHARE_25_USDC)).toBe(true);
    expect(detectFundsArrival(balances(25_000_000n), balances(25_000_000n))).toBeNull();
  });
});

describe('ReceiveFundsModal amount due (NJA-5390)', () => {
  it('shows "Send at least 25 USDC" with amountDue 25 USDC', () => {
    const html = renderGuide({ coin: 'USDC', amountDue: SHARE_25_USDC });
    expect(html).toContain('Send at least 25 USDC');
  });

  it('shows a SUI amount in SUI decimals', () => {
    const html = renderGuide({ coin: 'SUI', amountDue: DEPOSIT_1_5_SUI });
    expect(html).toContain('Send at least 1.5 SUI');
  });

  it('shows no amount line without amountDue, and still watches for a transfer', () => {
    const html = renderGuide();
    expect(html).not.toContain('Send at least');
    expect(html).toContain('Watching for your transfer…');
  });
});

describe('rise detection without an amount due (unchanged)', () => {
  it('still reports any rise over the first read, as the dashboard needs', () => {
    expect(detectFundsArrival(balances(0n), balances(1_000_000n))).toEqual({
      symbol: 'USDC',
      received: 1_000_000n,
      label: '1 USDC',
    });
    expect(detectFundsArrival(balances(1_000_000n), balances(1_000_000n))).toBeNull();
  });
});
