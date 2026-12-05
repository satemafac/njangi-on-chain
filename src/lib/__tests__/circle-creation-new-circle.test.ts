/**
 * The invite link right after creating a circle must name THAT circle, or
 * none (production, 2026-12-05, "Mom Test 1205").
 *
 * The organiser created circle 0xc92d0905…; about 4 s later the invite screen
 * offered the link of their PREVIOUS circle, 0x01ee5da1…. The creation
 * transaction could not be read yet in the browser, so the page fell back to
 * "the newest CircleCreated event by this admin", and the new circle's event
 * was not indexed yet.
 *
 * resolveNewCircleId keeps reading the creation transaction for about 30 s,
 * then accepts only the event that transaction emitted. When neither names
 * the circle, it answers null, and the page says it couldn't fetch the link
 * yet, with Try again.
 *
 * The 2.x transaction read is a stub and the waits are instant. Nothing here
 * reaches the network.
 */

jest.mock('@/lib/v2-sui-client', () => ({
  v2CreatedObjects: jest.fn(),
}));

import {
  CREATED_CIRCLE_RETRY_DELAYS_MS,
  createdCircleFromEvents,
  resolveNewCircleId,
} from '@/lib/circle-creation-discovery';
import { attachV2ReadSource, type V2ReadSource } from '@/lib/v2-read-source';
import { v2CreatedObjects } from '@/lib/v2-sui-client';

const ORIGINAL_PKG = '0x89cddf4dfe654e7c7b16333096d9e750cf04bb96f7de934403a512d460594f02';
const ADMIN = `0x${'ad'.repeat(32)}`;
const NEW_CIRCLE = `0x${'c9'.repeat(32)}`;
const PREVIOUS_CIRCLE = `0x${'01'.repeat(32)}`;
const DIGEST = '2isTyyHWGLspqmKducaRpwDgQS58kkVUgAX9SunzdBiQ';
const SUBMITTED_AT = 1_765_000_000_000;

const created = (circleId: string) => [
  { type: 'created' as const, objectId: `0x${'cd'.repeat(32)}`, objectType: `${ORIGINAL_PKG}::njangi_custody::CustodyWallet` },
  { type: 'created' as const, objectId: circleId, objectType: `${ORIGINAL_PKG}::njangi_circles::Circle` },
];

/** A CircleCreated event as the page's batchQueryEvents lists it. */
const circleCreated = (circleId: string, txDigest: string, timestampMs: number, name = 'Mom Test 1205', admin = ADMIN) => ({
  id: { txDigest, eventSeq: '0' },
  timestampMs: String(timestampMs),
  parsedJson: { circle_id: circleId, admin, name },
});

/** The admin's previous circle, indexed long ago: the newest event by this admin until the new one is indexed. */
const PREVIOUS_EVENT = circleCreated(PREVIOUS_CIRCLE, 'PREVIOUSDIGEST', SUBMITTED_AT - 86_400_000, 'Removal Test 1007');

/** The pooled client as the create page gets it: a 2.x read source attached, JSON-RPC refused. */
function pooledClient() {
  const getTransactionBlock = jest.fn(async () => {
    throw new Error('Unexpected status code: 502');
  });
  return attachV2ReadSource({ getTransactionBlock }, { network: 'testnet' } as unknown as V2ReadSource);
}

let sleep: jest.Mock;
let listCircleCreatedEvents: jest.Mock;

