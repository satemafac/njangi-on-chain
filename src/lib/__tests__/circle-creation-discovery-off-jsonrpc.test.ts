/**
 * The invite link right after creating a circle ("mom test" step 4).
 *
 * The create page finds the new circle from its creation transaction
 * (resolveCreatedCircleId), and falls back to the newest CircleCreated event
 * by this admin. Both were broken on testnet:
 *   - the transaction was read with JSON-RPC getTransactionBlock, and Sui
 *     retired JSON-RPC (testnet's last host answers HTTP 502);
 *   - the fallback asked for `<latest package>::njangi_circles::CircleCreated`,
 *     but an event's type keeps the id of the package version that defined it:
 *     on testnet (2026-12-05) 15 CircleCreated events under the lineage's
 *     original id 0x89cddf4d…, none under the latest (v11) id 0x5f71b5c8….
 *
 * The 2.x transaction read is a stub. Nothing here reaches the network.
 */

jest.mock('@/lib/v2-sui-client', () => ({
  v2CreatedObjects: jest.fn(),
}));

import {
  circleCreatedEventPackageIds,
  newestCircleCreatedBy,
  resolveCreatedCircleId,
} from '@/lib/circle-creation-discovery';
import { attachV2ReadSource, type V2ReadSource } from '@/lib/v2-read-source';
import { toJsonRpcCreatedObjects, type V2TransactionResult } from '@/lib/v2-tx-mapping';
import { v2CreatedObjects } from '@/lib/v2-sui-client';

const ORIGINAL_PKG = '0x89cddf4dfe654e7c7b16333096d9e750cf04bb96f7de934403a512d460594f02';
const V11_PKG = '0x5f71b5c82f167be517a09604a1f911a642e037ce0ae2e8f9e004f67eb52893ee';
const CIRCLE = `0x${'c1'.repeat(32)}`;
const MEMBERSHIP = `0x${'0b'.repeat(32)}`;
const CUSTODY = `0x${'cd'.repeat(32)}`;
const ADMIN = `0x${'ad'.repeat(32)}`;
const SOMEONE_ELSE = `0x${'5e'.repeat(32)}`;

/** The objects a creation makes, as the 2.x read returns them. */
const CREATED = [
  { type: 'created' as const, objectId: CUSTODY, objectType: `${ORIGINAL_PKG}::njangi_custody::CustodyWallet` },
  { type: 'created' as const, objectId: MEMBERSHIP, objectType: `${ORIGINAL_PKG}::njangi_circles::CircleMembership` },
  { type: 'created' as const, objectId: CIRCLE, objectType: `${ORIGINAL_PKG}::njangi_circles::Circle` },
];

/** The pooled client as the create page gets it: a 2.x read source attached, JSON-RPC refused. */
function pooledClient() {
  const getTransactionBlock = jest.fn(async () => {
    throw new Error('Unexpected status code: 502');
  });
  const source = { network: 'testnet' } as unknown as V2ReadSource;
  const client = attachV2ReadSource({ getTransactionBlock }, source);
  return { client, getTransactionBlock };
}

beforeEach(() => {
  (v2CreatedObjects as jest.Mock).mockReset();
});

describe('resolveCreatedCircleId reads the creation transaction off JSON-RPC', () => {
  it('finds the new circle from the transaction\'s created objects, without asking JSON-RPC', async () => {
    (v2CreatedObjects as jest.Mock).mockResolvedValue(CREATED);
    const { client, getTransactionBlock } = pooledClient();

    await expect(resolveCreatedCircleId(client, '  DIGEST123 ')).resolves.toBe(CIRCLE);
    expect(v2CreatedObjects).toHaveBeenCalledWith('testnet', 'DIGEST123');
    expect(getTransactionBlock).not.toHaveBeenCalled();
  });

  it('a transaction that cannot be read is a failed read (the page falls back to the events), never "no circle"', async () => {
    (v2CreatedObjects as jest.Mock).mockRejectedValue(new Error('grpc: transaction not found'));
    const { client } = pooledClient();

    await expect(resolveCreatedCircleId(client, 'DIGEST123')).rejects.toThrow(/not found/);
  });
});

describe('toJsonRpcCreatedObjects', () => {
  const result = (success: boolean, objectTypes?: Record<string, string>): V2TransactionResult =>
    ({
      $kind: success ? 'Transaction' : 'FailedTransaction',
      [success ? 'Transaction' : 'FailedTransaction']: {
        digest: 'DIGEST123',
        status: success ? { success: true, error: null } : { success: false, error: { $kind: 'Unknown', message: 'x' } },
        effects: {
          changedObjects: [
            { objectId: CIRCLE, idOperation: 'Created', outputVersion: '5', outputDigest: 'D', outputOwner: null },
            { objectId: ADMIN, idOperation: 'None', outputVersion: '5', outputDigest: 'G', outputOwner: null },
          ],
        },
        objectTypes,
      },
    }) as unknown as V2TransactionResult;

  it('lists the created objects with their types, in the JSON-RPC objectChanges shape', () => {
    expect(
      toJsonRpcCreatedObjects(result(true, { [CIRCLE]: `${ORIGINAL_PKG}::njangi_circles::Circle`, [ADMIN]: '0x2::coin::Coin<0x2::sui::SUI>' })),
    ).toEqual([{ type: 'created', objectId: CIRCLE, objectType: `${ORIGINAL_PKG}::njangi_circles::Circle` }]);
  });

  it('throws when the object types did not come back, rather than report "created nothing"', () => {
    expect(() => toJsonRpcCreatedObjects(result(true))).toThrow(/object types/);
  });

  it('a failed transaction created nothing', () => {
    expect(toJsonRpcCreatedObjects(result(false))).toEqual([]);
  });
});

describe('the fallback: the newest CircleCreated by this admin', () => {
  it('asks the package that defines CircleCreated (the lineage\'s original id), not only the latest one', () => {
    const ids = circleCreatedEventPackageIds('testnet', V11_PKG);

    expect(ids).toContain(ORIGINAL_PKG);
    expect(ids).toContain(V11_PKG);
  });

  it('picks this admin\'s newest circle across the merged lists, by timestamp', () => {
    const OLDER = `0x${'01'.repeat(32)}`;
    const events = [
      { timestampMs: '1000', parsedJson: { admin: ADMIN, circle_id: OLDER } },
      { timestampMs: '3000', parsedJson: { admin: SOMEONE_ELSE, circle_id: `0x${'99'.repeat(32)}` } },
      { timestampMs: '2000', parsedJson: { admin: ADMIN.toUpperCase().replace('0X', '0x'), circle_id: CIRCLE } },
    ];

    expect(newestCircleCreatedBy(events, ADMIN)).toBe(CIRCLE);
  });

  it('is null when this admin created none', () => {
    expect(newestCircleCreatedBy([{ timestampMs: '1', parsedJson: { admin: SOMEONE_ELSE, circle_id: CIRCLE } }], ADMIN)).toBeNull();
  });
});
