// Activity the idle sign-out cannot see by itself.
//
// The idle timer (src/hooks/useIdleTimer.ts) counts mouse, key, scroll and
// touch events on our own window. What a member does inside another site's
// frame never reaches that window: taps and typing in Coinbase's checkout
// frame are invisible to it, so a member busy there looks idle. A component
// that can tell the member is busy in such a frame (from the frame's own
// progress messages) reports it here, and the timer counts it like any
// other activity.
//
// Only report what a member really did. A timer or a poll that calls this
// would keep an abandoned session signed in for ever.

/** The window event the idle timer listens for, next to the browser's own. */
export const IDLE_ACTIVITY_EVENT = 'njangi:activity';

/** Tells the idle timer the member is active. Does nothing outside a browser. */
export function reportActivity(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(IDLE_ACTIVITY_EVENT));
}
