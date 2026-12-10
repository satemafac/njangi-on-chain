/**
 * The two rules behind "a sign-in never takes over another tab's account".
 *
 * Server (signin-tab-check.ts): a callback belongs to the session it reached
 * only with that session's key, and a stored account is handed back only to
 * the same sub, aud and iss.
 * Callback page (auth-callback-outcome.ts): a failed sign-in counts as signed
 * in only when this tab holds its own signer for the stored account, and the
 * page says what went wrong in plain words.
 * All identities and addresses are synthetic.
 */
import {
  callbackFailureMessage,
  SIGNIN_FAILED_PAGE_MESSAGE,
  SIGNIN_OTHER_TAB,
  SIGNIN_OTHER_TAB_PAGE_MESSAGE,
  tabOwnsStoredAccount,
} from '@/lib/auth-callback-outcome';
import { jwtMatchesAccount, signInFromAnotherTab } from '@/lib/signin-tab-check';

const PERSON = { iss: 'https://accounts.example.test', aud: 'client-id-test', sub: 'person-a' };

function jwtFor(claims: Record<string, unknown>): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature`;
}

function storage(values: Record<string, string>): Pick<Storage, 'getItem'> {
  return { getItem: (key: string) => values[key] ?? null };
}

describe('signInFromAnotherTab (server)', () => {
  it("names a key that is not the session's", () => {
    expect(
      signInFromAnotherTab({ postedKey: 'key-a', jwt: jwtFor(PERSON), session: { ephemeralPublicKey: 'key-b' } }),
    ).toBe('key');
    expect(signInFromAnotherTab({ postedKey: '', jwt: jwtFor(PERSON), session: { ephemeralPublicKey: 'key-b' } })).toBe(
      'key',
    );
  });

  it('skips only the key check when no key was posted', () => {
    expect(signInFromAnotherTab({ postedKey: undefined, jwt: jwtFor(PERSON), session: { ephemeralPublicKey: 'key-b' } })).toBeNull();
    expect(
      signInFromAnotherTab({
        postedKey: undefined,
        jwt: jwtFor({ ...PERSON, sub: 'person-b' }),
        session: { ephemeralPublicKey: 'key-b', account: PERSON },
      }),
    ).toBe('account');
  });

  it('hands a stored account back only to the same sub, aud and iss', () => {
    const session = { ephemeralPublicKey: 'key-b', account: PERSON };
    expect(signInFromAnotherTab({ postedKey: 'key-b', jwt: jwtFor(PERSON), session })).toBeNull();
    for (const other of [
      { ...PERSON, sub: 'person-b' },
      { ...PERSON, aud: 'another-client' },
      { ...PERSON, iss: 'https://other-issuer.example.test' },
    ]) {
      expect(signInFromAnotherTab({ postedKey: 'key-b', jwt: jwtFor(other), session })).toBe('account');
    }
  });

  it('reads aud from a list the way the sign-in service does, and refuses what it cannot read', () => {
    expect(jwtMatchesAccount(jwtFor({ ...PERSON, aud: ['client-id-test', 'x'] }), PERSON)).toBe(true);
    expect(jwtMatchesAccount('not-a-jwt', PERSON)).toBe(false);
    expect(jwtMatchesAccount(undefined, PERSON)).toBe(false);
    expect(jwtMatchesAccount(jwtFor({ sub: PERSON.sub, aud: PERSON.aud }), PERSON)).toBe(false);
  });
});

describe('tabOwnsStoredAccount (callback page)', () => {
  const signedIn = { isAuthenticated: 'true', account: '{}', userAddress: '0xAddress-This-Tab' };

  it("is true only for this tab's own signer of the stored account", () => {
    expect(tabOwnsStoredAccount(storage(signedIn), { userAddress: '0xaddress-this-tab' })).toBe(true);
  });

  it('is false with no signer, a signer for someone else, or nobody signed in', () => {
    expect(tabOwnsStoredAccount(storage(signedIn), null)).toBe(false);
    expect(tabOwnsStoredAccount(storage(signedIn), { userAddress: '0xaddress-other-tab' })).toBe(false);
    expect(tabOwnsStoredAccount(storage({ ...signedIn, isAuthenticated: 'false' }), { userAddress: '0xaddress-this-tab' })).toBe(false);
    expect(tabOwnsStoredAccount(storage({ isAuthenticated: 'true', userAddress: '0xaddress-this-tab' }), { userAddress: '0xaddress-this-tab' })).toBe(false);
  });
});

describe('callbackFailureMessage (callback page)', () => {
  it('says plainly that the sign-in started in another tab', () => {
    expect(callbackFailureMessage({ code: SIGNIN_OTHER_TAB, message: 'x' })).toBe(SIGNIN_OTHER_TAB_PAGE_MESSAGE);
    expect(SIGNIN_OTHER_TAB_PAGE_MESSAGE).toBe('You started signing in in another tab. Sign in again here.');
  });

  it('passes on the "same tab" prompt, and never a technical message', () => {
    const sameTab = Object.assign(new Error('Please start again from the same tab you began in.'), { requireRelogin: true });
    expect(callbackFailureMessage(sameTab)).toBe('Please start again from the same tab you began in.');
    expect(callbackFailureMessage(new Error('zkp service error: 400 {"errors":[]}'))).toBe(SIGNIN_FAILED_PAGE_MESSAGE);
    expect(callbackFailureMessage('boom')).toBe(SIGNIN_FAILED_PAGE_MESSAGE);
  });
});
