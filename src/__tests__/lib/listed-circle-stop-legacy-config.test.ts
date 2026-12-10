/**
 * The dashboard list read "Status unknown" forever for circles whose
 * CircleConfig comes from a package lineage that predates recovery: the
 * config reads fine but has no `recovery_state` key, and the stop reader
 * turned that successful read into null ("we couldn't check").
 *
 * The list now asks for such a config to read as not stopped (false, so
 * "Not started yet"). A failed read, a missing config, an unreadable state,
 * or a config without its settings stays null. The round panel's cancel
 * reads with the default and still gets null for it.
 *
 * Ids and amounts are synthetic.
 */

// No Sui GraphQL URL here, so the CircleConfig is listed and read only
// through the stubbed JSON-RPC client below and nothing reaches the network.
jest.mock('@/services/network-config', () => ({
  ...jest.requireActual('@/services/network-config'),
  getGraphqlUrlForNetwork: () => '',
}));

import { readFileSync } from 'fs';
import { join } from 'path';
import type { SuiClient } from '@mysten/sui/client';
import { configPredatesRecovery, readCircleRecoveryStopped } from '@/lib/circle-recovery-state';
import { readStopsWithOneRetry } from '@/lib/listed-circle-stops';
import { listedCircleStatus } from '@/lib/circle-list-status';

const CIRCLE = '0x' + 'a'.repeat(64);
const CONFIG = '0x' + 'c1'.repeat(32);

/** The settings every CircleConfig carries, as JSON-RPC renders them. */
const SETTINGS = {
  contribution_amount: '100000000',
  security_deposit: '50000000',
  currency_type: 'USD',
  contribution_amount_local: '10000',
  security_deposit_local: '5000',
  contribution_amount_usd: '10000',
  security_deposit_usd: '5000',
  cycle_length: '1',
  cycle_day: '1',
  circle_type: 0,
  rotation_style: 0,
  max_members: '5',
  auto_swap_enabled: false,
};

/** A config from a lineage that predates recovery: the settings, no recovery fields. */
const LEGACY_CONFIG = { ...SETTINGS };

/** A current config, with its recovery fields. */
function currentConfig(recoveryState: string | number): Record<string, unknown> {
  return {
    ...SETTINGS,
    recovery_state: recoveryState,
    recovery_proposal: null,
    recovery_state_updated_at: '0',
    auto_release_enabled: false,
    auto_release_delay_ms: '0',
    next_in_command: null,
    auto_release_start_time: '0',
  };
}

type Fail = 'fields' | 'object';

function clientWith(configValue: Record<string, unknown> | 'no-config-field', opts: { fail?: Fail } = {}) {
  const getDynamicFields = jest.fn(async () => {
    if (opts.fail === 'fields') throw new Error('429');
    return {
      data:
        configValue === 'no-config-field'
          ? []
          : [{ objectId: CONFIG, objectType: '0x1::njangi_circles::CircleConfig', name: { type: 'x', value: 'circle_config' } }],
      hasNextPage: false,
      nextCursor: null,
    };
  });
  const getObject = jest.fn(async () => {
    if (opts.fail === 'object') throw new Error('timeout');
    return {
      data: {
        objectId: CONFIG,
        content: {
          dataType: 'moveObject',
          fields: {
            id: { id: CONFIG },
            name: 'circle_config',
            value: { type: '0x1::njangi_circles::CircleConfig', fields: configValue },
          },
        },
      },
    };
  });
  return { getDynamicFields, getObject } as unknown as SuiClient;
}

