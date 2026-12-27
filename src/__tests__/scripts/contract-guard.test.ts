/**
 * The approved contract list and everything that judges against it.
 *
 * Before this, nothing compared the package id the site calls
 * (NEXT_PUBLIC_<NET>_PACKAGE_ID) with anything: one changed env var pointed
 * every member at another program, and an upgrade nobody approved would have
 * gone unnoticed. Three things now read src/config/approved-contracts.json:
 * the build gate (scripts/approved-contract-gate.cjs), the scheduled monitor
 * (scripts/contract-monitor.mjs) and the site (/contract, the confirmation).
 *
 * These tests hold the list to the other records of the same facts
 * (move/Published.toml, src/lib/package-lineage.ts), hold the gate's plain-JS
 * copy of the classifier to the TypeScript one, and pin what each chain state
 * is reported as. A read that fails must never come out as "all clear" or as
 * "gone".
 */
import { readFileSync } from 'fs';
import path from 'path';

import approvedContractsJson from '@/config/approved-contracts.json';
import { getPublishedPackageMetadata } from '@/lib/package-lineage';
import { manifestAddress } from '../../../scripts/lib/lineage-sync';
import { publishedValue } from '../../../scripts/lib/registry-bootstrap';
import {
  ChainReadError,
  checkNetwork,
  classifyPackageId,
  evaluateSite,
  evaluateUpgradeCap,
  evaluateWatched,
  getNetworkManifest,
  hasCritical,
  isPlaceholderId,
  latestApprovedVersion,
  normalizeObjectId,
  parseObjectNode,
  parseSiteReport,
  readObjectState,
  validateManifest,
  type ApprovedContractsManifest,
  type FetchLike,
  type NetworkManifest,
  type ObjectRead,
  type ObjectState,
} from '../../../scripts/lib/contract-guard';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const gate = require('../../../scripts/approved-contract-gate.cjs') as {
  assertApprovedContractForBuild: (args: {
    env: Record<string, string | undefined>;
    manifest: unknown;
    log?: (message: string) => void;
  }) => { ok: boolean; status: string; warning: string | null; network: string; source: string };
  classifyPackageId: (manifest: unknown, network: string, packageId: unknown) => { status: string };
};

