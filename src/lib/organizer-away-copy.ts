/**
 * Plain words for what happens when a circle's organizer goes quiet.
 *
 * On chain this is "auto-release" behind an "admin heartbeat" with a "next in
 * command"; none of those words belong on a phone screen. The pages say
 * "away period", "delegate" and "stop the circle" instead, and every sentence
 * has to stay true to the contract (move/sources/njangi_circles.move and
 * njangi_circle_config.move):
 *
 * - Only steps that move the circle forward restart the clock
 *   (`touch_admin_heartbeat`): starting it, starting a new lap and opening a
 *   new round. Opening restarts it only because the organizer's open chains
 *   `heartbeat_admin_liveness` in the same transaction (buildOpenCycleTx's
 *   `restartAwayPeriod`), and each round counts once. Approvals, removals and
 *   settings do not count, so the copy names the steps that do.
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
  organizerClosed: 'Closed by the organizer',
} as const;

/**
 * How a stopped circle was stopped, from the stop event's trigger role. The
 * organizer's planned close is its own path, never "Members’ vote". With no
 * role read, the auto-release flag decides, as before.
 */
export function stopPathLabel(execution: {
  usedAutoRelease: boolean;
  triggerRole: 'vote_execution' | 'delegate' | 'member_fallback' | 'admin_completion' | null;
}): string {
  if (execution.triggerRole === 'admin_completion') return STOP_PATH_LABEL.organizerClosed;
  if (execution.triggerRole === 'delegate' || execution.triggerRole === 'member_fallback') {
    return STOP_PATH_LABEL.organizerAway;
  }
  if (execution.triggerRole === 'vote_execution') return STOP_PATH_LABEL.memberVote;
  return execution.usedAutoRelease ? STOP_PATH_LABEL.organizerAway : STOP_PATH_LABEL.memberVote;
}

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

/**
 * What the page knows about who may stop the circle first once the away
 * period runs out. 'valid': a delegate who is still an active member goes
 * first, for DELEGATE_FIRST_HOURS. 'none' or 'invalid' (no delegate, or one
 * who is no longer a member): any other member may act at once. 'unknown':
 * the delegate's membership has not been read yet, or the read failed; the
 * copy then says only what is true either way.
 */
export type AwayDelegateState = 'valid' | 'none' | 'invalid' | 'unknown';

/**
 * getRecoveryAutoReleaseUiState reports 'invalid' whenever the delegate's
 * membership is not known to be active, which includes "not read yet". Only
 * a completed read may turn that into "members can act at once".
 */
export function awayDelegateState(
  delegateStatus: 'valid' | 'none' | 'invalid',
  delegateMembershipRead: boolean,
): AwayDelegateState {
  if (delegateStatus === 'invalid' && !delegateMembershipRead) return 'unknown';
  return delegateStatus;
}

const noDelegateGoesFirst = (delegate: AwayDelegateState) =>
  delegate === 'none' || delegate === 'invalid';

/**
 * The circle page's view of the delegate. Before a circle with an away
 * period starts, a missing (or departed) delegate is not "no delegate goes
 * first": Start refuses the circle until the organizer chooses one
 * (start-delegate-step.ts), so the page says one thing, that the organizer
 * chooses a delegate before the circle starts.
 */
export type CirclePageDelegateState = AwayDelegateState | 'to-choose';

export function circlePageDelegateState(
  delegate: AwayDelegateState,
  started: 'never-started' | 'started' | 'unknown' | null | undefined,
): CirclePageDelegateState {
  return started === 'never-started' && noDelegateGoesFirst(delegate) ? 'to-choose' : delegate;
}

/** The manage page's card title, read by the organizer. */
export function organizerAwayTitleForOrganizer(delegate: AwayDelegateState): string {
  if (delegate === 'valid') return 'Your delegate can step in';
  if (noDelegateGoesFirst(delegate)) return 'Other members can step in';
  return 'Others can step in';
}

/** The manage page, read by the organizer. */
export function organizerAwayIntroForOrganizer(
  delayMs: number | null | undefined,
  delegate: AwayDelegateState,
): string {
  const period = formatAwayPeriod(delayMs);
  const lead =
    (period
      ? `Your away period is ${period}.`
      : 'Your away period was set when you created the circle.') +
    ' Starting the circle, opening a new round or starting a new lap starts it again.';
  const whoActs =
    delegate === 'valid'
      ? ` If it runs out, your delegate gets the first ${DELEGATE_FIRST_HOURS} hours to stop the ` +
        'circle and give everyone their security deposit back. After that, any other member can.'
      : noDelegateGoesFirst(delegate)
        ? ' If it runs out, any other member can stop the circle at once and give everyone their ' +
          'security deposit back. No delegate goes first.'
        : ' If it runs out, the circle can be stopped and everyone given their security deposit ' +
          `back. Your delegate, if you have one, gets the first ${DELEGATE_FIRST_HOURS} hours. ` +
          'After that, any other member can.';
  return `${lead}${whoActs} You can’t do this yourself.`;
}

/** The circle page, read by anyone in the circle. */
export function organizerAwayIntro(
  delayMs: number | null | undefined,
  delegate: CirclePageDelegateState,
): string {
  const period = formatAwayPeriod(delayMs);
  const lead =
    'If the organizer doesn’t start the circle, open a new round or start a new lap ' +
    (period ? `for ${period} (the away period)` : 'for the away period set when the circle was created') +
    ', ';
  if (delegate === 'to-choose') {
    return (
      lead +
      'the circle can be stopped and everyone given their security deposit back. The organizer ' +
      `chooses a delegate before the circle starts; the delegate gets the first ${DELEGATE_FIRST_HOURS} ` +
      'hours to do this, then any other member can.'
    );
  }
  if (delegate === 'valid') {
    return (
      lead +
      `the delegate gets the first ${DELEGATE_FIRST_HOURS} hours to stop the circle and give ` +
      'everyone their security deposit back. After that, any other member can.'
    );
  }
  if (noDelegateGoesFirst(delegate)) {
    return (
      lead +
      'any other member can stop the circle as soon as that time is up and give everyone their ' +
      'security deposit back. No delegate goes first.'
    );
  }
  return (
    lead +
    'the circle can be stopped and everyone given their security deposit back. A delegate, if ' +
    `the circle has one, gets the first ${DELEGATE_FIRST_HOURS} hours. After that, any other member can.`
  );
}

/** The circle page's intro on a circle created without an away period. */
export const NO_AWAY_PERIOD_INTRO =
  'This circle has no away period. It can be stopped only by a stop vote, if a majority of members vote yes.';

/** A member's "Call a stop vote" (isMemberStopVoteEnabled), as the contract has it. */
export const CALL_STOP_VOTE_LINE =
  'The organizer and every member with a security deposit here can vote yes or no, once, within seven days. ' +
  'If a majority votes yes, any member can then stop the circle.';
export const CALL_STOP_VOTE_LIMITS =
  'You can call one every 30 days. If you’ve already had the pot this lap, a member still waiting for theirs has to call it.';

/** The circle page's intro before the circle's stop settings have been read. */
export const AWAY_SETTINGS_LOADING = 'Checking how this circle can be stopped…';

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
