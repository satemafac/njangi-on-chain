/**
 * NJA-5390 (review): besides no amount at all (the dashboard, which keeps
 * the rise detection), the Add funds guide can be told an amount, that the
 * amount due is unknown, or that nothing is due. An unknown amount, or one
 * that does not validate, never falls back to the rise detection ("Received
 * X — you’re funded!"), and a covered security deposit is never announced as
 * a covered share. The guide only reads balances: covered means enough to
 * pay, never paid.
 *
 * Static server render (testEnvironment node, no DOM): effects do not run,
 * so the watcher's decisions are checked through the pure helpers it calls
 * on every read (fundsWatchFor and fundsWatchStep in
 * src/lib/funds-arrival.ts). The network is stubbed: fetch rejects, the
 * app's Sui network is mainnet, and the balance getter rejects. Synthetic
 * values only.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ReceiveFundsModal,
  fundsCoveredMessage,
  type ReceiveFundsModalProps,
} from '../../components/ReceiveFundsModal';
import {
  detectFundsArrival,
  fundsCover,
  fundsWatchFor,
  fundsWatchStep,
  type AmountDue,
  type FundingBalances,
} from '../../lib/funds-arrival';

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

// Synthetic address: 0x followed by 64 hex digits, not a real wallet.
const WALLET = `0x${'cd'.repeat(32)}`;

const SHARE_25_USDC: AmountDue = { symbol: 'USDC', baseUnits: 25_000_000n };
const ONE_USDC_LANDED = { symbol: 'USDC', received: 1_000_000n, label: '1 USDC' };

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

function renderGuide(extra: Partial<ReceiveFundsModalProps>): string {
  return renderToStaticMarkup(
    createElement(ReceiveFundsModal, {
      isOpen: true,
      onClose: () => undefined,
      walletAddress: WALLET,
      pollBalance,
      onArrived: () => undefined,
      onCovered: () => undefined,
      ...extra,
    }),
  );
}

describe('fundsWatchFor', () => {
  it('is the rise detection only when no amount is given at all', () => {
    expect(fundsWatchFor(undefined)).toEqual({ kind: 'rise' });
  });

  it('keeps an unknown or malformed amount unknown, never no amount', () => {
    expect(fundsWatchFor({ status: 'unknown' })).toEqual({ kind: 'unknown' });
    expect(fundsWatchFor(null)).toEqual({ kind: 'unknown' });
    expect(fundsWatchFor({ symbol: 'USDT', baseUnits: 1n })).toEqual({ kind: 'unknown' });
    expect(fundsWatchFor({ symbol: 'USDC', baseUnits: -1n })).toEqual({ kind: 'unknown' });
    expect(fundsWatchFor({ symbol: 'USDC', baseUnits: 25 })).toEqual({ kind: 'unknown' });
    expect(fundsWatchFor({ ...SHARE_25_USDC, purpose: 'tip' })).toEqual({ kind: 'unknown' });
    expect(fundsWatchFor({ status: 'none', ...SHARE_25_USDC })).toEqual({ kind: 'unknown' });
  });

  it('reads nothing due as nothing due', () => {
    expect(fundsWatchFor({ status: 'none' })).toEqual({ kind: 'none' });
  });

  it('reads an amount with the payment it is for', () => {
    expect(fundsWatchFor({ ...SHARE_25_USDC, purpose: 'deposit' })).toEqual({
      kind: 'amount',
      due: SHARE_25_USDC,
      purpose: 'deposit',
      label: '25 USDC',
    });
    expect(fundsWatchFor(SHARE_25_USDC)).toEqual({ kind: 'amount', due: SHARE_25_USDC, purpose: null, label: '25 USDC' });
  });
});

describe('fundsWatchStep', () => {
  // What rose over the first read, as the guide computes it (detectFundsArrival).
  const landedSince = (baseline: FundingBalances | null, current: FundingBalances) =>
    baseline === null ? null : detectFundsArrival(baseline, current);

  it('with an unknown amount, a rise is only received: never arrived, never covered', () => {
    const watch = fundsWatchFor({ status: 'unknown' });
    expect(fundsWatchStep(watch, landedSince(null, balances(0n)), balances(0n))).toEqual({ kind: 'waiting' });
    expect(fundsWatchStep(watch, landedSince(balances(0n), balances(0n)), balances(0n))).toEqual({ kind: 'waiting' });
    expect(fundsWatchStep(watch, landedSince(balances(0n), balances(1_000_000n)), balances(1_000_000n))).toEqual({
      kind: 'received',
      arrival: ONE_USDC_LANDED,
    });
    expect(fundsWatchStep(watch, landedSince(balances(0n), balances(100_000_000n)), balances(100_000_000n)).kind).toBe(
      'received',
    );
  });

  it('with nothing due, a rise is only received', () => {
    const watch = fundsWatchFor({ status: 'none' });
    expect(fundsWatchStep(watch, landedSince(balances(0n), balances(1_000_000n)), balances(1_000_000n))).toEqual({
      kind: 'received',
      arrival: ONE_USDC_LANDED,
    });
  });

  it('with an amount due, compares every read with the amount, the first one too', () => {
    const watch = fundsWatchFor({ ...SHARE_25_USDC, purpose: 'share' });
    expect(fundsWatchStep(watch, null, balances(1_000_000n))).toEqual({ kind: 'short' });
    expect(fundsWatchStep(watch, null, balances(25_000_000n))).toEqual({ kind: 'covered' });
    expect(fundsWatchStep(watch, landedSince(balances(25_000_000n), balances(25_000_000n)), balances(25_000_000n))).toEqual(
      { kind: 'covered' },
    );
  });

  it('with an amount due, a rise that does not cover it is only what landed, never covered', () => {
    const watch = fundsWatchFor({ ...SHARE_25_USDC, purpose: 'share' });
    expect(fundsWatchStep(watch, landedSince(balances(0n), balances(1_000_000n)), balances(1_000_000n))).toEqual({
      kind: 'received',
      arrival: ONE_USDC_LANDED,
    });
  });

  it('throws, rather than answer, when the balance of the coin due does not read', () => {
    const unread = { SUI: 0n } as unknown as FundingBalances;
    expect(() => fundsWatchStep(fundsWatchFor(SHARE_25_USDC), null, unread)).toThrow();
    expect(() => fundsCover(unread, SHARE_25_USDC)).toThrow();
    expect(() => fundsCover(balances(-1n), SHARE_25_USDC)).toThrow();
  });

  it('keeps the rise detection without an amount due', () => {
    const watch = fundsWatchFor(undefined);
    expect(fundsWatchStep(watch, landedSince(null, balances(0n)), balances(0n))).toEqual({ kind: 'waiting' });
    expect(fundsWatchStep(watch, landedSince(balances(0n), balances(1_000_000n)), balances(1_000_000n))).toEqual({
      kind: 'arrived',
      arrival: ONE_USDC_LANDED,
    });
  });
});

describe('the covered line', () => {
  it('names a security deposit as the deposit, never as the share', () => {
    const line = fundsCoveredMessage('10 USDC', 'deposit');
    expect(line).toContain('enough to pay your security deposit');
    expect(line).not.toMatch(/share/i);
  });

  it('says enough to pay the share, not that it is paid, and that Pay checks again', () => {
    const line = fundsCoveredMessage('25 USDC', 'share');
    expect(line).toContain('enough to pay your share');
    expect(line).toContain('at least 25 USDC');
    expect(line).toContain('Nothing has been paid yet');
    expect(line).toContain('Pay checks your balance again');
    expect(line).not.toMatch(/funded|you(’|')ve paid|you paid/i);
  });

  it('names no payment it was not told', () => {
    const line = fundsCoveredMessage('25 USDC', null);
    expect(line).toContain('enough to pay the amount due');
    expect(line).not.toMatch(/share|deposit/i);
  });
});

describe('ReceiveFundsModal: what is due, by the address', () => {
  it('shows no amount, never "funded", and says the amount due could not be checked', () => {
    const html = renderGuide({ coin: 'USDC', amountDue: { status: 'unknown' } });
    expect(html).not.toContain('Send at least');
    expect(html).toContain('check the amount due');
    expect(html).not.toContain('funded');
    expect(html).not.toContain('You have enough');
    expect(html).toContain('Watching for your transfer…');
  });

  it('treats an amount that does not validate as unknown, never as no amount', () => {
    const html = renderGuide({ coin: 'USDC', amountDue: { symbol: 'USDC', baseUnits: -1n } });
    expect(html).not.toContain('Send at least');
    expect(html).toContain('check the amount due');
  });

  it('shows no amount and no unknown line when nothing is due', () => {
    const html = renderGuide({ coin: 'USDC', amountDue: { status: 'none' } });
    expect(html).not.toContain('Send at least');
    expect(html).not.toContain('check the amount due');
  });

  it('shows a security deposit by the address', () => {
    const html = renderGuide({ coin: 'USDC', amountDue: { symbol: 'USDC', baseUnits: 10_000_000n, purpose: 'deposit' } });
    expect(html).toContain('Send at least 10 USDC');
  });
});
