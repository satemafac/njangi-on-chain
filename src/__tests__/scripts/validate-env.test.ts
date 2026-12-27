/**
 * scripts/validate-env.mjs checked the active network's object ids for
 * presence only, so .env.example's `0xyour_…` placeholders passed it. It must
 * now reject them for the ACTIVE network, and still leave the other
 * network's placeholders alone: testnet pilots keep the mainnet ones until
 * mainnet is published.
 *
 * Runs the script itself (it makes no network calls) on copies of
 * .env.example, and asserts only on the errors each test is about: a
 * template copy fails other checks too.
 */
import { spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../../..');
const template = readFileSync(path.join(repoRoot, '.env.example'), 'utf8');

const ID_SUFFIXES = [
  'PACKAGE_ID',
  'WHATSAPP_PACKAGE_ID',
  'WHATSAPP_REGISTRY_ID',
  'NJANGI_ATTESTOR_CAP_ID',
  'NJANGI_ASSET_REGISTRY_ID',
];
const REAL_ID = '0xeda9982219bd3c0c2506f8ae753a28a228b5e62c04aaebc6c8a906477433be21';

function validate(env: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'validate-env-'));
  const file = path.join(dir, '.env.local');
  try {
    writeFileSync(file, env);
    const result = spawnSync(process.execPath, [path.join(repoRoot, 'scripts/validate-env.mjs'), file], {
      encoding: 'utf8',
    });
    return result.stderr;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function setVar(env: string, key: string, value: string): string {
  return env.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`);
}

const objectIdErrors = (stderr: string) => stderr.split('\n').filter((line) => line.includes('not an object id'));

describe('validate-env object ids', () => {
  it('rejects every testnet placeholder when testnet is active, and no mainnet one', () => {
    const errors = objectIdErrors(validate(template));

    for (const suffix of ID_SUFFIXES) {
      const key = `NEXT_PUBLIC_TESTNET_${suffix}`;
      expect(errors).toContainEqual(expect.stringContaining(`${key} is "0xyour_testnet_`));
    }
    expect(errors).toHaveLength(ID_SUFFIXES.length);
    expect(errors.join('\n')).not.toContain('MAINNET');
  });

  it('rejects the mainnet placeholders when mainnet is active, and no testnet one', () => {
    const errors = objectIdErrors(validate(setVar(template, 'NEXT_PUBLIC_SUI_NETWORK', 'mainnet')));

    for (const suffix of ID_SUFFIXES) {
      expect(errors).toContainEqual(expect.stringContaining(`NEXT_PUBLIC_MAINNET_${suffix} is "0xyour_mainnet_`));
    }
    expect(errors).toHaveLength(ID_SUFFIXES.length);
    expect(errors.join('\n')).not.toContain('TESTNET');
  });

  it('accepts real ids for the active network', () => {
    let env = template;
    for (const suffix of ID_SUFFIXES) env = setVar(env, `NEXT_PUBLIC_TESTNET_${suffix}`, REAL_ID);
    // Short ids are ids too (0x6 is the Clock).
    env = setVar(env, 'NEXT_PUBLIC_TESTNET_NJANGI_ATTESTOR_CAP_ID', '0x6');

    expect(objectIdErrors(validate(env))).toEqual([]);
  });
});

