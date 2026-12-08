/**
 * Two plain labels on the join page (/circle/<id>/join), from the
 * 2026-12-08 phone walk.
 *
 * The coin chip read "USD SETTLEMENT": `currencyType` is only the currency
 * amounts are shown in, and nothing settles in dollars (no fiat). The circle
 * pays out in the coin it pinned, so the chip now says "Pays in USDC" (or
 * SUI), and is left out when the coin could not be read, rather than guessed.
 *
 * The "Circle admin 0x…" row showed an address that means nothing to someone
 * deciding whether to join. The page has no source for the organizer's name:
 * the organizer files no join request, and the name lookup answers only
 * people already in the circle. So the row appears only when it can say
 * something true: to the organizer themself, their own name from sign-in,
 * else "You". Anyone else sees no row; the address is never the label.
 */
import type { CircleCoin } from '@/lib/circle-coin-display';

/** The coin for the "Pays in {coin}" chip, or null to leave the chip out. */
export function joinPaysInCoin(coin: CircleCoin | null | undefined): CircleCoin | null {
  return coin === 'USDC' || coin === 'SUI' ? coin : null;
}

export type JoinOrganizerRow = { kind: 'name'; name: string } | { kind: 'you' } | null;

export function joinOrganizerRow({
  organizerAddress,
  viewerAddress,
  viewerName,
}: {
  organizerAddress: string | null | undefined;
  viewerAddress: string | null | undefined;
  viewerName?: string | null;
}): JoinOrganizerRow {
  if (!organizerAddress || !viewerAddress) return null;
  if (organizerAddress.toLowerCase() !== viewerAddress.toLowerCase()) return null;
  const name = typeof viewerName === 'string' ? viewerName.trim() : '';
  return name ? { kind: 'name', name } : { kind: 'you' };
}
