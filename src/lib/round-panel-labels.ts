// round-panel-labels.ts — what the round panel's first two tiles say.
//
// On a phone the recipient read "Your share this round 0.1 USDC" beside
// "Whose turn it is · Circle admin", and took it as a share still owed. The
// recipient pays nothing into their own round: the pot comes to them. The
// tiles now say so to them, and name whose turn it is in plain words.
//
// These are display labels only. Who may pay or collect is still decided by
// the signed-in signer (isUserRecipient in the panel); the labels follow the
// viewer the page knows, so a member whose signer is not loaded yet still
// reads their own turn correctly.

import type { EscrowStage } from './cycle-escrow-collect';

export type WhoseTurnLabel =
  /** No recipient read yet. */
  | { kind: 'unknown' }
  /** The viewer is this round's recipient. */
  | { kind: 'you' }
  /** A name from the circle's join requests. */
  | { kind: 'name'; name: string }
  /** The circle's organizer, who never files a join request: no name is stored. */
  | { kind: 'organizer' }
  /** Anyone else the app has no name for. */
  | { kind: 'address'; address: string };

export interface WhoseTurnInput {
  recipient: string | null;
  viewer: string | null;
  /** address → display name, keyed by lowercase or as-is. */
  memberNames?: Record<string, string>;
  adminAddress?: string | null;
}

const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function whoseTurnLabel({ recipient, viewer, memberNames, adminAddress }: WhoseTurnInput): WhoseTurnLabel {
  if (!recipient) return { kind: 'unknown' };
  if (same(recipient, viewer)) return { kind: 'you' };
  const name = memberNames?.[recipient.toLowerCase()] ?? memberNames?.[recipient];
  if (name) return { kind: 'name', name };
  if (same(recipient, adminAddress)) return { kind: 'organizer' };
  return { kind: 'address', address: recipient };
}

export type ShareTileLabel =
  /** Everyone but the recipient: their share, as an amount. */
  | { kind: 'share' }
  /** The recipient: nothing to pay, and, while it is still coming, the pot. */
  | { kind: 'nothing-to-pay'; note: 'pot-once-everyone-pays' | 'pot-ready-to-collect' | null };

export function shareTileLabel({
  viewerIsRecipient,
  stage,
}: {
  viewerIsRecipient: boolean;
  stage: EscrowStage;
}): ShareTileLabel {
  if (!viewerIsRecipient) return { kind: 'share' };
  // Only while the pot can still come to them: not after it was collected,
  // sent back, or left past its collect window.
  if (stage === 'in-progress' || stage === 'stalled') {
    return { kind: 'nothing-to-pay', note: 'pot-once-everyone-pays' };
  }
  if (stage === 'full-waiting-for-claim') {
    return { kind: 'nothing-to-pay', note: 'pot-ready-to-collect' };
  }
  return { kind: 'nothing-to-pay', note: null };
}

/**
 * The progress ring's centre: "1 of 2" over "paid". It used to print the
 * percentage over a fixed "Complete", so a half-paid round read "50%
 * COMPLETE". Paid is never shown above the number needed.
 */
export function progressRingCount(
  paidSoFar: number,
  totalRequired: number,
): { paid: number; required: number; compact: boolean } {
  const required = Math.max(0, totalRequired);
  const paid = Math.max(0, Math.min(paidSoFar, required));
  // "10 of 12" needs a smaller size to stay inside the ring.
  return { paid, required, compact: paid >= 10 || required >= 10 };
}

/**
 * The round panel's sentences that name the round ("Round {round} was
 * cancelled …"). Each has a `.noNumber` twin that says "this round" instead,
 * used when the circle-wide round number cannot be worked out
 * (round-number.ts returns null): the panel never prints "round —".
 */
export const ROUND_NUMBERED_KEYS = [
  'escrow.header.noCircle',
  'escrow.claimExpired',
  'escrow.refunded',
  'escrow.refundedExpired',
  'escrow.stalled',
  'escrow.stalled.stopped',
  'escrow.completed.openNextRound',
  'escrow.completed.resumeCycle',
  'escrow.completed.advanceRotation',
  'escrow.completed.unknown',
] as const;

/** `key` when the round's number is known, else its "this round" twin. */
export function roundCopyKey(key: string, roundNo: number | null): string {
  return roundNo === null ? `${key}.noNumber` : key;
}
