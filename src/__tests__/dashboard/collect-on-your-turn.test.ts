/**
 * NJA-4877 — on the recipient's circle card, a full pot says "Collect".
 *
 * The phone re-walk found the card's button still saying "Contribute" to the
 * member whose turn it was, with every share in. The round strip
 * (NjangiRoundAlerts) already finds that case; it now tells the dashboard,
 * whose card buttons all go through circlePrimaryAction, and "Collect" opens
 * the round panel at its Collect button (#collect).
 *
 * The rule is tested on the helper; the wiring is checked as source text,
 * since jest runs in node without rendering .tsx.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  COLLECT_ANCHOR,
  circleIdSetKey,
  circlePrimaryAction,
} from '@/lib/circle-primary-action';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
/** Comments describe the old behaviour; they must not satisfy the guards. */
const code = (rel: string) =>
  read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const circle = (over: Partial<{ isActive: boolean; isAdmin: boolean }> = {}) => ({
  id: '0xcircle',
  isActive: true,
  isAdmin: false,
  ...over,
});

describe('circlePrimaryAction', () => {
  it("says Collect, and opens the round panel at its Collect button, when it is the member's turn", () => {
    expect(circlePrimaryAction(circle(), { yourTurnToCollect: true })).toEqual({
      kind: 'collect',
      label: 'Collect',
      href: `/circle/0xcircle/contribute#${COLLECT_ANCHOR}`,
    });
  });

  it('keeps Contribute, Manage and Open for everyone else, as before', () => {
    expect(circlePrimaryAction(circle(), { yourTurnToCollect: false })).toEqual({
      kind: 'contribute',
      label: 'Contribute',
      href: '/circle/0xcircle/contribute',
    });
    expect(circlePrimaryAction(circle({ isActive: false, isAdmin: true }), { yourTurnToCollect: false })).toEqual({
      kind: 'manage',
      label: 'Manage',
      href: '/circle/0xcircle/manage',
    });
    expect(circlePrimaryAction(circle({ isActive: false }), { yourTurnToCollect: false })).toEqual({
      kind: 'open',
      label: 'Open',
      href: '/circle/0xcircle',
    });
  });

  it('an organizer whose turn it is is sent to collect, not to manage', () => {
    expect(circlePrimaryAction(circle({ isAdmin: true }), { yourTurnToCollect: true }).kind).toBe('collect');
  });

  it('keys a set of circles the same way whatever the order or repeats', () => {
    expect(circleIdSetKey(['0xb', '0xa', '0xb'])).toBe('0xa,0xb');
    expect(circleIdSetKey([])).toBe('');
  });
});

describe('the dashboard learns whose turn it is from the round strip', () => {
  const alerts = code('src/components/NjangiRoundAlerts.tsx');
  const dashboard = code('src/pages/dashboard.tsx');
  const panel = code('src/components/CycleEscrowPanel.tsx');

  it('the strip reports only its "your-turn" findings, after a scan that was not cancelled', () => {
    expect(alerts).toMatch(/onYourTurnChange\?: \(circleIds: string\[\]\) => void/);
    expect(alerts).toMatch(
      /reportYourTurn\(collected\.filter\(\(a\) => a\.kind === 'your-turn'\)\.map\(\(a\) => a\.circleId\)\)/,
    );
    // Its own "It's your turn to collect" card leads to the same place.
    expect(alerts).toContain('/contribute#${COLLECT_ANCHOR}');
  });

  it('every card button takes its label and destination from circlePrimaryAction', () => {
    expect(dashboard).toContain('onYourTurnChange={handleYourTurnChange}');
    expect(dashboard).toMatch(/circlePrimaryAction\(circle, \{/);
    expect(dashboard).toMatch(/getCirclePrimaryActionLabel = useCallback\(\s*\(circle: Circle\) => primaryActionFor\(circle\)\.label/);
    expect(dashboard).toMatch(/router\.push\(primaryActionFor\(circle\)\.href\)/);
    // The old rule, "active means Contribute" for every member, is gone.
    expect(dashboard).not.toMatch(/if \(circle\.isActive\) \{\s*return 'Contribute';/);
  });

  it("the round panel's action row carries the anchor and scrolls to it for the recipient", () => {
    expect(panel).toMatch(/id=\{COLLECT_ANCHOR\}/);
    expect(panel).toMatch(/isUserRecipient && stage === 'full-waiting-for-claim'/);
    expect(panel).toMatch(/window\.location\.hash !== `#\$\{COLLECT_ANCHOR\}`/);
  });
});