beforeEach(() => {
  (v2CreatedObjects as jest.Mock).mockReset();
  sleep = jest.fn(async () => undefined);
  listCircleCreatedEvents = jest.fn(async () => [PREVIOUS_EVENT]);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const resolve = (hints: Partial<Parameters<typeof resolveNewCircleId>[0]['hints']> = {}) =>
  resolveNewCircleId({
    client: pooledClient(),
    hints: { digest: DIGEST, admin: ADMIN, name: 'Mom Test 1205', submittedAtMs: SUBMITTED_AT, ...hints },
    listCircleCreatedEvents,
    sleep,
  });

describe('resolveNewCircleId: the creation transaction first, retried', () => {
  it('a transaction read that fails twice, then succeeds, names the new circle', async () => {
    (v2CreatedObjects as jest.Mock)
      .mockRejectedValueOnce(new Error('Transaction 2isTyy… not found'))
      .mockRejectedValueOnce(new Error('graphql: transaction not indexed yet'))
      .mockResolvedValueOnce(created(NEW_CIRCLE));

    await expect(resolve()).resolves.toBe(NEW_CIRCLE);
    expect(v2CreatedObjects).toHaveBeenCalledTimes(3);
    expect(v2CreatedObjects).toHaveBeenCalledWith('testnet', DIGEST);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual(CREATED_CIRCLE_RETRY_DELAYS_MS.slice(0, 2));
    expect(listCircleCreatedEvents).not.toHaveBeenCalled();
  });

  it('keeps trying for about 30 s before it looks at the events', () => {
    const total = CREATED_CIRCLE_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);
    expect(total).toBeGreaterThanOrEqual(25_000);
    expect(total).toBeLessThanOrEqual(35_000);
  });

  it('a transaction read that names no circle is final: no retries, no event guess', async () => {
    (v2CreatedObjects as jest.Mock).mockResolvedValue([]);

    await expect(resolve()).resolves.toBeNull();
    expect(v2CreatedObjects).toHaveBeenCalledTimes(1);
    expect(listCircleCreatedEvents).not.toHaveBeenCalled();
  });
});

describe('resolveNewCircleId: the events, only this creation\'s', () => {
  it('when the transaction never reads and only an OLDER circle by the same admin is indexed: null, never that circle', async () => {
    (v2CreatedObjects as jest.Mock).mockRejectedValue(new Error('Transaction 2isTyy… not found'));

    await expect(resolve()).resolves.toBeNull();
    expect(v2CreatedObjects).toHaveBeenCalledTimes(CREATED_CIRCLE_RETRY_DELAYS_MS.length + 1);
    expect(listCircleCreatedEvents).toHaveBeenCalledTimes(1);
  });

  it('when the transaction never reads but its own event is indexed: that circle', async () => {
    (v2CreatedObjects as jest.Mock).mockRejectedValue(new Error('Transaction 2isTyy… not found'));
    listCircleCreatedEvents.mockResolvedValue([PREVIOUS_EVENT, circleCreated(NEW_CIRCLE, DIGEST, SUBMITTED_AT + 3_000)]);

    await expect(resolve()).resolves.toBe(NEW_CIRCLE);
  });

  it('when the events cannot be listed either: a failed read (the page offers Try again), never a circle', async () => {
    (v2CreatedObjects as jest.Mock).mockRejectedValue(new Error('Transaction 2isTyy… not found'));
    listCircleCreatedEvents.mockRejectedValue(new Error('Failed to query CircleCreated for 1 package'));

    await expect(resolve()).rejects.toThrow(/CircleCreated/);
  });
});

describe('createdCircleFromEvents', () => {
  const NEW_EVENT = circleCreated(NEW_CIRCLE, DIGEST, SUBMITTED_AT + 3_000);

  it('with a digest: only the event that transaction emitted, by this admin', () => {
    expect(createdCircleFromEvents([PREVIOUS_EVENT, NEW_EVENT], { digest: DIGEST, admin: ADMIN })).toBe(NEW_CIRCLE);
    expect(createdCircleFromEvents([PREVIOUS_EVENT], { digest: DIGEST, admin: ADMIN })).toBeNull();
    const someoneElses = circleCreated(NEW_CIRCLE, DIGEST, SUBMITTED_AT + 3_000, 'Mom Test 1205', `0x${'5e'.repeat(32)}`);
    expect(createdCircleFromEvents([someoneElses], { digest: DIGEST, admin: ADMIN })).toBeNull();
  });

  it('without a digest: this admin, this exact name, not older than the submit time; exactly one', () => {
    const hints = { digest: null, admin: ADMIN, name: 'Mom Test 1205', submittedAtMs: SUBMITTED_AT };

    expect(createdCircleFromEvents([PREVIOUS_EVENT, NEW_EVENT], hints)).toBe(NEW_CIRCLE);
    // The same name, created well before this submit: an earlier circle, not this one.
    const earlierSameName = circleCreated(PREVIOUS_CIRCLE, 'EARLIER', SUBMITTED_AT - 10 * 60_000);
    expect(createdCircleFromEvents([earlierSameName], hints)).toBeNull();
    // Two that fit: ambiguous, so none.
    const twin = circleCreated(`0x${'c8'.repeat(32)}`, 'TWIN', SUBMITTED_AT + 5_000);
    expect(createdCircleFromEvents([NEW_EVENT, twin], hints)).toBeNull();
  });

  it('with neither a digest nor the name and submit time: null', () => {
    expect(createdCircleFromEvents([PREVIOUS_EVENT, NEW_EVENT], { digest: null, admin: ADMIN })).toBeNull();
  });
});
