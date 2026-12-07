// circle-list-loading.ts — What the dashboard's circle list and its counts
// say while the user's circles are still loading (NJA-4877).
//
// Before this, the counts read "0 total", "0 admin", "0 active" and the
// summary said "Create a circle to become an admin" for the 30-55 s the first
// load took, so an organizer with 31 circles thought their circles were gone.
// A count is a claim: while nothing has been found yet it shows "…", never 0,
// and while circles are still arriving the total says "found so far".
//
// The list has three states:
//  - 'finding'        loading, nothing shown yet: placeholders and "Finding
//                     your circles…";
//  - 'still-loading'  loading, some circles shown: the circles, a "found so
//                     far" total and a note that more may appear;
//  - 'loaded'         the load finished: the counts are the list's.

export type CircleListLoadStatus = 'finding' | 'still-loading' | 'loaded';

export const CIRCLE_LIST_FINDING_TITLE = 'Finding your circles…';
export const CIRCLE_LIST_FINDING_BODY = 'They will appear here one by one as they load.';
export const CIRCLE_LIST_STILL_LOADING = 'Still loading your circles. More may appear in a moment.';

/** The list's state, from whether the load is running and how many circles are shown. */
export function circleListLoadStatus(loading: boolean, shownCount: number): CircleListLoadStatus {
  if (!loading) return 'loaded';
  return shownCount > 0 ? 'still-loading' : 'finding';
}

/** A count of the user's circles as shown: "…" while none has been found yet, never 0. */
export function circleCountText(count: number, status: CircleListLoadStatus): string {
  return status === 'finding' ? '…' : String(count);
}

/** The total chip above the list. */
export function circleTotalChipText(count: number, status: CircleListLoadStatus): string {
  if (status === 'finding') return CIRCLE_LIST_FINDING_TITLE;
  if (status === 'still-loading') return `${count} found so far`;
  return `${count} total`;
}

/**
 * A summary line under a count: while nothing has been found yet it says the
 * circles are being found, instead of a line that reads as "you have none"
 * ("Create a circle to become an admin."); otherwise `loadedText`.
 */
export function circleSummaryText(status: CircleListLoadStatus, loadedText: string): string {
  return status === 'finding' ? CIRCLE_LIST_FINDING_TITLE : loadedText;
}
