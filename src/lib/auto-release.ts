export type AutoReleaseCycleLength = 'weekly' | 'bi-weekly' | 'monthly' | 'quarterly';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const MIN_DELAY_BY_CYCLE_LENGTH: Record<AutoReleaseCycleLength, number> = {
  weekly: 7 * MS_PER_DAY,
  'bi-weekly': 14 * MS_PER_DAY,
  monthly: 30 * MS_PER_DAY,
  quarterly: 90 * MS_PER_DAY,
};

const MOVE_CYCLE_LENGTH_TO_UI_CYCLE_LENGTH: Record<number, AutoReleaseCycleLength> = {
  0: 'weekly',
  1: 'monthly',
  2: 'quarterly',
  3: 'bi-weekly',
};

export const getMinimumAutoReleaseDelayMs = (cycleLength: AutoReleaseCycleLength): number =>
  MIN_DELAY_BY_CYCLE_LENGTH[cycleLength];

export const getMinimumAutoReleaseDelayMsForMoveCycleLength = (
  cycleLength: number,
): number | null => {
  const mappedCycleLength = MOVE_CYCLE_LENGTH_TO_UI_CYCLE_LENGTH[cycleLength];
  return mappedCycleLength ? getMinimumAutoReleaseDelayMs(mappedCycleLength) : null;
};

export const getDefaultAutoReleaseDelayMs = (cycleLength: AutoReleaseCycleLength): number =>
  getMinimumAutoReleaseDelayMs(cycleLength) + MS_PER_DAY;

export const isValidAutoReleaseDelayMs = (
  cycleLength: AutoReleaseCycleLength,
  autoReleaseDelayMs: number,
): boolean => autoReleaseDelayMs > getMinimumAutoReleaseDelayMs(cycleLength);

export const daysToAutoReleaseDelayMs = (days: number): number =>
  Math.max(0, Math.trunc(days)) * MS_PER_DAY;

export const autoReleaseDelayMsToDays = (delayMs: number): number =>
  Math.max(0, Math.round(delayMs / MS_PER_DAY));

export const formatAutoReleaseDurationDays = (days: number): string =>
  `${days} day${days === 1 ? '' : 's'}`;

/**
 * The away period a new circle starts with (the protection is on by default).
 *
 * getDefaultAutoReleaseDelayMs (one payout period + 1 day) is the contract's
 * floor, not a safe default: a healthy weekly circle whose organizer only
 * waits on a late payer (due date + the 7-day grace) can go that long without
 * an organizer step. So the default is at least 60 days, and at least two
 * payout periods plus 14 days: 60 days for weekly and every-two-weeks
 * circles, 74 for monthly, 194 for quarterly. It is also the shortest away
 * period the create form offers; the organizer can only make it longer, up to
 * MAX_AWAY_PERIOD_DAYS.
 */
export const DEFAULT_AWAY_PERIOD_FLOOR_DAYS = 60;
/** The contract's ceiling (MAX_AUTO_RELEASE_DELAY_MS, abort 98). */
export const MAX_AWAY_PERIOD_DAYS = 365;
const AWAY_PERIOD_LATE_ROUND_ALLOWANCE_DAYS = 14;

export const getDefaultAwayPeriodMs = (cycleLength: AutoReleaseCycleLength): number =>
  Math.max(
    DEFAULT_AWAY_PERIOD_FLOOR_DAYS * MS_PER_DAY,
    2 * getMinimumAutoReleaseDelayMs(cycleLength) + AWAY_PERIOD_LATE_ROUND_ALLOWANCE_DAYS * MS_PER_DAY,
  );

/** Whether a create-form away period is at least the default for its cadence. */
export const meetsDefaultAwayPeriod = (
  cycleLength: AutoReleaseCycleLength,
  autoReleaseDelayMs: number,
): boolean => autoReleaseDelayMs >= getDefaultAwayPeriodMs(cycleLength);
