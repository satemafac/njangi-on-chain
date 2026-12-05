/**
 * NJA-4437 (security guard 2b, part b): the circle-record and milestone
 * readers accept a members-table entry only when its value's Move type is
 * njangi_members::Member from a package in appPackageIds(network). A
 * look-alike Member from any other package, or an entry whose value carries
 * no type, is a failed read: unknown (undefined out of readMemberRow, null
 * out of isCircleMember), never a member and never an absence. Nothing here
 * reaches the network: the pooled client and the failover layer serve the
 * stubs below, receipt discovery and the read cache are stubbed.
 */
const mockGetObject = jest.fn();
const mockGetDynamicFieldObject = jest.fn();
const mockGetDynamicFields = jest.fn();
const mockDiscoverMemberCircleIds = jest.fn();
const mockClient = () => ({
  getObject: mockGetObject,
  getDynamicFieldObject: mockGetDynamicFieldObject,
  getDynamicFields: mockGetDynamicFields,
});

jest.mock('../../services/network-config', () => ({
  ...(jest.requireActual('../../services/network-config') as Record<string, unknown>),
  getCurrentNetwork: () => 'testnet',
  getGraphqlUrlForNetwork: () => null,
}));
jest.mock('../../services/sui-rpc-failover', () => ({
  getPooledSuiClient: () => mockClient(),
  withSuiRpcFailover: async (
    _network: unknown,
    _operationName: unknown,
    operation: (client: unknown) => Promise<unknown>,
  ) => operation(mockClient()),
}));
jest.mock('../../lib/membership-discovery', () => ({
  discoverMemberCircleIds: (...args: unknown[]) => mockDiscoverMemberCircleIds(...args),
}));
// Bypass the read cache so each test sees its own stubs.
jest.mock('../../lib/sui-read', () => ({
  cachedRead: (_key: string, loader: () => Promise<unknown>) => loader(),
}));

import type { SuiClient } from '@mysten/sui/client';
import { appPackageIds } from '../../lib/app-packages';
import { buildCircleRecord } from '../../lib/circle-record';
import { isCircleMember } from '../../lib/milestone-discovery';

// Valid Sui ids and addresses only: 0x followed by exactly 64 hex digits.
const ME = `0x${'11'.repeat(32)}`;
const OTHER = `0x${'22'.repeat(32)}`;
const CIRCLE = `0x${'aa'.repeat(32)}`;
const MEMBERS_TABLE = `0x${'cc'.repeat(32)}`;
/** The testnet lineage's original id (package-lineage.ts), one of appPackageIds('testnet'). */
const APP_PACKAGE = '0x89cddf4dfe654e7c7b16333096d9e750cf04bb96f7de934403a512d460594f02';
/** A package nobody in this app published. */
const FORGED_PACKAGE = `0x${'ee'.repeat(32)}`;
const APP_MEMBER_TYPE = `${APP_PACKAGE}::njangi_members::Member`;
const FORGED_MEMBER_TYPE = `${FORGED_PACKAGE}::njangi_members::Member`;
const JOINED_AT_MS = 1_700_000_000_000;

/** The circle, as getObject({ showContent }) renders it: ME is second in the rotation order. */
const circleObject = {
  data: {
    objectId: CIRCLE,
    content: {
      dataType: 'moveObject' as const,
      fields: {
        name: 'Village Savings',
        admin: OTHER,
        current_cycle: '2',
        current_members: '2',
        rotation_history: [OTHER],
        rotation_order: [OTHER, ME],
        members: { fields: { id: { id: MEMBERS_TABLE } } },
      },
    },
  },
};

/** ME's row as the struct's fields: joined at JOINED_AT_MS, payout_position Some(0). */
const memberFields = {
  joined_at: String(JOINED_AT_MS),
  payout_position: { fields: { vec: ['0'] } },
  status: 0,
};

/** getDynamicFieldObject's answer: a Field<address, V> whose `value` is the struct of type V. */
const memberEntry = (valueType: string) => ({
  data: {
    objectId: '0x5',
    version: '7',
    digest: 'digest',
    type: `0x2::dynamic_field::Field<address, ${valueType}>`,
    content: {
      dataType: 'moveObject' as const,
      type: `0x2::dynamic_field::Field<address, ${valueType}>`,
      hasPublicTransfer: false,
      fields: { id: { id: '0x5' }, name: ME, value: { type: valueType, fields: memberFields } },
    },
  },
});

/** An entry whose value carries no Move type at all. */
const untypedEntry = {
  data: {
    objectId: '0x5',
    content: {
      dataType: 'moveObject' as const,
      fields: { id: { id: '0x5' }, name: ME, value: { fields: memberFields } },
    },
  },
};

