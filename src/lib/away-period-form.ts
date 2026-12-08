/**
 * The create form's "If you're away" protection (on chain: auto-release),
 * on by default for new circles.
 *
 * Why on: only the organizer can call a stop vote (propose_emergency_stop
 * asserts sender == circle.admin). With this off, an organizer who
 * disappears leaves the members no way to stop the circle or get their
 * security deposits back.
 *
 * What it does, as the contract has it (njangi_circles.move,
 * njangi_circle_config.move):
 * - The away period is `auto_release_delay_ms`, fixed at creation:
 *   nothing can change it or switch the protection on or off afterwards.
 * - Organizer steps restart it (`touch_admin_heartbeat`): approving or
 *   removing members, the payout order, resuming, changing the delegate,
 *   and, through this app, opening a round (the open chains
 *   `heartbeat_admin_liveness`).
 * - When it runs out, the delegate alone may stop the circle for the first
 *   24 hours (AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS), then any other active
 *   member may. Stopping returns every recorded security deposit
 *   (`stop_internal` + `refund_asset_internal`).
 * - A circle with the protection on cannot start until its delegate is an
 *   active member other than the organizer (activate_circle, aborts 68/71).
 *   The delegate is chosen on the manage page, before Start.
 */
import {
  getDefaultAwayPeriodMs,
  isValidAutoReleaseDelayMs,
  meetsDefaultAwayPeriod,
  type AutoReleaseCycleLength,
} from '@/lib/auto-release';
import { AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS } from '@/lib/recovery-liveness';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

/** 24: how long the delegate has the stop to themselves. */
export const DELEGATE_HEAD_START_HOURS = Math.round(AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS / MS_PER_HOUR);

/** A new rotational circle starts with the protection on. */
export const AWAY_PROTECTION_ON_BY_DEFAULT = true;

export interface AwayPeriodFields {
  cycleLength: AutoReleaseCycleLength;
  autoReleaseEnabled: boolean;
  autoReleaseDelayMs: number;
}

/** The form's starting values for a cadence. */
export function initialAwayPeriod(cycleLength: AutoReleaseCycleLength): Pick<
  AwayPeriodFields,
  'autoReleaseEnabled' | 'autoReleaseDelayMs'
> {
  return {
    autoReleaseEnabled: AWAY_PROTECTION_ON_BY_DEFAULT,
    autoReleaseDelayMs: getDefaultAwayPeriodMs(cycleLength),
  };
}

/**
 * The away period after the cadence changes. A period the organizer left at
 * the old default follows the new default; one they lengthened stays, unless
 * it is now below the new default.
 */
export function awayPeriodAfterCadenceChange(
  prev: AwayPeriodFields,
  nextCycleLength: AutoReleaseCycleLength,
): number {
  if (!prev.autoReleaseEnabled) return prev.autoReleaseDelayMs;
  const wasDefault = prev.autoReleaseDelayMs === getDefaultAwayPeriodMs(prev.cycleLength);
  if (wasDefault || !meetsDefaultAwayPeriod(nextCycleLength, prev.autoReleaseDelayMs)) {
    return getDefaultAwayPeriodMs(nextCycleLength);
  }
  return prev.autoReleaseDelayMs;
}

/** The away period after the switch is flipped. */
export function awayPeriodAfterToggle(
  checked: boolean,
  cycleLength: AutoReleaseCycleLength,
  currentDelayMs: number,
): number {
  if (!checked) return 0;
  return meetsDefaultAwayPeriod(cycleLength, currentDelayMs)
    ? currentDelayMs
    : getDefaultAwayPeriodMs(cycleLength);
}

/** The three quick picks: the default and two longer periods. */
export function awayPeriodPresets(cycleLength: AutoReleaseCycleLength): { label: string; delayMs: number }[] {
  const base = getDefaultAwayPeriodMs(cycleLength);
  return [
    { label: 'Recommended', delayMs: base },
    { label: 'Longer', delayMs: base + 30 * MS_PER_DAY },
    { label: 'Longest', delayMs: base + 90 * MS_PER_DAY },
  ];
}

/** "a weekly circle", for sentences about the cadence (no "cycle"). */
export function cadencePhrase(cycleLength: AutoReleaseCycleLength): string {
  switch (cycleLength) {
    case 'weekly':
      return 'a weekly circle';
    case 'bi-weekly':
      return 'a circle that pays every two weeks';
    case 'monthly':
      return 'a monthly circle';
    case 'quarterly':
      return 'a quarterly circle';
  }
}

const days = (ms: number) => {
  const n = Math.max(0, Math.round(ms / MS_PER_DAY));
  return `${n} day${n === 1 ? '' : 's'}`;
};

/**
 * The form's refusal for an away period that is too short, or null. The
 * floor is the default (never shorter than the contract allows either).
 */
export function awayPeriodValidationError(fields: AwayPeriodFields): string | null {
  if (!fields.autoReleaseEnabled) return null;
  if (
    meetsDefaultAwayPeriod(fields.cycleLength, fields.autoReleaseDelayMs)
    && isValidAutoReleaseDelayMs(fields.cycleLength, fields.autoReleaseDelayMs)
  ) {
    return null;
  }
  return `The away period must be at least ${days(getDefaultAwayPeriodMs(fields.cycleLength))} for ${cadencePhrase(fields.cycleLength)}.`;
}

/** Every visible string of the section. */
export const AWAY_PROTECTION_COPY = {
  title: 'If you’re away',
  intro: 'Protects your members if you stop running the circle.',
  switchLabel: 'Protect members if you’re away',
  onTitle: 'On: your members are protected',
  onBody:
    'You can’t switch this off or change the away period after you create the circle.',
  offTitle: 'Off',
  offBody:
    'With this off, if you can’t be reached, your members can’t stop the circle or get their ' +
    'security deposits back without you. You can’t switch it on after you create the circle.',
  periodLabel: 'Away period',
  periodUnit: 'days',
  howTitle: 'How it works',
  delegateNote:
    'You’ll choose your delegate, one of your members, before you start the circle. ' +
    'It can’t start without one.',
} as const;

export function awayPeriodFloorBadge(cycleLength: AutoReleaseCycleLength): string {
  return `At least ${days(getDefaultAwayPeriodMs(cycleLength))}`;
}

export function awayPeriodHint(cycleLength: AutoReleaseCycleLength): string {
  return `At least ${days(getDefaultAwayPeriodMs(cycleLength))} for ${cadencePhrase(cycleLength)}, so a late payment never looks like you’re away. You can make it longer.`;
}

/** The three steps of "How it works", for the chosen away period. */
export function awayProtectionSteps(delayMs: number): string[] {
  return [
    'Each time you open a round, approve a member or change the payout order, the away period starts again.',
    `If ${days(delayMs)} pass without one, your delegate gets the first ${DELEGATE_HEAD_START_HOURS} hours to stop the circle.`,
    'After that, any other member can. Stopping the circle gives every member their security deposit back.',
  ];
}
