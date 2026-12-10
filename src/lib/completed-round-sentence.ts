// completed-round-sentence.ts — the sentence under a settled round, for the
// reader who is looking at it.
//
// The escrow.completed.* sentences name the recipient through {recipient}
// and the next step's actor as "the circle admin". Read by the organizer
// who had just collected, round 2 said "Circle admin has collected the
// payout. The circle admin can open the next round". The organizer has no
// stored name (they never file a join request), so the panel calls them
// "The organizer", and "You" when they are the reader.
//
// "You" cannot go into {recipient}: "You has collected", "Vous a récupéré".
// So, where the reader's language has them, the sentence is built from
// three short parts: the round, who collected ("You collected the payout"
// for the recipient), and the next step, addressed to the organizer as
// "You". A language without them keeps its escrow.completed.* sentence.

import type { NextRoundAction } from './cycle-round-progression';

/** The next-step sentence keys, for a member reading and for the organizer reading. */
export const NEXT_STEP_KEYS: Readonly<Record<NextRoundAction, { member: string; organizer: string }>> = {
  'open-next-round': { member: 'escrow.next.openNextRound', organizer: 'escrow.next.openNextRound.you' },
  'resume-cycle': { member: 'escrow.next.resumeCycle', organizer: 'escrow.next.resumeCycle.you' },
  'advance-rotation': { member: 'escrow.next.advanceRotation', organizer: 'escrow.next.advanceRotation.you' },
  unknown: { member: 'escrow.next.unknown', organizer: 'escrow.next.unknown' },
};

/** The key whose presence says the reader's language has the parts. */
export const COMPLETED_PARTS_PROBE_KEY = 'escrow.done.collected';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function completedRoundSentence(
  t: Translate,
  input: {
    action: NextRoundAction;
    roundNo: number | null;
    /** The recipient's name, "The organizer", or a short address; never "You". */
    recipientLabel: string;
    viewerIsRecipient: boolean;
    viewerIsOrganizer: boolean;
  },
): string {
  const done = input.roundNo === null ? t('escrow.done.noNumber') : t('escrow.done.round', { round: input.roundNo });
  const collected = input.viewerIsRecipient
    ? t('escrow.done.youCollected')
    : t('escrow.done.collected', { recipient: input.recipientLabel });
  const keys = NEXT_STEP_KEYS[input.action];
  const next = t(input.viewerIsOrganizer ? keys.organizer : keys.member);
  return `${done} ${collected} ${next}`;
}
