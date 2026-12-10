/**
 * Which sign-in option (Google, Facebook or Apple) the shown wallet belongs
 * to, and when the empty-dashboard hint shows (src/lib/signin-provider.ts).
 *
 * Each option opens its own wallet, so a wrong answer would send a member to
 * the wrong sign-in: the rule throughout is "not certain → nothing". Client
 * ids and addresses are synthetic.
 */
import { DICTIONARIES, tIn } from '@/lib/i18n';
import {
  SIGN_IN_PROVIDERS,
  SIGN_IN_PROVIDER_BADGE_KEY,
  configuredClientIds,
  otherSignInHintKey,
  providerForAudience,
  shouldShowOtherSignInHint,
  signInProviderFor,
  type CircleListReadState,
  type ProviderClientIds,
} from '@/lib/signin-provider';

const IDS: ProviderClientIds = {
  Google: 'google-client.test',
  Facebook: '000000000000001',
  Apple: 'org.example.signin.test',
};

const SHOWN = `0x${'aa'.repeat(32)}`;
const OTHER = `0x${'bb'.repeat(32)}`;

describe('providerForAudience', () => {
  it.each([
    ['google-client.test', 'Google'],
    ['000000000000001', 'Facebook'],
    ['org.example.signin.test', 'Apple'],
  ] as const)('maps the client id %s to %s', (aud, provider) => {
    expect(providerForAudience(aud, IDS)).toBe(provider);
  });

  it('ignores surrounding spaces in either value', () => {
    expect(providerForAudience(' google-client.test ', IDS)).toBe('Google');
    expect(providerForAudience('google-client.test', { ...IDS, Google: 'google-client.test\n' })).toBe('Google');
  });

  it.each([
    ['an unknown client id', 'someone-else.test'],
    ['an empty audience', ''],
    ['a blank audience', '   '],
    ['no audience', undefined],
    ['null', null],
    ['a number', 42],
    ['an array', ['google-client.test']],
  ])('returns null for %s', (_label, aud) => {
    expect(providerForAudience(aud, IDS)).toBeNull();
  });

  it('is case-sensitive: a client id is matched exactly', () => {
    expect(providerForAudience('GOOGLE-CLIENT.TEST', IDS)).toBeNull();
  });

  it('returns null when two options share the client id (which one is unknown)', () => {
    const shared = { ...IDS, Apple: 'google-client.test' };
    expect(providerForAudience('google-client.test', shared)).toBeNull();
  });

  it('never matches an option whose client id is not configured', () => {
    expect(providerForAudience('', { Google: '', Facebook: undefined, Apple: '  ' })).toBeNull();
    expect(providerForAudience('google-client.test', { Facebook: IDS.Facebook })).toBeNull();
  });
});

describe('configuredClientIds', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('reads the three public client ids', () => {
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = 'g.test';
    process.env.NEXT_PUBLIC_FACEBOOK_CLIENT_ID = 'f.test';
    process.env.NEXT_PUBLIC_APPLE_CLIENT_ID = 'a.test';
    expect(configuredClientIds()).toEqual({ Google: 'g.test', Facebook: 'f.test', Apple: 'a.test' });
    expect(providerForAudience('f.test')).toBe('Facebook');
  });

  it('gives no option when no client id is set', () => {
    delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    delete process.env.NEXT_PUBLIC_FACEBOOK_CLIENT_ID;
    delete process.env.NEXT_PUBLIC_APPLE_CLIENT_ID;
    expect(providerForAudience('g.test')).toBeNull();
  });
});

