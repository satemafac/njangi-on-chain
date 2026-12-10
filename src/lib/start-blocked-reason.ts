// start-blocked-reason.ts — the one line under a greyed "Start circle".
//
// The reason the button is off lived only in a hover tooltip, so on a phone
// the organizer saw a grey button and nothing else (walk 3, F7/D). This is
// the same first sentence the tooltip leads with, checked in the same order
// as the button's own conditions, so the line and the button cannot
// disagree. The tooltip keeps its lists of names.
//
// Null when nothing blocks the start. The unread and delegate lines are
// also null while the delegate box above the button is showing: it already
// says the same thing, with its own button, and the page never says it twice.

import { DELEGATE_SETTINGS_UNREAD } from './start-delegate-step';

export type StartBlockedInput = {
  /** The away settings are still loading. */
  checking: boolean;
  /** The away settings, or whether the circle was stopped, did not read. */
  unread: boolean;
  /** The delegate box above the button is showing (unread, or a step to take). */
  delegateBoxShown: boolean;
  currentMembers: number;
  /** The away period needs a delegate and none valid is chosen. */
  delegateMissing: boolean;
  allDepositsPaid: boolean;
  rotationSet: boolean;
  /** Where the circle stands: confirmations still due, or the order changed since. */
  migration: 'settled' | 'pending' | 'order-changed';
};

export const START_MIN_MEMBERS = 3;

export function startBlockedReason(input: StartBlockedInput): string | null {
  if (input.checking) return DELEGATE_SETTINGS_UNREAD.checking;
  if (input.unread) return input.delegateBoxShown ? null : DELEGATE_SETTINGS_UNREAD.short;
  if (input.currentMembers < START_MIN_MEMBERS) {
    return `You need at least ${START_MIN_MEMBERS} members to start (you have ${input.currentMembers} now).`;
  }
  if (input.delegateMissing) return input.delegateBoxShown ? null : 'Choose a delegate before you start the circle.';
  if (!input.allDepositsPaid) return 'Every member must pay their security deposit before you start.';
  if (!input.rotationSet) return 'Set the rotation order for every member before you start.';
  if (input.migration === 'order-changed') {
    return 'The payout order changed after members confirmed it. Open Circle history above to record it again.';
  }
  if (input.migration === 'pending') {
    return 'Every member must confirm where this circle currently stands before it can start.';
  }
  return null;
}
