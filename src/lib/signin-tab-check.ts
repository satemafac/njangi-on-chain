// signin-tab-check.ts — does this callback belong to the sign-in session it reached?
//
// Server only (src/pages/api/zkLogin.ts, handleCallback). The `session-id`
// cookie is browser-wide and every beginLogin overwrites it, so a tab's
// callback can arrive at a session another tab started. Two checks, before
// anything reads the session:
//
// 1. The tab's key. The callback POST carries the ephemeral PUBLIC key of
//    this tab's pending login; the session holds the key its own beginLogin
//    sent. Different keys mean another tab's sign-in. A missing key (a page
//    cached from before this check) skips only this check.
// 2. A session that already holds an account answers only the same person:
//    the posted JWT's sub, aud and iss must equal the stored account's.
//
// The claims are DECODED, not verified: they are compared, never trusted.
// Nothing here grants anything; a refusal leaves the session and its cookie
// alone, because they belong to the other tab.

import { decodeJwt } from 'jose';

export type OtherTabReason = 'key' | 'account';

interface StoredIdentity {
  sub?: string;
  aud?: string;
  iss?: string;
}

interface SessionForTabCheck {
  ephemeralPublicKey?: string;
  account?: StoredIdentity;
}

/** The JWT's sub, aud and iss, read the way the sign-in service reads them. */
function jwtIdentity(jwt: unknown): StoredIdentity | null {
  if (typeof jwt !== 'string' || !jwt) return null;
  try {
    const claims = decodeJwt(jwt);
    const aud = Array.isArray(claims.aud) ? claims.aud[0] : claims.aud;
    return {
      sub: typeof claims.sub === 'string' ? claims.sub : undefined,
      aud: typeof aud === 'string' ? aud : undefined,
      iss: typeof claims.iss === 'string' ? claims.iss : undefined,
    };
  } catch {
    return null;
  }
}

/** True when the posted JWT names the same person as the stored account. */
export function jwtMatchesAccount(jwt: unknown, account: StoredIdentity): boolean {
  const posted = jwtIdentity(jwt);
  if (!posted || !posted.sub || !posted.aud || !posted.iss) return false;
  return posted.sub === account.sub && posted.aud === account.aud && posted.iss === account.iss;
}

/** Why this callback belongs to another tab's sign-in, or null when it is this tab's. */
export function signInFromAnotherTab(input: {
  postedKey: unknown;
  jwt: unknown;
  session: SessionForTabCheck;
}): OtherTabReason | null {
  const { postedKey, jwt, session } = input;
  if (postedKey !== undefined && postedKey !== null && postedKey !== session.ephemeralPublicKey) {
    return 'key';
  }
  if (session.account && !jwtMatchesAccount(jwt, session.account)) return 'account';
  return null;
}