// The active network's coin types must be coin types. A set USDC value
// replaces the native default everywhere (src/config/coin-types.ts), and the
// template once shipped a `0xyour_…` placeholder that passed every check.
describe('validate-env coin types', () => {
  const coinTypeErrors = (stderr: string) => stderr.split('\n').filter((line) => line.includes('not a coin type'));
  const USDC = '0x26b3bc67befc214058ca78ea9a2690298d731a2d4309485ec3d40198063c4abc::usdc::USDC';

  it('accepts the template, whose coin types are real', () => {
    expect(coinTypeErrors(validate(template))).toEqual([]);
    expect(coinTypeErrors(validate(setVar(template, 'NEXT_PUBLIC_SUI_NETWORK', 'mainnet')))).toEqual([]);
  });

  it('accepts an empty USDC, which means the native default', () => {
    expect(coinTypeErrors(validate(setVar(template, 'NEXT_PUBLIC_TESTNET_USDC', '')))).toEqual([]);
  });

  it('rejects a USDC value that is not a coin type on the active network', () => {
    for (const bad of ['0xyour_testnet_usdc_type', USDC.replace('::usdc::USDC', ''), `${USDC}<u8>`, 'USDC']) {
      expect(coinTypeErrors(validate(setVar(template, 'NEXT_PUBLIC_TESTNET_USDC', bad)))).toEqual([
        expect.stringContaining(`NEXT_PUBLIC_TESTNET_USDC is "${bad}", not a coin type`),
      ]);
    }
  });

  it("accepts only Circle's native USDC on mainnet", () => {
    const notNative = (usdc: string, network = 'mainnet') =>
      validate(setVar(setVar(template, 'NEXT_PUBLIC_MAINNET_USDC', usdc), 'NEXT_PUBLIC_SUI_NETWORK', network))
        .split('\n')
        .filter((line) => line.includes("not Circle's native USDC"));
    const NATIVE = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
    const BRIDGED = '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::COIN';

    expect(notNative(BRIDGED)).toHaveLength(1);
    expect(notNative(NATIVE)).toEqual([]);
    expect(notNative('')).toEqual([]);
    expect(notNative(BRIDGED, 'testnet')).toEqual([]);
  });

  it("leaves the other network's coin types alone", () => {
    const env = setVar(template, 'NEXT_PUBLIC_MAINNET_SUI_USDE', '0xyour_mainnet_sui_usde_type');
    expect(coinTypeErrors(validate(env))).toEqual([]);
    expect(coinTypeErrors(validate(setVar(env, 'NEXT_PUBLIC_SUI_NETWORK', 'mainnet')))).toEqual([
      expect.stringContaining('NEXT_PUBLIC_MAINNET_SUI_USDE is "0xyour_mainnet_sui_usde_type", not a coin type'),
    ]);
  });
});

// WALRUS_PII_PREVIOUS_MASTER_KEY is set only while WALRUS_PII_MASTER_KEY is
// being rotated (docs/environment.md). The script must catch the mistakes
// that would leave stored WhatsApp links unreadable, and never print a key.
describe('validate-env WhatsApp PII keys', () => {
  const OLD_KEY = randomBytes(32).toString('hex');
  const NEW_KEY = randomBytes(32).toString('hex');
  const piiKeyErrors = (stderr: string) => stderr.split('\n').filter((line) => line.includes('WALRUS_PII'));
  const withKeys = (master: string, previous: string) =>
    setVar(setVar(template, 'WALRUS_PII_MASTER_KEY', master), 'WALRUS_PII_PREVIOUS_MASTER_KEY', previous);

  it('accepts a master key with no previous key', () => {
    expect(piiKeyErrors(validate(withKeys(NEW_KEY, '')))).toEqual([]);
  });

  it('accepts a rotation: the old key as previous, the new one as master', () => {
    expect(piiKeyErrors(validate(withKeys(NEW_KEY, OLD_KEY)))).toEqual([]);
  });

  it('rejects a master key that is not 32 bytes, such as the template placeholder', () => {
    expect(piiKeyErrors(validate(template))).toEqual([
      expect.stringContaining('WALRUS_PII_MASTER_KEY must decode to exactly 32 bytes'),
    ]);
  });

  it('rejects a previous key that is not 32 bytes, without printing it', () => {
    const shortKey = randomBytes(16).toString('hex');
    const errors = piiKeyErrors(validate(withKeys(NEW_KEY, shortKey)));

    expect(errors).toEqual([
      expect.stringContaining('WALRUS_PII_PREVIOUS_MASTER_KEY must decode to exactly 32 bytes'),
    ]);
    expect(errors.join('\n')).not.toContain(shortKey);
  });

  it('rejects a previous key that is the master key, even in another encoding', () => {
    const sameKeyBase64 = Buffer.from(NEW_KEY, 'hex').toString('base64');
    const errors = piiKeyErrors(validate(withKeys(NEW_KEY, sameKeyBase64)));

    expect(errors).toEqual([expect.stringContaining('is the same key as WALRUS_PII_MASTER_KEY')]);
    expect(errors.join('\n')).not.toContain(NEW_KEY);
  });

  it('rejects a previous key without a master key', () => {
    expect(piiKeyErrors(validate(withKeys('', OLD_KEY)))).toEqual([
      expect.stringContaining('WALRUS_PII_MASTER_KEY is empty'),
    ]);
  });
});

