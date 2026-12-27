/**
 * Every new circle has the away-period protection (on chain: auto-release), with a default long enough that a healthy circle never looks
 * abandoned: max(60 days, 2 × the payout interval + 14 days).
 *
 * Why the floor matters: opening a round did not restart the away clock, and
 * a late payer can hold a round open for its due date plus the 7-day grace.
 * The old default (interval + 1 day, getDefaultAutoReleaseDelayMs) would have
 * let the delegate stop a healthy weekly circle mid-lap.
 *
 * Synthetic values only; no network.
 */
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';
import {
  DEFAULT_AWAY_PERIOD_FLOOR_DAYS,
  MAX_AWAY_PERIOD_DAYS,
  getDefaultAutoReleaseDelayMs,
  getDefaultAwayPeriodMs,
  getMinimumAutoReleaseDelayMs,
  isValidAutoReleaseDelayMs,
  meetsDefaultAwayPeriod,
  type AutoReleaseCycleLength,
} from '@/lib/auto-release';
import {
  AWAY_PROTECTION_COPY,
  DELEGATE_HEAD_START_HOURS,
  awayPeriodAfterCadenceChange,
  awayPeriodFloorBadge,
  awayPeriodHint,
  awayPeriodPresets,
  awayPeriodValidationError,
  awayProtectionSteps,
  cadencePhrase,
  initialAwayPeriod,
} from '@/lib/away-period-form';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

const DAY = 24 * 60 * 60 * 1000;
const CADENCES: AutoReleaseCycleLength[] = ['weekly', 'bi-weekly', 'monthly', 'quarterly'];

// What the contract calls each cadence's duration (njangi_core: MS_PER_WEEK,
// two weeks, MS_PER_MONTH = 28 days, three such months). The contract refuses
// an away period that is not longer than this (normalize_auto_release_delay_ms).
const CONTRACT_CYCLE_MS: Record<AutoReleaseCycleLength, number> = {
  weekly: 7 * DAY,
  'bi-weekly': 14 * DAY,
  monthly: 28 * DAY,
  quarterly: 84 * DAY,
};

// A round can stay open for its due date plus the contract's 7-day grace
// before anyone may cancel it; the default must outlast two such waits.
const LATE_ROUND_GRACE_MS = 7 * DAY;

describe('default away period', () => {
  it('is max(60 days, 2 × the interval + 14 days)', () => {
    expect(DEFAULT_AWAY_PERIOD_FLOOR_DAYS).toBe(60);
    expect(getDefaultAwayPeriodMs('weekly')).toBe(60 * DAY);
    expect(getDefaultAwayPeriodMs('bi-weekly')).toBe(60 * DAY);
    expect(getDefaultAwayPeriodMs('monthly')).toBe(74 * DAY);
    expect(getDefaultAwayPeriodMs('quarterly')).toBe(194 * DAY);
  });

  it('outlasts a full interval plus a late round, for every cadence', () => {
    for (const cadence of CADENCES) {
      const awayMs = getDefaultAwayPeriodMs(cadence);
      expect(awayMs).toBeGreaterThanOrEqual(60 * DAY);
      expect(awayMs).toBeGreaterThan(
        2 * getMinimumAutoReleaseDelayMs(cadence) + LATE_ROUND_GRACE_MS,
      );
    }
  });

  it('is longer than the contract minimum and passes the existing validator', () => {
    for (const cadence of CADENCES) {
      const awayMs = getDefaultAwayPeriodMs(cadence);
      expect(awayMs).toBeGreaterThan(CONTRACT_CYCLE_MS[cadence]);
      expect(isValidAutoReleaseDelayMs(cadence, awayMs)).toBe(true);
      expect(meetsDefaultAwayPeriod(cadence, awayMs)).toBe(true);
      expect(meetsDefaultAwayPeriod(cadence, awayMs - 1)).toBe(false);
    }
  });

  it('is a new helper: the old one-interval default is not what the form uses', () => {
    for (const cadence of CADENCES) {
      expect(getDefaultAwayPeriodMs(cadence)).toBeGreaterThan(getDefaultAutoReleaseDelayMs(cadence));
    }
  });
});

