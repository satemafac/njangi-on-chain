/**
 * The client withSuiRpcFailover hands its callback reads through the 2.x layer
 * (Sui gRPC, then GraphQL) when the network's pooled client carries a 2.x read
 * source, exactly as the pooled client does since NJA-3969. A method that layer
 * does not cover still goes to JSON-RPC and fails loudly, and without a source
 * the callback gets the endpoint's JSON-RPC client as before.
 *
 * The case that blocked the "mom test": a circle that has been activated
 * (current_cycle 1) but whose first round was never opened has no
 * escrow_history yet, so findCurrentCycleEscrow asks the CycleEscrowOpened
 * event scan, which runs inside withSuiRpcFailover. Over JSON-RPC that scan
 * failed on every endpoint, the round panel showed a load error, and since
 * #186 a load error disables "Open this round": the circle could never open
 * its first round.
 *
 * JSON-RPC is stubbed at fetch to answer as testnet's last JSON-RPC host does
 * today (blockvision, 2026-12-05): HTTP 502 with no body. The 2.x read source
 * is a stub. Nothing here reaches the network.
 */

jest.mock('@/services/network-config', () => {
  const actual = jest.requireActual('@/services/network-config');
  // Two configured hosts, plus the shared testnet fallback (blockvision): three candidates.
  const rpc: Record<string, { rpcUrl: string; rpcAltUrl: string }> = {
    testnet: { rpcUrl: 'https://rpc-a.example', rpcAltUrl: 'https://rpc-b.example' },
    mainnet: { rpcUrl: 'https://rpc-main.example', rpcAltUrl: 'https://rpc-main.example' },
  };
  return {
    ...actual,
    getCurrentNetwork: () => 'testnet',
    getNetworkConfig: (network: 'testnet' | 'mainnet') => {
      let base: Record<string, unknown> = {};
      try {
        base = actual.getNetworkConfig(network);
      } catch {
        // Only the RPC URLs matter here.
      }
      return { ...base, ...rpc[network] };
    },
  };
});

// The pooled client gets the test's stub source in place of the real (lazy) one.
jest.mock('@/lib/v2-read-source', () => ({
  ...jest.requireActual('@/lib/v2-read-source'),
  lazyV2ReadSource: jest.fn(),
}));

// The 2.x client itself must not be reached: every read here goes through the stub source.
jest.mock('@/lib/v2-sui-client', () => {
  const unreachable = (name: string) =>
    jest.fn(async () => {
      throw new Error(`test: ${name} must not be reached`);
    });
  return {
    v2ListOwnedObjects: unreachable('v2ListOwnedObjects'),
    v2GetObjects: unreachable('v2GetObjects'),
    v2ListDynamicFields: unreachable('v2ListDynamicFields'),
    v2Reads: unreachable('v2Reads'),
    v2TxTransports: unreachable('v2TxTransports'),
  };
});

import type { SuiEvent } from '@mysten/sui/client';
import { clearSuiRpcClientPool, withSuiRpcFailover } from '@/services/sui-rpc-failover';
import { clearReadingSuiClients } from '@/lib/reading-sui-client';
import { clearSuiReadCache } from '@/lib/sui-read';
import { eventTypePackageIdFor, findCurrentCycleEscrow } from '@/lib/cycle-escrow-discovery';
import { lazyV2ReadSource, type V2ObjectResult, type V2ReadSource } from '@/lib/v2-read-source';
import type { MoveLayout } from '@/lib/move-json-rpc';
import type { GraphqlEventRecord } from '@/lib/sui-graphql-reads';

// ---------------------------------------------------------------------------
// JSON-RPC, stubbed at fetch
// ---------------------------------------------------------------------------

type Answer = { status: number; body: string };
/** testnet's last JSON-RPC host today: HTTP 502, no JSON body. */
const BAD_GATEWAY: Answer = { status: 502, body: 'error code: 502' };

/** How each JSON-RPC request is answered. Default: as testnet answers today. */
let answerFor: (method: string, id: unknown) => Answer;
/** Every JSON-RPC method asked, in order. */
const asked: string[] = [];

