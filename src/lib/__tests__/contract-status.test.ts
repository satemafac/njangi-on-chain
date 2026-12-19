/**
 * The site's own view of its contract (src/lib/contract-status.ts), the
 * server's look at the chain for /contract (contract-chain-check.ts), and
 * the decision to ask a member to confirm (contract-ack.ts).
 *
 * Two rules these pin: a contract that is not on the approved list is never
 * shown as fine, and a chain read that fails is "could not check", never a
 * pass and never an alarm.
 */
import approvedContractsJson from '@/config/approved-contracts.json';
import {
  contractAckKey,
  decideContractPrompt,
  readContractAck,
  writeContractAck,
} from '@/lib/contract-ack';
import { getChainCheck, resetChainCheckCacheForTests } from '@/lib/contract-chain-check';
import {
  APPROVED_CONTRACTS,
  contractExplorerUrl,
  resolveSiteContractStatus,
  shortenId,
} from '@/lib/contract-status';
import {
  latestApprovedVersion,
  type ApprovedContractsManifest,
  type FetchLike,
  type NetworkManifest,
} from '../../../scripts/lib/contract-guard';

const manifest = approvedContractsJson as unknown as ApprovedContractsManifest;
const testnet = manifest.networks.testnet as NetworkManifest;
const latest = latestApprovedVersion(testnet)!;
const previous = testnet.versions[testnet.versions.length - 2];
const STRANGER = '0x' + 'ab'.repeat(32);
const MEMBER = '0x' + 'cd'.repeat(32);

describe('resolveSiteContractStatus', () => {
  it('reads the bundled list', () => {
    expect(APPROVED_CONTRACTS).toBe(approvedContractsJson);
  });

  it('is "approved" on the newest version', () => {
    const site = resolveSiteContractStatus(manifest, 'testnet', latest.packageId);
    expect(site).toMatchObject({ state: 'approved', packageId: latest.packageId });
    expect(site.current?.version).toBe(latest.version);
    expect(site.latest?.version).toBe(latest.version);
    expect(site.versions.map((entry) => entry.version)).toEqual(testnet.versions.map((_, index) => index + 1));
    expect(site.upgradeCap).toBe(testnet.upgradeCap);
    expect(site.upgradeAuthority).toBe(testnet.upgradeAuthority);
  });

  it('is "behind" on an older approved version', () => {
    const site = resolveSiteContractStatus(manifest, 'testnet', previous.packageId);
    expect(site.state).toBe('behind');
    expect(site.current?.version).toBe(previous.version);
    expect(site.latest?.version).toBe(latest.version);
  });

  it('is "unapproved" on a package that is not listed, and on a network with nothing approved', () => {
    expect(resolveSiteContractStatus(manifest, 'testnet', STRANGER)).toMatchObject({
      state: 'unapproved',
      current: null,
      packageId: STRANGER,
    });
    expect(resolveSiteContractStatus(manifest, 'mainnet', latest.packageId)).toMatchObject({
      state: 'unapproved',
      current: null,
      latest: null,
      versions: [],
    });
  });

  it('is "not-configured" with no id, a placeholder or 0x0', () => {
    for (const id of ['', undefined, null, '0x0', '0xyour_testnet_package_id']) {
      expect(resolveSiteContractStatus(manifest, 'testnet', id)).toMatchObject({ state: 'not-configured', packageId: null });
    }
  });
});

describe('explorer links', () => {
  it('point at SuiVision for the right network', () => {
    expect(contractExplorerUrl('testnet', 'package', latest.packageId)).toBe(
      `https://testnet.suivision.xyz/package/${latest.packageId}`,
    );
    expect(contractExplorerUrl('mainnet', 'txblock', 'Abc123')).toBe('https://suivision.xyz/txblock/Abc123');
    expect(shortenId(latest.packageId)).toBe(`${latest.packageId.slice(0, 10)}…${latest.packageId.slice(-8)}`);
    expect(shortenId(null)).toBe('');
  });
});

describe('decideContractPrompt', () => {
  const approved = resolveSiteContractStatus(manifest, 'testnet', latest.packageId);

  it('remembers the current version silently the first time a device sees it', () => {
    expect(decideContractPrompt({ site: approved, storedPackageId: null })).toEqual({
      kind: 'baseline',
      packageId: latest.packageId,
    });
  });

  it('asks nothing while the site still calls the version the member confirmed', () => {
    expect(decideContractPrompt({ site: approved, storedPackageId: latest.packageId })).toEqual({ kind: 'none' });
    expect(decideContractPrompt({ site: approved, storedPackageId: latest.packageId.toUpperCase().replace('0X', '0x') })).toEqual({ kind: 'none' });
  });

  it('asks the member to confirm once the site has moved to another approved version', () => {
    const prompt = decideContractPrompt({ site: approved, storedPackageId: previous.packageId });
    expect(prompt).toMatchObject({ kind: 'changed', from: { version: previous.version }, to: { version: latest.version } });
  });

  it('asks again after a rollback, naming the version the site is on now', () => {
    const rolledBack = resolveSiteContractStatus(manifest, 'testnet', previous.packageId);
    expect(decideContractPrompt({ site: rolledBack, storedPackageId: latest.packageId })).toMatchObject({
      kind: 'changed',
      to: { version: previous.version },
    });
  });

  it('still asks when the stored id is one the list does not know', () => {
    expect(decideContractPrompt({ site: approved, storedPackageId: STRANGER })).toMatchObject({
      kind: 'changed',
      from: null,
      to: { version: latest.version },
    });
  });

  it('stops, whatever was stored, when the site is set to a contract that is not approved', () => {
    const unapproved = resolveSiteContractStatus(manifest, 'testnet', STRANGER);
    expect(decideContractPrompt({ site: unapproved, storedPackageId: null })).toEqual({ kind: 'stop' });
    expect(decideContractPrompt({ site: unapproved, storedPackageId: STRANGER })).toEqual({ kind: 'stop' });
  });

  it('stays out of the way on a build with no contract set', () => {
    const unset = resolveSiteContractStatus(manifest, 'testnet', '0x0');
    expect(decideContractPrompt({ site: unset, storedPackageId: null })).toEqual({ kind: 'none' });
  });
});

