import React, { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useAuth } from '@/contexts/AuthContext';
import { CallbackStatusShell } from '@/components/ui/CallbackStatusShell';
import { LoginButton } from '@/components/LoginButton';
import { useTranslation } from '@/hooks/useTranslation';
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from '@/lib/constants';
import { SANCTIONS_BLOCKED_MESSAGE } from '@/lib/sanctions-preflight';
import { claimCallbackToken } from '@/lib/auth-callback-guard';
import {
  clearAuthCallbackFragment,
  readAuthCallbackFragment,
} from '@/lib/auth-callback-fragment';
import {
  callbackFailureMessage,
  SIGNIN_FAILED_PAGE_MESSAGE,
  tabOwnsStoredAccount,
} from '@/lib/auth-callback-outcome';
import { isAppPath, takePostLoginDestination } from '@/lib/post-login-redirect';
import { trackFunnel } from '@/lib/funnel-events';
import { IDLE_SIGN_IN_STATE, startSignIn, type SignInStartState } from '@/lib/sign-in-start';
import { loadSignerSession } from '@/lib/zklogin-client-signer';
import { loadPendingLogin } from '@/lib/zklogin-ephemeral-key';
import type { OAuthProvider } from '@/services/zkLoginService';

const PROVIDERS: OAuthProvider[] = ['Google', 'Facebook', 'Apple'];

function asProvider(value: unknown): OAuthProvider | null {
  return PROVIDERS.includes(value as OAuthProvider) ? (value as OAuthProvider) : null;
}

/**
 * True only when this tab holds its own signer for the account localStorage
 * says is signed in. localStorage is shared by every tab, so a signed-in
 * localStorage alone may be another tab's account, or another person's.
 */
function thisTabOwnsStoredAccount(): boolean {
  return typeof window !== 'undefined' && tabOwnsStoredAccount(window.localStorage, loadSignerSession());
}

/**
 * "Sign in again", from this tab: a fresh sign-in with the provider this tab
 * started with, through the same start the sign-in buttons use. When this tab
 * has no record of one, the usual provider buttons.
 */
function SignInAgain({ provider }: { provider: OAuthProvider | null }) {
  const { login } = useAuth();
  const { t } = useTranslation();
  const [state, setState] = useState<SignInStartState>(IDLE_SIGN_IN_STATE);
  // A second click before the first re-render must not start a second login.
  const inFlight = useRef(false);

  const onSignInAgain = () => {
    if (!provider || inFlight.current) return;
    inFlight.current = true;
    void startSignIn(provider, login, (next) => {
      if (next.pending === null) inFlight.current = false;
      setState(next);
    });
  };

  return (
    <div className="flex flex-col items-stretch gap-3">
      {provider ? (
        <>
          <button
            type="button"
            onClick={onSignInAgain}
            disabled={state.pending !== null}
            aria-busy={state.pending !== null || undefined}
            data-testid="callback-sign-in-again"
            className="inline-flex min-h-[52px] w-full items-center justify-center rounded-full bg-gold px-6 text-[17px] font-semibold text-soot transition-colors hover:bg-[#f0bd5e] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-night disabled:opacity-60"
          >
            {state.pending ? 'Opening sign-in…' : 'Sign in again'}
          </button>
          {state.failure ? (
            <p role="alert" className="text-base text-camwood-300">
              {t(state.failure)}
            </p>
          ) : null}
        </>
      ) : (
        <LoginButton />
      )}
      <Link
        href="/"
        className="inline-flex min-h-[44px] items-center justify-center rounded-full text-base font-medium text-mist-2 underline decoration-white/30 underline-offset-4 hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
      >
        Go to the home page
      </Link>
    </div>
  );
}

