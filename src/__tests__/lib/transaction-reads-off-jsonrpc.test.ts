/**
 * NJA-3974 (Sui reads 3a): getTransactionBlock and queryTransactionBlocks off
 * the retired JSON-RPC.
 *
 * Neither was in the shared read table (reading-sui-client.ts
 * readingSuiClientMethods), so the reading client, the pooled client the
 * table is installed on, and withSuiRpcFailover's callback client sent both to
 * JSON-RPC, whose last testnet host answers 502. After sign-in the dashboard's
 * circle scan and getUserPackageIds waited on them: no circles for 30-55 s,
 * then a false "Failed to load recent circles" banner.
 *
 * Now:
 *   - getTransactionBlock reads through @mysten/sui 2.x core.getTransaction
 *     (gRPC, then GraphQL), in JSON-RPC's SuiTransactionBlockResponse shape;
 *   - queryTransactionBlocks reads Sui GraphQL `transactions`, newest first
 *     with last/before as the live service pages, with events converted by
 *     their Move layouts and long nested lists read to their end;
 *   - an unserved filter or option, and a read that fails, throw.
 *
 * The 2.x SDK and fetch are stubs, shaped as testnet answers (checked
 * 2026-12-05). Nothing here reaches the network.
 */

const mockGrpcCore = { getTransaction: jest.fn() };
const mockGraphqlCore = { getTransaction: jest.fn() };
jest.mock('@mysten/sui-v2/grpc', () => ({ SuiGrpcClient: jest.fn(() => ({ core: mockGrpcCore })) }), { virtual: true });
jest.mock('@mysten/sui-v2/graphql', () => ({ SuiGraphQLClient: jest.fn(() => ({ core: mockGraphqlCore })) }), { virtual: true });
jest.mock('@mysten/sui-v2/transactions', () => ({ Transaction: class {} }), { virtual: true });

const mockCurrentPackageId = `0x${'5f'.repeat(32)}`;
jest.mock('@/services/network-config', () => ({
  getCurrentNetwork: () => 'testnet',
  getCurrentPackageId: () => mockCurrentPackageId,
  getCurrentRpcUrl: () => 'https://primary.rpc.invalid',
  getCurrentGraphqlUrl: () => 'https://graphql.test.invalid/graphql',
  getGraphqlUrlForNetwork: () => 'https://graphql.test.invalid/graphql',
  getNetworkConfig: () => ({ rpcUrl: 'https://primary.rpc.invalid', graphqlUrl: 'https://graphql.test.invalid/graphql', packageId: mockCurrentPackageId }),
}));
jest.mock('@/services/sui-rpc-failover', () => ({
  getPooledSuiClient: jest.fn(),
  withSuiRpcFailover: jest.fn(),
  isRetriableSuiRpcError: jest.fn(() => false),
  isJsonRpcWithdrawnError: jest.fn(() => false),
}));

import type { SuiClient } from '@mysten/sui/client';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { clearReadingSuiClients, getReadingSuiClient, installReadingSuiClientMethods } from '@/lib/reading-sui-client';
import { attachV2ReadSource, type V2ReadSource } from '@/lib/v2-read-source';
import { getUserPackageIds } from '@/services/circle-service';

const USER = `0x${'a1'.repeat(32)}`;
const CIRCLE = `0x${'c1'.repeat(32)}`;
const ORIGINAL = '0x89cddf4dfe654e7c7b16333096d9e750cf04bb96f7de934403a512d460594f02';
/** A package this user created a circle with, known only from their transactions. */
const OTHER_PKG = `0x${'7d'.repeat(32)}`;
const SUI_LONG = `0x${'0'.repeat(63)}2::sui::SUI`;
const DIGEST = 'DIGEST123';

// ---------------------------------------------------------------------------
// JSON-RPC refuses, as testnet's last host does
// ---------------------------------------------------------------------------

const refused = async () => {
  throw new Error('Unexpected status code: 502');
};

/** The pooled client as getPooledSuiClient makes it: a 2.x source attached, its own transaction methods JSON-RPC. */
function pooledClient() {
  const jsonRpc = { getTransactionBlock: jest.fn(refused), queryTransactionBlocks: jest.fn(refused) };
  const pooled = attachV2ReadSource({ ...jsonRpc }, { network: 'testnet' } as unknown as V2ReadSource);
  installReadingSuiClientMethods(pooled, 'testnet');
  return { pooled: pooled as unknown as SuiClient, jsonRpc };
}

