/**
 * NJA-4877 — the round panel's progress ring reads "1 of 2 paid".
 *
 * Its centre printed the percentage over a hard-coded "Complete", so a
 * half-paid round read "50% COMPLETE". It now prints how many members have
 * paid out of how many are needed, over "paid".
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';
import { progressRingCount } from '@/lib/round-panel-labels';

describe('progressRingCount', () => {
  it('is the paid count out of the number needed', () => {
    expect(progressRingCount(1, 2)).toEqual({ paid: 1, required: 2, compact: false });
    expect(progressRingCount(2, 2)).toEqual({ paid: 2, required: 2, compact: false });
    expect(progressRingCount(0, 3)).toEqual({ paid: 0, required: 3, compact: false });
  });

  it('never shows more paid than needed, or a negative count', () => {
    expect(progressRingCount(5, 2)).toEqual({ paid: 2, required: 2, compact: false });
    expect(progressRingCount(-1, 2).paid).toBe(0);
  });

  it('uses the smaller size once a count has two digits', () => {
    expect(progressRingCount(3, 12).compact).toBe(true);
    expect(progressRingCount(10, 10).compact).toBe(true);
  });

  it('reads "1 of 2" over "paid" in EN, and the same in FR', () => {
    const t = (lang: 'en' | 'fr', key: string, vars: Record<string, number> = {}) =>
      DICTIONARIES[lang][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k]));
    expect(`${t('en', 'escrow.ring.count', { paid: 1, required: 2 })} ${t('en', 'escrow.ring.caption')}`).toBe(
      '1 of 2 paid',
    );
    expect(t('fr', 'escrow.ring.count', { paid: 1, required: 2 })).toBe('1 sur 2');
    expect(DICTIONARIES.fr['escrow.ring.caption']).toBeTruthy();
  });

  it('the ring prints the count, not a percentage over "Complete"', () => {
    const panel = readFileSync(join(process.cwd(), 'src/components/CycleEscrowPanel.tsx'), 'utf8');
    expect(panel).toContain("t('escrow.ring.count', { paid: ringCount.paid, required: ringCount.required })");
    expect(panel).toContain("{t('escrow.ring.caption')}");
    expect(panel).not.toMatch(/>\s*Complete\s*</);
    expect(panel).not.toContain('{`${progressPercentage}%`}');
  });
});
