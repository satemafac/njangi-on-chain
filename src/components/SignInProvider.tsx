import React, { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { ProviderIcon } from '@/components/LoginButton';
import { useTranslation } from '@/hooks/useTranslation';
// The light session module: the badge is on every page, and the signing
// module would bring the zkLogin math (about 440 kB compressed) with it.
import { loadSignerSession } from '@/lib/zklogin-signer-session';
import {
  otherSignInHintKey,
  shouldShowOtherSignInHint,
  signInProviderFor,
  SIGN_IN_PROVIDER_BADGE_KEY,
  type CircleListReadState,
  type SignInProvider,
  type SignInRecord,
} from '@/lib/signin-provider';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * The sign-in option (Google, Facebook or Apple) of the wallet the page
 * shows, or null when it is not certain. Read only: it looks at the shown
 * account and this tab's signer, never writes either (signin-provider.ts).
 */
export function useSignInProvider(): SignInProvider | null {
  const { account, userAddress } = useAuth();
  // sessionStorage exists only in the browser, so the tab's signer is read
  // after mount, and again whenever the shown account changes.
  const [signer, setSigner] = useState<SignInRecord | null>(null);
  useEffect(() => {
    const session = loadSignerSession();
    setSigner(session ? { address: session.userAddress, aud: session.aud } : null);
  }, [userAddress, account?.userAddr]);

  const shown = userAddress || account?.userAddr || null;
  return signInProviderFor(shown, [
    account ? { address: account.userAddr, aud: account.aud, provider: account.provider } : null,
    signer,
  ]);
}

type BadgeVariant = 'chip' | 'inline';

const BADGE_CLASS: Record<BadgeVariant, string> = {
  // On light cards and menus.
  chip: 'inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600',
  // Inside a dark tooltip, on its own line under the name: text and icon
  // only, in the tooltip's colour.
  inline: 'flex items-center gap-1.5 text-xs',
};

/** "Signed in with Google", with the option's icon. Nothing when unknown. */
export function SignInProviderBadgeView({
  provider,
  t,
  variant = 'chip',
  className = '',
}: {
  provider: SignInProvider | null;
  t: Translate;
  variant?: BadgeVariant;
  className?: string;
}) {
  if (!provider) return null;
  return (
    <span
      data-testid="sign-in-provider-badge"
      className={`${BADGE_CLASS[variant]} ${className}`.trim()}
    >
      <ProviderIcon provider={provider} className="h-3.5 w-3.5 shrink-0" />
      {t(SIGN_IN_PROVIDER_BADGE_KEY, { provider })}
    </span>
  );
}

export function SignInProviderBadge({
  variant,
  className,
}: {
  variant?: BadgeVariant;
  className?: string;
}) {
  const provider = useSignInProvider();
  const { t } = useTranslation();
  return <SignInProviderBadgeView provider={provider} t={t} variant={variant} className={className} />;
}

/**
 * One line under an empty circle list: the circles may belong to another
 * sign-in option. Only when the list was read in full and is empty, and the
 * option is known (shouldShowOtherSignInHint).
 */
export function OtherSignInHintView({
  provider,
  list,
  t,
}: {
  provider: SignInProvider | null;
  list: CircleListReadState;
  t: Translate;
}) {
  if (!provider || !shouldShowOtherSignInHint(list, provider)) return null;
  return (
    <p
      role="note"
      data-testid="other-sign-in-hint"
      className="mx-auto mt-3 max-w-md text-sm text-slate-500"
    >
      {t(otherSignInHintKey(provider))}
    </p>
  );
}

export function OtherSignInHint(list: CircleListReadState) {
  const provider = useSignInProvider();
  const { t } = useTranslation();
  return <OtherSignInHintView provider={provider} list={list} t={t} />;
}
