// goal-viewer-role.ts: who the person looking at a shared goal is to it, and
// how the goal's receiver is named to them. Presentation only: nothing here
// decides what a viewer may do. The contract does that.

export interface GoalParties {
  /** The address that opened the goal (the only one who can cancel early). */
  admin: string;
  /** The address the whole pot is paid to. */
  beneficiary: string;
}

export interface GoalViewerRole {
  /** The pot is paid to the viewer. */
  isReceiver: boolean;
  /** The viewer opened the goal. */
  isOpener: boolean;
  /** The receiver and the opener are the same address. */
  receiverOpenedIt: boolean;
}

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const norm = (v: string) => {
    const t = v.trim().toLowerCase();
    // Leading zeros are not significant in an address.
    const hex = (t.startsWith('0x') ? t.slice(2) : t).replace(/^0+/, '');
    return hex;
  };
  const left = norm(a);
  return left !== '' && left === norm(b);
}

/** A signed-out viewer (null) is nobody to the goal. */
export function goalViewerRole(viewer: string | null | undefined, goal: GoalParties): GoalViewerRole {
  return {
    isReceiver: same(viewer, goal.beneficiary),
    isOpener: same(viewer, goal.admin),
    receiverOpenedIt: same(goal.beneficiary, goal.admin),
  };
}

/** 0x86b8…8722: enough to recognise, short enough to read. */
export function shortAddress(addr: string): string {
  return addr.length > 12 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr;
}

/** The receiver as a word in a sentence: "you" to the receiver, a short address to everyone else. */
export function receiverName(role: GoalViewerRole, beneficiary: string): string {
  return role.isReceiver ? 'you' : shortAddress(beneficiary);
}

/**
 * One short line about who opened the goal, from the viewer's side, or null
 * when there is nothing to add (a stranger looking at a goal a third person
 * opened learns that from the "Opened by" fact instead).
 */
export function openerLine(role: GoalViewerRole): string | null {
  if (role.isOpener) return 'You opened this goal.';
  if (role.receiverOpenedIt) return 'The receiver opened this goal.';
  return null;
}
