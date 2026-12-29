// seat-name.ts — whose initial goes on a seat of the circle's ring.
//
// One rule for every screen that draws a circle's members, so a member keeps
// the same letter from page to page: their join-request name; the reader's
// own seat with no name on file, their sign-in name; the organizer otherwise,
// "Organizer". Anyone else has no name to show, and '' makes RotationRing
// print the seat's place number.
//
// Deliberately not the row labels ("You", "The organizer", translated or
// not): those are written for the reader and their first letter changes with
// the page and the language.
import { ORGANIZER_LABEL } from '@/lib/member-list-label';
import { readMemberName } from '@/lib/rotation-member-label';

const same = (a: string, b: string | null | undefined): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function seatName(
  address: string,
  {
    memberNames,
    organizerAddress,
    viewerAddress,
    viewerName,
  }: {
    memberNames: Readonly<Record<string, unknown>> | null | undefined;
    organizerAddress: string | null | undefined;
    viewerAddress: string | null | undefined;
    viewerName?: string | null;
  },
): string {
  const onFile = readMemberName(address, memberNames);
  if (onFile) return onFile;
  const ownName = same(address, viewerAddress) ? viewerName?.trim() : '';
  if (ownName) return ownName;
  return same(address, organizerAddress) ? ORGANIZER_LABEL : '';
}
