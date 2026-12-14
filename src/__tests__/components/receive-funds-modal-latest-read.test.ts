/**
 * The Add funds guide's lines follow its latest balance read.
 *
 * 1. A small test transfer gets a confirmation. The guide tells members to
 *    send a small test amount first and confirm it arrives. With an amount
 *    due, a rise that does not cover it showed nothing: it now shows what
 *    landed ("Received 2 USDC."), and never "enough" or "funded" until the
 *    balance of that coin covers the amount.
 * 2. "Enough" never outlives the read that supports it. Polling goes on once
 *    the amount is covered; a later read that no longer covers it, or that
 *    fails, takes the line away.
 *
 * Static checks (testEnvironment node, no DOM, so the polling effect does
 * not run here): each read is replayed through the pure helpers the effect
 * calls, in the effect's order (detectFundsArrival over the first read,
 * fundsWatchStep, guideLinesAfter; guideLinesAfter with null for a failed
 * read), and a source guard pins that order in the effect. Nothing reaches
 * the network. Synthetic values only.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  detectFundsArrival,
  fundsWatchFor,
  fundsWatchStep,
  guideLinesAfter,
  NO_GUIDE_LINES,
  type FundingBalances,
  type GuideLines,
} from '../../lib/funds-arrival';

const balances = (usdc: bigint, sui: bigint = 0n): FundingBalances => ({ USDC: usdc, SUI: sui });

const SHARE_25_USDC = { symbol: 'USDC' as const, baseUnits: 25_000_000n, purpose: 'share' as const };

type Read = FundingBalances | 'failed';

/** The guide's lines after each read of one opening, as the polling effect computes them. */
function replay(amountDue: unknown, reads: Read[]): GuideLines[] {
  const watch = fundsWatchFor(amountDue);
  let baseline: FundingBalances | null = null;
  let lines: GuideLines = NO_GUIDE_LINES;
  const after: GuideLines[] = [];
  for (const read of reads) {
    if (read === 'failed') {
      lines = guideLinesAfter(lines, watch, null);
    } else {
      const landed = baseline === null ? null : detectFundsArrival(baseline, read);
      const step = fundsWatchStep(watch, landed, read);
      if (baseline === null) baseline = read;
      lines = guideLinesAfter(lines, watch, step);
    }
    after.push(lines);
  }
  return after;
}

describe('a small transfer below the amount due', () => {
  it('shows what landed, and never "enough" until the balance covers the amount', () => {
    const [first, test, rest] = replay(SHARE_25_USDC, [balances(0n), balances(2_000_000n), balances(25_000_000n)]);
    expect(first).toEqual({ covered: null, received: null });
    expect(test.covered).toBeNull();
    expect(test.received).toEqual({ symbol: 'USDC', received: 2_000_000n, label: '2 USDC' });
    expect(rest.covered).toEqual({ symbol: 'USDC', baseUnits: 25_000_000n, purpose: 'share' });
    expect(rest.received).toBeNull();
  });

  it('counts what landed since the first read, not the balance held before', () => {
    const [, test] = replay(SHARE_25_USDC, [balances(10_000_000n), balances(12_000_000n)]);
    expect(test).toEqual({ covered: null, received: { symbol: 'USDC', received: 2_000_000n, label: '2 USDC' } });
  });

  it('says enough on the first read when funds landed before the guide opened', () => {
    const [first] = replay(SHARE_25_USDC, [balances(25_000_000n)]);
    expect(first.covered).not.toBeNull();
  });
});

describe('"enough" follows the latest read', () => {
  it('goes when a later read fails', () => {
    const lines = replay(SHARE_25_USDC, [balances(0n), balances(25_000_000n), 'failed']);
    expect(lines[1].covered).not.toBeNull();
    expect(lines[2].covered).toBeNull();
  });

  it('goes when a later read no longer covers the amount, and comes back when one does', () => {
    const lines = replay(SHARE_25_USDC, [balances(0n), balances(25_000_000n), balances(20_000_000n), balances(25_000_000n)]);
    expect(lines[1].covered).not.toBeNull();
    expect(lines[2].covered).toBeNull();
    expect(lines[2].received).toEqual({ symbol: 'USDC', received: 20_000_000n, label: '20 USDC' });
    expect(lines[3].covered).not.toBeNull();
  });

  it('a failed read is not a zero balance: it adds no line, and keeps what landed', () => {
    const lines = replay(SHARE_25_USDC, ['failed', balances(0n), balances(2_000_000n), 'failed']);
    expect(lines[0]).toEqual({ covered: null, received: null });
    expect(lines[3]).toEqual({ covered: null, received: { symbol: 'USDC', received: 2_000_000n, label: '2 USDC' } });
  });

  it('a balance of the coin due that does not read throws, and the effect treats it as a failed read', () => {
    const unread = { SUI: 0n } as unknown as FundingBalances;
    expect(() => replay(SHARE_25_USDC, [unread])).toThrow();
  });

  it('is computed for the amount it was read for', () => {
    const [deposit] = replay({ symbol: 'USDC', baseUnits: 10_000_000n, purpose: 'deposit' }, [balances(10_000_000n)]);
    expect(deposit.covered).toEqual({ symbol: 'USDC', baseUnits: 10_000_000n, purpose: 'deposit' });
  });

  it('keeps the same lines object while the balance holds steady, so the guide does not re-render', () => {
    const lines = replay(SHARE_25_USDC, [balances(0n), balances(25_000_000n), balances(25_000_000n), balances(25_000_000n)]);
    expect(lines[2]).toBe(lines[1]);
    expect(lines[3]).toBe(lines[1]);
  });
});

describe('the polling effect runs that sequence', () => {
  const modal = readFileSync(join(process.cwd(), 'src/components/ReceiveFundsModal.tsx'), 'utf8');
  const start = modal.indexOf('const tick = async () => {');
  const effect = modal.slice(start, modal.indexOf('}, [isOpen, pollBalance, onArrived]);', start));

  it('compares with the first read, then with the amount, then sets the lines', () => {
    expect(start).toBeGreaterThan(-1);
    const order = [
      'const landed = baseline === null ? null : detectFundsArrival(baseline, balances);',
      'const step = fundsWatchStep(watch, landed, balances);',
      'if (baseline === null) baselineRef.current = balances;',
      'setLines((previous) => guideLinesAfter(previous, watch, step));',
    ].map((line) => effect.indexOf(line));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('takes "enough" away when a read fails', () => {
    const failed = effect.slice(effect.indexOf('} catch {'));
    expect(failed).toContain('guideLinesAfter(previous, guideWatchFor(amountDueRef.current), null)');
  });

  it('never shows what landed beside "enough", and never as "funded"', () => {
    expect(modal).toContain("const receivedShown = watch.kind !== 'rise' && !coveredShown ? lines.received : null;");
    expect(modal).toContain("const arrivalShown = watch.kind === 'rise' ? arrival : null;");
  });
});
