/**
 * What the dashboard's round strip (NjangiRoundAlerts) scans, reduced to the
 * fields the scan reads: each circle's id (every chain read is keyed on it)
 * and its admin (the "open the next round" step is the admin's). Names are
 * display-only, so the strip looks them up when it draws instead.
 *
 * The dashboard builds a new `circles` array on every render. Keyed on that
 * array, the scan restarted on each re-render and cancelled the one in
 * flight: measured on an organizer's dashboard, 16 scans started before one
 * finished, and the strip took about a minute to settle. Keyed on this
 * string, the scan restarts only when the circles or their admins change.
 */
export interface RoundScanCircle {
  id: string;
  admin: string;
}

/** Order-preserving: the strip lists its prompts in the circles' order. */
export function roundScanKey(circles: ReadonlyArray<RoundScanCircle>): string {
  return JSON.stringify(circles.map((c) => [c.id, c.admin.toLowerCase()]));
}

/** The circles a key stands for: a stable value to hang the scan on. */
export function roundScanCircles(key: string): RoundScanCircle[] {
  return (JSON.parse(key) as Array<[string, string]>).map(([id, admin]) => ({ id, admin }));
}
