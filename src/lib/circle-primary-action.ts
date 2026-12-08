// circle-primary-action.ts — the one button a dashboard circle card leads with.
//
// A running circle's card said "Contribute" to everyone, including the member
// whose turn it was once the pot was full: the one person in the round with
// nothing to pay, and a payout waiting. The round strip above the cards
// (NjangiRoundAlerts) already finds that case from the round itself: the pot
// is full, this member is its recipient, it has not been collected or sent
// back, and its collect window is still open on the chain clock. The
// dashboard passes that finding here, and the card says "Collect" and opens
// the round panel at its Collect button.
//
// Anything the strip could not read stays as it was ("Contribute"): an
// unknown round is never shown as ready to collect.

/** The id of the round panel's action row, where its Collect button sits. */
export const COLLECT_ANCHOR = 'collect';

export type CirclePrimaryActionKind = 'collect' | 'contribute' | 'manage' | 'open';

export interface CirclePrimaryAction {
  kind: CirclePrimaryActionKind;
  label: 'Collect' | 'Contribute' | 'Manage' | 'Open';
  href: string;
}

export interface CircleForPrimaryAction {
  id: string;
  isActive: boolean;
  isAdmin: boolean;
}

/**
 * The card's main button. `yourTurnToCollect` is true only for a circle the
 * round strip read as full, with this member as its recipient and the payout
 * still collectable.
 */
export function circlePrimaryAction(
  circle: CircleForPrimaryAction,
  { yourTurnToCollect }: { yourTurnToCollect: boolean },
): CirclePrimaryAction {
  if (yourTurnToCollect) {
    return {
      kind: 'collect',
      label: 'Collect',
      href: `/circle/${circle.id}/contribute#${COLLECT_ANCHOR}`,
    };
  }
  if (circle.isActive) {
    return { kind: 'contribute', label: 'Contribute', href: `/circle/${circle.id}/contribute` };
  }
  if (circle.isAdmin) {
    return { kind: 'manage', label: 'Manage', href: `/circle/${circle.id}/manage` };
  }
  return { kind: 'open', label: 'Open', href: `/circle/${circle.id}` };
}

/**
 * One stable string for a set of circle ids, so a page can keep "whose turn
 * is it" in state and skip the update when a fresh scan finds the same set.
 */
export function circleIdSetKey(ids: readonly string[]): string {
  return Array.from(new Set(ids)).sort().join(',');
}
