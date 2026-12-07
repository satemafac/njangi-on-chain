// circle-amount-display.ts — what the circle page shows for a circle's
// contribution and security deposit (NJA-5055).
//
// A circle pinned on chain (v11) is shown in its own coin, from its pinned
// coin terms, as the contribute page shows it: "0.1 USDC", "0.05 SUI". A
// dollar figure is added beside it ("$0.10 (0.1 USDC)") only when it is the
// circle's own recorded amount and agrees with the coin amount: the pinned
// coin is a USD stablecoin, the circle's currency is USD, and the recorded
// cents equal the coin amount exactly. In every other case (a SUI circle, a
// local currency, a mismatch, a record that was not found or does not parse)
// the coin amount is shown alone. Nothing that was not read is shown as 0,
// "$0.00", a default price or a conversion.
//
// Pure functions, no network: the page reads the terms and the records and
// renders what these return.

import type { CircleCoinTerms } from './circle-coin-terms';

/**
 * A non-negative integer as read (a u64 digit string, a bigint or a safe
 * integer), or null when it is missing or malformed: never 0.
 */
export function parseRecordedInteger(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value >= 0n ? value : null;
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  return null;
}

/**
 * The first source that holds a field decides. A source that holds it
 * malformed leaves the field unknown: it does not fall through to the next.
 */
export function firstRecorded(...sources: unknown[]): unknown {
  return sources.find((value) => value !== undefined && value !== null);
}

/** A currency code as read; null when not found or not a code (never 'USD' by default). */
export function parseRecordedCurrency(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** The circle's recorded amounts (cents) and currency as read; null when not found or malformed. */
export interface RecordedCircleAmounts {
  currencyType: string | null;
  contributionCents: bigint | null;
  depositCents: bigint | null;
}

/**
 * The circle's recorded amounts and currency, from its CircleConfig first,
 * then its creation record (the CircleCreated event for the currency, the
 * creation transaction's inputs for the amounts), as the page reads them.
 */
export function recordedCircleAmounts(sources: {
  config?: Record<string, unknown> | null;
  creationEvent?: { currency_type?: unknown } | null;
  transactionInput?: Record<string, unknown> | null;
}): RecordedCircleAmounts {
  const { config, creationEvent, transactionInput } = sources;
  return {
    currencyType: parseRecordedCurrency(firstRecorded(config?.currency_type, creationEvent?.currency_type)),
    contributionCents: parseRecordedInteger(
      firstRecorded(
        config?.contribution_amount_local,
        config?.contribution_amount_usd,
        transactionInput?.contribution_amount_local,
      ),
    ),
    depositCents: parseRecordedInteger(
      firstRecorded(
        config?.security_deposit_local,
        config?.security_deposit_usd,
        transactionInput?.security_deposit_local,
      ),
    ),
  };
}

const USD_STABLECOIN_SYMBOLS = new Set(['USDC', 'USDT']);

/**
 * The recorded cents to show as a dollar figure beside a pinned coin amount,
 * or null for the coin amount alone: only when the pinned coin is a USD
 * stablecoin, the circle's currency is USD and the recorded cents equal the
 * coin amount exactly (cents * 10^decimals === base units * 100, in bigints).
 * A value that was not read or does not parse never agrees.
 */
export function agreeingUsdCents(
  symbol: string | null,
  currencyType: string | null,
  cents: bigint | null,
  baseUnits: unknown,
  decimals: unknown,
): bigint | null {
  if (symbol === null || !USD_STABLECOIN_SYMBOLS.has(symbol.toUpperCase())) return null;
  if (currencyType === null || currencyType.toUpperCase() !== 'USD') return null;
  const amount = parseRecordedInteger(baseUnits);
  const places = parseRecordedInteger(decimals);
  if (cents === null || amount === null || places === null || places > 36n) return null;
  return cents * 10n ** places === amount * 100n ? cents : null;
}

/** A dollar amount as the circle page prints one: "$0.10". */
export function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
}

type PinnedCoinTerms = Extract<CircleCoinTerms, { status: 'pinned' }>;

/**
 * What a pinned circle's contribution or deposit card shows: the coin amount
 * ("0.1 USDC"), with the circle's recorded dollar amount before it only when
 * agreeingUsdCents allows ("$0.10 (0.1 USDC)"). Null when the coin is one the
 * app does not support (no label): the page says so instead.
 */
export function pinnedAmountText(
  terms: PinnedCoinTerms,
  which: 'contribution' | 'deposit',
  recorded: RecordedCircleAmounts | null,
): string | null {
  const label = which === 'contribution' ? terms.contributionLabel : terms.depositLabel;
  if (label === null) return null;
  const dollarCents = agreeingUsdCents(
    terms.symbol,
    recorded?.currencyType ?? null,
    (which === 'contribution' ? recorded?.contributionCents : recorded?.depositCents) ?? null,
    which === 'contribution' ? terms.contributionAmount : terms.securityDeposit,
    terms.decimals,
  );
  return dollarCents === null ? label : `${formatUsd(Number(dollarCents) / 100)} (${label})`;
}
