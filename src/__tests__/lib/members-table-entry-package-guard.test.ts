/**
 * NJA-3954 (security guard 2b): a members-table entry is this app's only when
 * its value is njangi_members::Member from a package in appPackageIds(network).
 * A Member struct from any other package is a failed read, never a member and
 * never an absence. Nothing reaches the network: GraphQL is given no URL, so
 * readMembersTableEntry asks only the injected JSON-RPC stub; the failover
 * layer is stubbed to throw.
 */
jest.mock('../../services/network-config', () => ({
  ...(jest.requireActual('../../services/network-config') as Record<string, unknown>),
  getCurrentNetwork: () => 'testnet',
  getGraphqlUrlForNetwork: () => null,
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

import { appPackageIds } from '../../lib/app-packages';
import { readMembersTableEntry } from '../../lib/membership-discovery';

type MembersTableClient = Parameters<typeof readMembersTableEntry>[0];

const TABLE = `0x${'7'.repeat(64)}`;
const MEMBER = `0x${'ab'.repeat(32)}`;
/** The testnet lineage's original id (package-lineage.ts), one of appPackageIds('testnet'). */
const APP_PACKAGE = '0x89cddf4dfe654e7c7b16333096d9e750cf04bb96f7de934403a512d460594f02';
/** A package nobody in this app published. */
const FORGED_PACKAGE = `0x${'ee'.repeat(32)}`;

/** A member as JSON-RPC renders it: a u8 status, an Option<u64> as null. */
const ACTIVE = { status: 0, suspension_end_time: null, deposit_balance: '5000000' };

/** getDynamicFieldObject's answer: a Field<address, V> whose `value` is the struct of type V. */
const rpcEntry = (valueType: string, fields: Record<string, unknown>) => ({
  data: {
    objectId: '0x5',
    version: '7',
    digest: 'digest',
    type: `0x2::dynamic_field::Field<address, ${valueType}>`,
    content: {
      dataType: 'moveObject' as const,
      type: `0x2::dynamic_field::Field<address, ${valueType}>`,
      hasPublicTransfer: false,
      fields: { id: { id: '0x5' }, name: MEMBER, value: { type: valueType, fields } },
    },
  },
});

const clientServing = (entry: unknown) => {
  const getDynamicFieldObject = jest.fn(async () => entry);
  return { client: { getDynamicFieldObject } as unknown as MembersTableClient, getDynamicFieldObject };
};

let warnSpy: jest.SpyInstance;

beforeEach(() => {
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warnSpy.mockRestore();
});

describe("readMembersTableEntry reads a Member only from this app's packages (NJA-3954)", () => {
  it('the fixture packages are what they claim to be', () => {
    const ids = appPackageIds('testnet');
    expect(ids).toContain(APP_PACKAGE);
    expect(ids).not.toContain(FORGED_PACKAGE);
  });

  it("reads this app's member exactly as before", async () => {
    const { client, getDynamicFieldObject } = clientServing(
      rpcEntry(`${APP_PACKAGE}::njangi_members::Member`, ACTIVE),
    );
    await expect(readMembersTableEntry(client, TABLE, MEMBER)).resolves.toEqual(ACTIVE);
    expect(getDynamicFieldObject).toHaveBeenCalledWith({ parentId: TABLE, name: { type: 'address', value: MEMBER } });
  });

  const forged = [`${FORGED_PACKAGE}::njangi_members::Member`, `${FORGED_PACKAGE}::njangi_circles::Member`];
  it.each(forged)(
    'a member record of type %p is a failed read, never a member and never an absence',
    async (valueType) => {
      const { client, getDynamicFieldObject } = clientServing(rpcEntry(valueType, ACTIVE));
      await expect(readMembersTableEntry(client, TABLE, MEMBER)).rejects.toThrow();
      expect(getDynamicFieldObject).toHaveBeenCalledTimes(1);
    },
  );
});
