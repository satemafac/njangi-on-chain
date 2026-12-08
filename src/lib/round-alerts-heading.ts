// round-alerts-heading.ts — the dashboard strip's heading, chosen by what it shows.
//
// The strip above the circle cards (NjangiRoundAlerts) always read "This
// round's pot". Its prompts are not all about a round: a member who has not
// paid their security deposit yet sees "Pay your … security deposit" for a
// circle that has no round at all, and an organizer sees "N people asked to
// join". The heading now names what the strip holds.

export type RoundAlertsHeadingKey =
  | 'escrow.sectionTitle'
  | 'escrow.alertsTitle.deposit'
  | 'escrow.alertsTitle.deposits'
  | 'escrow.alertsTitle.nextSteps';

export interface RoundAlertsHeadingInput {
  /** "It's your turn to collect", "waiting on your share", "open round N". */
  roundAlerts: number;
  /** Circles whose round could not be checked (a notice about rounds). */
  unreadableRounds: number;
  depositPrompts: number;
  joinRequestPrompts: number;
}

export function roundAlertsHeadingKey(input: RoundAlertsHeadingInput): RoundAlertsHeadingKey {
  const aboutRounds = input.roundAlerts > 0 || input.unreadableRounds > 0;
  const others = input.depositPrompts + input.joinRequestPrompts;
  // Only round prompts, or nothing yet (still checking): the round heading.
  if (others === 0) return 'escrow.sectionTitle';
  // Only deposits to pay.
  if (!aboutRounds && input.joinRequestPrompts === 0) {
    return input.depositPrompts === 1 ? 'escrow.alertsTitle.deposit' : 'escrow.alertsTitle.deposits';
  }
  return 'escrow.alertsTitle.nextSteps';
}
