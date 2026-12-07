// circle-card-amounts.ts — what the dashboard's circle cards show for a
// circle's contribution and security deposit: the same as the circle page
// (circle-amount-display.ts).
//
// A circle pinned on chain (v11) is shown in its own coin ("0.1 USDC"), with
// its recorded dollar amount beside it only when the two agree
// ("$0.10 (0.1 USDC)"). A circle from before v11 pins no coin, so it shows
// its own recorded amount in its currency, or "Unknown" when that was not
// read. Nothing is converted at today's SUI price, labelled SUI when it is
// not, or shown as 0 when it was not read.

import type { NetworkType } from '@/config/public-env';
import { UNSUPPORTED_COIN_LABEL } from '@/lib/supported-coins';
import { readCircleAssetPolicy } from '@/lib/v11-circle-tx';
import {
  parseRecordedCurrency,
  parseRecordedInteger,
  pinnedAmountText,
  type RecordedCircleAmounts,
} from './circle-amount-display';
import { describeCircleCoinTerms, type CircleCoinTerms } from './circle-coin-terms';

/**
 * A circle's recorded amounts as JSON-safe digit strings. The dashboard
 * caches its circles in localStorage, and JSON has no bigint.
 */
export interface StoredCircleAmounts {
  currencyType: string | null;
  contributionCents: string | null;
  depositCents: string | null;
}

export function storeCircleAmounts(recorded: RecordedCircleAmounts): StoredCircleAmounts {
  return {
    currencyType: recorded.currencyType,
    contributionCents: recorded.contributionCents === null ? null : recorded.contributionCents.toString(),
    depositCents: recorded.depositCents === null ? null : recorded.depositCents.toString(),
  };
}

/**
 * Back from the stored form. Anything missing or malformed (a circle cached
 * before these were stored, say) reads as not recorded, never as 0 or USD.
 */
export function readStoredCircleAmounts(stored: unknown): RecordedCircleAmounts {
  const record =
    stored !== null && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  return {
    currencyType: parseRecordedCurrency(record.currencyType),
    contributionCents: parseRecordedInteger(record.contributionCents),
    depositCents: parseRecordedInteger(record.depositCents),
  };
}

export type CircleAmountView =
  | { kind: 'loading' }
  /** The circle's coin terms could not be read: say so and offer to read again. */
  | { kind: 'unreadable' }
  | { kind: 'text'; text: string };

/**
 * What a card shows for one amount, from the circle's coin terms (undefined
 * until they are read) and its recorded amounts. `formatRecorded` prints a
 * recorded amount in its own currency, as the dashboard prints one.
 */
export function circleAmountView(
  terms: CircleCoinTerms | undefined,
  which: 'contribution' | 'deposit',
  recorded: RecordedCircleAmounts,
  formatRecorded: (amount: number, currencyType: string) => string,
): CircleAmountView {
  if (terms === undefined || terms.status === 'loading') return { kind: 'loading' };
  if (terms.status === 'unknown') return { kind: 'unreadable' };
  if (terms.status === 'unpinned') {
    const cents = which === 'contribution' ? recorded.contributionCents : recorded.depositCents;
    return {
      kind: 'text',
      text:
        cents !== null && recorded.currencyType !== null
          ? formatRecorded(Number(cents) / 100, recorded.currencyType)
          : 'Unknown',
    };
  }
  return { kind: 'text', text: pinnedAmountText(terms, which, recorded) ?? UNSUPPORTED_COIN_LABEL };
}

type PolicyClient = Parameters<typeof readCircleAssetPolicy>[0];

/**
 * Reads one circle's pinned coin terms. Never throws: a failed read is
 * `unknown`, never `unpinned`.
 */
export async function readCircleCoinTerms(
  client: PolicyClient,
  circleId: string,
  network: NetworkType,
): Promise<CircleCoinTerms> {
  try {
    return describeCircleCoinTerms(await readCircleAssetPolicy(client, circleId), network);
  } catch (error) {
    console.warn('[circle-card-amounts] could not read the circle asset policy', { circleId, error });
    return { status: 'unknown' };
  }
}
