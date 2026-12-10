import { useCallback, useEffect, useState } from 'react';
// Every page mounts this hook (the signed-in-elsewhere banner), so it reads
// the tab's session from the light module and loads the signing code, with
// the zkLogin math behind it (about 440 kB compressed), only when something
// signs.
import { loadSignerSession } from '@/lib/zklogin-signer-session';
import type {
  ClientSignerResult,
  ClientSignerSession,
  SignTransactionInput,
} from '@/lib/zklogin-client-signer';
import type { SponsoredFirstResult, SponsorRequest } from '@/lib/sponsored-first-signer';
import { getSigningSuiClient } from '@/lib/signing-sui-client';
import { listenForSignerChanges, sameSignerSession } from '@/lib/signer-session-watch';
import {
  getShownAccount,
  onShownAccountChange,
  SIGNER_OTHER_ACCOUNT_MESSAGE,
  signerIsAnotherAccount,
} from '@/lib/signer-account';

/** Why a signer can't sign: none in this tab, or one for another account. */
export type SignerPauseReason = 'no-signer' | 'other-account';

/**
 * The reason behind a hook result's `isReady: false`. Reads only the result
 * itself: on a mismatch the hook reports the SHOWN account as `userAddress`
 * with `isReady` false, a pair nothing else produces (with no signer,
 * `userAddress` is null).
 */
export function signerPauseReason(signer: {
  isReady: boolean;
  userAddress: string | null;
}): SignerPauseReason | null {
  if (signer.isReady) return null;
  return signer.userAddress ? 'other-account' : 'no-signer';
}

/**
 * React hook wrapper over the framework-agnostic client-side zkLogin
 * signer. Call `signAndExecute(build)` from a component to build, sign,
 * and submit a transaction without round-tripping the ephemeral private
 * key through the server. Returns `null` when the signer session has not
 * been populated (e.g. the OAuth callback hasn't run yet).
 *
 * Legacy server-signing flows in `src/pages/api/zkLogin.ts` continue to
 * work; this hook is the Phase 2 migration path for non-custodial UIs.
 */
export function useZkLoginSigner() {
  // Read at mount, then again whenever it can have changed (focus,
  // visibility, pageshow) and on every press: a tab whose signer went
  // missing used to keep a stale answer, and every money button stayed dim
  // with no reason (signer-session-watch.ts).
  const [session, setSession] = useState<ClientSignerSession | null>(() => loadSignerSession());

  /** Reads the tab's signer now; updates `isReady` if it changed. */
  const recheck = useCallback((): ClientSignerSession | null => {
    const next = loadSignerSession();
    setSession((previous) => (sameSignerSession(previous, next) ? previous : next));
    return next;
  }, []);

  // The account the page shows (AuthContext, through signer-account.ts). The
  // tab's signer can belong to someone else after a sign-in in another tab;
  // then nothing signs, and the hook speaks for the shown account.
  const [shown, setShown] = useState<string | null>(() => getShownAccount());

  /**
   * Re-reads the tab's signer and returns its address, or null when this tab
   * has none, or has one for another account than the page shows. Call it on
   * a press: the rendered `isReady` can be stale.
   */
  const recheckSigner = useCallback((): string | null => {
    const current = recheck();
    if (!current || signerIsAnotherAccount(current.userAddress, getShownAccount())) return null;
    return current.userAddress;
  }, [recheck]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    recheck();
    return listenForSignerChanges(window, document, recheck);
  }, [recheck]);

  useEffect(() => {
    setShown(getShownAccount());
    return onShownAccountChange(() => setShown(getShownAccount()));
  }, []);

  // Pooled per network, so there is nothing to memoise here.
  const getClient = useCallback((network: 'testnet' | 'mainnet') => getSigningSuiClient(network), []);

  const signAndExecute = useCallback(
    async (
      input: SignTransactionInput,
      overrides?: {
        network?: 'testnet' | 'mainnet';
        /**
         * Ask the circle's sponsor to pay the network fee first. Any decline
         * signs with the member's own gas instead (sponsored-first-signer.ts).
         */
        sponsor?: SponsorRequest;
      },
    ): Promise<SponsoredFirstResult> => {
      // The signer as it is now, not as it was at the last render.
      const current = recheck();
      if (!current) {
        throw new Error(
          'No client-side zkLogin session. Sign in again so the OAuth callback can persist the ephemeral key.',
        );
      }
      if (signerIsAnotherAccount(current.userAddress, getShownAccount())) {
        throw new Error(SIGNER_OTHER_ACCOUNT_MESSAGE);
      }
      const network = overrides?.network ?? current.network;
      const client = getClient(network);
      const { signAndExecuteSponsoredFirst } = await import('@/lib/sponsored-first-signer');
      return signAndExecuteSponsoredFirst(current, client, input, overrides?.sponsor);
    },
    [recheck, getClient],
  );

  const otherAccount = signerIsAnotherAccount(session?.userAddress, shown);
  const isReady = Boolean(session) && !otherAccount;
  // On a mismatch, the account the page shows: everything that describes
  // "you" (the round panel's status) then names the same person as the
  // header. Nothing signs for it until this tab signs in again.
  const userAddress = otherAccount ? shown : session?.userAddress ?? null;

  return {
    isReady,
    userAddress,
    /** This tab's signer, whoever the page shows. For the banner's sentence. */
    signerAddress: session?.userAddress ?? null,
    reason: signerPauseReason({ isReady, userAddress }),
    network: session?.network ?? null,
    recheckSigner,
    signAndExecute,
  };
}

export type { ClientSignerResult, SignTransactionInput, SponsoredFirstResult, SponsorRequest };
