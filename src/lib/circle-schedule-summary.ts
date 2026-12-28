// circle-schedule-summary.ts — what a circle's schedule means, in plain words,
// for the circle page (header, chip and "Rounds due" tile).
//
// The circle object's cycle_length says "Monthly (1st)", which members read
// as "everyone pays on the 1st of each month". The contract does something
// else (circle-quick-start.ts has the full account, from #249):
//
// - Monthly and quarterly: after each collect, the next round is scheduled
//   30 (90) days ÷ members later, so the whole circle goes around once a
//   month (3 months). The first one is scheduled on the chosen day after
//   Start; for quarterly, in a month 1 to 3 months after Start.
// - Weekly (and "Every 2 weeks", no longer offered): each date is moved
//   forward to the chosen weekday, so with 2 or more members a round is
//   scheduled every week.
// - A round is due at the later of its scheduled date and a week after it
//   opens (njangi_cycle_escrow MIN_ROUND_WINDOW_MS), so due dates are never
//   closer than about a week.
// - Payout is pull-only: once everyone has paid, the member whose turn it is
//   can collect the pot.
//
// All of that is the v13 testnet package. With isFullPeriodPace on, a round is
// scheduled one full period after the last, whatever the member count
// (njangi_core::next_round_time): see fullPeriodSummary.
//
// The member count is the one the contract divides by: the circle's members
// once it has started (activate_circle requires the rotation to be every
// member), or the size it was set up for before then.

import { isFullPeriodPace } from '../config/feature-flags';
import {
  MAX_MEMBERS,
  MIN_MEMBERS,
  MIN_ROUND_WINDOW_DAYS,
  formatDayOfMonth,
  roundDueSpacingDays,
  roundToHalfDay,
} from './circle-quick-start';

/** The app's existing collect sentence (landing page step 3, the round panel, #249). */
export const COLLECT_SENTENCE =
  'The member whose turn it is can collect the pot as soon as everyone has paid.';

export interface CircleScheduleInput {
  /** The circle's cycle_length: 0 weekly, 1 monthly, 2 quarterly, 3 "every 2 weeks". */
  cycleLength: number;
  /** The circle's cycle_day: 0–6 (Monday first) or 1–28. */
  cycleDay: number;
  /** Members the contract divides by; null when it could not be read. */
  members: number | null;
  /** Whether the circle has started; only a never-started circle gets its first date. */
  started: 'never-started' | 'started' | 'unknown';
}

export interface CircleSchedule {
  /** For the "Rounds due" tile and the chip: "About every 10 days", "About every week". */
  roundsDue: string;
  /** "Everyone gets one turn in about a month"; null when the member count is unknown. */
  fullTurn: string | null;
  /** The header's sentences: when rounds are due, the first date before Start, who collects. */
  sentence: string;
}

function knownMembers(members: number | null): number | null {
  return typeof members === 'number' && Number.isInteger(members) && members >= MIN_MEMBERS && members <= MAX_MEMBERS
    ? members
    : null;
}

function daysText(days: number): string {
  return new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(roundToHalfDay(days));
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** cycle_length → the period between rounds, in words and as a count of weeks or months. */
const FULL_PERIODS: Record<number, { every: string; unit: 'week' | 'month'; count: number }> = {
  0: { every: 'every week', unit: 'week', count: 1 },
  1: { every: 'every month', unit: 'month', count: 1 },
  2: { every: 'every 3 months', unit: 'month', count: 3 },
  3: { every: 'every 2 weeks', unit: 'week', count: 2 },
};

/** One round, so one payout, per period (njangi_core::next_round_time). */
function fullPeriodSummary(input: CircleScheduleInput): CircleSchedule {
  const { every, unit, count } = FULL_PERIODS[input.cycleLength] ?? FULL_PERIODS[0];
  const members = knownMembers(input.members);
  const day =
    unit === 'week'
      ? WEEKDAYS[input.cycleDay] ?? null
      : input.cycleDay >= 1 && input.cycleDay <= 28
        ? `the ${formatDayOfMonth(input.cycleDay, 'en')}`
        : null;
  const on = day ? ` on ${unit === 'week' ? 'a ' : ''}${day}` : '';
  const fullTurn = members === null ? null : `Everyone gets one turn in about ${members * count} ${unit}s`;
  const turnSentence = members === null ? '' : ` With ${members} members, everyone gets one turn in about ${members * count} ${unit}s.`;
  const first =
    input.started === 'never-started'
      ? ' The first round may be due a little later, because every round gives members at least a week to pay.'
      : '';
  return {
    roundsDue: every.charAt(0).toUpperCase() + every.slice(1),
    fullTurn,
    sentence: `A round is due ${every}${on}.${turnSentence}${first} ${COLLECT_SENTENCE}`,
  };
}

export function circleScheduleSummary(input: CircleScheduleInput): CircleSchedule {
  if (isFullPeriodPace()) return fullPeriodSummary(input);
  const members = knownMembers(input.members);
  const monthlyOrQuarterly = input.cycleLength === 1 || input.cycleLength === 2;

  if (!monthlyOrQuarterly) {
    // Weekly, and the retired "every 2 weeks": a round about every week.
    const fullTurn = members !== null ? `Everyone gets one turn in about ${members} weeks` : null;
    const sentence =
      (members !== null
        ? `With ${members} members, a round is due about every week, so everyone gets one turn in about ${members} weeks.`
        : 'A round is due about every week.') +
      ` ${COLLECT_SENTENCE}`;
    return { roundsDue: 'About every week', fullTurn, sentence };
  }

  const quarterly = input.cycleLength === 2;
  const lap = quarterly ? 'about 3 months' : 'about a month';
  const day = input.cycleDay >= 1 && input.cycleDay <= 28 ? formatDayOfMonth(input.cycleDay, 'en') : null;
  const firstDate =
    input.started === 'never-started' && day !== null
      ? quarterly
        ? ` The first round is due on or after the ${day} of a month 1 to 3 months after the circle starts.`
        : ` The first round is due on or after the ${day}.`
      : '';

  if (members === null) {
    return {
      roundsDue: 'At least a week apart',
      fullTurn: null,
      sentence:
        `Each round gives members at least a week to pay.${firstDate} ${COLLECT_SENTENCE}`,
    };
  }

  const frequency = quarterly ? 'quarterly' : 'monthly';
  const due = roundDueSpacingDays(frequency, members) as number;
  const weekPaced = (quarterly ? 90 : 30) / members < MIN_ROUND_WINDOW_DAYS;

  if (weekPaced) {
    return {
      roundsDue: 'About every week',
      fullTurn: `Everyone gets one turn in about ${members} weeks`,
      sentence:
        `Each round gives members at least a week to pay, so with ${members} members a round is due about every week ` +
        `and everyone gets one turn in about ${members} weeks.${firstDate} ${COLLECT_SENTENCE}`,
    };
  }

  return {
    roundsDue: `About every ${daysText(due)} days`,
    fullTurn: `Everyone gets one turn in ${lap}`,
    sentence:
      `With ${members} members, a round is due about every ${daysText(due)} days, so everyone gets one turn in ${lap}.` +
      `${firstDate} ${COLLECT_SENTENCE}`,
  };
}

/** The member count the contract divides by: the members once started, the planned size before. */
export function scheduleMemberCount(circle: {
  started: 'never-started' | 'started' | 'unknown';
  currentMembers: number | null;
  maxMembers: number;
}): number | null {
  if (circle.started === 'started') return circle.currentMembers;
  if (circle.started === 'never-started') return circle.maxMembers;
  return null;
}