const repoRoot = path.resolve(__dirname, '../../..');
const manifest = approvedContractsJson as unknown as ApprovedContractsManifest;
const testnet = getNetworkManifest(manifest, 'testnet') as NetworkManifest;
const latest = latestApprovedVersion(testnet)!;
const previous = testnet.versions[testnet.versions.length - 2];
const STRANGER = '0x' + 'ab'.repeat(32);
const OLD_MAINNET_PACKAGE = '0x7bf5274804a6008ebfbd9bfe766defb7fd5aa5fe6777419c2b6531ec99120b55';

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('the approved list itself', () => {
  it('is well formed', () => {
    expect(validateManifest(manifest)).toEqual([]);
  });

  it('agrees with move/Published.toml for testnet', () => {
    const toml = readFileSync(path.join(repoRoot, 'move/Published.toml'), 'utf8');
    const section = toml.slice(toml.indexOf('[published.testnet]'));
    const field = (name: string) => new RegExp(`^${name} = "?([^"\\n]+)"?$`, 'm').exec(section)?.[1];

    expect(field('published-at')).toBe(latest.packageId);
    expect(field('original-id')).toBe(testnet.originalId);
    expect(Number(field('version'))).toBe(latest.version);
    expect(field('upgrade-capability')).toBe(testnet.upgradeCap);
    expect(field('chain-id')).toBe(testnet.chainId);
  });

  it('agrees with the in-code lineage table the app calls through', () => {
    const lineage = getPublishedPackageMetadata('testnet');
    expect(lineage.publishedAt).toBe(latest.packageId);
    expect(lineage.originalId).toBe(testnet.originalId);
    // The versions that defined types are on the list under their own ids.
    const ids = testnet.versions.map((entry) => entry.packageId);
    expect(ids).toContain(lineage.timedEntriesPackageId);
    expect(ids).toContain(lineage.assetTermsPackageId);
    expect(ids).toContain(lineage.circleCompletionPackageId);
  });

  it('lists nothing for mainnet until the fresh lineage is published, so the retired package can never pass', () => {
    expect(manifest.networks.mainnet).toBeNull();
    expect(classifyPackageId(manifest, 'mainnet', OLD_MAINNET_PACKAGE).status).toBe('no-approved-contract');
  });

  // The publish pull request has to move all of these together. While mainnet has no approved lineage,
  // the pin must be 0x0: any other value names a retired lineage's upgrade key, and a fresh publish
  // would compile it in for good (scripts/lib/lineage-sync.ts).
  it.each(['testnet', 'mainnet'] as const)('the %s upgrade-key pin, publish record and lineage table agree with the list', (network) => {
    const pin = manifestAddress(readFileSync(path.join(repoRoot, `move/config/${network}.toml`), 'utf8'), 'njangi_upgrade_cap');
    const toml = readFileSync(path.join(repoRoot, 'move/Published.toml'), 'utf8');
    const listed = manifest.networks[network];
    const lineage = getPublishedPackageMetadata(network);
    if (!listed) {
      expect(pin).toBe('0x0');
      expect(publishedValue(toml, network, 'published-at')).toBeUndefined();
      expect(lineage.publishedAt).toBeNull();
      expect(lineage.originalId).toBeNull();
      return;
    }
    expect(pin).toBe(listed.upgradeCap);
    expect(publishedValue(toml, network, 'upgrade-capability')).toBe(listed.upgradeCap);
    expect(publishedValue(toml, network, 'published-at')).toBe(latestApprovedVersion(listed)?.packageId);
    expect(lineage.publishedAt).toBe(latestApprovedVersion(listed)?.packageId);
    expect(lineage.originalId).toBe(listed.originalId);
  });

  it('rejects a list with a gap, a repeated id, a missing translation or a wrong original id', () => {
    const gap = clone(manifest);
    gap.networks.testnet!.versions[4].version = 9;
    expect(validateManifest(gap).join('\n')).toContain('versions must run 1, 2, 3');

    const repeated = clone(manifest);
    repeated.networks.testnet!.versions[3].packageId = repeated.networks.testnet!.versions[2].packageId;
    expect(validateManifest(repeated).join('\n')).toContain('repeats an earlier version');

    const untranslated = clone(manifest);
    untranslated.networks.testnet!.versions[0].summary.fr = ' ';
    expect(validateManifest(untranslated).join('\n')).toContain('summary needs both en and fr');

    const wrongOriginal = clone(manifest);
    wrongOriginal.networks.testnet!.originalId = STRANGER;
    expect(validateManifest(wrongOriginal).join('\n')).toContain("originalId must be version 1's package id");

    const placeholder = clone(manifest);
    placeholder.networks.testnet!.upgradeCap = '0xyour_upgrade_cap';
    expect(validateManifest(placeholder).join('\n')).toContain('upgradeCap is not an object id');
  });
});

describe('ids', () => {
  it('normalizes case, prefix and length, and refuses anything that is not an id', () => {
    expect(normalizeObjectId('0xAB')).toBe('0x' + '0'.repeat(62) + 'ab');
    expect(normalizeObjectId('ab')).toBe('0x' + '0'.repeat(62) + 'ab');
    expect(normalizeObjectId(` ${latest.packageId.toUpperCase().replace('0X', '0x')} `)).toBe(latest.packageId);
    expect(normalizeObjectId('0xyour_testnet_package_id')).toBeNull();
    expect(normalizeObjectId('')).toBeNull();
    expect(normalizeObjectId(undefined)).toBeNull();
  });

  it('treats unset, non-ids and all-zero ids as placeholders', () => {
    for (const value of ['', undefined, null, '0x0', '0x' + '0'.repeat(64), '0xyour_testnet_package_id']) {
      expect(isPlaceholderId(value)).toBe(true);
    }
    expect(isPlaceholderId(latest.packageId)).toBe(false);
  });
});