export default function AuthCallback() {
  const router = useRouter();
  const { handleCallback, setError } = useAuth();
  const [status, setStatus] = useState('Checking your sign-in…');
  const [progress, setProgress] = useState(0);
  const [isError, setIsError] = useState(false);
  const [failureMessage, setFailureMessage] = useState(SIGNIN_FAILED_PAGE_MESSAGE);
  const [retryProvider, setRetryProvider] = useState<OAuthProvider | null>(null);
  const hasProcessedCallbackRef = useRef(false);
  const redirectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  useEffect(() => {
    // Show progress animation
    const progressInterval = setInterval(() => {
      setProgress(prev => {
        // Cap progress at 90% until we actually complete
        return prev < 90 ? prev + 5 : prev;
      });
    }, 1000); // Update every second
    
    return () => clearInterval(progressInterval);
  }, []);

  useEffect(() => {
    return () => {
      if (redirectTimeoutRef.current) {
        clearTimeout(redirectTimeoutRef.current);
        redirectTimeoutRef.current = null;
      }
    };
  }, []);
  
  useEffect(() => {
    if (!router.isReady) {
      return;
    }

    if (hasProcessedCallbackRef.current) {
      return;
    }

    hasProcessedCallbackRef.current = true;

    // On failure, decide when the timer fires, not now: a parallel run in
    // THIS tab (duplicate page load, or a dev StrictMode re-run) may have
    // signed in while the error was on screen, and then this tab belongs on
    // the dashboard. Only this tab's own signer shows that. Otherwise the
    // error and "Sign in again" stay on screen: the account localStorage
    // holds may be another tab's, and its dashboard is not this tab's.
    const redirectAfterFailure = () => {
      redirectTimeoutRef.current = setTimeout(() => {
        clearAuthCallbackFragment();
        if (thisTabOwnsStoredAccount()) {
          router.replace('/dashboard');
        }
      }, 2000);
    };

    // The provider this tab started with, read before the callback runs (a
    // successful run clears the pending login). "Sign in again" reuses it.
    const pendingProvider = asProvider(loadPendingLogin()?.provider);

    const showFailure = (message: string) => {
      setIsError(true);
      setStatus('Sign-in didn’t finish');
      setFailureMessage(message);
      setRetryProvider(pendingProvider);
    };

    const processCallback = async () => {
      try {
        console.log('Processing authentication callback');
        
        // Try to get the ID token from different places. Never log the URL,
        // the fragment or the query: they carry the id_token, a JWT with the
        // user's email and sub.
        let idToken = null;

        // 1. Try the URL fragment. _document parks it off the address bar
        //    before Next boots (see auth-callback-fragment.ts); this reads
        //    the stash and falls back to the live hash.
        const hash = readAuthCallbackFragment();
        const hashParams = new URLSearchParams(hash);
        idToken = hashParams.get('id_token');
        const hashError = hashParams.get('error');
        const hashErrorDescription = hashParams.get('error_description');
        const hashCode = hashParams.get('code');
        // Apple's first sign-in also forwards a `user` payload (name, email)
        // in the fragment. Nothing here needs it, so it is not read.

        // 2. If not in hash, try search params (query string)
        if (!idToken) {
          console.log('ID token not found in URL hash, checking search params');
          const searchParams = new URLSearchParams(window.location.search);
          idToken = searchParams.get('id_token');

          const searchError = searchParams.get('error');
          const searchErrorDescription = searchParams.get('error_description');
          const searchCode = searchParams.get('code');

          if (!idToken) {
            const providerError = hashError || searchError;
            const providerErrorDescription = hashErrorDescription || searchErrorDescription;
            const authorizationCode = hashCode || searchCode;

            if (providerError) {
              throw new Error(
                decodeURIComponent(providerErrorDescription || providerError)
              );
            }

            if (authorizationCode) {
              throw new Error('Authorization code received without an ID token. Check the OAuth response mode and callback route configuration.');
            }
          }
        }
        
        // 3. Try extracting from the raw fragment / full URL if the token
        //    format is recognizable
        if (!idToken) {
          console.log('Attempting to extract token from full URL');
          const fullUrl = `${window.location.href}#${hash}`;
          const tokenMatch = fullUrl.match(/id_token=([^&]+)/);
          if (tokenMatch && tokenMatch[1]) {
            idToken = tokenMatch[1];
            console.log('Found token in URL pattern match');
          }
        }
        
        if (!idToken) {
          showFailure(SIGNIN_FAILED_PAGE_MESSAGE);
          setError('No ID token found in callback URL. Check the OAuth redirect configuration and try again.');
          redirectAfterFailure();
          return;
        }

        if (!claimCallbackToken(idToken)) {
          // A concurrent invocation of this effect (React StrictMode
          // re-runs it in dev with a fresh ref) already owns this token —
          // let that run drive the UI instead of racing it with a
          // duplicate /api/zkLogin call.
          return;
        }

        setStatus('Setting up your account…');
        
        // Complete the zkLogin flow
        await handleCallback(idToken);

        // Every effect run has read the fragment by now (the StrictMode
        // duplicate returned synchronously above); stop the JWT from
        // outliving this page on the window object.
        clearAuthCallbackFragment();
        
        // Set progress to 100% when done
        setProgress(100);
        // Clear any error tone a losing duplicate run painted first.
        setIsError(false);
        setStatus('Authentication successful! Redirecting...');

        trackFunnel('signin_completed');

        // Where to next: the landing page's "Start a circle" stores
        // /create-circle, the join page stores its own URL; both are validated
        // as same-origin before use (src/lib/post-login-redirect.ts).
        const destination = takePostLoginDestination();

        // Short delay before redirecting to show completion
        redirectTimeoutRef.current = setTimeout(() => {
          if (destination && isAppPath(destination)) {
            router.replace(destination);
          } else if (destination) {
            // Same-origin absolute URL (join page): a full navigation, as before.
            window.location.href = destination;
          } else {
            // Default redirect to dashboard
            router.replace('/dashboard');
          }
        }, 1000);
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Authentication failed';
        console.warn('Auth callback error:', errorMessage);

        // Don't cry wolf: if THIS tab actually got signed in (e.g. the
        // callback was loaded twice and the FIRST run already signed in and
        // consumed the one-time setup data, making THIS run throw), treat it
        // as success instead of flashing a scary error. Only this tab's own
        // signer for the stored account proves that. A signed-in localStorage
        // alone does not: every tab shares it, so it may hold another tab's
        // account, and a failed sign-in must never take that one over
        // (src/lib/auth-callback-outcome.ts).
        if (thisTabOwnsStoredAccount()) {
          console.log('Auth callback: session already established; treating as success');
          setProgress(100);
          setIsError(false);
          setStatus('Authentication successful! Redirecting...');
          redirectTimeoutRef.current = setTimeout(() => {
            clearAuthCallbackFragment();
            const stored = takePostLoginDestination();
            if (stored && isAppPath(stored)) {
              router.replace(stored);
            } else if (stored) {
              window.location.href = stored;
            } else {
              router.replace('/dashboard');
            }
          }, 800);
          return;
        }

        showFailure(callbackFailureMessage(err));
        setError(errorMessage);

        // Only moves on if a parallel run in this tab signs it in meanwhile.
        redirectAfterFailure();
      }
    };

    processCallback();
  }, [handleCallback, router, router.isReady, setError]);

  const tone = isError ? 'error' : progress >= 100 ? 'success' : 'processing';
  const pageTitle = isError
    ? 'Sign-in failed - Njangi On-Chain'
    : 'Completing sign in - Njangi On-Chain';
  const helperText = isError
    ? failureMessage
    : tone === 'success'
      ? 'Taking you to your circles…'
      : 'Keep this page open. It takes a few seconds.';
  // A blocked wallet cannot be fixed by signing in again: say where to write.
  const note =
    isError && failureMessage === SANCTIONS_BLOCKED_MESSAGE ? (
      <>
        If you think this is a mistake, write to{' '}
        <a href={SUPPORT_MAILTO} className="font-semibold text-mist underline underline-offset-4">
          {SUPPORT_EMAIL}
        </a>
        .
      </>
    ) : undefined;

  return (
    <>
      <Head>
        <title>{pageTitle}</title>
      </Head>
      <CallbackStatusShell
        tone={tone}
        status={status}
        progress={progress}
        helper={helperText}
        note={note}
        action={isError ? <SignInAgain provider={retryProvider} /> : undefined}
      />
    </>
  );
}
