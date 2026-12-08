// circle-list-loading.ts — What the dashboard's circle list and its counts
// say while the user's circles are still loading (NJA-4877).
//
// Before this, the counts read "0 total", "0 admin", "0 active" and the
// summary said "Create a circle to become an admin" for the 30-55 s the first
// load took, so an organizer with 31 circles thought their circles were gone.
// A count is a claim: while nothing has been found yet it shows "…", never 0,
// and while circles are still arriving the total says "found so far".
//
// The list has four states:
//  - 'finding'        loading, nothing shown yet: placeholders and "Finding
//                     your circles…";
//  - 'still-loading'  loading, some circles shown: the circles, a "found so
//                     far" total and a note that more may appear;
//  - 'stopped'        the load stopped (it failed) after showing circles it
//                     never confirmed: what was found is not a total, so the
//                     counts show "—" and the total says "found before
//                     loading stopped";
//  - 'loaded'         the load finished: the counts are the list's.

export type CircleListLoadStatus = 'finding' | 'still-loading' | 'stopped' | 'loaded';

export const CIRCLE_LIST_FINDING_TITLE = 'Finding your circles…';
export const CIRCLE_LIST_FINDING_BODY = 'They will appear here one by one as they load.';
export const CIRCLE_LIST_STILL_LOADING = 'Still loading your circles. More may appear in a moment.';
export const CIRCLE_LIST_LOAD_STOPPED = 'Loading stopped before all your circles were found.';

/**
 * The list's state, from whether the load is running, how many circles are
 * shown, and whether a load stopped (failed) while the list held circles it
 * never confirmed.
 */
export function circleListLoadStatus(
  loading: boolean,
  shownCount: number,
  stoppedWithUnconfirmedCircles = false,
): CircleListLoadStatus {
  if (loading) return shownCount > 0 ? 'still-loading' : 'finding';
  return stoppedWithUnconfirmedCircles && shownCount > 0 ? 'stopped' : 'loaded';
}

/**
 * A count of the user's circles as shown: "…" while none has been found yet,
 * never 0; "—" after a stopped load, whose list is not the user's circles.
 */
export function circleCountText(count: number, status: CircleListLoadStatus): string {
  if (status === 'finding') return '…';
  if (status === 'stopped') return '—';
  return String(count);
}

/** The total chip above the list. */
export function circleTotalChipText(count: number, status: CircleListLoadStatus): string {
  if (status === 'finding') return CIRCLE_LIST_FINDING_TITLE;
  if (status === 'still-loading') return `${count} found so far`;
  if (status === 'stopped') return `${count} found before loading stopped`;
  return `${count} total`;
}

/**
 * A summary line under a count: while nothing has been found yet it says the
 * circles are being found, instead of a line that reads as "you have none"
 * ("Create a circle to become an admin."); otherwise `loadedText`.
 */
export function circleSummaryText(status: CircleListLoadStatus, loadedText: string): string {
  if (status === 'finding') return CIRCLE_LIST_FINDING_TITLE;
  if (status === 'stopped') return CIRCLE_LIST_LOAD_STOPPED;
  return loadedText;
}
