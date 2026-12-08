/**
 * Plain words for what happens when a circle's organizer goes quiet.
 *
 * On chain this is "auto-release" behind an "admin heartbeat" with a "next in
 * command"; none of those words belong on a phone screen. The pages say
 * "away period", "delegate" and "stop the circle" instead, and every sentence
 * has to stay true to the contract (move/sources/njangi_circles.move and
 * njangi_circle_config.move):
 *
 * - Organizer steps in the circle (approving or removing members, setting the
 *   payout order, resuming, changing the delegate…) restart the clock
 *   (`touch_admin_heartbeat`). Opening a round does not, so the copy names
 *   examples instead of claiming "anything you do".
 * - The away period is `auto_release_delay_ms`, fixed when the circle is
 *   created. When it runs out, the delegate alone may act for the first
 *   24 hours (AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS); after that, any active
 *   member other than the organizer may. With no valid delegate, members may
 *   act at once.
 * - The organizer can never use it (`can_active_member_trigger_auto_release_internal`).
 * - Using it stops the circle and gives every recorded security deposit back
 *   (`stop_internal` + `refund_asset_internal`).
 *
 * "Delegate" is kept as the noun because recovery-ui's pinned strings use it
 * ("Delegate required.", "24h delegate window"). It is not "backup organizer":
 * a delegate can only stop the circle, never run it.
 */
import { AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS } from '@/lib/recovery-liveness';

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** 24: how long the delegate has the stop to themselves. */
export const DELEGATE_FIRST_HOURS = Math.round(AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS / MS_PER_HOUR);

export const ORGANIZER_AWAY_EYEBROW = 'If the organizer is away';
export const ORGANIZER_AWAY_EYEBROW_FOR_ORGANIZER = 'If you’re away';

/** The "Path" of a finished stop, as the refund progress card names it. */
export const STOP_PATH_LABEL = {
  organizerAway: 'Organizer away',
  memberVote: 'Members’ vote',
} as const;

/** "30 days", "1 day", "36 hours"; null when the period is unknown. */
export function formatAwayPeriod(delayMs: number | null | undefined): string | null {
  if (typeof delayMs !== 'number' || !Number.isFinite(delayMs) || delayMs <= 0) return null;
  if (delayMs >= MS_PER_DAY && delayMs % MS_PER_DAY === 0) {
    const days = delayMs / MS_PER_DAY;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (delayMs >= 2 * MS_PER_DAY) {
    const days = Math.round(delayMs / MS_PER_DAY);
    return `about ${days} days`;
  }
  const hours = Math.max(1, Math.round(delayMs / MS_PER_HOUR));
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

/** The manage page, read by the organizer. */
export function organizerAwayIntroForOrganizer(delayMs: number | null | undefined): string {
  const period = formatAwayPeriod(delayMs);
  return (
    (period
      ? `Your away period is ${period}.`
      : 'Your away period was set when you created the circle.') +
    ' Each organizer step you take here, like approving a member or changing the payout order, ' +
    'starts it again. If it runs out, your delegate gets the first ' +
    `${DELEGATE_FIRST_HOURS} hours to stop the circle and give everyone their security deposit ` +
    'back. After that, any other member can. You can’t do this yourself.'
  );
}

/** The circle page, read by anyone in the circle. */
export function organizerAwayIntro(delayMs: number | null | undefined): string {
  const period = formatAwayPeriod(delayMs);
  return (
    'If the organizer takes no organizer steps here ' +
    (period ? `for ${period} (the away period)` : 'for the away period set when the circle was created') +
    `, the delegate gets the first ${DELEGATE_FIRST_HOURS} hours to stop the circle and give ` +
    'everyone their security deposit back. After that, any other member can.'
  );
}

/**
 * What the delegate picker says when getRecoveryDelegateValidationError
 * refuses the draft. That validator's own wording ("Next-in-command wallet
 * address is required…") is shared with create-circle and pinned by tests, so
 * the manage page shows this instead. The picker only offers members, so the
 * only refusals left are "nothing chosen" and "that's you".
 */
export function plainDelegateProblem(draft: string | null | undefined): string {
  return typeof draft === 'string' && draft.trim()
    ? 'Choose one of the members listed, not yourself.'
    : 'Choose a member of the circle as your delegate.';
}
