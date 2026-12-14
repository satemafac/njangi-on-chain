/**
 * requireSignedInAddress: the request must come from a session signed in as
 * the address the page shows, and the session's own address is the one to act
 * on. The session registry is the real one, in memory under jest.
 */
import type { NextApiRequest } from 'next';
import * as sessionRegistry from '@/lib/zklogin-session-registry';
import {
  getZkLoginSessionStore,
  type ZkLoginSessionRecord,
} from '@/lib/zklogin-session-registry';
import { requireSignedInAddress, signedInFailureFields } from '@/lib/session-auth';

// Synthetic values only (public repository).
const MEMBER_A = '0x' + 'a1'.repeat(32);
const MEMBER_B = '0x' + 'b2'.repeat(32);
const SHORT_FORM_SESSION = '0x' + '0'.repeat(60) + 'c3d4';
const SESSION_ID = 'session-auth-test';

function signInAs(userAddr: string, options: { proofs?: boolean } = {}): void {
  const proofs = options.proofs ?? true;
  const record: ZkLoginSessionRecord = {
    provider: 'Google',
    maxEpoch: 100,
    randomness: 'rand',
    ephemeralPrivateKey: 'ephemeral-key',
    account: {
      provider: 'Google',
      userAddr,
      zkProofs: {
        proofPoints: proofs ? { a: ['1'], b: [['2']], c: ['3'] } : { a: [], b: [], c: [] },
        issBase64Details: { value: 'iss', indexMod4: 0 },
        headerBase64: 'header',
      },
      ephemeralPrivateKey: 'ephemeral-key',
      userSalt: '42',
      sub: 'sub-' + userAddr.slice(2, 6),
      aud: 'aud',
      maxEpoch: 100,
    },
  };
  getZkLoginSessionStore().set(SESSION_ID, record);
}

function request(cookies: Record<string, string> = { 'session-id': SESSION_ID }): NextApiRequest {
  return { cookies } as unknown as NextApiRequest;
}

describe('requireSignedInAddress', () => {
  beforeEach(() => {
    getZkLoginSessionStore().clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    getZkLoginSessionStore().clear();
  });

  it('accepts the signed-in address and returns the session account', async () => {
    signInAs(MEMBER_A);

    const auth = await requireSignedInAddress(request(), MEMBER_A);

    expect(auth.ok).toBe(true);
    if (auth.ok) {
      expect(auth.address).toBe(MEMBER_A);
      expect(auth.account.userAddr).toBe(MEMBER_A);
    }
  });

  it('accepts the same address in other casing or short form, and returns the session spelling', async () => {
    signInAs(SHORT_FORM_SESSION);

    for (const shown of ['0xC3D4', '0xc3d4', SHORT_FORM_SESSION.toUpperCase().replace('0X', '0x')]) {
      const auth = await requireSignedInAddress(request(), shown);
      expect(auth.ok).toBe(true);
      if (auth.ok) expect(auth.address).toBe(SHORT_FORM_SESSION);
    }
  });

  it('answers 401 with requiresReauth when there is no cookie, without reading the store', async () => {
    const read = jest.spyOn(sessionRegistry, 'getZkLoginSessionAccount');

    const auth = await requireSignedInAddress(request({}), MEMBER_A);

    expect(auth).toEqual(
      expect.objectContaining({ ok: false, status: 401, code: 'AUTH_REQUIRED', requiresReauth: true }),
    );
    expect(read).not.toHaveBeenCalled();
  });

  it('answers 401 for a cookie that names no session (unknown or expired)', async () => {
    const auth = await requireSignedInAddress(request({ 'session-id': 'no-such-session' }), MEMBER_A);

    expect(auth).toEqual(expect.objectContaining({ ok: false, status: 401, code: 'AUTH_REQUIRED' }));
  });

  it('answers 401 for a sign-in that never finished (no proof points)', async () => {
    signInAs(MEMBER_A, { proofs: false });

    const auth = await requireSignedInAddress(request(), MEMBER_A);

    expect(auth).toEqual(expect.objectContaining({ ok: false, status: 401, code: 'AUTH_REQUIRED' }));
  });

  it('answers 403 when the page shows another account than the signed-in one', async () => {
    signInAs(MEMBER_A);

    const auth = await requireSignedInAddress(request(), MEMBER_B);

    expect(auth).toEqual(
      expect.objectContaining({ ok: false, status: 403, code: 'SESSION_ADDRESS_MISMATCH' }),
    );
    expect(auth).not.toHaveProperty('requiresReauth');
  });

  it('answers 403 for an address that is not a Sui address at all', async () => {
    signInAs(MEMBER_A);

    const auth = await requireSignedInAddress(request(), 'not-an-address');

    expect(auth).toEqual(expect.objectContaining({ ok: false, status: 403 }));
  });

  it('answers 503, never 401, when the session store cannot be read, and logs no session id', async () => {
    jest
      .spyOn(sessionRegistry, 'getZkLoginSessionAccount')
      .mockRejectedValue(new Error('connection refused'));
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    const auth = await requireSignedInAddress(request(), MEMBER_A);

    expect(auth).toEqual(
      expect.objectContaining({ ok: false, status: 503, code: 'SESSION_UNVERIFIED' }),
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain(SESSION_ID);
  });
});

describe('signedInFailureFields', () => {
  it('carries requiresReauth on 401 only', async () => {
    const signedOut = await requireSignedInAddress(request({}), MEMBER_A);
    signInAs(MEMBER_A);
    const otherAccount = await requireSignedInAddress(request(), MEMBER_B);
    getZkLoginSessionStore().clear();

    if (signedOut.ok || otherAccount.ok) throw new Error('expected refusals');
    expect(signedInFailureFields(signedOut)).toEqual({
      error: 'AUTH_REQUIRED',
      message: expect.any(String),
      requiresReauth: true,
    });
    expect(signedInFailureFields(otherAccount)).toEqual({
      error: 'SESSION_ADDRESS_MISMATCH',
      message: expect.any(String),
    });
  });
});
