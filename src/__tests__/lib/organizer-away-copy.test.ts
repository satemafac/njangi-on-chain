/**
 * The "organizer away" safety net in plain words (src/lib/organizer-away-copy.ts).
 *
 * The phone walks found the manage and circle pages explaining it as
 * "heartbeat", "next in command", "admin liveness fallback", "trigger
 * authority" and "auto-release". These pin the plain wording, keep it true to
 * the contract (24 hours for the delegate, then other members), and keep the
 * old words out of every visible string on the pages that show it.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';
import {
  DELEGATE_FIRST_HOURS,
  STOP_PATH_LABEL,
  formatAwayPeriod,
  organizerAwayIntro,
  organizerAwayIntroForOrganizer,
  plainDelegateProblem,
} from '@/lib/organizer-away-copy';
import { getRecoveryDelegateCardCopy } from '@/lib/recovery-ui';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

const JARGON =
  /heart ?beat|next[- ]in[- ]command|liveness|trigger authority|auto[- ]?release|exclusive|History points/i;

const DAY = 24 * 60 * 60 * 1000;

describe('formatAwayPeriod', () => {
  it('names whole days', () => {
    expect(formatAwayPeriod(30 * DAY)).toBe('30 days');
    expect(formatAwayPeriod(DAY)).toBe('1 day');
  });

  it('rounds long uneven periods and keeps short ones in hours', () => {
    expect(formatAwayPeriod(10 * DAY + 5 * 60 * 60 * 1000)).toBe('about 10 days');
    expect(formatAwayPeriod(36 * 60 * 60 * 1000)).toBe('36 hours');
  });

  it('returns null for a period it cannot state', () => {
    expect(formatAwayPeriod(0)).toBeNull();
    expect(formatAwayPeriod(-1)).toBeNull();
    expect(formatAwayPeriod(Number.NaN)).toBeNull();
    expect(formatAwayPeriod(null)).toBeNull();
    expect(formatAwayPeriod(undefined)).toBeNull();
  });
});

describe('organizer-away wording keeps the contract rules', () => {
  it('states the same delegate head start as the contract', () => {
    const move = read('move/sources/njangi_circles.move');
    const match = move.match(/AUTO_RELEASE_DELEGATE_GRACE_PERIOD_MS: u64 = ([\d_]+);/);
    expect(match).not.toBeNull();
    const contractMs = Number(match![1].replace(/_/g, ''));
    expect(DELEGATE_FIRST_HOURS * 60 * 60 * 1000).toBe(contractMs);
    expect(DELEGATE_FIRST_HOURS).toBe(24);
  });

  it('tells the organizer the period, the delegate first, then other members, and not them', () => {
    const intro = organizerAwayIntroForOrganizer(30 * DAY);
    expect(intro).toContain('30 days');
    expect(intro).toContain('your delegate gets the first 24 hours');
    expect(intro).toContain('any other member can');
    expect(intro).toMatch(/can’t do this yourself/);
    expect(intro).toMatch(/security deposit back/);
  });

  it('tells members the same rules in the third person', () => {
    const intro = organizerAwayIntro(14 * DAY);
    expect(intro).toContain('14 days');
    expect(intro).toContain('the delegate gets the first 24 hours');
    expect(intro).toContain('any other member can');
  });

  it('never invents a period it could not read', () => {
    // "the first 24 hours" is the delegate's head start, not the away period.
    const withoutHeadStart = (text: string) => text.replace('first 24 hours', '');
    expect(withoutHeadStart(organizerAwayIntroForOrganizer(0))).not.toMatch(/\d+ (day|hour)/);
    expect(withoutHeadStart(organizerAwayIntro(undefined))).not.toMatch(/\d+ (day|hour)/);
  });

  it('uses no jargon in any helper string', () => {
    const strings = [
      organizerAwayIntroForOrganizer(30 * DAY),
      organizerAwayIntroForOrganizer(null),
      organizerAwayIntro(30 * DAY),
      organizerAwayIntro(null),
      plainDelegateProblem(''),
      plainDelegateProblem('0xabc'),
      ...Object.values(STOP_PATH_LABEL),
    ];
    for (const text of strings) expect(text).not.toMatch(JARGON);
  });

  it('uses no jargon in any delegate card state', () => {
    for (const statusKnown of [true, false]) {
      for (const loadError of [true, false]) {
        for (const autoReleaseEnabled of [true, false]) {
          for (const delegateStatus of ['none', 'valid', 'invalid'] as const) {
            for (const authorityMode of ['delegate_grace', 'member_fallback'] as const) {
              for (const circleIsActive of [true, false]) {
                const copy = getRecoveryDelegateCardCopy({
                  statusKnown,
                  loadError,
                  autoReleaseEnabled,
                  delegateStatus,
                  authorityMode,
                  circleIsActive,
                });
                for (const [key, value] of Object.entries(copy)) {
                  if (key === 'requirement') continue;
                  expect(value).not.toMatch(JARGON);
                }
              }
            }
          }
        }
      }
    }
  });
});

describe('pages that explain it show no jargon', () => {
  const files = [
    'src/pages/circle/[id]/manage/index.tsx',
    'src/pages/circle/[id]/index.tsx',
    'src/lib/recovery-ui.ts',
    'src/lib/organizer-away-copy.ts',
    'src/components/CircleMigrationPanel.tsx',
  ];

  it.each(files)('%s', (file) => {
    const offending = extractUserFacingText(file, read(file))
      // A bare identifier ('triggerAutoRelease' as a switch case) is a code
      // key, not something anyone reads.
      .filter((segment) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(segment.text.trim()))
      .filter((segment) => JARGON.test(segment.text))
      .map((segment) => `${segment.line}: ${segment.text.trim().slice(0, 120)}`);
    expect(offending).toEqual([]);
  });

  it('claims no away period or delegate on a circle created without one', () => {
    // Caught in the 375 px check: the status box said "Your away period is
    // still running … your delegate can step in" on a circle with neither.
    const manage = read('src/pages/circle/[id]/manage/index.tsx');
    expect(manage).toContain("'No away period for this circle.'");
    expect(manage).toContain(
      "'Without a delegate, this circle can be stopped only by a majority vote of its members. Nothing here needs you.'",
    );
    expect(manage).toContain("'This circle has no away period, so there’s nothing to keep up here.'");
    expect(read('src/pages/circle/[id]/index.tsx')).toContain(
      "'This circle has no away period, so there’s nothing to keep up here.'",
    );
  });

  it('both pages take their intro from the helper', () => {
    expect(read('src/pages/circle/[id]/manage/index.tsx')).toContain(
      'organizerAwayIntroForOrganizer(recoveryStatus.autoReleaseDelayMs)',
    );
    expect(read('src/pages/circle/[id]/index.tsx')).toContain(
      'organizerAwayIntro(recoveryStatus?.autoReleaseDelayMs)',
    );
  });
});
