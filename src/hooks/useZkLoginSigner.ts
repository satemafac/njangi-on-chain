import { useCallback, useEffect, useState } from 'react';
import {
  loadSignerSession,
  type ClientSignerResult,
  type ClientSignerSession,
  type SignTransactionInput,
} from '@/lib/zklogin-client-signer';
import {
  signAndExecuteSponsoredFirst,
  type SponsoredFirstResult,
  type SponsorRequest,
} from '@/lib/sponsored-first-signer';
import { getSigningSuiClient } from '@/lib/signing-sui-client';
import { listenForSignerChanges, sameSignerSession } from '@/lib/signer-session-watch';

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

  /**
   * Re-reads the tab's signer and returns its address, or null when this tab
   * has none. Call it on a press: the rendered `isReady` can be stale.
   */
  const recheckSigner = useCallback((): string | null => recheck()?.userAddress ?? null, [recheck]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    recheck();
    return listenForSignerChanges(window, document, recheck);
  }, [recheck]);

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
      const network = overrides?.network ?? current.network;
      const client = getClient(network);
      return signAndExecuteSponsoredFirst(current, client, input, overrides?.sponsor);
    },
    [recheck, getClient],
  );

  return {
    isReady: Boolean(session),
    userAddress: session?.userAddress ?? null,
    network: session?.network ?? null,
    recheckSigner,
    signAndExecute,
  };
}

export type { ClientSignerResult, SignTransactionInput, SponsoredFirstResult, SponsorRequest };