describe('the create form’s away period', () => {
  it('starts at the default', () => {
    for (const cadence of CADENCES) {
      expect(initialAwayPeriod(cadence)).toEqual({
        autoReleaseDelayMs: getDefaultAwayPeriodMs(cadence),
      });
    }
  });

  it('follows the default when the cadence changes, and keeps a longer period', () => {
    const weeklyDefault = { cycleLength: 'weekly' as const, autoReleaseDelayMs: 60 * DAY };
    expect(awayPeriodAfterCadenceChange(weeklyDefault, 'monthly')).toBe(74 * DAY);
    expect(awayPeriodAfterCadenceChange(weeklyDefault, 'quarterly')).toBe(194 * DAY);

    const lengthened = { ...weeklyDefault, autoReleaseDelayMs: 120 * DAY };
    expect(awayPeriodAfterCadenceChange(lengthened, 'monthly')).toBe(120 * DAY);
    // Too short for the new cadence: raised to its default.
    expect(awayPeriodAfterCadenceChange(lengthened, 'quarterly')).toBe(194 * DAY);

    // A draft saved while the protection could be switched off.
    const off = { ...weeklyDefault, autoReleaseDelayMs: 0 };
    expect(awayPeriodAfterCadenceChange(off, 'weekly')).toBe(60 * DAY);
  });

  it('refuses a period below the default and accepts the default or longer', () => {
    for (const cadence of CADENCES) {
      const fields = { cycleLength: cadence };
      const base = getDefaultAwayPeriodMs(cadence);
      expect(awayPeriodValidationError({ ...fields, autoReleaseDelayMs: base })).toBeNull();
      expect(awayPeriodValidationError({ ...fields, autoReleaseDelayMs: base + 30 * DAY })).toBeNull();
      expect(awayPeriodValidationError({ ...fields, autoReleaseDelayMs: base - DAY })).toBe(
        `The away period must be at least ${Math.round(base / DAY)} days for ${cadencePhrase(cadence)}.`,
      );
      expect(awayPeriodValidationError({ ...fields, autoReleaseDelayMs: 0 })).not.toBeNull();
    }
  });

  it('refuses a period over the contract’s ceiling, and every preset fits under it', () => {
    const move = read('move/sources/njangi_circles.move');
    const ceiling = Number(/MAX_AUTO_RELEASE_DELAY_MS: u64 = ([\d_]+);/.exec(move)![1].replace(/_/g, ''));
    expect(MAX_AWAY_PERIOD_DAYS * DAY).toBe(ceiling);
    for (const cadence of CADENCES) {
      expect(awayPeriodValidationError({ cycleLength: cadence, autoReleaseDelayMs: ceiling })).toBeNull();
      expect(awayPeriodValidationError({ cycleLength: cadence, autoReleaseDelayMs: ceiling + DAY })).toBe(
        'The away period can be at most 365 days.',
      );
      for (const preset of awayPeriodPresets(cadence)) expect(preset.delayMs).toBeLessThanOrEqual(ceiling);
    }
  });

  it('offers only presets at or above the default', () => {
    for (const cadence of CADENCES) {
      const presets = awayPeriodPresets(cadence);
      expect(presets[0].delayMs).toBe(getDefaultAwayPeriodMs(cadence));
      for (const preset of presets) expect(meetsDefaultAwayPeriod(cadence, preset.delayMs)).toBe(true);
    }
  });
});

describe('the away section speaks plainly and matches the contract', () => {
  const JARGON =
    /\bcycle|custody|admin|liveness|deceased|heart ?beat|next[- ]in[- ]command|auto[- ]?release|escrow|token|on[- ]?chain|trigger/i;

  const allStrings = () => [
    ...Object.values(AWAY_PROTECTION_COPY),
    ...CADENCES.flatMap((cadence) => [
      awayPeriodHint(cadence),
      awayPeriodFloorBadge(cadence),
      cadencePhrase(cadence),
      ...awayPeriodPresets(cadence).map((preset) => preset.label),
      awayPeriodValidationError({ cycleLength: cadence, autoReleaseDelayMs: DAY }) ?? '',
      ...awayProtectionSteps(getDefaultAwayPeriodMs(cadence)),
    ]),
  ];

  it('uses no jargon in any string of the section', () => {
    for (const text of allStrings()) expect(text).not.toMatch(JARGON);
  });

  it('says opening a round restarts the away period', () => {
    expect(awayProtectionSteps(60 * DAY)[0]).toMatch(/open a new round/);
    expect(awayProtectionSteps(60 * DAY)[0]).toMatch(/starts again/);
  });

  it('states the delegate head start, then any other member, then deposits back', () => {
    const steps = awayProtectionSteps(60 * DAY).join(' ');
    const move = read('move/sources/njangi_circles.move');
    const match = move.match(/AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS: u64 = ([\d_]+);/);
    expect(match).not.toBeNull();
    expect(DELEGATE_HEAD_START_HOURS * 60 * 60 * 1000).toBe(Number(match![1].replace(/_/g, '')));
    expect(steps).toContain('60 days');
    expect(steps).toContain(`first ${DELEGATE_HEAD_START_HOURS} hours`);
    expect(steps).toContain('any other member can');
    expect(steps).toMatch(/security deposit back/);
  });

  it('says it is fixed at creation and that a delegate is chosen before Start', () => {
    expect(AWAY_PROTECTION_COPY.onBody).toMatch(/can’t change the away period after you create/);
    expect(AWAY_PROTECTION_COPY.delegateNote).toMatch(/before you start the circle/);
    // The contract still has no way to change the setting after creation:
    // the config setter exists but nothing calls it.
    const sources = readdirSync(path.join(repoRoot, 'move/sources'))
      .filter((name) => name.endsWith('.move'))
      .map((name) => read(`move/sources/${name}`))
      .join('\n');
    const calls = sources.match(/(?<!fun )set_auto_release_config\(/g) ?? [];
    expect(calls).toEqual([]);
  });
});

describe('create-circle uses the new defaults', () => {
  const source = read('src/pages/create-circle.tsx');

  it('starts the form from initialAwayPeriod and the away helpers', () => {
    expect(source).toContain('...initialAwayPeriod(');
    expect(source).toContain('awayPeriodAfterCadenceChange(prev, value)');
    expect(source).toContain('awayPeriodValidationError(formData)');
    // The contract refuses a circle without it, so nothing here switches it off.
    expect(source).not.toContain('autoReleaseEnabled');
  });

  it('keeps smart goals off whatever the form holds', () => {
    expect(source).toContain('auto_release_enabled: !isSmartGoal');
    expect(source).toContain('auto_release_delay_ms: isSmartGoal ? 0 : formData.autoReleaseDelayMs');
  });

  it('shows none of the old section’s words', () => {
    const visible = extractUserFacingText('create-circle.tsx', source)
      .map((segment) => segment.text)
      .join('\n');
    expect(visible).not.toMatch(/Admin Liveness|liveness fallback|deceased|custody funds|heart ?beat/i);
  });
});