describe('classifyPackageId', () => {
  it('knows the newest version, an older approved one, a stranger and no id at all', () => {
    expect(classifyPackageId(manifest, 'testnet', latest.packageId)).toMatchObject({
      status: 'latest',
      approved: { version: latest.version },
    });
    expect(classifyPackageId(manifest, 'testnet', previous.packageId)).toMatchObject({
      status: 'behind',
      approved: { version: previous.version },
      latest: { version: latest.version },
    });
    expect(classifyPackageId(manifest, 'testnet', STRANGER)).toMatchObject({ status: 'unapproved' });
    expect(classifyPackageId(manifest, 'testnet', '0x0').status).toBe('not-configured');
    expect(classifyPackageId(manifest, 'testnet', '').status).toBe('not-configured');
  });

  it('does not let a testnet id pass as a mainnet one', () => {
    expect(classifyPackageId(manifest, 'mainnet', latest.packageId).status).toBe('no-approved-contract');
  });
});

describe('the build gate (scripts/approved-contract-gate.cjs)', () => {
  const ids = [latest.packageId, previous.packageId, testnet.originalId, STRANGER, OLD_MAINNET_PACKAGE, '0x0', '', '0xyour_id', latest.packageId.toUpperCase().replace('0X', '0x')];

  it('gives the same answer as the TypeScript classifier for every id and network', () => {
    for (const network of ['testnet', 'mainnet'] as const) {
      for (const id of ids) {
        expect({ network, id, status: gate.classifyPackageId(manifest, network, id).status }).toEqual({
          network,
          id,
          status: classifyPackageId(manifest, network, id).status,
        });
      }
    }
  });

  const build = (env: Record<string, string | undefined>) =>
    gate.assertApprovedContractForBuild({ env, manifest, log: () => undefined });

  it('lets a Vercel build through on the newest version, and on an older approved one with a warning', () => {
    expect(build({ VERCEL: '1', NEXT_PUBLIC_SUI_NETWORK: 'testnet', NEXT_PUBLIC_TESTNET_PACKAGE_ID: latest.packageId })).toMatchObject({
      ok: true,
      status: 'latest',
      warning: null,
    });
    const behind = build({ VERCEL: '1', NEXT_PUBLIC_TESTNET_PACKAGE_ID: previous.packageId });
    expect(behind).toMatchObject({ ok: true, status: 'behind' });
    expect(behind.warning).toContain(`version ${latest.version} is approved`);
  });

  it('refuses a Vercel build on an id that is not on the list', () => {
    expect(() => build({ VERCEL: '1', NEXT_PUBLIC_TESTNET_PACKAGE_ID: STRANGER })).toThrow(
      /Build refused\. NEXT_PUBLIC_TESTNET_PACKAGE_ID is 0xabab.* NOT on the approved list for testnet/,
    );
  });

  it('refuses a Vercel build on mainnet while no mainnet contract is approved', () => {
    expect(() =>
      build({ VERCEL: '1', NEXT_PUBLIC_SUI_NETWORK: 'mainnet', NEXT_PUBLIC_MAINNET_PACKAGE_ID: OLD_MAINNET_PACKAGE }),
    ).toThrow(/lists no approved contract for mainnet/);
  });

  it('judges only the active network: a stale id for the other one changes nothing', () => {
    expect(
      build({
        VERCEL: '1',
        NEXT_PUBLIC_SUI_NETWORK: 'testnet',
        NEXT_PUBLIC_TESTNET_PACKAGE_ID: latest.packageId,
        NEXT_PUBLIC_MAINNET_PACKAGE_ID: OLD_MAINNET_PACKAGE,
      }),
    ).toMatchObject({ ok: true, status: 'latest' });
  });

  it('reads the legacy NEXT_PUBLIC_PACKAGE_ID the way public-env.ts does', () => {
    expect(build({ VERCEL: '1', NEXT_PUBLIC_PACKAGE_ID: latest.packageId })).toMatchObject({
      ok: true,
      status: 'latest',
      source: 'NEXT_PUBLIC_PACKAGE_ID',
    });
    expect(() => build({ VERCEL: '1', NEXT_PUBLIC_PACKAGE_ID: STRANGER })).toThrow(/Build refused/);
  });

  it('only warns off Vercel, so a developer can run a package they have just published', () => {
    const messages: string[] = [];
    const result = gate.assertApprovedContractForBuild({
      env: { NEXT_PUBLIC_TESTNET_PACKAGE_ID: STRANGER },
      manifest,
      log: (message) => messages.push(message),
    });
    expect(result).toMatchObject({ ok: false, status: 'unapproved' });
    expect(messages.join('\n')).toContain('NOT on the approved list');
  });

  it('lets CI through with its 0x0 placeholder', () => {
    expect(build({ VERCEL: '1', NEXT_PUBLIC_TESTNET_PACKAGE_ID: '0x0' })).toMatchObject({
      ok: true,
      status: 'not-configured',
    });
  });

  it('has no override variable', () => {
    const source = readFileSync(path.join(repoRoot, 'scripts/approved-contract-gate.cjs'), 'utf8');
    const envReads = [...source.matchAll(/env\.([A-Z_]+)/g)].map((match) => match[1]);
    expect([...new Set(envReads)].sort()).toEqual(['NEXT_PUBLIC_PACKAGE_ID', 'NEXT_PUBLIC_SUI_NETWORK', 'VERCEL']);
  });

  it('is wired into next.config.js before the config is built', () => {
    const config = readFileSync(path.join(repoRoot, 'next.config.js'), 'utf8');
    expect(config).toContain("require('./scripts/approved-contract-gate.cjs')");
    expect(config).toContain('assertApprovedContractForBuild({ env: process.env, manifest: approvedContracts })');
    expect(config.indexOf('assertApprovedContractForBuild({')).toBeLessThan(config.indexOf('const nextConfig'));
  });
});

