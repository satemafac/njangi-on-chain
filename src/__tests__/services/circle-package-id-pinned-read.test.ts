/**
 * NJA-3955 (part 1): getCirclePackageId must read the circle pinned to this
 * app's packages (circleMoveTypes), as readCirclePackageId already does. On
 * this commit it reads with `{ showType: true }` and no expectType, then
 * reports whatever package the object's type carries, so a look-alike
 * `njangi_circles::Circle` from a package nobody here published is reported
 * as the circle's package and flows into event filters. The read layer is
 * stubbed; nothing here reaches the network.
 */
jest.mock('@/services/network-config', () => ({
  ...(jest.requireActual('@/services/network-config') as Record<string, unknown>),
  getCurrentNetwork: () => 'testnet',
}));
jest.mock('@/lib/sui-read', () => ({
  ...(jest.requireActual('@/lib/sui-read') as Record<string, unknown>),
  readObject: jest.fn(),
  queryEventsCached: jest.fn(),
}));

import { readObject, queryEventsCached, isExpectedMoveType, SuiReadError } from '@/lib/sui-read';
import { appPackageIds, circleMoveTypes, getCirclePackageId } from '@/services/circle-service';
import { getPublishedPackageMetadata } from '@/lib/package-lineage';

const CIRCLE = `0x${'c1'.repeat(32)}`;
const FORGED_PACKAGE = `0x${'ee'.repeat(32)}`;
const readObjectMock = readObject as jest.Mock;
const queryEventsMock = queryEventsCached as jest.Mock;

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

describe("getCirclePackageId reads the circle pinned to this app's packages (NJA-3955)", () => {
  beforeEach(() => {
    readObjectMock.mockReset();
    queryEventsMock.mockReset();
    // The event scans that follow a failed read must not reach the network either.
    queryEventsMock.mockRejectedValue(new Error('event query stubbed: no network in tests'));
  });

  it("returns the package of this app's circle, as before", async () => {
    const { originalId } = getPublishedPackageMetadata('testnet');
    serveCircleOfType(`${originalId}::njangi_circles::Circle`);
    await expect(getCirclePackageId(CIRCLE)).resolves.toBe(originalId);
  });

  it('types the circle read with circleMoveTypes(), as readCirclePackageId does', async () => {
    const { originalId } = getPublishedPackageMetadata('testnet');
    serveCircleOfType(`${originalId}::njangi_circles::Circle`);
    await getCirclePackageId(CIRCLE);
    // On this commit the read is made with { showType: true } and no expectType.
    expect(readObjectMock).toHaveBeenCalledWith(
      CIRCLE,
      expect.objectContaining({ showType: true }),
      expect.objectContaining({ expectType: circleMoveTypes('testnet') }),
    );
  });

  it("never reports a package outside this app as the circle's package", async () => {
    // The forged package is not one of ours, so the pinned read must refuse it.
    expect(appPackageIds('testnet')).not.toContain(FORGED_PACKAGE);
    serveCircleOfType(`${FORGED_PACKAGE}::njangi_circles::Circle`);

    // A throw or any non-foreign answer is a refusal; on this commit the
    // promise RESOLVES to the forger's package id.
    const outcome = await getCirclePackageId(CIRCLE).then(
      (packageId) => ({ packageId }),
      (error: unknown) => ({ error }),
    );
    expect(outcome).not.toEqual({ packageId: FORGED_PACKAGE });
  });
});