// ---------------------------------------------------------------------------
// getTransactionBlock: the 2.x read
// ---------------------------------------------------------------------------

const v2Transaction = (eventCount = 1) => ({
  $kind: 'Transaction',
  Transaction: {
    digest: DIGEST,
    status: { success: true, error: null },
    timestampMs: 1_765_000_000_000,
    checkpoint: '100',
    effects: {
      status: { success: true, error: null },
      transactionDigest: DIGEST,
      gasUsed: { computationCost: '1000000', storageCost: '2000000', storageRebate: '500000', nonRefundableStorageFee: '0' },
      changedObjects: [
        {
          objectId: CIRCLE,
          idOperation: 'Created',
          inputVersion: null,
          inputDigest: null,
          outputVersion: '5',
          outputDigest: 'D5',
          outputState: 'ObjectWrite',
          outputOwner: { $kind: 'Shared', Shared: { initialSharedVersion: '5' } },
        },
      ],
    },
    objectTypes: { [CIRCLE]: `${ORIGINAL}::njangi_circles::Circle` },
    events: Array.from({ length: eventCount }, () => ({
      packageId: ORIGINAL,
      module: 'njangi_circles',
      sender: USER,
      eventType: `${ORIGINAL}::njangi_circles::CircleCreated`,
      json: { circle_id: CIRCLE, admin: USER },
    })),
    balanceChanges: [{ coinType: SUI_LONG, address: USER, amount: '-2500000' }],
    transaction: {
      sender: USER,
      commands: [
        { $kind: 'MoveCall', MoveCall: { package: ORIGINAL, module: 'njangi_circles', function: 'create_circle', typeArguments: [] } },
        { $kind: 'TransferObjects', TransferObjects: {} },
      ],
      inputs: [{ Pure: { bytes: 'AQ==' } }],
    },
  },
});

const ALL = { showInput: true, showEffects: true, showEvents: true, showObjectChanges: true, showBalanceChanges: true };

/** What these tests read of an answer beyond toMatchObject: its transaction data. */
type Answer = Record<string, unknown> & { transaction: { data: { transaction: Record<string, unknown> } } };

// ---------------------------------------------------------------------------
// queryTransactionBlocks: Sui GraphQL `transactions`, as testnet answers
// ---------------------------------------------------------------------------

const CIRCLE_CREATED_LAYOUT = {
  struct: {
    type: `${ORIGINAL}::njangi_circles::CircleCreated`,
    fields: [
      { name: 'circle_id', layout: 'address' },
      { name: 'admin', layout: 'address' },
      { name: 'max_members', layout: 'u64' },
    ],
  },
};

const eventNode = (seq: number, pkg = ORIGINAL) => ({
  sequenceNumber: seq,
  timestamp: '2026-12-05T10:00:00.000Z',
  sender: { address: USER },
  transactionModule: { name: 'njangi_circles', package: { address: mockCurrentPackageId } },
  contents: {
    type: { repr: `${pkg}::njangi_circles::CircleCreated`, layout: { ...CIRCLE_CREATED_LAYOUT, struct: { ...CIRCLE_CREATED_LAYOUT.struct, type: `${pkg}::njangi_circles::CircleCreated` } } },
    json: { circle_id: CIRCLE, admin: USER, max_members: '5' },
    bcs: 'AAAA',
  },
});
const connection = (nodes: unknown[], hasNextPage = false, endCursor: string | null = null) => ({
  pageInfo: { hasNextPage, endCursor },
  nodes,
});
/** One transaction node, with every part the selection may ask for. */
const txNode = (digest: string, minute: number, events: unknown = connection([eventNode(0)])) => ({
  digest,
  sender: { address: USER },
  effects: {
    status: 'SUCCESS',
    timestamp: `2026-12-05T10:${String(minute).padStart(2, '0')}:00.000Z`,
    checkpoint: { sequenceNumber: 100 + minute },
    executionError: null,
    gasEffects: { gasSummary: { computationCost: 1000000, storageCost: 2000000, storageRebate: 500000, nonRefundableStorageFee: 0 } },
    events,
    objectChanges: connection([
      {
        address: CIRCLE,
        idCreated: true,
        idDeleted: false,
        inputState: null,
        outputState: {
          version: 5,
          digest: 'D5',
          asMovePackage: null,
          owner: { __typename: 'Shared', initialSharedVersion: 5 },
          asMoveObject: { contents: { type: { repr: `${ORIGINAL}::njangi_circles::Circle` } } },
        },
      },
    ]),
    balanceChanges: connection([{ owner: { address: USER }, coinType: { repr: SUI_LONG }, amount: '-2500000' }]),
  },
  kind: {
    __typename: 'ProgrammableTransaction',
    commands: connection([
      { __typename: 'MoveCallCommand', function: { name: 'create_circle', module: { name: 'njangi_circles', package: { address: ORIGINAL } } } },
      { __typename: 'TransferObjectsCommand' },
    ]),
  },
});

