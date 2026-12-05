/**
 * NJA-3955 (part 1): getCirclePackageId's refusal of a circle from another
 * package stays a refusal through both of its catches. The caller gets the
 * pinned read's 'unexpected-type' failure: never an event scan (a member's
 * package list can name the forger's package) and never the configured
 * package. The read layer and the pooled Sui client are stubbed; nothing here
 * reaches the network.
 */
jest.mock('@/services/network-config', () => ({
  ...(jest.requireActual('@/services/network-config') as Record<string, unknown>),
  getCurrentNetwork: () => 'testnet',
}));
jest.mock('@/services/sui-rpc-failover', () => ({
  ...(jest.requireActual('@/services/sui-rpc-failover') as Record<string, unknown>),
  getPooledSuiClient: jest.fn(() => ({
    queryTransactionBlocks: jest.fn(async () => {
      throw new Error('transaction query stubbed: no network in tests');
    }),
  })),
}));
jest.mock('@/lib/sui-read', () => ({
  ...(jest.requireActual('@/lib/sui-read') as Record<string, unknown>),
  readObject: jest.fn(),
  queryEventsCached: jest.fn(),
}));

import { readObject, queryEventsCached, isExpectedMoveType, SuiReadError } from '@/lib/sui-read';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { appPackageIds, circleMoveTypes, getCirclePackageId } from '@/services/circle-service';
import { getPublishedPackageMetadata } from '@/lib/package-lineage';

const CIRCLE = `0x${'c1'.repeat(32)}`;
const MEMBER = `0x${'0a'.repeat(32)}`;
const FORGED_PACKAGE = `0x${'ee'.repeat(32)}`;
const readObjectMock = readObject as jest.Mock;
const queryEventsMock = queryEventsCached as jest.Mock;
const pooledClientMock = getPooledSuiClient as unknown as jest.Mock;

/**
 * Serve an object of `type` for any id, honouring `expectType` the way the
 * real read does (sui-read.ts checkExpectedType): a type outside the expected
 * list is a failed read, never an answer.
 */
function serveCircleOfType(type: string): void {
  readObjectMock.mockImplementation(
    async (id: string, _options: unknown, opts?: { expectType?: string | readonly string[] }) => {
      if (opts?.expectType && !isExpectedMoveType(type, opts.expectType)) {
        throw new SuiReadError(`${id} is a ${type}, not a Circle of this app`, 'unexpected-type');
      }
      return { data: { objectId: id, type } };
    },
  );
}

describe("getCirclePackageId's refusal of a foreign circle stays a refusal (NJA-3955)", () => {
  beforeEach(() => {
    readObjectMock.mockReset();
    queryEventsMock.mockReset();
    queryEventsMock.mockRejectedValue(new Error('event query stubbed: no network in tests'));
    pooledClientMock.mockClear();
  });

  it("rejects with the pinned read's unexpected-type failure and runs no event scan", async () => {
    expect(appPackageIds('testnet')).not.toContain(FORGED_PACKAGE);
    serveCircleOfType(`${FORGED_PACKAGE}::njangi_circles::Circle`);

    const refusal = getCirclePackageId(CIRCLE, MEMBER);
    await expect(refusal).rejects.toBeInstanceOf(SuiReadError);
    await expect(refusal).rejects.toMatchObject({ reason: 'unexpected-type' });

    expect(readObjectMock).toHaveBeenCalledWith(
      CIRCLE,
      expect.objectContaining({ showType: true }),
      expect.objectContaining({ expectType: circleMoveTypes('testnet') }),
    );
    // Neither the member's packages (getUserPackageIds) nor the configured
    // package was scanned for the circle.
    expect(pooledClientMock).not.toHaveBeenCalled();
    expect(queryEventsMock).not.toHaveBeenCalled();
  });

  it("still returns this app's circle's package from its type, with no event scan", async () => {
    const { originalId } = getPublishedPackageMetadata('testnet');
    serveCircleOfType(`${originalId}::njangi_circles::Circle`);

    await expect(getCirclePackageId(CIRCLE, MEMBER)).resolves.toBe(originalId);
    expect(pooledClientMock).not.toHaveBeenCalled();
    expect(queryEventsMock).not.toHaveBeenCalled();
  });
});