// ---------------------------------------------------------------------------
// Chain state
// ---------------------------------------------------------------------------

function capState(overrides: Partial<ObjectState> & { fields?: Record<string, unknown> } = {}): ObjectState {
  return {
    exists: true,
    id: testnet.upgradeCap,
    type: '0x0000000000000000000000000000000000000000000000000000000000000002::package::UpgradeCap',
    owner: { kind: 'address', address: testnet.upgradeAuthority },
    fields: { package: latest.packageId, version: String(latest.version), policy: 0 },
    lastTxDigest: latest.digest,
    lastTxSender: testnet.upgradeAuthority,
    lastTxTimestamp: '2026-12-09T21:01:15.489Z',
    ...overrides,
  };
}

const codes = (findings: Array<{ code: string }>) => findings.map((finding) => finding.code);

describe('evaluateUpgradeCap', () => {
  it('reports nothing when the chain is at the newest approved version with the approved holder', () => {
    expect(evaluateUpgradeCap('testnet', testnet, capState())).toEqual([]);
  });

  it('calls a version the list does not name an unapproved upgrade, with the transaction that made it', () => {
    const findings = evaluateUpgradeCap(
      'testnet',
      testnet,
      capState({
        fields: { package: STRANGER, version: String(latest.version + 1), policy: 0 },
        lastTxDigest: 'HostileDigest111',
        lastTxSender: STRANGER,
      }),
    );
    expect(codes(findings)).toEqual(['UPGRADE_NOT_APPROVED']);
    expect(findings[0].severity).toBe('critical');
    expect(findings[0].message).toContain(`version ${latest.version + 1}`);
    expect(findings[0].message).toContain(STRANGER);
    expect(findings[0].message).toContain('HostileDigest111');
  });

  it('is critical when the same version number carries another package id', () => {
    const findings = evaluateUpgradeCap('testnet', testnet, capState({ fields: { package: STRANGER, version: String(latest.version), policy: 0 } }));
    expect(codes(findings)).toEqual(['PACKAGE_MISMATCH']);
    expect(hasCritical(findings)).toBe(true);
  });

  it('only warns when the list is ahead of the chain', () => {
    const findings = evaluateUpgradeCap(
      'testnet',
      testnet,
      capState({ fields: { package: previous.packageId, version: String(previous.version), policy: 0 } }),
    );
    expect(codes(findings)).toEqual(['APPROVED_LIST_AHEAD']);
    expect(hasCritical(findings)).toBe(false);
  });

  it('is critical when the upgrade key is held by anyone else, or by nobody', () => {
    expect(codes(evaluateUpgradeCap('testnet', testnet, capState({ owner: { kind: 'address', address: STRANGER } })))).toEqual(['UPGRADE_KEY_MOVED']);
    expect(codes(evaluateUpgradeCap('testnet', testnet, capState({ owner: { kind: 'shared' } })))).toEqual(['UPGRADE_KEY_MOVED']);
    expect(codes(evaluateUpgradeCap('testnet', testnet, capState({ owner: { kind: 'other', typename: 'Immutable' } })))).toEqual(['UPGRADE_KEY_MOVED']);
  });

  it('reports both when a stranger holds the key and has used it', () => {
    const findings = evaluateUpgradeCap(
      'testnet',
      testnet,
      capState({
        owner: { kind: 'address', address: STRANGER },
        fields: { package: STRANGER, version: String(latest.version + 1), policy: 0 },
      }),
    );
    expect(codes(findings)).toEqual(['UPGRADE_NOT_APPROVED', 'UPGRADE_KEY_MOVED']);
  });

  it('is critical when the key object is gone or is not an UpgradeCap', () => {
    expect(codes(evaluateUpgradeCap('testnet', testnet, { exists: false, id: testnet.upgradeCap }))).toEqual(['UPGRADE_KEY_GONE']);
    expect(codes(evaluateUpgradeCap('testnet', testnet, capState({ type: '0x2::coin::Coin<0x2::sui::SUI>' })))).toEqual(['UPGRADE_KEY_UNREADABLE']);
    expect(codes(evaluateUpgradeCap('testnet', testnet, capState({ fields: {} })))).toEqual(['UPGRADE_KEY_UNREADABLE']);
  });

  it('warns when the upgrade policy is not the listed one', () => {
    const findings = evaluateUpgradeCap('testnet', testnet, capState({ fields: { package: latest.packageId, version: String(latest.version), policy: 128 } }));
    expect(codes(findings)).toEqual(['UPGRADE_POLICY_CHANGED']);
    expect(hasCritical(findings)).toBe(false);
  });
});

