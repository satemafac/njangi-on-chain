/**
 * W18: money back is sponsored in every circle on testnet, but only inside
 * the same fair-use caps as everything else, and the admin's plan is not
 * looked up for it. These run the real policy (gas-sponsorship.ts) and the
 * real resolver (gas-sponsorship-eligibility.ts) over mocked chain, billing
 * and Postgres reads. Synthetic ids only.
 */

const getObject = jest.fn();
const fetchCircleAdminAddress = jest.fn();
const getEntitlements = jest.fn();
const query = jest.fn();
const isPostgresConfigured = jest.fn();

jest.mock('../../services/sui-rpc-failover', () => ({ getPooledSuiClient: () => ({ getObject }) }));
jest.mock('../../services/network-config', () => ({
  getNetworkConfig: () => ({ rpcUrl: 'https://rpc.invalid' }),
}));
jest.mock('../circle-admin-verification', () => ({
  fetchCircleAdminAddress: (...args: unknown[]) => fetchCircleAdminAddress(...args),
}));
jest.mock('../entitlement-gate', () => ({
  getEntitlements: (...args: unknown[]) => getEntitlements(...args),
}));
jest.mock('../pg-pool', () => ({
  isPostgresConfigured: () => isPostgresConfigured(),
  getSharedPgPool: () => ({ query }),
}));

import {
  globalMonthlyCap,
  perUserDailyCap,
  reservePendingSponsorship,
  shouldSponsor,
} from '../gas-sponsorship';
import { resolveEscrowSponsorship } from '../gas-sponsorship-eligibility';
import type { SponsorshipClass } from '../sponsorship-class';

const PKG = '0x' + '1'.repeat(64);
const ESCROW = '0x' + 'e'.repeat(64);
const CIRCLE = '0x' + 'd'.repeat(64);
const ADMIN = '0x' + 'a'.repeat(64);

/** The two usage reads shouldSponsor makes, in order: the user's day, then the month. */
function usage(userToday: number, globalThisMonth: number) {
  query
    .mockResolvedValueOnce({ rows: [{ n: String(userToday) }] })
    .mockResolvedValueOnce({ rows: [{ n: String(globalThisMonth) }] });
}

const freeCollect = {
  sub: 'sub-member',
  adminIsPremium: false,
  usesGasCoinForValue: false,
  packageId: PKG,
  sponsorshipClass: 'money_back' as SponsorshipClass,
  network: 'testnet',
};

beforeEach(() => {
  process.env.GAS_SPONSORSHIP_ENABLED = 'true';
  delete process.env.GAS_SPONSORSHIP_DAILY_CAP_PER_USER;
  delete process.env.GAS_SPONSORSHIP_MONTHLY_CAP_GLOBAL;
  getObject.mockReset().mockResolvedValue({
    data: { content: { dataType: 'moveObject', fields: { circle_id: CIRCLE } } },
  });
  fetchCircleAdminAddress.mockReset().mockResolvedValue(ADMIN);
  getEntitlements.mockReset().mockResolvedValue({ plan: 'free' });
  query.mockReset();
  isPostgresConfigured.mockReset().mockReturnValue(true);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
  delete process.env.GAS_SPONSORSHIP_ENABLED;
});

