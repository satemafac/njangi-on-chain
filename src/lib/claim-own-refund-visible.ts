// claim-own-refund-visible.ts — when the circle page offers "Get my security
// deposit back".
//
// The contract's `claim_own_refund<T>` pays the signer their own recorded
// deposit on any stopped circle (recovery_state 2 stopped, 3 stopped and
// refunded), however the stop came about. The button used to live in a card
// that only rendered when the circle carried no stop vote, so after a stop by
// vote a member whose deposit record was still held read "has not come back
// yet" with nothing to press. Members' funds come first: when the chain says
// the record is still held, the button shows.

export interface ClaimOwnRefundInput {
  signedIn: boolean;
  /** The CircleConfig's recovery_state; null or undefined when unread. */
  recoveryRawState: number | null | undefined;
  /** The circle carries a stop vote record. */
  hasStopVote: boolean;
  /** The viewer's own deposit record as read from the chain; null when unread. */
  deposit: 'held' | 'returned' | 'none' | null;
}

export function claimOwnRefundVisible(input: ClaimOwnRefundInput): boolean {
  const { signedIn, recoveryRawState, hasStopVote, deposit } = input;
  if (!signedIn) return false;
  // Where it always showed: stopped, not yet marked refunded, no vote on record.
  if (recoveryRawState === 2 && !hasStopVote) return true;
  // Stopped either way, and the chain still holds this member's deposit.
  const stopped = recoveryRawState === 2 || recoveryRawState === 3;
  return stopped && deposit === 'held';
}