describe('evaluateWatched', () => {
  const registry = testnet.watched.find((entry) => entry.check === 'field')!;
  const attestor = testnet.watched.find((entry) => entry.check === 'owner')!;
  const state = (overrides: Partial<ObjectState>): ObjectState => capState({ id: registry.id, type: 'x::m::T', ...overrides });

  it('reports nothing while the admin field and the cap holder are the approved address', () => {
    expect(evaluateWatched('testnet', registry, state({ fields: { [registry.field!]: registry.expected } }))).toEqual([]);
    expect(evaluateWatched('testnet', attestor, state({ owner: { kind: 'address', address: attestor.expected } }))).toEqual([]);
  });

  it('is critical when an admin field or a cap holder changes, or the field cannot be read', () => {
    const changed = evaluateWatched('testnet', registry, state({ fields: { [registry.field!]: STRANGER } }));
    expect(codes(changed)).toEqual(['WATCHED_CHANGED']);
    expect(changed[0].message).toContain(registry.label);
    expect(changed[0].message).toContain(STRANGER);

    expect(codes(evaluateWatched('testnet', attestor, state({ owner: { kind: 'address', address: STRANGER } })))).toEqual(['WATCHED_CHANGED']);
    expect(codes(evaluateWatched('testnet', registry, state({ fields: {} })))).toEqual(['WATCHED_CHANGED']);
  });

  it('is critical when the object is gone', () => {
    expect(codes(evaluateWatched('testnet', registry, { exists: false, id: registry.id }))).toEqual(['WATCHED_GONE']);
  });
});

