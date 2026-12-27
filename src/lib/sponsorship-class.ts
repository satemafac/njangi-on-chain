// sponsorship-class.ts — which sponsorship rule a transaction falls under,
// read from the Move calls it actually makes.
//
// Two rules (founder's decision: testnet 2026-12-08, mainnet 2026-12-27):
//   - MONEY BACK: money coming back to a member. Collecting a payout, a
//     round's shares going back to the members who paid them, and a
//     security deposit going back to its member, including the stop, the
//     votes and the recovery that release deposits. Also a shared goal's
//     payout and refunds, and the cancel that opens them. The sponsor
//     covers these in EVERY circle, whatever the organizer's plan, so a
//     member funded only with USDC can always get their money out.
//   - PREMIUM BENEFIT: everything else (deposits, shares, round opens,
//     removing a member, the stand-alone advance). Covered only when the
//     circle's admin holds Premium, as before.
// Counsel should confirm the mainnet half before mainnet goes live
// (docs/cex-transfer-asset-strategy.md, "Who pays on mainnet").
//
// The class comes from the transaction, never from the action label the
// client sends. A transaction counts as money back only when EVERY Move
// call in it is a money-back or recovery call (or one of the few calls that
// ride along with one and move nothing), at least one is not a ride-along, and
// it does nothing else with coins: no split, merge or vector, and a
// transfer only of a coin a money-back call just paid out, to the address
// the escrow's own `recipient` read returned. Anything mixed in (a share, a
// deposit, a transfer of the member's own coins) gets the stricter rule.
//
// Reads module::function only. That is safe because the caller
// (judgeSponsorableKind) has already checked every target against the
// active package's allowlist, so the package is ours.
//
// Shared by the browser and the API route: no server-only imports.

import type { Transaction } from '@mysten/sui/transactions';

type TransactionData = ReturnType<Transaction['getData']>;

export type SponsorshipClass = 'money_back' | 'premium_benefit';

/** Calls that pay money back to the member(s) it belongs to, and to nobody else. */
export const MONEY_BACK_MOVE_FUNCTIONS: readonly string[] = Object.freeze([
  // Collecting a payout (one step; and the verification-gated twin).
  'njangi_cycle_escrow::finalize_and_redeem',
  'njangi_cycle_escrow::finalize_and_redeem_with_attestation',
  // Collecting a round someone else already finalized: the recipient
  // redeems their own Claim<T>.
  'njangi_cycle_escrow::redeem_claim',
  // Shares back to the members who paid them: the claim window closed
  // uncollected, or the round never filled (and its recovery twin).
  'njangi_cycle_escrow::refund_expired_claim',
  'njangi_cycle_escrow::cancel_unfinalized_escrow',
  'njangi_cycle_escrow::cancel_unfinalized_escrow_for_recovery',
  // Security deposits back to their members.
  'njangi_circles::claim_own_refund',
  'njangi_circles::refund_asset',
  // A shared goal: the pot to its fixed receiver, and a contributor's own
  // money back from a cancelled one.
  'njangi_goal_pool::release',
  'njangi_goal_pool::claim_refund',
]);

/**
 * How a circle is stopped early so its deposits can go back: the proposal and
 * its votes, the recovery they unlock, and the auto-release when the organizer
 * goes quiet; and the cancels that open a shared goal's refunds. Some of these
 * move no coins, but without them a member holding no SUI could not get their
 * money out, so they count as money back.
 */
export const RECOVERY_MOVE_FUNCTIONS: readonly string[] = Object.freeze([
  'njangi_circles::propose_emergency_stop',
  'njangi_circles::vote_emergency_stop',
  'njangi_circles::stop_for_recovery',
  'njangi_circles::execute_recovery',
  'njangi_circles::execute_recovery_asset',
  'njangi_circles::stop_for_auto_release',
  'njangi_circles::trigger_auto_release',
  'njangi_circles::trigger_auto_release_asset',
  'njangi_goal_pool::cancel',
  'njangi_goal_pool::cancel_after_deadline',
]);

