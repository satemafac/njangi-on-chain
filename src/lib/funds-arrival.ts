// funds-arrival.ts — the Add funds watcher: did SUI or USDC land?
//
// The watcher polled one number, "USDC in whole units" (base units / 1e6),
// so SUI — which the guide sends Bitget users to withdraw instead — was
// never noticed, and a SUI balance read through it would have been off by
// 10^3. It now compares both supported coins in base units and reports the
// arrival in the coin's own decimals.
//
// A rise is not "funded" when a share or deposit is due: 1 USDC landing for
// a 25 USDC share is not enough. With an amount due, fundsCover compares the
// live balance of that coin with the amount, never with a first read, so
// funds that landed before the guide opened (or before a reload) count. A
// rise that does not cover it is only what landed. An amount due that is
// unknown is never read as no amount (fundsWatchFor).

import { formatCoinAmount, type SupportedCoinSymbol } from '@/lib/supported-coins';

/** Base units of each supported coin in the wallet. */
export type FundingBalances = Record<SupportedCoinSymbol, bigint>;

export interface FundsArrival {
  symbol: SupportedCoinSymbol;
  /** Base units received since the baseline. */
  received: bigint;
  /** e.g. "25 USDC" or "1.5 SUI". */
  label: string;
}

const DECIMALS: Record<SupportedCoinSymbol, number> = { USDC: 6, SUI: 9 };

/**
 * The first coin whose balance rose since `baseline` (USDC is checked first:
 * it is the funding path), or null when neither did. A fall — gas spent on
 * something else meanwhile — is not an arrival.
 */
export function detectFundsArrival(baseline: FundingBalances, current: FundingBalances): FundsArrival | null {
  for (const symbol of ['USDC', 'SUI'] as const) {
    const received = current[symbol] - baseline[symbol];
    if (received > 0n) {
      const label = formatCoinAmount(received, { symbol, decimals: DECIMALS[symbol] }) ?? `${received} ${symbol}`;
      return { symbol, received, label };
    }
  }
  return null;
}

/** What a share or deposit asks for: its coin, and the amount in that coin's base units. */
export type AmountDue = { symbol: SupportedCoinSymbol; baseUnits: bigint };

/** The payment an amount due is for. A security deposit is never called the share. */
export type AmountDuePurpose = 'share' | 'deposit';

/**
 * What the Add funds guide is told is due:
 * - an amount, with the payment it is for when the caller knows it;
 * - `{ status: 'unknown' }`: the amount was not read, or does not check out;
 * - `{ status: 'none' }`: nothing is asked for now.
 * Only no value at all (the dashboard) is the plain rise detection.
 */
export type GuideAmountDue =
  | (AmountDue & { purpose?: AmountDuePurpose })
  | { status: 'unknown' }
  | { status: 'none' };

const isSupportedSymbol = (value: unknown): value is SupportedCoinSymbol => value === 'USDC' || value === 'SUI';

const isAmountDuePurpose = (value: unknown): value is AmountDuePurpose => value === 'share' || value === 'deposit';

/**
 * The amount due in the coin's own decimals ("25 USDC", "1.5 SUI"), or null
 * when it is not an amount of SUI or USDC (a non-negative bigint): then it is
 * not shown, never shown as zero.
 */
export function amountDueLabel(amountDue: AmountDue): string | null {
  if (typeof amountDue !== 'object' || amountDue === null) return null;
  const { symbol, baseUnits }: { symbol: unknown; baseUnits: unknown } = amountDue;
  if (!isSupportedSymbol(symbol) || typeof baseUnits !== 'bigint') return null;
  return formatCoinAmount(baseUnits, { symbol, decimals: DECIMALS[symbol] });
}

/**
 * Whether the wallet holds at least `amountDue` of its coin. `current` is the
 * live balance, the total payments can spend (coins plus the address
 * balance, as readBalance reads it), compared with the amount and never with
 * an earlier read: funds that landed before the guide opened, in the
 * exchange app or before a reload, count. Only the coin due is read.
 * Throws rather than answer when the amount is not an amount of SUI or USDC,
 * or that coin's balance is not a non-negative bigint: a balance that was
 * not read is not a zero one.
 */
export function fundsCover(current: FundingBalances, amountDue: AmountDue): boolean {
  if (amountDueLabel(amountDue) === null) {
    throw new Error('The amount due is not an amount of SUI or USDC');
  }
  const held: unknown = current == null ? undefined : current[amountDue.symbol];
  if (typeof held !== 'bigint' || held < 0n) {
    throw new Error(`The wallet's ${amountDue.symbol} balance could not be read`);
  }
  return held >= amountDue.baseUnits;
}

/** How the guide reads a balance, from what it is told is due (fundsWatchFor). */
export type FundsWatch =
  /** No amountDue (the dashboard): a rise over the first read is the arrival. */
  | { kind: 'rise' }
  /** An amount due: enough only when the live balance covers it (fundsCover). */
  | { kind: 'amount'; due: AmountDue; purpose: AmountDuePurpose | null; label: string }
  /** The amount due is unknown: a rise is only what landed, never "funded" or "enough". */
  | { kind: 'unknown' }
  /** Nothing is due now: a rise is only what landed. */
  | { kind: 'none' };

