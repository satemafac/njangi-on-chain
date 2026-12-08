/**
 * NJA-4877 — the round panel never prints "round —".
 *
 * When the circle-wide round number could not be worked out (round-number.ts
 * returns null: no round open yet, or its member list not read), the panel
 * fell back to '—' and its header read "<circle> · round —". It now keeps the
 * number whenever it is known, and otherwise says "this round": the header
 * shows the circle's name alone (or "This round"), every sentence that names
 * the round uses its `.noNumber` twin, and the payout card leaves the round
 * out.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';
import { ROUND_NUMBERED_KEYS, roundCopyKey } from '@/lib/round-panel-labels';
import { completedRoundCopyKey } from '@/lib/cycle-round-progression';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const code = (rel: string) =>
  read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('roundCopyKey', () => {
  it('keeps the numbered sentence when the number is known', () => {
    expect(roundCopyKey('escrow.refunded', 4)).toBe('escrow.refunded');
  });

  it('uses the "this round" twin when it is not', () => {
    expect(roundCopyKey('escrow.refunded', null)).toBe('escrow.refunded.noNumber');
  });
});

describe('the "this round" twins', () => {
  it('cover every completed-round sentence the panel can show', () => {
    for (const action of ['open-next-round', 'resume-cycle', 'advance-rotation', 'unknown'] as const) {
      expect(ROUND_NUMBERED_KEYS).toContain(completedRoundCopyKey(action));
    }
  });

  it.each(ROUND_NUMBERED_KEYS.flatMap((key) => (['en', 'fr'] as const).map((lang) => [key, lang] as const)))(
    '%s (%s) has a twin with no round number and no dash',
    (key, lang) => {
      const numbered = DICTIONARIES[lang][key];
      const twin = DICTIONARIES[lang][`${key}.noNumber`];
      expect(numbered).toContain('{round}');
      expect(twin).toBeTruthy();
      expect(twin).not.toContain('{round}');
      expect(twin).not.toContain('—');
      // Every other placeholder survives ({date}, {recipient}).
      const others = (text: string) => (text.match(/\{(\w+)\}/g) ?? []).filter((p) => p !== '{round}').sort();
      expect(others(twin)).toEqual(others(numbered));
    },
  );

  it('read "This round" in EN', () => {
    expect(DICTIONARIES.en['escrow.header.noCircle.noNumber']).toBe('This round');
    expect(DICTIONARIES.en['escrow.refunded.noNumber']).toMatch(/^This round was cancelled/);
    expect(DICTIONARIES.en['escrow.completed.unknown.noNumber']).toMatch(/^✓ This round is complete\./);
  });
});

describe('the round panel and the payout card', () => {
  const panel = code('src/components/CycleEscrowPanel.tsx');
  const card = code('src/components/PayoutCelebration.tsx');

  it('the panel has no dash fallback for the round number', () => {
    expect(panel).toMatch(/const roundLabel: number \| null = useMemo\(/);
    expect(panel).not.toMatch(/members: liveState\?\.members,\s*\}\) \?\? '—'/);
  });

  it('every sentence that names the round goes through roundCopyKey', () => {
    // The numbered keys appear only inside roundCopyKey(...) calls, or as the
    // header that renders only with a known number.
    for (const key of ['escrow.claimExpired', 'escrow.stalled.stopped', 'escrow.refundedExpired']) {
      const uses = panel.split(`'${key}'`).length - 1;
      expect(uses).toBeGreaterThan(0);
    }
    expect(panel).toMatch(/t\(roundCopyKey\('escrow\.claimExpired', roundLabel\)/);
    expect(panel).toMatch(/t\(roundCopyKey\(liveState\?\.finalized \? 'escrow\.refundedExpired' : 'escrow\.refunded', roundLabel\)/);
    expect(panel).toMatch(/t\(roundCopyKey\(completedRoundCopyKey\(nextRound\.action\), roundLabel\)/);
    expect(panel).toMatch(/t\(roundCopyKey\(circleStopped === true \? 'escrow\.stalled\.stopped' : 'escrow\.stalled', roundLabel\)/);
    expect(panel).toMatch(/t\(roundCopyKey\('escrow\.header\.noCircle', roundLabel\)/);
    expect(panel).toMatch(/roundLabel !== null\s*\?\s*t\('escrow\.header\.withCircle'/);
  });

  it('the payout card shows the round only when it has a number', () => {
    expect(card).toMatch(/roundNo: number \| null;/);
    expect(card).toMatch(/\{roundNo !== null \? \(/);
  });
});
