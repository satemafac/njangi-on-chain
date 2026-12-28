// circle-status-badge.ts — the ONE status a circle page shows in its header.
//
// The circle page used to show two badges side by side: one for whether the
// circle is active, one for its recovery state. A brand-new circle read
// "Awaiting activation" next to "Active", because the second badge is the
// recovery machinery's state, whose resting value (0) is labelled "Active"
// (recovery-liveness.ts getRecoveryStateLabel). Both were true about
// different things, and together they told a member nothing.
//
// One badge now, from the circle state the page read once: the circle
// object's `is_active` and `current_cycle`, and the CircleConfig's
// `recovery_state`. A stop outranks everything (an inactive circle that was
// stopped is "Stopped", never "Awaiting activation"); then a stop that is
// only proposed; then the circle's own lifecycle. A field that could not be
// read gives "Status unknown", never a guess either way.

import { getRecoveryStateLabel } from './recovery-liveness';

export type CircleStatusTone = 'active' | 'waiting' | 'stopped' | 'warning' | 'neutral' | 'unknown';

export interface CircleStatusBadge {
  label: string;
  tone: CircleStatusTone;
}

export interface CircleStatusInput {
  /** The circle's `is_active`; null when it could not be read. */
  isActive: boolean | null;
  /**
   * circleStartedFromFields (cycle-escrow-discovery.ts) on the same circle
   * read: a circle that is not active with `current_cycle` 0 has never
   * started. 'unknown' when either field is missing or malformed.
   */
  started: 'never-started' | 'started' | 'unknown';
  /**
   * The CircleConfig's `recovery_state` (0 none, 1 stop proposed, 2 stopped,
   * 3 stopped and refunded). Null or undefined when the circle has no
   * CircleConfig or it has not been read: then only the lifecycle speaks.
   */
  recoveryRawState?: number | null;
  /**
   * The circle carries a planned-close record (v11-circle-tx.ts
   * readCircleCompletion): a stop by the organizer at the end, not an
   * emergency. Null when that record could not be read: the circle is
   * stopped either way, but which kind of stop is unknown. Only consulted
   * for a stopped circle.
   */
  closedByOrganizer?: boolean | null;
  /**
   * The circle's `paused_after_cycle`: every member has collected once and
   * the organizer has not started the next lap. A running circle in that
   * state is between laps, which is what its other pages call it.
   */
  pausedAfterCycle?: boolean | null;
}

/** The one header badge for a circle, from one read of its state. */
export function circleStatusBadge(input: CircleStatusInput): CircleStatusBadge {
  const { isActive, started, recoveryRawState, closedByOrganizer, pausedAfterCycle } = input;

  if (recoveryRawState === 2 || recoveryRawState === 3) {
    if (closedByOrganizer === true) return { label: 'Closed', tone: 'neutral' };
    // Unknown kind of stop: say only what is known, without the alarm colour.
    if (closedByOrganizer === null) return { label: 'Stopped', tone: 'neutral' };
    return { label: 'Stopped', tone: 'stopped' };
  }
  if (recoveryRawState === 1) {
    return { label: 'Stop proposed', tone: 'warning' };
  }

  if (isActive === null) return { label: 'Status unknown', tone: 'unknown' };
  if (isActive && pausedAfterCycle === true) return { label: 'Between laps', tone: 'waiting' };
  if (isActive) return { label: 'Active circle', tone: 'active' };
  if (started === 'never-started') return { label: 'Not started yet', tone: 'waiting' };
  // Not active, and either started (current_cycle past 0) or not placeable:
  // it is not running, and nothing read says why.
  return { label: 'Inactive', tone: 'neutral' };
}

/**
 * The label of the page's "Recovery state" card. Its resting state (0) used
 * to read "Active" too, on circles that were not; it says what it means. A
 * proposed stop reads as the header does.
 */
export function recoveryStateCardLabel(rawState: number | null | undefined, loading: boolean): string {
  if (rawState === 1) return 'Stop proposed';
  if (rawState === 2 || rawState === 3) return getRecoveryStateLabel(rawState);
  if ((rawState === null || rawState === undefined) && loading) return 'Loading';
  return 'No stop in progress';
}
