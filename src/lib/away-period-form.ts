/**
 * The create form's "If you're away" protection (on chain: auto-release).
 * Every new circle has it: the contract refuses one without it (abort 102),
 * so the form has no switch, only the length of the away period.
 *
 * What it does, as the contract has it (njangi_circles.move,
 * njangi_circle_config.move):
 * - The away period is `auto_release_delay_ms`, fixed at creation:
 *   nothing can change it afterwards. At most 365 days (abort 98).
 * - Only steps that move the circle forward restart it
 *   (`touch_admin_heartbeat`): starting it, starting a new lap, and, through
 *   this app, opening a new round (the open chains
 *   `heartbeat_admin_liveness`, which counts each round once). Approvals and
 *   settings do not, so an organizer cannot hold it off indefinitely.
 * - When it runs out, the delegate alone may stop the circle for the first
 *   24 hours (AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS), then any other active
 *   member may. Stopping returns every recorded security deposit
 *   (`stop_internal` + `refund_asset_internal`).
 * - A circle cannot start until its delegate is an
 *   active member other than the organizer (activate_circle, aborts 68/71).
 *   The delegate is chosen on the manage page, before Start.
 */
import {
  MAX_AWAY_PERIOD_DAYS,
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

export interface AwayPeriodFields {
  cycleLength: AutoReleaseCycleLength;
  autoReleaseDelayMs: number;
}

/** The form's starting values for a cadence. */
export function initialAwayPeriod(
  cycleLength: AutoReleaseCycleLength,
): Pick<AwayPeriodFields, 'autoReleaseDelayMs'> {
  return { autoReleaseDelayMs: getDefaultAwayPeriodMs(cycleLength) };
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
  const wasDefault = prev.autoReleaseDelayMs === getDefaultAwayPeriodMs(prev.cycleLength);
  if (wasDefault || !meetsDefaultAwayPeriod(nextCycleLength, prev.autoReleaseDelayMs)) {
    return getDefaultAwayPeriodMs(nextCycleLength);
  }
  return prev.autoReleaseDelayMs;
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
 * The form's refusal for an away period that is too short or too long, or
 * null. The floor is the default (never shorter than the contract allows
 * either); the ceiling is the contract's.
 */
export function awayPeriodValidationError(fields: AwayPeriodFields): string | null {
  if (fields.autoReleaseDelayMs > MAX_AWAY_PERIOD_DAYS * MS_PER_DAY) {
    return `The away period can be at most ${MAX_AWAY_PERIOD_DAYS} days.`;
  }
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
  onTitle: 'Every circle has this protection',
  onBody: 'You can’t change the away period after you create the circle.',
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
    'Each time you start the circle, open a new round or start a new lap, the away period starts again.',
    `If ${days(delayMs)} pass without one of these, your delegate gets the first ${DELEGATE_HEAD_START_HOURS} hours to stop the circle.`,
    'After that, any other member can. Stopping the circle gives every member their security deposit back.',
  ];
}
