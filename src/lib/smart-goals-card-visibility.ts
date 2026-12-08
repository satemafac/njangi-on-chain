/**
 * Whether the manage page shows its "Smart Goals" card.
 *
 * The card used to render on every circle, so a brand-new classic circle
 * showed "COMMUNITY GOAL · Smart Goals" with a line saying it had no goal.
 * Goal pools are off for the first cohort (NEXT_PUBLIC_GOAL_POOLS_ENABLED
 * gates creating one), so almost no circle has a goal; the card now appears
 * only for a circle that has one: its config says so, or a milestone tracker
 * was found.
 *
 * While the reads are in flight, or when the goal read fails, the card stays
 * hidden. That hides a shortcut; it never tells anyone the circle has no
 * goal. The goals page itself is unchanged and still reachable.
 */
export interface SmartGoalsCardInput {
  /** `readCircleGoalContext(...)?.hasGoal`; undefined while unread or failed. */
  hasGoal: boolean | undefined;
  /** A milestone tracker exists for the circle (useMilestones' summary). */
  hasTracker: boolean;
}

export function shouldShowSmartGoalsCard({ hasGoal, hasTracker }: SmartGoalsCardInput): boolean {
  return hasGoal === true || hasTracker;
}
