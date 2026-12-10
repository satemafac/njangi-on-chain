// signer-session-watch.ts — keep "is this tab signed in" current.
//
// The signer lives in the tab's sessionStorage (zklogin-client-signer.ts).
// useZkLoginSigner used to read it once, at mount, so a tab whose signer
// went missing (or came back) kept the answer it had at load: every money
// button in the round panel stayed dim, and a press did nothing (walk 3,
// F15). These helpers re-read it when it can have changed: when the window
// regains focus, the page becomes visible again, or the page is shown from
// the back-forward cache, and again on every press.
//
// Where and how the signer is stored does not change here.

import type { ClientSignerSession } from './zklogin-client-signer';

/** The same signer, for re-render purposes: same address, key and epoch. */
export function sameSignerSession(
  a: ClientSignerSession | null,
  b: ClientSignerSession | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.userAddress === b.userAddress &&
    a.ephemeralPrivateKey === b.ephemeralPrivateKey &&
    a.maxEpoch === b.maxEpoch &&
    a.network === b.network
  );
}

type Listenable = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Calls `recheck` on window focus, on pageshow, and when the document
 * becomes visible. Returns the cleanup.
 */
export function listenForSignerChanges(
  win: Listenable,
  doc: Listenable & { visibilityState?: string },
  recheck: () => void,
): () => void {
  const onFocus = () => recheck();
  const onPageShow = () => recheck();
  const onVisibility = () => {
    if (doc.visibilityState === undefined || doc.visibilityState === 'visible') recheck();
  };
  win.addEventListener('focus', onFocus);
  win.addEventListener('pageshow', onPageShow);
  doc.addEventListener('visibilitychange', onVisibility);
  return () => {
    win.removeEventListener('focus', onFocus);
    win.removeEventListener('pageshow', onPageShow);
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
