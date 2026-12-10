/**
 * The join page's first HTML: the server reads a circle once and the page
 * shows its terms right away, before its own read answers. These pin what
 * that read returns, and that the share-card read keeps its exact shape.
 */

jest.mock('../../services/network-config', () => ({
  getNetworkConfig: () => ({ rpcUrl: 'https://rpc.invalid' }),
}));

import { readInviteDetails, readInvitePreview } from '../invite-preview';

const CIRCLE = '0x' + 'ab'.repeat(32);

const client = (fields: Record<string, unknown> | null, config?: Record<string, unknown>) =>
  ({
    getObject: jest.fn(async ({ id }: { id: string }) => {
      if (id === CIRCLE) {
        return fields
          ? { data: { content: { dataType: 'moveObject', fields } } }
          : { data: { content: { dataType: 'package' } } };
      }
      return { data: { content: { dataType: 'moveObject', type: 'x::njangi_circle_config::CircleConfig', fields: config ?? {} } } };
    }),
    getDynamicFields: jest.fn(async () => ({
      data: config
        ? [{ objectId: '0x' + 'cc'.repeat(32), objectType: '0x1::dynamic_field::Field<vector<u8>, 0x2::njangi_circle_config::CircleConfig>', name: { type: 'vector<u8>', value: [99, 105, 114, 99, 108, 101, 95, 99, 111, 110, 102, 105, 103] } }]
        : [],
      hasNextPage: false,
      nextCursor: null,
    })),
  }) as never;

const USDC_CONFIG = {
  contribution_amount: '0',
  security_deposit: '0',
  currency_type: 'USD',
  contribution_amount_local: '10',
  security_deposit_local: '5',
  contribution_amount_usd: '10',
  security_deposit_usd: '5',
  cycle_length: '1',
  cycle_day: '15',
  max_members: '3',
  auto_swap_enabled: false,
};

describe('readInviteDetails', () => {
  it('returns the share-card preview and the terms from one read', async () => {
    const details = await readInviteDetails(CIRCLE, 'testnet', client(
      { name: 'Synthetic Circle', current_members: '1', is_active: false, paused_after_cycle: false },
      USDC_CONFIG,
    ));
    expect(details).toEqual({
      preview: {
        name: 'Synthetic Circle',
        currentMembers: 1,
        maxMembers: 3,
        contributionUsd: 0.1,
        cycleLength: 1,
      },
      terms: {
        depositUsd: 0.05,
        contributionSui: 0,
        depositSui: 0,
        coin: 'USDC',
        contributionUsdc: '0.10 USDC',
        depositUsdc: '0.05 USDC',
        currencyType: 'USD',
        cycleDay: 15,
        requestsOpen: true,
      },
    });
  });

  it('reads a SUI circle’s amounts in SUI', async () => {
    const details = await readInviteDetails(CIRCLE, 'testnet', client(
      { name: 'Synthetic Circle', current_members: '2', is_active: false },
      { ...USDC_CONFIG, auto_swap_enabled: true, contribution_amount: '2500000000', security_deposit: '1000000000' },
    ));
    expect(details?.terms.coin).toBe('SUI');
    expect(details?.terms.contributionSui).toBe(2.5);
    expect(details?.terms.depositSui).toBe(1);
  });

  it('closes requests while the circle runs, and opens them between laps', async () => {
    const running = await readInviteDetails(CIRCLE, 'testnet', client(
      { name: 'Synthetic Circle', current_members: '3', is_active: true, paused_after_cycle: false },
      USDC_CONFIG,
    ));
    expect(running?.terms.requestsOpen).toBe(false);
    const betweenLaps = await readInviteDetails(CIRCLE, 'testnet', client(
      { name: 'Synthetic Circle', current_members: '3', is_active: true, paused_after_cycle: true },
      USDC_CONFIG,
    ));
    expect(betweenLaps?.terms.requestsOpen).toBe(true);
  });

  it('says nothing it did not read: no state, no config, no terms', async () => {
    const details = await readInviteDetails(CIRCLE, 'testnet', client({ name: 'Synthetic Circle', current_members: '1' }));
    expect(details?.preview.name).toBe('Synthetic Circle');
    expect(details?.terms).toEqual({
      depositUsd: null,
      contributionSui: null,
      depositSui: null,
      coin: null,
      contributionUsdc: null,
      depositUsdc: null,
      currencyType: null,
      cycleDay: null,
      requestsOpen: null,
    });
  });

  it('returns null for a non-circle object and on RPC failure, never throws', async () => {
    await expect(readInviteDetails(CIRCLE, 'testnet', client(null))).resolves.toBeNull();
    const failing = { getObject: jest.fn().mockRejectedValue(new Error('429')), getDynamicFields: jest.fn() } as never;
    await expect(readInviteDetails(CIRCLE, 'testnet', failing)).resolves.toBeNull();
  });

  it('keeps the share-card read to its five facts', async () => {
    const preview = await readInvitePreview(CIRCLE, 'testnet', client(
      { name: 'Synthetic Circle', current_members: '1', is_active: false },
      USDC_CONFIG,
    ));
    expect(Object.keys(preview ?? {}).sort()).toEqual(
      ['contributionUsd', 'currentMembers', 'cycleLength', 'maxMembers', 'name'],
    );
  });
});
