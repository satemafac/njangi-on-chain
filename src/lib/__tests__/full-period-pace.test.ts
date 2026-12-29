/**
 * One round, so one payout, per week, 2 weeks or month, whatever the member
 * count (njangi_core::next_round_time). On with the launch limits flag (the
 * fresh lineage), or on Testnet once the site calls v14 or later.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { isFullPeriodPace } from '@/lib/circle-pace';
import * as contractStatus from '@/lib/contract-status';
import {
  dayOfMonthHint,
  isOfferedFrequency,
  offeredFrequencies,
  payoutCadenceHint,
  payoutSpacingDays,
} from '@/lib/circle-quick-start';
import { circleScheduleSummary } from '@/lib/circle-schedule-summary';
import { DICTIONARIES, tIn } from '@/lib/i18n';

const KEY = 'NEXT_PUBLIC_LAUNCH_LIMITS_ENABLED';
const before = process.env[KEY];
afterAll(() => {
  if (before === undefined) delete process.env[KEY];
  else process.env[KEY] = before;
});

const summary = (cycleLength: number, cycleDay: number, members: number | null) =>
  circleScheduleSummary({ cycleLength, cycleDay, members, started: 'started' });

describe('with the new package', () => {
  beforeEach(() => {
    process.env[KEY] = 'true';
  });

  it('offers every week, every 2 weeks and every month', () => {
    expect(isFullPeriodPace()).toBe(true);
    expect(offeredFrequencies().map((o) => tIn('en', o.labelKey))).toEqual(['Every week', 'Every 2 weeks', 'Every month']);
    expect(isOfferedFrequency('quarterly')).toBe(false);
  });

  it('never divides the period by the member count', () => {
    for (const members of [3, 5, 12, 20]) {
      expect(summary(1, 1, members).roundsDue).toBe('Every month');
      expect(summary(3, 0, members).roundsDue).toBe('Every 2 weeks');
      expect(summary(0, 0, members).roundsDue).toBe('Every week');
      expect(payoutSpacingDays('monthly', members)).toBeNull();
    }
  });

  it('says how long a full turn takes', () => {
    expect(summary(0, 0, 5).fullTurn).toBe('Everyone gets one turn in about 5 weeks');
    expect(summary(3, 0, 5).fullTurn).toBe('Everyone gets one turn in about 10 weeks');
    expect(summary(1, 1, 5).fullTurn).toBe('Everyone gets one turn in about 5 months');
    expect(summary(1, 1, null).fullTurn).toBeNull();
  });

  it('names the day', () => {
    expect(summary(1, 1, 5).sentence).toBe(
      'A round is due every month on the 1st. With 5 members, everyone gets one turn in about 5 months. ' +
        'The member whose turn it is can collect the pot as soon as everyone has paid.',
    );
    expect(summary(3, 4, 5).sentence).toContain('A round is due every 2 weeks on a Friday.');
  });

  it('the create screen hints fill in completely, in English and French', () => {
    for (const locale of ['en', 'fr'] as const) {
      for (const frequency of ['weekly', 'bi-weekly', 'monthly'] as const) {
        const hint = payoutCadenceHint(frequency, 5, 15, locale)!;
        expect(DICTIONARIES[locale][hint.key]).toBeDefined();
        expect(tIn(locale, hint.key, hint.vars)).not.toMatch(/[{}]/);
      }
      expect(DICTIONARIES[locale][dayOfMonthHint('monthly', 5, locale)!.key]).toBeDefined();
    }
  });
});

describe('with the v13 package', () => {
  it('nothing changes', () => {
    delete process.env[KEY];
    expect(offeredFrequencies().map((o) => o.value)).toEqual(['weekly', 'monthly', 'quarterly']);
    expect(summary(1, 1, 3).roundsDue).toBe('About every 10 days');
  });
});

it('the contract steps one full period, not a share of it', () => {
  const circles = readFileSync(join(process.cwd(), 'move/sources/njangi_circles.move'), 'utf8');
  expect(circles).toContain('core::next_round_time(cycle_length, cycle_day, circle.next_payout_time, now)');
  expect(circles).not.toMatch(/\/ rotation_len/);
});

describe('on Testnet without the launch limits', () => {
  beforeEach(() => {
    delete process.env[KEY];
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const siteCalls = (network: 'testnet' | 'mainnet', version: number | null) =>
    jest.spyOn(contractStatus, 'getSiteContractStatus').mockReturnValue({
      network,
      current: version === null ? null : { version },
    } as unknown as contractStatus.SiteContractStatus);

  it.each([
    ['testnet', 13, false],
    ['testnet', 14, true],
    ['testnet', 15, true],
    ['testnet', null, false],
    ['mainnet', 14, false],
  ] as const)('%s at version %s: %s', (network, version, expected) => {
    siteCalls(network, version);
    expect(isFullPeriodPace()).toBe(expected);
  });
});
