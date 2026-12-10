// manage-page-copy.ts — Plain words for the manage page's header and its
// phone shortcut tiles.
//
// Phone walks (2026-12-05 and 2026-12-08) found that the top of the page read
// as if something were wrong with a brand-new, healthy circle:
// "RECOVERY · Active · Emergency stop controls", "TOOLS · Token routing ·
// Advanced admin setup", and a header promising "token routing". This file
// holds those words, so a test can read them and the page stays thin.
//
// The safety tile reports only what was read. While the circle's safety
// status is loading it says so, and when the read failed it says it could
// not check: an unread status is never shown as "Nothing needs you".

/** The header's one-line description of the page. */
export const MANAGE_PAGE_INTRO =
  'Approve new members, set the payout order and run each round from here.';

/** The header's eyebrow, above the circle's name. */
export const MANAGE_PAGE_EYEBROW = 'Organizer';

/** The shortcut tile for the circle-coin section: an advanced setting, not a main task. */
export const ADVANCED_TILE = {
  eyebrow: 'Advanced',
  title: 'Circle coin',
  detail: 'Most circles never change this',
} as const;

export interface SafetyTileInput {
  /** True once the safety status has been read. */
  statusKnown: boolean;
  /** True when the last read of the safety status failed. */
  loadError: boolean;
  /** The contract's recovery state: 0 running, 1 vote open, 2 stopped, 3 refunded. */
  rawState: number | null;
  /** The latest stop vote, if any, and where it stands. */
  proposal: {
    yesVotes: number;
    majorityThreshold: number;
    phase: 'pending' | 'passed' | 'failed';
  } | null;
  /**
   * The circle carries the organizer's close record (readCircleCompletion):
   * a planned close, not an emergency stop.
   */
  closedByOrganizer?: boolean;
}

export interface SafetyTile {
  eyebrow: string;
  title: string;
  detail: string;
}

const EYEBROW = 'Safety';

/**
 * What the phone shortcut tile for the safety section says. Calm when nothing
 * is happening; specific when a vote is open or the circle was stopped.
 */
export function safetyTile({
  statusKnown,
  loadError,
  rawState,
  proposal,
  closedByOrganizer = false,
}: SafetyTileInput): SafetyTile {
  if (!statusKnown || rawState === null) {
    return loadError
      ? { eyebrow: EYEBROW, title: 'Couldn’t check', detail: 'Open to try again' }
      : { eyebrow: EYEBROW, title: 'Checking…', detail: 'Emergency stop' };
  }
  if (closedByOrganizer && (rawState === 2 || rawState === 3)) {
    return {
      eyebrow: EYEBROW,
      title: 'Circle closed',
      detail: rawState === 3 ? 'Deposits returned' : 'See what happens next',
    };
  }
  if (rawState === 2) {
    return { eyebrow: EYEBROW, title: 'Circle stopped', detail: 'See what happens next' };
  }
  if (rawState === 3) {
    return { eyebrow: EYEBROW, title: 'Circle stopped', detail: 'Refunds sent' };
  }
  const tally = proposal ? `${proposal.yesVotes} of ${proposal.majorityThreshold} yes votes` : null;
  if (proposal?.phase === 'passed' && tally) {
    return { eyebrow: EYEBROW, title: 'Stop vote passed', detail: tally };
  }
  if (proposal?.phase === 'pending' && tally) {
    return { eyebrow: EYEBROW, title: 'Stop vote open', detail: tally };
  }
  if (rawState === 1) {
    // A vote is open but its details were not read: say so, never "nothing".
    return { eyebrow: EYEBROW, title: 'Stop vote open', detail: 'Open to see the vote' };
  }
  if (rawState !== 0) {
    // A state this app does not know: point at the section, claim nothing.
    return { eyebrow: EYEBROW, title: 'See safety status', detail: 'Open for details' };
  }
  // Running, with no vote open (a failed vote is over and needs nothing).
  return { eyebrow: EYEBROW, title: 'Nothing needs you', detail: 'Emergency stop, if ever needed' };
}

/**
 * The roster's "Not started" holds only for a circle that never started:
 * Start sets its cycle to 1 (the contract keeps 0 until then), and only a
 * stop makes a circle not active again. An unread circle is not "not started".
 */
export function circleNotStarted(circle: { isActive: boolean; currentCycle: number } | null): boolean {
  return circle !== null && !circle.isActive && circle.currentCycle <= 0;
}

/** A member card's status while the read it needs is still out, or failed. */
export function unreadMemberStatus(checking: boolean): { label: string; detail: string } {
  return checking
    ? { label: 'Checking…', detail: 'Reading this circle’s status.' }
    : { label: 'Couldn’t check', detail: 'Refresh to check this circle’s status.' };
}
