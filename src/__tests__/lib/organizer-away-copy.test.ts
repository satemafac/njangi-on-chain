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
  AWAY_SETTINGS_LOADING,
  CALL_STOP_VOTE_LIMITS,
  CALL_STOP_VOTE_LINE,
  DELEGATE_FIRST_HOURS,
  NO_AWAY_PERIOD_INTRO,
  STOP_PATH_LABEL,
  awayDelegateState,
  formatAwayPeriod,
  organizerAwayIntro,
  organizerAwayIntroForOrganizer,
  organizerAwayTitleForOrganizer,
  plainDelegateProblem,
  type AwayDelegateState,
} from '@/lib/organizer-away-copy';
import { getRecoveryDelegateCardCopy } from '@/lib/recovery-ui';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

const JARGON =
  /heart ?beat|next[- ]in[- ]command|liveness|trigger authority|auto[- ]?release|exclusive|History points/i;

const DAY = 24 * 60 * 60 * 1000;
const DELEGATE_STATES: AwayDelegateState[] = ['valid', 'none', 'invalid', 'unknown'];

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
    const intro = organizerAwayIntroForOrganizer(30 * DAY, 'valid');
    expect(intro).toContain('30 days');
    expect(intro).toContain('your delegate gets the first 24 hours');
    expect(intro).toContain('any other member can');
    expect(intro).toMatch(/can’t do this yourself/);
    expect(intro).toMatch(/security deposit back/);
  });

  it('tells members the same rules in the third person', () => {
    const intro = organizerAwayIntro(14 * DAY, 'valid');
    expect(intro).toContain('14 days');
    expect(intro).toContain('the delegate gets the first 24 hours');
    expect(intro).toContain('any other member can');
  });

  it('never invents a period it could not read', () => {
    // "the first 24 hours" is the delegate's head start, not the away period.
    const withoutHeadStart = (text: string) => text.replace('first 24 hours', '');
    for (const delegate of DELEGATE_STATES) {
      expect(withoutHeadStart(organizerAwayIntroForOrganizer(0, delegate))).not.toMatch(/\d+ (day|hour)/);
      expect(withoutHeadStart(organizerAwayIntro(undefined, delegate))).not.toMatch(/\d+ (day|hour)/);
    }
  });

  it('uses no jargon in any helper string', () => {
    const strings = [
      ...DELEGATE_STATES.flatMap((delegate) => [
        organizerAwayIntroForOrganizer(30 * DAY, delegate),
        organizerAwayIntroForOrganizer(null, delegate),
        organizerAwayIntro(30 * DAY, delegate),
        organizerAwayIntro(null, delegate),
        organizerAwayTitleForOrganizer(delegate),
      ]),
      NO_AWAY_PERIOD_INTRO,
      AWAY_SETTINGS_LOADING,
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
      "'Without a delegate, this circle can be stopped only by a stop vote, if a majority of members vote yes. Nothing here needs you.'",
    );
    expect(manage).toContain("'This circle has no away period, so there’s nothing to keep up here.'");
    expect(read('src/pages/circle/[id]/index.tsx')).toContain(
      "'This circle has no away period, so there’s nothing to keep up here.'",
    );
  });

  it('both pages take their intro from the helper', () => {
    expect(read('src/pages/circle/[id]/manage/index.tsx')).toContain(
      'organizerAwayIntroForOrganizer(recoveryStatus.autoReleaseDelayMs, awayDelegate)',
    );
    expect(read('src/pages/circle/[id]/index.tsx')).toContain(
      'organizerAwayIntro(recoveryStatus.autoReleaseDelayMs, awayDelegate)',
    );
  });
});

