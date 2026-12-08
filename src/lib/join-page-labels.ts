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