async function fetchStub(_input: unknown, init?: { body?: unknown }): Promise<Response> {
  let request: { method?: unknown; id?: unknown } = {};
  try {
    request = JSON.parse(String(init?.body ?? '{}'));
  } catch {
    // Not JSON-RPC: answered like any other request.
  }
  const method = String(request.method);
  asked.push(method);
  const { status, body } = answerFor(method, request.id ?? null);
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

// ---------------------------------------------------------------------------
// The 2.x read source, stubbed
// ---------------------------------------------------------------------------

const PKG = `0x${'5a'.repeat(32)}`;
const SYS2 = `0x${'0'.repeat(63)}2`;
const CIRCLE = `0x${'c1'.repeat(32)}`;
const OTHER_CIRCLE = `0x${'c2'.repeat(32)}`;
const ADMIN = `0x${'ad'.repeat(32)}`;

const CIRCLE_TYPE = `${PKG}::njangi_circles::Circle`;
const EVENT_TYPE = `${PKG}::njangi_circles::MemberJoined`;
/** CycleEscrowOpened as the lineage's original package defines it (the scan's query). */
const ESCROW_OPENED = `${eventTypePackageIdFor('testnet')}::njangi_cycle_escrow::CycleEscrowOpened`;

const UID: MoveLayout = {
  struct: {
    type: `${SYS2}::object::UID`,
    fields: [{ name: 'id', layout: { struct: { type: `${SYS2}::object::ID`, fields: [{ name: 'bytes', layout: 'address' }] } } }],
  },
};
const LAYOUTS: Record<string, MoveLayout> = {
  [CIRCLE_TYPE]: {
    struct: {
      type: CIRCLE_TYPE,
      fields: [
        { name: 'id', layout: UID },
        { name: 'admin', layout: 'address' },
        { name: 'current_cycle', layout: 'u64' },
        { name: 'is_active', layout: 'bool' },
      ],
    },
  },
  [EVENT_TYPE]: {
    struct: {
      type: EVENT_TYPE,
      fields: [
        { name: 'circle_id', layout: 'address' },
        { name: 'member', layout: 'address' },
      ],
    },
  },
  [ESCROW_OPENED]: {
    struct: {
      type: ESCROW_OPENED,
      fields: [
        { name: 'circle_id', layout: 'address' },
        { name: 'escrow_id', layout: 'address' },
        { name: 'cycle_no', layout: 'u64' },
      ],
    },
  },
};

/** A circle that has been activated (current_cycle 1) and has never had a round opened: no escrow_history. */
const STARTED_NEVER_OPENED: V2ObjectResult = {
  kind: 'found',
  object: {
    objectId: CIRCLE,
    version: '9',
    digest: 'D1',
    type: CIRCLE_TYPE,
    owner: { $kind: 'Shared', Shared: { initialSharedVersion: '3' } },
    json: { id: CIRCLE, admin: ADMIN, current_cycle: '1', is_active: true },
  },
};

const record = (n: number, type: string, json: Record<string, unknown>): GraphqlEventRecord => ({
  txDigest: `T${n}`,
  eventSeq: '0',
  timestampMs: String(1_000 * n),
  sender: ADMIN,
  packageId: PKG,
  transactionModule: 'njangi_circles',
  type,
  json,
  bcs: null,
});
/** The JSON-RPC-style id the crons store as their cursor. */
const idOf = (n: number) => ({ txDigest: `T${n}`, eventSeq: '0' });

let source: V2ReadSource & {
  getObjects: jest.Mock;
  listDynamicFields: jest.Mock;
  readAllEvents: jest.Mock;
  typeLayout: jest.Mock;
};

beforeEach(() => {
  clearSuiRpcClientPool();
  clearReadingSuiClients();
  clearSuiReadCache();
  asked.length = 0;
  answerFor = () => BAD_GATEWAY;
  jest.spyOn(globalThis, 'fetch').mockImplementation(fetchStub as unknown as typeof fetch);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);

  source = {
    network: 'testnet',
    // Only the circle exists; every derived dynamic-field id (escrow_history) is gone.
    getObjects: jest.fn(async (ids: string[]) =>
      ids.map((id): V2ObjectResult => (id === CIRCLE ? STARTED_NEVER_OPENED : { kind: 'gone' })),
    ),
    listDynamicFields: jest.fn(async () => []),
    readAllEvents: jest.fn(async ({ type }: { type?: string }) => {
      if (type === ESCROW_OPENED) {
        // Other circles' rounds only: this circle has never opened one.
        return [
          record(1, ESCROW_OPENED, { circle_id: OTHER_CIRCLE, escrow_id: `0x${'e1'.repeat(32)}`, cycle_no: '1' }),
          record(2, ESCROW_OPENED, { circle_id: OTHER_CIRCLE, escrow_id: `0x${'e2'.repeat(32)}`, cycle_no: '2' }),
        ];
      }
      // Five MemberJoined events, oldest first, as the source returns them.
      return [1, 2, 3, 4, 5].map((n) => record(n, EVENT_TYPE, { circle_id: CIRCLE, member: ADMIN }));
    }),
    typeLayout: jest.fn(async (type: string) => {
      const layout = LAYOUTS[type];
      if (!layout) throw new Error(`no layout for ${type}`);
      return { layout, abilities: ['KEY'] };
    }),
  };
  (lazyV2ReadSource as jest.Mock).mockImplementation(() => source);
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe('a started circle that has never opened a round', () => {
  it('reads as "no round yet" (null), so its first round can be opened, without asking JSON-RPC', async () => {
    await expect(findCurrentCycleEscrow('testnet', CIRCLE)).resolves.toBeNull();

    // The event scan ran, through the 2.x layer, on the lineage's CycleEscrowOpened type.
    expect(source.readAllEvents).toHaveBeenCalledWith({ type: ESCROW_OPENED });
    expect(asked).toEqual([]);
  });
});

describe('the client withSuiRpcFailover hands its callback reads through the 2.x layer', () => {
  it('queryEvents returns the source\'s events, resuming after event 3 of 5 (limit 2, ascending): events 4 and 5', async () => {
    const page = await withSuiRpcFailover('testnet', 'callback-v2-test', (client) =>
      client.queryEvents({ query: { MoveEventType: EVENT_TYPE }, cursor: idOf(3), limit: 2, order: 'ascending' }),
    );

    expect(page.data.map((event: SuiEvent) => event.id)).toEqual([idOf(4), idOf(5)]);
    expect(page.hasNextPage).toBe(false);
    expect(page.nextCursor).toEqual(idOf(5));
    expect(page.data[0]).toMatchObject({ type: EVENT_TYPE, timestampMs: '4000', parsedJson: { circle_id: CIRCLE } });
    expect(source.readAllEvents).toHaveBeenCalledWith({ type: EVENT_TYPE });
    expect(asked).toEqual([]);
  });

  it('a stored cursor the source does not hold is a failed read, never "no new events"', async () => {
    await expect(
      withSuiRpcFailover('testnet', 'callback-v2-test', (client) =>
        client.queryEvents({ query: { MoveEventType: EVENT_TYPE }, cursor: idOf(9), limit: 2, order: 'ascending' }),
      ),
    ).rejects.toThrow(/cursor/i);
    expect(asked).toEqual([]);
  });

  it('getObject returns the source\'s object', async () => {
    const response = await withSuiRpcFailover('testnet', 'callback-v2-test', (client) =>
      client.getObject({ id: CIRCLE, options: { showContent: true } }),
    );

    expect(response.data?.content).toMatchObject({
      dataType: 'moveObject',
      type: CIRCLE_TYPE,
      fields: { id: { id: CIRCLE }, admin: ADMIN, current_cycle: '1', is_active: true },
    });
    expect(asked).toEqual([]);
  });
});

describe('what stays as it is', () => {
  it('a method the 2.x layer does not cover still goes to JSON-RPC, and fails loudly', async () => {
    await expect(
      withSuiRpcFailover('testnet', 'callback-v2-test', (client) => client.getProtocolConfig()),
    ).rejects.toThrow();
    expect(asked).toContain('sui_getProtocolConfig');
  });

  it('without a 2.x source, the callback gets the endpoint\'s JSON-RPC client, as before', async () => {
    (lazyV2ReadSource as jest.Mock).mockImplementation(() => undefined);
    answerFor = (method, id) =>
      method === 'sui_getObject'
        ? {
            status: 200,
            body: JSON.stringify({ jsonrpc: '2.0', id, result: { data: { objectId: CIRCLE, version: '7', digest: 'J1' } } }),
          }
        : BAD_GATEWAY;

    await expect(
      withSuiRpcFailover('testnet', 'callback-v2-test', (client) => client.getObject({ id: CIRCLE })),
    ).resolves.toEqual({ data: { objectId: CIRCLE, version: '7', digest: 'J1' } });
    expect(asked).toEqual(['sui_getObject']);
    expect(source.getObjects).not.toHaveBeenCalled();
  });
});