describe('evaluateSite', () => {
  const SITE = 'https://example.test';

  it('says nothing when the site calls the newest approved version', () => {
    expect(evaluateSite(manifest, SITE, { network: 'testnet', packageId: latest.packageId })).toEqual([]);
  });

  it('is critical when the site calls a package that is not on the list', () => {
    const findings = evaluateSite(manifest, SITE, { network: 'testnet', packageId: STRANGER });
    expect(codes(findings)).toEqual(['SITE_UNAPPROVED_CONTRACT']);
    expect(findings[0].severity).toBe('critical');
    expect(findings[0].message).toContain(STRANGER);
  });

  it('is critical when the site runs on a network with no approved contract', () => {
    expect(codes(evaluateSite(manifest, SITE, { network: 'mainnet', packageId: OLD_MAINNET_PACKAGE }))).toEqual(['SITE_NO_APPROVED_CONTRACT']);
  });

  it('warns when the site is a version behind, or cannot be read', () => {
    const behind = evaluateSite(manifest, SITE, { network: 'testnet', packageId: previous.packageId });
    expect(codes(behind)).toEqual(['SITE_BEHIND']);
    expect(hasCritical(behind)).toBe(false);

    const unread = evaluateSite(manifest, SITE, null);
    expect(codes(unread)).toEqual(['SITE_UNREADABLE']);
    expect(hasCritical(unread)).toBe(false);
  });

  it('reads the site report out of /api/contract-status, and nothing else', () => {
    expect(parseSiteReport({ network: 'testnet', site: { packageId: latest.packageId } })).toEqual({
      network: 'testnet',
      packageId: latest.packageId,
    });
    expect(parseSiteReport({ network: 'devnet', site: { packageId: latest.packageId } })).toBeNull();
    expect(parseSiteReport({ network: 'testnet' })).toBeNull();
    expect(parseSiteReport('<html>')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Reading the chain
// ---------------------------------------------------------------------------

/** The node Sui GraphQL returned for the testnet UpgradeCap on 2026-12-19. */
const CAP_NODE = {
  address: testnet.upgradeCap,
  owner: { __typename: 'AddressOwner', address: { address: testnet.upgradeAuthority } },
  previousTransaction: {
    digest: latest.digest,
    sender: { address: testnet.upgradeAuthority },
    effects: { timestamp: '2026-12-09T21:01:15.489Z' },
  },
  asMoveObject: {
    contents: {
      type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000002::package::UpgradeCap' },
      json: { id: testnet.upgradeCap, package: latest.packageId, version: String(latest.version), policy: 0 },
    },
  },
};

type Reply = { status?: number; body?: unknown; throws?: string };

function fakeFetch(replies: Reply[] | ((id: string) => Reply)) {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    const id = (JSON.parse(init.body) as { variables: { id: string } }).variables.id;
    calls.push(id);
    const reply = typeof replies === 'function' ? replies(id) : replies[Math.min(calls.length - 1, replies.length - 1)];
    if (reply.throws) throw new Error(reply.throws);
    const status = reply.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => reply.body };
  };
  return { fetchImpl, calls };
}

const fast = { retryDelayMs: 0, sleep: async () => undefined };

describe('readObjectState', () => {
  it('parses an owned object: type, holder, fields and the last transaction', async () => {
    const { fetchImpl } = fakeFetch([{ body: { data: { object: CAP_NODE } } }]);
    const state = await readObjectState('http://graphql.test', testnet.upgradeCap, { fetchImpl, ...fast });
    expect(state).toEqual(
      capState({ fields: { id: testnet.upgradeCap, package: latest.packageId, version: String(latest.version), policy: 0 } }),
    );
    expect(evaluateUpgradeCap('testnet', testnet, state)).toEqual([]);
  });

  it('parses a shared object', () => {
    const node = { ...CAP_NODE, owner: { __typename: 'Shared' } };
    expect(parseObjectNode('0x1', node)).toMatchObject({ exists: true, owner: { kind: 'shared' } });
  });

  it('says the object does not exist only when the endpoint answered and said so', async () => {
    const { fetchImpl } = fakeFetch([{ body: { data: { object: null } } }]);
    await expect(readObjectState('http://graphql.test', testnet.upgradeCap, { fetchImpl, ...fast })).resolves.toEqual({
      exists: false,
      id: testnet.upgradeCap,
    });
  });

  it.each<[string, Reply]>([
    ['an HTTP error', { status: 503, body: {} }],
    ['a GraphQL error', { body: { errors: [{ message: 'Request timed out' }], data: null } }],
    ['a body with no data', { body: {} }],
    ['a network failure', { throws: 'fetch failed' }],
  ])('throws ChainReadError on %s, after retrying, and never reports "gone"', async (_name, reply) => {
    const { fetchImpl, calls } = fakeFetch([reply]);
    await expect(
      readObjectState('http://graphql.test', testnet.upgradeCap, { fetchImpl, attempts: 3, ...fast }),
    ).rejects.toBeInstanceOf(ChainReadError);
    expect(calls).toHaveLength(3);
  });

  it('recovers when a retry succeeds', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 502, body: {} }, { body: { data: { object: CAP_NODE } } }]);
    const state = await readObjectState('http://graphql.test', testnet.upgradeCap, { fetchImpl, ...fast });
    expect(state.exists).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('refuses to read something that is not an object id', async () => {
    const { fetchImpl, calls } = fakeFetch([{ body: {} }]);
    await expect(readObjectState('http://graphql.test', '0xyour_cap', { fetchImpl, ...fast })).rejects.toBeInstanceOf(ChainReadError);
    expect(calls).toHaveLength(0);
  });
});

describe('checkNetwork', () => {
  const nodeFor = (id: string): unknown => {
    if (id === normalizeObjectId(testnet.upgradeCap)) return CAP_NODE;
    const watched = testnet.watched.filter((entry) => normalizeObjectId(entry.id) === id);
    if (watched.length === 0) return null;
    const fields: Record<string, unknown> = { id };
    for (const entry of watched) {
      if (entry.check === 'field') fields[entry.field!] = entry.expected;
    }
    const owned = watched.find((entry) => entry.check === 'owner');
    return {
      ...CAP_NODE,
      address: id,
      owner: owned ? { __typename: 'AddressOwner', address: { address: owned.expected } } : { __typename: 'Shared' },
      asMoveObject: { contents: { type: { repr: 'x::m::T' }, json: fields } },
    };
  };

  it('reads the upgrade key and each watched object once, and finds nothing wrong on the real list', async () => {
    const { fetchImpl, calls } = fakeFetch((id) => ({ body: { data: { object: nodeFor(id) } } }));
    const result = await checkNetwork(manifest, 'testnet', 'http://graphql.test', { fetchImpl, ...fast });

    expect(result.checked).toBe(true);
    expect(result.findings).toEqual([]);
    const distinctWatched = new Set(testnet.watched.map((entry) => normalizeObjectId(entry.id)));
    expect(calls).toHaveLength(1 + distinctWatched.size);
    expect(new Set(calls).size).toBe(calls.length);
  });

  it('reports a moved admin alongside an unapproved upgrade', async () => {
    const registry = testnet.watched[0];
    const { fetchImpl } = fakeFetch((id) => {
      if (id === normalizeObjectId(testnet.upgradeCap)) {
        const hostile = clone(CAP_NODE);
        hostile.asMoveObject.contents.json.version = String(latest.version + 1);
        hostile.asMoveObject.contents.json.package = STRANGER;
        return { body: { data: { object: hostile } } };
      }
      const node = nodeFor(id) as { asMoveObject: { contents: { json: Record<string, unknown> } } };
      if (id === normalizeObjectId(registry.id)) node.asMoveObject.contents.json[registry.field!] = STRANGER;
      return { body: { data: { object: node } } };
    });
    const result = await checkNetwork(manifest, 'testnet', 'http://graphql.test', { fetchImpl, ...fast });
    expect(codes(result.findings)).toEqual(['UPGRADE_NOT_APPROVED', 'WATCHED_CHANGED']);
  });

  it('skips a network with no approved contract without reading anything', async () => {
    const { fetchImpl, calls } = fakeFetch([{ body: {} }]);
    await expect(checkNetwork(manifest, 'mainnet', 'http://graphql.test', { fetchImpl, ...fast })).resolves.toMatchObject({
      checked: false,
      findings: [],
    });
    expect(calls).toHaveLength(0);
  });

  it('throws when the chain cannot be read: the caller reports "could not check"', async () => {
    const { fetchImpl } = fakeFetch([{ status: 500, body: {} }]);
    await expect(checkNetwork(manifest, 'testnet', 'http://graphql.test', { fetchImpl, attempts: 2, ...fast })).rejects.toBeInstanceOf(ChainReadError);
  });
});

// A compile-time check that ObjectRead stays a discriminated union the
// callers can narrow on `exists`.
const _narrow = (read: ObjectRead): string => (read.exists ? read.type : read.id);
void _narrow;