const NOT_FOUND = { error: { code: 'dynamicFieldNotFound' } };

beforeEach(() => {
  mockGetObject.mockReset().mockResolvedValue(circleObject);
  mockGetDynamicFieldObject.mockReset();
  mockGetDynamicFields.mockReset().mockResolvedValue({ data: [], hasNextPage: false, nextCursor: null });
  mockDiscoverMemberCircleIds.mockReset().mockResolvedValue([CIRCLE]);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('the fixture packages are what they claim to be', () => {
  const ids = appPackageIds('testnet');
  expect(ids).toContain(APP_PACKAGE);
  expect(ids).not.toContain(FORGED_PACKAGE);
});

describe("isCircleMember accepts a Member only from this app's packages (NJA-4437)", () => {
  const dfClient = { getDynamicFieldObject: mockGetDynamicFieldObject } as unknown as SuiClient;

  it("answers true for this app's member, exactly as before", async () => {
    mockGetDynamicFieldObject.mockResolvedValue(memberEntry(APP_MEMBER_TYPE));
    await expect(isCircleMember(MEMBERS_TABLE, ME, 'testnet', dfClient)).resolves.toBe(true);
    expect(mockGetDynamicFieldObject).toHaveBeenCalledWith({
      parentId: MEMBERS_TABLE,
      name: { type: 'address', value: ME },
    });
  });

  it('answers false for a confirmed absence, exactly as before', async () => {
    mockGetDynamicFieldObject.mockResolvedValue(NOT_FOUND);
    await expect(isCircleMember(MEMBERS_TABLE, ME, 'testnet', dfClient)).resolves.toBe(false);
  });

  it('is unknown (null), never true, for a Member from another package', async () => {
    mockGetDynamicFieldObject.mockResolvedValue(memberEntry(FORGED_MEMBER_TYPE));
    const verdict = await isCircleMember(MEMBERS_TABLE, ME, 'testnet', dfClient);
    expect(verdict).not.toBe(true);
    expect(verdict).toBeNull();
  });

  it('is unknown (null), never true, for an entry whose value carries no type', async () => {
    mockGetDynamicFieldObject.mockResolvedValue(untypedEntry);
    const verdict = await isCircleMember(MEMBERS_TABLE, ME, 'testnet', dfClient);
    expect(verdict).not.toBe(true);
    expect(verdict).toBeNull();
  });
});

describe("readMemberRow (through buildCircleRecord) accepts a Member only from this app's packages (NJA-4437)", () => {
  it("reads this app's member's row exactly as before", async () => {
    mockGetDynamicFieldObject.mockResolvedValue(memberEntry(APP_MEMBER_TYPE));
    const record = await buildCircleRecord(ME, { network: 'testnet' });
    expect(record.circles).toHaveLength(1);
    // payout_position Some(0) -> 1-based 1, from the member's own row.
    expect(record.circles[0]).toMatchObject({ circleId: CIRCLE, joinedAtMs: JOINED_AT_MS, rotationPosition: 1 });
    expect(record.summary.earliestJoinedAtMs).toBe(JOINED_AT_MS);
  });

  it('drops the circle on a confirmed absence, exactly as before', async () => {
    mockGetDynamicFieldObject.mockResolvedValue(NOT_FOUND);
    const record = await buildCircleRecord(ME, { network: 'testnet' });
    expect(record.circles).toHaveLength(0);
    expect(record.summary.circlesJoined).toBe(0);
  });

  it("treats a Member from another package as unknown: nothing from the forged row is read as the member's", async () => {
    mockGetDynamicFieldObject.mockResolvedValue(memberEntry(FORGED_MEMBER_TYPE));
    const record = await buildCircleRecord(ME, { network: 'testnet' });
    // Unknown keeps the circle, as a lookup that could not be performed does ...
    expect(record.circles).toHaveLength(1);
    // ... but the forged row's joined_at and payout_position never reach the record:
    // the position falls back to rotation_order (ME is second), the join time is unknown.
    expect(record.circles[0].joinedAtMs).toBeNull();
    expect(record.circles[0].rotationPosition).toBe(2);
    expect(record.summary.earliestJoinedAtMs).toBeNull();
  });

  it("treats an entry whose value carries no type as unknown: nothing from it is read as the member's", async () => {
    mockGetDynamicFieldObject.mockResolvedValue(untypedEntry);
    const record = await buildCircleRecord(ME, { network: 'testnet' });
    expect(record.circles).toHaveLength(1);
    expect(record.circles[0].joinedAtMs).toBeNull();
    expect(record.summary.earliestJoinedAtMs).toBeNull();
  });
});
