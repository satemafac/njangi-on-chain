/**
 * The manage page's "Smart Goals" card shows only for a circle that has a
 * goal (src/lib/smart-goals-card-visibility.ts). A brand-new classic circle
 * used to show "COMMUNITY GOAL · Smart Goals" anyway.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { shouldShowSmartGoalsCard } from '@/lib/smart-goals-card-visibility';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

describe('shouldShowSmartGoalsCard', () => {
  it('hides the card on a circle without a goal', () => {
    expect(shouldShowSmartGoalsCard({ hasGoal: false, hasTracker: false })).toBe(false);
  });

  it('hides the card while the goal read is in flight or failed', () => {
    expect(shouldShowSmartGoalsCard({ hasGoal: undefined, hasTracker: false })).toBe(false);
  });

  it('shows the card when the circle has a goal', () => {
    expect(shouldShowSmartGoalsCard({ hasGoal: true, hasTracker: false })).toBe(true);
  });

  it('shows the card when a milestone tracker exists, whatever the goal read said', () => {
    expect(shouldShowSmartGoalsCard({ hasGoal: undefined, hasTracker: true })).toBe(true);
    expect(shouldShowSmartGoalsCard({ hasGoal: false, hasTracker: true })).toBe(true);
  });
});

describe('the card and the manage page use the rule', () => {
  const card = read('src/components/milestones/MilestonesManageCard.tsx');
  const page = read('src/pages/circle/[id]/manage/index.tsx');

  it('returns nothing before its heading when the rule says hide', () => {
    const gate = card.indexOf('shouldShowSmartGoalsCard({');
    const returnNull = card.indexOf('return null;', gate);
    const heading = card.indexOf('Smart Goals</h3>');
    expect(gate).toBeGreaterThan(-1);
    expect(returnNull).toBeGreaterThan(gate);
    expect(heading).toBeGreaterThan(returnNull);
  });

  it('keeps the feature: the card still links to the goals page', () => {
    expect(card).toContain('href={`/circle/${circleId}/goals`}');
  });

  it('lets the card own its section frame, so a hidden card leaves no empty box', () => {
    expect(page).toContain('<MilestonesManageCard\n                    className={sectionCardClass}');
    expect(page).not.toMatch(/<div className=\{sectionCardClass\}>\s*<MilestonesManageCard/);
  });
});