/** What testnet's GraphQL answers for `last: n` of this user's transactions: oldest first within the page. */
const NEWEST_PAGE = {
  transactions: {
    pageInfo: { hasNextPage: false, hasPreviousPage: true, startCursor: 'cursor-older', endCursor: 'cursor-newest' },
    nodes: [txNode('TX-2', 2), txNode('TX-3', 3)],
  },
};
const OLDEST_PAGE = {
  transactions: {
    pageInfo: { hasNextPage: true, hasPreviousPage: false, startCursor: 'cursor-oldest', endCursor: 'cursor-older-end' },
    nodes: [txNode('TX-1', 1)],
  },
};

const graphqlRequests: Array<{ query: string; variables: Record<string, unknown> }> = [];
let answerGraphql: (query: string, variables: Record<string, unknown>) => unknown;

const fetchStub = jest.fn(async (_url: unknown, init?: { body?: unknown }): Promise<unknown> => {
  const body = JSON.parse(String(init?.body ?? '{}')) as { query: string; variables: Record<string, unknown> };
  graphqlRequests.push(body);
  return { ok: true, status: 200, json: async () => ({ data: answerGraphql(body.query, body.variables) }) };
});
const realFetch = globalThis.fetch;

const SCAN = { filter: { FromAddress: USER }, limit: 1000, order: 'descending' as const, options: { showEvents: true } };

beforeEach(() => {
  clearReadingSuiClients();
  graphqlRequests.length = 0;
  mockGrpcCore.getTransaction.mockReset().mockResolvedValue(v2Transaction());
  mockGraphqlCore.getTransaction.mockReset().mockResolvedValue(v2Transaction());
  answerGraphql = (_query, variables) => (variables.cursor === 'cursor-older' ? OLDEST_PAGE : NEWEST_PAGE);
  fetchStub.mockClear();
  globalThis.fetch = fetchStub as unknown as typeof fetch;
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = realFetch;
});

