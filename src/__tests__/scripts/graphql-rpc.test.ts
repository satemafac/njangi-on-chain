/**
 * scripts/lib/graphql-rpc.ts: Sui GraphQL answers in the JSON-RPC shapes the
 * bootstrap's decisions read. The node shapes are testnet's (read 2026-12-27).
 */
import { graphqlRpcCall } from '../../../scripts/lib/graphql-rpc';
import { definingType, planComplianceConfig, planRegistry, planUpgradeCap, type ObjectResponse } from '../../../scripts/lib/registry-bootstrap';

const PKG = `0x${'a1'.repeat(32)}`;
const CONFIG = `0x${'c1'.repeat(32)}`;
const CAP = `0x${'ca'.repeat(32)}`;
const OWNER = `0x${'dd'.repeat(32)}`;
const CONFIG_TYPE = `${PKG}::njangi_compliance::ComplianceConfig`;
const TYPES = { config: CONFIG_TYPE, createdEvent: `${PKG}::njangi_compliance::ComplianceConfigCreated` };

const moveObject = (address: string, repr: string, owner: object, json: object = {}) => ({
  address,
  owner,
  previousTransaction: { digest: 'Tx' },
  asMoveObject: { contents: { type: { repr }, json } },
  asMovePackage: null,
});
const packageNode = {
  address: PKG,
  owner: { __typename: 'Immutable' },
  previousTransaction: { digest: 'PublishTx' },
  asMoveObject: null,
  asMovePackage: { typeOrigins: [{ module: 'njangi_compliance', struct: 'ComplianceConfig', definingId: PKG }] },
};
const SHARED = { __typename: 'Shared' };

interface Chain {
  objects: Record<string, unknown>;
  /** Pages of object changes for the one transaction, or null when not served. */
  changes?: unknown[][] | null;
  events?: unknown[];
  firstCheckpoint?: number;
}

function rpc(chain: Chain) {
  const fetchStub = async (_url: unknown, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, string | null> };
    let data: unknown;
    if (query.includes('object(address')) data = { object: chain.objects[variables.id as string] ?? null };
    else if (query.includes('transaction(digest')) {
      const page = Number(variables.after ?? 0);
      const pages = chain.changes;
      data = {
        transaction: pages && {
          effects: {
            objectChanges: {
              pageInfo: { hasNextPage: page + 1 < pages.length, endCursor: String(page + 1) },
              nodes: pages[page],
            },
          },
        },
      };
    } else if (query.includes('events(first')) {
      data = {
        events: { nodes: (chain.events ?? []).map((json) => ({ contents: { json } })) },
        serviceConfig: { availableRange: { first: { sequenceNumber: chain.firstCheckpoint ?? 0 } } },
      };
    } else data = { address: { objects: { nodes: [{ address: CAP }] } } };
    return { ok: true, status: 200, json: async () => ({ data }) } as Response;
  };
  return graphqlRpcCall('https://graphql.test', fetchStub as typeof fetch);
}
const change = (address: string, idCreated = true, owner: object = SHARED) => ({ address, idCreated, outputState: { owner } });

describe('graphqlRpcCall', () => {
  it('reads a package with its type origins, and a missing one as notExists', async () => {
    const call = rpc({ objects: { [PKG]: packageNode } });
    const pkg = (await call('sui_getObject', [PKG, {}])) as ObjectResponse;
    expect(definingType(pkg, 'njangi_compliance', 'ComplianceConfig')).toBe(CONFIG_TYPE);
    expect(await call('sui_getObject', [CONFIG, {}])).toEqual({ error: { code: 'notExists' } });
  });

  it('keeps a shared registry of the right type and replaces an owned one', async () => {
    const read = (owner: object) => (id: string) =>
      rpc({ objects: { [CONFIG]: moveObject(CONFIG, CONFIG_TYPE, owner) } })('sui_getObject', [id, {}]) as Promise<ObjectResponse>;
    expect(await planRegistry(CONFIG, CONFIG_TYPE, read(SHARED))).toEqual({ action: 'keep' });
    const owned = await planRegistry(CONFIG, CONFIG_TYPE, read({ __typename: 'AddressOwner', address: { address: OWNER } }));
    expect(owned.action).toBe('create');
  });

  it('records the config a fresh publish shared, even on the second page of changes', async () => {
    const call = rpc({
      objects: { [PKG]: packageNode, [CONFIG]: moveObject(CONFIG, CONFIG_TYPE, SHARED) },
      changes: [[change(CAP, true, { __typename: 'AddressOwner', address: { address: OWNER } }), change(OWNER, false)], [change(CONFIG)]],
    });
    expect(await planComplianceConfig(undefined, TYPES, call)).toMatchObject({ action: 'record', id: CONFIG });
  });

  it('creates a config only when the full event history is served', async () => {
    const chain: Chain = { objects: { [PKG]: packageNode }, changes: [[change(CAP, true, { __typename: 'Immutable' })]] };
    expect((await planComplianceConfig(undefined, TYPES, rpc(chain))).action).toBe('create');
    expect((await planComplianceConfig(undefined, TYPES, rpc({ ...chain, firstCheckpoint: 9 }))).action).toBe('stop');
  });

  it('stops when the publish transaction is not served', async () => {
    const plan = await planComplianceConfig(undefined, TYPES, rpc({ objects: { [PKG]: packageNode }, changes: null }));
    expect(plan).toMatchObject({ action: 'stop', reason: expect.stringContaining('does not serve transaction') });
  });

  it("gives planUpgradeCap the cap's holder and package", async () => {
    const node = moveObject(CAP, '0x2::package::UpgradeCap', { __typename: 'AddressOwner', address: { address: OWNER } }, { package: PKG });
    const call = rpc({ objects: { [CAP]: node } });
    const plan = await planUpgradeCap(
      { override: CAP, publishedToml: '', network: 'mainnet' },
      { owner: OWNER, packageId: PKG },
      (id) => call('sui_getObject', [id, {}]) as Promise<ObjectResponse>,
    );
    expect(plan).toEqual({ action: 'use', id: CAP });
  });

  it('throws on an HTTP error, a GraphQL error and an unknown method', async () => {
    const answer = (res: object) => graphqlRpcCall('https://graphql.test', (async () => res) as unknown as typeof fetch);
    await expect(answer({ ok: false, status: 503 })('sui_getObject', [PKG])).rejects.toThrow('http 503');
    const partial = { ok: true, status: 200, json: async () => ({ data: { object: null }, errors: [{ message: 'timeout' }] }) };
    await expect(answer(partial)('sui_getObject', [PKG])).rejects.toThrow('timeout');
    await expect(rpc({ objects: {} })('sui_dryRun', [])).rejects.toThrow('no GraphQL translation');
  });
});
