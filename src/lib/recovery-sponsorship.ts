// recovery-sponsorship.ts — what the recovery and deposit-return actions ask
// the sponsor to cover.
//
// The emergency stop (the admin or a member calls it, the members vote), the recovery
// it unlocks, the auto-release when the admin goes quiet, and the admin's
// "Return Deposit & Remove Member" are how deposits come back to members. A
// member holding no SUI must be able to get theirs back, so each asks the
// sponsor first; any decline pays the network fee as before. All of them
// bill the circle they act on, which is one of the transaction's own inputs,
// as /api/sponsor/prepare requires. None draws on the gas coin.
//
// The organizer's planned close between laps ("Close the circle":
// complete_circle + refund_asset<T>) and a member's own deposit claim after a
// stop (claim_own_refund<T>) are deposit returns too, and ask the same way.
// Those two only return deposits, so on testnet they are covered in every
// circle (sponsorship-class.ts); the stop, the votes and the recovery itself
// still need the circle admin's Premium.

import type { SponsorRequest } from './sponsored-first-signer';

export type RecoverySponsorAction =
  | 'proposeEmergencyStop'
  | 'voteEmergencyStop'
  | 'executeRecovery'
  | 'triggerAutoRelease'
  | 'returnDepositAndRemoveMember'
  | 'completeCircle'
  | 'claimOwnRefund';

export function circleSponsorRequest(
  action: RecoverySponsorAction,
  circleId: string,
): SponsorRequest {
  return { action, context: { circleId } };
}