describe('getTransactionBlock reads off JSON-RPC (2.x core.getTransaction)', () => {
  it('answers in the JSON-RPC shape, with only the parts asked for, without asking JSON-RPC', async () => {
    const { pooled, jsonRpc } = pooledClient();
    (getPooledSuiClient as jest.Mock).mockReturnValue(pooled);

    const tx = (await getReadingSuiClient('testnet').getTransactionBlock({ digest: DIGEST, options: ALL })) as unknown as Answer;

    expect(tx).toMatchObject({
      digest: DIGEST,
      timestampMs: '1765000000000',
      checkpoint: '100',
      effects: { status: { status: 'success' }, gasUsed: { computationCost: '1000000', storageRebate: '500000' } },
      events: [{ id: { txDigest: DIGEST, eventSeq: '0' }, type: `${ORIGINAL}::njangi_circles::CircleCreated`, parsedJson: { circle_id: CIRCLE } }],
      objectChanges: [
        {
          type: 'created',
          sender: USER,
          owner: { Shared: { initial_shared_version: '5' } },
          objectType: `${ORIGINAL}::njangi_circles::Circle`,
          objectId: CIRCLE,
          version: '5',
          digest: 'D5',
        },
      ],
      balanceChanges: [{ owner: { AddressOwner: USER }, coinType: '0x2::sui::SUI', amount: '-2500000' }],
      transaction: {
        data: {
          sender: USER,
          transaction: {
            kind: 'ProgrammableTransaction',
            transactions: [
              { MoveCall: { package: ORIGINAL, module: 'njangi_circles', function: 'create_circle', type_arguments: [] } },
              { TransferObjects: null },
            ],
          },
        },
      },
    });
    // Never the inputs: a pure value cannot be read without its type, so readers fall back.
    expect(tx.transaction.data.transaction).not.toHaveProperty('inputs');
    expect(mockGrpcCore.getTransaction).toHaveBeenCalledWith({
      digest: DIGEST,
      include: { effects: true, objectTypes: true, events: true, balanceChanges: true, transaction: true },
    });
    expect(jsonRpc.getTransactionBlock).not.toHaveBeenCalled();

    const onlyEvents = await getReadingSuiClient('testnet').getTransactionBlock({ digest: DIGEST, options: { showEvents: true } });
    expect(Object.keys(onlyEvents).sort()).toEqual(['checkpoint', 'digest', 'events', 'timestampMs']);
  });

  it('asks GraphQL when gRPC no longer has the transaction (fullnodes keep no history)', async () => {
    mockGrpcCore.getTransaction.mockRejectedValue(new Error('Transaction DIGEST123 not found'));
    const { pooled } = pooledClient();

    await expect(pooled.getTransactionBlock({ digest: DIGEST, options: { showEffects: true } })).resolves.toMatchObject({
      digest: DIGEST,
      effects: { status: { status: 'success' } },
    });
    expect(mockGraphqlCore.getTransaction).toHaveBeenCalledTimes(1);
  });

  it('a read that fails, a GraphQL event list that may be cut at 50, and a raw option all throw', async () => {
    const { pooled } = pooledClient();

    mockGrpcCore.getTransaction.mockRejectedValue(new Error('Transaction DIGEST123 not found'));
    mockGraphqlCore.getTransaction.mockRejectedValue(new Error('graphql: service unavailable'));
    await expect(pooled.getTransactionBlock({ digest: DIGEST, options: { showEffects: true } })).rejects.toThrow(/unavailable/);

    mockGraphqlCore.getTransaction.mockResolvedValue(v2Transaction(50));
    await expect(pooled.getTransactionBlock({ digest: DIGEST, options: { showEvents: true } })).rejects.toThrow(/at most 50 events/);

    await expect(pooled.getTransactionBlock({ digest: DIGEST, options: { showRawInput: true } })).rejects.toThrow(/showRawInput/);
  });
});

