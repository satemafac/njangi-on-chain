/**
 * NJA-4810 — the circle page showed "Awaiting activation" and "Active" at
 * once: an activation badge next to the recovery state's badge, whose resting
 * state is labelled "Active". circleStatusBadge (src/lib/circle-status-badge.ts)
 * gives the page ONE status from one read of the circle's state; these are its
 * rules, as behaviour. No network.
 */
import { circleStatusBadge, recoveryStateCardLabel } from '../../lib/circle-status-badge';
import { circleStartedFromFields } from '../../lib/cycle-escrow-discovery';

describe('circleStatusBadge', () => {
  it('a circle that has never started awaits activation, whatever its resting recovery state', () => {
    const badge = circleStatusBadge({ isActive: false, started: 'never-started', recoveryRawState: 0 });
    expect(badge).toEqual({ label: 'Awaiting activation', tone: 'waiting' });
    expect(badge.label).not.toMatch(/^Active/);
  });

  it('an active circle is active, with no second status', () => {
    expect(circleStatusBadge({ isActive: true, started: 'started', recoveryRawState: 0 })).toEqual({
      label: 'Active circle',
      tone: 'active',
    });
  });

  it('a stop outranks the lifecycle: a stopped circle is never "Awaiting activation"', () => {
    for (const recoveryRawState of [2, 3]) {
      for (const started of ['never-started', 'started', 'unknown'] as const) {
        expect(circleStatusBadge({ isActive: false, started, recoveryRawState })).toEqual({
          label: 'Stopped',
          tone: 'stopped',
        });
      }
    }
  });

  it('a circle the organizer closed reads "Closed", not as an emergency stop', () => {
    expect(
      circleStatusBadge({ isActive: false, started: 'started', recoveryRawState: 2, closedByOrganizer: true }),
    ).toEqual({ label: 'Closed', tone: 'neutral' });
  });

  it('a stopped circle whose close record could not be read is "Stopped", without the alarm colour', () => {
    expect(
      circleStatusBadge({ isActive: false, started: 'started', recoveryRawState: 3, closedByOrganizer: null }),
    ).toEqual({ label: 'Stopped', tone: 'neutral' });
  });

  it('a proposed stop on a running circle says so', () => {
    expect(circleStatusBadge({ isActive: true, started: 'started', recoveryRawState: 1 })).toEqual({
      label: 'Stop proposed',
      tone: 'warning',
    });
  });

  it('an unreadable is_active is unknown, never active or awaiting activation', () => {
    for (const recoveryRawState of [0, null, undefined]) {
      expect(circleStatusBadge({ isActive: null, started: 'unknown', recoveryRawState })).toEqual({
        label: 'Status unknown',
        tone: 'unknown',
      });
    }
  });

  it('a circle that started and is no longer active is "Inactive", never "Awaiting activation"', () => {
    expect(circleStatusBadge({ isActive: false, started: 'started', recoveryRawState: 0 })).toEqual({
      label: 'Inactive',
      tone: 'neutral',
    });
    // Not placeable (current_cycle unread): no claim that it never started.
    expect(circleStatusBadge({ isActive: false, started: 'unknown', recoveryRawState: null }).label).toBe(
      'Inactive',
    );
  });

  it('without a CircleConfig read, the lifecycle alone speaks', () => {
    expect(circleStatusBadge({ isActive: true, started: 'started', recoveryRawState: null }).label).toBe(
      'Active circle',
    );
    expect(circleStatusBadge({ isActive: false, started: 'never-started' }).label).toBe('Awaiting activation');
  });

  it('the field shapes testnet serves each get one status', () => {
    // Field shapes as testnet serves them (gRPC/GraphQL): an active circle,
    // a never-started circle and a stopped, refunded one.
    const read = (fields: Record<string, unknown>, recoveryRawState: number) =>
      circleStatusBadge({
        isActive: typeof fields.is_active === 'boolean' ? fields.is_active : null,
        started: circleStartedFromFields(fields),
        recoveryRawState,
      }).label;
    expect(read({ is_active: true, current_cycle: '1' }, 0)).toBe('Active circle');
    expect(read({ is_active: false, current_cycle: '0' }, 0)).toBe('Awaiting activation');
    expect(read({ is_active: false, current_cycle: '1' }, 3)).toBe('Stopped');
  });
});

describe('recoveryStateCardLabel', () => {
  it('the resting recovery state no longer reads "Active"', () => {
    expect(recoveryStateCardLabel(0, false)).toBe('No stop in progress');
    expect(recoveryStateCardLabel(null, false)).toBe('No stop in progress');
    expect(recoveryStateCardLabel(undefined, true)).toBe('Loading');
  });

  it('a stop in progress keeps its own label', () => {
    expect(recoveryStateCardLabel(1, false)).toBe('Stop proposed');
    expect(recoveryStateCardLabel(2, false)).toBe('Stopped');
    expect(recoveryStateCardLabel(3, true)).toBe('Refunded');
  });
});