/**
 * Calls that move no money themselves and only ride along with a money-back
 * call: the read that names a claim's recipient, the rotation advance the
 * collect chains after the payout, and the organizer's planned close, whose
 * transaction then returns every deposit (`complete_circle` + `refund_asset`).
 * On their own they are not money back.
 */
export const MONEY_BACK_COMPANION_FUNCTIONS: readonly string[] = Object.freeze([
  'njangi_cycle_escrow::recipient',
  'njangi_cycle_escrow::advance_circle_after_claim',
  'njangi_circles::complete_circle',
]);

const MONEY_BACK = new Set(MONEY_BACK_MOVE_FUNCTIONS);
const RECOVERY = new Set(RECOVERY_MOVE_FUNCTIONS);
const COMPANION = new Set(MONEY_BACK_COMPANION_FUNCTIONS);
const RECIPIENT_READ = 'njangi_cycle_escrow::recipient';

/** The command index an argument reads its value from, or null for an input or the gas coin. */
function resultCommandIndex(argument: unknown): number | null {
  if (typeof argument !== 'object' || argument === null) return null;
  const arg = argument as { Result?: unknown; NestedResult?: unknown };
  if (typeof arg.Result === 'number') return arg.Result;
  if (Array.isArray(arg.NestedResult) && typeof arg.NestedResult[0] === 'number') {
    return arg.NestedResult[0];
  }
  return null;
}

/**
 * The class of an allowlisted kind (see the file header). Must only be
 * asked about a kind whose Move-call targets were already checked against
 * the active package's allowlist.
 */
export function sponsorshipClassOf(data: TransactionData): SponsorshipClass {
  // module::function of each Move call, by command index (null otherwise).
  const calls: (string | null)[] = data.commands.map((command) =>
    command.$kind === 'MoveCall' && command.MoveCall
      ? `${command.MoveCall.module}::${command.MoveCall.function}`
      : null,
  );
  const callAt = (argument: unknown): string | null => {
    const index = resultCommandIndex(argument);
    return index === null ? null : (calls[index] ?? null);
  };

  let bringsMoneyBack = false;
  for (let i = 0; i < data.commands.length; i += 1) {
    const command = data.commands[i];
    const call = calls[i];
    if (call !== null) {
      if (MONEY_BACK.has(call) || RECOVERY.has(call)) bringsMoneyBack = true;
      else if (!COMPANION.has(call)) return 'premium_benefit';
      continue;
    }
    if (command.$kind === 'TransferObjects' && command.TransferObjects) {
      const { objects, address } = command.TransferObjects;
      // Only a coin a money-back call just paid out, sent to the address the
      // escrow's own recipient read returned (the redeem path). A transfer of
      // anything else is the member moving their own coins.
      const paidOut = objects.every((object) => {
        const source = callAt(object);
        return source !== null && MONEY_BACK.has(source);
      });
      if (paidOut && callAt(address) === RECIPIENT_READ) continue;
      return 'premium_benefit';
    }
    // SplitCoins, MergeCoins, MakeMoveVec: no money-back route builds them.
    return 'premium_benefit';
  }
  return bringsMoneyBack ? 'money_back' : 'premium_benefit';
}

/**
 * The networks where money back is sponsored in every circle: testnet and
 * mainnet. Anything else, or a missing network, takes the Premium rule.
 */
export function moneyBackSponsoredInEveryCircle(network: string | null | undefined): boolean {
  return network === 'testnet' || network === 'mainnet';
}

/**
 * Whether the circle admin's Premium decides this transaction. A missing
 * class or network takes the stricter answer.
 */
export function requiresPremiumAdmin(
  sponsorshipClass: SponsorshipClass | null | undefined,
  network: string | null | undefined,
): boolean {
  return !(sponsorshipClass === 'money_back' && moneyBackSponsoredInEveryCircle(network));
}