describe('queryTransactionBlocks reads off JSON-RPC (Sui GraphQL `transactions`)', () => {
  it('pages newest first by cursor for { FromAddress }, at most 50 a page, without asking JSON-RPC', async () => {
    const { pooled, jsonRpc } = pooledClient();
    (getPooledSuiClient as jest.Mock).mockReturnValue(pooled);
    const client = getReadingSuiClient('testnet');

    const first = await client.queryTransactionBlocks(SCAN);
    expect(first.data.map((tx) => tx.digest)).toEqual(['TX-3', 'TX-2']);
    expect(first).toMatchObject({ hasNextPage: true, nextCursor: 'cursor-older' });
    expect(graphqlRequests[0].query).toMatch(/transactions\(filter: \$filter, last: \$size, before: \$cursor\)/);
    expect(graphqlRequests[0].variables).toEqual({ filter: { sentAddress: USER }, size: 50, cursor: null });

    const second = await client.queryTransactionBlocks({ ...SCAN, cursor: first.nextCursor });
    expect(second.data.map((tx) => tx.digest)).toEqual(['TX-1']);
    expect(second).toMatchObject({ hasNextPage: false, nextCursor: 'cursor-oldest' });
    expect(graphqlRequests[1].variables).toEqual({ filter: { sentAddress: USER }, size: 50, cursor: 'cursor-older' });
    expect(jsonRpc.queryTransactionBlocks).not.toHaveBeenCalled();
  });

  it('gives each transaction the parts asked for, in the JSON-RPC shape: events by their Move layout', async () => {
    const { pooled } = pooledClient();

    const page = await pooled.queryTransactionBlocks({ ...SCAN, options: ALL });
    const tx = page.data[0] as unknown as Answer;

    expect(tx).toMatchObject({
      digest: 'TX-3',
      timestampMs: String(Date.parse('2026-12-05T10:03:00.000Z')),
      checkpoint: '103',
      effects: {
        status: { status: 'success' },
        gasUsed: { computationCost: '1000000', storageCost: '2000000', storageRebate: '500000', nonRefundableStorageFee: '0' },
      },
      events: [
        {
          id: { txDigest: 'TX-3', eventSeq: '0' },
          sender: USER,
          type: `${ORIGINAL}::njangi_circles::CircleCreated`,
          parsedJson: { circle_id: CIRCLE, admin: USER, max_members: '5' },
        },
      ],
      objectChanges: [
        {
          type: 'created',
          sender: USER,
          owner: { Shared: { initial_shared_version: '5' } },
          objectType: `${ORIGINAL}::njangi_circles::Circle`,
          objectId: CIRCLE,
          version: '5',
        },
      ],
      balanceChanges: [{ owner: { AddressOwner: USER }, coinType: '0x2::sui::SUI', amount: '-2500000' }],
      transaction: {
        data: {
          sender: USER,
          transaction: {
            kind: 'ProgrammableTransaction',
            transactions: [{ MoveCall: { package: ORIGINAL, module: 'njangi_circles', function: 'create_circle' } }, { TransferObjects: null }],
          },
        },
      },
    });
    expect(tx.transaction.data.transaction).not.toHaveProperty('inputs');
  });

  it('reads a transaction\'s events past GraphQL\'s first page to their end', async () => {
    answerGraphql = (query) => {
      if (query.includes('transaction(digest: $digest)')) {
        return { transaction: { effects: { events: connection([eventNode(50)], false, null) } } };
      }
      return {
        transactions: {
          pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: 's', endCursor: 'e' },
          nodes: [txNode('TX-BIG', 5, connection([eventNode(0)], true, 'events-page-1'))],
        },
      };
    };
    const { pooled } = pooledClient();

    const page = await pooled.queryTransactionBlocks(SCAN);

    expect((page.data[0].events ?? []).map((event) => event.id.eventSeq)).toEqual(['0', '50']);
    expect(graphqlRequests[1].variables).toEqual({ digest: 'TX-BIG', after: 'events-page-1' });
  });

  it('an unserved filter or option, and a page GraphQL cannot answer, throw: never an empty page', async () => {
    const { pooled } = pooledClient();

    await expect(pooled.queryTransactionBlocks({ ...SCAN, filter: { ToAddress: USER } })).rejects.toThrow(/not served off JSON-RPC/);
    await expect(pooled.queryTransactionBlocks({ ...SCAN, options: { showRawEffects: true } })).rejects.toThrow(/showRawEffects/);
    expect(fetchStub).not.toHaveBeenCalled();

    answerGraphql = () => {
      throw new Error('unused');
    };
    fetchStub.mockImplementationOnce(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    await expect(pooled.queryTransactionBlocks(SCAN)).rejects.toThrow(/503/);

    fetchStub.mockImplementationOnce(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { transactions: { pageInfo: { hasPreviousPage: true, startCursor: null }, nodes: [] } } }),
    }));
    await expect(pooled.queryTransactionBlocks(SCAN)).rejects.toThrow(/cursor/);
  });
});

describe('getUserPackageIds reads the user\'s transactions off JSON-RPC', () => {
  it('finds a package the user created a circle with, known only from their transactions', async () => {
    answerGraphql = () => ({
      transactions: {
        pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: 's', endCursor: 'e' },
        nodes: [txNode('TX-OLD-PACKAGE', 1, connection([eventNode(0, OTHER_PKG)]))],
      },
    });
    const { pooled, jsonRpc } = pooledClient();
    (getPooledSuiClient as jest.Mock).mockReturnValue(pooled);

    const ids = await getUserPackageIds(USER);

    expect(ids).toContain(OTHER_PKG);
    expect(jsonRpc.queryTransactionBlocks).not.toHaveBeenCalled();
    expect(graphqlRequests[0].variables).toMatchObject({ filter: { sentAddress: USER } });
  });
});
