import * as fs from 'fs';
import * as path from 'path';
import { START_GOAL_HREF } from '../feature-flags';

/**
 * Goal-pool creation is gated on NEXT_PUBLIC_GOAL_POOLS_ENABLED (default
 * off, set true for the first mainnet launch). The pages are .tsx modules jest does
 * not load, so this pins their source the way create-circle-coin.test.ts
 * pins the coin choice: every entry point to a new pool has to consult
 * isGoalPoolsEnabled(), and the read-only pool surfaces must not.
 */
const read = (...segments: string[]) =>
  fs.readFileSync(path.join(__dirname, '..', '..', ...segments), 'utf8');

describe('the create page gates goal pools on isGoalPoolsEnabled()', () => {
  const page = read('pages', 'create-circle.tsx');

  it('reads the flag from the shared feature-flags module', () => {
    expect(page).toContain("import { isGoalPoolsEnabled } from '../config/feature-flags';");
    expect(page).toContain('const goalPoolsEnabled = isGoalPoolsEnabled();');
  });

  it('does not render the smart-goal choice while the flag is off', () => {
    expect(page).toMatch(
      /\{goalPoolsEnabled && \(\s*<button\s+type="button"\s+onClick=\{chooseSmartGoal\}/,
    );
    // The door's handler refuses too, so a stale render cannot open it.
    expect(page).toMatch(
      /const chooseSmartGoal = \(\) => \{\s*if \(!goalPoolsEnabled\) \{\s*toast\.error\(GOAL_POOLS_DISABLED_MESSAGE\);\s*return;/,
    );
  });

  it('does not mount the smart-goals upsell modal while the flag is off', () => {
    expect(page).toMatch(/\{goalPoolsEnabled && \(\s*<BillingUpsellModal\s+open=\{showSmartGoalUpsell\}/);
  });

  it('refuses to submit a goal pool even if state holds smart-goal', () => {
    expect(page).toMatch(
      /if \(formData\.cycleType === 'smart-goal'\) \{\s*if \(!goalPoolsEnabled\) \{[\s\S]*?toast\.error\(GOAL_POOLS_DISABLED_MESSAGE\);\s*chooseRotational\(\);\s*return;\s*\}\s*setIsCreating\(true\);\s*try \{\s*await handleCreateGoalPool\(\);/,
    );
    expect(page).toMatch(
      /const handleCreateGoalPool = async \(\) => \{[\s\S]{0,200}?if \(!goalPoolsEnabled\) \{\s*toast\.error\(GOAL_POOLS_DISABLED_MESSAGE\);\s*return;/,
    );
  });

  it('pins cycleType to rotational while the flag is off, restored drafts included', () => {
    expect(page).toContain(
      "isGoalPoolsEnabled() || restored.cycleType !== 'smart-goal'",
    );
    expect(page).toContain(
      "if (!isGoalPoolsEnabled() && formData.cycleType === 'smart-goal') {",
    );
  });

  it('names the refusal in plain words', () => {
    expect(page).toContain(
      "'Shared goals are not available yet. Create a rotating circle instead.'",
    );
  });
});

describe('the circle goals page gates its create link on isGoalPoolsEnabled()', () => {
  const page = read('pages', 'circle', '[id]', 'goals.tsx');

  it('hides the "Start a shared goal" link while the flag is off', () => {
    expect(page).toContain("import { isGoalPoolsEnabled, START_GOAL_HREF } from '@/config/feature-flags';");
    expect(page).toMatch(
      /\{isGoalPoolsEnabled\(\) \? \(\s*<NextLink\s+href=\{START_GOAL_HREF\}[\s\S]*?Start a shared goal[\s\S]*?\) : null\}/,
    );
  });
});

describe('the dashboard offers a new goal only while isGoalPoolsEnabled()', () => {
  const page = read('pages', 'dashboard.tsx');

  it('hands the goals section its start link only while the flag is on', () => {
    expect(page).toContain('startHref={isGoalPoolsEnabled() ? START_GOAL_HREF : undefined}');
  });

  it('gates every link to the goal form', () => {
    const uses = page.match(/START_GOAL_HREF(?! \} from)/g) ?? [];
    const gated = page.match(/isGoalPoolsEnabled\(\) \? (?:START_GOAL_HREF|\(\s*<ButtonLink onNight href=\{START_GOAL_HREF\})/g) ?? [];
    expect(gated).toHaveLength(2);
    // The import is the only other mention.
    expect(uses).toHaveLength(gated.length);
  });

  it('opens the form through the gated door, not around it', () => {
    expect(START_GOAL_HREF).toBe('/create-circle?start=goal');
    expect(read('pages', 'create-circle.tsx')).toMatch(
      /router\.query\.start !== 'goal'\) return;\s*startGoalHandledRef\.current = true;\s*chooseSmartGoal\(\);/,
    );
  });
});

describe('existing pools stay readable whatever the flag says', () => {
  // Only CREATION is gated. The pool page, the dashboard section and the
  // discovery module must not consult the flag, or a mainnet operator
  // flipping it off would hide pots that already hold money.
  it.each([
    ['pages', 'pool', '[id].tsx'],
    ['components', 'goals', 'GoalPoolsSection.tsx'],
    ['components', 'goals', 'GoalPoolPanel.tsx'],
    ['lib', 'goal-pool-discovery.ts'],
  ])('%s/%s/%s does not read isGoalPoolsEnabled', (...segments) => {
    expect(read(...segments)).not.toContain('isGoalPoolsEnabled');
  });
});
