// circle-lifecycle-label.ts — one word for where a circle stands, for the
// manage page (header, Overview, Status card, Circle snapshot) and the
// contribute page's header chip.
//
// Those spots said "Inactive" for a circle that had not started yet, next
// to a recovery badge reading "Active". "Inactive" told nobody whether the
// circle was waiting to start, between laps, or over. The contract keeps the
// three apart (njangi_circles.move):
//
// - Start (activate_circle) sets is_active and moves current_cycle from 0
//   to 1; until then the circle has not started.
// - When the last member of a lap collects, paused_after_cycle turns on and
//   is_active stays on: the circle is between laps.
// - Only a stop (stop_internal: the members' vote, the away period, or the
//   organizer's planned close) turns is_active off again.
//
// A field that was not read gives "Checking…" or "Couldn’t check", never a
// guess either way (the same rule as manage-page-copy.ts unreadMemberStatus).

export type CircleLifecycleLabel =
  | 'Active'
  | 'Paused between laps'
  | 'Not started yet'
  | 'Closed by the organizer'
  | 'Stopped'
  | 'Checking…'
  | 'Couldn’t check';

export interface CircleLifecycleLabelInput {
  /** The circle's is_active; null or undefined when it was not read. */
  isActive: boolean | null | undefined;
  /** The circle's paused_after_cycle; null or undefined when it was not read. */
  pausedAfterCycle: boolean | null | undefined;
  /** The circle's current_cycle (0 until Start); null or undefined when it was not read. */
  currentCycle: number | null | undefined;
  /** The circle's stop state: true stopped, false not stopped, null or undefined not read. */
  stopped?: boolean | null;
  /** The stop was the organizer's planned close (its completion record was read). */
  closedByOrganizer?: boolean | null;
  /** A read the label still needs is in flight. */
  checking?: boolean;
}

export function circleLifecycleLabel(input: CircleLifecycleLabelInput): CircleLifecycleLabel {
  if (input.stopped === true) return input.closedByOrganizer === true ? 'Closed by the organizer' : 'Stopped';
  if (input.isActive === true) return input.pausedAfterCycle === true ? 'Paused between laps' : 'Active';
  // Not started: only when the stop state was read and says not stopped. A
  // circle can be stopped before Start (the organizer's stop, the away
  // period), and an unread stop state is not "not stopped".
  if (input.isActive === false && input.currentCycle === 0 && input.stopped === false) return 'Not started yet';
  // Not active with the stop state unread (before or after Start), or
  // is_active itself was not read.
  return input.checking ? 'Checking…' : 'Couldn’t check';
}
