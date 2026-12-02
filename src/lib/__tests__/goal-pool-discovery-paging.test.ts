// NJA-4442: goal-pool event readers must page through EVERY GoalPoolOpened /
// ContributionRecorded event, following nextCursor until hasNextPage === false.
// On this commit each reader makes one unpaged read (limit 100 / 200) and
// silently drops everything older, so an admin's oldest pool and a pool's
// older contributions vanish once the chain holds more events than the limit.

jest.mock('../../services/network-config', () => ({
  getNetworkConfig: () => ({ rpcUrl: 'https://rpc.invalid' }),
  getPackageIdForNetwork: () => '0xcurrent',
}));
jest.mock('../circle-chain', () => ({
  getPublishedPackageMetadata: () => ({ originalId: '0xoriginal', publishedAt: '0xcurrent' }),
}));
jest.mock('../../services/sui-rpc-failover', () => ({ getPooledSuiClient: jest.fn() }));

import { findGoalPoolsByAdmin, listGoalPoolContributors } from '../goal-pool-discovery';

const ADMIN = '0x' + 'a'.repeat(64);
const OTHER = '0x' + 'c'.repeat(64);
const POOL = '0x' + 'b'.repeat(64);
const OTHER_POOL = '0x' + 'd'.repeat(64);

type StubEvent = { parsedJson: Record<string, unknown> };
type StubCursor = { txDigest: string; eventSeq: string } | null | undefined;

// A paged stub of SuiClient.queryEvents over a NEWEST-FIRST list. Honours the
// request's `cursor` (txDigest carries the index) and `limit`, and reports
// hasNextPage / nextCursor the way JSON-RPC does. No network is touched.
const pagedClient = (events: StubEvent[]) => {
  const queryEvents = jest.fn(async (args: { cursor?: StubCursor; limit?: number }) => {
    const start = args.cursor ? Number(args.cursor.txDigest) : 0;
    const size = args.limit ?? 50;
    const data = events.slice(start, start + size);
    const end = start + data.length;
    const more = end < events.length;
    return {
      data,
      hasNextPage: more,
      nextCursor: more ? { txDigest: String(end), eventSeq: '0' } : null,
    };
  });
  return { client: { queryEvents } as never, queryEvents };
};

describe('findGoalPoolsByAdmin pages through every GoalPoolOpened event', () => {
  it("returns the admin's oldest pool when more than 100 GoalPoolOpened events exist", async () => {
    // 119 newer pools belong to someone else; the target admin's only pool is
    // the 120th (oldest) event, beyond a single 100-event read.
    const events: StubEvent[] = Array.from({ length: 119 }, (_, i) => ({
      parsedJson: {
        pool_id: '0x' + (i + 1).toString(16).padStart(64, '0'),
        admin: OTHER,
        name: `Other ${i}`,
        beneficiary: OTHER,
        goal_kind: 0,
        opened_at_ms: String(1000 - i),
      },
    }));
    events.push({
      parsedJson: { pool_id: POOL, admin: ADMIN, name: 'Roof', beneficiary: ADMIN, goal_kind: 0, opened_at_ms: '1' },
    });
    expect(events).toHaveLength(120);

    const { client } = pagedClient(events);
    const pools = await findGoalPoolsByAdmin(client, 'testnet', ADMIN);

    // Fails on this commit: the single limit-100 read never reaches event #120,
    // so the admin is told they have no pools.
    expect(pools.map((p) => p.poolId)).toEqual([POOL]);
  });
});

describe('listGoalPoolContributors pages through every ContributionRecorded event', () => {
  it("returns the pool's contributions that lie beyond the first 200 events", async () => {
    const events: StubEvent[] = Array.from({ length: 250 }, () => ({
      parsedJson: { pool_id: OTHER_POOL, contributor: OTHER, amount: '1' },
    }));
    events[0] = { parsedJson: { pool_id: POOL, contributor: ADMIN, amount: '5' } };
    events[100] = { parsedJson: { pool_id: POOL, contributor: OTHER, amount: '7' } };
    events[249] = { parsedJson: { pool_id: POOL, contributor: ADMIN, amount: '9' } };

    const { client } = pagedClient(events);

    // Fails on this commit: the single limit-200 read stops at event #200, so
    // the oldest contribution (amount '9') is silently missing.
    await expect(listGoalPoolContributors(client, 'testnet', POOL)).resolves.toEqual([
      { contributor: ADMIN, amount: '5' },
      { contributor: OTHER, amount: '7' },
      { contributor: ADMIN, amount: '9' },
    ]);
  });
});
