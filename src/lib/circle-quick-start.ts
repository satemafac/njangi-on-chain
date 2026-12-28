// circle-quick-start.ts — the defaults behind the one-screen circle setup.
//
// The organizer types a name, an amount and (optionally) how often and how
// many people; everything else the contract needs is derived here so the
// happy path never shows a slider that starts at zero. Pure functions, so
// the derivation is unit-tested under jest's node environment even though
// the form itself is a page component.

/** Contract limits (move/sources/njangi_core.move: MIN_MEMBERS / MAX_MEMBERS). */
export const MIN_MEMBERS = 3;
export const MAX_MEMBERS = 20;

/** A first circle is usually a handful of people, not the contract minimum. */
export const QUICK_START_MEMBERS = 5;

import { isFullPeriodPace } from '../config/feature-flags';

export type QuickStartFrequency = 'weekly' | 'bi-weekly' | 'monthly' | 'quarterly';

/**
 * The cadences a new circle can pick on the v13 testnet package
 * (isFullPeriodPace off). Not "Every 2 weeks": that contract
 * moves each payout 14 days ÷ members on, then forward to the chosen
 * weekday, so with three or more members it pays out every week. Circles
 * created as bi-weekly still exist and still read and show as such: the
 * type, its cycle_length (3) and every display path stay.
 */
export const QUICK_START_FREQUENCIES: ReadonlyArray<{
  value: QuickStartFrequency;
  labelKey: string;
}> = [
  { value: 'weekly', labelKey: 'create.frequency.weekly' },
  { value: 'monthly', labelKey: 'create.frequency.monthly' },
  { value: 'quarterly', labelKey: 'create.frequency.quarterly' },
];

/**
 * The cadences once a round lasts one full period (isFullPeriodPace): each is
 * how often everyone pays and one person collects.
 */
export const FULL_PERIOD_FREQUENCIES: typeof QUICK_START_FREQUENCIES = [
  { value: 'weekly', labelKey: 'create.frequency.weekly' },
  { value: 'bi-weekly', labelKey: 'create.frequency.biweekly' },
  { value: 'monthly', labelKey: 'create.frequency.monthly' },
];

export function offeredFrequencies(): typeof QUICK_START_FREQUENCIES {
  return isFullPeriodPace() ? FULL_PERIOD_FREQUENCIES : QUICK_START_FREQUENCIES;
}

/** Whether the setup screen offers this cadence (a saved draft may not). */
export function isOfferedFrequency(value: string): value is QuickStartFrequency {
  return offeredFrequencies().some((option) => option.value === value);
}

/** Weekly cadences are keyed by weekday, monthly ones by day-of-month. */
export function defaultCycleDay(frequency: QuickStartFrequency): 'monday' | 1 {
  return frequency === 'weekly' || frequency === 'bi-weekly' ? 'monday' : 1;
}

/**
 * The contract's minimum security deposit is half of one contribution
 * (`njangi_core::min_security_deposit`, integer division on cents:
 * `security_deposit_usd >= contribution_amount_usd / 2`). Rounding half a
 * contribution UP to the cent always satisfies that, including for odd cent
 * counts, and never produces zero for a positive contribution.
 */
export function deriveSecurityDeposit(contribution: number): number {
  if (!Number.isFinite(contribution) || contribution <= 0) return 0;
  return Math.ceil(contribution * 50) / 100;
}

/** Clamp a typed member count into the contract range. */
export function clampMembers(raw: number): number {
  if (!Number.isFinite(raw)) return QUICK_START_MEMBERS;
  const whole = Math.trunc(raw);
  return Math.min(MAX_MEMBERS, Math.max(MIN_MEMBERS, whole));
}

/**
 * The invite text the organizer forwards to their group. Kept short: the
 * link's own server-rendered card carries the details.
 */
export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

// ---------------------------------------------------------------------------
// When rounds fall due in a monthly or quarterly circle
// ---------------------------------------------------------------------------
//
// With isFullPeriodPace on, none of the division below applies: each round is
// one full period after the last (circle-schedule-summary.ts has the words).
// The rest of this section is the v13 testnet package.
//
// The contract's schedule (njangi_circles.move, the advance after each
// collect): Start sets the first scheduled date on the chosen day of the
// month (the next one after Start; for quarterly, one to three months after
// Start). After each collect the next one is 30 days ÷ members later (90
// for quarterly), with no move to a calendar day. So the WHOLE circle goes
// around once a month (or every 3 months); it is not one payout a month.
//
// That schedule sets DUE DATES, not payouts. A round is due at the later of
// its scheduled date and a week after it opens (njangi_cycle_escrow:
// MIN_ROUND_WINDOW_MS), so due dates are never closer than about a week.
// Payout is pull-only: once everyone has paid, the member whose turn it is
// can collect the pot (before the due date if everyone pays early); a pot
// left uncollected goes back to the members who paid in after 30 days.
//
// Weekly circles move each date to the chosen weekday instead, so they get
// no hint here.

