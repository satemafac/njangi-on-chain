/**
 * What "Every month" means on the create form. The contract sets the first
 * payout on the chosen day of the month, then moves each next one 30 days ÷
 * members on (90 for "Every 3 months"), with no move to a calendar day. With
 * 3 members that is the 1st, the 11th, the 21st: the whole circle goes
 * around once a month, not one payout a month. "Every 2 weeks" is no longer
 * offered: each payout is moved forward to the chosen weekday, so with 3 or
 * more members it pays out every week.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  MAX_MEMBERS,
  MIN_MEMBERS,
  QUICK_START_FREQUENCIES,
  dayOfMonthHint,
  formatDayOfMonth,
  isOfferedFrequency,
  payoutCadenceHint,
  payoutSpacingDays,
  roundToHalfDay,
} from '@/lib/circle-quick-start';
import { DICTIONARIES, tIn, textLocaleFor } from '@/lib/i18n';

const page = readFileSync(join(process.cwd(), 'src/pages/create-circle.tsx'), 'utf8');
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

describe('the words', () => {
  const en = (frequency: 'monthly' | 'quarterly', members: number, day: number) => {
    const hint = payoutCadenceHint(frequency, members, day, 'en')!;
    return tIn('en', hint.key, hint.vars);
  };

  it('monthly: the whole circle goes around once a month', () => {
    expect(en('monthly', 3, 1)).toBe(
      'The whole circle goes around once a month. With 3 members, that’s a payout about every 10 days, starting on the 1st.',
    );
    expect(en('monthly', 4, 15)).toContain('about every 7.5 days, starting on the 15th.');
    expect(en('monthly', 20, 22)).toContain('about every 1.5 days, starting on the 22nd.');
  });

  it('quarterly: the whole circle goes around once every 3 months', () => {
    expect(en('quarterly', 3, 1)).toBe(
      'The whole circle goes around once every 3 months. With 3 members, that’s a payout about every 30 days, starting on the 1st of a month 1 to 3 months after the circle starts.',
    );
  });

  it('never claims one payout per month or a fixed day after the first', () => {
    for (let members = MIN_MEMBERS; members <= MAX_MEMBERS; members += 1) {
      for (const frequency of ['monthly', 'quarterly'] as const) {
        const text = en(frequency, members, 1);
        expect(text).toMatch(/about every [\d.]+ days/);
        expect(text).not.toMatch(/per month|each month|every month on/i);
      }
    }
  });

  it('French uses its own number and day forms', () => {
    const hint = payoutCadenceHint('monthly', 4, 1, 'fr')!;
    expect(tIn('fr', hint.key, hint.vars)).toBe(
      'Tout le cercle fait un tour par mois. Avec 4 membres, cela fait un versement environ tous les 7,5 jours, à partir du 1er.',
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

  it('the Day of Month tooltip: this day is the first payout\'s', () => {
    const hint = dayOfMonthHint('monthly', 3, 'en')!;
    expect(tIn('en', hint.key, hint.vars)).toBe(
      'The first payout falls on this day, after the circle starts. The next ones follow about every 10 days until everyone has been paid once.',
    );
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
    expect(page).toContain('{cadenceHintText ? <p className="text-xs text-gray-500">{cadenceHintText}</p> : null}');
    expect(page).toMatch(/isOfferedFrequency\(parsed\.cycleLength\)\s*\?\s*parsed\s*:\s*\{\s*\.\.\.parsed,\s*cycleLength: 'weekly',/);
    expect(page).toContain("if (restored !== parsed) setBiweeklyDraftMoved(true);");
    expect(page).toContain("{t('create.frequencyBiweeklyRetired')}");
  });
});

describe('the rest of the create page', () => {
  it('the Day of Month tooltip says the day is the first payout\'s', () => {
    expect(page).toContain('<p>{dayOfMonthHintText}</p>');
    expect(page).not.toContain('Select which day of the month contributions are due (or meetings occur)');
  });

  it('the invite email says "each round" and describes the schedule', () => {
    expect(page).not.toContain('per ${formData.cycleLength}');
    expect(page).toContain('.toFixed(2)} each round');
    expect(page).toContain('• Schedule: ${emailScheduleLine()}');
    expect(page).toContain("return hint ? tIn('en', hint.key, hint.vars) : `${formData.cycleLength} contributions`;");
  });
});
