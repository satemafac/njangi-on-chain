// onramp-user-ref.ts: the opaque reference a card checkout partner gets for
// "this person", so its per-person limits follow them.
//
// It is an HMAC-SHA256 of the sign-in identity (the provider's `iss` and
// `sub`) under a server-only salt, COINBASE_ONRAMP_USER_REF_SALT. Not the
// wallet address (public, and on chain), not the raw `sub`, not an email or a
// phone number. The same person signing in again gets the same reference,
// even if their address ever changed. Each sign-in provider is its own
// identity, so one person with two provider logins has two references.
//
// No salt, no reference: an unsalted hash of a `sub` is just another stable
// identifier, so the route refuses instead of falling back.
import { createHmac } from 'node:crypto';

/** Domain separator: the same identity hashes differently for any other use. */
const PURPOSE = 'coinbase-onramp-user-ref';

/** Coinbase treats a reference starting with this as a sandbox order. */
export const SANDBOX_USER_REF_PREFIX = 'sandbox-';

export function readOnrampUserRefSalt(): string | null {
  const salt = process.env.COINBASE_ONRAMP_USER_REF_SALT?.trim();
  return salt ? salt : null;
}

/**
 * The reference for one sign-in identity. `sandbox` prefixes it so Coinbase
 * runs the order in its sandbox (no card is charged, nothing is sent).
 */
export function onrampUserRef(input: {
  salt: string;
  iss: string;
  sub: string;
  sandbox: boolean;
}): string {
  const digest = createHmac('sha256', input.salt)
    .update([PURPOSE, input.iss, input.sub].join('\n'))
    .digest('hex');
  return input.sandbox ? `${SANDBOX_USER_REF_PREFIX}${digest}` : digest;
}

/**
 * Sandbox orders only outside a production deployment, and only when asked
 * for. On production the flag is ignored and every order is real.
 */
export function isOnrampSandbox(): boolean {
  return (
    process.env.COINBASE_ONRAMP_SANDBOX === 'true' &&
    process.env.VERCEL_ENV !== 'production'
  );
}