describe('the stored confirmation', () => {
  it('is kept per network and per address', () => {
    expect(contractAckKey('testnet', ` ${MEMBER.toUpperCase().replace('0X', '0x')} `)).toBe(
      `njangi.contract.ack.v1:testnet:${MEMBER}`,
    );
    expect(contractAckKey('mainnet', MEMBER)).not.toBe(contractAckKey('testnet', MEMBER));
  });

  it('round-trips through storage and survives storage that throws', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
    const key = contractAckKey('testnet', MEMBER);
    expect(readContractAck(storage, key)).toBeNull();
    expect(writeContractAck(storage, key, latest.packageId)).toBe(true);
    expect(readContractAck(storage, key)).toBe(latest.packageId);

    const broken = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(readContractAck(broken, key)).toBeNull();
    expect(writeContractAck(broken, key, latest.packageId)).toBe(false);
    expect(readContractAck(null, key)).toBeNull();
    expect(writeContractAck(undefined, key, latest.packageId)).toBe(false);
  });
});

describe('getChainCheck', () => {
  const capNode = (overrides: { version?: number; pkg?: string; holder?: string } = {}) => ({
    address: testnet.upgradeCap,
    owner: { __typename: 'AddressOwner', address: { address: overrides.holder ?? testnet.upgradeAuthority } },
    previousTransaction: { digest: latest.digest, sender: { address: testnet.upgradeAuthority }, effects: { timestamp: '2026-12-09T21:01:15.489Z' } },
    asMoveObject: {
      contents: {
        type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000002::package::UpgradeCap' },
        json: { package: overrides.pkg ?? latest.packageId, version: String(overrides.version ?? latest.version), policy: 0 },
      },
    },
  });

  function reader(reply: () => { status?: number; body: unknown }) {
    let calls = 0;
    const fetchImpl: FetchLike = async () => {
      calls += 1;
      const { status = 200, body } = reply();
      return { ok: status === 200, status, json: async () => body };
    };
    return { readOptions: { fetchImpl, retryDelayMs: 0, sleep: async () => undefined }, calls: () => calls };
  }

  beforeEach(() => resetChainCheckCacheForTests());

  it('is "match" when the chain is at the newest approved version with the approved holder', async () => {
    const { readOptions } = reader(() => ({ body: { data: { object: capNode() } } }));
    await expect(getChainCheck('testnet', { manifest, graphqlUrl: 'http://graphql.test', readOptions })).resolves.toMatchObject({
      status: 'match',
      version: latest.version,
      packageId: latest.packageId,
      holder: testnet.upgradeAuthority,
    });
  });

  it('is "mismatch" on a version the list does not name, or a key held by someone else', async () => {
    const upgraded = reader(() => ({ body: { data: { object: capNode({ version: latest.version + 1, pkg: STRANGER }) } } }));
    await expect(
      getChainCheck('testnet', { manifest, graphqlUrl: 'http://graphql.test', readOptions: upgraded.readOptions }),
    ).resolves.toMatchObject({ status: 'mismatch', version: latest.version + 1, packageId: STRANGER });

    resetChainCheckCacheForTests();
    const moved = reader(() => ({ body: { data: { object: capNode({ holder: STRANGER }) } } }));
    await expect(
      getChainCheck('testnet', { manifest, graphqlUrl: 'http://graphql.test', readOptions: moved.readOptions }),
    ).resolves.toMatchObject({ status: 'mismatch', holder: STRANGER });
  });

  it('is "unavailable", not a pass and not an alarm, when the chain cannot be read', async () => {
    const { readOptions } = reader(() => ({ status: 503, body: {} }));
    await expect(getChainCheck('testnet', { manifest, graphqlUrl: 'http://graphql.test', readOptions })).resolves.toMatchObject({
      status: 'unavailable',
      version: null,
      packageId: null,
    });
  });

  it('is "unavailable" on a network with no approved contract, without reading anything', async () => {
    const { readOptions, calls } = reader(() => ({ body: {} }));
    await expect(getChainCheck('mainnet', { manifest, graphqlUrl: 'http://graphql.test', readOptions })).resolves.toMatchObject({
      status: 'unavailable',
    });
    expect(calls()).toBe(0);
  });

  it('caches a match for a minute and anything else for ten seconds', async () => {
    let clock = 1_000_000;
    const now = () => clock;
    const ok = reader(() => ({ body: { data: { object: capNode() } } }));
    const deps = { manifest, graphqlUrl: 'http://graphql.test', readOptions: ok.readOptions, now };
    await getChainCheck('testnet', deps);
    clock += 59_000;
    await getChainCheck('testnet', deps);
    expect(ok.calls()).toBe(1);
    clock += 2_000;
    await getChainCheck('testnet', deps);
    expect(ok.calls()).toBe(2);

    resetChainCheckCacheForTests();
    const down = reader(() => ({ status: 500, body: {} }));
    const downDeps = { ...deps, readOptions: { ...down.readOptions, attempts: 1 } };
    await getChainCheck('testnet', downDeps);
    clock += 9_000;
    await getChainCheck('testnet', downDeps);
    expect(down.calls()).toBe(1);
    clock += 2_000;
    await getChainCheck('testnet', downDeps);
    expect(down.calls()).toBe(2);
  });
});
