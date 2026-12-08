/**
 * Join page: a plain coin chip and no organizer address (src/lib/join-page-labels.ts).
 *
 * The 2026-12-08 phone walk found a "USD SETTLEMENT" chip (nothing settles in
 * dollars; the circle pays in its coin) and a "Circle admin 0x…" row.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';
import { DICTIONARIES } from '@/lib/i18n';
import { joinPaysInCoin } from '@/lib/join-page-labels';

describe('joinPaysInCoin', () => {
  it('names the coin the circle pays in', () => {
    expect(joinPaysInCoin('USDC')).toBe('USDC');
    expect(joinPaysInCoin('SUI')).toBe('SUI');
  });

  it('leaves the chip out when the coin could not be read', () => {
    expect(joinPaysInCoin(null)).toBeNull();
    expect(joinPaysInCoin(undefined)).toBeNull();
  });
});

describe('join page wording', () => {
  const en = DICTIONARIES.en as Record<string, string>;
  const fr = DICTIONARIES.fr as Record<string, string>;
  const page = readFileSync(
    path.resolve(__dirname, '../../pages/circle/[id]/join/index.tsx'),
    'utf8',
  );

  it('has a plain chip label in English and French, and no "Circle admin" label', () => {
    expect(en['join.paysIn']).toBe('Pays in {coin}');
    expect(fr['join.paysIn']).toContain('{coin}');
    expect(en['join.circleAdmin']).toBeUndefined();
    expect(fr['join.circleAdmin']).toBeUndefined();
  });

  it('no longer says "settlement" or shows the organizer address', () => {
    const text = extractUserFacingText('join/index.tsx', page).map((segment) => segment.text);
    expect(text.filter((value) => /settlement/i.test(value))).toEqual([]);
    expect(page).not.toContain('formatAddress(circle.admin)');
    expect(page).not.toContain("t('join.circleAdmin')");
  });

  it('builds the chip from the helper', () => {
    expect(page).toContain("t('join.paysIn', { coin: joinPaysInCoin(circle.coin) as string })");
  });

  it('renders no organizer row: there is no name to show, and never the address', () => {
    // The organizer is sent to the circle page before the details render, and
    // nobody else has a name source for them, so the row has no viewer.
    expect(page).not.toMatch(/\{\s*circle\.admin\s*\}/);
    expect(page).not.toMatch(/(?:formatAddress|shortenAddress)\(circle\.admin\)/);
  });
});
