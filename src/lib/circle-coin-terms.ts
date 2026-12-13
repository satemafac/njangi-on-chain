// circle-coin-terms.ts — a circle's pinned coin and amounts (package v11),
// as the manage and contribute pages show them.
//
// From v11 every circle pins its coin, decimals and amounts on chain
// (CircleAssetPolicy). Those are the amounts members actually pay, so the
// pages show them in that coin ("0.1 USDC") instead of converting a USD
// figure to SUI at today's price, which for a USDC circle quoted a coin its
// members never pay (and "0.000 SUI" once v11 stored no SUI amounts for it).
// A pinned circle's coin cannot be switched, so the SUI/USDC switch is not
// offered for it.

import { useCallback, useEffect, useState } from 'react';
import type { NetworkType } from '@/config/public-env';
import { formatCoinAmount, resolveSupportedCoin } from '@/lib/supported-coins';
import { readCircleAssetPolicy, type V11CircleAssetPolicy } from '@/lib/v11-circle-tx';

type PinnedSettlement = V11CircleAssetPolicy['settlement'];

export type CircleCoinTerms =
  | { status: 'loading' }
  /** Pinned terms. `symbol` and the labels are null for a coin the app does not support. */
  | {
      status: 'pinned';
      coinType: string;
      symbol: string | null;
      contributionLabel: string | null;
      depositLabel: string | null;
      /**
       * The pinned amounts in the coin's base units and the pinned decimals,
       * exactly as read, for exact comparisons (the circle page checks the
       * circle's recorded dollar amount against them); never from a label.
       */
      contributionAmount: PinnedSettlement['contributionAmount'];
      securityDeposit: PinnedSettlement['securityDeposit'];
      decimals: PinnedSettlement['decimals'];
    }
  /** No pinned terms: a circle that predates v11 and was never converted. */
  | { status: 'unpinned' }
  /** The policy could not be read. Never treated as "unpinned". */
  | { status: 'unknown' };

/**
 * The coin the Add funds guide names for a circle, or undefined to name both
 * coins.
 * - Pinned terms decide (USDC or SUI).
 * - A pinned coin the app does not support names neither.
 * - A circle that predates v11 settles in its SUI/USDC mode (`autoSwapEnabled`,
 *   as circle-settlement.ts resolves it). Pass null while the circle is unread.
 * - Terms still loading, or unreadable, name both: an unread policy is not a coin.
 */
export function addFundsGuideCoin(
  terms: CircleCoinTerms,
  circleSettlesInSui: boolean | null,
): 'USDC' | 'SUI' | undefined {
  if (terms.status === 'pinned') {
    return terms.symbol === 'USDC' || terms.symbol === 'SUI' ? terms.symbol : undefined;
  }
  if (terms.status === 'unpinned' && circleSettlesInSui !== null) {
    return circleSettlesInSui ? 'SUI' : 'USDC';
  }
  return undefined;
}

export function describeCircleCoinTerms(
  policy: V11CircleAssetPolicy | null,
  network: NetworkType,
): CircleCoinTerms {
  if (!policy) return { status: 'unpinned' };
  const terms = policy.settlement;
  const coin = resolveSupportedCoin(terms.coinType, network);
  return {
    status: 'pinned',
    coinType: terms.coinType,
    symbol: coin?.symbol ?? null,
    contributionLabel: coin ? formatCoinAmount(terms.contributionAmount, coin) : null,
    depositLabel: coin ? formatCoinAmount(terms.securityDeposit, coin) : null,
    contributionAmount: terms.contributionAmount,
    securityDeposit: terms.securityDeposit,
    decimals: terms.decimals,
  };
}

type PolicyClient = Parameters<typeof readCircleAssetPolicy>[0];

/**
 * Reads the circle's pinned terms once per circle. `reload` reads again; a
 * failed read is `unknown`, never `unpinned`.
 */
export function useCircleCoinTerms(
  circleId: string | null | undefined,
  network: NetworkType,
  getClient: () => PolicyClient,
): { terms: CircleCoinTerms; reload: () => void } {
  const [terms, setTerms] = useState<CircleCoinTerms>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!circleId) return undefined;
    let cancelled = false;
    setTerms({ status: 'loading' });
    readCircleAssetPolicy(getClient(), circleId)
      .then((policy) => {
        if (!cancelled) setTerms(describeCircleCoinTerms(policy, network));
      })
      .catch((error) => {
        console.warn('[circle-coin-terms] could not read the circle asset policy', { circleId, error });
        if (!cancelled) setTerms({ status: 'unknown' });
      });
    return () => {
      cancelled = true;
    };
    // getClient is a factory; reading again is driven by circleId, network and reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circleId, network, attempt]);

  return { terms, reload };
}
