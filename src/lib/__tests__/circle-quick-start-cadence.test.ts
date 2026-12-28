/**
 * What "Every month" means on the create form. The contract schedules the
 * first date on the chosen day of the month, then moves each next one 30
 * days ÷ members on (90 for "Every 3 months"), with no move to a calendar
 * day. With 3 members that is the 1st, the 11th, the 21st: the whole circle
 * goes around once a month, not one payout a month.
 *
 * Those dates are DUE dates: a round is due at the later of its scheduled
 * date and a week after it opens (njangi_cycle_escrow MIN_ROUND_WINDOW_MS).
 * Payout is pull-only: once everyone has paid, the member whose turn it is
 * can collect the pot. So due dates are never closer than about a week:
 * with 5 or more members a monthly circle takes about as many weeks as
 * members to go around.
 *
 * "Every 2 weeks" is no longer offered: each date is moved forward to the
 * chosen weekday, so with 3 or more members it falls every week.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  MAX_MEMBERS,
  MIN_MEMBERS,
  MIN_ROUND_WINDOW_DAYS,
  QUICK_START_FREQUENCIES,
  dayOfMonthHint,
  formatDayOfMonth,
  isOfferedFrequency,
  payoutCadenceHint,
  payoutSpacingDays,
  roundDueSpacingDays,
  roundToHalfDay,
} from '@/lib/circle-quick-start';
import { DICTIONARIES, tIn, textLocaleFor } from '@/lib/i18n';

const page = readFileSync(join(process.cwd(), 'src/pages/create-circle.tsx'), 'utf8');
const escrowMove = readFileSync(join(process.cwd(), 'move/sources/njangi_cycle_escrow.move'), 'utf8');
const MS_PER_DAY = 86_400_000;

describe('payoutSpacingDays mirrors the contract', () => {
  it('lap days ÷ members', () => {
    expect(payoutSpacingDays('monthly', 3)).toBe(10);
    expect(payoutSpacingDays('monthly', 4)).toBe(7.5);
    expect(payoutSpacingDays('monthly', 20)).toBe(1.5);
    expect(payoutSpacingDays('quarterly', 3)).toBe(30);
  });

  it('matches the contract\'s integer milliseconds for every member count', () => {
    for (let members = MIN_MEMBERS; members <= MAX_MEMBERS; members += 1) {
      // njangi_circles.move: core::ms_per_day() * 30 / rotation_len (90 for quarterly)
      expect(Math.abs(payoutSpacingDays('monthly', members)! * MS_PER_DAY - Math.floor((MS_PER_DAY * 30) / members))).toBeLessThan(1);
      expect(Math.abs(payoutSpacingDays('quarterly', members)! * MS_PER_DAY - Math.floor((MS_PER_DAY * 90) / members))).toBeLessThan(1);
    }
  });

  it('has nothing to say for weekly cadences or a count outside the contract range', () => {
    expect(payoutSpacingDays('weekly', 3)).toBeNull();
    expect(payoutSpacingDays('bi-weekly', 3)).toBeNull();
    expect(payoutSpacingDays('monthly', 2)).toBeNull();
    expect(payoutSpacingDays('monthly', 21)).toBeNull();
    expect(payoutSpacingDays('monthly', Number.NaN)).toBeNull();
  });

  it('rounds to the nearest half day for display', () => {
    expect(roundToHalfDay(30 / 7)).toBe(4.5);
    expect(roundToHalfDay(30 / 8)).toBe(4);
    expect(roundToHalfDay(1.5)).toBe(1.5);
  });
});

describe('round due dates are never closer than the week each round gets', () => {
  it('MIN_ROUND_WINDOW_DAYS is the contract\'s MIN_ROUND_WINDOW_MS, and the due date is the later of the two', () => {
    const constant = /const MIN_ROUND_WINDOW_MS: u64 = ([\d\s*]+);/.exec(escrowMove);
    expect(constant).not.toBeNull();
    const ms = constant![1].split('*').reduce((product, factor) => product * Number(factor.trim()), 1);
    expect(ms).toBe(MIN_ROUND_WINDOW_DAYS * MS_PER_DAY);
    expect(escrowMove).toContain('let earliest_due_ms = opened_at_ms + MIN_ROUND_WINDOW_MS;');
    expect(escrowMove).toContain(
      'let due_at_ms = if (scheduled_due_ms > earliest_due_ms) { scheduled_due_ms } else { earliest_due_ms };',
    );
  });

  it('floors the spacing at a week', () => {
    expect(roundDueSpacingDays('monthly', 4)).toBe(7.5);
    expect(roundDueSpacingDays('monthly', 5)).toBe(7);
    expect(roundDueSpacingDays('quarterly', 12)).toBe(7.5);
    expect(roundDueSpacingDays('quarterly', 13)).toBe(7);
    expect(roundDueSpacingDays('weekly', 5)).toBeNull();
  });

  it('switches to the week-paced sentence exactly where the floor takes over', () => {
    expect(payoutCadenceHint('monthly', 4, 1, 'en')!.key).toBe('create.frequencyHint.monthly');
    expect(payoutCadenceHint('monthly', 5, 1, 'en')!.key).toBe('create.frequencyHint.monthlyWeekly');
    expect(payoutCadenceHint('quarterly', 12, 1, 'en')!.key).toBe('create.frequencyHint.quarterly');
    expect(payoutCadenceHint('quarterly', 13, 1, 'en')!.key).toBe('create.frequencyHint.quarterlyWeekly');
  });
});

describe('the words', () => {
  const en = (frequency: 'monthly' | 'quarterly', members: number, day: number) => {
    const hint = payoutCadenceHint(frequency, members, day, 'en')!;
    return tIn('en', hint.key, hint.vars);
  };

  it('monthly, rounds a week or more apart: everyone gets one turn in about a month', () => {
    expect(en('monthly', 3, 1)).toBe(
      'With 3 members, a round is due about every 10 days, so everyone gets one turn in about a month. The first round is due on or after the 1st. The member whose turn it is can collect the pot as soon as everyone has paid.',
    );
    expect(en('monthly', 4, 15)).toContain('a round is due about every 7.5 days');
    expect(en('monthly', 4, 15)).toContain('The first round is due on or after the 15th.');
  });

  it('monthly, closer than a week: the week sets the pace', () => {
    expect(en('monthly', 8, 22)).toBe(
      'Each round gives members at least a week to pay, so with 8 members a round is due about every week and everyone gets one turn in about 8 weeks. The first round is due on or after the 22nd. The member whose turn it is can collect the pot as soon as everyone has paid.',
    );
  });

  it('quarterly: the same two shapes, in about 3 months', () => {
    expect(en('quarterly', 3, 1)).toBe(
      'With 3 members, a round is due about every 30 days, so everyone gets one turn in about 3 months. The first round is due on or after the 1st of a month 1 to 3 months after the circle starts. The member whose turn it is can collect the pot as soon as everyone has paid.',
    );
    expect(en('quarterly', 13, 1)).toContain('a round is due about every week and everyone gets one turn in about 13 weeks.');
  });

  it('says due dates and that the recipient collects, never a payout every few days or one payout per month', () => {
    for (let members = MIN_MEMBERS; members <= MAX_MEMBERS; members += 1) {
      for (const frequency of ['monthly', 'quarterly'] as const) {
        const text = en(frequency, members, 1);
        expect(text).toMatch(/a round is due about every (week|\d+(\.5)? days)/);
        const days = /about every ([\d.]+) days/.exec(text);
        if (days) expect(Number(days[1])).toBeGreaterThanOrEqual(MIN_ROUND_WINDOW_DAYS);
        expect(text).not.toMatch(/payout about every|per month|each month|every month on/i);
        // Payout is pull-only: the recipient collects; nothing pays out by itself.
        expect(text).toContain('The member whose turn it is can collect the pot as soon as everyone has paid.');
        expect(text).not.toMatch(/pays out/i);
        expect(text).toContain('The first round is due on or after the 1st');
      }
    }
  });

  it('French uses its own number and day forms', () => {
    const hint = payoutCadenceHint('monthly', 4, 1, 'fr')!;
    expect(tIn('fr', hint.key, hint.vars)).toBe(
      'Avec 4 membres, un tour arrive à échéance environ tous les 7,5 jours : chacun a donc son tour en un mois environ. Le premier tour arrive à échéance au plus tôt le 1er. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    );
  });

  it('a locale without the sentence gets it in English, numbers included', () => {
    expect(textLocaleFor('create.frequencyHint.monthly', 'fr')).toBe('fr');
    expect(textLocaleFor('create.frequencyHint.monthly', 'sw')).toBe('en');
  });

  it('day ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map((day) => formatDayOfMonth(day, 'en'))).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '28th',
    ]);
    expect([1, 15].map((day) => formatDayOfMonth(day, 'fr'))).toEqual(['1er', '15']);
  });

  it('the Day of Month tooltip: the first round is due on this day, or a week after it opens', () => {
    const hint = dayOfMonthHint('monthly', 3, 'en')!;
    expect(tIn('en', hint.key, hint.vars)).toBe(
      'The first round is due on this day after the circle starts, or a week after it opens if that’s later. The next rounds are due about every 10 days until everyone has had a turn.',
    );
    expect(dayOfMonthHint('monthly', 8, 'en')!.vars.days).toBe('7');
    expect(dayOfMonthHint('weekly', 3, 'en')).toBeNull();
  });

  it('EN and FR carry every new key with its placeholders', () => {
    for (const locale of ['en', 'fr'] as const) {
      const dict = DICTIONARIES[locale];
      for (const key of ['create.frequencyHint.monthly', 'create.frequencyHint.quarterly']) {
        expect(dict[key]).toEqual(expect.stringContaining('{members}'));
        expect(dict[key]).toEqual(expect.stringContaining('{days}'));
        expect(dict[key]).toEqual(expect.stringContaining('{day}'));
      }
      for (const key of ['create.frequencyHint.monthlyWeekly', 'create.frequencyHint.quarterlyWeekly']) {
        expect(dict[key]).toEqual(expect.stringContaining('{members}'));
        expect(dict[key]).toEqual(expect.stringContaining('{day}'));
      }
      expect(dict['create.dayOfMonthHint']).toEqual(expect.stringContaining('{days}'));
      expect(dict['create.frequencyBiweeklyRetired']).toBeDefined();
    }
  });
});

describe('the "How often" picker', () => {
  it('offers exactly weekly, monthly and quarterly', () => {
    expect(QUICK_START_FREQUENCIES.map((option) => option.value)).toEqual(['weekly', 'monthly', 'quarterly']);
    expect(isOfferedFrequency('bi-weekly')).toBe(false);
  });

  it('existing bi-weekly circles still map to cycle_length 3', () => {
    expect(page).toContain("'bi-weekly': 3,");
  });

  it('lays the three options out in one row', () => {
    expect(page).toContain('role="radiogroup" aria-label={t(\'create.frequencyLabel\')} className="grid grid-cols-3 gap-2"');
  });

  it('shows the hint under it, and moves a saved bi-weekly form to weekly with a note', () => {
    expect(page).toContain('{cadenceHintText ? <p className="text-base leading-relaxed text-soot-2">{cadenceHintText}</p> : null}');
    expect(page).toMatch(/isOfferedFrequency\(parsed\.cycleLength\)\s*\?\s*\{ \.\.\.parsed, autoReleaseDelayMs: [^\n]+ \}\s*:\s*isFullPeriodPace\(\)\s*\?[^:]*\{[\s\S]{0,400}?\}\s*:\s*\{\s*\.\.\.parsed,\s*cycleLength: 'weekly',/);
    expect(page).toContain("if (restored.cycleLength !== parsed.cycleLength) setBiweeklyDraftMoved(true);");
    expect(page).toContain("fullPeriodPace ? 'create.frequencyQuarterlyRetired' : 'create.frequencyBiweeklyRetired'");
    expect(page).toContain('{t(draftMovedKey)}');
  });
});

describe('the rest of the create page', () => {
  it('the Day of Month tooltip uses the hint, and the old sentence only when there is none', () => {
    expect(page).toContain(
      "<p>{dayOfMonthHintText ?? 'Select which day of the month contributions are due (or meetings occur)'}</p>",
    );
  });

  it('the invite email says "each round" and describes the schedule', () => {
    expect(page).not.toContain('per ${formData.cycleLength}');
    expect(page).toContain('.toFixed(2)} each round');
    expect(page).toContain('• Schedule: ${emailScheduleLine()}');
    expect(page).toContain("return hint ? tIn('en', hint.key, hint.vars) : `${formData.cycleLength} contributions`;");
  });

  it('the invite email never says payouts happen by themselves: the member collects', () => {
    const email = /const body = `Hi there!([\s\S]*?)`;/.exec(page);
    expect(email).not.toBeNull();
    const body = email![1];
    expect(body).not.toMatch(/automated/i);
    expect(body).toContain('✓ On your turn, you collect the pot straight to your own wallet');
    expect(body).toContain('to make it transparent and secure.');
  });
});
