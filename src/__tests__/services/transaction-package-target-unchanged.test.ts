/**
 * Payment-target guard (#177): the guard keeps the upgrade-aware move-call
 * target for this app's objects. A circle or custody wallet typed with the
 * current lineage's original id is called at published-at, and with no
 * configured package the circle is called at its own original id. The read
 * layer is stubbed and honours expectType like the real read; nothing here
 * reaches the network.
 */
jest.mock('@/services/network-config', () => {
  const lineage = jest.requireActual('@/lib/package-lineage') as {
    getPublishedPackageMetadata: (network: 'testnet') => { publishedAt: string | null };
  };
  return {
    ...(jest.requireActual('@/services/network-config') as Record<string, unknown>),
    getCurrentNetwork: jest.fn(() => 'testnet'),
    getCurrentPackageId: jest.fn(() => lineage.getPublishedPackageMetadata('testnet').publishedAt),
  };
});
jest.mock('@/lib/sui-read', () => ({
  ...(jest.requireActual('@/lib/sui-read') as Record<string, unknown>),
  readObject: jest.fn(),
}));

import { readObject, isExpectedMoveType, SuiReadError } from '@/lib/sui-read';
import { getCurrentPackageId } from '@/services/network-config';
import { getPublishedPackageMetadata } from '@/lib/package-lineage';
import { getCircleTransactionPackageId, getObjectTransactionPackageId } from '@/services/circle-service';

const CIRCLE = `0x${'c1'.repeat(32)}`;
const WALLET = `0x${'0b'.repeat(32)}`;
const readObjectMock = readObject as jest.Mock;
const getCurrentPackageIdMock = getCurrentPackageId as jest.Mock;
const { publishedAt, originalId } = getPublishedPackageMetadata('testnet');

/**
 * Serve each id's Move type, honouring `expectType` the way the real read
 * does (sui-read.ts checkExpectedType): a type outside the expected list is a
 * failed read, never an answer. An id with no type here is a read no source
 * answered.
 */
function serveTypes(types: Record<string, string>): void {
  readObjectMock.mockImplementation(
    async (id: string, _options: unknown, opts?: { expectType?: string | readonly string[] }) => {
      const type: string | undefined = types[id];
      if (type === undefined) {
        throw new SuiReadError(`no source read ${id}`, 'unavailable');
      }
      if (opts?.expectType && !isExpectedMoveType(type, opts.expectType)) {
        throw new SuiReadError(`${id} is a ${type}, not one of the expected types`, 'unexpected-type');
      }
      return { data: { objectId: id, type } };
    },
  );
}

describe('the payment-target guard keeps upgrade-aware transaction targets (#177)', () => {
  beforeEach(() => {
    readObjectMock.mockReset();
    getCurrentPackageIdMock.mockReturnValue(publishedAt);
  });

  it('calls a current-lineage circle at published-at', async () => {
    // The lineage has moved past its original id, so the two targets differ.
    expect(publishedAt).not.toBe(originalId);
    serveTypes({ [CIRCLE]: `${originalId}::njangi_circles::Circle` });
    await expect(getCircleTransactionPackageId(CIRCLE)).resolves.toBe(publishedAt);
  });

  it('calls a current-lineage custody wallet at published-at', async () => {
    serveTypes({ [WALLET]: `${originalId}::njangi_custody::CustodyWallet` });
    await expect(getObjectTransactionPackageId(WALLET)).resolves.toBe(publishedAt);
  });

  it('calls the circle at its original id when no package is configured', async () => {
    getCurrentPackageIdMock.mockReturnValue('');
    serveTypes({ [CIRCLE]: `${originalId}::njangi_circles::Circle` });
    await expect(getCircleTransactionPackageId(CIRCLE)).resolves.toBe(originalId);
  });
});
