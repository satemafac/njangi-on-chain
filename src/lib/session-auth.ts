// session-auth.ts — "the caller is signed in as this address", for API routes.
//
// The caller is whoever the HttpOnly `session-id` cookie resolves to in the
// zkLogin session registry. The server set that address itself at sign-in,
// after Enoki checked the provider's token, so it is the one to act on. An
// address in the request only says which account the page shows: it is
// compared with the session's and never used in its place.
//
// Three refusals:
// - 401 AUTH_REQUIRED: no cookie, an unknown or expired session, or one that
//   never finished signing in (no proof points). The member signs in again.
// - 403 SESSION_ADDRESS_MISMATCH: signed in, but as another account than the
//   page shows. The cookie is browser-wide while the signer is per tab, so a
//   sign-in in another tab can leave a page showing the previous account.
// - 503 SESSION_UNVERIFIED: the session store could not be read. A failed
//   read is not "signed out", so it is never answered 401.

import type { NextApiRequest } from 'next';
import type { AccountData } from '../services/zkLoginService';
import { getZkLoginSessionAccount } from './zklogin-session-registry';

export type SignedInAddressFailure =
  | {
      ok: false;
      status: 401;
      code: 'AUTH_REQUIRED';
      message: string;
      requiresReauth: true;
    }
  | { ok: false; status: 403; code: 'SESSION_ADDRESS_MISMATCH'; message: string }
  | { ok: false; status: 503; code: 'SESSION_UNVERIFIED'; message: string };

export type SignedInAddressResult =
  | {
      ok: true;
      account: AccountData;
      /** The session's own address: the one to act on from here. */
      address: string;
    }
  | SignedInAddressFailure;

const SIGN_IN_AGAIN: SignedInAddressFailure = {
  ok: false,
  status: 401,
  code: 'AUTH_REQUIRED',
  message: 'Please sign in again to continue.',
  requiresReauth: true,
};

const OTHER_ACCOUNT: SignedInAddressFailure = {
  ok: false,
  status: 403,
  code: 'SESSION_ADDRESS_MISMATCH',
  message:
    'This page shows another account than the one you are signed in with. Reload the page or sign in again.',
};

const SIGN_IN_UNVERIFIED: SignedInAddressFailure = {
  ok: false,
  status: 503,
  code: 'SESSION_UNVERIFIED',
  message: "We couldn't check your sign-in. Please try again.",
};

/**
 * A Sui address in one spelling: lower case, 0x-prefixed, 64 hex digits. So
 * "0xABC" and "0x0…0abc" name the same account. Null when it is not a
 * 0x-prefixed hex address at all.
 */
function canonicalSuiAddress(address: string | null | undefined): string | null {
  if (typeof address !== 'string') return null;
  const match = /^0x([0-9a-fA-F]{1,64})$/.exec(address.trim());
  return match ? `0x${match[1].toLowerCase().padStart(64, '0')}` : null;
}

/**
 * The request must come from a session signed in as `expectedAddress`, the
 * address the page shows. On success, act on `address`, the session's own.
 */
export async function requireSignedInAddress(
  req: NextApiRequest,
  expectedAddress: string,
): Promise<SignedInAddressResult> {
  const sessionId = req.cookies?.['session-id'];
  // No cookie: signed out, and nothing to read.
  if (!sessionId) {
    return SIGN_IN_AGAIN;
  }

  let account: AccountData | null;
  try {
    account = await getZkLoginSessionAccount(sessionId);
  } catch (error) {
    // Never the session id: the cookie value is the session's credential.
    console.error('[session-auth] session read failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return SIGN_IN_UNVERIFIED;
  }

  const sessionAddress = canonicalSuiAddress(account?.userAddr);
  if (!account || !sessionAddress) {
    return SIGN_IN_AGAIN;
  }
  if (canonicalSuiAddress(expectedAddress) !== sessionAddress) {
    return OTHER_ACCOUNT;
  }
  return { ok: true, account, address: account.userAddr };
}

/** The refusal's fields for a JSON body: `error` (the code), `message`, and `requiresReauth` on 401. */
export function signedInFailureFields(failure: SignedInAddressFailure): {
  error: SignedInAddressFailure['code'];
  message: string;
  requiresReauth?: true;
} {
  return {
    error: failure.code,
    message: failure.message,
    ...(failure.status === 401 ? { requiresReauth: true as const } : {}),
  };
}