/** Days one lap takes, as the contract spaces payouts. */
const LAP_DAYS: Partial<Record<QuickStartFrequency, number>> = { monthly: 30, quarterly: 90 };

/**
 * Days between scheduled dates after the first, exactly as the contract
 * computes them (lap days ÷ members), or null for a weekly cadence or a
 * member count outside the contract range.
 */
export function payoutSpacingDays(frequency: QuickStartFrequency, members: number): number | null {
  if (isFullPeriodPace()) return null;
  const lapDays = LAP_DAYS[frequency];
  if (lapDays === undefined) return null;
  if (!Number.isInteger(members) || members < MIN_MEMBERS || members > MAX_MEMBERS) return null;
  return lapDays / members;
}

/** njangi_cycle_escrow::MIN_ROUND_WINDOW_MS: a round is due at least a week after it opens. */
export const MIN_ROUND_WINDOW_DAYS = 7;

/**
 * Days between round due dates, paying at the deadline: the schedule's
 * spacing, but never under the week every round gives members to pay.
 */
export function roundDueSpacingDays(frequency: QuickStartFrequency, members: number): number | null {
  const spacing = payoutSpacingDays(frequency, members);
  return spacing === null ? null : Math.max(spacing, MIN_ROUND_WINDOW_DAYS);
}

/** For display: the nearest half day ("about every 7.5 days" for 7.5). */
export function roundToHalfDay(days: number): number {
  return Math.round(days * 2) / 2;
}

/** "1st", "22nd" in English; "1er", "22" in French. */
export function formatDayOfMonth(day: number, locale: string): string {
  if (locale === 'fr') return day === 1 ? '1er' : String(day);
  const lastTwo = day % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

function formatDays(days: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(roundToHalfDay(days));
}

export type CadenceHintKey =
  | 'create.frequencyHint.monthly'
  | 'create.frequencyHint.monthlyWeekly'
  | 'create.frequencyHint.quarterly'
  | 'create.frequencyHint.quarterlyWeekly'
  | 'create.paceHint.weekly'
  | 'create.paceHint.biweekly'
  | 'create.paceHint.monthly';

/**
 * The line under "How often" for a monthly or quarterly circle: when rounds
 * fall due and how long a full turn takes. While the schedule spaces rounds
 * a week or more apart, everyone gets one turn in about a month (3 months);
 * closer than that, the week each round gets sets the pace: a round about
 * every week, a full turn in about as many weeks as members. Null for
 * weekly, or while the member count is out of range. `locale` formats the
 * numbers; pass the locale the sentence is in.
 */
export function payoutCadenceHint(
  frequency: QuickStartFrequency,
  members: number,
  cycleDay: number,
  locale: string,
): { key: CadenceHintKey; vars: { members: number; days: string; day: string } } | null {
  if (isFullPeriodPace()) {
    const paceKey: CadenceHintKey | null =
      frequency === 'weekly' ? 'create.paceHint.weekly'
      : frequency === 'bi-weekly' ? 'create.paceHint.biweekly'
      : frequency === 'monthly' ? 'create.paceHint.monthly'
      : null;
    return paceKey && { key: paceKey, vars: { members, days: '', day: formatDayOfMonth(cycleDay, locale) } };
  }
  const spacing = payoutSpacingDays(frequency, members);
  const due = roundDueSpacingDays(frequency, members);
  if (spacing === null || due === null) return null;
  const weekly = spacing < MIN_ROUND_WINDOW_DAYS;
  const key: CadenceHintKey =
    frequency === 'quarterly'
      ? weekly ? 'create.frequencyHint.quarterlyWeekly' : 'create.frequencyHint.quarterly'
      : weekly ? 'create.frequencyHint.monthlyWeekly' : 'create.frequencyHint.monthly';
  return { key, vars: { members, days: formatDays(due, locale), day: formatDayOfMonth(cycleDay, locale) } };
}

/**
 * The "Day of Month" tooltip for a monthly or quarterly circle: the first
 * round is due on this day (or a week after it opens, if later); the next
 * ones about every N days.
 */
export function dayOfMonthHint(
  frequency: QuickStartFrequency,
  members: number,
  locale: string,
): { key: 'create.dayOfMonthHint' | 'create.paceDayHint'; vars: { days: string } } | null {
  if (isFullPeriodPace()) {
    return frequency === 'monthly' ? { key: 'create.paceDayHint', vars: { days: '' } } : null;
  }
  const due = roundDueSpacingDays(frequency, members);
  if (due === null) return null;
  return { key: 'create.dayOfMonthHint', vars: { days: formatDays(due, locale) } };
}
