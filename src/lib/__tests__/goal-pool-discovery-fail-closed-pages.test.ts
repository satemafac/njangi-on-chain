// NJA-4442: the goal-pool event scans fail closed on a page they cannot trust.
// A page with no data array, no hasNextPage, or hasNextPage without nextCursor,
// and a scan that hits the page cap with pages left, must throw naming the
// event type instead of returning the pages read so far as the whole list.

jest.mock('../../services/network-config', () => ({
  getNetworkConfig: () => ({ rpcUrl: 'https://rpc.invalid' }),
  getPackageIdForNetwork: () => '0xcurrent',
}));
jest.mock('../circle-chain', () => ({
  getPublishedPackageMetadata: () => ({ originalId: '0xoriginal', publishedAt: '0xcurrent' }),
}));
jest.mock('../../services/sui-rpc-failover', () => ({ getPooledSuiClient: jest.fn() }));

import {
  MAX_GOAL_POOL_EVENT_PAGES,
  findGoalPoolsByAdmin,
  listGoalPoolContributors,
} from '../goal-pool-discovery';

const ADMIN = '0x' + 'a'.repeat(64);
const OTHER = '0x' + 'c'.repeat(64);
const POOL = '0x' + 'b'.repeat(64);

const clientAnswering = (answer: () => Promise<unknown>) => {
  const queryEvents = jest.fn(answer);
  return { client: { queryEvents } as never, queryEvents };
};

const opened = (poolId: string, admin: string) => ({
  parsedJson: { pool_id: poolId, admin, name: 'Pool', beneficiary: admin, goal_kind: 0 },
});

describe('goal-pool event scans fail closed on pages they cannot trust', () => {
  it('throws naming GoalPoolOpened when a page does not say whether more pages follow', async () => {
    const { client } = clientAnswering(() => Promise.resolve({ data: [opened(POOL, ADMIN)] }));
    await expect(findGoalPoolsByAdmin(client, 'testnet', ADMIN)).rejects.toThrow('GoalPoolOpened');
  });

  it('throws naming GoalPoolOpened when a page has no data array', async () => {
    const { client } = clientAnswering(() => Promise.resolve({ hasNextPage: false, nextCursor: null }));
    await expect(findGoalPoolsByAdmin(client, 'testnet', ADMIN)).rejects.toThrow('GoalPoolOpened');
  });

  it('throws naming ContributionRecorded when hasNextPage is true but nextCursor is missing', async () => {
    const { client } = clientAnswering(() =>
      Promise.resolve({
        data: [{ parsedJson: { pool_id: POOL, contributor: ADMIN, amount: '5' } }],
        hasNextPage: true,
        nextCursor: null,
      }),
    );
    await expect(listGoalPoolContributors(client, 'testnet', POOL)).rejects.toThrow('ContributionRecorded');
  });

  it('throws naming ContributionRecorded when the page cap is reached with pages left', async () => {
    const { client, queryEvents } = clientAnswering(() =>
      Promise.resolve({ data: [], hasNextPage: true, nextCursor: { txDigest: 'next', eventSeq: '0' } }),
    );
    await expect(listGoalPoolContributors(client, 'testnet', POOL)).rejects.toThrow('ContributionRecorded');
    expect(queryEvents).toHaveBeenCalledTimes(MAX_GOAL_POOL_EVENT_PAGES);
  });
});

describe('opts.limit caps matching pools, not the RPC page size', () => {
  it('returns the newest N matching pools, reading on past pages without a match', async () => {
    const pages = [
      {
        data: [opened('0x01', OTHER), opened('0x02', OTHER)],
        hasNextPage: true,
        nextCursor: { txDigest: '1', eventSeq: '0' },
      },
      {
        data: [opened('0x03', ADMIN), opened('0x04', OTHER), opened('0x05', ADMIN)],
        hasNextPage: true,
        nextCursor: { txDigest: '2', eventSeq: '0' },
      },
      { data: [opened('0x06', ADMIN)], hasNextPage: false, nextCursor: null },
    ];
    let call = 0;
    const { client, queryEvents } = clientAnswering(() => Promise.resolve(pages[call++]));
    const pools = await findGoalPoolsByAdmin(client, 'testnet', ADMIN, { limit: 2 });
    expect(pools.map((p) => p.poolId)).toEqual(['0x03', '0x05']);
    expect(queryEvents).toHaveBeenCalledTimes(2);
    expect(queryEvents).toHaveBeenCalledWith(expect.objectContaining({ limit: 50 }));
  });
});
