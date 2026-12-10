/**
 * How the dashboard's round strip (NjangiRoundAlerts) shows a scan in
 * progress. It used to check circles one after another and show nothing until
 * the last one answered: on a mid phone an organizer with 33 circles waited
 * about 20 s for "next steps". It now checks a few circles at a time and
 * shows each circle's findings as soon as that circle answers.
 *
 * "Nothing due" is still only said once every circle has been checked (the
 * strip stays in its loading state until then), and a circle whose check
 * failed is still counted as unchecked, never as "nothing due".
 */

/** Circles checked at the same time. Each check is a handful of object reads. */
export const ROUND_SCAN_CONCURRENCY = 6;

/**
 * The strip's findings while a scan runs: a circle this scan has checked
 * shows what it found now; a circle it has not reached yet keeps what the
 * last scan found, so a refresh never blanks a step the member still has.
 * Listed in the circles' order, whatever order they answer in.
 */
export function mergeRoundFindings<A extends { circleId: string }>(
  circleIds: readonly string[],
  previous: readonly A[],
  found: ReadonlyMap<string, readonly A[]>,
): A[] {
  const merged: A[] = [];
  for (const circleId of circleIds) {
    const checked = found.get(circleId);
    if (checked) merged.push(...checked);
    else merged.push(...previous.filter((alert) => alert.circleId === circleId));
  }
  return merged;
}