const LIST = { configWithoutRecovery: 'not-stopped' } as const;
const readForList = (client: SuiClient) => readCircleRecoveryStopped(CIRCLE, 'testnet', client, LIST);

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('configPredatesRecovery', () => {
  it('is true for a config read whole with no recovery_state key', () => {
    expect(configPredatesRecovery(LEGACY_CONFIG)).toBe(true);
  });

  it('is false for a current config, whatever its state', () => {
    expect(configPredatesRecovery(currentConfig('0'))).toBe(false);
    expect(configPredatesRecovery(currentConfig(2))).toBe(false);
  });

  it('is false when the key is there but unreadable: that is not a config without recovery', () => {
    expect(configPredatesRecovery({ ...SETTINGS, recovery_state: 'stopped' })).toBe(false);
    expect(configPredatesRecovery({ ...SETTINGS, recovery_state: null })).toBe(false);
  });

  it('is false for nothing read, or a record without the settings', () => {
    expect(configPredatesRecovery(null)).toBe(false);
    expect(configPredatesRecovery(undefined)).toBe(false);
    expect(configPredatesRecovery({})).toBe(false);
    expect(configPredatesRecovery({ id: { id: CONFIG }, name: 'circle_config', value: 'unreadable' })).toBe(false);
    const { max_members: _dropped, ...withoutMaxMembers } = SETTINGS;
    expect(configPredatesRecovery(withoutMaxMembers)).toBe(false);
  });
});

describe('readCircleRecoveryStopped for the dashboard list', () => {
  it('reads a config with no recovery_state key as not stopped', async () => {
    expect(await readForList(clientWith(LEGACY_CONFIG))).toBe(false);
  });

  it('stays null when a read throws', async () => {
    expect(await readForList(clientWith(LEGACY_CONFIG, { fail: 'fields' }))).toBeNull();
    expect(await readForList(clientWith(LEGACY_CONFIG, { fail: 'object' }))).toBeNull();
  });

  it('stays null when the circle has no config, or the config has no settings', async () => {
    expect(await readForList(clientWith('no-config-field'))).toBeNull();
    expect(await readForList(clientWith({}))).toBeNull();
  });

  it('stays null for a recovery_state it cannot read', async () => {
    expect(await readForList(clientWith({ ...SETTINGS, recovery_state: 'stopped' }))).toBeNull();
  });

  it('reads a current config with state 0 or 1 as not stopped', async () => {
    expect(await readForList(clientWith(currentConfig('0')))).toBe(false);
    expect(await readForList(clientWith(currentConfig('1')))).toBe(false);
  });

  it('reads STOPPED and REFUNDED as stopped', async () => {
    expect(await readForList(clientWith(currentConfig('2')))).toBe(true);
    expect(await readForList(clientWith(currentConfig(3)))).toBe(true);
  });
});

describe('the default read (the round panel cancel) is unchanged', () => {
  it('still answers null for a config with no recovery_state key', async () => {
    expect(await readCircleRecoveryStopped(CIRCLE, 'testnet', clientWith(LEGACY_CONFIG))).toBeNull();
    expect(
      await readCircleRecoveryStopped(CIRCLE, 'testnet', clientWith(LEGACY_CONFIG), { configWithoutRecovery: 'unknown' }),
    ).toBeNull();
  });

  it('reads a current config as before', async () => {
    expect(await readCircleRecoveryStopped(CIRCLE, 'testnet', clientWith(currentConfig('2')))).toBe(true);
    expect(await readCircleRecoveryStopped(CIRCLE, 'testnet', clientWith(currentConfig('0')))).toBe(false);
  });
});

describe('the dashboard list says "Not started yet" for such a circle', () => {
  it('lands false with no retry, and the label follows', async () => {
    const client = clientWith(LEGACY_CONFIG);
    const deliveries: Array<Record<string, boolean | null>> = [];
    readStopsWithOneRetry([CIRCLE], (id) => readCircleRecoveryStopped(id, 'testnet', client, LIST), (_ids, readings) =>
      deliveries.push(readings),
    1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(deliveries).toEqual([{ [CIRCLE]: false }]);
    expect(
      listedCircleStatus({ isActive: false, currentCycle: 0, stopped: deliveries[0][CIRCLE] }, 'read'),
    ).toEqual({ label: 'Not started yet', tone: 'inactive' });
  });

  it('the hook asks for it; the round panel does not', () => {
    const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const hook = strip(readFileSync(join(process.cwd(), 'src/hooks/useListedCircleStops.ts'), 'utf8'));
    const panel = strip(readFileSync(join(process.cwd(), 'src/components/CycleEscrowPanel.tsx'), 'utf8'));
    expect(hook).toContain(
      "(circleId) => readCircleRecoveryStopped(circleId, network, client, { configWithoutRecovery: 'not-stopped' })",
    );
    expect(panel).not.toContain('configWithoutRecovery');
  });
});
