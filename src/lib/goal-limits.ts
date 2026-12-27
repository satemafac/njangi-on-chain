// goal-limits.ts — shared goals (njangi_goal_pool) under the launch limits:
// the terms a new goal is opened with, and what a member reads when a goal or
// a contribution is refused. The contract enforces all of it (open_goal,
// contribute_to_goal); this says no in plain words before anyone signs.

import { GOAL_KIND_AMOUNT, GOAL_KIND_AMOUNT_BY_DATE, GOAL_KIND_DATE } from './goal-pool-discovery';
import type { LaunchLimitsReading } from './launch-limits';
import { CONTRIBUTION_OVER_LIMIT_MESSAGE, NOT_INVITED_MESSAGE } from './launch-limits-copy';
import { toBaseUnitsTruncated } from './supported-coins';
import { insufficientBalanceUserMessage, moveAbortUserMessage } from './user-error-messages';

export const USDC_DECIMALS = 6;

/** The contract allows 366 days; one less leaves room for the end-of-day rule below. */
export const MAX_GOAL_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

export const GOAL_LIMITS_NOT_SET_MESSAGE = "New goals in this coin aren't open yet.";
export const GOAL_FUNDS_OVER_LIMIT_MESSAGE =
  'This goal would hold more than the first launch allows. Choose a smaller amount.';
export const BENEFICIARY_NOT_INVITED_MESSAGE =
  "The person receiving the pot isn't on the invite list yet. Check their address, or ask the person who invited you to add them.";

/**
 * A picked `YYYY-MM-DD` as the end of that day where the member is, in unix
 * ms; NaN for anything else. `new Date('2027-01-10')` is midnight UTC, which
 * is still January 9 across the Americas: the pot would go out a day early.
 */
export function goalDateMs(date: string | undefined): number {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  return new Date(`${date}T23:59:59`).getTime();
}

/** `YYYY-MM-DD`, `days` from `now`, in the member's own time zone. */
export function goalDateInDays(days: number, now: number = Date.now()): string {
  const d = new Date(now + days * DAY_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface GoalForm {
  goalType: 'amount' | 'date';
  targetAmountUSD?: number;
  targetDate?: string;
  byDate?: string;
  byDateBehavior?: 'release' | 'refund';
}

/** An amount goal that falls short refunds everyone unless the organizer chose otherwise. */
export function goalBehavior(form: GoalForm): 'release' | 'refund' {
  return form.byDateBehavior ?? 'refund';
}

export interface GoalTerms {
  goalKind: number;
  /** USDC base units; 0 for a pure date goal. */
  targetAmount: bigint;
  targetDateMs: bigint;
  deadlineMs: bigint;
}

/** The on-chain terms of a goal form, or what is missing from it. */
export function goalTerms(form: GoalForm | undefined, now: number = Date.now()): GoalTerms | { errors: string[] } {
  if (!form) return { errors: ['Choose a goal: a target amount or a target date'] };
  const errors: string[] = [];
  const isAmount = form.goalType === 'amount';

  let targetAmount = 0n;
  if (isAmount) {
    const usd = form.targetAmountUSD;
    targetAmount = usd !== undefined && Number.isFinite(usd) && usd > 0
      ? toBaseUnitsTruncated(usd.toFixed(2), USDC_DECIMALS) ?? 0n
      : 0n;
    if (targetAmount <= 0n) errors.push('Set a target amount greater than 0');
  }

  const endsAt = goalDateMs(isAmount ? form.byDate : form.targetDate);
  if (Number.isNaN(endsAt)) {
    errors.push(isAmount ? 'Pick the date to reach your goal by' : 'Pick a target date');
  } else if (endsAt <= now) {
    errors.push('The date must be in the future');
  } else if (endsAt > now + (MAX_GOAL_DAYS + 1) * DAY_MS) {
    errors.push('Pick a date within the next year');
  }
  if (errors.length > 0) return { errors };

  const end = BigInt(endsAt);
  if (!isAmount) return { goalKind: GOAL_KIND_DATE, targetAmount, targetDateMs: end, deadlineMs: 0n };
  return goalBehavior(form) === 'refund'
    ? { goalKind: GOAL_KIND_AMOUNT, targetAmount, targetDateMs: 0n, deadlineMs: end }
    : { goalKind: GOAL_KIND_AMOUNT_BY_DATE, targetAmount, targetDateMs: end, deadlineMs: 0n };
}

/** Why the contract would refuse this new goal, or null. A null reading is unknown, and never blocks. */
export function openGoalRefusal(args: {
  organizer: LaunchLimitsReading | null;
  beneficiary: LaunchLimitsReading | null;
  targetAmount: bigint;
}): string | null {
  const { organizer, beneficiary, targetAmount } = args;
  if (organizer && !organizer.mayCommit) return NOT_INVITED_MESSAGE;
  if (beneficiary && !beneficiary.mayCommit) return BENEFICIARY_NOT_INVITED_MESSAGE;
  if (organizer && !organizer.limits) return GOAL_LIMITS_NOT_SET_MESSAGE;
  if (organizer?.limits && targetAmount > organizer.limits.maxCircleFunds) return GOAL_FUNDS_OVER_LIMIT_MESSAGE;
  return null;
}

/** Why the contract would refuse this contribution, or null. */
export function contributeToGoalRefusal(
  reading: LaunchLimitsReading | null,
  args: { amount: bigint; totalRaised: bigint },
): string | null {
  if (!reading) return null;
  if (!reading.mayCommit) return NOT_INVITED_MESSAGE;
  if (!reading.limits) return GOAL_LIMITS_NOT_SET_MESSAGE;
  if (args.amount > reading.limits.maxContribution) return CONTRIBUTION_OVER_LIMIT_MESSAGE;
  if (args.totalRaised + args.amount > reading.limits.maxCircleFunds) return GOAL_FUNDS_OVER_LIMIT_MESSAGE;
  return null;
}

/** A failed goal transaction in plain words. The shared limits copy (114, 116) talks about circles. */
export function goalErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/Identifier\("njangi_price_validator"\)[\s\S]*?\}\s*,\s*114\s*\)/.test(raw)) return GOAL_LIMITS_NOT_SET_MESSAGE;
  if (/Identifier\("njangi_price_validator"\)[\s\S]*?\}\s*,\s*116\s*\)/.test(raw)) return GOAL_FUNDS_OVER_LIMIT_MESSAGE;
  return moveAbortUserMessage(error)
    ?? insufficientBalanceUserMessage(error)
    ?? (raw && !raw.includes('MoveAbort') ? raw : fallback);
}
