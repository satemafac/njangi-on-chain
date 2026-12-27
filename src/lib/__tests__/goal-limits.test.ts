import {
  BENEFICIARY_NOT_INVITED_MESSAGE,
  contributeToGoalRefusal,
  GOAL_FUNDS_OVER_LIMIT_MESSAGE,
  GOAL_LIMITS_NOT_SET_MESSAGE,
  goalDateInDays,
  goalDateMs,
  goalErrorMessage,
  goalTerms,
  MAX_GOAL_DAYS,
  openGoalRefusal,
} from '../goal-limits';
import { CONTRIBUTION_OVER_LIMIT_MESSAGE, NOT_INVITED_MESSAGE } from '../launch-limits-copy';

const NOW = new Date('2027-01-05T12:00:00').getTime();
const DOLLAR = 1_000_000n;
const CONTRACT_MAX_MS = 31_622_400_000; // MAX_GOAL_DURATION_MS in njangi_goal_pool.move
const invited = { mayCommit: true, limits: { maxContribution: 100n * DOLLAR, maxCircleFunds: 1000n * DOLLAR } };
const uninvited = { ...invited, mayCommit: false };

describe('goalTerms', () => {
  it('refunds an amount goal that falls short unless the organizer chose otherwise', () => {
    const end = BigInt(goalDateMs('2027-02-01'));
    expect(goalTerms({ goalType: 'amount', targetAmountUSD: 300, byDate: '2027-02-01' }, NOW)).toEqual({
      goalKind: 0, targetAmount: 300n * DOLLAR, targetDateMs: 0n, deadlineMs: end,
    });
    expect(
      goalTerms({ goalType: 'amount', targetAmountUSD: 300, byDate: '2027-02-01', byDateBehavior: 'release' }, NOW),
    ).toEqual({ goalKind: 2, targetAmount: 300n * DOLLAR, targetDateMs: end, deadlineMs: 0n });
  });

  it('gives a date goal no deadline and no target', () => {
    expect(goalTerms({ goalType: 'date', targetDate: '2027-02-01' }, NOW)).toEqual({
      goalKind: 1, targetAmount: 0n, targetDateMs: BigInt(goalDateMs('2027-02-01')), deadlineMs: 0n,
    });
  });

  it('refuses an amount goal without a date: the contract would (523)', () => {
    expect(goalTerms({ goalType: 'amount', targetAmountUSD: 300 }, NOW)).toEqual({
      errors: ['Pick the date to reach your goal by'],
    });
  });

  it.each([undefined, 0, -5, NaN, 0.001])('refuses a target of %s', (targetAmountUSD) => {
    expect(goalTerms({ goalType: 'amount', targetAmountUSD, byDate: '2027-02-01' }, NOW)).toEqual({
      errors: ['Set a target amount greater than 0'],
    });
  });

  it('refuses a past date and one over a year away', () => {
    expect(goalTerms({ goalType: 'date', targetDate: '2027-01-04' }, NOW)).toHaveProperty('errors');
    expect(goalTerms({ goalType: 'date', targetDate: '2028-02-01' }, NOW)).toHaveProperty('errors');
  });

  it('keeps the last day the form offers within what the contract accepts', () => {
    for (const time of ['00:00:01', '12:00:00', '23:59:58']) {
      const now = new Date(`2027-01-05T${time}`).getTime();
      const terms = goalTerms({ goalType: 'date', targetDate: goalDateInDays(MAX_GOAL_DAYS, now) }, now);
      expect(terms).not.toHaveProperty('errors');
      expect(Number((terms as { targetDateMs: bigint }).targetDateMs) - now).toBeLessThanOrEqual(CONTRACT_MAX_MS);
    }
  });
});

it('ends a goal at the end of the picked day, where the member is', () => {
  const end = new Date(goalDateMs('2027-01-10'));
  expect([end.getFullYear(), end.getMonth(), end.getDate(), end.getHours()]).toEqual([2027, 0, 10, 23]);
  expect(goalDateMs('')).toBeNaN();
});

describe('refusals before signing', () => {
  const open = { organizer: invited, beneficiary: invited, targetAmount: 1000n * DOLLAR };
  it('lets a goal at the limit through and names each refusal', () => {
    expect(openGoalRefusal(open)).toBeNull();
    expect(openGoalRefusal({ ...open, targetAmount: 1000n * DOLLAR + 1n })).toBe(GOAL_FUNDS_OVER_LIMIT_MESSAGE);
    expect(openGoalRefusal({ ...open, organizer: uninvited })).toBe(NOT_INVITED_MESSAGE);
    expect(openGoalRefusal({ ...open, beneficiary: uninvited })).toBe(BENEFICIARY_NOT_INVITED_MESSAGE);
    expect(openGoalRefusal({ ...open, organizer: { mayCommit: true, limits: null } })).toBe(GOAL_LIMITS_NOT_SET_MESSAGE);
  });

  it('never blocks on a reading it does not have', () => {
    expect(openGoalRefusal({ ...open, organizer: null, beneficiary: null })).toBeNull();
    expect(contributeToGoalRefusal(null, { amount: 10n ** 12n, totalRaised: 0n })).toBeNull();
  });

  it('checks a contribution by itself and with what the pot already holds', () => {
    const at = (amount: bigint, totalRaised: bigint) => contributeToGoalRefusal(invited, { amount, totalRaised });
    expect(at(100n * DOLLAR, 900n * DOLLAR)).toBeNull();
    expect(at(100n * DOLLAR + 1n, 0n)).toBe(CONTRIBUTION_OVER_LIMIT_MESSAGE);
    expect(at(100n * DOLLAR, 900n * DOLLAR + 1n)).toBe(GOAL_FUNDS_OVER_LIMIT_MESSAGE);
    expect(contributeToGoalRefusal(uninvited, { amount: 1n, totalRaised: 0n })).toBe(NOT_INVITED_MESSAGE);
  });
});

describe('goalErrorMessage', () => {
  const abort = (moduleName: string, code: number) =>
    new Error(`MoveAbort(MoveLocation { module: ModuleId { address: 0x1, name: Identifier("${moduleName}") }, function: 1 }, ${code}) in command 0`);
  it('speaks of a goal, not a circle, and never shows a raw abort', () => {
    expect(goalErrorMessage(abort('njangi_price_validator', 116), 'x')).toBe(GOAL_FUNDS_OVER_LIMIT_MESSAGE);
    expect(goalErrorMessage(abort('njangi_price_validator', 113), 'x')).toBe(NOT_INVITED_MESSAGE);
    expect(goalErrorMessage(abort('njangi_goal_pool', 525), 'x')).toContain('date has passed');
    expect(goalErrorMessage(abort('njangi_goal_pool', 503), 'fallback')).toBe('fallback');
    expect(goalErrorMessage(new Error('Sign in again.'), 'x')).toBe('Sign in again.');
  });
});