describe('who goes first depends on the delegate', () => {
  it('treats a delegate that is not known to be a member as unknown until it has been read', () => {
    expect(awayDelegateState('invalid', false)).toBe('unknown');
    expect(awayDelegateState('invalid', true)).toBe('invalid');
    for (const read of [true, false]) {
      expect(awayDelegateState('valid', read)).toBe('valid');
      expect(awayDelegateState('none', read)).toBe('none');
    }
  });

  it('gives no 24-hour head start when no valid delegate goes first', () => {
    for (const delegate of ['none', 'invalid'] as const) {
      const forOrganizer = organizerAwayIntroForOrganizer(30 * DAY, delegate);
      const forMembers = organizerAwayIntro(30 * DAY, delegate);
      for (const intro of [forOrganizer, forMembers]) {
        expect(intro).not.toMatch(/first 24 hours|delegate gets/);
        expect(intro).toContain('No delegate goes first.');
        expect(intro).toMatch(/security deposit back/);
      }
      expect(forOrganizer).toContain('any other member can stop the circle at once');
      expect(forOrganizer).toMatch(/can’t do this yourself/);
      expect(forMembers).toContain('any other member can stop the circle as soon as that time is up');
      expect(organizerAwayTitleForOrganizer(delegate)).toBe('Other members can step in');
    }
  });

  it('says only what is true either way while the delegate is unknown', () => {
    const forOrganizer = organizerAwayIntroForOrganizer(30 * DAY, 'unknown');
    const forMembers = organizerAwayIntro(30 * DAY, 'unknown');
    expect(forOrganizer).toContain('Your delegate, if you have one, gets the first 24 hours');
    expect(forMembers).toContain('A delegate, if the circle has one, gets the first 24 hours');
    for (const intro of [forOrganizer, forMembers]) {
      expect(intro).not.toMatch(/at once|No delegate goes first/);
      expect(intro).toContain('any other member can');
    }
    expect(organizerAwayTitleForOrganizer('unknown')).toBe('Others can step in');
    expect(organizerAwayTitleForOrganizer('valid')).toBe('Your delegate can step in');
  });

  it('feeds each page the delegate state, never a fixed one', () => {
    const manage = read('src/pages/circle/[id]/manage/index.tsx');
    const circle = read('src/pages/circle/[id]/index.tsx');
    expect(manage).toContain('awayDelegateState(autoReleaseUi.delegateStatus, members.length > 0)');
    expect(manage).toContain('organizerAwayTitleForOrganizer(awayDelegate)');
    expect(manage).not.toContain("'Your delegate can step in'");
    expect(circle).toMatch(/awayDelegateState\(\s*autoReleaseUi\.delegateStatus,\s*delegateMembershipReadFor !== null/);
    for (const page of [manage, circle]) {
      expect(page).not.toMatch(/organizerAwayIntro(ForOrganizer)?\([^)]*'(valid|none|invalid|unknown)'\)/);
    }
  });

  it('tells circle-page readers when there is no away period, and does not guess while loading', () => {
    expect(NO_AWAY_PERIOD_INTRO).toBe(
      'This circle has no away period. It can be stopped only by a stop vote, if a majority of members vote yes.',
    );
    expect(NO_AWAY_PERIOD_INTRO).not.toMatch(/delegate|24 hours/);
    expect(AWAY_SETTINGS_LOADING).not.toMatch(/delegate|away period|24 hours/);
    const circle = read('src/pages/circle/[id]/index.tsx');
    expect(circle).toMatch(
      /!recoveryStatus\s*\?\s*AWAY_SETTINGS_LOADING\s*:\s*!recoveryStatus\.autoReleaseEnabled\s*\?\s*NO_AWAY_PERIOD_INTRO\s*:\s*organizerAwayIntro\(/,
    );
  });

  it('shows "Checking…" on the circle page tiles while the delegate is unknown', () => {
    const circle = read('src/pages/circle/[id]/index.tsx');
    expect(circle).toContain("'Checking whether the delegate is still a member.'");
    expect(circle).toContain("'Checking whether they’re still a member.'");
  });
});

describe('who can call a stop vote', () => {
  it('matches the contract: the organizer or an eligible member can call it', () => {
    const move = read('move/sources/njangi_circles.move');
    const propose = move.slice(move.indexOf('public fun propose_emergency_stop('));
    expect(propose.slice(0, 600)).toMatch(
      /if \(sender != circle\.admin\) \{\s*assert_member_can_call_stop_vote\(circle, sender, clock\);/,
    );
  });

  it('offers members the call only once the package that allows it is live', () => {
    const page = read('src/pages/circle/[id]/index.tsx');
    expect(page).toMatch(/const canCallStopVote =\s*isMemberStopVoteEnabled\(\)\s*&& !isAdmin/);
    expect(page).toContain('{canCallStopVote && (');
    const move = read('move/sources/njangi_circles.move');
    expect(CALL_STOP_VOTE_LIMITS).toContain('every 30 days');
    expect(move).toContain('const MEMBER_STOP_VOTE_COOLDOWN_MS: u64 = THIRTY_DAYS_MS;');
    expect(CALL_STOP_VOTE_LINE).toContain('within seven days');
    expect(move).toContain('const EMERGENCY_STOP_VOTING_WINDOW_MS: u64 = SEVEN_DAYS_MS;');
  });

  it('never tells members they can stop a circle without a delegate on their own', () => {
    const noDelegate = getRecoveryDelegateCardCopy({
      statusKnown: true,
      loadError: false,
      autoReleaseEnabled: false,
      delegateStatus: 'none',
      authorityMode: 'member_fallback',
      circleIsActive: true,
    });
    expect(noDelegate.authorityModeHint).toBe(
      'This circle can still be stopped by a stop vote, if a majority of members vote yes.',
    );
    expect(read('src/pages/circle/[id]/index.tsx')).toContain(
      "'This circle was set up without a delegate, so stopping it needs a stop vote and a majority of members to vote yes.'",
    );
  });

  it('says members can call one only next to the flagged button, never in a sentence shown on every version', () => {
    const MEMBERS_START_THE_VOTE = [
      /majority vote of its members/i,
      /member-majority vote can stop/i,
      /members vote on stopping/i,
      /\bmembers?\b[^.]{0,40}\b(can|may|could)\s+(start|call|propose|open|create)\b[^.]{0,40}\b(stop|vote|proposal)/i,
    ];
    const files = [
      'src/lib/organizer-away-copy.ts',
      'src/lib/recovery-ui.ts',
      'src/pages/circle/[id]/index.tsx',
      'src/pages/circle/[id]/manage/index.tsx',
      'src/pages/learn/index.tsx',
    ];
    const offending: string[] = [];
    for (const file of files) {
      for (const segment of extractUserFacingText(file, read(file))) {
        const text = segment.text.replace(/\s+/g, ' ');
        if (MEMBERS_START_THE_VOTE.some((pattern) => pattern.test(text))) {
          offending.push(`${file}: ${text}`);
        }
      }
    }
    expect(offending).toEqual([]);
  });

  it('tells the organizer it is theirs to call, and keeps the learn page to what members decide', () => {
    expect(read('src/pages/circle/[id]/manage/index.tsx').replace(/\s+/g, ' ')).toContain(
      'You can ask the members to vote on stopping the circle. If a majority vote yes, the circle can be stopped',
    );
    expect(read('src/pages/learn/index.tsx')).toContain("'Members decide any stop vote',");
  });
});
