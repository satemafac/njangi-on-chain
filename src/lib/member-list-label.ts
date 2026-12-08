// member-list-label.ts — How the manage page's member lists name people,
// the organizer included (R5, 2026-12-08 phone walk).
//
// Members are named by rotationMemberLabel (rotation-member-label.ts): the
// name from their join request, short address underneath, or the address
// alone when no name was read. The organizer files no join request, so
// `memberNames` never names them and their row used to read "0x… Admin".
// Their row now says who they are: to the organizer, their own name when
// their sign-in carries one, else "You (organizer)"; to anyone else,
// "Organizer". The short address stays underneath, as for every named member.
import { rotationMemberLabel, type RotationMemberLabel } from '@/lib/rotation-member-label';

export const ORGANIZER_SELF_LABEL = 'You (organizer)';
export const ORGANIZER_LABEL = 'Organizer';

const sameAddress = (a: string | null | undefined, b: string | null | undefined): boolean =>
  typeof a === 'string' && typeof b === 'string' && a.length > 0 && a.toLowerCase() === b.toLowerCase();

const cleanName = (value: string | null | undefined): string | null => {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length > 0 ? name : null;
};

export function organizerRowLabel(
  label: RotationMemberLabel,
  {
    isOrganizer,
    viewerIsOrganizer,
    viewerName,
  }: { isOrganizer: boolean; viewerIsOrganizer: boolean; viewerName?: string | null },
): RotationMemberLabel {
  // A name read for this address wins: nothing to fill in.
  if (!isOrganizer || label.secondary !== null) return label;
  const ownName = viewerIsOrganizer ? cleanName(viewerName) : null;
  return {
    primary: ownName ?? (viewerIsOrganizer ? ORGANIZER_SELF_LABEL : ORGANIZER_LABEL),
    secondary: label.primary,
  };
}

/** A member's label on the manage page's lists, organizer included. */
export function memberListLabel(
  address: string,
  {
    memberNames,
    organizerAddress,
    viewerAddress,
    viewerName,
    shortenAddress,
  }: {
    memberNames: Readonly<Record<string, unknown>> | null | undefined;
    organizerAddress: string | null | undefined;
    viewerAddress: string | null | undefined;
    viewerName?: string | null;
    shortenAddress: (address: string) => string;
  },
): RotationMemberLabel {
  return organizerRowLabel(rotationMemberLabel(address, memberNames, shortenAddress), {
    isOrganizer: sameAddress(address, organizerAddress),
    viewerIsOrganizer: sameAddress(viewerAddress, organizerAddress),
    viewerName,
  });
}

/**
 * Whether a row still needs an "Organizer" tag beside its label: not when
 * the label already says so ("You (organizer)", "Organizer").
 */
export function organizerTagShown(isOrganizer: boolean, label: RotationMemberLabel): boolean {
  return isOrganizer && label.primary !== ORGANIZER_SELF_LABEL && label.primary !== ORGANIZER_LABEL;
}

/** One line for a plain list item: "Name · 0x12…3456", or the address alone. */
export function memberListText(label: RotationMemberLabel): string {
  return label.secondary ? `${label.primary} · ${label.secondary}` : label.primary;
}
