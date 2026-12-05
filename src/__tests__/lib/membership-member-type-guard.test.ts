/**
 * NJA-3954 (security guard 2b, part a): a members-table entry is this app's
 * only when its value is njangi_members::Member from a package in
 * appPackageIds(network), and that list is read exactly. This file covers
 * what the JSON-RPC reproduction test (members-table-entry-package-guard)
 * does not: the Sui GraphQL path of readMembersTableEntry, both paths of
 * isCurrentMemberOrAdmin, other look-alike types, and a package list that
 * cannot be read. Nothing reaches the network: fetch is a stub, the JSON-RPC
 * client is injected and the failover layer throws.
 */
jest.mock('../../services/network-config', () => ({
  ...(jest.requireActual('../../services/network-config') as Record<string, unknown>),
  getCurrentNetwork: () => 'testnet',
  getGraphqlUrlForNetwork: () => 'https://graphql.test.invalid/graphql',
}));
jest.mock('../../services/sui-rpc-failover', () => ({
  ...(jest.requireActual('../../services/sui-rpc-failover') as Record<string, unknown>),
  getPooledSuiClient: jest.fn(() => {
    throw new Error('this test reaches no network');
  }),
  withSuiRpcFailover: jest.fn(async () => {
    throw new Error('this test reaches no network');
  }),
}));
const mockAppPackageIds = jest.fn();
jest.mock('../../lib/app-packages', () => ({
  ...(jest.requireActual('../../lib/app-packages') as Record<string, unknown>),
  appPackageIds: (...args: unknown[]) => mockAppPackageIds(...args),
}));

import { isCurrentMemberOrAdmin, readMembersTableEntry } from '../../lib/membership-discovery';

type MembersTableClient = Parameters<typeof readMembersTableEntry>[0];
type MembershipClient = Parameters<typeof isCurrentMemberOrAdmin>[0];

/** The real list, which every test but the package-list ones reads through. */
const { appPackageIds: realAppPackageIds } = jest.requireActual('../../lib/app-packages') as {
  appPackageIds: (network?: string) => string[];
};

const CIRCLE = `0x${'c3'.repeat(32)}`;
const TABLE = `0x${'7'.repeat(64)}`;
const ADMIN = `0x${'a1'.repeat(32)}`;
const MEMBER = `0x${'ab'.repeat(32)}`;
/** The testnet lineage's original id (package-lineage.ts), one of appPackageIds('testnet'). */
const APP_PACKAGE = '0x89cddf4dfe654e7c7b16333096d9e750cf04bb96f7de934403a512d460594f02';
/** A package nobody in this app published. */
const FORGED_PACKAGE = `0x${'ee'.repeat(32)}`;
const APP_MEMBER = `${APP_PACKAGE}::njangi_members::Member`;

/** A member as either transport renders it: a u8 status, an Option<u64> as null. */
const ACTIVE = { status: 0, suspension_end_time: null, deposit_balance: '5000000' };

/** Value types that are not this app's Member, and (null) a value without a type. */
const NOT_APP_MEMBER: Array<string | null> = [
  `${FORGED_PACKAGE}::njangi_members::Member`,
  `${FORGED_PACKAGE}::njangi_circles::Member`,
  `${APP_PACKAGE}::njangi_circles::Member`,
  `${APP_MEMBER}<u64>`,
  'njangi_members::Member',
  null,
];

const graphqlResponse = (body: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

/** The circle as Sui GraphQL answers object(...): another admin, and its members table. */
const graphqlCircle = {
  data: { object: { asMoveObject: { contents: { json: { id: CIRCLE, admin: ADMIN, members: { id: TABLE, size: '1' } } } } } },
};

/** The members entry as Sui GraphQL answers it: the value's Move type (none for null) and its fields as JSON. */
const graphqlEntry = (valueType: string | null) => ({
  data: {
    address: {
      dynamicField: {
        name: { json: MEMBER },
        value: valueType === null ? { json: ACTIVE } : { type: { repr: valueType }, json: ACTIVE },
      },
    },
  },
});

/** The circle as JSON-RPC getObject answers it. */
const rpcCircle = {
  data: { content: { dataType: 'moveObject', fields: { admin: ADMIN, members: { fields: { id: { id: TABLE } } } } } },
};

/** getDynamicFieldObject's answer: a Field<address, V> whose `value` is the struct of type V (untyped for null). */
const rpcEntry = (valueType: string | null) => ({
  data: {
    objectId: '0x5',
    version: '7',
    digest: 'digest',
    content: {
      dataType: 'moveObject',
      ...(valueType === null ? {} : { type: `0x2::dynamic_field::Field<address, ${valueType}>` }),
      hasPublicTransfer: false,
      fields: {
        id: { id: '0x5' },
        name: MEMBER,
        value: valueType === null ? { fields: ACTIVE } : { type: valueType, fields: ACTIVE },
      },
    },
  },
});

const refused = () => Promise.reject(new Error('JSON-RPC refused (NJA-2830)'));

const tableClient = (getDynamicFieldObject: jest.Mock) => ({ getDynamicFieldObject }) as unknown as MembersTableClient;
const membershipClient = (getObject: jest.Mock, getDynamicFieldObject: jest.Mock) =>
  ({ getObject, getDynamicFieldObject }) as unknown as MembershipClient;

const realFetch = (globalThis as { fetch?: unknown }).fetch;
let fetchMock: jest.Mock;
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  // GraphQL does not answer unless a test queues an answer.
  fetchMock = jest.fn(() => Promise.reject(new Error('fetch is stubbed: GraphQL does not answer')));
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockAppPackageIds.mockImplementation(realAppPackageIds);
});