describe("caps still bind a free-tier circle's collects and refunds", () => {
  it('sponsors under both caps', async () => {
    usage(0, 0);
    await expect(shouldSponsor(freeCollect)).resolves.toEqual({ sponsor: true, reason: 'eligible' });
  });

  it("declines once the member's daily cap is used", async () => {
    usage(perUserDailyCap(), 0);
    await expect(shouldSponsor(freeCollect)).resolves.toEqual({ sponsor: false, reason: 'user_daily_cap' });
  });

  it('declines once the global monthly cap is used', async () => {
    usage(0, globalMonthlyCap());
    await expect(shouldSponsor(freeCollect)).resolves.toEqual({
      sponsor: false,
      reason: 'global_monthly_cap',
    });
  });

  it('honours a lowered daily cap for money back too', async () => {
    process.env.GAS_SPONSORSHIP_DAILY_CAP_PER_USER = '2';
    usage(2, 0);
    await expect(shouldSponsor(freeCollect)).resolves.toEqual({ sponsor: false, reason: 'user_daily_cap' });
  });

  it('declines when usage cannot be read, rather than sponsoring unmetered', async () => {
    query.mockRejectedValue(new Error('db down'));
    await expect(shouldSponsor(freeCollect)).resolves.toEqual({
      sponsor: false,
      reason: 'usage_unavailable',
    });
  });

  it('the reservation re-checks both caps whatever the class, and a full cap holds no slot', async () => {
    query.mockResolvedValueOnce({ rowCount: 0 });
    await expect(
      reservePendingSponsorship({
        digest: 'digest-1',
        sub: 'sub-member',
        userAddress: '0x' + 'b'.repeat(64),
        circleId: CIRCLE,
        action: 'collectPayout',
      }),
    ).resolves.toBe(false);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/< \$7/);
    expect(sql).toMatch(/< \$8/);
    expect(params[6]).toBe(perUserDailyCap());
    expect(params[7]).toBe(globalMonthlyCap());
  });
});

describe('resolveEscrowSponsorship for money back', () => {
  const resolve = (sponsorshipClass: SponsorshipClass | undefined, network: 'testnet' | 'mainnet') =>
    resolveEscrowSponsorship({
      sub: 'sub-member',
      escrowId: ESCROW,
      coinType: '0xc::usdc::USDC',
      packageId: PKG,
      network,
      sponsorshipClass,
    });

  it("sponsors a free-tier circle's collect on testnet without asking billing", async () => {
    usage(0, 0);
    await expect(resolve('money_back', 'testnet')).resolves.toEqual({
      sponsor: true,
      reason: 'eligible',
      circleId: CIRCLE,
    });
    expect(fetchCircleAdminAddress).toHaveBeenCalledWith(CIRCLE, 'testnet');
    expect(getEntitlements).not.toHaveBeenCalled();
  });

  it('a billing outage cannot make a member pay to get their money back on testnet', async () => {
    getEntitlements.mockRejectedValue(new Error('billing down'));
    usage(0, 0);
    await expect(resolve('money_back', 'testnet')).resolves.toMatchObject({ sponsor: true });
  });

  it("keeps the Premium rule for a free-tier circle's collect on mainnet", async () => {
    await expect(resolve('money_back', 'mainnet')).resolves.toEqual({
      sponsor: false,
      reason: 'admin_not_premium',
      circleId: CIRCLE,
    });
    expect(getEntitlements).toHaveBeenCalledWith({ userAddress: ADMIN });
  });

  it.each([['premium_benefit' as const], [undefined]])(
    'keeps the Premium rule on testnet for class %s',
    async (sponsorshipClass) => {
      await expect(resolve(sponsorshipClass, 'testnet')).resolves.toEqual({
        sponsor: false,
        reason: 'admin_not_premium',
        circleId: CIRCLE,
      });
    },
  );

  it('still sponsors a Premium circle’s share on either network', async () => {
    getEntitlements.mockResolvedValue({ plan: 'premium' });
    usage(0, 0);
    await expect(resolve('premium_benefit', 'mainnet')).resolves.toMatchObject({ sponsor: true });
  });

  it('declines money back when the billed id is not a circle with an admin', async () => {
    fetchCircleAdminAddress.mockResolvedValue(null);
    await expect(resolve('money_back', 'testnet')).resolves.toEqual({
      sponsor: false,
      reason: 'no_circle_admin',
      circleId: CIRCLE,
    });
  });

  it("declines a free-tier circle's collect on testnet once the member's daily cap is used", async () => {
    usage(perUserDailyCap(), 0);
    await expect(resolve('money_back', 'testnet')).resolves.toEqual({
      sponsor: false,
      reason: 'user_daily_cap',
      circleId: CIRCLE,
    });
  });
});
