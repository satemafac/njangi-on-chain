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
import { JOIN_CLOSED_COPY, joinPaysInCoin } from '@/lib/join-page-labels';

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

describe('join page: "organizer", and when joining is open, without "cycle"', () => {
  const en = DICTIONARIES.en as Record<string, string>;
  const fr = DICTIONARIES.fr as Record<string, string>;
  const page = readFileSync(
    path.resolve(__dirname, '../../pages/circle/[id]/join/index.tsx'),
    'utf8',
  );
  const move = readFileSync(
    path.resolve(__dirname, '../../../move/sources/njangi_circles.move'),
    'utf8',
  );

  it('says "organizer" in the intro, in English and French', () => {
    expect(en['join.reviewTerms']).toContain('wait for approval from the organizer');
    expect(fr['join.reviewTerms']).toContain("l'approbation de l'organisateur");
    const joinKeys = Object.keys(en).filter((key) => key.startsWith('join.'));
    expect(joinKeys.length).toBeGreaterThan(0);
    for (const key of joinKeys) {
      expect(`${key}: ${en[key]}`).not.toMatch(/\badmin\b|\bcycles?\b/i);
      expect(`${key}: ${fr[key] ?? ''}`).not.toMatch(/administrat|\bcycles?\b/i);
    }
  });

  it('shows no "admin" or "cycle" anywhere in the page', () => {
    const text = extractUserFacingText('join/index.tsx', page).map((segment) => segment.text);
    expect(text.filter((value) => /\badmin\b|\bcycles?\b/i.test(value))).toEqual([]);
    for (const value of Object.values(JOIN_CLOSED_COPY)) {
      expect(value).not.toMatch(/\badmin\b|\bcycles?\b|inactive/i);
    }
  });

  it('closes requests in exactly the state the contract refuses approvals in', () => {
    // admin_approve_member and admin_approve_members both require
    // `!circle.is_active || circle.paused_after_cycle`.
    const approvalGuards = move.match(
      /assert!\(\s*!circle\.is_active \|\| circle\.paused_after_cycle,\s*ECircleNotPausedForConfigChange\s*\)/g,
    );
    expect(approvalGuards?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(page).toContain('const joinRequestsOpen = circle ? (!circle.isActive || circle.paused) : false;');
    expect(page).toContain('paused: lifecycle.isPausedAfterCycle,');
    expect(page).toContain('if (circle?.isActive && !circle.paused) {\n      toast.error(JOIN_CLOSED_COPY.toast);');
  });

  it('says when joining opens: before the circle starts, or after everyone has had their payout', () => {
    expect(JOIN_CLOSED_COPY.body).toContain('before a circle starts');
    expect(JOIN_CLOSED_COPY.body).toContain('after everyone in it has had their payout');
    expect(JOIN_CLOSED_COPY.body).toContain('before the payouts start again');
    expect(JOIN_CLOSED_COPY.reopen).toContain('once everyone in this circle has had their payout');
    expect(page).toContain('{JOIN_CLOSED_COPY.body}');
    expect(page).toContain('{JOIN_CLOSED_COPY.reopen}');
  });
});
