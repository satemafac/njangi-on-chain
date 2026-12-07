// rotation-member-label.ts — How the manage page's payout-order editor
// (RotationOrderList) names a member (NJA-4813).
//
// The editor used to list members by short address only ("0x1f8d…ba897b")
// while the approvals list on the same page showed the names they gave when
// they asked to join. Names come from the same place the approvals list
// reads: the circle's join requests, resolved per member address by
// member-name-lookup.ts into the page's `memberNameMap`, keyed by lowercase
// address.
//
// A name that was read is the main line, with the short address under it.
// A member with no name on file, or whose name could not be read, is shown
// by address alone: nothing here makes up a name.

export interface RotationMemberLabel {
  /** The member's name when one was read, else the short address. */
  primary: string;
  /** The short address under a name; null when the main line already is the address. */
  secondary: string | null;
}

/** The name read for `address`, trimmed, or null when there is none to show. */
export function readMemberName(
  address: string,
  memberNames: Readonly<Record<string, unknown>> | null | undefined,
): string | null {
  if (!address || !memberNames) return null;
  const candidate = memberNames[address.toLowerCase()] ?? memberNames[address];
  if (typeof candidate !== 'string') return null;
  const name = candidate.trim();
  return name.length > 0 ? name : null;
}

export function rotationMemberLabel(
  address: string,
  memberNames: Readonly<Record<string, unknown>> | null | undefined,
  shortenAddress: (address: string) => string,
): RotationMemberLabel {
  const short = shortenAddress(address);
  const name = readMemberName(address, memberNames);
  if (name === null) {
    return { primary: short, secondary: null };
  }
  return { primary: name, secondary: short };
}
