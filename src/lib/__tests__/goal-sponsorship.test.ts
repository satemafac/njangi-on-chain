/**
 * A shared goal has no circle, so its pool id goes where the sponsor route
 * expects a circle id. These run the real resolver and the real admin read
 * over a GoalPool-shaped object: the same caps apply, and billing is not asked.
 * Synthetic ids only.
 */
import { readFileSync } from 'fs';
import path from 'path';

const getObject = jest.fn();
const getEntitlements = jest.fn();
const query = jest.fn();

jest.mock('../../services/sui-rpc-failover', () => ({ getPooledSuiClient: () => ({ getObject }) }));
jest.mock('../../services/network-config', () => ({
  getNetworkConfig: () => ({ rpcUrl: 'https://rpc.invalid' }),
}));
jest.mock('../entitlement-gate', () => ({
  getEntitlements: (...args: unknown[]) => getEntitlements(...args),
}));
jest.mock('../pg-pool', () => ({ isPostgresConfigured: () => true, getSharedPgPool: () => ({ query }) }));

import { perUserDailyCap } from '../gas-sponsorship';
import { resolveEscrowSponsorship } from '../gas-sponsorship-eligibility';
import { goalSponsorRequest } from '../goal-sponsorship';

const POOL = '0x' + '2'.repeat(64);
const { context } = goalSponsorRequest('claimGoalRefund', POOL);

const resolve = (network: 'testnet' | 'mainnet') =>
  resolveEscrowSponsorship({
    sub: 'sub-contributor',
    escrowId: context.escrowId ?? '',
    circleId: context.circleId,
    coinType: '',
    packageId: '0x' + '1'.repeat(64),
    network,
    sponsorshipClass: 'money_back',
  });

function usage(userToday: number) {
  query
    .mockResolvedValueOnce({ rows: [{ n: String(userToday) }] })
    .mockResolvedValueOnce({ rows: [{ n: '0' }] });
}

beforeEach(() => {
  process.env.GAS_SPONSORSHIP_ENABLED = 'true';
  query.mockReset();
  getEntitlements.mockReset();
  getObject.mockReset().mockResolvedValue({
    data: {
      content: {
        dataType: 'moveObject',
        fields: { admin: '0x' + 'a'.repeat(64), beneficiary: '0x' + 'b'.repeat(64), cancelled: true },
      },
    },
  });
});
afterAll(() => {
  delete process.env.GAS_SPONSORSHIP_ENABLED;
});

it.each(['testnet', 'mainnet'] as const)('covers a goal refund on %s and records it against the pool', async (network) => {
  usage(0);
  await expect(resolve(network)).resolves.toEqual({ sponsor: true, reason: 'eligible', circleId: POOL });
  expect(getObject).toHaveBeenCalledWith(expect.objectContaining({ id: POOL }));
  expect(getEntitlements).not.toHaveBeenCalled();
});

it("declines once the contributor's daily cap is used", async () => {
  usage(perUserDailyCap());
  await expect(resolve('mainnet')).resolves.toMatchObject({ sponsor: false, reason: 'user_daily_cap' });
});

it('the goal page asks for the four ways money leaves a goal, and not for a chip-in', () => {
  const source = readFileSync(path.join(process.cwd(), 'src/components/goals/GoalPoolPanel.tsx'), 'utf8');
  const asked = [...source.matchAll(/goalSponsorRequest\('(\w+)', poolId\)/g)].map((m) => m[1]);
  expect(asked).toEqual(['releaseGoal', 'cancelGoal', 'cancelGoalAfterDeadline', 'claimGoalRefund']);
  // A sponsored transaction that aborts still lands, so it must not read as a success.
  expect(source).toContain('assertTransactionSucceeded(result)');
});
