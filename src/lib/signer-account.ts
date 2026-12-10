// signer-account.ts — is this tab's signer the account the page shows?
//
// Two stores, two scopes. AuthContext restores the account the page shows
// from localStorage, which every tab shares. The signer (the key and proof
// that sign) lives in this tab's own sessionStorage. After a sign-in in
// another tab the two can name different people: the header and wallet show
// Y while the tab's signer is X, and a press would pay from X under a page
// that names Y. Nothing may sign then (useZkLoginSigner, AuthContext's
// sendTokens), and the page says why (SignedInElsewhereBanner, the round
// panel's line by each money button).
//
// AuthContext publishes the shown address here, so the signer hook can compare
// without depending on the context module and the signing client it pulls in.
// Nothing here writes localStorage: in this state another tab owns it.

let shownAccount: string | null = null;
const listeners = new Set<() => void>();

/** AuthContext: the address the page now shows, or empty when signed out. */
export function publishShownAccount(address: string | null | undefined): void {
  const next = address ? address : null;
  if (next === shownAccount) return;
  shownAccount = next;
  listeners.forEach((listener) => listener());
}

/** The address the page shows, or null when nobody is signed in. */
export function getShownAccount(): string | null {
  return shownAccount;
}

/** Calls `listener` when the shown address changes. Returns the unsubscribe. */
export function onShownAccountChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True when both addresses are present and are not the same account. */
export function signerIsAnotherAccount(
  signerAddress: string | null | undefined,
  shownAddress: string | null | undefined,
): boolean {
  if (!signerAddress || !shownAddress) return false;
  return signerAddress.toLowerCase() !== shownAddress.toLowerCase();
}

/** "0x1a2b3c…9f0e": enough to tell two accounts apart in a sentence. */
export function shortAccount(address: string): string {
  const lower = address.toLowerCase();
  return lower.length > 14 ? `${lower.slice(0, 8)}…${lower.slice(-4)}` : lower;
}

/** What the signer hook refuses with, should a press get past the paused buttons. */
export const SIGNER_OTHER_ACCOUNT_MESSAGE =
  'This tab is signed in as another account than the one shown. Sign in again to act here.';

/** What Send and Cash out refuse with (AuthContext.sendTokens). */
export const SEND_OTHER_ACCOUNT_MESSAGE =
  'This tab is signed in as another account than the one shown. Sign in again to send from this account.';
