/**
 * The circle page's header said "Contributions follow a monthly (1st)
 * cadence and settle on the currently selected network", with chips
 * "Monthly (1st)" and "USD settlement" and a "Cycle cadence" tile. Members
 * read that as "everyone pays on the 1st of each month". The contract
 * schedules a round every lap ÷ members days (30 for monthly, 90 for
 * quarterly), a round is due at least a week after it opens, and the member
 * whose turn it is collects once everyone has paid (circle-quick-start.ts).
 *
 * Its recovery card, before Start, said both "No delegate goes first" and
 * "the delegate gets the first 24 hours … This circle needs a delegate, and
 * none is set." Start needs a delegate, so before Start it now says one
 * thing: the organizer chooses a delegate before the circle starts.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  COLLECT_SENTENCE,
  circleScheduleSummary,
  scheduleMemberCount,
} from '@/lib/circle-schedule-summary';
import { circlePageDelegateState, organizerAwayIntro } from '@/lib/organizer-away-copy';

const page = readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/index.tsx'), 'utf8');
const DAY = 24 * 60 * 60 * 1000;

describe('circleScheduleSummary', () => {
  it('monthly, rounds a week or more apart, before Start', () => {
    const summary = circleScheduleSummary({ cycleLength: 1, cycleDay: 1, members: 3, started: 'never-started' });
    expect(summary.sentence).toBe(
      'With 3 members, a round is due about every 10 days, so everyone gets one turn in about a month. ' +
        'The first round is due on or after the 1st. ' +
        'The member whose turn it is can collect the pot as soon as everyone has paid.',
    );
    expect(summary.roundsDue).toBe('About every 10 days');
    expect(summary.fullTurn).toBe('Everyone gets one turn in about a month');
  });

  it('monthly with 4 members rounds to the half day', () => {
    expect(circleScheduleSummary({ cycleLength: 1, cycleDay: 15, members: 4, started: 'started' }).roundsDue).toBe(
      'About every 7.5 days',
    );
  });

  it('monthly, closer than a week: the week sets the pace', () => {
    const summary = circleScheduleSummary({ cycleLength: 1, cycleDay: 22, members: 8, started: 'started' });
    expect(summary.sentence).toBe(
      'Each round gives members at least a week to pay, so with 8 members a round is due about every week ' +
        'and everyone gets one turn in about 8 weeks. ' +
        'The member whose turn it is can collect the pot as soon as everyone has paid.',
    );
    expect(summary.roundsDue).toBe('About every week');
    expect(summary.fullTurn).toBe('Everyone gets one turn in about 8 weeks');
  });

  it('quarterly, before Start, names the month window for the first date', () => {
    const summary = circleScheduleSummary({ cycleLength: 2, cycleDay: 1, members: 3, started: 'never-started' });
    expect(summary.sentence).toContain('a round is due about every 30 days, so everyone gets one turn in about 3 months.');
    expect(summary.sentence).toContain(
      'The first round is due on or after the 1st of a month 1 to 3 months after the circle starts.',
    );
    expect(circleScheduleSummary({ cycleLength: 2, cycleDay: 1, members: 13, started: 'started' }).roundsDue).toBe(
      'About every week',
    );
  });

  it('names the first date only before Start', () => {
    for (const started of ['started', 'unknown'] as const) {
      expect(circleScheduleSummary({ cycleLength: 1, cycleDay: 1, members: 3, started }).sentence).not.toMatch(
        /first round/,
      );
    }
  });

  it('weekly and the retired "every 2 weeks" both read as about every week', () => {
    for (const cycleLength of [0, 3]) {
      const summary = circleScheduleSummary({ cycleLength, cycleDay: 2, members: 5, started: 'never-started' });
      expect(summary.sentence).toBe(
        'With 5 members, a round is due about every week, so everyone gets one turn in about 5 weeks. ' +
          COLLECT_SENTENCE,
      );
      expect(summary.roundsDue).toBe('About every week');
    }
  });

  it('claims no numbers it cannot know when the member count is unknown', () => {
    const monthly = circleScheduleSummary({ cycleLength: 1, cycleDay: 1, members: null, started: 'started' });
    expect(monthly.sentence).toBe(`Each round gives members at least a week to pay. ${COLLECT_SENTENCE}`);
    expect(monthly.fullTurn).toBeNull();
    expect(circleScheduleSummary({ cycleLength: 0, cycleDay: 0, members: null, started: 'started' }).sentence).toBe(
      `A round is due about every week. ${COLLECT_SENTENCE}`,
    );
  });

  it('never says everyone pays on one day of the month, and always says who collects', () => {
    for (const cycleLength of [0, 1, 2, 3]) {
      for (const members of [null, 3, 4, 5, 8, 12, 13, 20]) {
        for (const started of ['never-started', 'started', 'unknown'] as const) {
          const { sentence, roundsDue } = circleScheduleSummary({ cycleLength, cycleDay: 1, members, started });
          expect(sentence).toContain(COLLECT_SENTENCE);
          expect(`${sentence} ${roundsDue}`).not.toMatch(
            /each month|every month|per month|cadence|settle|pays out|payout about every/i,
          );
          const days = /about every ([\d.]+) days/i.exec(sentence);
          if (days) expect(Number(days[1])).toBeGreaterThanOrEqual(7);
        }
      }
    }
  });

  it('divides by the members once started, and by the planned size before', () => {
    expect(scheduleMemberCount({ started: 'started', currentMembers: 4, maxMembers: 6 })).toBe(4);
    expect(scheduleMemberCount({ started: 'never-started', currentMembers: 1, maxMembers: 6 })).toBe(6);
    expect(scheduleMemberCount({ started: 'unknown', currentMembers: 4, maxMembers: 6 })).toBeNull();
    expect(scheduleMemberCount({ started: 'started', currentMembers: null, maxMembers: 6 })).toBeNull();
  });
});

describe('the circle page header, chips and tile use it', () => {
  it('drops the cadence and network wording', () => {
    expect(page).not.toContain('cadence and settle on the currently selected network');
    expect(page).not.toContain('} settlement');
    expect(page).not.toContain('Cycle cadence');
    expect(page).not.toContain('formatCycleInfo');
  });

  it('shows when rounds are due, the full turn, and the coin', () => {
    expect(page).toContain('{schedule?.sentence}');
    expect(page).toContain('{`Rounds due ${schedule?.roundsDue.toLowerCase() ?? \'\'}`}');
    expect(page).toContain('>Rounds due</p>');
    expect(page).toContain('{schedule.fullTurn}');
    expect(page).toContain("coinTerms.status === 'pinned' && coinTerms.symbol ?");
    expect(page).toContain('{`Paid in ${coinTerms.symbol}`}');
    expect(page).toContain('members: scheduleMemberCount(circle),');
  });
});

describe('the recovery card before Start', () => {
  it('turns a missing or departed delegate into "to choose" only before Start', () => {
    for (const delegate of ['none', 'invalid'] as const) {
      expect(circlePageDelegateState(delegate, 'never-started')).toBe('to-choose');
      expect(circlePageDelegateState(delegate, 'started')).toBe(delegate);
      expect(circlePageDelegateState(delegate, 'unknown')).toBe(delegate);
      expect(circlePageDelegateState(delegate, undefined)).toBe(delegate);
    }
    expect(circlePageDelegateState('valid', 'never-started')).toBe('valid');
    expect(circlePageDelegateState('unknown', 'never-started')).toBe('unknown');
  });

  it('says one thing: the organizer chooses a delegate before the circle starts', () => {
    const intro = organizerAwayIntro(74 * DAY, 'to-choose');
    expect(intro).toBe(
      'If the organizer doesn’t start the circle, open a new round or start a new lap for 74 days (the away period), the circle can be stopped ' +
        'and everyone given their security deposit back. The organizer chooses a delegate before the circle ' +
        'starts; the delegate gets the first 24 hours to do this, then any other member can.',
    );
    expect(intro).not.toMatch(/No delegate goes first|at once|as soon as that time is up/);
  });

  it('feeds the page the before-Start state, and the tiles agree with it', () => {
    expect(page).toMatch(/circlePageDelegateState\(\s*awayDelegateState\(/);
    expect(page).toContain('circle?.started,');
    expect(page).toContain("'The organizer chooses one before the circle starts.'");
    expect(page).toContain("'Not chosen yet'");
    expect(page).toContain(
      "'If no delegate has been chosen by then, members can act as soon as the away period runs out.'",
    );
    expect(page).toContain(
      "'If no delegate has been chosen by then, you can stop the circle as soon as the away period runs out.'",
    );
  });

  it('shows the away-period countdown once', () => {
    expect(page.match(/left in the away period/g)).toHaveLength(1);
    expect(page).toContain("'The away period counts from this date.'");
  });

  it('names the card in plain words', () => {
    expect(page).not.toContain('>Emergency recovery<');
    expect(page).not.toContain('>Recovery state<');
    expect(page).toContain('>Stopping the circle</span>');
    expect(page).toContain('>Stop status</p>');
    expect(page).toContain("'How this circle can be stopped'");
  });
});