afterEach(() => {
  mockAppPackageIds.mockReset();
  warnSpy.mockRestore();
  (globalThis as { fetch?: unknown }).fetch = realFetch;
});

describe("readMembersTableEntry over Sui GraphQL reads a Member only from this app's packages (NJA-3954)", () => {
  it("asks for the value's type and reads this app's member exactly as before, without asking JSON-RPC", async () => {
    fetchMock.mockImplementationOnce(() => graphqlResponse(graphqlEntry(APP_MEMBER)));
    const getDynamicFieldObject = jest.fn(refused);

    await expect(readMembersTableEntry(tableClient(getDynamicFieldObject), TABLE, MEMBER)).resolves.toEqual(ACTIVE);
    expect(getDynamicFieldObject).not.toHaveBeenCalled();
    const request = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(request.query).toMatch(/type\s*\{\s*repr\s*\}/);
  });

  it.each(NOT_APP_MEMBER)(
    'an entry whose value type is %p is a failed read, never a member and never an absence',
    async (valueType) => {
      fetchMock.mockImplementationOnce(() => graphqlResponse(graphqlEntry(valueType)));
      const getDynamicFieldObject = jest.fn(refused);

      await expect(readMembersTableEntry(tableClient(getDynamicFieldObject), TABLE, MEMBER)).rejects.toThrow(
        /no source read/,
      );
      // GraphQL's answer was not a confirmed one, so JSON-RPC was asked too.
      expect(getDynamicFieldObject).toHaveBeenCalledTimes(1);
    },
  );
});

describe("readMembersTableEntry over JSON-RPC reads a Member only from this app's packages (NJA-3954)", () => {
  it.each(NOT_APP_MEMBER)('an entry whose value type is %p is a failed read', async (valueType) => {
    const getDynamicFieldObject = jest.fn(async () => rpcEntry(valueType));

    await expect(readMembersTableEntry(tableClient(getDynamicFieldObject), TABLE, MEMBER)).rejects.toThrow(
      /no source read/,
    );
    expect(getDynamicFieldObject).toHaveBeenCalledTimes(1);
  });
});

describe("isCurrentMemberOrAdmin is never true for a members entry that is not this app's Member (NJA-3954)", () => {
  it("confirms this app's member over Sui GraphQL, asking for the value's type", async () => {
    fetchMock
      .mockImplementationOnce(() => graphqlResponse(graphqlCircle))
      .mockImplementationOnce(() => graphqlResponse(graphqlEntry(APP_MEMBER)));
    const getObject = jest.fn(refused);

    await expect(isCurrentMemberOrAdmin(membershipClient(getObject, jest.fn(refused)), CIRCLE, MEMBER)).resolves.toBe(
      true,
    );
    expect(getObject).not.toHaveBeenCalled();
    const request = JSON.parse(String(fetchMock.mock.calls[1][1].body));
    expect(request.query).toMatch(/type\s*\{\s*repr\s*\}/);
  });

  it.each(NOT_APP_MEMBER)(
    'over Sui GraphQL, an entry of type %p is unknown (null) when JSON-RPC cannot read it, never true',
    async (valueType) => {
      fetchMock
        .mockImplementationOnce(() => graphqlResponse(graphqlCircle))
        .mockImplementationOnce(() => graphqlResponse(graphqlEntry(valueType)));

      await expect(
        isCurrentMemberOrAdmin(membershipClient(jest.fn(refused), jest.fn(refused)), CIRCLE, MEMBER),
      ).resolves.toBeNull();
    },
  );

  it("confirms this app's member over JSON-RPC", async () => {
    const client = membershipClient(jest.fn(async () => rpcCircle), jest.fn(async () => rpcEntry(APP_MEMBER)));

    await expect(isCurrentMemberOrAdmin(client, CIRCLE, MEMBER)).resolves.toBe(true);
  });

  it.each(NOT_APP_MEMBER)('over JSON-RPC, an entry of type %p is unknown (null), never true', async (valueType) => {
    const client = membershipClient(jest.fn(async () => rpcCircle), jest.fn(async () => rpcEntry(valueType)));

    await expect(isCurrentMemberOrAdmin(client, CIRCLE, MEMBER)).resolves.toBeNull();
  });
});

describe("this app's packages are appPackageIds(network) exactly, never a fallback or a partial list (NJA-3954)", () => {
  const unreadableLists: Array<[string, () => unknown]> = [
    [
      'cannot be computed',
      () => {
        throw new Error('no network config for testnet');
      },
    ],
    ['is empty', () => []],
    ['holds an id that is not a Sui address', () => [...realAppPackageIds('testnet'), 'not-an-address']],
    ['holds an id that is not a string', () => [...realAppPackageIds('testnet'), null]],
  ];

  it.each(unreadableLists)(
    "when the list %s, this app's member is a failed read on both transports",
    async (_label, list) => {
      mockAppPackageIds.mockImplementation(list);
      fetchMock.mockImplementationOnce(() => graphqlResponse(graphqlEntry(APP_MEMBER)));
      const getDynamicFieldObject = jest.fn(async () => rpcEntry(APP_MEMBER));

      await expect(readMembersTableEntry(tableClient(getDynamicFieldObject), TABLE, MEMBER)).rejects.toThrow(
        /no source read/,
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(getDynamicFieldObject).toHaveBeenCalledTimes(1);
    },
  );

  it.each(unreadableLists)('when the list %s, isCurrentMemberOrAdmin is unknown (null), never true', async (_label, list) => {
    mockAppPackageIds.mockImplementation(list);
    const client = membershipClient(jest.fn(async () => rpcCircle), jest.fn(async () => rpcEntry(APP_MEMBER)));

    await expect(isCurrentMemberOrAdmin(client, CIRCLE, MEMBER)).resolves.toBeNull();
  });
});