// Only the WhatsApp values the app reads are required. The webhook callback
// URL is set in Meta's App Dashboard, the business account id matters only in
// WhatsApp Manager, and the Graph API version is a constant in
// src/lib/whatsapp-graph-api.ts, never an env var.
describe('validate-env WhatsApp variables', () => {
  const REQUIRED = ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'];
  // A word boundary, so NEXT_PUBLIC_TESTNET_WHATSAPP_PACKAGE_ID doesn't count.
  const whatsappLines = (stderr: string) => stderr.split('\n').filter((line) => /\bWHATSAPP_/.test(line));

  it('requires the four values the app reads', () => {
    let env = template;
    for (const key of REQUIRED) env = setVar(env, key, '');

    expect(whatsappLines(validate(env))).toEqual(
      REQUIRED.map((key) => expect.stringContaining(`Missing required variable: ${key}`)),
    );
  });

  it('requires neither the webhook URL nor the business account id', () => {
    const env = `${setVar(template, 'WHATSAPP_BUSINESS_ACCOUNT_ID', '')}\nWHATSAPP_WEBHOOK_URL=\n`;

    expect(whatsappLines(validate(env))).toEqual([]);
  });

  it('warns while a retired variable is still set', () => {
    const env = `${template}\nWHATSAPP_API_VERSION=v21.0\nWHATSAPP_WEBHOOK_URL=https://njangionchain.com/api/whatsapp/webhook\n`;

    expect(whatsappLines(validate(env))).toEqual([
      expect.stringContaining('WHATSAPP_API_VERSION is set but unused'),
      expect.stringContaining('WHATSAPP_WEBHOOK_URL is set but unused'),
    ]);
  });
});

describe('validate-env Walrus System object overrides', () => {
  const overrideErrors = (stderr: string) =>
    stderr.split('\n').filter((line) => line.includes('WALRUS_SYSTEM_OBJECT_ID_'));

  it('accepts the empty template values and a real object id', () => {
    expect(overrideErrors(validate(template))).toEqual([]);
    expect(overrideErrors(validate(setVar(template, 'WALRUS_SYSTEM_OBJECT_ID_MAINNET', REAL_ID)))).toEqual([]);
  });

  it.each(['system', '0x0', `0x${'z'.repeat(64)}`])('rejects a malformed override (%s)', (value) => {
    expect(overrideErrors(validate(setVar(template, 'WALRUS_SYSTEM_OBJECT_ID_TESTNET', value)))).toEqual([
      expect.stringContaining(`WALRUS_SYSTEM_OBJECT_ID_TESTNET is "${value}", not a Sui object id`),
    ]);
  });
});

