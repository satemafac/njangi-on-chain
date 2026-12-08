/**
 * Join page: plain coin chip and organizer row (src/lib/join-page-labels.ts).
 *
 * The 2026-12-08 phone walk found a "USD SETTLEMENT" chip (nothing settles in
 * dollars; the circle pays in its coin) and a "Circle admin 0x…" row.
 * Synthetic addresses and names only.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';
import { DICTIONARIES } from '@/lib/i18n';
import { joinOrganizerRow, joinPaysInCoin } from '@/lib/join-page-labels';

const ORGANIZER = `0x${'a'.repeat(64)}`;
const MEMBER = `0x${'b'.repeat(64)}`;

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

describe('joinOrganizerRow', () => {
  it('shows the organizer their own name from sign-in', () => {
    expect(joinOrganizerRow({ organizerAddress: ORGANIZER, viewerAddress: ORGANIZER, viewerName: ' Test Organizer ' }))
      .toEqual({ kind: 'name', name: 'Test Organizer' });
  });

  it('says "You" to an organizer with no name on file', () => {
    expect(joinOrganizerRow({ organizerAddress: ORGANIZER, viewerAddress: ORGANIZER, viewerName: null }))
      .toEqual({ kind: 'you' });
  });

  it('matches the organizer address in any letter case', () => {
    expect(joinOrganizerRow({ organizerAddress: ORGANIZER.toUpperCase(), viewerAddress: ORGANIZER }))
      .toEqual({ kind: 'you' });
  });

  it('leaves the row out for anyone else, and when signed out', () => {
    expect(joinOrganizerRow({ organizerAddress: ORGANIZER, viewerAddress: MEMBER, viewerName: 'Test Member' })).toBeNull();
    expect(joinOrganizerRow({ organizerAddress: ORGANIZER, viewerAddress: null })).toBeNull();
    expect(joinOrganizerRow({ organizerAddress: '', viewerAddress: ORGANIZER })).toBeNull();
  });
});

describe('join page wording', () => {
  const en = DICTIONARIES.en as Record<string, string>;
  const fr = DICTIONARIES.fr as Record<string, string>;
  const page = readFileSync(
    path.resolve(__dirname, '../../pages/circle/[id]/join/index.tsx'),
    'utf8',
  );

  it('has plain chip and row labels in English and French', () => {
    expect(en['join.paysIn']).toBe('Pays in {coin}');
    expect(fr['join.paysIn']).toContain('{coin}');
    expect(en['join.organizer']).toBe('Organizer');
    expect(fr['join.organizer']).toBeTruthy();
    expect(en['join.circleAdmin']).toBeUndefined();
  });

  it('no longer says "settlement" or shows the organizer address', () => {
    const text = extractUserFacingText('join/index.tsx', page).map((segment) => segment.text);
    expect(text.filter((value) => /settlement/i.test(value))).toEqual([]);
    expect(page).not.toContain('formatAddress(circle.admin)');
    expect(page).not.toContain("t('join.circleAdmin')");
  });

  it('builds the chip and the row from the helpers', () => {
    expect(page).toContain("t('join.paysIn', { coin: joinPaysInCoin(circle.coin) as string })");
    expect(page).toMatch(/joinOrganizerRow\(\{ organizerAddress: circle\.admin, viewerAddress: userAddress, viewerName: account\?\.name \}\)/);
  });
});
