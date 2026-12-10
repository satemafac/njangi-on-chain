// zklogin-signer-session.ts — the tab's signer session in sessionStorage.
//
// Split out of `zklogin-client-signer.ts` so that code which only reads,
// saves or clears the session (AuthContext, on every page) does not import
// `@mysten/sui/zklogin`. That module pulls in the Poseidon hash tables,
// roughly 440 kB compressed, which only signing needs. The signer itself
// re-exports everything here, so its callers are unchanged.

import type { ZkLoginProofs, AccountData } from '../services/zkLoginService';

const SESSION_KEY = 'njangi.zklogin.signer';

export interface ClientSignerSession {
  ephemeralPrivateKey: string; // base64-encoded Sui keypair private key
  zkProofs: ZkLoginProofs;
  userSalt: string;
  userAddress: string;
  sub: string;
  aud: string;
  maxEpoch: number;
  network: 'testnet' | 'mainnet';
}

/**
 * Persist the AccountData required for client-side signing. Stored in
 * `sessionStorage` only — clearing the tab logs the user out and
 * eliminates the key. Production deployments may want to additionally
 * encrypt at rest with a passphrase.
 */
export function saveSignerSession(
  session: ClientSignerSession,
): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSignerSession(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(SESSION_KEY);
}

export function loadSignerSession(): ClientSignerSession | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ClientSignerSession;
  } catch (err) {
    console.error('[zklogin-client-signer] Failed to parse session', err);
    return null;
  }
}

/**
 * Convenience: derive the signer session payload from the existing
 * AccountData type that the OAuth callback already returns. Use this in
 * the callback page to populate sessionStorage so subsequent calls can
 * sign locally without revisiting the server.
 */
export function accountToSignerSession(
  account: AccountData,
  network: 'testnet' | 'mainnet',
): ClientSignerSession {
  if (!account.ephemeralPrivateKey) {
    // The server does not supply this — the browser merges in the key it
    // generated at beginLogin (see `zklogin-ephemeral-key.ts`). Reaching here
    // means that merge did not happen, most likely because the OAuth redirect
    // landed in a different browser context than the one that started it.
    throw new Error(
      'Cannot build a signing session: no ephemeral key is present for this account.',
    );
  }

  return {
    ephemeralPrivateKey: account.ephemeralPrivateKey,
    zkProofs: account.zkProofs,
    userSalt: account.userSalt,
    userAddress: account.userAddr,
    sub: account.sub,
    aud: account.aud,
    maxEpoch: account.maxEpoch,
    network,
  };
}
