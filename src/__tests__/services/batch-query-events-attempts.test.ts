/**
 * NJA-4877: batchQueryEvents tries each package `maxAttempts` times (default
 * 3). The dashboard passes 1 because its client retries through the read
 * limiter, so the two retries do not multiply.
 */

jest.mock('@/services/network-config', () => ({
  getCurrentNetwork: () => 'testnet',
  getCurrentPackageId: () => '0x' + '0a'.repeat(32),
  getCurrentRpcUrl: () => 'https://primary.rpc.invalid',
  getCurrentGraphqlUrl: () => 'https://graphql.example.invalid/graphql',
  getGraphqlUrlForNetwork: () => 'https://graphql.example.invalid/graphql',
  getNetworkConfig: () => ({ rpcUrl: 'https://primary.rpc.invalid', graphqlUrl: 'https://graphql.example.invalid/graphql' }),
}));

jest.mock('@/services/sui-rpc-failover', () => ({
  getPooledSuiClient: jest.fn(),
  withSuiRpcFailover: jest.fn(),
}));

jest.mock('@/lib/sui-read', () => ({
  readObject: jest.fn(),
  queryEventsCached: jest.fn(),
  IMMUTABLE_READ_TTL_MS: 0,
}));

import type { SuiClient } from '@mysten/sui/client';
import { batchQueryEvents } from '../../services/circle-service';

const PKG_A = '0x' + 'a1'.repeat(32);
const PKG_B = '0x' + 'b2'.repeat(32);

describe('batchQueryEvents maxAttempts', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('tries a failing package once when told to, and reports it', async () => {
    const queryEvents = jest.fn(async ({ query }: { query: { MoveEventType: string } }) => {
      if (query.MoveEventType.startsWith(PKG_B)) throw new Error('answered 429');
      return { data: [{ id: 'e1' }], hasNextPage: false, nextCursor: null };
    });
    const client = { queryEvents } as unknown as SuiClient;

    await expect(
      batchQueryEvents([PKG_A, PKG_B], 'MemberRemoved', client, { throwOnFailure: true, maxAttempts: 1 }),
    ).rejects.toThrow('Could not query MemberRemoved for 1 of 2 package(s)');
    expect(queryEvents).toHaveBeenCalledTimes(2);
  });

  it('still tries three times by default', async () => {
    jest.useFakeTimers();
    try {
      const queryEvents = jest.fn(async () => {
        throw new Error('answered 503');
      });
      const client = { queryEvents } as unknown as SuiClient;
      const settled = batchQueryEvents([PKG_A], 'MemberRemoved', client).then((events) => events);
      await jest.advanceTimersByTimeAsync(2_000);
      await expect(settled).resolves.toEqual([]);
      expect(queryEvents).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });
});
