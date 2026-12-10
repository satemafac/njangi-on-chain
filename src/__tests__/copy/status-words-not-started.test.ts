/**
 * A circle that had not started read "Inactive" (dashboard jump list and
 * card, manage header, Overview, Status card and Circle snapshot, contribute
 * chip), next to a recovery badge reading "Active". The contract keeps the
 * states apart: Start moves current_cycle from 0 to 1, the end of a lap sets
 * paused_after_cycle while the circle stays active, and only a stop turns an
 * active circle off again (njangi_circles.move). Each spot now says which,
 * and "Checking…" / "Couldn’t check" when it was not read.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { circleLifecycleLabel } from '@/lib/circle-lifecycle-label';
import { listedCircleStatus } from '@/lib/circle-list-status';

const read = (relative: string) => readFileSync(path.resolve(__dirname, '../..', relative), 'utf8');
const dashboard = read('pages/dashboard.tsx');
const manage = read('pages/circle/[id]/manage/index.tsx');
const contribute = read('pages/circle/[id]/contribute/index.tsx');

describe('circleLifecycleLabel', () => {
  it('a circle that has not started', () => {
    expect(circleLifecycleLabel({ isActive: false, pausedAfterCycle: false, currentCycle: 0, stopped: false })).toBe(
      'Not started yet',
    );
  });

  it('a running circle, and one between laps', () => {
    expect(circleLifecycleLabel({ isActive: true, pausedAfterCycle: false, currentCycle: 3 })).toBe('Active');
    expect(circleLifecycleLabel({ isActive: true, pausedAfterCycle: null, currentCycle: 3 })).toBe('Active');
    expect(circleLifecycleLabel({ isActive: true, pausedAfterCycle: true, currentCycle: 3 })).toBe(
      'Paused between laps',
    );
  });

  it('a stop outranks the lifecycle, and names the organizer’s close', () => {
    for (const currentCycle of [0, 2]) {
      expect(circleLifecycleLabel({ isActive: false, pausedAfterCycle: false, currentCycle, stopped: true })).toBe(
        'Stopped',
      );
      expect(
        circleLifecycleLabel({
          isActive: false,
          pausedAfterCycle: false,
          currentCycle,
          stopped: true,
          closedByOrganizer: true,
        }),
      ).toBe('Closed by the organizer');
    }
  });

  it('never guesses when a read is missing', () => {
    // Not active after it started, with the stop state unread.
    expect(circleLifecycleLabel({ isActive: false, pausedAfterCycle: false, currentCycle: 2, stopped: null })).toBe(
      'Couldn’t check',
    );
    expect(
      circleLifecycleLabel({ isActive: false, pausedAfterCycle: false, currentCycle: 2, stopped: null, checking: true }),
    ).toBe('Checking…');
    expect(circleLifecycleLabel({ isActive: null, pausedAfterCycle: null, currentCycle: null })).toBe('Couldn’t check');
    expect(circleLifecycleLabel({ isActive: false, pausedAfterCycle: false, currentCycle: null })).toBe(
      'Couldn’t check',
    );
  });

  it('never says "Inactive"', () => {
    for (const isActive of [true, false, null]) {
      for (const pausedAfterCycle of [true, false, null]) {
        for (const currentCycle of [0, 1, 4, null]) {
          for (const stopped of [true, false, null]) {
            expect(circleLifecycleLabel({ isActive, pausedAfterCycle, currentCycle, stopped })).not.toBe('Inactive');
          }
        }
      }
    }
  });
});

describe('listedCircleStatus with the lifecycle fields', () => {
  it('reads "Not started yet", "Paused between laps" and "Ended" from the record', () => {
    expect(listedCircleStatus({ isActive: false, currentCycle: 0 }, 'read').label).toBe('Not started yet');
    expect(listedCircleStatus({ isActive: true, isPausedAfterCycle: true, currentCycle: 2 }, 'read').label).toBe(
      'Paused between laps',
    );
    expect(listedCircleStatus({ isActive: false, isPausedAfterCycle: false, currentCycle: 2 }, 'read').label).toBe(
      'Ended',
    );
    expect(listedCircleStatus({ isActive: true, isPausedAfterCycle: false, currentCycle: 2 }, 'read').label).toBe(
      'Active',
    );
  });

  it('a failed fresh read still outranks the record', () => {
    expect(listedCircleStatus({ isActive: false, currentCycle: 0 }, 'unknown').label).toBe('Status unknown');
  });
});

describe('the pages use them', () => {
  it('the dashboard card names the state instead of "inactive"', () => {
    expect(dashboard).toContain("'Couldn’t check this circle’s status just now.'");
    expect(dashboard).toContain("'This circle has ended. Open details to see your security deposit.'");
    expect(dashboard).toContain("'Not started yet. Open Manage to start it.'");
    expect(dashboard).toContain("'Not started yet. The organizer starts it when everyone is ready.'");
    expect(dashboard).toContain('[joinRequestReadings, memberDepositReadings, coinTermsById, nextPayoutFor, liveLifecycle]');
  });

  it('manage takes every status spot from circleLifecycleLabel', () => {
    expect(manage).toContain('const circleStatusLabel = circleLifecycleLabel({');
    expect(manage).not.toMatch(/isActive \? 'Active' : 'Inactive'/);
    expect(manage).not.toContain("circle?.paused ? 'Paused'");
    expect(manage).toContain("circleStatusLabel === 'Paused between laps'");
  });

  it('manage’s recovery badge never reads "Active"', () => {
    expect(manage).toContain('stateLabel={recoveryStateCardLabel(recoveryStatus?.rawState, loadingRecoveryStatus)}');
    expect(manage).not.toContain("(loadingRecoveryStatus ? 'Loading' : 'Active')");
  });

  it('manage’s stop card says nothing more under "No stop vote is open"', () => {
    expect(manage).not.toContain('No proposal is active');
    expect(manage).not.toContain('halted and refunded');
  });

  it('the contribute chip uses it for a circle that has not ended', () => {
    expect(contribute).toContain(': circleLifecycleLabel({');
    expect(contribute).not.toMatch(/isActive \? 'Active' : 'Inactive'/);
  });
});
