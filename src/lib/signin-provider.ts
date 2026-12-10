// signin-provider.ts — Which sign-in option (Google, Facebook or Apple) the
// wallet on screen belongs to. Read only: nothing here signs, stores or
// changes an address.
//
// Each sign-in option is its own identity, so each one opens its own wallet
// (CLAUDE.md, "Address-affecting configuration"). A member who signs in with
// Facebook one day sees an empty dashboard and thinks their circles are gone,
// or reads their own second wallet as a stranger's. The badge and the
// empty-dashboard hint name the option, so they can tell.
//
// The option comes from the sign-in token's audience (`aud`): it is the
// option's OAuth client id, one of the three public NEXT_PUBLIC_*_CLIENT_ID
// values, and it is part of what the address is made from. The provider the
// sign-in page recorded (`account.provider`) is only checked against it. When
// the answer is not certain, the result is null and nothing is shown.

export type SignInProvider = 'Google' | 'Facebook' | 'Apple';

export const SIGN_IN_PROVIDERS: readonly SignInProvider[] = ['Google', 'Facebook', 'Apple'];

export type ProviderClientIds = Partial<Record<SignInProvider, string | undefined>>;

/**
 * The three client ids this build signs in with. Each is read with its full
 * literal name so Next.js puts the build-time value in the browser bundle.
 */
export function configuredClientIds(): ProviderClientIds {
  return {
    Google: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
    Facebook: process.env.NEXT_PUBLIC_FACEBOOK_CLIENT_ID,
    Apple: process.env.NEXT_PUBLIC_APPLE_CLIENT_ID,
  };
}

function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * The sign-in option whose client id is `aud`. Null when `aud` is missing,
 * matches no configured id, or matches more than one (a misconfiguration:
 * which one is unknown).
 */
export function providerForAudience(
  aud: unknown,
  clientIds: ProviderClientIds = configuredClientIds(),
): SignInProvider | null {
  const audience = clean(aud);
  if (!audience) return null;
  const matches = SIGN_IN_PROVIDERS.filter((provider) => clean(clientIds[provider]) === audience);
  return matches.length === 1 ? matches[0] : null;
}

/** A recorded provider name, or null when it is not one of the three. */
function recordedProvider(value: unknown): SignInProvider | null {
  const name = clean(value)?.toLowerCase();
  return SIGN_IN_PROVIDERS.find((provider) => provider.toLowerCase() === name) ?? null;
}

/** A sign-in record the app already holds: the shown account, or this tab's signer. */
export interface SignInRecord {
  address?: string | null;
  aud?: unknown;
  /** The option the sign-in page recorded; only checked against `aud`. */
  provider?: unknown;
}

function sameAddress(a: unknown, b: unknown): boolean {
  const left = clean(a);
  const right = clean(b);
  return left !== null && right !== null && left.toLowerCase() === right.toLowerCase();
}

/**
 * The sign-in option of the wallet at `shownAddress`, from the records that
 * belong to that address (a record for another address says nothing about
 * it). Null unless at least one record's `aud` names an option, and every
 * record that names one, by `aud` or as recorded, names the same.
 */
export function signInProviderFor(
  shownAddress: string | null | undefined,
  records: ReadonlyArray<SignInRecord | null | undefined>,
  clientIds: ProviderClientIds = configuredClientIds(),
): SignInProvider | null {
  if (!clean(shownAddress)) return null;
  const own = records.filter(
    (record): record is SignInRecord => !!record && sameAddress(record.address, shownAddress),
  );

  const fromAudience = new Set<SignInProvider>();
  const fromRecord = new Set<SignInProvider>();
  for (const record of own) {
    const byAudience = providerForAudience(record.aud, clientIds);
    if (byAudience) fromAudience.add(byAudience);
    const recorded = recordedProvider(record.provider);
    if (recorded) fromRecord.add(recorded);
  }

  if (fromAudience.size !== 1) return null;
  const [provider] = [...fromAudience];
  for (const recorded of fromRecord) {
    if (recorded !== provider) return null;
  }
  return provider;
}

/** What the dashboard knows about the user's circle list. */
export interface CircleListReadState {
  /** The list is still loading. */
  loading: boolean;
  /** Circles in the list. */
  circleCount: number;
  /** The last read failed: the list shows "couldn't be loaded", not "none". */
  readFailed: boolean;
  /** The read stopped before it covered everything (the scan notice shows). */
  readIncomplete: boolean;
}

/**
 * The empty-dashboard hint shows only when the circle list was read in full
 * and is truly empty, and the sign-in option is known. Never while loading,
 * after a failed or partial read, or with any circle in the list.
 */
export function shouldShowOtherSignInHint(
  list: CircleListReadState,
  provider: SignInProvider | null,
): boolean {
  if (!provider) return false;
  if (list.loading || list.readFailed || list.readIncomplete) return false;
  return list.circleCount === 0;
}

/** The i18n key of the badge text ("Signed in with {provider}"). */
export const SIGN_IN_PROVIDER_BADGE_KEY = 'auth.signedInWith';

/** The i18n key of the empty-dashboard hint for `provider`. */
export function otherSignInHintKey(provider: SignInProvider): string {
  return `dashboard.emptyOtherSignIn.${provider}`;
}
