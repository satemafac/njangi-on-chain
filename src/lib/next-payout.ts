// next-payout.ts — what a circle's "Next payout" line says, from chain state.
//
// Every page used to print the circle object's `next_payout_time` there. The
// escrow-round model never advances that field: rounds are opened, paid and
// collected through each round's own escrow, so active testnet circles read
// "Next payout Oct 19, 2026" seven weeks after that date had passed. The
// field says nothing about when anyone is paid.
//
// What the chain does say is the state of the circle's current round: open
// and waiting on shares, full and waiting to be collected, paid out, or
// closed without a payout. This module reads that round (readCurrentRound)
// and turns it, with the circle's own lifecycle, into one line and one plain
// sentence (nextPayoutView). Every page that shows "Next payout" uses it.
//
// Rules:
//  - Never a date in the past. The only date shown is an open round's due
//    date, and only while it is still ahead on the CHAIN clock (chain-clock.ts);
//    an unreadable clock shows no date.
//  - A failed read is "couldn't read", never a round, a date or "none".
//  - Round numbers are circle-wide (round-number.ts), never `cycle_no`,
//    which counts laps.

import type { SuiClient } from '@mysten/sui/client';
import type { NetworkType } from '../services/whatsapp-registry-service';
import { findCurrentCycleEscrow, readCycleEscrowState } from './cycle-escrow-discovery';
import { claimWindowClosed } from './cycle-escrow-collect';
import { readChainClockMs } from './chain-clock';
import { roundNumber } from './round-number';

/** The facts about a circle's current round the "Next payout" line needs. */
export interface CurrentRoundFacts {
  /** Circle-wide round number (round-number.ts); null when it cannot be placed. */
  roundNumber: number | null;
  contributorsSoFar: number;
  requiredContributors: number;
  finalized: boolean;
  claimed: boolean;
  refunded: boolean;
  /** The round's due date (`snapshot.due_at_ms`); 0 when it carries none. */
  dueAtMs: number;
  /** When the collect window closes; 0 until the round is finalized. */
  claimExpiresAtMs: number;
}

export type CurrentRoundReading =
  /** No round has been opened on this circle. */
  | { status: 'none' }
  /** The round could not be read. Nothing may be inferred. */
  | { status: 'unknown' }
  /** The current round, and the chain clock read with it (null if unread). */
  | { status: 'round'; round: CurrentRoundFacts; chainNowMs: number | null };

/**
 * The circle's current round, read: its escrow (findCurrentCycleEscrow, the
 * same discovery the round panel uses), that escrow's state, and the chain
 * clock. Never throws: every failure is `unknown`.
 */
/**
 * Runs one attempt of a read and may run it again: a read limiter's `run`
 * (circle-reading-limiter.ts) waits out a rate limit or a failure in transit
 * before the read counts as failed. The default runs it once.
 */
export type ReadAttempts = <T>(read: () => Promise<T>) => Promise<T>;

const readOnce: ReadAttempts = (read) => read();

export async function readCurrentRound(
  network: NetworkType,
  circleId: string,
  client: SuiClient,
  attempts: ReadAttempts = readOnce,
): Promise<CurrentRoundReading> {
  try {
    return await attempts(async (): Promise<CurrentRoundReading> => {
      const [escrow, chainNowMs] = await Promise.all([
        findCurrentCycleEscrow(network, circleId, { client }),
        readChainClockMs(client),
      ]);
      if (!escrow) return { status: 'none' };
      const state = await readCycleEscrowState(escrow.escrowId, network, client);
      // Read, and not this app's escrow: by construction this cannot happen
      // for an id discovery returned, so it is no answer either.
      if (!state) return { status: 'unknown' };
      return {
        status: 'round',
        round: {
          roundNumber: roundNumber(state),
          contributorsSoFar: state.contributorsSoFar,
          requiredContributors: state.requiredContributors,
          finalized: state.finalized,
          claimed: state.claimed,
          refunded: state.refunded,
          dueAtMs: state.dueAtMs,
          claimExpiresAtMs: state.claimExpiresAtMs,
        },
        chainNowMs,
      };
    });
  } catch (err) {
    console.warn('[next-payout] could not read the current round', { circleId, err });
    return { status: 'unknown' };
  }
}

export interface NextPayoutInput {
  /** The circle's `is_active`; null when it could not be read. */
  isActive: boolean | null;
  /** The circle's `paused_after_cycle`; null when it could not be read. */
  pausedAfterCycle: boolean | null;
  /** circleStartedFromFields on the same circle read. */
  started: 'never-started' | 'started' | 'unknown';
  /** The current round as read, or 'loading' while that read is in flight. */
  round: CurrentRoundReading | 'loading';
}

export interface NextPayoutView {
  /** The short line a card shows under "Next payout". Never a past date. */
  headline: string;
  /** One plain sentence explaining it, or null. */
  detail: string | null;
}

/** A due date as the pages print dates: "Dec 12, 2026", in UTC. */
export function formatPayoutDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

const REFRESH = 'Refresh to try again.';

/** What "Next payout" says for a circle, from its lifecycle and current round. */
export function nextPayoutView(input: NextPayoutInput): NextPayoutView {
  const { isActive, pausedAfterCycle, started, round } = input;

  if (isActive === null) {
    return { headline: "Couldn't read this circle's status", detail: REFRESH };
  }
  if (!isActive) {
    return started === 'never-started'
      ? {
          headline: 'Not started yet',
          detail: 'The first round opens after the circle admin activates the circle.',
        }
      : { headline: 'No payout scheduled', detail: "This circle isn't running." };
  }
  // The last member of a lap collected: nothing is due until the next lap.
  if (pausedAfterCycle === true) {
    return {
      headline: 'Everyone has been paid once',
      detail: 'The next round opens after the circle admin resumes the cycle.',
    };
  }

  if (round === 'loading') return { headline: 'Checking the current round…', detail: null };
  if (round.status === 'unknown') return { headline: "Couldn't read the current round", detail: REFRESH };
  if (round.status === 'none') {
    return { headline: 'No round open yet', detail: 'The circle admin opens the next round.' };
  }

  const facts = round.round;
  const name = facts.roundNumber !== null ? `Round ${facts.roundNumber}` : 'This round';

  if (facts.refunded) {
    return {
      headline: `${name} closed without a payout`,
      detail: 'Its payments go back to the members who paid in. The circle admin can open the round again.',
    };
  }
  if (facts.claimed) {
    return {
      headline: 'Next round not open yet',
      detail: `${name} was paid out. The circle admin opens the next round.`,
    };
  }
  if (facts.finalized) {
    const closed = claimWindowClosed(facts, round.chainNowMs);
    if (closed === true) {
      return {
        headline: `${name} payout wasn't collected in time`,
        detail: 'Its pot can go back to the members who paid in.',
      };
    }
    // An unreadable clock cannot say whether the window is still open.
    return closed === false
      ? { headline: `${name} payout is ready to collect`, detail: 'Everyone has paid.' }
      : { headline: `${name}: everyone has paid`, detail: null };
  }

  const progress =
    facts.requiredContributors > 0
      ? `${name} open: ${Math.min(facts.contributorsSoFar, facts.requiredContributors)} of ${facts.requiredContributors} paid`
      : `${name} is open`;
  const dueAhead =
    facts.dueAtMs > 0 && round.chainNowMs !== null && facts.dueAtMs > round.chainNowMs
      ? ` Shares are due ${formatPayoutDate(facts.dueAtMs)}.`
      : '';
  return { headline: progress, detail: `Paid out once everyone has paid.${dueAhead}` };
}
