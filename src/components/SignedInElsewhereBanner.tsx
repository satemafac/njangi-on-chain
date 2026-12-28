import React, { useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { LoginButton } from '@/components/LoginButton';
import { useZkLoginSigner } from '@/hooks/useZkLoginSigner';
import { useTranslation } from '@/hooks/useTranslation';
import { shortAccount } from '@/lib/signer-account';
import { IDLE_SIGN_IN_STATE, startSignIn, type SignInStartState } from '@/lib/sign-in-start';
import type { OAuthProvider } from '@/services/zkLoginService';

const PROVIDERS: OAuthProvider[] = ['Google', 'Facebook', 'Apple'];

function asProvider(value: unknown): OAuthProvider | null {
  return PROVIDERS.includes(value as OAuthProvider) ? (value as OAuthProvider) : null;
}

/**
 * One line, app-wide, when this tab's signer belongs to another account than
 * the page shows: another tab signed in, and this tab restored that account
 * from the browser-wide store while its own signer stayed (signer-account.ts).
 * Nothing signs in that state; this says why, once, and offers a fresh
 * sign-in in this tab with the shown account's provider. There is no
 * "Reload": a reload restores the same pair.
 */
export function SignedInElsewhereBanner() {
  const { account, login } = useAuth();
  const { t } = useTranslation();
  const { reason, signerAddress, userAddress } = useZkLoginSigner();
  const [state, setState] = useState<SignInStartState>(IDLE_SIGN_IN_STATE);
  // A second click before the first re-render must not start a second login.
  const inFlight = useRef(false);

  if (reason !== 'other-account' || !signerAddress || !userAddress) return null;

  const provider = asProvider(account?.provider);
  const onSignInAgain = () => {
    if (!provider || inFlight.current) return;
    inFlight.current = true;
    void startSignIn(provider, login, (next) => {
      if (next.pending === null) inFlight.current = false;
      setState(next);
    });
  };

  return (
    <div
      role="status"
      data-testid="signed-in-elsewhere-banner"
      className="bg-amber-100 text-soot"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-[15px] leading-snug sm:px-8">
        <p className="min-w-0 flex-1 basis-64">
          {t('auth.signedInElsewhere', {
            signer: shortAccount(signerAddress),
            shown: shortAccount(userAddress),
          })}
        </p>
        {provider ? (
          <button
            type="button"
            onClick={onSignInAgain}
            disabled={state.pending !== null}
            aria-busy={state.pending !== null || undefined}
            data-testid="signed-in-elsewhere-sign-in-again"
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-soot px-5 text-[15px] font-semibold text-paper transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-amber-100 disabled:opacity-60"
          >
            {state.pending ? t('auth.signedInElsewhere.opening') : t('auth.signedInElsewhere.signInAgain')}
          </button>
        ) : (
          <LoginButton />
        )}
        {state.failure ? (
          <p role="alert" className="w-full text-[15px] font-medium text-camwood-700">
            {t(state.failure)}
          </p>
        ) : null}
      </div>
    </div>
  );
}
