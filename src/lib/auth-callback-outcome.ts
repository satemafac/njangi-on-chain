// auth-callback-outcome.ts — which tab a finished sign-in belongs to.
//
// The server's sign-in session is one browser-wide cookie, and every new
// sign-in overwrites it. The pending login and the signer live in each tab's
// own sessionStorage. So when two tabs sign in around the same time, the
// first tab's callback can reach the second tab's session. The server refuses
// that with SIGNIN_OTHER_TAB (src/pages/api/zkLogin.ts, using
// src/lib/signin-tab-check.ts), and the callback page
// (src/pages/auth/callback.tsx) must never fall back to whichever account
// localStorage holds: localStorage is shared by every tab, so the account in
// it may be another tab's, or another person's.
//
// The callback page and the API route both use it, so it imports only
// modules that import nothing themselves (sanctions-preflight.ts, for the
// wallet message), never server code.

import { SANCTIONS_BLOCKED_MESSAGE } from './sanctions-preflight';

/** The code /api/zkLogin answers with (403) when the wallet is blocked by the sanctions screen. */
export const SANCTIONS_BLOCKED = 'SANCTIONS_BLOCKED';

/** The code /api/zkLogin answers with when a callback reaches another tab's sign-in. */
export const SIGNIN_OTHER_TAB = 'SIGNIN_OTHER_TAB';

/** The API's message for SIGNIN_OTHER_TAB. */
export const SIGNIN_OTHER_TAB_SERVER_MESSAGE = 'This sign-in was started in another tab. Start again here.';

/** What the callback page says for SIGNIN_OTHER_TAB. */
export const SIGNIN_OTHER_TAB_PAGE_MESSAGE = 'You started signing in in another tab. Sign in again here.';

/** What the callback page says for any other failure. */
export const SIGNIN_FAILED_PAGE_MESSAGE = 'We couldn’t finish signing you in. Please sign in again.';

/**
 * True only when THIS tab already holds a signer for the account that
 * localStorage says is signed in: the same-tab duplicate run the callback
 * page's "already signed in" fallback was written for. A signed-in
 * localStorage alone is not enough, because every tab shares it.
 */
export function tabOwnsStoredAccount(
  local: Pick<Storage, 'getItem'>,
  signer: { userAddress?: string } | null,
): boolean {
  if (local.getItem('isAuthenticated') !== 'true' || !local.getItem('account')) return false;
  const stored = local.getItem('userAddress');
  if (!stored || !signer || typeof signer.userAddress !== 'string' || !signer.userAddress) return false;
  return signer.userAddress.toLowerCase() === stored.toLowerCase();
}

/**
 * The plain words the callback page shows for a failed sign-in. Server and
 * provider messages are often technical, so only messages written for people
 * are passed through: SIGNIN_OTHER_TAB, SANCTIONS_BLOCKED (the same wallet
 * message the app shows elsewhere), and the "start again from the same tab"
 * prompt (a ZkLoginError with requireRelogin).
 */
export function callbackFailureMessage(error: unknown): string {
  if (typeof error !== 'object' || error === null) return SIGNIN_FAILED_PAGE_MESSAGE;
  const { code, requireRelogin, message } = error as {
    code?: unknown;
    requireRelogin?: unknown;
    message?: unknown;
  };
  if (code === SIGNIN_OTHER_TAB) return SIGNIN_OTHER_TAB_PAGE_MESSAGE;
  if (code === SANCTIONS_BLOCKED) return SANCTIONS_BLOCKED_MESSAGE;
  if (requireRelogin === true && typeof message === 'string' && message) return message;
  return SIGNIN_FAILED_PAGE_MESSAGE;
}
