/**
 * The dashboard and the sign-in heartbeat both walk an account's history on
 * page load to find the packages it created circles with. On a phone the two
 * walks of the same pages at once (a few hundred kB each) took twice as
 * long, and the dashboard's circle scans waited on its walk. Callers asking
 * while a walk runs now share it; a later call walks again.
 */

const mockPackageId = `0x${'5f'.repeat(32)}`;
jest.mock('@/services/network-config', () => ({
  getCurrentNetwork: () => 'testnet',
  getCurrentPackageId: () => mockPackageId,
  getCurrentRpcUrl: () => 'https://primary.rpc.invalid',
  getCurrentGraphqlUrl: () => 'https://graphql.test.invalid/graphql',
  getGraphqlUrlForNetwork: () => 'https://graphql.test.invalid/graphql',
  getNetworkConfig: () => ({ rpcUrl: 'https://primary.rpc.invalid', graphqlUrl: 'https://graphql.test.invalid/graphql', packageId: mockPackageId }),
}));
jest.mock('@/services/sui-rpc-failover', () => ({
  getPooledSuiClient: jest.fn(),
  withSuiRpcFailover: jest.fn(),
  isRetriableSuiRpcError: jest.fn(() => false),
  isJsonRpcWithdrawnError: jest.fn(() => false),
}));

import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { getUserPackageIds } from '@/services/circle-service';

const USER = `0x${'a1'.repeat(32)}`;
const OTHER_USER = `0x${'b2'.repeat(32)}`;
const OTHER_PKG = `0x${'7d'.repeat(32)}`;

const page = {
  data: [{ events: [{ type: `${OTHER_PKG}::njangi_circles::CircleCreated` }] }],
  hasNextPage: false,
  nextCursor: null,
};

/** Each page read waits until `answer()`, which answers every read waiting. */
function clientAnsweringLater() {
  const waiting: Array<() => void> = [];
  const queryTransactionBlocks = jest.fn(
    () => new Promise((resolve) => {
      waiting.push(() => resolve(page));
    }),
  );
  (getPooledSuiClient as jest.Mock).mockReturnValue({ queryTransactionBlocks });
  return { queryTransactionBlocks, answer: () => waiting.splice(0).forEach((resolve) => resolve()) };
}

describe('getUserPackageIds shares a walk in progress', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('gives two callers asking at once the same walk', async () => {
    const { queryTransactionBlocks, answer } = clientAnsweringLater();
    const first = getUserPackageIds(USER);
    const second = getUserPackageIds(USER);
    expect(second).toBe(first);
    answer();
    const [a, b] = await Promise.all([first, second]);
    expect(queryTransactionBlocks).toHaveBeenCalledTimes(1);
    expect(a).toContain(OTHER_PKG);
    expect(b).toEqual(a);
  });

  it('walks again once the walk has answered', async () => {
    const { queryTransactionBlocks, answer } = clientAnsweringLater();
    const first = getUserPackageIds(USER);
    answer();
    await first;
    const again = getUserPackageIds(USER);
    expect(again).not.toBe(first);
    answer();
    await again;
    expect(queryTransactionBlocks).toHaveBeenCalledTimes(2);
  });

  it('never shares one account\'s walk with another', async () => {
    const { queryTransactionBlocks, answer } = clientAnsweringLater();
    const mine = getUserPackageIds(USER);
    const theirs = getUserPackageIds(OTHER_USER);
    expect(theirs).not.toBe(mine);
    expect(queryTransactionBlocks).toHaveBeenCalledTimes(2);
    answer();
    await Promise.all([mine, theirs]);
  });
});