// Only the gated escrow and goal-pool calls read the ComplianceConfig id, so
// it is required for the ACTIVE network only while
// NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is true, and must be an object id
// whenever it is set.
describe('validate-env ComplianceConfig id', () => {
  const configLines = (stderr: string) => stderr.split('\n').filter((line) => line.includes('COMPLIANCE_CONFIG_ID'));
  const gated = (env: string) => setVar(env, 'NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED', 'true');
  const TESTNET_KEY = 'NEXT_PUBLIC_TESTNET_NJANGI_COMPLIANCE_CONFIG_ID';

  it('is optional while the compliance gate is off', () => {
    expect(configLines(validate(template))).toEqual([]);
  });

  it("requires the active network's id while the gate is on", () => {
    expect(configLines(validate(gated(template)))).toEqual([
      expect.stringContaining(`NEXT_PUBLIC_COMPLIANCE_GATE_ENABLED is true but ${TESTNET_KEY} is empty`),
    ]);
    expect(configLines(validate(setVar(gated(template), 'NEXT_PUBLIC_SUI_NETWORK', 'mainnet')))).toEqual([
      expect.stringContaining('but NEXT_PUBLIC_MAINNET_NJANGI_COMPLIANCE_CONFIG_ID is empty'),
    ]);
  });

  it('accepts a real id while the gate is on', () => {
    expect(configLines(validate(setVar(gated(template), TESTNET_KEY, REAL_ID)))).toEqual([]);
  });

  it('rejects a value that is not an object id, gate on or off', () => {
    const placeholder = setVar(template, TESTNET_KEY, '0xyour_testnet_compliance_config_id');
    for (const env of [placeholder, gated(placeholder)]) {
      expect(configLines(validate(env))).toEqual([
        expect.stringContaining(`${TESTNET_KEY} is "0xyour_testnet_compliance_config_id", not an object id`),
      ]);
    }
  });
});

describe('validate-env privacy contact', () => {
  const privacyLines = (stderr: string) =>
    stderr.split('\n').filter((line) => line.includes('NEXT_PUBLIC_PRIVACY_EMAIL'));

  it('says nothing while the Coinbase checkout is off and no address is set', () => {
    expect(privacyLines(validate(template))).toEqual([]);
  });

  it('warns when the Coinbase checkout is on without a privacy address', () => {
    const lines = privacyLines(validate(setVar(template, 'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED', 'true')));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('NEXT_PUBLIC_PRIVACY_EMAIL is unset');
  });

  it('is quiet once a real address is set', () => {
    let env = setVar(template, 'NEXT_PUBLIC_COINBASE_ONRAMP_ENABLED', 'true');
    env = setVar(env, 'NEXT_PUBLIC_PRIVACY_EMAIL', 'privacy@njangionchain.com');
    expect(privacyLines(validate(env))).toEqual([]);
  });

  it('warns about a value that is not an email address, checkout on or off', () => {
    const lines = privacyLines(validate(setVar(template, 'NEXT_PUBLIC_PRIVACY_EMAIL', 'privacy')));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('is not an email address');
  });
});

describe('validate-env approved contract', () => {
  // The newest and the first testnet versions on src/config/approved-contracts.json.
  const versions = (
    JSON.parse(readFileSync(path.join(repoRoot, 'src/config/approved-contracts.json'), 'utf8')) as {
      networks: { testnet: { versions: Array<{ version: number; packageId: string }> } };
    }
  ).networks.testnet.versions;
  const newest = versions[versions.length - 1];
  const LATEST = newest.packageId;
  const FIRST = versions[0].packageId;
  const listLines = (stderr: string) =>
    stderr.split('\n').filter((line) => line.includes('approved contract'));
  const withPackage = (id: string) => setVar(template, 'NEXT_PUBLIC_TESTNET_PACKAGE_ID', id);

  it('says nothing about the list while the id is still a placeholder', () => {
    expect(listLines(validate(template))).toEqual([]);
  });

  it('is quiet on the newest approved version', () => {
    expect(listLines(validate(withPackage(LATEST)))).toEqual([]);
  });

  it('warns that a Vercel build will refuse an id that is not on the list', () => {
    const lines = listLines(validate(withPackage(REAL_ID)));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('NEXT_PUBLIC_TESTNET_PACKAGE_ID is not on the approved contract list for testnet');
    expect(lines[0]).toContain('A Vercel build refuses an unlisted id');
  });

  it('warns when the id is an older approved version', () => {
    const lines = listLines(validate(withPackage(FIRST)));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(
      `is version 1 of the approved contract; version ${newest.version} is the newest approved one`,
    );
  });
});