/**
 * The watch for what the guide is told is due. Only `undefined`, no value at
 * all, is the dashboard's rise detection. Anything else that is not a
 * readable amount (an unknown status, null, an unsupported coin, an amount
 * that is not a non-negative bigint, a payment it does not know) is unknown,
 * never no amount: with no amount, any rise would read as funded.
 */
export function fundsWatchFor(amountDue: unknown): FundsWatch {
  if (amountDue === undefined) return { kind: 'rise' };
  if (typeof amountDue !== 'object' || amountDue === null) return { kind: 'unknown' };
  const given = amountDue as Record<string, unknown>;
  if ('status' in given) {
    const nothingDue = given.status === 'none' && !('symbol' in given) && !('baseUnits' in given);
    return nothingDue ? { kind: 'none' } : { kind: 'unknown' };
  }
  const { symbol, baseUnits, purpose } = given;
  if (!isSupportedSymbol(symbol) || typeof baseUnits !== 'bigint') return { kind: 'unknown' };
  if (purpose !== undefined && !isAmountDuePurpose(purpose)) return { kind: 'unknown' };
  const due: AmountDue = { symbol, baseUnits };
  const label = amountDueLabel(due);
  if (label === null) return { kind: 'unknown' };
  return { kind: 'amount', due, purpose: isAmountDuePurpose(purpose) ? purpose : null, label };
}

/** What one balance read means for the guide (fundsWatchStep). */
export type FundsWatchStep =
  /** No amountDue: a coin rose over this opening's first read, the arrival. */
  | { kind: 'arrived'; arrival: FundsArrival }
  /**
   * A coin rose, and nothing more is claimed: the amount due is unknown,
   * nothing is due, or the balance does not cover the amount yet (a small
   * test transfer, or the first part of the amount).
   */
  | { kind: 'received'; arrival: FundsArrival }
  /** The balance of the coin due covers the amount: enough to pay, nothing paid. */
  | { kind: 'covered' }
  /** It does not cover the amount, and nothing rose over the first read. */
  | { kind: 'short' }
  /** No amount to compare with, and nothing rose over the first read. */
  | { kind: 'waiting' };

/**
 * What the read `current` means for `watch`. `landed` is what rose since
 * this opening's first read (detectFundsArrival; null on the first read, or
 * when nothing rose), which the guide computes from its own baseline.
 * With an amount due, every read is compared with the amount (fundsCover),
 * the first one too, and one whose balance of the coin due does not read
 * throws. Only a read that covers the amount answers "covered"; one that
 * does not answers what landed ("received"), never "enough". Only the rise
 * watch (no amountDue) answers "arrived".
 */
export function fundsWatchStep(
  watch: FundsWatch,
  landed: FundsArrival | null,
  current: FundingBalances,
): FundsWatchStep {
  if (watch.kind === 'amount' && fundsCover(current, watch.due)) return { kind: 'covered' };
  if (landed === null) return watch.kind === 'amount' ? { kind: 'short' } : { kind: 'waiting' };
  return watch.kind === 'rise' ? { kind: 'arrived', arrival: landed } : { kind: 'received', arrival: landed };
}

/** The amount a read covered, and the payment it is for: enough to pay, nothing paid. */
export type CoveredAmount = AmountDue & { purpose: AmountDuePurpose | null };

/**
 * The guide's lines that follow its reads (the rise watch's "funded" line,
 * the dashboard's, is not one of them):
 * - `covered`: the amount the latest read covered, or null;
 * - `received`: what landed since the first read while the amount is not
 *   covered, unknown, or nothing is due, or null.
 */
export interface GuideLines {
  covered: CoveredAmount | null;
  received: FundsArrival | null;
}

export const NO_GUIDE_LINES: GuideLines = { covered: null, received: null };

/** Whether `shown` was read for the amount `due` (the same coin, amount and payment). */
export function sameCoveredAmount(shown: CoveredAmount | null, due: CoveredAmount): boolean {
  return (
    shown !== null && shown.symbol === due.symbol && shown.baseUnits === due.baseUnits && shown.purpose === due.purpose
  );
}

const sameArrival = (a: FundsArrival | null, b: FundsArrival | null): boolean =>
  a === b || (a !== null && b !== null && a.symbol === b.symbol && a.received === b.received);

/**
 * The guide's lines after one read: `step` for a read of the balance
 * (fundsWatchStep), null for a read that failed. Each line is only what the
 * latest read supports:
 * - "enough" (`covered`) only after a read that covers the amount due; a
 *   read that no longer covers it, or that failed, takes it away (a balance
 *   that was not read is not a zero one, and supports nothing);
 * - what landed (`received`) after a read that does not cover the amount,
 *   and never beside "enough". A failed read says nothing against it, so it
 *   stays.
 * Returns `previous` itself when nothing changed, so a steady balance does
 * not re-render the guide every read.
 */
export function guideLinesAfter(previous: GuideLines, watch: FundsWatch, step: FundsWatchStep | null): GuideLines {
  let next: GuideLines;
  if (step === null) {
    next = { covered: null, received: previous.received };
  } else if (step.kind === 'covered' && watch.kind === 'amount') {
    next = { covered: { ...watch.due, purpose: watch.purpose }, received: null };
  } else {
    next = { covered: null, received: step.kind === 'received' ? step.arrival : null };
  }
  const coveredSame =
    next.covered === null ? previous.covered === null : sameCoveredAmount(previous.covered, next.covered);
  return coveredSame && sameArrival(previous.received, next.received) ? previous : next;
}