describe('signInProviderFor', () => {
  it('names the option of the shown account', () => {
    expect(signInProviderFor(SHOWN, [{ address: SHOWN, aud: IDS.Facebook, provider: 'Facebook' }], IDS)).toBe(
      'Facebook',
    );
  });

  it("uses this tab's signer when it holds the shown address", () => {
    expect(signInProviderFor(SHOWN, [null, { address: SHOWN, aud: IDS.Apple }], IDS)).toBe('Apple');
  });

  it('compares addresses without regard to letter case', () => {
    expect(signInProviderFor(SHOWN.toUpperCase().replace('0X', '0x'), [{ address: SHOWN, aud: IDS.Google }], IDS)).toBe(
      'Google',
    );
  });

  it('says nothing from a record for another address', () => {
    expect(signInProviderFor(SHOWN, [{ address: OTHER, aud: IDS.Google }], IDS)).toBeNull();
    // A tab signed in elsewhere does not lend its option to the shown account.
    expect(
      signInProviderFor(SHOWN, [{ address: SHOWN, aud: undefined }, { address: OTHER, aud: IDS.Google }], IDS),
    ).toBeNull();
  });

  it('agrees when the account and the signer name the same option', () => {
    expect(
      signInProviderFor(
        SHOWN,
        [
          { address: SHOWN, aud: IDS.Google, provider: 'Google' },
          { address: SHOWN, aud: IDS.Google },
        ],
        IDS,
      ),
    ).toBe('Google');
  });

  it('returns null when two records for the address disagree', () => {
    expect(
      signInProviderFor(
        SHOWN,
        [
          { address: SHOWN, aud: IDS.Google },
          { address: SHOWN, aud: IDS.Facebook },
        ],
        IDS,
      ),
    ).toBeNull();
  });

  it('returns null when the recorded option contradicts the audience', () => {
    expect(signInProviderFor(SHOWN, [{ address: SHOWN, aud: IDS.Google, provider: 'Apple' }], IDS)).toBeNull();
  });

  it('accepts a recorded option in any letter case, and ignores one that is not an option', () => {
    expect(signInProviderFor(SHOWN, [{ address: SHOWN, aud: IDS.Apple, provider: 'apple' }], IDS)).toBe('Apple');
    expect(signInProviderFor(SHOWN, [{ address: SHOWN, aud: IDS.Apple, provider: 'twitch' }], IDS)).toBe('Apple');
  });

  it('never trusts a recorded option alone: no known audience, no answer', () => {
    expect(signInProviderFor(SHOWN, [{ address: SHOWN, provider: 'Google' }], IDS)).toBeNull();
    expect(signInProviderFor(SHOWN, [{ address: SHOWN, aud: 'someone-else.test', provider: 'Google' }], IDS)).toBeNull();
  });

  it('returns null with no shown address or no records', () => {
    expect(signInProviderFor(null, [{ address: SHOWN, aud: IDS.Google }], IDS)).toBeNull();
    expect(signInProviderFor('', [{ address: SHOWN, aud: IDS.Google }], IDS)).toBeNull();
    expect(signInProviderFor(SHOWN, [], IDS)).toBeNull();
    expect(signInProviderFor(SHOWN, [null, undefined], IDS)).toBeNull();
  });
});

describe('shouldShowOtherSignInHint', () => {
  const readEmpty: CircleListReadState = {
    loading: false,
    circleCount: 0,
    readFailed: false,
    readIncomplete: false,
  };

  it('shows when the list was read in full and is empty', () => {
    expect(shouldShowOtherSignInHint(readEmpty, 'Facebook')).toBe(true);
  });

  it('hides while the list is loading', () => {
    expect(shouldShowOtherSignInHint({ ...readEmpty, loading: true }, 'Facebook')).toBe(false);
  });

  it('hides after a failed read ("couldn\'t be loaded" is not "none")', () => {
    expect(shouldShowOtherSignInHint({ ...readEmpty, readFailed: true }, 'Facebook')).toBe(false);
  });

  it('hides after a read that stopped before covering everything', () => {
    expect(shouldShowOtherSignInHint({ ...readEmpty, readIncomplete: true }, 'Facebook')).toBe(false);
  });

  it('hides when the list has circles', () => {
    expect(shouldShowOtherSignInHint({ ...readEmpty, circleCount: 1 }, 'Facebook')).toBe(false);
    expect(shouldShowOtherSignInHint({ ...readEmpty, circleCount: 12 }, 'Google')).toBe(false);
  });

  it('hides when the sign-in option is unknown', () => {
    expect(shouldShowOtherSignInHint(readEmpty, null)).toBe(false);
  });
});

describe('copy', () => {
  it.each(['en', 'fr'] as const)('has the badge and every hint in %s', (locale) => {
    expect(DICTIONARIES[locale][SIGN_IN_PROVIDER_BADGE_KEY]).toEqual(expect.stringContaining('{provider}'));
    for (const provider of SIGN_IN_PROVIDERS) {
      expect(DICTIONARIES[locale][otherSignInHintKey(provider)]).toBeTruthy();
    }
  });

  it.each(['en', 'fr'] as const)('each %s hint names its own option first, then the other two', (locale) => {
    for (const provider of SIGN_IN_PROVIDERS) {
      const text = tIn(locale, otherSignInHintKey(provider));
      const others = SIGN_IN_PROVIDERS.filter((other) => other !== provider);
      expect(text.indexOf(provider)).toBeGreaterThanOrEqual(0);
      for (const other of others) {
        expect(text.indexOf(other)).toBeGreaterThan(text.indexOf(provider));
      }
      // Its own name appears once: it never tells the member to pick the
      // option they are already signed in with.
      expect(text.split(provider).length - 1).toBe(1);
    }
  });

  it('reads as plain words', () => {
    expect(tIn('en', SIGN_IN_PROVIDER_BADGE_KEY, { provider: 'Google' })).toBe('Signed in with Google');
    expect(tIn('en', otherSignInHintKey('Facebook'))).toBe(
      "You're signed in with Facebook. Each sign-in option opens its own wallet. If you started or joined your circles with Google or Apple, sign out and sign in with that one.",
    );
  });
});
