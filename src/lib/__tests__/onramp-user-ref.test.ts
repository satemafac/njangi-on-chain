/**
 * The buyer reference a card checkout partner gets: one per sign-in identity,
 * stable across sign-ins, and opaque (no address, `sub`, email or phone).
 */
import {
  isOnrampSandbox,
  onrampUserRef,
  readOnrampUserRefSalt,
  SANDBOX_USER_REF_PREFIX,
} from '@/lib/onramp-user-ref';

// Synthetic values only (public repository).
const SALT = 'test-salt-' + '0'.repeat(54);
const GOOGLE = 'https://accounts.google.com';
const FACEBOOK = 'https://www.facebook.com';
const SUB = '100000000000000000001';

describe('onrampUserRef', () => {
  it('is stable for one identity', () => {
    const a = onrampUserRef({ salt: SALT, iss: GOOGLE, sub: SUB, sandbox: false });
    const b = onrampUserRef({ salt: SALT, iss: GOOGLE, sub: SUB, sandbox: false });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('differs per provider, per sub and per salt', () => {
    const base = onrampUserRef({ salt: SALT, iss: GOOGLE, sub: SUB, sandbox: false });
    expect(onrampUserRef({ salt: SALT, iss: FACEBOOK, sub: SUB, sandbox: false })).not.toBe(base);
    expect(onrampUserRef({ salt: SALT, iss: GOOGLE, sub: SUB + '2', sandbox: false })).not.toBe(
      base,
    );
    expect(onrampUserRef({ salt: SALT + 'x', iss: GOOGLE, sub: SUB, sandbox: false })).not.toBe(
      base,
    );
  });

  it('does not let the iss/sub boundary move', () => {
    const a = onrampUserRef({ salt: SALT, iss: 'issuer-a', sub: 'b', sandbox: false });
    const b = onrampUserRef({ salt: SALT, iss: 'issuer-', sub: 'ab', sandbox: false });
    expect(a).not.toBe(b);
  });

  it('carries neither the sub nor the issuer', () => {
    const ref = onrampUserRef({ salt: SALT, iss: GOOGLE, sub: SUB, sandbox: true });
    expect(ref).not.toContain(SUB);
    expect(ref).not.toContain('google');
  });

  it("prefixes sandbox references the way Coinbase's sandbox expects", () => {
    const live = onrampUserRef({ salt: SALT, iss: GOOGLE, sub: SUB, sandbox: false });
    const sandbox = onrampUserRef({ salt: SALT, iss: GOOGLE, sub: SUB, sandbox: true });
    expect(SANDBOX_USER_REF_PREFIX).toBe('sandbox-');
    expect(sandbox).toBe(`sandbox-${live}`);
    expect(live.startsWith('sandbox-')).toBe(false);
  });
});

describe('readOnrampUserRefSalt / isOnrampSandbox', () => {
  const saved = {
    salt: process.env.COINBASE_ONRAMP_USER_REF_SALT,
    sandbox: process.env.COINBASE_ONRAMP_SANDBOX,
    vercelEnv: process.env.VERCEL_ENV,
  };

  afterEach(() => {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore('COINBASE_ONRAMP_USER_REF_SALT', saved.salt);
    restore('COINBASE_ONRAMP_SANDBOX', saved.sandbox);
    restore('VERCEL_ENV', saved.vercelEnv);
  });

  it('has no salt when the variable is unset or blank', () => {
    delete process.env.COINBASE_ONRAMP_USER_REF_SALT;
    expect(readOnrampUserRefSalt()).toBeNull();
    process.env.COINBASE_ONRAMP_USER_REF_SALT = '   ';
    expect(readOnrampUserRefSalt()).toBeNull();
    process.env.COINBASE_ONRAMP_USER_REF_SALT = SALT;
    expect(readOnrampUserRefSalt()).toBe(SALT);
  });

  it('runs sandbox orders only when asked, and never on production', () => {
    delete process.env.COINBASE_ONRAMP_SANDBOX;
    delete process.env.VERCEL_ENV;
    expect(isOnrampSandbox()).toBe(false);

    process.env.COINBASE_ONRAMP_SANDBOX = 'true';
    expect(isOnrampSandbox()).toBe(true);
    process.env.VERCEL_ENV = 'preview';
    expect(isOnrampSandbox()).toBe(true);
    process.env.VERCEL_ENV = 'production';
    expect(isOnrampSandbox()).toBe(false);
  });
});
