/**
 * Two plain labels on the join page (/circle/<id>/join), from the
 * 2026-12-08 phone walk.
 *
 * The coin chip read "USD SETTLEMENT": `currencyType` is only the currency
 * amounts are shown in, and nothing settles in dollars (no fiat). The circle
 * pays out in the coin it pinned, so the chip now says "Pays in USDC" (or
 * SUI), and is left out when the coin could not be read, rather than guessed.
 *
 * The "Circle admin 0x…" row is gone. It showed an address that means
 * nothing to someone deciding whether to join, and the page has no name to
 * put there instead: the organizer files no join request, and the name
 * lookup answers only people already in the circle. The organizer never
 * sees this page with its details (it sends them to the circle page first),
 * so there is no viewer for whom a name could be filled in either.
 */
import type { CircleCoin } from '@/lib/circle-coin-display';

/** The coin for the "Pays in {coin}" chip, or null to leave the chip out. */
export function joinPaysInCoin(coin: CircleCoin | null | undefined): CircleCoin | null {
  return coin === 'USDC' || coin === 'SUI' ? coin : null;
}

/**
 * What the join page says while it is closed to new members, and why.
 *
 * The contract lets the organizer approve a member only when
 * `!circle.is_active || circle.paused_after_cycle`
 * (njangi_circles.move, admin_approve_member and admin_approve_members): before
 * the circle starts, or once every member has had their payout in the current
 * turn around the circle (the last collect sets `paused_after_cycle`) and
 * until the organizer starts the payouts again. The page closes requests in
 * exactly that state (`isActive && !paused`), so the copy says that, without
 * "cycle".
 */
export const JOIN_CLOSED_COPY = {
  title: 'Joining is temporarily closed',
  body:
    'This circle is partway through its payouts. New members can join before a circle ' +
    'starts, or after everyone in it has had their payout and before the payouts start again.',
  reopen: 'Requests open again on their own once everyone in this circle has had their payout.',
  toast:
    'This circle is partway through its payouts. You can ask to join once everyone in it ' +
    'has had their payout.',
} as const;
