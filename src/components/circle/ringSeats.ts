// ringSeats.ts — a round's members as seats for RotationRing.
//
// Presentation only: it reads what the round panel already read (the
// snapshot's member list in payout order, the recipient, who has paid) and
// decides nothing about money. A member list that was not read gives no
// seats; nothing here invents one.

import type { RingSeat } from '@/components/njangi';

export interface RoundSeatsInput {
  /** The round snapshot's member list, in payout order. */
  members: readonly string[];
  /** This round's recipient. */
  recipient: string | null;
  /** Members whose share for this round is in. */
  contributors: readonly string[];
  /** The signed-in member, if known. */
  viewer?: string | null;
  /** What to call a member (a name, "You", "The organizer", a short address). */
  labelFor: (address: string) => string;
  /** The recipient has collected this round. */
  collected?: boolean;
  /** Every member has collected (the circle is between laps). */
  lapDone?: boolean;
  /** No share counts any more (the round was sent back or collected). */
  hidePaid?: boolean;
}

export function roundRingSeats(input: RoundSeatsInput): RingSeat[] {
  const { members, recipient, contributors, viewer, labelFor, collected = false, lapDone = false, hidePaid = false } = input;
  const recipientLower = recipient?.toLowerCase() ?? null;
  const viewerLower = viewer?.toLowerCase() ?? null;
  const paid = new Set(contributors.map((c) => c.toLowerCase()));
  const turnIndex = recipientLower ? members.findIndex((m) => m.toLowerCase() === recipientLower) : -1;
  return members.map((address, index) => {
    const lower = address.toLowerCase();
    const turn: RingSeat['turn'] =
      lapDone || (turnIndex >= 0 && (index < turnIndex || (collected && index === turnIndex)))
        ? 'collected'
        : index === turnIndex
          ? 'current'
          : 'upcoming';
    return {
      id: lower,
      name: labelFor(address),
      turn,
      paid: hidePaid ? false : paid.has(lower),
      you: !!viewerLower && lower === viewerLower,
    };
  });
}

/** Seats for a circle whose order has not been read: taken places, then empty chairs. */
export function placeholderSeats(taken: number | null, planned: number, lapDone = false): RingSeat[] {
  const total = Math.max(planned, taken ?? 0, 0);
  const filled = taken ?? 0;
  return Array.from({ length: total }, (_, index) => ({
    id: `seat-${index}`,
    name: '',
    turn: index < filled ? (lapDone ? ('collected' as const) : ('upcoming' as const)) : ('open' as const),
  }));
}
