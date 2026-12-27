// goal-sponsorship.ts — what a shared goal asks the sponsor to cover.
//
// Paying the pot to the receiver, taking your own contribution back, and
// cancelling a goal so refunds open. A contributor holding only USDC must be
// able to get their money out of a goal as they can out of a circle. Opening
// a goal and chipping in are not covered.
//
// A goal belongs to no circle, so its own object id goes where the sponsor
// route expects a circle id. The route then applies the same checks: the pool
// must be an input of the transaction and must have an `admin` on chain. Use
// is recorded against the pool's id, inside the same caps.

import type { SponsorRequest } from './sponsored-first-signer';

export type GoalSponsorAction = 'releaseGoal' | 'cancelGoal' | 'cancelGoalAfterDeadline' | 'claimGoalRefund';

export function goalSponsorRequest(action: GoalSponsorAction, poolId: string): SponsorRequest {
  return { action, context: { circleId: poolId } };
}
